import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { cameraSelectionGuidance } from '../../../apps/desktop/camera-guidance.js';
import { nativeFilesPresent, parseWindowsProbe, resolveNativeCamera, type NativeCameraCommand } from '../../../apps/desktop/camera-backend.js';

test('native resolver chooses only fixed package paths and requires complete components', async t => {
  const root = await mkdtemp(join(tmpdir(), 'belka-native-resolver-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const options = { platform: 'win32', arch: 'x64', packaged: true, root, resourcesPath: join(root, 'resources'), programFiles: join(root, 'program-files') };
  const command = resolveNativeCamera(options)!;
  assert.equal(command.backend, 'native-mf');
  assert.equal(command.executablePath, join(root, 'resources', 'native-windows', 'BelkaAvatarCamBroker.exe'));
  assert.equal(nativeFilesPresent(command), false);
  await mkdir(dirname(command.executablePath), { recursive: true });
  await writeFile(command.executablePath, 'fixture, not a native executable');
  assert.equal(nativeFilesPresent(command), false);
  await writeFile(command.componentPath, 'fixture, not a DLL');
  assert.equal(nativeFilesPresent(command), true);
  const installed = join(options.programFiles, 'BelkaAvatarCam', 'native', 'BelkaAvatarCamBroker.exe');
  await mkdir(dirname(installed), { recursive: true });
  await writeFile(installed, 'fixture');
  assert.equal(resolveNativeCamera(options)?.executablePath, installed);
  assert.equal(resolveNativeCamera({ ...options, platform: 'linux' }), null);
  assert.equal(resolveNativeCamera({ ...options, arch: 'arm64' }), null);
  const mac = resolveNativeCamera({ ...options, platform: 'darwin', arch: 'arm64' })!;
  assert.equal(mac.bridgePath, join(root, 'resources', 'native-macos', 'belka-camera-host.node'));
  assert.match(mac.componentPath, /Library[\\/]SystemExtensions/);
});

test('probe states describe registration only and reject foreign or malformed receipts', () => {
  const command: NativeCameraCommand = { backend: 'native-mf', executablePath: join(tmpdir(), 'BelkaAvatarCamBroker.exe'), componentPath: join(tmpdir(), 'BelkaAvatarCamSource.dll'), cameraName: 'Belka Avatar Cam Windows Virtual Camera' };
  const probe = { event: 'probe', protocolVersion: 1, backend: 'native-mf', evidence: 'readonly', installed: false, supported: true, registeredPath: null, installPath: command.componentPath, cameraName: command.cameraName };
  const parse = (changes = {}) => parseWindowsProbe(JSON.stringify({ ...probe, ...changes }), command);
  assert.equal(parse().state, 'not-installed');
  assert.equal(parse({ supported: false }).state, 'unsupported');
  const ready = parse({ installed: true, registeredPath: command.componentPath });
  assert.equal(ready.state, 'ready');
  assert.match(ready.message, /名稱以「Belka Avatar Cam」開頭/);
  assert.match(ready.message, /後綴.*Windows.*語言/);
  assert.doesNotMatch(ready.message, /Windows Virtual Camera/);
  assert.equal(ready.details?.cameraName, 'Belka Avatar Cam Windows Virtual Camera');
  for (const changes of [{ evidence: 'realOS' }, { backend: 'obs' }, { supported: 1 }, { protocolVersion: 2 }, { cameraName: 'unrelated camera' }, { cameraName: 'Belka Avatar Cam (Windows 虛擬攝影機)' }, { installed: true }, { installPath: join(tmpdir(), 'other.dll') }]) {
    assert.throws(() => parse(changes));
  }
  assert.throws(() => parseWindowsProbe(JSON.stringify(probe)+'\n'+JSON.stringify(probe), command));
  assert.throws(() => parseWindowsProbe('x'.repeat(16385), command));
});

test('camera selection guidance names generic receiving software and actual backend cameras', () => {
  const windows = cameraSelectionGuidance('native-mf');
  assert.match(windows, /名稱以「Belka Avatar Cam」開頭/);
  assert.match(windows, /後綴.*Windows.*語言/);
  assert.doesNotMatch(windows, /Windows Virtual Camera/);
  const mac = cameraSelectionGuidance('native-cmio');
  assert.match(mac, /選擇「Belka Avatar Cam」鏡頭/);
  assert.doesNotMatch(mac, /Windows|後綴/);
  const obs = cameraSelectionGuidance('obs-cmioextension');
  assert.match(obs, /OBS Virtual Camera/);
  assert.match(obs, /macOS.*政策.*限制虛擬鏡頭/);
  for (const guidance of [windows, mac, obs, cameraSelectionGuidance(null)]) {
    assert.match(guidance, /會議軟體的攝影機設定/);
  }
});
