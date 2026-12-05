/* Mock-only bridge. It never loads product preload, downloads components or runs ML. */
const {contextBridge,ipcRenderer}=require('electron');
const data=ipcRenderer.sendSync('ui-fixture:init');
const calls=[],listeners={action:[],epoch:[],status:[],motion:[],setup:[],components:[]};
let photoKind='photo',aiResultKind='expression',hasPositiveAiResult=false,exportCancelled=false,holdCanonical=false,releaseCanonical,canonicalValue,motionJob,componentJob,componentCancelOutcome='reject',selection='cpu',accelerationJob,holdAcceleration=false,componentCancelGate,motionCancelGate,holdComponentCancellation=false,holdMotionCancellation=false;
let registeredShortcut=null;
const readyModes={cpu:Boolean(data.componentsReady),cuda:false};
const plans={cpu:data.componentPlan,...(data.gpuAvailable||data.amdOnly?{cuda:data.gpuPlan}:{})};
const log=(name,details={})=>{if(calls.length>=400)throw new Error('Fixture bridge call limit exceeded');calls.push({name,...details});};
const listen=(kind,fn)=>{listeners[kind].push(fn);return()=>{listeners[kind]=listeners[kind].filter(value=>value!==fn);};};
const forbidden=name=>async()=>{log(name,{forbidden:true});throw new Error('Offline UI fixture forbids '+name);};
const setup={state:'unsupported',backend:null,cameraName:'OFFLINE UI FIXTURE',message:'Offline UI fixture: camera unavailable',canInstall:false};
const readySnapshot=(mode=selection)=>({ready:readyModes[mode],plan:{...plans[mode],ready:readyModes[mode]},reason:'Offline fixture; component status is mocked'});
const accelerationSnapshot=()=>({deviceName:data.gpuAvailable?'NVIDIA GeForce RTX 2080':data.amdOnly?'AMD Radeon RX 7800 XT':null,selection,recommended:data.gpuAvailable?'cuda':'cpu',cudaAvailable:Boolean(data.gpuAvailable),reason:data.gpuAvailable?'受控測試：RTX 2080 可用；沒有探測或使用實際顯示卡。':data.amdOnly?'受控測試：偵測到 AMD Radeon RX 7800 XT；本版不支援 AMD 顯示卡加速，可選 CPU，每張照片可能需要數十分鐘。':'受控測試：僅 CPU，每張照片可能需要數十分鐘；沒有執行實際硬體探測。',plans:{cpu:{...plans.cpu,ready:readyModes.cpu},...(plans.cuda?{cuda:{...plans.cuda,ready:readyModes.cuda}}:{})},ready:readyModes[selection]});
const api={
 storageLocation:async()=>({portable:true,appFolder:'D:\\BelkaAvatarCam',dataPath:'D:\\BelkaAvatarCam\\data'}),openStorageFolder:async target=>{log('openStorageFolder',{target,mocked:true});},manageCamera:forbidden('manageCamera'),
 accelerationStatus:async()=>{log('accelerationStatus',{mocked:true,hardwareProbed:false,selection});return accelerationSnapshot();},
 setAcceleration:async mode=>{if(!['cpu','cuda'].includes(mode)||!plans[mode]||mode==='cuda'&&!data.gpuAvailable)throw new Error('Unavailable fixture acceleration mode');if(componentJob||motionJob||accelerationJob)throw new Error('Fixture operation still pending');log('setAcceleration',{mocked:true,mode,pending:holdAcceleration});if(holdAcceleration)return new Promise((resolve,reject)=>{accelerationJob={mode,resolve,reject};});selection=mode;return accelerationSnapshot();},
 componentStatus:async()=>{log('componentStatus',{mocked:true,networkUsed:false,mode:selection,ready:readyModes[selection]});return readySnapshot();},
 installComponents:async mode=>{if(mode!==selection||accelerationJob)throw new Error('Fixture install mode does not match settled selection');log('installComponents',{mocked:true,mode,pending:true,downloadExecuted:false});if(componentJob)throw new Error('Fixture component job already pending');return new Promise((resolve,reject)=>{componentJob={mode,resolve,reject};});},
 cancelComponents:async()=>{log('cancelComponents',{mocked:true,mode:selection,returnedReady:componentCancelOutcome==='ready'});if(holdComponentCancellation)await new Promise(resolve=>{componentCancelGate=resolve;});if(componentJob){const job=componentJob;componentJob=undefined;if(componentCancelOutcome==='ready'){readyModes[job.mode]=true;job.resolve(readySnapshot(job.mode));}else job.reject(new Error('受控測試：元件下載已取消，沒有下載實際檔案。'));}},
 onComponentProgress:fn=>listen('components',fn),
 environment:async()=>({platform:'win32',arch:'x64',appVersion:data.buildIdentity.version,buildHash:data.buildIdentity.buildHash,sourceFingerprint:data.buildIdentity.sourceFingerprint,sourceRevision:data.buildIdentity.sourceRevision,electronVersion:process.versions.electron,modelsReady:true,helperReady:false,cameraBackend:null}),
 clock:async()=>performance.now()/1000,
 restoreAvatar:async()=>{log('restoreAvatar',{mocked:true,restored:Boolean(data.restoredBundle)});return data.restoredBundle?{kind:'clips',motionBundle:data.restoredBundle,source:data.restoredBundle.manifest.source,sourceLabel:'Existing AI-photo bank; text-only fixture restoration',warnings:[],seed:7}:null;},
 selectPhoto:async()=>{log('selectPhoto',{mocked:true,photoKind});const names={photo:'local-expression-source.png',alpha:'synthetic-transparent-source.png',neutral:'AI-generated-webcam-source.png',close:'public-close-framing-source.png'};return{name:names[photoKind],bytes:new Uint8Array(data[photoKind])};},
 saveCanonical:async bytes=>{const result=await ipcRenderer.invoke('ui-fixture:canonical',bytes);canonicalValue=result;log('saveCanonical',{...result,mocked:true,held:holdCanonical});if(holdCanonical)await new Promise(resolve=>{releaseCanonical=resolve;});return result;},
 markPhotoNeedsRepair:async(required,sourceSha256)=>{await ipcRenderer.invoke('ui-fixture:repair',required,sourceSha256);log('markPhotoNeedsRepair',{required,sourceSha256,mocked:true});},
 getAssetInstructions:async()=>{const result=await ipcRenderer.invoke('ui-fixture:instructions');log('getAssetInstructions',{sourceSha256:result.sourceSha256,hasAlpha:result.hasAlpha,mocked:true});return result.text;},
 prepareMotion:async input=>{if((photoKind!=='neutral'&&!hasPositiveAiResult&&!data.restoredBundle)||input.sourceSha256!==canonicalValue?.hash||input.landmarks?.length!==478)throw new Error('Mock ML boundary requires the analyzed AI-photo source');log('prepareMotion',{mocked:true,pending:true,neuralInference:false,mode:selection,sourceSha256:input.sourceSha256,landmarkCount:input.landmarks.length});if(motionJob)throw new Error('Fixture motion job already pending');return new Promise((resolve,reject)=>{motionJob={resolve,reject};});},
 cancelMotion:async()=>{log('cancelMotion',{mocked:true,mode:selection});if(holdMotionCancellation)await new Promise(resolve=>{motionCancelGate=resolve;});if(motionJob){const job=motionJob;motionJob=undefined;job.reject(new Error('受控測試：動態準備已取消，沒有執行神經模型。'));}},
 onMotionProgress:fn=>listen('motion',fn),
 importMotionPackage:forbidden('importMotionPackage'),exportMotionPackage:forbidden('exportMotionPackage'),setAvatar:async document=>{if(!data.restoredBundle||document.kind!=='clips'||document.source.source_sha256!==data.restoredBundle.manifest.source.source_sha256){log('setAvatar',{forbidden:true});throw new Error('Fixture avatar commit is only allowed for its restored private source');}log('setAvatar',{mocked:true,sourceSha256:document.source.source_sha256,clipCount:document.motionBundle.manifest.clips.length});},
 startOutput:forbidden('startOutput'),stopOutput:forbidden('stopOutput'),action:name=>{if(!data.restoredBundle||!['talk','neutral'].includes(name)){log('action',{forbidden:true,action:name});return;}log('action',{mocked:true,action:name,mediaUsed:false});for(const listener of listeners.action)listener(name,performance.now()/1000);},onAction:fn=>listen('action',fn),
 onMotionEpoch:fn=>listen('epoch',fn),onOutputStatus:fn=>listen('status',fn),
 configureShortcuts:async mapping=>{registeredShortcut=mapping?{...mapping}:null;log('configureShortcuts',{mapping:registeredShortcut,osRegistration:false});return[];},
 setupStatus:async()=>setup,launchSetup:forbidden('launchSetup'),onSetupProgress:fn=>listen('setup',fn),
 getOutputDocument:forbidden('getOutputDocument'),outputReady:()=>log('outputReady',{forbidden:true}),outputError:message=>log('outputError',{forbidden:true,message}),
 reportAssetIssue:forbidden('reportAssetIssue'),
 copyInstructions:async()=>{log('copyInstructions',{mocked:true,clipboardWritten:false});},
 exportWorkPackage:async()=>{log('exportWorkPackage',{mocked:true,cancelled:exportCancelled,fileWritten:false});return exportCancelled?null:'mock-ai-attachments.zip';},
 importWorkPackage:async()=>{log('importWorkPackage',{mocked:true,actualSinglePngParser:true,positiveAiResult:aiResultKind==='positive',productIpc:false});const result=await ipcRenderer.invoke('ui-fixture:ai-result',aiResultKind);hasPositiveAiResult=aiResultKind==='positive';return result;},
 importAssetFiles:forbidden('importAssetFiles')
};
contextBridge.exposeInMainWorld('belka',api);
contextBridge.exposeInMainWorld('__uiFixtureBridge',{
 state:()=>({calls:[...calls],registeredShortcut:registeredShortcut?{...registeredShortcut}:null,motionPending:!!motionJob,componentPending:!!componentJob,componentsReady:readyModes[selection],selection,photoKind,hasRestored:Boolean(data.restoredBundle),gpuAvailable:Boolean(data.gpuAvailable),accelerationPending:!!accelerationJob,componentCancelWaiting:!!componentCancelGate,motionCancelWaiting:!!motionCancelGate,canonicalWaiting:!!releaseCanonical}),
 triggerShortcut:name=>{if(!registeredShortcut||!registeredShortcut[name]||!['talk','neutral'].includes(name))throw new Error('Fixture shortcut is not registered');log('mockShortcut',{action:name,osEvent:false});api.action(name);},
 holdAcceleration:()=>{holdAcceleration=true;},releaseAcceleration:()=>{holdAcceleration=false;const job=accelerationJob;accelerationJob=undefined;if(job){selection=job.mode;job.resolve(accelerationSnapshot());}},
 holdComponentCancellation:()=>{holdComponentCancellation=true;},releaseComponentCancellation:()=>{holdComponentCancellation=false;const release=componentCancelGate;componentCancelGate=undefined;release?.();},
 holdMotionCancellation:()=>{holdMotionCancellation=true;},releaseMotionCancellation:()=>{holdMotionCancellation=false;const release=motionCancelGate;motionCancelGate=undefined;release?.();},
 failComponents:message=>{if(!componentJob||typeof message!=='string'||message.length>500||/\.whl|[A-Za-z]:[\\/]/.test(message))throw new Error('Fixture failure must be a bounded sanitized user message');const job=componentJob;componentJob=undefined;log('failComponents',{mocked:true,mode:job.mode,sanitized:true,realFailure:false});job.reject(new Error(message));},
 completeComponents:()=>{if(!componentJob)throw new Error('No fixture install pending');const job=componentJob;componentJob=undefined;readyModes[job.mode]=true;log('completeComponents',{mocked:true,mode:job.mode,actualDownload:false});job.resolve(readySnapshot(job.mode));},
 setComponentCancelOutcome:value=>{if(!['reject','ready'].includes(value))throw new Error('Invalid component cancellation outcome');componentCancelOutcome=value;},
 setAiResultKind:value=>{if(!['expression','positive'].includes(value))throw new Error('Invalid fixture AI result');aiResultKind=value;},
 setExportCancelled:value=>{exportCancelled=Boolean(value);},
 setPhotoKind:value=>{if(!['photo','alpha','neutral','close'].includes(value))throw new Error('Invalid local fixture photo kind');photoKind=value;},
 holdCanonical:()=>{holdCanonical=true;},
 releaseCanonical:()=>{holdCanonical=false;const release=releaseCanonical;releaseCanonical=undefined;release?.();},
 emitMotionProgress:value=>{if(!motionJob)throw new Error('No mock motion job is pending');log('mockMotionProgress',{...value,actualWorker:false});for(const listener of listeners.motion)listener(value);},
 emitComponentProgress:value=>{if(!componentJob)throw new Error('No mock component job is pending');log('mockComponentProgress',{...value,actualDownload:false});for(const listener of listeners.components)listener(value);}
});
