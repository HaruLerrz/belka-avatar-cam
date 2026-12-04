// Belka software frame reader. Microsoft state-machine adapter: see UPSTREAM.json.
#pragma once
#include "../belka_ipc.hpp"
class SimpleFrameGenerator {
public:
    ~SimpleFrameGenerator();
    HRESULT SetOwnerAttributes(IMFAttributes* attributes);
    HRESULT Initialize(IMFMediaType* mediaType);
    HRESULT CreateFrame(BYTE* data, DWORD length, LONG pitch, ULONG unusedColorMask);
    void MarkDelivered() noexcept;
private:
    bool ReadFrame();
    void Disconnect() noexcept;
    bool Transfer(bool write, void* bytes, DWORD length);
    std::wstring ownerSid_; UINT32 ownerSession_ = 0;
    HANDLE pipe_ = INVALID_HANDLE_VALUE;
    UINT32 width_ = 0, height_ = 0;
    GUID subtype_{};
    std::vector<BYTE> latest_, incoming_;
    uint32_t sequence_ = 0, deliveredSequence_ = 0;
    bool ioCancellationFailed_ = false;
    bool hasFrame_ = false, ackValid_ = false, frameForSample_ = false;
    std::chrono::steady_clock::time_point nextFrame_{};
};
