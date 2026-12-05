/** Real offline package -> production installer -> production native worker.
 * Never product main/preload, a camera, global shortcut, user runtime or network.
 * Root runs this only after the producer ZIP and final app build are frozen.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawn} from 'node:child_process';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {unzipSync} from 'fflate';
const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..'),CACHE=path.join(ROOT,'.cache');
const CATALOG=path.join(ROOT,'tools/light-motion/component-manifest-win32-x64.json');
const SOURCE=path.join(ROOT,'artifacts/local/native-motion-proof/d5ee-landmarks-20261205T124036Z');
const SOURCE_SHA='d5ee54e669cc066cccce3dbbfcefc041e4449fe859c8b05bf1cfb45888c14392',MODEL_SHA='1e50a628c13e041b0f3a849a0f60ea005500ef5986171c09daf7f7e754d87e33';
const BANK=['motion.json','source.png','neutral.png','idle.png','nod.png','look-left.png','look-right.png','speaking.png'];
const JOB_OUTPUT=[...BANK,'source-anchor-1280.png','neural-neutral-1280.png','neutral-raw512.png','eye-mask.png','mouth-mask.png','controls.json','motion.zip','evidence.json'];
const MAX_COMPONENTS=800_000_000,MAX_NEW=1_000_000_000,MAX_JOB=220_000_000,MAX_BANK=96*1024*1024;
const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
const json=bytes=>JSON.parse(Buffer.from(bytes).toString('utf8').replace(/^\uFEFF/,''));
const inside=(root,file)=>{const r=path.relative(root,file);return !!r&&r!=='..'&&!r.startsWith('..'+path.sep)&&!path.isAbsolute(r);};
const same=(a,b)=>a.dev===b.dev&&a.ino===b.ino&&a.size===b.size&&a.mtimeNs===b.mtimeNs&&a.ctimeNs===b.ctimeNs&&a.nlink===b.nlink;
async function noLinks(file){let p=path.resolve(file);for(;;){const s=await fs.lstat(p);assert(!s.isSymbolicLink(),'Proof refuses reparse/link paths');const parent=path.dirname(p);if(parent===p)break;p=parent;}}
async function hashFile(file,max=MAX_NEW){await noLinks(file);const info=await fs.lstat(file,{bigint:true});assert(info.isFile()&&info.size<=BigInt(max),'Bounded regular file required');const h=crypto.createHash('sha256');for await(const chunk of createReadStream(file))h.update(chunk);assert(same(info,await fs.lstat(file,{bigint:true})),'File changed during SHA verification');return {sha256:h.digest('hex'),bytes:Number(info.size),info};}
function safeRelative(name){assert(typeof name==='string'&&name&&!name.includes(String.fromCharCode(92))&&!/[\x00-\x1f<>:"|?*]/.test(name),'Unsafe proof relative path');assert(name.split('/').every(p=>p&&p!=='.'&&p!=='..'&&!/[. ]$/.test(p)),'Unsafe proof path segment');return name;}
async function smallJson(file,max=4*1024*1024){const h=await hashFile(file,max),bytes=await fs.readFile(file);assert.equal(sha(bytes),h.sha256);return {value:json(bytes),...h};}
export function assertGuardPath(cacheRoot,guard){assert(path.isAbsolute(cacheRoot)&&path.isAbsolute(guard));assert.equal(path.dirname(guard),cacheRoot);assert(/^light-install-proof-[a-f0-9]{32}$/.test(path.basename(guard)),'Only the unique proof guard is allowed');}
export async function inventoryGuard(cacheRoot,guard,expected,maxBytes=MAX_NEW){
 assertGuardPath(cacheRoot,guard);await noLinks(guard);assert.equal(await fs.realpath(guard),guard);const allowed=new Set([...expected].map(safeRelative)),dirs=new Set(['']);for(const file of allowed){const parts=file.split('/');for(let i=1;i<parts.length;i++)dirs.add(parts.slice(0,i).join('/'));}
 const files=[],directories=[],pending=[guard],seen=new Set();let total=0,entries=0;
 while(pending.length){const dir=pending.pop();const ds=await fs.lstat(dir,{bigint:true});assert(ds.isDirectory()&&!ds.isSymbolicLink(),'Normal guard directory required');directories.push({path:dir,info:ds});
  for(const name of await fs.readdir(dir)){const file=path.join(dir,name),relative=path.relative(guard,file).split(path.sep).join('/');assert(inside(guard,file)&&++entries<=25000,'Guard scope/count bound');const lower=relative.toLowerCase();assert(!seen.has(lower),'Duplicate guard path');seen.add(lower);const s=await fs.lstat(file,{bigint:true});assert(!s.isSymbolicLink(),'Guard contains a reparse path');
   if(s.isDirectory()){assert(dirs.has(relative),'Unknown guard directory retained: '+relative);pending.push(file);}
   else{assert(s.isFile()&&s.nlink===1n,'Guard file is special or externally shared');assert(allowed.has(relative),'Unknown guard file retained: '+relative);const h=await hashFile(file,maxBytes);total+=h.bytes;assert(total<=maxBytes,'Guard byte bound exceeded');files.push({path:file,relative,...h});}
  }
 }
 assert.equal(files.length,allowed.size,'Guard is missing an expected file');return {files,directories,bytes:total,entries};
}
export async function cleanupGuard(cacheRoot,guard,owner,expected,nativeMetadata){
 assertGuardPath(cacheRoot,guard);const receipt=await smallJson(path.join(guard,'OWNER.json'),16384);assert.deepEqual(receipt.value,owner,'Exact proof owner mismatch');const before=await inventoryGuard(cacheRoot,guard,expected);
 if(nativeMetadata){const result=await nativeMetadata(path.parse(guard).root,[...before.files.map(x=>x.path),...before.directories.map(x=>x.path)]);assert([2,3,6].includes(result.driveType)&&result.reparsePath===null,'Native metadata rejected the guard');}
 const after=await inventoryGuard(cacheRoot,guard,expected);assert.equal(after.bytes,before.bytes);const latest=new Map(after.files.map(x=>[x.relative,x]));for(const file of before.files){const now=latest.get(file.relative);assert(now&&now.sha256===file.sha256&&same(now.info,file.info),'Guard changed before cleanup');}
 // Delete known leaves only; no recursive removal against a computed path.
 for(const file of before.files){await noLinks(file.path);const now=await hashFile(file.path);assert(same(now.info,file.info)&&now.sha256===file.sha256,'Guard changed during cleanup');await fs.unlink(file.path);}
 for(const dir of before.directories.sort((a,b)=>b.path.length-a.path.length)){await noLinks(dir.path);const now=await fs.lstat(dir.path,{bigint:true});assert(now.isDirectory()&&now.dev===dir.info.dev&&now.ino===dir.info.ino,'Guard directory identity changed');await fs.rmdir(dir.path);}
 return {status:'PASS',removed:true,removedBytes:before.bytes,files:before.files.length,directories:before.directories.length,guard,scope:'Exact owner + expected files + two SHA inventories + no links + no live owned Python child'};
}
async function subprocess(executable,args,{maxBytes=128*1024*1024,timeoutMs=120000,cwd=ROOT}={}){
 const env={...process.env,PYTHONNOUSERSITE:'1',PYTHONDONTWRITEBYTECODE:'1',PYTHONUTF8:'1'};for(const key of ['PYTHONPATH','PYTHONHOME','PYTHONSTARTUP','PYTHONINSPECT','PYTHONBREAKPOINT'])delete env[key];
 const child=spawn(executable,args,{cwd,windowsHide:true,shell:false,env,stdio:['ignore','pipe','pipe']}),chunks=[];let length=0,stderr='',failure;
 const timer=setTimeout(()=>{failure=Error('Owned validation process timed out');child.kill();},timeoutMs);
 child.stdout.on('data',chunk=>{length+=chunk.length;if(length>maxBytes){failure=Error('Owned validation output bound');child.kill();}else chunks.push(chunk);});child.stderr.on('data',chunk=>{stderr=(stderr+chunk.toString('utf8')).slice(-8192);});
 const code=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',resolve);}).finally(()=>clearTimeout(timer));if(failure)throw failure;assert.equal(code,0,'Owned validation failed: '+stderr);return {bytes:Buffer.concat(chunks),pid:child.pid,closed:true};
}
async function decodeBank(python,folder){
 const code=String.raw`import sys,json,struct,hashlib
from pathlib import Path
from PIL import Image
root=Path(sys.argv[1]);rows=[];buffers=[];total=0
for name in ('source.png','neutral.png','idle.png','nod.png','look-left.png','look-right.png','speaking.png'):
 p=root/name;raw=p.read_bytes();assert len(raw)<=32*1024*1024
 with Image.open(p) as im:
  assert im.format=='PNG' and max(im.size)<=16384 and im.width*im.height<=16*1024*1024
  rgba=im.convert('RGBA').tobytes();total+=len(rgba);assert total<=96*1024*1024
  rows.append({'name':name,'sha256':hashlib.sha256(raw).hexdigest(),'width':im.width,'height':im.height,'bytes':len(rgba)});buffers.append(rgba)
header=json.dumps(rows).encode('utf8');sys.stdout.buffer.write(struct.pack('<I',len(header))+header)
for raw in buffers:sys.stdout.buffer.write(raw)
`;
 const result=await subprocess(python,['-I','-B','-u','-X','utf8','-c',code,folder],{maxBytes:100*1024*1024});const b=result.bytes,n=b.readUInt32LE(0);assert(n<65536);const rows=json(b.subarray(4,4+n)),decoded=new Map();let at=4+n;
 for(const row of rows){assert(BANK.includes(row.name)&&/^[a-f0-9]{64}$/.test(row.sha256));assert.equal(row.bytes,row.width*row.height*4);assert(at+row.bytes<=b.length);decoded.set(row.sha256,{width:row.width,height:row.height,rgba:new Uint8Array(b.buffer,b.byteOffset+at,row.bytes)});at+=row.bytes;}assert.equal(at,b.length);assert.equal(decoded.size,7);return {decoded,childPid:result.pid,decodedBytes:rows.reduce((s,r)=>s+r.bytes,0)};
}
function expectedSet(catalog,paths,guard,job){
 const rel=file=>path.relative(guard,file).split(path.sep).join('/'),files=new Set(['OWNER.json']);assert(inside(path.join(guard,'components'),paths.root));for(const row of catalog.files)files.add(rel(path.join(paths.root,...safeRelative(row.path).split('/'))));for(const name of ['RUNTIME.json','COMPONENT-READY.json'])files.add(rel(path.join(paths.root,name)));files.add('components/CURRENT-LIGHT.json');
 assert.equal(path.dirname(job),path.join(guard,'jobs'));assert(/^motion-job-[A-Za-z0-9]+$/.test(path.basename(job)));for(const name of ['source.png','landmarks.json'])files.add(rel(path.join(job,'input',name)));for(const name of JOB_OUTPUT)files.add(rel(path.join(job,'output',name)));return files;
}
async function gone(pid){if(!Number.isSafeInteger(pid)||pid<=0)return false;try{process.kill(pid,0);return false;}catch(error){return error.code==='ESRCH';}}
async function run(){
 const options={};for(let i=2;i<process.argv.length;i+=2){assert(['--archive','--resume-guard'].includes(process.argv[i])&&process.argv[i+1],'Use --archive <exact cache ZIP> [--resume-guard <owned guard>]');assert(!options[process.argv[i]],'Duplicate option');options[process.argv[i]]=process.argv[i+1];}
 assert.equal(process.platform,'win32');assert.equal(process.arch,'x64');const archive=path.resolve(options['--archive']??'');assert(options['--archive']&&path.isAbsolute(options['--archive']));assert.equal(path.dirname(archive),path.join(CACHE,'light-component-package'));assert(/^Belka-Light-[A-Za-z0-9.-]+\.zip$/.test(path.basename(archive)));await noLinks(archive);const catalogInfo=await smallJson(CATALOG),catalog=catalogInfo.value;
 assert.equal(catalog.kind,'belka-light-component-package');assert.equal(catalog.target,'win32-x64');assert.equal(catalog.modelManifestSha256,MODEL_SHA);assert.equal(path.basename(archive),catalog.archive.file);assert(catalog.sizes.expandedBytes+8*1024*1024<=MAX_COMPONENTS);assert(catalog.sizes.expandedBytes+8*1024*1024+MAX_JOB+MAX_BANK+8*1024*1024<MAX_NEW,'New test bytes would exceed 1GB');
 const archiveInfo=await hashFile(archive,400_000_000);assert.equal(archiveInfo.bytes,catalog.archive.bytes);assert.equal(archiveInfo.sha256,catalog.archive.sha256);
 const source=await fs.readFile(path.join(SOURCE,'source.png'));assert.equal(sha(source),SOURCE_SHA);const lm=(await smallJson(path.join(SOURCE,'landmarks.json'),512*1024)).value;assert.equal(lm.source_sha256,SOURCE_SHA);assert.equal(lm.landmarks.length,478);
 const worker=path.join(ROOT,'dist/native-motion/native_worker.py');await noLinks(worker);const workerInfo=await hashFile(worker,128*1024),buildInfo=await smallJson(path.join(ROOT,'dist/build-info.json'));assert.equal(buildInfo.value.buildHash,buildInfo.value.sourceFingerprint.slice(0,12));
 const parent=path.join(ROOT,'artifacts/local/light-real-package-proof');await fs.mkdir(parent,{recursive:true});const out=path.join(parent,new Date().toISOString().replace(/[:.]/g,'-')+'-'+crypto.randomBytes(4).toString('hex'));await fs.mkdir(out);await noLinks(out);
 const nonce=crypto.randomBytes(16).toString('hex'),guard=options['--resume-guard']?path.resolve(options['--resume-guard']):path.join(CACHE,'light-install-proof-'+nonce);assertGuardPath(CACHE,guard);
 let owner,guardCreated=false,service,preparation,paths,job,expected;const evidence={schemaVersion:1,status:'running',out,guard,archive:{path:archive,bytes:archiveInfo.bytes,sha256:archiveInfo.sha256,readOnly:true,copied:false},catalog:{path:CATALOG,sha256:catalogInfo.sha256},build:{...buildInfo.value,buildInfoSha256:buildInfo.sha256,workerSha256:workerInfo.sha256},sourceSha256:SOURCE_SHA,checks:[],boundaries:{productMain:false,productPreload:false,foreground:false,globalShortcuts:false,camera:false,microphone:false,Webex:false,network:false,userRuntimeReadOrChanged:false,TorchInference:false,firstInferenceIsNaturalnessAcceptance:false},newTempBudgetBytes:MAX_NEW};
 const check=(name,passed,details)=>{evidence.checks.push({name,passed:!!passed,...(details?{details}:{})});assert(passed,name);};const progress=[];let progressBytes=0;const onProgress=(kind,value)=>{const row={kind,at:new Date().toISOString(),...value},bytes=Buffer.byteLength(JSON.stringify(row));assert(progressBytes+bytes<=512*1024,'Progress receipt cap');progressBytes+=bytes;progress.push(row);};
 try{
  if(options['--resume-guard']){await noLinks(guard);owner=(await smallJson(path.join(guard,'OWNER.json'),16384)).value;assert.equal(owner.kind,'belka-light-real-package-proof');assert.equal(owner.guard,guard);assert.equal(owner.catalogSha256,catalogInfo.sha256);assert.equal(owner.archiveSha256,archiveInfo.sha256);assert.equal(owner.sourceSha256,SOURCE_SHA);assert.equal(owner.schemaVersion,1);assert(/^[a-f0-9]{32}$/.test(owner.nonce));assert.equal(path.basename(guard),'light-install-proof-'+owner.nonce);}
  else{await fs.mkdir(guard);guardCreated=true;owner={schemaVersion:1,kind:'belka-light-real-package-proof',nonce,guard,catalogSha256:catalogInfo.sha256,archiveSha256:archiveInfo.sha256,sourceSha256:SOURCE_SHA};await fs.writeFile(path.join(guard,'OWNER.json'),JSON.stringify(owner)+'\n',{flag:'wx'});}
  const adapterPath=path.join(out,'production-adapter.mjs');await build({stdin:{contents:"export{createLightComponentInstallation}from'./apps/desktop/light-component-installation.ts';export{createMotionPreparation}from'./apps/desktop/motion-preparation.ts';export{importMotionBundle}from'./packages/avatar-core/src/motion-bundle.ts';export{inspectWindowsStorageLocation}from'./apps/desktop/portable-storage.ts';",resolveDir:ROOT,sourcefile:'real-light-proof-adapter.ts'},outfile:adapterPath,bundle:true,platform:'node',format:'esm',packages:'external',logLevel:'silent'});const api=await import(pathToFileURL(adapterPath));evidence.adapter={sha256:(await hashFile(adapterPath)).sha256,productionModules:['light-component-installation.ts','motion-preparation.ts','motion-bundle.ts','portable-storage.ts']};
  service=api.createLightComponentInstallation({componentsRoot:path.join(guard,'components'),catalogPath:CATALOG,archivePath:archive});const plan=await service.plan();check('Production plan matches the real package',plan.downloadBytes===archiveInfo.bytes&&plan.expandedBytes===catalog.sizes.expandedBytes,plan);
  const installStart=performance.now();paths=await service.install({onProgress:p=>onProgress('installation',p)});evidence.installSeconds=(performance.now()-installStart)/1000;check('Runtime is only inside this owned guard',inside(path.join(guard,'components'),paths.root));
  const installed=await service.installedReady();check('Production ready returns this owned runtime',installed.ready&&installed.paths?.root===paths.root);const ready=await smallJson(path.join(paths.root,'COMPONENT-READY.json')),full=await smallJson(path.join(paths.root,'RUNTIME.json'));check('Install records file verification, not a claimed inference',ready.value.capability.firstInference==='NOT_RUN'&&ready.value.capability.torchRequired===false&&ready.value.runtimeReceiptSha256===full.sha256);evidence.installedReady={receipt:ready.value,fullReceiptSha256:full.sha256};
  const again=await service.install();check('Second production install reuses the same verified runtime',again.root===paths.root);
  const workRoot=path.join(guard,'jobs');await fs.mkdir(workRoot,{recursive:true});assert.equal((await fs.readdir(workRoot)).length,0,'An earlier owned job is retained; refuse duplicate inference until it is reviewed');preparation=api.createMotionPreparation({pythonPath:paths.pythonPath,scriptPath:worker,coreRoot:path.dirname(paths.scriptPath),nativeCamera:true,engine:'onnx',device:'directml',sourceRoot:paths.sourceRoot,sourceReceipt:paths.sourceReceipt,modelsRoot:paths.modelsRoot,modelsReceipt:paths.modelsReceipt,workRoot,keepJobFiles:true,timeoutMs:10*60*1000});check('Production preparation sees all required light inputs',(await preparation.available()).available);
  const inferStart=performance.now(),result=await preparation.prepare({png:new Uint8Array(source),landmarks:lm.landmarks,sourceId:'photo-'+SOURCE_SHA.slice(0,16),sourceSha256:SOURCE_SHA,onProgress:p=>onProgress('motion',p)});evidence.inferenceSeconds=(performance.now()-inferStart)/1000;assert.equal(result.length,1);assert.equal(result[0].name,'motion.zip');const pack=Buffer.from(result[0].bytes);evidence.motionZip={bytes:pack.length,sha256:sha(pack),retained:false};assert(pack.length<32*1024*1024);
  const members=unzipSync(pack,{filter:f=>BANK.includes(f.name)&&f.originalSize<=32*1024*1024});assert.deepEqual(Object.keys(members).sort(),[...BANK].sort());assert(Object.values(members).reduce((n,b)=>n+b.length,0)<=MAX_BANK);const bank=path.join(out,'bank');await fs.mkdir(bank);for(const name of BANK)await fs.writeFile(path.join(bank,name),members[name],{flag:'wx'});
  const manifest=json(members['motion.json']);check('v5 bank binds exact source and light model set',manifest.preparation.recipe_version==='lp-native-camera-v5'&&manifest.preparation.model_manifest_sha256===MODEL_SHA&&manifest.source.source_sha256===SOURCE_SHA&&sha(members['source.png'])===SOURCE_SHA&&manifest.composition.mode==='native-patches-v1');
  const jobNames=await fs.readdir(workRoot);assert.equal(jobNames.length,1,'One owned worker job only');job=path.join(workRoot,jobNames[0]);const workerEvidence=(await smallJson(path.join(job,'output/evidence.json'))).value;await fs.writeFile(path.join(out,'worker-evidence.json'),JSON.stringify(workerEvidence,null,2)+'\n',{flag:'wx'});
  const env=workerEvidence.preparation?.environment,audit=workerEvidence.preparation?.moduleAudit;check('Actual worker completed all99 neural calls without Torch',workerEvidence.status==='generated-awaiting-visual-review'&&workerEvidence.sourceSha256===SOURCE_SHA&&workerEvidence.preparation.modelRenderCalls===99&&env.engine==='onnxruntime'&&env.torchImported===false&&audit.TorchImported===false&&audit.forbiddenImported.length===0,{actualDevice:env.actualDevice,deviceId:env.deviceId,modelRenderCalls:workerEvidence.preparation.modelRenderCalls});check('Actual provider is explicit, including CPU fallback reason',env.actualDevice==='directml'||env.actualDevice==='cpu'&&typeof env.fallbackReason==='string'&&env.fallbackReason.length>0);
  const decoded=await decodeBank(paths.pythonPath,bank);const imported=api.importMotionBundle(BANK.map(name=>({name,bytes:members[name]})),{decodePng:bytes=>{const item=decoded.decoded.get(sha(bytes));assert(item,'Bound decoder PNG required');return item;}});check('Production parser validates actual PNG pixels/endpoints/padding',imported.stats.decodedBytes<=96*1024*1024&&imported.manifest.clips.length===5,imported.stats);evidence.strictImport=imported.stats;
  check('Owned model and PNG validation processes have exited',await gone(workerEvidence.pid)&&await gone(decoded.childPid));const pointer=json(await fs.readFile(path.join(guard,'components/CURRENT-LIGHT.json')));check('Published pointer matches the production catalog',pointer.catalogSha256===catalogInfo.sha256&&pointer.directory===path.basename(paths.root));
  expected=expectedSet(catalog,paths,guard,job);const inventory=await inventoryGuard(CACHE,guard,expected);const componentsBytes=inventory.files.filter(x=>x.relative.startsWith('components/')).reduce((n,x)=>n+x.bytes,0);const artifactBytes=(await fs.readdir(bank)).length?Object.values(members).reduce((n,b)=>n+b.length,0)+8*1024*1024:8*1024*1024;check('New temporary component/job/artifact bytes stay bounded',componentsBytes<=MAX_COMPONENTS&&inventory.bytes+artifactBytes<=MAX_NEW,{componentsBytes,guardBytes:inventory.bytes,artifactReserveBytes:artifactBytes,sourceArchiveCopied:false});
  evidence.cleanup=await cleanupGuard(CACHE,guard,owner,expected,api.inspectWindowsStorageLocation);await fs.writeFile(path.join(out,'cleanup.json'),JSON.stringify(evidence.cleanup,null,2)+'\n',{flag:'wx'});evidence.firstInference='PASS';evidence.status='PASS';
 }catch(error){evidence.status='FAIL';evidence.error=String(error.stack??error);evidence.details=error.details??undefined;evidence.guardRetained=guardCreated||Boolean(options['--resume-guard']);console.error(evidence.error);}
 finally{await preparation?.cancel().catch(()=>{});await service?.cancel().catch(()=>{});await fs.writeFile(path.join(out,'progress.jsonl'),progress.map(p=>JSON.stringify(p)).join('\n')+'\n',{flag:'wx'});evidence.finishedUtc=new Date().toISOString();await fs.writeFile(path.join(out,'evidence.json'),JSON.stringify(evidence,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify({status:evidence.status,evidence:path.join(out,'evidence.json'),guardRetained:evidence.guardRetained??false,cleanup:evidence.cleanup}));}
 if(evidence.status!=='PASS')process.exitCode=1;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))await run();
