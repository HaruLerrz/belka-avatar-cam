import assert from 'node:assert/strict';
import test from 'node:test';
import {buildSync} from 'esbuild';
import {createRequire} from 'node:module';
import {mkdtemp,mkdir,writeFile,readFile,readdir,rm,lstat,realpath} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,relative,isAbsolute} from 'node:path';
import {macCameraApprovalLocation,emptyMacCameraEvidence,nextMacCameraEvidence,macOBSPrimaryLabel,isMacOBSGuideState} from '../../../apps/desktop/mac-obs-guide.js';
import {inspectMacOBSHosts,OBS_CAMERA_EXTENSION,type MacOBSHostReaders} from '../../../apps/desktop/mac-obs-host.js';
import type {OBSSetupSnapshot} from '../../../apps/desktop/obs-setup.js';
const nativeRequire=createRequire(import.meta.url);
const compiled=buildSync({entryPoints:['apps/desktop/mac-obs-setup.ts'],bundle:true,platform:'node',format:'cjs',packages:'external',write:false}).outputFiles[0]!.text;
function fixture(version='15.2'){
 const handlers=new Map<string,(event:any,...args:any[])=>Promise<any>>(),sent:any[]=[],actions:string[]=[];
 const win:any={isDestroyed:()=>false,webContents:{isDestroyed:()=>false,send:(...args:any[])=>sent.push(args)}};
 const electron={app:{on:()=>{},removeListener:()=>{},getPath:()=>'/fixture'},ipcMain:{handle:(key:string,value:any)=>{assert(!handlers.has(key));handlers.set(key,value);},removeHandler:(key:string)=>handlers.delete(key)},shell:{openPath:async()=>{throw new Error('Tests forbid actual native actions');}}};
 const module={exports:{} as any};new Function('require','module','exports',compiled)((name:string)=>name==='electron'?electron:nativeRequire(name),module,module.exports);
 let status:OBSSetupSnapshot={state:'not-downloaded',platform:'darwin',arch:'arm64',version:'33.0.3',installerName:'official.dmg',receivedBytes:0,totalBytes:209590030,sha256:'a'.repeat(64),signature:null,obsDetected:false,supportedHost:false,hostVersion:null,extensionPresent:false,cameraRegistration:'not-found',message:'fixture'};
 let runtime=false,allowed=true,pending=false,onProgress:(value:OBSSetupSnapshot)=>void=()=>{},downloadGate:{resolve:()=>void;reject:(error:Error)=>void}|undefined;
 const service={inspect:async()=>{actions.push('inspect');return {...status};},download:async()=>{actions.push('download');status={...status,state:'downloading'};onProgress(status);if(pending)await new Promise<void>((resolve,reject)=>{downloadGate={resolve,reject};});status={...status,state:'ready',signature:{state:'verified',method:'macOS codesign + Gatekeeper',publisher:'Official fixture'}};onProgress(status);return status;},launch:async()=>{actions.push('installer');return status;},cancel:async()=>{actions.push('cancel');if(downloadGate){const gate=downloadGate;downloadGate=undefined;gate.reject(new Error('下載已取消。'));}},dispose:()=>actions.push('dispose')};
 const controller=module.exports.registerMacOBSSetup({getWindow:()=>win,canChange:()=>allowed,getRuntimePaths:async()=>runtime?{pythonPath:'/fixture/python3'}:null,helperPath:'/fixture/helper.py'},{platform:'darwin',arch:'arm64',getOSVersion:async()=>version,helperAvailable:async()=>true,createInstaller:(listener:any)=>{onProgress=listener;return service;},openOBS:async()=>{actions.push('host');},openSettings:async()=>{actions.push('settings');}});
 const event={sender:win.webContents,senderFrame:{url:'belka://app/index.html'}},invoke=(key:string)=>handlers.get(key)!(event);
 return{handlers,actions,sent,controller,invoke,event,setStatus:(next:Partial<OBSSetupSnapshot>)=>{status={...status,...next};},setRuntime:(value:boolean)=>{runtime=value;},setAllowed:(value:boolean)=>{allowed=value;},holdDownload:()=>{pending=true;},downloadPending:()=>Boolean(downloadGate)};
}

test('Mac inspection is passive and missing official host does not trigger a download or open',async()=>{
 const f=fixture();try{const state=await f.controller.inspect();assert.equal(state.state,'not-installed');assert.equal(state.backend,'obs-cmioextension');assert.equal(f.controller.command(),null);assert.deepEqual(f.actions,['inspect']);assert(isMacOBSGuideState(state.details.macOBS));assert.match(macOBSPrimaryLabel(state.details.macOBS),/210 MB/);assert.equal(state.details.helperReady,false);assert.equal(state.details.firstFrame,false);assert.equal(state.details.consumerVerified,false);}finally{f.controller.dispose();}
});

test('registration plus missing verified runtime is never presented as device-open or first-frame success',async()=>{
 const f=fixture();try{f.setStatus({obsDetected:true,supportedHost:true,hostVersion:'33.0.3',extensionPresent:true,cameraRegistration:'registered'});let state=await f.controller.inspect();assert.equal(state.state,'component-missing');f.setRuntime(true);state=await f.controller.inspect();assert.equal(state.state,'ready');assert.match(state.message,/前置設定已備妥/);assert.match(state.message,/個人預覽確認/);assert.doesNotMatch(state.message,/已開啟鏡頭|已送出/);for(const key of ['helperReady','deviceOpened','firstFrame','consumerVerified'])assert.equal(state.details[key],false);assert(!f.actions.some(action=>['download','host','installer'].includes(action)));}finally{f.controller.dispose();}
});

test('approval and unreadable registration stay distinct; old macOS never invokes the installer',async()=>{
 for(const version of ['13.6','15.2']){const f=fixture(version);try{f.setStatus({obsDetected:true,supportedHost:true,hostVersion:'33.0.3',extensionPresent:true,cameraRegistration:'approval-required'});const state=await f.controller.inspect();assert.equal(state.state,'waiting-user-approval');assert.match(state.message,version==='13.6'?/隱私權與安全性/:/登入項目與延伸功能/);f.setStatus({cameraRegistration:'unknown'});assert.notEqual((await f.controller.inspect()).state,'ready');}finally{f.controller.dispose();}}
 const old=fixture('12.7');try{assert.equal((await old.controller.inspect()).state,'unsupported');await assert.rejects(old.invoke('setup:activate'),/macOS 13/);assert.deepEqual(old.actions,[]);}finally{old.controller.dispose();}
});

test('only explicit next actions download, open the verified installer, then open the host without touching profiles',async()=>{
 const f=fixture();try{await f.invoke('setup:activate');assert.equal(f.actions.filter(action=>action==='download').length,1);await f.invoke('setup:activate');assert.equal(f.actions.filter(action=>action==='installer').length,1);f.setStatus({obsDetected:true,supportedHost:true,hostVersion:'33.0.3',extensionPresent:true});await f.invoke('setup:activate');assert.equal(f.actions.filter(action=>action==='host').length,1);await f.invoke('setup:approval');assert.equal(f.actions.filter(action=>action==='settings').length,1);assert(!f.actions.some(action=>/kill|profile|allow|camera-open/.test(action)));}finally{f.controller.dispose();}
});

test('foreign senders and a running output cannot invoke native setup actions',async()=>{
 const f=fixture();try{for(const key of f.handlers.keys())await assert.rejects(f.handlers.get(key)!({...f.event,sender:{}}),/無效/);f.setAllowed(false);for(const key of ['setup:activate','setup:open-obs','setup:approval','setup:manage','setup:cancel'])await assert.rejects(f.invoke(key),/停止/);assert.deepEqual(f.actions,[]);}finally{f.controller.dispose();}
});

test('download cancellation is explicit, keeps the app input, and lets the pending operation finish before retry',async()=>{
 const f=fixture();try{await f.controller.inspect();f.holdDownload();const pending=f.invoke('setup:activate');const rejected=assert.rejects(pending,/取消/);for(let i=0;i<20&&!f.downloadPending();i++)await new Promise(resolve=>setTimeout(resolve,0));assert(f.downloadPending());await assert.rejects(f.invoke('setup:activate'),/上一個/);const cancelled=await f.invoke('setup:cancel');await rejected;assert.match(cancelled.message,/照片與人物素材保留/);assert.equal(cancelled.details.macOBS.busy,false);assert.equal(f.actions.filter(action=>action==='host').length,0);}finally{f.controller.dispose();}
});

test('output evidence advances only on actual typed helper events and never claims a consumer received anything',()=>{
 const initial=emptyMacCameraEvidence();assert.deepEqual(nextMacCameraEvidence(initial,{state:'ready',details:{cameraRegistration:'registered'}}),initial);
 const opened=nextMacCameraEvidence(initial,{state:'starting',details:{backend:'obs',event:'device_opened'}});assert.equal(opened.helperReady,true);assert.equal(opened.deviceOpened,true);assert.equal(opened.firstFrame,false);
 assert.equal(nextMacCameraEvidence(opened,{state:'sending',details:{backend:'obs',event:'first_frame',sentFrames:0}}).firstFrame,false);
 const frame=nextMacCameraEvidence(opened,{state:'sending',details:{publicBackend:'obs-cmioextension',event:'first_frame',sentFrames:1,consumerVerified:true}});assert.equal(frame.firstFrame,true);assert.equal(frame.consumerVerified,false);assert.deepEqual(nextMacCameraEvidence(frame,{state:'stopped'}),initial);
});

test('permission copy separates macOS generations and unknown values do not fabricate success',()=>{
 assert.match(macCameraApprovalLocation('14.6'),/隱私權與安全性/);assert.match(macCameraApprovalLocation('15.0'),/相機延伸功能/);assert.match(macCameraApprovalLocation('26.1'),/登入項目與延伸功能/);assert.match(macCameraApprovalLocation('unknown'),/需要 macOS 13/);assert.equal(isMacOBSGuideState({platform:'darwin',cameraRegistration:'registered'}),false);
});

test('dispose removes only owned setup channels and no subsequent progress is delivered',()=>{
 const f=fixture();f.handlers.set('other:feature',async()=>{});f.controller.dispose();assert.deepEqual([...f.handlers.keys()],['other:feature']);assert.equal(f.actions.filter(action=>action==='dispose').length,1);
});

test('approval-required next action opens only fixed system settings, never the OBS host',async()=>{
 const f=fixture();try{f.setStatus({obsDetected:true,supportedHost:true,hostVersion:'33.0.3',extensionPresent:true,cameraRegistration:'approval-required'});await f.invoke('setup:activate');assert.equal(f.actions.filter(action=>action==='settings').length,1);assert.equal(f.actions.filter(action=>action==='host').length,0);}finally{f.controller.dispose();}
});

test('official downloader preserves legacy/unknown partial files and removes only its newly owned failed transfer',async t=>{
 const temporaryRoot=await realpath(tmpdir()),folder=await mkdtemp(join(temporaryRoot,'BelkaOBSDownloadTest-'));t.after(async()=>{const part=relative(temporaryRoot,folder);assert(!isAbsolute(part)&&/^BelkaOBSDownloadTest-[A-Za-z0-9]+$/.test(part)&&!(await lstat(folder)).isSymbolicLink());await rm(folder,{recursive:true});});
 const electron={app:{getPath:()=>folder,on:()=>{},removeListener:()=>{}},ipcMain:{handle:()=>{},removeHandler:()=>{}},shell:{openPath:async()=>{throw Error('Forbidden real native action');}}};
 const code=buildSync({entryPoints:['apps/desktop/obs-setup.ts'],bundle:true,platform:'node',format:'cjs',packages:'external',write:false}).outputFiles[0]!.text,module={exports:{} as any};new Function('require','module','exports',code)((name:string)=>name==='electron'?electron:nativeRequire(name),module,module.exports);
 const pin=module.exports.OBS_INSTALLERS[process.platform+'-'+process.arch];assert(pin,'local platform installer fixture');const downloadFolder=join(folder,'setup-downloads','obs-33.0.3');await mkdir(downloadFolder,{recursive:true});const legacy=join(downloadFolder,pin.name+'.partial');await writeFile(legacy,'unknown data must survive');
 const originalFetch=globalThis.fetch;let networkCalls=0;globalThis.fetch=(async()=>{networkCalls++;return{ok:true,status:200,url:pin.url,headers:{get:()=>String(pin.size)},body:(async function*(){yield new Uint8Array([1]);})()};}) as any;
 const service=module.exports.registerOBSSetup({getWindow:()=>null,registerIPC:false});try{await assert.rejects(service.download());assert.equal(networkCalls,1);assert.equal(await readFile(legacy,'utf8'),'unknown data must survive');assert.deepEqual(await readdir(downloadFolder),[pin.name+'.partial']);}finally{globalThis.fetch=originalFetch;service.dispose();}
});

function metadataFixture(hosts:Record<string,{version:string|null;extension:boolean}>){
 const versionPaths:string[]=[],entries=new Map<string,{kind:'file'|'directory';size:number}>();
 for(const [app,host]of Object.entries(hosts)){
  entries.set(app,{kind:'directory',size:0});entries.set(app+'/Contents/Info.plist',{kind:'file',size:120});
  if(host.extension){const folder=app+'/Contents/Library/SystemExtensions/'+OBS_CAMERA_EXTENSION+'.systemextension';entries.set(folder,{kind:'directory',size:0});entries.set(folder+'/Contents/Info.plist',{kind:'file',size:120});entries.set(folder+'/Contents/MacOS/'+OBS_CAMERA_EXTENSION,{kind:'file',size:1024});}
 }
 const read:MacOBSHostReaders={entry:async name=>entries.get(name)??null,version:async name=>{versionPaths.push(name);const host=hosts[name.slice(0,-'/Contents/Info.plist'.length)];if(host?.version===null)throw Error('Unreadable plist');return host?.version??'';}};
 return {read,versionPaths,entries};
}
test('fixed host metadata requires OBS 30+ and a real modern extension; unknown is unsupported',async()=>{
 for(const item of [{version:'29.1.3',extension:false,supported:false},{version:'33.0.3',extension:false,supported:false},{version:'30.0.0',extension:true,supported:true},{version:'33.0.3',extension:true,supported:true},{version:null,extension:true,supported:false},{version:'unknown',extension:true,supported:false}]){
  const f=metadataFixture({'/Applications/OBS.app':item}),state=await inspectMacOBSHosts('/Users/fixture',f.read);
  assert.equal(state.obsDetected,true);assert.equal(state.supportedHost,item.supported);assert.equal(state.extensionPresent,item.extension);assert.deepEqual(f.versionPaths,['/Applications/OBS.app/Contents/Info.plist']);
 }
 const empty=metadataFixture({});assert.equal((await inspectMacOBSHosts('/Users/fixture',empty.read)).obsDetected,false);assert.deepEqual(empty.versionPaths,[]);
});
test('an incomplete extension is rejected and a modern user Applications host wins over a legacy system host',async()=>{
 const first=metadataFixture({'/Applications/OBS.app':{version:'33.0.3',extension:true}});first.entries.delete('/Applications/OBS.app/Contents/Library/SystemExtensions/'+OBS_CAMERA_EXTENSION+'.systemextension/Contents/MacOS/'+OBS_CAMERA_EXTENSION);assert.equal((await inspectMacOBSHosts('/Users/fixture',first.read)).supportedHost,false);
 const both=metadataFixture({'/Applications/OBS.app':{version:'29.1.3',extension:false},'/Users/fixture/Applications/OBS.app':{version:'33.0.3',extension:true}}),state=await inspectMacOBSHosts('/Users/fixture',both.read);assert.equal(state.supportedHost,true);assert.equal(state.appPath,'/Users/fixture/Applications/OBS.app');
});
test('legacy, incomplete and unknown hosts offer an explicit upgrade even with stale registered-extension evidence',async()=>{
 for(const item of [{hostVersion:'29.1.3',extensionPresent:false},{hostVersion:'33.0.3',extensionPresent:false},{hostVersion:null,extensionPresent:true}]){
  const f=fixture();try{f.setStatus({obsDetected:true,supportedHost:false,cameraRegistration:'registered',...item});f.setRuntime(true);const state=await f.controller.inspect();assert.equal(state.state,'not-installed');assert.match(state.message,/下載新版官方 OBS/);assert.match(macOBSPrimaryLabel(state.details.macOBS),/下載新版官方 OBS/);assert.deepEqual(f.actions,['inspect']);await assert.rejects(f.invoke('setup:open-obs'),/新版官方 OBS/);assert(!f.actions.includes('host'));await f.invoke('setup:activate');assert(f.actions.includes('download'));assert(!f.actions.includes('host'));await f.invoke('setup:activate');assert(f.actions.includes('installer'));assert(!f.actions.includes('host'));}finally{f.controller.dispose();}
 }
});
