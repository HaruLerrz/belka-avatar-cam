import assert from 'node:assert/strict';
import {spawn, spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {constants, copyFile, mkdir, mkdtemp, rmdir, unlink} from 'node:fs/promises';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import test from 'node:test';

const build = fileURLToPath(new URL('../../../artifacts/local/native-windows/', import.meta.url));
const args = () => ['--session', randomUUID(), '--request-id', randomUUID(),
  '--width', '320', '--height', '180', '--fps', '6', '--buffer-ms', '0',
  '--first-frame-timeout-ms', '10000'];

// A renamed, unregistered copy cannot satisfy protectedInstall(). With an idle
// pipe it must fail that check. With an owner it must fail even earlier, before
// reaching the branch that could reopen the owner's Media Foundation camera.
function rejected(probe, code) {
  const run = spawnSync(probe, args(), {encoding: 'utf8', windowsHide: true, timeout: 5000});
  assert.ifError(run.error);
  assert.equal(run.status, 2);
  const rows = run.stdout.trim().split(/\r?\n/).map(line => JSON.parse(line));
  assert.deepEqual(rows.map(row => row.event), ['helper_started', 'error', 'stopped']);
  assert.equal(rows[1].code, code);
  assert.equal(rows[2].reason, code);
  assert.equal(rows[2].sentFrames, 0);
}

test('reject a competing camera session before activation and release only on exit',
  {skip: process.platform !== 'win32', timeout: 25000}, async () => {
    const broker = path.join(build, 'bin', 'BelkaAvatarCamBroker.exe');
    const tests = path.join(build, 'tests');
    await mkdir(tests, {recursive: true});
    const dir = await mkdtemp(path.join(tests, 'ownership-'));
    const probe = path.join(dir, 'UnregisteredOwnershipProbe.exe');
    await copyFile(broker, probe, constants.COPYFILE_EXCL);
    try {
      rejected(probe, 'registration_required');
      const params = args();
      const owner = spawn(broker, [...params, '--simulate'], {windowsHide: true, timeout: 14000});
      const closed = once(owner, 'close');
      const lines = createInterface({input: owner.stdout, crlfDelay: Infinity});
      const events = [];
      owner.stdin.on('error', () => {}); // Early exit is checked below.
      try {
        for await (const line of lines) {
          const event = JSON.parse(line);
          events.push(event.event);
          if (event.event === 'device_opened') {
            assert.equal(event.evidence, 'simulated');
            rejected(probe, 'pipe_unavailable');
            const frame = Buffer.alloc(48 + 320 * 180 * 4, 255);
            frame.fill(0, 0, 48);
            frame.write('BVC1');
            frame[4] = frame[5] = frame[6] = 1;
            Buffer.from(params[1].replaceAll('-', ''), 'hex').copy(frame, 8);
            frame.writeUInt16LE(320, 28);
            frame.writeUInt16LE(180, 30);
            frame.writeUInt32LE(320 * 4, 32);
            frame.writeUInt32LE(320 * 180 * 4, 36);
            owner.stdin.write(frame);
          }
          if (event.event === 'first_frame') owner.stdin.end();
        }
        assert.equal((await closed)[0], 0);
        assert.ok(events.includes('first_frame'));
        assert.equal(events.at(-1), 'stopped');
      } finally {
        if (owner.exitCode === null && owner.signalCode === null) owner.kill();
        await closed;
        lines.close();
      }
      rejected(probe, 'registration_required');
    } finally {
      await unlink(probe);
      await rmdir(dir);
    }
  });
