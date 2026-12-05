import {BodyLayerWebGL} from '../../packages/avatar-core/src/body-layer-webgl.js';
import {canonicalBodyLayerPhoto,type CanonicalBodyLayers} from './body-layer-source.js';
import {sampleAim} from '../../packages/avatar-core/src/aim-control.js';
import {SignalArtifacts,shouldFreezeFrame} from '../../packages/avatar-core/src/signal-artifacts.js';
import type {AimTransition} from '../../packages/avatar-core/src/aim-control.js';
import {isMacOBSGuideState,macCameraApprovalLocation,macOBSPrimaryLabel,emptyMacCameraEvidence,nextMacCameraEvidence,type MacOBSGuideState} from './mac-obs-guide.js';
import {createClipPlayer,hasSpeaking,type ClipPlayer} from '../../packages/avatar-core/src/clip-player.js';
import {CcdSensor} from '../../packages/avatar-core/src/ccd-sensor.js';
import {hasLookControl,hasCameraGaze,hasReliableBodyLean,hasForegroundPatches,hasCurrentSpeaking,hasCurrentCameraMotion} from '../../packages/avatar-core/src/motion-clips.js';
import type {MotionBundle} from '../../packages/avatar-core/src/motion-bundle.js';
import {createMeshAvatar,type MeshAvatar} from 'mesh-avatar';
import {ProgressEta} from './progress-eta.js';
import {formatBuildTitle} from './build-identity.js';
import {cameraSelectionGuidance} from './camera-guidance.js';
import {shortcutLabel,normalizeShortcutAccelerator,acceleratorFromKeyboardEvent} from './shortcut-labels.js';
import {preparePhoto,inspectPhotoExpression,SourcePhotoNeedsPreparationError} from '../../packages/avatar-core/src/photo-preparation.js';
import {alignGeneratedClosedEyes,GeneratedAlignmentError} from '../../packages/avatar-core/src/generated-alignment.js';
import {MotionController} from '../../packages/avatar-core/src/motion-controller.js';
import {ACTIONS,PRESETS,DEFAULT_OUTPUT_SETTINGS,previewConfiguration,restoreShortcutMapping,hasCurrentNeutralAnalysis,avatarSourcePng,type MotionPreparationInput,type ClipAvatarDocument,type Action,type AvatarDocument,type GeneratedInputs,type OutputSettings,type OutputStatus,type Quality,type SourceMetadata} from './shared.js';
const element=<T extends HTMLElement=HTMLElement>(id:string):T=>{const found=document.getElementById(id);if(!found)throw new Error('Missing '+id);return found as T;};
const context=(canvas:HTMLCanvasElement):CanvasRenderingContext2D=>{const c=canvas.getContext('2d');if(!c)throw new Error('無法建立畫面，請重新啟動程式。');return c;};
const blob=(bytes:Uint8Array,type='image/png'):Blob=>new Blob([new Uint8Array(bytes)],{type});
const png=async(canvas:HTMLCanvasElement):Promise<Uint8Array>=>new Uint8Array(await(await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('無法整理圖片。')),'image/png'))).arrayBuffer());
const image=async(url:string):Promise<HTMLImageElement>=>new Promise((resolve,reject)=>{const value=new Image();value.onload=()=>resolve(value);value.onerror=()=>reject(new Error('圖片讀取失敗，請重新準備素材。'));value.src=url;});
const message=(error:unknown):string=>{const value=error instanceof Error?error.message:String(error);return value.includes('Error: ')?value.slice(value.lastIndexOf('Error: ')+7):value;};
const progressEta=new ProgressEta();
let progressTicker:ReturnType<typeof setInterval>|undefined;let progressStarted=0,progressLastUpdate=0,progressTitle='',progressDetail='';let progressArea:'photo'|'components'|'motion'|'directions'|'speaking'|'body'='photo';
function beginProgress(title:string,area:'photo'|'components'|'motion'|'directions'|'speaking'|'body'='photo'):void{
 if(progressTicker)clearInterval(progressTicker);progressEta.reset();progressEta.update({phase:title},performance.now());progressArea=area;const panel=element('preparation-progress');element(area==='body'?'body-progress-slot':area==='speaking'?'speaking-progress-slot':area==='directions'?'direction-progress-slot':area==='components'?'component-progress-slot':area==='motion'?'motion-progress-slot':'photo-progress-slot').append(panel);
 element('local-preparation').classList.toggle('is-working',area==='motion'&&(preparing||componentsInstalling));progressStarted=progressLastUpdate=performance.now();progressTitle=title;progressDetail='';panel.hidden=false;element<HTMLProgressElement>('preparation-meter').removeAttribute('value');element('progress-percent').textContent='';renderProgress();progressTicker=setInterval(renderProgress,1000);
 requestAnimationFrame(()=>{const rect=panel.getBoundingClientRect();if(rect.top<0||rect.bottom>innerHeight)panel.scrollIntoView({block:'nearest',behavior:'instant'});});
}
function renderProgress():void{element('progress-title').textContent=progressTitle;const elapsed=Math.max(0,Math.floor((performance.now()-progressStarted)/1000));const wait=Math.floor((performance.now()-progressLastUpdate)/1000);element('progress-eta').textContent=progressEta.text(performance.now());element('progress-detail').textContent=(progressDetail?progressDetail+' · ':'')+'已用 '+(elapsed<60?elapsed+' 秒':Math.floor(elapsed/60)+' 分 '+elapsed%60+' 秒')+(wait>=15?' · 尚未收到新進度，可以繼續等候或取消。':'');}
function updateProgress(title:string,completed?:number,total?:number,detail='',eta?:{phase:string;seconds?:number|undefined;trackRate?:boolean|undefined}):void{progressTitle=title;progressDetail=detail;progressLastUpdate=performance.now();progressEta.update({phase:eta?.phase??title,completed,total,estimatedSeconds:eta?.seconds,trackRate:eta?.trackRate},progressLastUpdate);const meter=element<HTMLProgressElement>('preparation-meter');if(typeof completed==='number'&&typeof total==='number'&&Number.isFinite(completed)&&Number.isFinite(total)&&total>0){meter.max=total;meter.value=Math.max(0,Math.min(total,completed));element('progress-percent').textContent=Math.round(meter.value/total*100)+'%';meter.setAttribute('aria-valuetext',detail||String(Math.round(completed/total*100))+'%');}else{element('progress-percent').textContent='處理中';meter.removeAttribute('value');meter.setAttribute('aria-valuetext','正在處理，目前尚無可計算的百分比');}renderProgress();}
function endProgress():void{if(progressTicker)clearInterval(progressTicker);progressTicker=undefined;element('preparation-progress').hidden=true;}
let latestEyesFollowHead=false,controllerRevision=-1,latestBody:import('../../packages/avatar-core/src/aim-control.js').AimTransition|null=null;let bodyGpu:BodyLayerWebGL|undefined,bodyPixels:Uint8ClampedArray|undefined,bodyFailureReported=false;
function acceptControllerView(state:import('./shared.js').ControllerState):void{if(state.revision<controllerRevision)return;controllerRevision=state.revision;latestBody=state.body??null;const previous=latestEyesFollowHead;latestEyesFollowHead=state.eyesFollowHead??false;clipPlayer?.setEyesFollowHead(latestEyesFollowHead);if(previous!==latestEyesFollowHead)nativeFrameKey='';}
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
let shortcutMapping=restoreShortcutMapping(null);let latestAim:AimTransition|null=null;
let preparing=false,preparationFinalizing=false,hasSource=false,preparationToken=0,outputState:OutputStatus['state']='stopped',paused=false,frameRate:number=PRESETS[DEFAULT_OUTPUT_SETTINGS.quality].fps;
let macPlatform=false,macGuideShown=false;let macGuideState:MacOBSGuideState|undefined;let macCameraEvidence=emptyMacCameraEvidence();
function renderMacCameraEvidence():void{if(!macPlatform)return;const list=element('mac-camera-evidence');list.replaceChildren();for(const text of ['本機輸出程序：'+(macCameraEvidence.helperReady?'已回報就緒':'尚未驗證'),'鏡頭裝置：'+(macCameraEvidence.deviceOpened?'已回報開啟':'尚未開啟驗證'),'第一幀：'+(macCameraEvidence.firstFrame?'已回報送出':'尚未送出驗證'),'Webex／會議接收端：仍待本人在個人預覽確認']){const item=document.createElement('li');item.textContent=text;list.append(item);}}
let aiGoal:'photo-repair'|'body-layer'='photo-repair';let currentLayers:CanonicalBodyLayers|undefined;
let bodyWorkflowSaved:{document:ClipAvatarDocument;canvas:HTMLCanvasElement;hash:string}|undefined;
let optionalRepairSaved:{document?:ClipAvatarDocument;pending?:typeof pendingMotion}|undefined;let activeSourceHash='';
let pendingMotion:{input:MotionPreparationInput;name:string;assessment:import('../../packages/avatar-core/src/source-expression.js').SourceExpressionAssessment;warnings:string[];derivedFrom?:SourceMetadata}|undefined;
let clipPlayer:ClipPlayer|undefined,clipImages:Record<string,HTMLImageElement>={};
let engine:MeshAvatar|undefined,timer:ReturnType<typeof setInterval>|undefined,motion:MotionController|undefined,releaseUrls:(()=>void)|undefined;
const stage=element<HTMLCanvasElement>('preview'),stageContext=context(stage);
const sensorCanvas=document.createElement('canvas');sensorCanvas.width=320;sensorCanvas.height=180;
const sensorContext=sensorCanvas.getContext('2d',{willReadFrequently:true})!;
const sensorPixels=new ImageData(320,180);let legacyCcd:CcdSensor|undefined;let cameraTexture:'off'|'standard'|'strong'|'webcam'='webcam';let naturalBlinkEnabled=true;let signalArtifacts=false,signalHasFrame=false;let signalFx:SignalArtifacts|undefined;
const nativeCanvas=document.createElement('canvas');nativeCanvas.width=1280;nativeCanvas.height=720;const nativeContext=nativeCanvas.getContext('2d',{willReadFrequently:true})!;let nativeNeutral:HTMLImageElement|undefined,nativeBackground:HTMLImageElement|undefined,nativeForeground=false,nativeCcd:CcdSensor|undefined,nativePixels:ImageData|undefined,nativeRaw:ImageData|undefined,nativeFrameKey='';
const compositeCanvas=document.createElement('canvas');compositeCanvas.width=1280;compositeCanvas.height=720;const compositeContext=compositeCanvas.getContext('2d',{willReadFrequently:true})!;
const runtimeCanvas=document.createElement('canvas');runtimeCanvas.className='runtime-canvas';runtimeCanvas.setAttribute('aria-hidden','true');document.body.append(runtimeCanvas);
const cutout=document.createElement('canvas'),cut=context(cutout);
let lastTick=now(),sourceImage:HTMLImageElement|undefined,maskImage:HTMLImageElement|undefined,closedPatch:HTMLCanvasElement|undefined;
const labels:Record<Action,string>={nod:'點頭','look-left':'向左看（你的左側）','look-right':'向右看（你的右側）',neutral:'回到待機',talk:'說話／停止說話'};
function dispose():void{bodyGpu?.destroy();bodyGpu=undefined;bodyPixels=undefined;bodyFailureReported=false;signalHasFrame=false;signalFx=undefined;if(timer)clearInterval(timer);timer=undefined;engine?.destroy();engine=undefined;motion=undefined;clipPlayer=undefined;clipImages={};legacyCcd=undefined;nativeNeutral=undefined;nativeBackground=undefined;nativeForeground=false;nativeCcd=undefined;nativePixels=undefined;nativeRaw=undefined;nativeFrameKey='';releaseUrls?.();releaseUrls=undefined;sourceImage=undefined;maskImage=undefined;closedPatch=undefined;}
function draw():void{
 const t=now(),signalTime=Math.floor(Math.max(0,t-clipEpoch)*frameRate+1e-8)/frameRate;
 if(signalArtifacts&&signalHasFrame&&clipPlayer&&currentDocument&&shouldFreezeFrame(signalTime,currentDocument.seed))return;
 if(paused)return;
 if(clipPlayer&&nativeNeutral&&nativePixels){
  const frame=clipPlayer.sample(t),atlas=clipImages[frame.clipId],r=frame.sourceRect,destination=frame.destinationRect;if(!atlas||!destination)return;const key=frame.clipId+':'+frame.frameIndex+':'+(frame.overlay?frame.overlay.clipId+':'+frame.overlay.frameIndex:'base');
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
   if(bodyGpu&&bodyPixels){try{bodyGpu.composeInto(nativeRaw.data,{sideways:-posture.x,forward:Math.max(0,posture.y)},bodyPixels,nativeFrameKey);bodySource=bodyPixels;}catch(error){reportBodyFailure(error);}}
   if(!bodyGpu){if(!nativeBackground)return;compositeContext.globalCompositeOperation='copy';compositeContext.drawImage(nativeBackground,0,0);compositeContext.globalCompositeOperation='source-over';compositeContext.drawImage(nativeCanvas,0,0);bodySource=compositeContext.getImageData(0,0,1280,720).data;}
  }
  const contentTick=Math.floor(Math.max(0,t-clipEpoch)*frameRate+1e-8);nativePixels.data.set(nativeCcd?nativeCcd.process(bodySource,contentTick/frameRate):bodySource);if(signalFx)nativePixels.data.set(signalFx.process(nativePixels.data,contentTick/frameRate));signalHasFrame=true;
  if(stage.width===1280&&stage.height===720)stageContext.putImageData(nativePixels,0,0);else{compositeContext.putImageData(nativePixels,0,0);stageContext.globalCompositeOperation='copy';stageContext.imageSmoothingEnabled=true;stageContext.imageSmoothingQuality='high';stageContext.drawImage(compositeCanvas,0,0,stage.width,stage.height);}return;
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
 configureCameraTexture(element<HTMLSelectElement>('camera-texture').value as typeof cameraTexture);configureSignal(element<HTMLInputElement>('signal-artifacts').checked);naturalBlinkEnabled=element<HTMLInputElement>('natural-blink').checked;clipPlayer?.setBlinkEnabled(naturalBlinkEnabled);
 const config=previewConfiguration(settings());stage.width=config.width;stage.height=config.height;frameRate=config.fps;clipPlayer?.setOutputFps(frameRate);updatePreviewLabel();
 if(engine||clipPlayer)schedule();else drawOriginalPhoto();
}
async function mount(documentData:AvatarDocument,width:number,height:number,fps:number,initialSpeakingSince?:number|null):Promise<void>{
 dispose();if(!new URLSearchParams(location.search).has('output'))clipEpoch=now();currentDocument=documentData;frameRate=fps;stage.width=width;stage.height=height;stage.classList.toggle('preview-mirrored',!new URLSearchParams(location.search).has('output'));
 if(new URLSearchParams(location.search).has('output')){stage.style.width=width+'px';stage.style.height=height+'px';}
 if(documentData.kind==='clips'){
  const control=typeof window.belka.controllerState==='function'?await window.belka.controllerState():undefined;if(control){acceptControllerView(control);clipEpoch=control.motionEpoch;if(control.aim&&(!latestAim||control.aim.seq>=latestAim.seq))latestAim=control.aim;}
  nativeForeground=hasForegroundPatches(documentData.motionBundle);const native=nativeForeground||documentData.motionBundle.manifest.composition?.mode==='native-patches-v1';
  const urls:Record<string,string>={};for(const[id,atlas]of Object.entries(documentData.motionBundle.atlases))if(atlas)urls[id]=URL.createObjectURL(blob(atlas.png));
  if(hasReliableBodyLean(documentData.motionBundle)&&documentData.motionBundle.bodyLean){urls['body-background']=URL.createObjectURL(blob(documentData.motionBundle.bodyLean.background.png));}if(native){const neutral=documentData.motionBundle.neutral;if(!neutral||neutral.width!==1280||neutral.height!==720)throw new Error('完整原生中性畫面尚未備妥，請重新製作動態。');urls['native-neutral']=URL.createObjectURL(blob(neutral.png));}
  releaseUrls=()=>{for(const url of Object.values(urls))URL.revokeObjectURL(url);};
  clipImages=Object.fromEntries(await Promise.all(Object.entries(urls).map(async([id,url])=>[id,await image(url)])));
  if(native){nativeBackground=clipImages['body-background'];nativeNeutral=clipImages['native-neutral'];if(nativeNeutral?.naturalWidth!==1280||nativeNeutral.naturalHeight!==720)throw new Error('原生中性畫面尺寸不符，請重新製作動態。');nativePixels=new ImageData(1280,720);}configureCameraTexture(cameraTexture);configureSignal(signalArtifacts);configureBody(documentData);
  clipPlayer=createClipPlayer(documentData.motionBundle,{idleEpochSeconds:clipEpoch,seed:documentData.seed,outputFps:fps,blinkEnabled:naturalBlinkEnabled,eyesFollowHead:latestEyesFollowHead});if(latestAim)clipPlayer.applyAim(latestAim);const fresh=typeof window.belka.controllerState==='function'?await window.belka.controllerState():control;if(fresh)acceptControllerView(fresh);if(fresh?.aim&&(!latestAim||fresh.aim.seq>=latestAim.seq))latestAim=fresh.aim;if(latestAim)clipPlayer.applyAim(latestAim);const since=fresh?fresh.speakingSince:initialSpeakingSince;if(typeof since==='number'&&clipPlayer.hasSpeaking)clipPlayer.trigger('talk',since);else if(fresh?.lastAction&&fresh.lastAction.name!=='talk'&&fresh.lastAction.atSeconds>=clipEpoch)clipPlayer.trigger(fresh.lastAction.name,fresh.lastAction.atSeconds);paused=false;updatePreviewLabel();schedule();if(!new URLSearchParams(location.search).has('output'))void refreshComponentStorage();return;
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
function highlightAiAction(id:string,reveal=false):void{for(const name of ['copy-instructions','export-package','import-package'])element(name).classList.toggle('primary',name===id);if(reveal)requestAnimationFrame(()=>element(id).scrollIntoView({block:'nearest',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'}));}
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
 optionalRepairSaved=undefined;configureAiCard('photo-repair');element('body-layer-preview').hidden=true;activeSourceHash='';element('retry-preparation').textContent='再試一次';currentSource=canvas;currentDocument=null;hasSource=false;paused=false;pendingMotion=undefined;element('select-photo').classList.remove('primary');element('select-photo').textContent='換一張照片';
 element('photo-name').textContent=name;element('empty-state').hidden=true;element('preview-label').hidden=false;
 element('photo-repair-card').hidden=true;element('retry-preparation').hidden=true;element('repair-status').textContent='';element('asset-status').textContent='';aiInstructionsReady=false;element<HTMLTextAreaElement>('ai-instructions').value='';workflowStep('照片已顯示，正在自動整理。');
 element('quality-note').textContent='目前顯示原照片，尚未生成動態；準備完成後才能開始鏡頭輸出。';
 drawOriginalPhoto();
}
async function showPreparationFailure(error:unknown,sourceHash:string,token:number,requested=false):Promise<void>{
 if(token!==preparationToken)return;
 dispose();currentDocument=null;drawOriginalPhoto();const reason=message(error);
 if(error instanceof SourcePhotoNeedsPreparationError&&sourceHash){
  configureAiCard('photo-repair');element('photo-repair-card').hidden=false;highlightAiAction('copy-instructions');element('retry-preparation').hidden=true;
  element('preparation').textContent='照片已收到。接下來依下方 3 步，讓 AI 準備可用的人像與背景。';
  workflowStep('下一步：複製指令、儲存附件交給自己的 AI，再把生成圖片帶回這裡。',error.reason);
  element('repair-reason').textContent=error.reason==='framing'?'這張照片比較像近拍人像。程式會把拍攝距離、人物位置、表情與房間背景一起整理成一份 AI 指令；照下方 3 步取得一張完整圖片即可。':error.reason==='transparent-background'?'這是去背人像，程式會把補背景、人物姿態與表情一起整理成一份 AI 指令。你不需要另找背景或自行合成。':'這張照片先交給 AI 整理成人物素材；姿態、表情與需要的背景會一次處理。照下方 3 步操作即可。';
  element('copy-instructions').textContent='1. 複製 AI 指令';showWarnings(requested?[]:[reason]);if(requested){element('preparation').textContent='你選擇讓 AI 整理人物與背景。原照片會保留。';workflowStep('可選步驟：依下方 3 步交給自己的 AI，或按「使用原照繼續」。','optional');element('repair-reason').textContent='這張照片可以繼續使用；如果想調整人物或背景，也可以把程式整理好的指令與 PNG 交給自己的 AI。';element('retry-preparation').hidden=false;element('retry-preparation').textContent='使用原照繼續';}
  try{await window.belka.markPhotoNeedsRepair(true,sourceHash);if(token!==preparationToken)return;const instructions=await window.belka.getAssetInstructions();if(token!==preparationToken)return;element<HTMLTextAreaElement>('ai-instructions').value=instructions;aiInstructionsReady=Boolean(instructions.trim());}
  catch(issue){if(token===preparationToken){element('repair-status').textContent='指令尚未準備好，請按「重新準備」。';element('retry-preparation').hidden=false;showWarnings([reason,message(issue)]);}}
 }else{
  element('preparation').textContent='本機準備未完成，請按「重新準備」。';workflowStep('這是程式或元件的問題，不需要換照片。');element('retry-preparation').hidden=false;showWarnings([reason]);
 }
}
async function requestOptionalPhotoRepair():Promise<void>{
 if(!hasSource||!activeSourceHash||preparing||componentsInstalling||repairBusy||!['stopped','error'].includes(outputState))return;
 optionalRepairSaved={...(currentDocument?.kind==='clips'?{document:currentDocument}:{}),...(pendingMotion?{pending:pendingMotion}:{})};const token=++preparationToken;preparing=true;pendingMotion=undefined;setButtons();
 try{await showPreparationFailure(new SourcePhotoNeedsPreparationError('framing','由你選擇交給 AI 整理人物與背景。'),activeSourceHash,token,true);}finally{if(token===preparationToken){preparing=false;setButtons();}}
}
async function continueOriginalPhoto():Promise<void>{
 const bodySaved=bodyWorkflowSaved,saved=bodySaved?{document:bodySaved.document}:optionalRepairSaved;if(!saved||repairBusy||preparing||!activeSourceHash)return;repairBusy=true;setButtons();
 try{if(bodySaved){const original=avatarSourcePng(bodySaved.document)!;const cached=await window.belka.saveCanonical(original);activeSourceHash=cached.hash;currentSource=bodySaved.canvas;currentLayers=undefined;}await window.belka.markPhotoNeedsRepair(false,activeSourceHash);if(saved.document){await window.belka.setAvatar(saved.document);const config=previewConfiguration(settings());await mount(saved.document,config.width,config.height,config.fps);}pendingMotion='pending' in saved?saved.pending:undefined;optionalRepairSaved=undefined;bodyWorkflowSaved=undefined;configureAiCard('photo-repair');element('body-layer-preview').hidden=true;aiInstructionsReady=false;element('photo-repair-card').hidden=true;element('retry-preparation').hidden=true;element('retry-preparation').textContent='再試一次';element('preparation').textContent=saved.document?'已回到原本人像，確認預覽後即可開始。':'原照片可繼續使用，接著製作人物動態。';workflowStep(saved.document?'最後一步：確認預覽，按「開始輸出」。':'下一步：製作人物動態。');}catch(error){element('repair-status').textContent=message(error);}finally{repairBusy=false;setButtons();}
}
async function prepareRepairPackage():Promise<void>{
 if(preparing||repairBusy||!hasSource)return;
 repairBusy=true;setButtons();element('repair-status').textContent='請選擇修正包的儲存位置…';let file:string|null=null;
 try{
  file=await window.belka.exportWorkPackage();
  if(!file){element('repair-status').textContent='已取消儲存，原照片仍保留。';return;}
  await window.belka.copyInstructions();element<HTMLDetailsElement>('asset-help').open=true;
  const text='修正包已儲存：'+file+'，指令已複製。把 ZIP 上傳到自己的 AI，貼上指令；取得結果後按「匯入結果」。';
  element('repair-status').textContent=text;element('asset-status').textContent=text;
 }catch(error){element('repair-status').textContent=(file?'修正包已儲存，請再按下方「複製照片修正指令」。':'修正包準備失敗，請重試。')+' '+message(error);if(file)element<HTMLDetailsElement>('asset-help').open=true;}
 finally{repairBusy=false;setButtons();}
}
function speakingAvailable():boolean{return currentDocument?.kind==='clips'&&hasSpeaking(currentDocument.motionBundle);}
function updateSpeakingControls():void{const available=speakingAvailable(),active=Boolean(clipPlayer?.isSpeaking);element('talk-label').textContent=available?(active?'停止說話':'開始說話'):currentDocument?.kind==='clips'?'補上說話動態':'開始說話';element('talk-action').setAttribute('aria-pressed',String(active));element('talk-action').classList.toggle('is-active',active);element('speaking-status').textContent=available?(active?'說話嘴型播放中；再按 5 或按 4 回到中性閉嘴。':(currentDocument?.kind==='clips'&&!hasCurrentSpeaking(currentDocument.motionBundle)?'可按「更新說話嘴型」更新舊人物；原動作會保留。':'')+'按 5 開始說話，再按一次停止。沒有聲音同步。'):currentDocument?.kind==='clips'?'這份人物尚未有說話嘴型；按「補上說話動態」即可接著準備，原本動作會保留。':'人物準備好後，可按 5 開始／停止說話；嘴型採手動切換，沒有聲音同步。';}
async function addSpeakingToCurrent():Promise<void>{if(preparing||componentsInstalling||repairBusy||!['stopped','error'].includes(outputState))return;const saved=currentDocument,source=saved&&avatarSourcePng(saved);if(!saved||!source)return;const canvas=await canonicalCanvas(source);if(currentDocument!==saved||preparing||!['stopped','error'].includes(outputState))return;const analysis=prepareSource(canvas,saved.sourceLabel,[],undefined,saved.derivedFrom),ticket=preparationToken;await analysis;if(ticket!==preparationToken||pendingMotion?.input.sourceSha256!==saved.source.source_sha256)return;if(pendingMotion){if(componentsReady)await startMotionPreparation();else workflowStep('要補上說話動態，請確認下方運算方式與元件容量，再按製作。');}}
function performAction(name:Action):void{if(name==='talk'&&!speakingAvailable()){void addSpeakingToCurrent().catch(error=>{element('speaking-status').textContent=message(error);});return;}window.belka.action(name);}
function setButtons():void{
 const ready=Boolean(currentDocument&&hasCurrentNeutralAnalysis(currentDocument))&&!preparing&&!repairBusy;
 element<HTMLButtonElement>('manage-camera').disabled=!setupCanManage||preparing||componentsInstalling||componentsReleasing||!['stopped','error'].includes(outputState);
 element<HTMLButtonElement>('launch-setup').disabled=!setupCanInstall||preparing||componentsInstalling||componentsReleasing||!['stopped','error'].includes(outputState);
 for(const id of ['mac-open-settings'])element<HTMLButtonElement>(id).disabled=!macGuideState?.supportedOS||macGuideState.busy||preparing||componentsInstalling||componentsReleasing||!['stopped','error'].includes(outputState);
 element<HTMLButtonElement>('export-motion').disabled=preparing||currentDocument?.kind!=='clips';
 element<HTMLButtonElement>('import-motion').disabled=preparing||componentsInstalling||componentsReleasing||repairBusy||!['stopped','error'].includes(outputState);
 element<HTMLButtonElement>('select-photo').disabled=preparing||componentsInstalling||componentsReleasing||repairBusy||!['stopped','error'].includes(outputState);
 element('cancel-preparation').hidden=!preparing||preparationFinalizing;if(!preparing&&!componentsInstalling)endProgress();
 element('local-preparation').hidden=!pendingMotion;element('local-preparation').classList.toggle('is-working',progressArea==='motion'&&(preparing||componentsInstalling||componentsReleasing));
 element<HTMLSelectElement>('acceleration-mode').disabled=!accelerationInfo||accelerationChanging||preparing||componentsInstalling||componentsReleasing||!['stopped','error'].includes(outputState);
 element<HTMLButtonElement>('check-components').disabled=preparing||componentsInstalling||componentsReleasing||accelerationChanging;
 element<HTMLButtonElement>('change-acceleration').disabled=!accelerationInfo||accelerationChanging||preparing||componentsInstalling||componentsReleasing||!['stopped','error'].includes(outputState);
 element<HTMLButtonElement>('install-components').disabled=accelerationChanging||componentsReady||preparing||componentsInstalling||componentsReleasing||!componentPlan||!['stopped','error'].includes(outputState);element('cancel-components').hidden=!componentsInstalling;
 element<HTMLButtonElement>('prepare-motion').disabled=accelerationChanging||!pendingMotion||(!componentsReady&&!componentPlan)||preparing||componentsInstalling||componentsReleasing||repairBusy||!['stopped','error'].includes(outputState);
 element<HTMLButtonElement>('output').disabled=preparing||repairBusy||componentsInstalling||(!ready&&!['starting','sending'].includes(outputState))||outputState==='stopping'||macPlatform&&macGuideState?.busy===true;
 element<HTMLButtonElement>('pause-preview').disabled=!ready;
 element<HTMLButtonElement>('open-controller').disabled=preparing||componentsInstalling||componentsReleasing;const directionReady=currentDocument?.kind==='clips'&&hasLookControl(currentDocument.motionBundle);element('prepare-directions').hidden=!ready||directionReady;element('prepare-body').hidden=!ready||currentDocument?.kind==='clips'&&hasReliableBodyLean(currentDocument.motionBundle)&&!bodyFailureReported;element<HTMLButtonElement>('prepare-body').disabled=preparing||repairBusy||componentsInstalling||componentsReleasing||!['stopped','error'].includes(outputState);element('prepare-camera-gaze').hidden=!ready||currentDocument?.kind==='clips'&&hasCameraGaze(currentDocument.motionBundle);element<HTMLButtonElement>('prepare-camera-gaze').disabled=preparing||repairBusy||componentsInstalling||componentsReleasing||!['stopped','error'].includes(outputState);const speechReady=currentDocument?.kind==='clips'&&hasCurrentSpeaking(currentDocument.motionBundle);element('prepare-speaking').hidden=!ready||speechReady;element<HTMLButtonElement>('prepare-speaking').disabled=preparing||repairBusy||componentsInstalling||componentsReleasing||!['stopped','error'].includes(outputState);element<HTMLButtonElement>('prepare-directions').disabled=preparing||repairBusy||componentsInstalling||componentsReleasing||!['stopped','error'].includes(outputState);
 for(const button of document.querySelectorAll<HTMLButtonElement>('[data-action]'))button.disabled=!ready||componentsInstalling||['starting','stopping'].includes(outputState)||(button.dataset.action==='talk'&&!speakingAvailable()&&!['stopped','error'].includes(outputState));updateSpeakingControls();componentReleaseButtons();
 const optionalAi=element<HTMLButtonElement>('optional-ai-repair');optionalAi.hidden=!hasSource||!element('photo-repair-card').hidden;optionalAi.disabled=!hasSource||preparing||componentsInstalling||componentsReleasing||repairBusy||!activeSourceHash||!['stopped','error'].includes(outputState);
 for(const id of ['copy-instructions','export-package','import-package','prepare-repair'])element<HTMLButtonElement>(id).disabled=!hasSource||!aiInstructionsReady||preparing||componentsInstalling||componentsReleasing||repairBusy||!['stopped','error'].includes(outputState);
 element<HTMLButtonElement>('retry-preparation').disabled=!currentSource||preparing||componentsInstalling||componentsReleasing||repairBusy||!['stopped','error'].includes(outputState);
 for(const id of ['quality','camera-texture','natural-blink','signal-artifacts','buffer','fps-min','fps-max'])element<HTMLInputElement>(id).disabled=preparing||componentsInstalling||componentsReleasing||!['stopped','error'].includes(outputState);
}
function updateDiagnostics(extra:unknown):void{element('diagnostics').textContent=JSON.stringify(extra,null,2);}
function showWarnings(warnings:readonly string[]):void{const list=element('warnings');list.replaceChildren(...warnings.map(text=>{const item=document.createElement('li');item.textContent=text;return item;}));}
async function canonicalCanvas(bytes:Uint8Array):Promise<HTMLCanvasElement>{
 const bitmap=await createImageBitmap(blob(bytes,'application/octet-stream'));
 if(bitmap.width*bitmap.height>40000000){bitmap.close();throw new Error('照片太大，請換一張較小的照片。');}
 const scale=Math.min(1,1280/bitmap.width,960/bitmap.height),canvas=document.createElement('canvas');
 canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));context(canvas).drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();return canvas;
}
async function prepareSource(canvas:HTMLCanvasElement,name:string,extraWarnings:string[]=[],_closedEyes?:Uint8Array,derivedFrom?:SourceMetadata,layers?:CanonicalBodyLayers):Promise<boolean>{
 const token=++preparationToken;preparing=true;dispose();showOriginalPhoto(canvas,name);currentLayers=layers;setButtons();beginProgress('正在讀取照片、檢查人物與背景');
 element('preparation').textContent='照片已載入，正在本機檢查…';
 let analyzedSourceHash='';let prepared:Awaited<ReturnType<typeof preparePhoto>>|undefined;
 try{
  const canonical=await png(canvas),cached=await window.belka.saveCanonical(canonical);analyzedSourceHash=cached.hash;if(token!==preparationToken)return false;activeSourceHash=cached.hash;hasSource=true;
  if(hasTransparentBackground(canvas))throw new SourcePhotoNeedsPreparationError('transparent-background','來源為透明去背照片，需要同次準備完整人物與固定背景。');
  prepared=await preparePhoto(canvas,{faceModelUrl:'/models/face_landmarker.task',segmentationModelUrl:'/models/selfie_multiclass_256x256.tflite',wasmRoot:'/wasm',webcamFraming:true,onProgress:stage=>{if(token===preparationToken){element('preparation').textContent=stage;updateProgress(stage);}}});
  if(token!==preparationToken)return false;
  pendingMotion={input:{landmarks:prepared.landmarks.map(point=>({x:point.x,y:point.y,z:point.z})),sourceSha256:cached.hash,sourceId:'photo-'+cached.hash.slice(0,16),...(layers?{layers}:{})},name,assessment:prepared.expression,warnings:[...extraWarnings],...(derivedFrom?{derivedFrom}:{})};
  element('preparation').textContent='照片已整理好。接著按「製作人物動態」，完成後就能預覽。';
  workflowStep('下一步：製作人物動態。第一次會在本機使用現成 AI 模型，可能需要數十分鐘；完成後可重複使用。');
  return false;
 }catch(error){await showPreparationFailure(error,analyzedSourceHash,token);if(layers&&error instanceof SourcePhotoNeedsPreparationError&&token===preparationToken){configureAiCard('body-layer');await window.belka.markPhotoNeedsRepair(true,analyzedSourceHash,'body-layer');element<HTMLTextAreaElement>('ai-instructions').value=await window.belka.getAssetInstructions();aiInstructionsReady=true;element('repair-reason').textContent='兩張圖已讀取，但合成後的人像仍無法建立動態。請把這份指令和參考照片交回原本的 AI 調整人物姿態；透明人物不要包含椅子，房間需完整保留椅子。';}return false;}finally{prepared?.release();if(token===preparationToken){preparing=false;setButtons();}}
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
async function refreshComponents():Promise<void>{try{showAcceleration(await window.belka.accelerationStatus());showComponentSnapshot(await window.belka.componentStatus());}catch(error){componentsReady=false;element('component-status').textContent=message(error);setButtons();}}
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
 if(componentsInstalling||componentsReleasing||preparing||accelerationChanging)return false;element('motion-install-status').textContent='';if(!componentPlan){await refreshComponents();if(!componentPlan){element('component-status').textContent='尚未取得下載清單，請按「重新檢查」，確認大小後再安裝。';return false;}}const token=++componentInstallToken;componentsInstalling=true;componentWorkflowPending=true;workflowStep('正在安裝運算元件，進度在你操作的按鈕旁。',element('photo-workflow-step').dataset.preparationReason);setButtons();beginProgress('準備安裝運算元件',area);element('component-status').hidden=true;if(area==='components')element<HTMLDetailsElement>('component-setup').open=true;
 try{
  showComponentSnapshot(await window.belka.installComponents(accelerationInfo?.selection??'cpu'));
  if(token!==componentInstallToken){componentWorkflowPending=true;if(area==='motion')element('motion-install-status').textContent='已取消接續製作，安裝好的元件會保留。';element('component-status').textContent='元件已保留，已取消接續製作人物動態。';workflowStep('已取消。照片與已安裝元件保留，準備好時再按「製作人物動態」。',element('photo-workflow-step').dataset.preparationReason);return false;}
  element('component-status').textContent='安裝完成。之後會重用這份元件。';reflectReadyComponentWorkflow();return true;
 }catch(error){
  componentWorkflowPending=true;const cancelled=token!==componentInstallToken;const note=cancelled?'已取消這次設定，完成部分已保留；準備好時可重新檢查或繼續安裝。':message(error);element('component-status').textContent=note;if(area==='motion')element('motion-install-status').textContent=note;workflowStep(cancelled?'已取消設定，照片與完成部分保留。下一步可重新檢查或繼續安裝。':componentsReady?'元件已備妥，接續作業未完成；請依錯誤提示重試。':'元件安裝尚未完成，可以重試；照片仍保留。',element('photo-workflow-step').dataset.preparationReason);return false;
 }
 finally{componentsInstalling=false;element('component-status').hidden=false;setButtons();void refreshComponentStorage();}
}
function beginPreviewCommit():void{
 preparationFinalizing=true;setButtons();updateProgress('動態已生成，正在儲存人物並載入預覽');
 element('preparation').textContent='正在完成最後整理，請稍候；完成後會開放預覽與輸出。';
}
async function startMotionPreparation():Promise<void>{
 const pending=pendingMotion;if(!pending||preparing||componentsInstalling||componentsReleasing)return;
 if(!componentsReady){if(!await installLocalComponents('motion')||pendingMotion!==pending)return;}
 try{previewConfiguration(settings());}catch(error){element('quality-note').textContent=message(error);return;}
 element('motion-install-status').textContent='';const token=++preparationToken;preparing=true;setButtons();beginProgress('載入'+deviceLabel()+'與人像模型','motion');
 element('preparation').textContent='運算裝置：'+deviceLabel()+'。';workflowStep('進度與取消在下方「製作人物動態」按鈕旁，完成後會顯示預覽。');
 try{
  const bundle=await window.belka.prepareMotion(pending.input);if(token!==preparationToken)return;
  const documentData:ClipAvatarDocument={kind:'clips',motionBundle:bundle,source:bundle.manifest.source,sourceLabel:pending.name,seed:crypto.getRandomValues(new Uint32Array(1))[0]!,neutralAnalysis:{source_sha256:pending.input.sourceSha256,assessment:pending.assessment},...(pending.derivedFrom?{derivedFrom:pending.derivedFrom}:{}),warnings:[...pending.warnings,...bundle.warnings].slice(0,16)};
  beginPreviewCommit();await window.belka.setAvatar(documentData);if(token!==preparationToken)return;
  const selected=previewConfiguration(settings());await mount(documentData,selected.width,selected.height,selected.fps);if(token!==preparationToken)return;pendingMotion=undefined;bodyWorkflowSaved=undefined;aiGoal='photo-repair';element<HTMLDetailsElement>('body-layer-preview').open=false;
  element('preparation').textContent='準備好了。先看看預覽、試按動作，滿意後按「開始輸出」。';workflowStep('最後一步：確認預覽，按「開始輸出」。');
  element('quality-note').textContent='待機偶爾短眨眼與輕微調整姿勢，平常保持安靜；需要時再按說話、點頭或左右動作。確認預覽後再開始輸出。';element('pause-preview').textContent='暫停預覽';showWarnings(documentData.warnings);
  await applyShortcuts().catch(error=>{element('shortcut-status').textContent=message(error);});
 }catch(error){element('motion-install-status').textContent=message(error);await showPreparationFailure(error,pending.input.sourceSha256,token);}
 finally{if(token===preparationToken){preparationFinalizing=false;preparing=false;setButtons();}}
}
function reportBodyFailure(error:unknown):void{bodyGpu?.destroy();bodyGpu=undefined;if(bodyFailureReported)return;bodyFailureReported=true;const reason='身體控制暫不可用：'+message(error);element('body-status').textContent=reason;if(currentDocument?.kind==='clips'&&typeof window.belka.bodyRenderingStatus==='function')void window.belka.bodyRenderingStatus({sourceSha256:currentDocument.source.source_sha256,ready:false,reason}).catch(()=>{});}
function configureBody(doc:ClipAvatarDocument):void{
 if(!hasReliableBodyLean(doc.motionBundle)){if(!new URLSearchParams(location.search).has('output'))element('body-status').textContent='原有頭部與說話可繼續使用。身體微傾需要透明人物與固定房間，按「準備穩定身體」依 AI 引導取得素材。';return;}
 bodyGpu?.destroy();bodyGpu=undefined;bodyPixels=undefined;try{const bg=clipImages['body-background'];if(!bg||!nativeNeutral)throw new Error('人物與固定房間尚未讀取。');const canvas=document.createElement('canvas');canvas.width=1280;canvas.height=720;const c=context(canvas);c.drawImage(bg,0,0);const background=new Uint8Array(c.getImageData(0,0,1280,720).data);c.clearRect(0,0,1280,720);c.drawImage(nativeNeutral,0,0);const foreground=new Uint8Array(c.getImageData(0,0,1280,720).data);bodyGpu=new BodyLayerWebGL({width:1280,height:720,foreground,background},{onUnavailable:reason=>reportBodyFailure(new Error(reason))});if(!bodyGpu.available)throw new Error(bodyGpu.unavailableReason||'此電腦無法啟用身體合成。');bodyPixels=new Uint8ClampedArray(1280*720*4);element('body-status').textContent='人物與房間已分開；在小控制窗選「身體姿勢」可小幅前傾或左右傾。';if(typeof window.belka.bodyRenderingStatus==='function')void window.belka.bodyRenderingStatus({sourceSha256:doc.source.source_sha256,ready:true}).catch(()=>{});
 }catch(error){reportBodyFailure(error);}
}
function configureAiCard(goal:'photo-repair'|'body-layer'):void{
 aiGoal=goal;const body=goal==='body-layer';element('ai-card-heading').textContent=body?'讓 AI 準備人物與固定房間':'讓自己的 AI 協助準備照片';element('ai-step-help').textContent=body?'一次交給自己的 AI：指令＋參考照片。取回「真正透明的人物 PNG」和「沒有人的完整房間 PNG」，兩張一起匯入，也可以用 ZIP。檔名不限。':'把下方指令和附件交給你平常使用的 AI，取得結果後回到這裡匯入。程式會整理好需要的資料。';element('ai-import-help').textContent=body?'一起選兩張 PNG，或選包含兩張的 ZIP；程式會辨識、對齊並顯示預覽。':'程式檢查後會接著準備預覽。';
}
async function prepareBodyLean():Promise<void>{
 const saved=currentDocument;if(saved?.kind!=='clips'||preparing||componentsInstalling||repairBusy||!['stopped','error'].includes(outputState))return;
 if(hasReliableBodyLean(saved.motionBundle)){bodyFailureReported=false;configureBody(saved);setButtons();return;}
 if(!currentSource||!activeSourceHash)return;
 bodyWorkflowSaved??={document:saved,canvas:currentSource,hash:activeSourceHash};repairBusy=true;setButtons();configureAiCard('body-layer');element('photo-repair-card').hidden=false;aiInstructionsReady=false;element('repair-reason').textContent='原照片把人物、髮絲與椅子黏在一起，直接拉動會露出舊輪廓。這次請 AI 把「只有人物」與「完整房間（保留椅子）」分開；取回兩張圖後，程式會自動合成。新素材若改了原圖，需要重新製作一次動態，已裝好的模型會沿用。';element('retry-preparation').hidden=false;element('retry-preparation').textContent='取消，繼續用原人物';highlightAiAction('copy-instructions',true);
 try{await window.belka.markPhotoNeedsRepair(true,activeSourceHash,'body-layer');element<HTMLTextAreaElement>('ai-instructions').value=await window.belka.getAssetInstructions();aiInstructionsReady=true;workflowStep('下一步：依右側 3 步，取得透明人物與固定房間。原人物仍保留。','body-layer');}catch(error){element('repair-status').textContent=message(error);}finally{repairBusy=false;setButtons();}
}
async function prepareDirections():Promise<void>{if(currentDocument?.kind!=='clips'||!hasLookControl(currentDocument.motionBundle))await prepareMotionAddon('look-control');if(currentDocument?.kind==='clips'&&hasLookControl(currentDocument.motionBundle)&&!hasCameraGaze(currentDocument.motionBundle))await prepareMotionAddon('look-camera');}
async function prepareMotionAddon(addon:'look-control'|'look-camera'|'speaking'):Promise<void>{
 const speaking=addon==='speaking',camera=addon==='look-camera',label=speaking?'說話嘴型':camera?'視線切換':'方向控制',status=speaking?'speech-update-status':'direction-status';
 const saved=currentDocument,original=saved&&avatarSourcePng(saved);if(saved?.kind!=='clips'||!original||(speaking?hasCurrentSpeaking(saved.motionBundle):camera?hasCameraGaze(saved.motionBundle):hasLookControl(saved.motionBundle))||preparing||componentsInstalling||componentsReleasing)return;if(!['stopped','error'].includes(outputState)){element(status).textContent='請先停止鏡頭輸出，再更新'+label+'。';return;}
 if(!componentsReady&&!await installLocalComponents('components'))return;const token=++preparationToken;preparing=true;element(status).textContent='';setButtons();beginProgress('正在定位原照片，準備更新'+label,speaking?'speaking':'directions');let analysis:Awaited<ReturnType<typeof preparePhoto>>|undefined;
 try{const bitmap=await createImageBitmap(blob(original)),canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;context(canvas).drawImage(bitmap,0,0);bitmap.close();analysis=await preparePhoto(canvas,{faceModelUrl:'/models/face_landmarker.task',segmentationModelUrl:'/models/selfie_multiclass_256x256.tflite',wasmRoot:'/wasm',webcamFraming:true,onProgress:stage=>updateProgress(stage)});if(token!==preparationToken||currentDocument!==saved)return;const bundle=await (speaking?window.belka.prepareSpeaking:camera?window.belka.prepareCameraGaze:window.belka.prepareLookControl)({landmarks:analysis.landmarks.map(({x,y,z})=>({x,y,z})),sourceSha256:saved.source.source_sha256,sourceId:saved.source.source_id});if(token!==preparationToken||currentDocument!==saved)return;const updated:ClipAvatarDocument={...saved,motionBundle:bundle};beginPreviewCommit();await window.belka.setAvatar(updated);const selected=previewConfiguration(settings());await mount(updated,selected.width,selected.height,selected.fps);element(status).textContent=speaking?'說話嘴型已更新，現在可按 5 開始／停止。沒有聲音同步。':camera?'視線切換已準備好；未勾選眼睛跟著轉頭時，視線保持鏡頭。':'方向控制已補好，現在可開啟小控制窗。';workflowStep(label+'已更新，確認預覽後即可使用。');}
 catch(error){element(status).textContent=message(error);}
 finally{analysis?.release();if(token===preparationToken){preparationFinalizing=false;preparing=false;setButtons();endProgress();}}
}
async function useMotionBundle(bundle:MotionBundle,label:string):Promise<void>{
 bodyWorkflowSaved=undefined;currentLayers=undefined;const token=++preparationToken;preparing=true;dispose();currentDocument=null;pendingMotion=undefined;hasSource=false;currentSource=null;setButtons();beginProgress('正在讀取人物備份');
 try{const source=await canonicalCanvas(bundle.sourcePng);if(token!==preparationToken)return;showOriginalPhoto(source,label);activeSourceHash=bundle.manifest.source.source_sha256;hasSource=true;if(hasTransparentBackground(source))throw new SourcePhotoNeedsPreparationError('transparent-background','來源需要完整固定背景。');element('preparation').textContent='正在檢查動態包的來源照片…';
  const assessment=await inspectPhotoExpression(source,{faceModelUrl:'/models/face_landmarker.task',wasmRoot:'/wasm',webcamFraming:true});if(token!==preparationToken)return;
  if(!hasCurrentCameraMotion(bundle)){await prepareSource(source,label,['這份素材需要更新 720p 畫面、轉向與眨眼；沿用原照片與已安裝元件，請按「製作人物動態」。']);return;}
  const documentData:ClipAvatarDocument={kind:'clips',motionBundle:bundle,source:bundle.manifest.source,sourceLabel:label,seed:crypto.getRandomValues(new Uint32Array(1))[0]!,neutralAnalysis:{source_sha256:bundle.manifest.source.source_sha256,assessment},warnings:[...bundle.warnings]};
  beginPreviewCommit();await window.belka.setAvatar(documentData);if(token!==preparationToken)return;const selected=previewConfiguration(settings());await mount(documentData,selected.width,selected.height,selected.fps);if(token!==preparationToken)return;
  element('photo-name').textContent=label;element('empty-state').hidden=true;element('preview-label').hidden=false;element('preparation').textContent='人物備份已還原，請確認預覽後開始。';workflowStep('最後一步：確認預覽，按「開始輸出」。');element('quality-note').textContent='待機偶爾短眨眼與輕微調整姿勢，平常保持安靜；需要時再按說話、點頭或左右動作。確認預覽後再開始輸出。';showWarnings(documentData.warnings);await applyShortcuts().catch(error=>{element('shortcut-status').textContent=message(error);});
 }catch(error){await showPreparationFailure(error,bundle.manifest.source.source_sha256,token);}
 finally{if(token===preparationToken){preparationFinalizing=false;preparing=false;setButtons();}}
}
async function selectPhoto():Promise<void>{try{const selected=await window.belka.selectPhoto();if(selected){bodyWorkflowSaved=undefined;await prepareSource(await canonicalCanvas(selected.bytes),selected.name);}}catch(error){element('preparation').textContent=message(error);}}
function settings():OutputSettings{return {quality:element<HTMLSelectElement>('quality').value as Quality,cameraTexture:element<HTMLSelectElement>('camera-texture').value as typeof cameraTexture,blinkEnabled:element<HTMLInputElement>('natural-blink').checked,signalArtifacts:element<HTMLInputElement>('signal-artifacts').checked,bufferMs:Number(element<HTMLSelectElement>('buffer').value) as 0|100|200,fpsMin:Number(element<HTMLInputElement>('fps-min').value),fpsMax:Number(element<HTMLInputElement>('fps-max').value)};}
function onOutputStatus(status:OutputStatus):void{
 if(macPlatform){macCameraEvidence=nextMacCameraEvidence(macCameraEvidence,status);renderMacCameraEvidence();}
 outputState=status.state;element('output-status').textContent=status.message;element<HTMLButtonElement>('output').textContent=['starting','sending'].includes(status.state)?'停止輸出':status.state==='stopping'?'正在停止…':'開始輸出';
 const details=status.details as Record<string,unknown>|undefined;
 if(typeof details?.targetFps==='number'){const changed=frameRate!==details.targetFps;frameRate=details.targetFps;clipPlayer?.setOutputFps(frameRate);if((engine||clipPlayer)&&changed)schedule();updatePreviewLabel();}
 updateDiagnostics(status);
 if(status.state==='error')element<HTMLDetailsElement>('setup').open=true;setButtons();
}
async function applyShortcuts():Promise<void>{
 const enabled=element<HTMLInputElement>('global-enabled').checked,mapping={} as Record<Action,string>;
 for(const name of ACTIONS){const accelerator=normalizeShortcutAccelerator(shortcutMapping[name],shortcutPlatform);if(enabled&&!accelerator)throw new Error(labels[name]+'：請點選欄位，再按下要使用的組合鍵。');mapping[name]=accelerator??shortcutMapping[name];}
 const active=document.activeElement;
 if(enabled&&active instanceof HTMLInputElement&&active.id.startsWith('shortcut-')){await window.belka.configureShortcuts(null);element('shortcut-status').textContent='正在設定快捷鍵；離開欄位後恢復全域操作。';return;}
 const errors=await window.belka.configureShortcuts(enabled?mapping:null);
 element('shortcut-status').textContent=errors.length?errors.join('；'):enabled?'全域快捷鍵已啟用':'全域快捷鍵已停用';
 if(!errors.length)localStorage.setItem('shortcuts',JSON.stringify(shortcutMapping));
}
async function applyGenerated(inputs:GeneratedInputs):Promise<void>{
 if(repairBusy||preparing)throw new Error('請等待目前圖片檢查完成。');repairBusy=true;setButtons();const goal=aiGoal;
 try{
  if(goal==='body-layer'){
   if(!inputs.person||!inputs.background)throw new Error('請一起選透明人物 PNG 和完整空房間 PNG，或包含兩張圖的 ZIP。');
   element('asset-status').textContent='正在整理人物與房間，請稍候…';
   const pair=await canonicalBodyLayerPhoto(inputs.person,inputs.background,stage=>{element('asset-status').textContent=stage;});
   await prepareSource(pair.canvas,inputs.sourceLabel,[...inputs.warnings,...pair.warnings],undefined,inputs.originalSource,pair.layers);
   const previews=[['body-person-preview',pair.layers.foregroundPng],['body-background-preview',pair.layers.backgroundPng]] as const;
   for(const [id,bytes]of previews){const bitmap=await createImageBitmap(blob(bytes)),c=element<HTMLCanvasElement>(id);c.width=640;c.height=360;context(c).drawImage(bitmap,0,0,640,360);bitmap.close();}
   const details=element<HTMLDetailsElement>('body-layer-preview');details.hidden=false;details.open=true;element('retry-preparation').hidden=!bodyWorkflowSaved;element('retry-preparation').textContent='取消，繼續用原人物';element('asset-status').textContent='請確認左圖只有人物、右圖保留完整椅子；主預覽是合成結果。確認後按「製作人物動態」。';return;
  }
  let canvas:HTMLCanvasElement;
  if(inputs.portrait)canvas=await canonicalCanvas(inputs.portrait);
  else if(inputs.person&&inputs.background){canvas=await canonicalCanvas(inputs.background);const person=await createImageBitmap(blob(inputs.person));context(canvas).drawImage(person,0,0,canvas.width,canvas.height);person.close();}
  else if(currentSource)canvas=currentSource;
  else if(currentDocument&&avatarSourcePng(currentDocument))canvas=await canonicalCanvas(avatarSourcePng(currentDocument)!);
  else throw new Error('請先選擇要補素材的照片。');
  element('asset-status').textContent='檔案已讀取，正在檢查照片與準備動態。';await prepareSource(canvas,inputs.sourceLabel,inputs.warnings,inputs.closedEyes,(inputs.portrait||inputs.person)?inputs.originalSource:currentDocument?.derivedFrom);element('asset-status').textContent='請依照片旁顯示的下一步繼續。';
 }finally{repairBusy=false;setButtons();}
}
async function importPackage():Promise<void>{try{if(preparing||repairBusy||!['stopped','error'].includes(outputState))throw new Error('請先停止輸出並完成目前準備，再匯入結果。');const inputs=await window.belka.importWorkPackage();if(inputs)await applyGenerated(inputs);}catch(error){element('asset-status').textContent=message(error);}}
async function start():Promise<void>{
 await calibrateClock();
 if(typeof window.belka.onBodyLeanRequest==='function')window.belka.onBodyLeanRequest(()=>void prepareBodyLean());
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
 window.belka.onOutputStatus(onOutputStatus);
 window.belka.onComponentProgress(progress=>{if(componentsInstalling){
  const byteProgress=['bootstrap-download','download','install','verify','validating','bootstrap-extraction','checking-archive','extracting','publishing','ready'].includes(progress.phase)&&typeof progress.completedBytes==='number'&&typeof progress.totalBytes==='number';
  const fileProgress=typeof progress.completedFiles==='number'&&typeof progress.totalFiles==='number';
  const detail=byteProgress?humanBytes(progress.completedBytes!)+'／'+humanBytes(progress.totalBytes!):fileProgress?progress.completedFiles+'／'+progress.totalFiles+' 個檔案':'';
  updateProgress(installationStage(progress),byteProgress?progress.completedBytes:fileProgress?progress.completedFiles:undefined,byteProgress?progress.totalBytes:fileProgress?progress.totalFiles:undefined,detail,{phase:progress.phase,trackRate:(byteProgress||fileProgress)&&!/^沿用|已找到/.test(progress.message)});
  updateDiagnostics({operation:'component-installation',device:deviceLabel(),technicalProgress:progress});
 }});
 window.belka.onMotionProgress(progress=>{if(preparing){
  if(progress.stage==='light-device'&&typeof progress.message==='string')element('motion-device-note').textContent=progress.message.replace(/[\u0000-\u001f\u007f]/g,' ').slice(0,800);
  const completed=typeof progress.completed==='number'?progress.completed:undefined,total=typeof progress.total==='number'?progress.total:undefined;
  const count=completed!==undefined&&total!==undefined?completed+'／'+total+' 張畫面':'';
  const title=progress.stage==='foreground'?'正在合成人物與固定房間':progressArea==='speaking'?'更新說話嘴型':progress.clip==='look-control'?'補上上下與斜向姿勢':progress.stage==='light-device'?'確認實際運算裝置':progress.stage?.startsWith('speaking-')?(progress.stage==='speaking-initializing'?'載入說話嘴型模型（2/2）':progress.stage==='speaking-validating'?'檢查說話嘴型與中性銜接（2/2）':'製作說話嘴型（2/2）'):progress.stage==='initializing'?'載入運算元件與人像模型':progress.stage==='source-cache'?'整理照片特徵':progress.stage==='validating'?'檢查並儲存人物動態':'製作人物動態';updateProgress(title,completed,total,count,{phase:progress.stage??'rendering',seconds:progress.estimatedRemainingSeconds,trackRate:(progress.stage==='rendering'||progress.stage?.startsWith('speaking-')===true)&&progress.estimatedRemainingSeconds===undefined&&completed!==undefined&&total!==undefined&&Number.isFinite(completed)&&Number.isFinite(total)&&completed>=0&&total>0&&completed<=total});
 }});
 const env=await window.belka.environment();const buildHash=/^[a-f0-9]{12}$/.test(env.buildHash)?env.buildHash:'建置資訊未備妥';document.title=formatBuildTitle({version:env.appVersion,buildHash});element('build-version').textContent=env.appVersion+' · '+buildHash;workflowStep('第一步：按「選擇照片」，正面、側面或去背照都可以先選。');shortcutPlatform=env.platform;macPlatform=env.platform==='darwin';if(macPlatform){element('mac-setup-guide').hidden=false;element('mac-camera-details').hidden=false;element('native-setup-guide').hidden=true;element('manage-camera').hidden=true;element('camera-removal-note').textContent='Mac 系統鏡頭由官方 OBS 提供。刪除 Belka 不會移除 OBS 的鏡頭延伸功能；需要移除時請依 OBS 官方方式處理。Belka 的照片與模型仍依上方資料位置保存。';element('webex-note').textContent=cameraSelectionGuidance('obs-cmioextension');renderMacCameraEvidence();}element('platform').textContent=(env.platform==='win32'?'Windows':env.platform==='darwin'?'macOS':env.platform)+' · '+env.arch;
 void refreshComponents();
 updateDiagnostics(env);if(!env.modelsReady)element('preparation').textContent='本機照片分析元件尚未備妥，請使用完整安裝包。';
 let saved:unknown=null;try{saved=JSON.parse(localStorage.getItem('shortcuts')??'null');}catch{localStorage.removeItem('shortcuts');}
 const stored=restoreShortcutMapping(saved);shortcutMapping={...stored};
 element('shortcut-help').textContent=env.platform==='darwin'?'⌘ 是 Command 鍵，⌥ 是 Option 鍵。點選下方欄位，再直接按下想用的組合鍵；按 Esc 取消。':'Ctrl 是鍵盤上的 Ctrl 鍵。點選下方欄位，再直接按下想用的組合鍵；按 Esc 取消。';
 for(const name of ACTIONS){
  const label=document.createElement('label');label.textContent=labels[name];const input=document.createElement('input');input.id='shortcut-'+name;input.value=shortcutLabel(stored[name],env.platform);input.readOnly=true;input.setAttribute('aria-label',labels[name]+'全域快捷鍵，點選後按組合鍵設定');input.setAttribute('aria-describedby','shortcut-help');
  let before=stored[name];input.addEventListener('focus',()=>{before=shortcutMapping[name];element('shortcut-status').textContent='請直接按下新的組合鍵，按 Esc 取消；按 Tab 移到下一欄。';void window.belka.configureShortcuts(null).catch(error=>{element('shortcut-status').textContent=message(error);});});
  input.addEventListener('keydown',event=>{if(event.key==='Tab')return;event.preventDefault();event.stopPropagation();if(event.key==='Escape'){shortcutMapping[name]=before;input.value=shortcutLabel(before,shortcutPlatform);input.blur();return;}const accelerator=acceleratorFromKeyboardEvent(event,shortcutPlatform);if(accelerator){shortcutMapping[name]=accelerator;input.value=shortcutLabel(accelerator,shortcutPlatform);element('shortcut-status').textContent='已選擇 '+input.value+'；離開欄位時套用。';}});
  input.addEventListener('blur',()=>void applyShortcuts().catch(error=>{element('shortcut-status').textContent=message(error);}));label.append(input);element('shortcut-settings').append(label);
 }
 window.addEventListener('blur',()=>{const active=document.activeElement;if(active instanceof HTMLInputElement&&active.id.startsWith('shortcut-'))active.blur();});
 element('check-components').addEventListener('click',()=>void refreshComponents());
 element('acceleration-mode').addEventListener('change',()=>{const mode=element<HTMLSelectElement>('acceleration-mode').value;if(accelerationChanging||(mode!=='cpu'&&mode!=='cuda'&&mode!=='light'))return;accelerationChanging=true;setButtons();element('acceleration-status').textContent='正在切換運算方式…';void window.belka.setAcceleration(mode).then(info=>{showAcceleration(info);return window.belka.componentStatus();}).then(showComponentSnapshot).catch(error=>{element('acceleration-status').textContent=message(error);if(accelerationInfo)element<HTMLSelectElement>('acceleration-mode').value=accelerationInfo.selection;}).finally(()=>{accelerationChanging=false;setButtons();});});
 element('install-components').addEventListener('click',()=>void installLocalComponents());
 element('cancel-components').addEventListener('click',()=>{componentInstallToken++;updateProgress('正在取消安裝，已完成的下載會保留');element<HTMLButtonElement>('cancel-components').disabled=true;void window.belka.cancelComponents().catch(error=>{element('component-status').textContent=message(error);}).finally(()=>{element<HTMLButtonElement>('cancel-components').disabled=false;});});
 element('prepare-motion').addEventListener('click',()=>void startMotionPreparation());
 element('change-acceleration').addEventListener('click',()=>{element<HTMLDetailsElement>('component-setup').open=true;element('acceleration-mode').scrollIntoView({block:'center',behavior:'instant'});element('acceleration-mode').focus();});
 element('optional-ai-repair').addEventListener('click',()=>void requestOptionalPhotoRepair());
 element('prepare-repair').addEventListener('click',()=>void prepareRepairPackage());
 element('retry-preparation').addEventListener('click',()=>{if(optionalRepairSaved||bodyWorkflowSaved){void continueOriginalPhoto();return;}if(currentSource&&!preparing&&!repairBusy)void prepareSource(currentSource,element('photo-name').textContent??'照片',[],undefined,undefined,currentLayers);});
 element('select-photo').addEventListener('click',()=>void selectPhoto());
 element('export-motion').addEventListener('click',()=>void window.belka.exportMotionPackage().then(file=>{if(file)element('preparation').textContent='動態包已儲存：'+file;}).catch(error=>{element('preparation').textContent=message(error);}));
 element('import-motion').addEventListener('click',()=>void window.belka.importMotionPackage().then(bundle=>bundle?useMotionBundle(bundle,'已準備的動態包'):undefined).catch(error=>{element('preparation').textContent=message(error);}));
 element('cancel-preparation').addEventListener('click',()=>{if(preparationFinalizing)return;preparationToken++;updateProgress('正在取消準備，原照片會保留');element('preparation').textContent='正在取消準備…';void window.belka.cancelMotion().finally(()=>{preparing=false;element('preparation').textContent='準備已取消，可以重新選擇照片。';setButtons();});});
 element('output').addEventListener('click',()=>{if(['starting','sending'].includes(outputState)){void window.belka.stopOutput().catch(error=>onOutputStatus({state:'error',message:message(error)}));}else{onOutputStatus({state:'starting',message:'正在啟動鏡頭…'});void window.belka.startOutput(settings()).catch(error=>{if(outputState!=='stopped')onOutputStatus({state:'error',message:message(error)});});}});
 element('pause-preview').addEventListener('click',()=>{paused=!paused;element('pause-preview').textContent=paused?'繼續預覽':'暫停預覽';if(!paused)lastTick=now();});
 element('open-controller').addEventListener('click',()=>void window.belka.openController().catch(error=>{element('direction-status').textContent=message(error);}));element('prepare-directions').addEventListener('click',()=>void prepareDirections());element('prepare-body').addEventListener('click',()=>void prepareBodyLean());element('prepare-camera-gaze').addEventListener('click',()=>void prepareDirections());element('prepare-speaking').addEventListener('click',()=>void prepareMotionAddon('speaking'));
 document.querySelectorAll<HTMLButtonElement>('[data-action]').forEach(button=>button.addEventListener('click',()=>performAction(button.dataset.action as Action)));
 document.addEventListener('keydown',event=>{if(event.repeat||event.ctrlKey||event.metaKey||event.altKey||!currentDocument||preparing||['starting','stopping'].includes(outputState)||event.target instanceof HTMLInputElement||event.target instanceof HTMLTextAreaElement||event.target instanceof HTMLSelectElement)return;const index=Number(event.key)-1;if(index>=0&&index<ACTIONS.length){event.preventDefault();performAction(ACTIONS[index]!);}});
 element('save-shortcuts').addEventListener('click',()=>void applyShortcuts().catch(error=>{element('shortcut-status').textContent=message(error);}));
 element('global-enabled').addEventListener('change',()=>void applyShortcuts().catch(error=>{element('shortcut-status').textContent=message(error);}));
 element('signal-artifacts').addEventListener('change',()=>refreshPreview());
 element('natural-blink').addEventListener('change',()=>refreshPreview());
 element('camera-texture').addEventListener('change',()=>refreshPreview());
 element('quality').addEventListener('change',()=>{const preset=PRESETS[element<HTMLSelectElement>('quality').value as Quality];element<HTMLInputElement>('fps-min').value=String(preset.min);element<HTMLInputElement>('fps-max').value=String(preset.max);refreshPreview();});
 for(const id of ['fps-min','fps-max'])element(id).addEventListener('change',()=>{try{refreshPreview();}catch(error){element('quality-note').textContent=message(error);}});

 function showSetup(snapshot:Awaited<ReturnType<typeof window.belka.setupStatus>>):void{
   element('setup-status').textContent=snapshot.message;
   setupCanInstall=snapshot.canInstall;setupCanManage=snapshot.canManage===true;setButtons();
   const guide=snapshot.details?.macOBS;if(snapshot.backend==='obs-cmioextension'&&isMacOBSGuideState(guide)){macGuideState=guide;macPlatform=true;element('mac-setup-guide').hidden=false;element('native-setup-guide').hidden=true;element('mac-approval-location').textContent=macCameraApprovalLocation(guide.osVersion);element<HTMLButtonElement>('launch-setup').textContent=macOBSPrimaryLabel(guide);element('mac-host-caution').hidden=!guide.supportedHost||guide.cameraRegistration==='approval-required';const downloading=guide.busy&&['downloading','verifying'].includes(guide.installerState);element('mac-obs-download').hidden=!downloading;element('mac-cancel-setup').hidden=!downloading;const meter=element<HTMLProgressElement>('mac-obs-meter');if(guide.installerState==='downloading'&&guide.totalBytes>0){meter.max=guide.totalBytes;meter.value=Math.min(guide.receivedBytes,guide.totalBytes);}else meter.removeAttribute('value');element('mac-obs-download-detail').textContent=guide.installerState==='verifying'?'下載完成，正在核對官方簽章；尚未安裝。':Math.ceil(guide.receivedBytes/1e6)+' MB／'+Math.ceil(guide.totalBytes/1e6)+' MB';if(!macGuideShown&&snapshot.state!=='ready'){element<HTMLDetailsElement>('setup').open=true;macGuideShown=true;}renderMacCameraEvidence();}else element<HTMLButtonElement>('launch-setup').textContent=snapshot.backend==='native-cmio'?'啟用鏡頭元件':'安裝鏡頭元件';
   setButtons();
   element('webex-note').textContent=cameraSelectionGuidance(snapshot.backend);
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
 element('copy-instructions').addEventListener('click',()=>void window.belka.copyInstructions().then(()=>{highlightAiAction('export-package',true);element('asset-status').textContent='第 1 步完成：指令已複製。接著按「儲存 AI 附件」，將照片附件上傳自己的 AI，貼上指令。';}).catch(error=>{element('asset-status').textContent=message(error);}));
 element('export-package').addEventListener('click',()=>void window.belka.exportWorkPackage().then(name=>{if(name){highlightAiAction('import-package',true);element('asset-status').textContent='第 2 步完成，參考照片已儲存：'+name+'。將這張照片附給自己的 AI，完成後按「匯入 AI 結果」。';}}).catch(error=>{element('asset-status').textContent=message(error);}));
 element('import-package').addEventListener('click',()=>void importPackage());
 const drop=element('drop-zone');drop.addEventListener('click',()=>void importPackage());drop.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();void importPackage();}});
 drop.addEventListener('dragover',event=>{event.preventDefault();drop.classList.add('dragging');});drop.addEventListener('dragleave',()=>drop.classList.remove('dragging'));
 drop.addEventListener('drop',event=>{event.preventDefault();drop.classList.remove('dragging');void(async()=>{try{if(preparing||repairBusy||!['stopped','error'].includes(outputState))throw new Error('請先停止輸出並完成目前準備，再匯入結果。');const files=Array.from(event.dataTransfer?.files??[]);if(files.length>20||files.some(f=>f.size>32*1024*1024)||files.reduce((sum,f)=>sum+f.size,0)>96*1024*1024)throw new Error('結果包太大，請交給 AI 依工作包尺寸重新輸出。');const inputs=await window.belka.importAssetFiles(await Promise.all(files.map(async file=>({name:file.name,bytes:new Uint8Array(await file.arrayBuffer())}))));await applyGenerated(inputs);}catch(error){element('asset-status').textContent=message(error);}})();});
 const cached=await window.belka.restoreAvatar();
 if(cached){const source=avatarSourcePng(cached);if(source){
  if(cached.kind==='clips')await useMotionBundle(cached.motionBundle,cached.sourceLabel);
  else await prepareSource(await canonicalCanvas(source),cached.sourceLabel,['舊素材保留，正在改用新的動態準備流程。'],undefined,cached.derivedFrom);
 }}
 setButtons();
}
window.addEventListener('beforeunload',()=>{dispose();endProgress();});
void start().catch(error=>{if(new URLSearchParams(location.search).has('output'))window.belka.outputError(message(error));else element('preparation').textContent=message(error);});
