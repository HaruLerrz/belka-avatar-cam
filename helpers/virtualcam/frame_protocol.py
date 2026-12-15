"""BVC1 bounded binary protocol; kept wire-compatible with avatar-core/frame-protocol.ts."""
from __future__ import annotations

from dataclasses import dataclass
import math
import re
import struct
import threading
from typing import Iterator
import uuid

HEADER = struct.Struct('<4sBBBB16sIHHIIQ')
HEADER_BYTES = 48
MAX_WIDTH = 1280
MAX_HEIGHT = 720
MAX_PAYLOAD = MAX_WIDTH * MAX_HEIGHT * 4
MAX_PENDING = 8
_UUID = re.compile(r'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', re.I)


class ProtocolError(ValueError):
    pass


def session_id(value: str) -> str:
    if not isinstance(value, str) or not _UUID.fullmatch(value):
        raise ProtocolError('sessionId must be a nonzero UUID')
    parsed = uuid.UUID(value)
    if parsed.int == 0:
        raise ProtocolError('sessionId must be a nonzero UUID')
    return str(parsed)


def geometry(width: int, height: int, stride: int, length: int) -> None:
    if (isinstance(width, bool) or isinstance(height, bool)
            or not isinstance(width, int) or not isinstance(height, int)
            or not 2 <= width <= MAX_WIDTH or not 2 <= height <= MAX_HEIGHT
            or width % 2 or height % 2):
        raise ProtocolError('invalid or odd frame dimensions')
    if stride != width * 4 or length != stride * height or length > MAX_PAYLOAD:
        raise ProtocolError('BGRA8 requires tight stride and exact complete payload length')


@dataclass(frozen=True)
class Frame:
    session_id: str
    sequence: int
    captured_at_us: int
    width: int
    height: int
    stride: int
    payload: bytes


@dataclass(frozen=True)
class Stop:
    session_id: str


def validate_frame(frame: Frame) -> None:
    session_id(frame.session_id)
    if (isinstance(frame.sequence, bool) or not isinstance(frame.sequence, int)
            or not 0 <= frame.sequence <= 0xffffffff):
        raise ProtocolError('sequence must be uint32')
    if (isinstance(frame.captured_at_us, bool) or not isinstance(frame.captured_at_us, int)
            or not 0 <= frame.captured_at_us <= 0xffffffffffffffff):
        raise ProtocolError('capture timestamp must be uint64')
    geometry(frame.width, frame.height, frame.stride, len(frame.payload))


def encode_frame(frame: Frame) -> bytes:
    validate_frame(frame)
    return HEADER.pack(b'BVC1', 1, 1, 1, 0, uuid.UUID(frame.session_id).bytes,
                       frame.sequence, frame.width, frame.height, frame.stride,
                       len(frame.payload), frame.captured_at_us) + frame.payload


def encode_stop(value: str) -> bytes:
    return HEADER.pack(b'BVC1', 1, 2, 0, 0, uuid.UUID(session_id(value)).bytes,
                       0, 0, 0, 0, 0, 0)


class FrameDecoder:
    """Emits one packet at a time, allocating no payload before its header is validated."""
    def __init__(self, expected_session_id: str | None = None):
        self.expected_session_id = None if expected_session_id is None else session_id(expected_session_id)
        self._header = bytearray(HEADER_BYTES)
        self._header_used = 0
        self._metadata: tuple | None = None
        self._payload: bytearray | None = None
        self._payload_used = 0
        self._failed = False

    @property
    def allocated_bytes(self) -> int:
        return HEADER_BYTES + (0 if self._payload is None else len(self._payload))

    def _reset(self) -> None:
        self._header_used = 0
        self._metadata = None
        self._payload = None
        self._payload_used = 0

    def _parse_header(self) -> Frame | Stop | tuple:
        magic, version, kind, pixel_format, reserved, raw_session, sequence, width, height, stride, length, captured = HEADER.unpack(self._header)
        if magic != b'BVC1' or version != 1 or reserved != 0:
            raise ProtocolError('invalid magic, protocol version, or reserved byte')
        value = session_id(str(uuid.UUID(bytes=raw_session)))
        if self.expected_session_id is not None and value != self.expected_session_id:
            raise ProtocolError('packet belongs to a different output session')
        if kind == 2:
            if pixel_format != 0 or any(self._header[24:]):
                raise ProtocolError('STOP must have zero metadata and no payload')
            return Stop(value)
        if kind != 1 or pixel_format != 1:
            raise ProtocolError('unknown packet kind or pixel format')
        geometry(width, height, stride, length)
        return value, sequence, captured, width, height, stride, length

    def feed(self, chunk: bytes) -> Iterator[Frame | Stop]:
        if self._failed:
            raise ProtocolError('decoder is closed after a protocol failure')
        offset = 0
        try:
            while offset < len(chunk):
                if self._metadata is None:
                    take = min(HEADER_BYTES - self._header_used, len(chunk) - offset)
                    self._header[self._header_used:self._header_used + take] = chunk[offset:offset + take]
                    self._header_used += take
                    offset += take
                    if self._header_used < HEADER_BYTES:
                        continue
                    parsed = self._parse_header()
                    if isinstance(parsed, Stop):
                        self._reset()
                        yield parsed
                        continue
                    self._metadata = parsed
                    self._payload = bytearray(parsed[-1])
                assert self._payload is not None and self._metadata is not None
                take = min(len(self._payload) - self._payload_used, len(chunk) - offset)
                self._payload[self._payload_used:self._payload_used + take] = chunk[offset:offset + take]
                self._payload_used += take
                offset += take
                if self._payload_used == len(self._payload):
                    value, sequence, captured, width, height, stride, _ = self._metadata
                    frame = Frame(value, sequence, captured, width, height, stride, bytes(self._payload))
                    self._reset()
                    yield frame
        except Exception:
            self._failed = True
            self._reset()
            raise

    def finish(self) -> None:
        if self._failed:
            raise ProtocolError('decoder is closed after a protocol failure')
        if self._header_used or self._metadata is not None:
            self._failed = True
            self._reset()
            raise ProtocolError('stdin ended inside a packet')


class LatestFrameQueue:
    """At most 8 pending + 1 repeated frame. All time arguments are receiver monotonic ms."""
    def __init__(self, value: str, buffer_ms: int = 0):
        self._lock = threading.Lock()
        self.reset(value, buffer_ms)

    def reset(self, value: str, buffer_ms: int = 0) -> None:
        value = session_id(value)
        if isinstance(buffer_ms, bool) or buffer_ms not in (0, 100, 200):
            raise ProtocolError('buffer delay must be 0, 100, or 200 ms')
        with self._lock:
            self.session_id = value
            self.buffer_ms = buffer_ms
            self._pending: list[tuple[Frame, float]] = []
            self._latest: Frame | None = None
            self._last_sequence = -1
            self._last_captured = -1
            self._last_arrival = -1.0
            self._dropped = 0
            self._rejected = 0

    def clear(self) -> None:
        with self._lock:
            self._pending.clear()
            self._latest = None

    def enqueue(self, frame: Frame, arrived_at_ms: float) -> bool:
        validate_frame(frame)
        if not math.isfinite(arrived_at_ms) or arrived_at_ms < 0:
            raise ProtocolError('invalid receiver arrival time')
        with self._lock:
            if (session_id(frame.session_id) != self.session_id
                    or frame.sequence <= self._last_sequence
                    or frame.captured_at_us < self._last_captured
                    or arrived_at_ms < self._last_arrival):
                self._rejected += 1
                return False
            self._last_sequence = frame.sequence
            self._last_captured = frame.captured_at_us
            self._last_arrival = arrived_at_ms
            self._pending.append((frame, arrived_at_ms))
            while len(self._pending) > MAX_PENDING:
                self._pending.pop(0)
                self._dropped += 1
            return True

    def select(self, now_ms: float) -> tuple[Frame, bool] | None:
        if not math.isfinite(now_ms) or now_ms < 0:
            raise ProtocolError('invalid receiver output time')
        with self._lock:
            eligible = [i for i, (_, arrival) in enumerate(self._pending) if arrival <= now_ms - self.buffer_ms]
            if eligible:
                index = eligible[-1]
                self._latest = self._pending[index][0]
                self._dropped += index
                del self._pending[:index + 1]
                return self._latest, False
            return None if self._latest is None else (self._latest, True)

    @property
    def stats(self) -> dict:
        with self._lock:
            return {'pending': len(self._pending), 'dropped': self._dropped, 'rejected': self._rejected,
                    'retainedBytes': sum(len(frame.payload) for frame, _ in self._pending)
                    + (0 if self._latest is None else len(self._latest.payload))}
