/* Mock-only bridge. It never loads product preload, downloads components or runs ML. */
const {contextBridge,ipcRenderer}=require('electron');
const data=ipcRenderer.sendSync('ui-fixture:init');
const calls=[],listeners={action:[],epoch:[],status:[],motion:[],setup:[],components:[]};
let photoKind='photo',exportCancelled=false,holdCanonical=false,releaseCanonical,canonicalValue,motionJob,componentJob,componentCancelOutcome='reject';
const log=(name,details={})=>{if(calls.length>=400)throw new Error('Fixture bridge call limit exceeded');calls.push({name,...details});};
const listen=(kind,fn)=>{listeners[kind].push(fn);return()=>{listeners[kind]=listeners[kind].filter(value=>value!==fn);};};
const forbidden=name=>async()=>{log(name,{forbidden:true});throw new Error('Offline UI fixture forbids '+name);};
const setup={state:'unsupported',backend:null,cameraName:'OFFLINE UI FIXTURE',message:'Offline UI fixture: camera unavailable',canInstall:false};
const readySnapshot=()=>({ready:data.componentsReady,plan:{...data.componentPlan,ready:data.componentsReady},reason:'Offline fixture; component status is mocked'});
const api={
 storageLocation:async()=>({portable:true,appFolder:'D:\\BelkaAvatarCam',dataPath:'D:\\BelkaAvatarCam\\data'}),openStorageFolder:async target=>{log('openStorageFolder',{target,mocked:true});},manageCamera:forbidden('manageCamera'),
 componentStatus:async()=>{log('componentStatus',{mocked:true,networkUsed:false,ready:data.componentsReady});return readySnapshot();},
 installComponents:async()=>{log('installComponents',{mocked:true,pending:true,downloadExecuted:false});if(componentJob)throw new Error('Fixture component job already pending');return new Promise((resolve,reject)=>{componentJob={resolve,reject};});},
 cancelComponents:async()=>{log('cancelComponents',{mocked:true,returnedReady:componentCancelOutcome==='ready'});if(componentJob){const job=componentJob;componentJob=undefined;if(componentCancelOutcome==='ready'){data.componentsReady=true;job.resolve(readySnapshot());}else job.reject(new Error('受控測試：元件下載已取消，沒有下載實際檔案。'));}},
 onComponentProgress:fn=>listen('components',fn),
 environment:async()=>({platform:'win32',arch:'x64',appVersion:'offline-photo-workflow-fixture',electronVersion:process.versions.electron,modelsReady:true,helperReady:false,cameraBackend:null}),
 clock:async()=>performance.now()/1000,
 restoreAvatar:async()=>{log('restoreAvatar',{mocked:true});return null;},
 selectPhoto:async()=>{log('selectPhoto',{mocked:true,photoKind});const names={photo:'local-expression-source.png',alpha:'synthetic-transparent-source.png',neutral:'public-neutral-source.png'};return{name:names[photoKind],bytes:new Uint8Array(data[photoKind])};},
 saveCanonical:async bytes=>{const result=await ipcRenderer.invoke('ui-fixture:canonical',bytes);canonicalValue=result;log('saveCanonical',{...result,mocked:true,held:holdCanonical});if(holdCanonical)await new Promise(resolve=>{releaseCanonical=resolve;});return result;},
 markPhotoNeedsRepair:async(required,sourceSha256)=>{await ipcRenderer.invoke('ui-fixture:repair',required,sourceSha256);log('markPhotoNeedsRepair',{required,sourceSha256,mocked:true});},
 getAssetInstructions:async()=>{const result=await ipcRenderer.invoke('ui-fixture:instructions');log('getAssetInstructions',{sourceSha256:result.sourceSha256,hasAlpha:result.hasAlpha,mocked:true});return result.text;},
 prepareMotion:async input=>{if(photoKind!=='neutral'||input.sourceSha256!==canonicalValue?.hash||input.landmarks?.length!==478)throw new Error('Mock ML boundary requires the analyzed public neutral source');log('prepareMotion',{mocked:true,pending:true,neuralInference:false,sourceSha256:input.sourceSha256,landmarkCount:input.landmarks.length});if(motionJob)throw new Error('Fixture motion job already pending');return new Promise((resolve,reject)=>{motionJob={resolve,reject};});},
 cancelMotion:async()=>{log('cancelMotion',{mocked:true});if(motionJob){const job=motionJob;motionJob=undefined;job.reject(new Error('受控測試：動態準備已取消，沒有執行神經模型。'));}},
 onMotionProgress:fn=>listen('motion',fn),
 importMotionPackage:forbidden('importMotionPackage'),exportMotionPackage:forbidden('exportMotionPackage'),setAvatar:forbidden('setAvatar'),
 startOutput:forbidden('startOutput'),stopOutput:forbidden('stopOutput'),action:name=>log('action',{forbidden:true,action:name}),onAction:fn=>listen('action',fn),
 onMotionEpoch:fn=>listen('epoch',fn),onOutputStatus:fn=>listen('status',fn),
 configureShortcuts:async mapping=>{log('configureShortcuts',{mapping:mapping?{...mapping}:null,osRegistration:false});return[];},
 setupStatus:async()=>setup,launchSetup:forbidden('launchSetup'),onSetupProgress:fn=>listen('setup',fn),
 getOutputDocument:forbidden('getOutputDocument'),outputReady:()=>log('outputReady',{forbidden:true}),outputError:message=>log('outputError',{forbidden:true,message}),
 reportAssetIssue:forbidden('reportAssetIssue'),
 copyInstructions:async()=>{log('copyInstructions',{mocked:true,clipboardWritten:false});},
 exportWorkPackage:async()=>{log('exportWorkPackage',{mocked:true,cancelled:exportCancelled,fileWritten:false});return exportCancelled?null:'mock-ai-attachments.zip';},
 importWorkPackage:async()=>{log('importWorkPackage',{mocked:true,generatedByAI:false,fileValidation:false});return await ipcRenderer.invoke('ui-fixture:ai-result');},
 importAssetFiles:forbidden('importAssetFiles')
};
contextBridge.exposeInMainWorld('belka',api);
contextBridge.exposeInMainWorld('__uiFixtureBridge',{
 state:()=>({calls:[...calls],motionPending:!!motionJob,componentPending:!!componentJob,componentsReady:data.componentsReady,canonicalWaiting:!!releaseCanonical}),
 setComponentCancelOutcome:value=>{if(!['reject','ready'].includes(value))throw new Error('Invalid component cancellation outcome');componentCancelOutcome=value;},
 setExportCancelled:value=>{exportCancelled=Boolean(value);},
 setPhotoKind:value=>{if(!['photo','alpha','neutral'].includes(value))throw new Error('Invalid local fixture photo kind');photoKind=value;},
 holdCanonical:()=>{holdCanonical=true;},
 releaseCanonical:()=>{holdCanonical=false;const release=releaseCanonical;releaseCanonical=undefined;release?.();},
 emitMotionProgress:value=>{if(!motionJob)throw new Error('No mock motion job is pending');log('mockMotionProgress',{...value,actualWorker:false});for(const listener of listeners.motion)listener(value);},
 emitComponentProgress:value=>{if(!componentJob)throw new Error('No mock component job is pending');log('mockComponentProgress',{...value,actualDownload:false});for(const listener of listeners.components)listener(value);}
});
