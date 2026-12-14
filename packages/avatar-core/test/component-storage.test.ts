import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,readdir,lstat,realpath,rm,symlink,rename,link,unlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname,resolve,basename} from 'node:path';
import {createHash} from 'node:crypto';
import {createComponentStorage,ComponentStorageError,type ComponentStorageMode} from '../../../apps/desktop/component-storage.js';
const sha=(v:string|Uint8Array)=>createHash('sha256').update(v).digest('hex');
const verification=(mode:ComponentStorageMode)=>mode==='cpu'?{cpuModulesImported:true,torchCudaBuild:null}:{cpuModulesImported:true,torchCudaBuild:'11.8',actualDevice:'cuda',cudaAvailable:true,cudaTensorProbe:'PASS'};
async function fixture(shared=false){
 const root=await mkdtemp(join(tmpdir(),'belka-component-storage-test-')),components=join(root,'components'),bootstrap=join(root,'bundle');await mkdir(components);await mkdir(bootstrap);
 await writeFile(join(root,'FIXTURE-GUARD'),'managed-component-release-test-v1');await mkdir(join(root,'prepared-avatar'));await writeFile(join(root,'prepared-avatar','private-source.png'),'private photo: must remain');
 const entries=new Map<ComponentStorageMode,{folder:string;manifest:any;manifestSha:string;pointer:string;payload:Map<string,Buffer>;ready:any;full:any}>();
 for(const mode of ['cpu','cuda'] as const){
  const payload=new Map([['python/python.exe',Buffer.from('fake-python-'+mode)],['models/a.pth',Buffer.from('shared-model-content')],['source/src/live_portrait_wrapper.py',Buffer.from('source-'+mode)]]);
  const expectedFiles=[...payload].map(([path,data])=>({path,size:data.length,sha256:sha(data)}));
  const manifest={schemaVersion:1,runtimeId:'fixture-'+mode+'-v1',target:'win32-x64',expectedFiles,sizes:{expandedBytes:expectedFiles.reduce((n,r)=>n+r.size,0)},...(mode==='cuda'?{modeExpected:{device:'cuda',torchCudaBuild:'11.8'}}:{})};
  const raw=JSON.stringify(manifest),manifestSha=sha(raw),folder=join(components,'runtime-'+manifestSha.slice(0,24));await mkdir(folder);
  await writeFile(join(bootstrap,mode==='cpu'?'runtime-manifest-win32-x64.json':'runtime-manifest-win32-x64-cuda.json'),raw);
  for(const [relative,data]of payload){const path=join(folder,...relative.split('/'));await mkdir(dirname(path),{recursive:true});if(shared&&mode==='cuda'&&relative==='models/a.pth')await link(join(entries.get('cpu')!.folder,'models/a.pth'),path);else await writeFile(path,data);}
  const full={schemaVersion:1,schemaKind:'belka-runtime-install-v1',status:'ready',runtimeId:manifest.runtimeId,manifestSha256:manifestSha,verification:verification(mode),files:expectedFiles},fullRaw=JSON.stringify(full);
  const ready={schemaVersion:1,status:'ready',runtimeId:manifest.runtimeId,manifestSha256:manifestSha,verification:verification(mode),runtimeReceiptBytes:Buffer.byteLength(fullRaw),runtimeReceiptSha256:sha(fullRaw)};
  await writeFile(join(folder,'RUNTIME.json'),fullRaw);await writeFile(join(folder,'COMPONENT-READY.json'),JSON.stringify(ready));
  const pointer=join(components,mode==='cpu'?'CURRENT.json':'CURRENT-CUDA.json');await writeFile(pointer,JSON.stringify({schemaVersion:1,runtimeId:manifest.runtimeId,manifestSha256:manifestSha,directory:basename(folder)}));
  entries.set(mode,{folder,manifest,manifestSha,pointer,payload,ready,full});
 }
 const config={componentsRoot:components,bootstrapRoot:bootstrap,platform:'win32' as const,arch:'x64',inspectWindowsLocation:()=>({driveType:3,reparsePath:null})};
 const verifyPayload=async(mode:ComponentStorageMode)=>{const e=entries.get(mode)!;for(const [name,data]of e.payload)assert.deepEqual(await readFile(join(e.folder,...name.split('/'))),data);};
 const verifyPhotos=async()=>assert.equal(await readFile(join(root,'prepared-avatar/private-source.png'),'utf8'),'private photo: must remain');
 const noLocks=async()=>assert.ok(!(await readdir(components)).some(n=>n.startsWith('.install-')));
 const cleanup=async()=>{assert.equal(await realpath(root),resolve(root));assert.equal(dirname(root),await realpath(tmpdir()));assert.match(basename(root),/^belka-component-storage-test-/);assert.equal(await readFile(join(root,'FIXTURE-GUARD'),'utf8'),'managed-component-release-test-v1');await rm(root,{recursive:true,force:true,maxRetries:3,retryDelay:100});};
 return {root,components,bootstrap,entries,config,verifyPayload,verifyPhotos,noLocks,cleanup};
}
const rejectCode=(code:string)=>(e:unknown)=>e instanceof ComponentStorageError&&e.code===code;

test('only selected managed GPU is removed; CPU, photos, downloads and unknown runtimes remain',async t=>{
 const f=await fixture();t.after(f.cleanup);await mkdir(join(f.components,'downloads-old'));await writeFile(join(f.components,'downloads-old','model.partial'),'keep-download');await mkdir(join(f.components,'runtime-unknown'));await writeFile(join(f.components,'runtime-unknown','note.txt'),'keep-unknown');
 const service=createComponentStorage(f.config),before=await service.inspect();assert.equal(before.supported,true);assert.ok(before.items.every(i=>i.removable));const gpu=before.items.find(i=>i.mode==='cuda')!;
 const progress:any[]=[];const result=await service.remove(['cuda'],p=>progress.push(p));assert.equal(result.removedBytes,gpu.bytes);await assert.rejects(lstat(f.entries.get('cuda')!.folder));await assert.rejects(lstat(f.entries.get('cuda')!.pointer));await f.verifyPayload('cpu');await f.verifyPhotos();await f.noLocks();
 assert.equal(await readFile(join(f.components,'downloads-old/model.partial'),'utf8'),'keep-download');assert.equal(await readFile(join(f.components,'runtime-unknown/note.txt'),'utf8'),'keep-unknown');assert.ok(progress.some(p=>p.phase==='checking'));assert.equal(progress.at(-1).completedBytes,progress.at(-1).totalBytes);assert.ok(progress.every(p=>p.completedBytes>=0&&p.completedBytes<=p.totalBytes));
});
test('hard-linked content is counted once for both modes and excluded while an outside link survives',async t=>{
 const f=await fixture(true);t.after(f.cleanup);let service=createComponentStorage(f.config),snapshot=await service.inspect();const size=f.entries.get('cpu')!.payload.get('models/a.pth')!.length;
 assert.equal(snapshot.totalBytes,snapshot.items.reduce((n,i)=>n+i.bytes,0)+size);assert.equal(snapshot.totalBytes,snapshot.logicalBytes-size);
 const outside=join(f.root,'outside-model.pth');await link(join(f.entries.get('cpu')!.folder,'models/a.pth'),outside);snapshot=await service.inspect();assert.equal(snapshot.totalBytes,snapshot.logicalBytes-2*size);
 const released=await service.remove(['cpu','cuda']);assert.equal(released.removedBytes,snapshot.totalBytes);assert.equal(await readFile(outside,'utf8'),'shared-model-content');await f.verifyPhotos();await f.noLocks();
});
test('pointer mismatch or path escape preserves both complete runtimes',async t=>{
 for(const directory of ['../../private-data','runtime-'+'0'.repeat(24)]){
  const f=await fixture();t.after(f.cleanup);const cpu=f.entries.get('cpu')!,pointer=JSON.parse(await readFile(cpu.pointer,'utf8'));pointer.directory=directory;await writeFile(cpu.pointer,JSON.stringify(pointer));
  const service=createComponentStorage(f.config);assert.equal((await service.inspect()).items.find(i=>i.mode==='cpu')!.removable,false);await assert.rejects(service.remove(['cpu']),ComponentStorageError);await f.verifyPayload('cpu');await f.verifyPayload('cuda');await f.verifyPhotos();await f.noLocks();
 }
});
test('ready/full receipt SHA and fixed expected inventory prevent forged ownership of user files',async t=>{
 for(const mode of ['changed-full','forged-extra'] as const){
  const f=await fixture();t.after(f.cleanup);const cpu=f.entries.get('cpu')!;
  if(mode==='changed-full')await writeFile(join(cpu.folder,'RUNTIME.json'),JSON.stringify(cpu.full)+' ');
  else{const file=join(cpu.folder,'private-note.txt');await writeFile(file,'private-note');cpu.full.files.push({path:'private-note.txt',size:12,sha256:sha('private-note')});const raw=JSON.stringify(cpu.full);await writeFile(join(cpu.folder,'RUNTIME.json'),raw);cpu.ready.runtimeReceiptBytes=Buffer.byteLength(raw);cpu.ready.runtimeReceiptSha256=sha(raw);await writeFile(join(cpu.folder,'COMPONENT-READY.json'),JSON.stringify(cpu.ready));}
  const service=createComponentStorage(f.config);await assert.rejects(service.remove(['cpu']),ComponentStorageError);await f.verifyPayload('cpu');if(mode==='forged-extra')assert.equal(await readFile(join(cpu.folder,'private-note.txt'),'utf8'),'private-note');await f.noLocks();
 }
});
test('an unknown file in one selected runtime blocks every deletion before any payload unlink',async t=>{
 const f=await fixture();t.after(f.cleanup);const gpu=f.entries.get('cuda')!;await writeFile(join(gpu.folder,'source','private-user-note.txt'),'keep');const service=createComponentStorage(f.config);
 assert.equal((await service.inspect()).items.find(i=>i.mode==='cuda')!.removable,false);await assert.rejects(service.remove(['cpu','cuda']),ComponentStorageError);await f.verifyPayload('cpu');await f.verifyPayload('cuda');assert.equal(await readFile(join(gpu.folder,'source/private-user-note.txt'),'utf8'),'keep');await f.verifyPhotos();await f.noLocks();
});
test('real junction and generic Windows reparse metadata both preserve external content',async t=>{
 const f=await fixture();t.after(f.cleanup);const cpu=f.entries.get('cpu')!,outside=join(f.root,'outside');await mkdir(outside);await writeFile(join(outside,'private.txt'),'keep-external');await rename(join(cpu.folder,'source'),join(f.root,'original-source'));
 await symlink(outside,join(cpu.folder,'source'),process.platform==='win32'?'junction':'dir');await assert.rejects(createComponentStorage(f.config).remove(['cpu']),ComponentStorageError);assert.equal(await readFile(join(outside,'private.txt'),'utf8'),'keep-external');assert.equal(await readFile(join(f.root,'original-source/src/live_portrait_wrapper.py'),'utf8'),'source-cpu');await f.noLocks();
 const g=await fixture();t.after(g.cleanup);const service=createComponentStorage({...g.config,inspectWindowsLocation:()=>({driveType:3,reparsePath:g.entries.get('cpu')!.folder})});assert.equal((await service.inspect()).items.find(i=>i.mode==='cpu')!.removable,false);await assert.rejects(service.remove(['cpu']),ComponentStorageError);await g.verifyPayload('cpu');await g.noLocks();
});
test('same-size corrupted payload is SHA checked for all selected runtimes before deletion',async t=>{
 const f=await fixture();t.after(f.cleanup);const gpu=f.entries.get('cuda')!,file=join(gpu.folder,'python/python.exe'),bytes=await readFile(file);bytes[0]=bytes[0]!^1;await writeFile(file,bytes);const service=createComponentStorage(f.config);
 await assert.rejects(service.remove(['cpu','cuda']),ComponentStorageError);await f.verifyPayload('cpu');assert.deepEqual(await readFile(file),bytes);await f.noLocks();
});
test('new unknown files or pointer changes in checking callbacks are caught by final pre-delete pass',async t=>{
 for(const edit of ['unknown','pointer'] as const){const f=await fixture();t.after(f.cleanup);const cpu=f.entries.get('cpu')!,service=createComponentStorage(f.config);let changed=false;
  await assert.rejects(service.remove(['cpu'],p=>{if(!changed&&p.phase==='checking'&&p.completedBytes===p.totalBytes){changed=true;if(edit==='unknown'){void 0;requireSyncWrite(join(cpu.folder,'private-new.txt'),'keep-new');}else requireSyncWrite(cpu.pointer,'{}');}}),ComponentStorageError);
  await f.verifyPayload('cpu');await f.noLocks();if(edit==='unknown')assert.equal(await readFile(join(cpu.folder,'private-new.txt'),'utf8'),'keep-new');
 }
});
import {writeFileSync as requireSyncWrite} from 'node:fs';
test('existing install lock and concurrent release are rejected without stealing ownership',async t=>{
 const f=await fixture();t.after(f.cleanup);const cpu=f.entries.get('cpu')!,lock=join(f.components,'.install-'+cpu.manifestSha.slice(0,24)+'.lock');await writeFile(lock,'external-owner');const service=createComponentStorage(f.config);await assert.rejects(service.remove(['cuda']),rejectCode('busy'));assert.equal(await readFile(lock,'utf8'),'external-owner');await f.verifyPayload('cpu');await f.verifyPayload('cuda');
 const g=await fixture();t.after(g.cleanup);const s=createComponentStorage(g.config);let second:Promise<unknown>|undefined;await s.remove(['cpu'],()=>{second??=assert.rejects(s.remove(['cuda']),rejectCode('busy'));});await second;await g.verifyPayload('cuda');await g.noLocks();
});
test('Mac/unsupported and incomplete installs are preserved without filesystem mutation or fallback discovery',async t=>{
 const f=await fixture();t.after(f.cleanup);let metadata=0;const mac=createComponentStorage({...f.config,platform:'darwin',arch:'arm64',inspectWindowsLocation:()=>{metadata++;throw Error('Must not query');}});assert.deepEqual(await mac.inspect(),{supported:false,totalBytes:0,logicalBytes:0,items:[]});await assert.rejects(mac.remove(['cpu']),rejectCode('unsupported'));assert.equal(metadata,0);await f.verifyPayload('cpu');await f.verifyPayload('cuda');
 const cpu=f.entries.get('cpu')!;cpu.ready.status='installing';await writeFile(join(cpu.folder,'COMPONENT-READY.json'),JSON.stringify(cpu.ready));const s=createComponentStorage(f.config);assert.equal((await s.inspect()).items.find(i=>i.mode==='cpu')!.removable,false);await assert.rejects(s.remove(['cpu']),ComponentStorageError);await f.verifyPayload('cpu');await f.noLocks();
 for(const modes of [[],['cpu','cpu'],['other']] as const)await assert.rejects(s.remove(modes as any),ComponentStorageError);
});


test('interrupted unlink is journaled and a new service safely resumes payload, receipt and pointer cleanup',async t=>{
 for(const failure of ['second-file','RUNTIME.json','CURRENT.json'] as const){
  const f=await fixture();t.after(f.cleanup);const cpu=f.entries.get('cpu')!;let count=0,failed=false;
  const s=createComponentStorage({...f.config,unlinkFile:async file=>{count++;if(!failed&&(failure==='second-file'?count===2:basename(file)===failure)){failed=true;throw Object.assign(new Error('fixture EACCES'),{code:'EACCES'});}await unlink(file);}});
  await assert.rejects(s.remove(['cpu']),rejectCode('incomplete'));assert.ok(failed);await f.noLocks();await f.verifyPayload('cuda');await f.verifyPhotos();
  const intent=join(f.components,'.release-'+cpu.manifestSha.slice(0,24)+'.json');assert.equal(JSON.parse(await readFile(intent,'utf8')).kind,'belka-component-release-v1');
  const retry=createComponentStorage(f.config),snapshot=await retry.inspect();assert.equal(snapshot.items.find(i=>i.mode==='cpu')!.removable,true);assert.match(snapshot.items.find(i=>i.mode==='cpu')!.reason!,/上次釋放/);
  const outcome=await retry.remove(['cpu']);assert.equal(outcome.removedBytes,snapshot.items.find(i=>i.mode==='cpu')!.bytes);await assert.rejects(lstat(cpu.folder));await assert.rejects(lstat(cpu.pointer));await assert.rejects(lstat(intent));await f.verifyPayload('cuda');await f.verifyPhotos();await f.noLocks();
 }
});
test('missing known payload without an owned release intent stays untouched and is not treated as cleanup',async t=>{
 const f=await fixture();t.after(f.cleanup);const cpu=f.entries.get('cpu')!;await unlink(join(cpu.folder,'models/a.pth'));const s=createComponentStorage(f.config);
 assert.equal((await s.inspect()).items.find(i=>i.mode==='cpu')!.removable,false);await assert.rejects(s.remove(['cpu']),ComponentStorageError);assert.equal(await readFile(join(cpu.folder,'python/python.exe'),'utf8'),'fake-python-cpu');await f.verifyPayload('cuda');await f.verifyPhotos();await f.noLocks();
});
test('a resumed release still refuses new private files and forged intent records',async t=>{
 const f=await fixture();t.after(f.cleanup);const cpu=f.entries.get('cpu')!;let count=0;
 await assert.rejects(createComponentStorage({...f.config,unlinkFile:async p=>{if(++count===2)throw new Error('fixture failure');await unlink(p);}}).remove(['cpu']),ComponentStorageError);
 await writeFile(join(cpu.folder,'private-after-failure.txt'),'preserve me');const remaining=(await readdir(cpu.folder)).sort(),service=createComponentStorage(f.config);
 assert.equal((await service.inspect()).items.find(i=>i.mode==='cpu')!.removable,false);await assert.rejects(service.remove(['cpu']),ComponentStorageError);assert.deepEqual((await readdir(cpu.folder)).sort(),remaining);assert.equal(await readFile(join(cpu.folder,'private-after-failure.txt'),'utf8'),'preserve me');await f.noLocks();
 const g=await fixture();t.after(g.cleanup);const c=g.entries.get('cpu')!,intent=join(g.components,'.release-'+c.manifestSha.slice(0,24)+'.json');await writeFile(intent,'private unrecognized control file');await assert.rejects(createComponentStorage(g.config).remove(['cpu']),ComponentStorageError);await g.verifyPayload('cpu');assert.equal(await readFile(intent,'utf8'),'private unrecognized control file');await g.noLocks();
});


test('default protected Windows metadata query works only on the bounded fake component trees',async t=>{
 if(process.platform!=='win32'){t.skip('Actual built-in Windows metadata boundary only');return;}
 const f=await fixture();t.after(f.cleanup);const service=createComponentStorage({componentsRoot:f.components,bootstrapRoot:f.bootstrap,platform:'win32',arch:'x64'});
 const snapshot=await service.inspect();assert.ok(snapshot.items.every(i=>i.removable));await service.remove(['cpu']);await f.verifyPayload('cuda');await f.verifyPhotos();await f.noLocks();
});
