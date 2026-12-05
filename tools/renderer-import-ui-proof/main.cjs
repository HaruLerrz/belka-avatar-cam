/* Hidden isolated harness: actual compiled renderer + local MediaPipe, mocked main bridge.
 * Evidence is small JSON/hashes plus three bounded UI captures. No original portrait/dist copies, desktop or media APIs. */
const {app,BrowserWindow,ipcMain,nativeImage}=require('electron');
const fs=require('node:fs/promises'),syncFs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'),out=path.resolve(process.argv[2]??''),photoPath=path.resolve(process.argv[3]??'');
const allowed=path.join(root,'artifacts/local/renderer-import-ui-proof');
if(!out.startsWith(allowed+path.sep)||!syncFs.existsSync(out)||syncFs.readdirSync(out).length!==0)throw new Error('Launcher-reserved empty ignored evidence directory required');
app.disableHardwareAcceleration();
const profile=path.resolve(process.argv[4]??'');
if(path.dirname(profile).toLowerCase()!==syncFs.realpathSync(os.tmpdir()).toLowerCase()||!/^BelkaPhotoWorkflowFixture-[A-Za-z0-9]+$/.test(path.basename(profile))||syncFs.lstatSync(profile).isSymbolicLink()||syncFs.realpathSync(profile).toLowerCase()!==profile.toLowerCase())throw new Error('Dedicated normal Windows Temp fixture profile required');
app.setPath('userData',profile);
app.commandLine.appendSwitch('disk-cache-size','1048576');app.commandLine.appendSwitch('disable-gpu-shader-disk-cache');
const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const evidence={schemaVersion:2,status:'running',kind:'actual-built-renderer-photo-ai-workflow',startedAt:new Date().toISOString(),checks:[],build:[],requests:[],blockedRequests:[],permissions:[],snapshots:[],
 boundaries:{productMainLoaded:false,productPreloadLoaded:false,productAppLaunched:false,visibleWindows:false,desktopInput:false,photoUploaded:false,physicalCameraOpened:false,virtualCameraOpened:false,microphoneOpened:false,webexOpened:false,clipboard:'mock-only',fileDialogs:'mock-only',AIOutputs:'mock-only; no generated result is claimed',screenshotsWritten:'at most three offscreen UI captures below 1,000,000 bytes total',portraitsCopied:false,screenshotsUsePublicSourceOnly:true,builtRendererCopied:false,network:'exact local server origin only; blob/data allowed',temporaryProfile:profile}};
let win,server,canonical,repairHash,photo,alpha,neutral,componentsReady=false,gpuAvailable=false,amdOnly=false,screenshotBytes=0,restoredBundle=null;
function check(name,condition,details={}){evidence.checks.push({name,passed:Boolean(condition),...details});assert(condition,name);}
async function js(code){return win.webContents.executeJavaScript(code);}
async function waitFor(expression,seconds=60){const deadline=Date.now()+seconds*1000;while(Date.now()<deadline){if(await js(expression))return;await new Promise(resolve=>setTimeout(resolve,40));}throw new Error('Fixture wait timeout: '+expression+'; '+await js('document.getElementById("preparation").textContent'));}
function inside(child,parent){return child?.rect&&parent?.rect&&child.rect.x>=parent.rect.x-1&&child.rect.y>=parent.rect.y-1&&child.rect.x+child.rect.width<=parent.rect.x+parent.rect.width+1&&child.rect.y+child.rect.height<=parent.rect.y+parent.rect.height+1;}
function adjacent(panel,button,where){if(!panel?.rect||!button?.rect)return false;const p=panel.rect,b=button.rect,gap=where==='above'?b.y-(p.y+p.height):p.y-(b.y+b.height);return gap>=-2&&gap<=80&&Math.min(p.x+p.width,b.x+b.width)>Math.max(p.x,b.x);}
function onScreen(control,viewport){const r=control?.rect;return control?.visible&&r.y>=-1&&r.y+r.height<=viewport.height+1&&r.x>=-1&&r.x+r.width<=viewport.width+1;}
async function snap(name){const state=await js('window.__uiFixture.snapshot()');evidence.snapshots.push({name,...state});return state;}
async function screenshot(name,focusPhoto=false){
 if(!['ui-components.png','ui-error.png','ui-progress.png'].includes(name)||evidence.screenshots?.some(row=>row.file===name))throw new Error('Only the three named UI screenshots are allowed');
 if(focusPhoto)await js('window.scrollTo(0,Math.max(0,document.querySelector(".photo-panel").offsetTop-16))');
 await js('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
 const frame=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>{win.webContents.removeListener('paint',paint);reject(new Error('Offscreen repaint timeout'));},10000);const paint=(_event,_dirty,image)=>{clearTimeout(timer);resolve(image);};win.webContents.once('paint',paint);win.webContents.invalidate();});
 const physicalSize=frame.getSize(),saved=physicalSize.width>1100?frame.resize({width:1100,quality:'better'}):frame,bytes=saved.toPNG();
 if(screenshotBytes+bytes.length>1_000_000)throw new Error('Three UI screenshots exceed their aggregate 1 MB budget');
 await fs.writeFile(path.join(out,name),bytes,{flag:'wx'});screenshotBytes+=bytes.length;
 const state=await js('window.__uiFixture.snapshot()');
 (evidence.screenshots??=[]).push({file:name,documentTitle:await js('document.title'),windowTitle:win.getTitle(),buildBadge:state.buildBadge,bytes:bytes.length,sha256:sha(bytes),physicalSize,savedSize:saved.getSize(),viewport:state.viewport,progress:state.progress,method:'hidden software offscreen paint after two animation frames; scaled to at most 1100px CSS-equivalent width'});
 return state;
}

function trusted(event){if(event.sender!==win?.webContents)throw new Error('Unexpected fixture sender');}
function imageFacts(image){const size=image.getSize(),bitmap=image.toBitmap();let hasAlpha=false;for(let i=3;i<bitmap.length;i+=4){if(bitmap[i]<255){hasAlpha=true;break;}}return{...size,hasAlpha};}
function syntheticAlpha(){const width=256,height=256,bitmap=Buffer.alloc(width*height*4);for(let y=32;y<224;y++)for(let x=48;x<208;x++){const i=(y*width+x)*4;bitmap[i]=120;bitmap[i+1]=170;bitmap[i+2]=210;bitmap[i+3]=255;}return nativeImage.createFromBitmap(bitmap,{width,height}).toPNG();}
async function main(){
 await fs.mkdir(out,{recursive:true});
 const stat=await fs.stat(photoPath);check('Expression fixture is a bounded local image',stat.isFile()&&stat.size<=15*1024*1024);
 photo=await fs.readFile(photoPath);const image=nativeImage.createFromBuffer(photo),facts=imageFacts(image);
 check('Expression fixture decodes and is opaque so alpha cannot bypass its actual expression analysis',!image.isEmpty()&&facts.width>=128&&facts.height>=128&&!facts.hasAlpha,{bytes:photo.length,sha256:sha(photo),...facts});
 evidence.photo={sha256:sha(photo),bytes:photo.length,...facts,privacy:'Private expression input is analyzed locally; neither its original file nor an image capture is saved. The three UI screenshots use only the public neutral source or an empty preview.'};
 alpha=syntheticAlpha();const alphaFacts=imageFacts(nativeImage.createFromBuffer(alpha));
 check('Transparent fixture is generated locally and remains tiny',alphaFacts.hasAlpha&&alpha.length<16384,{bytes:alpha.length,sha256:sha(alpha),...alphaFacts});
 evidence.alpha={sha256:sha(alpha),bytes:alpha.length,...alphaFacts,kind:'synthetic shape only; no person, model result or user asset'};
 const neutralPath=path.join(root,'artifacts/local/neutral-motion-proof/bank-short-b-20261204T174532Z/source.png');neutral=await fs.readFile(neutralPath);const neutralImage=nativeImage.createFromBuffer(neutral),neutralFacts=imageFacts(neutralImage);check('Existing public neutral source is bounded and opaque',!neutralImage.isEmpty()&&!neutralFacts.hasAlpha&&neutral.length<2*1024*1024,{sha256:sha(neutral),bytes:neutral.length,...neutralFacts});evidence.neutral={file:'artifacts/local/neutral-motion-proof/bank-short-b-20261204T174532Z/source.png',sha256:sha(neutral),bytes:neutral.length,...neutralFacts,kind:'Existing public photo; not copied into evidence'};
 const buildIdentityBytes=await fs.readFile(path.join(root,'dist/build-info.json'));if(buildIdentityBytes.length>16384)throw new Error('Build identity exceeds fixture bound');const buildIdentity=JSON.parse(buildIdentityBytes);
 check('The fixture uses the actual compiled version and source-derived build identity',buildIdentity.schemaVersion===1&&buildIdentity.version===JSON.parse(await fs.readFile(path.join(root,'package.json'),'utf8')).version&&/^[a-f0-9]{12}$/.test(buildIdentity.buildHash)&&/^[a-f0-9]{64}$/.test(buildIdentity.sourceFingerprint)&&buildIdentity.sourceFingerprint.startsWith(buildIdentity.buildHash)&&(buildIdentity.sourceRevision===null||/^[a-f0-9]{40}$/.test(buildIdentity.sourceRevision)));
 evidence.buildIdentity={...buildIdentity,bytes:buildIdentityBytes.length,sha256:sha(buildIdentityBytes),mocked:false};evidence.build.push({file:'dist/build-info.json',bytes:buildIdentityBytes.length,sha256:sha(buildIdentityBytes)});
 const speakingEvidencePath=path.join(root,'artifacts/local/speaking-service-proof/2026-12-05T04-55-17-320Z/evidence.json'),speakingEvidenceBytes=await fs.readFile(speakingEvidencePath);if(speakingEvidenceBytes.length>128*1024)throw new Error('Speaking proof metadata bound');const speakingProof=JSON.parse(speakingEvidenceBytes);if(speakingProof.status!=='PASS-actual-node-coordinator-and-seven-file-strict-import'||speakingProof.coordinatorSourceSha256!=='1c3e58e38cda5c5d02984ca25e74ce4cad00af0133d15b0834d05707e57cdc9a')throw new Error('Expected the actual accepted public speaking bank proof');
 const speakingBankRoot=path.join(path.dirname(speakingEvidencePath),'merged-bank'),speakingFiles=[];let speakingBytes=0;for(const row of speakingProof.finalFiles){if(!['motion.json','source.png','idle.png','nod.png','look-left.png','look-right.png','speaking.png'].includes(row.name))throw new Error('Unexpected speaking bank name');const bytes=await fs.readFile(path.join(speakingBankRoot,row.name));if(bytes.length!==row.bytes||sha(bytes)!==row.sha256)throw new Error('Speaking bank differs from strict-import proof');speakingBytes+=bytes.length;if(speakingBytes>32*1024*1024)throw new Error('Speaking fixture bank budget');speakingFiles.push({name:row.name,bytes:new Uint8Array(bytes)});}
 const coreSource=path.join(root,'packages/avatar-core/src/motion-bundle.ts'),coreCode=require('esbuild').buildSync({entryPoints:[coreSource],bundle:true,platform:'node',format:'cjs',packages:'external',write:false}).outputFiles[0].text,coreModule={exports:{}};new Function('require','module','exports',coreCode)(require,coreModule,coreModule.exports);
 const decodePng=bytes=>{const image=nativeImage.createFromBuffer(Buffer.from(bytes)),size=image.getSize(),bgra=image.toBitmap(),rgba=new Uint8Array(bgra.length);for(let i=0;i<bgra.length;i+=4){rgba[i]=bgra[i+2];rgba[i+1]=bgra[i+1];rgba[i+2]=bgra[i];rgba[i+3]=bgra[i+3];}return{...size,rgba};};
 const speakingBank=coreModule.exports.importMotionBundle(speakingFiles,{decodePng}),legacyManifest={...speakingBank.manifest,clips:speakingBank.manifest.clips.filter(clip=>clip.id!=='speaking')},legacyFiles=speakingFiles.filter(file=>file.name!=='speaking.png').map(file=>file.name==='motion.json'?{name:file.name,bytes:new TextEncoder().encode(JSON.stringify(legacyManifest))}:file),legacyBank=coreModule.exports.importMotionBundle(legacyFiles,{decodePng});
 evidence.speakingBank={directory:path.relative(root,speakingBankRoot).split(path.sep).join('/'),proofSha256:sha(speakingEvidenceBytes),bytesReadOnly:speakingBytes,copied:false,strictImportStats:speakingBank.stats,sourceSha256:speakingBank.manifest.source.source_sha256,librarySourceSha256:sha(await fs.readFile(coreSource)),scope:'Actual pixel-validated public bank playback; action delivery and native shortcuts are controlled mocks, no new model inference.'};
 const files={};for(const name of ['index.html','renderer.js','style.css']){const bytes=await fs.readFile(path.join(root,'dist/renderer',name));files['/'+name]=bytes;evidence.build.push({file:'dist/renderer/'+name,bytes:bytes.length,sha256:sha(bytes)});}
 files['/fixture-bootstrap.js']=await fs.readFile(path.join(__dirname,'bootstrap.js'));
 const html=files['/index.html'].toString('utf8'),marker='<script type="module" src="/renderer.js">';
 check('Instrumentation precedes the unchanged compiled renderer',html.includes(marker));files['/']=Buffer.from(html.replace(marker,'<script src="/fixture-bootstrap.js"></script>'+marker));
 evidence.fixtureInputs=[];for(const name of ['run.mjs','main.cjs','preload.cjs','bootstrap.js']){const bytes=await fs.readFile(path.join(__dirname,name));evidence.fixtureInputs.push({name,bytes:bytes.length,sha256:sha(bytes)});}
 const model=path.join(root,'local-data/models/face_landmarker.task');evidence.faceModel={file:'local-data/models/face_landmarker.task',sha256:sha(await fs.readFile(model))};
 server=http.createServer(async(req,res)=>{try{const name=new URL(req.url,'http://localhost').pathname;if(evidence.requests.length>=200)throw new Error('Fixture request bound exceeded');evidence.requests.push(name);let bytes=files[name],type=name.endsWith('.js')?'text/javascript':name.endsWith('.css')?'text/css':'text/html';
  if(!bytes&&name==='/models/face_landmarker.task'){bytes=await fs.readFile(model);type='application/octet-stream';}
  if(!bytes&&name==='/models/selfie_multiclass_256x256.tflite'){bytes=await fs.readFile(path.join(root,'local-data/models/selfie_multiclass_256x256.tflite'));type='application/octet-stream';}
  if(!bytes&&/^\/wasm\/[\w.-]+$/.test(name)){bytes=await fs.readFile(path.join(root,'node_modules/@mediapipe/tasks-vision/wasm',path.basename(name)));type=name.endsWith('.wasm')?'application/wasm':'text/javascript';}
  if(!bytes){res.writeHead(404).end();return;}res.setHeader('Content-Type',type);res.end(bytes);
 }catch{res.writeHead(500).end('Fixture local file unavailable');}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;
 const componentManifestBytes=await fs.readFile(path.join(root,'tools/runtime-bootstrap/runtime-manifest-win32-x64.json')),componentManifest=JSON.parse(componentManifestBytes);
 const componentPlan={runtimeId:componentManifest.runtimeId,target:'win32-x64',manifestSha256:sha(componentManifestBytes),downloadBytes:componentManifest.sizes.totalDownloadBytes,expandedBytes:componentManifest.sizes.expandedBytes,peakDiskBytes:componentManifest.sizes.peakDiskBytes,sources:[...new Set([componentManifest.python,...componentManifest.wheels,...componentManifest.models].map(row=>new URL(row.url).hostname))],ready:false,reusedDeveloperRuntime:false};
 evidence.componentPlan={...componentPlan,mocked:true,installExecuted:false};
 const gpuPlan={...componentPlan,runtimeId:'fixture-win32-x64-cuda',manifestSha256:'f'.repeat(64),downloadBytes:3284885731,fullDownloadBytes:3284885731,expandedBytes:5839310265,peakDiskBytes:9128390300,sources:['fixture.invalid'],fixtureOnly:true};
 evidence.gpuPlan={...gpuPlan,mocked:true,productionManifest:false,hardwareProbed:false,installExecuted:false,neuralInference:false};

 ipcMain.on('ui-fixture:init',event=>{trusted(event);event.returnValue={photo:new Uint8Array(photo),alpha:new Uint8Array(alpha),neutral:new Uint8Array(neutral),componentPlan:{...componentPlan,fullDownloadBytes:componentPlan.downloadBytes},gpuPlan,componentsReady,gpuAvailable,amdOnly,buildIdentity,restoredBundle};});
 ipcMain.handle('ui-fixture:canonical',(event,bytes)=>{trusted(event);const image=nativeImage.createFromBuffer(Buffer.from(bytes));assert(!image.isEmpty());canonical={hash:sha(bytes),...imageFacts(image)};repairHash=undefined;return canonical;});
 ipcMain.handle('ui-fixture:repair',(event,required,hash)=>{trusted(event);assert.equal(required,true);assert.equal(hash,canonical?.hash);repairHash=hash;});
 ipcMain.handle('ui-fixture:instructions',event=>{trusted(event);assert(canonical&&repairHash===canonical.hash,'Instructions must follow source-bound preparation request');return{sourceSha256:canonical.hash,hasAlpha:canonical.hasAlpha,text:'OFFLINE UI TEST PROMPT — not a real AI repair instruction.\n來源 SHA256: '+canonical.hash+'\n'+(canonical.hasAlpha?'SOURCE_ALPHA_TEST：保留人物並準備自然背景。':'EXPRESSION_TEST：保留同一人，準備中性閉嘴照片。')+'\n請附回對應的 result.json。'};});
 ipcMain.handle('ui-fixture:ai-result',event=>{trusted(event);assert(canonical);return{portrait:new Uint8Array(photo),sourceLabel:'Mock AI result retaining supplied expression',warnings:['Renderer route mock; neither an AI repair nor validated generated files.'],originalSource:{source_id:'photo-'+canonical.hash.slice(0,16),source_sha256:canonical.hash,canonical:{width:canonical.width,height:canonical.height}}};});
 win=new BrowserWindow({show:false,width:1100,height:850,webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false,offscreen:true,partition:'photo-workflow-fixture-'+Date.now()}});
 win.webContents.setFrameRate(15);win.webContents.startPainting();
 const session=win.webContents.session;
 session.setPermissionRequestHandler((_,permission,callback)=>{evidence.permissions.push({permission,denied:true,request:true});callback(false);});session.setPermissionCheckHandler((_,permission)=>{evidence.permissions.push({permission,denied:true,check:true});return false;});
 session.webRequest.onBeforeRequest((details,callback)=>{const allowed=details.url.startsWith(origin+'/')||details.url.startsWith('blob:'+origin+'/')||details.url.startsWith('data:');if(!allowed&&evidence.blockedRequests.length<50)evidence.blockedRequests.push({url:details.url.slice(0,1000),cancelled:true,category:details.url.startsWith('http://local.adguard.org/')?'system-AdGuard-injection':'unexpected-external-request'});callback({cancel:!allowed});});
 win.webContents.setWindowOpenHandler(()=>({action:'deny'}));win.webContents.on('will-navigate',(event,url)=>{if(!url.startsWith(origin+'/'))event.preventDefault();});
 await win.loadURL(origin+'/');await waitFor('Boolean(window.__uiFixture)&&document.querySelectorAll("#shortcut-settings input").length===5');
 const expectedTitle='Belka Avatar Cam '+buildIdentity.version+' · '+buildIdentity.buildHash;await waitFor('document.title==='+JSON.stringify(expectedTitle),5);for(const deadline=Date.now()+2000;win.getTitle()!==expectedTitle&&Date.now()<deadline;)await new Promise(resolve=>setTimeout(resolve,40));check('The actual renderer and window title identify this exact version and build',await js('document.title')===expectedTitle&&win.getTitle()===expectedTitle,{expectedTitle,documentTitle:await js('document.title'),windowTitle:win.getTitle(),nativeWindowChromeCaptured:false});
 const identityBadge=await snap('actual-build-identity-visible');check('The application header visibly labels its actual version and build hash',identityBadge.buildBadge.visible&&identityBadge.buildBadge.text.includes(buildIdentity.version)&&identityBadge.buildBadge.text.includes(buildIdentity.buildHash));
 check('Fixture remains hidden',!win.isVisible());
 const initial=await snap('initial');
 await waitFor('document.getElementById("storage-summary").textContent==="資料位置與移除"');
 const storage=await js('({summary:document.getElementById("storage-summary").textContent,app:document.getElementById("app-folder").textContent,data:document.getElementById("data-folder").textContent,appEnabled:!document.getElementById("open-app-folder").disabled,dataEnabled:!document.getElementById("open-data-folder").disabled,managerDisabled:document.getElementById("manage-camera").disabled})');
 check('Portable storage UI names the actual app and data folders',storage.summary==='資料位置與移除'&&storage.app.endsWith('BelkaAvatarCam')&&storage.data.endsWith('data')&&storage.appEnabled&&storage.dataEnabled,storage);
 await js('document.getElementById("storage-settings").open=true;document.getElementById("open-app-folder").click();document.getElementById("open-data-folder").click();document.getElementById("storage-settings").open=false;');
 const storageCalls=(await js('window.__uiFixtureBridge.state()')).calls;
 check('Folder buttons send only the two fixed targets to the mocked bridge',storageCalls.filter(call=>call.name==='openStorageFolder').map(call=>call.target).sort().join(',')==='app,data');
 check('Offline fixture never opens a real camera manager',storage.managerDisabled&&!storageCalls.some(call=>['manageCamera','launchSetup'].includes(call.name)));

 check('Main photo row contains no backup controls or old sidebar',!initial.photoRowContainsBackup&&!initial.sidebarVisible);
 check('Backup controls are tucked into a closed advanced section',initial.backup.open===false&&initial.backup.import?.visible===false&&initial.backup.export?.visible===false);
 check('Initial output and AI actions are unavailable until a source is prepared',initial.output?.disabled===true&&!initial.repairCard?.visible&&initial.instructions?.readOnly===true);
 await js('document.getElementById("fps-min").value="";document.getElementById("select-photo").click()');
 await waitFor('document.getElementById("photo-repair-card").hidden===false&&document.getElementById("ai-instructions").value.length>0&&!document.getElementById("select-photo").disabled');
 const expression=await snap('actual-expression-needs-ai'),firstCalls=(await js('window.__uiFixtureBridge.state()')).calls;
 check('Actual local MediaPipe analysis routes expression photo into AI workflow',evidence.requests.includes('/models/face_landmarker.task')&&firstCalls.some(call=>call.name==='markPhotoNeedsRepair'&&call.required)&&expression.workflow?.reason==='expression');
 check('Original photo remains visible with output blocked',expression.canvas.nonblackPixels/expression.canvas.pixelCount>.05&&expression.canvas.quantizedColors>20&&expression.drawCount>0&&expression.output?.disabled===true&&/原照|原照片/.test(expression.label?.text??''),{canvas:expression.canvas});
 check('Empty FPS input cannot prevent original display or end-of-preparation cleanup',await js('document.getElementById("fps-min").value===""&&!document.getElementById("select-photo").disabled&&document.getElementById("cancel-preparation").hidden'));
 await js('document.getElementById("fps-min").value="4"');
 check('AI instructions appear automatically before copying or exporting',expression.instructions?.readOnly&&expression.promptOpen===false&&expression.instructions.value.includes('EXPRESSION_TEST')&&firstCalls.some(call=>call.name==='getAssetInstructions')&&!firstCalls.some(call=>['copyInstructions','exportWorkPackage'].includes(call.name)));
 check('Three necessary AI actions are visible and enabled',expression.copy?.visible&&!expression.copy.disabled&&expression.attachments?.visible&&!expression.attachments.disabled&&expression.importAI?.visible&&!expression.importAI.disabled);
 check('Only the next AI step is an enabled primary action',expression.enabledPrimaryButtons.length===1&&expression.enabledPrimaryButtons[0]==='copy-instructions');
 await js('window.scrollTo(0,Math.max(0,document.querySelector(".photo-panel").offsetTop-16));new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
 const aiPaint=await snap('ai-next-step-and-original-viewport');check('AI next step and original photo share the visible viewport without saving the private portrait',aiPaint.label.visible&&aiPaint.copy.visible&&aiPaint.label.rect.y<aiPaint.viewport.height&&aiPaint.copy.rect.y<aiPaint.viewport.height&&aiPaint.label.rect.x<aiPaint.repairCard.rect.x,{viewport:aiPaint.viewport,label:aiPaint.label.rect,copy:aiPaint.copy.rect,card:aiPaint.repairCard.rect});
 await js('window.__uiFixtureBridge.setExportCancelled(true);document.getElementById("export-package").click()');
 await waitFor('window.__uiFixtureBridge.state().calls.some(call=>call.name==="exportWorkPackage"&&call.cancelled)');
 check('Cancelling attachment save does not copy instructions',!(await js('window.__uiFixtureBridge.state()')).calls.some(call=>call.name==='copyInstructions'));
 await js('window.__uiFixtureBridge.setExportCancelled(false);document.getElementById("copy-instructions").click();document.getElementById("export-package").click()');
 await waitFor('window.__uiFixtureBridge.state().calls.some(call=>call.name==="copyInstructions")&&window.__uiFixtureBridge.state().calls.some(call=>call.name==="exportWorkPackage"&&!call.cancelled)');
 const repairCount=firstCalls.filter(call=>call.name==='markPhotoNeedsRepair').length;
 await js('document.getElementById("import-package").click()');
 await waitFor('window.__uiFixtureBridge.state().calls.filter(call=>call.name==="markPhotoNeedsRepair").length>'+repairCount+'&&document.getElementById("ai-instructions").value.length>0&&!document.getElementById("select-photo").disabled');
 const imported=await snap('mock-ai-result-rechecked');
 check('AI import resumes actual source checks and cannot make still-smiling result output-ready',imported.output?.disabled===true&&imported.repairCard?.visible&&imported.instructions?.value.includes('EXPRESSION_TEST')&&imported.canvas.rgbaSha256===expression.canvas.rgbaSha256&&imported.workflow?.reason==='expression'&&!/動態已準備/.test(imported.assetStatus?.text??''));
 const beforeAlpha=(await js('window.__uiFixtureBridge.state()')).calls.filter(call=>call.name==='getAssetInstructions').length;
 await js('window.__uiFixtureBridge.setPhotoKind("alpha");document.getElementById("select-photo").click()');
 await waitFor('window.__uiFixtureBridge.state().calls.filter(call=>call.name==="getAssetInstructions").length>'+beforeAlpha+'&&document.getElementById("ai-instructions").value.includes("SOURCE_ALPHA_TEST")&&!document.getElementById("select-photo").disabled');
 const transparent=await snap('actual-transparent-background-needs-ai'),allCalls=(await js('window.__uiFixtureBridge.state()')).calls;
 check('Same actual preprocessing accepts transparent PNG then requests background assistance',transparent.repairCard?.visible&&transparent.output?.disabled===true&&transparent.workflow?.reason==='transparent-background'&&/去背|透明|背景/.test(transparent.repairReason?.text??'')&&allCalls.some(call=>call.name==='getAssetInstructions'&&call.hasAlpha===true));
 check('Transparent source replaces prior instructions and remains visible',transparent.instructions?.value.includes('SOURCE_ALPHA_TEST')&&!transparent.instructions.value.includes('EXPRESSION_TEST')&&transparent.canvas.nonblackPixels>0&&transparent.canvas.rgbaSha256!==expression.canvas.rgbaSha256&&/原照|原照片/.test(transparent.label?.text??''));
 check('All routes avoid forbidden output, mesh, device and renderer errors',transparent.mediaAttempts.length===0&&transparent.meshAttempts===0&&transparent.errors.length===0&&!allCalls.some(call=>call.forbidden),{errors:transparent.errors,forbiddenCalls:allCalls.filter(call=>call.forbidden)});
 check('Missing component plan exposes exact first-use download and disk disclosure',componentPlan.downloadBytes===789711373&&componentPlan.peakDiskBytes>=componentPlan.downloadBytes+componentPlan.expandedBytes&&transparent.componentPlan.text.includes(Math.ceil(componentPlan.downloadBytes/1e6)+' MB')&&transparent.componentPlan.text.includes((componentPlan.peakDiskBytes/1e9).toFixed(2)+' GB'),{plan:componentPlan,text:transparent.componentPlan.text});
 await js('window.__uiFixtureBridge.setPhotoKind("neutral");window.__uiFixtureBridge.holdCanonical();document.getElementById("select-photo").click()');
 await waitFor('window.__uiFixtureBridge.state().canonicalWaiting');
 const immediate=await snap('public-neutral-original-before-analysis');
 check('Public neutral original is drawn before the controlled canonical/analysis boundary completes',immediate.canvas.nonblackPixels/immediate.canvas.pixelCount>.05&&/原照|原照片/.test(immediate.label.text)&&!(await js('window.__uiFixtureBridge.state()')).calls.some(call=>call.name==='prepareMotion'));
 await js('window.__uiFixtureBridge.releaseCanonical()');
 await waitFor('!document.getElementById("local-preparation").hidden&&!document.getElementById("select-photo").disabled');
 const missing=await snap('neutral-awaiting-explicit-install'),missingCalls=(await js('window.__uiFixtureBridge.state()')).calls;
 check('Actual MP and segmentation stop at a disclosed explicit action without ML or installation',evidence.requests.includes('/models/selfie_multiclass_256x256.tflite')&&missing.localPreparation.visible&&!missing.prepareMotion.disabled&&/模型推論/.test(missing.localPreparation.text)&&/數十分鐘/.test(missing.localPreparation.text)&&/不會.*訓練/.test(missing.localPreparation.text)&&!missingCalls.some(call=>['prepareMotion','installComponents'].includes(call.name))&&missing.output.disabled);
 const neutralHash=missing.canvas.rgbaSha256;
 await js('document.getElementById("change-acceleration").click()');
 check('The photo card changes mode through the single shared selector',await js('document.getElementById("component-setup").open&&document.activeElement.id==="acceleration-mode"&&document.querySelectorAll("#acceleration-mode").length===1'));
 await js('document.getElementById("component-setup").open=false');

 await js('document.getElementById("prepare-motion").click()');await waitFor('window.__uiFixtureBridge.state().componentPending');
 const downloading=await snap('mock-component-download-initial');
 check('Explicit missing-component action starts indeterminate download UI, not ML',downloading.progress.visible&&!downloading.progress.hasValue&&downloading.progress.parentId==='motion-progress-slot'&&downloading.localPreparation.visible&&downloading.progress.eta.text==='正在估算剩餘時間'&&/已用/.test(downloading.progress.detail.text)&&!(await js('window.__uiFixtureBridge.state()')).calls.some(call=>call.name==='prepareMotion'));
 await js('window.__uiFixtureBridge.emitComponentProgress({phase:"bootstrap-download",message:"受控測試：正在下載元件，沒有實際下載",completedBytes:25494767,totalBytes:789711373})');
 const countedDownload=await snap('mock-component-byte-progress');
 check('Download bar uses supplied actual-byte fields rather than a timer percentage',countedDownload.progress.hasValue&&countedDownload.progress.value===25494767&&countedDownload.progress.max===789711373&&countedDownload.progress.detail.text.includes('790 MB'));
 await js('window.__uiFixtureBridge.emitComponentProgress({phase:"startup",message:"受控測試：正在載入元件",completedBytes:0,totalBytes:1})');
 const startupPhase=await snap('mock-component-startup-unknown-units');
 check('An unmeasured startup step is not labelled as one megabyte or a byte percentage',startupPhase.progress.visible&&!startupPhase.progress.hasValue&&startupPhase.progress.eta.text==='正在估算剩餘時間'&&!/MB|GB|0.*1/.test(startupPhase.progress.detail.text));
 await js('document.getElementById("cancel-components").click()');await waitFor('!window.__uiFixtureBridge.state().componentPending&&!document.getElementById("select-photo").disabled');
 const stoppedDownload=await snap('mock-download-cancelled'),missingBridge=await js('window.__uiFixtureBridge.state()');
 check('Cancelled component download retains original and does not chain into neural work',stoppedDownload.canvas.rgbaSha256===neutralHash&&stoppedDownload.output.disabled&&stoppedDownload.localPreparation.visible&&!missingBridge.calls.some(call=>call.name==='prepareMotion')&&missingBridge.calls.some(call=>call.name==='cancelComponents'));
 evidence.phaseBridges=[{phase:'missing-components',...missingBridge}];
 await js('document.getElementById("component-setup").open=true;document.getElementById("install-components").click()');await waitFor('window.__uiFixtureBridge.state().componentPending');
 await js('window.__uiFixtureBridge.completeComponents()');await waitFor('!window.__uiFixtureBridge.state().componentPending&&!document.getElementById("prepare-motion").disabled');
 const manualTopReady=await snap('mock-manual-top-install-after-local-cancel'),manualTopBridge=await js('window.__uiFixtureBridge.state()');
 check('Manual top installation after local cancellation clears all stale workflow and photo-card errors',/安裝完成|已備妥/.test(manualTopReady.componentStatus.text)&&manualTopReady.motionInstallStatus.text===''&&!/尚未完成|已取消|取消接續/.test(manualTopReady.workflow.text)&&manualTopReady.localPreparation.visible&&!manualTopReady.prepareMotion.disabled&&manualTopReady.output.disabled&&!manualTopBridge.calls.some(call=>call.name==='prepareMotion'));
 evidence.phaseBridges.push({phase:'manual-top-success-after-local-cancel',...manualTopBridge});
 await win.loadURL(origin+'/?fixture=missing-components-after-top-success');await waitFor('Boolean(window.__uiFixture)&&window.__uiFixtureBridge.state().calls.some(call=>call.name==="componentStatus")&&!document.getElementById("select-photo").disabled');
 await js('window.__uiFixtureBridge.setPhotoKind("neutral");document.getElementById("select-photo").click()');await waitFor('!document.getElementById("local-preparation").hidden&&!document.getElementById("select-photo").disabled');
 await js('window.__uiFixtureBridge.setComponentCancelOutcome("ready");document.getElementById("prepare-motion").click()');await waitFor('window.__uiFixtureBridge.state().componentPending');
 await js('document.getElementById("cancel-components").click()');await waitFor('!window.__uiFixtureBridge.state().componentPending&&!document.getElementById("select-photo").disabled');
 const lateSuccessCancel=await snap('mock-download-cancelled-after-publish'),lateSuccessBridge=await js('window.__uiFixtureBridge.state()');
 check('Cancelling an install that resolves ready still prevents automatic neural continuation',lateSuccessBridge.componentsReady===true&&lateSuccessBridge.calls.some(call=>call.name==='cancelComponents'&&call.returnedReady===true)&&!lateSuccessBridge.calls.some(call=>call.name==='prepareMotion')&&lateSuccessCancel.canvas.rgbaSha256===neutralHash&&lateSuccessCancel.output.disabled&&lateSuccessCancel.localPreparation.visible&&!lateSuccessCancel.progress.visible);
 evidence.phaseBridges.push({phase:'cancel-after-publish-late-success',...lateSuccessBridge});
 await js('window.__uiFixtureBridge.setComponentCancelOutcome("reject")');
 componentsReady=true;await win.loadURL(origin+'/?fixture=components-ready');await waitFor('Boolean(window.__uiFixture)&&document.querySelectorAll("#shortcut-settings input").length===5&&window.__uiFixtureBridge.state().calls.some(call=>call.name==="componentStatus")');
 await js('window.__uiFixtureBridge.setPhotoKind("neutral");window.__uiFixtureBridge.holdCanonical();document.getElementById("select-photo").click()');await waitFor('window.__uiFixtureBridge.state().canonicalWaiting');
 const readyOriginal=await snap('ready-components-original-before-analysis');check('Ready components still do not start ML while accepting the original',readyOriginal.canvas.nonblackPixels>0&&!(await js('window.__uiFixtureBridge.state()')).calls.some(call=>call.name==='prepareMotion'));
 await js('window.__uiFixtureBridge.releaseCanonical()');await waitFor('!document.getElementById("local-preparation").hidden&&!document.getElementById("select-photo").disabled');
 const neutralReady=await snap('neutral-ready-for-explicit-motion');check('Ready-components workflow exposes the cost before ML',neutralReady.localPreparation.visible&&!neutralReady.prepareMotion.disabled&&/CPU.*製作動態/.test(neutralReady.prepareMotion.text)&&/數十分鐘/.test(neutralReady.localPreparation.text)&&!(await js('window.__uiFixtureBridge.state()')).calls.some(call=>['prepareMotion','installComponents'].includes(call.name)));
 await js('document.getElementById("prepare-motion").click()');await waitFor('window.__uiFixtureBridge.state().motionPending');
 const loading=await snap('mock-motion-loading-indeterminate');check('Explicit motion action initially has no invented percentage',loading.progress.visible&&!loading.progress.hasValue&&/載入|模型/.test(loading.progress.title.text)&&loading.progress.eta.text==='正在估算剩餘時間'&&loading.output.disabled);
 await js('window.__uiFixtureBridge.emitMotionProgress({stage:"rendering",message:"受控測試：正在製作人物動態（未執行模型）",completed:12,total:196,frame:11,progress:12/196,estimatedRemainingSeconds:125})');
 const countedMotion=await snap('mock-motion-real-field-counts');check('Motion uses the supplied 12/196 fields with worker ETA primary and elapsed secondary',countedMotion.progress.hasValue&&countedMotion.progress.value===12&&countedMotion.progress.max===196&&/12.*196/.test(countedMotion.progress.detail.text)&&/已用/.test(countedMotion.progress.detail.text)&&!countedMotion.progress.detail.text.includes('剩餘')&&countedMotion.progress.eta.text==='此階段預估剩餘約 2 分 5 秒');
 check('Remaining time has stronger type than elapsed and follows the meter before secondary details',countedMotion.progress.eta.visible&&countedMotion.progress.emphasis.etaFontPx===16&&countedMotion.progress.emphasis.etaWeight>=600&&countedMotion.progress.emphasis.detailFontPx===13&&countedMotion.progress.emphasis.meterPrecedesEta&&countedMotion.progress.emphasis.etaPrecedesDetail);
 await js('new Promise(resolve=>setTimeout(resolve,16500))');
 const stalled=await snap('mock-motion-stall-warning');check('A real fifteen-second reporting pause invalidates the ETA and keeps a continue-or-cancel explanation',/正在重新估算剩餘時間/.test(stalled.progress.eta.text)&&/尚未收到新進度/.test(stalled.progress.detail.text)&&/取消/.test(stalled.progress.detail.text)&&/已用/.test(stalled.progress.detail.text));
 check('CPU motion progress remains with the visible working card and its action',stalled.localPreparation.visible&&stalled.progress.parentId==='motion-progress-slot'&&inside(stalled.progress.panel,stalled.localPreparation)&&!stalled.prepareMotion.visible&&inside(stalled.cancelMotion,stalled.progress.panel));
 await js('window.__uiFixtureBridge.emitMotionProgress({stage:"rendering",message:"Controlled expiry ETA, not actual inference",completed:13,total:196,frame:12,progress:13/196,estimatedRemainingSeconds:5})');
 await js('new Promise(resolve=>setTimeout(resolve,6100))');
 const expired=await snap('mock-worker-eta-expired');check('An expired worker estimate requests re-estimation rather than pretending to finish',/正在重新估算剩餘時間/.test(expired.progress.eta.text)&&!expired.progress.eta.text.includes('0 秒')&&expired.progress.value===13&&expired.output.disabled);
 await js('document.getElementById("cancel-preparation").click()');await waitFor('!window.__uiFixtureBridge.state().motionPending&&!document.getElementById("select-photo").disabled');
 const cancelled=await snap('mock-motion-cancelled'),readyBridge=await js('window.__uiFixtureBridge.state()');
 check('Cancelling mock ML retains the same original without enabling output',cancelled.canvas.rgbaSha256===neutralHash&&cancelled.output.disabled&&cancelled.localPreparation.visible&&!cancelled.progress.visible&&readyBridge.calls.some(call=>call.name==='cancelMotion')&&!readyBridge.calls.some(call=>['setAvatar','startOutput','installComponents'].includes(call.name)));
 check('Positive routes remain hidden, device-free and explicitly mocked',!win.isVisible()&&cancelled.errors.length===0&&cancelled.mediaAttempts.length===0&&cancelled.meshAttempts===0&&!readyBridge.calls.some(call=>call.forbidden));
 evidence.phaseBridges.push({phase:'components-ready',...readyBridge});
 evidence.bridge={calls:readyBridge.calls};
 // AMD-only is a renderer contract mock, never an actual hardware query or alternative acceleration engine.
 componentsReady=false;gpuAvailable=false;amdOnly=true;await win.loadURL(origin+'/?fixture=amd-only');await waitFor('Boolean(window.__uiFixture)&&window.__uiFixtureBridge.state().calls.some(call=>call.name==="componentStatus")&&!document.getElementById("select-photo").disabled');
 await js('window.__uiFixtureBridge.setPhotoKind("neutral");document.getElementById("select-photo").click()');await waitFor('!document.getElementById("local-preparation").hidden&&!document.getElementById("select-photo").disabled');
 const amd=await snap('mock-amd-only-photo-card'),amdBridge=await js('window.__uiFixtureBridge.state()');
 check('AMD-only hardware keeps NVIDIA unavailable and explains the CPU fallback on the photo card',amd.acceleration.mode.value==='cpu'&&amd.acceleration.options.some(option=>option.value==='cuda'&&option.disabled&&/NVIDIA/.test(option.text)&&/無相容/.test(option.text))&&/AMD/.test(amd.acceleration.status.text)&&/AMD/.test(amd.acceleration.note.text)&&/不支援/.test(amd.acceleration.note.text)&&/數十分鐘|較慢/.test(amd.acceleration.note.text)&&amd.localPreparation.visible&&!amd.prepareMotion.disabled&&amd.output.disabled&&!amdBridge.calls.some(call=>['installComponents','prepareMotion'].includes(call.name)));
 evidence.phaseBridges.push({phase:'amd-only-photo-explanation-mock',...amdBridge});amdOnly=false;
 // A separate explicit mock GPU scenario; no real hardware query, download or inference.
 componentsReady=false;gpuAvailable=true;await win.loadURL(origin+'/?fixture=gpu-available');await waitFor('Boolean(window.__uiFixture)&&window.__uiFixtureBridge.state().calls.some(call=>call.name==="componentStatus")&&!document.getElementById("acceleration-mode").disabled');
 const gpuInitial=await snap('mock-rtx2080-available-cpu-selected');
 check('Available RTX 2080 is a selectable mock option while initial CPU preference is preserved',gpuInitial.acceleration.mode.value==='cpu'&&gpuInitial.acceleration.options.some(option=>option.value==='cuda'&&!option.disabled&&/RTX 2080/.test(option.text))&&!gpuInitial.acceleration.options.some(option=>option.value==='cpu'&&option.disabled));
 await js('document.getElementById("component-setup").open=true;window.__uiFixtureBridge.holdAcceleration();const mode=document.getElementById("acceleration-mode");mode.value="cuda";mode.dispatchEvent(new Event("change",{bubbles:true}))');
 await waitFor('window.__uiFixtureBridge.state().accelerationPending');
 const switching=await snap('mock-acceleration-change-pending'),beforeSwitch=(await js('window.__uiFixtureBridge.state()')).calls;
 await js('document.getElementById("install-components").click();document.getElementById("prepare-motion").click()');
 check('A pending mode change disables selector and both start actions without a worker call',switching.acceleration.mode.disabled&&switching.acceleration.changeMode.disabled&&switching.installComponents.disabled&&switching.prepareMotion.disabled&&!(await js('window.__uiFixtureBridge.state()')).calls.some(call=>['installComponents','prepareMotion'].includes(call.name)));
 await js('window.__uiFixtureBridge.releaseAcceleration()');await waitFor('!window.__uiFixtureBridge.state().accelerationPending&&!document.getElementById("acceleration-mode").disabled&&document.getElementById("acceleration-mode").value==="cuda"');
 const gpuSelected=await snap('mock-gpu-plan-selected');
 check('GPU selection discloses its own fixture full-download and disk plan',gpuSelected.componentPlan.text.includes('3.28 GB')&&gpuSelected.componentPlan.text.includes('5.84 GB')&&gpuSelected.componentPlan.text.includes('9.13 GB')&&/3.28 GB/.test(gpuSelected.installComponents.text),{fixtureOnlyPlan:gpuPlan});
 await js('document.getElementById("install-components").click()');await waitFor('window.__uiFixtureBridge.state().componentPending');
 await js('window.__uiFixtureBridge.emitComponentProgress({phase:"download",message:"torch-2.0.1+cu118-cp311-cp311-win_amd64.whl",completedBytes:1000000000,totalBytes:3284885731})');
 const rateBaseline=await snap('mock-gpu-download-rate-baseline');check('A first download sample has no invented transfer ETA',rateBaseline.progress.eta.text==='正在估算剩餘時間'&&/已用/.test(rateBaseline.progress.detail.text));
 const rateWaitMs=await js('new Promise(resolve=>{const start=performance.now();setTimeout(()=>resolve(performance.now()-start),2100)})');
 await js('window.__uiFixtureBridge.emitComponentProgress({phase:"download",message:"torch-2.0.1+cu118-cp311-cp311-win_amd64.whl",completedBytes:1100000000,totalBytes:3284885731})');
 const topInstall=await snap('mock-gpu-top-install-progress');
 check('Top install progress sits above its action with cancellation in the same component group',topInstall.progress.parentId==='component-progress-slot'&&topInstall.progress.visible&&adjacent(topInstall.progress.panel,topInstall.installComponents,'above')&&inside(topInstall.cancelComponents,topInstall.progress.panel)&&topInstall.cancelComponents.visible&&topInstall.acceleration.mode.disabled&&topInstall.acceleration.changeMode.disabled);
 check('Component progress has one readable stage and raw wheel text only inside diagnostics',topInstall.progress.panelCount===1&&topInstall.progress.titleOccurrences===1&&/顯示卡/.test(topInstall.progress.title.text)&&topInstall.rawTechnicalOutsideDiagnostics.length===0&&topInstall.visibleRawTechnical.length===0&&/torch.*\.whl/.test(topInstall.diagnostic.text));
 check('Download ETA uses measured byte growth across at least two real elapsed seconds',rateWaitMs>=2000&&topInstall.progress.eta.text.startsWith('此階段預估剩餘約 ')&&topInstall.progress.value===1100000000&&/已用/.test(topInstall.progress.detail.text)&&!topInstall.progress.detail.text.includes('剩餘'),{measuredWaitMs:rateWaitMs,firstCompletedBytes:1000000000,secondCompletedBytes:1100000000,totalBytes:3284885731,actualNetwork:false});
 const versionedTopImage=await screenshot('ui-components.png');check('The installation screenshot includes the visible version and build badge',onScreen(versionedTopImage.buildBadge,versionedTopImage.viewport));
 await js('window.__uiFixtureBridge.emitComponentProgress({phase:"download",message:"沿用已驗證的相同運算元件",completedBytes:1200000000,totalBytes:3284885731})');
 const reused=await snap('mock-gpu-download-cache-reuse');check('Verified cached content resets a prior measured ETA instead of inventing transfer speed',reused.progress.eta.text==='正在估算剩餘時間'&&reused.progress.value===1200000000);
 await js('window.__uiFixtureBridge.emitComponentProgress({phase:"download",message:"受控下載增量，沒有實際網路",completedBytes:1300000000,totalBytes:3284885731})');
 await js('new Promise(resolve=>setTimeout(resolve,2100))');
 await js('window.__uiFixtureBridge.emitComponentProgress({phase:"download",message:"受控下載增量，沒有實際網路",completedBytes:1400000000,totalBytes:3284885731})');
 const resumedRate=await snap('mock-gpu-download-rate-resumed');check('Fresh measured transfer can estimate again after cached content reset',resumedRate.progress.eta.text.startsWith('此階段預估剩餘約 '));
 await js('window.__uiFixtureBridge.emitComponentProgress({phase:"gpu-probe",message:"controlled GPU probe 0/1, not actual hardware",completedBytes:0,totalBytes:1})');
 const gpuProbe=await snap('mock-gpu-unmeasured-probe');
 check('An unknown GPU probe 0/1 remains indeterminate and never becomes megabytes',gpuProbe.progress.visible&&!gpuProbe.progress.hasValue&&gpuProbe.progress.eta.text==='正在估算剩餘時間'&&!/MB|GB|0.*1/.test(gpuProbe.progress.detail.text));
 await js('window.__uiFixtureBridge.holdComponentCancellation();document.getElementById("cancel-components").click()');await waitFor('window.__uiFixtureBridge.state().componentCancelWaiting');
 const topCancel=await snap('mock-gpu-top-cancel-pending');
 check('Top cancellation stays beside the same component action until the mock job ends',topCancel.progress.parentId==='component-progress-slot'&&topCancel.progress.visible&&topCancel.cancelComponents.visible&&topCancel.cancelComponents.disabled&&/取消/.test(topCancel.progress.title.text));
 await js('window.__uiFixtureBridge.releaseComponentCancellation()');await waitFor('!window.__uiFixtureBridge.state().componentPending&&!document.getElementById("select-photo").disabled');
 check('Cancelling standalone GPU installation never chains into ML',!(await js('window.__uiFixtureBridge.state()')).calls.some(call=>call.name==='prepareMotion'));
 await js('document.getElementById("component-setup").open=false;window.__uiFixtureBridge.setPhotoKind("neutral");document.getElementById("select-photo").click()');await waitFor('!document.getElementById("local-preparation").hidden&&!document.getElementById("select-photo").disabled');
 const gpuPhoto=await snap('mock-gpu-photo-awaiting-explicit-motion');
 check('Photo card identifies GPU and full fixture cold-plan costs before work',gpuPhoto.localPreparation.visible&&/RTX 2080/.test(gpuPhoto.acceleration.note.text)&&/3.28\s*GB/.test(gpuPhoto.acceleration.note.text)&&/9.13\s*GB/.test(gpuPhoto.acceleration.note.text)&&!gpuPhoto.prepareMotion.disabled);
 await js('document.getElementById("prepare-motion").click()');await waitFor('window.__uiFixtureBridge.state().componentPending');
 await js('window.__uiFixtureBridge.emitComponentProgress({phase:"download",message:"torch-2.0.1+cu118-cp311-cp311-win_amd64.whl",completedBytes:1000000000,totalBytes:3284885731})');
 const lowerInstall=await snap('mock-gpu-photo-install-progress');
 check('Photo-triggered GPU installation leaves the working card visible with adjacent progress and cancellation',lowerInstall.localPreparation.visible&&lowerInstall.progress.visible&&lowerInstall.progress.parentId==='motion-progress-slot'&&inside(lowerInstall.progress.panel,lowerInstall.localPreparation)&&!lowerInstall.prepareMotion.visible&&inside(lowerInstall.cancelComponents,lowerInstall.progress.panel)&&lowerInstall.acceleration.mode.disabled&&lowerInstall.rawTechnicalOutsideDiagnostics.length===0&&lowerInstall.progress.titleOccurrences===1);
 await js('window.__uiFixtureBridge.failComponents("下載運算元件時連線中斷。請確認網路穩定後重試；已下載並通過驗證的元件會重用，不必全部重抓。")');
 await waitFor('!window.__uiFixtureBridge.state().componentPending&&!document.getElementById("prepare-motion").disabled');
 const rejectedInstall=await snap('mock-gpu-install-rejected-sanitized');
 check('Failed local-card installation shows a human cause and restores retry without output or raw paths',rejectedInstall.localPreparation.visible&&rejectedInstall.motionInstallStatus.visible&&/連線中斷/.test(rejectedInstall.motionInstallStatus.text)&&/重試/.test(rejectedInstall.motionInstallStatus.text)&&!rejectedInstall.prepareMotion.disabled&&!rejectedInstall.acceleration.mode.disabled&&!rejectedInstall.acceleration.changeMode.disabled&&rejectedInstall.output.disabled&&!rejectedInstall.progress.visible&&!rejectedInstall.cancelComponents.visible&&rejectedInstall.rawTechnicalOutsideDiagnostics.length===0&&rejectedInstall.visibleRawTechnical.length===0&&!/[A-Za-z]:[\\/]|\.whl/.test(rejectedInstall.motionInstallStatus.text));
 await js('document.getElementById("prepare-motion").scrollIntoView({block:"nearest",behavior:"instant"})');const retryViewport=await snap('mock-gpu-error-retry-viewport');check('Failure reason and retry action share the visible local card',onScreen(retryViewport.motionInstallStatus,retryViewport.viewport)&&onScreen(retryViewport.prepareMotion,retryViewport.viewport));await screenshot('ui-error.png');
 await js('document.getElementById("prepare-motion").click()');await waitFor('window.__uiFixtureBridge.state().componentPending');
 const retryingInstall=await snap('mock-gpu-install-retrying-same-card');
 check('Retry clears the previous failure and keeps cancellation in the same local card',retryingInstall.localPreparation.visible&&retryingInstall.motionInstallStatus.text===''&&retryingInstall.progress.visible&&retryingInstall.progress.parentId==='motion-progress-slot'&&retryingInstall.cancelComponents.visible&&retryingInstall.acceleration.mode.disabled&&retryingInstall.acceleration.changeMode.disabled);
 await js('window.__uiFixtureBridge.completeComponents()');await waitFor('window.__uiFixtureBridge.state().motionPending');
 const gpuLoading=await snap('mock-gpu-photo-motion-loading');
 check('Successful retry synchronizes the completed component status and clears failed-workflow and local errors',/安裝完成|已備妥/.test(gpuLoading.componentStatus.text)&&gpuLoading.motionInstallStatus.text===''&&!/尚未完成/.test(gpuLoading.workflow.text));
 check('Explicit combined action continues to a pending mock GPU worker in the same card',gpuLoading.localPreparation.visible&&gpuLoading.progress.parentId==='motion-progress-slot'&&gpuLoading.progress.visible&&!gpuLoading.progress.hasValue&&/RTX 2080/.test(gpuLoading.acceleration.note.text)&&(await js('window.__uiFixtureBridge.state()')).calls.some(call=>call.name==='prepareMotion'&&call.mode==='cuda'&&!call.neuralInference));
 await js('window.__uiFixtureBridge.emitMotionProgress({stage:"source-cache",message:"raw source-cache worker event",progress:0.02})');
 const features=await snap('mock-gpu-motion-feature-stage');
 check('Feature stage uses readable text rather than its raw worker identifier',/特徵|整理/.test(features.progress.title.text)&&!features.progress.title.text.includes('source-cache')&&features.progress.titleOccurrences===1);
 await js('window.__uiFixtureBridge.emitMotionProgress({stage:"rendering",message:"raw render worker event",completed:12,total:196,frame:11,progress:12/196,estimatedRemainingSeconds:125})');
 const gpuMotion=await snap('mock-gpu-motion-counts');
 check('GPU mock render counters and action remain together without duplicate stage text',gpuMotion.progress.value===12&&gpuMotion.progress.max===196&&gpuMotion.progress.parentId==='motion-progress-slot'&&gpuMotion.localPreparation.visible&&inside(gpuMotion.progress.panel,gpuMotion.localPreparation)&&gpuMotion.cancelMotion.visible&&gpuMotion.progress.titleOccurrences===1&&gpuMotion.visibleRawTechnical.length===0&&gpuMotion.output.disabled&&gpuMotion.acceleration.changeMode.disabled);
 check('GPU worker ETA is prominent while counts and elapsed stay secondary',gpuMotion.progress.eta.text==='此階段預估剩餘約 2 分 5 秒'&&/12.*196/.test(gpuMotion.progress.detail.text)&&/已用/.test(gpuMotion.progress.detail.text)&&!gpuMotion.progress.detail.text.includes('剩餘')&&gpuMotion.progress.emphasis.etaFontPx>gpuMotion.progress.emphasis.detailFontPx);
 const gpuPaint=await screenshot('ui-progress.png');
 check('GPU motion progress and cancellation are both inside the visible screenshot',onScreen(gpuPaint.progress.panel,gpuPaint.viewport)&&onScreen(gpuPaint.cancelMotion,gpuPaint.viewport));
 await js('window.__uiFixtureBridge.holdMotionCancellation();document.getElementById("cancel-preparation").click()');await waitFor('window.__uiFixtureBridge.state().motionCancelWaiting');
 const lowerCancel=await snap('mock-gpu-motion-cancel-pending');
 check('Motion cancellation remains in the same visible card until the mock worker stops',lowerCancel.localPreparation.visible&&lowerCancel.progress.parentId==='motion-progress-slot'&&lowerCancel.progress.visible&&lowerCancel.cancelMotion.visible&&inside(lowerCancel.cancelMotion,lowerCancel.progress.panel)&&/取消/.test(lowerCancel.progress.title.text));
 await js('window.__uiFixtureBridge.releaseMotionCancellation()');await waitFor('!window.__uiFixtureBridge.state().motionPending&&!document.getElementById("select-photo").disabled');
 const gpuCancelled=await snap('mock-gpu-motion-cancelled'),gpuBridge=await js('window.__uiFixtureBridge.state()');
 check('GPU mock cancellation preserves original and cannot enable output or reach real ML',gpuCancelled.canvas.rgbaSha256===neutralHash&&gpuCancelled.localPreparation.visible&&gpuCancelled.output.disabled&&!gpuCancelled.progress.visible&&gpuCancelled.errors.length===0&&!gpuBridge.calls.some(call=>call.forbidden)&&gpuBridge.calls.filter(call=>call.name==='installComponents').every(call=>call.mode==='cuda'&&call.downloadExecuted===false));
 evidence.phaseBridges.push({phase:'gpu-selection-progress-cancel-mock',...gpuBridge});
 evidence.bridge={calls:gpuBridge.calls};

 // Actual pre-generated public speaking pixels; only action/shortcut transport is mocked.
 await js('localStorage.setItem("shortcuts",JSON.stringify({nod:"Control+Q","look-left":"Alt+W","look-right":"Control+Shift+E",neutral:"Control+R"}))');
 restoredBundle=speakingBank;componentsReady=false;gpuAvailable=false;amdOnly=false;await win.loadURL(origin+'/?fixture=speaking-ready');await waitFor('Boolean(window.__uiFixture)&&document.querySelectorAll("#shortcut-settings input").length===5&&!document.getElementById("output").disabled&&!document.getElementById("talk-action").disabled');
 const speakingReady=await snap('actual-speaking-bank-restored');
 check('The fifth action restores a ready talking bank without downloading or running ML',speakingReady.speaking.shortcutCount===5&&speakingReady.speaking.label.text==='開始說話'&&speakingReady.speaking.pressed==='false'&&/手動/.test(speakingReady.speaking.status.text)&&/沒有聲音同步/.test(speakingReady.speaking.status.text)&&speakingReady.canvas.nonblackPixels>0);
 const restoredMapping=(await js('window.__uiFixtureBridge.state()')).registeredShortcut;
 check('Four legacy custom shortcuts survive while talk gets its fifth portable default',restoredMapping&&Object.keys(restoredMapping).length===5&&restoredMapping.nod==='Control+Q'&&restoredMapping['look-left']==='Alt+W'&&restoredMapping['look-right']==='Control+Shift+E'&&restoredMapping.neutral==='Control+R'&&restoredMapping.talk==='Control+Alt+5'&&speakingReady.speaking.shortcut.value==='Ctrl + Alt + 5');
 await js('document.getElementById("talk-action").click()');await waitFor('document.getElementById("talk-action").getAttribute("aria-pressed")==="true"');
 const speakingActive=await snap('talk-button-active');check('Manual talk clearly changes to stop with pressed and active state',speakingActive.speaking.label.text==='停止說話'&&speakingActive.speaking.active===true&&/嘴型播放中/.test(speakingActive.speaking.status.text));
 await js('document.getElementById("talk-action").click()');await waitFor('document.getElementById("talk-action").getAttribute("aria-pressed")==="false"');
 const speakingStopped=await snap('talk-button-stopped');check('Clicking stop restores the neutral control state',speakingStopped.speaking.label.text==='開始說話'&&!speakingStopped.speaking.active);
 await js('document.dispatchEvent(new KeyboardEvent("keydown",{key:"5",bubbles:true}))');await waitFor('document.getElementById("talk-action").getAttribute("aria-pressed")==="true"');
 await js('document.dispatchEvent(new KeyboardEvent("keydown",{key:"4",bubbles:true}))');await waitFor('document.getElementById("talk-action").getAttribute("aria-pressed")==="false"');
 check('Local 5 toggles talk and local 4 explicitly returns to neutral',(await js('window.__uiFixtureBridge.state()')).calls.slice(-2).map(call=>call.action).join(',')==='talk,neutral');
 await js('document.getElementById("global-enabled").checked=true;document.getElementById("shortcut-talk").focus()');await waitFor('window.__uiFixtureBridge.state().registeredShortcut===null');
 const recordBefore=await js('window.__uiFixtureBridge.state().calls.filter(call=>call.name==="action").length');
 await js('document.getElementById("shortcut-talk").dispatchEvent(new KeyboardEvent("keydown",{key:"7",code:"Digit7",ctrlKey:true,altKey:true,bubbles:true}));document.getElementById("shortcut-talk").blur()');await waitFor('window.__uiFixtureBridge.state().registeredShortcut?.talk==="Control+Alt+7"');
 const recordedTalk=await snap('talk-shortcut-recorded');
 check('Talk shortcut recording disables mocked globals and restores a readable binding without triggering talk',recordedTalk.speaking.shortcut.readOnly&&recordedTalk.speaking.shortcut.value==='Ctrl + Alt + 7'&&recordedTalk.speaking.pressed==='false'&&await js('window.__uiFixtureBridge.state().calls.filter(call=>call.name==="action").length')===recordBefore&&await js('JSON.parse(localStorage.getItem("shortcuts")).talk')==='Control+Alt+7');
 await js('window.__uiFixtureBridge.triggerShortcut("talk")');await waitFor('document.getElementById("talk-action").getAttribute("aria-pressed")==="true"');
 await js('window.__uiFixtureBridge.triggerShortcut("neutral")');await waitFor('document.getElementById("talk-action").getAttribute("aria-pressed")==="false"');
 const speakingBridge=await js('window.__uiFixtureBridge.state()');check('Controlled shortcut delivery starts and stops speaking without OS registration, media or model calls',speakingBridge.calls.filter(call=>call.name==='mockShortcut').map(call=>call.action).join(',')==='talk,neutral'&&!speakingBridge.calls.some(call=>call.forbidden||['prepareMotion','installComponents','startOutput'].includes(call.name))&&(await snap('speaking-no-media')).mediaAttempts.length===0);evidence.phaseBridges.push({phase:'actual-speaking-bank-controlled-actions',...speakingBridge});
 restoredBundle=legacyBank;componentsReady=false;await win.loadURL(origin+'/?fixture=legacy-four-clip-supplement');await waitFor('Boolean(window.__uiFixture)&&!document.getElementById("talk-action").disabled&&!document.getElementById("output").disabled');
 const legacyReady=await snap('legacy-four-clip-restored');check('An old four-clip bank offers a clearly named speaking supplement',legacyReady.speaking.label.text==='補上說話動態'&&legacyReady.speaking.pressed==='false'&&/原本動作會保留/.test(legacyReady.speaking.status.text));
 await js('document.getElementById("talk-action").click()');await waitFor('!document.getElementById("local-preparation").hidden&&!document.getElementById("select-photo").disabled');
 const legacyPending=await snap('legacy-supplement-awaits-explicit-components'),legacyPendingBridge=await js('window.__uiFixtureBridge.state()');
 check('Legacy supplement keeps the same source and asks for explicit component installation before any ML',legacyPending.localPreparation.visible&&!legacyPending.prepareMotion.disabled&&legacyPending.output.disabled&&/補上說話/.test(legacyPending.workflow.text)&&!legacyPendingBridge.calls.some(call=>['installComponents','prepareMotion'].includes(call.name))&&legacyPendingBridge.calls.filter(call=>call.name==='saveCanonical').at(-1)?.hash===legacyBank.manifest.source.source_sha256);
 await js('document.getElementById("prepare-motion").click()');await waitFor('window.__uiFixtureBridge.state().componentPending');
 const legacyInstalling=await snap('legacy-supplement-explicit-install');check('Legacy supplement starts installation only after the explicit photo-card action',legacyInstalling.progress.parentId==='motion-progress-slot'&&legacyInstalling.cancelComponents.visible&&!(await js('window.__uiFixtureBridge.state()')).calls.some(call=>call.name==='prepareMotion'));
 await js('document.getElementById("cancel-components").click()');await waitFor('!window.__uiFixtureBridge.state().componentPending&&!document.getElementById("select-photo").disabled');
 const legacyCancelled=await snap('legacy-supplement-cancelled'),legacyBridge=await js('window.__uiFixtureBridge.state()');check('Cancelling a legacy supplement preserves its photo without generating or starting camera output',legacyCancelled.canvas.nonblackPixels>0&&legacyCancelled.output.disabled&&legacyCancelled.localPreparation.visible&&legacyCancelled.mediaAttempts.length===0&&!legacyBridge.calls.some(call=>call.forbidden||['prepareMotion','startOutput'].includes(call.name)));evidence.phaseBridges.push({phase:'legacy-speaking-supplement-explicit-install-only',...legacyBridge});
 check('Speaking core library stayed unchanged during the frozen fixture',sha(await fs.readFile(coreSource))===evidence.speakingBank.librarySourceSha256);

 check('External attempts are denied; only known system injection and background-sync checks may occur',evidence.blockedRequests.every(request=>request.cancelled&&request.category==='system-AdGuard-injection')&&evidence.permissions.every(permission=>permission.check&&permission.permission==='background-sync'),{blocked:evidence.blockedRequests,permissions:evidence.permissions});
 evidence.negativeRouteBridge={calls:allCalls};
 for(const file of evidence.build)check('Built input unchanged: '+file.file,sha(await fs.readFile(path.join(root,file.file)))===file.sha256);
 check('Only three bounded UI screenshots precede the small JSON evidence',(await fs.readdir(out)).sort().join(',')==='ui-components.png,ui-error.png,ui-progress.png'&&evidence.screenshots.length===3&&screenshotBytes<1_000_000,{screenshotBytes});
 evidence.status='passed';evidence.finishedAt=new Date().toISOString();
 evidence.limitations=['Speaking controls play an existing strictly pixel-validated public bank, with only talk/neutral transport and shortcut registration mocked; this fixture does not assess naturalness, audio synchronization, real OS hotkeys or output-window continuity. The legacy four-clip supplement test stops at explicit install/cancel and runs no new model inference.','Actual compiled renderer and actual local MediaPipe expression analysis, but a mocked main-process bridge; this does not prove product IPC, exported ZIP validation, clipboard contents, AI quality, native camera or Webex.','Transparent test uses a locally generated shape, not a person. It checks the actual transparent-background reason and background workflow; it does not validate subject extraction or background realism.','AI import intentionally returns the original expression photo. It tests continuing the workflow and keeping output blocked, not a successful AI correction.','Only three named offscreen UI screenshots (aggregate below 1 MB) are written; no original portraits, bundled source or dist copies. The launcher removes only its dedicated temporary profile after path/reparse inspection.','Positive source analysis uses actual local MediaPipe and segmentation. Neural preparation and component download stay pending mocks; progress is deliberately supplied through the real typed fields, not actual model work or network transfer.','AMD/NVIDIA availability, Radeon RX 7800 XT and RTX 2080 identities, selected plan sizes, installation and worker progress are controlled mocks, not real GPU/device/download evidence. GPU installed/peak fixture bounds are not a production manifest.','Original-first analysis uses a controlled bridge pause at saveCanonical; the fifteen-second stalled-progress check uses actual elapsed time. No product main, native hotkey or media-device acceptance is claimed.'];
}
app.whenReady().then(async()=>{
 try{await main();}
 catch(error){
  evidence.status='failed';evidence.error=String(error.stack??error).slice(0,6000);process.exitCode=1;
  if(win&&!win.isDestroyed()){try{evidence.failureSnapshot=await js('window.__uiFixture.snapshot()');evidence.bridge=await js('window.__uiFixtureBridge.state()');}catch{}}
 }finally{
  let evidenceBytes=0;
  try{
   await fs.mkdir(out,{recursive:true});
   const json=JSON.stringify(evidence,null,2)+'\n';evidenceBytes=Buffer.byteLength(json);
   if(evidenceBytes>2*1024*1024)throw new Error('Fixture evidence bound exceeded');
   await fs.writeFile(path.join(out,'evidence.json'),json);
  }catch(error){process.exitCode=1;console.error('Could not write bounded fixture evidence: '+String(error.message??error));}
  finally{
   if(win&&!win.isDestroyed())win.destroy();
   if(server)server.close();
   console.log(JSON.stringify({status:process.exitCode?'failed':evidence.status,checks:evidence.checks.length,failed:evidence.checks.filter(check=>!check.passed),evidence:path.join(out,'evidence.json'),evidenceBytes,error:evidence.error}));
   app.exit(process.exitCode??0);
  }
 }
});
