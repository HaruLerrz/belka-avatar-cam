import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { verifiedCameraInstaller } from '../../../apps/desktop/camera-installer.js';

test('installer launch requires the fixed basename, complete size and exact digest', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'belka-installer-validation-'));
  // Windows can briefly retain the read/scan handle after hashing. Retry only
  // this freshly owned TEMP fixture; production installer checks stay strict.
  t.after(() => rm(folder, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 }));
  const payload = Buffer.from('test fixture only, never executed');
  const file = join(folder, 'BelkaAvatarCamCameraSetup.exe');
  const manifest = { protocolVersion: 1, installerName: 'BelkaAvatarCamCameraSetup.exe', installerSha256: createHash('sha256').update(payload).digest('hex'), installerBytes: payload.length };
  const save = (changes = {}) => writeFile(join(folder, 'camera-installer-manifest.json'), JSON.stringify({ ...manifest, ...changes }));
  await save();
  await assert.rejects(verifiedCameraInstaller(folder));
  await writeFile(file, payload);
  assert.equal(await verifiedCameraInstaller(folder), file);
  for (const changes of [{ installerName: '../other.exe' }, { installerBytes: payload.length + 1 }, { installerSha256: '0'.repeat(64) }, { protocolVersion: 2 }]) {
    await save(changes);
    await assert.rejects(verifiedCameraInstaller(folder));
  }
  await save();
  await writeFile(file, Buffer.alloc(payload.length, 0));
  await assert.rejects(verifiedCameraInstaller(folder));
});
