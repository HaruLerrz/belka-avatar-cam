import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const root = path.resolve('.');
const playwrightPath = process.env.BELKA_PLAYWRIGHT || 'C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1203-760-0_26.1203.760.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright/index.mjs';
const { _electron } = await import(pathToFileURL(playwrightPath).href);
const base = path.join(root, 'artifacts/local/desktop-smoke');
const run = path.join(base, 'run-' + new Date().toISOString().replaceAll(':', '-').replaceAll('.', '-'));
await mkdir(run, { recursive: true });
const result = { startedAt: new Date().toISOString(), evidence: 'simulated', physicalCamera: 'not tested', meetingApp: 'not tested', checks: [], screenshots: [], rendererErrors: [], consoleErrors: [], mainLog: [], helperPids: [], statusHistory: [], buildBefore: {}, buildAfter: {} };
const tracked = ['dist/main.cjs', 'dist/preload.cjs', 'dist/renderer/renderer.js'];
const hashes = async () => Object.fromEntries(await Promise.all(tracked.map(async name => [name, createHash('sha256').update(await readFile(name)).digest('hex')])));
result.buildBefore = await hashes();
const env = { ...process.env, BELKA_SMOKE: '1', BELKA_SIMULATE: '1', BELKA_TEST_USER_DATA: path.join(base, 'profile'), BELKA_TEST_PHOTO: path.join(root, 'artifacts/local/photo-proof/nasa-KSC-99pp0310.jpg') };
delete env.ELECTRON_RUN_AS_NODE;
let app, page;
const save = async () => { await writeFile(path.join(run, 'evidence.json'), JSON.stringify(result, null, 2) + '\n'); };
const check = async (name, fn) => {
  const at = new Date().toISOString();
  try { const details = await fn(); result.checks.push({ name, status: 'pass', at, details }); console.log('PASS ' + name); return details; }
  catch (error) { result.checks.push({ name, status: 'fail', at, message: String(error), stack: error.stack }); throw error; }
  finally { await save(); }
};
const screenshot = async name => { const file = path.join(run, name + '.png'); await page.screenshot({ path: file, fullPage: true, timeout: 10000 }); result.screenshots.push(file); return file; };
const poll = (target, fn, arg, options) => {
  if (options === undefined && arg && typeof arg === 'object' && 'timeout' in arg) { options = arg; arg = undefined; }
  return target.waitForFunction(fn, arg, { polling: 100, timeout: 30000, ...options });
};
const statuses = () => page.evaluate(() => window.__desktopSmoke.statuses);
const waitState = async (state, timeout = 30000) => {
  await poll(page, wanted => { const status = window.__desktopSmoke.statuses.at(-1); return status?.state === wanted || (wanted === 'sending' && status?.state === 'error'); }, state, { timeout });
  const status = await page.evaluate(() => window.__desktopSmoke.statuses.at(-1));
  assert.equal(status.state, state, 'Output entered ' + status.state + ': ' + status.message + ' / ' + JSON.stringify(status.details));
  return status;
};
const mainWindowState = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map(win => ({ id: win.id, url: win.webContents.getURL(), destroyed: win.isDestroyed(), minimized: win.isMinimized(), visible: win.isVisible() })));
try {
  app = await _electron.launch({ executablePath: path.join(root, 'node_modules/electron/dist/electron.exe'), args: [root], cwd: root, env, timeout: 30000 });
  app.process().stdout?.on('data', data => { const text = String(data); result.mainLog.push(text.slice(-8000)); if (text.includes('BELKA_PAINT')) console.log(text.trim()); });
  app.process().stderr?.on('data', data => result.mainLog.push(String(data).slice(-8000)));
  app.on('window', window => { window.on('pageerror', error => result.rendererErrors.push({ url: window.url(), message: String(error), stack: error.stack })); window.on('console', item => { if (item.type() === 'error') result.consoleErrors.push({ url: window.url(), text: item.text() }); }); });
  page = await app.firstWindow();
  app.on('window', async output => { if (output.url().includes('output=1')) { try { await output.waitForTimeout(1000); result.outputRendererState = await output.evaluate(() => ({ url: location.href, width: innerWidth, height: innerHeight, dpr: devicePixelRatio, bodyClass: document.body.className, canvases: [...document.querySelectorAll('canvas')].map(canvas => ({ width: canvas.width, height: canvas.height, clientWidth: canvas.clientWidth, clientHeight: canvas.clientHeight, className: canvas.className, rect: canvas.getBoundingClientRect().toJSON() })), preparation: document.getElementById('preparation')?.textContent })); console.log('OUTPUT_RENDERER_STATE ' + JSON.stringify(result.outputRendererState)); } catch (error) { result.outputRendererStateError = String(error); } } });
  page.on('pageerror', error => result.rendererErrors.push({ url: page.url(), message: String(error), stack: error.stack }));
  await poll(page, () => Boolean(window.belka) && document.getElementById('platform')?.textContent?.includes('x64'), { timeout: 30000 });
  await page.evaluate(() => {
    window.__desktopSmoke = { statuses: [], actions: [] };
    window.belka.onOutputStatus(status => window.__desktopSmoke.statuses.push({ ...status, observedAt: performance.now() }));
    window.belka.onAction((action, atSeconds) => window.__desktopSmoke.actions.push({ action, atSeconds }));
  });
  await check('environment and isolated profile', async () => {
    const environment = await page.evaluate(() => window.belka.environment());
    assert.equal(environment.modelsReady, true); assert.equal(environment.helperReady, true);
    return { environment, windows: await mainWindowState(), userData: env.BELKA_TEST_USER_DATA };
  });
  await check('select real photo and prepare actual preview', async () => {
    await page.locator('#select-photo').click();
    await poll(page, () => !document.getElementById('output').disabled && document.getElementById('preparation').textContent.includes('已準備好'), { timeout: 120000 });
    const data = await page.evaluate(() => ({ preparation: document.getElementById('preparation').textContent, photo: document.getElementById('photo-name').textContent, preview: { width: document.getElementById('preview').width, height: document.getElementById('preview').height }, warnings: document.getElementById('warnings').textContent }));
    assert.equal(data.preview.width, 640); assert.equal(data.preview.height, 360);
    await screenshot('01-prepared'); return data;
  });
  await check('action button and foreground keyboard share IPC action handler', async () => {
    await page.locator('[data-action="nod"]').click(); await page.keyboard.press('3'); await page.keyboard.press('5');
    await poll(page, () => window.__desktopSmoke.actions.length >= 3);
    const actions = await page.evaluate(() => window.__desktopSmoke.actions);
    assert.deepEqual(actions.slice(-3).map(action => action.action), ['nod', 'look-left', 'neutral']);
    return actions;
  });
  await page.getByText('畫質與更新率', { exact: true }).click();
  await page.locator('#fps-min').fill('7'); await page.locator('#fps-max').fill('24'); await page.locator('#buffer').selectOption('100');
  await check('generated-result native decoding locks source dimensions and rejects opaque person layers', async () => {
    const imported = await page.evaluate(async () => {
      const doc = await window.belka.restoreAvatar();
      const source = doc.source;
      const receipt = assets => ({ schema_version: '1.0.0', source, assets });
      const json = value => new TextEncoder().encode(JSON.stringify(value));
      const run = async (description, manifest, files, reject = false) => {
        try { const result = await window.belka.importAssetFiles([{ name: 'result.json', bytes: json(manifest) }, ...files]); if (reject) throw new Error('UNEXPECTED_ACCEPT: ' + description); return { description, accepted: true, closedEyesBytes: result.closedEyes?.length, warnings: result.warnings }; }
        catch (error) { if (!reject || String(error).includes('UNEXPECTED_ACCEPT')) throw error; return { description, accepted: false, message: String(error) }; }
      };
      const closed = receipt([{ slot_id: 'closed_eyes', file: 'closed-eyes.png' }]);
      const wrongSource = { ...closed, source: { ...source, source_sha256: '0'.repeat(64) } };
      const wrongDimensions = await new Promise(resolve => document.getElementById('preview').toBlob(async b => resolve(new Uint8Array(await b.arrayBuffer())), 'image/png'));
      const failures = [];
      failures.push(await run('wrong source hash', wrongSource, [{ name: 'closed-eyes.png', bytes: doc.composition.original }], true));
      const alignmentPending = await run('different generated dimensions: format accepted, automatic alignment and preview pending', closed, [{ name: 'closed-eyes.png', bytes: wrongDimensions }]);
      const personCanvas = document.createElement('canvas'); personCanvas.width = source.canonical.width; personCanvas.height = source.canonical.height;
      const personImage = await createImageBitmap(new Blob([doc.composition.original])); personCanvas.getContext('2d').drawImage(personImage, 0, 0); personImage.close(); personCanvas.getContext('2d').clearRect(0, 0, 1, 1);
      const transparentTransportFixture = await new Promise(resolve => personCanvas.toBlob(async b => resolve(new Uint8Array(await b.arrayBuffer())), 'image/png'));
      failures.push(await run('person/background actual decoded dimensions mismatch', receipt([{ slot_id: 'person', file: 'person.png' }, { slot_id: 'background', file: 'background.png' }]), [{ name: 'person.png', bytes: transparentTransportFixture }, { name: 'background.png', bytes: wrongDimensions }], true));
      failures.push(await run('unknown asset slot', receipt([{ slot_id: 'unknown-slot', file: 'closed-eyes.png' }]), [{ name: 'closed-eyes.png', bytes: doc.composition.original }], true));
      failures.push(await run('opaque person cutout', receipt([{ slot_id: 'person', file: 'person.png' }, { slot_id: 'background', file: 'background.png' }]), [{ name: 'person.png', bytes: doc.composition.original }, { name: 'background.png', bytes: doc.composition.original }], true));
      const accepted = await run('same-source transport fixture only; no generated eyelid claim', closed, [{ name: 'closed-eyes.png', bytes: doc.composition.original }]);
      return { source, failures, alignmentPending, accepted };
    });
    assert.ok(imported.failures.every(test => test.accepted === false)); assert.match(imported.failures.find(test => test.description === 'opaque person cutout').message, /透明背景|可見人物/); assert.match(imported.failures.find(test => test.description === 'person/background actual decoded dimensions mismatch').message, /相同的實際畫布尺寸/); assert.ok(imported.alignmentPending.warnings.some(warning => warning.includes('自動對齊，尚待對齊與預覽'))); assert.ok(imported.accepted.closedEyesBytes > 0);
    return imported;
  });
  if (!process.argv.includes('--ui-only')) {
  let firstSession;
  await check('start output waits for actual simulated first-frame receipt', async () => {
    await page.locator('#output').click();
    const sending = await waitState('sending');
    firstSession = (await statuses()).find(status => status.sessionId === sending.sessionId && status.details?.event === 'first_frame');
    assert.ok(firstSession, 'No actual first_frame receipt');
    assert.equal(firstSession.evidence, 'simulated'); assert.equal(firstSession.details.event, 'first_frame');
    assert.ok(firstSession.details.targetFps >= 7 && firstSession.details.targetFps <= 24);
    assert.ok(firstSession.details.sentFrames >= 1); assert.ok(firstSession.details.pid > 0);
    result.helperPids.push(firstSession.details.pid);
    await poll(page, () => window.__desktopSmoke.statuses.some(s => s.state === 'sending' && s.details?.event === 'frames' && s.details.sentFrames >= 10), undefined, { timeout: 20000 });
    await screenshot('02-simulated-sending');
    return { first: firstSession, latest: (await statuses()).at(-1) };
  });
  await check('live output renderer receives the same keyboard action event', async () => {
    const output = app.windows().find(window => window.url().includes('output=1')); assert.ok(output);
    await output.evaluate(() => { window.__outputActions = []; window.belka.onAction((action, atSeconds) => window.__outputActions.push({ action, atSeconds })); });
    await page.locator('[data-action="look-right"]').click();
    await poll(output, () => window.__outputActions.some(action => action.action === 'look-right'));
    const outputShot = path.join(run, 'output-640x360.png'); await output.screenshot({ path: outputShot }); result.screenshots.push(outputShot);
    return output.evaluate(() => window.__outputActions);
  });
  await check('minimizing main window keeps output frames and helper receipts advancing', async () => {
    const before = (await statuses()).at(-1).details.sentFrames;
    await app.evaluate(({ BrowserWindow }) => { const win = BrowserWindow.getAllWindows().find(w => !w.webContents.getURL().includes('output=1')); win.showInactive(); win.minimize(); });
    const minimized = await mainWindowState(); assert.equal(minimized.find(w => !w.url.includes('output=1')).minimized, true);
    await poll(page, previous => window.__desktopSmoke.statuses.at(-1)?.state === 'sending' && window.__desktopSmoke.statuses.at(-1)?.details?.sentFrames >= previous + 10, before, { timeout: 20000 });
    const after = (await statuses()).at(-1);
    await app.evaluate(({ BrowserWindow }) => { const win = BrowserWindow.getAllWindows().find(w => !w.webContents.getURL().includes('output=1')); win.restore(); win.hide(); });
    return { before, after, minimized };
  });
  await check('stop closes output window and terminates recorded helper PID', async () => {
    await page.locator('#output').click(); const stopped = await waitState('stopped');
    const windows = await mainWindowState(); assert.equal(windows.filter(w => w.url.includes('output=1')).length, 0);
    const alive = await app.evaluate((_, pid) => { try { process.kill(pid, 0); return true; } catch { return false; } }, firstSession.details.pid);
    assert.equal(alive, false); return { stopped, windows, helperAlive: alive };
  });
  await check('restart uses a new helper session and remains within independent FPS bounds', async () => {
    await page.locator('#buffer').selectOption('200'); await page.locator('#output').click(); const second = await waitState('sending');
    assert.equal(second.evidence, 'simulated'); assert.notEqual(second.sessionId, firstSession.sessionId);
    assert.ok(second.details.targetFps >= 7 && second.details.targetFps <= 24); result.helperPids.push(second.details.pid);
    await page.locator('#output').click(); await waitState('stopped');
    return { firstFps: firstSession.details.targetFps, secondFps: second.details.targetFps, sessionId: second.sessionId, pid: second.details.pid };
  });
  await check('stop during startup cancels renderer handshake without a leftover helper or output window', async () => {
    const previousCount = (await statuses()).length;
    await page.evaluate(() => { const button = document.getElementById('output'); button.click(); setTimeout(() => button.click(), 25); });
    await poll(page, before => window.__desktopSmoke.statuses.slice(before).some(status => status.state === 'stopped'), previousCount, { timeout: 30000 });
    await page.waitForTimeout(250);
    const windows = await mainWindowState(); assert.equal(windows.filter(w => w.url.includes('output=1')).length, 0);
    const activeHelpers = await app.evaluate(() => process._getActiveHandles().filter(handle => handle?.constructor?.name === 'ChildProcess' && handle.spawnargs?.some(arg => String(arg).includes('virtualcam_helper.py'))).map(handle => ({ pid: handle.pid, spawnargs: handle.spawnargs })));
    assert.deepEqual(activeHelpers, []);
    return { windows, activeHelpers, latest: (await statuses()).slice(-6) };
  });
  }
  await check('720px and 200-percent text zoom keep controls reachable without horizontal clipping', async () => {
    await app.evaluate(({ BrowserWindow }) => { const win = BrowserWindow.getAllWindows().find(w => !w.webContents.getURL().includes('output=1')); win.restore(); win.showInactive(); win.setContentSize(720, 900); });
    await page.evaluate(() => { const styles = [...document.querySelectorAll('*')].filter(el => el instanceof HTMLElement && !el.closest('.runtime-canvas')).map(el => [el, Number.parseFloat(getComputedStyle(el).fontSize)]); for (const [el, size] of styles) el.style.fontSize = size * 2 + 'px'; });
    const layout = await page.evaluate(() => ({ viewport: innerWidth, scrollWidth: document.documentElement.scrollWidth, controls: [...document.querySelectorAll('button,input,select,summary')].filter(el => el.getClientRects().length).map(el => { const r = el.getBoundingClientRect(); return { id: el.id, text: el.textContent?.trim().slice(0, 80), x: r.x, right: r.right, width: r.width, height: r.height }; }) }));
    assert.equal(layout.viewport, 720); assert.ok(layout.scrollWidth <= 721, 'horizontal document overflow: ' + layout.scrollWidth);
    const actionLabels = await page.evaluate(() => [...document.querySelectorAll('[data-action]')].map(button => { const node = [...button.childNodes].find(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim()); const range = document.createRange(); range.selectNodeContents(node); return { action: button.dataset.action, lineRects: range.getClientRects().length }; }));
    assert.ok(actionLabels.every(label => label.lineRects <= 1), 'Action labels wrap vertically: ' + JSON.stringify(actionLabels));
    const clipped = layout.controls.filter(control => control.x < -1 || control.right > 721 || control.width < 1 || control.height < 1);
    assert.deepEqual(clipped, []);
    await page.locator('#select-photo').focus(); await page.keyboard.press('Tab');
    const focus = await page.evaluate(() => ({ id: document.activeElement.id, outlineStyle: getComputedStyle(document.activeElement).outlineStyle, outlineWidth: getComputedStyle(document.activeElement).outlineWidth }));
    assert.equal(focus.id, 'pause-preview'); assert.equal(focus.outlineStyle, 'solid');
    result.uiLayout = { layout, actionLabels, focus }; await screenshot('03-720px-text200-focus'); return result.uiLayout;
  });
  await check('all observed helper PIDs are gone and no uncaught renderer errors', async () => {
    const helpers = await app.evaluate((_, pids) => [...new Set(pids)].map(pid => { try { process.kill(pid, 0); return { pid, alive: true }; } catch { return { pid, alive: false }; } }), result.helperPids);
    const activeHelpers = await app.evaluate(() => process._getActiveHandles().filter(handle => handle?.constructor?.name === 'ChildProcess' && handle.spawnargs?.some(arg => String(arg).includes('virtualcam_helper.py'))).map(handle => ({ pid: handle.pid, spawnargs: handle.spawnargs })));
    assert.ok(helpers.every(helper => !helper.alive)); assert.deepEqual(activeHelpers, []); assert.deepEqual(result.rendererErrors, []); return { helpers, activeHelpers, windows: await mainWindowState() };
  });
  result.statusHistory = await statuses();
  result.buildAfter = await hashes();
  assert.deepEqual(result.buildBefore, result.buildAfter, 'Build changed during smoke; rerun on the current complete build.');
  result.status = 'pass';
} catch (error) {
  result.status = 'fail'; result.failure = { message: String(error), stack: error.stack };
  if (page && !page.isClosed()) { try { result.statusHistory = await statuses(); await screenshot('FAILURE'); result.currentUi = await page.locator('body').innerText(); } catch {} }
  try { result.buildAfter = await hashes(); } catch {}
  console.error(String(error)); process.exitCode = 1;
} finally {
  if (page && !page.isClosed()) { try { await page.evaluate(() => window.belka.stopOutput()); } catch {} }
  if (app) { try { await app.close(); result.appExitedGracefully = true; } catch (error) { result.appExitedGracefully = false; result.closeError = String(error); app.process().kill(); } }
  result.finishedAt = new Date().toISOString(); await save(); console.log(JSON.stringify({ status: result.status, evidence: path.join(run, 'evidence.json'), checks: result.checks.map(check => ({ name: check.name, status: check.status })), screenshots: result.screenshots }));
}
