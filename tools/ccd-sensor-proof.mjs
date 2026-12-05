/** Offline candidate proof; no product, camera, media device, model or network. */
import {build} from 'esbuild';
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {performance} from 'node:perf_hooks';
import {fileURLToPath, pathToFileURL} from 'node:url';
import path from 'node:path';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [source, expectedHash] = process.argv.slice(2);
if (!source || !path.isAbsolute(source) || !/^[a-f0-9]{64}$/.test(expectedHash ?? '') || process.argv.length !== 4) throw Error('Usage: node tools/ccd-sensor-proof.mjs <absolute-source.png> <sha256>');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const inputPng = await readFile(source); if (sha(inputPng) !== expectedHash) throw Error('Source SHA mismatch');
const out = path.join(root, 'artifacts', 'local', 'ccd-sensor-proof', new Date().toISOString().replace(/[:.]/g, '-'));
await mkdir(out, {recursive: true});
const compiled = path.join(out, 'ccd-sensor.mjs');
await build({entryPoints: [path.join(root, 'packages/avatar-core/src/ccd-sensor.ts')], outfile: compiled, bundle: true, platform: 'node', format: 'esm'});
const {CcdSensor, CCD_SENSOR_PRESETS, CCD_SENSOR_VERSION} = await import(pathToFileURL(compiled).href);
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
