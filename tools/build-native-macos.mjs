#!/usr/bin/env node
/** Mac-only compiler/signing entry point. --check is portable and never establishes native readiness. */
import { readFile, writeFile, mkdir, readdir, lstat, realpath, copyFile } from 'node:fs/promises';
import { resolve, dirname, join, relative, isAbsolute, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

try {
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = join(root, 'native', 'macos');
const argv = process.argv.slice(2);
const booleanOptions = new Set(['check', 'preflight', 'compile', 'validate-api', 'verify-headers', 'embed', 'sign', 'notarize', 'verify']);
const valueOptions = new Set(['arch', 'team-id', 'headers', 'out', 'app', 'identity', 'host-profile', 'extension-profile', 'build-version', 'keychain-profile']);
const options = {};
for (let i = 0; i < argv.length; i++) {
  const key = argv[i].replace(/^--/, '');
  if (!argv[i].startsWith('--') || Object.hasOwn(options, key)) throw new Error('Unknown or duplicate option');
  if (booleanOptions.has(key)) options[key] = true;
  else if (valueOptions.has(key) && argv[i + 1] && !argv[i + 1].startsWith('--')) options[key] = argv[++i];
  else throw new Error(`Unknown or incomplete option: ${argv[i]}`);
}
const validationOnly = options['validate-api'] === true;
if (validationOnly) {
  for (const forbidden of ['compile', 'embed', 'sign', 'notarize', 'verify', 'app', 'team-id', 'identity', 'host-profile', 'extension-profile', 'keychain-profile'])
    assert(!Object.hasOwn(options, forbidden), `--validate-api cannot be combined with --${forbidden}; validation is unsigned, never activated, and unshippable`);
}
const HEADER_PIN = Object.freeze({
  electronVersion: '45.6.1',
  url: 'https://artifacts.electronjs.org/headers/dist/v45.6.1/node-v45.6.1-headers.tar.gz',
  sha256: 'd8770b151d5c252ba2808c19cca3caefc38e862df02bfba6b0b187e932127989',
  bytes: 350612,
  files: {
    'config.gypi': '2959f247baee45aae567502e7b26cd7182e6cd13c14d9ff0ce1c82c237fb9f44',
    'js_native_api.h': '239e46a0e9f74ded674fab6cd693e231a04b79732cdc044831f0b8b5307c569f',
    'js_native_api_types.h': '4f19cb90d240765cc0961d92a1ee20f65fdc50db7de1ab0a5cb6bc227224e1a0',
    'node_api.h': '2d4560831e525b47b060ec8a0864ab73993df9e20215ce9f0fe7b24cd31af32a',
    'node_api_types.h': 'a25356630d3058f0a0c8937d9f297e9471e037fda58c2696d8a505c2bd99cb00',
    'node_version.h': '56d10664836fccd6f411b573bc2386889318cd592b219995bf3fd582164e8f8a',
  },
});
async function verifiedHeaders() {
  assert(typeof options.headers === 'string' && options.headers.length > 0, '--headers must identify the pinned official Electron 45.6.1 include/node directory');
  const directory = resolve(options.headers);
  for (const [name, expected] of Object.entries(HEADER_PIN.files)) {
    const path = join(directory, name), info = await lstat(path);
    assert(info.isFile() && info.size <= 1024 * 1024, `Unexpected Electron header file: ${name}`);
    assert(sha(await readFile(path)) === expected, `Pinned Electron header SHA-256 mismatch: ${name}`);
  }
  return { path: directory, ...HEADER_PIN, verification: 'PINNED_OFFICIAL_HEADER_FILES_MATCH' };
}
const config = JSON.parse(await readFile(join(source, 'camera-config.json'), 'utf8'));
const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
function run(executable, args, extra = {}) {
  return execFileSync(executable, args, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], ...extra }).trim();
}
function inside(base, target) {
  const path = relative(base, target);
  return path !== '' && path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path);
}
function assert(value, reason) { if (!value) throw new Error(reason); }
function sha(bytes) { return createHash('sha256').update(bytes).digest('hex'); }
async function children(directory) {
  const found = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) found.push(...await children(path));
    else if (entry.isFile()) found.push(path);
  }
  return found;
}
async function check() {
  assert(config.hostBundleID === 'tw.belka.avatar-cam', 'Unexpected host identity');
  assert(config.extensionBundleID === `${config.hostBundleID}.camera-extension`, 'Extension must be a child bundle ID');
  assert(config.cameraName === 'Belka Avatar Cam' && config.minimumMacOS === '13.0', 'Product/OS mismatch');
  assert(config.electronVersion === pkg.devDependencies.electron, 'Electron headers must match pinned app Electron');
  const uuidPattern = /^[0-9A-F]{8}-[0-9A-F]{4}-4[0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}$/;
  const ids = [config.deviceUUID, config.sourceUUID, config.sinkUUID];
  assert(ids.every(id => uuidPattern.test(id)) && new Set(ids).size === 3, 'Camera UUIDs must be distinct stable v4 UUIDs');
  assert(!ids.includes('7626645E-4425-469E-9D8B-97E0FA59AC75'), 'OBS identity must not be reused');
  const python = process.platform === 'win32' ? 'python' : 'python3';
  process.stdout.write(run(python, ['-B', join(source, 'tests', 'test_static.py')], { cwd: root }) + '\n');
  console.log(JSON.stringify({ check: 'macos-source-static', result: 'PASS', nativeCompile: 'NOT_RUN', activation: 'NOT_RUN', meetingApp: 'NOT_RUN' }));
}
if (options['verify-headers']) {
  console.log(JSON.stringify({ check: 'pinned-electron-headers', result: 'PASS', headers: await verifiedHeaders() }));
  if (!['compile', 'validate-api', 'preflight', 'check', 'embed', 'sign', 'notarize', 'verify'].some(key => options[key])) process.exit(0);
}
if (options.check) {
  await check();
  if (![...booleanOptions].some(key => key !== 'check' && options[key])) process.exit(0);
}
assert(process.platform === 'darwin', 'macOS SDK/Xcode and an actual Mac are required. Source remains UNCOMPILED/UNVERIFIED; no fallback or ad-hoc signing is attempted.');
const sdk = run('xcrun', ['--sdk', 'macosx', '--show-sdk-path']);
const preflight = {
  host: process.platform, architecture: process.arch, sdk,
  swift: run('xcrun', ['--sdk', 'macosx', 'swiftc', '--version']),
  clang: run('xcrun', ['--sdk', 'macosx', 'clang++', '--version']).split('\n')[0],
};
console.log(JSON.stringify({ preflight, result: 'SDK_AVAILABLE', nativeExecution: 'NOT_ESTABLISHED' }));
if (options.preflight && !['compile', 'validate-api', 'embed', 'sign', 'notarize', 'verify'].some(key => options[key])) process.exit(0);
const team = validationOnly ? '' : options['team-id'];
if (!validationOnly) assert(typeof team === 'string' && /^[A-Z0-9]{10}$/.test(team), '--team-id must be an existing authorized Apple Developer Team ID');
const architecture = options.arch ?? process.arch;
assert(['arm64', 'x64', 'all'].includes(architecture), '--arch must be arm64, x64, or all');
assert(!(architecture === 'all' && options.app), 'Embed/sign one matching architecture per staged Electron app');
const arches = architecture === 'all' ? ['arm64', 'x64'] : [architecture];
const buildVersion = options['build-version'] ?? (validationOnly ? '1' : undefined);
assert(typeof buildVersion === 'string' && /^\d{1,18}$/.test(buildVersion) && BigInt(buildVersion) > 0n, '--build-version must be an explicit increasing positive integer');
const version = pkg.version.split('-')[0];
const out = resolve(options.out ?? join(root, 'build', validationOnly ? 'native-macos-validation' : 'native-macos'));
assert(inside(join(root, 'build'), out), 'Output must be a new folder under this repository build/');
const values = { TEAM_ID: validationOnly ? 'UNSIGNED-VALIDATION' : team, VERSION: version, BUILD_VERSION: buildVersion };
function render(text) {
  const result = text.replace(/@([A-Z_]+)@/g, (_, key) => {
    assert(Object.hasOwn(values, key), `Unknown template token ${key}`); return values[key];
  });
  assert(!/@[A-Z_]+@/.test(result), 'Unexpanded plist token');
  return result;
}
const receipt = { schemaVersion: 1, configuration: config, teamID: validationOnly ? null : team, buildVersion, version, preflight,
  purpose: validationOnly ? 'UNSIGNED_API_VALIDATION_ONLY' : 'FORMAL_NATIVE_BUILD',
  unshippable: validationOnly, signingEligible: !validationOnly,
  sourceGit: run('git', ['rev-parse', 'HEAD'], { cwd: root }),
  sourceDirty: run('git', ['status', '--porcelain'], { cwd: root }) !== '',
  nativeCompilation: 'NOT_RUN', nativeRuntime: 'NOT_RUN', activation: 'NOT_RUN', meetingApp: 'NOT_RUN',
  signing: 'NOT_RUN', notarization: 'NOT_RUN', targets: [], sourceHashes: {} };
for (const file of [...await children(source), fileURLToPath(import.meta.url)].sort()) {
  receipt.sourceHashes[relative(root, file).split(sep).join('/')] = sha(await readFile(file));
}
await mkdir(dirname(out), { recursive: true });
if (options.compile || validationOnly) {
  const headerBinding = await verifiedHeaders();
  // Refuse to replace an earlier build/evidence directory.
  await mkdir(out, { recursive: false });
  const headers = headerBinding.path;
  receipt.nodeAPIHeaders = headerBinding;
  for (const arch of arches) {
    const directory = join(out, arch), generated = join(directory, 'generated');
    await mkdir(generated, { recursive: true });
    const target = `${arch === 'x64' ? 'x86_64' : 'arm64'}-apple-macos${config.minimumMacOS}`;
    const nativeArch = arch === 'x64' ? 'x86_64' : 'arm64';
    const swiftIdentity = `import Foundation\nenum CameraIdentity {\n` +
      Object.entries({ teamID: team, cameraName: config.cameraName, producerSigningID: config.producerSigningID, architecture: arch }).map(([key, value]) => ` static let ${key} = ${JSON.stringify(value)}\n`).join('') +
      ['deviceUUID', 'sourceUUID', 'sinkUUID'].map(key => ` static let ${key} = UUID(uuidString: ${JSON.stringify(config[key])})!\n`).join('') +
      ['outputWidth', 'outputHeight', 'minimumFPS', 'maximumFPS'].map(key => ` static let ${key} = ${config[key]}\n`).join('') + '}\n';
    await writeFile(join(generated, 'CameraIdentity.swift'), swiftIdentity);
    const cIdentity = Object.entries({ BELKA_TEAM_ID: team, BELKA_CAMERA_NAME: config.cameraName, BELKA_HOST_ID: config.hostBundleID,
      BELKA_EXTENSION_ID: config.extensionBundleID, BELKA_DEVICE_UUID: config.deviceUUID, BELKA_PRODUCER_ID: config.producerSigningID }).map(([key, value]) => `#define ${key} ${JSON.stringify(value)}\n`).join('') +
      `#define BELKA_OUTPUT_WIDTH ${config.outputWidth}\n#define BELKA_OUTPUT_HEIGHT ${config.outputHeight}\n`;
    await writeFile(join(generated, 'CameraIdentity.h'), cIdentity);
    for (const name of ['Extension-Info', 'Extension.entitlements', 'Host.entitlements', 'Producer.entitlements', 'Producer-Info', 'ElectronHelper.entitlements']) {
      await writeFile(join(generated, `${name}.plist`), render(await readFile(join(source, 'plists', `${name}.plist.in`), 'utf8')));
      run('plutil', ['-lint', join(generated, `${name}.plist`)]);
    }
    const extension = join(directory, `${config.extensionBundleID}.systemextension`);
    await mkdir(join(extension, 'Contents', 'MacOS'), { recursive: true });
    await copyFile(join(generated, 'Extension-Info.plist'), join(extension, 'Contents', 'Info.plist'));
    const swiftFlags = ['--sdk', 'macosx', 'swiftc', '-swift-version', '5', '-O', '-target', target, '-sdk', sdk];
    run('xcrun', [...swiftFlags, join(generated, 'CameraIdentity.swift'), join(source, 'common', 'BVCProtocol.swift'),
      join(source, 'extension', 'CameraExtension.swift'), join(source, 'extension', 'main.swift'),
      '-framework', 'CoreMediaIO', '-framework', 'CoreMedia', '-framework', 'CoreVideo', '-framework', 'CoreAudio', '-framework', 'Security',
      '-o', join(extension, 'Contents', 'MacOS', 'BelkaCameraExtension')]);
    const clangFlags = ['--sdk', 'macosx', 'clang++', '-std=c++17', '-O2', '-fobjc-arc', '-arch', nativeArch,
      '-isysroot', sdk, `-mmacosx-version-min=${config.minimumMacOS}`, '-I', generated];
    const object = join(generated, 'CMIOSink.o');
    run('xcrun', [...clangFlags, '-c', join(source, 'producer', 'CMIOSink.mm'), '-o', object]);
    const helper = join(directory, 'belka-camera-producer');
    run('xcrun', [...swiftFlags, '-import-objc-header', join(source, 'producer', 'CMIOSink.h'),
      join(generated, 'CameraIdentity.swift'), join(source, 'common', 'BVCProtocol.swift'), join(source, 'producer', 'main.swift'), object,
      '-framework', 'Foundation', '-framework', 'CoreMediaIO', '-framework', 'CoreMedia', '-framework', 'CoreVideo',
      '-Xlinker', '-sectcreate', '-Xlinker', '__TEXT', '-Xlinker', '__info_plist', '-Xlinker', join(generated, 'Producer-Info.plist'), '-o', helper]);
    const bridge = join(directory, 'belka-camera-host.node');
    run('xcrun', [...clangFlags, '-bundle', '-undefined', 'dynamic_lookup', '-DNAPI_VERSION=8', '-DNODE_GYP_MODULE_NAME=belka_camera_host',
      '-I', headers, join(source, 'host-bridge', 'host-bridge.mm'), '-framework', 'Foundation', '-framework', 'SystemExtensions', '-o', bridge]);
    const hostTest = join(generated, 'bvc1-protocol-tests');
    let protocolExecution = 'NOT_RUN_OTHER_ARCH';
    if (arch === process.arch) {
      run('xcrun', [...swiftFlags, join(source, 'common', 'BVCProtocol.swift'), join(source, 'tests', 'main.swift'), '-o', hostTest]);
      console.log(run(hostTest, [join(source, 'fixtures')]));
      protocolExecution = 'PASS';
    }
    const binaries = [helper, bridge, join(extension, 'Contents', 'MacOS', 'BelkaCameraExtension')];
    const binaryRecords = [];
    for (const file of binaries) {
      const found = run('lipo', ['-archs', file]);
      assert(found.trim() === nativeArch, `CPU architecture mismatch: ${file}`);
      binaryRecords.push({ file: relative(out, file), sha256: sha(await readFile(file)), architecture: found });
    }
    receipt.targets.push({ arch, protocolExecution, binaries: binaryRecords });
  }
  receipt.nativeCompilation = validationOnly ? 'VALIDATION_ONLY_UNSHIPPABLE' : 'PASS';
  if (validationOnly) receipt.validationCompilation = 'PASS';
} else {
  assert((await lstat(out)).isDirectory(), '--out must identify a prior build from this tool');
  const candidates = (await readdir(out)).filter(name => /^BUILD-RECEIPT-\d+\.json$/.test(name)).sort().reverse();
  let previous;
  for (const name of candidates) {
    const candidate = JSON.parse(await readFile(join(out, name), 'utf8'));
    if (candidate.nativeCompilation === 'PASS') { previous = { name, value: candidate }; break; }
  }
  assert(previous, 'A successful compile receipt is required; file presence is not build provenance');
  assert(previous.value.teamID === team && previous.value.buildVersion === buildVersion, 'Prior build team/version mismatch');
  assert(JSON.stringify(previous.value.sourceHashes) === JSON.stringify(receipt.sourceHashes), 'Source changed since native compilation; compile a new output directory');
  for (const arch of arches) {
    const target = previous.value.targets.find(item => item.arch === arch);
    assert(target, `Prior compile receipt has no ${arch} target`);
    for (const binary of target.binaries) {
      const path = resolve(out, binary.file);
      assert(inside(out, path) && sha(await readFile(path)) === binary.sha256, 'Native build bytes changed since compile receipt');
    }
  }
  receipt.priorCompileReceipt = { file: previous.name, sha256: sha(await readFile(join(out, previous.name))) };
  receipt.nativeCompilation = 'PRIOR_COMPILE_HASH_VERIFIED';
  receipt.targets = previous.value.targets;
}

async function plist(path) { return JSON.parse(run('plutil', ['-convert', 'json', '-o', '-', path])); }
async function stagedApp() {
  assert(options.app, '--app must name a staged Belka .app');
  const app = await realpath(resolve(options.app));
  assert(inside(join(root, 'build'), app) && app.endsWith('.app'), 'Only our staged app inside repository build/ may be modified');
  const info = await plist(join(app, 'Contents', 'Info.plist'));
  assert(info.CFBundleIdentifier === config.hostBundleID, 'Refusing to modify another app bundle');
  return app;
}
let app;
if (options.embed || options.sign || options.notarize || options.verify) app = await stagedApp();
if (options.embed) {
  const arch = arches[0], directory = join(out, arch);
  const destination = join(app, 'Contents', 'Library', 'SystemExtensions', `${config.extensionBundleID}.systemextension`);
  try { await lstat(destination); throw new Error('Refusing to overwrite an existing camera extension'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const resources = join(app, 'Contents', 'Resources', 'native-macos');
  await mkdir(resources, { recursive: true });
  await mkdir(dirname(destination), { recursive: true });
  run('ditto', [join(directory, `${config.extensionBundleID}.systemextension`), destination]);
  for (const file of ['belka-camera-producer', 'belka-camera-host.node']) {
    await copyFile(join(directory, file), join(resources, file), 1); // COPYFILE_EXCL
  }
  receipt.embeddedApp = app;
}
function decodedProfile(path) {
  const xml = run('security', ['cms', '-D', '-i', resolve(path)]);
  return JSON.parse(run('plutil', ['-convert', 'json', '-o', '-', '-'], { input: xml }));
}
function profileFor(path, bundleID, installer) {
  assert(path, `An existing authorized provisioning profile is required for ${bundleID}`);
  const profile = decodedProfile(path), entitlements = profile.Entitlements ?? {};
  assert(profile.TeamIdentifier?.includes(team), 'Provisioning profile Team ID mismatch');
  assert(entitlements['com.apple.developer.team-identifier'] === team, 'Provisioning profile does not authorize the requested developer team identifier');
  const identifier = entitlements['com.apple.application-identifier'] ?? entitlements['application-identifier'];
  assert(identifier === `${team}.${bundleID}` || identifier === `${team}.*`, 'Provisioning profile bundle ID mismatch');
  assert(Date.parse(profile.ExpirationDate) > Date.now(), 'Provisioning profile expired');
  if (installer) assert(entitlements['com.apple.developer.system-extension.install'] === true, 'Host profile lacks System Extension capability');
  assert(entitlements['get-task-allow'] !== true && entitlements['com.apple.security.get-task-allow'] !== true, 'Development/debug profiles cannot be shipped');
  return profile.UUID;
}
if (options.sign) {
  const identity = options.identity;
  assert(typeof identity === 'string' && identity.startsWith('Developer ID Application:'), 'Use an existing Developer ID Application identity, not ad-hoc/development signing');
  assert(run('security', ['find-identity', '-v', '-p', 'codesigning']).includes(`"${identity}"`), 'Authorized signing identity is not present in this Mac keychain');
  const hostProfile = profileFor(options['host-profile'], config.hostBundleID, true);
  const extensionProfile = profileFor(options['extension-profile'], config.extensionBundleID, false);
  const extension = join(app, 'Contents', 'Library', 'SystemExtensions', `${config.extensionBundleID}.systemextension`);
  await copyFile(resolve(options['host-profile']), join(app, 'Contents', 'embedded.provisionprofile'));
  await copyFile(resolve(options['extension-profile']), join(extension, 'Contents', 'embedded.provisionprofile'));
  const generated = join(out, arches[0], 'generated');
  const sign = (path, entitlements, identifier) => run('codesign', ['--force', '--options', 'runtime', '--timestamp', '--sign', identity,
    ...(entitlements ? ['--entitlements', entitlements] : []), ...(identifier ? ['--identifier', identifier] : []), path]);
  const files = await children(app);
  const magicValues = new Set(['feedface', 'feedfacf', 'cefaedfe', 'cffaedfe', 'cafebabe', 'bebafeca', 'cafebabf', 'bfbafeca']);
  // Sign leaf code, then enclosing frameworks/apps, then our extension, then outer host; never --deep-sign.
  for (const file of files.sort((a, b) => b.length - a.length)) {
    const data = await readFile(file);
    if (!magicValues.has(data.subarray(0, 4).toString('hex'))) continue;
    const helper = file === join(app, 'Contents', 'Resources', 'native-macos', 'belka-camera-producer');
    sign(file, helper ? join(generated, 'Producer.entitlements.plist') : undefined, helper ? config.producerSigningID : undefined);
  }
  const bundles = new Set();
  for (const file of files) for (let parent = dirname(file); inside(app, parent); parent = dirname(parent)) {
    if (parent.endsWith('.app') || parent.endsWith('.framework')) bundles.add(parent);
  }
  for (const bundle of [...bundles].sort((a, b) => b.length - a.length)) {
    sign(bundle, bundle.endsWith('.app') ? join(generated, 'ElectronHelper.entitlements.plist') : undefined);
  }
  sign(extension, join(generated, 'Extension.entitlements.plist'), config.extensionBundleID);
  sign(app, join(generated, 'Host.entitlements.plist'), config.hostBundleID);
  receipt.signing = { result: 'SIGNED_NOT_NOTARIZED', teamID: team, hostProfile, extensionProfile };
}
if (options.notarize) {
  assert(options.sign, '--notarize requires --sign in this invocation');
  assert(typeof options['keychain-profile'] === 'string' && options['keychain-profile'].length > 0, '--keychain-profile must refer to credentials already authorized and stored on this Mac');
  const zip = join(out, 'NOTARY-SUBMISSION.zip');
  try { await lstat(zip); throw new Error('Refusing to overwrite a notarization submission'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  run('ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', app, zip]);
  // This explicit option uploads only our staged app. No signing account or credentials are created.
  const result = JSON.parse(run('xcrun', ['notarytool', 'submit', zip, '--keychain-profile', options['keychain-profile'], '--wait', '--output-format', 'json']));
  receipt.notarization = result;
  await writeFile(join(out, 'NOTARY-RESULT.json'), JSON.stringify(result, null, 2));
  assert(result.status === 'Accepted', 'Apple notarization did not accept the app');
  const log = run('xcrun', ['notarytool', 'log', result.id, '--keychain-profile', options['keychain-profile']]);
  await writeFile(join(out, 'NOTARY-LOG.json'), log);
  run('xcrun', ['stapler', 'staple', app]);
}
if (options.verify || options.sign || options.notarize) {
  run('codesign', ['--verify', '--deep', '--strict', '--verbose=2', app]);
  // codesign emits display details to stderr; verify Team ID separately with its designated requirement.
  run('codesign', ['--verify', '-R', `anchor apple generic and certificate leaf[subject.OU] = "${team}"`, app]);
  const nativeHelper = join(app, 'Contents', 'Resources', 'native-macos', 'belka-camera-producer');
  const nativeBridge = join(app, 'Contents', 'Resources', 'native-macos', 'belka-camera-host.node');
  const nativeExtension = join(app, 'Contents', 'Library', 'SystemExtensions', `${config.extensionBundleID}.systemextension`);
  for (const [path, identifier] of [[nativeHelper, config.producerSigningID], [nativeExtension, config.extensionBundleID], [nativeBridge, undefined]]) {
    run('codesign', ['--verify', '-R', `anchor apple generic and certificate leaf[subject.OU] = "${team}"${identifier ? ` and identifier "${identifier}"` : ''}`, path]);
  }
  const readEntitlements = path => {
    const xml = run('codesign', ['-d', '--entitlements', ':-', path]);
    return JSON.parse(run('plutil', ['-convert', 'json', '-o', '-', '-'], { input: xml }));
  };
  const hostEntitlements = readEntitlements(app), extensionEntitlements = readEntitlements(nativeExtension);
  assert(hostEntitlements['com.apple.developer.system-extension.install'] === true, 'Signed host lost the System Extension entitlement');
  assert(hostEntitlements['com.apple.application-identifier'] === `${team}.${config.hostBundleID}`, 'Signed host application identifier mismatch');
  assert(hostEntitlements['com.apple.developer.team-identifier'] === team, 'Signed host developer team identifier mismatch');
  receipt.verifiedHostIdentity = { applicationIdentifier: hostEntitlements['com.apple.application-identifier'],
    developerTeamIdentifier: hostEntitlements['com.apple.developer.team-identifier'] };
  assert(extensionEntitlements['com.apple.security.app-sandbox'] === true, 'Signed extension is not sandboxed');
  for (const entitlements of [hostEntitlements, extensionEntitlements]) {
    assert(entitlements['com.apple.security.application-groups']?.includes(`${team}.${config.hostBundleID}`), 'Signed app group mismatch');
    for (const key of ['com.apple.security.get-task-allow', 'get-task-allow', 'com.apple.security.cs.disable-library-validation'])
      assert(entitlements[key] !== true, 'Unexpected debug/security-bypass entitlement');
  }
  receipt.codeVerification = 'PASS';
  if (options.notarize || options.verify) {
    run('xcrun', ['stapler', 'validate', app]);
    run('spctl', ['--assess', '--type', 'execute', '--verbose=4', app]);
    receipt.gatekeeper = 'PASS';
  } else receipt.gatekeeper = 'NOT_RUN_NOT_NOTARIZED';
}
if (app) {
  const info = await plist(join(app, 'Contents', 'Info.plist'));
  receipt.stagedNativeFiles = {};
  for (const part of [
    'Contents/Info.plist', `Contents/MacOS/${info.CFBundleExecutable}`,
    'Contents/Resources/native-macos/belka-camera-producer', 'Contents/Resources/native-macos/belka-camera-host.node',
    `Contents/Library/SystemExtensions/${config.extensionBundleID}.systemextension/Contents/Info.plist`,
    `Contents/Library/SystemExtensions/${config.extensionBundleID}.systemextension/Contents/MacOS/BelkaCameraExtension`,
  ]) receipt.stagedNativeFiles[part] = sha(await readFile(join(app, part)));
}
receipt.result = validationOnly ? 'UNSIGNED_VALIDATION_ONLY_UNSHIPPABLE' : 'BUILD_OR_SIGNING_ONLY_NOT_A_NATIVE_RUNTIME_OR_RECEIVER_ACCEPTANCE';
await writeFile(join(out, `BUILD-RECEIPT-${Date.now()}.json`), JSON.stringify(receipt, null, 2));
console.log(JSON.stringify({ out, result: receipt.result, nativeCompilation: receipt.nativeCompilation, signing: receipt.signing,
  notarization: receipt.notarization, unshippable: validationOnly, purpose: receipt.purpose, nativeRuntime: 'NOT_RUN', meetingApp: 'NOT_RUN' }));




} catch (error) {
  console.error('Mac native build stopped: ' + (error instanceof Error ? error.message : String(error)));
  process.exitCode = 1;
}
