import {contextBridge,ipcRenderer} from 'electron';
import type {Action,AvatarDocument,BelkaBridge,OutputSettings,OutputStatus,SetupSnapshot} from './shared.js';
const listen=<T>(channel:string,listener:(value:T)=>void):(()=>void)=>{const handler=(_event:Electron.IpcRendererEvent,value:T):void=>listener(value);ipcRenderer.on(channel,handler);return()=>ipcRenderer.removeListener(channel,handler);};
const api:BelkaBridge={
 environment:()=>ipcRenderer.invoke('environment'),clock:()=>ipcRenderer.invoke('clock'),restoreAvatar:()=>ipcRenderer.invoke('avatar:restore'),
 selectPhoto:()=>ipcRenderer.invoke('photo:select'),markPhotoNeedsRepair:required=>ipcRenderer.invoke('photo:mark-repair',required),saveCanonical:bytes=>ipcRenderer.invoke('photo:cache',bytes),
 setAvatar:(doc:AvatarDocument)=>ipcRenderer.invoke('avatar:set',doc),startOutput:(settings:OutputSettings)=>ipcRenderer.invoke('output:start',settings),stopOutput:()=>ipcRenderer.invoke('output:stop'),
 action:action=>ipcRenderer.send('action',action),
 onAction:listener=>listen<{action:Action;atSeconds:number}>('action',event=>listener(event.action,event.atSeconds)),
 onOutputStatus:listener=>listen<OutputStatus>('output:status',listener),configureShortcuts:mapping=>ipcRenderer.invoke('shortcuts',mapping),
 openSetup:()=>ipcRenderer.invoke('setup:open'),setupStatus:()=>ipcRenderer.invoke('setup:status'),downloadSetup:()=>ipcRenderer.invoke('setup:download'),launchSetup:()=>ipcRenderer.invoke('setup:launch'),onSetupProgress:listener=>listen<SetupSnapshot>('setup:progress',listener),getOutputDocument:()=>ipcRenderer.invoke('output:document'),
 outputReady:()=>{const rect=document.getElementById('preview')!.getBoundingClientRect();ipcRenderer.send('output:ready',{width:innerWidth,height:innerHeight,frameWidth:rect.width,frameHeight:rect.height,x:rect.x,y:rect.y,dpr:devicePixelRatio});},outputError:message=>ipcRenderer.send('output:error',message),
 reportAssetIssue:issue=>ipcRenderer.invoke('assets:report-issue',issue),copyInstructions:()=>ipcRenderer.invoke('assets:copy-instructions'),exportWorkPackage:()=>ipcRenderer.invoke('assets:export'),
 importWorkPackage:()=>ipcRenderer.invoke('assets:import'),importAssetFiles:files=>ipcRenderer.invoke('assets:import-files',files)
};contextBridge.exposeInMainWorld('belka',api);
