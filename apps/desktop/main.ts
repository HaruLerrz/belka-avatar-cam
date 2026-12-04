import { app, BrowserWindow, ipcMain, protocol, net, dialog, nativeImage, globalShortcut, powerSaveBlocker } from 'electron';
import { readFile, writeFile, mkdir, access, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash, randomInt } from 'node:crypto';
import { registerAssetWorkflow } from './asset-workflow.js';
import { registerNativeSetup } from './native-setup.js';
import { nativeFilesPresent } from './camera-backend.js';
import { VirtualcamSupervisor } from './virtualcam-supervisor.js';
import { ACTIONS, PRESETS, type Action, type AvatarDocument, type OutputSettings, type OutputStatus } from './shared.js';

protocol.registerSchemesAsPrivileged([{ scheme:'belka', privileges:{ standard:true, secure:true, supportFetchAPI:true, corsEnabled:true, stream:true } }]);
if (process.env.BELKA_TEST_USER_DATA) app.setPath('userData', path.resolve(process.env.BELKA_TEST_USER_DATA));
let mainWindow:BrowserWindow|null=null, outputWindow:BrowserWindow|null=null;
let avatar:AvatarDocument|null=null, outputSettings:OutputSettings={quality:'standard',bufferMs:0,fpsMin:10,fpsMax:18};
let selectedFps=15, generation=0, cancelReady:(()=>void)|undefined, stopPromise:Promise<void>|undefined;
let canonicalSource:{png:Uint8Array;metadata:AvatarDocument['source'];goal?:'eyelids'|'photo-repair'}|null=null;
let nativeSetup:ReturnType<typeof registerNativeSetup>|undefined;
let supervisor:VirtualcamSupervisor|undefined, powerBlock:number|undefined, closing=false, starting=false;
let outputStatus:OutputStatus={state:'stopped',message:'尚未開始輸出'};
const root=app.getAppPath();
const modelRoot=app.isPackaged?path.join(process.resourcesPath,'models'):path.join(root,'local-data','models');
const pythonPath=app.isPackaged?path.join(process.resourcesPath,'python',process.platform==='win32'?'python.exe':'bin/python3')
 : process.env.BELKA_PYTHON??path.join(root,'local-data','runtime',process.platform+'-'+process.arch,'python',process.platform==='win32'?'python.exe':'bin/python3');
const helperPath=app.isPackaged?path.join(process.resourcesPath,'virtualcam','virtualcam_helper.py'):path.join(root,'helpers','virtualcam','virtualcam_helper.py');
const actionSet=new Set<string>(ACTIONS);
const bytes=(value:unknown,max=40*1024*1024):Uint8Array=>{
 if(!(value instanceof Uint8Array)||!value.byteLength||value.byteLength>max)throw new Error('圖片資料大小不合適，請重新選擇照片。');
 return value;
};
const fromMain=(event:Electron.IpcMainInvokeEvent|Electron.IpcMainEvent):void=>{
 if(event.sender!==mainWindow?.webContents||!event.senderFrame?.url.startsWith('belka://app/'))throw new Error('無效的操作來源');
};
const status=(value:OutputStatus):void=>{outputStatus=value;mainWindow?.webContents.send('output:status',value);};
const action=(name:unknown):void=>{
 if(typeof name!=='string'||!actionSet.has(name))return;
 const event={action:name,atSeconds:Number(process.hrtime.bigint()/1000n)/1e6};
 mainWindow?.webContents.send('action',event);outputWindow?.webContents.send('action',event);
};
const validateSettings=(value:OutputSettings):OutputSettings=>{
 if(!value||!Object.hasOwn(PRESETS,value.quality)||![0,100,200].includes(value.bufferMs))throw new Error('請選擇有效的畫質與影像緩衝。');
 if(!Number.isInteger(value.fpsMin)||!Number.isInteger(value.fpsMax)||value.fpsMin<7||value.fpsMax>24||value.fpsMin>value.fpsMax)throw new Error('更新率範圍須介於 7–24 FPS，且下限不可超過上限。');
 return {quality:value.quality,bufferMs:value.bufferMs,fpsMin:value.fpsMin,fpsMax:value.fpsMax};
};
const validateDocument=(value:AvatarDocument):AvatarDocument=>{
 if(!value||typeof value!=='object'||!value.rig||JSON.stringify(value.rig).length>300000||typeof value.sourceLabel!=='string'||value.sourceLabel.length>256||!Number.isInteger(value.seed))throw new Error('人物資料無效，請重新準備照片。');
 if(!value.assets||Object.keys(value.assets).length>32)throw new Error('素材數量不合適。');
 let total=0;
 for(const [name,data]of Object.entries(value.assets)){if(!/^[a-zA-Z0-9_.-]+$/.test(name))throw new Error('素材名稱無效。');total+=bytes(data,20*1024*1024).byteLength;}
 if(total>64*1024*1024)throw new Error('素材太大，請縮小照片後重試。');
 if(!Array.isArray(value.warnings)||value.warnings.length>16||value.warnings.some(x=>typeof x!=='string'||x.length>1000))throw new Error('素材提示無效。');
 if(typeof value.blinkEnabled!=='boolean'||!value.source||!Array.isArray(value.regions)||value.regions.length>4)throw new Error('照片定位資料不完整。');
 if(value.composition){const original=bytes(value.composition.original,20*1024*1024);bytes(value.composition.mask,20*1024*1024);if(createHash('sha256').update(original).digest('hex')!==value.source.source_sha256)throw new Error('照片來源已變更，請重新準備。');}
 return value;
};
async function persistAvatar(document:AvatarDocument):Promise<void>{
 const folder=path.join(app.getPath('userData'),'prepared-avatar');await mkdir(folder,{recursive:true});
 const assets:string[]=[];
 for(const [name,data]of Object.entries(document.assets)){await writeFile(path.join(folder,name),data);assets.push(name);}
 if(document.composition){await writeFile(path.join(folder,'_original.png'),document.composition.original);await writeFile(path.join(folder,'_motion-mask.png'),document.composition.mask);}
 await writeFile(path.join(folder,'manifest.json'),JSON.stringify({rig:document.rig,assets,sourceLabel:document.sourceLabel,warnings:document.warnings,seed:document.seed,source:document.source,regions:document.regions,blinkEnabled:document.blinkEnabled,composition:Boolean(document.composition)}));
}
async function restoreAvatar():Promise<AvatarDocument|null>{
 try{
 const folder=path.join(app.getPath('userData'),'prepared-avatar');
 const raw=await readFile(path.join(folder,'manifest.json'));if(raw.length>350000)return null;
 const meta=JSON.parse(raw.toString()) as {rig:AvatarDocument['rig'];assets:string[];sourceLabel:string;warnings:string[];seed:number;source:AvatarDocument['source'];regions:AvatarDocument['regions'];blinkEnabled:boolean;composition:boolean};
 if(!Array.isArray(meta.assets)||meta.assets.length>32)return null;
 const assets:Record<string,Uint8Array>={};
 for(const name of meta.assets){if(!/^[a-zA-Z0-9_.-]+$/.test(name))return null;assets[name]=await readFile(path.join(folder,name));}
 const doc:AvatarDocument={rig:meta.rig,assets,sourceLabel:meta.sourceLabel,warnings:meta.warnings,seed:meta.seed,source:meta.source,regions:meta.regions,blinkEnabled:meta.blinkEnabled};
 if(meta.composition)doc.composition={original:await readFile(path.join(folder,'_original.png')),mask:await readFile(path.join(folder,'_motion-mask.png'))};
 return validateDocument(doc);
 }catch{return null;}
}
function secureWindow(win:BrowserWindow):void{
 win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
 win.webContents.on('will-navigate',(event,url)=>{if(!url.startsWith('belka://app/'))event.preventDefault();});
 win.webContents.session.setPermissionRequestHandler((_contents,_permission,callback)=>callback(false));
}
function releasePower():void{if(powerBlock!==undefined){if(powerSaveBlocker.isStarted(powerBlock))powerSaveBlocker.stop(powerBlock);powerBlock=undefined;}}
async function stopOutput():Promise<void>{
 if(stopPromise)return stopPromise;
 const stoppedGeneration=++generation;
 status({state:'stopping',message:'正在停止輸出…'});cancelReady?.();cancelReady=undefined;starting=false;
 if(outputWindow&&!outputWindow.isDestroyed())outputWindow.destroy();outputWindow=null;releasePower();
 stopPromise=(async()=>{await supervisor?.stop();if(stoppedGeneration===generation)status({state:'stopped',message:'已停止輸出，鏡頭已釋放'});})().finally(()=>{stopPromise=undefined;});
 return stopPromise;
}
async function startOutput(requested:OutputSettings):Promise<void>{
 if(stopPromise)await stopPromise;
 if(starting||outputWindow)throw new Error('鏡頭正在處理上一個操作，請稍候。');
 if(!avatar)throw new Error('請先選擇照片，完成預覽。');
 const settings=validateSettings(requested);
 const simulate=!app.isPackaged&&process.env.BELKA_SIMULATE==='1';
 const legacy=!app.isPackaged&&process.env.BELKA_CAMERA_BACKEND==='obs';
 let nativeCommand=nativeSetup?.command();
 if(simulate||legacy){if(!existsSync(pythonPath)||!existsSync(helperPath))throw new Error('開發測試所需的 Python 鏡頭元件尚未備妥。');}
 else if(!nativeCommand||!nativeFilesPresent(nativeCommand))throw new Error('這個版本缺少 Belka 原生鏡頭元件，請使用完整安裝包。');
 const current=++generation;starting=true;outputSettings=settings;selectedFps=randomInt(settings.fpsMin,settings.fpsMax+1);
 const ensureCurrent=():void=>{if(current!==generation||closing)throw new Error('已停止啟動鏡頭。');};
 try{
 await supervisor?.stop();ensureCurrent();
 if(!simulate&&!legacy){const setup=await nativeSetup!.inspect();ensureCurrent();if(setup.state!=='ready')throw new Error(setup.message);nativeCommand=nativeSetup!.command();if(!nativeCommand||!nativeFilesPresent(nativeCommand))throw new Error('Belka 鏡頭元件已變更，請重新檢查後再開始。');}
 const launchOptions=simulate||legacy?{pythonPath,helperPath}:{executablePath:nativeCommand!.executablePath,backend:nativeCommand!.backend};
 supervisor=new VirtualcamSupervisor({...launchOptions,simulate,onStatus:value=>{
   if(current!==generation)return;
   status({...value,details:{...value.details,targetFps:selectedFps}});
   if(value.state==='error'){if(outputWindow&&!outputWindow.isDestroyed())outputWindow.destroy();outputWindow=null;releasePower();}
 }});
 status({state:'starting',message:'正在準備鏡頭畫面…',details:{targetFps:selectedFps}});
 const preset={...PRESETS[settings.quality],fps:selectedFps};
 const win=new BrowserWindow({show:false,width:preset.width,height:preset.height,useContentSize:true,frame:false,thickFrame:false,webPreferences:{preload:path.join(root,'dist','preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false,offscreen:true}});
 outputWindow=win;secureWindow(win);win.webContents.setFrameRate(preset.fps);
 let rendererReady=false;
 let viewport:{width:number;height:number;dpr:number}={width:preset.width,height:preset.height,dpr:1};
 const complete=Buffer.alloc(preset.width*preset.height*4,255);
 win.webContents.on('paint',(_event,dirty,image)=>{
   if(!rendererReady||!supervisor||current!==generation)return;
   const size=image.getSize(1),bitmap=image.toBitmap({scaleFactor:1});
   if(size.width===viewport.width&&size.height===viewport.height&&bitmap.length===size.width*size.height*4){
     const cropped=image.crop({x:0,y:0,width:preset.width,height:preset.height}).toBitmap({scaleFactor:1});if(cropped.length!==complete.length)return;cropped.copy(complete);
   }else if(viewport.dpr!==1&&Math.abs(size.width-Math.round(viewport.width*viewport.dpr))<=1&&Math.abs(size.height-Math.round(viewport.height*viewport.dpr))<=1&&bitmap.length===size.width*size.height*4){
     const normalized=nativeImage.createFromBitmap(bitmap,{width:size.width,height:size.height,scaleFactor:1}).resize({width:viewport.width,height:viewport.height});
     const cropped=normalized.crop({x:0,y:0,width:preset.width,height:preset.height}).toBitmap({scaleFactor:1});if(cropped.length!==complete.length)return;cropped.copy(complete);
   }
   else if(size.width===dirty.width&&size.height===dirty.height&&dirty.x>=0&&dirty.y>=0&&dirty.x+dirty.width<=preset.width&&dirty.y+dirty.height<=preset.height&&bitmap.length===dirty.width*dirty.height*4){
     for(let y=0;y<dirty.height;y++)bitmap.copy(complete,((dirty.y+y)*preset.width+dirty.x)*4,y*dirty.width*4,(y+1)*dirty.width*4);
   }else return;
   supervisor.submitFrame(complete,process.hrtime.bigint()/1000n);
 });
 await new Promise<void>((resolve,reject)=>{
   const cleanup=():void=>{clearTimeout(timer);ipcMain.removeListener('output:ready',ready);ipcMain.removeListener('output:error',failed);if(current===generation)cancelReady=undefined;};
   const ready=(event:Electron.IpcMainEvent,metadata:{width:number;height:number;frameWidth:number;frameHeight:number;x:number;y:number;dpr:number}):void=>{
     if(event.sender!==win.webContents)return;
     if(!metadata||!Number.isInteger(metadata.width)||!Number.isInteger(metadata.height)||metadata.width<preset.width||metadata.height<preset.height||metadata.width>preset.width+8||metadata.height>preset.height+8||metadata.frameWidth!==preset.width||metadata.frameHeight!==preset.height||metadata.x!==0||metadata.y!==0||!Number.isFinite(metadata.dpr)||metadata.dpr<0.5||metadata.dpr>4){cleanup();reject(new Error('輸出畫面尺寸不符合設定，請重新啟動程式。'));return;}
     viewport={width:metadata.width,height:metadata.height,dpr:metadata.dpr};cleanup();rendererReady=true;resolve();};
   const failed=(event:Electron.IpcMainEvent,message:unknown):void=>{if(event.sender!==win.webContents)return;cleanup();reject(new Error(typeof message==='string'?message.slice(0,1000):'人物預覽載入失敗'));};
   const timer=setTimeout(()=>{cleanup();reject(new Error('人物預覽準備逾時，請重新選擇照片後再試。'));},20000);
   cancelReady=()=>{cleanup();reject(new Error('已停止啟動鏡頭。'));};
   ipcMain.on('output:ready',ready);ipcMain.on('output:error',failed);
   win.loadURL('belka://app/?output=1').catch(error=>{cleanup();reject(error);});
 });
 ensureCurrent();await supervisor.start({width:preset.width,height:preset.height,fps:selectedFps,bufferMs:settings.bufferMs});ensureCurrent();
 powerBlock=powerSaveBlocker.start('prevent-app-suspension');win.webContents.invalidate();
 }catch(error){
   if(current===generation){await stopOutput();status({state:'error',message:error instanceof Error?error.message:String(error)});}
   throw error;
 }finally{if(current===generation)starting=false;}
}
app.whenReady().then(async()=>{
 protocol.handle('belka',async request=>{
   const url=new URL(request.url);if(url.hostname!=='app'||request.method!=='GET')return new Response('Forbidden',{status:403});
   let relative:string;try{relative=decodeURIComponent(url.pathname);}catch{return new Response('Invalid path',{status:400});}
   let file:string;
   if(relative.startsWith('/models/')){
     const name=relative.slice(8);if(!['face_landmarker.task','selfie_multiclass_256x256.tflite'].includes(name))return new Response('Not found',{status:404});
     file=path.join(modelRoot,name);
   }else{
     const base=path.join(root,'dist','renderer');file=path.resolve(base,'.'+(relative==='/'?'/index.html':relative));
     if(file!==base&&!file.startsWith(base+path.sep))return new Response('Forbidden',{status:403});
   }
   try{await access(file);return await net.fetch(pathToFileURL(file).href);}catch{return new Response('Not found',{status:404});}
 });
 avatar=await restoreAvatar();
 if(avatar?.composition)canonicalSource={png:avatar.composition.original,metadata:avatar.source};
 registerAssetWorkflow({getWindow:()=>mainWindow,getSource:()=>{
   if(!canonicalSource)return null;
   const prepared=avatar?.source.source_sha256===canonicalSource.metadata.source_sha256?avatar:null;
   const eyeMask=prepared?.assets['eye-edit-mask.png'];
   return prepared&&eyeMask&&prepared.composition?{...canonicalSource,regions:prepared.regions.map(({region_id,box,polygon})=>({region_id,box,polygon})),masks:{'eye-edit-mask.png':eyeMask,'motion-mask.png':prepared.composition.mask}}:canonicalSource;
 }});
 nativeSetup=registerNativeSetup({getWindow:()=>mainWindow,canChange:()=>!starting&&!outputWindow,locations:{platform:process.platform,arch:process.arch,packaged:app.isPackaged,root,resourcesPath:process.resourcesPath,...(process.env.ProgramFiles?{programFiles:process.env.ProgramFiles}:{})}});
 ipcMain.handle('clock',event=>{if(event.sender!==mainWindow?.webContents&&event.sender!==outputWindow?.webContents)throw new Error('無效來源');return Number(process.hrtime.bigint()/1000n)/1e6;});
 ipcMain.handle('environment',event=>{fromMain(event);return {platform:process.platform,arch:process.arch,appVersion:app.getVersion(),electronVersion:process.versions.electron,modelsReady:existsSync(path.join(modelRoot,'face_landmarker.task'))&&existsSync(path.join(modelRoot,'selfie_multiclass_256x256.tflite')),helperReady:!app.isPackaged&&(process.env.BELKA_SIMULATE==='1'||process.env.BELKA_CAMERA_BACKEND==='obs')?existsSync(pythonPath)&&existsSync(helperPath):nativeFilesPresent(nativeSetup?.command()??null),cameraBackend:!app.isPackaged&&process.env.BELKA_SIMULATE==='1'?'simulated':nativeSetup?.command()?.backend??null};});
 ipcMain.handle('avatar:restore',event=>{fromMain(event);return avatar;});
 ipcMain.handle('photo:mark-repair',(event,required:unknown)=>{fromMain(event);if(typeof required!=='boolean'||!canonicalSource)throw new Error('請先選擇照片。');canonicalSource={...canonicalSource,goal:required?'photo-repair':'eyelids'};});
 ipcMain.handle('photo:select',async event=>{
   fromMain(event);const result=(!app.isPackaged&&process.env.BELKA_TEST_PHOTO)?{canceled:false,filePaths:[path.resolve(process.env.BELKA_TEST_PHOTO)]}:await dialog.showOpenDialog(mainWindow!,{title:'選擇一張清楚的單人頭肩照片',properties:['openFile'],filters:[{name:'照片',extensions:['png','jpg','jpeg','webp']}]});
   const file=result.filePaths[0];if(result.canceled||!file)return null;
   if((await stat(file)).size>15*1024*1024)throw new Error('照片超過 15 MB，請先縮小後重試。');
   const content=await readFile(file);bytes(content,15*1024*1024);const image=nativeImage.createFromBuffer(content),size=image.getSize();
   if(image.isEmpty()||size.width<128||size.height<128||size.width*size.height>40000000)throw new Error('請選擇至少 128 像素、四千萬像素以內的清楚照片。');
   return {name:path.basename(file),bytes:new Uint8Array(content)};
 });
 ipcMain.handle('photo:cache',async(event,value:unknown)=>{
   fromMain(event);const data=bytes(value,20*1024*1024),image=nativeImage.createFromBuffer(Buffer.from(data)),size=image.getSize();
   if(image.isEmpty()||size.width>2048||size.height>2048)throw new Error('整理後的照片尺寸無效，請重新選擇。');
   const hash=createHash('sha256').update(data).digest('hex'),folder=path.join(app.getPath('userData'),'canonical');await mkdir(folder,{recursive:true});await writeFile(path.join(folder,hash+'.png'),data);
   canonicalSource={png:new Uint8Array(data),metadata:{source_id:'photo-'+hash.slice(0,16),source_sha256:hash,canonical:{width:size.width,height:size.height}}};
   return {hash,width:size.width,height:size.height};
 });
 ipcMain.handle('avatar:set',async(event,document:AvatarDocument)=>{fromMain(event);if(outputWindow||starting)throw new Error('請先停止輸出，再更換照片。');if(canonicalSource&&canonicalSource.metadata.source_sha256!==document.source.source_sha256)throw new Error('照片已更新，請等候目前照片完成準備。');avatar=validateDocument(document);if(avatar.composition)canonicalSource={png:avatar.composition.original,metadata:avatar.source,goal:'eyelids'};await persistAvatar(avatar);});
 ipcMain.handle('output:start',async(event,settings:OutputSettings)=>{fromMain(event);await startOutput(settings);});
 ipcMain.handle('output:stop',async event=>{fromMain(event);await stopOutput();});
 ipcMain.handle('output:document',event=>{if(event.sender!==outputWindow?.webContents||!avatar)throw new Error('沒有已準備的人物');return {document:avatar,settings:outputSettings,fps:selectedFps};});
 ipcMain.on('action',(event,name:unknown)=>{try{fromMain(event);action(name);}catch{/* Ignore untrusted messages. */}});
 ipcMain.handle('shortcuts',(event,mapping:Record<Action,string>|null)=>{
   fromMain(event);globalShortcut.unregisterAll();if(mapping===null)return [];
   if(typeof mapping!=='object'||Object.keys(mapping).length!==ACTIONS.length)throw new Error('請為五個動作填入快捷鍵。');
   const failures:string[]=[];
   for(const name of ACTIONS){
     const accelerator=mapping[name];
     if(typeof accelerator!=='string'||accelerator.length>80||!/^(?=.*(?:Control|Command|Alt))([A-Za-z0-9]+\+)+[A-Za-z0-9]+$/.test(accelerator)){failures.push(name+'：請使用包含 Ctrl、Cmd 或 Alt 的組合鍵');continue;}
     try{if(!globalShortcut.register(accelerator,()=>action(name)))failures.push(name+'：'+accelerator+' 已被其他程式使用');}catch{failures.push(name+'：快捷鍵格式無效');}
   }
   return failures;
 });
 mainWindow=new BrowserWindow({width:1100,height:850,minWidth:540,minHeight:480,show:process.env.BELKA_SMOKE!=='1',title:'Belka Avatar Cam',backgroundColor:'#07080A',webPreferences:{preload:path.join(root,'dist','preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false}});
 secureWindow(mainWindow);mainWindow.on('closed',()=>{mainWindow=null;app.quit();});
 await mainWindow.loadURL('belka://app/');
 if(process.env.BELKA_SMOKE==='1')console.log('BELKA_APP_READY');
}).catch(error=>{console.error(error);app.exit(1);});
app.on('before-quit',event=>{
 globalShortcut.unregisterAll();if(closing)return;event.preventDefault();closing=true;
 void stopOutput().finally(()=>app.quit());
});
