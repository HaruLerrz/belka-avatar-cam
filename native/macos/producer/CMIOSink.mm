#import <Foundation/Foundation.h>
#import <CoreMediaIO/CoreMediaIO.h>
#import <CoreMedia/CoreMedia.h>
#import <CoreVideo/CoreVideo.h>
#include <algorithm>
#include <cstdio>
#include <cstring>
#include <string>
#include <vector>
#include "CMIOSink.h"
#include "CameraIdentity.h"

namespace {
CMIODeviceID camera = 0;
CMIOStreamID sink = 0;
CMSimpleQueueRef queue = nullptr;
CVPixelBufferPoolRef pool = nullptr;
CMVideoFormatDescriptionRef description = nullptr;
std::string stats;
bool started = false;

int fail(char *out, size_t capacity, const char *text, OSStatus status = 0) {
    if (out && capacity) std::snprintf(out, capacity, "%s (OSStatus %d)", text, int(status));
    return -1;
}
bool ids(CMIOObjectID object, CMIOObjectPropertySelector selector, std::vector<CMIOObjectID> &out) {
    CMIOObjectPropertyAddress address{selector, kCMIOObjectPropertyScopeGlobal, kCMIOObjectPropertyElementMain};
    UInt32 bytes = 0, used = 0;
    if (CMIOObjectGetPropertyDataSize(object, &address, 0, nullptr, &bytes) != noErr ||
        bytes == 0 || bytes > 4096 * sizeof(CMIOObjectID) || bytes % sizeof(CMIOObjectID)) return false;
    out.resize(bytes / sizeof(CMIOObjectID));
    if (CMIOObjectGetPropertyData(object, &address, 0, nullptr, bytes, &used, out.data()) != noErr || used > bytes || used % sizeof(CMIOObjectID)) return false;
    out.resize(used / sizeof(CMIOObjectID));
    return true;
}
}

void belka_cmio_close(void) {
    if (started) CMIODeviceStopStream(camera, sink);
    started = false;
    if (queue) {
        // The stream is stopped before reclaiming producer-owned samples still in its one-slot queue.
        while (const void *sample = CMSimpleQueueDequeue(queue)) CFRelease(sample);
        CFRelease(queue); queue = nullptr;
    }
    if (description) { CFRelease(description); description = nullptr; }
    if (pool) { CVPixelBufferPoolRelease(pool); pool = nullptr; }
    camera = 0; sink = 0; stats.clear();
}

int belka_cmio_open(int fps, char *error, size_t capacity) {
    @autoreleasepool {
        belka_cmio_close();
        if (fps < 4 || fps > 24) return fail(error, capacity, "unsupported frame rate");
        std::vector<CMIOObjectID> devices;
        if (!ids(kCMIOObjectSystemObject, kCMIOHardwarePropertyDevices, devices)) return fail(error, capacity, "cannot enumerate camera entries");
        for (CMIOObjectID candidate : devices) {
            CMIOObjectPropertyAddress address{kCMIODevicePropertyDeviceUID, kCMIOObjectPropertyScopeGlobal, kCMIOObjectPropertyElementMain};
            CFStringRef uid = nullptr;
            UInt32 used = 0;
            if (CMIOObjectGetPropertyData(candidate, &address, 0, nullptr, sizeof(uid), &used, &uid) == noErr && uid) {
                bool matches = CFStringCompare(uid, CFSTR(BELKA_DEVICE_UUID), kCFCompareCaseInsensitive) == kCFCompareEqualTo;
                CFRelease(uid);
                if (matches) { camera = candidate; break; }
            }
        }
        if (!camera) return fail(error, capacity, "Belka camera extension is not active; enable it from the Belka app and macOS settings");
        std::vector<CMIOObjectID> streams;
        if (!ids(camera, kCMIODevicePropertyStreams, streams)) { belka_cmio_close(); return fail(error, capacity, "camera has no streams"); }
        for (CMIOStreamID candidate : streams) {
            CMIOObjectPropertyAddress address{kCMIOStreamPropertyDirection, kCMIOObjectPropertyScopeGlobal, kCMIOObjectPropertyElementMain};
            UInt32 direction = 1, used = 0;
            if (CMIOObjectGetPropertyData(candidate, &address, 0, nullptr, sizeof(direction), &used, &direction) == noErr && direction == 0) {
                // Select by direction, never by the order returned by CoreMediaIO.
                if (sink != 0) { belka_cmio_close(); return fail(error, capacity, "ambiguous camera sink streams"); }
                sink = candidate;
            }
        }
        if (!sink) { belka_cmio_close(); return fail(error, capacity, "Belka frame sink is unavailable"); }
        OSStatus status = CMIOStreamCopyBufferQueue(sink, [](CMIOStreamID, void *, void *) {}, nullptr, &queue);
        if (status != noErr || !queue || CMSimpleQueueGetCapacity(queue) > 2) {
            belka_cmio_close(); return fail(error, capacity, "cannot acquire bounded camera queue", status);
        }
        status = CMVideoFormatDescriptionCreate(kCFAllocatorDefault, kCVPixelFormatType_32BGRA,
            BELKA_OUTPUT_WIDTH, BELKA_OUTPUT_HEIGHT, nullptr, &description);
        if (status != noErr) { belka_cmio_close(); return fail(error, capacity, "cannot create BGRA format", status); }
        NSDictionary *attributes = @{
            (id)kCVPixelBufferPixelFormatTypeKey: @(kCVPixelFormatType_32BGRA),
            (id)kCVPixelBufferWidthKey: @(BELKA_OUTPUT_WIDTH),
            (id)kCVPixelBufferHeightKey: @(BELKA_OUTPUT_HEIGHT),
            (id)kCVPixelBufferIOSurfacePropertiesKey: @{}
        };
        status = CVPixelBufferPoolCreate(kCFAllocatorDefault, nullptr, (__bridge CFDictionaryRef)attributes, &pool);
        if (status != kCVReturnSuccess) { belka_cmio_close(); return fail(error, capacity, "cannot create bounded pixel pool", status); }
        // Frame duration is shared by source and sink. Failure is explicit rather than silently running another FPS.
        CMIOObjectPropertyAddress rate{kCMIOStreamPropertyFrameRate, kCMIOObjectPropertyScopeGlobal, kCMIOObjectPropertyElementMain};
        Boolean settable = false;
        if (CMIOObjectIsPropertySettable(sink, &rate, &settable) != noErr || !settable) {
            belka_cmio_close(); return fail(error, capacity, "camera frame rate is not configurable");
        }
        Float64 frameRate = fps;
        status = CMIOObjectSetPropertyData(sink, &rate, 0, nullptr, sizeof(frameRate), &frameRate);
        if (status != noErr) { belka_cmio_close(); return fail(error, capacity, "camera frame rate negotiation failed", status); }
        status = CMIODeviceStartStream(camera, sink);
        if (status != noErr) { belka_cmio_close(); return fail(error, capacity, "Belka producer authorization or stream start failed", status); }
        started = true;
        return 0;
    }
}

int belka_cmio_send(const uint8_t *input, size_t length, int width, int height, char *error, size_t capacity) {
    @autoreleasepool {
        if (!started || !queue || !input || width < 2 || width > 1280 || height < 2 || height > 720 ||
            width % 2 || height % 2 || length != size_t(width) * height * 4) return fail(error, capacity, "invalid BGRA frame or closed stream");
        if (CMSimpleQueueGetCount(queue) >= 1) return 0;
        CVPixelBufferRef image = nullptr;
        NSDictionary *limits = @{(id)kCVPixelBufferPoolAllocationThresholdKey: @4};
        CVReturn status = CVPixelBufferPoolCreatePixelBufferWithAuxAttributes(kCFAllocatorDefault, pool,
            (__bridge CFDictionaryRef)limits, &image);
        if (status == kCVReturnWouldExceedAllocationThreshold) return 0;
        if (status != kCVReturnSuccess || !image) return fail(error, capacity, "pixel pool allocation failed", status);
        status = CVPixelBufferLockBaseAddress(image, 0);
        if (status != kCVReturnSuccess) { CVPixelBufferRelease(image); return fail(error, capacity, "pixel buffer lock failed", status); }
        auto *output = static_cast<uint8_t *>(CVPixelBufferGetBaseAddress(image));
        const size_t stride = CVPixelBufferGetBytesPerRow(image);
        // Fixed camera canvas, explicit aspect-preserving letterbox; source pixels are never cropped.
        const double scale = std::min(double(BELKA_OUTPUT_WIDTH) / width, double(BELKA_OUTPUT_HEIGHT) / height);
        const int fittedW = std::max(1, std::min(BELKA_OUTPUT_WIDTH, int(width * scale)));
        const int fittedH = std::max(1, std::min(BELKA_OUTPUT_HEIGHT, int(height * scale)));
        const int offsetX = (BELKA_OUTPUT_WIDTH - fittedW) / 2, offsetY = (BELKA_OUTPUT_HEIGHT - fittedH) / 2;
        for (int y = 0; y < BELKA_OUTPUT_HEIGHT; ++y) {
            uint8_t *row = output + size_t(y) * stride;
            std::memset(row, 0, stride);
            for (int x = 0; x < BELKA_OUTPUT_WIDTH; ++x) row[x * 4 + 3] = 255;
            if (y < offsetY || y >= offsetY + fittedH) continue;
            const int sy = std::min(height - 1, (y - offsetY) * height / fittedH);
            for (int x = 0; x < fittedW; ++x) {
                const int sx = std::min(width - 1, x * width / fittedW);
                const uint8_t *pixel = input + (size_t(sy) * width + sx) * 4;
                uint8_t *dest = row + (offsetX + x) * 4;
                for (int c = 0; c < 3; ++c) dest[c] = uint16_t(pixel[c]) * pixel[3] / 255;
            }
        }
        CVPixelBufferUnlockBaseAddress(image, 0);
        CMSampleBufferRef sample = nullptr;
        const CMTime hostTime = CMTimeConvertScale(CMClockGetTime(CMClockGetHostTimeClock()), 1000000000, kCMTimeRoundingMethod_Default);
        if (!CMTIME_IS_VALID(hostTime) || hostTime.value < 0) { CVPixelBufferRelease(image); return fail(error, capacity, "host clock unavailable"); }
        const uint64_t now = uint64_t(hostTime.value);
        CMSampleTimingInfo timing{kCMTimeInvalid, CMTimeMake(now, 1000000000), kCMTimeInvalid};
        OSStatus result = CMSampleBufferCreateForImageBuffer(kCFAllocatorDefault, image, true, nullptr, nullptr,
            description, &timing, &sample);
        CVPixelBufferRelease(image);
        if (result != noErr || !sample) return fail(error, capacity, "sample creation failed", result);
        result = CMSimpleQueueEnqueue(queue, sample);
        if (result != noErr) { CFRelease(sample); return 0; }
        // Successful enqueue transfers the +1 sample reference to the CMIO queue/consumer.
        return 1;
    }
}

const char *belka_cmio_stats_json(void) {
    @autoreleasepool {
        stats = "{}";
        if (!sink) return stats.c_str();
        constexpr UInt32 selector = (UInt32('b') << 24) | (UInt32('s') << 16) | (UInt32('t') << 8) | UInt32('a');
        CMIOObjectPropertyAddress address{selector, kCMIOObjectPropertyScopeGlobal, kCMIOObjectPropertyElementMain};
        CFStringRef value = nullptr;
        UInt32 used = 0;
        if (CMIOObjectGetPropertyData(sink, &address, 0, nullptr, sizeof(value), &used, &value) != noErr || !value) return stats.c_str();
        if (CFGetTypeID(value) == CFStringGetTypeID() && CFStringGetLength(value) <= 4096) {
            char text[8192]{};
            if (CFStringGetCString(value, text, sizeof(text), kCFStringEncodingUTF8)) stats = text;
        }
        CFRelease(value);
        return stats.c_str();
    }
}
