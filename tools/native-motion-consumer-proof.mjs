/**
 * dev3 native motion acceptance preparation/probe.
 * DEFAULT/--preflight: read files only; no subprocess, Electron, browser or device.
 * --prepare-profile: write only six public fixture files + a clips cache manifest.
 * --execute: opens the reviewed hidden app and exact Belka virtual camera ONLY.
 * DO NOT invoke --execute until fresh explicit user consent after the prior Escape.
 */
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {mkdir,readFile,writeFile,stat,lstat,realpath,readdir} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const ARTIFACT_ROOT=path.join(ROOT,'artifacts/local/native-motion-consumer-proof');
const FIXTURE_FILES=['motion.json','source.png','idle.png','nod.png','look-left.png','look-right.png'];
const PIN={version:'0.1.0-dev.3',sourceCommit:'561b24fc5cf6269e30374bfcb02d1f4c15d9ad61',zipSha256:'61ae4fc3cd332d27a6cee1d35f57b8f825f7ca59805c0050b86d3664c27c1cf8',rendererSha256:'478046ff76da260c9ee1ce8108cd5ac5c51b13224b7a9a5dca1135fa5643b649',sourceSha256:'289c5d371b02260e9316e76cb332b9bf8cbeab3457f22ce0ebf2e8a3200f6d4f',recipe:'lp-neutral-bank-v2b'};
const DEFAULT_APP=path.join(ROOT,'.cache/v3-review/Belka Avatar Cam-win32-x64/Belka Avatar Cam.exe');
const DEFAULT_BANK=path.join(ROOT,'artifacts/local/neutral-motion-proof/bank-short-b-20261204T174532Z');
const DEFAULT_RECEIPT=path.join(ROOT,'release/belka-avatar-cam-0.1.0-dev.3-native-20261204T184138Z-win32-x64.receipt.json');
const DEFAULT_AUDIT=path.join(ROOT,'artifacts/local/windows-zip-audit/audit-20261204T184845Z/evidence.json');
const DEFAULT_PROFILE=path.join(ARTIFACT_ROOT,'prepared-dev3-short-b/profile');
const bundledPlaywright=path.resolve(path.dirname(process.execPath),'../node_modules/playwright/index.mjs');
const DEFAULT_PLAYWRIGHT=process.env.BELKA_PLAYWRIGHT??bundledPlaywright;
const EDGE=path.join(process.env['ProgramFiles(x86)']??'C:\\Program Files (x86)','Microsoft/Edge/Application/msedge.exe');
const INSTALL_ROOT=path.join(process.env.ProgramFiles??'C:\\Program Files','BelkaAvatarCam/native');
const sha=data=>createHash('sha256').update(data).digest('hex');
const json=async file=>JSON.parse(await readFile(file,'utf8'));
const inside=(child,parent)=>child!==parent&&child.startsWith(parent+path.sep);
const bounded=async(promise,ms,label)=>{let timer;try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error(label+' timed out')),ms);})]);}finally{clearTimeout(timer);}};
const stamp=()=>new Date().toISOString().replaceAll(':','-').replaceAll('.','-');
async function fileHash(file){const h=createHash('sha256');for await(const bytes of createReadStream(file))h.update(bytes);return h.digest('hex');}
function options(argv){
 const result={mode:'preflight',app:DEFAULT_APP,bank:DEFAULT_BANK,receipt:DEFAULT_RECEIPT,audit:DEFAULT_AUDIT,profile:DEFAULT_PROFILE,playwright:DEFAULT_PLAYWRIGHT};let modes=0;
 for(let i=0;i<argv.length;i++){const arg=argv[i];if(['--preflight','--prepare-profile','--execute'].includes(arg)){result.mode=arg.slice(2);modes++;continue;}
  const key=arg.startsWith('--')?arg.slice(2):'';if(!['app','bank','receipt','audit','profile','playwright'].includes(key)||!argv[i+1]||argv[i+1].startsWith('--'))throw new Error('Unknown/missing argument: '+arg);result[key]=path.resolve(argv[++i]);}
 if(modes>1)throw new Error('Choose exactly one mode. Default is read-only --preflight.');
 if(path.resolve(result.app)!==DEFAULT_APP)throw new Error('Only the reviewed .cache/v3-review packaged executable is permitted.');
 if(!inside(result.profile,ARTIFACT_ROOT))throw new Error('Profile must stay inside ignored native-motion-consumer-proof artifacts.');
 return result;
}
function pngHeader(bytes){assert(bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])),'PNG signature mismatch');assert.equal(bytes.toString('ascii',12,16),'IHDR');return{width:bytes.readUInt32BE(16),height:bytes.readUInt32BE(20)};}
async function inspectBank(bank){
 const manifest=await json(path.join(bank,'motion.json'));assert.equal(manifest.kind,'belka-motion-bundle');assert.equal(manifest.schema_version,'1.0.0');assert.equal(manifest.preparation.recipe_version,PIN.recipe);assert.equal(manifest.source.source_sha256,PIN.sourceSha256);assert.deepEqual(manifest.frame,{width:320,height:180});
 const entries=[],buffers={};for(const name of FIXTURE_FILES){const file=path.join(bank,name),info=await lstat(file);assert(info.isFile()&&!info.isSymbolicLink(),'Fixture must be regular files');assert(info.size>0&&info.size<=32*1024*1024,'Fixture file size bound');const bytes=await readFile(file);buffers[name]=bytes;entries.push({file:name,bytes:bytes.length,sha256:sha(bytes)});}
 assert.equal(sha(buffers['source.png']),manifest.source.source_sha256);assert.deepEqual(pngHeader(buffers['source.png']),manifest.source.canonical);
 assert.deepEqual(manifest.clips.map(c=>c.id),['idle','nod','look-left','look-right']);
 for(const clip of manifest.clips){assert.equal(clip.file,clip.id+'.png');assert.equal(sha(buffers[clip.file]),clip.sha256);assert.equal(clip.fps,12);assert.deepEqual(pngHeader(buffers[clip.file]),{width:clip.columns*320,height:clip.rows*180});}
 return{manifest,buffers,entries};
}
async function inspectProfile(profile,bank){
 const folder=path.join(profile,'prepared-avatar'),meta=await json(path.join(folder,'manifest.json'));
 assert.equal(meta.kind,'clips');assert.match(meta.bundleFolder,/^motion-[a-f0-9-]{36}$/);assert.deepEqual(meta.source,bank.manifest.source);assert.equal(meta.neutralAnalysis,undefined,'Prepared profile must force real source reanalysis, never seed approval scores');
 const bundle=path.join(folder,meta.bundleFolder);assert.deepEqual((await readdir(bundle)).sort(),[...FIXTURE_FILES].sort());
 for(const file of bank.entries){assert.equal(await fileHash(path.join(bundle,file.file)),file.sha256,'Profile fixture differs from actual short-B bank');}
 return{profile,bundleFolder:meta.bundleFolder,kind:meta.kind,neutralAnalysis:'omitted: actual local MediaPipe reanalysis required on restore',source:meta.source};
}
async function preflight(o,{requireProfile=true}={}){
 const result={schemaVersion:1,mode:'preflight-readonly',status:'running',pin:PIN,checks:[],appOpened:false,browserOpened:false,cameraOpened:false,microphoneOpened:false,WebexOpened:false,binariesExecuted:false,filesWritten:false,executionAuthorized:false};
 const check=async(name,fn)=>{try{const details=await fn();result.checks.push({name,status:'PASS',details});return details;}catch(error){result.checks.push({name,status:'FAIL',reason:String(error.message??error)});return null;}};
 const bank=await check('Actual six short-B files and manifest byte/header binding',async()=>{const value=await inspectBank(o.bank);return{source:value.manifest.source,recipe:value.manifest.preparation.recipe_version,files:value.entries,decodeNote:'Read-only PNG header/hash inspection; real import decode is performed by the approved app only during execute.'};});
 const receipt=await check('Reviewed package receipt is pinned dev3 candidate',async()=>{const value=await json(o.receipt);assert.equal(value.version,PIN.version);assert.equal(value.baseRevision,PIN.sourceCommit);assert.equal(value.sha256,PIN.zipSha256);assert.equal(value.cameraBackend,'native-mf');return value;});
 await check('Reviewed ZIP bytes match receipt (streamed read only)',async()=>{assert(receipt);const file=path.join(path.dirname(o.receipt),receipt.file);assert.equal((await stat(file)).size,receipt.bytes);assert.equal(await fileHash(file),receipt.sha256);return{file,sha256:receipt.sha256,bytes:receipt.bytes};});
 await check('Extracted app files match successful static package audit',async()=>{const audit=await json(o.audit);assert.equal(audit.status,'passed');assert.equal(audit.expectedCommit,PIN.sourceCommit);assert.equal(audit.checks.desktop.rendererSha256,PIN.rendererSha256);const appRoot=path.dirname(o.app);assert.equal(await realpath(o.app),o.app);assert((await stat(o.app)).isFile());
  const entries=audit.checks.desktop.files.filter(f=>!f.name.endsWith('.map'));assert(entries.some(f=>f.name.endsWith('/renderer/renderer.js')));for(const file of entries){const prefix='Belka Avatar Cam-win32-x64/';assert(file.name.startsWith(prefix));const target=path.join(appRoot,file.name.slice(prefix.length));assert.equal(await fileHash(target),file.sha256,'Extracted package differs from reviewed ZIP: '+file.name);}
  assert.equal(await fileHash(o.app),audit.checks.electron.executableSha256,'Extracted executable differs from reviewed ZIP');const pkg=await json(path.join(appRoot,'resources/app/package.json'));assert.equal(pkg.version,PIN.version);return{app:o.app,appSha256:await fileHash(o.app),version:pkg.version,rendererSha256:PIN.rendererSha256,verifiedDesktopFiles:entries.length};});
 await check('Packaged and installed production component byte binding (read only)',async()=>{assert(receipt);const packaged=path.join(path.dirname(o.app),'resources/native-windows');for(const [name,key]of [['BelkaAvatarCamBroker.exe','brokerSha256'],['BelkaAvatarCamSource.dll','sourceSha256']]){assert.equal(await fileHash(path.join(packaged,name)),receipt.nativeInputs[key]);assert.equal(await fileHash(path.join(INSTALL_ROOT,name)),receipt.nativeInputs[key]);}return{installedRoot:INSTALL_ROOT,brokerSha256:receipt.nativeInputs.brokerSha256,sourceSha256:receipt.nativeInputs.sourceSha256,registeredCamera:'not queried in preflight',installerOrBrokerExecuted:false};});
 await check('Edge and deferred Playwright module exist without importing or launching',async()=>{assert((await stat(EDGE)).isFile());assert((await stat(o.playwright)).isFile());return{edge:EDGE,playwright:o.playwright,nodeVersion:process.version};});
 await check('Probe source snapshot for independent review; not a runtime acceptance claim',async()=>{const source=await readFile(fileURLToPath(import.meta.url),'utf8');return{codeSha256:sha(source),capturePolicy:'one unique exact Belka video device; audio:false; no physical/default fallback; no Webex',freshExplicitUserConsentRequired:true,executionPerformed:false};});
 if(requireProfile)await check('Prepared dev3 clips profile has exact six files and no seeded analysis',async()=>{assert(bank);return inspectProfile(o.profile,await inspectBank(o.bank));});
 result.status=result.checks.every(c=>c.status==='PASS')?'ready-awaiting-fresh-explicit-user-consent':'not-ready';return result;
}
async function assertArtifactDestination(destination){
 assert(inside(destination,ARTIFACT_ROOT));let current=ROOT;
 for(const part of path.relative(ROOT,destination).split(path.sep)){
  current=path.join(current,part);const info=await lstat(current).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
  if(info)assert(info.isDirectory()&&!info.isSymbolicLink(),'Refuse redirected/non-directory fixture ancestor: '+current);
 }
}
async function prepareProfile(o){
 const result=await preflight(o,{requireProfile:false});assert.equal(result.status,'ready-awaiting-fresh-explicit-user-consent',JSON.stringify(result));
 await assertArtifactDestination(o.profile);assert(!await lstat(o.profile).catch(()=>null),'Refuse to overwrite an existing profile');const parent=path.dirname(o.profile);await mkdir(parent,{recursive:true});assert(inside(await realpath(parent),await realpath(ARTIFACT_ROOT))||await realpath(parent)===await realpath(ARTIFACT_ROOT),'Profile parent redirected outside artifact root');
 const bank=await inspectBank(o.bank),bundleFolder='motion-'+randomUUID(),folder=path.join(o.profile,'prepared-avatar',bundleFolder);await mkdir(folder,{recursive:true});
 for(const name of FIXTURE_FILES)await writeFile(path.join(folder,name),bank.buffers[name],{flag:'wx'});
 const meta={kind:'clips',bundleFolder,sourceLabel:'Public Pexels 8499301 short-B native-camera acceptance fixture',warnings:['Public offline short-B candidate; naturalness and real consumer acceptance remain separate.'],seed:1,source:bank.manifest.source};
 await writeFile(path.join(o.profile,'prepared-avatar/manifest.json'),JSON.stringify(meta,null,2)+'\n',{flag:'wx'});
 const profile=await inspectProfile(o.profile,bank);const receipt={schemaVersion:1,status:'prepared-not-executed',createdAt:new Date().toISOString(),profile,files:bank.entries,packagePin:PIN,app:o.app,appOpened:false,browserOpened:false,cameraOpened:false,microphoneOpened:false,WebexOpened:false,neutralAnalysisSeeded:false};
 await writeFile(path.join(parent,'profile-receipt.json'),JSON.stringify(receipt,null,2)+'\n',{flag:'wx'});return receipt;
}

// All process references below come from this probe's launch handles, never name scans.
const childExited=child=>Boolean(child&&(child.exitCode!=null||child.signalCode!=null));
function waitForChildExit(child,ms,label){
 if(childExited(child))return Promise.resolve({pid:child.pid,exitCode:child.exitCode,signalCode:child.signalCode});
 return new Promise((resolve,reject)=>{
  let timer;const clear=()=>{clearTimeout(timer);child.off('exit',exited);child.off('error',failed);};
  const exited=(exitCode,signalCode)=>{clear();resolve({pid:child.pid,exitCode,signalCode});};
  const failed=error=>{clear();reject(error);};child.once('exit',exited);child.once('error',failed);
  timer=setTimeout(()=>{clear();reject(new Error(label+' PID '+child.pid+' did not exit within '+ms+'ms'));},ms);
  if(childExited(child))exited(child.exitCode,child.signalCode);
 });
}
async function cleanupStep(report,name,operation,ms){
 const entry={name,startedAt:new Date().toISOString()};report.steps.push(entry);
 try{entry.result=await bounded(Promise.resolve().then(operation),ms,name);entry.status='PASS';return true;}
 catch(error){entry.status='FAIL';entry.error=String(error.message??error);return false;}
 finally{entry.finishedAt=new Date().toISOString();}
}
async function cleanupOwnedProcess(report,label,child,graceful,force){
 if(!child){report.processes[label]={started:true,confirmedExited:false,identityMissing:true};await cleanupStep(report,label+' close without process identity',graceful,12000);return;}
 const record=report.processes[label]={started:true,pid:child.pid,spawnfile:child.spawnfile,initialExitCode:child.exitCode,initialSignalCode:child.signalCode};
 await cleanupStep(report,label+' graceful close',graceful,12000);
 if(!childExited(child))await cleanupStep(report,label+' graceful process exit',()=>waitForChildExit(child,2500,label),3000);
 if(!childExited(child)){
  record.forceRequested=true;await cleanupStep(report,label+' owned process kill',force,8000);
  if(!childExited(child))await cleanupStep(report,label+' forced process exit',()=>waitForChildExit(child,5000,label),5500);
 }
 record.confirmedExited=childExited(child);record.exitCode=child.exitCode;record.signalCode=child.signalCode;
}
async function closeOwnedHttpServer(server,sockets){
 const closing=server.listening?new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve())):Promise.resolve();
 server.closeIdleConnections?.();server.closeAllConnections?.();for(const socket of sockets)socket.destroy();
 await closing;assert.equal(server.listening,false);assert([...sockets].every(socket=>socket.destroyed));return{listening:false,ownedSocketsRemaining:sockets.size,allRemainingSocketsDestroyed:true};
}
async function cleanupProofResources(resources){
 const {consumer,context,page,app,browser,browserServer,edgeChild,appChild,server,sockets,broker}=resources;
 const report={steps:[],processes:{},complete:false};
 // Independent bounded steps: a hung renderer/HTTP connection cannot skip App cleanup.
 if(consumer&&!consumer.isClosed())await cleanupStep(report,'Consumer stop owned media tracks',()=>consumer.evaluate(()=>{window.__consumerStream?.getTracks().forEach(t=>t.stop());window.__consumerStream=null;}),3000);
 if(context)await cleanupStep(report,'Consumer context close',()=>context.close(),5000);
 if(page&&!page.isClosed())await cleanupStep(report,'App stop output',()=>page.evaluate(()=>window.belka.stopOutput()),10000);
 if(app&&!childExited(appChild))await cleanupStep(report,'App inspect/stop only own protected broker children',()=>app.evaluate(async(_,expected)=>{
  const normalize=value=>String(value).replaceAll('\\','/').toLowerCase();
  const children=process._getActiveHandles().filter(h=>h.constructor?.name==='ChildProcess'&&Number.isInteger(h.pid)&&normalize(h.spawnfile)===normalize(expected));
  const before=children.map(h=>({pid:h.pid,spawnfile:h.spawnfile,exitCode:h.exitCode,signalCode:h.signalCode}));
  const forced=await Promise.all(children.filter(h=>h.exitCode==null&&h.signalCode==null).map(h=>new Promise(resolve=>{
   let timer;const finish=value=>{clearTimeout(timer);h.off('exit',onExit);h.off('error',onError);resolve({pid:h.pid,...value});};
   const onExit=(exitCode,signalCode)=>finish({confirmedExited:true,exitCode,signalCode});const onError=error=>finish({confirmedExited:false,error:String(error)});
   h.once('exit',onExit);h.once('error',onError);timer=setTimeout(()=>finish({confirmedExited:h.exitCode!=null||h.signalCode!=null,exitCode:h.exitCode,signalCode:h.signalCode}),3500);
   if(h.exitCode!=null||h.signalCode!=null)onExit(h.exitCode,h.signalCode);else if(!h.kill('SIGKILL'))finish({confirmedExited:false,error:'Owned broker kill returned false'});
  })));
  return{before,forced,allConfirmedExited:forced.every(c=>c.confirmedExited),ownership:'ChildProcess handles in this launched App only; exact protected broker spawnfile'};
 },broker),5000);
 if(browser)await cleanupStep(report,'Headless Edge client close',()=>browser.close(),5000);
 if(browserServer)await cleanupOwnedProcess(report,'edge',edgeChild,()=>browserServer.close(),()=>browserServer.kill());
 if(server)await cleanupStep(report,'Owned HTTP server and sockets close',()=>closeOwnedHttpServer(server,sockets),3000);
 if(app)await cleanupOwnedProcess(report,'app',appChild,()=>app.close(),()=>{if(childExited(appChild))return;assert(appChild.kill('SIGKILL'),'Owned App process kill returned false');});
 const brokerCheck=report.steps.find(s=>s.name==='App inspect/stop only own protected broker children');
 report.complete=report.steps.every(s=>s.status==='PASS')&&Object.values(report.processes).every(p=>!p.started||p.confirmedExited)
  &&(!brokerCheck||brokerCheck.result?.allConfirmedExited===true)&&(!brokerCheck||brokerCheck.result?.forced?.length===0);
 // Any forced broker cleanup exposes an output lifecycle defect even when the PID exits.
 return report;
}

// Nothing below is called/imported by preflight or profile preparation.
async function execute(o){
 const checks=await preflight(o);assert.equal(checks.status,'ready-awaiting-fresh-explicit-user-consent',JSON.stringify(checks));assert.equal(process.platform,'win32');
 const { _electron,chromium }=await import(pathToFileURL(o.playwright).href);const {createServer}=await import('node:http');const {execFile}=await import('node:child_process');const {promisify}=await import('node:util');
 const runFile=promisify(execFile);const broker=path.join(INSTALL_ROOT,'BelkaAvatarCamBroker.exe');const probe=JSON.parse((await runFile(broker,['--probe'],{windowsHide:true,timeout:5000,maxBuffer:16384,encoding:'utf8'})).stdout);
 assert.equal(probe.event,'probe');assert.equal(probe.backend,'native-mf');assert.equal(probe.evidence,'readonly');assert.equal(probe.installed,true,'Reviewed virtual component is not installed; do not install automatically');
 const folder=path.join(ARTIFACT_ROOT,'execution-'+stamp());await assertArtifactDestination(folder);await mkdir(folder,{recursive:false});const bank=await inspectBank(o.bank),bundleFolder='motion-'+randomUUID(),profile=path.join(folder,'profile'),bundle=path.join(profile,'prepared-avatar',bundleFolder);await mkdir(bundle,{recursive:true});for(const name of FIXTURE_FILES)await writeFile(path.join(bundle,name),bank.buffers[name],{flag:'wx'});
 await writeFile(path.join(profile,'prepared-avatar/manifest.json'),JSON.stringify({kind:'clips',bundleFolder,sourceLabel:'Public Pexels 8499301 short-B native-camera acceptance fixture',warnings:[],seed:1,source:bank.manifest.source}),{flag:'wx'});
 const result={schemaVersion:1,status:'running',evidence:'actual-native-virtual-camera-consumer',startedAt:new Date().toISOString(),freshConsentRequiredByCaller:true,packagePin:PIN,preflight:checks,probe,profile,source:bank.manifest.source,recipe:PIN.recipe,Webex:'NOT RUN',physicalCameraOpened:false,microphoneOpened:false,results:[],errors:[],cleanup:{}};
 let app,browser,browserServer,edgeChild,appChild,server,page,consumer,context;const sockets=new Set();const pageEval=(fn,arg)=>bounded(page.evaluate(fn,arg),10000,'App page evaluation');const env={...process.env,BELKA_SMOKE:'1',BELKA_TEST_USER_DATA:profile};for(const key of ['ELECTRON_RUN_AS_NODE','BELKA_SIMULATE','BELKA_CAMERA_BACKEND','BELKA_TEST_PHOTO'])delete env[key];
 try{
  app=await _electron.launch({executablePath:o.app,args:[],cwd:path.dirname(o.app),env,timeout:30000});appChild=app.process();result.appPid=appChild.pid;page=await app.firstWindow();page.on('pageerror',error=>result.errors.push(String(error)));
  await page.waitForFunction(()=>window.belka&&document.getElementById('preparation')?.textContent?.includes('動態包已載入'),undefined,{timeout:45000});
  result.restored=await pageEval(async()=>{const doc=await window.belka.restoreAvatar();return{kind:doc?.kind,source:doc?.source,neutralAnalysis:doc?.neutralAnalysis,canvas:{width:document.getElementById('preview').width,height:document.getElementById('preview').height},message:document.getElementById('preparation').textContent};});
  assert.equal(result.restored.kind,'clips');assert.equal(result.restored.source.source_sha256,PIN.sourceSha256);assert.equal(result.restored.neutralAnalysis.source_sha256,PIN.sourceSha256);assert.equal(result.restored.neutralAnalysis.assessment.requiresRepair,false);assert.equal(result.restored.neutralAnalysis.assessment.policyVersion,1);
  await pageEval(()=>{window.__nativeMotionStatuses=[];window.belka.onOutputStatus(s=>window.__nativeMotionStatuses.push(s));});
  server=createServer((req,res)=>{if(req.url!=='/'){res.writeHead(404).end();return;}res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; media-src blob:; img-src data:; style-src 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'none'"});res.end('<!doctype html><meta charset="utf-8"><title>Belka isolated virtual-camera consumer</title><video id="video" autoplay muted playsinline></video><canvas id="canvas"></canvas>');});server.on('connection',socket=>{sockets.add(socket);socket.once('close',()=>sockets.delete(socket));});await bounded(new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',()=>{server.off('error',reject);resolve();});}),5000,'Owned HTTP listen');const origin='http://127.0.0.1:'+server.address().port;
  browserServer=await chromium.launchServer({executablePath:EDGE,headless:true,args:['--autoplay-policy=no-user-gesture-required','--disable-background-networking'],timeout:30000});edgeChild=browserServer.process();assert(Number.isInteger(edgeChild.pid));result.edgePid=edgeChild.pid;browser=await chromium.connect(browserServer.wsEndpoint(),{timeout:10000});result.consumerVersion=browser.version();
  for(const fps of [4,8]){
   const run={fps,quality:'economy',requested:{width:320,height:180},statusHistory:[],blockedRequests:[]};result.results.push(run);
   await pageEval(fps=>{for(const [id,value]of [['quality','economy'],['buffer','0'],['fps-min',String(fps)],['fps-max',String(fps)]])document.getElementById(id).value=value;document.getElementById('fps-min').dispatchEvent(new Event('change',{bubbles:true}));window.__nativeMotionStatuses=[];document.getElementById('output').click();},fps);
   await page.waitForFunction(()=>['sending','error'].includes(window.__nativeMotionStatuses.at(-1)?.state),undefined,{timeout:20000});const sending=await pageEval(()=>window.__nativeMotionStatuses.at(-1));assert.equal(sending.state,'sending',JSON.stringify(sending));assert.equal(sending.evidence,'realOS');assert.equal(sending.details.targetFps,fps);run.initialSending=sending;result.validatedReceiptHelperPids=[...new Set([...(result.validatedReceiptHelperPids??[]),sending.details.pid])];
   context=await bounded(browser.newContext(),10000,'Consumer context creation');await context.route('**/*',route=>{const url=route.request().url();if(url===origin+'/'||url.startsWith('blob:'+origin+'/')||url.startsWith('data:'))return route.continue();run.blockedRequests.push(url);return route.abort();});await bounded(context.grantPermissions(['camera'],{origin}),5000,'Consumer camera-only permission');consumer=await bounded(context.newPage(),10000,'Consumer page creation');await consumer.goto(origin);
   run.selection=await bounded(consumer.evaluate(async()=>{const all=await navigator.mediaDevices.enumerateDevices();const own=all.filter(d=>d.kind==='videoinput'&&d.label.startsWith('Belka Avatar Cam')&&d.label.includes('Windows')).map(d=>({label:d.label,deviceId:d.deviceId}));return{own,otherDeviceCount:all.length-own.length};}),5000,'Belka device enumeration');assert.equal(run.selection.own.length,1,'Refuse missing/ambiguous Belka device; never use a physical/default camera');
   const selected=run.selection.own[0];
   run.capture=await bounded(consumer.evaluate(async({selected,fps})=>{
    const native=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);const audit=[];
    const constraints={audio:false,video:{deviceId:{exact:selected.deviceId},width:{exact:320},height:{exact:180},frameRate:{ideal:fps,max:30}}};
    Object.defineProperty(navigator.mediaDevices,'getUserMedia',{configurable:false,value:async request=>{if(request?.audio!==false||request?.video?.deviceId?.exact!==selected.deviceId||Object.keys(request.video.deviceId).length!==1)throw new Error('Only exact selected Belka device and audio:false allowed');audit.push({audio:false,deviceIdExact:true});const stream=await native(request);const videos=stream.getVideoTracks();if(stream.getAudioTracks().length||videos.length!==1||videos[0].label!==selected.label||videos[0].getSettings().deviceId!==selected.deviceId){stream.getTracks().forEach(t=>t.stop());throw new Error('Exact Belka track binding failed');}return stream;}});
    let stream,recorder;try{
     stream=await navigator.mediaDevices.getUserMedia(constraints);window.__consumerStream=stream;const track=stream.getVideoTracks()[0],settings=track.getSettings();const video=document.getElementById('video'),canvas=document.getElementById('canvas');video.srcObject=stream;await video.play();await new Promise(resolve=>{if(video.videoWidth)resolve();else video.onloadedmetadata=resolve;});canvas.width=video.videoWidth;canvas.height=video.videoHeight;const ctx=canvas.getContext('2d',{willReadFrequently:true});const samples=[],chunks=[];const mime=['video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm'].find(t=>MediaRecorder.isTypeSupported(t));recorder=new MediaRecorder(stream,mime?{mimeType:mime}:{});recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};recorder.start();let active=true;
     const sample=(time,metadata)=>{if(!active)return;ctx.drawImage(video,0,0);const data=ctx.getImageData(0,0,canvas.width,canvas.height).data;let hash=2166136261,light=0;for(let i=0;i<data.length;i++){hash=Math.imul(hash^data[i],16777619);if(i%4===0)light+=data[i];}if(samples.length<600)samples.push({timeMs:time,mediaTime:metadata.mediaTime,hash:hash>>>0,meanRed:light/(data.length/4)});video.requestVideoFrameCallback(sample);};video.requestVideoFrameCallback(sample);await new Promise(resolve=>setTimeout(resolve,8000));active=false;ctx.drawImage(video,0,0);const png=canvas.toDataURL('image/png').split(',')[1];const stopped=new Promise(resolve=>recorder.onstop=resolve);recorder.stop();await stopped;const webm=await new Promise(resolve=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.readAsDataURL(new Blob(chunks,{type:recorder.mimeType}));});return{trackLabel:track.label,settings,requestedConstraints:constraints,audioTrackCount:stream.getAudioTracks().length,width:canvas.width,height:canvas.height,guardAudit:audit,samples,png,webm,mimeType:recorder.mimeType};
    }finally{if(recorder&&recorder.state!=='inactive')recorder.stop();if(stream)stream.getTracks().forEach(t=>t.stop());window.__consumerStream=null;}
   },{selected,fps}),25000,'Exact software virtual-camera capture');
   const {png,webm,...capture}=run.capture;run.capture=capture;assert.equal(capture.audioTrackCount,0);assert.equal(capture.width,320);assert.equal(capture.height,180);assert.equal(capture.settings.deviceId,selected.deviceId);const unique=new Set(capture.samples.map(s=>s.hash)).size;assert(capture.samples.length>=fps*2&&unique>=6,'Insufficient changing photo frames from virtual camera');assert(capture.samples.some(s=>s.meanRed>10),'Black placeholder only');run.uniqueFrameHashes=unique;const elapsed=(capture.samples.at(-1).timeMs-capture.samples[0].timeMs)/1000;run.observedCallbackFps=(capture.samples.length-1)/elapsed;run.observedHashTransitionFps=capture.samples.slice(1).filter((s,i)=>s.hash!==capture.samples[i].hash).length/elapsed;
   run.motionMeaning='Changing pixels prove consumer flow only; semantic motion/naturalness is assessed from the independently saved renderer proof and human visual review.';await writeFile(path.join(folder,'consumer-'+fps+'fps.png'),Buffer.from(png,'base64'));await writeFile(path.join(folder,'consumer-'+fps+'fps-8s.webm'),Buffer.from(webm,'base64'));
   await bounded(context.close(),5000,'Per-run consumer context close');context=undefined;consumer=undefined;await page.waitForFunction(()=>window.__nativeMotionStatuses.some(s=>s.state==='sending'&&s.details?.deliveredToMediaSource>0),undefined,{timeout:6000});run.statusHistory=await pageEval(()=>window.__nativeMotionStatuses);
   const producer=run.statusHistory.filter(s=>s.state==='sending'&&s.details?.event==='frames').at(-1)?.details;
   assert(producer&&producer.targetFps===fps&&producer.deliveredToMediaSource>0,'Missing bound producer FPS/source ACK stats');
   const changed=capture.samples.slice(1).filter((s,i)=>s.hash!==capture.samples[i].hash).length;
   run.rates={producerTargetFps:fps,producerActualFps:producer.actualFps,producerFreshInputFrames:producer.newFrames,producerRepeatedInputFrames:producer.repeatedFrames,producerSentFrames:producer.sentFrames,sourceAckCount:producer.deliveredToMediaSource,consumerDelivered:producer.consumerDelivered,consumerNegotiatedTrackFps:capture.settings.frameRate,consumerCallbackFps:run.observedCallbackFps,consumerFullPixelHashChangeFps:run.observedHashTransitionFps,consumerDuplicateCallbacks:capture.samples.length-1-changed,consumerDuplicateRatio:(capture.samples.length-1-changed)/(capture.samples.length-1),note:'Native media type advertises 30fps. Negotiated/container/callback rate is distinct from 4/8fps producer and pixel-update rate. Pixel hashes diagnose updates, not semantic motion or naturalness.'};
   await pageEval(()=>window.belka.stopOutput());await page.waitForFunction(()=>window.__nativeMotionStatuses.at(-1)?.state==='stopped',undefined,{timeout:10000});run.stopStatus=await pageEval(()=>window.__nativeMotionStatuses.at(-1));
  }
  assert.deepEqual(result.errors,[]);result.status='passed';
 }catch(error){result.status='failed';result.failure={message:String(error.message??error),stack:error.stack};process.exitCode=1;}
 finally{
  result.cleanup=await cleanupProofResources({consumer,context,page,app,browser,browserServer,edgeChild,appChild,server,sockets,broker});
  result.finishedAt=new Date().toISOString();if(!result.cleanup.complete){result.status='failed';process.exitCode=1;}
  await writeFile(path.join(folder,'evidence.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({status:result.status,evidence:path.join(folder,'evidence.json'),Webex:'NOT RUN',failure:result.failure,cleanupComplete:result.cleanup.complete}));
 }

 return null;
}
async function main(){const o=options(process.argv.slice(2));if(o.mode==='execute')return execute(o);const result=o.mode==='prepare-profile'?await prepareProfile(o):await preflight(o);console.log(JSON.stringify(result,null,2));if(result.status==='not-ready')process.exitCode=1;}
await main().catch(error=>{console.error(JSON.stringify({status:'failed-before-or-during-requested-mode',message:String(error.message??error)}));process.exitCode=1;});
