import {startupTimeline} from './startup-timeline.js';
import {createStartupBundleHandoff} from './startup-motion-validation.js';
import {createStartupTask,createWindowFirstStartup,type StartupContext,type StartupSnapshot} from './startup-lifecycle.js';
import {zipSync} from 'fflate';
import {createExpressionFamilyStorage,assertFamilyMember,expressionProfileLevel,type ExpressionFamilyIndex} from './expression-family-storage.js';
import {createAvatarChangeProtocol} from './avatar-change-protocol.js';
import {packExpressionFamilyBackup,unpackExpressionFamilyBackup,EXPRESSION_FAMILY_BACKUP_LIMITS} from './expression-family-backup.js';
import {createPreferencesStore,defaultPreferences} from './preferences.js';
import {createAimTransition,validateAimPoint,type AimTransition} from '../../packages/avatar-core/src/aim-control.js';
import {createLightComponentInstallation} from './light-component-installation.js';
import {createComponentStorage} from './component-storage.js';
import {createComponentInstallation,type ComponentPlan,type ComponentProgress,type ComponentRuntimePaths,type ComponentInstallation} from './component-installation.js';
import {MAX_PHOTO_INPUT_BYTES} from './photo-input.js';
import {decodeRgbaPng,encodeRgbaPng,compositeForegroundRgba} from '../../packages/avatar-core/src/rgba-png.js';
import {createLayeredMotionBundle,createOpaqueMotionReference,convertForegroundAddon,type LayeredMotionSource} from '../../packages/avatar-core/src/layered-motion.js';
import {extractPreparedZip,type WorkflowSource} from '../../packages/avatar-core/src/prepared-bundle.js';
import {createSourceSceneStorage,buildSourceSceneWorkflowReference,validateSourceSceneReference,packSourceSceneProject,unpackSourceSceneProject,SOURCE_SCENE_LIMITS,type SourceSceneDocument,type SourceSceneReference,type SourceSceneInspector} from './source-scene-storage.js';
import {createMotionPreparation} from './motion-preparation.js';
import {createMotionDiagnostics,type MotionFailureContext} from './motion-diagnostics.js';
import {hasSpeaking,hasExpression,hasCurrentExpression,hasLookControl,hasCameraGaze,hasReliableBodyLean,hasForegroundPatches,hasCurrentSpeaking,needsForegroundTextureUpgrade,foregroundTextureStaticThreshold,FOREGROUND_OPAQUE_THRESHOLD} from '../../packages/avatar-core/src/motion-clips.js';
import {hasCurrentCameraMotion} from '../../packages/avatar-core/src/motion-clips.js';
import {importMotionBundle,attachLookControlBundle,attachSpeakingBundle,attachLookCameraBundle,attachExpressionBundle,motionBundleFiles,MOTION_BUNDLE_LIMITS,motionBundleDigest,type MotionBundle,type DecodedMotionPng} from '../../packages/avatar-core/src/motion-bundle.js';
import { app, BrowserWindow, ipcMain, protocol, net, dialog, nativeImage, globalShortcut, powerSaveBlocker, shell, screen } from 'electron';
import { readFile, writeFile, mkdir, access, stat, lstat, rename, unlink, readdir } from 'node:fs/promises';
import { existsSync,createReadStream } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash, randomInt, randomUUID } from 'node:crypto';
import {createLiveFraming} from './live-framing.js';
import {FRAME_KEYS, FRAME_LABELS} from './framing-contract.js';
import {sceneContentRect} from '../../packages/avatar-core/src/scene-view.js';
import { normalizeShortcutAccelerator,shortcutLabel } from './shortcut-labels.js';
import { registerAssetWorkflow } from './asset-workflow.js';
import { registerNativeSetup } from './native-setup.js';
import { storageFolderFor } from './portable-storage.js';
import {configurePlatformStorage} from './mac-portable-storage.js';
import {createMacComponentInstallation} from './mac-component-installation.js';
import {registerMacOBSSetup} from './mac-obs-setup.js';
import {readMacCameraRoute} from './mac-camera-backend.js';
import type {CameraSetupSnapshot,NativeCameraCommand} from './camera-backend.js';
import { formatBuildTitle,validateBuildIdentity,lockBuildTitle } from './build-identity.js';
import { accelerationMode,assertAccelerationIdle,ensureAccelerationNotCancelled,runAccelerationInstallation,persistAccelerationPreference,detectNvidiaAcceleration,probeCudaRuntime,type AccelerationMode,type NvidiaDetection,type CudaProbe } from './acceleration.js';
import { nativeFilesPresent } from './camera-backend.js';
import { VirtualcamSupervisor } from './virtualcam-supervisor.js';
import { ACTIONS, PRESETS, DEFAULT_OUTPUT_SETTINGS, validateOutputSettings, hasCurrentShortcutKeys, hasCurrentNeutralAnalysis, isSourceMetadata, avatarSourcePng, type MeshAvatarDocument, type ClipAvatarDocument, type MotionPreparationInput, type Action, type AvatarDocument, type OutputSettings, type OutputStatus, type ControllerState, type AppPreferences, type PreferencesPatch, type ExpressionFamilyState, type ExpressionFamilyLevel, type ClipAvatarDocument as FamilyAvatarDocument, type AvatarChangeAcknowledgement } from './shared.js';

protocol.registerSchemesAsPrivileged([{ scheme:'belka', privileges:{ standard:true, secure:true, supportFetchAPI:true, corsEnabled:true, stream:true } }]);
// Electron requires sessionData before ready and userData before the instance lock.
startupTimeline.mark('storage-check-start');
const storageLocation=(()=>{try{return configurePlatformStorage(app,{platform:process.platform,packaged:app.isPackaged,exePath:app.getPath('exe'),...(process.env.BELKA_TEST_USER_DATA?{testUserData:process.env.BELKA_TEST_USER_DATA}:{})});}catch(error){dialog.showErrorBox('無法開啟 Belka Avatar Cam',error instanceof Error?error.message:'無法使用程式資料夾，請把完整程式移到本機可寫入的位置。');app.exit(1);throw error;}})();
startupTimeline.mark('storage-check-end');
const ownsApplicationInstance=app.requestSingleInstanceLock();if(!ownsApplicationInstance)app.quit();
const preferenceStore=createPreferencesStore({root:app.getPath('userData')});
const initialPreferences=ownsApplicationInstance?preferenceStore.get().catch(error=>{console.error(error instanceof Error?error.message:'無法讀取偏好設定。');return defaultPreferences();}):Promise.resolve(defaultPreferences());
let preferences=defaultPreferences();
app.on('second-instance',()=>{if(process.env.BELKA_SMOKE!=='1'&&mainWindow&&!mainWindow.isDestroyed()){if(mainWindow.isMinimized())mainWindow.restore();mainWindow.focus();}});
let mainWindow:BrowserWindow|null=null, outputWindow:BrowserWindow|null=null;
let controllerWindow:BrowserWindow|null=null,controllerSession:string|null=null,controllerPinned=true,controllerRevision=0,controllerShortcutReady=false;
let controllerIdentity:ReturnType<typeof validateBuildIdentity>|undefined;
let aimState:AimTransition|null=null,aimOwner:number|null=null,aimLatched=false,aimLease=0,lastAimInput=0;
let lastControllerAction:{name:Action;atSeconds:number}|null=null;
let controllerBounds:Electron.Rectangle|undefined;
const controllerNow=():number=>Number(process.hrtime.bigint()/1000n)/1e6;

let motionReuseCandidate:MotionBundle|undefined;
let motionDiagnosticStore:ReturnType<typeof createMotionDiagnostics>|undefined;
async function reportMotionFailure(error:unknown,context:MotionFailureContext):Promise<Error>{
 motionDiagnosticStore??=createMotionDiagnostics({root:app.getPath('logs')});const diagnostic=await motionDiagnosticStore.capture(error,context);
 if(!diagnostic)return error instanceof Error?error:new Error('製作已取消。');
 try{mainWindow?.webContents.send('motion:progress',{event:'failed',stage:'failed',message:diagnostic.reason,diagnostic});}catch{/* A closed window must not replace the worker's cause. */}return new Error(diagnostic.reason);
}
let avatar:AvatarDocument|null=null, outputSettings:OutputSettings={...DEFAULT_OUTPUT_SETTINGS};
let selectedFps:number=PRESETS[DEFAULT_OUTPUT_SETTINGS.quality].fps, generation=0, cancelReady:(()=>void)|undefined, stopPromise:Promise<void>|undefined;
let canonicalSource:{png:Uint8Array;metadata:AvatarDocument['source'];goal?:'eyelids'|'photo-repair'|'body-layer';needsRepair?:boolean;workflowSource?:WorkflowSource}|null=null;
let motionPreparation:ReturnType<typeof createMotionPreparation>|undefined;let addonPreparation:ReturnType<typeof createMotionPreparation>|undefined;let motionRuntimeConfig:Parameters<typeof createMotionPreparation>[0]|undefined;let motionOperation:AbortController|undefined;
let componentInstallation:ComponentInstallation|undefined,componentInstallBusy=false,componentStorageBusy=false,motionPreparationBusy=false,configuredRuntimeRoot='',configuredDevice:AccelerationMode='cpu';
const componentInstallations:Partial<Record<AccelerationMode,ComponentInstallation>>={};
let selectedAcceleration:AccelerationMode='cpu',selectionBusy=false,selectionExplicit=false;
let componentOperation:{controller:AbortController;service:ComponentInstallation}|undefined;
let componentStorageOperation:Promise<{removedBytes:number}>|undefined;
let nvidia:NvidiaDetection={available:false,deviceName:null,devices:[],reason:'請先檢查 NVIDIA GPU。'};
let cudaProbeCache:{root:string;promise:Promise<CudaProbe>;controller?:AbortController}|undefined;
function configureMotionRuntime(paths:ComponentRuntimePaths,device:AccelerationMode):void{
 if(motionPreparation&&configuredRuntimeRoot===paths.root&&configuredDevice===device)return;
 if(motionPreparationBusy)throw new Error('人物動態製作中，暫時不能更換元件。');
 configuredRuntimeRoot=paths.root;configuredDevice=device;
 motionRuntimeConfig={pythonPath:paths.pythonPath,scriptPath:path.join(root,'dist','native-motion','native_worker.py'),coreRoot:path.dirname(paths.scriptPath),nativeCamera:true,decodedReserveBytes:3686400,sourceRoot:paths.sourceRoot,sourceReceipt:paths.sourceReceipt,modelsRoot:paths.modelsRoot,modelsReceipt:paths.modelsReceipt,workRoot:path.join(app.getPath('userData'),'motion-jobs'),withLookControl:true,withLookCamera:true,...(device==='light'?{engine:'onnx' as const,device:'directml' as const}:{device})};motionPreparation=createMotionPreparation(motionRuntimeConfig);
}
async function verifiedCuda(paths:ComponentRuntimePaths,signal?:AbortSignal):Promise<CudaProbe>{
 const input={expectedCudaBuild:'11.8',tempRoot:path.join(app.getPath('userData'),'motion-jobs','cuda-probe-temp'),diagnosticsRoot:app.getPath('logs')};
 if(signal){try{const result=await probeCudaRuntime(paths.pythonPath,{...input,signal});ensureAccelerationNotCancelled(signal);cudaProbeCache={root:paths.root,promise:Promise.resolve(result)};return result;}catch(error){if(cudaProbeCache?.root===paths.root)cudaProbeCache=undefined;throw error;}}
 if(!cudaProbeCache||cudaProbeCache.root!==paths.root){const controller=new AbortController();const promise=probeCudaRuntime(paths.pythonPath,{...input,signal:controller.signal});cudaProbeCache={root:paths.root,promise,controller};void promise.catch(()=>{if(cudaProbeCache?.promise===promise)cudaProbeCache=undefined;});return promise;}return cudaProbeCache.promise;
}
async function componentSnapshot(verifiedDuringOperation=false):Promise<{ready:boolean;plan:ComponentPlan;reason?:string}>{
 const mode=selectedAcceleration,service=componentInstallations[mode];if(!service)throw new Error(mode==='cuda'?'缺少 NVIDIA GPU 元件清單。請下載完整版本或選擇 CPU。':'找不到適用於此平台的本機 AI 元件。');
 const status=await service.installedReady(),plan=await service.plan();let ready=status.ready,reason=status.reason;
 if(mode==='cuda'){
  if(!nvidia.available){ready=false;reason=nvidia.reason;}
  else if(status.ready&&status.paths&&componentInstallBusy&&!verifiedDuringOperation){ready=false;reason='GPU 元件已安裝，正在完成 CUDA 檢查。';}
  else if(status.ready&&status.paths){try{await verifiedCuda(status.paths);}catch(error){ready=false;reason=error instanceof Error?error.message:String(error);}}
 }
 if(mode!==selectedAcceleration)return componentSnapshot();
 if(ready&&status.paths&&!componentInstallBusy&&!motionPreparationBusy)configureMotionRuntime(status.paths,mode);
 return{ready,plan:{...plan,ready},...(reason?{reason}:{})};
}
interface AccelerationSnapshot {deviceName:string|null;selection:AccelerationMode;recommended:AccelerationMode;cudaAvailable:boolean;reason:string;plans:{cpu:ComponentPlan;cuda?:ComponentPlan;light?:ComponentPlan};ready:boolean}
async function accelerationSnapshot():Promise<AccelerationSnapshot>{
 const cpu=componentInstallations.cpu;if(!cpu)throw new Error('這個平台不支援本機素材準備。');const plans:AccelerationSnapshot['plans']={cpu:await cpu.plan()};try{if(componentInstallations.cuda)plans.cuda=await componentInstallations.cuda.plan();}catch{/* An absent GPU catalog is reported through the selected status, never as CPU fallback. */}
 try{if(componentInstallations.light)plans.light=await componentInstallations.light.plan();}catch{/* The selected status reports a missing light catalog. */}
 let ready=false,reason:string;try{const selected=await componentSnapshot();ready=selected.ready;reason=selected.reason??(selectedAcceleration==='cuda'?'NVIDIA GPU 已通過 CUDA 檢查，可使用 GPU 製作人物動態。':'CPU 元件已備妥。');}catch(error){reason=error instanceof Error?error.message:String(error);}
 if(selectedAcceleration==='cpu')reason='已選原版 CPU。每張照片可能需要數十分鐘。'+(process.platform==='win32'?' 可改選容量較小的輕量模式。':' Mac 版使用 CPU 模式。')+(ready?' CPU 元件已備妥。':' '+reason);
 if(selectedAcceleration==='light')reason='輕量模式：優先使用 Windows 顯示卡，支援 DirectML 的 NVIDIA／AMD／Intel 裝置；首次製作會檢查可用裝置。無法啟用時會說明原因並使用較慢的 CPU。元件包另行安裝，完全在本機製作。'+(ready?' 元件已備妥。':' '+reason);
 return{deviceName:nvidia.deviceName,selection:selectedAcceleration,recommended:componentInstallations.light?'light':nvidia.available?'cuda':'cpu',cudaAvailable:nvidia.available,reason,plans,ready};
}
function canSelectAcceleration():void{assertAccelerationIdle({closing,selectionBusy,installBusy:componentInstallBusy||componentStorageBusy,motionBusy:motionPreparationBusy||Boolean(motionOperation),starting,outputActive:Boolean(outputWindow)});}
async function selectAcceleration(mode:AccelerationMode):Promise<void>{
 if(mode==='cuda'&&!nvidia.available)throw new Error(nvidia.reason);if(!componentInstallations[mode])throw new Error('請從清單選擇此平台可用的製作方式。');await persistAccelerationPreference(app.getPath('userData'),mode,{diagnosticsRoot:app.getPath('logs')});
 selectedAcceleration=mode;selectionExplicit=true;componentInstallation=componentInstallations[mode];motionPreparation=undefined;configuredRuntimeRoot='';cudaProbeCache?.controller?.abort();cudaProbeCache=undefined;
}
async function initializeAcceleration(bootstrapRoot:string):Promise<void>{
 if(process.platform==='darwin'&&['arm64','x64'].includes(process.arch)){
  const cpu=createMacComponentInstallation({arch:process.arch as 'arm64'|'x64',componentsRoot:path.join(app.getPath('userData'),'components'),diagnosticsRoot:app.getPath('logs'),manifestPath:path.join(bootstrapRoot,'runtime-manifest-darwin-'+process.arch+'.json'),installerPath:path.join(bootstrapRoot,'installer-macos.py'),bundledRoot:bootstrapRoot});
  componentInstallations.cpu=cpu;componentInstallation=cpu;selectedAcceleration='cpu';
  nvidia={available:false,deviceName:process.arch==='arm64'?'Apple Silicon':'Intel Mac',devices:[],reason:'Mac 版以 CPU 製作人物動態，無須下載 NVIDIA 元件。'};
  try{await componentSnapshot();}catch(error){console.error('Mac component startup check:',error instanceof Error?error.message:String(error));}return;
 }
 if(process.platform!=='win32'||process.arch!=='x64')return;
 const componentsRoot=path.join(app.getPath('userData'),'components'),cpuManifest=path.join(bootstrapRoot,'runtime-manifest-win32-x64.json');
 const cpu=createComponentInstallation({componentsRoot,diagnosticsRoot:app.getPath('logs'),manifestPath:cpuManifest,installerPath:path.join(bootstrapRoot,'installer.py'),bundledRoot:bootstrapRoot,...(!app.isPackaged?{developerRuntimeRoot:path.join(root,'local-data','motion-runtime','win32-x64')}:{})});componentInstallations.cpu=cpu;
 const cudaManifest=path.join(bootstrapRoot,'runtime-manifest-win32-x64-cuda.json'),cudaInstaller=path.join(bootstrapRoot,'installer-cuda.py');
 if(existsSync(cudaManifest)&&existsSync(cudaInstaller))componentInstallations.cuda=createComponentInstallation({mode:'cuda',componentsRoot,diagnosticsRoot:app.getPath('logs'),manifestPath:cudaManifest,installerPath:cudaInstaller,bundledRoot:bootstrapRoot,reuseRoots:async()=>{const roots:string[]=[],status=await cpu.installedReady();if(status.ready&&status.paths)roots.push(status.paths.root);try{const raw=await readFile(cpuManifest);const digest=createHash('sha256').update(raw).digest('hex').slice(0,24);roots.push(path.join(componentsRoot,'pending-'+digest),path.join(componentsRoot,'downloads-'+digest));}catch{}return roots;}});
 const lightCatalog=path.join(root,'dist','light-motion','component-manifest-win32-x64.json');
 if(existsSync(lightCatalog))componentInstallations.light=createLightComponentInstallation({componentsRoot,catalogPath:lightCatalog,selectArchive:async()=>{
  const operation=componentOperation,cancelled=()=>closing||!operation||componentOperation!==operation||operation.controller.signal.aborted;if(cancelled())return null;
  const catalog=JSON.parse(await readFile(lightCatalog,'utf8')),name=catalog?.archive?.file;if(cancelled())return null;
  if(typeof name!=='string'||path.basename(name)!==name||!/^Belka-Light-[A-Za-z0-9.-]+\.zip$/.test(name))throw new Error('輕量元件清單不完整，請重新取得主程式。');
  for(const folder of new Set([path.dirname(app.getPath('exe')),path.dirname(path.dirname(app.getPath('exe'))),app.getPath('downloads')])){const candidate=path.join(folder,name);try{if(cancelled())return null;const item=await lstat(candidate);if(cancelled())return null;if(!item.isFile()||item.isSymbolicLink()||item.size!==catalog.archive.bytes)continue;const hash=createHash('sha256');for await(const chunk of createReadStream(candidate)){if(cancelled())return null;hash.update(chunk);}if(cancelled())return null;if(hash.digest('hex')===catalog.archive.sha256)return candidate;}catch{/* Preserve incomplete/old copies and let the user select a valid package. */}}
  if(cancelled())return null;const result=await dialog.showOpenDialog(mainWindow!,{title:'選擇一併提供的輕量元件包（不用解壓縮）',defaultPath:path.join(app.getPath('downloads'),name),properties:['openFile'],filters:[{name:'Belka 輕量元件包',extensions:['zip']}]});return cancelled()||result.canceled?null:result.filePaths[0]??null;
 }});
 nvidia=await detectNvidiaAcceleration();selectedAcceleration=componentInstallations.light?'light':nvidia.available?'cuda':'cpu';
 // Existing verified installations remain usable; a fresh computer never silently downloads the large CUDA stack.
 if(componentInstallations.light){if(nvidia.available&&(await componentInstallations.cuda?.installedReady())?.ready)selectedAcceleration='cuda';else if((await cpu.installedReady()).ready)selectedAcceleration='cpu';}
 try{const preference=path.join(app.getPath('userData'),'acceleration-selection.json'),entry=await lstat(preference);if(entry.isFile()&&!entry.isSymbolicLink()&&entry.size<1024){const value=JSON.parse((await readFile(preference)).toString());if(value.schemaVersion===1&&Object.keys(value).sort().join(',')==='mode,schemaVersion'){selectedAcceleration=accelerationMode(value.mode);selectionExplicit=true;}}}catch{/* Missing/malformed preference does not trigger a download or silently replace a stored valid GPU selection. */}
 componentInstallation=componentInstallations[selectedAcceleration];try{await componentSnapshot();}catch(error){console.error('Component startup check:',error instanceof Error?error.message:String(error));}
}
let nativeSetup:{inspect:()=>Promise<CameraSetupSnapshot>;command:()=>NativeCameraCommand|null;dispose?:()=>void}|undefined;
let supervisor:VirtualcamSupervisor|undefined, powerBlock:number|undefined, closing=false, starting=false;
let quitReady=false;
let startupAvatarTask:ReturnType<typeof createStartupTask<AvatarDocument|null>>|undefined;
let startupComponentsTask:ReturnType<typeof createStartupTask<void>>|undefined;
let startupWork:ReturnType<typeof createWindowFirstStartup<AvatarDocument|null,void>>|undefined;
let startupOutputReady=false;
function startupSnapshot():StartupSnapshot{const waiting={run:0,state:'waiting' as const,phase:'waiting' as const,canRetry:false};return{avatar:startupAvatarTask?.snapshot()??waiting,components:startupComponentsTask?.snapshot()??waiting};}
function publishStartup():void{if(!closing&&mainWindow&&!mainWindow.isDestroyed())mainWindow.webContents.send('startup:state',startupSnapshot());}
function startupSender(event:Electron.IpcMainInvokeEvent):void{fromMain(event);if(event.senderFrame!==mainWindow?.webContents.mainFrame)throw new Error('啟動狀態只接受主視窗。');}

const pendingFileWrites=new Set<Promise<void>>();
let canonicalGeneration=0;
let manifestWrites:Promise<void>=Promise.resolve();
let latestPersistence:Promise<void>=Promise.resolve();
let eyesFollowHead=false;
let bodyState:AimTransition|null=null,bodyOwner:number|null=null,bodyLatched=false,bodyLease=0,lastBodyInput=-Infinity;let bodyRendererAvailable:boolean|undefined,bodyRendererReason='';
let motionEpoch=controllerNow(),speakingSince:number|null=null;
let outputStatus:OutputStatus={state:'stopped',message:'輸出已停止'};
const root=app.getAppPath();
const modelRoot=app.isPackaged?path.join(process.resourcesPath,'models'):path.join(root,'local-data','models');
const pythonPath=app.isPackaged?path.join(process.resourcesPath,'python',process.platform==='win32'?'python.exe':'bin/python3')
 : process.env.BELKA_PYTHON??path.join(root,'local-data','runtime',process.platform+'-'+process.arch,'python',process.platform==='win32'?'python.exe':'bin/python3');
const helperPath=app.isPackaged?path.join(process.resourcesPath,'virtualcam','virtualcam_helper.py'):path.join(root,'helpers','virtualcam','virtualcam_helper.py');
const macCameraRoute=process.platform==='darwin'&&['arm64','x64'].includes(process.arch)?readMacCameraRoute(root,app.isPackaged):null;
const macOBS=macCameraRoute?.backend==='obs-cmioextension';
async function macCameraRuntime():Promise<ComponentRuntimePaths|null>{
 await startupWork?.components();
 const state=await componentInstallations.cpu?.installedReady();if(!state?.ready||!state.paths)return null;
 const runtimeHelper=state.paths.cameraHelperPath??helperPath;
 // These two small app-bound files are checked at camera startup, without hashing
 // the entire installed ML runtime. A receipt or matching size alone is not code identity.
 for(const name of ['virtualcam_helper.py','frame_protocol.py']){
  const installed=path.join(path.dirname(runtimeHelper),name),bundled=path.join(path.dirname(helperPath),name);
  const item=await lstat(installed);if(!item.isFile()||item.isSymbolicLink()||item.size>65536)throw new Error('Mac 鏡頭程式不完整，請修復本機元件後重試。');
  const actual=await readFile(installed),expected=await readFile(bundled);
  if(createHash('sha256').update(actual).digest('hex')!==createHash('sha256').update(expected).digest('hex'))throw new Error('Mac 鏡頭程式版本已變更，請修復本機元件後重試。');
 }
 return state.paths;
}
const actionSet=new Set<string>(ACTIONS);
const bytes=(value:unknown,max=40*1024*1024):Uint8Array=>{
 if(!(value instanceof Uint8Array)||!value.byteLength||value.byteLength>max)throw new Error('圖片資料大小不合適，請重新選擇照片。');
 return value;
};
const fromMain=(event:Electron.IpcMainInvokeEvent|Electron.IpcMainEvent):void=>{
 if(closing)throw new Error('程式正在關閉，請等待完成。');
 if(event.sender!==mainWindow?.webContents||!event.senderFrame?.url.startsWith('belka://app/'))throw new Error('無效的操作來源');
};
function preferenceSender(event:Electron.IpcMainInvokeEvent):void{if(event.sender===controllerWindow?.webContents){controllerSender(event);return;}fromMain(event);if(event.senderFrame!==mainWindow?.webContents.mainFrame)throw new Error('無效的偏好設定來源。');}
function applyPreferences(value:AppPreferences,notify=true):void{
 const previous=preferences;preferences=value;controllerPinned=value.controller.pinned;eyesFollowHead=value.controller.eyesFollowHead;
 if(controllerWindow&&!controllerWindow.isDestroyed())controllerWindow.setAlwaysOnTop(controllerPinned);
 if((previous.controller.hold&&!value.controller.hold)||(previous.controller.mode!==value.controller.mode && previous.controller.mode!=='camera' && value.controller.mode!=='camera')){releaseAim(undefined,true);releaseBody(undefined,true);}
 if(!eyesFollowHead&&!controllerSnapshot().cameraGaze)releaseAim(undefined,true);
 if(notify){controlSend('preferences:changed',structuredClone(value));publishController();}
}
async function updatePreferences(patch:PreferencesPatch):Promise<AppPreferences>{if(closing)throw new Error('程式正在關閉，請等待完成。');const value=await preferenceStore.update(patch);applyPreferences(value);return value;}
function controllerSnapshot():ControllerState{return {framing:framing.snapshot(avatar),revision:controllerRevision,session:controllerSession,aim:aimState,speakingSince,lastAction:lastControllerAction,ready:avatar?.kind==='clips'&&hasCurrentCameraMotion(avatar.motionBundle),lookControl:avatar?.kind==='clips'&&hasLookControl(avatar.motionBundle),cameraGaze:avatar?.kind==='clips'&&hasCameraGaze(avatar.motionBundle),eyesFollowHead,expressionReady:avatar?.kind==='clips'&&hasExpression(avatar.motionBundle),expressionCurrent:avatar?.kind==='clips'&&hasCurrentExpression(avatar.motionBundle),expressionLevel:expressionFamilyState().activeLevel,expressionFamily:expressionFamilyState(),body:bodyState,bodyLean:avatar?.kind==='clips'&&hasReliableBodyLean(avatar.motionBundle)&&bodyRendererAvailable!==false,bodyStatus:avatar?.kind==='clips'&&!hasReliableBodyLean(avatar.motionBundle)?'身體姿勢需要透明人物與獨立房間；頭部與說話仍可使用。':bodyRendererReason,busy:closing||familyBusy||avatarChanges.busy||starting||motionPreparationBusy||componentInstallBusy||componentStorageBusy||Boolean(motionOperation),pinned:controllerPinned,visible:Boolean(controllerWindow&&!controllerWindow.isDestroyed()&&controllerWindow.isVisible()),output:outputStatus.state,shortcutLabel:shortcutLabel('CommandOrControl+Alt+0',process.platform),shortcutAvailable:controllerShortcutReady,motionEpoch,buildHash:controllerIdentity?.buildHash??''};}
function controlSend(channel:string,value:unknown):void{for(const window of [mainWindow,outputWindow,controllerWindow])if(window&&!window.isDestroyed())try{window.webContents.send(channel,value);}catch{/* A closed/crashed consumer does not stop other views. */}}
function publishController():ControllerState{controllerRevision++;const snapshot=controllerSnapshot();controlSend('controller:state',snapshot);return snapshot;}
function publishAim():void{if(aimState)controlSend('controller:aim',aimState);publishController();}
function releaseAim(owner?:number,force=false):void{if(owner!==undefined&&aimOwner!==owner)return;if(!force&&aimLatched)return;if(!aimState?.held&&aimOwner===null)return;aimState=createAimTransition(aimState,{atSeconds:controllerNow(),held:false});aimOwner=null;aimLease=0;aimLatched=false;publishAim();}
function controllerSender(event:Electron.IpcMainInvokeEvent|Electron.IpcMainEvent):void{const window=controllerWindow;if(closing||!window||window.isDestroyed()||event.sender!==window.webContents||event.senderFrame!==window.webContents.mainFrame||event.senderFrame.url!=='belka://app/controller.html')throw new Error('無效的小控制窗來源。');}
function controllerReader(event:Electron.IpcMainInvokeEvent):void{if(event.sender===controllerWindow?.webContents){controllerSender(event);return;}if(event.sender===outputWindow?.webContents&&event.senderFrame===outputWindow.webContents.mainFrame&&event.senderFrame.url==='belka://app/?output=1')return;fromMain(event);}
function setControllerAim(event:Electron.IpcMainInvokeEvent,value:unknown,latched=false):ControllerState{controllerSender(event);if(!controllerWindow?.isVisible()||!controllerWindow.isFocused())throw new Error('請先切回人物遙控視窗。');if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).sort().join(',')!=='session,x,y')throw new Error('方向資料不完整。');const input=value as {session:unknown;x:unknown;y:unknown};if(input.session!==controllerSession)throw new Error('小控制窗已更新，請重新開啟。');const snapshot=controllerSnapshot();if(!snapshot.ready||snapshot.busy)throw new Error('請先完成目前照片，並等候正在進行的工作。');if(!snapshot.eyesFollowHead&&!snapshot.cameraGaze)throw new Error('請先準備視線切換，或勾選「眼睛跟著轉頭」。');const point=validateAimPoint({x:input.x,y:snapshot.lookControl?input.y:0});const at=controllerNow();aimOwner=event.sender.id;aimLatched=latched;aimLease=latched?Infinity:at+.65;if(at-lastAimInput<.025&&!latched)return snapshot;lastAimInput=at;if(speakingSince!==null)broadcastAction('neutral',at);lastControllerAction=null;aimState=createAimTransition(aimState,{atSeconds:at,held:true,to:point});publishAim();return controllerSnapshot();}
function releaseBody(owner?:number,force=false):void{if(owner!==undefined&&bodyOwner!==owner)return;if(!force&&bodyLatched)return;if(!bodyState?.held&&bodyOwner===null)return;bodyState=createAimTransition(bodyState,{atSeconds:controllerNow(),held:false});bodyOwner=null;bodyLease=0;bodyLatched=false;publishController();}
function releasePuppet(owner?:number,force=false):void{releaseAim(owner,force);releaseBody(owner,force);}
function setControllerBody(event:Electron.IpcMainInvokeEvent,value:unknown,latched=false):ControllerState{controllerSender(event);if(!controllerWindow?.isVisible()||!controllerWindow.isFocused())throw new Error('請先切回人物遙控視窗。');if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).sort().join(',')!=='forward,session,sideways')throw new Error('身體姿勢資料不完整。');const v=value as {sideways:unknown;forward:unknown;session:unknown};if(v.session!==controllerSession)throw new Error('小控制窗已更新，請重新開啟。');const current=controllerSnapshot();if(!current.ready||current.busy||!current.bodyLean)throw new Error(current.bodyStatus||'請先準備身體姿勢。');const p=validateAimPoint({x:v.sideways,y:v.forward});if(p.y<0)throw new Error('前傾範圍不正確。');const at=controllerNow();bodyOwner=event.sender.id;bodyLatched=latched;bodyLease=latched?Infinity:at+.65;if(at-lastBodyInput<.025&&!latched)return current;lastBodyInput=at;bodyState=createAimTransition(bodyState,{atSeconds:at,held:true,to:p});return publishController();}
async function showController(toggle=false):Promise<ControllerState>{if(controllerWindow&&!controllerWindow.isDestroyed()){if(toggle&&controllerWindow.isVisible()){releasePuppet(controllerWindow.webContents.id,true);controllerWindow.hide();}else{controllerWindow.show();controllerWindow.focus();}return publishController();}
 if(!controllerIdentity)throw new Error('請稍候再開啟小控制窗。');const area=screen.getPrimaryDisplay().workArea,width=Math.min(380,area.width),height=Math.min(654,area.height),saved=controllerBounds;const bounds={width:Math.min(saved?.width??width,area.width),height:Math.min(saved?.height??height,area.height),x:Math.max(area.x,Math.min(saved?.x??area.x+area.width-width-24,area.x+area.width-(saved?.width??width))),y:Math.max(area.y,Math.min(saved?.y??area.y+48,area.y+area.height-(saved?.height??height)))};
 const window=new BrowserWindow({...bounds,minWidth:320,minHeight:460,show:false,title:formatBuildTitle(controllerIdentity),backgroundColor:'#07080A',alwaysOnTop:controllerPinned,autoHideMenuBar:true,webPreferences:{preload:path.join(root,'dist/controller-preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true}});controllerWindow=window;controllerSession=randomUUID();lockBuildTitle(window,controllerIdentity);secureWindow(window);window.webContents.on('will-navigate',(event,url)=>{if(url!=='belka://app/controller.html')event.preventDefault();});const owner=window.webContents.id;
 // Native minimization can leave document.hasFocus() true, including while
 // the pointer is held. Discard only the grab. Keep the last accepted view.
 const interrupt=()=>{
  if(!window.isDestroyed()&&!window.webContents.isDestroyed())window.webContents.send('framing:interrupt');
  releasePuppet(owner);
 };
 window.on('blur',interrupt);
 window.on('minimize',interrupt);
 window.on('hide',()=>{controllerSession=randomUUID();releasePuppet(owner,true);publishController();});window.on('move',()=>{if(!window.isDestroyed())controllerBounds=window.getBounds();});window.on('resize',()=>{if(!window.isDestroyed())controllerBounds=window.getBounds();});window.webContents.on('render-process-gone',()=>{controllerSession=randomUUID();releasePuppet(owner,true);publishController();});window.webContents.on('did-start-navigation',(_event,_url,_inPlace,mainFrame)=>{if(mainFrame){controllerSession=randomUUID();releasePuppet(owner,true);publishController();}});window.on('closed',()=>{releasePuppet(owner,true);if(controllerWindow===window){controllerWindow=null;controllerSession=null;publishController();}});
 await window.loadURL('belka://app/controller.html');if(!window.isDestroyed()&&!closing){window.show();window.focus();}return publishController();}
const controllerLeaseTimer=setInterval(()=>{if(aimOwner!==null&&!aimLatched&&controllerNow()>aimLease)releaseAim(aimOwner,true);if(bodyOwner!==null&&!bodyLatched&&controllerNow()>bodyLease)releaseBody(bodyOwner,true);},200);controllerLeaseTimer.unref();
const status=(value:OutputStatus):void=>{outputStatus=value;mainWindow?.webContents.send('output:status',value);publishController();};
function broadcastAction(name:Action,atSeconds:number):void{speakingSince=name==='talk'?(speakingSince===null?atSeconds:null):null;lastControllerAction={name,atSeconds};controlSend('action',{action:name,atSeconds});publishController();}

const action=(name:unknown):void=>{
 if(typeof name!=='string'||!actionSet.has(name)||starting||familyBusy||avatarChanges.busy||outputStatus.state==='stopping')return;
 if(name==='talk'&&(avatar?.kind!=='clips'||!hasSpeaking(avatar.motionBundle))){status({...outputStatus,message:'這份人物還沒有說話動態，請停止輸出後按「補上說話動態」。'});return;}
 releaseAim(undefined,true);if(name==='neutral')releaseBody(undefined,true);broadcastAction(name as Action,controllerNow());
};
async function saveUserFile(destination:string,data:Uint8Array):Promise<void>{
 if(closing)throw new Error('程式正在關閉，未寫出新檔案。');
 const temporary=path.join(path.dirname(destination),'.Belka-save-'+randomUUID()+'.tmp');
 const operation=(async()=>{await writeFile(temporary,data,{flag:'wx'});await rename(temporary,destination);})();
 pendingFileWrites.add(operation);try{await operation;}finally{pendingFileWrites.delete(operation);}
}
// PNG transport is straight RGBA: nativeImage bitmaps may premultiply soft alpha.
const decodeMotionPng=(png:Uint8Array):DecodedMotionPng=>decodeRgbaPng(png);
const layeredCodecs={decodePng:decodeMotionPng,encodePng:encodeRgbaPng};
interface CheckedMotionLayers {readonly files:LayeredMotionSource;readonly foreground:DecodedMotionPng;readonly background:DecodedMotionPng}
function nativeLayerPng(value:unknown,label:string):Uint8Array{
 const png=bytes(value,32*1024*1024);
 if(png.length<33){throw new Error(label+' PNG 不完整。');}
 const header=new DataView(png.buffer,png.byteOffset,png.byteLength);
 if(header.getUint32(16)!==1280||header.getUint32(20)!==720)throw new Error(label+' 必須先由程式整理為同畫布 1280×720 PNG。');
 return png.slice();
}
function checkedMotionLayers(value:unknown,source:NonNullable<typeof canonicalSource>):CheckedMotionLayers|undefined{
 if(value===undefined)return;
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).sort().join(',')!=='backgroundPng,foregroundPng')throw new Error('人物與房間分層資料不完整。');
 if(source.metadata.canonical.width!==1280||source.metadata.canonical.height!==720)throw new Error('分層來源需要完整 1280×720 畫布。');
 const v=value as {foregroundPng:unknown;backgroundPng:unknown},files={foregroundPng:nativeLayerPng(v.foregroundPng,'透明人物'),backgroundPng:nativeLayerPng(v.backgroundPng,'獨立房間')};
 const foreground=decodeMotionPng(files.foregroundPng),background=decodeMotionPng(files.backgroundPng),composite=decodeMotionPng(source.png);
 if(composite.width!==1280||composite.height!==720)throw new Error('目前合成來源尺寸已改變。');
 let alphaSum=0,min=255,max=0;
 for(let i=0;i<foreground.rgba.length;i+=4){const a=foreground.rgba[i+3]!;alphaSum+=a;min=Math.min(min,a);max=Math.max(max,a);if(a===0&&(foreground.rgba[i]||foreground.rgba[i+1]||foreground.rgba[i+2]))throw new Error('透明人物仍含隱藏背景顏色，請由程式重新整理分層。');if(background.rgba[i+3]!==255||composite.rgba[i+3]!==255)throw new Error('獨立房間及合成來源必須完整不透明。');}
 const coverage=alphaSum/(1280*720*255);if(min!==0||max<250||coverage<.02||coverage>.90)throw new Error('需要真正透明且有實心人物的 PNG，不能使用合照或空白圖。');
 const expected=compositeForegroundRgba(foreground.rgba,background.rgba);
 for(let i=0;i<expected.length;i+=4){const tolerance=foreground.rgba[i+3]===0?0:1;for(let c=0;c<3;c++)if(Math.abs(expected[i+c]!-composite.rgba[i+c]!)>tolerance)throw new Error('人物與房間不是目前照片的同一合成，請重新匯入這組分層圖片。');}
 return{files,foreground,background};
}
function matchingReliableLayers(bundle:MotionBundle,layers:CheckedMotionLayers):boolean{
 if(!hasReliableBodyLean(bundle)||!bundle.neutral||bundle.bodyLean?.version!=='body-layers-v2')return false;
 const oldForeground=decodeMotionPng(bundle.neutral.png).rgba,oldBackground=decodeMotionPng(bundle.bodyLean.background.png).rgba;
 const staticThreshold=foregroundTextureStaticThreshold(bundle.manifest);
 if(oldForeground.length!==layers.foreground.rgba.length||oldBackground.length!==layers.background.rgba.length||!oldBackground.every((v,i)=>v===layers.background.rgba[i]))return false;
 for(let i=0;i<oldForeground.length;i+=4){const a=oldForeground[i+3]!;if(a!==layers.foreground.rgba[i+3])return false;if(a/255<=staticThreshold)for(let c=0;c<3;c++)if(oldForeground[i+c]!==layers.foreground.rgba[i+c])return false;}
 return true;
}
const yieldMotionCommit=():Promise<void>=>new Promise(resolve=>setImmediate(resolve));
const motionFiles=motionBundleFiles;
const scenePngInspector:SourceSceneInspector=png=>{
 const image=nativeImage.createFromBuffer(Buffer.from(png));if(image.isEmpty())throw new Error('原始場景 PNG 無法解碼。');const size=image.getSize(),bitmap=image.toBitmap();if(bitmap.length!==size.width*size.height*4)throw new Error('原始場景像素尺寸不符。');let hasTransparentPixel=false,hasVisiblePixel=false;for(let i=3;i<bitmap.length;i+=4){if(bitmap[i]!==255)hasTransparentPixel=true;if(bitmap[i]!==0)hasVisiblePixel=true;}return{...size,hasTransparentPixel,hasVisiblePixel};
};
const sourceScenes=createSourceSceneStorage({root:path.join(app.getPath('userData'),'source-scenes'),inspectPng:scenePngInspector});
const framing=createLiveFraming({
 root:app.getPath('userData'), now:controllerNow,
 send:motion=>controlSend('framing:move',motion),
 async thumbnail(document){
  const layers=await sourceScenes.get(document.scene!.id);
  if(layers?.kind!=='layers')throw Error('請先在主視窗補齊三張素材。');
  const {width,height}=layers, rect=sceneContentRect(width,height);
  // source.png is the original composite fitted to the model canvas. Strip
  // its padding and metadata before sharing a bounded image with the remote.
  const full=nativeImage.createFromBuffer(Buffer.from(document.motionBundle.sourcePng));
  if(full.getSize().width!==1280||full.getSize().height!==720)throw Error('請重新載入完整人物。');
  const scale=Math.min(1,640/rect.width,480/rect.height);
  const image=full.crop(rect).resize({width:Math.max(1,Math.round(rect.width*scale)),height:Math.max(1,Math.round(rect.height*scale)),quality:'best'}).toJPEG(88);
  return {width,height,image:new Uint8Array(image)};
 }
});
function framingSender(event:Electron.IpcMainInvokeEvent,session:unknown,writing:boolean):void{
 controllerSender(event);
 if(!controllerSession||session!==controllerSession)throw Error('請重新開啟小控制窗。');
 const state=controllerSnapshot();
 if(!state.ready||!state.framing)throw Error('請先在主視窗完成完整人物。');
 if(writing&&(!controllerWindow?.isVisible()||controllerWindow.isMinimized()||!controllerWindow.isFocused()||state.busy||state.output==='stopping'))throw Error('請回到小控制窗，等人物準備好再試。');
}
let activeFamily:ExpressionFamilyIndex|undefined,familyBusy=false,restoredExpressionOverride:ExpressionFamilyLevel|undefined;
const importedFamilyByBank=new Map<string,string>();
const familyStore=createExpressionFamilyStorage({root:path.join(app.getPath('userData'),'prepared-avatar'),persistBank:bundle=>persistMotionBank(path.join(app.getPath('userData'),'prepared-avatar'),bundle),loadBank:folder=>readFamilyBank(folder)});
const avatarChanges=createAvatarChangeProtocol<FamilyAvatarDocument,ControllerState>({consumers:()=>[mainWindow,outputWindow].filter((w):w is BrowserWindow=>Boolean(w&&!w.isDestroyed())).map(w=>({id:w.webContents.id,send:value=>w.webContents.send('avatar:changed',value)})),controller:document=>{const c=controllerSnapshot(),activeLevel=expressionProfileLevel(document.motionBundle);return{...c,expressionLevel:activeLevel,expressionFamily:{...expressionFamilyState(),activeLevel}};},commit:commitFamilyDocument,isClosing:()=>closing,onFinalizing:()=>{if(familyCommitOwner)familyCommitOwner.finalizing=true;if(motionOperation)mainWindow?.webContents.send('motion:progress',{stage:'finalizing',message:'正在保存完整表情，完成前請稍候。'});}});

async function sceneWorkflowSource(id:string,goal:'photo-repair'|'body-layer'):Promise<WorkflowSource>{
 const scene=await sourceScenes.get(id);if(!scene)throw new Error('原始完整場景不存在，目前只能使用已裁畫面。');
 return buildSourceSceneWorkflowReference(scene,goal,{inspect:scenePngInspector,resize:(png,width,height)=>new Uint8Array(nativeImage.createFromBuffer(Buffer.from(png)).resize({width,height,quality:'best'}).toPNG()),composite:(foreground,background,width,height)=>{const f=decodeMotionPng(foreground),b=decodeMotionPng(background);return encodeRgbaPng({width,height,rgba:Uint8Array.from(compositeForegroundRgba(f.rgba,b.rgba))});}});
}
async function requireCompleteSourceScene(reference:unknown):Promise<SourceSceneReference>{if(!await sourceScenes.hasComplete(reference))throw new Error('請先完成完整場景與分層：確認全景，再從同一張圖取得透明人物與空房間。');return validateSourceSceneReference(reference);}
async function restoredScene(value:unknown):Promise<{scene?:SourceSceneReference;warning?:string}>{
 if(value===undefined)return{warning:'請先確認完整場景，再匯入透明人物與空房間。合計需要三張圖。'};let scene:SourceSceneReference;try{scene=validateSourceSceneReference(value);}catch{return{warning:'原始全景參照無效；目前只保留已裁好的畫面，可繼續播放。'};}try{if(!await sourceScenes.get(scene.id))throw new Error('missing');if(!await sourceScenes.hasComplete(scene))return{scene,warning:'請先確認完整場景，再匯入透明人物與空房間。合計需要三張圖。'};return{scene};}catch{return{scene,warning:'原始全景無法讀取；目前只保留已裁好的畫面，可繼續播放；完整備份需先找回原圖。'};}
}
const startupBundleHandoff=createStartupBundleHandoff(decodeMotionPng);
const validateDocument=(value:AvatarDocument):AvatarDocument=>{
 if(!value||typeof value!=='object'||typeof value.sourceLabel!=='string'||value.sourceLabel.length>256||!Number.isInteger(value.seed))throw new Error('人物資料無效，請重新準備照片。');
 if(!Array.isArray(value.warnings)||value.warnings.length>16||value.warnings.some(x=>typeof x!=='string'||x.length>1000))throw new Error('素材提示無效。');
 if(!isSourceMetadata(value.source)||(value.derivedFrom!==undefined&&!isSourceMetadata(value.derivedFrom)))throw new Error('照片來源關聯不完整，請重新準備。');
 if(value.expressionFamilyId!==undefined&&(typeof value.expressionFamilyId!=='string'||!/^[a-f0-9]{64}$/.test(value.expressionFamilyId)))throw new Error('表情家族參照不正確。');
 if(value.scene!==undefined)value={...value,scene:validateSourceSceneReference(value.scene)};
 if(value.neutralAnalysis&&JSON.stringify(value.neutralAnalysis).length>2000)throw new Error('表情分析資料無效，請重新分析。');
 if(value.kind==='clips')return {...value,motionBundle:startupBundleHandoff.take(value.motionBundle,value.source)??importMotionBundle(motionFiles(value.motionBundle),{decodePng:decodeMotionPng,expectedSource:value.source})};
 if(!value.rig||JSON.stringify(value.rig).length>300000||!value.assets||Object.keys(value.assets).length>32)throw new Error('舊人物素材資料不完整。');
 let total=0;for(const[name,data]of Object.entries(value.assets)){if(!/^[a-zA-Z0-9_.-]+$/.test(name))throw new Error('素材名稱無效。');total+=bytes(data,20*1024*1024).byteLength;}
 if(total>64*1024*1024)throw new Error('素材太大，請縮小照片後重試。');
 if(typeof value.blinkEnabled!=='boolean'||!Array.isArray(value.regions)||value.regions.length>4)throw new Error('照片定位資料不完整。');
 if(value.composition){const original=bytes(value.composition.original,20*1024*1024);bytes(value.composition.mask,20*1024*1024);if(createHash('sha256').update(original).digest('hex')!==value.source.source_sha256)throw new Error('照片來源已變更，請重新準備。');}
 return value;
};
// Only main-validated bundles and folders written/restored by this process enter this map.
// IPC clones have new object identities, so scene/view metadata never identifies a bank.
const persistedMotionBanks=new Map<string,Promise<string>>();
function persistedMotionKey(bundle:MotionBundle):string{
 const hash=createHash('sha256');for(const file of motionFiles(bundle).slice().sort((a,b)=>a.name.localeCompare(b.name))){hash.update(file.name).update('\0').update(String(file.bytes.byteLength)).update('\0').update(createHash('sha256').update(file.bytes).digest('hex')).update('\0');}return hash.digest('hex');
}
async function checkedAvatarDirectory(destination:string):Promise<void>{
 for(let current=path.resolve(destination);;current=path.dirname(current)){const info=await lstat(current);if(!info.isDirectory()||info.isSymbolicLink())throw new Error('已保存的動態資料夾已變更，未覆寫原人物。');if(current===path.dirname(current))break;}
}
async function checkedMotionBankDirectory(folder:string,bundleFolder:string):Promise<string>{
 if(!/^motion-[a-f0-9-]{36}$/.test(bundleFolder))throw new Error('已保存的動態資料夾名稱無效，原人物仍保留。');const destination=path.join(folder,bundleFolder);await checkedAvatarDirectory(destination);return destination;
}
async function verifyPersistedMotionBank(folder:string,bundleFolder:string,bundle:MotionBundle):Promise<void>{
 const destination=await checkedMotionBankDirectory(folder,bundleFolder),files=motionFiles(bundle).slice().sort((a,b)=>a.name.localeCompare(b.name)),entries=await readdir(destination,{withFileTypes:true});
 if(entries.length!==files.length||entries.some(entry=>!entry.isFile()||entry.isSymbolicLink())||entries.map(entry=>entry.name).sort().join('\0')!==files.map(file=>file.name).sort().join('\0'))throw new Error('已保存的動態資料夾含未知或缺少的檔案，未覆寫原人物。');
 for(const file of files){const name=path.join(destination,file.name),before=await lstat(name);if(!before.isFile()||before.isSymbolicLink()||before.size!==file.bytes.byteLength)throw new Error('已保存的動態檔案已變更，原人物仍保留。');const actual=await readFile(name),after=await lstat(name);if(after.isSymbolicLink()||!after.isFile()||before.dev!==after.dev||before.ino!==after.ino||before.mtimeMs!==after.mtimeMs||actual.byteLength!==file.bytes.byteLength||createHash('sha256').update(actual).digest('hex')!==createHash('sha256').update(file.bytes).digest('hex'))throw new Error('已保存的動態檔案驗證不符，原人物仍保留。');}
}
async function persistMotionBank(folder:string,bundle:MotionBundle):Promise<string>{
 const key=persistedMotionKey(bundle),existing=persistedMotionBanks.get(key);if(existing){const destination=await existing;await verifyPersistedMotionBank(folder,destination,bundle);return destination;}
 const writing=(async()=>{await checkedAvatarDirectory(folder);const bundleFolder='motion-'+randomUUID(),destination=path.join(folder,bundleFolder);await mkdir(destination);await checkedMotionBankDirectory(folder,bundleFolder);for(const file of motionFiles(bundle))await writeFile(path.join(destination,file.name),file.bytes,{flag:'wx'});await verifyPersistedMotionBank(folder,bundleFolder,bundle);return bundleFolder;})();persistedMotionBanks.set(key,writing);
 try{return await writing;}catch(error){if(persistedMotionBanks.get(key)===writing)persistedMotionBanks.delete(key);throw error;}
}
async function persistAvatar(document:AvatarDocument,shouldCommit:()=>boolean=()=>avatar===document):Promise<void>{
 const folder=path.join(app.getPath('userData'),'prepared-avatar');await mkdir(folder,{recursive:true});
 if(document.kind==='clips'){
  const bundleFolder=await persistMotionBank(folder,document.motionBundle);
  const meta={kind:'clips',bundleFolder,sourceLabel:document.sourceLabel,warnings:document.warnings,seed:document.seed,source:document.source,neutralAnalysis:document.neutralAnalysis,derivedFrom:document.derivedFrom,scene:document.scene,expressionFamilyId:document.expressionFamilyId};
  const pending=path.join(folder,'manifest-'+randomUUID()+'.json');await writeFile(pending,JSON.stringify(meta));const commit=manifestWrites.catch(()=>{}).then(async()=>{if(shouldCommit())await rename(pending,path.join(folder,'manifest.json'));});manifestWrites=commit;try{await commit;}finally{try{await unlink(pending);}catch{/* Only this operation's random temporary manifest is eligible for cleanup. */}}return;
 }
 const assets:string[]=[];for(const[name,data]of Object.entries(document.assets)){await writeFile(path.join(folder,name),data);assets.push(name);}
 if(document.composition){await writeFile(path.join(folder,'_original.png'),document.composition.original);await writeFile(path.join(folder,'_motion-mask.png'),document.composition.mask);}
 await writeFile(path.join(folder,'manifest.json'),JSON.stringify({rig:document.rig,assets,sourceLabel:document.sourceLabel,warnings:document.warnings,seed:document.seed,source:document.source,regions:document.regions,blinkEnabled:document.blinkEnabled,neutralAnalysis:document.neutralAnalysis,derivedFrom:document.derivedFrom,scene:document.scene,composition:Boolean(document.composition)}));
}
async function restoreAvatar():Promise<AvatarDocument|null>{
 startupBundleHandoff.clear();
 try{
  const folder=path.join(app.getPath('userData'),'prepared-avatar'),raw=await readFile(path.join(folder,'manifest.json'));if(raw.length>350000)return null;
  const meta=JSON.parse(raw.toString());
  if(meta.kind==='clips'){
   if(typeof meta.bundleFolder!=='string'||!/^motion-[a-f0-9-]{36}$/.test(meta.bundleFolder))return null;await checkedMotionBankDirectory(folder,meta.bundleFolder);
   const files=[];for(const name of ['motion.json','source.png','idle.png','nod.png','look-left.png','look-right.png','speaking.png','neutral.png','look-control.png','look-camera.png','expression.png','body-background.png','body-mask.png']){
    const file=path.join(folder,meta.bundleFolder,name);try{const info=await lstat(file);if(!info.isFile()||info.isSymbolicLink()||info.size>32*1024*1024)return null;files.push({name,bytes:new Uint8Array(await readFile(file))});}catch(error){if(['speaking.png','neutral.png','look-control.png','look-camera.png','expression.png','body-background.png','body-mask.png'].includes(name)&&(error as NodeJS.ErrnoException).code==='ENOENT')continue;throw error;}
   }
   const motionBundle=startupBundleHandoff.read(files,meta.source);
   const recovered=await restoredScene(meta.scene),document=validateDocument({kind:'clips',motionBundle,source:meta.source,sourceLabel:meta.sourceLabel,warnings:recovered.warning?[...meta.warnings.slice(0,15),recovered.warning]:meta.warnings,seed:meta.seed,neutralAnalysis:meta.neutralAnalysis,...(meta.derivedFrom?{derivedFrom:meta.derivedFrom}:{}),...(recovered.scene?{scene:recovered.scene}:{}),...(meta.expressionFamilyId?{expressionFamilyId:meta.expressionFamilyId}:{})});if(document.kind==='clips'){await verifyPersistedMotionBank(folder,meta.bundleFolder,document.motionBundle);persistedMotionBanks.set(persistedMotionKey(document.motionBundle),Promise.resolve(meta.bundleFolder));}return document;
  }
  if(!Array.isArray(meta.assets)||meta.assets.length>32)return null;
  const assets:Record<string,Uint8Array>={};for(const name of meta.assets){if(!/^[a-zA-Z0-9_.-]+$/.test(name))return null;assets[name]=await readFile(path.join(folder,name));}
  const recovered=await restoredScene(meta.scene);
  const doc:MeshAvatarDocument={...(recovered.scene?{scene:recovered.scene}:{}),rig:meta.rig,assets,sourceLabel:meta.sourceLabel,warnings:recovered.warning?[...meta.warnings.slice(0,15),recovered.warning]:meta.warnings,seed:meta.seed,source:meta.source,regions:meta.regions,blinkEnabled:meta.blinkEnabled,...(meta.neutralAnalysis?{neutralAnalysis:meta.neutralAnalysis}:{}),...(meta.derivedFrom?{derivedFrom:meta.derivedFrom}:{})};
  if(meta.composition)doc.composition={original:await readFile(path.join(folder,'_original.png')),mask:await readFile(path.join(folder,'_motion-mask.png'))};
  return validateDocument(doc);
 }catch{startupBundleHandoff.clear();return null;}
}
/** Publish a restored candidate only after complete source/family validation. */
async function restoreStartupAvatar(context:StartupContext):Promise<AvatarDocument|null>{
 const oldAvatar=avatar,sourceGeneration=canonicalGeneration;const current=()=>{context.current();if(closing||avatar!==oldAvatar||canonicalGeneration!==sourceGeneration)throw new Error('目前人物已更新，未套用過期的啟動資料。');};
 context.phase('restoring-avatar');startupTimeline.mark('restore-avatar-start',{run:context.run},false);let candidate:AvatarDocument|null=null;
 try{let exists=false;try{const info=await lstat(path.join(app.getPath('userData'),'prepared-avatar','manifest.json'));exists=true;if(!info.isFile()||info.isSymbolicLink())throw new Error('Saved avatar manifest is not a regular file');}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}current();
  candidate=await restoreAvatar();current();if(exists&&!candidate)throw new Error('Saved avatar did not pass integrity validation');startupTimeline.mark('restore-avatar-end',{run:context.run,outcome:candidate?'ready':'empty'},false);
 }catch(error){startupTimeline.mark('restore-avatar-end',{run:context.run,outcome:context.signal.aborted?'cancelled':'error'},false);throw error;}
 let family:ExpressionFamilyIndex|undefined;
 if(candidate?.kind==='clips'){
  context.phase('checking-expression-family');startupTimeline.mark('expression-family-start',{run:context.run},false);
  try{const bound=await bindDocumentFamily(candidate);current();if(bound.kind!=='clips'||!bound.expressionFamilyId)throw new Error('Saved expression family is incomplete');family=await familyStore.get(bound.expressionFamilyId)??undefined;current();if(!family)throw new Error('Saved expression family is missing');
   if(candidate.expressionFamilyId!==bound.expressionFamilyId){const writing=persistAvatar(bound,()=>{current();return true;});latestPersistence=writing;await writing;current();}candidate=bound;startupTimeline.mark('expression-family-end',{run:context.run,outcome:'ready'},false);
  }catch(error){startupTimeline.mark('expression-family-end',{run:context.run,outcome:context.signal.aborted?'cancelled':'error'},false);throw error;}
 }
 current();avatar=candidate;activeFamily=family;const original=candidate?avatarSourcePng(candidate):null;canonicalSource=candidate&&original?{png:original,metadata:candidate.source}:null;publishController();return candidate;
}
function secureWindow(win:BrowserWindow):void{
 win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
 win.webContents.on('will-navigate',(event,url)=>{if(!url.startsWith('belka://app/'))event.preventDefault();});
 win.webContents.session.setPermissionRequestHandler((_contents,_permission,callback)=>callback(false));
}
function trackFamilyWork<T>(work:Promise<T>):Promise<T>{const drain=work.then(()=>undefined,()=>undefined);pendingFileWrites.add(drain);void drain.finally(()=>pendingFileWrites.delete(drain));return work;}
async function restoreImportedExpressionPreference(document:AvatarDocument):Promise<void|{warning?:string}>{
 if(document.kind!=='clips'||!document.expressionFamilyId)return;const key=motionBundleDigest(document.motionBundle);if(importedFamilyByBank.get(key)!==document.expressionFamilyId)return;importedFamilyByBank.delete(key);const level=expressionProfileLevel(document.motionBundle);
 try{await updatePreferences({controller:{expressionLevel:level}});restoredExpressionOverride=undefined;}catch{restoredExpressionOverride=level;publishController();return{warning:'人物已還原，但無法儲存表情偏好。本次沿用備份表情。請檢查資料夾寫入權限與磁碟空間，下次開啟時再選一次。'};}
}
function expressionFamilyState():ExpressionFamilyState{
 const desiredLevel=restoredExpressionOverride??preferences.controller.expressionLevel,doc=avatar?.kind==='clips'?avatar:undefined,index=doc&&doc.expressionFamilyId===activeFamily?.id?activeFamily:undefined,activeLevel=doc?expressionProfileLevel(doc.motionBundle):0;
 const availableLevels:ExpressionFamilyLevel[]=doc?[0,...([1,2,3]as const).filter(level=>Boolean(index?.variants[level]))]:[];
 return{desiredLevel,activeLevel,availableLevels,needsPreparation:Boolean(doc&&desiredLevel!==0&&!availableLevels.includes(desiredLevel)),busy:closing||starting||familyBusy||avatarChanges.busy||motionPreparationBusy||componentInstallBusy||componentStorageBusy,revision:avatarChanges.revision,sourceId:doc?.source.source_id??''};
}
async function readFamilyBank(bundleFolder:string):Promise<MotionBundle>{
 const folder=path.join(app.getPath('userData'),'prepared-avatar'),destination=await checkedMotionBankDirectory(folder,bundleFolder),files=[];
 for(const name of ['motion.json','source.png','neutral.png','idle.png','nod.png','look-left.png','look-right.png','speaking.png','look-control.png','look-camera.png','expression.png','body-background.png','body-mask.png']){try{const f=path.join(destination,name),info=await lstat(f);if(!info.isFile()||info.isSymbolicLink()||info.size>32*1024*1024)throw new Error('表情圖包檔案已變更。');files.push({name,bytes:new Uint8Array(await readFile(f))});}catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT'&&!['motion.json','source.png','idle.png','nod.png','look-left.png','look-right.png'].includes(name))continue;throw error;}}
 const bundle=importMotionBundle(files,{decodePng:decodeMotionPng});await verifyPersistedMotionBank(folder,bundleFolder,bundle);return bundle;
}
async function bindDocumentFamily(document:AvatarDocument):Promise<AvatarDocument>{
 if(document.kind!=='clips')return document;let id=document.expressionFamilyId??importedFamilyByBank.get(motionBundleDigest(document.motionBundle));
 if(id){const index=await familyStore.get(id);if(!index)throw new Error('找不到原照表情家族，原人物仍保留。');await familyStore.load(index,0);const level=expressionProfileLevel(document.motionBundle);if(level===0&&motionBundleDigest(document.motionBundle)!==index.id)id=undefined;else{assertFamilyMember(index,document.motionBundle,level);const ref=level===0?index.base:index.variants[level];if(!ref||ref.key!==motionBundleDigest(document.motionBundle))throw new Error('表情圖包不屬於已保存的家族。');return{...document,expressionFamilyId:id};}}
 if(expressionProfileLevel(document.motionBundle)!==0)throw new Error('這份表情缺少原照圖包，請一併還原完整家族備份。');const index=await familyStore.ensure(document.motionBundle);return{...document,expressionFamilyId:index.id};
}
async function ensureActiveFamily():Promise<ExpressionFamilyIndex>{
 if(avatar?.kind!=='clips')throw new Error('請先完成照片人物。');const original=avatar,bound=await bindDocumentFamily(original);if(bound.kind!=='clips'||!bound.expressionFamilyId)throw new Error('表情家族資料不完整。');const index=await familyStore.get(bound.expressionFamilyId);if(!index)throw new Error('找不到原照圖包。');if(avatar!==original)throw new Error('人物已更新，請重新選擇表情。');activeFamily=index;
 if(original.expressionFamilyId!==bound.expressionFamilyId){avatar=bound;const writing=persistAvatar(bound);latestPersistence=writing;await writing;}return index;
}
let familyCommitOwner:{previous:FamilyAvatarDocument;generation:number;finalizing?:boolean}|undefined;
async function commitFamilyDocument(target:FamilyAvatarDocument):Promise<void>{
 const owner=familyCommitOwner;if(!owner||avatar!==owner.previous||canonicalGeneration!==owner.generation||closing)throw new Error('照片已更新或表情切換已取消，原人物仍保留。');const previous=avatar;avatar=target;const writing=persistAvatar(target);latestPersistence=writing;try{await writing;if(avatar!==target||canonicalGeneration!==owner.generation)throw new Error('表情切換已取消，原人物仍保留。');}catch(error){if(avatar===target)avatar=previous;throw error;}
}
async function switchFamilyDocument(target:FamilyAvatarDocument,previous:FamilyAvatarDocument,signal?:AbortSignal):Promise<void>{familyCommitOwner={previous,generation:canonicalGeneration};try{await avatarChanges.change(target,previous,signal);}finally{familyCommitOwner=undefined;}}
async function selectExpressionFamily(level:ExpressionFamilyLevel):Promise<ExpressionFamilyState>{
 if(closing||familyBusy||avatarChanges.busy||motionOperation||motionPreparationBusy||componentInstallBusy||componentStorageBusy||starting)throw new Error('請等目前工作完成，再選擇表情。');familyBusy=true;publishController();
 try{const index=await ensureActiveFamily(),previous=avatar;if(previous?.kind!=='clips')throw new Error('請先完成照片人物。');if(outputWindow&&level!==0&&!index.variants[level])throw new Error('請先停止輸出，再準備新表情。');await updatePreferences({controller:{expressionLevel:level}});restoredExpressionOverride=undefined;if(level===0||index.variants[level]){if(expressionProfileLevel(previous.motionBundle)!==level){const bundle=await familyStore.load(index,level);if(avatar!==previous)throw new Error('人物已更新，表情未切換。');await switchFamilyDocument({...previous,motionBundle:bundle,expressionFamilyId:index.id},previous);}}}
 finally{familyBusy=false;publishController();}return expressionFamilyState();
}
function bankZip(bundle:MotionBundle):Uint8Array{const zip=zipSync(Object.fromEntries(motionFiles(bundle).map(f=>[f.name,f.bytes])),{level:6});if(zip.length>MOTION_BUNDLE_LIMITS.compressedBytes)throw new Error('單套人物動態備份超過32MiB，未省略任何動作。');return zip;}
async function completeOriginalBackup(bundle:MotionBundle,document:FamilyAvatarDocument):Promise<Uint8Array>{const zip=bankZip(bundle);if(!document.scene)throw new Error('找不到原始全景，未匯出不完整家族。');const scene=await sourceScenes.get(document.scene.id),approved=document.scene.approvedSceneId?await sourceScenes.get(document.scene.approvedSceneId):null;if(!scene||!approved||approved.kind!=='photo')throw new Error('完整家族備份需要已確認全景與兩張分層原圖。');return packSourceSceneProject(zip,scene,document.scene,scenePngInspector,approved);}
async function exportExpressionFamily(document:FamilyAvatarDocument):Promise<Uint8Array>{const index=await familyStore.get(document.expressionFamilyId!);if(!index)throw new Error('找不到原照表情家族，未省略原照。');const base=await familyStore.load(index,0),original=await completeOriginalBackup(base,document),variants:Partial<Record<1|2|3,Uint8Array>>={};for(const level of[1,2,3]as const)if(index.variants[level])variants[level]=bankZip(await familyStore.load(index,level));return packExpressionFamilyBackup({activeLevel:expressionProfileLevel(document.motionBundle),sourceId:index.source.source_id,sourceSha256:index.source.source_sha256,baseBundleSha256:index.id,baseNeutralSha256:index.base.neutralSha256,original,variants});}
async function importExpressionFamily(data:Uint8Array,current:()=>void):Promise<{motionBundle:MotionBundle;scene:SourceSceneReference;expressionFamilyId:string}|null>{
 const family=unpackExpressionFamilyBackup(data);if(!family)return null;const project=unpackSourceSceneProject(family.original,scenePngInspector);if(!project)throw new Error('家族備份缺少原照與完整場景，原人物仍保留。');const base=importMotionBundle([{name:'motion.zip',bytes:project.motionZip}],{decodePng:decodeMotionPng});if(expressionProfileLevel(base)!==0||motionBundleDigest(base)!==family.baseBundleSha256||base.manifest.neutral_frame_sha256!==family.baseNeutralSha256||base.manifest.source.source_id!==family.sourceId||base.manifest.source.source_sha256!==family.sourceSha256)throw new Error('家族備份原照身份不符。');current();let index=await familyStore.ensure(base);current();
 let active=base;for(const level of[1,2,3]as const){const bytes=family.variants[level];if(!bytes)continue;const bundle=importMotionBundle([{name:'motion.zip',bytes}],{decodePng:decodeMotionPng,expectedSource:base.manifest.source,expectedExpressionParent:{bundleSha256:index.id,neutralSha256:index.base.neutralSha256}});assertFamilyMember(index,bundle,level);current();index=await familyStore.add(index,level,bundle);current();if(family.activeLevel===level)active=bundle;}
 if(project.approvedScene){const full=await sourceScenes.save(project.approvedScene);if(full.id!==project.reference.approvedSceneId)throw new Error('完整全景來源不符。');current();}const scene=await sourceScenes.save(project.scene);if(scene.id!==project.reference.id)throw new Error('分層原圖來源不符。');current();const key=motionBundleDigest(active);importedFamilyByBank.set(key,index.id);canonicalGeneration++;canonicalSource={png:base.sourcePng,metadata:base.manifest.source,goal:'photo-repair',needsRepair:false};motionReuseCandidate=active;return{motionBundle:active,scene:project.reference,expressionFamilyId:index.id};
}
async function prepareExpressionFamily(input:MotionPreparationInput):Promise<ExpressionFamilyState>{
 if(closing||familyBusy||avatarChanges.busy||motionOperation||motionPreparationBusy||componentStorageBusy||selectionBusy||componentInstallBusy||outputWindow||starting)throw new Error('請先停止鏡頭輸出並等目前工作完成，再準備完整表情。');familyBusy=true;const operation=new AbortController(),sourceGeneration=canonicalGeneration;motionOperation=operation;let lastStage='checking-components';publishController();
 try{let index=await ensureActiveFamily();const previous=avatar,level=preferences.controller.expressionLevel;if(previous?.kind!=='clips'||level===0)throw new Error('請先選擇需要準備的表情。');const current=()=>{if(operation.signal.aborted||canonicalGeneration!==sourceGeneration||avatar!==previous)throw new Error('表情準備已取消，原人物仍保留。');};
  if(index.variants[level]){const bundle=await familyStore.load(index,level);current();await switchFamilyDocument({...previous,motionBundle:bundle},previous,operation.signal);}
  else{const base=await familyStore.load(index,0);current();if(input?.sourceId!==base.manifest.source.source_id||input.sourceSha256!==base.manifest.source.source_sha256||input.scene?.id!==previous.scene?.id||input.scene?.approvedSceneId!==previous.scene?.approvedSceneId)throw new Error('請使用同一張已確認完整場景的原照與分層。');await requireCompleteSourceScene(input.scene);current();const layers=checkedMotionLayers(input.layers,{png:base.sourcePng,metadata:base.manifest.source});if(!layers)throw new Error('完整表情需要原照的透明人物與房間，沒有重新生圖或下載。');const ready=await componentSnapshot();current();if(!ready.ready||!motionRuntimeConfig)throw new Error(ready.reason??'請先完成目前選用的製作元件。');const owner=createMotionPreparation({...motionRuntimeConfig,decodedReserveBytes:3686400,withLookControl:true,withLookCamera:true,lookControlAddon:false,lookCameraAddon:false,speakingAddon:false,expressionAddon:false,expressionProfile:{level,baseBundleSha256:index.id,baseNeutralSha256:index.base.neutralSha256}});addonPreparation=owner;motionPreparationBusy=true;publishController();
   const files=await owner.prepare({png:base.sourcePng,landmarks:input.landmarks,sourceId:base.manifest.source.source_id,sourceSha256:base.manifest.source.source_sha256,signal:operation.signal,onProgress:progress=>{lastStage=progress.stage;mainWindow?.webContents.send('motion:progress',progress);}});current();let bundle=importMotionBundle(files,{decodePng:decodeMotionPng,expectedSource:base.manifest.source,expectedExpressionParent:{bundleSha256:index.id,neutralSha256:index.base.neutralSha256}});bundle=createLayeredMotionBundle(bundle,layers.files,layeredCodecs);current();assertFamilyMember(index,bundle,level);index=await familyStore.add(index,level,bundle);current();activeFamily=index;await switchFamilyDocument({...previous,motionBundle:bundle,expressionFamilyId:index.id},previous,operation.signal);
  }
 }catch(error){if(operation.signal.aborted||canonicalGeneration!==sourceGeneration)throw error;throw await reportMotionFailure(error,{operation:'expression',mode:selectedAcceleration,stage:lastStage});}
 finally{if(motionOperation===operation)motionOperation=undefined;addonPreparation=undefined;motionPreparationBusy=false;familyBusy=false;publishController();}return expressionFamilyState();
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
 if(!startupOutputReady)throw new Error('請等人物預覽載入。如果畫面沒有更新，請按「重新載入」。');
 if(!avatar)throw new Error('請先選擇照片，完成預覽。');
 if(avatar.expressionFamilyId&&(familyBusy||avatarChanges.busy||expressionFamilyState().needsPreparation||expressionFamilyState().desiredLevel!==expressionFamilyState().activeLevel))throw new Error('請先準備所選表情，或切回原照再輸出。');
 if(avatar.kind!=='clips')throw new Error('這份舊素材需要重新準備人物動態，請重新選擇照片。');
 const sceneDocument=avatar,sceneGeneration=canonicalGeneration,outputGeneration=generation;await requireCompleteSourceScene(sceneDocument.scene);if(avatar!==sceneDocument||canonicalGeneration!==sceneGeneration||generation!==outputGeneration||starting||outputWindow||closing)throw new Error('人物已更新或啟動已取消，未開啟鏡頭。');
 if(avatar.kind!=='clips'||!hasCurrentCameraMotion(avatar.motionBundle))throw new Error('這份素材需要更新安靜待機，請按製作人物動態。');
 if(!hasCurrentNeutralAnalysis(avatar)||canonicalSource?.needsRepair===true||canonicalSource?.metadata.source_sha256!==avatar.source.source_sha256)throw new Error('請先完成照片檢查，依畫面指引調整表情或修復人像。');
 const settings=validateOutputSettings(requested);motionEpoch=Number(process.hrtime.bigint()/1000n)/1e6;lastControllerAction=null;speakingSince=speakingSince===null?null:motionEpoch;mainWindow?.webContents.send('motion:epoch',{atSeconds:motionEpoch,speakingSince});
 const simulate=!app.isPackaged&&process.env.BELKA_SIMULATE==='1';
 const legacy=!app.isPackaged&&process.platform!=='darwin'&&process.env.BELKA_CAMERA_BACKEND==='obs';
 let nativeCommand=nativeSetup?.command();
 if(simulate||legacy){if(!existsSync(pythonPath)||!existsSync(helperPath))throw new Error('找不到開發測試使用的 Python 鏡頭元件。');}
 else if(!macOBS&&(!nativeCommand||!nativeFilesPresent(nativeCommand)))throw new Error('這個版本缺少 Belka 原生鏡頭元件，請使用完整安裝包。');
 const current=++generation;starting=true;outputSettings=settings;selectedFps=randomInt(settings.fpsMin,settings.fpsMax+1);
 const ensureCurrent=():void=>{if(current!==generation||closing)throw new Error('已停止啟動鏡頭。');};
 try{
 await supervisor?.stop();ensureCurrent();
 let cameraPython=pythonPath,cameraHelper=helperPath;
 if(macOBS&&!simulate){const setup=await nativeSetup!.inspect();ensureCurrent();if(setup.state!=='ready')throw new Error(setup.message);const runtime=await macCameraRuntime();ensureCurrent();if(!runtime)throw new Error('請先在程式內安裝 Mac 本機元件，再開始輸出。');cameraPython=runtime.pythonPath;cameraHelper=runtime.cameraHelperPath??helperPath;if(!existsSync(cameraPython)||!existsSync(cameraHelper))throw new Error('Mac 鏡頭輸出元件不完整，請重新檢查或修復本機元件。');}
 else if(!simulate&&!legacy){const setup=await nativeSetup!.inspect();ensureCurrent();if(setup.state!=='ready')throw new Error(setup.message);nativeCommand=nativeSetup!.command();if(!nativeCommand||!nativeFilesPresent(nativeCommand))throw new Error('Belka 鏡頭元件已變更，請重新檢查後再開始。');}
 const launchOptions=simulate||legacy||macOBS?{pythonPath:cameraPython,helperPath:cameraHelper,...(macOBS?{isolatedPython:true,startupTimeoutMs:30000}:{})}:{executablePath:nativeCommand!.executablePath,backend:nativeCommand!.backend};
 supervisor=new VirtualcamSupervisor({...launchOptions,simulate,onStatus:value=>{
   if(current!==generation)return;
   status({...value,details:{...value.details,targetFps:selectedFps,...(macOBS?{publicBackend:'obs-cmioextension',consumerReceived:'not-verified'}:{})}});
   if(value.state==='error'){if(outputWindow&&!outputWindow.isDestroyed())outputWindow.destroy();outputWindow=null;releasePower();}
 }});
 status({state:'starting',message:'正在準備鏡頭畫面…',details:{targetFps:selectedFps}});
 const preset={...PRESETS[settings.quality],fps:selectedFps};
 const win=new BrowserWindow({show:false,width:preset.width,height:preset.height,useContentSize:true,frame:false,thickFrame:false,webPreferences:{preload:path.join(root,'dist','preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false,offscreen:true}});
 const outputConsumerId=win.webContents.id;win.on('closed',()=>avatarChanges.dropSender(outputConsumerId));
 outputWindow=win;secureWindow(win);win.webContents.setFrameRate(preset.fps);
 let rendererReady=false;
 let viewport:{width:number;height:number;dpr:number}={width:preset.width,height:preset.height,dpr:1};
 const complete=Buffer.alloc(preset.width*preset.height*4,255);
 win.webContents.on('paint',(_event,dirty,image)=>{
   if(!rendererReady||!supervisor||current!==generation)return;
   const size=image.getSize(1),bitmap=image.toBitmap({scaleFactor:1});
   if(size.width===viewport.width&&size.height===viewport.height&&bitmap.length===size.width*size.height*4){
     // The normal offscreen paint already contains the target BGRA pixels.
     // Keep the complete frame for later dirty rectangles without a second
     // native readback. A padded viewport still needs the original crop.
     if(size.width===preset.width&&size.height===preset.height)bitmap.copy(complete);
     else{
       const cropped=image.crop({x:0,y:0,width:preset.width,height:preset.height}).toBitmap({scaleFactor:1});
       if(cropped.length!==complete.length)return;
       cropped.copy(complete);
     }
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
 if(!ownsApplicationInstance)return;startupTimeline.mark('electron-ready');
 const savedPreferences=await initialPreferences;applyPreferences(savedPreferences,false);outputSettings={...savedPreferences.outputSettings};
 const buildBytes=await readFile(path.join(root,'dist','build-info.json'));if(buildBytes.length>4096)throw new Error('Build identity file is invalid');const buildIdentity=validateBuildIdentity(JSON.parse(buildBytes.toString()),app.getVersion());controllerIdentity=buildIdentity;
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
 const bootstrapRoot=app.isPackaged?path.join(process.resourcesPath,'runtime-bootstrap'):path.join(root,'tools','runtime-bootstrap');
 const componentStorageService=createComponentStorage({componentsRoot:path.join(app.getPath('userData'),'components'),bootstrapRoot,platform:process.platform});
 startupAvatarTask=createStartupTask({load:restoreStartupAvatar,empty:value=>value===null,failureMessage:'無法載入已保存的人物。原檔案仍保留，請按「重新載入」，或改用其他照片。',changed:publishStartup});
 startupComponentsTask=createStartupTask<void>({load:async context=>{context.phase('checking-components');startupTimeline.mark('acceleration-start',{run:context.run},false);try{await initializeAcceleration(bootstrapRoot);context.current();startupTimeline.mark('acceleration-end',{run:context.run,outcome:'ready'},false);}catch(error){startupTimeline.mark('acceleration-end',{run:context.run,outcome:context.signal.aborted?'cancelled':'error'},false);throw error;}},empty:()=>false,failureMessage:'已儲存的人物仍可播放。如需製作新動態，請在元件區按「重新檢查」。',changed:publishStartup});
 startupWork=createWindowFirstStartup({avatar:startupAvatarTask,components:startupComponentsTask});
 ipcMain.handle('startup:renderer-phase',(event,input:unknown)=>{startupSender(event);if(!input||typeof input!=='object'||Array.isArray(input))throw new Error('啟動階段回覆無效。');const v=input as {event:unknown;run:unknown;outcome?:unknown;durationMs?:unknown};if(Object.keys(v).some(k=>!['event','run','outcome','durationMs'].includes(k))||!['renderer-restore-start','renderer-restore-end','renderer-png-decode-start','renderer-png-decode-end','renderer-webgl-start','renderer-webgl-end'].includes(v.event as string)||v.run!==startupAvatarTask!.snapshot().run||v.outcome!==undefined&&!['ready','empty','error','cancelled','not-run','unavailable'].includes(v.outcome as string)||v.durationMs!==undefined&&(typeof v.durationMs!=='number'||!Number.isFinite(v.durationMs)||v.durationMs<0||v.durationMs>600000))throw new Error('啟動階段回覆無效。');startupTimeline.mark(v.event as import('./startup-timeline.js').StartupEvent,{run:v.run as number,...(v.outcome!==undefined?{outcome:v.outcome as import('./startup-timeline.js').StartupOutcome}:{}),...(typeof v.durationMs==='number'?{durationMs:v.durationMs}:{})},false);});
 ipcMain.handle('startup:state',event=>{startupSender(event);return startupSnapshot();});
 ipcMain.handle('startup:ui-ready',event=>{startupSender(event);startupTimeline.mark('ui-interactive');startupWork!.uiInteractive();return startupSnapshot();});
 ipcMain.handle('startup:retry-avatar',async event=>{startupSender(event);if(outputWindow||starting||motionOperation)throw new Error('請先停止輸出及目前工作。');startupOutputReady=false;return startupWork!.retryAvatar();});
 ipcMain.handle('startup:skip-avatar',event=>{startupSender(event);if(outputWindow||starting||motionOperation)throw new Error('請先停止輸出及目前工作。');canonicalGeneration++;startupAvatarTask!.replace(null);avatar=null;activeFamily=undefined;canonicalSource=null;startupOutputReady=false;publishController();return startupSnapshot();});
 ipcMain.handle('startup:preview-ready',async(event,input:unknown)=>{startupSender(event);if(!input||typeof input!=='object'||Array.isArray(input))throw new Error('啟動預覽回覆無效。');const value=input as {run?:unknown;outputEligible?:unknown};if(Object.keys(value).some(k=>!['run','outputEligible'].includes(k))||!Number.isSafeInteger(value.run)||typeof value.outputEligible!=='boolean')throw new Error('啟動預覽回覆無效。');const snapshot=startupAvatarTask!.snapshot(),document=avatar;if(value.run!==snapshot.run||!['ready','empty'].includes(snapshot.state)||document?.kind!=='clips')throw new Error('人物預覽已更新，請重新確認。');startupTimeline.mark('avatar-preview');if(!value.outputEligible)return;await requireCompleteSourceScene(document.scene);if(avatar!==document||startupAvatarTask!.snapshot().run!==value.run||closing)throw new Error('人物已更新。請等預覽載入後再開始輸出。');if(!hasCurrentCameraMotion(document.motionBundle)||!hasCurrentNeutralAnalysis(document)||canonicalSource?.metadata.source_sha256!==document.source.source_sha256||canonicalSource.needsRepair===true||expressionFamilyState().desiredLevel!==expressionFamilyState().activeLevel)throw new Error('請依畫面指引完成人物與表情設定，再開始輸出。');startupOutputReady=true;startupTimeline.mark('output-eligible');});

 ipcMain.handle('expression:family',async event=>{preferenceSender(event);if(avatar?.kind==='clips')await ensureActiveFamily();return expressionFamilyState();});
 ipcMain.handle('expression:select',async(event,level:unknown)=>{preferenceSender(event);if(![0,1,2,3].includes(level as number))throw new Error('請選擇原照或有效表情。');return trackFamilyWork(selectExpressionFamily(level as ExpressionFamilyLevel));});
 ipcMain.handle('expression:prepare-profile',async(event,input:MotionPreparationInput)=>{fromMain(event);return trackFamilyWork(prepareExpressionFamily(input));});
 ipcMain.handle('avatar:change-ack',(event,value:AvatarChangeAcknowledgement)=>{controllerReader(event);if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!['revision','ok','error'].includes(k))||!Number.isSafeInteger(value.revision)||typeof value.ok!=='boolean'||(value.error!==undefined&&(typeof value.error!=='string'||value.error.length>1000)))throw new Error('畫面切換回覆格式不正確。');avatarChanges.acknowledge(event.sender.id,value);});
 ipcMain.handle('preferences:get',async event=>{preferenceSender(event);return preferenceStore.get();});
 ipcMain.handle('preferences:update',async(event,patch:PreferencesPatch)=>{preferenceSender(event);return updatePreferences(patch);});
 ipcMain.handle('controller:open',async event=>{fromMain(event);return showController();});
 ipcMain.handle('controller:state',event=>{controllerReader(event);return controllerSnapshot();});
 ipcMain.handle('framing:details',async(event,session:unknown,generation:number)=>{
  framingSender(event,session,false);
  const result=await framing.details(generation);
  framingSender(event,session,false);
  return result;
 });
 ipcMain.handle('framing:command',(event,session:unknown,generation:number,input:unknown)=>{
  framingSender(event,session,true);
  return framing.command(generation,input);
 });
 ipcMain.handle('framing:edit',(event,session:unknown,generation:number,input:unknown)=>{
  framingSender(event,session,true);
  return trackFamilyWork(framing.edit(generation,input));
 });
 ipcMain.handle('controller:clock',event=>{controllerSender(event);return controllerNow();});
 ipcMain.handle('controller:aim',(event,value:unknown)=>setControllerAim(event,value));
 ipcMain.handle('controller:hold',(event,value:unknown)=>setControllerAim(event,value,true));
 ipcMain.handle('controller:release',(event,session:unknown)=>{controllerSender(event);if(session===controllerSession)releaseAim(event.sender.id,true);return controllerSnapshot();});
 ipcMain.handle('controller:body',(event,value:unknown)=>setControllerBody(event,value));
 ipcMain.handle('controller:body-hold',(event,value:unknown)=>setControllerBody(event,value,true));
 ipcMain.handle('controller:body-release',(event,session:unknown)=>{controllerSender(event);if(session===controllerSession)releaseBody(event.sender.id,true);return controllerSnapshot();});
 ipcMain.on('controller:keepalive',(event,session:unknown)=>{try{controllerSender(event);if(session===controllerSession&&aimOwner===event.sender.id&&!aimLatched)aimLease=controllerNow()+.65;if(session===controllerSession&&bodyOwner===event.sender.id&&!bodyLatched)bodyLease=controllerNow()+.65;}catch{/* A stale controller cannot hold a direction. */}});
 ipcMain.handle('controller:pin',async(event,pinned:unknown)=>{controllerSender(event);if(typeof pinned!=='boolean')throw new Error('置頂設定不正確。');await updatePreferences({controller:{pinned}});return controllerSnapshot();});
 ipcMain.handle('controller:eyes-follow',async(event,enabled:unknown)=>{controllerSender(event);if(typeof enabled!=='boolean')throw new Error('視線設定不正確。');if(controllerSnapshot().busy)throw new Error('請等目前工作完成。');await updatePreferences({controller:{eyesFollowHead:enabled}});return controllerSnapshot();});
 ipcMain.handle('controller:action',(event,name:unknown)=>{controllerSender(event);const current=controllerSnapshot();if(!current.ready||current.busy)throw new Error('請等人物準備完成。');action(name);return controllerSnapshot();});
 ipcMain.handle('controller:talking',(event,talking:unknown)=>{controllerSender(event);const current=controllerSnapshot();if(!current.ready||current.busy)throw new Error('請等人物準備完成。');if(typeof talking!=='boolean')throw new Error('說話設定不正確。');if(talking!==(speakingSince!==null))action('talk');return controllerSnapshot();});
 ipcMain.handle('controller:close',event=>{controllerSender(event);controllerWindow?.close();});
 ipcMain.handle('controller:prepare-directions',event=>{controllerSender(event);mainWindow?.show();mainWindow?.focus();mainWindow?.webContents.send('look-control:request');});
 ipcMain.handle('controller:prepare-camera-gaze',event=>{controllerSender(event);mainWindow?.show();mainWindow?.focus();mainWindow?.webContents.send('look-camera:request');});
 ipcMain.handle('controller:prepare-body',event=>{controllerSender(event);mainWindow?.show();mainWindow?.focus();mainWindow?.webContents.send('body-lean:request');});
 ipcMain.handle('controller:prepare-expression',event=>{controllerSender(event);mainWindow?.show();mainWindow?.focus();mainWindow?.webContents.send('expression:request');});
 ipcMain.handle('body:rendering-status',(event,input:unknown)=>{controllerReader(event);if(avatarChanges.busy)return;if(!input||typeof input!=='object')throw new Error('身體合成狀態不完整。');const v=input as {sourceSha256:unknown;ready:unknown;reason?:unknown};if(avatar?.kind!=='clips'||v.sourceSha256!==avatar.source.source_sha256||typeof v.ready!=='boolean')return;if(!hasReliableBodyLean(avatar.motionBundle)){bodyRendererAvailable=false;bodyRendererReason='身體姿勢需要透明人物與獨立房間，不能沿用估計遮罩。';releaseBody(undefined,true);}else if(!v.ready){bodyRendererAvailable=false;bodyRendererReason=typeof v.reason==='string'?v.reason.replace(/[\u0000-\u001f]/g,' ').slice(0,300):'此電腦目前無法啟動身體合成。';releaseBody(undefined,true);}else if(bodyRendererAvailable!==false||(!outputWindow&&!starting)){bodyRendererAvailable=true;bodyRendererReason='';}publishController();});
 ipcMain.handle('storage:location',event=>{fromMain(event);return {...storageLocation,storagePaths:{userData:app.getPath('userData'),sessionData:app.getPath('sessionData'),logs:app.getPath('logs'),crashDumps:app.getPath('crashDumps')}};});
 ipcMain.handle('storage:open-folder',async(event,target:unknown)=>{fromMain(event);const folder=storageFolderFor(storageLocation,target),error=await shell.openPath(folder);if(error)throw new Error('無法開啟這個資料夾，請確認資料夾仍在原本的位置。');});
 ipcMain.handle('acceleration:status',async event=>{fromMain(event);if(startupComponentsTask?.snapshot().state==='error')await startupWork!.retryComponents();else await startupWork?.components();return accelerationSnapshot();});
 ipcMain.handle('acceleration:select',async(event,value:unknown)=>{fromMain(event);await startupWork?.components();const mode=accelerationMode(value);canSelectAcceleration();selectionBusy=true;try{await selectAcceleration(mode);return await accelerationSnapshot();}finally{selectionBusy=false;}});
 ipcMain.handle('components:storage',async event=>{fromMain(event);await startupWork?.whenInteractive();return componentStorageService.inspect();});
 ipcMain.handle('components:release',async(event,target:unknown)=>{
  fromMain(event);if(target!=='unused'&&target!=='all')throw new Error('請選擇釋放未選用元件或全部製作元件。');
  if(process.platform!=='win32')throw new Error('這個平台的鏡頭仍共用運算環境，目前不會移除它。');
  if(closing||selectionBusy||componentStorageBusy||componentInstallBusy||motionPreparationBusy||motionOperation)throw new Error('請先等目前的製作或元件工作完成，再釋放空間。');
  const kept=avatar,sourceGeneration=canonicalGeneration;
  if(kept?.kind!=='clips'||!hasCurrentCameraMotion(kept.motionBundle)||canonicalSource?.metadata.source_sha256!==kept.source.source_sha256)throw new Error('請先完成目前照片的人物動態並保存，再釋放製作元件。');
  componentStorageBusy=true;
  try{
   await latestPersistence;await manifestWrites;
   if(avatar!==kept||canonicalGeneration!==sourceGeneration)throw new Error('人物已變更，已保留元件。請完成人物準備後再試。');
   const snapshot=await componentStorageService.inspect();
   const candidates=snapshot.items.filter(item=>target==='all'||item.mode!==selectedAcceleration);
   const blocked=candidates.find(item=>!item.removable&&(item.logicalBytes??item.bytes)>0);if(blocked)throw new Error(blocked.reason??'元件資料夾含其他檔案，已完整保留。');
   const modes=candidates.filter(item=>item.removable).map(item=>item.mode);
   const cleanup=componentStorageService.remove(modes,progress=>{if(mainWindow&&!mainWindow.isDestroyed())try{mainWindow.webContents.send('components:storage-progress',progress);}catch{/* Closing the UI never interrupts owned cleanup. */}});
   componentStorageOperation=cleanup;const result=await cleanup;
   if(configuredDevice!=='light'&&modes.includes(configuredDevice)){motionPreparation=undefined;configuredRuntimeRoot='';cudaProbeCache?.controller?.abort();cudaProbeCache=undefined;}
   return result;
  }finally{componentStorageOperation=undefined;componentStorageBusy=false;}
 });
 ipcMain.handle('components:status',async event=>{fromMain(event);await startupWork?.components();return componentSnapshot();});
 ipcMain.handle('components:install',async(event,value:unknown)=>{
  fromMain(event);await startupWork?.components();const mode=accelerationMode(value);canSelectAcceleration();const service=componentInstallations[mode];if(!service)throw new Error(mode==='cuda'?'這份安裝包缺少 GPU 元件清單。':'此平台不支援本機 AI 元件。');
  const operation={controller:new AbortController(),service};componentOperation=operation;componentInstallBusy=true;
  try{const paths=await runAccelerationInstallation(operation.controller.signal,()=>selectAcceleration(mode),async signal=>{const paths=await service.install({signal,onProgress:(progress:ComponentProgress)=>{if(!closing&&!mainWindow?.isDestroyed())mainWindow?.webContents.send('components:progress',progress);}});ensureAccelerationNotCancelled(signal);if(mode==='cuda'){mainWindow?.webContents.send('components:progress',{phase:'gpu-probe',message:'正在檢查 NVIDIA GPU 運算是否可用'});await verifiedCuda(paths,signal);}return paths;});ensureAccelerationNotCancelled(operation.controller.signal);configureMotionRuntime(paths,mode);const snapshot=await componentSnapshot(true);ensureAccelerationNotCancelled(operation.controller.signal);return snapshot;}
  finally{if(componentOperation===operation)componentOperation=undefined;componentInstallBusy=false;}
 });
 ipcMain.handle('components:cancel',async event=>{fromMain(event);const operation=componentOperation;operation?.controller.abort();if(!operation)cudaProbeCache?.controller?.abort();await(operation?.service??componentInstallation)?.cancel();});
 registerAssetWorkflow({getWindow:()=>mainWindow,writeExport:saveUserFile,getSource:()=>{
   if(!canonicalSource)return null;
   if(canonicalSource.workflowSource)return canonicalSource.workflowSource;
   const prepared=avatar?.kind!=='clips'&&avatar?.source.source_sha256===canonicalSource.metadata.source_sha256?avatar:null;
   const eyeMask=prepared?.assets['eye-edit-mask.png'];
   return prepared&&eyeMask&&prepared.composition?{...canonicalSource,regions:prepared.regions.map(({region_id,box,polygon})=>({region_id,box,polygon})),masks:{'eye-edit-mask.png':eyeMask,'motion-mask.png':prepared.composition.mask}}:canonicalSource;
 }});
 nativeSetup=macOBS?registerMacOBSSetup({getWindow:()=>mainWindow,canChange:()=>!starting&&!outputWindow,getRuntimePaths:macCameraRuntime,helperPath}):registerNativeSetup({getWindow:()=>mainWindow,canChange:()=>!starting&&!outputWindow,...(macCameraRoute?.backend===null?{cameraConfigurationError:macCameraRoute.error}:{}),locations:{platform:process.platform,arch:process.arch,packaged:app.isPackaged,root,resourcesPath:process.resourcesPath,...(process.env.ProgramFiles?{programFiles:process.env.ProgramFiles}:{})}});
 ipcMain.handle('clock',event=>{if(event.sender!==mainWindow?.webContents&&event.sender!==outputWindow?.webContents)throw new Error('無效來源');return Number(process.hrtime.bigint()/1000n)/1e6;});
 ipcMain.handle('environment',async event=>{fromMain(event);const macRuntimeReady=macOBS&&Boolean(motionRuntimeConfig&&existsSync(motionRuntimeConfig.pythonPath)&&existsSync(helperPath));return {platform:process.platform,arch:process.arch,appVersion:app.getVersion(),buildHash:buildIdentity.buildHash,sourceFingerprint:buildIdentity.sourceFingerprint,sourceRevision:buildIdentity.sourceRevision,electronVersion:process.versions.electron,modelsReady:existsSync(path.join(modelRoot,'face_landmarker.task'))&&existsSync(path.join(modelRoot,'selfie_multiclass_256x256.tflite')),helperReady:macOBS?macRuntimeReady:!app.isPackaged&&(process.env.BELKA_SIMULATE==='1'||process.platform!=='darwin'&&process.env.BELKA_CAMERA_BACKEND==='obs')?existsSync(pythonPath)&&existsSync(helperPath):nativeFilesPresent(nativeSetup?.command()??null),cameraBackend:macOBS?'obs-cmioextension':!app.isPackaged&&process.env.BELKA_SIMULATE==='1'?'simulated':nativeSetup?.command()?.backend??null};});
 ipcMain.handle('avatar:restore',async event=>{fromMain(event);await startupWork?.avatar();return avatar;});
 ipcMain.handle('scene:save',async(event,input)=>{fromMain(event);return sourceScenes.save(input);});
 ipcMain.handle('scene:get',async(event,id)=>{if(outputWindow&&event.sender===outputWindow.webContents){controllerReader(event);if(typeof id!=='string'||id!==avatar?.scene?.id)throw new Error('只能讀取目前人物的完整場景。');}else fromMain(event);return sourceScenes.get(id);});
 ipcMain.handle('scene:complete',async(event,reference)=>{fromMain(event);return sourceScenes.hasComplete(reference);});
 ipcMain.handle('scene:workflow-save',async(event,draft)=>{fromMain(event);return sourceScenes.saveWorkflow(draft);});
 ipcMain.handle('scene:workflow-load',async event=>{fromMain(event);return sourceScenes.loadWorkflow();});
 ipcMain.handle('photo:mark-repair',async(event,required:unknown,expectedSourceHash:unknown,goal:unknown,sceneId:unknown)=>{
  fromMain(event);if(familyBusy||avatarChanges.busy)throw new Error('請等表情工作完成，再變更照片準備。');if(componentStorageBusy||componentInstallBusy||motionOperation)throw new Error('請等目前工作完成，再更新照片準備流程。');
  const source=canonicalSource,generation=canonicalGeneration;if(typeof required!=='boolean'||!source||expectedSourceHash!==source.metadata.source_sha256||goal!==undefined&&goal!=='photo-repair'&&goal!=='body-layer'||sceneId!==undefined&&(typeof sceneId!=='string'||!/^[a-f0-9]{64}$/.test(sceneId)))throw new Error('請先選擇目前照片。');
  if(goal==='body-layer'&&required&&(outputWindow||starting))throw new Error('請先停止鏡頭輸出，再準備身體分層。');
  const workflowSource=required&&typeof sceneId==='string'?await sceneWorkflowSource(sceneId,goal==='body-layer'?'body-layer':'photo-repair'):undefined;
  if(canonicalSource!==source||canonicalGeneration!==generation||componentStorageBusy||componentInstallBusy||motionOperation)throw new Error('照片已更新或已取消，未替換原始場景參考。');
  const next={...source};delete next.workflowSource;if(workflowSource)next.workflowSource=workflowSource;
  canonicalSource={...next,goal:goal==='body-layer'&&required?'body-layer':required||avatar?.kind==='clips'?'photo-repair':'eyelids',needsRepair:goal==='body-layer'&&required?(source.needsRepair??false):required};
 });
 ipcMain.handle('photo:select',async event=>{
   fromMain(event);const result=(!app.isPackaged&&process.env.BELKA_TEST_PHOTO)?{canceled:false,filePaths:[path.resolve(process.env.BELKA_TEST_PHOTO)]}:await dialog.showOpenDialog(mainWindow!,{title:'選擇一張自己的照片',properties:['openFile'],filters:[{name:'照片',extensions:['png','jpg','jpeg','webp']}]});
   const file=result.filePaths[0];if(result.canceled||!file)return null;
   if((await stat(file)).size>MAX_PHOTO_INPUT_BYTES)throw new Error('這張照片超過 64 MB 的讀取上限，請改選一般照片檔。');
   const content=await readFile(file);bytes(content,MAX_PHOTO_INPUT_BYTES);
   if([137,80,78,71,13,10,26,10].every((v,i)=>content[i]===v)&&content.length>=24){const header=new DataView(content.buffer,content.byteOffset,content.byteLength);if(header.getUint32(16)*header.getUint32(20)*4>SOURCE_SCENE_LIMITS.decodedBytes)throw new Error('原始 PNG 超過 96 MiB 解碼上限。請選擇較小的圖片。');}const image=nativeImage.createFromBuffer(content),size=image.getSize();if(image.isEmpty()||!size.width||!size.height||size.width*size.height*4>SOURCE_SCENE_LIMITS.decodedBytes)throw new Error('原始照片超過 96 MiB 解碼上限，請提供一般尺寸的完整照片。');const originalPng=[137,80,78,71,13,10,26,10].every((v,i)=>content[i]===v)?new Uint8Array(content):new Uint8Array(image.toPNG());await sourceScenes.save({kind:'photo',photoPng:originalPng});return {name:path.basename(file),bytes:originalPng};
 });
 ipcMain.handle('photo:cache',async(event,value:unknown)=>{
   fromMain(event);if(familyBusy||avatarChanges.busy)throw new Error('請等表情工作完成，再更新照片。');if(componentStorageBusy)throw new Error('正在釋放製作元件，請完成後再換照片。');const requestGeneration=++canonicalGeneration;const data=bytes(value,20*1024*1024),image=nativeImage.createFromBuffer(Buffer.from(data)),size=image.getSize();
   if(image.isEmpty()||size.width>2048||size.height>2048)throw new Error('整理後的照片尺寸無效，請重新選擇。');
   const hash=createHash('sha256').update(data).digest('hex'),folder=path.join(app.getPath('userData'),'canonical');await mkdir(folder,{recursive:true});await writeFile(path.join(folder,hash+'.png'),data);
   if(requestGeneration!==canonicalGeneration)throw new Error('照片已取消或更換，未套用過期的分析來源。');
   canonicalSource={png:new Uint8Array(data),metadata:{source_id:'photo-'+hash.slice(0,16),source_sha256:hash,canonical:{width:size.width,height:size.height}}};
   return {hash,width:size.width,height:size.height};
 });
 ipcMain.handle('motion:cancel',async event=>{fromMain(event);if(familyCommitOwner?.finalizing)throw new Error('表情正在保存，請等待完成。');if(avatarChanges.busy&&!motionOperation)throw new Error('正在切換已準備的表情，請稍候。');canonicalGeneration++;motionOperation?.abort();cudaProbeCache?.controller?.abort();await Promise.all([motionPreparation?.cancel(),addonPreparation?.cancel()]);});
 ipcMain.handle('motion:prepare',async(event,input:MotionPreparationInput)=>{
  fromMain(event);if(componentStorageBusy||selectionBusy||componentInstallBusy||outputWindow||starting)throw new Error('請先停止鏡頭輸出或切換運算方式，再準備動態。');if(motionPreparationBusy||motionOperation)throw new Error('目前已在製作人物動態。');
  const source=canonicalSource;if(!source||source.needsRepair===true||input?.sourceSha256!==source.metadata.source_sha256||input.sourceId!==source.metadata.source_id)throw new Error('照片已更新或仍需修復，請完成目前照片的準備。');
  // Reject malformed/mismatched layers before component probing or a Python job.
  if(!input.scene?.approvedSceneId||!input.layers)throw new Error('請先完成完整場景與分層，再製作人物。');
  const layers=checkedMotionLayers(input.layers,source),operation=new AbortController(),sourceGeneration=canonicalGeneration,mode=selectedAcceleration;let lastStage='checking-components';
  const current=()=>{if(operation.signal.aborted||canonicalGeneration!==sourceGeneration||canonicalSource!==source)throw new Error('照片已更新或作業已取消，原人物仍保留。');};
  motionOperation=operation;publishController();
  try{
   await requireCompleteSourceScene(input.scene);current();
   const readiness=await componentSnapshot();current();if(!readiness.ready)throw new Error(readiness.reason??'請先完成目前選定的運算元件。');
   if(!motionPreparation)throw new Error('缺少動態製作程式。請下載完整版本。');const owner=motionPreparation;motionPreparationBusy=true;publishController();
   const keep=avatar?.kind==='clips'?avatar.motionBundle:motionReuseCandidate;
   if(keep&&keep.manifest.source.source_sha256===source.metadata.source_sha256&&keep.manifest.source.source_id===source.metadata.source_id&&hasCurrentCameraMotion(keep)&&!needsForegroundTextureUpgrade(keep)&&(!layers||matchingReliableLayers(keep,layers))){await yieldMotionCommit();current();return keep;}
   const files=await owner.prepare({png:source.png,landmarks:input.landmarks,sourceId:input.sourceId,sourceSha256:input.sourceSha256,signal:operation.signal,onProgress:progress=>{lastStage=progress.stage;mainWindow?.webContents.send('motion:progress',progress);}});current();
   let bundle=importMotionBundle(files,{decodePng:decodeMotionPng,expectedSource:source.metadata});
   if(!hasCurrentCameraMotion(bundle))throw new Error('本機動態版本不完整，請重新製作。');
   if(layers){lastStage='foreground';mainWindow?.webContents.send('motion:progress',{stage:'foreground',message:'正在保留透明人物、固定房間與小幅臉部動作'});await yieldMotionCommit();current();bundle=createLayeredMotionBundle(bundle,layers.files,layeredCodecs);await yieldMotionCommit();current();if(!hasReliableBodyLean(bundle))throw new Error('真前景動態未完整通過檢查，原人物仍保留。');}
   motionReuseCandidate=bundle;return bundle;
  }catch(error){if(operation.signal.aborted||canonicalGeneration!==sourceGeneration||canonicalSource!==source)throw error;throw await reportMotionFailure(error,{operation:'prepare',mode,stage:lastStage});}finally{if(motionOperation===operation)motionOperation=undefined;motionPreparationBusy=false;publishController();}
 });
 for(const addon of ['look-control','look-camera','speaking','expression'] as const)ipcMain.handle('motion:'+addon,async(event,input:MotionPreparationInput)=>{
  const speaking=addon==='speaking',camera=addon==='look-camera',expression=addon==='expression',label=speaking?'說話嘴型':camera?'視線切換':expression?'待機表情':'方向控制';
  fromMain(event);if(componentStorageBusy||selectionBusy||componentInstallBusy||outputWindow||starting||motionPreparationBusy||motionOperation)throw new Error('請先停止鏡頭輸出並等目前工作完成，再更新'+label+'。');
  const document=avatar,source=canonicalSource;if(document?.kind==='clips'&&expressionProfileLevel(document.motionBundle)!==0)throw new Error('請先切回原照，再補製動作；已快取的表情仍保留。');if(document?.kind!=='clips'||!source||document.source.source_sha256!==source.metadata.source_sha256||input?.sourceSha256!==source.metadata.source_sha256||input.sourceId!==source.metadata.source_id)throw new Error('請先完成目前照片的人物。');if(needsForegroundTextureUpgrade(document.motionBundle))throw new Error('請先按「更新人物，修正殘影」，再補製新動作。');if(speaking?hasCurrentSpeaking(document.motionBundle):camera?hasCameraGaze(document.motionBundle):expression?hasCurrentExpression(document.motionBundle):hasLookControl(document.motionBundle))return document.motionBundle;
  const operation=new AbortController(),sourceGeneration=canonicalGeneration,mode=selectedAcceleration;let lastStage='checking-components';motionOperation=operation;
  try{const ready=await componentSnapshot();if(!ready.ready||!motionRuntimeConfig)throw new Error('請先安裝目前選用的製作元件。');if(operation.signal.aborted||avatar!==document||canonicalGeneration!==sourceGeneration)throw new Error('人物已更新，未開始準備。');const foreground=hasForegroundPatches(document.motionBundle),reference=foreground?createOpaqueMotionReference(document.motionBundle,layeredCodecs):document.motionBundle;const neutral=reference.neutral;if(!neutral)throw new Error('目前人物缺少原生中性畫面，請先更新人物動態。');await yieldMotionCommit();if(operation.signal.aborted||avatar!==document||canonicalGeneration!==sourceGeneration)throw new Error('人物已更新或作業已取消，未開始準備。');motionPreparationBusy=true;publishController();const owner=createMotionPreparation({...motionRuntimeConfig,decodedReserveBytes:0,withLookControl:false,withLookCamera:false,lookControlAddon:!speaking&&!camera&&!expression,lookCameraAddon:camera,speakingAddon:speaking,expressionAddon:expression});addonPreparation=owner;
   const previousExpression=expression&&hasExpression(reference)&&!hasCurrentExpression(reference)?reference.manifest.clips.find(c=>c.id==='expression'):undefined;const idle=expression?reference.manifest.clips.find(c=>c.id==='idle'):undefined;if(expression&&(!idle?.region||!reference.atlases.idle))throw new Error('目前人物缺少可信的待機畫面，請先更新人物動態。');const look=camera?reference.manifest.clips.find(c=>c.id==='look-control'):undefined;if(camera&&(!hasLookControl(document.motionBundle)||!look?.region||!reference.atlases['look-control']))throw new Error('請先補上方向控制。');const files=await owner.prepare({png:source.png,landmarks:input.landmarks,sourceId:input.sourceId,sourceSha256:input.sourceSha256,...(camera&&look?.region?{baseLookControl:{png:reference.atlases['look-control']!.png,sha256:look.sha256,region:look.region}}:{}),...(expression&&previousExpression?.region&&reference.atlases.expression?{baseExpression:{png:reference.atlases.expression.png,sha256:previousExpression.sha256,region:previousExpression.region}}:{}),...(expression&&idle?.region?{baseIdle:{png:reference.atlases.idle.png,sha256:idle.sha256,region:idle.region,columns:idle.columns},availableDecodedBytes:MOTION_BUNDLE_LIMITS.decodedBytes-document.motionBundle.stats.decodedBytes+(document.motionBundle.atlases.expression?document.motionBundle.atlases.expression.width*document.motionBundle.atlases.expression.height*4:0)}:{}),baseNeutral:{png:neutral.png,rgbaSha256:reference.manifest.neutral_frame_sha256!},signal:operation.signal,onProgress:progress=>{lastStage=progress.stage;mainWindow?.webContents.send('motion:progress',progress);}});
   if(operation.signal.aborted||avatar!==document||canonicalGeneration!==sourceGeneration)throw new Error('照片已更新或作業已取消，原人物仍保留。');const zip=files[0];if(files.length!==1||!zip)throw new Error(label+'結果不完整。');if(zip.bytes.length>MOTION_BUNDLE_LIMITS.compressedBytes)throw new Error(label+'結果 ZIP 超過 32 MiB。');
   const raw=extractPreparedZip(zip.bytes);if(raw.length!==2||raw.some(file=>![addon+'.json',addon+'.png'].includes(file.name)))throw new Error(label+'結果必須只包含本次 JSON 與 PNG。');
   await yieldMotionCommit();if(operation.signal.aborted||avatar!==document||canonicalGeneration!==sourceGeneration)throw new Error('照片已更新或作業已取消，原人物仍保留。');
   const members=foreground?convertForegroundAddon(document.motionBundle,raw,layeredCodecs):raw,bundle=(speaking?attachSpeakingBundle:camera?attachLookCameraBundle:expression?attachExpressionBundle:attachLookControlBundle)(document.motionBundle,members,decodeMotionPng);if(expression&&!hasCurrentExpression(bundle))throw new Error('無法套用嘴角放鬆效果，已保留原人物。');
   await yieldMotionCommit();if(operation.signal.aborted||avatar!==document||canonicalGeneration!==sourceGeneration)throw new Error('照片已更新或作業已取消，原人物仍保留。');return bundle;
  }catch(error){if(operation.signal.aborted||avatar!==document||canonicalGeneration!==sourceGeneration||canonicalSource!==source)throw error;throw await reportMotionFailure(error,{operation:addon,mode,stage:lastStage});}finally{if(motionOperation===operation)motionOperation=undefined;addonPreparation=undefined;motionPreparationBusy=false;publishController();}
 });
 ipcMain.handle('motion:body-lean',event=>{fromMain(event);throw new Error('舊版自動估計遮罩無法可靠分離人物與椅子。請按「準備穩定身體」，依三步取得透明人物與獨立房間；頭部與說話仍可使用。');});
 ipcMain.handle('motion:export',async event=>{
  fromMain(event);const document=avatar;if(document?.kind!=='clips')throw new Error('請先完成照片動態準備。');
  const selected=await dialog.showSaveDialog(mainWindow!,{title:'備份人物、動態與原始全景',defaultPath:'Belka-avatar-backup.zip',filters:[{name:'Belka 人物備份',extensions:['zip']}]});if(selected.canceled||!selected.filePath)return null;
  if(avatar!==document)throw new Error('人物已更新，請重新儲存目前的動態。');
  if(document.expressionFamilyId){const packed=await exportExpressionFamily(document);if(avatar!==document)throw new Error('人物已更新。請重新建立整組表情備份。');await saveUserFile(selected.filePath,packed);return selected.filePath;}
  const motion=zipSync(Object.fromEntries(motionFiles(document.motionBundle).map(file=>[file.name,file.bytes])),{level:6});if(motion.length>MOTION_BUNDLE_LIMITS.compressedBytes)throw new Error('動態備份超過 32 MiB 安全上限。');let packed:Uint8Array=motion;
  if(document.scene){const scene=await sourceScenes.get(document.scene.id);if(!scene)throw new Error('找不到原始全景，未匯出會遺失原圖的備份。');const approved=document.scene.approvedSceneId?await sourceScenes.get(document.scene.approvedSceneId):undefined;if(document.scene.approvedSceneId&&!approved)throw new Error('找不到已確認的完整全景，未省略原圖。');packed=packSourceSceneProject(motion,scene,document.scene,scenePngInspector,approved??undefined);}
  if(avatar!==document)throw new Error('人物已更新。請重新建立備份。');await saveUserFile(selected.filePath,packed);return selected.filePath;
 });
 ipcMain.handle('motion:import',async event=>{
  fromMain(event);if(familyBusy||avatarChanges.busy)throw new Error('請等表情工作完成，再還原人物。');if(componentStorageBusy||componentInstallBusy||motionOperation||outputWindow||starting)throw new Error('請先停止鏡頭輸出並完成目前工作。');const generation=canonicalGeneration;
  const selected=await dialog.showOpenDialog(mainWindow!,{title:'還原人物備份或匯入動態包',properties:['openFile'],filters:[{name:'Belka 人物備份／動態工作包',extensions:['zip']}]});const file=selected.filePaths[0];if(selected.canceled||!file)return null;
  if((await stat(file)).size>EXPRESSION_FAMILY_BACKUP_LIMITS.outerBytes)throw new Error('家族備份超過129MiB安全上限。');const data=new Uint8Array(await readFile(file));if(data.length>EXPRESSION_FAMILY_BACKUP_LIMITS.outerBytes)throw new Error('家族備份超過129MiB。');
  const family=await importExpressionFamily(data,()=>{if(generation!==canonicalGeneration||componentStorageBusy||componentInstallBusy||motionOperation||outputWindow||starting)throw new Error('還原已取消，原人物仍保留。');});if(family)return family;
  const project=unpackSourceSceneProject(data,scenePngInspector),bundle=importMotionBundle([{name:'motion.zip',bytes:project?.motionZip??data}],{decodePng:decodeMotionPng});
  if(generation!==canonicalGeneration||componentStorageBusy||componentInstallBusy||motionOperation||outputWindow||starting)throw new Error('目前照片或操作已更新，原人物仍保留。');
  if(project?.approvedScene){const full=await sourceScenes.save(project.approvedScene);if(full.id!==project.reference.approvedSceneId)throw new Error('還原的完整全景來源不符。');if(generation!==canonicalGeneration)throw new Error('還原已取消，原人物仍保留。');}
  if(project){const scene=await sourceScenes.save(project.scene);if(scene.id!==project.reference.id)throw new Error('還原的原始場景來源不符。');}
  if(generation!==canonicalGeneration||componentStorageBusy||componentInstallBusy||motionOperation||outputWindow||starting)throw new Error('還原已取消或照片已更新，原人物仍保留。');
  canonicalGeneration++;speakingSince=null;motionReuseCandidate=bundle;canonicalSource={png:bundle.sourcePng,metadata:bundle.manifest.source,goal:'photo-repair',needsRepair:false};return{motionBundle:bundle,...(project?{scene:project.reference}:{})};
 });
 ipcMain.handle('avatar:set',async(event,document:AvatarDocument)=>{
  fromMain(event);if(familyBusy||avatarChanges.busy)throw new Error('請等表情切換或準備完成，再更換人物。');if(componentStorageBusy||componentInstallBusy||outputWindow||starting)throw new Error('請先停止輸出，再更換照片。');if(document.kind!=='clips')throw new Error('舊版素材需要重新準備動態，無法直接套用。');if(!document.scene?.approvedSceneId)throw new Error('請先完成完整場景與分層，再套用人物。');if(canonicalSource&&canonicalSource.metadata.source_sha256!==document.source.source_sha256)throw new Error('照片已更新，請等候目前照片完成準備。');if(!hasCurrentNeutralAnalysis(document))throw new Error('請重新分析照片，檢查中性表情。');
  const validationGeneration=canonicalGeneration,validationSource=canonicalSource;let next=validateDocument(document);await requireCompleteSourceScene(next.scene);if(validationGeneration!==canonicalGeneration||canonicalSource!==validationSource||componentStorageBusy||componentInstallBusy||outputWindow||starting)throw new Error('照片已更新或已取消，原人物仍保留。');const previous=avatar,previousCanonical=canonicalSource,previousReuse=motionReuseCandidate,sourceGeneration=canonicalGeneration;
  next=await bindDocumentFamily(next);if(canonicalGeneration!==sourceGeneration||canonicalSource!==validationSource||avatar!==previous)throw new Error('人物已更新，原人物仍保留。');
  releasePuppet(undefined,true);bodyState=null;bodyRendererAvailable=undefined;bodyRendererReason='';avatar=next;motionReuseCandidate=undefined;speakingSince=null;lastControllerAction=null;const original=avatarSourcePng(next);if(original)canonicalSource={png:original,metadata:next.source,goal:'photo-repair',needsRepair:false};const nextCanonical=canonicalSource;publishController();
  const persistence=persistAvatar(next);latestPersistence=persistence;
  try{await persistence;if(next.expressionFamilyId)activeFamily=(await familyStore.get(next.expressionFamilyId))??undefined;}catch(error){
   if(avatar===next){avatar=previous;if(canonicalGeneration===sourceGeneration){motionReuseCandidate=previousReuse;if(canonicalSource===nextCanonical)canonicalSource=previousCanonical;}bodyState=null;bodyRendererAvailable=undefined;bodyRendererReason='';speakingSince=null;lastControllerAction=null;publishController();}
   throw error;
  }
  return restoreImportedExpressionPreference(next);
 });
 ipcMain.handle('output:start',async(event,settings:OutputSettings)=>{fromMain(event);await startOutput(settings);});
 ipcMain.handle('output:stop',async event=>{fromMain(event);await stopOutput();});
 ipcMain.handle('output:document',event=>{if(event.sender!==outputWindow?.webContents||!avatar)throw new Error('沒有已準備的人物');return {document:avatar,settings:outputSettings,fps:selectedFps,motionEpoch,speakingSince,aim:aimState};});
 ipcMain.on('action',(event,name:unknown)=>{try{fromMain(event);action(name);}catch{/* Ignore untrusted messages. */}});
 ipcMain.handle('shortcuts',(event,mapping:Record<Action,string>|null)=>{
   fromMain(event);globalShortcut.unregisterAll();controllerShortcutReady=false;publishController();if(mapping===null)return [];
   if(!hasCurrentShortcutKeys(mapping))throw new Error('請為五個動作填入快捷鍵。');
   const failures:string[]=[],registered=new Set<string>();
   const actionLabels:Record<Action,string>={nod:'點頭','look-left':'看左邊','look-right':'看右邊',neutral:'回到待機',talk:'說話／停止說話'};
   for(const name of ACTIONS){
     const accelerator=normalizeShortcutAccelerator(mapping[name],process.platform),label=actionLabels[name];
     if(!accelerator){failures.push(label+'：請點選欄位，再按下包含 Ctrl、Command 或 Alt 的組合鍵');continue;}
     if(registered.has(accelerator)){failures.push(label+'：'+shortcutLabel(accelerator,process.platform)+' 已用於另一個動作，請換一組');continue;}
     try{if(globalShortcut.register(accelerator,()=>action(name)))registered.add(accelerator);else failures.push(label+'：'+shortcutLabel(accelerator,process.platform)+' 無法使用，可能已被其他程式占用，請換一組');}catch{failures.push(label+'：快捷鍵無法使用，請換一組');}
   }
   const controllerKey=normalizeShortcutAccelerator('CommandOrControl+Alt+0',process.platform)!;
   if(registered.has(controllerKey))failures.push('小控制窗：'+shortcutLabel(controllerKey,process.platform)+' 已用於另一個動作');else try{controllerShortcutReady=globalShortcut.register(controllerKey,()=>void showController(true).catch(error=>status({...outputStatus,message:String(error)})));if(!controllerShortcutReady)failures.push('小控制窗：'+shortcutLabel(controllerKey,process.platform)+' 已被其他程式占用');}catch{failures.push('小控制窗快捷鍵無法使用');}publishController();
   for(const key of FRAME_KEYS){
     const raw=preferences.framingKeys?.[key];
     if(!raw)continue;
     const accelerator=normalizeShortcutAccelerator(raw,process.platform);
     const enabled=()=>{const current=controllerSnapshot();return current.ready&&!current.busy&&current.output!=='stopping'&&preferences.globalEnabled&&preferences.framingKeys?.[key]===raw;};
     try{
       if(accelerator&&accelerator!==controllerKey&&!registered.has(accelerator)&&globalShortcut.register(accelerator,()=>{
        void framing.shortcut(key,enabled).catch(()=>mainWindow?.webContents.send('framing:notice','請在小控制窗確認完整場景與已儲存的機位。'));
       }))registered.add(accelerator);
       else failures.push(FRAME_LABELS[key]+'的組合鍵已占用，請換一組。');
     }catch{failures.push(FRAME_LABELS[key]+'的組合鍵無法使用，請換一組。');}
   }
   return failures;
 });
 mainWindow=new BrowserWindow({width:1100,height:850,minWidth:540,minHeight:480,show:false,title:formatBuildTitle(buildIdentity),backgroundColor:'#07080A',webPreferences:{preload:path.join(root,'dist','preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false}});
 // Only the local preview may omit invisible pixel work. The output window
 // must keep its own animation clock and can never receive this message.
 const previewContents=mainWindow.webContents;
 mainWindow.on('minimize',()=>previewContents.send('preview:minimized',true));
 mainWindow.on('restore',()=>previewContents.send('preview:minimized',false));
 startupTimeline.mark('window-created');mainWindow.once('show',()=>startupTimeline.mark('first-window-visible'));mainWindow.once('ready-to-show',()=>{if(closing||!mainWindow||mainWindow.isDestroyed())return;if(process.env.BELKA_SMOKE!=='1')mainWindow.show();startupWork!.windowPainted();});
 lockBuildTitle(mainWindow,buildIdentity);secureWindow(mainWindow);const mainConsumerId=mainWindow.webContents.id;mainWindow.on('closed',()=>{mainWindow=null;avatarChanges.dropSender(mainConsumerId);app.quit();});
 await mainWindow.loadURL('belka://app/');
 if(process.env.BELKA_SMOKE==='1')console.log('BELKA_APP_READY');
}).catch(error=>{console.error(error);app.exit(1);});
app.on('before-quit',event=>{
 globalShortcut.unregisterAll();if(quitReady)return;event.preventDefault();if(closing)return;closing=true;
 startupWork?.cancel();avatarChanges.cancel();clearInterval(controllerLeaseTimer);releaseAim(undefined,true);controllerWindow?.destroy();componentOperation?.controller.abort();cudaProbeCache?.controller?.abort();motionOperation?.abort();void Promise.allSettled([startupWork?.drain(),stopOutput(),motionPreparation?.cancel(),addonPreparation?.cancel(),(componentOperation?.service??componentInstallation)?.cancel(),componentStorageOperation,latestPersistence,manifestWrites,preferenceStore.get(),...pendingFileWrites]).finally(()=>{quitReady=true;app.quit();});
});
