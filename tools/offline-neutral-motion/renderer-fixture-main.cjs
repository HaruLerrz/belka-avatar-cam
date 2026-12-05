/* Isolated offline fixture. Never imports product main/preload or any native camera helper. */
const {app,BrowserWindow,ipcMain,nativeImage}=require('electron');
const fs=require('node:fs/promises'),path=require('node:path'),http=require('node:http'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..');
const out=path.resolve(process.argv[2]??'');
const bank=path.resolve(process.argv[3]??'');
const allowed=path.join(root,'artifacts','local','neutral-motion-proof'),privateRoot=path.join(root,'artifacts','local','real-webcam-reference','20261205');
const privateMode=process.argv.includes('--private-webcam'),proofRoot=path.dirname(out);
if(privateMode){if(path.dirname(proofRoot)!==privateRoot||!/^private-renderer-sensor-[0-9TZ-]+-[a-f0-9]{8}$/.test(path.basename(proofRoot))||path.basename(out)!=='renderer'||bank!==path.join(proofRoot,'bank'))throw new Error('Exact private owned proof layout required');}
else if(!out.startsWith(allowed+path.sep)||!bank.startsWith(allowed+path.sep))throw new Error('Fixture paths must stay inside ignored neutral-motion proof artifacts');
if(require('node:fs').existsSync(out))throw new Error('Refuse to overwrite an existing fixture artifact');
app.disableHardwareAcceleration();
app.setPath('userData',path.join(out,'profile'));app.setPath('sessionData',path.join(out,'profile','session'));app.setPath('logs',path.join(out,'logs'));app.setPath('crashDumps',path.join(out,'crash'));
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const evidence={schemaVersion:1,status:'running',kind:'isolated-built-renderer-fixture',startedAt:new Date().toISOString(),root,outputDirectory:out,bankDirectory:bank,
 boundaries:{productMainLoaded:false,productPreloadLoaded:false,productAppLaunched:false,visibleWindows:false,desktopInput:false,physicalCameraOpened:false,virtualCameraOpened:false,microphoneOpened:false,webexOpened:false,nativeOutputAPIs:'mock-only',hardwareAcceleration:false,clock:'deterministic monotonic fixture seconds, not a throughput benchmark'},
 build:[],checks:[],samples:[],networkRequests:[],blockedRequests:[],permissionAttempts:[],windows:[],consoleErrors:[],videos:[]};
const windows=new Set();let server;
function check(name,condition,details={}){evidence.checks.push({name,passed:Boolean(condition),...details});assert(condition,name);}
function rgba(image){const bytes=image.toBitmap(),result=Buffer.alloc(bytes.length);for(let i=0;i<bytes.length;i+=4){result[i]=bytes[i+2];result[i+1]=bytes[i+1];result[i+2]=bytes[i];result[i+3]=bytes[i+3];}return result;}
const clipData={};let sensorReference,committedAnalysis;let committedSeed=1;
const sensorMode=process.argv.includes('--sensor-output-only');
function rawExpected(clip,index){const d=clipData[clip],{columns}=d.manifest,w=320,h=180,sx=(index%columns)*w,sy=Math.floor(index/columns)*h,cell=Buffer.alloc(w*h*4);
 for(let y=0;y<h;y++)d.rgba.copy(cell,y*w*4,((sy+y)*d.width+sx)*4,((sy+y)*d.width+sx+w)*4);
 return{rgbaSha256:hash(cell),rect:[sx,sy,w,h,0,0,w,h],cell};}
function expected(clip,index,time=0,epoch=0){const raw=rawExpected(clip,index);if(!sensorReference)return raw;const processed=Buffer.from(sensorReference.process(raw.cell,Math.max(0,time-epoch)));return{rgbaSha256:hash(processed),rawRgbaSha256:raw.rgbaSha256,rect:raw.rect,cell:processed,diagnostics:sensorReference.lastDiagnostics};}
async function js(win,code){return win.webContents.executeJavaScript(code);}
async function snapshot(win,png=false){return js(win,`window.__fixture.snapshot(${png})`);}
async function sample(win,time,clip,index,{save,label,group}={}){
 await js(win,`window.__fixture.tick(${time})`);const s=await snapshot(win,Boolean(save)),want=expected(clip,index,time,win.__epoch??100);
 check(label??`${win.__label} ${clip}[${index}] at ${time}`,s.rgbaSha256===want.rgbaSha256&&(!sensorMode||s.lastDraw?.rawRgbaSha256===want.rawRgbaSha256&&s.lastDraw.operation.startsWith('filtered-native'))&&s.lastDraw?.clipId===clip&&JSON.stringify(s.lastDraw.args)===JSON.stringify(want.rect),{...(group?{group}:{}),actualRgbaSha256:s.rgbaSha256,expectedRgbaSha256:want.rgbaSha256,...(sensorMode?{rawRgbaSha256:s.lastDraw?.rawRgbaSha256,expectedRawRgbaSha256:want.rawRgbaSha256,sensorTimeBucket:want.diagnostics.timeBucket,processing:s.lastDraw?.operation}:{}),sourceRect:s.lastDraw?.args,expectedSourceRect:want.rect});
 const record={window:win.__label,time,clip,index,width:s.width,height:s.height,rgbaSha256:s.rgbaSha256,sourceRect:s.lastDraw.args};evidence.samples.push(record);
 if(save){await fs.mkdir(path.dirname(save),{recursive:true});await fs.writeFile(save,Buffer.from(s.png.split(',')[1],'base64'));record.file=path.relative(out,save);record.pngSha256=hash(await fs.readFile(save));}
 return s;
}
async function epoch(win,time,speakingSince=null){win.__epoch=time;await js(win,`window.__fixture.epoch(${time},${speakingSince})`);}
async function setFps(win,fps,group){await js(win,`(()=>{document.getElementById('fps-min').value='${fps}';document.getElementById('fps-max').value='${fps}';document.getElementById('fps-min').dispatchEvent(new Event('change',{bubbles:true}));})()`);const s=await snapshot(win);check(`Preview ${fps} FPS timer configured`,s.timers.length===1&&Math.abs(s.timers[0]-1000/fps)<1e-7,{...(group?{group}:{}),intervalsMs:s.timers});}
async function waitFor(win,condition,seconds=45){const deadline=Date.now()+seconds*1000;while(Date.now()<deadline){if(await js(win,condition))return;await new Promise(resolve=>setTimeout(resolve,40));}throw new Error('Renderer did not become ready: '+await js(win,'document.getElementById("preparation").textContent'));}
async function main(){
 await fs.mkdir(out,{recursive:true});await fs.mkdir(path.join(out,'built-renderer'));
 const manifest=JSON.parse(await fs.readFile(path.join(bank,'motion.json'),'utf8'));
 const source=await fs.readFile(path.join(bank,'source.png'));
 if(privateMode&&hash(source)!=='429d78126caf58b0042b613795ce0b6df31371e1412f33623910004439663ccd')throw new Error('Private source is not the exact authorized webcam still');
 const identityBytes=await fs.readFile(path.join(root,'dist','build-info.json'));
 const buildIdentity=JSON.parse(identityBytes.toString('utf8'));
 if(buildIdentity.version!==JSON.parse(await fs.readFile(path.join(root,'package.json'),'utf8')).version||!/^[a-f0-9]{12}$/.test(buildIdentity.buildHash)||buildIdentity.sourceFingerprint.slice(0,12)!==buildIdentity.buildHash)throw new Error('Expected the actual frozen build identity');
 evidence.buildIdentity={...buildIdentity,metadataSha256:hash(identityBytes)};
 const strictModule=path.join(out,'strict-import.cjs');
 await require(path.join(root,'node_modules','esbuild')).build({entryPoints:[path.join(root,'packages/avatar-core/src/motion-bundle.ts')],outfile:strictModule,bundle:true,platform:'node',format:'cjs',packages:'external',logLevel:'silent'});
 const {importMotionBundle}=require(strictModule);
 if(sensorMode){const referenceModule=path.join(out,'sensor-reference.cjs');await require(path.join(root,'node_modules/esbuild')).build({entryPoints:[path.join(root,'packages/avatar-core/src/webcam-sensor.ts')],outfile:referenceModule,bundle:true,platform:'node',format:'cjs',logLevel:'silent'});const {WebcamSensor}=require(referenceModule);sensorReference=new WebcamSensor({seed:1});evidence.sensorReference={sourceSha256:hash(await fs.readFile(path.join(root,'packages/avatar-core/src/webcam-sensor.ts'))),moduleSha256:hash(await fs.readFile(referenceModule)),options:sensorReference.options};evidence.boundaries.photoEligibility=privateMode?'Actual private webcam still preview will run local framing/expression gate; not public distribution':'NOT_CHECKED output-only public close-up playback, not the ordinary photo workflow';}
 const speaking=manifest.clips.some(clip=>clip.id==='speaking');
 const strictNames=['motion.json','source.png','idle.png','nod.png','look-left.png','look-right.png',...(speaking?['speaking.png']:[])];
 const strictFiles=[];for(const name of strictNames)strictFiles.push({name,bytes:new Uint8Array(await fs.readFile(path.join(bank,name)))});
 const strictBundle=importMotionBundle(strictFiles,{expectedSource:manifest.source,decodePng:bytes=>{const image=nativeImage.createFromBuffer(Buffer.from(bytes)),size=image.getSize();return{...size,rgba:new Uint8Array(rgba(image))};}});
 evidence.strictImport={status:'PASS',kind:'actual production importMotionBundle with decoded RGBA8',coreSourceSha256:hash(await fs.readFile(path.join(root,'packages/avatar-core/src/motion-bundle.ts'))),compiledSha256:hash(await fs.readFile(strictModule)),files:strictFiles.map(f=>({name:f.name,bytes:f.bytes.byteLength,sha256:hash(f.bytes)})),stats:strictBundle.stats,warnings:strictBundle.warnings};
 check('Actual canonical source bytes match manifest',hash(source)===manifest.source.source_sha256);
 check('Short-B recipe selected',['lp-neutral-bank-v2b','lp-neutral-speaking-v2'].includes(manifest.preparation.recipe_version),{recipe:manifest.preparation.recipe_version});
 const atlases={},atlasHashes={};let decodedBytes=manifest.source.canonical.width*manifest.source.canonical.height*4;
 for(const clip of manifest.clips){const bytes=await fs.readFile(path.join(bank,clip.file)),image=nativeImage.createFromBuffer(bytes),size=image.getSize();
  check(`Actual ${clip.id} PNG bytes and grid dimensions`,hash(bytes)===clip.sha256&&size.width===clip.columns*320&&size.height===clip.rows*180,{...(clip.id==='speaking'?{group:'speaking'}:{}),sha256:hash(bytes),width:size.width,height:size.height});
  clipData[clip.id]={manifest:clip,width:size.width,rgba:rgba(image)};atlases[clip.id]={png:new Uint8Array(bytes),width:size.width,height:size.height};atlasHashes[clip.id]=clip.sha256;decodedBytes+=size.width*size.height*4;
 }
 const distinctFrames=Object.fromEntries(manifest.clips.map(c=>[c.id,new Set(Array.from({length:c.frame_count},(_,i)=>rawExpected(c.id,i).rgbaSha256)).size]));
 const bundle={...strictBundle,warnings:[...strictBundle.warnings,'Offline renderer fixture; integrated visual acceptance is separate.']};
 const document={kind:'clips',motionBundle:bundle,source:manifest.source,sourceLabel:privateMode?'PRIVATE local actual webcam still; not AI-reframed public portrait':'Pexels 8499301 public neutral renderer fixture',seed:1,neutralAnalysis:{source_sha256:manifest.source.source_sha256,assessment:{policyVersion:1,smileLeft:.00779,smileRight:.00491,jawOpen:.000168,requiresRepair:false,reasons:[]}},warnings:bundle.warnings};
 const files={};for(const name of ['index.html','renderer.js','style.css']){const src=path.join(root,'dist','renderer',name),bytes=await fs.readFile(src);files['/'+name]=bytes;await fs.writeFile(path.join(out,'built-renderer',name),bytes);evidence.build.push({file:path.relative(root,src),bytes:bytes.length,sha256:hash(bytes)});}
 const bootstrap=await fs.readFile(path.join(__dirname,'renderer-fixture-bootstrap.js'));
 const html=files['/index.html'].toString('utf8').replace('<script type="module" src="/renderer.js">','<script src="/fixture-bootstrap.js"></script><script type="module" src="/renderer.js">');
 files['/']=Buffer.from(html);files['/fixture-bootstrap.js']=bootstrap;
 evidence.fixtureInputs=[];for(const name of ['renderer-fixture-main.cjs','renderer-fixture-preload.cjs','renderer-fixture-bootstrap.js','renderer-fixture-speaking.cjs','renderer-fixture-camera-look.cjs']){const bytes=await fs.readFile(path.join(__dirname,name));await fs.writeFile(path.join(out,name),bytes);evidence.fixtureInputs.push({name,sha256:hash(bytes)});}
 server=http.createServer(async(req,res)=>{try{const name=new URL(req.url,'http://localhost').pathname;evidence.networkRequests.push(name);let bytes=files[name],type=name.endsWith('.js')?'text/javascript':name.endsWith('.css')?'text/css':'text/html';
  if(!bytes&&name==='/models/face_landmarker.task'){bytes=await fs.readFile(path.join(root,'local-data/models/face_landmarker.task'));type='application/octet-stream';}
  if(!bytes&&/^\/wasm\/[\w.-]+$/.test(name)){bytes=await fs.readFile(path.join(root,'node_modules/@mediapipe/tasks-vision/wasm',path.basename(name)));type=name.endsWith('.wasm')?'application/wasm':'text/javascript';}
  if(!bytes){res.writeHead(404).end();return;}res.setHeader('Content-Type',type);res.end(bytes);
 }catch(error){res.writeHead(500).end(String(error));}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;
 ipcMain.on('fixture:commit-avatar',(event,info)=>{if(![...windows].some(w=>w.webContents.id===event.sender.id)||!Number.isSafeInteger(info?.seed)||info.seed<0||info.seed>0xffffffff||info.sourceSha256!==manifest.source.source_sha256)throw new Error('Untrusted fixture avatar commit');committedSeed=info.seed;committedAnalysis=info.neutralAnalysis;if(sensorReference){sensorReference=new sensorReference.constructor({seed:committedSeed});evidence.sensorReference.options=sensorReference.options;}evidence.committedAvatar={seed:committedSeed,sourceSha256:info.sourceSha256,neutralAnalysis:committedAnalysis};event.returnValue={accepted:true};});
 ipcMain.on('fixture:init',(event)=>{if(![...windows].some(w=>w.webContents.id===event.sender.id))throw new Error('Unexpected fixture IPC sender');const owner=[...windows].find(w=>w.webContents.id===event.sender.id);event.returnValue={document:{...document,seed:committedSeed,...(committedAnalysis?{neutralAnalysis:committedAnalysis}:{})},epoch:100,atlasHashes,buildIdentity,...owner.__fixtureInit};});
 async function create(label,query='',initial={}){
  const win=new BrowserWindow({show:false,width:1100,height:900,webPreferences:{preload:path.join(__dirname,'renderer-fixture-preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false,partition:'fixture-'+label+'-'+Date.now()}});windows.add(win);win.__label=label;win.__fixtureInit=initial;win.__epoch=initial.epoch??100;
  const record={label,visible:win.isVisible(),productMain:false};evidence.windows.push(record);
  const session=win.webContents.session;session.setPermissionRequestHandler((_,permission,callback)=>{evidence.permissionAttempts.push({label,permission});callback(false);});session.setPermissionCheckHandler((_,permission)=>{evidence.permissionAttempts.push({label,permission,check:true});return false;});
  session.webRequest.onBeforeRequest((details,callback)=>{const allowed=details.url.startsWith(origin+'/')||details.url.startsWith('blob:'+origin+'/')||details.url.startsWith('data:');if(!allowed)evidence.blockedRequests.push({label,url:details.url,cancelled:true,category:details.url.startsWith('http://local.adguard.org/')?'system-AdGuard-injection':'unexpected-external-request'});callback({cancel:!allowed});});
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));win.webContents.on('will-navigate',(event,url)=>{if(!url.startsWith(origin+'/'))event.preventDefault();});
  win.webContents.on('console-message',(_event,...args)=>{const details=args[0];if(typeof details==='object'?details.level==='error':details>=3)evidence.consoleErrors.push({label,args});});
  await win.loadURL(origin+'/'+query);return win;
 }
 if(sensorMode){await require('./renderer-fixture-camera-look.cjs')({create,js,sample,epoch,snapshot,expected,rawExpected,out,fs,path,check,evidence,waitFor,manifest,privateMode});evidence.buildAfter=[];for(const file of evidence.build){const bytes=await fs.readFile(path.join(root,file.file));evidence.buildAfter.push({file:file.file,sha256:hash(bytes),sameAsSnapshot:hash(bytes)===file.sha256});}evidence.status='passed';evidence.finishedAt=new Date().toISOString();evidence.checkSummary={sensor:evidence.checks.length};return;}
 const preview=await create('preview');
 await waitFor(preview,'Boolean(window.__fixture)&&document.querySelectorAll("[data-action]:not(:disabled)").length>=4');
 check('Real renderer restores clip source and performs local neutral analysis',(await js(preview,'window.__fixtureBridge.state()')).calls.some(c=>c.name==='setAvatar'&&c.kind==='clips'&&c.neutralAnalysis?.assessment.requiresRepair===false));
 const dom=await js(preview,'Array.from(document.querySelectorAll("[data-action]")).map(b=>({action:b.dataset.action,text:b.textContent,disabled:b.disabled}))');
 check('Original four enabled DOM actions retain order with optional talk and no smile',JSON.stringify(dom.slice(0,4).map(x=>x.action))===JSON.stringify(['nod','look-left','look-right','neutral'])&&dom.slice(0,4).every(x=>!x.disabled)&&(dom.length===4||dom.length===5&&dom[4].action==='talk')&&!dom.some(x=>x.action==='smile'),{actions:dom});
 await sample(preview,100,'idle',0,{save:path.join(out,'preview-neutral.png')});
 await fs.writeFile(path.join(out,'actual-hidden-renderer-ui.png'),(await preview.webContents.capturePage()).toPNG());
 const hasExport=await js(preview,'Boolean(document.getElementById("export-motion"))');
 if(hasExport){await js(preview,'document.getElementById("export-motion").click()');await new Promise(resolve=>setTimeout(resolve,20));check('Export motion DOM listener reaches mock bridge only',(await js(preview,'window.__fixtureBridge.state()')).calls.some(c=>c.name==='exportMotionPackage'&&c.mocked));}
 evidence.exportMotionListener=hasExport?'tested':'not present in frozen build';
 for(const [action,index]of [['nod',18],['look-left',15],['look-right',15]]){
  const t=200+evidence.samples.length*10;await epoch(preview,t);await js(preview,`document.querySelector('[data-action="${action}"]').click()`);
  await sample(preview,t+index/12,action,index,{save:path.join(out,action+'-peak.png'),label:'DOM '+action+' paints real atlas peak'});
 }
 let t=400;await epoch(preview,t);await js(preview,"document.querySelector('[data-action=nod]').click()");await sample(preview,t+.5,'nod',6);await js(preview,"document.querySelector('[data-action=neutral]').click()");await sample(preview,t+.85,'idle',0,{label:'DOM neutral returns to exact shared anchor'});
 for(const [key,action,index]of [['1','nod',6],['2','look-left',6],['3','look-right',6]]){t+=20;await epoch(preview,t);await js(preview,`document.dispatchEvent(new KeyboardEvent('keydown',{key:'${key}',bubbles:true}))`);await sample(preview,t+.5,action,index,{label:'Renderer keyboard '+key+' dispatches '+action});}
 await js(preview,"document.dispatchEvent(new KeyboardEvent('keydown',{key:'4',bubbles:true}))");await sample(preview,t+.85,'idle',0,{label:'Keyboard neutral returns to idle'});
 const rates={};for(const fps of [4,8]){t+=50;await epoch(preview,t);await setFps(preview,fps);const list=[];for(let i=0;i<=fps*4;i++){const elapsed=i/fps,index=Math.floor(elapsed*12+1e-9)%96;await sample(preview,t+elapsed,'idle',index);list.push({elapsed,index,hash:evidence.samples.at(-1).rgbaSha256});}rates[fps]=list;}
 check('4 and 8 FPS select identical source cells at equal elapsed times',rates[4].every(a=>rates[8].some(b=>a.elapsed===b.elapsed&&a.index===b.index&&a.hash===b.hash)),{sourceFps:12,output4Samples:rates[4].length,output8Samples:rates[8].length,elapsedSeconds:4});
 t+=50;await epoch(preview,t);await js(preview,"window.__fixtureBridge.emitAction('look-right')");await sample(preview,t+1,'look-right',12);await epoch(preview,t+2);await sample(preview,t+2,'idle',0,{label:'New epoch discards prior action and resets exact idle anchor'});await sample(preview,t+2.5,'idle',6);
 const output=await create('output','?output=1');await waitFor(output,'Boolean(window.__fixture)&&window.__fixtureBridge.state().calls.some(c=>c.name==="outputReady")');
 await sample(output,100,'idle',0,{save:path.join(out,'output-neutral.png'),label:'Output-query real renderer mounts same exact anchor without native output'});
 check('Output-query applies payload 8 FPS and exact 320x180 stage',(await snapshot(output)).timers[0]===125&&await js(output,'document.getElementById("preview").style.width==="320px"&&document.getElementById("preview").style.height==="180px"'));
 await epoch(preview,1000);await epoch(output,1000);await js(preview,"window.__fixtureBridge.emitAction('nod')");await js(output,"window.__fixtureBridge.emitAction('nod')");const a=await sample(preview,1001.5,'nod',18),b=await sample(output,1001.5,'nod',18);check('Preview and output modes synchronize same epoch/action pixels',a.rgbaSha256===b.rgbaSha256);
 // Actual renderer canvas frames, not a separately reimplemented player. Segment epoch resets occur at shared neutral anchors.
 for(const fps of [4,8]){const folder=path.join(out,'software-'+fps+'fps','frames');await fs.mkdir(folder,{recursive:true});await setFps(preview,fps);const base=2000+fps*100;const segments=[{start:0,end:8,clip:'idle'},{start:8,end:11,clip:'nod'},{start:11,end:13.5,clip:'look-left'},{start:13.5,end:16,clip:'look-right'}];let segment=-1;
  for(let i=0;i<16*fps;i++){const elapsed=i/fps,next=segments.findIndex(s=>elapsed>=s.start&&elapsed<s.end),s=segments[next];if(next!==segment){segment=next;await epoch(preview,base+s.start);if(s.clip!=='idle')await js(preview,`document.querySelector('[data-action="${s.clip}"]').click()`);}
   const index=Math.floor((elapsed-s.start)*12+1e-9);await sample(preview,base+elapsed,s.clip,index,{save:path.join(folder,'frame-'+String(i).padStart(3,'0')+'.png'),label:`Actual renderer film ${fps}fps sample ${i}`});}
  evidence.videos.push({fps,frames:16*fps,width:320,height:180,durationSeconds:16,source:'actual compiled renderer preview canvas',clock:'virtual-time correctness fixture; no throughput claim',epochResetsAtSeconds:[0,8,11,13.5],framesDirectory:path.relative(out,folder)});
 }
 if(speaking)await require('./renderer-fixture-speaking.cjs')({preview,create,js,sample,epoch,snapshot,expected,out,fs,path,check,evidence,setFps,waitFor});
 for(const win of [preview,output]){const state=await js(win,'window.__fixtureBridge.state()'),s=await snapshot(win);evidence.windows.find(x=>x.label===win.__label).bridge=state;evidence.windows.find(x=>x.label===win.__label).rendererState={...s,png:undefined};check(win.__label+' has zero mesh fallback/media attempts/renderer errors',s.meshContextAttempts===0&&s.mediaAttempts.length===0&&s.errors.length===0,{meshContextAttempts:s.meshContextAttempts,mediaAttempts:s.mediaAttempts,errors:s.errors});check(win.__label+' has zero generation/native-output/installer calls',!state.calls.some(c=>c.forbidden||['startOutput','stopOutput','outputError'].includes(c.name)),{callNames:state.calls.map(c=>c.name)});}
 check('Every external request was cancelled and permissions denied',evidence.blockedRequests.every(r=>r.cancelled)&&evidence.permissionAttempts.every(r=>r.check&&r.permission==='background-sync'),{blockedRequests:evidence.blockedRequests,permissionChecksDenied:evidence.permissionAttempts});
 check('No unexpected application external URL attempts',evidence.blockedRequests.every(r=>r.category==='system-AdGuard-injection'));
 evidence.buildAfter=[];for(const file of evidence.build){const bytes=await fs.readFile(path.join(root,file.file));evidence.buildAfter.push({file:file.file,sha256:hash(bytes),sameAsSnapshot:hash(bytes)===file.sha256});}
 evidence.checkSummary={baseline:evidence.checks.filter(row=>row.group!=='speaking').length,speaking:evidence.checks.filter(row=>row.group==='speaking').length};
 evidence.status='passed';evidence.finishedAt=new Date().toISOString();evidence.limitations=['Mock bridge and deterministic clock verify renderer integration, not product-main IPC, real-time throughput, OS camera, Webex, or human naturalness acceptance.','Neutral source analysis ran locally with actual MediaPipe model. Shared neutralAnalysis in output payload is a fixture; preview independently recomputes it.','No production source or dist edits. Build snapshot freezes the tested renderer; any later rebuild has a distinct hash.'];
}
app.whenReady().then(async()=>{try{await main();}catch(error){evidence.status='failed';evidence.error=String(error.stack??error);process.exitCode=1;}finally{await fs.mkdir(out,{recursive:true});await fs.writeFile(path.join(out,'evidence.json'),JSON.stringify(evidence,null,2)+'\n');for(const win of windows)if(!win.isDestroyed())win.destroy();if(server)server.close();console.log(JSON.stringify({status:evidence.status,checks:evidence.checks.length,failed:evidence.checks.filter(c=>!c.passed),evidence:path.join(out,'evidence.json'),error:evidence.error}));app.exit(process.exitCode??0);}});
