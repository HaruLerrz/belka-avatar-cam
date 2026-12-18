/** Actual external-AI RAW -> UI drop -> application-owned alignment. No production/source/image edits. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { zipSync, strToU8 } from 'fflate';

const root = path.resolve('.');
const fixtures = path.join(root, 'artifacts/local/ai-workflow-fixture');
const run = path.join(fixtures, 'ui-run-' + new Date().toISOString().replaceAll(':', '-').replaceAll('.', '-'));
const profile = path.join(run, 'profile');
await mkdir(run, { recursive: true });
const proofPath = path.join(root, 'artifacts/local/photo-proof/source.png');
const rawPath = path.join(fixtures, 'closed-eyes-v1.png');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const raw = await readFile(rawPath), proof = await readFile(proofPath);
const pngSize = bytes => ({ width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) });
const tracked = ['dist/main.cjs', 'dist/preload.cjs', 'dist/renderer/renderer.js'];
const buildHashes = async () => Object.fromEntries(await Promise.all(tracked.map(async file => [file, hash(await readFile(file))])));
const result = {
  startedAt: new Date().toISOString(), evidence: 'real application UI with actual built-in AI image; camera not used',
  physicalCamera: 'not tested', virtualCamera: 'not tested', meetingApp: 'not tested',
  raw: { file: rawPath, sha256: hash(raw), dimensions: pngSize(raw), externalResizing: 'none' },
  sourceProof: { file: proofPath, sha256: hash(proof), dimensions: pngSize(proof) },
  generationProvenance: path.join(fixtures, 'PROVENANCE-RAW.json'),
  promptFiles: [path.join(fixtures, 'prompt-v1.txt'), path.join(fixtures, 'prompt-v2.txt')],
  toolMode: 'built-in image_gen.imagegen edit; model undisclosed; no CLI/API key',
  profile, checks: [], screenshots: [], videos: [], rendererErrors: [], consoleErrors: [], mainLog: [],
  buildBefore: await buildHashes(), buildAfter: {},
};
await build({ stdin: { contents: "export {preparedManifestTemplate} from './packages/avatar-core/src/prepared-bundle.ts'; export {MotionController} from './packages/avatar-core/src/motion-controller.ts';", resolveDir: root, loader: 'ts' }, outfile: path.join(run, 'qa-functions.mjs'), bundle: true, platform: 'node', format: 'esm', packages: 'external' });
const { preparedManifestTemplate, MotionController } = await import(pathToFileURL(path.join(run, 'qa-functions.mjs')).href);
const playwrightPath = process.env.BELKA_PLAYWRIGHT || 'C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1203-760-0_26.1203.760.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright/index.mjs';
const { _electron } = await import(pathToFileURL(playwrightPath).href);
const env = { ...process.env, BELKA_SMOKE: '1', BELKA_SIMULATE: '1', BELKA_TEST_USER_DATA: profile, BELKA_TEST_PHOTO: proofPath };
delete env.ELECTRON_RUN_AS_NODE;
let app, page;
const save = async () => writeFile(path.join(run, 'evidence.json'), JSON.stringify(result, null, 2) + '\n');
const check = async (name, work) => {
  try { const details = await work(); result.checks.push({ name, status: 'pass', at: new Date().toISOString(), details }); console.log('PASS ' + name); return details; }
  catch (error) { result.checks.push({ name, status: 'fail', at: new Date().toISOString(), message: String(error), stack: error.stack }); throw error; }
  finally { await save(); }
};
const poll = (fn, arg, timeout = 120000) => page.waitForFunction(fn, arg, { polling: 100, timeout });
const ui = () => page.evaluate(() => ({ preparation: document.getElementById('preparation').textContent, qualityNote: document.getElementById('quality-note').textContent, assetStatus: document.getElementById('asset-status').textContent, warnings: document.getElementById('warnings').textContent, copyLabel: document.getElementById('copy-instructions').textContent, outputEnabled: !document.getElementById('output').disabled, diagnostics: document.getElementById('diagnostics').textContent }));
const documentInfo = () => page.evaluate(async () => { const doc = await window.belka.restoreAvatar(); return { source: doc.source, sourceLabel: doc.sourceLabel, seed: doc.seed, blinkEnabled: doc.blinkEnabled, assets: Object.fromEntries(Object.entries(doc.assets).map(([name, bytes]) => [name, bytes.length])), eyes: doc.rig.eyes.map(eye => ({ roi: eye.roi, opening: eye.opening })), regions: doc.regions, warnings: doc.warnings }; });
const shot = async name => { const file = path.join(run, name + '.png'); await page.screenshot({ path: file, fullPage: true, timeout: 10000 }); result.screenshots.push(file); return file; };
const drop = async files => page.evaluate(items => {
  const transfer = new DataTransfer();
  for (const item of items) { const binary = atob(item.base64), bytes = new Uint8Array(binary.length); for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i); transfer.items.add(new File([bytes], item.name, { type: item.name.endsWith('.zip') ? 'application/zip' : item.name.endsWith('.json') ? 'application/json' : 'image/png' })); }
  const zone = document.getElementById('drop-zone');
  zone.dispatchEvent(new DragEvent('dragover', { dataTransfer: transfer, bubbles: true, cancelable: true }));
  zone.dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }));
}, files.map(file => ({ name: file.name, base64: Buffer.from(file.bytes).toString('base64') })));
const assetFile = name => path.join(profile, 'prepared-avatar', name);
let originalMetadata, originalCanonical, originalBackground, positiveDocument, manifest, zipBytes;
try {
  app = await _electron.launch({ executablePath: path.join(root, 'node_modules/electron/dist/electron.exe'), args: [root], cwd: root, env, timeout: 30000 });
  result.appPid = app.process().pid;
  app.process().stdout?.on('data', bytes => result.mainLog.push(String(bytes).slice(-4000)));
  app.process().stderr?.on('data', bytes => result.mainLog.push(String(bytes).slice(-4000)));
  page = await app.firstWindow();
  page.setDefaultTimeout(20000);
  page.on('pageerror', error => result.rendererErrors.push(String(error)));
  page.on('console', message => { if (message.type() === 'error') result.consoleErrors.push(message.text()); });
  await poll(() => Boolean(window.belka) && document.getElementById('platform')?.textContent?.includes('x64'), undefined, 30000);
  await check('actual selected public source prepares in isolated application profile', async () => {
    await page.locator('#select-photo').click();
    await poll(() => !document.getElementById('output').disabled && document.getElementById('preparation').textContent.includes('已準備好'));
    // The other parallel QA app can own the default global shortcuts; this test uses UI only.
    await page.getByText('全域快捷鍵', { exact: true }).click();
    const enabled = page.locator('#global-enabled'); if (await enabled.isChecked()) await enabled.uncheck();
    await page.getByText('全域快捷鍵', { exact: true }).click();
    originalMetadata = (await documentInfo()).source;
    originalCanonical = await readFile(path.join(profile, 'canonical', originalMetadata.source_sha256 + '.png'));
    originalBackground = await readFile(assetFile('source-background.png'));
    assert.equal(hash(originalCanonical), originalMetadata.source_sha256);
    assert.equal(hash(originalBackground), originalMetadata.source_sha256);
    const lineage = await app.evaluate(({ nativeImage }, values) => {
      const left = nativeImage.createFromBuffer(Buffer.from(values.original, 'base64')), right = nativeImage.createFromBuffer(Buffer.from(values.canonical, 'base64'));
      const a = left.toBitmap(), b = right.toBitmap(); let changedBytes = 0, maxDifference = 0;
      if (a.length === b.length) for (let i = 0; i < a.length; i++) { if (a[i] !== b[i]) changedBytes++; maxDifference = Math.max(maxDifference, Math.abs(a[i] - b[i])); }
      return { input: left.getSize(), canonical: right.getSize(), equalLength: a.length === b.length, changedBytes, maxDifference };
    }, { original: proof.toString('base64'), canonical: originalCanonical.toString('base64') });
    assert.equal(lineage.equalLength, true); assert.equal(lineage.changedBytes, 0);
    result.sourceLineage = { originalMetadata, actualCanonicalSha256: hash(originalCanonical), proofCanonicalBytesEqual: hash(proof) === hash(originalCanonical), decodedPixels: lineage };
    await writeFile(path.join(run, 'source.png'), originalCanonical);
    await shot('01-original-preview');
    return { source: originalMetadata, lineage, ui: await ui() };
  });
  await check('actual AI RAW is bound by exported receipt helper into a flat public example ZIP', async () => {
    manifest = preparedManifestTemplate(originalMetadata);
    assert.deepEqual(manifest.assets, [{ slot_id: 'closed_eyes', file: 'closed-eyes.png' }]);
    const json = strToU8(JSON.stringify(manifest, null, 2));
    const readme = strToU8('Public NASA educational avatar fixture. Select source.png first, then import this ZIP. closed-eyes.png is the untouched built-in image_gen output (1117x1408); the application aligns only eye regions. Source NASA KSC-99pp0310, Eileen Collins. Generated edit is not an original NASA portrait and implies no endorsement. Quality requires human preview.');
    zipBytes = zipSync({ 'result.json': json, 'closed-eyes.png': [raw, { level: 0 }], 'source.png': [originalCanonical, { level: 0 }], 'README.txt': readme }, { level: 6 });
    const zipPath = path.join(run, 'belka-avatar-ai-closed-eyes-public-demo-20261204-v1.zip');
    await writeFile(zipPath, zipBytes); await writeFile(path.join(run, 'result.json'), json);
    result.publicExampleZip = { file: zipPath, sha256: hash(zipBytes), byteLength: zipBytes.length, manifest, actualAiRawSha256: hash(raw), sourceSha256: hash(originalCanonical) };
    return result.publicExampleZip;
  });
  await check('real drop-zone ZIP invokes renderer preparation and automatic closed-eyelid alignment', async () => {
    await page.locator('#asset-help').evaluate(element => { element.open = true; });
    await drop([{ name: 'ai-result.zip', bytes: zipBytes }]);
    await poll(() => document.getElementById('quality-note').textContent.includes('已套用補充閉眼素材') && document.getElementById('asset-status').textContent.includes('自動整理並對齊') && !document.getElementById('output').disabled);
    positiveDocument = await documentInfo();
    assert.ok(positiveDocument.assets['closed-eyes.png'] > 0);
    assert.equal(positiveDocument.source.source_sha256, originalMetadata.source_sha256);
    assert.equal(hash(await readFile(assetFile('source-background.png'))), hash(originalBackground));
    assert.equal(hash(await readFile(assetFile('_original.png'))), hash(originalCanonical));
    const state = await ui(), metrics = JSON.parse(state.diagnostics).generatedAlignment;
    assert.ok(metrics); assert.equal(metrics.outputWidth, originalMetadata.canonical.width); assert.equal(metrics.outputHeight, originalMetadata.canonical.height);
    result.alignmentMetrics = metrics;
    await copyFile(assetFile('closed-eyes.png'), path.join(run, 'aligned-eye-patch.png'));
    await shot('02-real-ai-aligned-preview');
    return { metadata: positiveDocument.source, assets: positiveDocument.assets, metrics, ui: state, unchangedBackgroundSha256: hash(originalBackground) };
  });
  await check('persisted aligned asset has exact canonical dimensions and zero alpha outside feathered eye regions', async () => {
    const patch = await readFile(path.join(run, 'aligned-eye-patch.png'));
    const inspection = await app.evaluate(({ nativeImage }, values) => {
      const image = nativeImage.createFromBuffer(Buffer.from(values.patch, 'base64')), size = image.getSize(), bitmap = image.toBitmap();
      const rects = values.eyes.map(eye => { const xs = eye.roi.map(point => point[0]), ys = eye.roi.map(point => point[1]); const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys), pad = Math.max(12, (right - left) * 0.25); return { left: Math.max(0, Math.floor(left - pad)), right: Math.min(size.width, Math.ceil(right + pad)), top: Math.max(0, Math.floor(top - pad)), bottom: Math.min(size.height, Math.ceil(bottom + pad)) }; });
      let visible = 0, outside = 0, fractional = 0, minX = size.width, minY = size.height, maxX = -1, maxY = -1;
      for (let y = 0; y < size.height; y++) for (let x = 0; x < size.width; x++) { const alpha = bitmap[(y * size.width + x) * 4 + 3]; if (!alpha) continue; visible++; if (alpha < 255) fractional++; if (!rects.some(rect => x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom)) outside++; minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); }
      return { size, byteLength: bitmap.length, visiblePixels: visible, visibleFraction: visible / (size.width * size.height), fractionalAlphaPixels: fractional, outsideEyeRegionPixels: outside, nonzeroBounds: { minX, minY, maxX, maxY }, allowedEyeRegions: rects, definition: 'rig eye ROI bounds plus max(12px,25% eye width) for the feathered eyelid margin' };
    }, { patch: patch.toString('base64'), eyes: positiveDocument.eyes });
    assert.deepEqual(inspection.size, originalMetadata.canonical); assert.equal(inspection.byteLength, inspection.size.width * inspection.size.height * 4);
    assert.ok(inspection.visiblePixels > 0); assert.ok(inspection.visibleFraction < 0.02); assert.ok(inspection.fractionalAlphaPixels > 0); assert.equal(inspection.outsideEyeRegionPixels, 0);
    result.alignedAsset = { file: path.join(run, 'aligned-eye-patch.png'), sha256: hash(patch), ...inspection };
    return result.alignedAsset;
  });
  await check('actual application canvas records ten seconds of idle and predicted blink frames', async () => {
    const controller = new MotionController(positiveDocument.seed);
    const current = await page.evaluate(() => window.belka.clock());
    let closedAt = current + 1, lowest = 1;
    for (let step = 0; step < 9 * 240; step++) { const at = current + 0.3 + step / 240, open = controller.sample(at).eyeLOpen; if (open < lowest) { lowest = open; closedAt = at; } }
    assert.ok(lowest < 0.15);
    let openAt = current + 0.25;
    while (controller.sample(openAt).eyeLOpen < 0.999) openAt += 0.1;
    const marks = [{ name: 'predicted-open', at: openAt, expectedEyeOpen: controller.sample(openAt).eyeLOpen }, { name: 'predicted-closed', at: closedAt, expectedEyeOpen: lowest }];
    const recording = await page.evaluate(async marks => {
      const canvas = document.getElementById('preview'), mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find(type => MediaRecorder.isTypeSupported(type));
      if (!mime) throw new Error('MediaRecorder WebM unsupported');
      const stream = canvas.captureStream(15), recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 1800000 });
      const chunks = [], frames = [], pending = [];
      recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      const stopped = new Promise((resolve, reject) => { recorder.onstop = resolve; recorder.onerror = reject; });
      const started = await window.belka.clock();
      recorder.start(500);
      for (const mark of marks) setTimeout(() => { const image = canvas.toDataURL('image/png'); const work = window.belka.clock().then(at => frames.push({ ...mark, capturedAt: at, image })); pending.push(work); }, Math.max(0, (mark.at - started) * 1000));
      await new Promise(resolve => setTimeout(resolve, 10000)); recorder.stop(); await stopped; await Promise.all(pending); stream.getTracks().forEach(track => track.stop());
      const video = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(new Blob(chunks, { type: mime })); });
      return { mime, video, frames, width: canvas.width, height: canvas.height, durationMs: 10000, audio: false };
    }, marks);
    const videoPath = path.join(run, 'actual-ai-closed-eyes-idle-10s.webm');
    await writeFile(videoPath, Buffer.from(recording.video.slice(recording.video.indexOf(',') + 1), 'base64'));
    const frames = [];
    for (const frame of recording.frames) { const target = path.join(run, frame.name + '.png'); const bytes = Buffer.from(frame.image.slice(frame.image.indexOf(',') + 1), 'base64'); await writeFile(target, bytes); frames.push({ file: target, sha256: hash(bytes), requestedAt: frame.at, capturedAt: frame.capturedAt, expectedEyeOpenAtCapture: controller.sample(frame.capturedAt).eyeLOpen }); }
    result.videos.push(videoPath); result.idleVideo = { file: videoPath, mime: recording.mime, durationMs: recording.durationMs, width: recording.width, height: recording.height, audio: false, frames, controllerInspection: 'Independent instance of the actual exported MotionController, same accepted seed and public clock; no renderer private state modified.' };
    assert.equal(frames.length, 2);
    return result.idleVideo;
  });
  await check('fully open original image is rejected as eyelid content while original preview remains usable', async () => {
    const negative = strToU8(JSON.stringify(preparedManifestTemplate(originalMetadata)));
    await drop([{ name: 'result.json', bytes: negative }, { name: 'closed-eyes.png', bytes: originalCanonical }]);
    await poll(() => document.getElementById('asset-status').textContent.includes('雙眼尚未自然閉合') && document.getElementById('quality-note').textContent.includes('近似素材') && !document.getElementById('output').disabled);
    const info = await documentInfo(), state = await ui();
    assert.equal(info.assets['closed-eyes.png'], undefined);
    assert.equal(info.source.source_sha256, originalMetadata.source_sha256);
    assert.equal(hash(await readFile(assetFile('source-background.png'))), hash(originalBackground));
    assert.match(state.copyLabel, /修正/); assert.equal(state.outputEnabled, true);
    await shot('03-open-eyes-negative-fallback');
    return { source: info.source, assetNames: Object.keys(info.assets), ui: state };
  });
  await check('correction copy button writes a source-bound static closed-eye repair request', async () => {
    await page.locator('#copy-instructions').click();
    await poll(() => document.getElementById('asset-status').textContent.includes('指令已複製'), undefined, 10000);
    // Read only after our own UI write; do not inspect or retain the prior user clipboard.
    const copied = await app.evaluate(async ({ clipboard }, sourceHash) => { const text = await clipboard.readText(); return text.includes(sourceHash) && text.includes('閉眼素材的雙眼仍未自然閉合') ? { matched: true, text } : { matched: false }; }, originalMetadata.source_sha256);
    assert.equal(copied.matched, true);
    assert.match(copied.text, /不要要求使用者手動修改圖片或 JSON/);
    const file = path.join(run, 'correction-instructions-after-negative.txt'); await writeFile(file, copied.text, 'utf8');
    return { file, sourceSha256: originalMetadata.source_sha256, chars: copied.text.length, priorClipboardRead: false };
  });
  await check('grouped actual RAW plus JSON recovers to accepted aligned preview without manual editing', async () => {
    await drop([{ name: 'result.json', bytes: strToU8(JSON.stringify(manifest)) }, { name: 'closed-eyes.png', bytes: raw }]);
    await poll(() => document.getElementById('quality-note').textContent.includes('已套用補充閉眼素材') && document.getElementById('asset-status').textContent.includes('自動整理並對齊') && !document.getElementById('output').disabled);
    const info = await documentInfo(), state = await ui(); assert.ok(info.assets['closed-eyes.png']); assert.equal(info.source.source_sha256, originalMetadata.source_sha256); assert.match(state.copyLabel, /補素材/);
    assert.equal(hash(await readFile(assetFile('source-background.png'))), hash(originalBackground));
    await shot('04-recovered-actual-ai-preview');
    return { source: info.source, ui: state };
  });
  await check('test starts no Python owner and leaves production bytes unchanged', async () => {
    const children = await app.evaluate(() => process._getActiveHandles().filter(handle => handle.constructor?.name === 'ChildProcess').map(handle => ({ pid: handle.pid, killed: handle.killed, exitCode: handle.exitCode })));
    assert.deepEqual(children, []);
    result.buildAfter = await buildHashes(); assert.deepEqual(result.buildAfter, result.buildBefore);
    assert.equal(hash(await readFile(rawPath)), result.raw.sha256); assert.equal(hash(await readFile(proofPath)), result.sourceProof.sha256);
    return { children, buildUnchanged: true, rawUnchanged: true, sourceUnchanged: true };
  });
  result.status = 'pass';
} catch (error) {
  result.status = 'fail'; result.error = String(error); result.stack = error.stack;
  if (page) { try { result.failureUI = await ui(); await shot('failure'); } catch {} }
  process.exitCode = 1;
} finally {
  if (app) { const child = app.process(); try { const exited = child.exitCode !== null || child.signalCode !== null ? Promise.resolve() : new Promise((resolve, reject) => { const timer = setTimeout(() => reject(new Error('Application exit not observed within 5 seconds')), 5000); child.once('exit', () => { clearTimeout(timer); resolve(); }); }); await app.close(); await exited; result.appExitCode = child.exitCode; result.appSignalCode = child.signalCode; } catch (error) { result.closeError = String(error); process.exitCode = 1; result.status = 'fail'; } }
  result.finishedAt = new Date().toISOString(); result.buildAfter = await buildHashes(); result.productionBuildUnchanged = JSON.stringify(result.buildBefore) === JSON.stringify(result.buildAfter);
  if (!result.productionBuildUnchanged) { process.exitCode = 1; result.status = 'fail'; }
  await save(); console.log('AI_WORKFLOW_EVIDENCE ' + path.join(run, 'evidence.json')); console.log('AI_WORKFLOW_STATUS ' + result.status);
}
