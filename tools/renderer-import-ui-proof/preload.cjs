const {contextBridge,ipcRenderer}=require('electron');
const data=ipcRenderer.sendSync('ui-fixture:init');
const calls=[],listeners={action:[],epoch:[],status:[],motion:[],setup:[]};
let exportCancelled=false;
const log=(name,details={})=>calls.push({name,...details});
const listen=(kind,fn)=>{listeners[kind].push(fn);return()=>{listeners[kind]=listeners[kind].filter(value=>value!==fn);};};
const forbidden=name=>async()=>{log(name,{forbidden:true});throw new Error('Offline UI fixture forbids '+name);};
const setup={state:'unsupported',backend:null,cameraName:'OFFLINE UI FIXTURE',message:'Offline UI fixture: camera unavailable',canInstall:false};
const api={
 environment:async()=>({platform:'win32',arch:'x64',appVersion:'offline-import-ui-fixture',electronVersion:process.versions.electron,modelsReady:true,helperReady:false,cameraBackend:null}),
 clock:async()=>performance.now()/1000,restoreAvatar:async()=>{log('restoreAvatar',{mocked:true,scenario:data.scenario});return data.scenario==='restore'?{kind:'clips',motionBundle:data.bundle,source:data.bundle.manifest.source,sourceLabel:'Mock restored bundle: supplied smile photo',warnings:[]}:null;},
 selectPhoto:async()=>{log('selectPhoto',{mocked:true});return{name:'user-provided-local-photo.png',bytes:new Uint8Array(data.photo)};},
 saveCanonical:async bytes=>{const result=await ipcRenderer.invoke('ui-fixture:canonical',bytes);log('saveCanonical',{...result,mocked:true});return result;},
 markPhotoNeedsRepair:async(required,sourceSha256)=>{log('markPhotoNeedsRepair',{required,sourceSha256,mocked:true});await ipcRenderer.invoke('ui-fixture:repair',required,sourceSha256);},
 prepareMotion:forbidden('prepareMotion'),cancelMotion:forbidden('cancelMotion'),onMotionProgress:fn=>listen('motion',fn),
 importMotionPackage:async()=>{log('importMotionPackage',{mocked:true,bundleValidation:false});await ipcRenderer.invoke('ui-fixture:mock-motion');return data.bundle;},exportMotionPackage:forbidden('exportMotionPackage'),setAvatar:forbidden('setAvatar'),
 startOutput:forbidden('startOutput'),stopOutput:forbidden('stopOutput'),action:name=>log('action',{forbidden:true,action:name}),onAction:fn=>listen('action',fn),
 onMotionEpoch:fn=>listen('epoch',fn),onOutputStatus:fn=>listen('status',fn),
 configureShortcuts:async mapping=>{log('configureShortcuts',{mapping:mapping?{...mapping}:null,osRegistration:false});return[];},
 setupStatus:async()=>setup,launchSetup:forbidden('launchSetup'),onSetupProgress:fn=>listen('setup',fn),
 getOutputDocument:forbidden('getOutputDocument'),outputReady:()=>log('outputReady',{forbidden:true}),outputError:message=>log('outputError',{forbidden:true,message}),
 reportAssetIssue:forbidden('reportAssetIssue'),
 copyInstructions:async()=>{log('copyInstructions',{mocked:true,clipboardWritten:false});},
 exportWorkPackage:async()=>{log('exportWorkPackage',{mocked:true,cancelled:exportCancelled,fileWritten:false});return exportCancelled?null:'mock-photo-repair.zip';},
 importWorkPackage:async()=>{log('importWorkPackage',{mocked:true,generatedByAI:false,fileValidation:false});return{portrait:new Uint8Array(data.photo),sourceLabel:'Mock AI result retaining original smile',warnings:['Renderer route mock; not an AI repair or validated generated bundle.'],originalSource:data.bundle.manifest.source};},importAssetFiles:forbidden('importAssetFiles')
};
contextBridge.exposeInMainWorld('belka',api);
contextBridge.exposeInMainWorld('__uiFixtureBridge',{
 state:()=>({calls:[...calls]}),setExportCancelled:value=>{exportCancelled=Boolean(value);}
});
