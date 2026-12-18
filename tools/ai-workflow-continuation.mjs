/** Narrow continuation after the frozen C clipboard/R5 change; prior B video/RAW evidence is retained. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { strToU8 } from 'fflate';
const root = path.resolve('.'), base = path.join(root, 'artifacts/local/ai-workflow-fixture');
const run = path.join(base, 'c-continuation-' + new Date().toISOString().replaceAll(':', '-').replaceAll('.', '-'));
const profile = path.join(run, 'profile'); await mkdir(run, { recursive: true });
const proofPath = path.join(root, 'artifacts/local/photo-proof/source.png'), rawPath = path.join(base, 'closed-eyes-v1.png');
const proof = await readFile(proofPath), raw = await readFile(rawPath);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const tracked = ['dist/main.cjs', 'dist/preload.cjs', 'dist/renderer/renderer.js'];
const hashes = async () => Object.fromEntries(await Promise.all(tracked.map(async file => [file, hash(await readFile(file))])));
const result = { startedAt: new Date().toISOString(), priorBEvidence: path.join(base, 'ui-run-2026-12-04T10-27-07-501Z/evidence.json'), priorBVideo: path.join(base, 'ui-run-2026-12-04T10-27-07-501Z/actual-ai-closed-eyes-idle-10s.webm'), profile, evidence: 'Actual Electron UI and actual built-in AI RAW, narrow clipboard/recovery/R5 continuation', virtualCamera: 'not used', meetingApp: 'not tested', raw: { file: rawPath, sha256: hash(raw), width: raw.readUInt32BE(16), height: raw.readUInt32BE(20), externallyResized: false }, sourceProof: { file: proofPath, sha256: hash(proof) }, checks: [], screenshots: [], errors: [], mainLog: [], buildBefore: await hashes(), buildAfter: {} };
await build({ stdin: { contents: "export {preparedManifestTemplate,extractPreparedZip} from './packages/avatar-core/src/prepared-bundle.ts';", resolveDir: root, loader: 'ts' }, outfile: path.join(run, 'qa-functions.mjs'), bundle: true, platform: 'node', format: 'esm', packages: 'external' });
const { preparedManifestTemplate, extractPreparedZip } = await import(pathToFileURL(path.join(run, 'qa-functions.mjs')).href);
const { _electron } = await import(pathToFileURL(process.env.BELKA_PLAYWRIGHT || 'C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1203-760-0_26.1203.760.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright/index.mjs').href);
const env = { ...process.env, BELKA_SMOKE: '1', BELKA_SIMULATE: '1', BELKA_TEST_USER_DATA: profile, BELKA_TEST_PHOTO: proofPath }; delete env.ELECTRON_RUN_AS_NODE;
let app, page, source, canonical, background, info;
const save = async () => writeFile(path.join(run, 'evidence.json'), JSON.stringify(result, null, 2) + '\n');
const check = async (name, fn) => { try { const details = await fn(); result.checks.push({ name, status: 'pass', at: new Date().toISOString(), details }); console.log('PASS ' + name); return details; } catch (error) { result.checks.push({ name, status: 'fail', message: String(error), stack: error.stack }); throw error; } finally { await save(); } };
const poll = (fn, arg, timeout = 120000) => page.waitForFunction(fn, arg, { polling: 100, timeout });
const ui = () => page.evaluate(() => ({ preparation: document.getElementById('preparation').textContent, quality: document.getElementById('quality-note').textContent, asset: document.getElementById('asset-status').textContent, copy: document.getElementById('copy-instructions').textContent, outputEnabled: !document.getElementById('output').disabled, diagnostics: document.getElementById('diagnostics').textContent }));
const docInfo = () => page.evaluate(async () => { const doc = await window.belka.restoreAvatar(); return { source: doc.source, assets: Object.keys(doc.assets), regions: doc.regions, warnings: doc.warnings }; });
const shot = async name => { const file = path.join(run, name + '.png'); await page.screenshot({ path: file, fullPage: true, timeout: 10000 }); result.screenshots.push(file); };
const drop = async files => page.evaluate(items => { const transfer = new DataTransfer(); for (const item of items) { const binary = atob(item.base64), bytes = new Uint8Array(binary.length); for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i); transfer.items.add(new File([bytes], item.name, { type: item.name.endsWith('.json') ? 'application/json' : 'image/png' })); } document.getElementById('drop-zone').dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true })); }, files.map(file => ({ name: file.name, base64: Buffer.from(file.bytes).toString('base64') })));
const assetFile = file => path.join(profile, 'prepared-avatar', file);
try {
  app = await _electron.launch({ executablePath: path.join(root, 'node_modules/electron/dist/electron.exe'), args: [root], cwd: root, env, timeout: 30000 });
  result.appPid = app.process().pid;
  app.process().stdout?.on('data', bytes => result.mainLog.push(String(bytes).slice(-4000))); app.process().stderr?.on('data', bytes => result.mainLog.push(String(bytes).slice(-4000)));
  page = await app.firstWindow(); page.setDefaultTimeout(20000); page.on('pageerror', error => result.errors.push(String(error)));
  await poll(() => Boolean(window.belka) && document.getElementById('platform')?.textContent?.includes('x64'), undefined, 30000);
  await check('C public source and independent profile are bound to the same canonical hash', async () => {
    await page.locator('#select-photo').click(); await poll(() => !document.getElementById('output').disabled && document.getElementById('preparation').textContent.includes('已準備好'));
    await page.getByText('全域快捷鍵', { exact: true }).click(); if (await page.locator('#global-enabled').isChecked()) await page.locator('#global-enabled').uncheck(); await page.getByText('全域快捷鍵', { exact: true }).click();
    info = await docInfo(); source = info.source; canonical = await readFile(path.join(profile, 'canonical', source.source_sha256 + '.png')); background = await readFile(assetFile('source-background.png'));
    assert.equal(hash(canonical), source.source_sha256); assert.equal(hash(canonical), hash(proof)); assert.equal(hash(background), hash(canonical));
    await page.locator('#asset-help').evaluate(element => { element.open = true; });
    return { source, sourceBytesIdentical: true, profile };
  });
  await check('C actual open-eye negative keeps original preview usable and requests correction', async () => {
    await drop([{ name: 'result.json', bytes: strToU8(JSON.stringify(preparedManifestTemplate(source))) }, { name: 'closed-eyes.png', bytes: canonical }]);
    await poll(() => document.getElementById('asset-status').textContent.includes('雙眼尚未自然閉合') && document.getElementById('quality-note').textContent.includes('近似素材') && !document.getElementById('output').disabled);
    const doc = await docInfo(), state = await ui(); assert.equal(doc.assets.includes('closed-eyes.png'), false); assert.equal(doc.source.source_sha256, source.source_sha256); assert.match(state.copy, /修正/); assert.equal(hash(await readFile(assetFile('source-background.png'))), hash(background));
    await shot('01-open-eye-negative'); return { ui: state, source: doc.source };
  });
  await check('C UI copy waits for asynchronous clipboard write and returns static source-bound closed-eye correction', async () => {
    await page.locator('#copy-instructions').click(); await poll(() => document.getElementById('asset-status').textContent.includes('指令已複製'), undefined, 10000);
    // No prior clipboard read: only read after our own known UI copy, and retain only matching program text.
    const copied = await app.evaluate(async ({ clipboard }, expected) => { const text = await clipboard.readText(); return typeof text === 'string' && text.includes(expected) && text.includes('閉眼素材的雙眼仍未自然閉合') ? { matched: true, text } : { matched: false }; }, source.source_sha256);
    assert.equal(copied.matched, true); assert.match(copied.text, /不要要求使用者手動修改圖片或 JSON/);
    const file = path.join(run, 'correction-instructions.txt'); await writeFile(file, copied.text, 'utf8'); return { file, characters: copied.text.length, sourceSha256: source.source_sha256, priorClipboardRead: false };
  });
  await check('C grouped actual AI RAW recovers through the real drop-zone and renderer alignment', async () => {
    await drop([{ name: 'result.json', bytes: strToU8(JSON.stringify(preparedManifestTemplate(source))) }, { name: 'closed-eyes.png', bytes: raw }]);
    await poll(() => document.getElementById('asset-status').textContent.includes('自動整理並對齊') && document.getElementById('quality-note').textContent.includes('已套用補充閉眼素材') && !document.getElementById('output').disabled);
    const doc = await docInfo(), state = await ui(); info = doc; assert.ok(doc.assets.includes('closed-eyes.png')); assert.equal(doc.source.source_sha256, source.source_sha256); assert.match(state.copy, /補素材/); assert.equal(hash(await readFile(assetFile('source-background.png'))), hash(background));
    const patch = await readFile(assetFile('closed-eyes.png')); assert.equal(patch.readUInt32BE(16), source.canonical.width); assert.equal(patch.readUInt32BE(20), source.canonical.height); await copyFile(assetFile('closed-eyes.png'), path.join(run, 'aligned-eye-patch.png'));
    result.alignmentMetrics = JSON.parse(state.diagnostics).generatedAlignment; await shot('02-recovered-actual-ai'); return { source: doc.source, metrics: result.alignmentMetrics, alignedPatchSha256: hash(patch), rawSha256: hash(raw), externallyResized: false, ui: state };
  });
  await check('C actual export button writes R5 readonly regions and source-bound decoded masks', async () => {
    const target = path.join(run, 'actual-r5-workpack.zip');
    await app.evaluate(({ dialog }, target) => { globalThis.__aiQASaveDialog = dialog.showSaveDialog; dialog.showSaveDialog = async (...args) => { globalThis.__aiQASaveTitle = args.at(-1)?.title; return { canceled: false, filePath: target }; }; }, target);
    try { await page.locator('#export-package').click(); await poll(() => document.getElementById('asset-status').textContent.includes('工作包已儲存'), undefined, 20000); }
    finally { await app.evaluate(({ dialog }) => { dialog.showSaveDialog = globalThis.__aiQASaveDialog; delete globalThis.__aiQASaveDialog; }); }
    const archive = await readFile(target), extracted = extractPreparedZip(archive), files = new Map(extracted.map(file => [file.name, file.bytes]));
    for (const name of ['source.png', 'locked-source.json', 'regions.json', 'mask-manifest.json', 'result.template.json', 'prepared-bundle.schema.json', 'instructions.txt', 'README.txt', 'eye-edit-mask.png', 'motion-mask.png']) assert.ok(files.has(name), 'missing ' + name);
    const parse = name => JSON.parse(new TextDecoder().decode(files.get(name))), locked = parse('locked-source.json'), regions = parse('regions.json'), masks = parse('mask-manifest.json');
    assert.deepEqual(locked, source); assert.equal(hash(files.get('source.png')), source.source_sha256); assert.equal(regions.readonly, true); assert.deepEqual(regions.source, source); assert.equal(regions.geometry_status, 'program-provided');
    assert.deepEqual(regions.regions.map(region => region.region_id), info.regions.map(region => region.region_id));
    assert.deepEqual(regions.regions.map(region => region.box), info.regions.map(region => region.box));
    assert.equal(masks.readonly, true); assert.deepEqual(masks.source, source); assert.equal(masks.regions.file, 'regions.json'); assert.equal(masks.regions.sha256, hash(files.get('regions.json'))); assert.equal(masks.masks.length, 2);
    for (const mask of masks.masks) { assert.equal(mask.source_sha256, source.source_sha256); assert.equal(mask.sha256, hash(files.get(mask.file))); assert.deepEqual(mask.decoded, source.canonical); }
    const maskData = masks.masks.map(mask => ({ ...mask, bytes: Buffer.from(files.get(mask.file)).toString('base64') }));
    const decodedMasks = await app.evaluate(({ nativeImage }, masks) => masks.map(mask => { const image = nativeImage.createFromBuffer(Buffer.from(mask.bytes, 'base64')), size = image.getSize(), bitmap = image.toBitmap(); let opaque = 0, transparent = 0, white = 0, black = 0; for (let i = 0; i < bitmap.length; i += 4) { if (bitmap[i + 3] === 255) opaque++; if (bitmap[i + 3] === 0) transparent++; if (bitmap[i] === 255 && bitmap[i + 1] === 255 && bitmap[i + 2] === 255) white++; if (bitmap[i] === 0 && bitmap[i + 1] === 0 && bitmap[i + 2] === 0) black++; } return { file: mask.file, size, opaque, transparent, white, black, channel: mask.channel, meaning: mask.meaning }; }), maskData);
    for (const mask of decodedMasks) { assert.deepEqual(mask.size, source.canonical); if (mask.file === 'eye-edit-mask.png') { assert.equal(mask.opaque, mask.size.width * mask.size.height); assert.ok(mask.white > 0 && mask.black > 0); } else { assert.ok(mask.transparent > 0 && mask.opaque > 0); } }
    const instructions = new TextDecoder().decode(files.get('instructions.txt')); assert.match(instructions, new RegExp(source.source_sha256)); assert.doesNotMatch(instructions, /\{\{[^}]+\}\}/);
    result.r5Export = { file: target, sha256: hash(archive), fileNames: [...files.keys()], regions, masks, decodedMasks, nativeSaveDialog: 'Only file-path selection stubbed to this isolated artifact. Actual UI button, preload, trusted main handler, mask decode, ZIP production and disk write executed.' };
    await writeFile(path.join(run, 'regions.json'), JSON.stringify(regions, null, 2)); await writeFile(path.join(run, 'mask-manifest.json'), JSON.stringify(masks, null, 2)); await shot('03-r5-export-saved'); return result.r5Export;
  });
  await check('C source and production bytes stay unchanged and no Python owner exists', async () => {
    const children = await app.evaluate(() => process._getActiveHandles().filter(handle => handle.constructor?.name === 'ChildProcess').map(handle => ({ pid: handle.pid, exitCode: handle.exitCode, killed: handle.killed })));
    assert.deepEqual(children, []); result.buildAfter = await hashes(); assert.deepEqual(result.buildAfter, result.buildBefore); assert.equal(hash(await readFile(rawPath)), result.raw.sha256); assert.equal(hash(await readFile(proofPath)), result.sourceProof.sha256); return { children, productionUnchanged: true, rawUnchanged: true, sourceUnchanged: true };
  });
  result.status = 'pass';
} catch (error) {
  result.status = 'fail'; result.error = String(error); result.stack = error.stack; process.exitCode = 1;
  if (page) try { result.failureUI = await ui(); await shot('failure'); } catch {}
} finally {
  if (app) {
    const child = app.process();
    try {
      const exit = child.exitCode !== null || child.signalCode !== null ? Promise.resolve() : new Promise((resolve, reject) => { const timer = setTimeout(() => reject(new Error('Application exit was not observed within 5 seconds')), 5000); child.once('exit', () => { clearTimeout(timer); resolve(); }); });
      await app.close(); await exit; result.appExitCode = child.exitCode; result.appSignalCode = child.signalCode;
    } catch (error) { result.closeError = String(error); process.exitCode = 1; result.status = 'fail'; }
  }
  result.finishedAt = new Date().toISOString(); result.buildAfter = await hashes(); result.productionBuildUnchanged = JSON.stringify(result.buildBefore) === JSON.stringify(result.buildAfter);
  if (!result.productionBuildUnchanged) { result.status = 'fail'; process.exitCode = 1; }
  await save(); console.log('AI_CONTINUATION_EVIDENCE ' + path.join(run, 'evidence.json')); console.log('AI_CONTINUATION_STATUS ' + result.status);
}
