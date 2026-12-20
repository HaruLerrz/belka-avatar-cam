import {contextBridge,ipcRenderer} from 'electron';
import type {ControllerBridge,ControllerState,AppPreferences} from './shared.js';
const api:ControllerBridge={
 frameDetails:(session,generation)=>ipcRenderer.invoke('framing:details',session,generation),
 frameCommand:(session,generation,input)=>ipcRenderer.invoke('framing:command',session,generation,input),
 editShot:(session,generation,input)=>ipcRenderer.invoke('framing:edit',session,generation,input),
 onFrameInterrupted:listener=>{
  const handler=()=>listener();
  ipcRenderer.on('framing:interrupt',handler);
  return()=>ipcRenderer.removeListener('framing:interrupt',handler);
 },
 onFrameMove:listener=>{
  const handler=(_event:Electron.IpcRendererEvent,motion:import('../../packages/avatar-core/src/live-framing.js').FrameMotion)=>listener(motion);
  ipcRenderer.on('framing:move',handler);
  return()=>ipcRenderer.removeListener('framing:move',handler);
 },
 getExpressionFamily:()=>ipcRenderer.invoke('expression:family'),selectExpression:level=>ipcRenderer.invoke('expression:select',level),getPreferences:()=>ipcRenderer.invoke('preferences:get'),updatePreferences:patch=>ipcRenderer.invoke('preferences:update',patch),onPreferencesChanged:listener=>{const handler=(_event:Electron.IpcRendererEvent,value:AppPreferences)=>listener(value);ipcRenderer.on('preferences:changed',handler);return()=>ipcRenderer.removeListener('preferences:changed',handler);},state:()=>ipcRenderer.invoke('controller:state'),clock:()=>ipcRenderer.invoke('controller:clock'),setAim:(x,y,session)=>ipcRenderer.invoke('controller:aim',{x,y,session}),holdDirection:(x,y,session)=>ipcRenderer.invoke('controller:hold',{x,y,session}),release:session=>ipcRenderer.invoke('controller:release',session),keepAlive:session=>ipcRenderer.send('controller:keepalive',session),setPinned:pinned=>ipcRenderer.invoke('controller:pin',pinned),setEyesFollowHead:enabled=>ipcRenderer.invoke('controller:eyes-follow',enabled),setBodyLean:(sideways,forward,session)=>ipcRenderer.invoke('controller:body',{sideways,forward,session}),holdBodyLean:(sideways,forward,session)=>ipcRenderer.invoke('controller:body-hold',{sideways,forward,session}),releaseBodyLean:session=>ipcRenderer.invoke('controller:body-release',session),action:action=>ipcRenderer.invoke('controller:action',action),setTalking:talking=>ipcRenderer.invoke('controller:talking',talking),close:()=>ipcRenderer.invoke('controller:close'),prepareDirections:()=>ipcRenderer.invoke('controller:prepare-directions'),prepareCameraGaze:()=>ipcRenderer.invoke('controller:prepare-camera-gaze'),prepareBodyLean:()=>ipcRenderer.invoke('controller:prepare-body'),prepareExpression:()=>ipcRenderer.invoke('controller:prepare-expression'),onState:listener=>{const handler=(_event:Electron.IpcRendererEvent,value:ControllerState)=>listener(value);ipcRenderer.on('controller:state',handler);return()=>ipcRenderer.removeListener('controller:state',handler);}};
contextBridge.exposeInMainWorld('remote',api);
