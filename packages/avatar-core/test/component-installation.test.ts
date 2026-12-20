import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { createHash } from 'node:crypto';
import { watch } from 'node:fs';
import { mkdtemp, mkdir, readFile, readdir, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative } from 'node:path';
import { gzipSync } from 'node:zlib';
import type { ChildProcess } from 'node:child_process';
import test from 'node:test';
import { createComponentInstallation, workerMessage, ComponentInstallationError, type ComponentInstallationConfig } from '../../../apps/desktop/component-installation.js';
const sha=(bytes:Uint8Array|string)=>createHash('sha256').update(bytes).digest('hex');
const known=['python/python.exe','python/Lib/site-packages/torch/lib/torch_cpu.dll','source/src/live_portrait_wrapper.py','source/src/config/models.yaml','source-receipt.json','models-receipt.json','tools/bank.py','tools/bank_math.py','tools/neutral_math.py','tools/proof.py','tools/render_core.py',
 ...['appearance_feature_extractor.pth','motion_extractor.pth','warping_module.pth','spade_generator.pth'].map(name=>'models/liveportrait/base_models/'+name),'models/liveportrait/retargeting_models/stitching_retargeting_module.pth'];
interface Entry{name:string;data:Buffer;type?:string}
function tar(entries:Entry[]):Buffer{
 const blocks:Buffer[]=[];for(const entry of entries){const header=Buffer.alloc(512);header.write(entry.name,0,100);header.write('0000644\0',100);header.write('0000000\0',108);header.write('0000000\0',116);header.write(entry.data.length.toString(8).padStart(11,'0')+'\0',124);header.write('00000000000\0',136);header.fill(32,148,156);header.write(entry.type??'0',156);header.write('ustar\0',257);header.write('00',263);header.write([...header].reduce((a,b)=>a+b,0).toString(8).padStart(6,'0')+'\0 ',148);blocks.push(header,entry.data,Buffer.alloc((512-entry.data.length%512)%512));}blocks.push(Buffer.alloc(1024));return gzipSync(Buffer.concat(blocks));
}
class FakeChild extends EventEmitter{
 stdout=new PassThrough();stderr=new PassThrough();stdin=new PassThrough();closed=false;work:Promise<void>|undefined;kills:string[]=[];cancelMessages=0;ignoreTerm=false;
 kill(signal?:string):boolean{this.kills.push(signal??'SIGTERM');if(this.ignoreTerm&&signal==='SIGTERM')return true;this.close(1);return true;}
 close(code:number):void{if(this.closed)return;this.closed=true;this.stdout.end();this.stderr.end();const finished=()=>setImmediate(()=>this.emit('close',code));if(this.work)void this.work.finally(finished);else finished();}
}
type Mode='success'|'wait'|'failed'|'flood'|'wrong-receipt'|'stubborn-install'|'stubborn-startup'|'startup-success'|'cpu-disguised'|'resume-once'|'network-once'|'network-always'|'hash-failed'|'timeout-once'|'gpu-large-progress';
async function fixture(entries:Entry[]=[{name:'python/python.exe',data:Buffer.from('fixture-not-a-real-executable')},{name:'python/DLLs/local.pyd',data:Buffer.from('small')}],computeMode:'cpu'|'cuda'='cpu'){
 const root=await mkdtemp(join(tmpdir(),'belka-component-test-')),bundle=join(root,'bundle'),components=join(root,'components');await mkdir(bundle);
 const installer='fixture trusted installer; never executed',installerPath=join(bundle,computeMode==='cuda'?'installer-cuda.py':'installer.py');await writeFile(installerPath,installer);if(computeMode==='cuda')await writeFile(join(bundle,'installer.py'),installer);
 const archive=tar(entries),python={name:'cpython-fixture.tar.gz',url:'https://fixture.invalid/python.tar.gz',size:archive.length,sha256:sha(archive)};
 const payload=new Map<string,Buffer>(known.map(name=>[name,Buffer.from('fixture:'+name)]));payload.set('python/python.exe',entries.find(entry=>entry.name==='python/python.exe')?.data??Buffer.from('fixture'));
 if(computeMode==='cuda')payload.set('python/Lib/site-packages/torch/lib/torch_cuda.dll',Buffer.from('fixture CUDA DLL'));
 const crt=Buffer.from('fixture bootstrap CRT');payload.set('python/concrt140.dll',crt);await mkdir(join(bundle,'assets'));await writeFile(join(bundle,'assets','crt.dll'),crt);
 const models=known.filter(name=>name.endsWith('.pth')).map(name=>({name:basename(name),url:'https://fixture.invalid/'+basename(name),size:payload.get(name)!.length,sha256:sha(payload.get(name)!)}));
 const manifest={schemaVersion:1,runtimeId:computeMode==='cuda'?'fixture-cuda-win32-x64':'fixture-win32-x64',target:'win32-x64',python,wheels:[],models,bundledFiles:[{bundlePath:'assets/crt.dll',targetPath:'python/concrt140.dll',phase:'bootstrap',size:crt.length,sha256:sha(crt)}],installer:{bundlePath:computeMode==='cuda'?'installer-cuda.py':'installer.py',size:Buffer.byteLength(installer),sha256:sha(installer)},requiredFiles:[...payload].map(([path,bytes])=>({path,size:bytes.length})),sizes:{downloadBytes:python.size+models.reduce((sum,item)=>sum+item.size,0),expandedBytes:2048,peakDiskBytes:100000},limits:{bootstrapExpandedBytes:entries.reduce((sum,entry)=>sum+entry.data.length,0),bootstrapEntries:entries.length},...(computeMode==='cuda'?{modeExpected:{device:'cuda',torchCudaBuild:'11.8'},bootstrapFiles:[...entries.map(entry=>({path:entry.name,size:entry.data.length,sha256:sha(entry.data)})),{path:'python/concrt140.dll',size:crt.length,sha256:sha(crt)}],baseInstaller:{bundlePath:'installer.py',size:Buffer.byteLength(installer),sha256:sha(installer)}}:{})};
 const manifestPath=join(bundle,'manifest.json'),manifestBytes=Buffer.from(JSON.stringify(manifest));await writeFile(manifestPath,manifestBytes);
 let mode:Mode='success',downloads=0,spawned=0;const children:FakeChild[]=[],requests:Record<string,unknown>[]=[];
 const config:ComponentInstallationConfig={componentsRoot:components,...(computeMode==='cuda'?{mode:'cuda' as const}:{}),bundledRoot:bundle,manifestPath,installerPath,timeoutMs:5000,freeDiskBytes:async()=>10000000,
  openDownload:async()=>{downloads++;return{contentLength:archive.length,chunks:(async function*(){yield archive;})()};},
  spawnWorker:(pythonPath,args,options)=>{spawned++;assert.equal(basename(pythonPath),'python.exe');assert(args.includes('-I')&&args.includes('-B'));assert.equal(options.windowsHide,true);assert.equal(options.env?.PYTHONNOUSERSITE,'1');assert.equal(options.env?.PYTHONPATH,undefined);const child=new FakeChild();children.push(child);
   child.stdin.on('data',(chunk:Buffer)=>{const request=JSON.parse(chunk.toString());if(request.action==='cancel'){child.cancelMessages++;if(!mode.startsWith('stubborn-'))child.close(1);return;}assert.deepEqual(Object.keys(request).sort(),['protocolVersion','action','runtimeId','manifestSha256','installRoot','cacheRoot','bundledRoot',...(computeMode==='cuda'?['reuseRoots']:[])].sort());assert.equal(request.protocolVersion,computeMode==='cuda'?2:1);requests.push(request);child.work=(async()=>{
    child.stdout.write(JSON.stringify({event:'progress',stage:mode==='stubborn-startup'||mode==='startup-success'?'startup':'fixture-running',message:'small fixture only',completedBytes:1,totalBytes:mode==='gpu-large-progress'?5838967820:manifest.sizes.downloadBytes})+'\n');if(child.closed)return;
    if(mode==='resume-once'||mode==='network-once'||mode==='network-always'||mode==='hash-failed'||mode==='timeout-once'){
     const failureMode=mode,a=manifest.models[0]!;await mkdir(request.cacheRoot as string,{recursive:true});await writeFile(join(request.cacheRoot as string,a.name+'.partial'),'123');await writeFile(join(request.cacheRoot as string,'private-user-note.partial'),'preserve unknown private file');
     child.stdout.write(JSON.stringify({event:'progress',stage:'download',message:'下載 '+a.name,completedBytes:3,totalBytes:manifest.sizes.downloadBytes})+'\n');
     child.stdout.write(JSON.stringify({event:'failed',code:failureMode==='resume-once'?'download_resume':failureMode==='hash-failed'?'integrity':'installation_failed',message:failureMode==='resume-once'?'伺服器暫不接受續傳':failureMode==='hash-failed'?'fixture SHA mismatch':failureMode==='timeout-once'?'The read operation timed out':'connection reset by peer while downloading fixture-private-tech-name.whl'})+'\n');if(failureMode==='resume-once'||failureMode==='network-once'||failureMode==='timeout-once')mode='success';child.close(1);return;
    }
    if(mode==='wait'||mode.startsWith('stubborn-'))return;if(mode==='flood'){child.stdout.write('x'.repeat(17000));return;}if(mode==='failed'){child.stdout.write(JSON.stringify({event:'failed',code:'fixture',message:'intentional'})+'\n');child.close(1);return;}
    const installRoot=request.installRoot as string;assert(relative(config.componentsRoot,installRoot).startsWith('pending-'));assert.deepEqual(await readFile(join(installRoot,'python','concrt140.dll')),crt);
    for(const[name,data]of payload){if(child.closed)return;if(name==='python/python.exe'||name==='python/concrt140.dll')continue;await mkdir(dirname(join(installRoot,name)),{recursive:true});if(child.closed)return;await writeFile(join(installRoot,name),data);}if(child.closed)return;
    const full=Buffer.from(JSON.stringify({schemaVersion:1,schemaKind:'belka-runtime-install-v1',status:'ready',runtimeId:manifest.runtimeId,manifestSha256:sha(manifestBytes),files:[...payload].map(([path,data])=>({path,size:data.length,sha256:sha(data)})).concat(entries.filter(entry=>entry.name!=='python/python.exe').map(entry=>({path:entry.name,size:entry.data.length,sha256:sha(entry.data)})))}));await writeFile(join(installRoot,'RUNTIME.json'),full);
    await writeFile(join(installRoot,'COMPONENT-READY.json'),JSON.stringify({schemaVersion:1,status:'ready',runtimeId:manifest.runtimeId,manifestSha256:sha(manifestBytes),runtimeReceiptSha256:sha(full),runtimeReceiptBytes:full.length,verification:{cpuModulesImported:true,...(computeMode==='cuda'&&mode!=='cpu-disguised'?{torchCudaBuild:'11.8',cudaAvailable:true,actualDevice:'cuda',cudaTensorProbe:'PASS',deviceName:'fixture NVIDIA sm75',capability:[7,5]}:{torchCudaBuild:null}),cpuNeuralFrame:'NOT_RUN'}}));
    child.stdout.write(JSON.stringify({event:'complete',runtimeId:manifest.runtimeId,receipt:mode==='wrong-receipt'?'../outside.json':'COMPONENT-READY.json'})+'\n');child.close(0);
   })().catch(error=>{child.stderr.write(String(error));child.close(1);});});return child as unknown as ChildProcess;
  }};
 return{root,bundle,components,config,archive,manifest,manifestBytes,payload,children,requests,setMode:(value:Mode)=>{mode=value;},counts:()=>({downloads,spawned})};
}
async function cleanup(root:string):Promise<void>{const part=relative(tmpdir(),root);assert(part&&!part.startsWith('..')&&!isAbsolute(part)&&basename(root).startsWith('belka-component-test-'));await rm(root,{recursive:true,force:true,maxRetries:3,retryDelay:100});}
const rejectsCode=(code:string)=>(error:unknown)=>error instanceof ComponentInstallationError&&error.code===code;

test('small mocked install reveals exact plan, publishes only complete runtime, then reuses without downloading',async t=>{
 const f=await fixture();t.after(()=>cleanup(f.root));const service=createComponentInstallation(f.config),plan=await service.plan();assert.equal(plan.downloadBytes,f.manifest.sizes.downloadBytes);assert.equal(plan.expandedBytes,2048);assert.equal(plan.peakDiskBytes,100000);assert.equal(plan.sources.length,6);assert.equal((await service.installedReady()).ready,false);
 const phases:string[]=[];const paths=await service.install({onProgress:value=>phases.push(value.phase)});assert.equal(paths.modelsReceipt,join(paths.root,'models-receipt.json'));assert(paths.root.startsWith(join(f.components,'runtime-')));assert.equal((await service.installedReady()).origin,'installed');assert(phases.includes('bootstrap-validation')&&phases.includes('fixture-running')&&phases.includes('ready'));assert.deepEqual(f.counts(),{downloads:1,spawned:1});
 assert.equal((await service.install()).root,paths.root);assert.deepEqual(f.counts(),{downloads:1,spawned:1});await rm(join(paths.root,'models/liveportrait/base_models/motion_extractor.pth'));assert.equal((await service.installedReady()).ready,false);assert.equal((await service.install()).root,paths.root);assert.equal((await service.installedReady()).ready,true);assert.deepEqual(f.counts(),{downloads:2,spawned:2});
});

test('installed CPU components survive moving their entire folder and reuse every model without another download or worker',async t=>{
 const f=await fixture();t.after(()=>cleanup(f.root));const service=createComponentInstallation(f.config),original=await service.install();
 assert(f.children.length>0&&f.children.every(child=>child.closed),'all installer workers must be closed before the move');
 const before=f.counts(),pointer=await readFile(join(f.components,'CURRENT.json')),movedComponents=join(f.root,'moved-components');
 const destination=relative(f.root,movedComponents);assert(destination==='moved-components'&&!isAbsolute(destination)&&!destination.startsWith('..'),'move stays inside this exact fixture');
 await rename(f.components,movedComponents);
 const relocated=createComponentInstallation({...f.config,componentsRoot:movedComponents}),status=await relocated.installedReady();
 assert.equal(status.ready,true);assert.equal(status.origin,'installed');assert(status.paths);
 const reused=await relocated.install();assert.deepEqual(reused,status.paths);assert.equal(reused.root,join(movedComponents,basename(original.root)));
 for(const [name,value]of Object.entries(reused)){
  assert.equal(value,join(movedComponents,relative(f.components,original[name as keyof typeof original]!)),name+' must be derived from the new root');
  const within=relative(movedComponents,value);assert(within&&!within.startsWith('..')&&!isAbsolute(within),name+' must stay inside moved components');
 }
 assert.deepEqual(await readFile(join(movedComponents,'CURRENT.json')),pointer,'the relative current pointer needs no rewrite');
 const models=[...f.payload].filter(([name])=>name.endsWith('.pth'));assert.equal(models.length,5);
 for(const[name,bytes]of models)assert.deepEqual(await readFile(join(reused.root,name)),bytes,'model fixture bytes survived: '+name);
 assert.equal((await relocated.installedReady()).ready,true);assert.deepEqual(f.counts(),before,'relocation must add zero downloads and zero worker spawns');assert.deepEqual(before,{downloads:1,spawned:1});
});

test('factory and status tolerate a missing packaged manifest without starting any worker',async t=>{
 const f=await fixture();t.after(()=>cleanup(f.root));await rm(f.config.manifestPath);const service=createComponentInstallation(f.config);assert.equal((await service.installedReady()).ready,false);await assert.rejects(service.plan(),rejectsCode('invalid-manifest'));assert.deepEqual(f.counts(),{downloads:0,spawned:0});
});

test('download corruption and insufficient disk fail before extraction/worker; no current pointer is written',async t=>{
 for(const mode of ['corrupt','disk']){const f=await fixture();t.after(()=>cleanup(f.root));const config={...f.config,...(mode==='disk'?{freeDiskBytes:async()=>0}:{openDownload:async()=>({chunks:(async function*(){yield Buffer.from('corrupt');})()})})};await assert.rejects(createComponentInstallation(config).install(),rejectsCode(mode==='disk'?'insufficient-space':'download-failed'));assert.equal(f.counts().spawned,0);await assert.rejects(readFile(join(f.components,'CURRENT.json')));}
});

test('complete archive validation rejects traversal, link, reserved and case-colliding paths before writing Python',async t=>{
 const variants:Entry[][]=[[{name:'python/../../escape',data:Buffer.from('no')}],[{name:'python/link',data:Buffer.alloc(0),type:'2'}],[{name:'python/CON.txt',data:Buffer.from('no')}],[{name:'python/python.exe',data:Buffer.from('one')},{name:'python/PYTHON.EXE',data:Buffer.from('two')}]];
 for(const entries of variants){const validSize=entries.some(entry=>entry.data.length>0)?entries:[{name:'python/python.exe',data:Buffer.from('fixture')},...entries];const f=await fixture(validSize);t.after(()=>cleanup(f.root));await assert.rejects(createComponentInstallation(f.config).install(),rejectsCode('invalid-archive'));assert.equal(f.counts().spawned,0);const pending=(await readdir(f.components)).find(name=>name.startsWith('pending-'))!;assert.deepEqual(await readdir(join(f.components,pending)),[]);}
});

test('cancelled download discards partial bytes and retries in the same pending location',async t=>{
 const f=await fixture();t.after(()=>cleanup(f.root));let downloading=true;const controller=new AbortController(),pendingNames:string[]=[];const service=createComponentInstallation({...f.config,openDownload:async(a,signal)=>{pendingNames.push((await readdir(f.components)).find(name=>name.startsWith('pending-'))!);if(!downloading)return f.config.openDownload!(a,signal);return{chunks:(async function*(){yield f.archive.subarray(0,10);await new Promise(resolve=>setTimeout(resolve,20));yield f.archive.subarray(10);})()};}});
 await assert.rejects(service.install({signal:controller.signal,onProgress:value=>{if(value.phase==='bootstrap-download')controller.abort();}}),rejectsCode('cancelled'));downloading=false;assert.equal((await service.installedReady()).ready,false);await service.install();assert.equal(pendingNames[0],pendingNames[1]);assert.equal((await service.installedReady()).ready,true);
});

test('one-job exclusion, owned child cancellation and retry reuse verified Python instead of another download',async t=>{
 const f=await fixture();f.setMode('wait');const service=createComponentInstallation(f.config);t.after(async()=>{await service.cancel();await cleanup(f.root);});let notify!:()=>void;const running=new Promise<void>(resolve=>{notify=resolve;});const result=service.install({onProgress:value=>{if(value.phase==='fixture-running')notify();}});const rejected=assert.rejects(result,rejectsCode('cancelled'));await running;await assert.rejects(service.install(),rejectsCode('busy'));await service.cancel();await rejected;assert.equal(f.children[0]!.closed,true);assert.equal((await service.installedReady()).ready,false);f.setMode('success');await service.install();assert.deepEqual(f.counts(),{downloads:1,spawned:2});assert.equal(f.requests[0]!.installRoot,f.requests[1]!.installRoot);
});

test('worker flood, wrong receipt and deadline are bounded and never activate partial components',async t=>{
 for(const mode of ['flood','wrong-receipt','wait'] as const){const f=await fixture();f.setMode(mode);const service=createComponentInstallation({...f.config,timeoutMs:mode==='wait'?500:5000});t.after(async()=>{await service.cancel();await cleanup(f.root);});await assert.rejects(service.install(),rejectsCode(mode==='wait'?'timeout':'worker-failed'));assert.equal((await service.installedReady()).ready,false);assert(f.children.every(child=>child.closed));}
});

test('an existing live process lock is retained, not removed by the rejected installer',async t=>{
 const f=await fixture();t.after(()=>cleanup(f.root));await mkdir(f.components);const lock=join(f.components,'.install-'+sha(f.manifestBytes).slice(0,24)+'.lock');await writeFile(lock,String(process.pid));await assert.rejects(createComponentInstallation(f.config).install(),rejectsCode('busy'));assert.equal(await readFile(lock,'utf8'),String(process.pid));assert.deepEqual(f.counts(),{downloads:0,spawned:0});
});

test('pre-existing junction inside pending cannot redirect archive writes',async t=>{
 const f=await fixture();t.after(()=>cleanup(f.root));const external=join(f.root,'outside'),pending=join(f.components,'pending-'+sha(f.manifestBytes).slice(0,24));await mkdir(external);await writeFile(join(external,'original.txt'),'preserved');await mkdir(pending,{recursive:true});try{await symlink(external,join(pending,'python'),process.platform==='win32'?'junction':'dir');}catch(error){if(['EPERM','EACCES'].includes((error as NodeJS.ErrnoException).code??'')){t.skip('Host forbids creating the isolated link fixture');return;}throw error;}
 await assert.rejects(createComponentInstallation(f.config).install(),rejectsCode('invalid-archive'));assert.deepEqual(await readdir(external),['original.txt']);assert.equal(await readFile(join(external,'original.txt'),'utf8'),'preserved');
});


test('managed-runtime repair preserves unknown user files instead of recursively deleting them',async t=>{
 const f=await fixture();t.after(()=>cleanup(f.root));const service=createComponentInstallation(f.config),paths=await service.install();await writeFile(join(paths.root,'private-note.txt'),'keep this user-owned note');await rm(join(paths.root,'models/liveportrait/base_models/motion_extractor.pth'));await assert.rejects(service.install(),rejectsCode('invalid-output'));assert.equal(await readFile(join(paths.root,'private-note.txt'),'utf8'),'keep this user-owned note');assert.deepEqual(f.counts(),{downloads:1,spawned:1});
});

test('cancelling bootstrap validation or extraction preserves cache and unknown pending files without spawning Python',async t=>{
 for(const phase of ['bootstrap-validation','bootstrap-extraction','installer-launch']){
  const f=await fixture();t.after(()=>cleanup(f.root));const pending=join(f.components,'pending-'+sha(f.manifestBytes).slice(0,24));await mkdir(pending,{recursive:true});await writeFile(join(pending,'private-note.txt'),'keep this note');
  const controller=new AbortController(),service=createComponentInstallation(f.config);
  await assert.rejects(service.install({signal:controller.signal,onProgress:value=>{if(value.phase===phase)controller.abort();}}),rejectsCode('cancelled'));
  assert.equal(f.counts().spawned,0);assert.equal((await service.installedReady()).ready,false);assert.equal(await readFile(join(pending,'private-note.txt'),'utf8'),'keep this note');
  assert.equal(sha(await readFile(join(f.components,'downloads-'+sha(f.manifestBytes).slice(0,24),f.manifest.python.name))),f.manifest.python.sha256);await assert.rejects(readFile(join(f.components,'CURRENT.json')));
 }
});

test('without any Python stdin listener, cancellation kills only the owned install/import child and preserves retry data',async t=>{
 for(const mode of ['stubborn-install','stubborn-startup'] as const){
  const f=await fixture();f.setMode(mode);const service=createComponentInstallation({...f.config,spawnWorker:(...args)=>{const child=f.config.spawnWorker!(...args) as unknown as FakeChild;child.ignoreTerm=mode==='stubborn-startup';return child as unknown as ChildProcess;}});t.after(async()=>{await service.cancel();await cleanup(f.root);});
  let notify!:()=>void;const running=new Promise<void>(resolve=>{notify=resolve;});const installing=service.install({onProgress:value=>{if(value.phase==='fixture-running'||value.phase==='startup')notify();}});const rejected=assert.rejects(installing,rejectsCode('cancelled'));await running;
  const pending=join(f.components,'pending-'+sha(f.manifestBytes).slice(0,24));await writeFile(join(pending,'private-note.txt'),'preserve during native import cancellation');
  await service.cancel();await rejected;assert.deepEqual(f.children[0]!.kills,mode==='stubborn-startup'?['SIGTERM','SIGKILL']:['SIGTERM']);assert.equal(f.children[0]!.closed,true);assert.equal(await readFile(join(pending,'private-note.txt'),'utf8'),'preserve during native import cancellation');
  assert.equal(f.counts().downloads,1);assert.equal((await service.installedReady()).ready,false);await assert.rejects(readFile(join(f.components,'CURRENT.json')));
 }
});

test('startup has its own bounded deadline beginning at the first startup event and is not extended by repeated progress',async t=>{
 const f=await fixture();f.setMode('stubborn-install');const service=createComponentInstallation({...f.config,startupTimeoutMs:80});t.after(async()=>{await service.cancel();await cleanup(f.root);});
 let notify!:()=>void;const running=new Promise<void>(resolve=>{notify=resolve;});const result=service.install({onProgress:value=>{if(value.phase==='fixture-running')notify();}});const rejected=assert.rejects(result,rejectsCode('timeout'));await running;
 await new Promise(resolve=>setTimeout(resolve,120));assert.deepEqual(f.children[0]!.kills,[]);assert.equal(f.children[0]!.cancelMessages,0);
 const event=JSON.stringify({event:'progress',stage:'startup',message:'simulated native import'})+'\n';f.children[0]!.stdout.write(event);
 const repeating=setInterval(()=>{if(!f.children[0]!.closed)f.children[0]!.stdout.write(event);},20);t.after(()=>clearInterval(repeating));
 await new Promise(resolve=>setTimeout(resolve,250));assert.equal(f.children[0]!.cancelMessages,1,'startup deadline must fire before the 5-second overall deadline despite repeated progress');
 await rejected;clearInterval(repeating);assert.deepEqual(f.children[0]!.kills,['SIGTERM']);assert.equal((await service.installedReady()).ready,false);assert.equal(f.children.length,1);
});

test('a successful startup closes its phase timer instead of terminating an already installed runtime',async t=>{
 const f=await fixture();f.setMode('startup-success');const service=createComponentInstallation({...f.config,startupTimeoutMs:300});t.after(async()=>{await service.cancel();await cleanup(f.root);});
 // Fixture disk I/O must not consume the simulated startup deadline under parallel test load.
 t.mock.timers.enable({apis:['setTimeout']});const scheduled=t.mock.method(globalThis,'setTimeout'),cleared=t.mock.method(globalThis,'clearTimeout');
 try{await service.install();const startupTimer=scheduled.mock.calls.find(call=>call.arguments[1]===300)?.result;assert.notEqual(startupTimer,undefined);assert(cleared.mock.calls.some(call=>call.arguments[0]===startupTimer),'successful startup must clear its phase timer');t.mock.timers.tick(350);assert.equal((await service.installedReady()).ready,true);assert.deepEqual(f.children[0]!.kills,[]);}
 finally{scheduled.mock.restore();cleared.mock.restore();t.mock.timers.reset();}
});

test('cancelling after atomic publication rejects the requested flow, keeps installed components, and never continues to motion preparation',async t=>{
 const f=await fixture();await mkdir(f.components);const service=createComponentInstallation(f.config);let settled=false,cancelledBeforeReady=false,cancellation:Promise<void>|undefined,motionPreparations=0;const phases:string[]=[];
 const watcher=watch(f.components,(_event,name)=>{if(String(name)==='CURRENT.json'&&!settled&&!cancellation){cancelledBeforeReady=!phases.includes('ready');cancellation=service.cancel();}});
 t.after(async()=>{watcher.close();await service.cancel();await cleanup(f.root);});
 const requestedFlow=service.install({onProgress:value=>phases.push(value.phase)}).then(paths=>{motionPreparations++;return paths;}).finally(()=>{settled=true;});
 await assert.rejects(requestedFlow,rejectsCode('cancelled'));assert(cancellation,'fixture must cancel after CURRENT publication');await cancellation;
 assert.equal(cancelledBeforeReady,true);assert.equal(motionPreparations,0);assert.equal((await service.installedReady()).ready,true);
 assert.equal((await service.install()).root,(await service.installedReady()).paths!.root);assert.deepEqual(f.counts(),{downloads:1,spawned:1});
});


test('GPU runtime has its own pointer, reuses verified CPU bootstrap and preserves the CPU fallback',async t=>{
 const cpu=await fixture(),gpu=await fixture(undefined,'cuda');t.after(()=>cleanup(cpu.root));t.after(()=>cleanup(gpu.root));
 const cpuService=createComponentInstallation(cpu.config),cpuPaths=await cpuService.install(),cpuPointer=await readFile(join(cpu.components,'CURRENT.json'));
 gpu.config.componentsRoot=cpu.components;gpu.config.reuseRoots=async()=>[cpuPaths.root];const gpuService=createComponentInstallation(gpu.config),phases:string[]=[];
 const gpuPaths=await gpuService.install({onProgress:progress=>phases.push(progress.phase)});assert.equal((await gpuService.installedReady()).ready,true);assert.equal((await cpuService.installedReady()).ready,true);
 assert.notEqual(gpuPaths.root,cpuPaths.root);assert.deepEqual(await readFile(join(cpu.components,'CURRENT.json')),cpuPointer);assert.equal(JSON.parse(await readFile(join(cpu.components,'CURRENT-CUDA.json'),'utf8')).directory,basename(gpuPaths.root));
 assert.deepEqual(gpu.counts(),{downloads:0,spawned:1});assert(phases.includes('bootstrap-reuse'));assert.deepEqual(gpu.requests[0]!.reuseRoots,[cpuPaths.root]);
 for(const name of ['python/python.exe','python/DLLs/local.pyd','python/concrt140.dll'])assert.deepEqual(await readFile(join(gpuPaths.root,name)),await readFile(join(cpuPaths.root,name)));
 assert.equal((await gpuService.install()).root,gpuPaths.root);assert.deepEqual(gpu.counts(),{downloads:0,spawned:1});
});

test('GPU mode refuses a CPU-only receipt and never publishes or silently enables CPU',async t=>{
 const f=await fixture(undefined,'cuda');t.after(()=>cleanup(f.root));f.setMode('cpu-disguised');const service=createComponentInstallation(f.config);
 await assert.rejects(service.install(),rejectsCode('invalid-output'));assert.equal((await service.installedReady()).ready,false);await assert.rejects(readFile(join(f.components,'CURRENT-CUDA.json')));await assert.rejects(readFile(join(f.components,'CURRENT.json')));
});

test('only GPU manifests accept the larger pinned payload budget and base installer binding is enforced',async t=>{
 const cpu=await fixture(),gpu=await fixture(undefined,'cuda');t.after(()=>cleanup(cpu.root));t.after(()=>cleanup(gpu.root));
 for(const f of [cpu,gpu]){const manifest={...f.manifest,sizes:{...f.manifest.sizes,expandedBytes:5839310265,peakDiskBytes:9128000000}};await writeFile(f.config.manifestPath,JSON.stringify(manifest));}
 await assert.rejects(createComponentInstallation(cpu.config).plan(),rejectsCode('invalid-manifest'));assert.equal((await createComponentInstallation(gpu.config).plan()).expandedBytes,5839310265);
 await writeFile(gpu.config.manifestPath,gpu.manifestBytes);await writeFile(join(gpu.bundle,'installer.py'),'changed base');await assert.rejects(createComponentInstallation(gpu.config).install(),rejectsCode('invalid-manifest'));assert.equal(gpu.counts().spawned,0);
});


test('a temporary worker network failure retries once, preserves partial and complete cache, and never exposes raw cause in UI text',async t=>{
 const f=await fixture();t.after(()=>cleanup(f.root));f.setMode('network-once');const phases:string[]=[];const result=await createComponentInstallation(f.config).install({onProgress:value=>phases.push(value.phase)});
 assert(result.root);assert.deepEqual(f.counts(),{downloads:1,spawned:2});assert(phases.includes('download-retry'));const cache=f.requests[0]!.cacheRoot as string;assert.equal(await readFile(join(cache,f.manifest.models[0]!.name+'.partial'),'utf8'),'123');assert.equal(await readFile(join(cache,'private-user-note.partial'),'utf8'),'preserve unknown private file');
});

test('explicit rejected resume resets only its exact manifest-owned partial before one safe retry',async t=>{
 const f=await fixture();t.after(()=>cleanup(f.root));f.setMode('resume-once');await createComponentInstallation(f.config).install();assert.deepEqual(f.counts(),{downloads:1,spawned:2});const cache=f.requests[0]!.cacheRoot as string;await assert.rejects(readFile(join(cache,f.manifest.models[0]!.name+'.partial')));assert.equal(await readFile(join(cache,'private-user-note.partial'),'utf8'),'preserve unknown private file');
});

test('repeated network failure is capped at two workers and persists original code, stage and cause in bounded diagnostics',async t=>{
 const f=await fixture();t.after(()=>cleanup(f.root));f.setMode('network-always');const logs=join(f.root,'data','logs');const service=createComponentInstallation({...f.config,diagnosticsRoot:logs});
 await assert.rejects(service.install(),error=>error instanceof ComponentInstallationError&&error.code==='worker-failed'&&error.message.includes('連線中斷')&&error.message.includes('重試')&&!error.message.includes('.whl')&&error.details?.causeCode==='installation_failed'&&error.details.stage==='download'&&error.details.category==='network');assert.deepEqual(f.counts(),{downloads:1,spawned:2});
 const names=await readdir(logs);assert.equal(names.length,1);assert(names[0]!.startsWith('component-installation-cpu-'));const diagnosticBytes=await readFile(join(logs,names[0]!));assert(diagnosticBytes.length<512*1024);const diagnostic=JSON.parse(diagnosticBytes.toString());assert.equal(diagnostic.code,'worker-failed');assert.equal(diagnostic.stage,'download');assert.equal(diagnostic.category,'network');assert(diagnostic.cause.includes('fixture-private-tech-name.whl'));assert.equal(diagnostic.error.details.causeCode,'installation_failed');assert.equal((await service.installedReady()).ready,false);
});

test('integrity failures never trigger automatic network retry or erase unknown partial files',async t=>{
 const f=await fixture();t.after(()=>cleanup(f.root));f.setMode('hash-failed');await assert.rejects(createComponentInstallation(f.config).install(),error=>error instanceof ComponentInstallationError&&error.details?.category==='checksum'&&!error.message.includes('fixture SHA'));assert.deepEqual(f.counts(),{downloads:1,spawned:1});const cache=f.requests[0]!.cacheRoot as string;assert.equal(await readFile(join(cache,'private-user-note.partial'),'utf8'),'preserve unknown private file');
});


test('GPU progress accepts the real 5838967820-byte expanded total while CPU retains its original limit',async t=>{
 const f=await fixture(undefined,'cuda');t.after(()=>cleanup(f.root));f.setMode('gpu-large-progress');const totals:number[]=[];await createComponentInstallation(f.config).install({onProgress:progress=>{if(progress.totalBytes!==undefined)totals.push(progress.totalBytes);}});assert(totals.includes(5838967820));assert.deepEqual(f.counts(),{downloads:1,spawned:1});
 const cpu=await fixture();t.after(()=>cleanup(cpu.root));cpu.setMode('gpu-large-progress');await assert.rejects(createComponentInstallation(cpu.config).install(),rejectsCode('worker-failed'));assert.equal(cpu.counts().spawned,1);
});

test('a transient read timeout retries only once and reuses the original bootstrap and partial download',async t=>{
 const f=await fixture();t.after(()=>cleanup(f.root));f.setMode('timeout-once');const phases:string[]=[];await createComponentInstallation(f.config).install({onProgress:progress=>phases.push(progress.phase)});assert.deepEqual(f.counts(),{downloads:1,spawned:2});assert.equal(phases.filter(phase=>phase==='download-retry').length,1);const cache=f.requests[0]!.cacheRoot as string;assert.equal(await readFile(join(cache,f.manifest.models[0]!.name+'.partial'),'utf8'),'123');
});

test('pinned installer notices explain next steps without changing unrelated messages', () => {
  assert.equal(workerMessage('CPU元件已就緒，請開始首次製作'), 'CPU 元件已就緒，可以製作人物動態。');
  assert.equal(workerMessage('下載元件 SHA 不符，中止執行。'), '下載元件的校驗碼不符，已停止安裝。請重新下載元件。');
  for (const raw of ['下載 models.zip', 'CUDA 初始化成功。', 'CPU元件已就緒，但安裝失敗。', '自訂訊息']) assert.equal(workerMessage(raw), raw);
});
