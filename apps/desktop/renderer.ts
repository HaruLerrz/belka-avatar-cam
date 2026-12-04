import {createClipPlayer,type ClipPlayer} from '../../packages/avatar-core/src/clip-player.js';
import type {MotionBundle} from '../../packages/avatar-core/src/motion-bundle.js';
import {createMeshAvatar,type MeshAvatar} from 'mesh-avatar';
import {cameraSelectionGuidance} from './camera-guidance.js';
import {shortcutLabel,normalizeShortcutAccelerator,acceleratorFromKeyboardEvent} from './shortcut-labels.js';
import {preparePhoto,inspectPhotoExpression,PhotoExpressionRepairError} from '../../packages/avatar-core/src/photo-preparation.js';
import {alignGeneratedClosedEyes,GeneratedAlignmentError} from '../../packages/avatar-core/src/generated-alignment.js';
import {MotionController} from '../../packages/avatar-core/src/motion-controller.js';
import {ACTIONS,PRESETS,DEFAULT_OUTPUT_SETTINGS,previewConfiguration,restoreShortcutMapping,hasCurrentNeutralAnalysis,avatarSourcePng,type ClipAvatarDocument,type Action,type AvatarDocument,type GeneratedInputs,type OutputSettings,type OutputStatus,type Quality,type SourceMetadata} from './shared.js';
const element=<T extends HTMLElement=HTMLElement>(id:string):T=>{const found=document.getElementById(id);if(!found)throw new Error('Missing '+id);return found as T;};
const context=(canvas:HTMLCanvasElement):CanvasRenderingContext2D=>{const c=canvas.getContext('2d');if(!c)throw new Error('無法建立畫面，請重新啟動程式。');return c;};
const blob=(bytes:Uint8Array,type='image/png'):Blob=>new Blob([new Uint8Array(bytes)],{type});
const png=async(canvas:HTMLCanvasElement):Promise<Uint8Array>=>new Uint8Array(await(await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('無法整理圖片。')),'image/png'))).arrayBuffer());
const image=async(url:string):Promise<HTMLImageElement>=>new Promise((resolve,reject)=>{const value=new Image();value.onload=()=>resolve(value);value.onerror=()=>reject(new Error('圖片讀取失敗，請重新準備素材。'));value.src=url;});
const message=(error:unknown):string=>{const value=error instanceof Error?error.message:String(error);return value.includes('Error: ')?value.slice(value.lastIndexOf('Error: ')+7):value;};
let clipEpoch=0;
let offset=0;const now=():number=>performance.now()/1000+offset;
async function calibrateClock():Promise<void>{let best=Infinity;for(let i=0;i<3;i++){const before=performance.now(),remote=await window.belka.clock(),after=performance.now();if(after-before<best){best=after-before;offset=remote-(before+after)/2000;}}}
let currentDocument:AvatarDocument|null=null,currentSource:HTMLCanvasElement|null=null;
let setupCanInstall=false,repairBusy=false,shortcutPlatform='win32';
let shortcutMapping=restoreShortcutMapping(null);
let preparing=false,hasSource=false,preparationToken=0,outputState:OutputStatus['state']='stopped',paused=false,frameRate:number=PRESETS[DEFAULT_OUTPUT_SETTINGS.quality].fps;
let clipPlayer:ClipPlayer|undefined,clipImages:Record<string,HTMLImageElement>={};
let engine:MeshAvatar|undefined,timer:ReturnType<typeof setInterval>|undefined,motion:MotionController|undefined,releaseUrls:(()=>void)|undefined;
const stage=element<HTMLCanvasElement>('preview'),stageContext=context(stage);
const runtimeCanvas=document.createElement('canvas');runtimeCanvas.className='runtime-canvas';runtimeCanvas.setAttribute('aria-hidden','true');document.body.append(runtimeCanvas);
const cutout=document.createElement('canvas'),cut=context(cutout);
let lastTick=now(),sourceImage:HTMLImageElement|undefined,maskImage:HTMLImageElement|undefined,closedPatch:HTMLCanvasElement|undefined;
const labels:Record<Action,string>={nod:'點頭','look-left':'看左邊','look-right':'看右邊',neutral:'回到待機'};
function dispose():void{if(timer)clearInterval(timer);timer=undefined;engine?.destroy();engine=undefined;motion=undefined;clipPlayer=undefined;clipImages={};releaseUrls?.();releaseUrls=undefined;sourceImage=undefined;maskImage=undefined;closedPatch=undefined;}
function draw():void{
 if(paused)return;
 if(clipPlayer){const frame=clipPlayer.sample(now()),atlas=clipImages[frame.clipId];if(!atlas)return;const r=frame.sourceRect;stageContext.globalCompositeOperation='source-over';stageContext.drawImage(atlas,r.x,r.y,r.width,r.height,0,0,stage.width,stage.height);return;}
 if(!engine||!motion||!sourceImage||!maskImage||paused||currentDocument?.kind==='clips')return;
 const t=now(),parameters=motion.sample(t,currentDocument?.blinkEnabled??true);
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
function updatePreviewLabel():void{if(!engine&&!clipPlayer){element('preview-label').textContent='原照片 · 尚未生成動態';return;}element('preview-label').textContent='預覽 · '+stage.width+' × '+stage.height+' · '+frameRate+' FPS'+(frameRate<=8?' · 低更新率':'');}
function schedule():void{if(timer)clearInterval(timer);lastTick=now();draw();timer=setInterval(draw,1000/frameRate);}
function refreshPreview():void{
 const config=previewConfiguration(settings());stage.width=config.width;stage.height=config.height;frameRate=config.fps;updatePreviewLabel();
 if(engine||clipPlayer)schedule();else drawOriginalPhoto();
}
async function mount(documentData:AvatarDocument,width:number,height:number,fps:number):Promise<void>{
 dispose();currentDocument=documentData;frameRate=fps;stage.width=width;stage.height=height;
 if(new URLSearchParams(location.search).has('output')){stage.style.width=width+'px';stage.style.height=height+'px';}
 if(documentData.kind==='clips'){
  const urls:Record<string,string>={};for(const[id,atlas]of Object.entries(documentData.motionBundle.atlases))urls[id]=URL.createObjectURL(blob(atlas.png));
  releaseUrls=()=>{for(const url of Object.values(urls))URL.revokeObjectURL(url);};
  clipImages=Object.fromEntries(await Promise.all(Object.entries(urls).map(async([id,url])=>[id,await image(url)])));
  clipPlayer=createClipPlayer(documentData.motionBundle,{idleEpochSeconds:clipEpoch});paused=false;updatePreviewLabel();schedule();return;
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
function drawOriginalPhoto():void{
 if(!currentSource)return;
 const scale=Math.min(stage.width/currentSource.width,stage.height/currentSource.height),width=currentSource.width*scale,height=currentSource.height*scale;
 stageContext.globalCompositeOperation='source-over';stageContext.globalAlpha=1;stageContext.fillStyle='#101111';stageContext.fillRect(0,0,stage.width,stage.height);
 stageContext.drawImage(currentSource,(stage.width-width)/2,(stage.height-height)/2,width,height);updatePreviewLabel();
}
function showOriginalPhoto(canvas:HTMLCanvasElement,name:string):void{
 currentSource=canvas;currentDocument=null;hasSource=false;paused=false;
 element('photo-name').textContent=name;element('empty-state').hidden=true;element('preview-label').hidden=false;
 element('photo-repair-card').hidden=true;element('retry-preparation').hidden=true;element('repair-status').textContent='';
 element('quality-note').textContent='目前顯示原照片，尚未生成動態；準備完成後才能開始鏡頭輸出。';
 drawOriginalPhoto();
}
async function showPreparationFailure(error:unknown,sourceHash:string,token:number):Promise<void>{
 if(token!==preparationToken)return;
 dispose();currentDocument=null;drawOriginalPhoto();
 const reason=message(error);element('preparation').textContent=error instanceof PhotoExpressionRepairError?'照片已載入，本機檢查判定可能帶有笑容或張嘴，請先修正表情。':reason;
 const repair=error instanceof PhotoExpressionRepairError||/眼睛太小|眼睛區域|眼區形狀|五官定位|五官座標|臉部佔比|頭部傾斜|清楚的人臉|多張人臉|人物與背景分離不可靠/.test(reason);
 if(repair&&sourceHash){
  element('photo-repair-card').hidden=false;
  element('repair-reason').textContent=error instanceof PhotoExpressionRepairError?'本機模型判定這張照片可能帶笑或張嘴。課堂設定需要閉嘴、無笑容；模型可能判錯。原照片已保留，你可以換照片，或讓自己的 AI 依整理好的指令修正。':'這張照片尚無法可靠準備人物動態。原照片已保留，你可以換一張正面、眼口清楚的頭肩照，或使用修正包。';
  element('copy-instructions').textContent='複製照片修正指令';
  showWarnings([reason]);
  try{await window.belka.markPhotoNeedsRepair(true,sourceHash);}catch(issue){if(token===preparationToken){element('preparation').textContent='照片已載入，但修正包尚未備妥，請按「重新準備」。';element('photo-repair-card').hidden=true;element('retry-preparation').hidden=false;showWarnings([reason,message(issue)]);}}
 }else{element('retry-preparation').hidden=false;showWarnings([reason]);}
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
function setButtons():void{
 const ready=Boolean(currentDocument&&hasCurrentNeutralAnalysis(currentDocument))&&!preparing;
 element<HTMLButtonElement>('launch-setup').disabled=!setupCanInstall||!['stopped','error'].includes(outputState);
 element<HTMLButtonElement>('export-motion').disabled=preparing||currentDocument?.kind!=='clips';
 element<HTMLButtonElement>('import-motion').disabled=preparing||repairBusy||!['stopped','error'].includes(outputState);
 element<HTMLButtonElement>('select-photo').disabled=preparing||repairBusy||!['stopped','error'].includes(outputState);
 element('cancel-preparation').hidden=!preparing;
 element<HTMLButtonElement>('output').disabled=preparing||(!ready&&!['starting','sending'].includes(outputState))||outputState==='stopping';
 element<HTMLButtonElement>('pause-preview').disabled=!ready;
 for(const button of document.querySelectorAll<HTMLButtonElement>('[data-action]'))button.disabled=!ready||['starting','stopping'].includes(outputState);
 for(const id of ['copy-instructions','export-package','import-package','prepare-repair'])element<HTMLButtonElement>(id).disabled=!hasSource||preparing||repairBusy||!['stopped','error'].includes(outputState);
 element<HTMLButtonElement>('retry-preparation').disabled=!currentSource||preparing||repairBusy||!['stopped','error'].includes(outputState);
 for(const id of ['quality','buffer','fps-min','fps-max'])element<HTMLInputElement>(id).disabled=!['stopped','error'].includes(outputState);
}
function updateDiagnostics(extra:unknown):void{element('diagnostics').textContent=JSON.stringify(extra,null,2);}
function showWarnings(warnings:readonly string[]):void{const list=element('warnings');list.replaceChildren(...warnings.map(text=>{const item=document.createElement('li');item.textContent=text;return item;}));}
async function canonicalCanvas(bytes:Uint8Array):Promise<HTMLCanvasElement>{
 const bitmap=await createImageBitmap(blob(bytes,'application/octet-stream'));
 if(bitmap.width*bitmap.height>40000000){bitmap.close();throw new Error('照片太大，請換一張較小的照片。');}
 const scale=Math.min(1,1280/bitmap.width,960/bitmap.height),canvas=document.createElement('canvas');
 canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));context(canvas).drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();return canvas;
}
async function prepareSource(canvas:HTMLCanvasElement,name:string,extraWarnings:string[]=[],_closedEyes?:Uint8Array,derivedFrom?:SourceMetadata):Promise<boolean>{
 const token=++preparationToken;preparing=true;dispose();showOriginalPhoto(canvas,name);setButtons();
 element('preparation').textContent='照片已載入，正在本機檢查…';
 let analyzedSourceHash='';let prepared:Awaited<ReturnType<typeof preparePhoto>>|undefined;
 try{
  const canonical=await png(canvas),cached=await window.belka.saveCanonical(canonical);analyzedSourceHash=cached.hash;if(token!==preparationToken)return false;hasSource=true;
  prepared=await preparePhoto(canvas,{faceModelUrl:'/models/face_landmarker.task',segmentationModelUrl:'/models/selfie_multiclass_256x256.tflite',wasmRoot:'/wasm',onProgress:stage=>{if(token===preparationToken)element('preparation').textContent=stage;}});
  if(token!==preparationToken)return false;
  element('preparation').textContent='正在準備人物動態，首次處理會花一些時間，可隨時取消…';
  const bundle=await window.belka.prepareMotion({landmarks:prepared.landmarks.map(point=>({x:point.x,y:point.y,z:point.z})),sourceSha256:cached.hash,sourceId:'photo-'+cached.hash.slice(0,16)});
  if(token!==preparationToken)return false;
  const documentData:ClipAvatarDocument={kind:'clips',motionBundle:bundle,source:bundle.manifest.source,sourceLabel:name,seed:crypto.getRandomValues(new Uint32Array(1))[0]!,
   neutralAnalysis:{source_sha256:cached.hash,assessment:prepared.expression},...(derivedFrom?{derivedFrom}:{}),warnings:[...extraWarnings,...bundle.warnings].slice(0,16)};
  await window.belka.setAvatar(documentData);if(token!==preparationToken)return false;
  const selected=previewConfiguration(settings());await mount(documentData,selected.width,selected.height,selected.fps);
  element('preparation').textContent='動態素材已準備，請確認閉嘴、人物相似度及動作後再開始。';
  element('copy-instructions').textContent='複製照片修正指令';element('quality-note').textContent='先試點頭、左右視線及回到待機，確認人物表情與動作後再開始。';
  showWarnings(documentData.warnings);element<HTMLButtonElement>('pause-preview').textContent='暫停預覽';await applyShortcuts().catch(error=>{element('shortcut-status').textContent=message(error);});
  return true;
 }catch(error){await showPreparationFailure(error,analyzedSourceHash,token);return false;}finally{prepared?.release();if(token===preparationToken){preparing=false;setButtons();}}
}
async function useMotionBundle(bundle:MotionBundle,label:string):Promise<void>{
 const token=++preparationToken;preparing=true;dispose();currentDocument=null;hasSource=false;currentSource=null;setButtons();
 try{const source=await canonicalCanvas(bundle.sourcePng);if(token!==preparationToken)return;showOriginalPhoto(source,label);hasSource=true;element('preparation').textContent='正在檢查動態包的來源照片…';
  const assessment=await inspectPhotoExpression(source,{faceModelUrl:'/models/face_landmarker.task',wasmRoot:'/wasm'});if(token!==preparationToken)return;
  const documentData:ClipAvatarDocument={kind:'clips',motionBundle:bundle,source:bundle.manifest.source,sourceLabel:label,seed:crypto.getRandomValues(new Uint32Array(1))[0]!,neutralAnalysis:{source_sha256:bundle.manifest.source.source_sha256,assessment},warnings:[...bundle.warnings]};
  await window.belka.setAvatar(documentData);if(token!==preparationToken)return;const selected=previewConfiguration(settings());await mount(documentData,selected.width,selected.height,selected.fps);
  element('photo-name').textContent=label;element('empty-state').hidden=true;element('preview-label').hidden=false;element('preparation').textContent='動態包已載入，請確認人物及動作後再開始。';element('quality-note').textContent='先試點頭、左右視線及回到待機，確認人物表情與動作後再開始。';showWarnings(documentData.warnings);await applyShortcuts().catch(error=>{element('shortcut-status').textContent=message(error);});
 }catch(error){await showPreparationFailure(error,bundle.manifest.source.source_sha256,token);}
 finally{if(token===preparationToken){preparing=false;setButtons();}}
}
async function selectPhoto():Promise<void>{try{const selected=await window.belka.selectPhoto();if(selected)await prepareSource(await canonicalCanvas(selected.bytes),selected.name);}catch(error){element('preparation').textContent=message(error);}}
function settings():OutputSettings{return {quality:element<HTMLSelectElement>('quality').value as Quality,bufferMs:Number(element<HTMLSelectElement>('buffer').value) as 0|100|200,fpsMin:Number(element<HTMLInputElement>('fps-min').value),fpsMax:Number(element<HTMLInputElement>('fps-max').value)};}
function onOutputStatus(status:OutputStatus):void{
 outputState=status.state;element('output-status').textContent=status.message;element<HTMLButtonElement>('output').textContent=['starting','sending'].includes(status.state)?'停止輸出':status.state==='stopping'?'正在停止…':'開始輸出';
 const details=status.details as Record<string,unknown>|undefined;
 if(typeof details?.targetFps==='number'){const changed=frameRate!==details.targetFps;frameRate=details.targetFps;if((engine||clipPlayer)&&changed)schedule();updatePreviewLabel();}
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
 let canvas:HTMLCanvasElement;
 if(inputs.portrait)canvas=await canonicalCanvas(inputs.portrait);
 else if(inputs.person&&inputs.background){
  canvas=await canonicalCanvas(inputs.background);const person=await createImageBitmap(blob(inputs.person));context(canvas).drawImage(person,0,0,canvas.width,canvas.height);person.close();
 }else if(currentSource)canvas=currentSource;
 else if(currentDocument&&avatarSourcePng(currentDocument))canvas=await canonicalCanvas(avatarSourcePng(currentDocument)!);
 else throw new Error('請先選擇要補素材的照片。');
 element('asset-status').textContent='檔案已讀取，正在檢查照片與準備動態。';
 const ready=await prepareSource(canvas,inputs.sourceLabel,inputs.warnings,inputs.closedEyes,(inputs.portrait||inputs.person)?inputs.originalSource:currentDocument?.derivedFrom);
 element('asset-status').textContent=ready?'動態已準備，請確認人物與動作。':'照片尚未完成動態準備，請查看原照片旁的說明。';
}
async function importPackage():Promise<void>{try{if(preparing||repairBusy||!['stopped','error'].includes(outputState))throw new Error('請先停止輸出並完成目前準備，再匯入結果。');const inputs=await window.belka.importWorkPackage();if(inputs)await applyGenerated(inputs);}catch(error){element('asset-status').textContent=message(error);}}
async function start():Promise<void>{
 await calibrateClock();
 window.belka.onMotionEpoch(at=>{clipEpoch=at;clipPlayer?.reset(at);});
 window.belka.onAction((name,at)=>{clipPlayer?.trigger(name,at);motion?.trigger(name,at);if(paused){paused=false;element('pause-preview').textContent='暫停預覽';schedule();}});
 if(new URLSearchParams(location.search).has('output')){
   document.body.className='output';stage.className='output-stage';element('app').append(stage);
   try{const payload=await window.belka.getOutputDocument();clipEpoch=payload.motionEpoch;await mount(payload.document,PRESETS[payload.settings.quality].width,PRESETS[payload.settings.quality].height,payload.fps);window.belka.outputReady();}
   catch(error){window.belka.outputError(message(error));}return;
 }
 window.belka.onOutputStatus(onOutputStatus);
 window.belka.onMotionProgress(progress=>{if(preparing){const count=typeof progress.completed==='number'?' '+progress.completed+(typeof progress.total==='number'?'/'+progress.total:''):'',remaining=typeof progress.estimatedRemainingSeconds==='number'?'，預估剩餘 '+Math.ceil(progress.estimatedRemainingSeconds/60)+' 分鐘':'';element('preparation').textContent='正在準備人物動態'+count+remaining+'；可隨時取消。';}});
 const env=await window.belka.environment();shortcutPlatform=env.platform;element('platform').textContent=(env.platform==='win32'?'Windows':env.platform==='darwin'?'macOS':env.platform)+' · '+env.arch;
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
 element('prepare-repair').addEventListener('click',()=>void prepareRepairPackage());
 element('retry-preparation').addEventListener('click',()=>{if(currentSource&&!preparing&&!repairBusy)void prepareSource(currentSource,element('photo-name').textContent??'照片');});
 element('select-photo').addEventListener('click',()=>void selectPhoto());
 element('export-motion').addEventListener('click',()=>void window.belka.exportMotionPackage().then(file=>{if(file)element('preparation').textContent='動態包已儲存：'+file;}).catch(error=>{element('preparation').textContent=message(error);}));
 element('import-motion').addEventListener('click',()=>void window.belka.importMotionPackage().then(bundle=>bundle?useMotionBundle(bundle,'已準備的動態包'):undefined).catch(error=>{element('preparation').textContent=message(error);}));
 element('cancel-preparation').addEventListener('click',()=>{preparationToken++;element('preparation').textContent='正在取消準備…';void window.belka.cancelMotion().finally(()=>{preparing=false;element('preparation').textContent='準備已取消，可以重新選擇照片。';setButtons();});});
 element('output').addEventListener('click',()=>{if(['starting','sending'].includes(outputState)){void window.belka.stopOutput().catch(error=>onOutputStatus({state:'error',message:message(error)}));}else{onOutputStatus({state:'starting',message:'正在啟動鏡頭…'});void window.belka.startOutput(settings()).catch(error=>{if(outputState!=='stopped')onOutputStatus({state:'error',message:message(error)});});}});
 element('pause-preview').addEventListener('click',()=>{paused=!paused;element('pause-preview').textContent=paused?'繼續預覽':'暫停預覽';if(!paused)lastTick=now();});
 document.querySelectorAll<HTMLButtonElement>('[data-action]').forEach(button=>button.addEventListener('click',()=>window.belka.action(button.dataset.action as Action)));
 document.addEventListener('keydown',event=>{if(event.repeat||event.ctrlKey||event.metaKey||event.altKey||!currentDocument||preparing||['starting','stopping'].includes(outputState)||event.target instanceof HTMLInputElement||event.target instanceof HTMLTextAreaElement||event.target instanceof HTMLSelectElement)return;const index=Number(event.key)-1;if(index>=0&&index<ACTIONS.length){event.preventDefault();window.belka.action(ACTIONS[index]!);}});
 element('save-shortcuts').addEventListener('click',()=>void applyShortcuts().catch(error=>{element('shortcut-status').textContent=message(error);}));
 element('global-enabled').addEventListener('change',()=>void applyShortcuts().catch(error=>{element('shortcut-status').textContent=message(error);}));
 element('quality').addEventListener('change',()=>{const preset=PRESETS[element<HTMLSelectElement>('quality').value as Quality];element<HTMLInputElement>('fps-min').value=String(preset.min);element<HTMLInputElement>('fps-max').value=String(preset.max);refreshPreview();});
 for(const id of ['fps-min','fps-max'])element(id).addEventListener('change',()=>{try{refreshPreview();}catch(error){element('quality-note').textContent=message(error);}});

 function showSetup(snapshot:Awaited<ReturnType<typeof window.belka.setupStatus>>):void{
   element('setup-status').textContent=snapshot.message;
   setupCanInstall=snapshot.canInstall;setButtons();
   element<HTMLButtonElement>('launch-setup').textContent=snapshot.backend==='native-cmio'?'啟用鏡頭元件':'安裝鏡頭元件';
   element('webex-note').textContent=cameraSelectionGuidance(snapshot.backend);
 }
 window.belka.onSetupProgress(showSetup);void window.belka.setupStatus().then(showSetup).catch(error=>{element('setup-status').textContent=message(error);});
 element('check-setup').addEventListener('click',()=>void window.belka.setupStatus().then(showSetup).catch(error=>{element('setup-status').textContent=message(error);}));
 element('launch-setup').addEventListener('click',()=>void window.belka.launchSetup().then(showSetup).catch(error=>{element('setup-status').textContent=message(error);}));
 element('copy-instructions').addEventListener('click',()=>void window.belka.copyInstructions().then(()=>{element('asset-status').textContent='指令已複製。請搭配工作包附件交給自己的 AI。';}).catch(error=>{element('asset-status').textContent=message(error);}));
 element('export-package').addEventListener('click',()=>void window.belka.exportWorkPackage().then(name=>{if(name)element('asset-status').textContent='工作包已儲存：'+name;}).catch(error=>{element('asset-status').textContent=message(error);}));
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
window.addEventListener('beforeunload',dispose);
void start().catch(error=>{if(new URLSearchParams(location.search).has('output'))window.belka.outputError(message(error));else element('preparation').textContent=message(error);});
