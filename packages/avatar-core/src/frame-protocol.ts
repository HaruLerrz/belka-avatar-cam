/** BVC1: full, opaque BGRA8 frames. Capture time is sender-session monotonic microseconds.
 * Buffer delay uses receiver arrival time: JS and Python monotonic clocks have different origins.
 */
export const FRAME_PROTOCOL_VERSION = 1;
export const FRAME_HEADER_BYTES = 48;
export const MAX_FRAME_WIDTH = 1280;
export const MAX_FRAME_HEIGHT = 720;
export const MAX_FRAME_BYTES = MAX_FRAME_WIDTH * MAX_FRAME_HEIGHT * 4;
export const MAX_PENDING_FRAMES = 8;
export type BufferDelayMs = 0 | 100 | 200;

export interface Frame {
  readonly sessionId: string;
  readonly sequence: number;
  readonly capturedAtUs: bigint;
  readonly width: number;
  readonly height: number;
  readonly stride: number;
  readonly pixelFormat: 'BGRA8';
  /** Caller transfers immutable ownership while this frame is queued. Alpha must already be opaque. */
  readonly payload: Uint8Array;
}
export type FramePacket = { kind: 'frame'; frame: Frame } | { kind: 'stop'; sessionId: string };
export class FrameProtocolError extends Error {}

const MAX_TIME_US = (1n << 64n) - 1n;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function normalizeSession(value: string): string {
  if (!UUID.test(value) || value.replaceAll('-', '') === '0'.repeat(32)) {
    throw new FrameProtocolError('sessionId must be a nonzero UUID');
  }
  return value.toLowerCase();
}
function integer(value: number, low: number, high: number, field: string): void {
  if (!Number.isSafeInteger(value) || value < low || value > high) {
    throw new FrameProtocolError(`${field} is outside the supported range`);
  }
}
function geometry(width: number, height: number, stride: number, length: number): void {
  integer(width, 2, MAX_FRAME_WIDTH, 'width');
  integer(height, 2, MAX_FRAME_HEIGHT, 'height');
  if (width % 2 || height % 2) throw new FrameProtocolError('OBS frames require even dimensions');
  if (stride !== width * 4 || length !== stride * height || length > MAX_FRAME_BYTES) {
    throw new FrameProtocolError('BGRA8 frames require tight stride and exact complete payload length');
  }
}
function validateFrame(frame: Frame): void {
  normalizeSession(frame.sessionId);
  integer(frame.sequence, 0, 0xffffffff, 'sequence');
  if (typeof frame.capturedAtUs !== 'bigint' || frame.capturedAtUs < 0n || frame.capturedAtUs > MAX_TIME_US) {
    throw new FrameProtocolError('capturedAtUs must be an unsigned 64-bit integer');
  }
  if (frame.pixelFormat !== 'BGRA8') throw new FrameProtocolError('only BGRA8 is supported');
  geometry(frame.width, frame.height, frame.stride, frame.payload.byteLength);
}
function writeSession(bytes: Uint8Array, value: string): void {
  const hex = normalizeSession(value).replaceAll('-', '');
  for (let i = 0; i < 16; i++) bytes[8 + i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
}
function readSession(bytes: Uint8Array): string {
  const hex = Array.from(bytes.subarray(8, 24), value => value.toString(16).padStart(2, '0')).join('');
  return normalizeSession(`${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`);
}
function blankHeader(sessionId: string, kind: number, length: number): Uint8Array {
  const bytes = new Uint8Array(FRAME_HEADER_BYTES + length);
  bytes.set([0x42, 0x56, 0x43, 0x31, FRAME_PROTOCOL_VERSION, kind]);
  writeSession(bytes, sessionId);
  return bytes;
}
export function encodeFrame(frame: Frame): Uint8Array {
  validateFrame(frame);
  const bytes = blankHeader(frame.sessionId, 1, frame.payload.byteLength);
  const view = new DataView(bytes.buffer);
  view.setUint8(6, 1); // BGRA8
  view.setUint32(24, frame.sequence, true);
  view.setUint16(28, frame.width, true);
  view.setUint16(30, frame.height, true);
  view.setUint32(32, frame.stride, true);
  view.setUint32(36, frame.payload.byteLength, true);
  view.setBigUint64(40, frame.capturedAtUs, true);
  bytes.set(frame.payload, FRAME_HEADER_BYTES);
  return bytes;
}
export function encodeStop(sessionId: string): Uint8Array {
  return blankHeader(sessionId, 2, 0);
}

type Header = { kind: 'frame'; metadata: Omit<Frame, 'payload'>; length: number }
  | { kind: 'stop'; sessionId: string };
function parseHeader(bytes: Uint8Array, expectedSessionId: string | undefined): Header {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, false) !== 0x42564331 || view.getUint8(4) !== FRAME_PROTOCOL_VERSION || view.getUint8(7) !== 0) {
    throw new FrameProtocolError('invalid magic, protocol version, or reserved byte');
  }
  const sessionId = readSession(bytes);
  if (expectedSessionId !== undefined && sessionId !== expectedSessionId) {
    throw new FrameProtocolError('packet belongs to a different output session');
  }
  const kind = view.getUint8(5);
  if (kind === 2) {
    if (view.getUint8(6) !== 0 || bytes.subarray(24).some(value => value !== 0)) {
      throw new FrameProtocolError('STOP must have zero metadata and no payload');
    }
    return { kind: 'stop', sessionId };
  }
  if (kind !== 1 || view.getUint8(6) !== 1) throw new FrameProtocolError('unknown packet kind or pixel format');
  const width = view.getUint16(28, true);
  const height = view.getUint16(30, true);
  const stride = view.getUint32(32, true);
  const length = view.getUint32(36, true);
  geometry(width, height, stride, length);
  return {
    kind: 'frame', length,
    metadata: {
      sessionId, sequence: view.getUint32(24, true), capturedAtUs: view.getBigUint64(40, true),
      width, height, stride, pixelFormat: 'BGRA8',
    },
  };
}

/** Incremental decoder. Emits immediately, retaining at most one bounded payload plus 48 header bytes.
 * An invalid/truncated packet is terminal; callers must stop the helper rather than attempt resync.
 */
export class FrameDecoder {
  private readonly header = new Uint8Array(FRAME_HEADER_BYTES);
  private headerUsed = 0;
  private pending: Header | undefined;
  private payload: Uint8Array | undefined;
  private payloadUsed = 0;
  private failed = false;
  private readonly expectedSessionId: string | undefined;
  constructor(expectedSessionId?: string) {
    this.expectedSessionId = expectedSessionId === undefined ? undefined : normalizeSession(expectedSessionId);
  }
  get allocatedBytes(): number { return FRAME_HEADER_BYTES + (this.payload?.byteLength ?? 0); }
  private resetPacket(): void {
    this.headerUsed = 0;
    this.pending = undefined;
    this.payload = undefined;
    this.payloadUsed = 0;
  }
  push(chunk: Uint8Array, onPacket: (packet: FramePacket) => void): void {
    if (this.failed) throw new FrameProtocolError('decoder is closed after a protocol failure');
    let offset = 0;
    try {
      while (offset < chunk.byteLength) {
        if (this.pending === undefined) {
          const take = Math.min(FRAME_HEADER_BYTES - this.headerUsed, chunk.byteLength - offset);
          this.header.set(chunk.subarray(offset, offset + take), this.headerUsed);
          this.headerUsed += take;
          offset += take;
          if (this.headerUsed < FRAME_HEADER_BYTES) continue;
          this.pending = parseHeader(this.header, this.expectedSessionId);
          if (this.pending.kind === 'stop') {
            const packet = this.pending;
            this.resetPacket();
            onPacket(packet);
            continue;
          }
          this.payload = new Uint8Array(this.pending.length);
        }
        const pending = this.pending;
        const payload = this.payload;
        if (pending?.kind !== 'frame' || payload === undefined) throw new FrameProtocolError('invalid decoder state');
        const take = Math.min(payload.byteLength - this.payloadUsed, chunk.byteLength - offset);
        payload.set(chunk.subarray(offset, offset + take), this.payloadUsed);
        this.payloadUsed += take;
        offset += take;
        if (this.payloadUsed === payload.byteLength) {
          const frame: Frame = { ...pending.metadata, payload };
          this.resetPacket();
          onPacket({ kind: 'frame', frame });
        }
      }
    } catch (error) {
      this.failed = true;
      this.resetPacket();
      throw error;
    }
  }
  finish(): void {
    if (this.failed) throw new FrameProtocolError('decoder is closed after a protocol failure');
    if (this.headerUsed !== 0 || this.pending !== undefined) {
      this.failed = true;
      this.resetPacket();
      throw new FrameProtocolError('stdin ended inside a packet');
    }
  }
}

export interface FrameQueueStats { pending: number; dropped: number; rejected: number; retainedBytes: number }
/** Latest eligible frame wins. At most 8 pending + 1 last-output frame are retained.
 * It never shifts sender timestamps into receiver time or replays stale FIFO backlog.
 */
export class LatestFrameQueue {
  private sessionId: string;
  private bufferMs: BufferDelayMs;
  private pending: Array<{ frame: Frame; arrivedAtMs: number }> = [];
  private latest: Frame | undefined;
  private lastSequence = -1;
  private lastCapturedAtUs = -1n;
  private lastArrival = -1;
  private dropped = 0;
  private rejected = 0;
  constructor(sessionId: string, bufferMs: BufferDelayMs = 0) {
    this.sessionId = normalizeSession(sessionId);
    this.bufferMs = this.validateDelay(bufferMs);
  }
  private validateDelay(value: BufferDelayMs): BufferDelayMs {
    if (value !== 0 && value !== 100 && value !== 200) throw new FrameProtocolError('buffer delay must be 0, 100, or 200 ms');
    return value;
  }
  reset(sessionId: string, bufferMs: BufferDelayMs = 0): void {
    const nextSession = normalizeSession(sessionId);
    const nextDelay = this.validateDelay(bufferMs);
    this.pending = [];
    this.latest = undefined;
    this.lastSequence = -1;
    this.lastCapturedAtUs = -1n;
    this.lastArrival = -1;
    this.dropped = 0;
    this.rejected = 0;
    this.sessionId = nextSession;
    this.bufferMs = nextDelay;
  }
  setBufferMs(bufferMs: BufferDelayMs): void {
    this.bufferMs = this.validateDelay(bufferMs);
    this.pending = [];
    this.latest = undefined;
  }
  enqueue(frame: Frame, arrivedAtMs: number): boolean {
    validateFrame(frame);
    if (!Number.isFinite(arrivedAtMs) || arrivedAtMs < 0) throw new FrameProtocolError('invalid receiver arrival time');
    if (normalizeSession(frame.sessionId) !== this.sessionId || frame.sequence <= this.lastSequence
      || frame.capturedAtUs < this.lastCapturedAtUs || arrivedAtMs < this.lastArrival) {
      this.rejected++;
      return false;
    }
    this.lastSequence = frame.sequence;
    this.lastCapturedAtUs = frame.capturedAtUs;
    this.lastArrival = arrivedAtMs;
    this.pending.push({ frame, arrivedAtMs });
    while (this.pending.length > MAX_PENDING_FRAMES) { this.pending.shift(); this.dropped++; }
    return true;
  }
  select(nowMs: number): { frame: Frame; repeated: boolean } | undefined {
    if (!Number.isFinite(nowMs) || nowMs < 0) throw new FrameProtocolError('invalid receiver output time');
    const cutoff = nowMs - this.bufferMs;
    let selectedIndex = -1;
    for (let i = 0; i < this.pending.length; i++) {
      const entry = this.pending[i];
      if (entry !== undefined && entry.arrivedAtMs <= cutoff) selectedIndex = i;
    }
    if (selectedIndex >= 0) {
      this.latest = this.pending[selectedIndex]?.frame;
      this.dropped += selectedIndex;
      this.pending.splice(0, selectedIndex + 1);
      return this.latest === undefined ? undefined : { frame: this.latest, repeated: false };
    }
    return this.latest === undefined ? undefined : { frame: this.latest, repeated: true };
  }
  get stats(): FrameQueueStats {
    return {
      pending: this.pending.length, dropped: this.dropped, rejected: this.rejected,
      retainedBytes: this.pending.reduce((total, entry) => total + entry.frame.payload.byteLength, 0)
        + (this.latest?.payload.byteLength ?? 0),
    };
  }
}
