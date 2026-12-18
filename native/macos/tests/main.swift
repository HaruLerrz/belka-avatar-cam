import Foundation

func require(_ condition: @autoclosure () -> Bool, _ description: String) {
    if !condition() { fatalError(description) }
}
let directory = URL(fileURLWithPath: CommandLine.arguments[1])
func fixture(_ name: String) throws -> Data { try Data(contentsOf: directory.appendingPathComponent(name)) }
let session = "11111111-2222-4333-8444-555555555555"
let valid = try fixture("valid-2x2.bvc1")
let stop = try fixture("valid-stop.bvc1")
for chunkSize in [1,7,48,65536] {
    let decoder = try BVCDecoder(sessionID: session)
    let wire = valid + stop
    var frames: [BVCFrame] = [], stops = 0
    var offset = 0
    while offset < wire.count {
        let end = min(wire.count, offset + chunkSize)
        try decoder.feed(Data(wire[offset..<end])) { packet in
            switch packet { case .frame(let frame): frames.append(frame); case .stop: stops += 1 }
        }
        offset = end
    }
    try decoder.finish()
    require(frames.count == 1 && stops == 1, "chunk boundary dropped or duplicated a packet")
    require(frames[0].payload == Data(valid.suffix(16)) && frames[0].capturedAtUS == 123456, "BGRA bytes or UInt64 timestamp changed")
    require(frames[0].sequence == 0 && frames[0].stride == 8, "wire metadata changed")
}
for name in ["wrong-session.bvc1", "oversized-length.bvc1", "nonzero-stop-metadata.bvc1"] {
    let decoder = try BVCDecoder(sessionID: session)
    var rejected = false
    do { try decoder.feed(try fixture(name)) { _ in fatalError("invalid packet emitted") } }
    catch { rejected = true }
    require(rejected, "invalid packet accepted: \(name)")
    require(decoder.allocatedBytes <= 48, "invalid header retained an allocated payload")
    var terminal = false
    do { try decoder.feed(valid) { _ in } } catch { terminal = true }
    require(terminal, "decoder recovered silently after a terminal failure")
}
let truncated = try BVCDecoder(sessionID: session)
try truncated.feed(try fixture("truncated-frame.bvc1")) { _ in fatalError("truncated frame emitted") }
var truncatedRejected = false
do { try truncated.finish() } catch { truncatedRejected = true }
require(truncatedRejected, "truncated EOF accepted")
var queue = BVCLatestQueue(delayMS: 100)
for sequence in 0..<10 {
    queue.push(BVCFrame(sessionID: session, sequence: UInt32(sequence), capturedAtUS: UInt64(sequence),
        width: 2, height: 2, stride: 8, payload: Data(repeating: 255, count: 16)), at: Double(sequence))
}
require((queue.stats["pending"] as? Int) == 8 && queue.dropped == 2, "queue exceeded eight pending frames")
require(queue.select(at: 50).map { _ in false } ?? true, "delay used sender clock or skipped receiver delay")
let selected = queue.select(at: 109)
require(selected?.0.sequence == 9 && selected?.1 == false, "latest eligible frame did not win")
require(queue.select(at: 110)?.1 == true, "repeat frame not classified")
print("BVC1 Swift protocol fixtures PASS (4 chunk sizes, 3 terminal rejects, truncated EOF, bounded latest/delay queue)")
