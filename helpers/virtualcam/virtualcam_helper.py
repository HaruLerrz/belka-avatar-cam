"""One session per process. stdin=BVC1, stdout=JSON receipts, stderr=diagnostics.

--simulate is a null sink and provides simulated evidence only. Real mode writes only
OBS Virtual Camera; it never opens a physical camera or microphone.
"""
from __future__ import annotations

import argparse
import contextlib
import json
import os
import platform
import signal
import sys
import threading
import time
import uuid

# Isolated production Python omits the script directory. Bind the only sibling
# module before adding this trusted directory; no PYTHONPATH/current-directory imports.
import hashlib
from pathlib import Path
_protocol_path = Path(__file__).absolute().with_name('frame_protocol.py')
_protocol_info = _protocol_path.lstat()
if _protocol_path.is_symlink() or not _protocol_path.is_file() or _protocol_info.st_size > 65536:
    raise RuntimeError('Untrusted virtual-camera protocol module')
if hashlib.sha256(_protocol_path.read_bytes()).hexdigest() != '2867915193dc881a4c13719bb2e0ed3b772977883c1bf0501c411fde3e4557a6':
    raise RuntimeError('Virtual-camera protocol module SHA-256 mismatch')
sys.path.insert(0, str(_protocol_path.parent))
from frame_protocol import Frame, FrameDecoder, LatestFrameQueue, ProtocolError, Stop, geometry, session_id


class HelperFailure(RuntimeError):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


class SimulationSink:
    device = 'simulation://null-sink'
    backend = 'simulated'
    versions: dict = {}

    def send(self, frame: Frame) -> None:
        pass

    def close(self) -> None:
        pass


class OBSSink:
    def __init__(self, width: int, height: int, fps: int):
        if sys.platform not in ('win32', 'darwin'):
            raise HelperFailure('unsupported_platform', '此版本的 OBS 鏡頭輸出僅支援 Windows 與 macOS。')
        try:
            with contextlib.redirect_stdout(sys.stderr):
                import numpy
                import pyvirtualcam
            self.numpy = numpy
            self.versions = {'numpy': numpy.__version__, 'pyvirtualcam': pyvirtualcam.__version__}
        except ImportError as error:
            raise HelperFailure('runtime_missing', '鏡頭執行元件不完整，請重新安裝對應作業系統的程式套件。') from error
        except OSError as error:
            raise HelperFailure('runtime_load_failed', '鏡頭元件載入失敗，請確認程式套件符合本機作業系統與 CPU 架構。') from error
        try:
            with contextlib.redirect_stdout(sys.stderr):
                self.camera = pyvirtualcam.Camera(width=width, height=height, fps=fps,
                                                  fmt=pyvirtualcam.PixelFormat.BGR,
                                                  backend='obs', print_fps=False)
            self.device = self.camera.device
            self.backend = self.camera.backend
        except Exception as error:
            raise HelperFailure('camera_unavailable', '無法開啟 OBS 虛擬鏡頭。請安裝或啟用 OBS 鏡頭元件，關閉其他正在輸出到同一鏡頭的程式後重試；macOS 請另檢查 Camera Extension 授權。') from error

    def send(self, frame: Frame) -> None:
        np = self.numpy
        bgra = np.frombuffer(frame.payload, dtype=np.uint8).reshape(frame.height, frame.width, 4)
        bgr = np.ascontiguousarray(bgra[:, :, :3])
        # Composite nonopaque pixels over black explicitly, avoiding channel-order/alpha ambiguity.
        alpha = bgra[:, :, 3]
        if not np.all(alpha == 255):
            bgr = ((bgr.astype(np.uint16) * alpha[:, :, None].astype(np.uint16)) // 255).astype(np.uint8)
        with contextlib.redirect_stdout(sys.stderr):
            self.camera.send(bgr)

    def close(self) -> None:
        with contextlib.redirect_stdout(sys.stderr):
            self.camera.close()


def arguments(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description='Belka Avatar Cam BVC1 virtual-camera helper')
    parser.add_argument('--session', required=True)
    parser.add_argument('--request-id')
    parser.add_argument('--width', type=int, default=640)
    parser.add_argument('--height', type=int, default=360)
    parser.add_argument('--fps', type=int, default=15)
    parser.add_argument('--buffer-ms', type=int, choices=(0, 100, 200), default=0)
    parser.add_argument('--simulate', action='store_true', help='Development null sink; does not open a camera')
    parser.add_argument('--first-frame-timeout-ms', type=int, default=10000)
    parser.add_argument('--report-interval-ms', type=int, default=1000)
    args = parser.parse_args(argv)
    try:
        args.session = session_id(args.session)
        args.request_id = session_id(args.request_id or str(uuid.uuid4()))
        geometry(args.width, args.height, args.width * 4, args.width * args.height * 4)
        if not 1 <= args.fps <= 30:
            raise ProtocolError('fps must be between 1 and 30')
        if not 100 <= args.first_frame_timeout_ms <= 60000:
            raise ProtocolError('first-frame timeout must be between 100 and 60000 ms')
        if not 100 <= args.report_interval_ms <= 5000:
            raise ProtocolError('report interval must be between 100 and 5000 ms')
    except ProtocolError as error:
        parser.error(str(error))
    return args


def run(args: argparse.Namespace) -> int:
    receipt_stream = sys.stdout
    evidence = 'simulated' if args.simulate else 'realOS'
    stop_event = threading.Event()
    input_result: dict = {'reason': 'eof', 'error': None}
    queue = LatestFrameQueue(args.session, args.buffer_ms)
    sink: SimulationSink | OBSSink | None = None
    reader: threading.Thread | None = None
    sent = 0
    unique = 0
    repeated = 0
    last_sequence: int | None = None
    started = time.monotonic()
    exit_code = 0
    reason = 'stopped'

    def emit(event: str, **fields) -> None:
        receipt = {'event': event, 'protocolVersion': 1, 'sessionId': args.session,
                   'requestId': args.request_id, 'evidence': evidence, 'pid': os.getpid(),
                   'monotonicMs': time.monotonic() * 1000, **fields}
        receipt_stream.write(json.dumps(receipt, ensure_ascii=True, separators=(',', ':')) + '\n')
        receipt_stream.flush()

    def receive() -> None:
        decoder = FrameDecoder(args.session)
        try:
            # os.read avoids a buffered-stdin lock during bounded daemon-thread shutdown.
            while not stop_event.is_set():
                chunk = os.read(sys.stdin.fileno(), 65536)
                if not chunk:
                    decoder.finish()
                    input_result['reason'] = 'eof'
                    return
                for packet in decoder.feed(chunk):
                    if isinstance(packet, Stop):
                        input_result['reason'] = 'stop'
                        return
                    if packet.width != args.width or packet.height != args.height:
                        raise ProtocolError('frame dimensions differ from the opened camera')
                    queue.enqueue(packet, time.monotonic() * 1000)
        except Exception as error:
            input_result['error'] = error
            input_result['reason'] = 'protocol_error' if isinstance(error, ProtocolError) else 'input_error'
        finally:
            stop_event.set()

    def request_stop(signum, _frame) -> None:
        input_result['reason'] = 'signal'
        stop_event.set()

    for signum in (signal.SIGINT, signal.SIGTERM):
        signal.signal(signum, request_stop)
    try:
        emit('helper_started', platform=sys.platform, architecture=platform.machine(),
             python=platform.python_version(), width=args.width, height=args.height,
             fps=args.fps, bufferMs=args.buffer_ms, maxPendingFrames=8)
        sink = SimulationSink() if args.simulate else OBSSink(args.width, args.height, args.fps)
        emit('device_opened', device=sink.device, backend=sink.backend, versions=sink.versions,
             width=args.width, height=args.height, fps=args.fps, bufferMs=args.buffer_ms)
        reader = threading.Thread(target=receive, name='bvc1-stdin', daemon=True)
        reader.start()
        period = 1.0 / args.fps
        next_frame_at = time.monotonic()
        next_report_at = next_frame_at + args.report_interval_ms / 1000
        ready_at = next_frame_at
        while not stop_event.is_set():
            now = time.monotonic()
            if sent == 0 and now - ready_at > args.first_frame_timeout_ms / 1000:
                raise HelperFailure('first_frame_timeout', '尚未收到完整影格，請停止輸出後重新開始。')
            if now < next_frame_at:
                stop_event.wait(min(next_frame_at - now, 0.05))
                continue
            selected = queue.select(now * 1000)
            if selected is not None:
                frame, is_repeat = selected
                sink.send(frame)
                sent += 1
                repeated += int(is_repeat)
                unique += int(not is_repeat)
                last_sequence = frame.sequence
                if sent == 1:
                    emit('first_frame', sequence=frame.sequence, capturedAtUs=str(frame.captured_at_us),
                         sentFrames=sent, newFrames=unique, repeatedFrames=repeated)
            now = time.monotonic()
            if now >= next_report_at:
                elapsed = max(now - ready_at, 0.000001)
                emit('frames', sentFrames=sent, newFrames=unique, repeatedFrames=repeated,
                     actualFps=sent / elapsed, lastSequence=last_sequence, queue=queue.stats)
                next_report_at = now + args.report_interval_ms / 1000
            # Never catch up a burst after a slow native send or a suspended process.
            next_frame_at = max(next_frame_at + period, now)
        reason = input_result['reason']
        if input_result['error'] is not None:
            error = input_result['error']
            print(f'{type(error).__name__}: {error}', file=sys.stderr, flush=True)
            emit('error', code=reason, message='影格通訊中斷或格式不符，請停止輸出後重新開始。', detail=str(error))
            exit_code = 2
    except HelperFailure as error:
        reason = error.code
        print(f'{error.code}: {error.__cause__ or error}', file=sys.stderr, flush=True)
        emit('error', code=error.code, message=str(error), detail=str(error.__cause__ or error))
        exit_code = 2
    except Exception as error:
        reason = 'output_failed'
        print(f'{type(error).__name__}: {error}', file=sys.stderr, flush=True)
        emit('error', code=reason, message='鏡頭輸出失敗，請停止後重試並查看診斷資訊。', detail=str(error))
        exit_code = 2
    finally:
        stop_event.set()
        queue.clear()
        if reader is not None:
            reader.join(timeout=0.1)
        if sink is not None:
            try:
                sink.close()
            except Exception as error:
                print(f'camera close failed: {error}', file=sys.stderr, flush=True)
                reason = 'close_failed'
                exit_code = 2
        emit('stopped', reason=reason, sentFrames=sent, newFrames=unique,
             repeatedFrames=repeated, lastSequence=last_sequence,
             elapsedMs=(time.monotonic() - started) * 1000)
    return exit_code


if __name__ == '__main__':
    raise SystemExit(run(arguments()))
