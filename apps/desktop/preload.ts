import {contextBridge,ipcRenderer} from 'electron';
import type {Action,AvatarDocument,BelkaBridge,OutputSettings,OutputStatus,SetupSnapshot} from './shared.js';
const listen=<T>(channel:string,listener:(value:T)=>void):(()=>void)=>{const handler=(_event:Electron.IpcRendererEvent,value:T):void=>listener(value);ipcRenderer.on(channel,handler);return()=>ipcRenderer.removeListener(channel,handler);};
const api:BelkaBridge={
 openController:()=>ipcRenderer.invoke('controller:open'),controllerState:()=>ipcRenderer.invoke('controller:state'),onAim:listener=>listen('controller:aim',listener),onControllerState:listener=>listen('controller:state',listener),onLookControlRequest:listener=>listen('look-control:request',listener),prepareLookControl:input=>ipcRenderer.invoke('motion:look-control',input),prepareSpeaking:input=>ipcRenderer.invoke('motion:speaking',input),
 componentStorage:()=>ipcRenderer.invoke('components:storage'),releaseComponents:target=>ipcRenderer.invoke('components:release',target),onComponentStorageProgress:listener=>listen('components:storage-progress',listener),
 storageLocation:()=>ipcRenderer.invoke('storage:location'),openStorageFolder:target=>ipcRenderer.invoke('storage:open-folder',target),manageCamera:()=>ipcRenderer.invoke('setup:manage'),
 accelerationStatus:()=>ipcRenderer.invoke('acceleration:status'),setAcceleration:mode=>ipcRenderer.invoke('acceleration:select',mode),
 componentStatus:()=>ipcRenderer.invoke('components:status'),installComponents:mode=>ipcRenderer.invoke('components:install',mode),cancelComponents:()=>ipcRenderer.invoke('components:cancel'),onComponentProgress:listener=>listen('components:progress',listener),
 environment:()=>ipcRenderer.invoke('environment'),clock:()=>ipcRenderer.invoke('clock'),restoreAvatar:()=>ipcRenderer.invoke('avatar:restore'),
 prepareMotion:input=>ipcRenderer.invoke('motion:prepare',input),cancelMotion:()=>ipcRenderer.invoke('motion:cancel'),onMotionProgress:listener=>listen('motion:progress',listener),importMotionPackage:()=>ipcRenderer.invoke('motion:import'),exportMotionPackage:()=>ipcRenderer.invoke('motion:export'),
 selectPhoto:()=>ipcRenderer.invoke('photo:select'),markPhotoNeedsRepair:(required,sourceSha256)=>ipcRenderer.invoke('photo:mark-repair',required,sourceSha256),saveCanonical:bytes=>ipcRenderer.invoke('photo:cache',bytes),
 setAvatar:(doc:AvatarDocument)=>ipcRenderer.invoke('avatar:set',doc),startOutput:(settings:OutputSettings)=>ipcRenderer.invoke('output:start',settings),stopOutput:()=>ipcRenderer.invoke('output:stop'),
 action:action=>ipcRenderer.send('action',action),
 onAction:listener=>listen<{action:Action;atSeconds:number}>('action',event=>listener(event.action,event.atSeconds)),
 onMotionEpoch:listener=>listen<number|{atSeconds:number;speakingSince:number|null}>('motion:epoch',value=>typeof value==='number'?listener(value):listener(value.atSeconds,value.speakingSince)),
 onOutputStatus:listener=>listen<OutputStatus>('output:status',listener),configureShortcuts:mapping=>ipcRenderer.invoke('shortcuts',mapping),
 setupStatus:()=>ipcRenderer.invoke('setup:status'),launchSetup:()=>ipcRenderer.invoke('setup:activate'),openOBSHost:()=>ipcRenderer.invoke('setup:open-obs'),openCameraSettings:()=>ipcRenderer.invoke('setup:approval'),cancelCameraSetup:()=>ipcRenderer.invoke('setup:cancel'),onSetupProgress:listener=>listen<SetupSnapshot>('setup:progress',listener),getOutputDocument:()=>ipcRenderer.invoke('output:document'),
 outputReady:()=>{const rect=document.getElementById('preview')!.getBoundingClientRect();ipcRenderer.send('output:ready',{width:innerWidth,height:innerHeight,frameWidth:rect.width,frameHeight:rect.height,x:rect.x,y:rect.y,dpr:devicePixelRatio});},outputError:message=>ipcRenderer.send('output:error',message),
 reportAssetIssue:issue=>ipcRenderer.invoke('assets:report-issue',issue),getAssetInstructions:()=>ipcRenderer.invoke('assets:instructions'),copyInstructions:()=>ipcRenderer.invoke('assets:copy-instructions'),exportWorkPackage:()=>ipcRenderer.invoke('assets:export'),
 importWorkPackage:()=>ipcRenderer.invoke('assets:import'),importAssetFiles:files=>ipcRenderer.invoke('assets:import-files',files)
};contextBridge.exposeInMainWorld('belka',api);
