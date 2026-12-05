const {contextBridge,ipcRenderer}=require('electron');
const data=ipcRenderer.sendSync('native-proof:init');
let time=data.clockSeconds??data.epoch;
const calls=[],listeners={action:[],epoch:[],status:[],motion:[],setup:[],components:[]};
const log=(name,details)=>calls.push({name,time,...details});
const listen=(kind,fn)=>{listeners[kind].push(fn);return()=>{listeners[kind]=listeners[kind].filter(x=>x!==fn);};};
const forbidden=name=>async()=>{log(name,{forbidden:true});throw new Error('Offline fixture forbids '+name);};
const setup={state:'unsupported',backend:null,cameraName:'OFFLINE FIXTURE',message:'Offline renderer fixture: camera unavailable',canInstall:false};
const fixtureCpuPlan={runtimeId:'offline-fixture',target:'win32-x64',manifestSha256:'0'.repeat(64),downloadBytes:789711373,expandedBytes:1395437567,peakDiskBytes:2189343244,sources:[],ready:true,reusedDeveloperRuntime:false};
const acceleration=()=>({deviceName:null,selection:'cpu',recommended:'cpu',cudaAvailable:false,reason:'OFFLINE MOCK: CPU-ready playback fixture only; no runtime or model execution.',plans:{cpu:fixtureCpuPlan},ready:true});
const bridge={
 accelerationStatus:async()=>{log('accelerationStatus',{mocked:true});return acceleration();},setAcceleration:async mode=>{if(mode!=='cpu')throw new Error('Offline fixture supports only the explicit ready CPU mock');log('setAcceleration',{mode,mocked:true});return acceleration();},
 storageLocation:async()=>({portable:true,appFolder:'D:\\BelkaAvatarCam',dataPath:'D:\\BelkaAvatarCam\\data'}),openStorageFolder:forbidden('openStorageFolder'),manageCamera:forbidden('manageCamera'),
 componentStatus:async()=>({ready:true,plan:fixtureCpuPlan}),installComponents:forbidden('installComponents'),cancelComponents:forbidden('cancelComponents'),onComponentProgress:fn=>listen('components',fn),
 environment:async()=>({platform:process.platform,arch:process.arch,appVersion:data.buildIdentity.version,buildHash:data.buildIdentity.buildHash,sourceFingerprint:data.buildIdentity.sourceFingerprint,sourceRevision:data.buildIdentity.sourceRevision,electronVersion:process.versions.electron,modelsReady:true,helperReady:false,cameraBackend:null}),
 clock:async()=>time,restoreAvatar:async()=>{log('restoreAvatar');return data.document;},
 prepareMotion:forbidden('prepareMotion'),cancelMotion:forbidden('cancelMotion'),onMotionProgress:fn=>listen('motion',fn),importMotionPackage:forbidden('importMotionPackage'),
 exportMotionPackage:async()=>{log('exportMotionPackage',{mocked:true});return null;},selectPhoto:forbidden('selectPhoto'),markPhotoNeedsRepair:async(required,sourceSha256)=>{if(sourceSha256!==data.document.source.source_sha256)throw Error('Wrong optional AI source');log('markPhotoNeedsRepair',{required,sourceSha256,mocked:true});},saveCanonical:forbidden('saveCanonical'),
 setAvatar:async doc=>{log('setAvatar',{kind:doc.kind,seed:doc.seed,sourceSha256:doc.source.source_sha256,neutralAnalysis:doc.neutralAnalysis});ipcRenderer.sendSync('native-proof:commit-avatar',{seed:doc.seed,sourceSha256:doc.source.source_sha256,neutralAnalysis:doc.neutralAnalysis});},
 startOutput:async settings=>{log('startOutput',{settings,mocked:true});for(const fn of listeners.status)fn({state:'sending',message:'MOCK ONLY',details:{targetFps:settings.fpsMin}});},
 stopOutput:async()=>{log('stopOutput',{mocked:true});for(const fn of listeners.status)fn({state:'stopped',message:'MOCK ONLY'});},
 action:name=>{log('action',{action:name});for(const fn of listeners.action)fn(name,time);},onAction:fn=>listen('action',fn),
 onMotionEpoch:fn=>{const off=listen('epoch',fn);fn(data.epoch,data.speakingSince??null);return off;},onOutputStatus:fn=>listen('status',fn),
 configureShortcuts:async mapping=>{log('configureShortcuts',{mapping,osRegistration:false});return[];},
 setupStatus:async()=>{log('setupStatus',{mocked:true});return setup;},launchSetup:forbidden('launchSetup'),onSetupProgress:fn=>listen('setup',fn),
 getOutputDocument:async()=>{log('getOutputDocument');return{document:data.document,settings:{quality:data.outputQuality??'clear',bufferMs:0,fpsMin:4,fpsMax:8},fps:data.outputFps??8,motionEpoch:data.epoch,speakingSince:data.speakingSince??null};},
 outputReady:()=>log('outputReady'),outputError:message=>log('outputError',{message}),
 getAssetInstructions:async()=>{log('getAssetInstructions',{mocked:true});return data.instructions;},reportAssetIssue:forbidden('reportAssetIssue'),copyInstructions:async()=>log('copyInstructions',{clipboardWritten:false,mocked:true}),exportWorkPackage:async()=>{log('exportWorkPackage',{fileWritten:false,mocked:true});return 'source.png';},importWorkPackage:forbidden('importWorkPackage'),importAssetFiles:forbidden('importAssetFiles')
};
contextBridge.exposeInMainWorld('belka',bridge);
contextBridge.exposeInMainWorld('__fixtureBridge',{
 info:()=>({epoch:data.epoch,clockSeconds:data.clockSeconds??data.epoch,atlasHashes:data.atlasHashes,sourceMode:data.sourceMode,sourceSha256:data.document.source.source_sha256}),setTime:t=>{time=t;},emitStatus:value=>{for(const fn of listeners.status)fn(value);},
 emitEpoch:(t,speakingSince=null)=>{time=t;for(const fn of listeners.epoch)fn(t,speakingSince);log('epoch',{at:t});},
 emitAction:name=>{for(const fn of listeners.action)fn(name,time);log('bridgeAction',{action:name});},
 state:()=>({sourceMode:data.sourceMode,sourceSha256:data.document.source.source_sha256,calls:[...calls],listenerCounts:Object.fromEntries(Object.entries(listeners).map(([k,v])=>[k,v.length]))})
});
