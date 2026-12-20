/** Build a Windows dev.3 UI-only update; never run the product or apply an update. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { zipSync } from 'fflate';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VERSION = '0.1.0-dev.3';
const REVISION = 'import-preview-shortcuts-v1';
const BASELINE_RENDERER_SHA256 = '478046ff76da260c9ee1ce8108cd5ac5c51b13224b7a9a5dca1135fa5643b649';
// Full 13-file app inventory, independently compared with the SHA-pinned dev.3 ZIP.
const BASELINE_APP_SHA256 = '39c19b28a040a76287ed0ee60f2773cd852f95b14cdd19547b777abc2898e21c';
const DEFAULT_BASELINE = path.join(ROOT, '.cache/v3-review/Belka Avatar Cam-win32-x64/resources/app');
const TEMPLATE = path.join(ROOT, 'tools/windows-desktop-ui-updater.ps1');
const PS_NAME = '更新程式.ps1';
const CMD_NAME = '更新程式.cmd';
const sha = data => crypto.createHash('sha256').update(data).digest('hex');
const jsonBytes = value => Buffer.from(JSON.stringify(value, null, 2) + '\n');
const fail = message => { throw new Error(message); };
function safeRelative(relative) {
  if (!relative || relative.length > 180 || /[\\<>:"|?*\x00-\x1f]/.test(relative) || path.posix.isAbsolute(relative)) fail('Unsafe update path: ' + relative);
  for (const part of relative.split('/')) {
    if (!part || part === '.' || part === '..' || /[. ]$/.test(part) || /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(part)) fail('Unsafe update path: ' + relative);
  }
  if (relative !== 'package.json' && !relative.startsWith('dist/')) fail('Only dist and package.json may be updated.');
}
function normalChain(input) {
  const full = path.resolve(input);
  if (process.platform === 'win32' && !/^[A-Za-z]:\\/.test(full)) fail('Local drive paths are required.');
  let cursor = path.parse(full).root;
  for (const part of full.slice(cursor.length).split(path.sep)) {
    if (!part) continue;
    cursor = path.join(cursor, part);
    if (fs.existsSync(cursor) && fs.lstatSync(cursor).isSymbolicLink()) fail('Reparse/symlink path is forbidden: ' + cursor);
  }
  return full;
}
function inventory(root) {
  const base = normalChain(root);
  const rows = [], seen = new Set();
  const visit = directory => {
    for (const name of fs.readdirSync(directory).sort()) {
      const absolute = path.join(directory, name), stat = fs.lstatSync(absolute);
      if (stat.isSymbolicLink()) fail('Reparse/symlink is forbidden: ' + absolute);
      const relative = path.relative(base, absolute).split(path.sep).join('/');
      if (stat.isDirectory()) {
        if (relative !== 'dist' && !relative.startsWith('dist/')) fail('Unknown application directory: ' + relative);
        safeRelative(relative + '/__directory_check__'); visit(absolute);
      } else if (stat.isFile()) {
        safeRelative(relative);
        if (seen.has(relative.toLowerCase()) || stat.size > 64 * 1024 ** 2 || rows.length >= 2048) fail('Duplicate or excessive update file.');
        seen.add(relative.toLowerCase());
        rows.push({ path: relative, bytes: stat.size, sha256: sha(fs.readFileSync(absolute)) });
      } else fail('Only regular application files are allowed.');
    }
  };
  visit(base);
  if (rows.reduce((sum, row) => sum + row.bytes, 0) > 128 * 1024 ** 2) fail('Update exceeds 128 MiB.');
  return rows.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
}
function requireIdentity(meta) {
  if (meta.name !== 'belka-avatar-cam' || meta.version !== VERSION || meta.main !== 'dist/main.cjs' || meta.private !== true) fail('Only the fixed Belka Avatar Cam dev.3 identity is supported.');
}
function runtimeMetadata(source) {
  requireIdentity(source);
  return { name: source.name, version: source.version, description: source.description, main: source.main, private: source.private, belkaUiRevision: REVISION };
}
function writeNew(file, bytes) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, bytes, { flag: 'wx' });
}
function writeBundle(stage, manifest) {
  const manifestBytes = jsonBytes(manifest), manifestHash = sha(manifestBytes);
  writeNew(path.join(stage, 'update-manifest.json'), manifestBytes);
  let template = fs.readFileSync(TEMPLATE, 'utf8').replace(/^\uFEFF/, '');
  if (template.split('__BELKA_MANIFEST_SHA256__').length !== 2) fail('Updater template binding placeholder is invalid.');
  template = template.replace('__BELKA_MANIFEST_SHA256__', manifestHash).replace(/\r?\n/g, '\r\n');
  writeNew(path.join(stage, PS_NAME), Buffer.from('\uFEFF' + template));
  const cmd = ['@echo off', 'chcp 65001 >nul', '"%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -NoLogo -NoProfile -STA -ExecutionPolicy Bypass -File "%~dp0' + PS_NAME + '"', 'if errorlevel 1 (', '  echo 更新未完成，請依上方提示處理後重試。', '  pause', ')', ''].join('\r\n');
  writeNew(path.join(stage, CMD_NAME), Buffer.from(cmd));
  writeNew(path.join(stage, '使用說明.txt'), Buffer.from('Belka Avatar Cam Windows dev.3 介面小更新\r\n\r\n1. 解壓縮整個更新包。\r\n2. 關閉原本的 Belka Avatar Cam。\r\n3. 雙擊「更新程式.cmd」，選擇原本的 Belka Avatar Cam.exe 或其資料夾。\r\n4. 更新完成後自行開啟原本的程式。\r\n\r\n只適用已核對的 Windows dev.3。此更新只適用於 Windows。\r\n版本維持 0.1.0-dev.3，介面識別為 ' + REVISION + '。\r\n保留模型、鏡頭元件及個人素材，不重新下載大型備料元件。\r\n更新器不會自動關閉或啟動程式、不要求管理員權限、不連網。\r\n舊 app 保存在 resources 內唯一的 app.belka-ui-backup-* 資料夾。\r\n失敗時保留現場並嘗試回復；請勿自行合併不同更新包。\r\n'));
  return manifestHash;
}
function makeManifest(baseline, updated, selfTestFixture = false) {
  return { schemaVersion: 1, product: 'belka-avatar-cam', version: VERSION, target: 'win32-x64', uiRevision: REVISION, createdUtc: new Date().toISOString(), selfTestFixture, baseline, updated };
}
function parseArgs(argv) {
  const result = { stageOnly: false, selfTest: false, checkBaseline: false, baseline: DEFAULT_BASELINE };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--stage-only') result.stageOnly = true;
    else if (argv[i] === '--self-test') result.selfTest = true;
    else if (argv[i] === '--check-baseline') result.checkBaseline = true;
    else if (argv[i] === '--baseline-app' && argv[i + 1]) result.baseline = path.resolve(argv[++i]);
    else if (argv[i] === '--help') {
      console.log('Usage: node tools/create-desktop-ui-update.mjs [--stage-only] [--baseline-app PATH]\n       node tools/create-desktop-ui-update.mjs --self-test\nBuilds the current dist without rebuilding. Only run after the desktop build and UI acceptance pass.');
      return null;
    } else fail('Unknown argument: ' + argv[i]);
  }
  return result;
}
function verifiedBaseline(input) {
  const baselineRoot = normalChain(input);
  requireIdentity(JSON.parse(fs.readFileSync(path.join(baselineRoot, 'package.json'), 'utf8').replace(/^\uFEFF/, '')));
  const baseline = inventory(baselineRoot);
  if (baseline.find(row => row.path === 'dist/renderer/renderer.js')?.sha256 !== BASELINE_RENDERER_SHA256) fail('Baseline renderer differs from the verified dev.3 delivery.');
  const canonical = baseline.map(file => file.path + '\0' + file.bytes + '\0' + file.sha256 + '\n').join('');
  if (sha(Buffer.from(canonical)) !== BASELINE_APP_SHA256) fail('Full baseline app inventory differs from the SHA-pinned dev.3 ZIP.');
  return baseline;
}
function cleanSourceRevision() {
  const status = spawnSync('git', ['status', '--porcelain=v1', '--untracked-files=normal'], { cwd: ROOT, encoding: 'utf8' });
  const revision = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' });
  if (status.error || status.status !== 0 || revision.error || revision.status !== 0 || !/^[0-9a-f]{40}$/.test(revision.stdout.trim())) fail('Cannot verify a committed source revision.');
  if (status.stdout.trim()) fail('Commit the completed UI/tool changes before creating an update delivery.');
  return revision.stdout.trim();
}
function createUpdate(options) {
  const sourceCommit = cleanSourceRevision();
  const baseline = verifiedBaseline(options.baseline);
  const app = runtimeMetadata(JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')));
  const distRoot = normalChain(path.join(ROOT, 'dist'));
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const name = `belka-avatar-cam-${VERSION}-ui-${REVISION}-${stamp}-win32-x64`;
  const release = normalChain(path.join(ROOT, 'release'));
  fs.mkdirSync(release, { recursive: true });
  const stage = path.join(release, name);
  fs.mkdirSync(stage); // Refuse replacement of any existing delivery.
  const payload = path.join(stage, 'payload');
  writeNew(path.join(payload, 'package.json'), jsonBytes(app));
  // Use the same strict inventory rules on a virtual app rooted at the build output.
  const copyDist = (source, relative = '') => {
    for (const name of fs.readdirSync(source).sort()) {
      const absolute = path.join(source, name), stat = fs.lstatSync(absolute);
      const member = 'dist/' + (relative ? relative + '/' : '') + name;
      safeRelative(member);
      if (stat.isSymbolicLink()) fail('Build output contains a reparse/symlink.');
      if (stat.isDirectory()) copyDist(absolute, member.slice(5));
      else if (stat.isFile()) writeNew(path.join(payload, ...member.split('/')), fs.readFileSync(absolute));
      else fail('Unsupported build output file.');
    }
  };
  copyDist(distRoot);
  const updated = inventory(payload);
  for (const member of ['dist/main.cjs', 'dist/preload.cjs', 'dist/renderer/renderer.js']) if (!updated.some(row => row.path === member)) fail('Missing desktop build file: ' + member);
  const manifest = makeManifest(baseline, updated);
  const manifestHash = writeBundle(stage, manifest);
  const receipt = { schemaVersion: 1, kind: 'windows-desktop-ui-update', version: VERSION, uiRevision: REVISION, baselineRendererSha256: BASELINE_RENDERER_SHA256, baselineAppSha256: BASELINE_APP_SHA256, manifestSha256: manifestHash, stage, payloadBytes: updated.reduce((sum, row) => sum + row.bytes, 0), payloadFiles: updated.length, productExecuted: false, updateApplied: false, sourceCommit, cleanSource: true };
  if (cleanSourceRevision() !== sourceCommit) fail('Source changed while staging the update; delivery is not complete.');
  if (!options.stageOnly) {
    const files = {};
    const add = directory => {
      for (const file of fs.readdirSync(directory).sort()) {
        const absolute = path.join(directory, file), stat = fs.lstatSync(absolute);
        if (stat.isSymbolicLink()) fail('Reparse in staged package.');
        if (stat.isDirectory()) add(absolute);
        else {
          const relative = path.relative(stage, absolute).split(path.sep).join('/');
          if (relative.includes('..') || relative.startsWith('/') || relative.includes('\\')) fail('Unsafe ZIP member.');
          files[name + '/' + relative] = new Uint8Array(fs.readFileSync(absolute));
        }
      }
    };
    add(stage);
    const bytes = Buffer.from(zipSync(files, { level: 6 }));
    const zip = path.join(release, name + '.zip');
    writeNew(zip, bytes);
    receipt.zip = zip; receipt.zipBytes = bytes.length; receipt.zipSha256 = sha(bytes);
  }
  writeNew(path.join(release, name + '.receipt.json'), jsonBytes(receipt));
  console.log(JSON.stringify(receipt, null, 2));
}
function fixtureApp(root, marker) {
  writeNew(path.join(root, 'package.json'), jsonBytes({ name: 'belka-avatar-cam', version: VERSION, description: 'SELF TEST ONLY', main: 'dist/main.cjs', private: true, ...(marker === 'new' ? { belkaUiRevision: REVISION } : {}) }));
  writeNew(path.join(root, 'dist/main.cjs'), Buffer.from('fixture main ' + marker));
  writeNew(path.join(root, 'dist/preload.cjs'), Buffer.from('fixture preload ' + marker));
  writeNew(path.join(root, 'dist/renderer/renderer.js'), Buffer.from('fixture renderer ' + marker));
}
function selfTest() {
  if (process.platform !== 'win32') fail('PowerShell 5.1 updater self-test requires Windows.');
  const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe');
  const cases = ['update', 'idempotent', 'reject-baseline', 'reject-extra', 'reject-payload', 'rollback', 'running', 'reparse', 'manifest'];
  const results = [];
  const evidenceRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'BelkaUiUpdaterSelfTest-'));
  for (const scenario of cases) {
    const testRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'BelkaUiUpdaterSelfTest-'));
    const install = path.join(testRoot, 'install'), oldApp = path.join(install, 'resources/app'), bundle = path.join(testRoot, 'bundle');
    fixtureApp(oldApp, 'old'); fixtureApp(path.join(bundle, 'payload'), 'new');
    writeNew(path.join(install, 'Belka Avatar Cam.exe'), Buffer.from('NOT AN EXECUTABLE; SELF TEST FIXTURE ONLY'));
    const sentinels = ['install/resources/models/keep.bin', 'install/resources/motion-prepare/keep.bin', 'install/resources/native-windows/keep.bin', 'userData/keep.bin', 'outside/keep.bin'];
    for (const file of sentinels) writeNew(path.join(testRoot, file), Buffer.from('PROTECTED ' + file));
    const baseline = inventory(oldApp), updated = inventory(path.join(bundle, 'payload'));
    writeBundle(bundle, makeManifest(baseline, updated, true));
    if (scenario === 'reject-baseline') fs.appendFileSync(path.join(oldApp, 'dist/main.cjs'), 'CHANGED');
    if (scenario === 'reject-extra') writeNew(path.join(oldApp, 'unknown-user-note.txt'), Buffer.from('MUST NOT TOUCH'));
    if (scenario === 'reject-payload') fs.appendFileSync(path.join(bundle, 'payload/dist/main.cjs'), 'CORRUPT');
    if (scenario === 'reparse') fs.symlinkSync(path.join(testRoot, 'outside'), path.join(oldApp, 'dist/junction'), 'junction');
    if (scenario === 'manifest') fs.appendFileSync(path.join(bundle, 'update-manifest.json'), ' ');
    const before = baseline.map(file => ({ path: file.path, bytes: fs.readFileSync(path.join(oldApp, ...file.path.split('/'))) }));
    const invoke = () => spawnSync(powershell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-File', path.join(bundle, PS_NAME), '-SelfTest', '-TestRoot', testRoot, '-TestScenario', scenario === 'manifest' ? 'update' : scenario], { encoding: 'utf8', timeout: 30000, windowsHide: true });
    const run = invoke();
    let parsed;
    try { parsed = JSON.parse(run.stdout.trim()); } catch { parsed = { status: 'invalid-output', stdout: run.stdout, stderr: run.stderr }; }
    let passed = !run.error;
    const shouldUpdate = scenario === 'update' || scenario === 'idempotent';
    passed &&= shouldUpdate ? run.status === 0 && parsed.status === 'updated' : run.status === 1 && parsed.status === 'error';
    if (shouldUpdate) {
      passed &&= JSON.stringify(inventory(oldApp)) === JSON.stringify(updated);
      const backups = fs.readdirSync(path.dirname(oldApp)).filter(name => name.startsWith('app.belka-ui-backup-'));
      passed &&= backups.length === 1 && JSON.stringify(inventory(path.join(path.dirname(oldApp), backups[0]))) === JSON.stringify(baseline);
      if (scenario === 'idempotent') {
        const again = invoke(); let second;
        try { second = JSON.parse(again.stdout.trim()); } catch { second = {}; }
        passed &&= again.status === 0 && second.status === 'already-current' && fs.readdirSync(path.dirname(oldApp)).filter(name => name.startsWith('app.belka-ui-backup-')).length === 1;
      }
    } else {
      passed &&= before.every(file => fs.readFileSync(path.join(oldApp, ...file.path.split('/'))).equals(file.bytes));
      if (scenario === 'reject-extra') passed &&= fs.readFileSync(path.join(oldApp, 'unknown-user-note.txt'), 'utf8') === 'MUST NOT TOUCH';
      if (scenario === 'rollback') passed &&= parsed.message.includes('SELF_TEST_FAULT_AFTER_BACKUP') && JSON.stringify(inventory(oldApp)) === JSON.stringify(baseline);
      if (scenario === 'running') passed &&= parsed.message.includes('仍在執行');
      if (scenario === 'reject-baseline' || scenario === 'reject-payload') passed &&= parsed.message.includes('檔案驗證失敗：dist/main.cjs');
      if (scenario === 'reject-extra') passed &&= /更新範圍只允許|未知|程式檔案與允許/.test(parsed.message);
      if (scenario === 'reparse') passed &&= parsed.message.includes('重新解析點');
      if (scenario === 'manifest') passed &&= parsed.message.includes('清單驗證失敗');
    }
    passed &&= sentinels.every(file => fs.readFileSync(path.join(testRoot, file), 'utf8') === 'PROTECTED ' + file);
    results.push({ scenario, passed, root: testRoot, processExit: run.status, output: parsed, error: run.error?.message, stderr: run.stderr });
  }
  const report = { status: results.every(row => row.passed) ? 'PASS' : 'FAIL', cases: results.length, passed: results.filter(row => row.passed).length, productExecuted: false, cameraOpened: false, networkUsed: false, fixtureDirectoriesRetained: true, results };
  const evidence = path.join(evidenceRoot, 'self-test-results.json');
  writeNew(evidence, jsonBytes(report));
  console.log(JSON.stringify({ status: report.status, passed: report.passed, cases: report.cases, evidence }, null, 2));
  if (report.status !== 'PASS') process.exitCode = 1;
}
try {
  const options = parseArgs(process.argv.slice(2));
  if (options) { if (options.selfTest) selfTest(); else if (options.checkBaseline) console.log(JSON.stringify({ status: 'PASS', baselineFiles: verifiedBaseline(options.baseline).length, baselineAppSha256: BASELINE_APP_SHA256 })); else createUpdate(options); }
} catch (error) { console.error(error.message); process.exitCode = 1; }
