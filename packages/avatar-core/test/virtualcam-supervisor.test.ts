import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { VirtualcamSupervisor, type VirtualcamStatus, type VirtualcamOptions } from '../../../apps/desktop/virtualcam-supervisor.js';

const pythonPath = execFileSync(process.env.BELKA_TEST_PYTHON ?? 'python', ['-c', 'import sys; print(sys.executable)'], { encoding: 'utf8', windowsHide: true }).trim();
// Tests are bundled into build/test; use the repository root without depending on caller cwd.
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const helperPath = join(repo, 'helpers', 'virtualcam', 'virtualcam_helper.py');
const config = { width: 2, height: 2, fps: 15, bufferMs: 0 as const };
const pixels = new Uint8Array(16).fill(255);
function create(options: Partial<VirtualcamOptions> = {}): { camera: VirtualcamSupervisor; events: VirtualcamStatus[] } {
  const events: VirtualcamStatus[] = [];
  const camera = new VirtualcamSupervisor({
    pythonPath, helperPath, simulate: true, stopTimeoutMs: 300,
    startupTimeoutMs: 3000, firstFrameTimeoutMs: 2000, receiptTimeoutMs: 3500,
    onStatus: status => events.push(status), ...options,
  });
  return { camera, events };
}
async function waitFor(predicate: () => boolean, timeoutMs = 4000): Promise<void> {
  const end = performance.now() + timeoutMs;
  while (!predicate()) {
    if (performance.now() >= end) throw new Error('Timed out waiting for supervisor state');
    await new Promise(resolve => setTimeout(resolve, 10));
  }
}

test('supervisor gates sending on first-frame receipt, starts once and cleans up before restart', async t => {
  const { camera, events } = create();
  t.after(() => camera.stop());
  await camera.start(config);
  assert.equal(camera.status.state, 'starting');
  const firstSession = camera.status.sessionId;
  const pid = camera.stats.childPid;
  await camera.start(config);
  assert.equal(camera.stats.childPid, pid);
  assert.equal(camera.submitFrame(pixels), true);
  await waitFor(() => camera.status.state === 'sending');
  assert.equal(camera.status.evidence, 'simulated');
  assert.equal(camera.status.details?.event, 'first_frame');
  await camera.stop();
  assert.equal(camera.status.state, 'stopped');
  assert.equal(camera.stats.childPid, undefined);
  assert.equal(camera.stats.pendingFrames, 0);
  await camera.start(config);
  assert.notEqual(camera.status.sessionId, firstSession);
  assert.equal(camera.status.state, 'starting');
  await camera.stop();
  assert.equal(events.filter(value => value.state === 'sending').length, 1);
});

test('sender retains at most one replaceable pending frame under backpressure', async t => {
  const { camera } = create();
  t.after(() => camera.stop());
  await camera.start(config);
  for (let i = 0; i < 1000; i++) {
    assert.equal(camera.submitFrame(pixels, BigInt(i)), true);
    assert.ok(camera.stats.pendingFrames <= 1);
  }
  assert.ok(camera.stats.droppedBySender >= 998);
  await waitFor(() => camera.status.state === 'sending');
  await camera.stop();
  assert.equal(camera.stats.writing, false);
});

test('no first frame, invalid frame and missing runtime all fail with cleanup', async t => {
  const noFrame = create({ firstFrameTimeoutMs: 200 });
  t.after(() => noFrame.camera.stop());
  await noFrame.camera.start(config);
  await waitFor(() => noFrame.camera.status.state === 'error');
  assert.equal(noFrame.camera.status.details?.code, 'first_frame_timeout');
  await waitFor(() => noFrame.camera.stats.childPid === undefined);

  const invalidFrame = create();
  t.after(() => invalidFrame.camera.stop());
  await invalidFrame.camera.start(config);
  assert.equal(invalidFrame.camera.submitFrame(new Uint8Array(1)), false);
  assert.equal(invalidFrame.camera.status.details?.code, 'frame_invalid');
  await waitFor(() => invalidFrame.camera.stats.childPid === undefined);

  const missing = create({ pythonPath: join(repo, 'local-data', 'missing-python.exe') });
  await assert.rejects(missing.camera.start(config), /執行元件/);
  assert.equal(missing.camera.status.state, 'error');
  assert.equal(missing.camera.stats.childPid, undefined);
});

const fakeHelper = String.raw`
import json, os, signal, struct, sys, time
args = sys.argv[1:]
def arg(name): return args[args.index(name) + 1]
common = dict(protocolVersion=1, sessionId=arg('--session'), requestId=arg('--request-id'), evidence='simulated', pid=os.getpid())
def emit(event, **fields):
    print(json.dumps(dict(common, event=event, monotonicMs=time.monotonic()*1000, **fields)), flush=True)
MODE = '__MODE__'
if MODE == 'extended':
    common.update(previousClientVerified=False, receiverVerified=True, droppedBySender=123,
                  arbitrary={'clientName': 'unexpected'}, queue=dict(pending=2, dropped=4, rejected=0, retainedBytes=48, clientName='unexpected'))
if MODE == 'foreign':
    common['sessionId'] = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
emit('helper_started')
if MODE == 'oversize':
    print('x' * 17000, flush=True)
else:
    emit('device_opened', width=int(arg('--width')), height=int(arg('--height')), fps=int(arg('--fps')), bufferMs=int(arg('--buffer-ms')), backend='simulated', device='simulation://fault-injection')
if MODE in ('silent', 'extended'):
    def read_exact(size):
        result = b''
        while len(result) < size:
            part = os.read(0, size - len(result))
            if not part: raise RuntimeError('unexpected EOF')
            result += part
        return result
    header = read_exact(48)
    read_exact(struct.unpack_from('<I', header, 36)[0])
    emit('first_frame', sequence=struct.unpack_from('<I', header, 24)[0], sentFrames=1, newFrames=1, repeatedFrames=0)
    if MODE == 'extended':
        emit('frames', sentFrames=2, newFrames=1, repeatedFrames=1, actualFps=15.0,
             deliveredToMediaSource=7, lastSequence=1, deliveryStage='broker_published')
        read_exact(48)
        emit('stopped', reason='stop', sentFrames=2, newFrames=1, repeatedFrames=1)
        sys.exit(0)
signal.signal(signal.SIGTERM, lambda *_: None)
while True: time.sleep(1)
`;
async function helperFixture(t: { after: (fn: () => Promise<void>) => void }, mode: string): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'belka-virtualcam-test-'));
  const path = join(folder, 'fault-helper.py');
  await writeFile(path, fakeHelper.replace('__MODE__', mode), 'utf8');
  t.after(() => rm(folder, { recursive: true, force: true }));
  return path;
}

for (const mode of ['foreign', 'oversize']) {
  test(`untrusted ${mode} receipts fail closed and cannot claim camera output`, async t => {
    const path = await helperFixture(t, mode);
    const { camera, events } = create({ helperPath: path, stopTimeoutMs: 150 });
    t.after(() => camera.stop());
    await assert.rejects(camera.start(config), /回報格式/);
    assert.equal(camera.status.details?.code, 'receipt_invalid');
    assert.equal(events.some(value => value.state === 'sending'), false);
    await waitFor(() => camera.stats.childPid === undefined);
  });
}

test('receipt watchdog stops silent helper after an acknowledged first frame', async t => {
  const path = await helperFixture(t, 'silent');
  const { camera } = create({ helperPath: path, receiptTimeoutMs: 200, stopTimeoutMs: 150 });
  t.after(() => camera.stop());
  await camera.start(config);
  camera.submitFrame(pixels);
  await waitFor(() => camera.status.state === 'sending');
  await waitFor(() => camera.status.state === 'error');
  assert.equal(camera.status.details?.code, 'receipt_timeout');
  await waitFor(() => camera.stats.childPid === undefined);
});

test('stop forces unresponsive child to exit and only then permits a new owner', async t => {
  const path = await helperFixture(t, 'ignore-stop');
  const { camera } = create({ helperPath: path, stopTimeoutMs: 150 });
  t.after(() => camera.stop());
  await camera.start(config);
  const stopping = camera.stop();
  await assert.rejects(camera.start(config), /先停止/);
  await stopping;
  assert.equal(camera.status.state, 'stopped');
  assert.equal(camera.status.details?.forcedTermination, true);
  assert.equal(camera.stats.childPid, undefined);
});

test('independently chosen nonpreset 13 FPS is passed unchanged through the helper handshake', async t => {
  const { camera } = create();
  t.after(() => camera.stop());
  await camera.start({ ...config, fps: 13 });
  assert.equal(camera.status.details?.fps, 13);
  assert.equal(camera.submitFrame(pixels), true);
  await waitFor(() => camera.status.state === 'sending');
  await camera.stop();
});

test('native command mode keeps the lifecycle gate and explicit simulation evidence', async t => {
  const path = await helperFixture(t, 'silent');
  const events: VirtualcamStatus[] = [];
  const camera = new VirtualcamSupervisor({
    executablePath: pythonPath, prefixArguments: ['-u', path], backend: 'native-mf',
    simulate: true, onStatus: status => events.push(status),
    startupTimeoutMs: 3000, firstFrameTimeoutMs: 2000, receiptTimeoutMs: 2000, stopTimeoutMs: 150,
  });
  t.after(() => camera.stop());
  await camera.start(config);
  assert.equal(camera.status.state, 'starting');
  camera.submitFrame(pixels);
  await waitFor(() => camera.status.state === 'sending');
  assert.equal(camera.status.evidence, 'simulated');
  assert.equal(camera.status.details?.event, 'first_frame');
  assert.ok(events.every(event => event.evidence === undefined || event.evidence === 'simulated'));
  await camera.stop();
  assert.equal(camera.stats.childPid, undefined);
});

test('installed native broker extensions cannot reach diagnostics or claim end-to-end delivery', async t => {
  const path = await helperFixture(t, 'extended');
  const events: VirtualcamStatus[] = [];
  const camera = new VirtualcamSupervisor({
    executablePath: pythonPath, prefixArguments: ['-u', path], backend: 'native-mf',
    simulate: true, onStatus: value => events.push(value), stopTimeoutMs: 1500,
  });
  t.after(() => camera.stop());
  await camera.start(config);
  assert.equal(camera.submitFrame(pixels), true);
  await waitFor(() => camera.status.details?.event === 'frames');
  const frames = camera.status.details!;
  await camera.stop();
  const receipts = events.flatMap(e => e.details?.event ? [e.details] : []);
  assert.deepEqual(receipts.map(e => e.event), ['device_opened', 'first_frame', 'frames', 'stopped']);
  for (const receipt of receipts) {
    assert.equal('previousClientVerified' in receipt, false);
    assert.equal('arbitrary' in receipt, false);
    assert.equal(receipt.receiverVerified, false);
    assert.equal(receipt.droppedBySender, 0);
    assert.equal(JSON.stringify(receipt).includes('unexpected'), false);
  }
  assert.equal(frames.deliveredToMediaSource, 7);
  assert.equal(frames.newFrames, 1);
  assert.equal(frames.repeatedFrames, 1);
  assert.equal(frames.deliveryStage, 'broker_published');
  assert.deepEqual(frames.queue, { pending: 2, dropped: 4, rejected: 0, retainedBytes: 48 });
  assert.equal(camera.status.details?.stoppedReceipt, true);
  assert.equal(camera.status.details?.forcedTermination, false);
});

test('native commands reject relative executable paths and control characters before spawning', () => {
  assert.throws(() => new VirtualcamSupervisor({
    executablePath: 'camera-host.exe', backend: 'native-mf', onStatus: () => {},
  }), /完整路徑/);
  assert.throws(() => new VirtualcamSupervisor({
    executablePath: pythonPath, prefixArguments: ['bad\nargument'], backend: 'native-mf', onStatus: () => {},
  }), /參數/);
});
