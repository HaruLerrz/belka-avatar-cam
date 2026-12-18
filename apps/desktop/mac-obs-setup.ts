import {app,ipcMain,shell,type BrowserWindow,type IpcMainInvokeEvent} from 'electron';
import {execFile} from 'node:child_process';
import {lstat} from 'node:fs/promises';
import path from 'node:path';
import {promisify} from 'node:util';
import {registerOBSSetup,type OBSInstallerService,type OBSSetupSnapshot} from './obs-setup.js';
import {inspectMacOBSHosts} from './mac-obs-host.js';
import {macCameraApprovalLocation,type MacOBSGuideState} from './mac-obs-guide.js';
import type {CameraSetupSnapshot} from './camera-backend.js';
const run=promisify(execFile),CHANNELS=['setup:status','setup:activate','setup:manage','setup:open-obs','setup:approval','setup:cancel'] as const;
export interface MacOBSSetupOptions {getWindow:()=>BrowserWindow|null;canChange:()=>boolean;getRuntimePaths:()=>Promise<{pythonPath:string}|null>;helperPath:string}
export interface MacOBSSetupDependencies {
 platform:string;arch:string;getOSVersion:()=>Promise<string>;helperAvailable:()=>Promise<boolean>;
 createInstaller:(onProgress:(value:OBSSetupSnapshot)=>void)=>OBSInstallerService;
 openOBS:()=>Promise<void>;openSettings:()=>Promise<void>;
}
async function openOfficialOBS():Promise<void>{
 const host=await inspectMacOBSHosts(app.getPath('home'));
 if(host.supportedHost&&host.appPath){const candidate=host.appPath;
  await run('/usr/bin/codesign',['--verify','--strict','--verbose=2',candidate],{timeout:30000,maxBuffer:65536,encoding:'utf8'});
  const result=await run('/usr/bin/codesign',['--display','--verbose=4',candidate],{timeout:10000,maxBuffer:65536,encoding:'utf8'});
  if(!/^TeamIdentifier=2MMRE5MTB8$/m.test(result.stderr)||!/^Authority=Developer ID Application:.*(?:Wizards of OBS LLC|OBS Project, LLC)/m.test(result.stderr))throw new Error('無法確認已安裝 OBS 的官方發行者，請重新安裝官方版本。');
  await run('/usr/sbin/spctl',['--assess','--type','execute','--verbose=2',candidate],{timeout:30000,maxBuffer:65536,encoding:'utf8'});
  if(await shell.openPath(candidate))throw new Error('無法開啟 OBS，請到應用程式手動開啟官方 OBS 後重試。');return;
 }
 throw new Error('請先下載並安裝新版官方 OBS，再重新檢查。');
}
/** Darwin-only service. All mutations require a fixed trusted IPC action; inspect never opens a camera. */
export function registerMacOBSSetup(options:MacOBSSetupOptions,injected:Partial<MacOBSSetupDependencies>={}){
 let disposed=false,busy=false,inspection:Promise<CameraSetupSnapshot>|undefined,installerStatus:OBSSetupSnapshot|undefined,osVersion='';
 let snapshot:CameraSetupSnapshot={state:'checking',backend:'obs-cmioextension',cameraName:'OBS Virtual Camera',canInstall:false,message:'正在檢查 Mac 官方鏡頭前置設定；尚未開啟鏡頭。'};
 const deps:MacOBSSetupDependencies={platform:process.platform,arch:process.arch,getOSVersion:async()=>{const value=await run('/usr/bin/sw_vers',['-productVersion'],{timeout:5000,maxBuffer:1024,encoding:'utf8'});return value.stdout.trim();},helperAvailable:async()=>{try{const item=await lstat(options.helperPath);return item.isFile()&&!item.isSymbolicLink()&&item.size>0&&item.size<=1024*1024;}catch{return false;}},createInstaller:onProgress=>registerOBSSetup({getWindow:options.getWindow,registerIPC:false,canChange:options.canChange,onProgress}),openOBS:openOfficialOBS,openSettings:async()=>{if(await shell.openPath('/System/Applications/System Settings.app'))throw new Error('無法開啟系統設定，請依畫面的路徑手動開啟。');},...injected};
 const publish=(next:CameraSetupSnapshot)=>{snapshot=next;if(!disposed){const win=options.getWindow();if(win&&!win.isDestroyed()&&!win.webContents.isDestroyed())win.webContents.send('setup:progress',snapshot);}return snapshot;};
 const installer=deps.createInstaller(value=>{installerStatus=value;const guide=snapshot.details?.macOBS as MacOBSGuideState|undefined;if(guide)publish({...snapshot,state:value.state==='error'?'error':busy?'installing':snapshot.state,message:value.message,details:{...snapshot.details,macOBS:{...guide,installerState:value.state,installerVerified:value.signature?.state==='verified',receivedBytes:value.receivedBytes,totalBytes:value.totalBytes,busy}}});});
 const trusted=(event:IpcMainInvokeEvent)=>{const win=options.getWindow();if(disposed||!win||win.isDestroyed()||event.sender!==win.webContents||event.senderFrame?.url.startsWith('belka://app/')!==true)throw new Error('無效的 Mac 鏡頭設定操作來源。');};
 const changeable=()=>{if(!options.canChange())throw new Error('請先停止鏡頭輸出，再變更 OBS 或系統設定。');if(busy)throw new Error('正在處理上一個設定操作，請完成或取消後再試。');};
 const inspectNow=async():Promise<CameraSetupSnapshot>=>{
  if(deps.platform!=='darwin'||!['arm64','x64'].includes(deps.arch))return publish({...snapshot,state:'unsupported',canInstall:false,message:'此官方鏡頭流程只供 macOS arm64／Intel 使用。'});
  osVersion=await deps.getOSVersion();const major=Number(/^([0-9]+)\./.exec(osVersion)?.[1]);
  if(!Number.isInteger(major)||major<13)return publish({...snapshot,state:'unsupported',canInstall:false,message:'Mac 官方鏡頭需要 macOS 13 或更新版本；此版本不會安裝舊式鏡頭外掛。'});
  installerStatus=await installer.inspect();const host=installerStatus;
  let runtimeReady=false;try{const runtime=await options.getRuntimePaths();runtimeReady=Boolean(runtime&&path.isAbsolute(runtime.pythonPath));}catch{/* A missing verified runtime is not treated as ready. */}
  const helperAvailable=await deps.helperAvailable();const guide:MacOBSGuideState={schemaVersion:1,platform:'darwin',osVersion,supportedOS:true,obsDetected:host.obsDetected,supportedHost:host.supportedHost,hostVersion:host.hostVersion,extensionPresent:host.extensionPresent,cameraRegistration:host.cameraRegistration,runtimeReady,helperAvailable,installerState:host.state,installerVerified:host.signature?.state==='verified',receivedBytes:host.receivedBytes,totalBytes:host.totalBytes,busy};
  let state:CameraSetupSnapshot['state']='not-installed',message='先安裝官方 OBS，再依下方步驟做一次虛擬鏡頭啟用。';
  if(host.supportedHost){state='not-installed';message='OBS 已安裝。請開啟一次 OBS，按 Start Virtual Camera、再按 Stop Virtual Camera，然後關閉 OBS；不需建立場景。';}
  if(host.supportedHost&&host.cameraRegistration==='approval-required'){state='waiting-user-approval';message='OBS 相機延伸功能仍待本人允許。'+macCameraApprovalLocation(osVersion)+'完成後重開 OBS，再回來重新檢查。';}
  if(host.supportedHost&&host.cameraRegistration==='unknown'){message='目前無法讀取鏡頭登記狀態。請依步驟完成 OBS 啟用與系統允許，再按重新檢查；尚未驗證裝置或送幀。';}
  if(host.supportedHost&&host.cameraRegistration==='registered'){state=runtimeReady&&helperAvailable?'ready':'component-missing';message=runtimeReady&&helperAvailable?'鏡頭前置設定已備妥。接著按「開始輸出」，並在會議軟體的個人預覽確認畫面。':'鏡頭元件已找到；請先在上方完成運算元件安裝，再回來重新檢查。';}
  if(host.obsDetected&&!host.supportedHost)message=host.hostVersion&&Number(host.hostVersion.split('.')[0])<30?'已找到較舊的 OBS；請下載新版官方 OBS，安裝後再重新檢查。':'目前無法確認 OBS 含有可用的相機延伸功能；請下載新版官方 OBS，安裝後再重新檢查。';
  return publish({state:busy?'installing':state,backend:'obs-cmioextension',cameraName:'OBS Virtual Camera',message,canInstall:!busy,canManage:false,details:{macOBS:guide,helperReady:false,deviceOpened:false,firstFrame:false,consumerVerified:false}});
 };
 const inspect=():Promise<CameraSetupSnapshot>=>{inspection??=inspectNow().catch(()=>publish({...snapshot,state:'error',canInstall:!busy,message:'無法完整檢查 Mac 鏡頭前置設定，請重新檢查；照片與人物素材保留。'})).finally(()=>{inspection=undefined;});return inspection;};
 const operation=async(action:'next'|'host'|'settings')=>{changeable();const version=await deps.getOSVersion(),major=Number(/^([0-9]+)\./.exec(version)?.[1]);if(deps.platform!=='darwin'||!['arm64','x64'].includes(deps.arch)||!Number.isInteger(major)||major<13)throw new Error('此官方鏡頭設定需要 macOS 13 或更新版本。');changeable();busy=true;let failed:unknown;try{if(action==='settings')await deps.openSettings();else if(action==='host'){const host=await installer.inspect();if(!host.supportedHost)throw new Error('請先下載並安裝新版官方 OBS，再重新檢查。');await deps.openOBS();}else{const status=await installer.inspect();if(status.supportedHost&&status.cameraRegistration==='approval-required')await deps.openSettings();else if(status.supportedHost)await deps.openOBS();else if(status.signature?.state==='verified')await installer.launch();else await installer.download();}}catch(error){failed=error;}finally{busy=false;}
  if(failed){const raw=failed instanceof Error?failed.message:'';const human=/^[\u3400-\u9fff]/u.test(raw)&&raw.length<240&&!/[A-Za-z]:[\\/]|\/Users\/|\.dmg/.test(raw)?raw:'Mac 鏡頭設定尚未完成，請依步驟重試；照片與素材保留。';const guide=snapshot.details?.macOBS as MacOBSGuideState|undefined;publish({...snapshot,state:'error',canInstall:true,message:human,details:{...snapshot.details,...(guide?{macOBS:{...guide,busy:false}}:{})}});throw new Error(human);}
  return inspect();
 };
 ipcMain.handle('setup:status',async event=>{trusted(event);return inspect();});
 ipcMain.handle('setup:activate',async event=>{trusted(event);return operation('next');});
 ipcMain.handle('setup:manage',async event=>{trusted(event);return operation('settings');});
 ipcMain.handle('setup:open-obs',async event=>{trusted(event);return operation('host');});
 ipcMain.handle('setup:approval',async event=>{trusted(event);return operation('settings');});
 ipcMain.handle('setup:cancel',async event=>{trusted(event);if(!options.canChange())throw new Error('請先停止鏡頭輸出。');await installer.cancel();const current=await inspect();return publish({...current,message:'已取消 OBS 下載，照片與人物素材保留；準備好後可再試。'});});
 return {inspect,command:()=>null,dispose:()=>{disposed=true;installer.dispose();for(const channel of CHANNELS)ipcMain.removeHandler(channel);}};
}
