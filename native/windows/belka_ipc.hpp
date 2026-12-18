#pragma once
// Internal Windows-only pipe protocol. Numeric fields are little-endian.
// The pipe is byte-mode: read/write exactly sizeof(header), then payloadBytes.
#include <cstdint>
#include <cstddef>
#include <windows.h>

namespace belka::ipc {
inline constexpr wchar_t kPipeName[] = L"\\\\.\\pipe\\BelkaAvatarCam.Native.v1";
inline constexpr wchar_t kSourceFileName[] = L"BelkaAvatarCamSource.dll";
inline constexpr wchar_t kBrokerFileName[] = L"BelkaAvatarCamBroker.exe";
inline constexpr wchar_t kCameraFriendlyName[] = L"Belka Avatar Cam";
inline constexpr wchar_t kSourceClsidString[] = L"{9AD226F6-93D7-4A58-BA43-7F92A591A371}";
inline constexpr GUID kSourceClsid = {0x9ad226f6, 0x93d7, 0x4a58, {0xba, 0x43, 0x7f, 0x92, 0xa5, 0x91, 0xa3, 0x71}};
inline constexpr GUID kOwnerSidAttribute = {0xbc784cf3,0x55a3,0x4f8d,{0x97,0x7b,0xde,0xdb,0x35,0x1a,0xa8,0x31}};
inline constexpr GUID kOwnerSessionAttribute = {0xbc784cf3,0x55a3,0x4f8d,{0x97,0x7b,0xde,0xdb,0x35,0x1a,0xa8,0x32}};
inline constexpr GUID kTestSourceClsid = {0xd973fdf6,0x7623,0x4fbd,{0xa4,0x21,0xdb,0x3f,0x93,0xde,0x75,0x9e}};
inline constexpr std::uint16_t kVersion = 1;
inline constexpr std::uint8_t kRequestAckValid = 1;
inline constexpr std::uint32_t kMaxWidth = 1280;
inline constexpr std::uint32_t kMaxHeight = 720;
inline constexpr std::uint32_t kMaxPayloadBytes = kMaxWidth * kMaxHeight * 4;
inline constexpr std::size_t kMaxPendingFrames = 8;
inline constexpr std::uint32_t kIoTimeoutMs = 1000;

enum class Status : std::uint16_t { NoFrame = 0, Frame = 1, Stopped = 2, GeometryMismatch = 3 };
#pragma pack(push, 1)
struct Request {
    char magic[4];                 // BVR1
    std::uint8_t version;           // 1
    std::uint8_t flags;             // kRequestAckValid only
    std::uint16_t width;             // both width/height zero means any current geometry
    std::uint16_t height;
    std::uint16_t reserved;         // zero
    std::uint32_t ackSequence;      // prior FRAME only, after successful MF sample QueueEvent
};
struct Response {
    char magic[4];                 // BVS1
    std::uint16_t version;          // 1
    Status status;
    std::uint32_t headerBytes;      // 64
    std::uint32_t payloadBytes;     // zero except FRAME
    std::uint32_t width;
    std::uint32_t height;
    std::uint32_t stride;           // width * 4; BGRA8, every alpha byte 255
    std::uint32_t sequence;
    std::uint64_t publishedCount;   // paced broker publications, including repeated frames
    std::uint64_t capturedAtUs;     // sender session clock; NOT receiver clock
    std::uint8_t session[16];       // UUID bytes, textual/network order
};
#pragma pack(pop)
static_assert(sizeof(Request) == 16);
static_assert(sizeof(Response) == 64);
static_assert(offsetof(Response, session) == 48);
// One persistent connection owns one outstanding FRAME response. ACK only after
// the previous response has been accepted by the media-source stream event queue.
// Acknowledgements prove delivery to the media source, never meeting receiver reception.
// NO_FRAME and geometry errors carry no payload; retry NO_FRAME on a paced timer.
// Invalid requests disconnect. Reconnect after a timeout or broker restart.
// Broker accepts local clients only and grants pipe access to its user, LS, SY.
} // namespace belka::ipc