/** Local-only full-scene ISP comparison. No camera/network/ML or product app. */
import {build} from 'esbuild';
import {readFile, writeFile, mkdir, lstat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {performance} from 'node:perf_hooks';
import {pathToFileURL, fileURLToPath} from 'node:url';
import path from 'node:path';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
if(process.argv.slice(2).some(x=>x!=='--check'))throw Error('Usage: node tools/ccd-webcam-proof.mjs [--check]');
if(process.argv.includes('--check')){console.log('CCD webcam proof syntax/entrypoint PASS; no files processed.');process.exit(0);}
// These two comparison images are supplied deliberately; no local user photo is guessed.
const qaImage=process.env.BELKA_QA_IMAGE,cameraReference=process.env.BELKA_CAMERA_REFERENCE;
for(const [name,value] of [['BELKA_QA_IMAGE',qaImage],['BELKA_CAMERA_REFERENCE',cameraReference]]){
 if(!value||!path.isAbsolute(value))throw Error('Set '+name+' to an explicit absolute reference image path before running this proof; --check processes no images.');
}
const python=path.join(root,'local-data/motion-runtime/win32-x64/python/python.exe');
const out=path.join(root,'artifacts/local/ccd-webcam-proof',new Date().toISOString().replace(/[:.]/g,'-'));
await mkdir(out,{recursive:true});
const digest=b=>createHash('sha256').update(b).digest('hex');
const sources=[
 {id:'nasa-astronaut',path:'artifacts/local/photo-proof/nasa-KSC-99pp0310.jpg',sha256:'2d788df3539acb098bfa33a9f1b2c2d8ea229395d0905237f26a010b98ada8e6',licenseReceipt:'artifacts/local/photo-proof/SOURCE.json'},
 {id:'pexels-8499301',path:'artifacts/local/neutral-motion-proof/source-neutral-8499301/pexels-ivan-s-8499301.jpg',sha256:'f0f1bf4a9a89d2faba4dc9ac12d57c5fa8e6bdd30072807e55e0dddd612bb9f5',licenseReceipt:'artifacts/local/neutral-motion-proof/source-neutral-8499301/SOURCE.json'},
 {id:'pexels-15326033',path:'artifacts/local/neutral-motion-proof/source/pexels-oscarcwilliams-15326033.jpg',sha256:'761ff545eb6b07ab393a1857e749cd4c4f0cec737896dffb16dde860acc287f6',licenseReceipt:'artifacts/local/neutral-motion-proof/source/SOURCE.json'},
 {id:'user-ai-qa-only',path:qaImage,privateLocalOnly:true},
 {id:'real-camera-reference-qa-only',path:cameraReference,privateLocalOnly:true},
];
const compiled=path.join(out,'ccd-sensor.mjs');
await build({entryPoints:[path.join(root,'packages/avatar-core/src/ccd-sensor.ts')],outfile:compiled,bundle:true,platform:'node',format:'esm'});
const {CcdSensor,CCD_SENSOR_VERSION}=await import(pathToFileURL(compiled));
const W=1280,H=720,N=W*H*4,time=12.375,seed=39417;
function py(script,args=[],input){const r=spawnSync(python,['-I','-B','-X','utf8','-c',script,...args],{input,windowsHide:true,maxBuffer:32*1024*1024,timeout:30000});if(r.status!==0)throw Error('Local PIL helper failed: '+r.stderr?.toString().slice(-1600));return r.stdout;}
const decode=`import sys,io\nfrom PIL import Image,ImageOps\nim=Image.open(io.BytesIO(sys.stdin.buffer.read())).convert('RGB')\nim=ImageOps.pad(im,(1280,720),method=Image.Resampling.BICUBIC,color=(112,112,112))\nsys.stdout.buffer.write(im.convert('RGBA').tobytes())`;
const originals=[];
for(const row of sources){const file=path.resolve(root,row.path),st=await lstat(file);if(!st.isFile()||st.isSymbolicLink()||st.size>20*1024*1024)throw Error('Bounded regular source required');const bytes=await readFile(file),hash=digest(bytes);if(row.sha256&&row.sha256!==hash)throw Error('Fixture source SHA mismatch: '+row.id);row.sha256=hash;row.bytes=st.size;const raw=py(decode,[],bytes);if(raw.length!==N)throw Error('Decode size mismatch');originals.push(new Uint8ClampedArray(raw));}
const synthetic=new Uint8ClampedArray(N);
for(let y=0;y<H;y++)for(let x=0;x<W;x++){let r,g,b;if(y<180){r=g=b=x*255/(W-1);}else if(y<360){const v=(x+y)%2?224:32;r=g=b=v;}else if(y<540){const v=(Math.floor(x/4)+Math.floor(y/4))%2;r=v?220:40;g=128;b=v?40:220;}else{const block=Math.floor(x/160);r=g=b=[0,12,24,48,96,160,224,255][block];}synthetic.set([r,g,b,255],(y*W+x)*4);}
sources.push({id:'synthetic-detail-brightness',generated:true});originals.push(synthetic);
const lum=(a,i)=>.2126*a[i]+.7152*a[i+1]+.0722*a[i+2];
function metrics(base,a){let mean=0,sq=0,edge0=0,edge1=0,cs=0;for(let p=0;p<W*H;p++){const i=p*4,d=lum(a,i)-lum(base,i);mean+=d;sq+=d*d;cs+=(a[i]-a[i+2])-(base[i]-base[i+2]);if(p%W){edge0+=Math.abs(lum(base,i)-lum(base,i-4));edge1+=Math.abs(lum(a,i)-lum(a,i-4));}}return {meanLumaDelta:mean/(W*H),rmsLumaDelta:Math.sqrt(sq/(W*H)),horizontalGradientRatio:edge1/edge0,meanRedBlueDelta:cs/(W*H)};}
const rows=[];let browserInput,browserExpected;
for(let k=0;k<originals.length;k++){
 const input=originals[k],inputHash=digest(input),images=[input],results=[];
 for(const preset of ['camera','webcam']){
  const s=new CcdSensor({preset,seed}),a=s.process(input,time).slice(),independent=new CcdSensor({preset,seed});independent.process(synthetic,.125);if(digest(independent.process(input,time))!==digest(a))throw Error('Preview/output shared-time mismatch');
  const sameTick=preset==='webcam'?digest(s.process(input,time+.01))===digest(a):null;
  for(let n=0;n<3;n++)s.process(input,n/8);const samples=[];for(let n=0;n<12;n++){const at=performance.now();s.process(input,n/8);samples.push(performance.now()-at);}samples.sort((a,b)=>a-b);
  results.push({preset,rgbaSha256:digest(a),...metrics(input,a),sameContentTickPixelEqual:sameTick,previewOutputPixelEqual:true,diagnostics:s.lastDiagnostics,performance:{scope:'Node pixel kernel only; excludes canvas readback/presentation',samples:12,p50Ms:samples[6],p95Ms:samples[11]}});images.push(a);
  if(k===3&&preset==='webcam'){browserInput=input;browserExpected=digest(a);}
 }
 if(digest(input)!==inputHash)throw Error('Source mutated');
 const file=path.join(out,sources[k].id+'-comparison.png');
 py(`import sys\nfrom PIL import Image,ImageDraw,ImageFont\nraw=sys.stdin.buffer.read();n=1280*720*4;canvas=Image.new('RGB',(1152,420),(24,24,26));d=ImageDraw.Draw(canvas);f=ImageFont.truetype('C:/Windows/Fonts/segoeui.ttf',15)\nfor k,label in enumerate(['Original (aspect fit)','Camera: noise only','Webcam: effective640 + ISP']):\n im=Image.frombytes('RGBA',(1280,720),raw[k*n:(k+1)*n]).convert('RGB');x=k*384;d.text((x+6,4),label,font=f,fill='white');canvas.paste(im.resize((384,216),Image.Resampling.LANCZOS),(x,26));d.text((x+6,246),'Same center crop | native pixels',font=f,fill=(210,210,215));canvas.paste(im.crop((448,220,832,370)),(x,268))\ncanvas.save(sys.argv[1],compress_level=8)`,[file],Buffer.concat(images.map(a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength))));
 const png=await readFile(file);rows.push({source:sources[k],inputPreparation:'aspect-fit to1280x720 using bicubic; neutral gray letterbox only when needed; no ML',originalRgbaSha256:inputHash,results,contact:{file:path.basename(file),bytes:png.length,sha256:digest(png)}});
}
await writeFile(path.join(out,'node-evidence.json'),JSON.stringify({rows,seed,time},null,2)+'\n');
// The same pure source module runs inside hidden sandboxed Chromium. No app bridge.
const browserScript=path.join(out,'browser-proof.js');
await build({stdin:{contents:`import {CcdSensor} from ${JSON.stringify(path.join(root,'packages/avatar-core/src/ccd-sensor.ts'))};const input=Uint8ClampedArray.from(atob(${JSON.stringify(Buffer.from(browserInput).toString('base64'))}),c=>c.charCodeAt(0));window.runProof=async()=>{const sensor=new CcdSensor({preset:'webcam',seed:${seed}});const rgba=sensor.process(input,${time}).slice();const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',rgba)),b=>b.toString(16).padStart(2,'0')).join('');for(let i=0;i<3;i++)sensor.process(input,i/8);const samples=[];for(let i=0;i<12;i++){const start=performance.now();sensor.process(input,i/8);samples.push(performance.now()-start);}samples.sort((a,b)=>a-b);return {rgbaSha256:hash,p50Ms:samples[6],p95Ms:samples[11],samples:12,scope:'Hidden Chromium JS kernel only; excludes canvas getImageData/render/IPC'};};`,resolveDir:root,loader:'js'},outfile:browserScript,bundle:true,platform:'browser',format:'iife'});
await writeFile(path.join(out,'browser-proof.html'),'<!doctype html><meta charset="utf-8"><script src="browser-proof.js"></script>');
const main=path.join(out,'browser-main.cjs');
await writeFile(main,`const {app,BrowserWindow}=require('electron');const path=require('node:path');app.setPath('userData',path.join(__dirname,'browser-data'));app.disableHardwareAcceleration();app.whenReady().then(async()=>{const w=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});w.webContents.setWindowOpenHandler(()=>({action:'deny'}));w.webContents.session.setPermissionRequestHandler((_wc,_p,callback)=>callback(false));w.webContents.session.webRequest.onBeforeRequest((details,callback)=>callback({cancel:!details.url.startsWith('file:')&&!details.url.startsWith('data:')&&!details.url.startsWith('about:')}));await w.loadFile(path.join(__dirname,'browser-proof.html'));const result=await w.webContents.executeJavaScript('window.runProof()');console.log('BELKA_ISP_RESULT '+JSON.stringify(result));w.destroy();app.quit();}).catch(e=>{console.error(e);app.exit(1)});setTimeout(()=>app.exit(2),45000).unref();`);
const electron=path.join(root,'node_modules/electron/dist/electron.exe');
const browserEnv={...process.env};delete browserEnv.ELECTRON_RUN_AS_NODE;
const b=spawnSync(electron,[main],{windowsHide:true,encoding:'utf8',timeout:60000,maxBuffer:1024*1024,env:browserEnv});
if(b.status!==0)throw Error('Hidden Chromium proof failed: '+b.stderr?.slice(-1600));
const match=b.stdout.match(/BELKA_ISP_RESULT (.+)/);if(!match)throw Error('Browser result missing');const browser=JSON.parse(match[1]);if(browser.rgbaSha256!==browserExpected)throw Error('Node/browser pixel mismatch');browser.nodePixelEqual=true;
const evidence={kind:'ccd-webcam-isp-proof-v1',version:CCD_SENSOR_VERSION,sourceCodeSha256:digest(await readFile(path.join(root,'packages/avatar-core/src/ccd-sensor.ts'))),seed,contentSeconds:time,rows,browser,restrictions:{noDevices:true,noNetwork:true,noML:true,noTraining:true,privateQANotShipped:true,noGeometryWarp:true,noTemporalHistory:true},limitations:['Static component comparisons only; not human-webcam indistinguishability acceptance.','Real JPEG is a visual reference, not a calibrated camera transfer function.','Kernel timings exclude presentation/canvas readback and do not establish whole-app 8FPS.']};
await writeFile(path.join(out,'evidence.json'),JSON.stringify(evidence,null,2)+'\n');
console.log(JSON.stringify({out,browser,rows:rows.map(r=>({id:r.source.id,contact:r.contact,results:r.results.map(s=>({preset:s.preset,meanLumaDelta:s.meanLumaDelta,horizontalGradientRatio:s.horizontalGradientRatio,performance:s.performance}))}))},null,2));
