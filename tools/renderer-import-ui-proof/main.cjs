/* A fresh, hidden Electron harness. Does not import product main, preload, helper, or camera modules. */
const {app,BrowserWindow,ipcMain,nativeImage}=require('electron');
const fs=require('node:fs/promises'),path=require('node:path'),http=require('node:http'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'),out=path.resolve(process.argv[2]??''),photoPath=path.resolve(process.argv[3]??'');
const allowed=path.join(root,'artifacts/local/renderer-import-ui-proof');
if(!out.startsWith(allowed+path.sep)||require('node:fs').existsSync(out))throw new Error('Fresh ignored evidence directory required');
app.on('window-all-closed',()=>{}); // Fixture intentionally replaces its hidden window before explicit app.exit().
app.disableHardwareAcceleration();app.setPath('userData',path.join(out,'profile'));
const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const evidence={schemaVersion:1,status:'running',kind:'actual-built-renderer-local-photo-import-ui',startedAt:new Date().toISOString(),checks:[],build:[],requests:[],blockedRequests:[],permissions:[],consoleErrors:[],snapshots:[],
 boundaries:{productMainLoaded:false,productPreloadLoaded:false,productAppLaunched:false,visibleWindows:false,desktopInput:false,photoUploaded:false,physicalCameraOpened:false,virtualCameraOpened:false,microphoneOpened:false,webexOpened:false,nativeOutputAPIs:'mock-only',clipboard:'mock-only',fileDialogs:'mock-only',hardwareAcceleration:false,offscreenSoftwarePaint:true,network:'exact local server origin only; blob/data allowed'}};
let win,server,canonical,activeScenario='photo';
function check(name,condition,details={}){evidence.checks.push({name,passed:Boolean(condition),...details});assert(condition,name);}
async function js(code){return win.webContents.executeJavaScript(code);}
async function waitFor(expression,seconds=60){const deadline=Date.now()+seconds*1000;while(Date.now()<deadline){if(await js(expression))return;await new Promise(resolve=>setTimeout(resolve,40));}throw new Error('Fixture wait timeout: '+expression+'; '+await js('document.getElementById("preparation").textContent'));}
async function paintScreenshot(name){
 await js('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
 const image=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>{win.webContents.removeListener('paint',paint);reject(new Error('Offscreen full-frame repaint timeout'));},10000);const paint=(_event,_dirty,image)=>{clearTimeout(timer);resolve(image);};win.webContents.once('paint',paint);win.webContents.invalidate();});
 const bytes=image.toPNG();await fs.writeFile(path.join(out,name),bytes);const dom=await js('window.__uiFixture.snapshot()');evidence.paintedScreenshots??=[];evidence.paintedScreenshots.push({file:name,sha256:sha(bytes),size:image.getSize(),preparation:dom.preparation?.text,repairCardVisible:dom.repairCard?.visible,repairButtonEnabled:dom.repairButton?.disabled===false,outputDisabled:dom.output?.disabled===true,method:'offscreen software paint event after two requestAnimationFrame callbacks and full invalidate; no visible window'});
 return dom;
}
async function snap(label){const snapshot=await js('window.__uiFixture.snapshot()');evidence.snapshots.push({name:label,...snapshot});return snapshot;}
function trusted(event){if(event.sender!==win?.webContents)throw new Error('Unexpected fixture sender');}
async function main(){
 await fs.mkdir(out,{recursive:true});await fs.mkdir(path.join(out,'built-renderer'));
 const photo=await fs.readFile(photoPath),image=nativeImage.createFromBuffer(photo),size=image.getSize();
 check('Provided local photo decodes without uploading',!image.isEmpty()&&size.width>=128&&size.height>=128,{sha256:sha(photo),bytes:photo.length,width:size.width,height:size.height});
 evidence.photo={sha256:sha(photo),bytes:photo.length,...size,privacy:'User-provided local photo; no original copy in tracked sources; screenshot evidence remains in ignored artifacts.'};
 const files={};for(const name of ['index.html','renderer.js','style.css']){const bytes=await fs.readFile(path.join(root,'dist/renderer',name));files['/'+name]=bytes;await fs.writeFile(path.join(out,'built-renderer',name),bytes);evidence.build.push({file:'dist/renderer/'+name,bytes:bytes.length,sha256:sha(bytes)});}
 files['/fixture-bootstrap.js']=await fs.readFile(path.join(__dirname,'bootstrap.js'));
 const html=files['/index.html'].toString('utf8');const marker='<script type="module" src="/renderer.js">';
 check('Fixture injects instrumentation before unmodified compiled renderer',html.includes(marker));files['/']=Buffer.from(html.replace(marker,'<script src="/fixture-bootstrap.js"></script>'+marker));
 evidence.fixtureInputs=[];for(const name of ['run.mjs','main.cjs','preload.cjs','bootstrap.js']){const bytes=await fs.readFile(path.join(__dirname,name));await fs.writeFile(path.join(out,name),bytes);evidence.fixtureInputs.push({name,sha256:sha(bytes)});}
 const model=path.join(root,'local-data/models/face_landmarker.task');evidence.faceModel={file:'local-data/models/face_landmarker.task',sha256:sha(await fs.readFile(model))};
 server=http.createServer(async(req,res)=>{try{const name=new URL(req.url,'http://localhost').pathname;evidence.requests.push(name);let bytes=files[name],type=name.endsWith('.js')?'text/javascript':name.endsWith('.css')?'text/css':'text/html';
  if(!bytes&&name==='/models/face_landmarker.task'){bytes=await fs.readFile(model);type='application/octet-stream';}
  if(!bytes&&name==='/models/selfie_multiclass_256x256.tflite'){bytes=await fs.readFile(path.join(root,'local-data/models/selfie_multiclass_256x256.tflite'));type='application/octet-stream';}
  if(!bytes&&/^\/wasm\/[\w.-]+$/.test(name)){bytes=await fs.readFile(path.join(root,'node_modules/@mediapipe/tasks-vision/wasm',path.basename(name)));type=name.endsWith('.wasm')?'application/wasm':'text/javascript';}
  if(!bytes){res.writeHead(404).end();return;}res.setHeader('Content-Type',type);res.end(bytes);
 }catch(error){res.writeHead(500).end(String(error));}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;
 const sourceMetadata={source_id:'ui-fixture-'+sha(photo).slice(0,16),source_sha256:sha(photo),canonical:{width:size.width,height:size.height}};
 const mockBundle={manifest:{source:sourceMetadata},sourcePng:new Uint8Array(photo),atlases:{},stats:{},warnings:['Mock smile-source bundle: no actual motion manifest or atlas decoding in this UI route test.']};
 ipcMain.on('ui-fixture:init',event=>{trusted(event);event.returnValue={photo:new Uint8Array(photo),bundle:mockBundle,scenario:activeScenario};});
 ipcMain.handle('ui-fixture:mock-motion',event=>{trusted(event);canonical={hash:sourceMetadata.source_sha256,...sourceMetadata.canonical};});
 ipcMain.handle('ui-fixture:canonical',(event,bytes)=>{trusted(event);const decoded=nativeImage.createFromBuffer(Buffer.from(bytes));canonical={hash:sha(bytes),...decoded.getSize()};return canonical;});
 ipcMain.handle('ui-fixture:repair',(event,required,hash)=>{trusted(event);assert.equal(required,true);assert.equal(hash,canonical?.hash);});
 async function createWindow(scenario){activeScenario=scenario;if(scenario==='restore')canonical={hash:sourceMetadata.source_sha256,...sourceMetadata.canonical};
 win=new BrowserWindow({show:false,width:1100,height:1000,webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false,offscreen:true,partition:'import-ui-fixture-'+scenario+'-'+Date.now()}});
 win.webContents.setFrameRate(30);win.webContents.startPainting();
 const session=win.webContents.session;
 session.setPermissionRequestHandler((_,permission,callback)=>{evidence.permissions.push({permission,denied:true,request:true});callback(false);});session.setPermissionCheckHandler((_,permission)=>{evidence.permissions.push({permission,denied:true,check:true});return false;});
 session.webRequest.onBeforeRequest((details,callback)=>{const allowed=details.url.startsWith(origin+'/')||details.url.startsWith('blob:'+origin+'/')||details.url.startsWith('data:');if(!allowed)evidence.blockedRequests.push({url:details.url,cancelled:true,category:details.url.startsWith('http://local.adguard.org/')?'system-AdGuard-injection':'unexpected-external-request'});callback({cancel:!allowed});});
 win.webContents.setWindowOpenHandler(()=>({action:'deny'}));win.webContents.on('will-navigate',(event,url)=>{if(!url.startsWith(origin+'/'))event.preventDefault();});
 win.webContents.on('console-message',(_event,...args)=>{const detail=args[0];if(typeof detail==='object'?detail.level==='error':detail>=3)evidence.consoleErrors.push({args});});
 await win.loadURL(origin+'/');await waitFor('Boolean(window.__uiFixture)&&document.querySelectorAll("#shortcut-settings input").length===4');}
 await createWindow('photo');
 check('No visible fixture windows',!win.isVisible());
 const initial=await snap('initial');
 check('Windows shortcut defaults display Ctrl without Electron accelerator syntax',initial.shortcutInputs.length===4&&initial.shortcutInputs.every(input=>input.value.includes('Ctrl')&&!/CommandOrControl|Command|\bControl\b/.test(input.value)),{inputs:initial.shortcutInputs});
 check('Shortcut fields capture keys instead of accepting raw accelerator syntax',initial.shortcutInputs.every(input=>input.readOnly));
 await js('document.getElementById("fps-min").value="";document.getElementById("select-photo").click()');
 await waitFor('window.__uiFixtureBridge.state().calls.some(call=>call.name==="markPhotoNeedsRepair")&&!document.getElementById("select-photo").disabled');
 const rejected=await snap('photo-needs-repair');check('Empty FPS input cannot block original display or preparation cleanup',await js('document.getElementById("fps-min").value===""&&!document.getElementById("select-photo").disabled&&document.getElementById("cancel-preparation").hidden'));await js('document.getElementById("fps-min").value="4"');const state=await js('window.__uiFixtureBridge.state()');
 check('Actual local MediaPipe analysis routes supplied photo to primary repair',evidence.requests.includes('/models/face_landmarker.task')&&state.calls.some(call=>call.name==='markPhotoNeedsRepair'&&call.required===true)&&/笑容|嘴角|嘴巴張開/.test(rejected.preparation?.text??''),{message:rejected.preparation?.text,canonical});
 check('Rejected photo remains visible rather than a black canvas',rejected.canvas.nonblackPixels/rejected.canvas.pixelCount>.05&&rejected.canvas.quantizedColors>20&&rejected.draws.length>0,{canvas:rejected.canvas,draws:rejected.draws});
 check('Photo label distinguishes static original from generated motion',rejected.label?.visible&&/原照|原照片/.test(rejected.label.text)&&/尚未|未產生|未準備|無動態/.test(rejected.label.text),{label:rejected.label});
 check('Repair card and one-click next step are visible and enabled',rejected.repairCard?.visible&&rejected.repairButton?.visible&&!rejected.repairButton.disabled);
 check('Camera output remains disabled for photo requiring repair',rejected.output?.disabled===true&&!state.calls.some(call=>['prepareMotion','startOutput','setAvatar'].includes(call.name)));
 const order=await js('(()=>{const card=document.getElementById("photo-repair-card"),help=document.getElementById("asset-help"),output=document.querySelector(".output-panel");return{cardBeforeHelp:Boolean(card.compareDocumentPosition(help)&Node.DOCUMENT_POSITION_FOLLOWING),helpBeforeOutput:Boolean(help.compareDocumentPosition(output)&Node.DOCUMENT_POSITION_FOLLOWING),samePhotoSection:card.closest("section")===document.getElementById("preview").closest("section")};})()');
 check('Repair guidance follows photo before output controls',order.cardBeforeHelp&&order.helpBeforeOutput&&order.samePhotoSection,{order});
 await fs.writeFile(path.join(out,'photo-needs-repair-preview.png'),Buffer.from((await js('window.__uiFixture.png()')).split(',')[1],'base64'));
 const painted=await paintScreenshot('photo-needs-repair-ui.png');check('Screenshot repaint reflects settled repair UI',painted.repairCard?.visible&&painted.repairButton?.disabled===false&&/笑容|嘴角|嘴巴張開/.test(painted.preparation?.text??''));
 await js('window.__uiFixtureBridge.setExportCancelled(true);document.getElementById("prepare-repair").click()');
 await waitFor('window.__uiFixtureBridge.state().calls.some(call=>call.name==="exportWorkPackage"&&call.cancelled)&&!document.getElementById("prepare-repair").disabled');
 check('Cancelling repair package does not copy instructions',(await js('window.__uiFixtureBridge.state()')).calls.filter(call=>call.name==='copyInstructions').length===0);
 await js('window.__uiFixtureBridge.setExportCancelled(false);document.getElementById("prepare-repair").click()');
 await waitFor('window.__uiFixtureBridge.state().calls.some(call=>call.name==="copyInstructions")&&!document.getElementById("prepare-repair").disabled');
 const prepared=await snap('repair-package-mocked');const calls=(await js('window.__uiFixtureBridge.state()')).calls;const exportIndex=calls.findIndex(call=>call.name==='exportWorkPackage'&&!call.cancelled),copyIndex=calls.findIndex(call=>call.name==='copyInstructions');
 check('Single repair action exports attachment before copying instructions',exportIndex>=0&&copyIndex>exportIndex&&prepared.repairStatus?.visible&&/複製|指令|AI|工作包|附件/.test(prepared.repairStatus.text),{status:prepared.repairStatus});
 await js('(()=>{const input=document.getElementById("shortcut-nod");input.closest("details").open=true;input.dispatchEvent(new FocusEvent("focus"));input.dispatchEvent(new KeyboardEvent("keydown",{key:"j",code:"KeyJ",ctrlKey:true,altKey:true,bubbles:true,cancelable:true}));input.dispatchEvent(new FocusEvent("blur"));document.getElementById("save-shortcuts").click();})()');
 await waitFor('window.__uiFixtureBridge.state().calls.some(call=>call.name==="configureShortcuts"&&call.mapping?.nod==="Control+Alt+J")');
 const final=await snap('shortcut-recorded');const finalCalls=(await js('window.__uiFixtureBridge.state()')).calls;const lastMap=finalCalls.filter(call=>call.name==='configureShortcuts'&&call.mapping).at(-1)?.mapping;
 check('Recorded key displays readable Windows shortcut',final.shortcutInputs.find(input=>input.id==='shortcut-nod')?.value==='Ctrl + Alt + J',{inputs:final.shortcutInputs});
 check('Recorded key normalizes to internal accelerator without OS registration',lastMap?.nod==='Control+Alt+J'&&finalCalls.some(call=>call.name==='configureShortcuts'&&call.mapping===null),{lastMap});
 const stored=await js('JSON.parse(localStorage.getItem("shortcuts"))');check('Only edited shortcut loses portable modifier in saved mapping',stored.nod==='Control+Alt+J'&&['look-left','look-right','neutral'].every(name=>stored[name].startsWith('CommandOrControl+')),{stored});
 const baselineHash=rejected.canvas.rgbaSha256;
 async function rejectedRoute(label,trigger,expectedBridge){
  const count=(await js('window.__uiFixtureBridge.state()')).calls.filter(call=>call.name==='markPhotoNeedsRepair').length;
  await js(trigger);await waitFor(`window.__uiFixtureBridge.state().calls.filter(call=>call.name==='markPhotoNeedsRepair').length>${count}&&!document.getElementById('select-photo').disabled`);
  const snapshot=await snap(label),bridge=(await js('window.__uiFixtureBridge.state()')).calls;
  check(label+' displays the same supplied original while repair blocks output',snapshot.canvas.rgbaSha256===baselineHash&&snapshot.repairCard?.visible&&snapshot.repairButton?.visible&&snapshot.output?.disabled===true&&/原照|原照片/.test(snapshot.label?.text??'')&&bridge.some(call=>call.name===expectedBridge),{canvas:snapshot.canvas,preparation:snapshot.preparation?.text,label:snapshot.label});
  await fs.writeFile(path.join(out,label+'-preview.png'),Buffer.from((await js('window.__uiFixture.png()')).split(',')[1],'base64'));
  return snapshot;
 }
 await rejectedRoute('motion-import-smile-source',"document.getElementById('import-motion').click()",'importMotionPackage');
 await rejectedRoute('ai-import-still-smiling',"document.getElementById('import-package').click()",'importWorkPackage');
 check('Rejected AI result does not leave a conflicting ready message',await js("/尚未完成/.test(document.getElementById('asset-status').textContent)&&!/檢查通過|動態已準備/.test(document.getElementById('asset-status').textContent)"));
 const primaryFinal=await snap('all-primary-routes-finished');
 evidence.primaryBridge=await js('window.__uiFixtureBridge.state()');
 check('Every primary route remains media-free and mock-only',primaryFinal.mediaAttempts.length===0&&primaryFinal.meshAttempts===0&&primaryFinal.errors.length===0&&!evidence.primaryBridge.calls.some(call=>call.forbidden));
 win.destroy();await createWindow('restore');
 await waitFor("window.__uiFixtureBridge.state().calls.some(call=>call.name==='markPhotoNeedsRepair')&&!document.getElementById('select-photo').disabled");
 const restored=await snap('restored-smile-source'),restoreBridge=await js('window.__uiFixtureBridge.state()');
 check('Restored smile-source bundle displays original and repair rather than stale or black preview',restored.canvas.rgbaSha256===baselineHash&&restored.repairCard?.visible&&restored.output?.disabled===true&&/原照|原照片/.test(restored.label?.text??'')&&restoreBridge.calls.some(call=>call.name==='restoreAvatar'&&call.scenario==='restore'),{canvas:restored.canvas,preparation:restored.preparation?.text,label:restored.label});
 check('Restore route remains hidden, media-free and mock-only',!win.isVisible()&&restored.mediaAttempts.length===0&&restored.meshAttempts===0&&restored.errors.length===0&&!restoreBridge.calls.some(call=>call.forbidden));
 evidence.restoreBridge=restoreBridge;await paintScreenshot('restored-smile-source-ui.png');
 await fs.writeFile(path.join(out,'restored-smile-source-preview.png'),Buffer.from((await js('window.__uiFixture.png()')).split(',')[1],'base64'));
 check('No media devices, mesh fallback, native APIs or renderer failures',final.mediaAttempts.length===0&&final.meshAttempts===0&&final.errors.length===0&&!finalCalls.some(call=>call.forbidden),{mediaAttempts:final.mediaAttempts,meshAttempts:final.meshAttempts,errors:final.errors,forbiddenCalls:finalCalls.filter(call=>call.forbidden)});
 check('Network policy cancels every external attempt',evidence.blockedRequests.every(request=>request.cancelled));
 check('No application external requests or media permission requests',evidence.blockedRequests.every(request=>request.category==='system-AdGuard-injection')&&evidence.permissions.every(permission=>permission.check&&permission.permission==='background-sync'),{blocked:evidence.blockedRequests,permissions:evidence.permissions});
 evidence.bridge={calls:finalCalls};evidence.buildAfter=[];for(const file of evidence.build){const digest=sha(await fs.readFile(path.join(root,file.file)));evidence.buildAfter.push({file:file.file,sha256:digest,sameAsSnapshot:digest===file.sha256});check('Build snapshot unchanged: '+file.file,digest===file.sha256);}
 evidence.status='passed';evidence.finishedAt=new Date().toISOString();evidence.limitations=['Actual compiled renderer and actual local MediaPipe analysis, but mock main-process bridge; does not prove product-main IPC, real export files or clipboard content.','User photograph appears only in ignored local screenshot evidence. No network upload, camera, microphone, Webex, visible app window, or desktop input.','Photo repair remains required; this test neither changes expression thresholds nor certifies neutral expression, identity or motion quality.','Global shortcut capture dispatches synthetic DOM focus/keydown/blur events because hidden windows do not acquire OS focus; this checks listeners and normalization, not real OS hotkey registration.','Motion import and restore use an intentionally incomplete mock bundle with the supplied smile source; AI import reuses the supplied photo as a mock still-smiling result. These checks verify renderer entry paths only, not real bundle decoding or AI repair.'];
}
app.whenReady().then(async()=>{try{await main();}catch(error){evidence.status='failed';evidence.error=String(error.stack??error);process.exitCode=1;if(win&&!win.isDestroyed()){try{evidence.failureSnapshot=await js('window.__uiFixture.snapshot()');evidence.bridge=await js('window.__uiFixtureBridge.state()');}catch{}}}finally{await fs.mkdir(out,{recursive:true});await fs.writeFile(path.join(out,'evidence.json'),JSON.stringify(evidence,null,2)+'\n');if(win&&!win.isDestroyed())win.destroy();if(server)server.close();console.log(JSON.stringify({status:evidence.status,checks:evidence.checks.length,failed:evidence.checks.filter(check=>!check.passed),evidence:path.join(out,'evidence.json'),error:evidence.error}));app.exit(process.exitCode??0);}});
