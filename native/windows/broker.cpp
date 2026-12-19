#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0A00
#endif
#ifndef WINVER
#define WINVER 0x0A00
#endif
#define NOMINMAX
#include <windows.h>
#include <sddl.h>
#include <aclapi.h>
#include <shlobj.h>
#include <mfapi.h>
#include <mfvirtualcamera.h>
#include <wrl/client.h>
#include <algorithm>
#include <array>
#include <atomic>
#include <chrono>
#include <cstdint>
#include <cstring>
#include <deque>
#include <iomanip>
#include <iostream>
#include <memory>
#include <mutex>
#include <sstream>
#include <stdexcept>
#include <string>
#include <thread>
#include <vector>
#include "belka_ipc.hpp"
#include "frame-deadline.hpp"
using Microsoft::WRL::ComPtr;
using Clock = std::chrono::steady_clock;
namespace ipc = belka::ipc;
namespace {
struct Failure : std::runtime_error {
    std::string code;
    Failure(std::string c, std::string detail) : std::runtime_error(std::move(detail)), code(std::move(c)) {}
};
class Handle {
    HANDLE value_;
public:
    explicit Handle(HANDLE h = INVALID_HANDLE_VALUE) : value_(h) {}
    ~Handle() { if (valid()) CloseHandle(value_); }
    Handle(const Handle&) = delete;
    Handle& operator=(const Handle&) = delete;
    HANDLE get() const { return value_; }
    bool valid() const { return value_ && value_ != INVALID_HANDLE_VALUE; }
};
std::string utf8(const std::wstring& s) {
    if (s.empty()) return {};
    int n = WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, s.data(), static_cast<int>(s.size()), nullptr, 0, nullptr, nullptr);
    if (!n) throw Failure("invalid_unicode", "Cannot encode Unicode string");
    std::string out(n, '\0');
    WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, s.data(), static_cast<int>(s.size()), out.data(), n, nullptr, nullptr);
    return out;
}
std::string json(const std::string& s) {
    std::ostringstream o; o << '"';
    for (unsigned char c : s) {
        switch (c) {
        case '"': o << "\\\""; break;
        case '\\': o << "\\\\"; break;
        case '\n': o << "\\n"; break;
        case '\r': o << "\\r"; break;
        case '\t': o << "\\t"; break;
        default:
            if (c < 32) o << "\\u00" << std::hex << std::setw(2) << std::setfill('0') << unsigned(c) << std::dec;
            else o << char(c);
        }
    }
    return o.str() + '"';
}
std::string hexHr(HRESULT hr) { std::ostringstream s; s << "0x" << std::hex << std::setw(8) << std::setfill('0') << static_cast<std::uint32_t>(hr); return s.str(); }
void require(HRESULT hr, const char* code, const char* what) { if (FAILED(hr)) throw Failure(code, std::string(what) + ": " + hexHr(hr)); }
void winCheck(bool result, const char* code, const char* what) { if (!result) throw Failure(code, std::string(what) + ": Win32 " + std::to_string(GetLastError())); }
double nowMs() { return std::chrono::duration<double, std::milli>(Clock::now().time_since_epoch()).count(); }
std::wstring modulePath() {
    std::vector<wchar_t> buf(32768); DWORD n = GetModuleFileNameW(nullptr, buf.data(), static_cast<DWORD>(buf.size()));
    if (!n || n >= buf.size()) throw Failure("path_invalid", "Cannot determine broker absolute path");
    return std::wstring(buf.data(), n);
}
std::wstring parentPath(const std::wstring& path) { return path.substr(0, path.find_last_of(L"\\/")); }
std::wstring sourcePath() { return parentPath(modulePath()) + L"\\" + ipc::kSourceFileName; }
bool equalPath(const std::wstring& a, const std::wstring& b) { return CompareStringOrdinal(a.c_str(), -1, b.c_str(), -1, TRUE) == CSTR_EQUAL; }
bool pathExists(const std::wstring& p) { DWORD a = GetFileAttributesW(p.c_str()); return a != INVALID_FILE_ATTRIBUTES && !(a & FILE_ATTRIBUTE_DIRECTORY); }
std::wstring comKey() { return std::wstring(L"Software\\Classes\\CLSID\\") + ipc::kSourceClsidString; }
std::wstring registeredPath() {
    HKEY key = nullptr;
    if (RegOpenKeyExW(HKEY_LOCAL_MACHINE, (comKey() + L"\\InprocServer32").c_str(), 0, KEY_READ | KEY_WOW64_64KEY, &key) != ERROR_SUCCESS) return {};
    DWORD type = 0, count = 0; LONG rc = RegQueryValueExW(key, nullptr, nullptr, &type, nullptr, &count);
    if (rc != ERROR_SUCCESS || type != REG_SZ || count < sizeof(wchar_t) || count > 65536) { RegCloseKey(key); return {}; }
    std::vector<wchar_t> buf(count / sizeof(wchar_t) + 1, 0);
    rc = RegQueryValueExW(key, nullptr, nullptr, &type, reinterpret_cast<BYTE*>(buf.data()), &count); RegCloseKey(key);
    if (rc != ERROR_SUCCESS || type != REG_SZ || count % sizeof(wchar_t) || buf[count / sizeof(wchar_t) - 1] != 0) return {};
    return std::wstring(buf.data());
}
bool keyExists() {
    HKEY key = nullptr; LONG rc = RegOpenKeyExW(HKEY_LOCAL_MACHINE, comKey().c_str(), 0, KEY_READ | KEY_WOW64_64KEY, &key);
    if (key) RegCloseKey(key); return rc == ERROR_SUCCESS;
}
// Fail closed. An installer must place the broker and DLL in a protected tree;
// this development helper neither elevates nor stages executable code itself.
bool privilegedSid(PSID sid) {
    if (IsWellKnownSid(sid, WinLocalSystemSid) || IsWellKnownSid(sid, WinBuiltinAdministratorsSid)) return true;
    PSID trusted = nullptr; bool yes = false;
    if (ConvertStringSidToSidW(L"S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464", &trusted)) { yes = EqualSid(sid, trusted) != FALSE; LocalFree(trusted); }
    return yes;
}
bool protectedAcl(const std::wstring& path) {
    DWORD attr = GetFileAttributesW(path.c_str());
    if (attr == INVALID_FILE_ATTRIBUTES || (attr & FILE_ATTRIBUTE_REPARSE_POINT)) return false;
    PSID owner = nullptr; PACL dacl = nullptr; PSECURITY_DESCRIPTOR sd = nullptr;
    DWORD rc = GetNamedSecurityInfoW(path.c_str(), SE_FILE_OBJECT, OWNER_SECURITY_INFORMATION | DACL_SECURITY_INFORMATION, &owner, nullptr, &dacl, nullptr, &sd);
    if (rc != ERROR_SUCCESS) return false;
    bool okay = owner && privilegedSid(owner) && dacl;
    constexpr DWORD writes = FILE_WRITE_DATA | FILE_APPEND_DATA | FILE_WRITE_EA | FILE_WRITE_ATTRIBUTES | FILE_DELETE_CHILD | DELETE | WRITE_DAC | WRITE_OWNER | GENERIC_WRITE | GENERIC_ALL;
    for (DWORD i = 0; okay && i < dacl->AceCount; ++i) {
        void* ace = nullptr; if (!GetAce(dacl, i, &ace)) { okay = false; break; }
        auto header = static_cast<ACE_HEADER*>(ace);
        if (header->AceFlags & INHERIT_ONLY_ACE) continue;
        if (header->AceType == ACCESS_ALLOWED_ACE_TYPE) {
            auto allow = static_cast<ACCESS_ALLOWED_ACE*>(ace);
            if ((allow->Mask & writes) && !privilegedSid(&allow->SidStart)) okay = false;
        } else if (header->AceType != ACCESS_DENIED_ACE_TYPE && header->AceType != SYSTEM_AUDIT_ACE_TYPE) okay = false;
    }
    if (sd) LocalFree(sd); return okay;
}
bool protectedInstall() {
    PWSTR known = nullptr;
    if (FAILED(SHGetKnownFolderPath(FOLDERID_ProgramFiles, KF_FLAG_DEFAULT, nullptr, &known))) return false;
    std::wstring programFiles(known); CoTaskMemFree(known);
    std::wstring root = programFiles + L"\\BelkaAvatarCam\\native";
    std::wstring exe = modulePath(), dir = parentPath(exe);
    if (!equalPath(exe.substr(exe.find_last_of(L"\\/") + 1), ipc::kBrokerFileName)) return false;
    if (!equalPath(dir, root)) return false; // v1: one fixed protected install location
    if (!protectedAcl(programFiles) || !protectedAcl(programFiles + L"\\BelkaAvatarCam") || !protectedAcl(root)) return false;
    for (std::size_t p = root.size() + 1; p <= dir.size(); ++p) if (p == dir.size() || dir[p] == L'\\') if (!protectedAcl(dir.substr(0, p))) return false;
    return protectedAcl(exe) && protectedAcl(sourcePath());
}
// FrameServer runs as LocalService, so same-user direct-DLL tests do not prove
// access to this broker's process/token. Add only the two query rights needed
// for server-identity verification, to these runtime objects only.
void grantLocalServiceQuery(HANDLE object,DWORD rights) {
    PSID localService=nullptr;
    winCheck(ConvertStringSidToSidW(L"S-1-5-19",&localService)!=FALSE,"identity_access_failed","Cannot create LocalService SID");
    PACL oldAcl=nullptr,newAcl=nullptr;PSECURITY_DESCRIPTOR descriptor=nullptr;
    DWORD result=GetSecurityInfo(object,SE_KERNEL_OBJECT,DACL_SECURITY_INFORMATION,nullptr,nullptr,&oldAcl,nullptr,&descriptor);
    if(result!=ERROR_SUCCESS||!oldAcl){LocalFree(localService);if(descriptor)LocalFree(descriptor);throw Failure("identity_access_failed","Cannot read non-null own runtime DACL");}
    EXPLICIT_ACCESSW entry{};entry.grfAccessPermissions=rights;entry.grfAccessMode=GRANT_ACCESS;entry.grfInheritance=NO_INHERITANCE;
    BuildTrusteeWithSidW(&entry.Trustee,localService);
    result=SetEntriesInAclW(1,&entry,oldAcl,&newAcl);
    if(result==ERROR_SUCCESS)result=SetSecurityInfo(object,SE_KERNEL_OBJECT,DACL_SECURITY_INFORMATION,nullptr,nullptr,newAcl,nullptr);
    DWORD effective=0;TRUSTEEW trustee{};BuildTrusteeWithSidW(&trustee,localService);
    if(result==ERROR_SUCCESS)result=GetEffectiveRightsFromAclW(newAcl,&trustee,&effective);
    if(newAcl)LocalFree(newAcl);LocalFree(descriptor);LocalFree(localService);
    if(result!=ERROR_SUCCESS||(effective&rights)!=rights)throw Failure("identity_access_failed","Cannot grant minimum LocalService identity query rights; error "+std::to_string(result));
}
void allowFrameServerIdentityQueries() {
    Handle process(OpenProcess(READ_CONTROL|WRITE_DAC|PROCESS_QUERY_LIMITED_INFORMATION,FALSE,GetCurrentProcessId()));
    winCheck(process.valid(),"identity_access_failed","Cannot inspect own broker process ACL");
    HANDLE rawToken=nullptr;
    winCheck(OpenProcessToken(GetCurrentProcess(),TOKEN_QUERY|READ_CONTROL|WRITE_DAC,&rawToken)!=FALSE,"identity_access_failed","Cannot inspect own broker token ACL");
    Handle token(rawToken);
    grantLocalServiceQuery(process.get(),PROCESS_QUERY_LIMITED_INFORMATION);
    grantLocalServiceQuery(token.get(),TOKEN_QUERY);
}

std::wstring currentOwnerSid() {
 HANDLE raw=nullptr;winCheck(OpenProcessToken(GetCurrentProcess(),TOKEN_QUERY,&raw)!=FALSE,"identity_failed","OpenProcessToken");
 Handle token(raw);DWORD count=0;GetTokenInformation(raw,TokenUser,nullptr,0,&count);std::vector<BYTE> buffer(count);
 winCheck(GetTokenInformation(raw,TokenUser,buffer.data(),count,&count)!=FALSE,"identity_failed","TokenUser");
 PWSTR sid=nullptr;winCheck(ConvertSidToStringSidW(reinterpret_cast<TOKEN_USER*>(buffer.data())->User.Sid,&sid)!=FALSE,"identity_failed","SID conversion");
 std::wstring result(sid);LocalFree(sid);return result;
}
using CreateCamera = HRESULT (WINAPI*)(MFVirtualCameraType, MFVirtualCameraLifetime, MFVirtualCameraAccess, LPCWSTR, LPCWSTR, const GUID*, ULONG, IMFVirtualCamera**);
class CameraApi {
    HMODULE module_ = nullptr;
public:
    CreateCamera create = nullptr;
    CameraApi() { module_ = LoadLibraryExW(L"mfsensorgroup.dll", nullptr, LOAD_LIBRARY_SEARCH_SYSTEM32); if (module_) create = reinterpret_cast<CreateCamera>(GetProcAddress(module_, "MFCreateVirtualCamera")); }
    ~CameraApi() { if (module_) FreeLibrary(module_); }
    ComPtr<IMFVirtualCamera> make() {
        if (!create) throw Failure("unsupported_platform", "Native software cameras require Windows 11 build 22000 or later");
        ComPtr<IMFVirtualCamera> camera;
        require(create(MFVirtualCameraType_SoftwareCameraSource, MFVirtualCameraLifetime_Session, MFVirtualCameraAccess_CurrentUser,
            ipc::kCameraFriendlyName, ipc::kSourceClsidString, nullptr, 0, &camera), "camera_unavailable", "MFCreateVirtualCamera failed");
        DWORD ownerSession=0; winCheck(ProcessIdToSessionId(GetCurrentProcessId(),&ownerSession)!=FALSE && ownerSession!=0,"identity_failed","Desktop session required");
        const auto ownerSid=currentOwnerSid();
        require(camera->SetString(ipc::kOwnerSidAttribute,ownerSid.c_str()),"identity_failed","Cannot set camera owner SID");
        require(camera->SetUINT32(ipc::kOwnerSessionAttribute,ownerSession),"identity_failed","Cannot set camera owner session");
        return camera;
    }
};
struct MediaRuntime {
    MediaRuntime() { require(CoInitializeEx(nullptr, COINIT_MULTITHREADED), "runtime_load_failed", "CoInitializeEx failed"); HRESULT hr = MFStartup(MF_VERSION, MFSTARTUP_FULL); if (FAILED(hr)) { CoUninitialize(); require(hr, "runtime_load_failed", "MFStartup failed"); } }
    ~MediaRuntime() { MFShutdown(); CoUninitialize(); }
};
std::array<std::uint8_t, 16> uuidBytes(const std::string& s) {
    if (s.size() != 36) throw Failure("invalid_arguments", "Session and request IDs must be nonzero UUIDs");
    std::array<std::uint8_t, 16> out{}; std::size_t n = 0; int high = -1; bool any = false;
    for (std::size_t i = 0; i < s.size(); ++i) {
        if (i == 8 || i == 13 || i == 18 || i == 23) { if (s[i] != '-') throw Failure("invalid_arguments", "Malformed UUID"); continue; }
        char c = s[i]; int v = c >= '0' && c <= '9' ? c - '0' : c >= 'a' && c <= 'f' ? c - 'a' + 10 : c >= 'A' && c <= 'F' ? c - 'A' + 10 : -1;
        if (v < 0) throw Failure("invalid_arguments", "Malformed UUID");
        if (high < 0) high = v; else { out[n++] = static_cast<std::uint8_t>((high << 4) | v); any |= out[n - 1] != 0; high = -1; }
    }
    if (!any || n != 16) throw Failure("invalid_arguments", "UUID must be nonzero"); return out;
}
std::string normalizeUuid(std::string s) { uuidBytes(s); std::transform(s.begin(), s.end(), s.begin(), [](unsigned char c) { return static_cast<char>(c >= 'A' && c <= 'F' ? c + 32 : c); }); return s; }
std::string newUuid() { GUID id{}; require(CoCreateGuid(&id), "runtime_load_failed", "Cannot generate request UUID"); wchar_t text[40]{}; StringFromGUID2(id, text, 40); return normalizeUuid(utf8(std::wstring(text + 1, 36))); }
struct Options { std::string action = "session", session, request; std::uint32_t width = 640, height = 360, fps = 15, bufferMs = 0, timeoutMs = 10000, reportMs = 1000; bool simulate = false; };
std::uint32_t decimal(const std::wstring& s) {
    if (s.empty()) throw Failure("invalid_arguments", "Expected unsigned integer"); std::uint64_t n = 0;
    for (wchar_t c : s) { if (c < L'0' || c > L'9') throw Failure("invalid_arguments", "Expected unsigned integer"); n = n * 10 + c - L'0'; if (n > UINT32_MAX) throw Failure("invalid_arguments", "Integer outside supported range"); }
    return static_cast<std::uint32_t>(n);
}
void geometry(std::uint32_t w, std::uint32_t h, std::uint32_t stride, std::uint32_t bytes) {
    if (w < 2 || h < 2 || w > ipc::kMaxWidth || h > ipc::kMaxHeight || (w & 1) || (h & 1) || stride != w * 4 || bytes != stride * h || bytes > ipc::kMaxPayloadBytes)
        throw Failure("protocol_error", "BGRA8 requires even bounded dimensions, tight stride, and an exact complete payload");
}
Options arguments(int argc, wchar_t** argv) {
    Options o; bool action = false, hasSession = false;
    for (int i = 1; i < argc; ++i) {
        std::wstring key(argv[i]);
        if (key == L"--probe" || key == L"--install" || key == L"--uninstall") { if (action || argc != 2) throw Failure("invalid_arguments", "Probe/install/uninstall must be used alone"); o.action = utf8(key.substr(2)); action = true; continue; }
        if (key == L"--simulate") { o.simulate = true; continue; }
        if (i + 1 >= argc) throw Failure("invalid_arguments", "Missing option value"); std::wstring value(argv[++i]);
        if (key == L"--session") { o.session = normalizeUuid(utf8(value)); hasSession = true; }
        else if (key == L"--request-id") o.request = normalizeUuid(utf8(value));
        else if (key == L"--width") o.width = decimal(value);
        else if (key == L"--height") o.height = decimal(value);
        else if (key == L"--fps") o.fps = decimal(value);
        else if (key == L"--buffer-ms") o.bufferMs = decimal(value);
        else if (key == L"--first-frame-timeout-ms") o.timeoutMs = decimal(value);
        else if (key == L"--report-interval-ms") o.reportMs = decimal(value);
        else throw Failure("invalid_arguments", "Unknown argument: " + utf8(key));
    }
    if (o.action != "session") return o;
    if (!hasSession) throw Failure("invalid_arguments", "--session is required"); if (o.request.empty()) o.request = newUuid();
    geometry(o.width, o.height, o.width * 4, o.width * o.height * 4);
    if (o.fps < 1 || o.fps > 30 || (o.bufferMs != 0 && o.bufferMs != 100 && o.bufferMs != 200) || o.timeoutMs < 100 || o.timeoutMs > 60000 || o.reportMs < 100 || o.reportMs > 5000)
        throw Failure("invalid_arguments", "fps 1..30; buffer-ms 0/100/200; timeout 100..60000; report 100..5000 required"); return o;
}
struct Frame { std::uint32_t sequence = 0; std::uint64_t captured = 0; double arrived = 0; std::vector<std::uint8_t> payload; };
struct Queue {
    std::deque<std::shared_ptr<Frame>> pending; std::shared_ptr<Frame> last;
    std::uint64_t dropped = 0, rejected = 0; bool seen = false; std::uint32_t sequence = 0; std::uint64_t captured = 0;
    void enqueue(std::shared_ptr<Frame> frame) {
        if (seen && (frame->sequence <= sequence || frame->captured < captured)) { ++rejected; return; }
        seen = true; sequence = frame->sequence; captured = frame->captured; pending.push_back(std::move(frame));
        if (pending.size() > ipc::kMaxPendingFrames) { pending.pop_front(); ++dropped; }
    }
    bool select(double cutoff) {
        std::size_t n = 0; while (n < pending.size() && pending[n]->arrived <= cutoff) ++n;
        if (!n) return false; last = pending[n - 1]; dropped += n - 1;
        for (std::size_t i = 0; i < n; ++i) pending.pop_front(); return true;
    }
    std::size_t retained() const { std::size_t n = last ? last->payload.size() : 0; for (const auto& f : pending) n += f->payload.size(); return n; }
};
struct Shared {
    std::mutex mutex; std::shared_ptr<Frame> published; std::uint64_t count = 0;
    std::atomic<std::uint64_t> delivered{0}; std::atomic<bool> pipeFailure{false};
    HANDLE stop = nullptr; Options options; std::array<std::uint8_t, 16> session{};
};
struct Io {
    OVERLAPPED ov{}; std::vector<std::uint8_t> data;
    explicit Io(std::size_t count) : data(count) { ov.hEvent = CreateEventW(nullptr, TRUE, FALSE, nullptr); if (!ov.hEvent) throw Failure("pipe_unavailable", "Cannot allocate pipe I/O event"); }
    ~Io() { CloseHandle(ov.hEvent); }
};
// Every overlapped operation owns its buffers. If cancellation itself cannot
// finish within 500ms, retain that one operation until process exit and fail
// the worker, rather than leaving stack buffers in use or hanging shutdown.
bool completeIo(HANDLE pipe, std::unique_ptr<Io>& io, Shared& shared, DWORD& bytes) {
    HANDLE waits[] = {shared.stop, io->ov.hEvent};
    DWORD result = WaitForMultipleObjects(2, waits, FALSE, ipc::kIoTimeoutMs);
    if (result != WAIT_OBJECT_0 + 1) {
        CancelIoEx(pipe, &io->ov);
        if (WaitForSingleObject(io->ov.hEvent, 500) != WAIT_OBJECT_0) { io.release(); shared.pipeFailure = true; SetEvent(shared.stop); }
        return false;
    }
    return GetOverlappedResult(pipe, &io->ov, &bytes, FALSE) != FALSE;
}
bool transfer(HANDLE pipe, void* buffer, std::size_t count, bool write, Shared& shared) {
    auto data = static_cast<std::uint8_t*>(buffer);
    while (count && WaitForSingleObject(shared.stop, 0) == WAIT_TIMEOUT) {
        DWORD chunk = static_cast<DWORD>((std::min)(count, std::size_t(65536))), bytes = 0; auto io = std::make_unique<Io>(chunk);
        if (write) std::memcpy(io->data.data(), data, chunk);
        BOOL done = write ? WriteFile(pipe, io->data.data(), chunk, &bytes, &io->ov) : ReadFile(pipe, io->data.data(), chunk, &bytes, &io->ov);
        if (!done && (GetLastError() != ERROR_IO_PENDING || !completeIo(pipe, io, shared, bytes))) return false;
        if (!bytes || bytes > chunk) return false;
        if (!write) std::memcpy(data, io->data.data(), bytes); data += bytes; count -= bytes;
    }
    return count == 0;
}
class PipeServer {
    Shared& shared_; Handle pipe_; std::thread thread_;
    static HANDLE createPipe() {
        HANDLE raw = nullptr; winCheck(OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &raw) != FALSE, "pipe_unavailable", "OpenProcessToken failed");
        Handle token(raw); DWORD size = 0; GetTokenInformation(token.get(), TokenUser, nullptr, 0, &size); std::vector<BYTE> buf(size);
        winCheck(GetTokenInformation(token.get(), TokenUser, buf.data(), size, &size) != FALSE, "pipe_unavailable", "TokenUser failed");
        PWSTR sid = nullptr; winCheck(ConvertSidToStringSidW(reinterpret_cast<TOKEN_USER*>(buf.data())->User.Sid, &sid) != FALSE, "pipe_unavailable", "SID conversion failed");
        std::wstring sddl = std::wstring(L"O:") + sid + L"D:P(A;;GA;;;" + sid + L")(A;;GA;;;LS)(A;;GA;;;SY)"; LocalFree(sid);
        PSECURITY_DESCRIPTOR sd = nullptr;
        winCheck(ConvertStringSecurityDescriptorToSecurityDescriptorW(sddl.c_str(), SDDL_REVISION_1, &sd, nullptr) != FALSE, "pipe_unavailable", "Pipe DACL failed");
        SECURITY_ATTRIBUTES sa{sizeof(sa), sd, FALSE};
        HANDLE pipe = CreateNamedPipeW(ipc::kPipeName, PIPE_ACCESS_DUPLEX | FILE_FLAG_OVERLAPPED | FILE_FLAG_FIRST_PIPE_INSTANCE,
            PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT | PIPE_REJECT_REMOTE_CLIENTS, 1, 65536, 4096, 0, &sa);
        DWORD error = GetLastError(); LocalFree(sd); SetLastError(error);
        winCheck(pipe != INVALID_HANDLE_VALUE, "pipe_unavailable", "Native pipe is already owned or unavailable"); return pipe;
    }
    void work() noexcept {
        try {
            while (WaitForSingleObject(shared_.stop, 0) == WAIT_TIMEOUT) {
                auto connection = std::make_unique<Io>(0); DWORD unused = 0; BOOL connected = ConnectNamedPipe(pipe_.get(), &connection->ov);
                if (!connected) {
                    DWORD error = GetLastError();
                    if (error != ERROR_PIPE_CONNECTED && (error != ERROR_IO_PENDING || !completeIo(pipe_.get(), connection, shared_, unused))) { DisconnectNamedPipe(pipe_.get()); continue; }
                }
                bool outstanding = false; std::uint32_t lastSent = 0;
                while (WaitForSingleObject(shared_.stop, 0) == WAIT_TIMEOUT) {
                    ipc::Request request{}; if (!transfer(pipe_.get(), &request, sizeof(request), false, shared_)) break;
                    bool wildcard = request.width == 0 && request.height == 0;
                    bool validGeometry = wildcard || (request.width >= 2 && request.height >= 2 && request.width <= ipc::kMaxWidth && request.height <= ipc::kMaxHeight && !(request.width & 1) && !(request.height & 1));
                    if (std::memcmp(request.magic, "BVR1", 4) || request.version != ipc::kVersion || (request.flags & ~ipc::kRequestAckValid) || request.reserved || !validGeometry || (!(request.flags & ipc::kRequestAckValid) && request.ackSequence)) break;
                    if (request.flags & ipc::kRequestAckValid) { if (!outstanding || request.ackSequence != lastSent) break; ++shared_.delivered; }
                    outstanding = false;
                    ipc::Response response{}; std::memcpy(response.magic, "BVS1", 4); response.version = ipc::kVersion; response.headerBytes = sizeof(response);
                    response.width = shared_.options.width; response.height = shared_.options.height; response.stride = shared_.options.width * 4; std::memcpy(response.session, shared_.session.data(), 16);
                    std::shared_ptr<Frame> frame;
                    { std::lock_guard<std::mutex> lock(shared_.mutex); frame = shared_.published; response.publishedCount = shared_.count; }
                    if (!wildcard && (request.width != response.width || request.height != response.height)) response.status = ipc::Status::GeometryMismatch;
                    else if (!frame) response.status = ipc::Status::NoFrame;
                    else { response.status = ipc::Status::Frame; response.sequence = frame->sequence; response.capturedAtUs = frame->captured; response.payloadBytes = static_cast<std::uint32_t>(frame->payload.size()); }
                    if (!transfer(pipe_.get(), &response, sizeof(response), true, shared_)) break;
                    if (response.status == ipc::Status::Frame) { if (!transfer(pipe_.get(), frame->payload.data(), frame->payload.size(), true, shared_)) break; outstanding = true; lastSent = frame->sequence; }
                }
                CancelIoEx(pipe_.get(), nullptr); DisconnectNamedPipe(pipe_.get());
            }
        } catch (...) { shared_.pipeFailure = true; SetEvent(shared_.stop); }
    }
public:
    // Reserve the only instance without serving clients until the installation is verified.
    explicit PipeServer(Shared& shared) : shared_(shared), pipe_(createPipe()) {}
    void start() { thread_ = std::thread([this] { work(); }); }
    void stopServing() {
        if (!thread_.joinable()) return;
        SetEvent(shared_.stop);
        CancelIoEx(pipe_.get(), nullptr);
        thread_.join();
    }
    ~PipeServer() { stopServing(); }
};
std::uint16_t u16(const std::uint8_t* p) { return static_cast<std::uint16_t>(p[0] | (p[1] << 8)); }
std::uint32_t u32(const std::uint8_t* p) { return std::uint32_t(p[0]) | (std::uint32_t(p[1]) << 8) | (std::uint32_t(p[2]) << 16) | (std::uint32_t(p[3]) << 24); }
std::uint64_t u64(const std::uint8_t* p) { return u32(p) | (std::uint64_t(u32(p + 4)) << 32); }
class Decoder {
    std::array<std::uint8_t, 48> header_{}; std::size_t used_ = 0, payloadUsed_ = 0; std::shared_ptr<Frame> frame_;
    const Options& o_; const std::array<std::uint8_t, 16> session_;
public:
    explicit Decoder(const Options& o) : o_(o), session_(uuidBytes(o.session)) {}
    bool receivingFrame() const { return frame_ != nullptr; }
    bool feed(const std::uint8_t* data, std::size_t size, Queue& queue) {
        while (size) {
            if (!frame_) {
                std::size_t take = (std::min)(size, header_.size() - used_); std::memcpy(header_.data() + used_, data, take); data += take; size -= take; used_ += take;
                if (used_ < header_.size()) continue; auto h = header_.data();
                if (std::memcmp(h, "BVC1", 4) || h[4] != 1 || h[7] || std::memcmp(h + 8, session_.data(), 16)) throw Failure("protocol_error", "Invalid header magic, version, reserved byte, or session UUID");
                if (h[5] == 2) {
                    if (h[6] || std::any_of(h + 24, h + 48, [](std::uint8_t b) { return b != 0; })) throw Failure("protocol_error", "STOP must contain zero metadata and no payload"); used_ = 0; return true;
                }
                if (h[5] != 1 || h[6] != 1) throw Failure("protocol_error", "Only complete BGRA8 frames are supported");
                geometry(u16(h + 28), u16(h + 30), u32(h + 32), u32(h + 36));
                if (u16(h + 28) != o_.width || u16(h + 30) != o_.height) throw Failure("protocol_error", "Frame dimensions differ from opened camera");
                frame_ = std::make_shared<Frame>(); frame_->sequence = u32(h + 24); frame_->captured = u64(h + 40); frame_->payload.resize(u32(h + 36)); payloadUsed_ = 0;
            }
            std::size_t take = (std::min)(size, frame_->payload.size() - payloadUsed_); std::memcpy(frame_->payload.data() + payloadUsed_, data, take); data += take; size -= take; payloadUsed_ += take;
            if (payloadUsed_ == frame_->payload.size()) {
                for (std::size_t i = 3; i < frame_->payload.size(); i += 4) if (frame_->payload[i] != 255) throw Failure("protocol_error", "Native BGRA8 frames must be fully opaque");
                frame_->arrived = nowMs(); queue.enqueue(std::move(frame_)); used_ = 0; payloadUsed_ = 0;
            }
        }
        return false;
    }
    void finish() const { if (used_ || frame_) throw Failure("protocol_error", "stdin ended inside a packet"); }
};
std::atomic<HANDLE> consoleStop{nullptr};
BOOL WINAPI control(DWORD kind) {
    if (kind == CTRL_C_EVENT || kind == CTRL_BREAK_EVENT || kind == CTRL_CLOSE_EVENT || kind == CTRL_SHUTDOWN_EVENT) { HANDLE stop = consoleStop.load(); if (stop) SetEvent(stop); return TRUE; } return FALSE;
}
class Receipts {
    const Options& o_;
public:
    explicit Receipts(const Options& o) : o_(o) {}
    void emit(const std::string& event, const std::string& fields = {}) const {
        std::cout << "{\"event\":" << json(event) << ",\"protocolVersion\":1,\"sessionId\":" << json(o_.session) << ",\"requestId\":" << json(o_.request)
            << ",\"evidence\":" << json(o_.simulate ? "simulated" : "realOS") << ",\"pid\":" << GetCurrentProcessId() << ",\"monotonicMs\":" << std::fixed << std::setprecision(3) << nowMs()
            << ",\"backend\":" << json(o_.simulate ? "simulated" : "native-mf") << fields << "}\n" << std::flush;
    }
};
void probe() {
    CameraApi api; std::wstring path = registeredPath(), expected = sourcePath(); bool secure = protectedInstall(), matches = !path.empty() && equalPath(path, expected);
    bool installed = secure && matches && pathExists(expected);
    std::string reason = !api.create ? "unsupported_platform" : !secure ? "installer_required" : !installed ? "registration_required" : "";
    std::cout << "{\"event\":\"probe\",\"protocolVersion\":1,\"backend\":\"native-mf\",\"evidence\":\"readonly\",\"installed\":" << (installed ? "true" : "false")
        << ",\"supported\":" << (api.create ? "true" : "false") << ",\"registeredPath\":" << (path.empty() ? "null" : json(utf8(path))) << ",\"installPath\":" << json(utf8(expected))
        << ",\"cameraName\":\"Belka Avatar Cam Windows Virtual Camera\",\"protectedInstallLocation\":" << (secure ? "true" : "false")
        << ",\"registrationRequired\":" << (installed ? "false" : "true") << ",\"sourceDllExists\":" << (pathExists(expected) ? "true" : "false");
    if (!reason.empty()) std::cout << ",\"reason\":" << json(reason); std::cout << "}\n";
}
void install() {
    if (!protectedInstall()) throw Failure("installer_required", "Install broker and source DLL in a protected administrator-owned Program Files\\BelkaAvatarCam\\native tree first; development paths are refused");
    std::wstring expected = sourcePath(), existing = registeredPath();
    if (keyExists() && (existing.empty() || !equalPath(existing, expected))) throw Failure("registration_conflict", "Own CLSID has an unexpected registration; refusing overwrite");
    HKEY key = nullptr;
    LONG rc = RegCreateKeyExW(HKEY_LOCAL_MACHINE, (comKey() + L"\\InprocServer32").c_str(), 0, nullptr, 0, KEY_SET_VALUE | KEY_WOW64_64KEY, nullptr, &key, nullptr);
    if (rc != ERROR_SUCCESS) throw Failure("installation_denied", "Administrator installer approval is required; registry error " + std::to_string(rc));
    rc = RegSetValueExW(key, nullptr, 0, REG_SZ, reinterpret_cast<const BYTE*>(expected.c_str()), static_cast<DWORD>((expected.size() + 1) * sizeof(wchar_t)));
    const wchar_t both[] = L"Both";
    if (rc == ERROR_SUCCESS) rc = RegSetValueExW(key, L"ThreadingModel", 0, REG_SZ, reinterpret_cast<const BYTE*>(both), sizeof(both)); RegCloseKey(key);
    if (rc != ERROR_SUCCESS) throw Failure("installation_failed", "Cannot write own COM registration: " + std::to_string(rc));
    std::cout << "{\"event\":\"installed\",\"cameraCreated\":false,\"sourcePath\":" << json(utf8(expected)) << "}\n";
}
void uninstall() {
    if (!protectedInstall()) throw Failure("installer_required", "Uninstallation must use the protected installed broker");
    std::wstring existing = registeredPath();
    if (existing.empty() || !equalPath(existing, sourcePath())) throw Failure("registration_conflict", "Own registered DLL path differs or is missing; refusing removal");
    MediaRuntime runtime; CameraApi api; auto camera = api.make();
    HRESULT hr = camera->Remove(); camera->Shutdown(); require(hr, "uninstall_failed", "Cannot remove own current-user camera");
    HKEY parent = nullptr; LONG rc = RegOpenKeyExW(HKEY_LOCAL_MACHINE, L"Software\\Classes\\CLSID", 0, KEY_WRITE | KEY_WOW64_64KEY, &parent);
    if (rc != ERROR_SUCCESS) throw Failure("uninstall_failed", "Administrator approval is required to remove own COM registration");
    rc = RegDeleteTreeW(parent, ipc::kSourceClsidString); RegCloseKey(parent);
    if (rc != ERROR_SUCCESS) throw Failure("uninstall_failed", "Cannot remove own COM key: " + std::to_string(rc));
    std::cout << "{\"event\":\"uninstalled\",\"scope\":\"currentUser\",\"filesRemoved\":false}\n";
}
int session(const Options& o) {
    Receipts receipts(o); Queue queue; std::uint64_t sent = 0, unique = 0, repeated = 0; double started = nowMs(); std::string reason = "stopped"; int code = 0;
    Handle stop(CreateEventW(nullptr, TRUE, FALSE, nullptr)); winCheck(stop.valid(), "runtime_load_failed", "Cannot allocate stop event");
    Shared shared; shared.stop = stop.get(); shared.options = o; shared.session = uuidBytes(o.session);
    std::unique_ptr<PipeServer> server; std::unique_ptr<MediaRuntime> runtime; std::unique_ptr<CameraApi> api; ComPtr<IMFVirtualCamera> camera;
    consoleStop = stop.get(); SetConsoleCtrlHandler(control, TRUE);
    auto counters = [&] {
        std::uint64_t delivered = shared.delivered.load();
        return std::string(",\"sentFrames\":") + std::to_string(sent) + ",\"newFrames\":" + std::to_string(unique) + ",\"repeatedFrames\":" + std::to_string(repeated)
            + ",\"lastSequence\":" + (queue.last ? std::to_string(queue.last->sequence) : "null") + ",\"consumerDelivered\":" + std::to_string(delivered)
            + ",\"deliveredToMediaSource\":" + std::to_string(delivered) + ",\"deliveryStage\":\"broker_published\",\"receiverVerified\":false";
    };
    try {
        std::string config = ",\"width\":" + std::to_string(o.width) + ",\"height\":" + std::to_string(o.height) + ",\"fps\":" + std::to_string(o.fps) + ",\"bufferMs\":" + std::to_string(o.bufferMs);
        receipts.emit("helper_started", ",\"platform\":\"win32\",\"architecture\":\"x64\",\"maxPendingFrames\":8" + config);
        // MFCreateVirtualCamera can reopen the current user's existing device.
        // A second producer must lose the pipe race before it can acquire or stop that device.
        server = std::make_unique<PipeServer>(shared);
        allowFrameServerIdentityQueries();
        if (!o.simulate) {
            if (!protectedInstall() || !equalPath(registeredPath(), sourcePath())) throw Failure("registration_required", "Use the protected Belka installer to register the native component first");
            runtime = std::make_unique<MediaRuntime>(); api = std::make_unique<CameraApi>(); camera = api->make();
        }
        server->start();
        if (camera) require(camera->Start(nullptr), "camera_unavailable", "Cannot start native camera; check camera privacy and installed component");
        receipts.emit("device_opened", ",\"device\":" + json(o.simulate ? "simulation://native-broker" : "Belka Avatar Cam Windows Virtual Camera") + ",\"versions\":{},\"frameServerAccess\":{\"processQueryLimited\":true,\"tokenQuery\":true,\"scope\":\"own_runtime_objects\"}" + config);
        HANDLE input = GetStdHandle(STD_INPUT_HANDLE); DWORD type = GetFileType(input);
        if (input == INVALID_HANDLE_VALUE || !input || (type != FILE_TYPE_PIPE && type != FILE_TYPE_DISK)) throw Failure("input_error", "Binary BVC1 input must be redirected from a pipe or file");
        Decoder decoder(o); std::array<std::uint8_t, 65536> chunk{}; double ready = nowMs(), next = ready, report = ready + o.reportMs; bool finished = false;
        while (WaitForSingleObject(stop.get(), 0) == WAIT_TIMEOUT) {
            DWORD available = 0;
            if (type == FILE_TYPE_PIPE) {
                if (!PeekNamedPipe(input, nullptr, 0, nullptr, &available, nullptr)) {
                    DWORD error = GetLastError();
                    if (error != ERROR_BROKEN_PIPE && error != ERROR_PIPE_NOT_CONNECTED) throw Failure("input_error", "Cannot inspect stdin pipe: " + std::to_string(error));
                    decoder.finish(); reason = "eof"; finished = true;
                }
            } else available = static_cast<DWORD>(chunk.size());
            if (available && !finished) {
                DWORD received = 0, wanted = (std::min)(available, static_cast<DWORD>(chunk.size()));
                if (!ReadFile(input, chunk.data(), wanted, &received, nullptr)) throw Failure("input_error", "Cannot read stdin");
                if (!received) { decoder.finish(); reason = "eof"; finished = true; }
                else if (decoder.feed(chunk.data(), received, queue)) { reason = "stop"; finished = true; }
            }
            if (finished) break;
            double now = nowMs();
            if (!sent && now - ready > o.timeoutMs) throw Failure("first_frame_timeout", "No complete frame arrived before timeout; stop and restart output");
            // Do not repeat a frame just before its successor becomes eligible.
            // Keep servicing stdin and STOP while waiting. Never shift the base clock.
            double wake = next;
            if (queue.last && !queue.pending.empty())
                wake = belka::bufferedDeadline(next, queue.pending.front()->arrived, o.bufferMs, o.fps);
            // A single BGRA frame spans many reads. At zero buffer, finish an
            // in-flight frame before repeating, but never wait for more bytes.
            const bool draining = available && decoder.receivingFrame() && queue.last &&
                queue.pending.empty() && belka::canFinishFrame(next, now, o.bufferMs, o.fps);
            if (now >= wake && !draining) {
                bool fresh = queue.select(now - o.bufferMs);
                if (queue.last) {
                    { std::lock_guard<std::mutex> lock(shared.mutex); shared.published = queue.last; shared.count = ++sent; }
                    if (fresh) ++unique; else ++repeated;
                    if (sent == 1) receipts.emit("first_frame", ",\"sequence\":" + std::to_string(queue.last->sequence) + ",\"capturedAtUs\":" + json(std::to_string(queue.last->captured)) + counters());
                }
                next = (std::max)(next + 1000.0 / o.fps, nowMs());
                wake = next;
            }
            now = nowMs();
            if (now >= report) {
                std::ostringstream fields; fields << counters() << ",\"actualFps\":" << sent * 1000.0 / (std::max)(now - ready, 0.001)
                    << ",\"queue\":{\"pending\":" << queue.pending.size() << ",\"dropped\":" << queue.dropped << ",\"rejected\":" << queue.rejected << ",\"retainedBytes\":" << queue.retained() << '}';
                receipts.emit("frames", fields.str()); report = now + o.reportMs;
            }
            if (!available) WaitForSingleObject(stop.get(), static_cast<DWORD>((std::max)(1.0, (std::min)(5.0, wake - now))));
        }
        if (shared.pipeFailure) throw Failure("pipe_failed", "Native pipe worker failed or did not cancel within its bounded deadline");
        if (!finished) reason = "signal";
    } catch (const Failure& e) {
        reason = e.code; code = 2; std::cerr << e.code << ": " << e.what() << '\n';
        receipts.emit("error", ",\"code\":" + json(e.code) + ",\"message\":\"Native camera output stopped; retry after checking diagnostics.\",\"detail\":" + json(e.what()));
    } catch (const std::exception& e) {
        reason = "output_failed"; code = 2; receipts.emit("error", ",\"code\":\"output_failed\",\"message\":\"Native camera output failed.\",\"detail\":" + json(e.what()));
    }
    SetEvent(stop.get());
    if (server) server->stopServing();
    if (camera) { HRESULT hr = camera->Stop(); HRESULT shutdown = camera->Shutdown(); camera.Reset(); if (FAILED(hr) || FAILED(shutdown)) { reason = "close_failed"; code = 2; } }
    api.reset(); runtime.reset(); consoleStop = nullptr; SetConsoleCtrlHandler(control, FALSE);
    // Keep the exclusive handle until Stop/Shutdown and Media Foundation teardown have returned.
    server.reset();
    receipts.emit("stopped", ",\"reason\":" + json(reason) + counters() + ",\"elapsedMs\":" + std::to_string(nowMs() - started)); return code;
}
} // namespace
int wmain(int argc, wchar_t** argv) {
    try {
        Options o = arguments(argc, argv);
        if (o.action == "probe") { probe(); return 0; }
        if (o.action == "install") { install(); return 0; }
        if (o.action == "uninstall") { uninstall(); return 0; }
        return session(o);
    } catch (const Failure& e) {
        std::cerr << e.code << ": " << e.what() << '\n'; std::cout << "{\"event\":\"error\",\"code\":" << json(e.code) << ",\"message\":" << json(e.what()) << "}\n"; return 2;
    } catch (const std::exception& e) {
        std::cerr << e.what() << '\n'; std::cout << "{\"event\":\"error\",\"code\":\"unexpected_error\",\"message\":" << json(e.what()) << "}\n"; return 2;
    }
}
