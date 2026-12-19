import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { stat } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import {
  encodeFrame, encodeStop, FrameProtocolError, MAX_FRAME_HEIGHT, MAX_FRAME_WIDTH,
  type BufferDelayMs,
} from '../../packages/avatar-core/src/frame-protocol.js';

export interface VirtualcamStatus {
  state: 'stopped' | 'starting' | 'sending' | 'stopping' | 'error';
  message: string;
  sessionId?: string;
  evidence?: 'simulated' | 'realOS';
  details?: Record<string, unknown>;
}
export interface VirtualcamConfig { width: number; height: number; fps: number; bufferMs: BufferDelayMs }
interface SupervisorOptions {
  onStatus: (status: VirtualcamStatus) => void;
  /** Development only. Every receipt/status remains explicitly simulated. */
  simulate?: boolean;
  startupTimeoutMs?: number;
  firstFrameTimeoutMs?: number;
  receiptTimeoutMs?: number;
  stopTimeoutMs?: number;
}
/** Python OBS producer; packaged macOS uses isolated mode, old development prototype remains compatible. */
export interface VirtualcamOptions extends SupervisorOptions {
  pythonPath: string;
  helperPath: string;
  isolatedPython?: boolean;
}
export type NativeCameraBackend = 'native-mf' | 'native-cmio';
/** Trusted main-process command. No renderer-supplied executable or arguments. */
export interface NativeVirtualcamOptions extends SupervisorOptions {
  executablePath: string;
  prefixArguments?: readonly string[];
  backend: NativeCameraBackend;
}
interface ResolvedOptions extends Required<SupervisorOptions> {
  executablePath: string;
  prefixArguments: readonly string[];
  requiredFiles: readonly string[];
  backend: 'obs' | NativeCameraBackend;
}
interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: Error) => void;
}
function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  // A stop may precede the caller awaiting start. Keep its rejection handled without changing the returned promise.
  void promise.catch(() => {});
  return { promise, resolve, reject };
}
interface Run {
  config: VirtualcamConfig;
  key: string;
  sessionId: string;
  requestId: string;
  ready: Deferred<void>;
  exited: Deferred<void>;
  child?: ChildProcessWithoutNullStreams;
  pending?: Uint8Array;
  writing: boolean;
  senderDropped: number;
  nextSequence: number;
  lastCapturedAtUs: bigint;
  helperStarted: boolean;
  deviceReady: boolean;
  firstFrame: boolean;
  stopping: boolean;
  closed: boolean;
  failed: boolean;
  forced: boolean;
  stoppedReceipt: boolean;
  stdout: string;
  stderr: string;
  decoder: StringDecoder;
  lastReceiptAt: number;
  lastReceiptMonotonicMs: number;
  lastSentFrames: number;
  lastDetails: Record<string, unknown>;
  startupTimer?: ReturnType<typeof setTimeout>;
  firstFrameTimer?: ReturnType<typeof setTimeout>;
  watchdog?: ReturnType<typeof setInterval>;
  stopTimer?: ReturnType<typeof setTimeout>;
  killTimer?: ReturnType<typeof setTimeout>;
}
const MAX_RECEIPT_CHARS = 16384;
const MAX_DIAGNOSTIC_CHARS = 8192;
const WINDOWS_ERRORS: Readonly<Record<string, string>> = {
  registration_required: '請在下方安裝 Belka 鏡頭元件。若已安裝，請按「重新檢查」。',
  installer_required: '請使用 Belka 的整合安裝程式完成鏡頭元件設定。',
  camera_unavailable: '無法啟動 Belka 鏡頭，請檢查系統攝影機權限，停止其他 Belka 輸出後重試。',
  unsupported_platform: '這一版 Belka 原生鏡頭需要 Windows 11 x64。',
  first_frame_timeout: '鏡頭收不到完整畫面。請停止輸出再重新開始。',
  protocol_error: '鏡頭影格通訊格式不符，請重新開啟 Belka；若再次發生，請保留診斷資訊。',
  pipe_unavailable: 'Belka 鏡頭連線無法建立，請停止其他 Belka 輸出後重試。',
};
const EVENTS = new Set(['helper_started', 'device_opened', 'first_frame', 'frames', 'error', 'stopped']);
function numeric(value: unknown): value is number { return typeof value === 'number' && Number.isFinite(value); }
function count(value: unknown): value is number { return numeric(value) && Number.isSafeInteger(value) && value >= 0; }
// Windows can keep an earlier broker between app upgrades. Only the stable
// protocol fields belong in the UI. Publishing a frame cannot prove reception.
function receiptDetails(backend: ResolvedOptions['backend'], value: Record<string, unknown>, droppedBySender: number): Record<string, unknown> {
  if (backend !== 'native-mf') return { ...value, droppedBySender };
  const result: Record<string, unknown> = { droppedBySender, receiverVerified: false };
  for (const key of ['event', 'sessionId', 'requestId', 'evidence', 'backend', 'device', 'reason', 'capturedAtUs']) {
    if (typeof value[key] === 'string') result[key] = value[key];
  }
  for (const key of ['protocolVersion', 'pid', 'width', 'height', 'fps', 'bufferMs', 'sequence',
    'sentFrames', 'newFrames', 'repeatedFrames', 'lastSequence', 'consumerDelivered', 'deliveredToMediaSource']) {
    if (count(value[key])) result[key] = value[key];
  }
  if (value.lastSequence === null) result.lastSequence = null;
  for (const key of ['monotonicMs', 'elapsedMs', 'actualFps']) {
    const number = value[key];
    if (numeric(number) && number >= 0) result[key] = number;
  }
  if (value.deliveryStage === 'broker_published') result.deliveryStage = value.deliveryStage;
  if (value.queue && typeof value.queue === 'object' && !Array.isArray(value.queue)) {
    const queue = value.queue as Record<string, unknown>;
    const stats: Record<string, number> = {};
    for (const key of ['pending', 'dropped', 'rejected', 'retainedBytes']) {
      const n = queue[key];
      if (count(n)) stats[key] = n;
    }
    result.queue = stats;
  }
  if (value.event === 'device_opened' && value.frameServerAccess && typeof value.frameServerAccess === 'object') {
    const access = value.frameServerAccess as Record<string, unknown>;
    if (access.scope === 'own_runtime_objects' && typeof access.tokenQuery === 'boolean' && typeof access.processQueryLimited === 'boolean') {
      result.frameServerAccess = { scope: access.scope, tokenQuery: access.tokenQuery, processQueryLimited: access.processQueryLimited };
    }
  }
  return result;
}
function message(error: unknown): string { return error instanceof Error ? error.message : String(error); }
function validateConfig(config: VirtualcamConfig): void {
  if (!Number.isInteger(config.width) || !Number.isInteger(config.height)
    || config.width < 2 || config.width > MAX_FRAME_WIDTH || config.width % 2
    || config.height < 2 || config.height > MAX_FRAME_HEIGHT || config.height % 2
    || !Number.isInteger(config.fps) || config.fps < 1 || config.fps > 30
    || ![0, 100, 200].includes(config.bufferMs)) {
    throw new FrameProtocolError('鏡頭設定須使用支援的偶數尺寸、1–30 FPS 與 0／100／200 ms 緩衝。');
  }
}

/** Owns one child/session, one in-flight stdin write and one replaceable newest pending frame.
 * The caller supplies trusted main-process runtime paths. Never expose paths or spawn arguments in preload.
 */
export class VirtualcamSupervisor {
  private readonly options: ResolvedOptions;
  private current: Run | undefined;
  private lastStatus: VirtualcamStatus = { state: 'stopped', message: '輸出已停止。' };
  constructor(options: VirtualcamOptions | NativeVirtualcamOptions) {
    const legacy = 'pythonPath' in options;
    const executablePath = legacy ? options.pythonPath : options.executablePath;
    const prefixArguments = legacy ? (options.isolatedPython?['-I','-B','-u','-X','utf8',options.helperPath]:['-u', options.helperPath]) : [...(options.prefixArguments ?? [])];
    const requiredFiles = legacy ? [executablePath, options.helperPath] : [executablePath];
    if (requiredFiles.some(file => !isAbsolute(file))) throw new Error('鏡頭執行元件必須使用完整路徑。');
    if (prefixArguments.length > 16 || prefixArguments.some(arg => typeof arg !== 'string' || arg.length > 4096 || /[\x00-\x1f]/.test(arg))) {
      throw new Error('鏡頭執行參數無效。');
    }
    if (!legacy && !['native-mf', 'native-cmio'].includes(options.backend)) throw new Error('不支援的原生鏡頭後端。');
    this.options = {
      ...options, executablePath, prefixArguments, requiredFiles,
      backend: legacy ? 'obs' : options.backend, simulate: options.simulate ?? false,
      startupTimeoutMs: options.startupTimeoutMs ?? 10000,
      firstFrameTimeoutMs: options.firstFrameTimeoutMs ?? 10000,
      receiptTimeoutMs: options.receiptTimeoutMs ?? 3500,
      stopTimeoutMs: options.stopTimeoutMs ?? 2000,
    };
    for (const value of [this.options.startupTimeoutMs, this.options.firstFrameTimeoutMs,
      this.options.receiptTimeoutMs, this.options.stopTimeoutMs]) {
      if (!Number.isInteger(value) || value < 100 || value > 60000) throw new Error('程序逾時須介於 100 與 60000 ms。');
    }
  }
  get status(): VirtualcamStatus { return this.lastStatus; }
  get stats(): { pendingFrames: number; writing: boolean; droppedBySender: number; childPid?: number } {
    const run = this.current;
    return {
      pendingFrames: run?.pending === undefined ? 0 : 1,
      writing: run?.writing ?? false, droppedBySender: run?.senderDropped ?? 0,
      ...(run?.child?.pid === undefined ? {} : { childPid: run.child.pid }),
    };
  }
  private publish(run: Run | undefined, state: VirtualcamStatus['state'], text: string, details?: Record<string, unknown>): void {
    this.lastStatus = {
      state, message: text,
      ...(run === undefined ? {} : { sessionId: run.sessionId, evidence: this.options.simulate ? 'simulated' as const : 'realOS' as const }),
      ...(details === undefined ? {} : { details }),
    };
    try { this.options.onStatus(this.lastStatus); } catch { /* UI teardown must not prevent helper cleanup. */ }
  }
  async start(config: VirtualcamConfig): Promise<void> {
    validateConfig(config);
    const key = JSON.stringify(config);
    if (this.current !== undefined) {
      if (this.current.key === key && !this.current.stopping && !this.current.failed) return this.current.ready.promise;
      throw new Error('請先停止目前輸出並等待程序結束，再變更鏡頭設定。');
    }
    const run: Run = {
      config: { ...config }, key, sessionId: randomUUID(), requestId: randomUUID(),
      ready: deferred<void>(), exited: deferred<void>(), writing: false,
      senderDropped: 0, nextSequence: 0, lastCapturedAtUs: -1n,
      helperStarted: false, deviceReady: false, firstFrame: false, stopping: false,
      closed: false, failed: false, forced: false, stoppedReceipt: false,
      stdout: '', stderr: '', decoder: new StringDecoder('utf8'),
      lastReceiptAt: performance.now(), lastReceiptMonotonicMs: -1,
      lastSentFrames: 0, lastDetails: {},
    };
    this.current = run;
    this.publish(run, 'starting', this.options.simulate ? '正在啟動模擬輸出，不會連接鏡頭。' : '正在開啟虛擬鏡頭。');
    void this.launch(run);
    return run.ready.promise;
  }
  private async launch(run: Run): Promise<void> {
    try {
      const files = await Promise.all(this.options.requiredFiles.map(file => stat(file)));
      if (files.some(file => !file.isFile())) throw new Error('鏡頭執行元件路徑不是檔案。');
      if (run.stopping || run.closed || this.current !== run) { this.finish(run); return; }
      const env = { ...process.env };
      for (const name of Object.keys(env)) {
        if (['PYTHONPATH', 'PYTHONHOME', 'PYTHONSTARTUP', 'PYTHONINSPECT'].includes(name.toUpperCase())) delete env[name];
      }
      env.PYTHONNOUSERSITE = '1'; env.PYTHONUNBUFFERED = '1'; env.PYTHONUTF8 = '1';
      const child = spawn(this.options.executablePath, [
        ...this.options.prefixArguments,
        '--session', run.sessionId, '--request-id', run.requestId,
        '--width', String(run.config.width), '--height', String(run.config.height),
        '--fps', String(run.config.fps), '--buffer-ms', String(run.config.bufferMs),
        '--first-frame-timeout-ms', String(this.options.firstFrameTimeoutMs),
        ...(this.options.simulate ? ['--simulate'] : []),
      ], { windowsHide: true, shell: false, stdio: ['pipe', 'pipe', 'pipe'], env });
      run.child = child;
      run.startupTimer = setTimeout(() => this.fail(run, 'startup_timeout', '鏡頭啟動逾時，請停止其他鏡頭輸出並重試。'), this.options.startupTimeoutMs);
      run.watchdog = setInterval(() => {
        if (run.firstFrame && !run.stopping && performance.now() - run.lastReceiptAt > this.options.receiptTimeoutMs) {
          this.fail(run, 'receipt_timeout', '鏡頭送幀回報已中斷，輸出已停止；請重試。');
        }
      }, Math.min(500, this.options.receiptTimeoutMs / 2));
      child.stdout.on('data', (chunk: Buffer) => this.readReceipts(run, chunk));
      child.stderr.on('data', (chunk: Buffer) => { run.stderr = (run.stderr + chunk.toString('utf8')).slice(-MAX_DIAGNOSTIC_CHARS); });
      child.stdin.on('error', error => { if (!run.stopping) this.fail(run, 'stdin_failed', '鏡頭影格通訊失敗，請重新開始。', message(error)); });
      child.on('error', error => {
        this.fail(run, 'spawn_failed', '鏡頭執行元件無法啟動，請重新安裝符合本機的程式套件。', message(error));
      });
      child.on('close', (code, signal) => {
        if (!run.stopping && !run.failed) this.fail(run, 'helper_exited', '鏡頭程序已意外結束，請重新開始。', `exit=${code}; signal=${signal}`);
        this.finish(run);
      });
    } catch (error) {
      if (run.closed || run.stopping) { this.finish(run); return; }
      this.fail(run, 'runtime_missing', '找不到鏡頭執行元件，請重新安裝符合本機的程式套件。', message(error));
      if (run.child === undefined) this.finish(run);
    }
  }
  submitFrame(bgra: Uint8Array, capturedAtUs: bigint = process.hrtime.bigint() / 1000n): boolean {
    const run = this.current;
    if (run === undefined || run.stopping || run.failed || run.closed) return false;
    try {
      if (capturedAtUs < run.lastCapturedAtUs) throw new FrameProtocolError('影格時間戳不可倒退。');
      if (run.nextSequence > 0xffffffff) throw new FrameProtocolError('影格序號已用盡，請停止後重新開始。');
      const bytes = encodeFrame({
        sessionId: run.sessionId, sequence: run.nextSequence++, capturedAtUs,
        width: run.config.width, height: run.config.height, stride: run.config.width * 4,
        pixelFormat: 'BGRA8', payload: bgra,
      });
      run.lastCapturedAtUs = capturedAtUs;
      if (run.pending !== undefined) run.senderDropped++;
      run.pending = bytes;
      this.flush(run);
      return true;
    } catch (error) {
      this.fail(run, 'frame_invalid', '輸出影格格式不符，已停止輸出；請重新開始。', message(error));
      return false;
    }
  }
  private flush(run: Run): void {
    if (run.writing || !run.deviceReady || run.stopping || run.closed || run.pending === undefined) return;
    const child = run.child;
    if (child === undefined || !child.stdin.writable) { this.fail(run, 'stdin_closed', '鏡頭影格通訊已關閉，請重新開始。'); return; }
    const bytes = run.pending;
    delete run.pending;
    run.writing = true;
    try {
      // Do not write another frame until this callback: Node's writable buffer stays at one frame.
      child.stdin.write(bytes, error => {
        run.writing = false;
        if (error && !run.stopping) this.fail(run, 'write_failed', '無法傳送鏡頭影格，請重新開始。', message(error));
        if (!run.stopping && !run.closed) this.flush(run);
      });
    } catch (error) {
      run.writing = false;
      this.fail(run, 'write_failed', '無法傳送鏡頭影格，請重新開始。', message(error));
    }
  }
  private readReceipts(run: Run, chunk: Buffer): void {
    if (run.closed) return;
    run.stdout += run.decoder.write(chunk);
    try {
      let newline: number;
      while ((newline = run.stdout.indexOf('\n')) >= 0) {
        if (newline > MAX_RECEIPT_CHARS) throw new Error('helper receipt exceeds maximum length');
        const line = run.stdout.slice(0, newline).trim();
        run.stdout = run.stdout.slice(newline + 1);
        if (!line) throw new Error('empty helper receipt');
        this.receipt(run, JSON.parse(line));
      }
      if (run.stdout.length > MAX_RECEIPT_CHARS) throw new Error('unterminated helper receipt exceeds maximum length');
    } catch (error) {
      run.stdout = '';
      this.fail(run, 'receipt_invalid', '鏡頭程序的回報格式不符，輸出已停止。', message(error));
    }
  }
  private receipt(run: Run, input: unknown): void {
    if (input === null || typeof input !== 'object' || Array.isArray(input)) throw new Error('receipt must be an object');
    const value = input as Record<string, unknown>;
    const event = value.event;
    const expectedEvidence = this.options.simulate ? 'simulated' : 'realOS';
    if (typeof event !== 'string' || !EVENTS.has(event) || value.protocolVersion !== 1
      || value.sessionId !== run.sessionId || value.requestId !== run.requestId
      || value.evidence !== expectedEvidence || value.pid !== run.child?.pid
      || !numeric(value.monotonicMs) || value.monotonicMs < run.lastReceiptMonotonicMs) {
      throw new Error('receipt protocol, session, request, evidence, pid, or monotonic clock mismatch');
    }
    run.lastReceiptMonotonicMs = value.monotonicMs;
    run.lastReceiptAt = performance.now();
    if (event === 'helper_started') {
      if (run.helperStarted) throw new Error('duplicate helper_started receipt');
      run.helperStarted = true;
      return;
    }
    if (!run.helperStarted) throw new Error('receipt arrived before helper_started');
    if (event === 'device_opened') {
      if (run.deviceReady || value.width !== run.config.width || value.height !== run.config.height
        || value.fps !== run.config.fps || value.bufferMs !== run.config.bufferMs
        || value.backend !== (this.options.simulate ? 'simulated' : this.options.backend)
        || typeof value.device !== 'string' || !value.device) throw new Error('device configuration mismatch');
      run.deviceReady = true;
      clearTimeout(run.startupTimer);
      run.lastDetails = receiptDetails(this.options.backend, value, run.senderDropped);
      if (!run.stopping && !run.failed) {
        this.publish(run, 'starting', this.options.simulate ? '模擬程序已就緒，正在等候第一幀。' : '虛擬鏡頭已開啟，正在等候第一幀。', run.lastDetails);
        run.firstFrameTimer = setTimeout(() => this.fail(run, 'first_frame_timeout', '等候第一幀逾時。請重新開始輸出。'), this.options.firstFrameTimeoutMs);
        run.ready.resolve();
        this.flush(run);
      }
      return;
    }
    if (event === 'error') {
      if (typeof value.code !== 'string' || typeof value.message !== 'string') throw new Error('invalid error receipt');
      const text = this.options.backend === 'native-mf' ? WINDOWS_ERRORS[value.code] ?? 'Belka 鏡頭輸出中斷，請停止後重新開始；若再次發生，請保留診斷資訊。' : value.message;
      this.fail(run, value.code, text, typeof value.detail === 'string' ? value.detail : value.message);
      return;
    }
    if (event === 'stopped') {
      if (run.stoppedReceipt || typeof value.reason !== 'string') throw new Error('invalid or duplicate stopped receipt');
      run.stoppedReceipt = true;
      run.lastDetails = receiptDetails(this.options.backend, value, run.senderDropped);
      return;
    }
    if (!run.deviceReady) throw new Error('frame receipt arrived before device_opened');
    if (!count(value.sentFrames) || !count(value.newFrames) || !count(value.repeatedFrames)
      || value.sentFrames !== value.newFrames + value.repeatedFrames || value.sentFrames < run.lastSentFrames) {
      throw new Error('invalid or backwards frame counters');
    }
    run.lastSentFrames = value.sentFrames;
    if (event === 'first_frame') {
      if (run.firstFrame || value.sentFrames < 1 || !count(value.sequence)) throw new Error('invalid or duplicate first_frame');
      run.firstFrame = true;
      clearTimeout(run.firstFrameTimer);
    } else if (event === 'frames') {
      if (!numeric(value.actualFps) || value.actualFps < 0 || (value.sentFrames > 0 && !run.firstFrame)) throw new Error('invalid frame rate or missing first_frame');
    }
    run.lastDetails = receiptDetails(this.options.backend, value, run.senderDropped);
    if (run.firstFrame && !run.stopping && !run.failed) {
      this.publish(run, 'sending', this.options.simulate ? '正在模擬送幀，不會連接虛擬鏡頭。' : '正在向本機虛擬鏡頭送幀；請在會議軟體選擇鏡頭確認接收。', run.lastDetails);
    }
  }
  private clearActivityTimers(run: Run): void {
    clearTimeout(run.startupTimer); clearTimeout(run.firstFrameTimer); clearInterval(run.watchdog);
  }
  private fail(run: Run, code: string, text: string, detail?: string): void {
    if (run.closed || run.failed) return;
    run.failed = true;
    run.ready.reject(new Error(text));
    this.publish(run, 'error', text, { code, ...(detail === undefined ? {} : { detail }), diagnostic: run.stderr });
    this.shutdown(run, false);
  }
  private shutdown(run: Run, announce: boolean): void {
    if (run.closed || run.stopping) return;
    run.stopping = true;
    delete run.pending;
    this.clearActivityTimers(run);
    run.ready.reject(new Error('輸出在鏡頭就緒前已停止。'));
    if (announce) this.publish(run, 'stopping', '正在停止輸出並釋放鏡頭。');
    const child = run.child;
    if (child === undefined) { this.finish(run); return; }
    try { child.stdin.end(encodeStop(run.sessionId)); } catch { /* Kill fallback below remains authoritative. */ }
    run.stopTimer = setTimeout(() => {
      if (run.closed) return;
      run.forced = true;
      child.kill('SIGKILL');
      run.killTimer = setTimeout(() => {
        if (run.closed) return;
        const error = new Error('無法確認鏡頭程序已結束；請關閉程式後再試。');
        this.publish(run, 'error', error.message, { code: 'cleanup_timeout', pid: child.pid, diagnostic: run.stderr });
        run.exited.reject(error);
        // Keep current bound to this child: never start a second camera owner without close evidence.
      }, 1000);
    }, this.options.stopTimeoutMs);
  }
  private finish(run: Run): void {
    if (run.closed) return;
    run.closed = true;
    this.clearActivityTimers(run);
    clearTimeout(run.stopTimer); clearTimeout(run.killTimer);
    delete run.pending;
    run.writing = false;
    run.ready.reject(new Error('鏡頭程序已結束。'));
    if (this.current === run) this.current = undefined;
    if (!run.failed) {
      this.publish(run, 'stopped', run.forced ? '已停止輸出，並結束無回應的鏡頭程序。' : '已停止輸出並釋放鏡頭。', {
        ...run.lastDetails, forcedTermination: run.forced, stoppedReceipt: run.stoppedReceipt,
      });
    }
    run.exited.resolve();
  }
  async stop(): Promise<void> {
    const run = this.current;
    if (run === undefined) {
      this.publish(undefined, 'stopped', '已停止輸出。');
      return;
    }
    this.shutdown(run, true);
    return run.exited.promise;
  }
}
