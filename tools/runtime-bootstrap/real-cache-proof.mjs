/** Real zero-network CPU installation proof. Default is read-only planning; --execute needs an explicit fresh id. */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MANIFEST = path.join(ROOT, 'tools/runtime-bootstrap/runtime-manifest-win32-x64.json');
const COORDINATOR = path.join(ROOT, 'apps/desktop/component-installation.ts');
const PHYSICAL_LIMIT = 1_600_000_000, SAFE_MARGIN = 256 * 1024 ** 2;
const LOG_RESERVE = 16 * 1024 ** 2;
const sum = rows => rows.reduce((n, row) => n + row.size, 0);
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const inside = (parent, file) => { const rel = path.relative(parent, file); return Boolean(rel) && rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel); };
const report = data => console.log(JSON.stringify(data));
async function digest(file) { const h = crypto.createHash('sha256'); for await (const block of fs.createReadStream(file)) h.update(block); return h.digest('hex'); }
function normal(input) {
  const full = path.resolve(input); let cursor = path.parse(full).root;
  if (process.platform !== 'win32' || !/^[A-Za-z]:\\/.test(full)) throw new Error('This proof requires local Windows paths.');
  for (const part of full.slice(cursor.length).split(path.sep)) {
    cursor = path.join(cursor, part);
    try { if (fs.lstatSync(cursor).isSymbolicLink()) throw new Error('Linked proof path is forbidden: ' + cursor); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  return full;
}
function strictRelative(name) {
  if (typeof name !== 'string' || !name || name.includes('\\') || name.split('/').some(x => !x || x === '.' || x === '..') || /[<>:"|?*\x00-\x1f]/.test(name)) throw new Error('Unsafe pinned relative path.');
  return name;
}
function assertReparseAttributes(paths) {
  const source = "$ErrorActionPreference='Stop';$seen=New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase);$paths=ConvertFrom-Json ([Console]::In.ReadToEnd());foreach($p in $paths){$q=[IO.Path]::GetFullPath($p);while($q){if($seen.Add($q)){try{$a=[IO.File]::GetAttributes($q);if(($a-band [IO.FileAttributes]::ReparsePoint)-ne 0){throw ('Reparse path: '+$q)}}catch [IO.FileNotFoundException]{}catch [IO.DirectoryNotFoundException]{}};$parent=[IO.Path]::GetDirectoryName($q);if($parent-eq $q){break};$q=$parent}};[Console]::Out.Write('PASS')";
  const ps = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe');
  const result = spawnSync(ps, ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(source, 'utf16le').toString('base64')], { input: JSON.stringify(paths), encoding: 'utf8', windowsHide: true, timeout: 30000 });
  if (result.status !== 0 || result.stdout !== 'PASS') throw new Error('Windows reparse-attribute gate failed: ' + (result.stderr || result.error?.message || result.stdout));
}
async function checked(file, spec) {
  file = normal(file); const info = await fsp.lstat(file);
  if (!info.isFile() || info.isSymbolicLink() || info.size !== spec.size || await digest(file) !== spec.sha256) throw new Error('Missing or modified fixed source: ' + file);
  return file;
}
function sourceCandidates(artifact, type, old) {
  if (type === 'model') {
    if (!artifact.targetPath.startsWith('models/')) throw new Error('Unexpected model target.');
    return [path.join(ROOT, '.cache/liveportrait-proof/models', ...strictRelative(artifact.targetPath.slice(7)).split('/'))];
  }
  const cached = old.wheels.find(row => row.name === artifact.name)?.cached;
  return [ ...(cached ? [path.join(ROOT, cached)] : []), path.join(ROOT, '.cache/motion-runtime-downloads', artifact.name), path.join(ROOT, '.cache/package-downloads', artifact.name) ];
}
async function plan(id) {
  const raw = await fsp.readFile(normal(MANIFEST)), m = JSON.parse(raw), manifestSha256 = sha(raw);
  const proofRoot = normal(path.join(ROOT, '.cache/ri-proof-' + id));
  if (!inside(path.join(ROOT, '.cache'), proofRoot) || !/^ri-proof-[a-f0-9]{8}$/.test(path.basename(proofRoot))) throw new Error('Unexpected proof root.');
  const componentsRoot = path.join(proofRoot, 'components'), short = manifestSha256.slice(0, 24);
  const cache = path.join(componentsRoot, 'downloads-' + short), pending = path.join(componentsRoot, 'pending-' + short), final = path.join(componentsRoot, 'runtime-' + short);
  const old = JSON.parse(await fsp.readFile(path.join(ROOT, 'tools/motion-runtime-artifacts.json'), 'utf8'));
  const artifacts = [];
  for (const [type, list] of [['python', [m.python]], ['wheel', m.wheels], ['model', m.models]]) {
    for (const spec of list) {
      const candidates = sourceCandidates(spec, type, old); let found;
      for (const candidate of candidates) { try { await fsp.lstat(candidate); found = candidate; break; } catch (error) { if (error.code !== 'ENOENT') throw error; } }
      if (!found) throw new Error('Missing fixed cache input; network is forbidden: ' + spec.name);
      artifacts.push({ type, ...spec, source: await checked(found, spec), link: path.join(cache, strictRelative(spec.name)) });
    }
  }
  const bundle = path.join(proofRoot, 'bundle-' + manifestSha256.slice(0,16));
  const assets = [];
  for (const spec of [...m.bundledFiles, m.installer]) {
    const input = normal(path.join(ROOT, ...strictRelative(spec.input).split('/')));
    if (!inside(ROOT, input)) throw new Error('Bundle input escaped repository.');
    const destination = normal(path.join(bundle, ...strictRelative(spec.bundlePath).split('/')));
    if (!inside(bundle, destination)) throw new Error('Bundle destination escaped root.');
    assets.push({ ...spec, source: await checked(input, spec), link: destination });
  }
  assets.push({ source: MANIFEST, link: path.join(bundle, path.basename(MANIFEST)), size: raw.length, sha256: manifestSha256 });
  assertReparseAttributes([ROOT, proofRoot, componentsRoot, cache, pending, final, bundle, ...artifacts.map(a => a.source), ...assets.map(a => a.source)]);
  const disk = await fsp.statfs(ROOT), unit = Number(disk.bsize), freeBytes = Number(disk.bavail) * unit;
  const directories = new Set(); for (const file of m.expectedFiles) { const parts = strictRelative(file.path).split('/'); for (let i = 1; i < parts.length; i++) directories.add(parts.slice(0, i).join('/')); }
  const allocatedUpperBound = m.expectedFiles.reduce((n, f) => n + Math.ceil(f.size / unit) * unit, 0) + directories.size * unit + m.expectedFiles.length * 1024 + m.sizes.receiptReserveBytes + LOG_RESERVE + 8 * 1024 ** 2;
  if (allocatedUpperBound > PHYSICAL_LIMIT) throw new Error('Declared payload cannot fit the approved 1.6GB temporary allocation bound.');
  if (freeBytes < m.sizes.peakDiskBytes + SAFE_MARGIN) throw new Error('Insufficient C: free space for the approved proof threshold.');
  return { id, raw, m, manifestSha256, proofRoot, componentsRoot, cache, pending, final, bundle, artifacts, assets, unit, freeBytes, allocatedUpperBound, minimumFreeBytes: m.sizes.peakDiskBytes + SAFE_MARGIN };
}
function writeNew(file, data) { normal(file); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, data, { flag: 'wx' }); }
async function hardlink(record) {
  normal(record.source); normal(record.link); await fsp.mkdir(path.dirname(record.link), { recursive: true });
  try { await fsp.link(record.source, record.link); } catch (error) { if (error.code !== 'EEXIST') throw error; }
  const a = await fsp.stat(record.source, { bigint: true }), b = await fsp.stat(record.link, { bigint: true });
  if (a.dev !== b.dev || a.ino !== b.ino || a.size !== b.size) throw new Error('The dedicated input is not the expected NTFS hardlink.');
}
function pythonGuard(plan, networkLog) {
  const protectedFiles = [...plan.artifacts, ...plan.assets].map(a => path.resolve(a.link).toLowerCase());
  return `import os,sys,runpy,json,faulthandler\nfaulthandler.dump_traceback_later(60,repeat=True,file=sys.stderr)\nroot=${JSON.stringify(plan.proofRoot)}\nblocked=${JSON.stringify(networkLog)}\nprotected=set(${JSON.stringify(protectedFiles)})\nroot=os.path.normcase(os.path.abspath(root))\ndef audit(event,args):\n if event in ('socket.connect','socket.getaddrinfo','socket.connect_ex'):\n  with open(blocked,'ab') as log:log.write((json.dumps({'event':event})+'\\n').encode())\n  raise PermissionError('Offline real-cache proof blocks network')\n if event=='open':\n  target,mode,flags=args\n  writing=bool(flags & (os.O_WRONLY|os.O_RDWR|os.O_CREAT|os.O_TRUNC|os.O_APPEND))\n  if writing and isinstance(target,(str,bytes,os.PathLike)):\n   target=os.path.normcase(os.path.abspath(target))\n   if not target.startswith(root+os.sep) or target in protected:raise PermissionError('Proof refuses writes outside owned root or to hardlinked input')\n if event in ('os.remove','os.rmdir','os.rename','os.mkdir','os.chmod','os.utime'):\n  for target in args[:2] if event=='os.rename' else args[:1]:\n   if isinstance(target,(str,bytes,os.PathLike)) and not os.path.normcase(os.path.abspath(target)).startswith(root+os.sep):raise PermissionError('Proof refuses mutation outside owned root')\nsys.addaudithook(audit)\nrunpy.run_path(${JSON.stringify(path.join(plan.bundle, 'installer.py'))},run_name='__main__')\n`;
}
async function inventory(plan) {
  const links = new Set([...plan.artifacts, ...plan.assets].map(a => path.resolve(a.link).toLowerCase()));
  let logicalBytes = 0, hardlinkLogicalBytes = 0, newLogicalBytes = 0, allocationUpper = 0, files = 0, directories = 0;
  const visit = async directory => {
    for (const name of await fsp.readdir(directory)) {
      const file = normal(path.join(directory, name)), info = await fsp.lstat(file); if (info.isSymbolicLink()) throw new Error('Unexpected proof link.');
      if (info.isDirectory()) { directories++; allocationUpper += plan.unit; await visit(file); }
      else if (info.isFile()) { files++; logicalBytes += info.size; allocationUpper += 1024;
        if (links.has(file.toLowerCase())) hardlinkLogicalBytes += info.size;
        else { newLogicalBytes += info.size; allocationUpper += Math.ceil(info.size / plan.unit) * plan.unit; }
      } else throw new Error('Unexpected proof filesystem entry.');
    }
  };
  await visit(plan.proofRoot);
  if (allocationUpper > PHYSICAL_LIMIT) throw new Error('Actual owned allocation estimate exceeds approved 1.6GB cap.');
  return { files, directories, logicalBytes, hardlinkLogicalBytes, newLogicalBytes, allocationUpperBoundBytes: allocationUpper, physicalLimitBytes: PHYSICAL_LIMIT };
}
async function migrateOwnedPending(p, owned) {
  if(!migrateFrom||owned.manifestSha256!==migrateFrom)throw new Error('Explicit prior manifest is required for a same-payload migration.');
  const oldBundle=path.join(p.proofRoot,owned.bundleDirectory||'bundle'),oldManifest=path.join(oldBundle,path.basename(MANIFEST));
  const oldRaw=await fsp.readFile(normal(oldManifest));if(sha(oldRaw)!==migrateFrom)throw new Error('Prior immutable proof manifest changed.');
  const previous=JSON.parse(oldRaw);
  if(JSON.stringify(previous.expectedFiles)!==JSON.stringify(p.m.expectedFiles)||JSON.stringify([previous.python,...previous.wheels,...previous.models])!==JSON.stringify([p.m.python,...p.m.wheels,...p.m.models]))throw new Error('Payload/downloads changed; zero-copy migration is forbidden.');
  const oldShort=migrateFrom.slice(0,24),oldPending=normal(path.join(p.componentsRoot,'pending-'+oldShort)),oldCache=normal(path.join(p.componentsRoot,'downloads-'+oldShort));
  for(const candidate of [oldPending,oldCache,p.pending,p.cache])if(!inside(p.componentsRoot,candidate))throw new Error('Migration escaped dedicated components.');
  assertReparseAttributes([oldPending,oldCache,p.pending,p.cache]);
  for(const forbidden of [path.join(p.componentsRoot,'CURRENT.json'),path.join(oldPending,'COMPONENT-READY.json'),p.pending,p.cache]){try{await fsp.lstat(forbidden);throw new Error('Migration target/active receipt already exists: '+forbidden);}catch(error){if(error.code!=='ENOENT')throw error;}}
  const cacheNames=(await fsp.readdir(oldCache)).sort(),wanted=p.artifacts.map(a=>a.name).sort();if(JSON.stringify(cacheNames)!==JSON.stringify(wanted))throw new Error('Prior dedicated cache contains unknown/missing data.');
  await fsp.rename(oldPending,p.pending);await fsp.rename(oldCache,p.cache);
  const note={previousManifestSha256:migrateFrom,currentManifestSha256:p.manifestSha256,expectedFilesIdentical:true,downloadsIdentical:true,payloadCopied:false,oldPending,newPending:p.pending,oldCache,newCache:p.cache};
  writeNew(path.join(p.proofRoot,'migration-'+p.manifestSha256.slice(0,16)+'.json'),JSON.stringify(note,null,2));
  writeNew(path.join(p.proofRoot,'PROOF-OWNERSHIP.prior-'+migrateFrom.slice(0,16)+'.json'),JSON.stringify(owned,null,2));
  const next={...owned,manifestSha256:p.manifestSha256,bundleDirectory:path.basename(p.bundle),previousManifestSha256:migrateFrom};const temporary=path.join(p.proofRoot,'PROOF-OWNERSHIP.next.json');writeNew(temporary,JSON.stringify(next,null,2));await fsp.rename(temporary,path.join(p.proofRoot,'PROOF-OWNERSHIP.json'));
  report({phase:'migrated-identical-payload',...note});
}
async function execute(p) {
  let existed=false;
  try { await fsp.lstat(p.proofRoot);existed=true; } catch (error) { if(error.code!=='ENOENT')throw error; }
  let attempt=1;
  if(existed){
    if(!resumeFlag)throw new Error('Fresh root required unless --resume is explicit; existing proof retained.');
    const owned=JSON.parse(await fsp.readFile(path.join(p.proofRoot,'PROOF-OWNERSHIP.json'),'utf8'));
    if(owned.id!==p.id)throw new Error('Resume ownership id mismatch.');
    if(owned.manifestSha256!==p.manifestSha256)await migrateOwnedPending(p,owned);
    attempt=1+(await fsp.readdir(p.proofRoot)).filter(name=>/^evidence(?:-retry-[0-9]+)?$/.test(name)).length;
    if(attempt>3)throw new Error('Bounded proof retry limit reached; preserve state for root review.');
  }else await fsp.mkdir(p.proofRoot);
  const evidenceRoot=path.join(p.proofRoot,attempt===1?'evidence':'evidence-retry-'+attempt),temporary=path.join(p.proofRoot,'tmp');
  await fsp.mkdir(evidenceRoot);await fsp.mkdir(temporary,{recursive:true});
  const started = new Date().toISOString(), base = { schemaVersion: 1, scope: 'production Node + CPython + CRT + real Python installer + CPU imports + atomic pointer, offline inputs', proofRoot: p.proofRoot, attempt, reusedPendingFromEarlierAttempt: existed, manifestSha256: p.manifestSha256, temporaryNewPhysicalLimit: PHYSICAL_LIMIT, declaredAllocationUpperBound: p.allocatedUpperBound, freeBytesBefore: p.freeBytes, minimumFreeBytes: p.minimumFreeBytes, started, network: { nodeDownloadAttempts: 0, pythonBlockedAttempts: 0 }, sourceInputsUnchanged: false, finalRuntimeRetained: true, productionManifestModified: false, originalRuntimeCopied: false, neuralFrame: 'NOT_RUN' };
  if(!existed)writeNew(path.join(p.proofRoot, 'PROOF-OWNERSHIP.json'), JSON.stringify({ manifestSha256: p.manifestSha256, bundleDirectory:path.basename(p.bundle), id: p.id, scope: 'Temporary real-cache proof; do not delete without explicit root authorization' }, null, 2));
  writeNew(path.join(evidenceRoot, 'plan.json'), JSON.stringify({ ...base, sources: p.artifacts.map(a => ({ type: a.type, name: a.name, source: a.source, size: a.size, sha256: a.sha256, dedicatedLink: a.link })), paths: { cache: p.cache, pending: p.pending, final: p.final }, logicalDownloadHardlinkBytes: sum(p.artifacts) }, null, 2));
  let installation, spawned = 0, stdoutBytes = 0, stderrBytes = 0; const controller = new AbortController();
  const sourcePin = sha(await fsp.readFile(COORDINATOR)), installerPin = p.m.installer.sha256;
  const progressFile = path.join(evidenceRoot, 'node-progress.jsonl'), stdoutFile = path.join(evidenceRoot, 'python-stdout.jsonl'), stderrFile = path.join(evidenceRoot, 'python-stderr.log'), networkFile = path.join(evidenceRoot, 'blocked-network.jsonl');
  try {
    report({ phase: 'linking-inputs', artifacts: p.artifacts.length, logicalBytes: sum(p.artifacts), newPayloadBytes: p.m.sizes.expandedBytes });
    for (const input of [...p.artifacts, ...p.assets]) await hardlink(input);
    const bundleModule = path.join(evidenceRoot, 'component-installation.mjs');
    await build({ entryPoints: [COORDINATOR], outfile: bundleModule, bundle: true, platform: 'node', format: 'esm', packages: 'external' });
    const { createComponentInstallation } = await import(pathToFileURL(bundleModule).href);
    installation = createComponentInstallation({ componentsRoot: p.componentsRoot, manifestPath: path.join(p.bundle, path.basename(MANIFEST)), installerPath: path.join(p.bundle, 'installer.py'), bundledRoot: p.bundle, timeoutMs: 20 * 60 * 1000,
      openDownload: async artifact => { base.network.nodeDownloadAttempts++; throw new Error('Network forbidden; missing dedicated cache: ' + artifact.name); },
      spawnWorker: (python, args, options) => {
        spawned++; if (spawned > 1 || python !== path.join(p.pending, 'python/python.exe') || !args.includes('-I') || !args.includes('-B')) throw new Error('Unexpected process boundary in real proof.');
        const audit = pythonGuard(p, networkFile);
        const env = { ...options.env, TEMP: temporary, TMP: temporary, PYTHONDONTWRITEBYTECODE: '1' };
        for (const key of Object.keys(env)) if (/^(https?|all|no)_proxy$/i.test(key)) delete env[key];
        const child = spawn(python, ['-I', '-B', '-u', '-c', audit], { ...options, env, windowsHide: true });
        child.stdout.on('data', chunk => { stdoutBytes += chunk.length; if (stdoutBytes > 4 * 1024 ** 2) controller.abort(); else fs.appendFileSync(stdoutFile, chunk); });
        child.stderr.on('data', chunk => { stderrBytes += chunk.length; if (stderrBytes > 8 * 1024 ** 2) controller.abort(); else fs.appendFileSync(stderrFile, chunk); });
        return child;
      }
    });
    const initial = await installation.plan(); if (initial.ready || initial.reusedDeveloperRuntime) throw new Error('Proof unexpectedly reused an existing/developer runtime.');
    let lastPhase = '', lastMessage = 0;
    const paths = await installation.install({ signal: controller.signal, onProgress: progress => {
      fs.appendFileSync(progressFile, JSON.stringify(progress) + '\n');
      const now = Date.now(); if (progress.phase !== lastPhase || now - lastMessage >= 15000) { report({ phase: progress.phase, message: progress.message, completedBytes: progress.completedBytes, totalBytes: progress.totalBytes }); lastPhase = progress.phase; lastMessage = now; }
    } });
    if (paths.root !== p.final || spawned !== 1) throw new Error('Fresh installation did not publish the expected real runtime.');
    const status = await installation.installedReady(); if (!status.ready || status.origin !== 'installed' || status.paths?.root !== p.final) throw new Error('Production installedReady failed.');
    const beforeReuse = spawned, reuseStarted = Date.now(), reused = await installation.install(); if (reused.root !== p.final || spawned !== beforeReuse) throw new Error('Installed component reuse spawned or copied another runtime.');
    const reuseMilliseconds = Date.now() - reuseStarted;
    const pointer = JSON.parse(await fsp.readFile(path.join(p.componentsRoot, 'CURRENT.json'), 'utf8')), readyRaw = await fsp.readFile(path.join(p.final, 'COMPONENT-READY.json')), ready = JSON.parse(readyRaw), fullRaw = await fsp.readFile(path.join(p.final, 'RUNTIME.json'));
    if (pointer.manifestSha256 !== p.manifestSha256 || pointer.directory !== path.basename(p.final) || ready.verification?.cpuModulesImported !== true || ready.verification?.torchCudaBuild !== null || ready.verification?.cpuNeuralFrame !== 'NOT_RUN' || ready.runtimeReceiptSha256 !== sha(fullRaw)) throw new Error('Final installed receipts disagree.');
    base.network.pythonBlockedAttempts = fs.existsSync(networkFile) ? (await fsp.readFile(networkFile, 'utf8')).trim().split('\n').filter(Boolean).length : 0;
    if (base.network.nodeDownloadAttempts || base.network.pythonBlockedAttempts) throw new Error('Network was attempted during offline proof.');
    report({ phase: 'checking-original-sources', artifacts: p.artifacts.length });
    for (const input of [...p.artifacts, ...p.assets]) await checked(input.source, input);
    if (sha(await fsp.readFile(COORDINATOR)) !== sourcePin || sha(await fsp.readFile(path.join(p.bundle, 'installer.py'))) !== installerPin || sha(await fsp.readFile(MANIFEST)) !== p.manifestSha256) throw new Error('Production sources changed during proof.');
    base.sourceInputsUnchanged = true;
    const actual = await inventory(p), cacheLeft = await fsp.readdir(p.cache);
    const result = { ...base, status: 'PASS', finished: new Date().toISOString(), spawned, stdoutBytes, stderrBytes, reuseMilliseconds, runtimePaths: paths, verification: ready.verification, pointer, actualDisk: actual, sourceFiles: { coordinatorSha256: sourcePin, installerSha256: installerPin }, dedicatedCacheFilesRemaining: cacheLeft, linksRemovedOnlyFromDedicatedCache: cacheLeft.length === 0, cleanup: 'Final runtime intentionally retained for root CPU motion proof; no recursive cleanup was executed by harness.' };
    writeNew(path.join(evidenceRoot, 'evidence.json'), JSON.stringify(result, null, 2) + '\n'); report({ status: result.status, evidence: path.join(evidenceRoot, 'evidence.json'), runtimeRoot: p.final, actualDisk: actual, spawned, network: result.network });
  } catch (error) {
    controller.abort(); await installation?.cancel().catch(() => {});
    base.network.pythonBlockedAttempts = fs.existsSync(networkFile) ? (await fsp.readFile(networkFile, 'utf8')).trim().split('\n').filter(Boolean).length : 0;
    const result = { ...base, status: 'FAIL', finished: new Date().toISOString(), spawned, stdoutBytes, stderrBytes, error: { name: error.name, message: error.message, code: error.code, details: error.details }, stateRetained: true };
    writeNew(path.join(evidenceRoot, 'evidence.json'), JSON.stringify(result, null, 2) + '\n'); report({ status: 'FAIL', evidence: path.join(evidenceRoot, 'evidence.json'), error: {name:error.name,message:error.message,code:error.code,stderrLog:stderrFile} }); process.exitCode = 1;
  }
}
const args = process.argv.slice(2); let executeFlag = false, resumeFlag=false, migrateFrom, id;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--execute') executeFlag = true;
  else if (args[i] === '--plan') executeFlag = false;
  else if (args[i] === '--resume') resumeFlag=true;
  else if(args[i]==='--migrate-from'&&args[i+1])migrateFrom=args[++i];
  else if (args[i] === '--id' && args[i + 1]) id = args[++i];
  else throw new Error('Usage: node tools/runtime-bootstrap/real-cache-proof.mjs [--plan | --execute] --id <8 lowercase hex>');
}
if (executeFlag && !id) throw new Error('--execute requires an explicitly approved --id.');
if(migrateFrom&&!/^[a-f0-9]{64}$/.test(migrateFrom))throw new Error('Invalid prior manifest SHA.');
id ??= crypto.randomBytes(4).toString('hex'); if (!/^[a-f0-9]{8}$/.test(id)) throw new Error('Proof id must be exactly 8 lowercase hex digits.');
try {
  const p = await plan(id);
  report({ phase: 'plan', proofRoot: p.proofRoot, componentsRoot: p.componentsRoot, cache: p.cache, pending: p.pending, final: p.final, manifestSha256: p.manifestSha256, artifacts: p.artifacts.length, hardlinkedDownloadLogicalBytes: sum(p.artifacts), newPayloadBytes: p.m.sizes.expandedBytes, newAllocationUpperBoundBytes: p.allocatedUpperBound, limitBytes: PHYSICAL_LIMIT, freeBytes: p.freeBytes, minimumFreeBytes: p.minimumFreeBytes, execute: executeFlag });
  if (executeFlag) await execute(p);
} catch (error) { report({ status: 'FAIL', stage: 'preflight', message: error.message }); process.exitCode = 1; }
