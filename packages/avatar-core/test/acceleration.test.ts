import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp,mkdir,writeFile,rm,symlink,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {AccelerationError,NVIDIA_SMI_PATHS,accelerationMode,assertAccelerationIdle,runAccelerationInstallation,persistAccelerationPreference,detectNvidiaAcceleration,parseNvidiaDevices,supportedNvidiaDevice,protectedNvidiaExecutable,probeCudaRuntime} from '../../../apps/desktop/acceleration.js';
const rtx='NVIDIA GeForce RTX 2080 Super with Max-Q Design, 596.49, 8192, 7.5\n';
const valid={protocolVersion:1,torchVersion:'2.0.1+cu118',torchCudaBuild:'11.8',cudaAvailable:true,cudaDeviceCount:1,deviceName:'RTX 2080 Super',capability:[7,5],cudaTensorProbe:'PASS'};
async function fixture(){const root=await mkdtemp(path.join(tmpdir(),'belka-acceleration-test-')),python=path.join(root,'python');await mkdir(python);const executable=path.join(python,'python.exe');await writeFile(executable,'fixture only never executed');return{root,executable,tempRoot:path.join(root,'probe-temp')};}
async function cleanup(root:string):Promise<void>{const part=path.relative(tmpdir(),root);assert(part&&!part.startsWith('..')&&!path.isAbsolute(part)&&path.basename(root).startsWith('belka-acceleration-test-'));await rm(root,{recursive:true,force:true});}
const rejectsCuda=(error:unknown)=>error instanceof AccelerationError&&error.code==='cuda-unavailable'&&error.message.includes('沒有切回 CPU');

test('compute mode requires an explicit exact CPU or CUDA enum',()=>{assert.equal(accelerationMode('cpu'),'cpu');assert.equal(accelerationMode('cuda'),'cuda');for(const value of [undefined,null,'auto','CUDA','',{},['cuda']])assert.throws(()=>accelerationMode(value),error=>error instanceof AccelerationError&&error.code==='invalid-selection');});

test('active install, motion, output, startup, selection and closing independently block switching',()=>{const idle={closing:false,selectionBusy:false,installBusy:false,motionBusy:false,starting:false,outputActive:false};assert.doesNotThrow(()=>assertAccelerationIdle(idle));for(const name of Object.keys(idle))assert.throws(()=>assertAccelerationIdle({...idle,[name]:true}),error=>error instanceof AccelerationError&&error.code==='busy');});

test('the supported sm75 RTX2080 driver and VRAM recommend CUDA through fixed protected paths only',async()=>{
 const calls:string[]=[];const result=await detectNvidiaAcceleration({platform:'win32',verify:async executable=>{assert(NVIDIA_SMI_PATHS.includes(executable));return true;},run:async(executable,args,options)=>{calls.push(executable);assert.equal(executable,NVIDIA_SMI_PATHS[0]);assert(args[0]?.includes('compute_cap'));assert.equal(options.windowsHide,true);assert(options.timeout<=5000);assert(options.maxBuffer<=16384);return rtx;}});
 assert.equal(result.available,true);assert.equal(result.deviceName,'NVIDIA GeForce RTX 2080 Super with Max-Q Design');assert.deepEqual(result.devices[0]?.computeCapability,[7,5]);assert.equal(calls.length,1);
});

test('Blackwell, unknown architectures, insufficient VRAM and old driver never recommend a large incompatible download',async()=>{
 for(const line of ['RTX 5090, 596.49, 32768, 12.0','Unknown, 596.49, 8192, 6.5','GTX 1050, 596.49, 4096, 6.1','RTX 2080, 452.39, 8192, 7.5']){const result=await detectNvidiaAcceleration({platform:'win32',verify:async()=>true,run:async()=>line});assert.equal(result.available,false);assert(result.deviceName);assert(result.reason.includes('CPU'));}
 assert.equal(supportedNvidiaDevice(parseNvidiaDevices(rtx)[0]!).supported,true);
});

test('untrusted tool paths, missing NVIDIA and malformed output cannot execute a PATH-discovered binary',async()=>{
 let runs=0;assert.equal(await protectedNvidiaExecutable('C:\\Users\\someone\\nvidia-smi.exe',async()=>{runs++;return'';}),false);assert.equal(runs,0);
 const missing=await detectNvidiaAcceleration({platform:'win32',verify:async()=>false,run:async()=>{runs++;return rtx;}});assert.equal(missing.available,false);assert.equal(runs,0);
 for(const text of ['not CSV','GPU,driver,8192,7.5','GPU,596.49,-1,7.5','x'.repeat(16385)])assert.throws(()=>parseNvidiaDevices(text));
 const malformed=await detectNvidiaAcceleration({platform:'win32',verify:async()=>true,run:async()=>'{bad'});assert.equal(malformed.available,false);
});

test('CUDA readiness requires a real CUDA wheel report and successful device tensor operation',async t=>{
 const f=await fixture();t.after(()=>cleanup(f.root));const result=await probeCudaRuntime(f.executable,{tempRoot:f.tempRoot,run:async(executable,args,options)=>{assert.equal(executable,f.executable);assert(args.includes('-I')&&args.includes('-B'));assert(args.some(value=>value.includes("device='cuda'")));assert.equal(options.env?.TMP,f.tempRoot);assert.equal(options.env?.TEMP,f.tempRoot);assert.equal(options.env?.PYTHONPATH,undefined);assert.equal(options.windowsHide,true);return JSON.stringify(valid);}});assert.equal(result.available,true);assert.equal(result.cudaTensorProbe,'PASS');assert.equal(result.deviceName,'RTX 2080 Super');
});

test('CPU-only wheel, CUDA failure, wrong build and malformed reports reject without a CPU fallback result',async t=>{
 const f=await fixture();t.after(()=>cleanup(f.root));for(const value of [{...valid,torchVersion:'2.14.1+cpu',torchCudaBuild:null,cudaAvailable:false},{...valid,cudaTensorProbe:'FAIL'},{...valid,torchCudaBuild:'12.8'},{...valid,cudaDeviceCount:0}])await assert.rejects(probeCudaRuntime(f.executable,{tempRoot:f.tempRoot,run:async()=>JSON.stringify(value)}),rejectsCuda);
 await assert.rejects(probeCudaRuntime(f.executable,{tempRoot:f.tempRoot,run:async()=>JSON.stringify(valid)+'\n'+JSON.stringify(valid)}),rejectsCuda);await assert.rejects(probeCudaRuntime(f.executable,{tempRoot:f.tempRoot,run:async()=>{throw new Error('native import failed');}}),rejectsCuda);
});

test('CUDA probe refuses a linked temp directory and preserves outside files without starting Python',async t=>{
 const f=await fixture();t.after(()=>cleanup(f.root));const outside=path.join(f.root,'outside');await mkdir(outside);await writeFile(path.join(outside,'keep.txt'),'preserved');await symlink(outside,f.tempRoot,process.platform==='win32'?'junction':'dir');let runs=0;await assert.rejects(probeCudaRuntime(f.executable,{tempRoot:f.tempRoot,run:async()=>{runs++;return JSON.stringify(valid);}}));assert.equal(runs,0);assert.equal(await readFile(path.join(outside,'keep.txt'),'utf8'),'preserved');
});

test('cancelling while preference persistence is pending never starts installation or a download',async()=>{
 const controller=new AbortController();let release!:()=>void,selected!:()=>void,installs=0;const selecting=new Promise<void>(resolve=>{selected=resolve;}),preference=new Promise<void>(resolve=>{release=resolve;});
 const operation=runAccelerationInstallation(controller.signal,async()=>{selected();await preference;},async()=>{installs++;return'not reached';});await selecting;controller.abort();release();await assert.rejects(operation,error=>error instanceof AccelerationError&&error.code==='cancelled');assert.equal(installs,0);
});

test('postinstall CUDA probe receives the operation AbortSignal and cancellation prevents motion continuation',async t=>{
 const f=await fixture();t.after(()=>cleanup(f.root));const controller=new AbortController();let entered!:()=>void,aborted=false,installs=0,motionStarts=0;const running=new Promise<void>(resolve=>{entered=resolve;});
 const operation=runAccelerationInstallation(controller.signal,async()=>{},async signal=>{installs++;await probeCudaRuntime(f.executable,{tempRoot:f.tempRoot,signal,run:async(_exe,_args,options)=>{assert.equal(options.signal,signal);entered();return await new Promise<string>((_resolve,reject)=>signal.addEventListener('abort',()=>{aborted=true;reject(new Error('owned execFile aborted'));},{once:true}));}});motionStarts++;return'done';});
 await running;controller.abort();await assert.rejects(operation,error=>error instanceof AccelerationError&&error.code==='cancelled');assert.equal(aborted,true);assert.equal(installs,1);assert.equal(motionStarts,0);
});

test('CUDA probe preparation errors expose human text while preserving raw technical cause only in diagnostics',async t=>{
 const f=await fixture();t.after(()=>cleanup(f.root));const blocked=path.join(f.root,'private-technical-folder.txt'),logs=path.join(f.root,'logs');await writeFile(blocked,'fixture file blocks mkdir');let runs=0;
 await assert.rejects(probeCudaRuntime(f.executable,{tempRoot:blocked,diagnosticsRoot:logs,run:async()=>{runs++;return JSON.stringify(valid);}}),error=>error instanceof AccelerationError&&!error.message.includes(blocked)&&!error.message.includes('private-technical')&&error.details?.cause.includes('private-technical')===true);
 assert.equal(runs,0);const files=await import('node:fs/promises').then(fs=>fs.readdir(logs));assert.equal(files.length,1);const log=JSON.parse(await readFile(path.join(logs,files[0]!),'utf8'));assert.equal(log.stage,'cuda-probe');assert(log.cause.includes('private-technical-folder.txt'));
});


test('preference write denial is sanitized while original cause is logged and unknown existing files are preserved',async t=>{
 const f=await fixture();t.after(()=>cleanup(f.root));const logs=path.join(f.root,'logs'),technical='C:\\private-tech-path\\selection.tmp';
 await assert.rejects(persistAccelerationPreference(f.root,'cuda',{diagnosticsRoot:logs,write:async()=>{throw Object.assign(new Error('EACCES denied '+technical),{code:'EACCES'});}}),error=>error instanceof AccelerationError&&error.code==='preference'&&!error.message.includes('private-tech-path')&&!error.message.includes('EACCES')&&error.message.includes('可寫入')&&error.details?.cause.includes('private-tech-path')===true);
 const files=await import('node:fs/promises').then(fs=>fs.readdir(logs));const log=JSON.parse(await readFile(path.join(logs,files[0]!),'utf8'));assert.equal(log.stage,'save-selection');assert.equal(log.code,'EACCES');assert(log.cause.includes('private-tech-path'));
 const preference=path.join(f.root,'acceleration-selection.json');await writeFile(preference,'a private unknown file');await assert.rejects(persistAccelerationPreference(f.root,'cpu',{diagnosticsRoot:logs}));assert.equal(await readFile(preference,'utf8'),'a private unknown file');
});
