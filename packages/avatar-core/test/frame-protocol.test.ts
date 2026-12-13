import assert from 'node:assert/strict';
import test from 'node:test';
import {
  encodeFrame, encodeStop, FrameDecoder, FrameProtocolError, LatestFrameQueue,
  FRAME_HEADER_BYTES, MAX_FRAME_BYTES, MAX_PENDING_FRAMES,
  type Frame, type FramePacket, type BufferDelayMs,
} from '../src/frame-protocol.js';

const session = '12345678-1234-4234-8234-123456789abc';
const otherSession = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
function frame(sequence = 0, sessionId = session): Frame {
  return {
    sessionId, sequence, capturedAtUs: BigInt(sequence) * 1000n,
    width: 2, height: 2, stride: 8, pixelFormat: 'BGRA8',
    payload: new Uint8Array([0, 0, 255, 255, 0, 255, 0, 255, 255, 0, 0, 255, 255, 255, 255, 255]),
  };
}

test('wire header has fixed independent little-endian layout', () => {
  const encoded = encodeFrame({ ...frame(), sequence: 0x04030201, capturedAtUs: 0x0807060504030201n });
  assert.equal(Buffer.from(encoded.subarray(0, FRAME_HEADER_BYTES)).toString('hex'),
    '425643310101010012345678123442348234123456789abc010203040200020008000000100000000102030405060708');
});

test('arbitrary chunk boundaries and several packets in one chunk preserve full frames', () => {
  const source = Buffer.concat([encodeFrame(frame(1)), encodeFrame(frame(2)), encodeStop(session)]);
  for (const chunkSize of [1, 7, 47, 48, 49, 63, 64, 129, source.length]) {
    const decoder = new FrameDecoder(session);
    const packets: FramePacket[] = [];
    for (let start = 0; start < source.length; start += chunkSize) {
      decoder.push(source.subarray(start, start + chunkSize), packet => packets.push(packet));
      assert.ok(decoder.allocatedBytes <= FRAME_HEADER_BYTES + MAX_FRAME_BYTES);
    }
    decoder.finish();
    assert.deepEqual(packets, [{ kind: 'frame', frame: frame(1) }, { kind: 'frame', frame: frame(2) }, { kind: 'stop', sessionId: session }]);
  }
});

test('malformed headers are rejected before allocating the claimed payload', () => {
  const invalid = encodeFrame(frame());
  new DataView(invalid.buffer).setUint32(36, 0xffffffff, true);
  const decoder = new FrameDecoder();
  assert.throws(() => decoder.push(invalid, () => assert.fail('no packet expected')), FrameProtocolError);
  assert.equal(decoder.allocatedBytes, FRAME_HEADER_BYTES);
  assert.throws(() => decoder.push(encodeStop(session), () => {}), /closed/);
  const variants = [
    [4, 2], // unknown version
    [5, 99], // unknown kind
    [6, 2], // unsupported pixel format
    [7, 1], // reserved
    [32, 9], // wrong stride
    [28, 3], // odd width
  ];
  for (const [offset, value] of variants) {
    assert.notEqual(offset, undefined); assert.notEqual(value, undefined);
    const bytes = encodeFrame(frame()); bytes[offset!] = value!;
    assert.throws(() => new FrameDecoder().push(bytes, () => {}), FrameProtocolError);
  }
});

test('foreign sessions, malformed STOP, partial header and partial payload fail closed', () => {
  assert.throws(() => new FrameDecoder(otherSession).push(encodeFrame(frame()), () => {}), /session/);
  const stop = encodeStop(session); stop[36] = 1;
  assert.throws(() => new FrameDecoder().push(stop, () => {}), /STOP/);
  for (const size of [1, 47, 48, 55]) {
    const decoder = new FrameDecoder();
    decoder.push(encodeFrame(frame()).subarray(0, size), () => {});
    assert.throws(() => decoder.finish(), /inside a packet/);
  }
  new FrameDecoder().finish();
});

test('encoder refuses unsafe geometry, sequence and session values', () => {
  assert.throws(() => encodeFrame({ ...frame(), width: 1282 }), FrameProtocolError);
  assert.throws(() => encodeFrame({ ...frame(), payload: new Uint8Array(1) }), FrameProtocolError);
  assert.throws(() => encodeFrame({ ...frame(), sequence: 0x100000000 }), FrameProtocolError);
  assert.throws(() => encodeFrame({ ...frame(), capturedAtUs: -1n }), FrameProtocolError);
  assert.throws(() => encodeStop('00000000-0000-0000-0000-000000000000'), FrameProtocolError);
});

test('queue stays bounded, selects newest eligible frame, and explicitly identifies repeats', () => {
  const queue = new LatestFrameQueue(session);
  for (let i = 0; i < 100; i++) assert.equal(queue.enqueue(frame(i), i), true);
  assert.equal(queue.stats.pending, MAX_PENDING_FRAMES);
  assert.equal(queue.stats.dropped, 100 - MAX_PENDING_FRAMES);
  assert.ok(queue.stats.retainedBytes <= MAX_PENDING_FRAMES * 16);
  assert.deepEqual(queue.select(100), { frame: frame(99), repeated: false });
  assert.deepEqual(queue.select(1000), { frame: frame(99), repeated: true });
  assert.equal(queue.stats.pending, 0);
});

for (const delay of [100, 200] as const) {
  test(`${delay}ms uses receiver arrival, holds future frames and drops old eligible backlog`, () => {
    const queue = new LatestFrameQueue(session, delay);
    queue.enqueue(frame(1), 0); queue.enqueue(frame(2), 50); queue.enqueue(frame(3), 100);
    assert.equal(queue.select(delay - 1), undefined);
    assert.equal(queue.select(delay)?.frame.sequence, 1);
    assert.equal(queue.select(delay + 100)?.frame.sequence, 3);
    assert.equal(queue.stats.pending, 0);
    assert.equal(queue.stats.dropped, 1);
  });
}

test('stale session, duplicate sequence and backwards capture/arrival are rejected; reset removes old frames', () => {
  const queue = new LatestFrameQueue(session, 0);
  queue.enqueue(frame(4), 20);
  assert.equal(queue.enqueue(frame(5, otherSession), 21), false);
  assert.equal(queue.enqueue(frame(4), 21), false);
  assert.equal(queue.enqueue({ ...frame(5), capturedAtUs: 3999n }, 21), false);
  assert.equal(queue.enqueue(frame(5), 19), false);
  assert.equal(queue.stats.rejected, 4);
  assert.equal(queue.select(20)?.frame.sequence, 4);
  queue.setBufferMs(200);
  assert.equal(queue.select(1000), undefined);
  assert.equal(queue.enqueue(frame(3), 21), false);
  queue.reset(otherSession);
  assert.equal(queue.select(1000), undefined);
  assert.equal(queue.enqueue(frame(1), 22), false);
  assert.equal(queue.enqueue(frame(0, otherSession), 22), true);
  assert.equal(queue.select(22)?.frame.sessionId, otherSession);
  assert.throws(() => queue.setBufferMs(500 as BufferDelayMs), FrameProtocolError);
});
