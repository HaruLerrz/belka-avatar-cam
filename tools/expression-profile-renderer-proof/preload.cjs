const {contextBridge,ipcRenderer}=require('electron');
const listeners=[];ipcRenderer.on('profile-proof:changed',(_event,value)=>{for(const listener of listeners)listener(value);});
const invoke=(name,...args)=>ipcRenderer.invoke('profile-proof:call',name,...args);
contextBridge.exposeInMainWorld('belka',{controllerState:()=>invoke('controller'),onAvatarChanged:listener=>{listeners.push(listener);return()=>{};},acknowledgeAvatarChange:value=>invoke('ack',value),bodyRenderingStatus:value=>invoke('body',value)});
contextBridge.exposeInMainWorld('__profileData',{initial:()=>invoke('initial')});
