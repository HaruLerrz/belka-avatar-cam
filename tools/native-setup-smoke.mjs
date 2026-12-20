import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const root = path.resolve('.');
const packagedExecutable = process.argv[2] ? path.resolve(process.argv[2]) : null;
const { _electron } = await import(pathToFileURL(process.env.BELKA_PLAYWRIGHT || 'C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1203-760-0_26.1203.760.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright/index.mjs').href);
const folder = path.join(root, 'artifacts/local/native-setup-smoke', new Date().toISOString().replaceAll(':', '-').replaceAll('.', '-'));
await mkdir(folder, { recursive: true });
const profile = path.join(folder, 'profile');
await mkdir(profile);
await cp(path.join(root, 'artifacts/local/desktop-smoke/profile/prepared-avatar'), path.join(profile, 'prepared-avatar'), { recursive: true });
const tracked = ['dist/main.cjs', 'dist/preload.cjs', 'dist/renderer/renderer.js', 'dist/renderer/index.html'];
const hashes = async () => Object.fromEntries(await Promise.all(tracked.map(async name => [name, createHash('sha256').update(await readFile(name)).digest('hex')])));
const result = { evidence: 'readonly-native-setup-and-refusal', OSInstallation: 'not-run', OSConsumer: 'not-run', meetingApp: 'not-run', startedAt: new Date().toISOString(), checks: [], errors: [], buildBefore: await hashes() };
const env = { ...process.env, BELKA_SMOKE: '1', BELKA_TEST_USER_DATA: profile };
for (const name of ['ELECTRON_RUN_AS_NODE', 'BELKA_SIMULATE', 'BELKA_CAMERA_BACKEND']) delete env[name];
if(packagedExecutable){env.BELKA_SIMULATE='1';env.BELKA_CAMERA_BACKEND='obs';}
let app;
try {
  app = await _electron.launch({ executablePath: packagedExecutable ?? path.join(root, 'node_modules/electron/dist/electron.exe'), args: packagedExecutable ? [] : [root], cwd: root, env });
  result.application = await app.evaluate(({app}) => ({isPackaged:app.isPackaged,appPath:app.getAppPath(),resourcesPath:process.resourcesPath}));
  assert.equal(result.application.isPackaged, Boolean(packagedExecutable));
  const page = await app.firstWindow();
  page.on('pageerror', error => result.errors.push(String(error)));
  await page.waitForFunction(() => window.belka && document.getElementById('platform')?.textContent?.includes('x64'));
  result.environment = await page.evaluate(() => window.belka.environment());
  assert.equal(result.environment.cameraBackend, 'native-mf');
  result.snapshot = await page.evaluate(() => window.belka.setupStatus());
  assert.ok(['not-installed', 'component-missing', 'ready'].includes(result.snapshot.state), JSON.stringify(result.snapshot));
  result.checks.push('default native backend and truthful readonly registration status');
  if (packagedExecutable) {
    assert.equal(result.environment.modelsReady, true);
    assert.equal(result.environment.helperReady, true);
    assert.equal(result.snapshot.state, 'not-installed');
    assert.equal(result.snapshot.canInstall, true);
    result.packagedRuntimeHashes = {};
    for (const name of tracked) {
      const file = path.join(result.application.appPath, name);
      const digest = createHash('sha256').update(await readFile(file)).digest('hex');
      result.packagedRuntimeHashes[name] = digest;
      assert.equal(digest, result.buildBefore[name]);
    }
    const nativeFolder = path.join(result.application.resourcesPath,'native-windows');
    result.nativeInputs = JSON.parse(await readFile(path.join(nativeFolder,'camera-installer-manifest.json'),'utf8'));
    for(const [name,key] of [['BelkaAvatarCamBroker.exe','brokerSha256'],['BelkaAvatarCamSource.dll','sourceSha256'],['BelkaAvatarCamCameraSetup.exe','installerSha256']]) {
      assert.equal(createHash('sha256').update(await readFile(path.join(nativeFolder,name))).digest('hex'),result.nativeInputs[key]);
    }
    result.checks.push('actual packaged runtime, local models and embedded installer hash binding; development backend overrides ignored');
  }
  const api = await page.evaluate(() => Object.keys(window.belka));
  assert.ok(!api.includes('downloadSetup') && !api.includes('openSetup'));
  assert.equal(await page.locator('#download-setup').count(), 0);
  assert.equal(await page.locator('#open-setup').count(), 0);
  assert.match(await page.locator('#camera-selection-note').innerText(), /Belka Avatar Cam/);
  result.checks.push('OBS downloader and external setup link removed from exposed product API');
  if (result.snapshot.state !== 'ready') {
    result.startAttempt = await page.evaluate(async () => {
      try { await window.belka.startOutput({ quality: 'standard', bufferMs: 0, fpsMin: 10, fpsMax: 18 }); return { accepted: true }; }
      catch (error) { return { accepted: false, message: String(error) }; }
    });
    assert.equal(result.startAttempt.accepted, false);
    result.windows = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map(w => w.webContents.getURL()));
    assert.ok(!result.windows.some(url => url.includes('output=1')));
    result.checks.push('missing installation refuses output before creating a camera producer');
  }
  await page.locator('#setup').evaluate(el => { el.open = true; });
  result.screenshot = path.join(folder, 'native-setup.png');
  await page.screenshot({ path: result.screenshot, fullPage: true });
  assert.deepEqual(result.errors, []);
  result.buildAfter = await hashes();
  assert.deepEqual(result.buildBefore, result.buildAfter);
  result.status = 'pass';
} catch (error) { result.status = 'fail'; result.failure = { message: String(error), stack: error.stack }; process.exitCode = 1; }
finally {
  if (app) { try { await app.close(); } catch { app.process().kill(); } }
  result.finishedAt = new Date().toISOString();
  await writeFile(path.join(folder, 'evidence.json'), JSON.stringify(result, null, 2)+'\n');
  console.log(JSON.stringify({ status: result.status, evidence: path.join(folder, 'evidence.json'), checks: result.checks, failure: result.failure }));
}
