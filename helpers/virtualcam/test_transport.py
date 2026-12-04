from __future__ import annotations

import json
from pathlib import Path
import queue
import struct
import subprocess
import sys
import threading
import time
import unittest

from frame_protocol import (Frame, FrameDecoder, LatestFrameQueue, ProtocolError, Stop,
                            encode_frame, encode_stop, HEADER_BYTES, MAX_PAYLOAD, MAX_PENDING)

SESSION = '12345678-1234-4234-8234-123456789abc'
OTHER = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
PIXELS = bytes([0, 0, 255, 255, 0, 255, 0, 255, 255, 0, 0, 255, 255, 255, 255, 255])


def frame(sequence=0, value=SESSION, captured=None):
    return Frame(value, sequence, sequence * 1000 if captured is None else captured, 2, 2, 8, PIXELS)


class ProtocolTests(unittest.TestCase):
    def test_fixed_independent_little_endian_header(self):
        value = encode_frame(frame(0x04030201, captured=0x0807060504030201))
        self.assertEqual(value[:48].hex(), '425643310101010012345678123442348234123456789abc010203040200020008000000100000000102030405060708')

    def test_partial_chunks_and_multiple_packets(self):
        source = encode_frame(frame(1)) + encode_frame(frame(2)) + encode_stop(SESSION)
        for size in (1, 7, 47, 48, 49, 63, 64, 129, len(source)):
            decoder = FrameDecoder(SESSION)
            result = []
            for start in range(0, len(source), size):
                result.extend(decoder.feed(source[start:start + size]))
                self.assertLessEqual(decoder.allocated_bytes, HEADER_BYTES + MAX_PAYLOAD)
            decoder.finish()
            self.assertEqual(result, [frame(1), frame(2), Stop(SESSION)])

    def test_invalid_lengths_fail_before_allocation_and_remain_closed(self):
        invalid = bytearray(encode_frame(frame()))
        struct.pack_into('<I', invalid, 36, 0xffffffff)
        decoder = FrameDecoder()
        with self.assertRaises(ProtocolError):
            list(decoder.feed(invalid))
        self.assertEqual(decoder.allocated_bytes, HEADER_BYTES)
        with self.assertRaisesRegex(ProtocolError, 'closed'):
            list(decoder.feed(encode_stop(SESSION)))
        for offset, value in ((4, 2), (5, 99), (6, 2), (7, 1), (32, 9), (28, 3)):
            invalid = bytearray(encode_frame(frame()))
            invalid[offset] = value
            with self.assertRaises(ProtocolError):
                list(FrameDecoder().feed(invalid))

    def test_stale_session_stop_and_truncated_eof(self):
        with self.assertRaisesRegex(ProtocolError, 'session'):
            list(FrameDecoder(OTHER).feed(encode_frame(frame())))
        invalid = bytearray(encode_stop(SESSION))
        invalid[36] = 1
        with self.assertRaisesRegex(ProtocolError, 'STOP'):
            list(FrameDecoder().feed(invalid))
        for size in (1, 47, 48, 55):
            decoder = FrameDecoder()
            list(decoder.feed(encode_frame(frame())[:size]))
            with self.assertRaisesRegex(ProtocolError, 'inside a packet'):
                decoder.finish()
        FrameDecoder().finish()

    def test_bounded_queue_latest_frame_and_repeat(self):
        pending = LatestFrameQueue(SESSION)
        for i in range(100):
            self.assertTrue(pending.enqueue(frame(i), i))
        self.assertEqual(pending.stats['pending'], MAX_PENDING)
        self.assertEqual(pending.stats['dropped'], 100 - MAX_PENDING)
        self.assertLessEqual(pending.stats['retainedBytes'], MAX_PENDING * len(PIXELS))
        self.assertEqual(pending.select(100), (frame(99), False))
        self.assertEqual(pending.select(1000), (frame(99), True))
        self.assertEqual(pending.stats['pending'], 0)

    def test_fixed_buffer_uses_receiver_arrival_and_reset_removes_old_frames(self):
        for delay in (100, 200):
            pending = LatestFrameQueue(SESSION, delay)
            for i, arrival in enumerate((0, 50, 100)):
                pending.enqueue(frame(i), arrival)
            self.assertIsNone(pending.select(delay - 1))
            self.assertEqual(pending.select(delay), (frame(0), False))
            self.assertEqual(pending.select(delay + 100), (frame(2), False))
            self.assertEqual(pending.stats['dropped'], 1)
            pending.reset(OTHER)
            self.assertIsNone(pending.select(1000))
            self.assertFalse(pending.enqueue(frame(0), 101))
            self.assertTrue(pending.enqueue(frame(0, OTHER), 101))
            self.assertEqual(pending.select(101), (frame(0, OTHER), False))

    def test_duplicates_and_backwards_clocks_do_not_replace_good_frame(self):
        pending = LatestFrameQueue(SESSION)
        pending.enqueue(frame(4), 20)
        self.assertFalse(pending.enqueue(frame(5, OTHER), 21))
        self.assertFalse(pending.enqueue(frame(4), 21))
        self.assertFalse(pending.enqueue(frame(5, captured=3999), 21))
        self.assertFalse(pending.enqueue(frame(5), 19))
        self.assertEqual(pending.stats['rejected'], 4)
        self.assertEqual(pending.select(20), (frame(4), False))


class HelperProcess:
    def __init__(self, value=SESSION, timeout=2000):
        self.events = queue.Queue()
        self.process = subprocess.Popen([
            sys.executable, '-u', str(Path(__file__).with_name('virtualcam_helper.py')),
            '--simulate', '--session', value, '--request-id', OTHER,
            '--width', '2', '--height', '2', '--fps', '15',
            '--first-frame-timeout-ms', str(timeout), '--report-interval-ms', '100',
        ], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        self.history = []
        self.reader = threading.Thread(target=self._read, daemon=True)
        self.reader.start()

    def _read(self):
        for line in self.process.stdout:
            try:
                self.events.put(json.loads(line))
            except Exception as error:
                self.events.put(error)

    def event(self, name, timeout=4):
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            try:
                value = self.events.get(timeout=max(0.001, deadline - time.monotonic()))
            except queue.Empty:
                break
            if isinstance(value, Exception):
                raise value
            self.history.append(value)
            if value['event'] == name:
                return value
        raise AssertionError(f'Timed out waiting for {name}; history={self.history}; exit={self.process.poll()}')

    def ready(self):
        self.event('helper_started')
        return self.event('device_opened')

    def write(self, data):
        self.process.stdin.write(data)
        self.process.stdin.flush()

    def cleanup(self):
        if self.process.poll() is None:
            self.process.kill()
        self.process.wait(timeout=3)
        if not self.process.stdin.closed:
            self.process.stdin.close()
        self.reader.join(timeout=1)
        self.process.stdout.close()
        self.process.stderr.close()


class LifecycleTests(unittest.TestCase):
    def start(self, **kwargs):
        child = HelperProcess(**kwargs)
        self.addCleanup(child.cleanup)
        return child

    def test_receipts_first_frame_repeat_and_stop_without_closing_stdin(self):
        child = self.start()
        ready = child.ready()
        self.assertEqual(ready['evidence'], 'simulated')
        self.assertEqual(ready['backend'], 'simulated')
        data = encode_frame(frame(1))
        child.write(data[:17])
        child.write(data[17:])
        first = child.event('first_frame')
        self.assertEqual(first['sequence'], 1)
        self.assertEqual(first['newFrames'], 1)
        report = child.event('frames')
        if report['repeatedFrames'] == 0:
            report = child.event('frames')
        self.assertGreater(report['repeatedFrames'], 0)
        self.assertEqual(report['newFrames'], 1)
        child.write(encode_stop(SESSION))
        stopped = child.event('stopped')
        self.assertEqual(stopped['reason'], 'stop')
        self.assertEqual(child.process.wait(timeout=2), 0)
        self.assertFalse(child.process.stdin.closed)
        for receipt in child.history:
            self.assertEqual(receipt['sessionId'], SESSION)
            self.assertEqual(receipt['requestId'], OTHER)
            self.assertEqual(receipt['evidence'], 'simulated')

    def test_eof_releases_process_and_restarting_does_not_emit_previous_frame(self):
        for value in (SESSION, OTHER):
            child = self.start(value=value)
            child.ready()
            child.process.stdin.close()
            stopped = child.event('stopped')
            self.assertEqual(stopped['sessionId'], value)
            self.assertEqual(stopped['reason'], 'eof')
            self.assertEqual(stopped['sentFrames'], 0)
            self.assertEqual(child.process.wait(timeout=2), 0)

    def test_partial_eof_and_stale_session_fail_with_structured_errors(self):
        for data, close_input in ((encode_frame(frame())[:55], True), (encode_frame(frame(1, OTHER)), False)):
            child = self.start()
            child.ready()
            child.write(data)
            if close_input:
                child.process.stdin.close()
            error = child.event('error')
            self.assertEqual(error['code'], 'protocol_error')
            stopped = child.event('stopped')
            self.assertEqual(stopped['sentFrames'], 0)
            self.assertEqual(child.process.wait(timeout=2), 2)

    def test_first_frame_timeout_does_not_leave_a_stdin_reader_process(self):
        child = self.start(timeout=150)
        child.ready()
        self.assertEqual(child.event('error')['code'], 'first_frame_timeout')
        self.assertEqual(child.event('stopped')['sentFrames'], 0)
        self.assertEqual(child.process.wait(timeout=2), 2)


if __name__ == '__main__':
    unittest.main()
