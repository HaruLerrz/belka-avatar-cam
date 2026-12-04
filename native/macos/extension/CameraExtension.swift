// Independent implementation of Apple's documented CoreMediaIO extension interfaces.
// No OBS identifiers, binary, driver, protocol, or source implementation is embedded here.
import Foundation
import CoreMediaIO
import CoreMedia
import CoreVideo
import CoreAudio
import Security
import Darwin

let belkaStatsProperty = CMIOExtensionProperty(rawValue: "4cc_bsta_glob_0000")

final class BelkaProvider: NSObject, CMIOExtensionProviderSource {
    private(set) var provider: CMIOExtensionProvider!
    private var camera: BelkaDevice!
    override init() {
        super.init()
        let queue = DispatchQueue(label: "tw.belka.avatar-cam.cmio")
        provider = CMIOExtensionProvider(source: self, clientQueue: queue)
        camera = BelkaDevice(queue: queue)
        do { try provider.addDevice(camera.device) }
        catch { fatalError("Cannot register Belka camera: \(error)") }
    }
    func connect(to client: CMIOExtensionClient) throws {}
    func disconnect(from client: CMIOExtensionClient) { camera.disconnected(client) }
    var availableProperties: Set<CMIOExtensionProperty> { [.providerName, .providerManufacturer] }
    func providerProperties(forProperties properties: Set<CMIOExtensionProperty>) throws -> CMIOExtensionProviderProperties {
        let result = CMIOExtensionProviderProperties(dictionary: [:])
        if properties.contains(.providerName) { result.name = CameraIdentity.cameraName }
        if properties.contains(.providerManufacturer) { result.manufacturer = "Belka" }
        return result
    }
    func setProviderProperties(_ properties: CMIOExtensionProviderProperties) throws {}
}

final class BelkaDevice: NSObject, CMIOExtensionDeviceSource {
    private(set) var device: CMIOExtensionDevice!
    private(set) var source: BelkaStream!
    private(set) var sink: BelkaStream!
    let queue: DispatchQueue
    private let queueKey = DispatchSpecificKey<Bool>()
    private var timer: DispatchSourceTimer?
    private var consuming = false
    private var generation: UInt64 = 0
    private var producer: CMIOExtensionClient?
    private var latest: CVPixelBuffer?
    private var latestSequence: UInt64 = 0
    private var receivedFrames: UInt64 = 0
    private var publishedFrames: UInt64 = 0
    private var sourceClients = 0
    private var lastArrivalNS: UInt64 = 0
    private var formatDescription: CMVideoFormatDescription!
    private var outputFPS = CameraIdentity.maximumFPS

    init(queue: DispatchQueue) {
        self.queue = queue
        super.init()
        queue.setSpecific(key: queueKey, value: true)
        device = CMIOExtensionDevice(localizedName: CameraIdentity.cameraName,
                                     deviceID: CameraIdentity.deviceUUID, legacyDeviceID: nil, source: self)
        var description: CMVideoFormatDescription?
        let status = CMVideoFormatDescriptionCreate(allocator: kCFAllocatorDefault,
            codecType: kCVPixelFormatType_32BGRA, width: Int32(CameraIdentity.outputWidth),
            height: Int32(CameraIdentity.outputHeight), extensions: nil, formatDescriptionOut: &description)
        guard status == noErr, let description else { fatalError("Cannot create Belka video format") }
        formatDescription = description
        let durations = (CameraIdentity.minimumFPS...CameraIdentity.maximumFPS).map { CMTime(value: 1, timescale: Int32($0)) }
        let format = CMIOExtensionStreamFormat(formatDescription: description,
            maxFrameDuration: CMTime(value: 1, timescale: Int32(CameraIdentity.minimumFPS)),
            minFrameDuration: CMTime(value: 1, timescale: Int32(CameraIdentity.maximumFPS)), validFrameDurations: durations)
        source = BelkaStream(owner: self, sink: false, format: format)
        sink = BelkaStream(owner: self, sink: true, format: format)
        do { try device.addStream(source.stream); try device.addStream(sink.stream) }
        catch { fatalError("Cannot register Belka streams: \(error)") }
    }
    func serialized<T>(_ body: () throws -> T) rethrows -> T {
        if DispatchQueue.getSpecific(key: queueKey) == true { return try body() }
        return try queue.sync(execute: body)
    }
    var availableProperties: Set<CMIOExtensionProperty> { [.deviceModel, .deviceTransportType, .deviceIsSuspended] }
    func deviceProperties(forProperties properties: Set<CMIOExtensionProperty>) throws -> CMIOExtensionDeviceProperties {
        let result = CMIOExtensionDeviceProperties(dictionary: [:])
        if properties.contains(.deviceModel) { result.model = CameraIdentity.cameraName }
        if properties.contains(.deviceTransportType) { result.transportType = Int(kIOAudioDeviceTransportTypeVirtual) }
        if properties.contains(.deviceIsSuspended) { result.suspended = false }
        return result
    }
    func setDeviceProperties(_ properties: CMIOExtensionDeviceProperties) throws {}
    func disconnected(_ client: CMIOExtensionClient) {
        serialized { if producer?.clientID == client.clientID { endSink() } }
    }
    func authorizeProducer(_ client: CMIOExtensionClient) -> Bool {
        serialized {
            guard producer == nil || producer?.clientID == client.clientID,
                  client.signingID == CameraIdentity.producerSigningID else { return false }
            // ID alone is not a trust boundary. Require the same Apple-signed developer team.
            var code: SecCode?
            let attributes = [kSecGuestAttributePid as String: NSNumber(value: client.pid)] as CFDictionary
            guard SecCodeCopyGuestWithAttributes(nil, attributes, SecCSFlags(), &code) == errSecSuccess,
                  let code else { return false }
            var requirement: SecRequirement?
            let text = "anchor apple generic and identifier \"\(CameraIdentity.producerSigningID)\" and certificate leaf[subject.OU] = \"\(CameraIdentity.teamID)\""
            guard SecRequirementCreateWithString(text as CFString, SecCSFlags(), &requirement) == errSecSuccess,
                  let requirement, SecCodeCheckValidity(code, SecCSFlags(), requirement) == errSecSuccess else { return false }
            producer = client
            return true
        }
    }
    func beginSource() { serialized { sourceClients += 1; updateTimer() } }
    func endSource() { serialized { sourceClients = max(0, sourceClients - 1); updateTimer() } }
    func setFPS(_ duration: CMTime) throws {
        try serialized {
            let seconds = CMTimeGetSeconds(duration)
            guard seconds.isFinite, seconds >= 1 / Double(CameraIdentity.maximumFPS) - 0.000001,
                  seconds <= 1 / Double(CameraIdentity.minimumFPS) + 0.000001 else { throw BVCFailure("invalid frame duration") }
            let fps = Int((1 / seconds).rounded())
            guard (CameraIdentity.minimumFPS...CameraIdentity.maximumFPS).contains(fps),
                  abs(seconds - 1 / Double(fps)) < 0.000001 else { throw BVCFailure("unsupported frame duration") }
            outputFPS = fps
            timer?.cancel(); timer = nil
            updateTimer()
        }
    }
    var frameDuration: CMTime { serialized { CMTime(value: 1, timescale: Int32(outputFPS)) } }
    func beginSink() throws {
        try serialized {
            guard let producer else { throw BVCFailure("producer not authorized") }
            guard !consuming else { throw BVCFailure("producer already active") }
            consuming = true; generation &+= 1
            receivedFrames = 0; publishedFrames = 0; latest = nil; lastArrivalNS = 0
            consume(producer, token: generation)
            updateTimer()
        }
    }
    func endSink() {
        serialized {
            consuming = false; generation &+= 1; producer = nil
            latest = nil; lastArrivalNS = 0
            updateTimer()
        }
    }
    private func consume(_ client: CMIOExtensionClient, token: UInt64) {
        guard consuming, token == generation else { return }
        sink.stream.consumeSampleBuffer(from: client) { [weak self] sample, sequence, _, _, error in
            guard let self else { return }
            self.queue.async {
                guard self.consuming, token == self.generation else { return }
                if error != nil { self.endSink(); return }
                if let sample, let image = CMSampleBufferGetImageBuffer(sample),
                   CVPixelBufferGetWidth(image) == CameraIdentity.outputWidth,
                   CVPixelBufferGetHeight(image) == CameraIdentity.outputHeight,
                   CVPixelBufferGetPixelFormatType(image) == kCVPixelFormatType_32BGRA {
                    // One retained immutable image; replacing it drops the previous one immediately.
                    self.latest = image
                    self.latestSequence = sequence
                    self.receivedFrames &+= 1
                    self.lastArrivalNS = DispatchTime.now().uptimeNanoseconds
                    self.sink.stream.notifyScheduledOutputChanged(CMIOExtensionScheduledOutput(
                        sequenceNumber: sequence, hostTimeInNanoseconds: self.lastArrivalNS))
                }
                // Avoid a tight nil-buffer callback loop; only one consume request may be outstanding.
                self.queue.asyncAfter(deadline: .now() + .milliseconds(sample == nil ? 8 : 0)) {
                    self.consume(client, token: token)
                }
            }
        }
    }
    private func updateTimer() {
        guard sourceClients > 0, consuming else { timer?.cancel(); timer = nil; return }
        guard timer == nil else { return }
        let next = DispatchSource.makeTimerSource(queue: queue)
        next.schedule(deadline: .now(), repeating: .nanoseconds(1_000_000_000 / outputFPS), leeway: .milliseconds(2))
        next.setEventHandler { [weak self] in self?.publish() }
        timer = next; next.resume()
    }
    private func publish() {
        let now = DispatchTime.now().uptimeNanoseconds
        let host = CMTimeConvertScale(CMClockGetTime(CMClockGetHostTimeClock()), timescale: 1_000_000_000, method: .default)
        guard host.isValid, host.value >= 0 else { return }
        let hostNS = UInt64(host.value)
        // Never replay the previous user's face indefinitely after a crashed producer.
        guard let image = latest, now >= lastArrivalNS, now - lastArrivalNS <= 2_000_000_000 else { latest = nil; return }
        var timing = CMSampleTimingInfo(duration: frameDuration,
            presentationTimeStamp: CMTime(value: Int64(hostNS), timescale: 1_000_000_000), decodeTimeStamp: .invalid)
        var sample: CMSampleBuffer?
        let status = CMSampleBufferCreateForImageBuffer(allocator: kCFAllocatorDefault, imageBuffer: image,
            dataReady: true, makeDataReadyCallback: nil, refcon: nil, formatDescription: formatDescription,
            sampleTiming: &timing, sampleBufferOut: &sample)
        guard status == noErr, let sample else { return }
        source.stream.send(sample, discontinuity: [], hostTimeInNanoseconds: hostNS)
        publishedFrames &+= 1
    }
    var statsJSON: String {
        serialized {
            let value: [String: Any] = ["protocolVersion": 1, "producerPID": producer?.pid ?? 0,
                "receivedFrames": receivedFrames, "publishedFrames": publishedFrames,
                "lastSinkSequence": latestSequence, "sourceStreamActive": sourceClients > 0,
                "consumerVerified": false, "meaning": "source.send invoked; remote app rendering is not verified"]
            return String(data: (try? JSONSerialization.data(withJSONObject: value, options: [.sortedKeys])) ?? Data(), encoding: .utf8) ?? "{}"
        }
    }
}

final class BelkaStream: NSObject, CMIOExtensionStreamSource {
    private(set) var stream: CMIOExtensionStream!
    private unowned let owner: BelkaDevice
    private let isSink: Bool
    let formats: [CMIOExtensionStreamFormat]
    init(owner: BelkaDevice, sink: Bool, format: CMIOExtensionStreamFormat) {
        self.owner = owner; self.isSink = sink; self.formats = [format]
        super.init()
        stream = CMIOExtensionStream(localizedName: sink ? "Belka Frame Input" : CameraIdentity.cameraName,
            streamID: sink ? CameraIdentity.sinkUUID : CameraIdentity.sourceUUID,
            direction: sink ? .sink : .source, clockType: .hostTime, source: self)
    }
    var availableProperties: Set<CMIOExtensionProperty> {
        var properties: Set<CMIOExtensionProperty> = [.streamActiveFormatIndex, .streamFrameDuration, belkaStatsProperty]
        if isSink { properties.formUnion([.streamSinkBufferQueueSize, .streamSinkBuffersRequiredForStartup]) }
        return properties
    }
    func streamProperties(forProperties properties: Set<CMIOExtensionProperty>) throws -> CMIOExtensionStreamProperties {
        let result = CMIOExtensionStreamProperties(dictionary: [:])
        if properties.contains(.streamActiveFormatIndex) { result.activeFormatIndex = 0 }
        if properties.contains(.streamFrameDuration) { result.frameDuration = owner.frameDuration }
        if properties.contains(.streamSinkBufferQueueSize), isSink { result.sinkBufferQueueSize = 1 }
        if properties.contains(.streamSinkBuffersRequiredForStartup), isSink { result.sinkBuffersRequiredForStartup = 1 }
        if properties.contains(belkaStatsProperty) {
            result.setPropertyState(CMIOExtensionPropertyState<AnyObject>(value: owner.statsJSON as NSString), forProperty: belkaStatsProperty)
        }
        return result
    }
    func setStreamProperties(_ properties: CMIOExtensionStreamProperties) throws {
        if let index = properties.activeFormatIndex, index != 0 { throw BVCFailure("unsupported format index") }
        if let duration = properties.frameDuration { try owner.setFPS(duration) }
        if properties.propertiesDictionary[belkaStatsProperty] != nil { throw BVCFailure("statistics are read-only") }
    }
    func authorizedToStartStream(for client: CMIOExtensionClient) -> Bool { !isSink || owner.authorizeProducer(client) }
    func startStream() throws { if isSink { try owner.beginSink() } else { owner.beginSource() } }
    func stopStream() throws { if isSink { owner.endSink() } else { owner.endSource() } }
}
