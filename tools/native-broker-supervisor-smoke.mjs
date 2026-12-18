import { build } from 'esbuild';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
const root = path.resolve('.');
const folder = path.join(root, 'artifacts/local/native-supervisor-smoke', new Date().toISOString().replaceAll(':', '-').replaceAll('.', '-'));
await mkdir(folder, { recursive: true });
const source = `
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { VirtualcamSupervisor } from './apps/desktop/virtualcam-supervisor.ts';
const folder = ${JSON.stringify(folder)};
const executablePath = ${JSON.stringify(path.join(root, 'artifacts/local/native-windows/bin/BelkaAvatarCamBroker.exe'))};
const result = { evidence: 'simulated-native-broker-with-production-supervisor', cameraCreated: false, deviceRegistered: false, physicalCameraOpened: false, meetingApp: 'not-run', startedAt: new Date().toISOString(), checks: [], statuses: [], pids: [] };
const camera = new VirtualcamSupervisor({ executablePath, backend: 'native-mf', simulate: true, onStatus: value => result.statuses.push(value) });
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const wait = async predicate => { const deadline = performance.now()+4000; while (!predicate()) { assert.ok(performance.now()<deadline, 'timeout waiting for native broker'); await pause(10); } };
try {
 result.brokerSha256 = createHash('sha256').update(await readFile(executablePath)).digest('hex');
 for (const config of [{width:640,height:360,fps:13,bufferMs:100},{width:320,height:180,fps:7,bufferMs:0}]) {
  await camera.start(config); assert.equal(camera.status.state, 'starting');
  const pid = camera.stats.childPid; result.pids.push(pid);
  await camera.start(config); assert.equal(camera.stats.childPid, pid);
  const pixels = new Uint8Array(config.width*config.height*4).fill(255);
  const timer = setInterval(() => { pixels[0] = (pixels[0]+1)%256; camera.submitFrame(pixels); }, 30);
  try { await wait(() => camera.status.state === 'sending' || camera.status.state === 'error'); assert.equal(camera.status.state,'sending',JSON.stringify(camera.status)); await pause(1400); }
  finally { clearInterval(timer); }
  const sending = camera.status;
  assert.equal(sending.evidence, 'simulated'); assert.equal(sending.details.receiverVerified, false);
  assert.ok(sending.details.sentFrames > 1); assert.ok(sending.details.newFrames > 1); assert.ok(sending.details.queue.pending <= 8);
  await camera.stop(); assert.equal(camera.stats.childPid, undefined);
  assert.throws(() => process.kill(pid, 0));
  result.checks.push({config,sending,stopped:camera.status});
 }
 const refusalEvents = [];
 const uninstalled = new VirtualcamSupervisor({ executablePath, backend: 'native-mf', onStatus: value => refusalEvents.push(value) });
 try {
  await assert.rejects(uninstalled.start({width:640,height:360,fps:13,bufferMs:0}), /尚未完成安裝/);
  assert.equal(uninstalled.status.details.code,'registration_required');
  assert.ok(!refusalEvents.some(value => value.state==='sending'));
  result.registrationRefusal={evidence:'unprotected-development-path-refused-before-MFCreate',statuses:refusalEvents};
 } finally { await uninstalled.stop(); }
 result.status = 'pass';
} catch(error) { result.status = 'fail'; result.failure = {message:String(error),stack:error.stack}; process.exitCode=1; }
finally { await camera.stop(); result.finishedAt=new Date().toISOString(); await writeFile(folder+'/evidence.json',JSON.stringify(result,null,2)+'\\n'); console.log(JSON.stringify({status:result.status,evidence:folder+'/evidence.json',checks:result.checks.length,failure:result.failure})); }
`;
const runner = path.join(folder, 'runner.mjs');
const built = await build({ stdin: { contents: source, resolveDir: root, sourcefile: 'native-supervisor-smoke.mjs' }, bundle: true, platform: 'node', format: 'esm', write: false });
await writeFile(runner, built.outputFiles[0].contents);
const child = spawnSync(process.execPath, [runner], { cwd: root, stdio: 'inherit', windowsHide: true, timeout: 30000 });
process.exitCode = child.status ?? 1;
