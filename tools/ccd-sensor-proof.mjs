/** Offline candidate proof; no product, camera, media device, model or network. */
import {build} from 'esbuild';
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {spawnSync,spawn} from 'node:child_process';
import {once} from 'node:events';
import {performance} from 'node:perf_hooks';
import {fileURLToPath, pathToFileURL} from 'node:url';
import path from 'node:path';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [source, expectedHash,...flags] = process.argv.slice(2);
const v2Mode=flags.includes('--v2-camera'),noVideo=flags.includes('--no-video');
if (!source || !path.isAbsolute(source) || !/^[a-f0-9]{64}$/.test(expectedHash ?? '') || flags.some(f=>!['--v2-camera','--no-video'].includes(f)) || (!v2Mode&&flags.length)) throw Error('Usage: node tools/ccd-sensor-proof.mjs <absolute-source.png> <sha256> [--v2-camera [--no-video]]');
// Video encoding is opt-in through an explicit local executable, never a personal-profile default.
const ffmpeg=process.env.BELKA_FFMPEG;
if(v2Mode&&!noVideo&&(!ffmpeg||!path.isAbsolute(ffmpeg)))throw Error('Video proof requires BELKA_FFMPEG set to an absolute ffmpeg executable path; use --v2-camera --no-video to skip encoding.');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const inputPng = await readFile(source); if (sha(inputPng) !== expectedHash) throw Error('Source SHA mismatch');
const out = path.join(root, 'artifacts', 'local', 'ccd-sensor-proof', new Date().toISOString().replace(/[:.]/g, '-'));
await mkdir(out, {recursive: true});
const compiled = path.join(out, 'ccd-sensor.mjs');
await build({entryPoints: [path.join(root, 'packages/avatar-core/src/ccd-sensor.ts')], outfile: compiled, bundle: true, platform: 'node', format: 'esm'});
const {CcdSensor, CCD_SENSOR_PRESETS, CCD_SENSOR_VERSION} = await import(pathToFileURL(compiled).href);
if(v2Mode){await cameraV2Proof();process.exit(0);}
const decode = spawnSync('python', ['-X', 'utf8', '-B', '-c', `import sys,struct,io
from PIL import Image
im=Image.open(io.BytesIO(sys.stdin.buffer.read())).convert('RGBA')
sys.stdout.buffer.write(struct.pack('<II',*im.size)+im.tobytes())`], {input: inputPng, windowsHide: true, maxBuffer: 16 * 1024 * 1024, timeout: 15000});
if (decode.status !== 0) throw Error('PNG decode failed: ' + decode.stderr?.toString());
const width = decode.stdout.readUInt32LE(0), height = decode.stdout.readUInt32LE(4);
if (width !== 1280 || height !== 720 || decode.stdout.length !== 8 + width * height * 4) throw Error('Proof requires exact native 1280x720 input');
const original = new Uint8ClampedArray(decode.stdout.subarray(8));
const originalHash = sha(original), contentSeconds = 12.375, seed = 39417;
const nativeOutputs = [original], results = [];
const lum = (a, i) => .2126 * a[i] + .7152 * a[i + 1] + .0722 * a[i + 2];
for (const preset of ['light', 'medium']) {
 const sensor = new CcdSensor({width, height, seed, preset});
 const result = sensor.process(original, contentSeconds).slice(); const comparedFrameDiagnostics = {...sensor.lastDiagnostics}; nativeOutputs.push(result);
 const next = sensor.process(original, contentSeconds + 1 / 12).slice();
 const shared = new CcdSensor({width, height, seed, preset}); shared.process(original, .1); shared.process(original, 3);
 if (sha(shared.process(original, contentSeconds)) !== sha(result)) throw Error('Preview/output equality failed');
 let dy = 0, dy2 = 0, rgbMax = 0, temporalSum = 0, gradientBefore = 0, gradientAfter = 0;
 const histogram = new Uint32Array(256), channelSum = [0, 0, 0];
 for (let i = 0; i < result.length; i += 4) {
  const deltaY = lum(result, i) - lum(original, i); dy += deltaY; dy2 += deltaY * deltaY;
  for (let c = 0; c < 3; c++) {const delta = result[i + c] - original[i + c], abs = Math.abs(delta); histogram[abs]++; rgbMax = Math.max(rgbMax, abs); channelSum[c] += delta; temporalSum += Math.abs(next[i + c] - result[i + c]);}
  if ((i / 4) % width) {gradientBefore += Math.abs(lum(original, i) - lum(original, i - 4)); gradientAfter += Math.abs(lum(result, i) - lum(result, i - 4));}
  if (result[i + 3] !== 255) throw Error('Alpha changed');
 }
 const pixels = width * height; let accum = 0, p99 = 0;
 for (; p99 < histogram.length; p99++) {accum += histogram[p99]; if (accum >= pixels * 3 * .99) break;}
 for (let n = 0; n < 4; n++) sensor.process(original, n / 12);
 const ms = []; for (let n = 0; n < 24; n++) {const start = performance.now(); sensor.process(original, n / 12); ms.push(performance.now() - start);}
 ms.sort((a,b) => a-b);
 results.push({preset, options: CCD_SENSOR_PRESETS[preset], nativeRgbaSha256: sha(result), meanLumaDelta: dy / pixels, lumaRmsDelta: Math.sqrt(dy2 / pixels), meanRgbDelta: channelSum.map(x=>x/pixels), maxRgbDelta: rgbMax, p99AbsRgbDelta: p99, horizontalGradientRatio: gradientAfter / gradientBefore, nextContentFrameMeanAbsRgbDelta: temporalSum / (pixels * 3), previewOutputPixelEqual: true, performance: {scope:'Node CPU pixel kernel only; excludes GPU readback/IPC/rendering', warmupFrames:4, measuredFrames:24, p50Ms:ms[12], p95Ms:ms[22], maxMs:ms[23]}, diagnostics: comparedFrameDiagnostics});
}
if (sha(original) !== originalHash) throw Error('Caller input changed');
const contact = path.join(out, 'before-light-medium.png');
const imageInput = Buffer.concat(nativeOutputs.map(a => Buffer.from(a.buffer, a.byteOffset, a.byteLength)));
const draw = spawnSync('python', ['-X', 'utf8', '-B', '-c', `import sys
from PIL import Image,ImageDraw,ImageFont
w,h=1280,720; raw=sys.stdin.buffer.read(); n=w*h*4
ims=[Image.frombytes('RGBA',(w,h),raw[k*n:(k+1)*n]).convert('RGB') for k in range(3)]
font=ImageFont.truetype('C:/Windows/Fonts/segoeui.ttf',15)
canvas=Image.new('RGB',(960,648),(24,24,26)); d=ImageDraw.Draw(canvas)
labels=['Original 1280 x 720','Light fine digital grain','Medium fine digital grain']
for k,im in enumerate(ims):
 x=k*320; d.text((x+8,5),labels[k],font=font,fill=(240,240,240))
 canvas.paste(im.resize((320,180),Image.Resampling.LANCZOS),(x,30))
 d.text((x+8,218),'Face detail: 1 source pixel = 1 pixel',font=font,fill=(210,210,215))
 canvas.paste(im.crop((480,120,800,376)),(x,242))
 d.text((x+8,505),'Dark cloth detail: 100%',font=font,fill=(210,210,215))
 canvas.paste(im.crop((350,540,670,648)),(x,533))
canvas.save(sys.argv[1],compress_level=9)`, contact], {input: imageInput, windowsHide: true, maxBuffer: 1024 * 1024, timeout: 15000});
if (draw.status !== 0) throw Error('Contact generation failed: ' + draw.stderr?.toString());
const evidence = {kind:'native-720p-ccd-candidate-proof-v1', version:CCD_SENSOR_VERSION, source:{path:source,pngSha256:expectedHash,width,height,originalRgbaSha256:originalHash,privateLocalOnly:true}, contentSeconds, seed, results, contact:{path:contact,sha256:sha(await readFile(contact)),bytes:(await readFile(contact)).length,wholeSceneThumbnailScale:.25,detailCropScale:1}, sourceUntouched:true, resamplingInSensor:false, productIntegration:false, physicalCcdCalibration:false, devicesOpened:false, newModelInference:false, sourceCodeSha256:sha(await readFile(path.join(root,'packages/avatar-core/src/ccd-sensor.ts')))};
await writeFile(path.join(out,'evidence.json'),JSON.stringify(evidence,null,2)+'\n');
console.log(JSON.stringify({out,results,contact:evidence.contact},null,2));


async function cameraV2Proof(){
 const decode=spawnSync('python',['-X','utf8','-B','-c',`import sys,io,struct
from PIL import Image
im=Image.open(io.BytesIO(sys.stdin.buffer.read())).convert('RGBA')
sys.stdout.buffer.write(struct.pack('<II',*im.size)+im.tobytes())`],{input:inputPng,windowsHide:true,maxBuffer:16*1024*1024,timeout:15000});
 if(decode.status!==0)throw Error('PIL decode failed');const W=decode.stdout.readUInt32LE(0),H=decode.stdout.readUInt32LE(4);
 if(W!==1280||H!==720)throw Error('Native720 required');const original=new Uint8ClampedArray(decode.stdout.subarray(8)),originalHash=sha(original);
 const TW=530,TH=298,seed=39417,time=12.375,names=['off','light','camera','camera-strong'],labels=['No filter','Old light (v1)','Camera v2','Camera v2 stronger'];
 const sensors=names.map(name=>name==='off'?null:new CcdSensor({width:W,height:H,seed,preset:name}));
 const native=sensors.map(s=>s?s.process(original,time).slice():original);
 const taps=(n,m)=>Array.from({length:m},(_,p)=>{const begin=p*n/m,end=(p+1)*n/m,a=[];for(let i=Math.floor(begin);i<Math.ceil(end);i++)a.push([Math.min(n-1,i),(Math.min(end,i+1)-Math.max(begin,i))/(end-begin)]);return a;});
 const xt=taps(W,TW),yt=taps(H,TH),horizontal=new Float32Array(TW*H*3);
 function resize(rgba){const a=new Uint8Array(TW*TH*3);
  for(let y=0;y<H;y++)for(let x=0;x<TW;x++)for(let c=0;c<3;c++){let value=0;for(const [px,weight]of xt[x])value+=rgba[(y*W+px)*4+c]*weight;horizontal[(y*TW+x)*3+c]=value;}
  for(let y=0;y<TH;y++)for(let x=0;x<TW;x++)for(let c=0;c<3;c++){let value=0;for(const [py,weight]of yt[y])value+=horizontal[(py*TW+x)*3+c]*weight;a[(y*TW+x)*3+c]=Math.round(value);}
  return a;
 }
 const thumbs=native.map(resize);
 function metrics(base,a,width,height,stride){let sum=0,sum2=0,edgeBefore=0,edgeAfter=0,edgeN=0,max=0;
  const y=(v,i)=>.2126*v[i]+.7152*v[i+1]+.0722*v[i+2];
  for(let p=0;p<width*height;p++){const i=p*stride,v=y(a,i)-y(base,i);sum+=v;sum2+=v*v;for(let c=0;c<3;c++)max=Math.max(max,Math.abs(a[i+c]-base[i+c]));if(p%width){const g=y(base,i)-y(base,i-stride);if(Math.abs(g)>=12){edgeBefore+=Math.abs(g);edgeAfter+=Math.abs(y(a,i)-y(a,i-stride));edgeN++;}}}
  return {meanLumaDelta:sum/(width*height),lumaRmsDelta:Math.sqrt(sum2/(width*height)),maxRgbDelta:max,strongEdgeMagnitudeRatio:edgeAfter/edgeBefore,strongEdgeSamples:edgeN};
 }
 let sourceBinding=null;try{const raw=await readFile(path.join(path.dirname(source),'motion.json'));if(raw.length<256*1024){const m=JSON.parse(raw);if(m.composition?.neutral?.sha256===expectedHash)sourceBinding=m.source;}}catch{}
 const results=[];
 for(let i=1;i<names.length;i++){
  const s=sensors[i],independent=new CcdSensor({width:W,height:H,seed,preset:names[i]});independent.process(original,1);if(sha(independent.process(original,time))!==sha(native[i]))throw Error('History determinism');
  for(let n=0;n<3;n++)s.process(original,n/8);const ms=[];for(let n=0;n<12;n++){const t=performance.now();s.process(original,n/8);ms.push(performance.now()-t);}ms.sort((a,b)=>a-b);
  results.push({preset:names[i],options:s.options,rgbaSha256:sha(native[i]),native720:metrics(original,native[i],W,H,4),thumbnail530:metrics(thumbs[0],thumbs[i],TW,TH,3),sharedTimePixelEqual:true,performance:{scope:'Node720p sensor only',samples:12,p50Ms:ms[6],p95Ms:ms[11],maxMs:ms[11]}});
 }
 const contact=path.join(out,'camera-v2-contact.png');
 const contactScript=`import sys
from PIL import Image,ImageDraw,ImageFont
w,h=1280,720;raw=sys.stdin.buffer.read();n=w*h*4
ims=[Image.frombytes('RGBA',(w,h),raw[k*n:(k+1)*n]).convert('RGB') for k in range(4)]
t=530*298*3;thumbs=[Image.frombytes('RGB',(530,298),raw[4*n+k*t:4*n+(k+1)*t]) for k in range(4)]
labels=['No filter','Old light (v1)','Camera v2','Camera v2 stronger'];font=ImageFont.truetype('C:/Windows/Fonts/segoeui.ttf',17)
canvas=Image.new('RGB',(1060,918),(23,23,25));d=ImageDraw.Draw(canvas)
for k,im in enumerate(ims):
 x=(k%2)*530;y=(k//2)*324;d.text((x+9,y+3),labels[k]+' | 530 x 300 meeting tile',font=font,fill='white');canvas.paste(thumbs[k],(x,y+25))
 x=k*265;d.text((x+7,656),labels[k]+' | native crop',font=font,fill='white');canvas.paste(im.crop((500,130,765,345)),(x,684))
d.text((9,899),'Static neutral source: texture comparison only; no animation or meeting receiver capture.',font=ImageFont.truetype('C:/Windows/Fonts/segoeui.ttf',13),fill=(195,195,200));canvas.save(sys.argv[1],compress_level=7)`;
 const drawn=spawnSync('python',['-X','utf8','-B','-c',contactScript,contact],{input:Buffer.concat([...native,...thumbs].map(a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength))),windowsHide:true,maxBuffer:1024*1024,timeout:20000});if(drawn.status!==0)throw Error('Contact failed: '+drawn.stderr);
 let video=null;
 if(!noVideo){
  const file=path.join(out,'camera-v2-preview.mp4');
  const label=spawnSync('python',['-X','utf8','-B','-c',`from PIL import Image,ImageDraw,ImageFont
import sys
im=Image.new('RGB',(1060,648),(23,23,25));d=ImageDraw.Draw(im);f=ImageFont.truetype('C:/Windows/Fonts/segoeui.ttf',17)
for k,s in enumerate(['No filter','Old light (v1)','Camera v2','Camera v2 stronger']):d.text(((k%2)*530+9,(k//2)*324+3),s+' | static source / texture only',font=f,fill='white')
sys.stdout.buffer.write(im.tobytes())`],{windowsHide:true,maxBuffer:3*1024*1024,timeout:10000});if(label.status!==0||label.stdout.length!==1060*648*3)throw Error('Labels failed');
  const ff=spawn(ffmpeg,['-hide_banner','-loglevel','error','-n','-f','rawvideo','-pixel_format','rgb24','-video_size','1060x648','-framerate','8','-i','pipe:0','-an','-c:v','libx264','-preset','fast','-crf','16','-maxrate','4M','-bufsize','4M','-pix_fmt','yuv420p','-movflags','+faststart',file],{windowsHide:true,stdio:['pipe','ignore','pipe']});
  let stderr='';ff.stderr.on('data',b=>{stderr=(stderr+b).slice(-16000);});const closed=new Promise((resolve,reject)=>{ff.once('error',reject);ff.once('close',code=>code===0?resolve():reject(Error('Encode failed: '+stderr)));});
  const timer=setTimeout(()=>ff.kill(),60000);ff.stdin.on('error',()=>{});
  try{for(let f=0;f<32;f++){const frame=Buffer.from(label.stdout);
    for(let k=0;k<4;k++){const rgb=resize(sensors[k]?sensors[k].process(original,time+f/8):original),x=(k%2)*530,y=(Math.floor(k/2))*324+25;for(let row=0;row<TH;row++)frame.set(rgb.subarray(row*TW*3,(row+1)*TW*3),((y+row)*1060+x)*3);}
    if(!ff.stdin.write(frame))await once(ff.stdin,'drain');
   }ff.stdin.end();await closed;
  }finally{clearTimeout(timer);}
  const encoded=await readFile(file);if(encoded.length>5_000_000)throw Error('Video exceeds5MB cap');
  const frame=spawnSync(ffmpeg,['-hide_banner','-loglevel','error','-ss','1','-i',file,'-frames:v','1','-f','rawvideo','-pix_fmt','rgb24','pipe:1'],{windowsHide:true,maxBuffer:3*1024*1024,timeout:20000});if(frame.status!==0||frame.stdout.length!==1060*648*3)throw Error('Encoded frame decode failed');
  const tiles=[];for(let k=0;k<4;k++){const a=new Uint8Array(TW*TH*3),x=(k%2)*530,y=Math.floor(k/2)*324+25;for(let row=0;row<TH;row++)a.set(frame.stdout.subarray(((y+row)*1060+x)*3,((y+row)*1060+x+TW)*3),row*TW*3);tiles.push(a);}
  video={path:file,bytes:encoded.length,sha256:sha(encoded),fps:8,frames:32,seconds:4,codec:'libx264 CRF16 constrained4Mbps yuv420p',postEncodeTileDeltas:names.slice(1).map((name,i)=>({preset:name,...metrics(tiles[0],tiles[i+1],TW,TH,3)})),meaning:'Local H264 texture preview only. Not actual meeting receiver compression or motion playback.'};
 }
 if(sha(original)!==originalHash)throw Error('Original mutated');
 const evidence={kind:'digital-camera-v2-visibility-proof',status:'candidates-awaiting-visual-choice',version:CCD_SENSOR_VERSION,source:{path:source,pngSha256:expectedHash,rgbaSha256:originalHash,sourceBinding,privateLocalOnly:true},width:W,height:H,seed,contentSeconds:time,results,thumbnail:{width:530,height:300,imageHeight:298,letterboxVerticalPixels:2,method:'separable area averaging, identical in measurements/contact/video for all four variants'},contact:{path:contact,bytes:(await readFile(contact)).length,sha256:sha(await readFile(contact)),nativeCropIs100Percent:true},video,references:[{url:'https://github.com/mattdesl/glsl-film-grain',license:'MIT',used:'grainSize and luminance-dependent amplitude concepts; independent TS two-pixel field, no shader code bundled'},{url:'https://github.com/exeldro/obs-shaderfilter/blob/master/data/examples/noise.shader',license:'GPL-2.0 repo',used:'read-only scale/channel/time control reference, no code copied and no OBS dependency'},{url:'https://github.com/dyne/frei0r/blob/master/src/filter/filmgrain/filmgrain.c',used:'examined then rejected subtractive grain, dust, flicker and source blur defaults'}],defaultChanged:false,legacyLightMediumBytesPreserved:true,physicalCcdCalibration:false,sourceCodeSha256:sha(await readFile(path.join(root,'packages/avatar-core/src/ccd-sensor.ts'))),actions:{newModelInference:false,sourceUploaded:false,deviceOpened:false,UIOpened:false,productionRendererChanged:false,rawFramesWrittenToDisk:false}};
 await writeFile(path.join(out,'evidence.json'),JSON.stringify(evidence,null,2)+'\n');console.log(JSON.stringify({out,results,contact:evidence.contact,video},null,2));
}
