import {createMeshAvatar,type MeshAvatar} from 'mesh-avatar';
import {preparePhoto} from '../../packages/avatar-core/src/photo-preparation.js';
import {alignGeneratedClosedEyes,GeneratedAlignmentError} from '../../packages/avatar-core/src/generated-alignment.js';
import {MotionController} from '../../packages/avatar-core/src/motion-controller.js';
import {ACTIONS,PRESETS,type Action,type AvatarDocument,type GeneratedInputs,type OutputSettings,type OutputStatus,type Quality} from './shared.js';
const element=<T extends HTMLElement=HTMLElement>(id:string):T=>{const found=document.getElementById(id);if(!found)throw new Error('Missing '+id);return found as T;};
const context=(canvas:HTMLCanvasElement):CanvasRenderingContext2D=>{const c=canvas.getContext('2d');if(!c)throw new Error('無法建立畫面，請重新啟動程式。');return c;};
const blob=(bytes:Uint8Array,type='image/png'):Blob=>new Blob([new Uint8Array(bytes)],{type});
const png=async(canvas:HTMLCanvasElement):Promise<Uint8Array>=>new Uint8Array(await(await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('無法整理圖片。')),'image/png'))).arrayBuffer());
const image=async(url:string):Promise<HTMLImageElement>=>new Promise((resolve,reject)=>{const value=new Image();value.onload=()=>resolve(value);value.onerror=()=>reject(new Error('圖片讀取失敗，請重新準備素材。'));value.src=url;});
const message=(error:unknown):string=>{const value=error instanceof Error?error.message:String(error);return value.includes('Error: ')?value.slice(value.lastIndexOf('Error: ')+7):value;};
let offset=0;const now=():number=>performance.now()/1000+offset;
async function calibrateClock():Promise<void>{let best=Infinity;for(let i=0;i<3;i++){const before=performance.now(),remote=await window.belka.clock(),after=performance.now();if(after-before<best){best=after-before;offset=remote-(before+after)/2000;}}}
let currentDocument:AvatarDocument|null=null,currentSource:HTMLCanvasElement|null=null;
let preparing=false,hasSource=false,preparationToken=0,outputState:OutputStatus['state']='stopped',paused=false,frameRate=15;
let engine:MeshAvatar|undefined,timer:ReturnType<typeof setInterval>|undefined,motion:MotionController|undefined,releaseUrls:(()=>void)|undefined;
const stage=element<HTMLCanvasElement>('preview'),stageContext=context(stage);
const runtimeCanvas=document.createElement('canvas');runtimeCanvas.className='runtime-canvas';runtimeCanvas.setAttribute('aria-hidden','true');document.body.append(runtimeCanvas);
const cutout=document.createElement('canvas'),cut=context(cutout);
let lastTick=now(),sourceImage:HTMLImageElement|undefined,maskImage:HTMLImageElement|undefined,closedPatch:HTMLCanvasElement|undefined;
const labels:Record<Action,string>={nod:'點頭',smile:'微笑','look-left':'看左邊','look-right':'看右邊',neutral:'回到待機'};
function dispose():void{if(timer)clearInterval(timer);timer=undefined;engine?.destroy();engine=undefined;releaseUrls?.();releaseUrls=undefined;sourceImage=undefined;maskImage=undefined;closedPatch=undefined;}
function draw():void{
 if(!engine||!motion||!sourceImage||!maskImage||paused)return;
 const t=now(),parameters=motion.sample(t,currentDocument?.blinkEnabled??true);
 engine.setParameters(parameters,1);engine.advance(Math.min(0.25,Math.max(0.001,t-lastTick)),60);lastTick=t;
 const width=runtimeCanvas.clientWidth,height=runtimeCanvas.clientHeight;
 cut.globalCompositeOperation='source-over';cut.clearRect(0,0,width,height);
 cut.drawImage(runtimeCanvas,0,0,width,height);cut.globalCompositeOperation='destination-in';cut.drawImage(maskImage,0,0,width,height);cut.globalCompositeOperation='source-over';
 const combined=sceneCanvas,scene=sceneContext;scene.globalCompositeOperation='source-over';scene.clearRect(0,0,width,height);scene.drawImage(sourceImage,0,0,width,height);scene.drawImage(cutout,0,0,width,height);
 if(closedPatch){scene.globalAlpha=Math.max(0,Math.min(1,1-(parameters.eyeLOpen??1)));scene.drawImage(closedPatch,0,0,width,height);scene.globalAlpha=1;}
 const ratio=stage.width/stage.height;
 const cropWidth=Math.min(width,height*ratio),cropHeight=cropWidth/ratio;
 const head=currentDocument!.rig.head;
 const sx=Math.max(0,Math.min(width-cropWidth,head.cx-cropWidth*0.5)),sy=Math.max(0,Math.min(height-cropHeight,head.cy-cropHeight*0.38));
 stageContext.globalCompositeOperation='source-over';stageContext.fillStyle='#111';stageContext.fillRect(0,0,stage.width,stage.height);
 stageContext.drawImage(combined,sx,sy,cropWidth,cropHeight,0,0,stage.width,stage.height);
}
const sceneCanvas=document.createElement('canvas'),sceneContext=context(sceneCanvas);
function schedule():void{if(timer)clearInterval(timer);lastTick=now();draw();timer=setInterval(draw,1000/frameRate);}
async function mount(documentData:AvatarDocument,width:number,height:number,fps:number):Promise<void>{
 dispose();currentDocument=documentData;motion=new MotionController(documentData.seed);frameRate=fps;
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
 paused=false;schedule();
}
function setButtons():void{
 const ready=Boolean(currentDocument)&&!preparing;
 element<HTMLButtonElement>('select-photo').disabled=preparing||!['stopped','error'].includes(outputState);
 element('cancel-preparation').hidden=!preparing;
 element<HTMLButtonElement>('output').disabled=preparing||(!ready&&!['starting','sending'].includes(outputState))||outputState==='stopping';
 element<HTMLButtonElement>('pause-preview').disabled=!ready;
 for(const button of document.querySelectorAll<HTMLButtonElement>('[data-action]'))button.disabled=!ready;
 for(const id of ['copy-instructions','export-package','import-package'])element<HTMLButtonElement>(id).disabled=!hasSource||preparing||!['stopped','error'].includes(outputState);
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
async function prepareSource(canvas:HTMLCanvasElement,name:string,extraWarnings:string[]=[],closedEyes?:Uint8Array):Promise<void>{
 const token=++preparationToken;preparing=true;dispose();currentDocument=null;hasSource=true;currentSource=canvas;setButtons();
 element('photo-name').textContent=name;element('preparation').textContent='正在整理照片…';element('empty-state').hidden=true;element('preview-label').hidden=false;
 stageContext.fillStyle='#101111';stageContext.fillRect(0,0,stage.width,stage.height);
 let prepared:Awaited<ReturnType<typeof preparePhoto>>|undefined;
 try{
 const canonical=await png(canvas),cached=await window.belka.saveCanonical(canonical);if(token!==preparationToken)return;
 prepared=await preparePhoto(canvas,{faceModelUrl:'/models/face_landmarker.task',segmentationModelUrl:'/models/selfie_multiclass_256x256.tflite',wasmRoot:'/wasm',onProgress:stage=>{if(token===preparationToken)element('preparation').textContent=stage;}});
 if(token!==preparationToken)return;
 const assets:Record<string,Uint8Array>={};for(const[key,url]of Object.entries(prepared.assets))assets[key]=new Uint8Array(await(await fetch(url)).arrayBuffer());
 assets['source-background.png']=canonical;
 const editMask=document.createElement('canvas');editMask.width=canvas.width;editMask.height=canvas.height;const maskContext=context(editMask);maskContext.fillStyle='black';maskContext.fillRect(0,0,editMask.width,editMask.height);maskContext.fillStyle='white';
 for(const eye of prepared.rig.eyes){maskContext.beginPath();eye.roi.forEach(([x,y],index)=>index?maskContext.lineTo(x,y):maskContext.moveTo(x,y));maskContext.closePath();maskContext.fill();}
 assets['eye-edit-mask.png']=await png(editMask);
 const alignmentWarnings:string[]=[];let acceptedClosedEyes=false,alignmentIssue:'generated-alignment'|'closed-eyes-not-closed'|undefined;
 if(closedEyes){try{
   const aligned=await alignGeneratedClosedEyes(canvas,await canonicalCanvas(closedEyes),{faceModelUrl:'/models/face_landmarker.task',wasmRoot:'/wasm',onProgress:progress=>{if(token===preparationToken)element('preparation').textContent=progress;}});
   assets['closed-eyes.png']=await png(aligned.canvas);acceptedClosedEyes=true;alignmentWarnings.push(...aligned.warnings);
   updateDiagnostics({generatedAlignment:aligned.metrics});element('asset-status').textContent='閉眼素材已自動整理並對齊，只套用雙眼附近；請確認眨眼預覽。';
 }catch(error){if(!(error instanceof GeneratedAlignmentError))throw error;alignmentIssue=error.code==='closed-eyes-not-closed'?'closed-eyes-not-closed':'generated-alignment';alignmentWarnings.push(message(error));element('asset-status').textContent=message(error);}}
 if(token!==preparationToken)return;
 const seed=crypto.getRandomValues(new Uint32Array(1))[0]!;
 const documentData:AvatarDocument={rig:prepared.rig,assets,sourceLabel:name,warnings:[...extraWarnings.filter(warning=>!acceptedClosedEyes||!warning.includes('尚待對齊')),...prepared.warnings,...alignmentWarnings],seed,blinkEnabled:prepared.capabilities.blink||acceptedClosedEyes,
 source:{source_id:'photo-'+cached.hash.slice(0,16),source_sha256:cached.hash,canonical:{width:cached.width,height:cached.height}},regions:prepared.regions,
 composition:{original:canonical,mask:assets['stationary-motion-mask.png']!}};
 await window.belka.setAvatar(documentData);if(token!==preparationToken)return;
 if(alignmentIssue)await window.belka.reportAssetIssue(alignmentIssue);
 const selected=PRESETS[element<HTMLSelectElement>('quality').value as Quality];await mount(documentData,selected.width,selected.height,15);
 element('preparation').textContent='已準備好，請確認預覽再開始輸出。';element('copy-instructions').textContent=alignmentIssue?'複製修正指令':'複製補素材指令';element('quality-note').textContent=acceptedClosedEyes?'已套用補充閉眼素材；請確認眨眼及人物相似度。':'小幅照片動態已就緒；眼皮為近似素材，可在下方流程補齊。';
 showWarnings(documentData.warnings);element<HTMLButtonElement>('pause-preview').textContent='暫停預覽';await applyShortcuts();
 }catch(error){if(token===preparationToken){const reason=message(error);element('preparation').textContent=reason;const repair=/眼睛太小|眼睛區域|眼區形狀|五官定位|五官座標|臉部佔比|頭部傾斜|清楚的人臉|多張人臉|人物與背景分離不可靠/.test(reason);if(repair){await window.belka.markPhotoNeedsRepair(true);element<HTMLDetailsElement>('asset-help').open=true;element('copy-instructions').textContent='複製照片修正指令';showWarnings(['可重新選照片，或直接複製照片修正指令並匯出附件；程式已替你選好主照片修復流程。']);}else showWarnings(['請依上方訊息檢查本機元件後重試，這項錯誤不需要重新生成照片。']);}}
 finally{prepared?.release();if(token===preparationToken){preparing=false;setButtons();}}
}
async function selectPhoto():Promise<void>{try{const selected=await window.belka.selectPhoto();if(selected)await prepareSource(await canonicalCanvas(selected.bytes),selected.name);}catch(error){element('preparation').textContent=message(error);}}
function settings():OutputSettings{return {quality:element<HTMLSelectElement>('quality').value as Quality,bufferMs:Number(element<HTMLSelectElement>('buffer').value) as 0|100|200,fpsMin:Number(element<HTMLInputElement>('fps-min').value),fpsMax:Number(element<HTMLInputElement>('fps-max').value)};}
function onOutputStatus(status:OutputStatus):void{
 outputState=status.state;element('output-status').textContent=status.message;element<HTMLButtonElement>('output').textContent=['starting','sending'].includes(status.state)?'停止輸出':status.state==='stopping'?'正在停止…':'開始輸出';
 const details=status.details as Record<string,unknown>|undefined;
 if(typeof details?.targetFps==='number'){frameRate=details.targetFps;if(engine)schedule();element('preview-label').textContent='預覽 · '+stage.width+' × '+stage.height+' · '+frameRate+' FPS';}
 updateDiagnostics(status);
 if(status.state==='error')element<HTMLDetailsElement>('setup').open=true;setButtons();
}
async function applyShortcuts():Promise<void>{
 const enabled=element<HTMLInputElement>('global-enabled').checked,mapping={} as Record<Action,string>;
 for(const name of ACTIONS)mapping[name]=element<HTMLInputElement>('shortcut-'+name).value.trim();
 const errors=await window.belka.configureShortcuts(enabled?mapping:null);
 element('shortcut-status').textContent=errors.length?errors.join('；'):enabled?'全域快捷鍵已啟用':'全域快捷鍵已停用';
 if(!errors.length)localStorage.setItem('shortcuts',JSON.stringify(mapping));
}
async function applyGenerated(inputs:GeneratedInputs):Promise<void>{
 let canvas:HTMLCanvasElement;
 if(inputs.portrait)canvas=await canonicalCanvas(inputs.portrait);
 else if(inputs.person&&inputs.background){
  canvas=await canonicalCanvas(inputs.background);const person=await createImageBitmap(blob(inputs.person));context(canvas).drawImage(person,0,0,canvas.width,canvas.height);person.close();
 }else if(currentSource)canvas=currentSource;
 else if(currentDocument?.composition)canvas=await canonicalCanvas(currentDocument.composition.original);
 else throw new Error('請先選擇要補素材的照片。');
 element('asset-status').textContent='結果檢查通過，正在重新分析並準備預覽。';
 await prepareSource(canvas,inputs.sourceLabel,inputs.warnings,inputs.closedEyes);
}
async function importPackage():Promise<void>{try{if(preparing||!['stopped','error'].includes(outputState))throw new Error('請先停止輸出並完成目前準備，再匯入結果。');const inputs=await window.belka.importWorkPackage();if(inputs)await applyGenerated(inputs);}catch(error){element('asset-status').textContent=message(error);}}
async function start():Promise<void>{
 await calibrateClock();
 window.belka.onAction((name,at)=>{motion?.trigger(name,at);if(paused){paused=false;element('pause-preview').textContent='暫停預覽';schedule();}});
 if(new URLSearchParams(location.search).has('output')){
   document.body.className='output';stage.className='output-stage';element('app').append(stage);
   try{const payload=await window.belka.getOutputDocument();await mount(payload.document,PRESETS[payload.settings.quality].width,PRESETS[payload.settings.quality].height,payload.fps);window.belka.outputReady();}
   catch(error){window.belka.outputError(message(error));}return;
 }
 window.belka.onOutputStatus(onOutputStatus);
 const env=await window.belka.environment();element('platform').textContent=(env.platform==='win32'?'Windows':env.platform==='darwin'?'macOS':env.platform)+' · '+env.arch;
 updateDiagnostics(env);if(!env.modelsReady)element('preparation').textContent='本機照片分析元件尚未備妥，請使用完整安裝包。';
 let stored:Record<string,string>|null=null;try{stored=JSON.parse(localStorage.getItem('shortcuts')??'null') as Record<string,string>|null;}catch{localStorage.removeItem('shortcuts');}
 for(const[name,index]of ACTIONS.map((name,index)=>[name,index] as const)){
  const label=document.createElement('label');label.textContent=labels[name];const input=document.createElement('input');input.id='shortcut-'+name;input.value=stored?.[name]??'CommandOrControl+Alt+'+(index+1);input.setAttribute('aria-label',labels[name]+'全域快捷鍵');label.append(input);element('shortcut-settings').append(label);
 }
 element('select-photo').addEventListener('click',()=>void selectPhoto());
 element('cancel-preparation').addEventListener('click',()=>{preparationToken++;preparing=false;element('preparation').textContent='準備已取消，可以重新選擇照片。';setButtons();});
 element('output').addEventListener('click',()=>{if(['starting','sending'].includes(outputState)){void window.belka.stopOutput().catch(error=>onOutputStatus({state:'error',message:message(error)}));}else{onOutputStatus({state:'starting',message:'正在啟動鏡頭…'});void window.belka.startOutput(settings()).catch(error=>{if(outputState!=='stopped')onOutputStatus({state:'error',message:message(error)});});}});
 element('pause-preview').addEventListener('click',()=>{paused=!paused;element('pause-preview').textContent=paused?'繼續預覽':'暫停預覽';if(!paused)lastTick=now();});
 document.querySelectorAll<HTMLButtonElement>('[data-action]').forEach(button=>button.addEventListener('click',()=>window.belka.action(button.dataset.action as Action)));
 document.addEventListener('keydown',event=>{if(event.repeat||event.ctrlKey||event.metaKey||event.altKey||!currentDocument||preparing||event.target instanceof HTMLInputElement||event.target instanceof HTMLTextAreaElement||event.target instanceof HTMLSelectElement)return;const index=Number(event.key)-1;if(index>=0&&index<ACTIONS.length){event.preventDefault();window.belka.action(ACTIONS[index]!);}});
 element('save-shortcuts').addEventListener('click',()=>void applyShortcuts().catch(error=>{element('shortcut-status').textContent=message(error);}));
 element('global-enabled').addEventListener('change',()=>void applyShortcuts().catch(error=>{element('shortcut-status').textContent=message(error);}));
 element('quality').addEventListener('change',()=>{const preset=PRESETS[element<HTMLSelectElement>('quality').value as Quality];element<HTMLInputElement>('fps-min').value=String(preset.min);element<HTMLInputElement>('fps-max').value=String(preset.max);stage.width=preset.width;stage.height=preset.height;draw();});

 function showSetup(snapshot:Awaited<ReturnType<typeof window.belka.setupStatus>>):void{
   element('setup-status').textContent=snapshot.message+(snapshot.state==='downloading'&&snapshot.totalBytes?' '+Math.floor(snapshot.receivedBytes/snapshot.totalBytes*100)+'%':'');
   element<HTMLButtonElement>('download-setup').disabled=['checking','downloading','verifying'].includes(snapshot.state);
   element<HTMLButtonElement>('launch-setup').disabled=snapshot.state!=='ready'&&snapshot.state!=='installer-opened';
 }
 window.belka.onSetupProgress(showSetup);void window.belka.setupStatus().then(showSetup).catch(error=>{element('setup-status').textContent=message(error);});
 element('download-setup').addEventListener('click',()=>void window.belka.downloadSetup().then(showSetup).catch(error=>{element('setup-status').textContent=message(error);}));
 element('launch-setup').addEventListener('click',()=>void window.belka.launchSetup().then(showSetup).catch(error=>{element('setup-status').textContent=message(error);}));
 element('open-setup').addEventListener('click',()=>void window.belka.openSetup());
 element('copy-instructions').addEventListener('click',()=>void window.belka.copyInstructions().then(()=>{element('asset-status').textContent='指令已複製。請搭配工作包附件交給自己的 AI。';}).catch(error=>{element('asset-status').textContent=message(error);}));
 element('export-package').addEventListener('click',()=>void window.belka.exportWorkPackage().then(name=>{if(name)element('asset-status').textContent='工作包已儲存：'+name;}).catch(error=>{element('asset-status').textContent=message(error);}));
 element('import-package').addEventListener('click',()=>void importPackage());
 const drop=element('drop-zone');drop.addEventListener('click',()=>void importPackage());drop.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();void importPackage();}});
 drop.addEventListener('dragover',event=>{event.preventDefault();drop.classList.add('dragging');});drop.addEventListener('dragleave',()=>drop.classList.remove('dragging'));
 drop.addEventListener('drop',event=>{event.preventDefault();drop.classList.remove('dragging');void(async()=>{try{if(preparing||!['stopped','error'].includes(outputState))throw new Error('請先停止輸出並完成目前準備，再匯入結果。');const files=Array.from(event.dataTransfer?.files??[]);if(files.length>20||files.some(f=>f.size>32*1024*1024)||files.reduce((sum,f)=>sum+f.size,0)>96*1024*1024)throw new Error('結果包太大，請交給 AI 依工作包尺寸重新輸出。');const inputs=await window.belka.importAssetFiles(await Promise.all(files.map(async file=>({name:file.name,bytes:new Uint8Array(await file.arrayBuffer())}))));await applyGenerated(inputs);}catch(error){element('asset-status').textContent=message(error);}})();});
 const cached=await window.belka.restoreAvatar();
 if(cached){hasSource=true;currentSource=await canonicalCanvas(cached.composition!.original);await mount(cached,640,360,15);element('photo-name').textContent=cached.sourceLabel;element('preparation').textContent='已載入上次準備的人物，確認預覽後即可開始。';element('empty-state').hidden=true;element('preview-label').hidden=false;showWarnings(cached.warnings);await applyShortcuts();}
 setButtons();
}
window.addEventListener('beforeunload',dispose);
void start().catch(error=>{if(new URLSearchParams(location.search).has('output'))window.belka.outputError(message(error));else element('preparation').textContent=message(error);});
