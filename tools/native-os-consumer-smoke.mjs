/** Explicit acceptance probe. Never opens a physical/default camera or microphone. */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync } from 'node:fs';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const runFile = promisify(execFile);
const bounded = async (promise, ms) => {let timer;try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Native consumer operation timed out')),ms);})]);}finally{clearTimeout(timer);}};
const root = path.resolve('.');
assert.equal(process.platform, 'win32', 'This probe is for the Windows native candidate.');
const broker = path.join(process.env.ProgramFiles ?? 'C:\\Program Files','BelkaAvatarCam','native','BelkaAvatarCamBroker.exe');
let probe = { installed:false, supported:false, reason:'component-missing' };
if(existsSync(broker)) probe = JSON.parse((await runFile(broker,['--probe'],{windowsHide:true,timeout:5000,maxBuffer:16384,encoding:'utf8'})).stdout);
if(!process.argv.includes('--run')) { console.log(JSON.stringify({mode:'preflight-readonly',probe,cameraOpened:false,microphoneOpened:false})); process.exit(0); }
assert.equal(probe.event,'probe'); assert.equal(probe.backend,'native-mf'); assert.equal(probe.evidence,'readonly');
assert.equal(probe.installed,true,'Install the reviewed Belka camera component first.');
const packagedExe = path.resolve(process.argv[2] ?? '');
assert.ok(packagedExe.endsWith('Belka Avatar Cam.exe')&&existsSync(packagedExe),'Pass the extracted reviewed packaged executable.');
const { _electron, chromium } = await import(pathToFileURL(process.env.BELKA_PLAYWRIGHT || 'C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1203-760-0_26.1203.760.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright/index.mjs').href);
const folder = path.join(root,'artifacts/local/native-os-consumer',new Date().toISOString().replaceAll(':','-').replaceAll('.','-'));
await mkdir(folder,{recursive:true});
const profile = path.join(folder,'profile');
await cp(path.join(root,'artifacts/local/desktop-smoke/profile/prepared-avatar'),path.join(profile,'prepared-avatar'),{recursive:true});
const result = { evidence:'realOS-virtual-camera-consumer',startedAt:new Date().toISOString(),probe,meetingApp:'not-run',physicalCameraOpened:false,microphoneOpened:false,statusHistory:[],errors:[] };
let app,browser,server,page;
try {
 const env = {...process.env,BELKA_SMOKE:'1',BELKA_TEST_USER_DATA:profile};
 for(const name of ['ELECTRON_RUN_AS_NODE','BELKA_SIMULATE','BELKA_CAMERA_BACKEND'])delete env[name];
 app = await _electron.launch({executablePath:packagedExe,args:[],cwd:path.dirname(packagedExe),env,timeout:30000});
 page = await app.firstWindow();
 page.on('pageerror',error=>result.errors.push(String(error)));
 await page.waitForFunction(()=>window.belka&&document.getElementById('preparation')?.textContent?.includes('已載入'),undefined,{timeout:30000});
 await page.evaluate(()=>{window.__nativeAcceptance=[];window.belka.onOutputStatus(value=>window.__nativeAcceptance.push(value));});
 await page.evaluate(()=>window.belka.startOutput({quality:'standard',bufferMs:0,fpsMin:13,fpsMax:13}));
 await page.waitForFunction(()=>['sending','error'].includes(window.__nativeAcceptance.at(-1)?.state),undefined,{timeout:20000});
 const sending = await page.evaluate(()=>window.__nativeAcceptance.at(-1));
 assert.equal(sending.state,'sending',JSON.stringify(sending)); assert.equal(sending.evidence,'realOS');
 result.initialSending = sending;
 server = createServer((req,res)=>{if(req.url!=='/'){res.writeHead(404).end();return;}res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; media-src blob:; img-src data:; style-src 'unsafe-inline'"});res.end('<!doctype html><meta charset="utf-8"><title>Belka 原生鏡頭接收驗證</title><style>body{margin:0;background:#111;color:white;font:16px sans-serif}video{width:640px;height:360px}canvas{display:none}</style><p>Belka 原生鏡頭接收驗證</p><video id="video" autoplay muted playsinline></video><canvas id="canvas"></canvas>');});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin = 'http://127.0.0.1:'+server.address().port;
 const edge = path.join(process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)','Microsoft','Edge','Application','msedge.exe');
 browser = await chromium.launch({executablePath:edge,headless:true,args:['--autoplay-policy=no-user-gesture-required']});
 result.consumerVersion = browser.version();
 const context = await browser.newContext();
 await context.grantPermissions(['camera'],{origin});
 const consumer = await context.newPage();await consumer.goto(origin);
 result.devices = await consumer.evaluate(async()=>{
  let last;
  for(let attempt=1;attempt<=20;attempt++){
   const all=await navigator.mediaDevices.enumerateDevices();
   const ownPrefix=all.filter(d=>d.kind==='videoinput'&&d.label.startsWith('Belka Avatar Cam'));
   const own=ownPrefix.filter(d=>d.label.includes('Windows')).map(d=>({label:d.label,deviceId:d.deviceId}));
   const permission=await navigator.permissions.query({name:'camera'}).then(p=>p.state).catch(()=> 'unavailable');
   last={own,ownPrefixLabels:ownPrefix.map(d=>d.label),attempt,permission,otherDeviceCount:all.length-own.length,
    counts:all.reduce((counts,d)=>({...counts,[d.kind]:(counts[d.kind]??0)+1}),{}),videoLabelAvailability:all.filter(d=>d.kind==='videoinput').map(d=>Boolean(d.label))};
   if(own.length)return last;
   await new Promise(resolve=>setTimeout(resolve,500));
  }
  return last;
 });
 assert.equal(result.devices.own.length,1,'Refuse missing or ambiguous Belka devices; no camera fallback.');
 result.capture = await bounded(consumer.evaluate(async selected=>{
  const stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{deviceId:{exact:selected.deviceId},width:{ideal:640},height:{ideal:360},frameRate:{ideal:30,max:30}}});
  const track=stream.getVideoTracks()[0];
  if(stream.getAudioTracks().length||track.label!==selected.label||track.getSettings().deviceId!==selected.deviceId){stream.getTracks().forEach(t=>t.stop());throw new Error('Exact Belka device binding failed');}
  const video=document.getElementById('video'),canvas=document.getElementById('canvas');video.srcObject=stream;await video.play();
  await new Promise(resolve=>{if(video.videoWidth)resolve();else video.onloadedmetadata=resolve;});
  canvas.width=video.videoWidth;canvas.height=video.videoHeight;const ctx=canvas.getContext('2d',{willReadFrequently:true});
  const samples=[],chunks=[];const mime=['video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm'].find(t=>MediaRecorder.isTypeSupported(t));
  const recorder=new MediaRecorder(stream,mime?{mimeType:mime}:{});recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};recorder.start();
  let active=true;
  const sample=(time,metadata)=>{if(!active)return;ctx.drawImage(video,0,0);const data=ctx.getImageData(0,0,canvas.width,canvas.height).data;let hash=2166136261,light=0;for(let i=0;i<data.length;i+=16){hash=Math.imul(hash^data[i],16777619);light+=data[i];}if(samples.length<600)samples.push({time,mediaTime:metadata.mediaTime,hash:hash>>>0,meanBlue:light/(data.length/16)});video.requestVideoFrameCallback(sample);};
  video.requestVideoFrameCallback(sample);await new Promise(resolve=>setTimeout(resolve,8000));active=false;
  ctx.drawImage(video,0,0);const png=canvas.toDataURL('image/png').split(',')[1];
  const stopped=new Promise(resolve=>recorder.onstop=resolve);recorder.stop();await stopped;stream.getTracks().forEach(t=>t.stop());
  const encoded=await new Promise(resolve=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.readAsDataURL(new Blob(chunks,{type:recorder.mimeType}));});
  return {trackLabel:track.label,settings:track.getSettings(),width:canvas.width,height:canvas.height,samples,png,webm:encoded,mimeType:recorder.mimeType};
 },result.devices.own[0]),30000);
 const {png,webm,...capture}=result.capture;
 await writeFile(path.join(folder,'consumer-frame.png'),Buffer.from(png,'base64'));
 await writeFile(path.join(folder,'consumer-8s.webm'),Buffer.from(webm,'base64'));result.capture=capture;
 const unique=new Set(capture.samples.map(x=>x.hash)).size;
 assert.ok(capture.samples.length>10&&unique>10,'The OS camera must contain visible changing photograph frames.');
 assert.ok(capture.samples.some(x=>x.meanBlue>10),'The OS camera returned only a black placeholder.');
 result.uniqueSampleHashes=unique;
 await page.waitForFunction(()=>window.__nativeAcceptance.some(s=>s.state==='sending'&&s.details?.deliveredToMediaSource>0),undefined,{timeout:6000});
 result.statusHistory=await page.evaluate(()=>window.__nativeAcceptance);
 assert.deepEqual(result.errors,[]);result.status='pass';
} catch(error){result.status='fail';result.failure={message:String(error),stack:error.stack};process.exitCode=1;}
finally{
 if(page&&!page.isClosed()){try{result.statusHistory=await page.evaluate(()=>window.__nativeAcceptance??[]);await page.evaluate(()=>window.belka.stopOutput());}catch{}}
 if(browser)await browser.close();if(server)await new Promise(resolve=>server.close(resolve));if(app){try{await app.close();}catch{app.process().kill();}}
 result.finishedAt=new Date().toISOString();await writeFile(path.join(folder,'evidence.json'),JSON.stringify(result,null,2)+'\n');
 console.log(JSON.stringify({status:result.status,evidence:path.join(folder,'evidence.json'),failure:result.failure,meetingApp:result.meetingApp}));
}
