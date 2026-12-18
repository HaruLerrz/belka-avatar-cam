import Foundation
import Darwin

struct ProducerConfig {
    var session = ""
    var request = ""
    var width = 640
    var height = 360
    var fps = 15
    var bufferMS = 0
    var firstFrameTimeoutMS = 10000
    var reportIntervalMS = 1000
    var probe = false
    init(_ arguments: [String]) throws {
        var values: [String: String] = [:]
        var index = 0
        let allowed: Set<String> = ["--session", "--request-id", "--width", "--height", "--fps", "--buffer-ms", "--first-frame-timeout-ms", "--report-interval-ms"]
        while index < arguments.count {
            let key = arguments[index]
            if key == "--probe" { probe = true; index += 1; continue }
            guard allowed.contains(key), values[key] == nil, index + 1 < arguments.count else { throw BVCFailure("unknown, duplicate, or incomplete option") }
            values[key] = arguments[index + 1]; index += 2
        }
        func integer(_ key: String, _ fallback: Int) throws -> Int {
            guard let text = values[key] else { return fallback }
            guard let result = Int(text) else { throw BVCFailure("non-integer option: \(key)") }
            return result
        }
        session = values["--session"] ?? (probe ? UUID().uuidString : "")
        request = values["--request-id"] ?? UUID().uuidString
        for value in [session, request] {
            guard let uuid = UUID(uuidString: value), uuid.uuidString != "00000000-0000-0000-0000-000000000000" else { throw BVCFailure("session/request must be nonzero UUIDs") }
        }
        session = session.lowercased(); request = request.lowercased()
        width = try integer("--width", width); height = try integer("--height", height)
        fps = try integer("--fps", fps); bufferMS = try integer("--buffer-ms", bufferMS)
        firstFrameTimeoutMS = try integer("--first-frame-timeout-ms", firstFrameTimeoutMS)
        reportIntervalMS = try integer("--report-interval-ms", reportIntervalMS)
        guard width >= 2, width <= 1280, width % 2 == 0, height >= 2, height <= 720, height % 2 == 0,
              (CameraIdentity.minimumFPS...CameraIdentity.maximumFPS).contains(fps), [0,100,200].contains(bufferMS),
              (100...60000).contains(firstFrameTimeoutMS), (100...5000).contains(reportIntervalMS) else { throw BVCFailure("unsupported frame, rate, delay, or timeout") }
    }
}

final class ProducerRun {
    let config: ProducerConfig
    let lock = NSLock()
    var frames: BVCLatestQueue
    var stopped = false
    var reason = "stopped"
    var inputError: String?
    var timer: DispatchSourceTimer?
    var signals: [DispatchSourceSignal] = []
    var sent = 0
    var unique = 0
    var repeated = 0
    var nativeDrops = 0
    var lastSequence: UInt32?
    let startMS = Double(DispatchTime.now().uptimeNanoseconds) / 1_000_000
    var nextReportMS: Double = 0
    var finished = false
    init(_ config: ProducerConfig) { self.config = config; frames = BVCLatestQueue(delayMS: config.bufferMS) }
    func nowMS() -> Double { Double(DispatchTime.now().uptimeNanoseconds) / 1_000_000 }
    func emit(_ event: String, _ fields: [String: Any] = [:]) {
        var value: [String: Any] = ["event": event, "protocolVersion": 1, "sessionId": config.session,
            "requestId": config.request, "evidence": "realOS", "pid": getpid(), "monotonicMs": nowMS()]
        fields.forEach { value[$0.key] = $0.value }
        if let data = try? JSONSerialization.data(withJSONObject: value, options: [.sortedKeys]) {
            FileHandle.standardOutput.write(data); FileHandle.standardOutput.write(Data([10]))
        }
    }
    func extensionStats() -> [String: Any] {
        guard let text = belka_cmio_stats_json(), let data = String(cString: text).data(using: .utf8),
              data.count <= 8192, let result = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              (result["producerPID"] as? NSNumber)?.intValue == Int(getpid()) else { return [:] }
        return result
    }
    func publication(_ stats: [String: Any]) -> [String: Any] {
        let published = (stats["publishedFrames"] as? NSNumber)?.uint64Value ?? 0
        return ["stage": published > 0 ? "published-by-extension" : (sent > 0 ? "queued-to-extension" : "not-enqueued"),
            "extensionPublishedFrames": published, "firstFramePublished": published > 0,
            "sourceStreamActive": stats["sourceStreamActive"] ?? false, "extensionStatsAvailable": !stats.isEmpty, "consumerVerified": false,
            "meaning": "queue acceptance and source.send are separate; meeting receiver rendering is unverified"]
    }
    func requestStop(_ text: String, error: String? = nil) {
        lock.lock(); defer { lock.unlock() }
        if !stopped { stopped = true; reason = text; inputError = error }
    }
    func finish(_ code: Int32 = 0) -> Never {
        finished = true
        timer?.cancel(); timer = nil
        signals.forEach { $0.cancel() }; signals.removeAll()
        let finalStats = extensionStats()
        lock.lock(); frames.clear(); let stopReason = reason; lock.unlock()
        belka_cmio_close()
        emit("stopped", ["reason": stopReason, "sentFrames": sent, "newFrames": unique,
            "repeatedFrames": repeated, "lastSequence": lastSequence.map { NSNumber(value: $0) as Any } ?? NSNull(),
            "elapsedMs": nowMS() - startMS, "publication": publication(finalStats), "nativeDroppedFrames": nativeDrops])
        Darwin.exit(code)
    }
    func fail(_ code: String, _ detail: String) -> Never {
        requestStop(code, error: detail)
        emit("error", ["code": code, "message": "Belka 鏡頭元件尚未就緒或影格傳送失敗，請停止後重試並查看診斷。", "detail": detail])
        finish(2)
    }
    func start() {
        emit("helper_started", ["platform": "darwin", "architecture": CameraIdentity.architecture,
            "width": config.width, "height": config.height, "fps": config.fps,
            "bufferMs": config.bufferMS, "maxPendingFrames": 8, "backend": "native-cmio"])
        var error = [CChar](repeating: 0, count: 1024)
        let status = error.withUnsafeMutableBufferPointer { belka_cmio_open(Int32(config.fps), $0.baseAddress, $0.count) }
        if status != 0 { fail("camera_unavailable", String(cString: error)) }
        emit("device_opened", ["device": CameraIdentity.cameraName, "backend": "native-cmio",
            "width": config.width, "height": config.height, "fps": config.fps, "bufferMs": config.bufferMS,
            "cameraWidth": CameraIdentity.outputWidth, "cameraHeight": CameraIdentity.outputHeight,
            "versions": ["nativeProtocol": 1, "macos": ProcessInfo.processInfo.operatingSystemVersionString],
            "consumerVerified": false])
        if config.probe { requestStop("probe_complete"); finish() }
        signal(SIGPIPE, SIG_IGN)
        for number in [SIGINT, SIGTERM] {
            signal(number, SIG_IGN)
            let source = DispatchSource.makeSignalSource(signal: number, queue: .main)
            source.setEventHandler { [weak self] in self?.requestStop("signal") }
            signals.append(source); source.resume()
        }
        DispatchQueue(label: "tw.belka.avatar-cam.bvc1-stdin").async { [self] in
            do {
                let decoder = try BVCDecoder(sessionID: config.session)
                while true {
                    lock.lock(); let ending = stopped; lock.unlock()
                    if ending { return }
                    guard let data = try FileHandle.standardInput.read(upToCount: 65536), !data.isEmpty else {
                        try decoder.finish(); requestStop("eof"); return
                    }
                    try decoder.feed(data) { packet in
                        switch packet {
                        case .stop: requestStop("stop")
                        case .frame(let frame):
                            guard frame.width == config.width, frame.height == config.height else { throw BVCFailure("frame differs from configured dimensions") }
                            lock.lock(); defer { lock.unlock() }
                            if !stopped { frames.push(frame, at: nowMS()) }
                        }
                    }
                }
            } catch { requestStop("protocol_error", error: String(describing: error)) }
        }
        nextReportMS = nowMS() + Double(config.reportIntervalMS)
        let source = DispatchSource.makeTimerSource(queue: .main)
        source.schedule(deadline: .now(), repeating: .nanoseconds(1_000_000_000 / config.fps), leeway: .milliseconds(2))
        source.setEventHandler { [weak self] in self?.tick() }
        timer = source; source.resume()
    }
    func tick() {
        let now = nowMS()
        lock.lock()
        let ending = stopped, detail = inputError, endingReason = reason
        let selected = ending ? nil : frames.select(at: now)
        let queueStats = frames.stats
        lock.unlock()
        if ending {
            if let detail { emit("error", ["code": endingReason, "message": "影格通訊格式不符或已中斷。", "detail": detail]); finish(2) }
            finish()
        }
        if sent == 0, now - startMS > Double(config.firstFrameTimeoutMS) { fail("first_frame_timeout", "No complete frame was queued before timeout") }
        if let (frame, _) = selected {
            var error = [CChar](repeating: 0, count: 1024)
            let status = frame.payload.withUnsafeBytes { bytes in
                error.withUnsafeMutableBufferPointer { message in
                    belka_cmio_send(bytes.bindMemory(to: UInt8.self).baseAddress, bytes.count,
                        Int32(frame.width), Int32(frame.height), message.baseAddress, message.count)
                }
            }
            if status < 0 { fail("output_failed", String(cString: error)) }
            if status == 0 { nativeDrops += 1 }
            else {
                // Queue selection may precede a native drop. Classify only successful enqueues.
                let isNewSequence = lastSequence != frame.sequence
                sent += 1; unique += isNewSequence ? 1 : 0; repeated += isNewSequence ? 0 : 1
                lastSequence = frame.sequence
                if sent == 1 {
                    emit("first_frame", ["sequence": frame.sequence, "capturedAtUs": String(frame.capturedAtUS),
                        "sentFrames": sent, "newFrames": unique, "repeatedFrames": repeated,
                        "publication": publication(extensionStats())])
                }
            }
        }
        if now >= nextReportMS {
            emit("frames", ["sentFrames": sent, "newFrames": unique, "repeatedFrames": repeated,
                "actualFps": Double(sent) / max(0.000001, (now - startMS) / 1000),
                "lastSequence": lastSequence.map { NSNumber(value: $0) as Any } ?? NSNull(), "queue": queueStats,
                "nativeDroppedFrames": nativeDrops, "publication": publication(extensionStats())])
            nextReportMS = now + Double(config.reportIntervalMS)
        }
    }
}

do {
    let configuration = try ProducerConfig(Array(CommandLine.arguments.dropFirst()))
    let run = ProducerRun(configuration)
    run.start()
    withExtendedLifetime(run) { dispatchMain() }
} catch {
    FileHandle.standardError.write(Data("Belka producer configuration: \(error)\n".utf8))
    Darwin.exit(2)
}
