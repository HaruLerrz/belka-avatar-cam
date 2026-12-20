import type {StartupSnapshot} from './startup-lifecycle.js';
import {expressionUiState} from './expression-ui.js';
import type {ExpressionFamilyState,ExpressionFamilyLevel} from './shared.js';
import {installIllustratedHelp} from './illustrated-help.js';
import {newerFrame,sampleFrame,type FrameMotion} from '../../packages/avatar-core/src/live-framing.js';
import {FRAME_LABELS,FRAME_KEYS,type FrameKey,type FrameKeys} from './framing-contract.js';
import {sceneOutputRect,sceneContentRect,type SceneContentRect} from '../../packages/avatar-core/src/scene-view.js';
import {SceneFrameEditor} from './frame-editor.js';
import {DEFAULT_FRAME_VIEW,type FrameView} from '../../packages/avatar-core/src/frame-view.js';
import {BodyLayerWebGL} from '../../packages/avatar-core/src/body-layer-webgl.js';
import {canonicalBodyLayerPhoto,canonicalBodyLayerScene,type CanonicalBodyLayers} from './body-layer-source.js';
import {sampleAim} from '../../packages/avatar-core/src/aim-control.js';
import {SignalArtifacts,shouldFreezeFrame} from '../../packages/avatar-core/src/signal-artifacts.js';
import type {AimTransition} from '../../packages/avatar-core/src/aim-control.js';
import {isMacOBSGuideState,macCameraApprovalLocation,macOBSPrimaryLabel,emptyMacCameraEvidence,nextMacCameraEvidence,type MacOBSGuideState} from './mac-obs-guide.js';
import {createClipPlayer,hasSpeaking,type ClipPlayer} from '../../packages/avatar-core/src/clip-player.js';
import {CcdSensor} from '../../packages/avatar-core/src/ccd-sensor.js';
import {hasExpressionProfile,hasLookControl,hasCameraGaze,hasReliableBodyLean,hasForegroundPatches,hasCurrentSpeaking,hasExpression,hasCurrentExpression,hasCurrentCameraMotion,needsForegroundTextureUpgrade} from '../../packages/avatar-core/src/motion-clips.js';
import {previewWarnings} from './preview-warnings.js';
import type {MotionBundle} from '../../packages/avatar-core/src/motion-bundle.js';
import {createMeshAvatar,type MeshAvatar} from 'mesh-avatar';
import {ProgressEta} from './progress-eta.js';
import {formatBuildTitle} from './build-identity.js';
import {cameraSelectionGuidance} from './camera-guidance.js';
import {shortcutLabel,normalizeShortcutAccelerator,acceleratorFromKeyboardEvent} from './shortcut-labels.js';
import {preparePhoto,inspectPhotoExpression,SourcePhotoNeedsPreparationError} from '../../packages/avatar-core/src/photo-preparation.js';
import {alignGeneratedClosedEyes,GeneratedAlignmentError} from '../../packages/avatar-core/src/generated-alignment.js';
import {MotionController} from '../../packages/avatar-core/src/motion-controller.js';
import {ACTIONS,PRESETS,DEFAULT_OUTPUT_SETTINGS,previewConfiguration,restoreShortcutMapping,hasCurrentNeutralAnalysis,avatarSourcePng,type SourceSceneDocument,type SourceSceneReference,type SceneWorkflowDraft,type MotionPreparationInput,type ClipAvatarDocument,type Action,type AvatarDocument,type GeneratedInputs,type AppPreferences,type OutputSettings,type OutputStatus,type Quality,type SourceMetadata} from './shared.js';
const element=<T extends HTMLElement=HTMLElement>(id:string):T=>{const found=document.getElementById(id);if(!found)throw new Error('Missing '+id);return found as T;};
const context=(canvas:HTMLCanvasElement):CanvasRenderingContext2D=>{const c=canvas.getContext('2d');if(!c)throw new Error('無法建立畫面，請重新啟動程式。');return c;};
const blob=(bytes:Uint8Array,type='image/png'):Blob=>new Blob([new Uint8Array(bytes)],{type});
const png=async(canvas:HTMLCanvasElement):Promise<Uint8Array>=>new Uint8Array(await(await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('無法整理圖片。')),'image/png'))).arrayBuffer());
const image=async(url:string):Promise<HTMLImageElement>=>new Promise((resolve,reject)=>{const value=new Image();value.onload=()=>resolve(value);value.onerror=()=>reject(new Error('圖片讀取失敗，請重新準備素材。'));value.src=url;});
const message=(error:unknown):string=>{const value=error instanceof Error?error.message:String(error);return value.includes('Error: ')?value.slice(value.lastIndexOf('Error: ')+7):value;};
let startupState:StartupSnapshot|undefined,startupRestoring=typeof window.belka.startupState==='function',startupRestoreError='',startupSessionGeneration=0;
let startupSession:Promise<void>|undefined,startupPreviewReported=false,startupEligibilityReported=false,startupReportBusy=false;
function emitStartupPhase(event:'renderer-restore-start'|'renderer-restore-end'|'renderer-png-decode-start'|'renderer-png-decode-end'|'renderer-webgl-start'|'renderer-webgl-end',outcome?:import('./startup-timeline.js').StartupOutcome,durationMs?:number):void{if(!startupRestoring||!startupState||new URLSearchParams(location.search).has('output')||typeof window.belka.startupPhase!=='function')return;void window.belka.startupPhase({event,run:startupState.avatar.run,...(outcome?{outcome}:{}),...(durationMs!==undefined?{durationMs}:{})}).catch(()=>{});}
function startupSourceBusy():boolean{return startupRestoring||Boolean(startupState&&['waiting','loading','error'].includes(startupState.avatar.state));}
function renderStartupState():void{
 const panel=document.getElementById('startup-panel');if(!panel)return;const state=startupState?.avatar,failed=startupRestoreError||state?.state==='error',loading=startupRestoring||state?.state==='waiting'||state?.state==='loading';panel.hidden=!loading&&!failed;
 element('startup-title').textContent=failed?'人物載入未完成':state?.phase==='checking-expression-family'?'正在檢查已保存的表情':'正在載入已保存的人物';
 element('startup-description').textContent=failed?(startupRestoreError||'已保存的素材仍保留。可以重新載入，或改用其他照片。'):state?.phase==='checking-expression-family'?'正在核對原照與已保存表情；完成後就會顯示預覽。設定仍可瀏覽。':'正在讀取及核對已保存素材，完成後顯示預覽。設定仍可瀏覽；這個步驟不會重新製作人物。';
 element('retry-startup').hidden=!failed;element('skip-startup').hidden=!loading&&!failed;
}
function acceptStartupState(value:StartupSnapshot):void{if(startupState&&value.avatar.run<startupState.avatar.run)return;startupState=value;renderStartupState();setButtons();}
function reportStartupPreview():void{
 if(!startupState||startupSourceBusy()||startupReportBusy||currentDocument?.kind!=='clips'||!clipPlayer||!sceneComplete||typeof window.belka.startupPreviewReady!=='function')return;
 const eligible=!element<HTMLButtonElement>('output').disabled;if(startupPreviewReported&&(!eligible||startupEligibilityReported))return;const run=startupState.avatar.run;startupReportBusy=true;
 void window.belka.startupPreviewReady(run,eligible).then(()=>{if(startupState?.avatar.run===run){startupPreviewReported=true;if(eligible)startupEligibilityReported=true;}}).catch(error=>{if(startupState?.avatar.run===run)element('preparation').textContent=message(error);}).finally(()=>{startupReportBusy=false;if(startupState?.avatar.run!==run)reportStartupPreview();});
}
async function restoreStartupSession(retry=false):Promise<void>{
 if(startupSession)return startupSession;const ticket=++startupSessionGeneration;startupRestoring=true;startupRestoreError='';startupPreviewReported=false;startupEligibilityReported=false;renderStartupState();setButtons();
 const current=()=>{if(ticket!==startupSessionGeneration)throw new Error('啟動載入已取消，原資料仍保留。');};
 const run=(async()=>{try{
  const cached=retry?await window.belka.retryStartupAvatar():await window.belka.restoreAvatar();if(ticket!==startupSessionGeneration)return;const draft=await window.belka.loadSceneWorkflow();if(ticket!==startupSessionGeneration)return;
  if(draft){if(cached?.kind==='clips'&&cached.scene&&await window.belka.hasCompleteSourceScene(cached.scene)){const original=avatarSourcePng(cached);if(original){const canvas=await canonicalCanvas(original);current();bodyWorkflowSaved={document:cached,canvas,hash:cached.source.source_sha256};}}if(ticket!==startupSessionGeneration)return;sceneWorkflow=draft;try{await resumeSceneWorkflow(draft,cached?.sourceLabel??'製作中的素材',current);}catch(error){if(ticket!==startupSessionGeneration)return;element('preparation').textContent='已保存的準備階段與素材仍保留：'+message(error);element('retry-preparation').hidden=false;element('retry-preparation').textContent='重新載入這一步';}}
  else if(cached){const source=avatarSourcePng(cached);if(source){if(cached.kind==='clips')await useMotionBundle(cached.motionBundle,cached.sourceLabel,cached.scene,cached.expressionFamilyId,hasCurrentNeutralAnalysis(cached)?cached:undefined);else{const scene=await window.belka.saveSourceScene({kind:'photo',photoPng:source});current();await beginSceneWorkflow(scene,cached.sourceLabel,'scene',DEFAULT_FRAME_VIEW,true,current);}}}
  if(ticket!==startupSessionGeneration)return;try{expressionFamily=await window.belka.getExpressionFamily();}catch(error){expressionError=message(error);}
 }catch(error){if(ticket!==startupSessionGeneration)return;startupRestoreError=message(error);}
 finally{if(ticket===startupSessionGeneration){startupRestoring=false;renderStartupState();setButtons();}}})();startupSession=run;try{await run;}finally{if(startupSession===run)startupSession=undefined;}
}
async function skipStartupSession():Promise<void>{
 ++startupSessionGeneration;++preparationToken;startupSession=undefined;if(editingFraming)closeSceneFraming();else frameEditor.dispose();const value=await window.belka.skipStartupAvatar();dispose();currentDocument=null;currentSource=null;hasSource=false;sceneComplete=false;pendingMotion=undefined;sceneWorkflow=undefined;approvedScene=undefined;currentLayers=undefined;bodyWorkflowSaved=undefined;preparing=false;startupRestoring=false;startupRestoreError='';startupPreviewReported=false;startupEligibilityReported=false;acceptStartupState(value);element('photo-name').textContent='先選一張你的照片';element('preparation').textContent='已停止載入。原人物與所有檔案仍保留，可以改選照片。';stageContext.clearRect(0,0,stage.width,stage.height);element('empty-state').hidden=false;element('preview-label').hidden=true;element('select-photo').focus();
}
const progressEta=new ProgressEta();
let progressTicker:ReturnType<typeof setInterval>|undefined;let progressStarted=0,progressLastUpdate=0,progressTitle='',progressDetail='';let progressArea:'photo'|'components'|'motion'|'directions'|'speaking'|'expression'|'body'='photo';
function beginProgress(title:string,area:'photo'|'components'|'motion'|'directions'|'speaking'|'expression'|'body'='photo'):void{
 if(progressTicker)clearInterval(progressTicker);progressEta.reset();progressEta.update({phase:title},performance.now());progressArea=area;const panel=element('preparation-progress');element(foregroundUpgradeOperation?'foreground-upgrade-progress-slot':area==='expression'?'expression-progress-slot':area==='body'?'body-progress-slot':area==='speaking'?'speaking-progress-slot':area==='directions'?'direction-progress-slot':area==='components'?'component-progress-slot':area==='motion'?'motion-progress-slot':'photo-progress-slot').append(panel);
 element('local-preparation').classList.toggle('is-working',area==='motion'&&(preparing||componentsInstalling));progressStarted=progressLastUpdate=performance.now();progressTitle=title;progressDetail='';panel.hidden=false;element<HTMLProgressElement>('preparation-meter').removeAttribute('value');element('progress-percent').textContent='';renderProgress();progressTicker=setInterval(renderProgress,1000);
 requestAnimationFrame(()=>{const rect=panel.getBoundingClientRect();if(rect.top<0||rect.bottom>innerHeight)panel.scrollIntoView({block:'nearest',behavior:'instant'});});
}
function renderProgress():void{element('progress-title').textContent=progressTitle;const elapsed=Math.max(0,Math.floor((performance.now()-progressStarted)/1000));const wait=Math.floor((performance.now()-progressLastUpdate)/1000);element('progress-eta').textContent=progressEta.text(performance.now());element('progress-detail').textContent=(progressDetail?progressDetail+' · ':'')+'已用 '+(elapsed<60?elapsed+' 秒':Math.floor(elapsed/60)+' 分 '+elapsed%60+' 秒')+(wait>=15?' · 進度暫時沒有更新。你可以繼續等候或取消。':'');}
function updateProgress(title:string,completed?:number,total?:number,detail='',eta?:{phase:string;seconds?:number|undefined;trackRate?:boolean|undefined}):void{progressTitle=title;progressDetail=detail;progressLastUpdate=performance.now();progressEta.update({phase:eta?.phase??title,completed,total,estimatedSeconds:eta?.seconds,trackRate:eta?.trackRate},progressLastUpdate);const meter=element<HTMLProgressElement>('preparation-meter');if(typeof completed==='number'&&typeof total==='number'&&Number.isFinite(completed)&&Number.isFinite(total)&&total>0){meter.max=total;meter.value=Math.max(0,Math.min(total,completed));element('progress-percent').textContent=Math.round(meter.value/total*100)+'%';meter.setAttribute('aria-valuetext',detail||String(Math.round(completed/total*100))+'%');}else{element('progress-percent').textContent='處理中';meter.removeAttribute('value');meter.setAttribute('aria-valuetext','正在處理，進度暫時無法換算為百分比');}renderProgress();}
function endProgress():void{if(progressTicker)clearInterval(progressTicker);progressTicker=undefined;element('preparation-progress').hidden=true;}
let latestEyesFollowHead=false,controllerRevision=-1,latestBody:import('../../packages/avatar-core/src/aim-control.js').AimTransition|null=null;let bodyGpu:BodyLayerWebGL|undefined,bodyPixels:Uint8ClampedArray|undefined,bodyFailureReported=false;
let expressionFamily:ExpressionFamilyState|undefined,expressionError='',expressionPreparationToken:number|undefined;
function renderExpressionControls():void{const ui=expressionUiState(expressionFamily,currentDocument?.kind==='clips'&&expressionFamily?.sourceId===currentDocument.source.source_id,preparing||avatarSwapping||componentsInstalling||componentsReleasing||repairBusy,!['stopped','error'].includes(outputState));const select=element<HTMLSelectElement>('expression-level');select.value=String(ui.desired);select.disabled=ui.disabled;for(const option of Array.from(select.options))option.disabled=ui.blockedLevels.includes(Number(option.value) as ExpressionFamilyLevel);const button=element<HTMLButtonElement>('prepare-expression');button.hidden=!ui.showButton;button.disabled=ui.buttonDisabled;button.textContent=ui.buttonLabel;element('expression-status').textContent=expressionError||ui.status;}
let liveFrame:FrameMotion|undefined;
function acceptFrame(motion:FrameMotion):void{
 if(newerFrame(motion,liveFrame))liveFrame=motion;
}
function acceptControllerView(state:import('./shared.js').ControllerState):void{if(state.revision<controllerRevision)return;controllerRevision=state.revision;if(state.framing)acceptFrame(state.framing);else liveFrame=undefined;latestBody=state.body??null;const previous=latestEyesFollowHead;latestEyesFollowHead=state.eyesFollowHead??false;clipPlayer?.setEyesFollowHead(latestEyesFollowHead);if(!avatarSwapping)clipPlayer?.setExpression(state.expressionFamily?.activeLevel??0);if(state.expressionFamily){expressionFamily=state.expressionFamily;if(!new URLSearchParams(location.search).has('output'))renderExpressionControls();}if(previous!==latestEyesFollowHead)nativeFrameKey='';}
let clipEpoch=0;
let offset=0;const now=():number=>performance.now()/1000+offset;
async function calibrateClock():Promise<void>{let best=Infinity;for(let i=0;i<3;i++){const before=performance.now(),remote=await window.belka.clock(),after=performance.now();if(after-before<best){best=after-before;offset=remote-(before+after)/2000;}}}
let currentDocument:AvatarDocument|null=null,currentSource:HTMLCanvasElement|null=null;
let setupCanInstall=false,setupCanManage=false,repairBusy=false,aiInstructionsReady=false,shortcutPlatform='win32';
let accelerationChanging=false;
let accelerationInfo:import('./shared.js').AccelerationSnapshot|undefined;
let componentWorkflowPending=false;
let componentsReleasing=false;let componentStorageInfo:Awaited<ReturnType<typeof window.belka.componentStorage>>|undefined;
let componentsInstalling=false,componentsReady=false,componentPlan:import('./component-installation.js').ComponentPlan|undefined;
let framingKeys:FrameKeys={};
let shortcutMapping=restoreShortcutMapping(null);let latestAim:AimTransition|null=null;
let preparing=false,preparationFinalizing=false,hasSource=false,preparationToken=0,outputState:OutputStatus['state']='stopped',paused=false,frameRate:number=PRESETS[DEFAULT_OUTPUT_SETTINGS.quality].fps;
let macPlatform=false,macGuideShown=false;let macGuideState:MacOBSGuideState|undefined;let macCameraEvidence=emptyMacCameraEvidence();
function renderMacCameraEvidence():void{if(!macPlatform)return;const list=element('mac-camera-evidence');list.replaceChildren();for(const text of ['輸出程式：'+(macCameraEvidence.helperReady?'已就緒':'等待回應'),'鏡頭裝置：'+(macCameraEvidence.deviceOpened?'已開啟':'等待開啟'),'第一幀：'+(macCameraEvidence.firstFrame?'已送出':'等待第一幀'),'請在會議軟體的個人預覽確認畫面']){const item=document.createElement('li');item.textContent=text;list.append(item);}}
let sceneWorkflow:SceneWorkflowDraft|undefined,approvedScene:SourceSceneDocument|undefined;let sceneComplete=false;let existingSceneSourceId:string|undefined;
let activeSceneRef:SourceSceneReference|undefined;let editingFraming=false,framingSaving=false;let framingDraft:{scene:SourceSceneDocument;name:string;warnings:string[];derivedFrom?:SourceMetadata;paused:boolean;legacy:boolean;role:'scene-confirm'|'layers-confirm'|'output-view'}|undefined;
let aiGoal:'photo-repair'|'body-layer'='photo-repair';let currentLayers:CanonicalBodyLayers|undefined;
let bodyWorkflowSaved:{document:ClipAvatarDocument;canvas:HTMLCanvasElement;hash:string}|undefined;
let activeSourceHash='';
let foregroundUpgradeOperation:{controller:AbortController;saved:ClipAvatarDocument}|undefined;
let pendingMotion:{input:MotionPreparationInput;name:string;assessment:import('../../packages/avatar-core/src/source-expression.js').SourceExpressionAssessment;warnings:string[];derivedFrom?:SourceMetadata;scene?:SourceSceneReference}|undefined;
let clipPlayer:ClipPlayer|undefined,clipImages:Record<string,ImageBitmap>={};
let avatarSwapping=false,avatarChangeRevision=-1,avatarPreparedRevision=-1,avatarResourceGeneration=0;
let pendingClipBitmapLoad:Promise<Record<string,ImageBitmap>>|undefined;
let engine:MeshAvatar|undefined,timer:ReturnType<typeof setInterval>|undefined,motion:MotionController|undefined,releaseUrls:(()=>void)|undefined;
const stage=element<HTMLCanvasElement>('preview'),stageContext=context(stage);
const frameEditor=new SceneFrameEditor(element<HTMLCanvasElement>('framing-source'),element<HTMLCanvasElement>('framing-output'),view=>{element<HTMLInputElement>('framing-zoom').value=String(view.zoom);element('framing-zoom-value').textContent=view.zoom.toFixed(2)+'×';});
const sensorCanvas=document.createElement('canvas');sensorCanvas.width=320;sensorCanvas.height=180;
const sensorContext=sensorCanvas.getContext('2d',{willReadFrequently:true})!;
const sensorPixels=new ImageData(320,180);let legacyCcd:CcdSensor|undefined;let cameraTexture:'off'|'standard'|'strong'|'webcam'='webcam';let naturalBlinkEnabled=true;let signalArtifacts=false,signalHasFrame=false;let signalFx:SignalArtifacts|undefined;
let nativeSceneSize:{width:number;height:number}|undefined;
const viewCanvas=document.createElement('canvas');viewCanvas.width=1280;viewCanvas.height=720;const viewContext=viewCanvas.getContext('2d',{willReadFrequently:true})!;
const viewInput=new ImageData(1280,720);
let previewMinimized=false;
// Keep a single unfiltered composite while panning across an unchanged pose.
// A fresh patch (including an eye/mouth overlay) always has a new ImageData.
let composed:{raw:ImageData;sideways:number;forward:number;uploaded:boolean}|undefined;
const nativeCanvas=document.createElement('canvas');nativeCanvas.width=1280;nativeCanvas.height=720;const nativeContext=nativeCanvas.getContext('2d',{willReadFrequently:true})!;let nativeNeutral:ImageBitmap|undefined,nativeBackground:ImageBitmap|undefined,nativeForeground=false,nativeCcd:CcdSensor|undefined,nativePixels:ImageData|undefined,nativeRaw:ImageData|undefined,nativeFrameKey='';
const compositeCanvas=document.createElement('canvas');compositeCanvas.width=1280;compositeCanvas.height=720;const compositeContext=compositeCanvas.getContext('2d',{willReadFrequently:true})!;
const runtimeCanvas=document.createElement('canvas');runtimeCanvas.className='runtime-canvas';runtimeCanvas.setAttribute('aria-hidden','true');document.body.append(runtimeCanvas);
const cutout=document.createElement('canvas'),cut=context(cutout);
let lastTick=now(),sourceImage:HTMLImageElement|undefined,maskImage:HTMLImageElement|undefined,closedPatch:HTMLCanvasElement|undefined;
const labels:Record<Action,string>={nod:'點頭','look-left':'向左看（你的左側）','look-right':'向右看（你的右側）',neutral:'回到待機',talk:'說話／停止說話'};
function dispose():void{avatarResourceGeneration++;for(const bitmap of new Set(Object.values(clipImages)))bitmap.close();nativeSceneSize=undefined;composed=undefined;bodyGpu?.destroy();bodyGpu=undefined;bodyPixels=undefined;bodyFailureReported=false;signalHasFrame=false;signalFx=undefined;if(timer)clearInterval(timer);timer=undefined;engine?.destroy();engine=undefined;motion=undefined;clipPlayer=undefined;clipImages={};legacyCcd=undefined;nativeNeutral=undefined;nativeBackground=undefined;nativeForeground=false;nativeCcd=undefined;nativePixels=undefined;nativeRaw=undefined;nativeFrameKey='';releaseUrls?.();releaseUrls=undefined;sourceImage=undefined;maskImage=undefined;closedPatch=undefined;}
/** Decode one active bank only; stale asynchronous work closes its own resources. */
async function loadClipBitmaps(documentData:ClipAvatarDocument,native:boolean,generation:number):Promise<Record<string,ImageBitmap>>{
 const decodeStarted=performance.now();let decodeOutcome:'ready'|'error'='error';emitStartupPhase('renderer-png-decode-start');try{
 const assets=Object.entries(documentData.motionBundle.atlases).filter((entry):entry is [string,NonNullable<typeof entry[1]>]=>Boolean(entry[1])).map(([id,atlas])=>({id,...atlas}));
 if(hasReliableBodyLean(documentData.motionBundle)&&documentData.motionBundle.bodyLean)assets.push({id:'body-background',...documentData.motionBundle.bodyLean.background});
 if(native){const neutral=documentData.motionBundle.neutral;if(!neutral||neutral.width!==1280||neutral.height!==720)throw new Error('缺少完整的中性畫面。請重新製作動態。');assets.push({id:'native-neutral',...neutral});}
 let decoded=0;for(const asset of assets){decoded+=asset.width*asset.height*4;if(!Number.isSafeInteger(decoded)||decoded>96*1024*1024||asset.png.length<24)throw new Error('人物影像超過安全解碼容量。');const header=new DataView(asset.png.buffer,asset.png.byteOffset,asset.png.byteLength);if(header.getUint32(16)!==asset.width||header.getUint32(20)!==asset.height)throw new Error('人物圖集尺寸與已驗證素材不符。');}
 const loaded:Record<string,ImageBitmap>={};try{for(const asset of assets){const bitmap=await createImageBitmap(blob(asset.png),{premultiplyAlpha:'none',colorSpaceConversion:'none'});loaded[asset.id]=bitmap;if(generation!==avatarResourceGeneration)throw new Error('人物載入已被較新的切換取代。');if(bitmap.width!==asset.width||bitmap.height!==asset.height)throw new Error('人物影像解碼尺寸不符。');}decodeOutcome='ready';return loaded;}catch(error){for(const bitmap of Object.values(loaded))bitmap.close();throw error;}
 }finally{emitStartupPhase('renderer-png-decode-end',decodeOutcome,performance.now()-decodeStarted);}
}
function activeAvatarExpression(state:import('./shared.js').ControllerState):0|1|2|3{return state.expressionFamily.activeLevel;}
function checkAvatarExpression(documentData:AvatarDocument,state:import('./shared.js').ControllerState):void{
 const level=activeAvatarExpression(state),profile=documentData.kind==='clips'?documentData.motionBundle.manifest.preparation.expression_profile:undefined;
 if(level===0?profile!==undefined:documentData.kind!=='clips'||!hasExpressionProfile(documentData.motionBundle,level))throw new Error('人物動態與目前表情不一致，已保留切換前畫面。');
}
function restoreAvatarController(state:import('./shared.js').ControllerState):void{
 clipEpoch=state.motionEpoch;latestAim=state.aim;latestBody=state.body;clipPlayer?.reset(clipEpoch);clipPlayer?.setExpression(activeAvatarExpression(state));acceptControllerView(state);
 if(state.aim)clipPlayer?.applyAim(state.aim);if(typeof state.speakingSince==='number'&&clipPlayer?.hasSpeaking)clipPlayer.trigger('talk',state.speakingSince);else if(state.lastAction&&state.lastAction.name!=='talk'&&state.lastAction.atSeconds>=clipEpoch)clipPlayer?.trigger(state.lastAction.name,state.lastAction.atSeconds);
}
async function consumeAvatarChange(change:import('./shared.js').AvatarChange):Promise<void>{
 if(!Number.isSafeInteger(change.revision)||change.revision<0)return;
 if(change.phase==='commit'){
  if(change.revision!==avatarChangeRevision||avatarPreparedRevision!==change.revision||!currentDocument)return;
  try{checkAvatarExpression(currentDocument,change.controller);restoreAvatarController(change.controller);avatarSwapping=false;paused=false;updatePreviewLabel();if(new URLSearchParams(location.search).has('output'))schedule();else refreshPreview();
   setTimeout(()=>{if(change.revision!==avatarChangeRevision||avatarSwapping||currentDocument?.kind!=='clips'||typeof window.belka.bodyRenderingStatus!=='function')return;const ready=Boolean(bodyGpu?.available);void window.belka.bodyRenderingStatus({sourceSha256:currentDocument.source.source_sha256,ready,...(!ready?{reason:(element('body-status').textContent||'此電腦無法啟用身體合成。').slice(0,300)}:{})}).catch(()=>{});},0);}catch(error){await window.belka.acknowledgeAvatarChange({revision:change.revision,ok:false,error:message(error).slice(0,600)}).catch(()=>{});}return;
 }
 if(change.revision<=avatarChangeRevision)return;avatarChangeRevision=change.revision;avatarPreparedRevision=-1;avatarSwapping=true;paused=true;if(timer)clearInterval(timer);timer=undefined;
 try{
  checkAvatarExpression(change.document,change.controller);const width=stage.width,height=stage.height,fps=frameRate;await mount(change.document,width,height,fps,change.controller.speakingSince,{controller:change.controller,deferPresentation:true});
  if(change.revision!==avatarChangeRevision)return;avatarPreparedRevision=change.revision;await window.belka.acknowledgeAvatarChange({revision:change.revision,ok:true});
 }catch(error){if(change.revision!==avatarChangeRevision||!avatarSwapping)return;dispose();await window.belka.acknowledgeAvatarChange({revision:change.revision,ok:false,error:message(error).slice(0,600)}).catch(()=>{});}
}
function draw():void{
 if(avatarSwapping)return;
 const t=now(),signalTime=Math.floor(Math.max(0,t-clipEpoch)*frameRate+1e-8)/frameRate;
 if(signalArtifacts&&signalHasFrame&&clipPlayer&&currentDocument&&shouldFreezeFrame(signalTime,currentDocument.seed))return;
 if(paused)return;
 if(clipPlayer&&nativeNeutral&&nativePixels){
  // Advance the same player, even when the OS hides the local window.
  const frame=clipPlayer.sample(t);
  if(previewMinimized&&outputState==='sending'&&liveFrame&&!editingFraming)return;
  const atlas=clipImages[frame.clipId],r=frame.sourceRect,destination=frame.destinationRect;if(!atlas||!destination)return;const key=frame.clipId+':'+frame.frameIndex+':'+(frame.overlay?frame.overlay.clipId+':'+frame.overlay.frameIndex:'base');
  if(nativeFrameKey!==key||!nativeRaw){
   nativeContext.globalCompositeOperation='copy';nativeContext.drawImage(nativeNeutral,0,0);nativeContext.globalCompositeOperation='source-over';
   if(nativeForeground)nativeContext.clearRect(destination.x,destination.y,destination.width,destination.height);
   nativeContext.drawImage(atlas,r.x,r.y,r.width,r.height,destination.x,destination.y,destination.width,destination.height);
   if(frame.overlay){const o=frame.overlay,patch=clipImages[o.clipId];if(!patch)return;if(nativeForeground)nativeContext.clearRect(o.destinationRect.x,o.destinationRect.y,o.destinationRect.width,o.destinationRect.height);nativeContext.drawImage(patch,o.sourceRect.x,o.sourceRect.y,o.sourceRect.width,o.sourceRect.height,o.destinationRect.x,o.destinationRect.y,o.destinationRect.width,o.destinationRect.height);}
   nativeRaw=nativeContext.getImageData(0,0,1280,720);nativeFrameKey=key;
  }
  let bodySource:Uint8ClampedArray=nativeRaw.data;
  if(nativeForeground){
   const posture=sampleAim(latestBody,t);
   if(bodyGpu&&bodyPixels){
    const sideways=-posture.x, forward=Math.max(0,posture.y);
    try{
     if(composed?.raw!==nativeRaw||composed.sideways!==sideways||composed.forward!==forward||!bodyGpu.available){
      bodyGpu.composeInto(nativeRaw.data,{sideways,forward},bodyPixels,nativeFrameKey);
      composed={raw:nativeRaw,sideways,forward,uploaded:false};
     }
     bodySource=bodyPixels;
    }catch(error){reportBodyFailure(error);}
   }
   if(!bodyGpu){if(!nativeBackground)return;compositeContext.globalCompositeOperation='copy';compositeContext.drawImage(nativeBackground,0,0);compositeContext.globalCompositeOperation='source-over';compositeContext.drawImage(nativeCanvas,0,0);bodySource=compositeContext.getImageData(0,0,1280,720).data;}
  }
  if(nativeSceneSize&&currentDocument?.scene?.modelSpace==='full-scene-v1'){
   const view=editingFraming&&framingDraft?.role==='output-view' ? frameEditor.view :
    liveFrame ? sampleFrame(liveFrame,t) : currentDocument.scene.view;
   const r=sceneOutputRect(nativeSceneSize.width,nativeSceneSize.height,view);
   if(r.x!==0||r.y!==0||r.width!==1280||r.height!==720){
    if(bodySource!==viewInput.data)viewInput.data.set(bodySource);
    if(!composed?.uploaded){
     compositeContext.putImageData(viewInput,0,0);
     if(composed)composed.uploaded=true;
    }
    viewContext.globalCompositeOperation='copy';
    viewContext.drawImage(compositeCanvas,r.x,r.y,r.width,r.height,0,0,1280,720);
    bodySource=viewContext.getImageData(0,0,1280,720).data;
   }
  }
  const contentTick=Math.floor(Math.max(0,t-clipEpoch)*frameRate+1e-8);nativePixels.data.set(nativeCcd?nativeCcd.process(bodySource,contentTick/frameRate):bodySource);if(signalFx)nativePixels.data.set(signalFx.process(nativePixels.data,contentTick/frameRate));signalHasFrame=true;
  if(stage.width===1280&&stage.height===720)stageContext.putImageData(nativePixels,0,0);else{if(composed)composed.uploaded=false;compositeContext.putImageData(nativePixels,0,0);stageContext.globalCompositeOperation='copy';stageContext.imageSmoothingEnabled=true;stageContext.imageSmoothingQuality='high';stageContext.drawImage(compositeCanvas,0,0,stage.width,stage.height);}if(editingFraming&&framingDraft?.role==='output-view')frameEditor.showRenderedPreview(stage);return;
 }
 if(clipPlayer&&!nativeNeutral){const frame=clipPlayer.sample(t),atlas=clipImages[frame.clipId];if(!atlas)return;const r=frame.sourceRect;
  sensorContext.globalCompositeOperation='source-over';sensorContext.fillStyle='#101111';sensorContext.fillRect(0,0,320,180);sensorContext.drawImage(atlas,r.x,r.y,r.width,r.height,0,0,320,180);
  const raw=sensorContext.getImageData(0,0,320,180).data,contentTick=Math.floor(Math.max(0,t-clipEpoch)*frameRate+1e-8);sensorPixels.data.set(legacyCcd?legacyCcd.process(raw,contentTick/frameRate):raw);if(signalFx)sensorPixels.data.set(signalFx.process(sensorPixels.data,contentTick/frameRate));signalHasFrame=true;sensorContext.putImageData(sensorPixels,0,0);
  if(stage.width===320&&stage.height===180)stageContext.putImageData(sensorPixels,0,0);
  else{stageContext.globalCompositeOperation='source-over';stageContext.imageSmoothingEnabled=true;stageContext.imageSmoothingQuality='low';stageContext.drawImage(sensorCanvas,0,0,stage.width,stage.height);}return;}
 if(!engine||!motion||!sourceImage||!maskImage||paused||currentDocument?.kind==='clips')return;
 const parameters=motion.sample(t,currentDocument?.blinkEnabled??true);
 engine.setParameters(parameters,1);engine.advance(Math.min(0.25,Math.max(0.001,t-lastTick)),60);lastTick=t;
 const width=runtimeCanvas.clientWidth,height=runtimeCanvas.clientHeight;
 cut.globalCompositeOperation='source-over';cut.clearRect(0,0,width,height);
 cut.drawImage(runtimeCanvas,0,0,width,height);cut.globalCompositeOperation='destination-in';cut.drawImage(maskImage,0,0,width,height);cut.globalCompositeOperation='source-over';
 const combined=sceneCanvas,scene=sceneContext;scene.globalCompositeOperation='source-over';scene.clearRect(0,0,width,height);scene.drawImage(sourceImage,0,0,width,height);scene.drawImage(cutout,0,0,width,height);
 if(closedPatch){scene.globalAlpha=Math.max(0,Math.min(1,1-(parameters.eyeLOpen??1)));scene.drawImage(closedPatch,0,0,width,height);scene.globalAlpha=1;}
 const ratio=stage.width/stage.height;
 const cropWidth=Math.min(width,height*ratio),cropHeight=cropWidth/ratio;
 if(!currentDocument)return;const head=currentDocument.rig.head;
 const sx=Math.max(0,Math.min(width-cropWidth,head.cx-cropWidth*0.5)),sy=Math.max(0,Math.min(height-cropHeight,head.cy-cropHeight*0.38));
 stageContext.globalCompositeOperation='source-over';stageContext.fillStyle='#111';stageContext.fillRect(0,0,stage.width,stage.height);
 stageContext.drawImage(combined,sx,sy,cropWidth,cropHeight,0,0,stage.width,stage.height);
}
const sceneCanvas=document.createElement('canvas'),sceneContext=context(sceneCanvas);
function updatePreviewLabel():void{if(!engine&&!clipPlayer){element('preview-label').textContent='原照片 · 鏡像預覽 · 待準備';return;}element('preview-label').textContent=(new URLSearchParams(location.search).has('output')?'輸出 · ':'鏡像預覽 · ')+stage.width+' × '+stage.height+' · '+frameRate+' FPS'+(frameRate<=8?' · 低更新率':'');}
function schedule():void{if(timer)clearInterval(timer);lastTick=now();draw();timer=setInterval(draw,1000/frameRate);}
function configureCameraTexture(mode:'off'|'standard'|'strong'|'webcam'):void{
 cameraTexture=mode;nativeCcd=undefined;legacyCcd=undefined;
 if(mode==='off'||currentDocument?.kind!=='clips')return;
 const preset=mode==='webcam'?'webcam':mode==='strong'?'camera-strong':'camera';
 if(nativeNeutral)nativeCcd=new CcdSensor({width:1280,height:720,seed:currentDocument.seed,preset});
 else legacyCcd=new CcdSensor({width:320,height:180,seed:currentDocument.seed,preset});
}
function configureSignal(enabled:boolean):void{signalArtifacts=enabled;signalHasFrame=false;signalFx=enabled&&currentDocument?.kind==='clips'?new SignalArtifacts({width:nativeNeutral?1280:320,height:nativeNeutral?720:180,seed:currentDocument.seed,enabled:true}):undefined;}
function refreshPreview():void{
 if(avatarSwapping)return;
 configureCameraTexture(element<HTMLSelectElement>('camera-texture').value as typeof cameraTexture);configureSignal(element<HTMLInputElement>('signal-artifacts').checked);naturalBlinkEnabled=element<HTMLInputElement>('natural-blink').checked;clipPlayer?.setBlinkEnabled(naturalBlinkEnabled);
 const config=previewConfiguration(settings());stage.width=config.width;stage.height=config.height;frameRate=config.fps;clipPlayer?.setOutputFps(frameRate);updatePreviewLabel();
 if(engine||clipPlayer)schedule();else drawOriginalPhoto();
}
async function mount(documentData:AvatarDocument,width:number,height:number,fps:number,initialSpeakingSince?:number|null,handoff?:{controller:import('./shared.js').ControllerState;deferPresentation:true}):Promise<void>{
 dispose();const generation=avatarResourceGeneration;if(!new URLSearchParams(location.search).has('output')&&!handoff)clipEpoch=now();currentDocument=documentData;frameRate=fps;
 if(!handoff){stage.width=width;stage.height=height;}stage.classList.toggle('preview-mirrored',!new URLSearchParams(location.search).has('output'));
 if(new URLSearchParams(location.search).has('output')&&!handoff){stage.style.width=width+'px';stage.style.height=height+'px';}
 if(documentData.kind==='clips'){
  try{
   const control=handoff?.controller??(typeof window.belka.controllerState==='function'?await window.belka.controllerState():undefined);if(generation!==avatarResourceGeneration)throw new Error('人物載入已取消。');if(control){acceptControllerView(control);clipEpoch=control.motionEpoch;if(control.aim&&(!latestAim||control.aim.seq>=latestAim.seq))latestAim=control.aim;}
   nativeForeground=hasForegroundPatches(documentData.motionBundle);const native=nativeForeground||documentData.motionBundle.manifest.composition?.mode==='native-patches-v1';
   // A stale decode cannot be cancelled by ImageBitmap.close(). Drain its one
   // in-flight image and let its generation guard close local partial results
   // before starting the next bank, including a fast rollback from another view.
   const previousLoad=pendingClipBitmapLoad;if(previousLoad)await previousLoad.catch(()=>{});if(generation!==avatarResourceGeneration)throw new Error('人物載入已取消。');
   const loading=loadClipBitmaps(documentData,native,generation);pendingClipBitmapLoad=loading;let loaded:Record<string,ImageBitmap>;
   try{loaded=await loading;}finally{if(pendingClipBitmapLoad===loading)pendingClipBitmapLoad=undefined;}
   if(generation!==avatarResourceGeneration){for(const bitmap of Object.values(loaded))bitmap.close();throw new Error('人物載入已取消。');}clipImages=loaded;
   if(documentData.scene?.modelSpace==='full-scene-v1'){const full=await window.belka.getSourceScene(documentData.scene.id);if(generation!==avatarResourceGeneration)throw new Error('人物載入已取消。');if(!full||full.kind!=='layers')throw new Error('無法載入人物場景，已保留原資料。');nativeSceneSize={width:full.width,height:full.height};}
   if(native){nativeBackground=clipImages['body-background'];nativeNeutral=clipImages['native-neutral'];if(nativeNeutral?.width!==1280||nativeNeutral.height!==720)throw new Error('原生中性畫面尺寸不符，請重新製作動態。');nativePixels=new ImageData(1280,720);}configureCameraTexture(cameraTexture);configureSignal(signalArtifacts);configureBody(documentData);
   if(handoff&&handoff.controller.body&&!bodyGpu&&[handoff.controller.body.from.x,handoff.controller.body.from.y,handoff.controller.body.to.x,handoff.controller.body.to.y].some(value=>value!==0))throw new Error('無法保留目前身體姿勢，已保留切換前畫面。');
   clipPlayer=createClipPlayer(documentData.motionBundle,{idleEpochSeconds:clipEpoch,seed:documentData.seed,outputFps:fps,blinkEnabled:naturalBlinkEnabled,eyesFollowHead:latestEyesFollowHead,expressionLevel:control?activeAvatarExpression(control):documentData.motionBundle.manifest.preparation.expression_profile?.level??0,requireConsistentExpression:true});
   const fresh=handoff?.controller??(typeof window.belka.controllerState==='function'?await window.belka.controllerState():control);if(generation!==avatarResourceGeneration)throw new Error('人物載入已取消。');if(fresh){checkAvatarExpression(documentData,fresh);restoreAvatarController(fresh);}else{if(latestAim)clipPlayer.applyAim(latestAim);if(typeof initialSpeakingSince==='number'&&clipPlayer.hasSpeaking)clipPlayer.trigger('talk',initialSpeakingSince);}
   if(!handoff&&!avatarSwapping){paused=false;updatePreviewLabel();schedule();if(!new URLSearchParams(location.search).has('output'))void refreshComponentStorage();}return;
  }catch(error){if(generation===avatarResourceGeneration)dispose();throw error;}
 }
 motion=new MotionController(documentData.seed);
 const urls:Record<string,string>={};for(const[name,data]of Object.entries(documentData.assets))urls[name]=URL.createObjectURL(blob(data,name.endsWith('.json')?'application/json':'image/png'));
 releaseUrls=()=>{for(const url of Object.values(urls))URL.revokeObjectURL(url);};
 const originalUrl=URL.createObjectURL(blob(documentData.composition!.original)),maskUrl=URL.createObjectURL(blob(documentData.composition!.mask));
 const priorRelease=releaseUrls;releaseUrls=()=>{priorRelease?.();URL.revokeObjectURL(originalUrl);URL.revokeObjectURL(maskUrl);};
 const sourceWidth=documentData.rig.image.width,sourceHeight=documentData.rig.image.height;
 runtimeCanvas.width=sourceWidth;runtimeCanvas.height=sourceHeight;runtimeCanvas.style.width=sourceWidth+'px';runtimeCanvas.style.height=sourceHeight+'px';
 cutout.width=sceneCanvas.width=sourceWidth;cutout.height=sceneCanvas.height=sourceHeight;
 stage.width=width;stage.height=height;
 if(new URLSearchParams(location.search).has('output')){stage.style.width=width+'px';stage.style.height=height+'px';}
 [sourceImage,maskImage]=await Promise.all([image(originalUrl),image(maskUrl)]);
 engine=await createMeshAvatar(runtimeCanvas,{rig:documentData.rig,assets:urls,manual:true,fit:'contain',padTop:0,padSide:0,preserveMouthForm:true});
 engine.setAutoIdle(false);engine.setAutoMotion(false);engine.setSwayGain(0);engine.setSpeaking(false);
 if(urls['closed-eyes.png']){
   const closed=await image(urls['closed-eyes.png']);closedPatch=document.createElement('canvas');closedPatch.width=sourceWidth;closedPatch.height=sourceHeight;
   const patch=context(closedPatch),eyeMask=document.createElement('canvas');eyeMask.width=sourceWidth;eyeMask.height=sourceHeight;const eyeContext=context(eyeMask);
   eyeContext.fillStyle='white';eyeContext.filter='blur(1.5px)';
   for(const eye of documentData.rig.eyes){eyeContext.beginPath();eye.roi.forEach(([x,y],i)=>i?eyeContext.lineTo(x,y):eyeContext.moveTo(x,y));eyeContext.closePath();eyeContext.fill();}
   patch.drawImage(closed,0,0,sourceWidth,sourceHeight);patch.globalCompositeOperation='destination-in';patch.drawImage(eyeMask,0,0);
 }
 paused=false;updatePreviewLabel();schedule();
}
function hasTransparentBackground(canvas:HTMLCanvasElement):boolean{const pixels=context(canvas).getImageData(0,0,canvas.width,canvas.height).data;for(let i=3;i<pixels.length;i+=4)if(pixels[i]!<255)return true;return false;}
function highlightAiAction(id:string,reveal=false):void{for(const name of ['copy-instructions','copy-person-instructions','copy-room-instructions','export-package','import-package'])element(name).classList.toggle('primary',name===id);if(reveal)requestAnimationFrame(()=>element(id).scrollIntoView({block:'nearest',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'}));}
function workflowStep(text:string,reason?:string):void{const step=element('photo-workflow-step');step.textContent=text;if(reason)step.dataset.preparationReason=reason;else delete step.dataset.preparationReason;}
function drawOriginalPhoto():void{
 if(!currentSource)return;
 const scale=Math.min(stage.width/currentSource.width,stage.height/currentSource.height),width=currentSource.width*scale,height=currentSource.height*scale;
 stageContext.globalCompositeOperation='source-over';stageContext.globalAlpha=1;stageContext.fillStyle='#101111';stageContext.fillRect(0,0,stage.width,stage.height);
 const left=(stage.width-width)/2,top=(stage.height-height)/2;
 if(hasTransparentBackground(currentSource)){for(let y=0;y<height;y+=8)for(let x=0;x<width;x+=8){stageContext.fillStyle=((x/8+y/8)%2)?'#767b7c':'#a1a5a5';stageContext.fillRect(left+x,top+y,Math.min(8,width-x),Math.min(8,height-y));}}
 stageContext.drawImage(currentSource,left,top,width,height);updatePreviewLabel();
}
function showOriginalPhoto(canvas:HTMLCanvasElement,name:string):void{
 existingSceneSourceId=undefined;
 configureAiCard('photo-repair');element('body-layer-preview').hidden=true;activeSourceHash='';element('retry-preparation').textContent='再試一次';currentSource=canvas;currentDocument=null;hasSource=false;paused=false;pendingMotion=undefined;element('select-photo').classList.remove('primary');element('select-photo').textContent='換一張照片';
 element('photo-name').textContent=name;element('empty-state').hidden=true;element('preview-label').hidden=false;
 element('photo-repair-card').hidden=true;element('retry-preparation').hidden=true;element('repair-status').textContent='';element('asset-status').textContent='';aiInstructionsReady=false;element<HTMLTextAreaElement>('ai-instructions').value='';workflowStep('照片已顯示，正在自動整理。');
 element('quality-note').textContent='目前顯示原照片。請先製作動態，再開始鏡頭輸出。';
 drawOriginalPhoto();
}
function updateSceneSteps():void{
 const stage=sceneComplete?'ready':sceneWorkflow?.stage??'none';
 for(const [id,done,current]of [['scene-step',Boolean(approvedScene),stage==='scene'],['layers-step',sceneComplete,stage==='layers'],['motion-step',Boolean(currentDocument)&&sceneComplete,stage==='ready']]as const){const node=element(id);node.classList.toggle('is-complete',done);node.classList.toggle('is-current',current);if(current)node.setAttribute('aria-current','step');else node.removeAttribute('aria-current');}
 element('required-assets-status').textContent=sceneComplete?(currentDocument?'完整人物已備妥；調整取景不需重新製作。':'三張素材已備妥；先製作完整人物，再調整輸出取景。'):approvedScene?'已確認完整場景；還需要透明人物和無人房間。':'每個人物都需要：完整場景、透明人物、無人房間。先完成並確認完整場景。';
}
async function drawAssetPreview(id:string,bytes?:Uint8Array,current:()=>void=()=>{}):Promise<void>{current();const c=element<HTMLCanvasElement>(id),ctx=context(c);ctx.clearRect(0,0,c.width,c.height);if(!bytes)return;const im=await createImageBitmap(blob(bytes));try{current();const scale=Math.min(c.width/im.width,c.height/im.height);ctx.drawImage(im,(c.width-im.width*scale)/2,(c.height-im.height*scale)/2,im.width*scale,im.height*scale);}finally{im.close();}}
async function showRequiredAssets(layers?:SourceSceneDocument,current:()=>void=()=>{}):Promise<void>{current();element('body-layer-preview').hidden=!approvedScene;await Promise.all([drawAssetPreview('approved-scene-preview',approvedScene?.kind==='photo'?approvedScene.photoPng:undefined,current),drawAssetPreview('body-person-preview',layers?.kind==='layers'?layers.foregroundPng:undefined,current),drawAssetPreview('body-background-preview',layers?.kind==='layers'?layers.backgroundPng:undefined,current)]);current();updateSceneSteps();}
function preserveCurrentAvatar():void{if(currentDocument?.kind==='clips'&&currentSource&&activeSourceHash)bodyWorkflowSaved??={document:currentDocument,canvas:currentSource,hash:activeSourceHash};}
async function beginSceneWorkflow(source:SourceSceneDocument,name:string,stage:'scene'|'layers'='scene',view:FrameView=DEFAULT_FRAME_VIEW,persist=true,current:()=>void=()=>{}):Promise<void>{
 current();
 const previous=sceneWorkflow,canvas=source.kind==='photo'?await canonicalCanvas(source.photoPng):(await canonicalBodyLayerPhoto(source.foregroundPng,source.backgroundPng)).canvas;current();
 if(stage==='layers'&&(source.kind!=='photo'||hasTransparentBackground(canvas)))throw new Error('已確認完整場景須是不透明照片，原有素材與準備階段仍保留。');
 const nextDraft:SceneWorkflowDraft=stage==='scene'?{stage:'scene',sourceSceneId:source.id,view}:{stage:'layers',...(previous?.sourceSceneId?{sourceSceneId:previous.sourceSceneId}:{}),approvedSceneId:source.id,...(previous?.stage==='layers'&&previous.approvedSceneId===source.id&&previous.layersSceneId?{layersSceneId:previous.layersSceneId}:{}),view};if(persist){current();await window.belka.saveSceneWorkflow(nextDraft);current();}
 preserveCurrentAvatar();dispose();showOriginalPhoto(canvas,name);activeSceneRef=undefined;sceneComplete=false;currentLayers=undefined;
 const encoded=await png(canvas);current();const cached=await window.belka.saveCanonical(encoded);current();activeSourceHash=cached.hash;hasSource=true;
 approvedScene=stage==='layers'?source:undefined;sceneWorkflow=nextDraft;existingSceneSourceId=stage==='scene'&&source.kind==='photo'&&!hasTransparentBackground(canvas)?source.id:undefined;
 await showRequiredAssets(undefined,current);current();configureAiCard(stage==='scene'?'photo-repair':'body-layer');element('photo-repair-card').hidden=false;aiInstructionsReady=false;
 element('preparation').textContent=stage==='scene'?'第 1 階段：先取得並確認完整鏡頭場景。':'第 2 階段：完整場景已保留，只拆人物與無人房間。';
 element('repair-reason').textContent=stage==='scene'?'把原照片和指令交給自己的 AI，先取得一張人物與房間同光線、近距離廣角透視的完整圖。保留四周空間，匯入後可調取景；不需要自行裁切。已有完整圖可按下方「這張已是完整場景，直接確認」，不必再次交給 AI。':'把已確認的完整圖和這份新指令交給 AI，取得真正透明的人物 PNG 與沒有人的房間 PNG。保留原構圖、光線和人物外觀，椅子與桌子留在房間。兩張一起匯入。';
 workflowStep(stage==='scene'?'第 1／2 階段：完整場景 → 匯入後確認取景與空間。':'第 2／2 階段：從剛才確認的同一張圖拆出人物與房間。','required-'+stage);
 element('retry-preparation').hidden=true;element('cancel-scene-workflow').hidden=!bodyWorkflowSaved;
 try{current();await window.belka.markPhotoNeedsRepair(true,activeSourceHash,stage==='scene'?'photo-repair':'body-layer',source.id);current();const instructions=stage==='layers'?await window.belka.getBodyLayerInstructions('person'):await window.belka.getAssetInstructions();current();element<HTMLTextAreaElement>('ai-instructions').value=instructions;aiInstructionsReady=true;highlightAiAction(stage==='layers'?'copy-person-instructions':'copy-instructions');}
 catch(error){current();element('repair-status').textContent='指令準備未完成：'+message(error);element('retry-preparation').hidden=false;element('retry-preparation').textContent='重新載入這一步';}
 setButtons();
}
async function confirmExistingScene():Promise<void>{
 const draft=sceneWorkflow,id=draft?.stage==='scene'?draft.sourceSceneId:undefined;
 if(!id||existingSceneSourceId!==id||repairBusy||preparing||editingFraming||componentsInstalling||componentsReleasing||!['stopped','error'].includes(outputState))return;
 repairBusy=true;setButtons();
 try{
  const scene=await window.belka.getSourceScene(id);if(!scene||scene.kind!=='photo')throw new Error('找不到這一步的完整照片，原草稿仍保留，請重新載入這一步。');
  const canvas=await canonicalCanvas(scene.photoPng);if(hasTransparentBackground(canvas))throw new Error('這張照片有透明背景；請先取得含人物與房間的完整不透明場景。');
  if(sceneWorkflow!==draft||existingSceneSourceId!==id)throw new Error('照片已更新，請重新確認目前這張圖。');
  await openSceneFraming(scene,element('photo-name').textContent??'現有完整場景',[],'scene-confirm',undefined,draft?.view??DEFAULT_FRAME_VIEW);
 }catch(error){element('asset-status').textContent=message(error);}finally{repairBusy=false;setButtons();}
}
async function resumeSceneWorkflow(draft:SceneWorkflowDraft,name:string,current:()=>void=()=>{}):Promise<void>{
 current();
 const id=draft.stage==='layers'?draft.approvedSceneId:draft.sourceSceneId,source=id?await window.belka.getSourceScene(id):null;current();
 if(!source||draft.stage==='layers'&&source.kind!=='photo')throw new Error('已保存的來源未能讀取，完整圖與草稿仍保留；請重新載入這一步。');
 sceneWorkflow=draft;await beginSceneWorkflow(source,name,draft.stage,draft.view??DEFAULT_FRAME_VIEW,false,current);current();
 if(draft.stage!=='layers'||!draft.layersSceneId)return;
 const pair=await window.belka.getSourceScene(draft.layersSceneId);current();
 if(!pair||pair.kind!=='layers'){
  const {layersSceneId:_invalidPair,...retained}=sceneWorkflow!;sceneWorkflow=retained;
  element('asset-status').textContent='已保留確認過的完整圖。請一起匯入透明人物與空房間兩張 PNG，再確認取景。';setButtons();return;
 }
 await showRequiredAssets(pair,current);current();await openSceneFraming(pair,'製作中的三張素材',[],'layers-confirm',undefined,draft.view??DEFAULT_FRAME_VIEW,false,current);current();
}

async function showPreparationFailure(error:unknown,sourceHash:string,token:number):Promise<void>{
 if(token!==preparationToken)return;dispose();currentDocument=null;drawOriginalPhoto();const reason=message(error);showWarnings([reason]);
 if(error instanceof SourcePhotoNeedsPreparationError){pendingMotion=undefined;element('preparation').textContent='照片檢查未通過：'+reason;element('repair-status').textContent='已確認完整圖、已匯入的分層與目前階段均保留。可重新檢查；若要更換完整場景，再明確按「讓 AI 重整鏡頭畫面」。';workflowStep('照片檢查需要處理，原素材仍保留；請重試檢查或自行選擇 AI 重整。',error.reason);element('retry-preparation').hidden=false;element('retry-preparation').textContent='重新檢查這張圖';return;}
 element('preparation').textContent='本機處理未完成，原圖與分層仍保留。';workflowStep('請按「再試一次」。不用重新下載已備妥的模型。');element('retry-preparation').hidden=false;element('retry-preparation').textContent='再試一次';
}
async function requestOptionalPhotoRepair():Promise<void>{
 if(!hasSource||preparing||componentsInstalling||repairBusy||!['stopped','error'].includes(outputState))return;repairBusy=true;setButtons();
 try{const source=approvedScene?.kind==='photo'?approvedScene:activeSceneRef?await window.belka.getSourceScene(activeSceneRef.approvedSceneId??activeSceneRef.id):sceneWorkflow?.sourceSceneId?await window.belka.getSourceScene(sceneWorkflow.sourceSceneId):null;if(source)await beginSceneWorkflow(source,element('photo-name').textContent??'照片');else if(currentSource)await beginSceneWorkflow(await window.belka.saveSourceScene({kind:'photo',photoPng:await png(currentSource)}),element('photo-name').textContent??'照片');}
 catch(error){element('preparation').textContent=message(error);}finally{repairBusy=false;setButtons();}
}
async function continueOriginalPhoto():Promise<void>{
 const saved=bodyWorkflowSaved;
 if(!saved||repairBusy||preparing)return;
 repairBusy=true;setButtons();
 try{
  const person=saved.document,original=avatarSourcePng(person);
  if(!original||!hasCurrentNeutralAnalysis(person))throw new Error('無法核對原人物的照片與分析資料，原檔和目前進度仍保留。');
  const cached=await window.belka.saveCanonical(original);
  if(cached.hash!==person.source.source_sha256)throw new Error('原人物圖片與紀錄不符，原檔和目前進度仍保留。');
  await window.belka.markPhotoNeedsRepair(false,cached.hash);
  // The main process still owns this person. Reopening as an import would
  // rewrite the saved seed and warnings even when the user chose Cancel.
  await useMotionBundle(person.motionBundle,person.sourceLabel,person.scene,person.expressionFamilyId,person);
  if(currentDocument!==person||!sceneComplete)throw new Error('正在恢復原人物。資料已保留，需要時可再按一次取消。');
  await window.belka.saveSceneWorkflow(null);
  sceneWorkflow=undefined;bodyWorkflowSaved=undefined;
 }catch(error){bodyWorkflowSaved=saved;element('repair-status').textContent=message(error);}
 finally{repairBusy=false;setButtons();}
}
async function prepareRepairPackage():Promise<void>{
 if(preparing||repairBusy||!hasSource)return;
 repairBusy=true;setButtons();element('repair-status').textContent='請選擇修正包的儲存位置…';let file:string|null=null;
 try{
  file=await window.belka.exportWorkPackage();
  if(!file){element('repair-status').textContent='已取消儲存，原照片仍保留。';return;}
  if(aiGoal==='body-layer')element<HTMLTextAreaElement>('ai-instructions').value=await window.belka.copyBodyLayerInstructions('person');else await window.belka.copyInstructions();element<HTMLDetailsElement>('asset-help').open=true;
  const text='參考照片已儲存：'+file+(aiGoal==='body-layer'?'，人物去背指令已複製。將同一張完整圖附給 AI，先取得透明人物；再複製空房間指令另做一次，最後一起匯入兩張 PNG。':'，指令已複製。將這張 PNG 直接附給自己的 AI，再貼上指令；取得完整圖後匯回這裡。');
  element('repair-status').textContent=text;element('asset-status').textContent=text;
 }catch(error){element('repair-status').textContent=(file?'修正包已儲存，請再按下方「複製照片修正指令」。':'修正包準備失敗，請重試。')+' '+message(error);if(file)element<HTMLDetailsElement>('asset-help').open=true;}
 finally{repairBusy=false;setButtons();}
}
function speakingAvailable():boolean{return currentDocument?.kind==='clips'&&hasSpeaking(currentDocument.motionBundle);}
function updateSpeakingControls():void{const available=speakingAvailable(),active=Boolean(clipPlayer?.isSpeaking);element('talk-label').textContent=available?(active?'停止說話':'開始說話'):currentDocument?.kind==='clips'?'補上說話動態':'開始說話';element('talk-action').setAttribute('aria-pressed',String(active));element('talk-action').classList.toggle('is-active',active);element('speaking-status').textContent=available?(active?'說話嘴型播放中；再按 5 或按 4 停止說話，維持目前表情。':(currentDocument?.kind==='clips'&&!hasCurrentSpeaking(currentDocument.motionBundle)?'這份人物仍用舊說話素材；按「更新多種說話嘴型」只更新嘴型，原人物、眼睛與身體會保留。':'')+'按 5 開始說話，再按一次停止。沒有聲音同步。'):currentDocument?.kind==='clips'?'按「補上說話動態」即可加入說話嘴型。原本的動作會保留。':'人物準備好後，可按 5 開始／停止說話；嘴型採手動切換，沒有聲音同步。';}
async function addSpeakingToCurrent():Promise<void>{if(preparing||componentsInstalling||repairBusy||!['stopped','error'].includes(outputState))return;const saved=currentDocument,source=saved&&avatarSourcePng(saved);if(!saved||!source||!sceneComplete)return;const canvas=await canonicalCanvas(source);if(currentDocument!==saved||preparing||!['stopped','error'].includes(outputState))return;const analysis=prepareSource(canvas,saved.sourceLabel,[],undefined,saved.derivedFrom,currentLayers,saved.scene),ticket=preparationToken;await analysis;if(ticket!==preparationToken||pendingMotion?.input.sourceSha256!==saved.source.source_sha256)return;if(pendingMotion){if(componentsReady)await startMotionPreparation();else workflowStep('要補上說話動態，請確認下方運算方式與元件容量，再按製作。');}}
function performAction(name:Action):void{if(name==='talk'&&!speakingAvailable()){void addSpeakingToCurrent().catch(error=>{element('speaking-status').textContent=message(error);});return;}window.belka.action(name);}
async function upgradeForegroundTexture():Promise<void>{
 const saved=currentDocument;
 if(saved?.kind!=='clips'||!needsForegroundTextureUpgrade(saved.motionBundle)||foregroundUpgradeOperation||preparing||repairBusy||editingFraming||componentsInstalling||componentsReleasing||accelerationChanging||!['stopped','error'].includes(outputState))return;
 if(!componentsReady){element('foreground-upgrade-status').textContent='請先重新檢查運算元件。更新人物不會自動下載元件。';return;}
 const scene=saved.scene;if(!scene){element('foreground-upgrade-status').textContent='找不到這份人物的三張原素材，原人物仍保留。';return;}
 const before={source:currentSource,layers:currentLayers,approved:approvedScene,active:activeSceneRef,complete:sceneComplete,workflow:sceneWorkflow};
 const owner={controller:new AbortController(),saved};foregroundUpgradeOperation=owner;preparing=true;setButtons();beginProgress('正在讀取已保存的三張素材','motion');element('foreground-upgrade-status').textContent='沿用三張原素材與已安裝元件，準備重新製作動態。';
 const check=():void=>{if(owner.controller.signal.aborted||foregroundUpgradeOperation!==owner)throw new Error('已取消更新，原人物仍保留。');};
 let success=false;
 try{
  if(!await window.belka.hasCompleteSourceScene(scene))throw new Error('缺少原始素材。請補齊三張圖片，原人物已保留。');check();
  const [pair,approved]=await Promise.all([window.belka.getSourceScene(scene.id),window.belka.getSourceScene(scene.approvedSceneId!)]);check();
  if(pair?.kind!=='layers'||approved?.kind!=='photo')throw new Error('找不到已保存的完整場景、透明人物與房間，原人物仍保留。');
  const normalized=await canonicalBodyLayerScene(pair.foregroundPng,pair.backgroundPng);check();
  const reference:SourceSceneReference={...scene,modelSpace:'full-scene-v1'};approvedScene=approved;sceneComplete=true;
  await prepareSource(normalized.canvas,saved.sourceLabel,normalized.warnings,undefined,saved.derivedFrom,normalized.layers,reference);check();
  if(!pendingMotion)throw new Error(element('repair-status').textContent||element('preparation').textContent||'照片檢查未完成，原人物仍保留。');
  if(!componentsReady)throw new Error('運算元件狀態已變更，請重新檢查後再更新；原人物仍保留。');
  await startMotionPreparation();check();
  const updated=currentDocument;success=updated?.kind==='clips'&&!needsForegroundTextureUpgrade(updated.motionBundle);
  if(!success)throw new Error(element('motion-install-status').textContent||'更新未完成，原人物仍保留。');
 }catch(error){
  const cancelled=owner.controller.signal.aborted;pendingMotion=undefined;const original=avatarSourcePng(saved);
  try{
   if(!original)throw new Error('請先載入原人物。');
   await window.belka.saveCanonical(original);await window.belka.markPhotoNeedsRepair(false,saved.source.source_sha256);await window.belka.setAvatar(saved);
   currentSource=before.source;currentLayers=before.layers;approvedScene=before.approved;activeSceneRef=before.active;sceneComplete=before.complete;sceneWorkflow=before.workflow;activeSourceHash=saved.source.source_sha256;hasSource=true;
   const selected=previewConfiguration(settings());await mount(saved,selected.width,selected.height,selected.fps);await showRequiredAssets(before.active?await window.belka.getSourceScene(before.active.id)??undefined:undefined);
   element('foreground-upgrade-status').textContent=cancelled?'已取消更新，原人物可繼續使用。':'更新未完成，原人物可繼續使用。'+message(error);element('preparation').textContent=cancelled?'更新已取消，原人物已恢復。':'更新未完成，已保留原人物，可再試一次。';
  }catch{element('foreground-upgrade-status').textContent='更新未完成，原人物資料仍保留；請重新載入程式後再試。';}
 }finally{
  if(foregroundUpgradeOperation===owner)foregroundUpgradeOperation=undefined;preparationFinalizing=false;preparing=false;setButtons();if(success)element('preparation').textContent='人物已更新，殘影修正已套用；三張原素材與取景保留。';
 }
}
function setButtons():void{
 const sourceBusy=preparing||avatarSwapping;
 const ready=Boolean(sceneComplete&&currentDocument&&hasCurrentNeutralAnalysis(currentDocument))&&!sourceBusy&&!startupSourceBusy()&&!repairBusy&&!editingFraming;
 const upgradeDocument=currentDocument?.kind==='clips'?currentDocument:foregroundUpgradeOperation?.saved,needsUpgrade=Boolean(upgradeDocument&&needsForegroundTextureUpgrade(upgradeDocument.motionBundle));element('foreground-upgrade-card').hidden=!needsUpgrade;element<HTMLButtonElement>('upgrade-foreground').disabled=!needsUpgrade||!sceneComplete||!componentsReady||Boolean(foregroundUpgradeOperation)||sourceBusy||repairBusy||editingFraming||componentsInstalling||componentsReleasing||accelerationChanging||!['stopped','error'].includes(outputState);
 element<HTMLButtonElement>('manage-camera').disabled=!setupCanManage||sourceBusy||componentsInstalling||componentsReleasing||!['stopped','error'].includes(outputState);
 element<HTMLButtonElement>('launch-setup').disabled=!setupCanInstall||sourceBusy||componentsInstalling||componentsReleasing||!['stopped','error'].includes(outputState);
 for(const id of ['mac-open-settings'])element<HTMLButtonElement>(id).disabled=!macGuideState?.supportedOS||macGuideState.busy||sourceBusy||componentsInstalling||componentsReleasing||!['stopped','error'].includes(outputState);
 element<HTMLButtonElement>('export-motion').disabled=sourceBusy||currentDocument?.kind!=='clips';
 element<HTMLButtonElement>('import-motion').disabled=startupSourceBusy()||sourceBusy||componentsInstalling||componentsReleasing||repairBusy||!['stopped','error'].includes(outputState);
 element<HTMLButtonElement>('select-photo').disabled=editingFraming||(sourceBusy&&!startupSourceBusy())||componentsInstalling||componentsReleasing||repairBusy||!['stopped','error'].includes(outputState);
 element('cancel-preparation').hidden=!preparing||preparationFinalizing;if(!preparing&&!componentsInstalling)endProgress();
 element('local-preparation').hidden=!pendingMotion||Boolean(foregroundUpgradeOperation);element('local-preparation').classList.toggle('is-working',progressArea==='motion'&&(sourceBusy||componentsInstalling||componentsReleasing));
 element<HTMLSelectElement>('acceleration-mode').disabled=!accelerationInfo||accelerationChanging||sourceBusy||componentsInstalling||componentsReleasing||!['stopped','error'].includes(outputState);
 element<HTMLButtonElement>('check-components').disabled=sourceBusy||componentsInstalling||componentsReleasing||accelerationChanging;
 element<HTMLButtonElement>('change-acceleration').disabled=!accelerationInfo||accelerationChanging||sourceBusy||componentsInstalling||componentsReleasing||!['stopped','error'].includes(outputState);
 element<HTMLButtonElement>('install-components').disabled=accelerationChanging||componentsReady||sourceBusy||componentsInstalling||componentsReleasing||!componentPlan||!['stopped','error'].includes(outputState);element('cancel-components').hidden=!componentsInstalling;
 element<HTMLButtonElement>('prepare-motion').disabled=accelerationChanging||!sceneComplete||!pendingMotion||(!componentsReady&&!componentPlan)||sourceBusy||componentsInstalling||componentsReleasing||repairBusy||!['stopped','error'].includes(outputState);
 element<HTMLButtonElement>('output').disabled=editingFraming||sourceBusy||repairBusy||componentsInstalling||(!ready&&!['starting','sending'].includes(outputState))||outputState==='stopping'||macPlatform&&macGuideState?.busy===true;
 element<HTMLButtonElement>('pause-preview').disabled=!ready;
 element<HTMLButtonElement>('open-controller').disabled=sourceBusy||componentsInstalling||componentsReleasing;const directionReady=currentDocument?.kind==='clips'&&hasLookControl(currentDocument.motionBundle);element('prepare-directions').hidden=!ready||directionReady||needsUpgrade;element('prepare-body').hidden=!ready||currentDocument?.kind==='clips'&&hasReliableBodyLean(currentDocument.motionBundle)&&!bodyFailureReported;element<HTMLButtonElement>('prepare-body').disabled=sourceBusy||repairBusy||componentsInstalling||componentsReleasing||!['stopped','error'].includes(outputState);element('prepare-camera-gaze').hidden=!ready||needsUpgrade||currentDocument?.kind==='clips'&&hasCameraGaze(currentDocument.motionBundle);element<HTMLButtonElement>('prepare-camera-gaze').disabled=sourceBusy||repairBusy||componentsInstalling||componentsReleasing||!['stopped','error'].includes(outputState);const speechReady=currentDocument?.kind==='clips'&&hasCurrentSpeaking(currentDocument.motionBundle);element('prepare-speaking').hidden=!ready||speechReady||needsUpgrade;element<HTMLButtonElement>('prepare-speaking').disabled=sourceBusy||repairBusy||componentsInstalling||componentsReleasing||!['stopped','error'].includes(outputState);element<HTMLButtonElement>('prepare-directions').disabled=sourceBusy||repairBusy||componentsInstalling||componentsReleasing||!['stopped','error'].includes(outputState);
 renderExpressionControls();if(!['starting','sending','stopping'].includes(outputState)&&expressionFamily&&expressionFamily.desiredLevel!==expressionFamily.activeLevel)element<HTMLButtonElement>('output').disabled=true;if(['starting','sending'].includes(outputState))element<HTMLButtonElement>('output').disabled=false;
 for(const button of document.querySelectorAll<HTMLButtonElement>('[data-action]'))button.disabled=!ready||componentsInstalling||['starting','stopping'].includes(outputState)||(button.dataset.action==='talk'&&!speakingAvailable()&&!['stopped','error'].includes(outputState));updateSpeakingControls();componentReleaseButtons();
 const framing=element<HTMLButtonElement>('adjust-framing');framing.hidden=!ready;framing.textContent=currentDocument?.scene?.modelSpace==='full-scene-v1'?'調整輸出取景':'改用完整人物取景（需重做一次）';framing.disabled=editingFraming||sourceBusy||repairBusy||componentsInstalling||componentsReleasing||!['stopped','error'].includes(outputState);
 updateSceneSteps();const optionalAi=element<HTMLButtonElement>('optional-ai-repair');optionalAi.hidden=!hasSource||!element('photo-repair-card').hidden;optionalAi.disabled=editingFraming||!hasSource||sourceBusy||componentsInstalling||componentsReleasing||repairBusy||!activeSourceHash||!['stopped','error'].includes(outputState);
 const existing=element<HTMLButtonElement>('confirm-existing-scene'),sceneStage=sceneWorkflow?.stage==='scene'&&!sceneComplete;existing.hidden=!sceneStage;existing.disabled=!sceneStage||!hasSource||existingSceneSourceId!==sceneWorkflow?.sourceSceneId||editingFraming||sourceBusy||componentsInstalling||componentsReleasing||repairBusy||!['stopped','error'].includes(outputState);element('confirm-existing-scene-help').hidden=!sceneStage;element('confirm-existing-scene-help').textContent=existingSceneSourceId?'已有完整場景時，可直接人工確認這張圖；確認後仍需準備人物與空房間。':'這個入口只適用已載入的不透明完整圖；透明照片請先用第 1 階段取得含人物與房間的場景。';
 for(const id of ['copy-instructions','copy-person-instructions','copy-room-instructions','export-package','import-package','prepare-repair'])element<HTMLButtonElement>(id).disabled=!hasSource||!aiInstructionsReady||sourceBusy||componentsInstalling||componentsReleasing||repairBusy||!['stopped','error'].includes(outputState);
 element('cancel-scene-workflow').hidden=!bodyWorkflowSaved;element<HTMLButtonElement>('cancel-scene-workflow').disabled=editingFraming||sourceBusy||repairBusy||componentsInstalling||!['stopped','error'].includes(outputState);
 element<HTMLButtonElement>('retry-preparation').disabled=!currentSource||sourceBusy||componentsInstalling||componentsReleasing||repairBusy||!['stopped','error'].includes(outputState);
 for(const id of ['quality','camera-texture','natural-blink','signal-artifacts','buffer','fps-min','fps-max'])element<HTMLInputElement>(id).disabled=sourceBusy||componentsInstalling||componentsReleasing||!['stopped','error'].includes(outputState);
 reportStartupPreview();
}
function updateDiagnostics(extra:unknown):void{element('diagnostics').textContent=JSON.stringify(extra,null,2);}
function showWarnings(warnings:readonly string[]):void{const list=element('warnings');list.replaceChildren(...previewWarnings(warnings).map(text=>{const item=document.createElement('li');item.textContent=text;return item;}));}
async function canonicalCanvas(bytes:Uint8Array):Promise<HTMLCanvasElement>{
 const bitmap=await createImageBitmap(blob(bytes,'application/octet-stream'));
 if(bitmap.width*bitmap.height>40000000){bitmap.close();throw new Error('照片太大，請換一張較小的照片。');}
 const scale=Math.min(1,1280/bitmap.width,960/bitmap.height),canvas=document.createElement('canvas');
 canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));context(canvas).drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();return canvas;
}
async function checkedPhotoContentRect(scene:SourceSceneReference|undefined):Promise<SceneContentRect|undefined>{
 if(scene?.modelSpace!=='full-scene-v1')return undefined;const originals=await window.belka.getSourceScene(scene.id);
 if(!originals||originals.kind!=='layers')throw new Error('無法讀取完整人物來源。三張原圖已保留，請重新載入。');
 return sceneContentRect(originals.width,originals.height);
}
async function prepareSource(canvas:HTMLCanvasElement,name:string,extraWarnings:string[]=[],_closedEyes?:Uint8Array,derivedFrom?:SourceMetadata,layers?:CanonicalBodyLayers,scene?:SourceSceneReference):Promise<boolean>{
 const token=++preparationToken;preparing=true;dispose();showOriginalPhoto(canvas,name);currentLayers=layers;activeSceneRef=scene;setButtons();beginProgress('正在讀取照片、檢查人物與背景');
 element('preparation').textContent='照片已載入，正在本機檢查…';
 let analyzedSourceHash='';let prepared:Awaited<ReturnType<typeof preparePhoto>>|undefined;
 try{
  if(!scene||!layers||!await window.belka.hasCompleteSourceScene(scene))throw new Error('請先完成完整場景、透明人物與無人房間三張素材。');sceneComplete=true;
  const canonical=await png(canvas),cached=await window.belka.saveCanonical(canonical);analyzedSourceHash=cached.hash;if(token!==preparationToken)return false;activeSourceHash=cached.hash;hasSource=true;
  if(hasTransparentBackground(canvas))throw new SourcePhotoNeedsPreparationError('transparent-background','來源為透明去背照片，需要同次準備完整人物與固定背景。');
  const contentRect=await checkedPhotoContentRect(scene);
  prepared=await preparePhoto(canvas,{...(contentRect?{contentRect}:{}),faceModelUrl:'/models/face_landmarker.task',segmentationModelUrl:'/models/selfie_multiclass_256x256.tflite',wasmRoot:'/wasm',webcamFraming:true,onProgress:stage=>{if(token===preparationToken){element('preparation').textContent=stage;updateProgress(stage);}}});
  if(token!==preparationToken)return false;
  pendingMotion={input:{landmarks:prepared.landmarks.map(point=>({x:point.x,y:point.y,z:point.z})),sourceSha256:cached.hash,sourceId:'photo-'+cached.hash.slice(0,16),...(layers?{layers}:{}),...(scene?{scene}:{})},name,assessment:prepared.expression,warnings:[...extraWarnings],...(derivedFrom?{derivedFrom}:{}),...(scene?{scene}:{})};
  element('preparation').textContent='照片已整理好。接著按「製作人物動態」，完成後就能預覽。';
  workflowStep('下一步：製作人物動態。第一次會在本機使用現成 AI 模型，可能需要數十分鐘；完成後可重複使用。');
  return false;
 }catch(error){await showPreparationFailure(error,analyzedSourceHash,token);return false;}finally{prepared?.release();if(token===preparationToken){preparing=false;setButtons();}}
}
const humanBytes=(bytes:number):string=>bytes>=1e9?(bytes/1e9).toFixed(2)+' GB':Math.ceil(bytes/1e6)+' MB';
function deviceLabel():string{if(accelerationInfo?.selection==='light')return '輕量模式';return accelerationInfo?.selection==='cuda'?(accelerationInfo.deviceName||'NVIDIA 顯示卡')+'（GPU 加速）':'CPU（較慢）';}
function showAcceleration(info:import('./shared.js').AccelerationSnapshot):void{
 accelerationInfo=info;const select=element<HTMLSelectElement>('acceleration-mode');select.value=info.selection;
 const light=select.querySelector<HTMLOptionElement>('option[value="light"]');if(light){light.hidden=!info.plans.light;light.disabled=!info.plans.light;}
 const gpu=select.querySelector<HTMLOptionElement>('option[value="cuda"]');if(gpu){gpu.disabled=!info.cudaAvailable||!info.plans.cuda;gpu.textContent=info.cudaAvailable?'原版 · NVIDIA 加速 · '+info.deviceName:'原版 · NVIDIA 加速（此電腦無相容裝置）';}
 element('acceleration-status').textContent=info.reason;
 const plan=info.plans[info.selection];if(info.selection==='light'){element('motion-device-note').textContent='輕量模式會自動選擇可用的顯示卡；實際使用裝置會顯示在製作進度。'+(plan?' 元件包約 '+humanBytes(plan.downloadBytes)+'，安裝後約 '+humanBytes(plan.expandedBytes)+'。':'')+' 不訓練照片，也沒有程式代付的 API 或雲端運算費。';return;}element('motion-device-note').textContent='運算裝置：'+deviceLabel()+'。'+(info.selection==='cpu'?info.reason+' 完成後可沿用結果。':'元件安裝完成後，會使用顯示卡製作動態。')+(plan?' 全新安裝下載約 '+humanBytes(plan.downloadBytes)+'，'+(plan.expandedBytesIsUpperBound?'安裝資料保守上限 ':'安裝後約 ')+humanBytes(plan.expandedBytes)+'，'+(plan.peakIsUpperBound?'安裝過程預留上限 ':'安裝時預留 ')+humanBytes(plan.peakDiskBytes)+(plan.peakIsUpperBound?'（含下載與展開）':'')+'；已驗證的元件會沿用。':'')+' 這是模型推論，不會訓練你的照片。';
}
function reflectReadyComponentWorkflow():void{
 componentWorkflowPending=false;element('motion-install-status').textContent='';const reason=element('photo-workflow-step').dataset.preparationReason;
 const next=pendingMotion?'元件已備妥，接著可製作人物動態。':!element('photo-repair-card').hidden?'元件已備妥。照片仍需 AI 整理，請依下方 3 步繼續。':currentDocument?'元件已備妥。確認預覽後就能開始輸出。':!currentSource?'元件已備妥。下一步：選擇一張照片。':'元件已備妥，請依照片的準備提示繼續。';workflowStep(next,reason);
}
function showComponentSnapshot(snapshot:import('./shared.js').ComponentSnapshot):void{
 componentsReady=snapshot.ready;componentPlan=snapshot.plan;if(snapshot.ready&&componentWorkflowPending)reflectReadyComponentWorkflow();
 element('component-summary').textContent=snapshot.ready?'運算元件已備妥 · '+deviceLabel():'安裝運算元件 · '+deviceLabel();
 element('component-plan').textContent=(accelerationInfo?.selection==='light'?'另行提供的輕量元件包約 ':'全新安裝下載約 ')+humanBytes(snapshot.plan.downloadBytes)+'；'+(snapshot.plan.expandedBytesIsUpperBound?'安裝資料保守上限 ':'安裝後約 ')+humanBytes(snapshot.plan.expandedBytes)+'，'+(snapshot.plan.peakIsUpperBound?'安裝過程預留上限 ':'安裝時請預留至少 ')+humanBytes(snapshot.plan.peakDiskBytes)+(snapshot.plan.peakIsUpperBound?'（含下載與展開）':'')+'。已驗證的可重用內容會沿用。';
 element('component-status').textContent=snapshot.ready?'已備妥，可直接製作；日常播放不需要重新下載。':snapshot.reason||'確認上面的下載量與運算方式後，再按「安裝運算元件」。';
 element('install-components').textContent=(accelerationInfo?.selection==='light'?'安裝輕量元件包（約 ':'安裝運算元件（約 ')+humanBytes(snapshot.plan.downloadBytes)+'）';
 if(accelerationInfo?.selection==='light'&&!snapshot.ready)element('component-status').textContent='按「安裝輕量元件包」。將一併提供的 Belka-Light ZIP 放在下載資料夾即可自動找到；若出現檔案視窗，選這個 ZIP，不用解壓縮。';
 element('prepare-motion').textContent=snapshot.ready?'使用'+deviceLabel()+'製作動態':'安裝並使用'+deviceLabel()+'製作（約 '+humanBytes(snapshot.plan.downloadBytes)+'）';setButtons();
}
async function refreshComponentStorage():Promise<void>{
 if(macPlatform||typeof window.belka.componentStorage!=='function'||typeof window.belka.releaseComponents!=='function'){element('component-storage').hidden=true;return;}
 try{componentStorageInfo=await window.belka.componentStorage();element('component-storage').hidden=!componentStorageInfo.supported;
  element('component-storage-size').textContent=componentStorageInfo.items.map(item=>(item.mode==='cuda'?'原版 NVIDIA':'原版 CPU')+'：'+(item.removable?'可釋放約 ':'檔案約 ')+humanBytes(item.bytes)+((item.logicalBytes??item.bytes)>item.bytes?'（檔案總量 '+humanBytes(item.logicalBytes!)+ '，部分與其他位置共用）':'')+(item.removable?'':'（'+(item.reason??'目前無法釋放')+'）')).join('；')||'目前沒有可釋放的製作元件。';
 }catch(error){componentStorageInfo=undefined;element('component-storage').hidden=false;element('component-storage-status').textContent=message(error);}setButtons();
}
function componentReleaseButtons():void{
 const info=componentStorageInfo,kept=currentDocument?.kind==='clips'&&hasCurrentCameraMotion(currentDocument.motionBundle)&&hasCurrentNeutralAnalysis(currentDocument),busy=!kept||componentsReleasing||preparing||componentsInstalling||accelerationChanging||repairBusy;
 element('component-release-note').textContent=kept?'人物與目前播放會保留。':'先完成目前照片的人物動態，再釋放製作元件。';
 element<HTMLButtonElement>('release-unused-components').disabled=busy||!accelerationInfo||!info?.items.some(item=>item.removable&&item.bytes>0&&item.mode!==accelerationInfo?.selection);
 element<HTMLButtonElement>('release-all-components').disabled=busy||!info?.items.some(item=>item.removable&&item.bytes>0);
}
async function releaseComponentStorage(target:'unused'|'all'):Promise<void>{
 if(componentsReleasing||preparing||componentsInstalling||accelerationChanging||repairBusy)return;
 componentsReleasing=true;setButtons();element('component-storage-status').textContent='正在釋放製作元件；人物與目前播放保留。';
 try{const result=await window.belka.releaseComponents(target);element('component-storage-status').textContent='已釋放 '+humanBytes(result.removedBytes)+'。人物保留；輕量元件包也保留。下次使用原版製作會先確認所需下載。';if(target==='all')showComponentSnapshot(await window.belka.componentStatus());await refreshComponentStorage();}
 catch(error){element('component-storage-status').textContent=message(error);}
 finally{componentsReleasing=false;setButtons();}
}
let componentRefreshSequence=0;
async function refreshComponents():Promise<void>{const ticket=++componentRefreshSequence;try{const [acceleration,snapshot]=await Promise.all([window.belka.accelerationStatus(),window.belka.componentStatus()]);if(ticket!==componentRefreshSequence)return;showAcceleration(acceleration);showComponentSnapshot(snapshot);}catch(error){if(ticket!==componentRefreshSequence)return;componentsReady=false;element('component-status').textContent=message(error);setButtons();}}
function installationStage(progress:import('./component-installation.js').ComponentProgress):string{
 const phase=progress.phase,raw=progress.message;
 if(phase==='selecting')return '選擇輕量元件包';if(phase==='checking-archive')return '檢查輕量元件包';if(phase==='extracting')return '安裝輕量運算元件';if(phase==='publishing')return '完成輕量元件設定';
 if(phase==='bootstrap-download')return '下載程式執行元件';
 if(phase==='download-retry')return '連線暫時中斷，正在自動重試下載';if(phase==='reuse')return '沿用已驗證的本機元件';
 if(phase==='download'){if(/torch/i.test(raw))return accelerationInfo?.selection==='cuda'?'下載顯示卡加速元件':'下載 CPU 運算元件';if(/\.pth|liveportrait/i.test(raw))return '下載人像模型';return '下載影像處理元件';}
 if(['bootstrap-validation','verify','validating'].includes(phase))return '檢查元件完整性';
 if(['bootstrap-extraction','install','installer-launch'].includes(phase))return '安裝運算元件';
 if(phase==='startup'||phase==='gpu-probe')return '測試'+deviceLabel()+'是否可用';if(phase==='disk-check')return '檢查可用空間';if(phase==='ready')return '運算元件安裝完成';return '準備運算元件';
}
let componentInstallToken=0;
async function installLocalComponents(area:'components'|'motion'='components'):Promise<boolean>{
 if(componentsInstalling||componentsReleasing||preparing||accelerationChanging)return false;element('motion-install-status').textContent='';if(!componentPlan){await refreshComponents();if(!componentPlan){element('component-status').textContent='請按「重新檢查」取得下載清單，確認大小後再安裝。';return false;}}const token=++componentInstallToken;++componentRefreshSequence;componentsInstalling=true;componentWorkflowPending=true;workflowStep('正在安裝運算元件，進度在你操作的按鈕旁。',element('photo-workflow-step').dataset.preparationReason);setButtons();beginProgress('準備安裝運算元件',area);element('component-status').hidden=true;if(area==='components')element<HTMLDetailsElement>('component-setup').open=true;
 try{
  showComponentSnapshot(await window.belka.installComponents(accelerationInfo?.selection??'cpu'));showAcceleration(await window.belka.accelerationStatus());
  if(token!==componentInstallToken){componentWorkflowPending=true;if(area==='motion')element('motion-install-status').textContent='已取消接續製作，安裝好的元件會保留。';element('component-status').textContent='元件已保留，已取消接續製作人物動態。';workflowStep('已取消。照片與已安裝元件保留，準備好時再按「製作人物動態」。',element('photo-workflow-step').dataset.preparationReason);return false;}
  element('component-status').textContent='安裝完成。之後會重用這份元件。';reflectReadyComponentWorkflow();return true;
 }catch(error){
  componentWorkflowPending=true;const cancelled=token!==componentInstallToken;const note=cancelled?'已取消這次設定，完成部分已保留；準備好時可重新檢查或繼續安裝。':message(error);element('component-status').textContent=note;if(area==='motion')element('motion-install-status').textContent=note;workflowStep(cancelled?'已取消設定，照片與完成部分保留。下一步可重新檢查或繼續安裝。':componentsReady?'元件已備妥，接續作業未完成；請依錯誤提示重試。':'元件安裝中斷。照片已保留，請重試。',element('photo-workflow-step').dataset.preparationReason);return false;
 }
 finally{componentsInstalling=false;element('component-status').hidden=false;setButtons();void refreshComponentStorage();}
}
function beginPreviewCommit():void{
 preparationFinalizing=true;setButtons();updateProgress('動態已生成，正在儲存人物並載入預覽');
 element('preparation').textContent='正在完成最後整理，請稍候；完成後會開放預覽與輸出。';
}
async function startMotionPreparation():Promise<void>{
 const pending=pendingMotion;if(!pending||!sceneComplete||preparing||componentsInstalling||componentsReleasing)return;
 if(!componentsReady){if(!await installLocalComponents('motion')||pendingMotion!==pending)return;}
 try{previewConfiguration(settings());}catch(error){element('quality-note').textContent=message(error);return;}
 element('motion-install-status').textContent='';let chooseViewAfterReady=false;const token=++preparationToken;preparing=true;setButtons();beginProgress('載入'+deviceLabel()+'與人像模型','motion');
 element('preparation').textContent='運算裝置：'+deviceLabel()+'。';workflowStep('進度與取消在下方「製作人物動態」按鈕旁，完成後會顯示預覽。');
 try{
  const bundle=await window.belka.prepareMotion(pending.input);if(token!==preparationToken)return;
  const documentData:ClipAvatarDocument={kind:'clips',motionBundle:bundle,source:bundle.manifest.source,sourceLabel:pending.name,seed:crypto.getRandomValues(new Uint32Array(1))[0]!,neutralAnalysis:{source_sha256:pending.input.sourceSha256,assessment:pending.assessment},...(pending.derivedFrom?{derivedFrom:pending.derivedFrom}:{}),...(pending.scene?{scene:pending.scene}:{}),warnings:[...pending.warnings,...bundle.warnings].slice(0,16)};
  beginPreviewCommit();await window.belka.setAvatar(documentData);if(token!==preparationToken)return;
  const selected=previewConfiguration(settings());await mount(documentData,selected.width,selected.height,selected.fps);if(token!==preparationToken)return;pendingMotion=undefined;bodyWorkflowSaved=undefined;sceneWorkflow=undefined;await window.belka.saveSceneWorkflow(null);aiGoal='photo-repair';element<HTMLDetailsElement>('body-layer-preview').open=false;
  chooseViewAfterReady=true;element('preparation').textContent='人物已做好。接著調整輸出取景，不會重新製作人物。';workflowStep('最後一步：確認預覽，按「開始輸出」。');
  element('quality-note').textContent='待機偶爾短眨眼與輕微調整姿勢，平常保持安靜；需要時再按說話、點頭或左右動作。確認預覽後再開始輸出。';element('pause-preview').textContent='暫停預覽';showWarnings(documentData.warnings);
  await applyShortcuts().catch(error=>{element('shortcut-status').textContent=message(error);});
 }catch(error){element('motion-install-status').textContent=message(error);await showPreparationFailure(error,pending.input.sourceSha256,token);}
 finally{if(token===preparationToken){preparationFinalizing=false;preparing=false;setButtons();}}
 if(chooseViewAfterReady&&!foregroundUpgradeOperation)await adjustSceneFraming();
}
function reportBodyFailure(error:unknown):void{composed=undefined;bodyGpu?.destroy();bodyGpu=undefined;if(bodyFailureReported)return;bodyFailureReported=true;const reason='身體控制暫不可用：'+message(error);element('body-status').textContent=reason;if(currentDocument?.kind==='clips'&&typeof window.belka.bodyRenderingStatus==='function')void window.belka.bodyRenderingStatus({sourceSha256:currentDocument.source.source_sha256,ready:false,reason}).catch(()=>{});}
function configureBody(doc:ClipAvatarDocument):void{
 if(!hasReliableBodyLean(doc.motionBundle)){emitStartupPhase('renderer-webgl-end','not-run',0);if(!new URLSearchParams(location.search).has('output'))element('body-status').textContent='原有頭部與說話可繼續使用。身體微傾需要透明人物與固定房間，按「準備穩定身體」依 AI 引導取得素材。';return;}
 const webglStarted=performance.now();let webglOutcome:'ready'|'error'|'unavailable'='error';emitStartupPhase('renderer-webgl-start');composed=undefined;bodyGpu?.destroy();bodyGpu=undefined;bodyPixels=undefined;try{const bg=clipImages['body-background'];if(!bg||!nativeNeutral)throw new Error('請先載入人物與房間。');const canvas=document.createElement('canvas');canvas.width=1280;canvas.height=720;const c=context(canvas);c.drawImage(bg,0,0);const background=new Uint8Array(c.getImageData(0,0,1280,720).data);c.clearRect(0,0,1280,720);c.drawImage(nativeNeutral,0,0);const foreground=new Uint8Array(c.getImageData(0,0,1280,720).data);bodyGpu=new BodyLayerWebGL({width:1280,height:720,foreground,background},{onUnavailable:reason=>reportBodyFailure(new Error(reason))});if(!bodyGpu.available){webglOutcome='unavailable';throw new Error(bodyGpu.unavailableReason||'此電腦無法啟用身體合成。');}webglOutcome='ready';bodyPixels=viewInput.data;element('body-status').textContent='人物與房間已分開；在小控制窗選「身體姿勢」可小幅前傾或左右傾。';if(typeof window.belka.bodyRenderingStatus==='function')void window.belka.bodyRenderingStatus({sourceSha256:doc.source.source_sha256,ready:true}).catch(()=>{});
 }catch(error){reportBodyFailure(error);}finally{emitStartupPhase('renderer-webgl-end',webglOutcome,performance.now()-webglStarted);}
}
function configureAiCard(goal:'photo-repair'|'body-layer'):void{
 aiGoal=goal;const body=goal==='body-layer';element('ai-card-heading').textContent=body?'第 2 階段：分別取得人物與空房間':'第 1 階段：準備完整鏡頭場景';
 element('ai-step-help').textContent=body?'分兩次影像操作，每次都附上剛才確認的同一張完整圖：先做人物去背，再另做空房間。只拆圖，不重畫人物或更換機位。兩張都做好後一起匯入 PNG 或 ZIP，檔名不限。':'指令＋原照片交給自己的 AI，帶回一張完整不透明 PNG。先確認廣角透視、人物大小和四周空間，再進第 2 階段。';
 element('ai-copy-help').textContent=body?'兩個按鈕各複製一份指令，一次只要求一張圖。先保留第一張結果，最後一起匯入。':'貼到自己的 AI 對話中。';
 element('ai-import-help').textContent=body?'人物與房間兩張都備妥後，一起選兩張 PNG 或 ZIP；這裡不會累積單張結果。':'選一張完整場景 PNG，接著會讓你確認。';
 element('copy-instructions').hidden=body;element('copy-person-instructions').hidden=!body;element('copy-room-instructions').hidden=!body;
 element('copy-instructions').textContent='1. 複製這一階段指令';element('export-package').textContent=body?'儲存已確認完整圖':'2. 儲存原照片附件';element('import-package').textContent=body?'一起匯入兩張結果':'3. 匯入完整場景';
}
async function copyBodyInstruction(role:'person'|'room'):Promise<void>{
 if(aiGoal!=='body-layer'||!hasSource||!aiInstructionsReady)return;const sourceHash=activeSourceHash;
 try{const text=await window.belka.copyBodyLayerInstructions(role);if(aiGoal!=='body-layer'||activeSourceHash!==sourceHash)return;element<HTMLTextAreaElement>('ai-instructions').value=text;highlightAiAction('export-package',true);
  element('asset-status').textContent=role==='person'?'人物去背指令已複製。附上已確認完整圖，請 AI 本次只做透明人物 PNG。先保存這張，再複製空房間指令，用同一張完整圖另做一次；最後兩張一起匯入。':'空房間指令已複製。仍附上同一張已確認完整圖，請 AI 本次只移除人物、保留椅桌。保留先前的透明人物，兩張都做好後一起匯入。';
 }catch(error){element('asset-status').textContent=message(error);}
}
async function prepareBodyLean(cameraRepair=false):Promise<void>{
 const saved=currentDocument;if(saved?.kind!=='clips'||preparing||componentsInstalling||repairBusy||!['stopped','error'].includes(outputState))return;
 if(sceneComplete&&hasReliableBodyLean(saved.motionBundle)&&!cameraRepair){bodyFailureReported=false;configureBody(saved);setButtons();return;}
 await requestOptionalPhotoRepair();
}
async function prepareFullExpression():Promise<void>{
 if(preparing||avatarSwapping||repairBusy||componentsInstalling||componentsReleasing)return;expressionError='';
 try{expressionFamily=await window.belka.getExpressionFamily();if(!expressionFamily.needsPreparation){expressionFamily=await window.belka.selectExpression(expressionFamily.desiredLevel);renderExpressionControls();return;}}
 catch(error){expressionError=message(error);renderExpressionControls();return;}
 const saved=currentDocument,original=saved&&avatarSourcePng(saved);if(saved?.kind!=='clips'||!original)return;
 if(!['stopped','error'].includes(outputState)){expressionError='請先停止鏡頭輸出，再準備這個表情的完整動作。';renderExpressionControls();return;}
 if(needsForegroundTextureUpgrade(saved.motionBundle)){element('foreground-upgrade-status').textContent='請先更新人物，修正殘影，再準備表情的完整動作。';return;}
 if(!componentsReady&&!await installLocalComponents('components'))return;
 const token=++preparationToken;expressionPreparationToken=token;preparing=true;setButtons();beginProgress('準備這個表情的轉頭、眨眼與說話（一次）','expression');let analysis:Awaited<ReturnType<typeof preparePhoto>>|undefined;
 try{const bitmap=await createImageBitmap(blob(original)),canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;context(canvas).drawImage(bitmap,0,0);bitmap.close();const contentRect=await checkedPhotoContentRect(saved.scene);analysis=await preparePhoto(canvas,{...(contentRect?{contentRect}:{}),faceModelUrl:'/models/face_landmarker.task',segmentationModelUrl:'/models/selfie_multiclass_256x256.tflite',wasmRoot:'/wasm',webcamFraming:true,onProgress:stage=>updateProgress(stage)});if(token!==preparationToken||currentDocument!==saved)return;expressionFamily=await window.belka.prepareExpressionProfile({landmarks:analysis.landmarks.map(({x,y,z})=>({x,y,z})),sourceSha256:saved.source.source_sha256,sourceId:saved.source.source_id,...(currentLayers?{layers:currentLayers}:{}),...(saved.scene?{scene:saved.scene}:{})});expressionError='';}
 catch(error){expressionError='無法套用表情，已保留原人物：'+message(error);}
 finally{analysis?.release();if(expressionPreparationToken===token)expressionPreparationToken=undefined;if(token===preparationToken){preparing=false;preparationFinalizing=false;setButtons();endProgress();}}
}
async function prepareDirections():Promise<void>{if(currentDocument?.kind!=='clips'||!hasLookControl(currentDocument.motionBundle))await prepareMotionAddon('look-control');if(currentDocument?.kind==='clips'&&hasLookControl(currentDocument.motionBundle)&&!hasCameraGaze(currentDocument.motionBundle))await prepareMotionAddon('look-camera');}
async function prepareMotionAddon(addon:'look-control'|'look-camera'|'speaking'|'expression'):Promise<void>{
 const speaking=addon==='speaking',camera=addon==='look-camera',expression=addon==='expression',label=expression?'待機表情':speaking?'說話嘴型':camera?'視線切換':'方向控制',status=expression?'expression-status':speaking?'speech-update-status':'direction-status';
 if(currentDocument?.kind==='clips'&&needsForegroundTextureUpgrade(currentDocument.motionBundle)){element('foreground-upgrade-status').textContent='請先按「更新人物，修正殘影」，再補製新動作。';return;}
 const saved=currentDocument,original=saved&&avatarSourcePng(saved);if(saved?.kind!=='clips'||!original||(expression?hasCurrentExpression(saved.motionBundle):speaking?hasCurrentSpeaking(saved.motionBundle):camera?hasCameraGaze(saved.motionBundle):hasLookControl(saved.motionBundle))||preparing||componentsInstalling||componentsReleasing)return;if(!['stopped','error'].includes(outputState)){element(status).textContent='請先停止鏡頭輸出，再更新'+label+'。';return;}
 if(!componentsReady&&!await installLocalComponents('components'))return;const token=++preparationToken;preparing=true;element(status).textContent='';setButtons();beginProgress('正在定位原照片，準備更新'+label,expression?'expression':speaking?'speaking':'directions');let analysis:Awaited<ReturnType<typeof preparePhoto>>|undefined;
 try{const bitmap=await createImageBitmap(blob(original)),canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;context(canvas).drawImage(bitmap,0,0);bitmap.close();const contentRect=await checkedPhotoContentRect(saved.scene);analysis=await preparePhoto(canvas,{...(contentRect?{contentRect}:{}),faceModelUrl:'/models/face_landmarker.task',segmentationModelUrl:'/models/selfie_multiclass_256x256.tflite',wasmRoot:'/wasm',webcamFraming:true,onProgress:stage=>updateProgress(stage)});if(token!==preparationToken||currentDocument!==saved)return;const bundle=await (expression?window.belka.prepareExpression:speaking?window.belka.prepareSpeaking:camera?window.belka.prepareCameraGaze:window.belka.prepareLookControl)({landmarks:analysis.landmarks.map(({x,y,z})=>({x,y,z})),sourceSha256:saved.source.source_sha256,sourceId:saved.source.source_id,...(saved.scene?{scene:saved.scene}:{})});if(token!==preparationToken||currentDocument!==saved)return;const updated:ClipAvatarDocument={...saved,motionBundle:bundle};beginPreviewCommit();await window.belka.setAvatar(updated);const selected=previewConfiguration(settings());await mount(updated,selected.width,selected.height,selected.fps);element(status).textContent=expression?'待機表情已備妥，可選「嘴角放鬆」減少笑意，或保留原照、嘴角稍揚、微笑。轉頭、點頭與說話時暫回原照，結束後恢復。':speaking?'多種說話嘴型已更新，現在可按 5 開始／停止。仍是手動切換，沒有聲音同步。':camera?'視線切換已準備好；未勾選眼睛跟著轉頭時，視線保持鏡頭。':'方向控制已補好，現在可開啟小控制窗。';workflowStep(label+'已更新，確認預覽後即可使用。');}
 catch(error){element(status).textContent=message(error);}
 finally{analysis?.release();if(token===preparationToken){preparationFinalizing=false;preparing=false;setButtons();endProgress();}}
}
async function useMotionBundle(bundle:MotionBundle,label:string,scene?:SourceSceneReference,expressionFamilyId?:string,restored?:ClipAvatarDocument):Promise<void>{
 if(restored&&(!hasCurrentNeutralAnalysis(restored)||restored.motionBundle!==bundle))restored=undefined;const restoreStarted=performance.now();if(restored)emitStartupPhase('renderer-restore-start');
 bodyWorkflowSaved=undefined;currentLayers=undefined;activeSceneRef=scene;sceneComplete=false;approvedScene=undefined;sceneWorkflow=undefined;const token=++preparationToken;preparing=true;dispose();currentDocument=null;pendingMotion=undefined;hasSource=false;currentSource=null;setButtons();if(!restored)beginProgress('正在讀取人物備份');
 try{const source=await canonicalCanvas(bundle.sourcePng);if(token!==preparationToken)return;showOriginalPhoto(source,label);activeSourceHash=bundle.manifest.source.source_sha256;hasSource=true;if(hasTransparentBackground(source))throw new SourcePhotoNeedsPreparationError('transparent-background','來源需要完整固定背景。');element('preparation').textContent=restored?'正在開啟已保存的人物預覽…':'正在檢查動態包的來源照片…';
  const complete=Boolean(scene&&await window.belka.hasCompleteSourceScene(scene));if(token!==preparationToken)return;sceneComplete=complete;
  if(!sceneComplete){const current=()=>{if(token!==preparationToken)throw new Error('人物載入已取消。');};const original=scene?await window.belka.getSourceScene(scene.approvedSceneId??scene.id):null;current();const sourceScene=original??await window.belka.saveSourceScene({kind:'photo',photoPng:bundle.sourcePng});current();preparing=false;await beginSceneWorkflow(sourceScene,label,original?.kind==='photo'&&scene?.approvedSceneId===original.id?'layers':'scene',DEFAULT_FRAME_VIEW,true,current);current();element('preparation').textContent='舊人物與備份保留。新版需要先確認完整場景，再取得人物與房間兩層。';return;}
  const approved=await window.belka.getSourceScene(scene!.approvedSceneId!);if(token!==preparationToken)return;approvedScene=approved??undefined;const originals=await window.belka.getSourceScene(scene!.id);if(token!==preparationToken)return;if(originals?.kind==='layers'){const layers=(scene!.modelSpace==='full-scene-v1'?await canonicalBodyLayerScene(originals.foregroundPng,originals.backgroundPng):await canonicalBodyLayerPhoto(originals.foregroundPng,originals.backgroundPng,undefined,scene!.view)).layers;if(token!==preparationToken)return;currentLayers=layers;}await showRequiredAssets(originals??undefined,()=>{if(token!==preparationToken)throw new Error('人物載入已取消。');});if(token!==preparationToken)return;
  const assessment=restored&&hasCurrentNeutralAnalysis(restored)?restored.neutralAnalysis!.assessment:await(async()=>{const contentRect=await checkedPhotoContentRect(scene);return inspectPhotoExpression(source,{...(contentRect?{contentRect}:{}),faceModelUrl:'/models/face_landmarker.task',wasmRoot:'/wasm',webcamFraming:true});})();if(token!==preparationToken)return;
  if(!hasCurrentCameraMotion(bundle)){preparing=false;await adjustSceneFraming();return;}
  const documentData:ClipAvatarDocument=restored??{kind:'clips',motionBundle:bundle,...(expressionFamilyId?{expressionFamilyId}:{}),source:bundle.manifest.source,sourceLabel:label,...(scene?{scene}:{}),seed:crypto.getRandomValues(new Uint32Array(1))[0]!,neutralAnalysis:{source_sha256:bundle.manifest.source.source_sha256,assessment},warnings:[...bundle.warnings]};
  if(restored){element('preparation').textContent='正在開啟已保存的人物預覽；不會重新製作或儲存。';}else beginPreviewCommit();const restoreResult=restored?undefined:await window.belka.setAvatar(documentData);const restoreWarning=typeof restoreResult==='object'?restoreResult.warning:undefined;if(token!==preparationToken)return;const selected=previewConfiguration(settings());await mount(documentData,selected.width,selected.height,selected.fps);if(token!==preparationToken)return;
  element('photo-name').textContent=label;element('empty-state').hidden=true;element('preview-label').hidden=false;element('preparation').textContent=restoreWarning??'人物備份已還原，請確認預覽後開始。';workflowStep('最後一步：確認預覽，按「開始輸出」。');element('quality-note').textContent='待機偶爾短眨眼與輕微調整姿勢，平常保持安靜；需要時再按說話、點頭或左右動作。確認預覽後再開始輸出。';showWarnings(documentData.warnings);await applyShortcuts().catch(error=>{element('shortcut-status').textContent=message(error);});
 }catch(error){if(restored){if(token===preparationToken)throw error;return;}await showPreparationFailure(error,bundle.manifest.source.source_sha256,token);}
 finally{if(restored)emitStartupPhase('renderer-restore-end',token!==preparationToken?'cancelled':currentDocument===restored&&clipPlayer?'ready':'not-run',performance.now()-restoreStarted);if(token===preparationToken){preparationFinalizing=false;preparing=false;setButtons();}}
}
async function selectPhoto():Promise<void>{
 const interruptingStartup=startupSourceBusy();if(repairBusy||!interruptingStartup&&(preparing||avatarSwapping)||editingFraming||!['stopped','error'].includes(outputState))return;
 repairBusy=true;setButtons();try{
  if(interruptingStartup)await skipStartupSession();
  const selected=await window.belka.selectPhoto();
  if(selected){const scene=await window.belka.saveSourceScene({kind:'photo',photoPng:selected.bytes});await beginSceneWorkflow(scene,selected.name);}
  else if(interruptingStartup){element('preparation').textContent='已取消選照片，正在重新載入原本保存的人物；檔案仍保留。';await restoreStartupSession(true);if(!currentDocument&&startupState?.avatar.state==='empty')element('preparation').textContent='已取消選照片，目前沒有已保存人物。準備好時可再次選擇照片。';}
 }catch(error){element('preparation').textContent=message(error);}finally{repairBusy=false;setButtons();}
}
function settings():OutputSettings{return {quality:element<HTMLSelectElement>('quality').value as Quality,cameraTexture:element<HTMLSelectElement>('camera-texture').value as typeof cameraTexture,blinkEnabled:element<HTMLInputElement>('natural-blink').checked,signalArtifacts:element<HTMLInputElement>('signal-artifacts').checked,bufferMs:Number(element<HTMLSelectElement>('buffer').value) as 0|100|200,fpsMin:Number(element<HTMLInputElement>('fps-min').value),fpsMax:Number(element<HTMLInputElement>('fps-max').value)};}
function restoreOutputPreferences(value:OutputSettings):void{
 element<HTMLSelectElement>('quality').value=value.quality;element<HTMLSelectElement>('camera-texture').value=value.cameraTexture??'webcam';element<HTMLSelectElement>('buffer').value=String(value.bufferMs);
 element<HTMLInputElement>('fps-min').value=String(value.fpsMin);element<HTMLInputElement>('fps-max').value=String(value.fpsMax);element<HTMLInputElement>('natural-blink').checked=value.blinkEnabled??true;element<HTMLInputElement>('signal-artifacts').checked=value.signalArtifacts??false;
 refreshPreview();
}
async function saveOutputPreferences():Promise<void>{
 try{refreshPreview();await window.belka.updatePreferences({outputSettings:settings()});element('preferences-status').textContent='偏好已儲存；下次開啟會沿用。';}
 catch(error){element('preferences-status').textContent='無法儲存這次的設定：'+message(error);}
}
function onOutputStatus(status:OutputStatus):void{
 if(macPlatform){macCameraEvidence=nextMacCameraEvidence(macCameraEvidence,status);renderMacCameraEvidence();}
 outputState=status.state;element('output-status').textContent=status.message;element<HTMLButtonElement>('output').textContent=['starting','sending'].includes(status.state)?'停止輸出':status.state==='stopping'?'正在停止…':'開始輸出';
 const details=status.details as Record<string,unknown>|undefined;
 if(typeof details?.targetFps==='number'){const changed=frameRate!==details.targetFps;frameRate=details.targetFps;clipPlayer?.setOutputFps(frameRate);if((engine||clipPlayer)&&changed)schedule();updatePreviewLabel();}
 updateDiagnostics(status);
 if(status.state==='error')element<HTMLDetailsElement>('setup').open=true;setButtons();
}
let shortcutApplyGeneration=0;
async function applyShortcuts():Promise<void>{
 const applyGeneration=++shortcutApplyGeneration;
 const enabled=element<HTMLInputElement>('global-enabled').checked,mapping={} as Record<Action,string>;
 for(const name of ACTIONS){const accelerator=normalizeShortcutAccelerator(shortcutMapping[name],shortcutPlatform);if(enabled&&!accelerator)throw new Error(labels[name]+'：請點選欄位，再按下要使用的組合鍵。');mapping[name]=accelerator??shortcutMapping[name];}
 const active=document.activeElement;
 if(enabled&&active instanceof HTMLInputElement&&active.id.startsWith('shortcut-')){await window.belka.configureShortcuts(null);element('shortcut-status').textContent='正在設定快捷鍵；離開欄位後恢復全域操作。';return;}
 if(!enabled)await window.belka.configureShortcuts(null);
 try{await window.belka.updatePreferences({globalEnabled:enabled,shortcuts:{...shortcutMapping},framingKeys:{...framingKeys}});}catch(error){throw new Error((enabled?'快捷鍵偏好未儲存：':'本次已停用全域快捷鍵，但無法儲存下次啟動的偏好：')+message(error));}
 if(applyGeneration!==shortcutApplyGeneration)return;
 const errors=enabled?await window.belka.configureShortcuts(mapping):[];
 if(applyGeneration!==shortcutApplyGeneration)return;
 element('shortcut-status').textContent=errors.length?errors.join('；'):enabled?'全域快捷鍵已啟用':'全域快捷鍵已停用';

}
async function openSceneFraming(scene:SourceSceneDocument,name:string,warnings:string[],role:'scene-confirm'|'layers-confirm'|'output-view',derivedFrom?:SourceMetadata,view:FrameView=DEFAULT_FRAME_VIEW,legacy=false,current:()=>void=()=>{}):Promise<void>{
 current();if(editingFraming||preparing||!['stopped','error'].includes(outputState))throw new Error('請先停止輸出並完成目前工作。');
 if(role==='scene-confirm'?scene.kind!=='photo':scene.kind!=='layers')throw new Error('素材種類與確認階段不符，已確認完整圖仍保留；請先一起匯入透明人物與空房間。');
 if(role==='layers-confirm'){const approved=approvedScene,sourceHash=activeSourceHash;if(!approved||approved.kind!=='photo'||!await window.belka.hasCompleteSourceScene({id:scene.id,approvedSceneId:approved.id,view}))throw new Error('請保留已確認的完整圖，回到第 2 階段一起匯入人物與房間。');current();if(approvedScene!==approved||activeSourceHash!==sourceHash||editingFraming||preparing)throw new Error('準備資料已更新，請重新確認這一步。');}
 const owner={scene,name,warnings,...(derivedFrom?{derivedFrom}:{}),paused,legacy,role};framingDraft=owner;editingFraming=true;paused=role!=='output-view';setButtons();const dialog=element<HTMLDialogElement>('scene-framing'),review=role!=='output-view';dialog.classList.toggle('is-source-review',review);element('framing-heading').textContent=role==='scene-confirm'?'確認完整場景':review?'確認三張素材，接著製作完整人物':'人物已做好：調整輸出取景';element('framing-description').textContent=review?'這裡先確認完整素材；人物做好後，才調整鏡頭取景。':'套用後會儲存為下次啟動的原構圖。只想暫時移動，請用小控制窗的「鏡頭取景」。';element('framing-apply').textContent=role==='scene-confirm'?'確認完整場景，接著拆圖':review?'確認三張素材，下一步製作':'套用取景（不重新製作）';element('framing-controls').hidden=review;element('framing-expand').hidden=review;element('framing-status').textContent='正在讀取完整場景…';for(const id of ['framing-apply','framing-expand','framing-zoom','framing-reset'])element<HTMLButtonElement>(id).disabled=true;dialog.showModal();
 try{await frameEditor.load(scene,view,review);current();if(!editingFraming||framingDraft!==owner)return;element('framing-status').textContent='';element('framing-note').textContent=review?'請確認人物、房間與完整畫布；這一步不裁切照片。':'方向鍵可微調，按住 Shift 可加快。人物與房間一起取景；模型與原圖保持不變。';for(const id of ['framing-apply','framing-expand','framing-zoom','framing-reset'])element<HTMLButtonElement>(id).disabled=false;if(!review)draw();}
 catch(error){current();if(editingFraming&&framingDraft===owner)element('framing-status').textContent=message(error);}
}
function closeSceneFraming():void{const p=framingDraft;editingFraming=false;framingDraft=undefined;frameEditor.dispose();element<HTMLDialogElement>('scene-framing').close();if(p){paused=false;draw();paused=p.paused;}setButtons();}
async function adjustSceneFraming():Promise<void>{
 if(preparing||repairBusy||editingFraming||!currentDocument||!sceneComplete||!['stopped','error'].includes(outputState))return;
 try{const ref=currentDocument.scene,scene=ref?await window.belka.getSourceScene(ref.id):null;if(!scene||scene.kind!=='layers')throw new Error('找不到完整人物素材，原人物仍保留。');await openSceneFraming(scene,currentDocument.sourceLabel,[],ref?.modelSpace==='full-scene-v1'?'output-view':'layers-confirm',currentDocument.derivedFrom,ref?.view??DEFAULT_FRAME_VIEW,!ref?.modelSpace);if(!ref?.modelSpace)element('framing-note').textContent='這份舊人物已先裁過。先用保留的三張素材重新製作一次完整人物，之後調整取景都不需重算。';}
 catch(error){element('preparation').textContent=message(error);}
}
async function applySceneFraming(expand=false):Promise<void>{
 const draft=framingDraft;if(!draft||framingSaving)return;framingSaving=true;repairBusy=true;setButtons();for(const id of ['framing-apply','framing-expand','framing-cancel'])element<HTMLButtonElement>(id).disabled=true;element('framing-status').textContent=draft.role==='output-view'?'正在保存取景；人物不需重新製作…':'正在確認完整原圖…';
 try{const view=frameEditor.view;
 if(expand){preserveCurrentAvatar();closeSceneFraming();await beginSceneWorkflow(approvedScene??draft.scene,draft.name,'scene');element('repair-status').textContent='取景無法造出更廣的透視或畫面外內容。第 1 階段會一起重建廣角與更大場景，再拆圖並製作新人物。';}
 else if(draft.role==='scene-confirm'){if(draft.scene.kind!=='photo')throw new Error('先匯入一張完整場景。');await beginSceneWorkflow(draft.scene,draft.name,'layers');closeSceneFraming();}
 else if(draft.role==='output-view'){
 const saved=currentDocument;if(saved?.kind!=='clips'||saved.scene?.modelSpace!=='full-scene-v1'||saved.scene.id!==draft.scene.id)throw new Error('人物已更新，請重新開啟取景。');const updated:ClipAvatarDocument={...saved,scene:{...saved.scene,view}};await window.belka.setAvatar(updated);currentDocument=updated;activeSceneRef=updated.scene;closeSceneFraming();element('preparation').textContent='取景已套用，人物沒有重新製作。';workflowStep('確認動態預覽後，按「開始輸出」。');
 }else{
 if(!approvedScene||draft.scene.kind!=='layers')throw new Error('先完成第 1 階段的完整場景，再拆人物與房間。');
 const scene:SourceSceneReference={id:draft.scene.id,approvedSceneId:approvedScene.id,modelSpace:'full-scene-v1',view:DEFAULT_FRAME_VIEW};if(!await window.belka.hasCompleteSourceScene(scene))throw new Error('三張圖需相同構圖比例，人物真正透明、房間不透明。請回第 2 階段重交兩張圖。');
 const result=await frameEditor.snapshot(true);if(!('layers'in result))throw new Error('請先匯入完整人物與房間。');preserveCurrentAvatar();sceneWorkflow={...sceneWorkflow,stage:'layers',approvedSceneId:approvedScene.id,layersSceneId:draft.scene.id,view:DEFAULT_FRAME_VIEW};await window.belka.saveSceneWorkflow(sceneWorkflow);closeSceneFraming();sceneComplete=true;await prepareSource(result.canvas,draft.name,[...draft.warnings,...result.warnings],undefined,draft.derivedFrom,result.layers,scene);await showRequiredAssets(draft.scene);
 }
 if(bodyWorkflowSaved)element('cancel-scene-workflow').hidden=false;
 }catch(error){if(editingFraming)element('framing-status').textContent=message(error);else element('preparation').textContent=message(error);}
 finally{framingSaving=false;repairBusy=false;for(const id of ['framing-apply','framing-expand','framing-cancel'])element<HTMLButtonElement>(id).disabled=false;setButtons();}
}
async function applyGenerated(inputs:GeneratedInputs):Promise<void>{
 if(repairBusy||preparing||editingFraming)throw new Error('請等待目前圖片檢查完成。');repairBusy=true;setButtons();
 try{
 if(!sceneWorkflow)throw new Error('請先選擇照片，由第 1 階段開始。');
 if(sceneWorkflow.stage==='scene'){
 if(!inputs.portrait||inputs.person||inputs.background)throw new Error('現在是第 1 階段：先匯入一張完整場景圖，確認後才拆人物與房間。');
 const scene=await window.belka.saveSourceScene({kind:'photo',photoPng:inputs.portrait}),canvas=await canonicalCanvas(inputs.portrait);if(hasTransparentBackground(canvas))throw new Error('完整場景必須有不透明房間；透明人物留到第 2 階段。');await openSceneFraming(scene,inputs.sourceLabel,inputs.warnings,'scene-confirm',inputs.originalSource,sceneWorkflow.view??DEFAULT_FRAME_VIEW);
 }else{
 if(!approvedScene||!inputs.person||!inputs.background)throw new Error('現在是第 2 階段：請一起匯入透明人物與無人房間兩張 PNG，完整場景已保留。');
 const scene=await window.belka.saveSourceScene({kind:'layers',foregroundPng:inputs.person,backgroundPng:inputs.background});if(Math.abs(scene.width/scene.height-approvedScene.width/approvedScene.height)>.002)throw new Error('人物與房間需要沿用已確認完整圖的同一構圖比例。請把本階段指令交回 AI 重新拆圖，不要自行裁切。');
 sceneWorkflow={...sceneWorkflow,layersSceneId:scene.id};await window.belka.saveSceneWorkflow(sceneWorkflow);await showRequiredAssets(scene);await openSceneFraming(scene,inputs.sourceLabel,inputs.warnings,'layers-confirm',inputs.originalSource,sceneWorkflow.view??DEFAULT_FRAME_VIEW);
 }
 }finally{repairBusy=false;setButtons();}
}
async function retrySceneWorkflow():Promise<void>{
 if(preparing||repairBusy)return;
 if(sceneComplete&&currentSource&&currentLayers&&activeSceneRef){const ref=activeSceneRef;await prepareSource(currentSource,element('photo-name').textContent??'照片',[],undefined,undefined,currentLayers,ref);const pair=await window.belka.getSourceScene(ref.id);if(pair?.kind==='layers'&&activeSceneRef?.id===ref.id)await showRequiredAssets(pair);return;}
 if(sceneWorkflow)await resumeSceneWorkflow(sceneWorkflow,element('photo-name').textContent??'照片');
}
async function importPackage():Promise<void>{try{if(editingFraming||preparing||avatarSwapping||repairBusy||!['stopped','error'].includes(outputState))throw new Error('請先關閉取景、停止輸出並完成目前準備，再匯入結果。');const inputs=await window.belka.importWorkPackage();if(inputs)await applyGenerated(inputs);}catch(error){element('asset-status').textContent=message(error);}}
async function start():Promise<void>{
 await calibrateClock();
 if(typeof window.belka.onAvatarChanged==='function')window.belka.onAvatarChanged(change=>{const updating=consumeAvatarChange(change),refresh=()=>{if(!new URLSearchParams(location.search).has('output'))setButtons();};refresh();void updating.then(refresh,error=>{expressionError='無法切換表情：'+message(error);refresh();});});
 if(typeof window.belka.onBodyLeanRequest==='function')window.belka.onBodyLeanRequest(()=>void prepareBodyLean());
 if(typeof window.belka.onExpressionRequest==='function')window.belka.onExpressionRequest(()=>void prepareFullExpression());
 window.belka.onFrameMove?.(acceptFrame);
 if(!new URLSearchParams(location.search).has('output'))window.belka.onPreviewMinimized?.(value=>{
  previewMinimized=value;
  if(!value&&clipPlayer&&liveFrame&&!paused)draw();
 });
 if(!new URLSearchParams(location.search).has('output'))window.belka.onFrameNotice?.(note=>{element('direction-status').textContent=note;});
 if(typeof window.belka.onControllerState==='function')window.belka.onControllerState(acceptControllerView);
 if(typeof window.belka.onCameraGazeRequest==='function')window.belka.onCameraGazeRequest(()=>void prepareDirections());
 if(typeof window.belka.onAim==='function')window.belka.onAim(aim=>{if(!latestAim||aim.seq>latestAim.seq){latestAim=aim;clipPlayer?.applyAim(aim);updateSpeakingControls();if(paused&&clipPlayer){paused=false;schedule();}}});
 if(typeof window.belka.onLookControlRequest==='function')window.belka.onLookControlRequest(()=>void prepareDirections());
 window.belka.onMotionEpoch((at,since)=>{clipEpoch=at;signalHasFrame=false;clipPlayer?.reset(at);if(latestAim)clipPlayer?.applyAim(latestAim);if(typeof since==='number'&&clipPlayer?.hasSpeaking)clipPlayer.trigger('talk',since);updateSpeakingControls();});
 window.belka.onAction((name,at)=>{clipPlayer?.trigger(name,at);motion?.trigger(name,at);updateSpeakingControls();if(paused){paused=false;element('pause-preview').textContent='暫停預覽';schedule();}});
 if(new URLSearchParams(location.search).has('output')){
   document.body.className='output';stage.className='output-stage';stage.classList.remove('preview-mirrored');element('app').append(stage);
   try{const payload=await window.belka.getOutputDocument();clipEpoch=payload.motionEpoch;cameraTexture=payload.settings.cameraTexture??'webcam';naturalBlinkEnabled=payload.settings.blinkEnabled??true;signalArtifacts=payload.settings.signalArtifacts??false;await mount(payload.document,PRESETS[payload.settings.quality].width,PRESETS[payload.settings.quality].height,payload.fps,payload.speakingSince);window.belka.outputReady();}
   catch(error){window.belka.outputError(message(error));}return;
 }
 if(typeof window.belka.startupState==='function'){window.belka.onStartupState(acceptStartupState);acceptStartupState(await window.belka.startupState());element('retry-startup').addEventListener('click',()=>void restoreStartupSession(true));element('skip-startup').addEventListener('click',()=>void skipStartupSession().catch(error=>{startupRestoreError=message(error);renderStartupState();}));}
 let preferences:AppPreferences|undefined;
 try{preferences=await window.belka.getPreferences();restoreOutputPreferences(preferences.outputSettings);element<HTMLInputElement>('global-enabled').checked=preferences.globalEnabled;}
 catch(error){element('preferences-status').textContent='無法載入偏好，暫用預設值：'+message(error);}
 window.belka.onOutputStatus(onOutputStatus);
 window.belka.onComponentProgress(progress=>{if(componentsInstalling){
  const byteProgress=['bootstrap-download','download','install','verify','validating','bootstrap-extraction','checking-archive','extracting','publishing','ready'].includes(progress.phase)&&typeof progress.completedBytes==='number'&&typeof progress.totalBytes==='number';
  const fileProgress=typeof progress.completedFiles==='number'&&typeof progress.totalFiles==='number';
  const detail=byteProgress?humanBytes(progress.completedBytes!)+'／'+humanBytes(progress.totalBytes!):fileProgress?progress.completedFiles+'／'+progress.totalFiles+' 個檔案':'';
  updateProgress(installationStage(progress),byteProgress?progress.completedBytes:fileProgress?progress.completedFiles:undefined,byteProgress?progress.totalBytes:fileProgress?progress.totalFiles:undefined,detail,{phase:progress.phase,trackRate:(byteProgress||fileProgress)&&!/^沿用|已找到/.test(progress.message)});
  updateDiagnostics({operation:'component-installation',device:deviceLabel(),technicalProgress:progress});
 }});
 window.belka.onMotionProgress(progress=>{if(preparing&&progress.stage==='finalizing'){preparationFinalizing=true;setButtons();updateProgress('正在儲存完整表情，請稍候');return;}if(progress.diagnostic){updateDiagnostics({operation:'motion-preparation',device:deviceLabel(),failure:progress.diagnostic});element('motion-install-status').textContent=progress.message??progress.diagnostic.reason;}if(preparing){
  if(progress.event==='failed'){endProgress();element('preparation').textContent=progress.message??'本機處理未完成，詳細原因已顯示。';return;}
  if(progress.stage==='light-device'&&typeof progress.message==='string')element('motion-device-note').textContent=progress.message.replace(/[\u0000-\u001f\u007f]/g,' ').slice(0,800);
  const completed=typeof progress.completed==='number'?progress.completed:undefined,total=typeof progress.total==='number'?progress.total:undefined;
  const count=completed!==undefined&&total!==undefined?completed+'／'+total+' 張畫面':'';
  const title=progress.stage==='foreground'?'正在合成人物與固定房間':progressArea==='expression'?'製作這個表情的完整動作':progressArea==='speaking'?'更新說話嘴型':progress.clip==='look-control'?'補上上下與斜向姿勢':progress.stage==='light-device'?'確認實際運算裝置':progress.stage?.startsWith('speaking-')?(progress.stage==='speaking-initializing'?'載入說話嘴型模型（2/2）':progress.stage==='speaking-validating'?'檢查說話嘴型與中性銜接（2/2）':'製作說話嘴型（2/2）'):progress.stage==='initializing'?'載入運算元件與人像模型':progress.stage==='source-cache'?'整理照片特徵':progress.stage==='validating'?'檢查並儲存人物動態':'製作人物動態';updateProgress(title,completed,total,count,{phase:progress.stage??'rendering',seconds:progress.estimatedRemainingSeconds,trackRate:(progress.stage==='rendering'||progress.stage?.startsWith('speaking-')===true)&&progress.estimatedRemainingSeconds===undefined&&completed!==undefined&&total!==undefined&&Number.isFinite(completed)&&Number.isFinite(total)&&completed>=0&&total>0&&completed<=total});
 }});
 installIllustratedHelp();
 const env=await window.belka.environment();const buildHash=/^[a-f0-9]{12}$/.test(env.buildHash)?env.buildHash:'建置資訊未備妥';document.title=formatBuildTitle({version:env.appVersion,buildHash});element('build-version').textContent=env.appVersion+' · '+buildHash;workflowStep('第一步：按「選擇照片」，正面、側面或去背照都可以先選。');shortcutPlatform=env.platform;macPlatform=env.platform==='darwin';if(macPlatform){element('mac-setup-guide').hidden=false;element('mac-camera-details').hidden=false;element('native-setup-guide').hidden=true;element('manage-camera').hidden=true;element('camera-removal-note').textContent='Mac 系統鏡頭由官方 OBS 提供。刪除 Belka 不會移除 OBS 的鏡頭延伸功能；需要移除時請依 OBS 官方方式處理。Belka 的照片與模型仍依上方資料位置保存。';element('camera-selection-note').textContent=cameraSelectionGuidance('obs-cmioextension');renderMacCameraEvidence();}element('platform').textContent=(env.platform==='win32'?'Windows':env.platform==='darwin'?'macOS':env.platform)+' · '+env.arch;
 void refreshComponents();
 updateDiagnostics(env);if(!env.modelsReady)element('preparation').textContent='缺少照片分析元件。請下載完整安裝包。';
 let saved:unknown=preferences?.shortcuts??null;if(preferences?.shortcuts===null){try{saved=JSON.parse(localStorage.getItem('shortcuts')??'null');}catch{/* Invalid legacy values use validated shortcut defaults. */}}
 const stored=restoreShortcutMapping(saved);shortcutMapping={...stored};framingKeys={...preferences?.framingKeys};
 element('shortcut-help').textContent=env.platform==='darwin'?'⌘ 是 Command 鍵，⌥ 是 Option 鍵。點選下方欄位，再直接按下想用的組合鍵；按 Esc 取消。':'Ctrl 是鍵盤上的 Ctrl 鍵。點選下方欄位，再直接按下想用的組合鍵；按 Esc 取消。';
 function shortcutField(name:Action|FrameKey,caption:string,optional:boolean){
  const label=document.createElement('label'),input=document.createElement('input');
  const read=()=>optional?framingKeys[name as FrameKey]??'':shortcutMapping[name as Action];
  const write=(value:string)=>{
   if(!optional)shortcutMapping[name as Action]=value;
   else if(value)framingKeys[name as FrameKey]=value;
   else delete framingKeys[name as FrameKey];
   input.value=value?shortcutLabel(value,shortcutPlatform):'';
  };
  label.textContent=caption;
  input.id='shortcut-'+name;
  input.readOnly=true;
  input.setAttribute('aria-label',caption+'全域快捷鍵，點選後按組合鍵設定');
  input.setAttribute('aria-describedby',optional?'frame-shortcut-help':'shortcut-help');
  if(optional)input.placeholder='未設定';
  let before=read();
  write(before);
  input.addEventListener('focus',()=>{
   ++shortcutApplyGeneration;before=read();
   element('shortcut-status').textContent='請按新的組合鍵，按 Esc 取消。'+(optional?'按 Delete 清除。':'');
   void window.belka.configureShortcuts(null).catch(error=>{element('shortcut-status').textContent=message(error);});
  });
  input.addEventListener('keydown',event=>{
   if(event.key==='Tab')return;
   event.preventDefault();event.stopPropagation();
   if(event.key==='Escape'){write(before);input.blur();return;}
   if(optional&&!event.altKey&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey&&['Delete','Backspace'].includes(event.key)){
    write('');element('shortcut-status').textContent='已清除，離開欄位時套用。';return;
   }
   const key=acceleratorFromKeyboardEvent(event,shortcutPlatform);
   if(!key){element('shortcut-status').textContent='請加上 Ctrl、Command 或 Alt。';return;}
   const occupied=Object.entries({...shortcutMapping,...framingKeys,controller:'CommandOrControl+Alt+0'})
    .some(([other,raw])=>other!==name&&normalizeShortcutAccelerator(raw,shortcutPlatform)===normalizeShortcutAccelerator(key,shortcutPlatform));
   if(occupied){element('shortcut-status').textContent='這組鍵已用於其他操作，請換一組。';return;}
   write(key);
   element('shortcut-status').textContent='已選擇 '+input.value+'，離開欄位時套用。';
  });
  input.addEventListener('blur',()=>void applyShortcuts().catch(error=>{element('shortcut-status').textContent=message(error);}));
  label.append(input);
  element(optional?'frame-shortcut-settings':'shortcut-settings').append(label);
 }
 for(const name of ACTIONS)shortcutField(name,labels[name],false);
 for(const key of FRAME_KEYS)shortcutField(key,FRAME_LABELS[key],true);
 window.addEventListener('blur',()=>{const active=document.activeElement;if(active instanceof HTMLInputElement&&active.id.startsWith('shortcut-'))active.blur();});
 element('check-components').addEventListener('click',()=>void refreshComponents());
 element('acceleration-mode').addEventListener('change',()=>{const mode=element<HTMLSelectElement>('acceleration-mode').value;if(accelerationChanging||(mode!=='cpu'&&mode!=='cuda'&&mode!=='light'))return;accelerationChanging=true;++componentRefreshSequence;setButtons();element('acceleration-status').textContent='正在切換運算方式…';void window.belka.setAcceleration(mode).then(info=>{showAcceleration(info);return window.belka.componentStatus();}).then(showComponentSnapshot).catch(error=>{element('acceleration-status').textContent=message(error);if(accelerationInfo)element<HTMLSelectElement>('acceleration-mode').value=accelerationInfo.selection;}).finally(()=>{accelerationChanging=false;setButtons();});});
 element('install-components').addEventListener('click',()=>void installLocalComponents());
 element('cancel-components').addEventListener('click',()=>{componentInstallToken++;updateProgress('正在取消安裝，已完成的下載會保留');element<HTMLButtonElement>('cancel-components').disabled=true;void window.belka.cancelComponents().catch(error=>{element('component-status').textContent=message(error);}).finally(()=>{element<HTMLButtonElement>('cancel-components').disabled=false;});});
 element('prepare-motion').addEventListener('click',()=>void startMotionPreparation());
 element('upgrade-foreground').addEventListener('click',()=>void upgradeForegroundTexture());
 element('change-acceleration').addEventListener('click',()=>{element<HTMLDetailsElement>('component-setup').open=true;element('acceleration-mode').scrollIntoView({block:'center',behavior:'instant'});element('acceleration-mode').focus();});
 element('optional-ai-repair').addEventListener('click',()=>void requestOptionalPhotoRepair());
 element('prepare-repair').addEventListener('click',()=>void prepareRepairPackage());
 element('cancel-scene-workflow').addEventListener('click',()=>void continueOriginalPhoto());
 element('retry-preparation').addEventListener('click',()=>void retrySceneWorkflow().catch(error=>{element('repair-status').textContent=message(error);}));
 element('select-photo').addEventListener('click',()=>void selectPhoto());element('adjust-framing').addEventListener('click',()=>void adjustSceneFraming());element('framing-cancel').addEventListener('click',()=>{if(!framingSaving)closeSceneFraming();});element<HTMLDialogElement>('scene-framing').addEventListener('cancel',event=>{event.preventDefault();if(!framingSaving)closeSceneFraming();});element<HTMLInputElement>('framing-zoom').addEventListener('input',()=>frameEditor.setView({...frameEditor.view,zoom:Number(element<HTMLInputElement>('framing-zoom').value)}));element('framing-reset').addEventListener('click',()=>frameEditor.setView(DEFAULT_FRAME_VIEW));element('framing-apply').addEventListener('click',()=>void applySceneFraming());element('framing-expand').addEventListener('click',()=>void applySceneFraming(true));
 element('export-motion').addEventListener('click',()=>void window.belka.exportMotionPackage().then(file=>{if(file)element('preparation').textContent='動態包已儲存：'+file;}).catch(error=>{element('preparation').textContent=message(error);}));
 element('import-motion').addEventListener('click',()=>void window.belka.importMotionPackage().then(result=>result?useMotionBundle(result.motionBundle,'已準備的動態包',result.scene,result.expressionFamilyId):undefined).catch(error=>{element('preparation').textContent=message(error);}));
 element('cancel-preparation').addEventListener('click',()=>{if(!preparing||preparationFinalizing)return;const expression=expressionPreparationToken!==undefined,upgrade=foregroundUpgradeOperation;if(!expression){upgrade?.controller.abort();preparationToken++;}updateProgress('正在取消準備，原人物與照片會保留');element<HTMLButtonElement>('cancel-preparation').disabled=true;void window.belka.cancelMotion().then(()=>{if(expression){preparationToken++;expressionError='表情準備已取消，原人物仍保留。';}if(!upgrade)preparing=false;element('preparation').textContent=expression?'表情準備已取消，原人物仍保留。':'準備已取消，可以重新選擇照片。';}).catch(error=>{if(expression){preparationFinalizing=true;expressionError=message(error);updateProgress(message(error));}else element('preparation').textContent='取消時發生問題：'+message(error);}).finally(()=>{element<HTMLButtonElement>('cancel-preparation').disabled=false;setButtons();});});
 element('output').addEventListener('click',()=>{if(['starting','sending'].includes(outputState)){void window.belka.stopOutput().catch(error=>onOutputStatus({state:'error',message:message(error)}));}else{onOutputStatus({state:'starting',message:'正在啟動鏡頭…'});void window.belka.startOutput(settings()).catch(error=>{if(outputState!=='stopped')onOutputStatus({state:'error',message:message(error)});});}});
 element('pause-preview').addEventListener('click',()=>{paused=!paused;element('pause-preview').textContent=paused?'繼續預覽':'暫停預覽';if(!paused)lastTick=now();});
 element('prepare-expression').addEventListener('click',()=>void prepareFullExpression());
 element('expression-level').addEventListener('change',()=>{const level=Number(element<HTMLSelectElement>('expression-level').value) as ExpressionFamilyLevel;expressionError='';void window.belka.selectExpression(level).then(family=>{expressionFamily=family;setButtons();}).catch(error=>{expressionError='無法切換表情：'+message(error);renderExpressionControls();});});
 element('open-controller').addEventListener('click',()=>void window.belka.openController().catch(error=>{element('direction-status').textContent=message(error);}));element('prepare-directions').addEventListener('click',()=>void prepareDirections());element('prepare-body').addEventListener('click',()=>void prepareBodyLean());element('prepare-camera-gaze').addEventListener('click',()=>void prepareDirections());element('prepare-speaking').addEventListener('click',()=>void prepareMotionAddon('speaking'));
 document.querySelectorAll<HTMLButtonElement>('[data-action]').forEach(button=>button.addEventListener('click',()=>performAction(button.dataset.action as Action)));
 document.addEventListener('keydown',event=>{if(editingFraming||event.repeat||event.ctrlKey||event.metaKey||event.altKey||!currentDocument||preparing||['starting','stopping'].includes(outputState)||event.target instanceof HTMLInputElement||event.target instanceof HTMLTextAreaElement||event.target instanceof HTMLSelectElement)return;const index=Number(event.key)-1;if(index>=0&&index<ACTIONS.length){event.preventDefault();performAction(ACTIONS[index]!);}});
 element('save-shortcuts').addEventListener('click',()=>void applyShortcuts().catch(error=>{element('shortcut-status').textContent=message(error);}));
 element('global-enabled').addEventListener('change',()=>void applyShortcuts().catch(error=>{element('shortcut-status').textContent=message(error);}));
 element('signal-artifacts').addEventListener('change',()=>void saveOutputPreferences());
 element('natural-blink').addEventListener('change',()=>void saveOutputPreferences());
 element('camera-texture').addEventListener('change',()=>void saveOutputPreferences());
 element('buffer').addEventListener('change',()=>void saveOutputPreferences());
 element('quality').addEventListener('change',()=>{const preset=PRESETS[element<HTMLSelectElement>('quality').value as Quality];element<HTMLInputElement>('fps-min').value=String(preset.min);element<HTMLInputElement>('fps-max').value=String(preset.max);void saveOutputPreferences();});
 for(const id of ['fps-min','fps-max'])element(id).addEventListener('change',()=>void saveOutputPreferences());

 function showSetup(snapshot:Awaited<ReturnType<typeof window.belka.setupStatus>>):void{
   element('setup-status').textContent=snapshot.message;
   setupCanInstall=snapshot.canInstall;setupCanManage=snapshot.canManage===true;setButtons();
   const guide=snapshot.details?.macOBS;if(snapshot.backend==='obs-cmioextension'&&isMacOBSGuideState(guide)){macGuideState=guide;macPlatform=true;element('mac-setup-guide').hidden=false;element('native-setup-guide').hidden=true;element('mac-approval-location').textContent=macCameraApprovalLocation(guide.osVersion);element<HTMLButtonElement>('launch-setup').textContent=macOBSPrimaryLabel(guide);element('mac-host-caution').hidden=!guide.supportedHost||guide.cameraRegistration==='approval-required';const downloading=guide.busy&&['downloading','verifying'].includes(guide.installerState);element('mac-obs-download').hidden=!downloading;element('mac-cancel-setup').hidden=!downloading;const meter=element<HTMLProgressElement>('mac-obs-meter');if(guide.installerState==='downloading'&&guide.totalBytes>0){meter.max=guide.totalBytes;meter.value=Math.min(guide.receivedBytes,guide.totalBytes);}else meter.removeAttribute('value');element('mac-obs-download-detail').textContent=guide.installerState==='verifying'?'下載完成，正在核對官方簽章。核對後才能安裝。':Math.ceil(guide.receivedBytes/1e6)+' MB／'+Math.ceil(guide.totalBytes/1e6)+' MB';if(!macGuideShown&&snapshot.state!=='ready'){element<HTMLDetailsElement>('setup').open=true;macGuideShown=true;}renderMacCameraEvidence();}else element<HTMLButtonElement>('launch-setup').textContent=snapshot.backend==='native-cmio'?'啟用鏡頭元件':'安裝鏡頭元件';
   setButtons();
   element('camera-selection-note').textContent=cameraSelectionGuidance(snapshot.backend);
 }
 window.belka.onSetupProgress(showSetup);void window.belka.setupStatus().then(showSetup).catch(error=>{element('setup-status').textContent=message(error);});
 element('check-setup').addEventListener('click',()=>void window.belka.setupStatus().then(showSetup).catch(error=>{element('setup-status').textContent=message(error);}));
 void window.belka.storageLocation().then(location=>{
  element('storage-summary').textContent='資料位置與移除';
  element('storage-description').textContent=location.portable?'程式、AI 元件、照片與設定都在你選的程式資料夾。關閉程式後可整包搬移；不需要主程式反安裝器。':'這個版本的程式與資料分開儲存。下方列出實際位置；新版本不會自動搬移或刪除舊版資料。';
  element('app-folder').textContent=location.appFolder;element('data-folder').textContent=location.dataPath;
  element<HTMLButtonElement>('open-app-folder').disabled=false;element<HTMLButtonElement>('open-data-folder').disabled=false;
 }).catch(error=>{element('storage-description').textContent=message(error);});
 for(const [id,target] of [['open-app-folder','app'],['open-data-folder','data']] as const)element(id).addEventListener('click',()=>void window.belka.openStorageFolder(target).catch(error=>{element('storage-status').textContent=message(error);}));
 void refreshComponentStorage();
 if(typeof window.belka.onComponentStorageProgress==='function')window.belka.onComponentStorageProgress(progress=>{if(componentsReleasing)element('component-storage-status').textContent='正在釋放製作元件：'+humanBytes(progress.completedBytes)+'／'+humanBytes(progress.totalBytes)+'；人物與目前播放保留。';});
 element('release-unused-components').addEventListener('click',()=>void releaseComponentStorage('unused'));
 element('release-all-components').addEventListener('click',()=>void releaseComponentStorage('all'));
 element('manage-camera').addEventListener('click',()=>void window.belka.manageCamera().then(showSetup).catch(error=>{element('storage-status').textContent=message(error);}));
 element('mac-open-settings').addEventListener('click',()=>void window.belka.openCameraSettings().then(showSetup).catch(error=>{element('setup-status').textContent=message(error);}));
 element('mac-cancel-setup').addEventListener('click',()=>{element<HTMLButtonElement>('mac-cancel-setup').disabled=true;element('setup-status').textContent='正在取消 OBS 下載，照片與素材保留。';void window.belka.cancelCameraSetup().then(showSetup).catch(error=>{element('setup-status').textContent=message(error);}).finally(()=>{element<HTMLButtonElement>('mac-cancel-setup').disabled=false;});});
 element('launch-setup').addEventListener('click',()=>void window.belka.launchSetup().then(showSetup).catch(error=>{element('setup-status').textContent=message(error);}));
 element('confirm-existing-scene').addEventListener('click',()=>void confirmExistingScene());
 element('copy-person-instructions').addEventListener('click',()=>void copyBodyInstruction('person'));
 element('copy-room-instructions').addEventListener('click',()=>void copyBodyInstruction('room'));
 element('copy-instructions').addEventListener('click',()=>void window.belka.copyInstructions().then(()=>{highlightAiAction('export-package',true);element('asset-status').textContent='第 1 步完成：指令已複製。接著按「儲存 AI 附件」，將照片附件上傳自己的 AI，貼上指令。';}).catch(error=>{element('asset-status').textContent=message(error);}));
 element('export-package').addEventListener('click',()=>void window.belka.exportWorkPackage().then(name=>{if(name){highlightAiAction('import-package',true);element('asset-status').textContent='參考照片已儲存：'+name+(aiGoal==='body-layer'?'。兩次 AI 操作都使用這張已確認完整圖，分別貼人物去背與空房間指令；保存兩張結果後一起匯入。':'。將這張照片附給自己的 AI，完成後按「匯入 AI 結果」。');}}).catch(error=>{element('asset-status').textContent=message(error);}));
 element('import-package').addEventListener('click',()=>void importPackage());
 const drop=element('drop-zone');drop.addEventListener('click',()=>void importPackage());drop.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();void importPackage();}});
 drop.addEventListener('dragover',event=>{event.preventDefault();drop.classList.add('dragging');});drop.addEventListener('dragleave',()=>drop.classList.remove('dragging'));
 drop.addEventListener('drop',event=>{event.preventDefault();drop.classList.remove('dragging');void(async()=>{try{if(editingFraming||preparing||avatarSwapping||repairBusy||!['stopped','error'].includes(outputState))throw new Error('請先關閉取景、停止輸出並完成目前準備，再匯入結果。');const files=Array.from(event.dataTransfer?.files??[]);if(files.length>20||files.some(f=>f.size>32*1024*1024)||files.reduce((sum,f)=>sum+f.size,0)>96*1024*1024)throw new Error('結果包太大，請交給 AI 依工作包尺寸重新輸出。');const inputs=await window.belka.importAssetFiles(await Promise.all(files.map(async file=>({name:file.name,bytes:new Uint8Array(await file.arrayBuffer())}))));await applyGenerated(inputs);}catch(error){element('asset-status').textContent=message(error);}})();});
 await applyShortcuts().then(()=>{if(preferences?.shortcuts===null)localStorage.removeItem('shortcuts');}).catch(error=>{element('shortcut-status').textContent='無法套用快捷鍵設定：'+message(error);});
  if(typeof window.belka.startupUiReady==='function'){await new Promise<void>(resolve=>setTimeout(resolve,0));acceptStartupState(await window.belka.startupUiReady());}
  await restoreStartupSession();
 setButtons();
}
window.addEventListener('beforeunload',()=>{frameEditor.dispose();dispose();endProgress();});
void start().catch(error=>{if(new URLSearchParams(location.search).has('output'))window.belka.outputError(message(error));else element('preparation').textContent=message(error);});
