// BVC1 wire contract. Foundation-only so the same parser can be tested without camera APIs.
import Foundation

struct BVCFailure: Error, CustomStringConvertible {
    let description: String
    init(_ text: String) { description = text }
}
struct BVCFrame {
    let sessionID: String
    let sequence: UInt32
    let capturedAtUS: UInt64
    let width: Int
    let height: Int
    let stride: Int
    let payload: Data
}
enum BVCPacket { case frame(BVCFrame), stop }

final class BVCDecoder {
    static let headerBytes = 48
    static let maxPayload = 1280 * 720 * 4
    private let expectedSession: String
    private var header = Data()
    private var payload = Data()
    private var metadata: (UInt32, UInt64, Int, Int, Int, Int)?
    private var failed = false

    init(sessionID: String) throws {
        guard let uuid = UUID(uuidString: sessionID), uuid.uuidString != "00000000-0000-0000-0000-000000000000" else {
            throw BVCFailure("session must be a nonzero UUID")
        }
        expectedSession = uuid.uuidString.lowercased()
    }
    var allocatedBytes: Int { header.count + (metadata?.5 ?? payload.count) }
    private func little(_ data: Data, _ offset: Int, _ length: Int) -> UInt64 {
        var result: UInt64 = 0
        for i in 0..<length { result |= UInt64(data[offset + i]) << UInt64(i * 8) }
        return result
    }
    private func parseHeader() throws -> Bool {
        guard Array(header.prefix(4)) == [66,86,67,49], header[4] == 1, header[7] == 0 else {
            throw BVCFailure("invalid magic, protocol version, or reserved byte")
        }
        let hex = header[8..<24].map { String(format: "%02x", $0) }.joined()
        let characters = Array(hex)
        let session = [0..<8,8..<12,12..<16,16..<20,20..<32].map { String(characters[$0]) }.joined(separator: "-")
        guard session == expectedSession else { throw BVCFailure("packet belongs to a different session") }
        if header[5] == 2 {
            guard header[6] == 0, header[24..<48].allSatisfy({ $0 == 0 }) else {
                throw BVCFailure("STOP must have zero metadata")
            }
            return true
        }
        guard header[5] == 1, header[6] == 1 else { throw BVCFailure("unknown packet or pixel format") }
        let width = Int(little(header, 28, 2)), height = Int(little(header, 30, 2))
        let stride = Int(little(header, 32, 4)), length = Int(little(header, 36, 4))
        guard width >= 2, width <= 1280, height >= 2, height <= 720,
              width % 2 == 0, height % 2 == 0, stride == width * 4,
              length == stride * height, length <= Self.maxPayload else {
            throw BVCFailure("invalid BGRA8 dimensions, stride, or payload length")
        }
        metadata = (UInt32(little(header, 24, 4)), little(header, 40, 8), width, height, stride, length)
        // Reserve only after the entire untrusted header has been validated.
        payload.reserveCapacity(length)
        return false
    }
    func feed(_ chunk: Data, emit: (BVCPacket) throws -> Void) throws {
        guard !failed else { throw BVCFailure("decoder is closed after failure") }
        var offset = 0
        do {
            while offset < chunk.count {
                if metadata == nil {
                    let count = min(Self.headerBytes - header.count, chunk.count - offset)
                    header.append(chunk[offset..<(offset + count)])
                    offset += count
                    if header.count < Self.headerBytes { continue }
                    if try parseHeader() {
                        header.removeAll(keepingCapacity: true)
                        try emit(.stop)
                        continue
                    }
                }
                guard let meta = metadata else { throw BVCFailure("decoder state error") }
                let count = min(meta.5 - payload.count, chunk.count - offset)
                payload.append(chunk[offset..<(offset + count)])
                offset += count
                if payload.count == meta.5 {
                    let frame = BVCFrame(sessionID: expectedSession, sequence: meta.0, capturedAtUS: meta.1,
                                         width: meta.2, height: meta.3, stride: meta.4, payload: payload)
                    header.removeAll(keepingCapacity: true)
                    payload = Data()
                    metadata = nil
                    try emit(.frame(frame))
                }
            }
        } catch {
            failed = true
            header = Data(); payload = Data(); metadata = nil
            throw error
        }
    }
    func finish() throws {
        guard !failed, header.isEmpty, metadata == nil else {
            failed = true
            header = Data(); payload = Data(); metadata = nil
            throw BVCFailure("stdin ended inside a packet or after a protocol failure")
        }
    }
}

// Protected by the producer coordinator's lock. Never grows beyond eight pending frames plus last.
struct BVCLatestQueue {
    private var pending: [(BVCFrame, Double)] = []
    private var latest: BVCFrame?
    private var sequence: UInt32?
    private var captured: UInt64 = 0
    private var arrival: Double = 0
    let delayMS: Int
    private(set) var dropped = 0
    private(set) var rejected = 0
    init(delayMS: Int) { self.delayMS = delayMS }
    mutating func push(_ frame: BVCFrame, at now: Double) {
        if (sequence.map { frame.sequence <= $0 } ?? false) || frame.capturedAtUS < captured || now < arrival {
            rejected += 1; return
        }
        sequence = frame.sequence; captured = frame.capturedAtUS; arrival = now
        pending.append((frame, now))
        if pending.count > 8 { pending.removeFirst(); dropped += 1 }
    }
    mutating func select(at now: Double) -> (BVCFrame, Bool)? {
        let cutoff = now - Double(delayMS)
        if let index = pending.lastIndex(where: { $0.1 <= cutoff }) {
            let selected = pending[index].0
            dropped += index
            pending.removeFirst(index + 1)
            latest = selected
            return (selected, false)
        }
        return latest.map { ($0, true) }
    }
    var stats: [String: Any] {
        ["pending": pending.count, "dropped": dropped, "rejected": rejected,
         "retainedBytes": pending.reduce(0) { $0 + $1.0.payload.count } + (latest?.payload.count ?? 0)]
    }
    mutating func clear() { pending.removeAll(); latest = nil }
}
