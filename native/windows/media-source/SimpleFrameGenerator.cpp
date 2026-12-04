// Belka software-only pixel source. No physical-camera API is used.
#include "pch.h"
#include "../belka_ipc.hpp"
#include <algorithm>
#include "PipeSecurity.h"
#include <cstring>

SimpleFrameGenerator::~SimpleFrameGenerator() { Disconnect(); }

void SimpleFrameGenerator::Disconnect() noexcept {
    if (pipe_ != INVALID_HANDLE_VALUE) { CancelIoEx(pipe_, nullptr); CloseHandle(pipe_); pipe_ = INVALID_HANDLE_VALUE; }
    ackValid_ = false;
    hasFrame_ = false;
    frameForSample_ = false;
}

HRESULT SimpleFrameGenerator::SetOwnerAttributes(IMFAttributes* attributes) {
    RETURN_HR_IF_NULL(E_POINTER, attributes);
    wchar_t sid[256]{};
    RETURN_IF_FAILED(attributes->GetString(belka::ipc::kOwnerSidAttribute,sid,256,nullptr));
    RETURN_IF_FAILED(attributes->GetUINT32(belka::ipc::kOwnerSessionAttribute,&ownerSession_));
    RETURN_HR_IF(E_ACCESSDENIED, ownerSession_ == 0);
    ownerSid_ = sid;
    return S_OK;
}
HRESULT SimpleFrameGenerator::Initialize(IMFMediaType* type) {
    RETURN_HR_IF_NULL(E_POINTER, type);
    RETURN_IF_FAILED(type->GetGUID(MF_MT_SUBTYPE, &subtype_));
    RETURN_HR_IF(MF_E_INVALIDMEDIATYPE, subtype_ != MFVideoFormat_RGB32 && subtype_ != MFVideoFormat_NV12);
    RETURN_IF_FAILED(MFGetAttributeSize(type, MF_MT_FRAME_SIZE, &width_, &height_));
    RETURN_HR_IF(MF_E_INVALIDMEDIATYPE, !((width_ == 320 && height_ == 180) || (width_ == 640 && height_ == 360) || (width_ == 1280 && height_ == 720)));
    latest_.assign(static_cast<size_t>(width_) * height_ * 4, 0);
    for (size_t i = 3; i < latest_.size(); i += 4) latest_[i] = 255;
    nextFrame_ = std::chrono::steady_clock::now();
    return S_OK;
}

bool SimpleFrameGenerator::Transfer(bool write, void* bytes, DWORD length) {
    struct PendingIo {
        OVERLAPPED ov{};
        std::vector<BYTE> storage;
        explicit PendingIo(DWORD n) : storage(n) { ov.hEvent=CreateEventW(nullptr,TRUE,FALSE,nullptr); }
        ~PendingIo(){if(ov.hEvent)CloseHandle(ov.hEvent);}
    };
    if (ioCancellationFailed_) return false;
    auto io = std::make_unique<PendingIo>(length);
    if (!io->ov.hEvent) return false;
    if (write) memcpy(io->storage.data(),bytes,length);
    DWORD offset=0;
    const ULONGLONG deadline=GetTickCount64()+100;
    while(offset<length) {
        ResetEvent(io->ov.hEvent);
        DWORD done=0;
        BOOL ok=write?WriteFile(pipe_,io->storage.data()+offset,length-offset,&done,&io->ov):
                      ReadFile(pipe_,io->storage.data()+offset,length-offset,&done,&io->ov);
        if(!ok&&GetLastError()==ERROR_IO_PENDING) {
            auto now=GetTickCount64();
            DWORD waitMs=now<deadline?static_cast<DWORD>(deadline-now):0;
            if(WaitForSingleObject(io->ov.hEvent,waitMs)==WAIT_OBJECT_0) {
                ok=GetOverlappedResult(pipe_,&io->ov,&done,FALSE);
            } else {
                CancelIoEx(pipe_,&io->ov);
                if(WaitForSingleObject(io->ov.hEvent,500)!=WAIT_OBJECT_0) {
                    // At most one operation is retained for this source instance.
                    // Never free a buffer/event still referenced by kernel I/O.
                    ioCancellationFailed_=true;
                    io.release();
                    return false;
                }
                GetOverlappedResult(pipe_,&io->ov,&done,FALSE);
                return false;
            }
        }
        if(!ok||!done||done>length-offset)return false;
        offset+=done;
    }
    if(!write)memcpy(bytes,io->storage.data(),length);
    return true;
}

bool SimpleFrameGenerator::ReadFrame() {
    using namespace belka::ipc;
    if (ioCancellationFailed_) return false;
    if (pipe_ == INVALID_HANDLE_VALUE) {
        // No blocking WaitNamedPipe: offline broker produces the neutral black placeholder.
        pipe_ = CreateFileW(kPipeName, GENERIC_READ | GENERIC_WRITE, 0, nullptr, OPEN_EXISTING,
                           FILE_FLAG_OVERLAPPED | SECURITY_SQOS_PRESENT | SECURITY_IDENTIFICATION, nullptr);
        if (pipe_ == INVALID_HANDLE_VALUE) return false;
        if (!belka::security::BrokerIdentity(pipe_,ownerSid_,ownerSession_)) { Disconnect(); return false; }
    }
    Request request{{'B','V','R','1'},1,static_cast<uint8_t>(ackValid_ ? kRequestAckValid : 0),
                    0,0,0,ackValid_ ? deliveredSequence_ : 0};
    if (!Transfer(true, &request, sizeof(request))) { Disconnect(); return false; }
    ackValid_ = false;
    Response response{};
    if (!Transfer(false, &response, sizeof(response))) { Disconnect(); return false; }
    if (memcmp(response.magic,"BVS1",4) != 0 || response.version != kVersion ||
        response.headerBytes != sizeof(response)) { Disconnect(); return false; }
    if (response.status != Status::Frame) {
        if (response.payloadBytes || response.status == Status::Stopped ||
            response.status == Status::GeometryMismatch) Disconnect();
        return false;
    }
    const bool nonzeroSession = std::any_of(std::begin(response.session), std::end(response.session), [](uint8_t b){return b != 0;});
    const bool geometry = (response.width == 320 && response.height == 180) ||
        (response.width == 640 && response.height == 360) || (response.width == 1280 && response.height == 720);
    if (!nonzeroSession || !geometry || response.stride != response.width * 4 ||
        response.payloadBytes != response.stride * response.height || response.payloadBytes > kMaxPayloadBytes) { Disconnect(); return false; }
    incoming_.resize(response.payloadBytes);
    if (!Transfer(false, incoming_.data(), response.payloadBytes)) { Disconnect(); return false; }
    for (size_t i=3; i<incoming_.size(); i+=4) if (incoming_[i] != 255) { Disconnect(); return false; }
    if (response.width == width_ && response.height == height_) {
        memcpy(latest_.data(), incoming_.data(), latest_.size());
    } else {
        // Only the three documented 16:9 whole-frame sizes may be resampled.
        // No capture dirty rectangle or unknown geometry is stretched.
        for (UINT32 y=0;y<height_;++y) for (UINT32 x=0;x<width_;++x) {
            const size_t src = (static_cast<size_t>(y) * response.height / height_ * response.width +
                static_cast<size_t>(x) * response.width / width_) * 4;
            memcpy(latest_.data()+(static_cast<size_t>(y)*width_+x)*4, incoming_.data()+src, 4);
        }
    }    sequence_ = response.sequence;
    hasFrame_ = true;
    return true;
}

static BYTE channel(int value) { return static_cast<BYTE>(std::clamp(value,0,255)); }

HRESULT SimpleFrameGenerator::CreateFrame(BYTE* out, DWORD length, LONG pitch, ULONG) {
    RETURN_HR_IF_NULL(E_POINTER, out);
    RETURN_HR_IF(E_INVALIDARG, pitch <= 0);
    auto now = std::chrono::steady_clock::now();
    if (now < nextFrame_) std::this_thread::sleep_until(nextFrame_);
    now = std::chrono::steady_clock::now();
    nextFrame_ = now + std::chrono::nanoseconds(33333333);
    frameForSample_ = ReadFrame();
    // Never keep exposing an old user's photograph after broker disconnection.
    if (!frameForSample_) {
        std::fill(latest_.begin(), latest_.end(), 0);
        for (size_t i=3; i<latest_.size(); i+=4) latest_[i]=255;
    }
    if (subtype_ == MFVideoFormat_RGB32) {
        RETURN_HR_IF(E_INVALIDARG, pitch < static_cast<LONG>(width_*4) ||
            static_cast<uint64_t>(pitch)*height_ > length);
        for (UINT32 y=0;y<height_;++y) memcpy(out+static_cast<size_t>(pitch)*y,latest_.data()+static_cast<size_t>(width_)*4*y,width_*4);
        return S_OK;
    }
    RETURN_HR_IF(E_INVALIDARG, pitch < static_cast<LONG>(width_) ||
        static_cast<uint64_t>(pitch)*(height_+height_/2) > length);
    // BT.601 limited-range NV12; UV averages all four BGRA pixels in each 2x2 block.
    for (UINT32 y=0;y<height_;++y) for (UINT32 x=0;x<width_;++x) {
        const BYTE* p = latest_.data()+(static_cast<size_t>(y)*width_+x)*4;
        out[static_cast<size_t>(y)*pitch+x]=channel(((66*p[2]+129*p[1]+25*p[0]+128)>>8)+16);
    }
    BYTE* uv=out+static_cast<size_t>(pitch)*height_;
    for (UINT32 y=0;y<height_;y+=2) for (UINT32 x=0;x<width_;x+=2) {
        int r=0,g=0,b=0;
        for(UINT32 dy=0;dy<2;++dy)for(UINT32 dx=0;dx<2;++dx){
            const BYTE* p=latest_.data()+(static_cast<size_t>(y+dy)*width_+x+dx)*4;
            b+=p[0];g+=p[1];r+=p[2];
        }
        r=(r+2)/4;g=(g+2)/4;b=(b+2)/4;
        uv[static_cast<size_t>(y/2)*pitch+x]=channel(((-38*r-74*g+112*b+128)>>8)+128);
        uv[static_cast<size_t>(y/2)*pitch+x+1]=channel(((112*r-94*g-18*b+128)>>8)+128);
    }
    return S_OK;
}

void SimpleFrameGenerator::MarkDelivered() noexcept {
    if (frameForSample_) { deliveredSequence_=sequence_; ackValid_=true; }
}
