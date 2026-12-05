import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {CcdSensor, CCD_SENSOR_PRESETS} from '../src/ccd-sensor.js';
const W = 128, H = 96;
const hash = (a: Uint8Array | Uint8ClampedArray) => createHash('sha256').update(a).digest('hex');
function solid(value: number): Uint8ClampedArray {
  const a = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < a.length; i += 4) a.set([value, value, value, 255], i);
  return a;
}
function stats(input: Uint8ClampedArray, output: Uint8ClampedArray) {
  let mean = 0, squared = 0;
  for (let i = 0; i < input.length; i += 4) {
    const delta = .2126 * (output[i]! - input[i]!) + .7152 * (output[i + 1]! - input[i + 1]!) + .0722 * (output[i + 2]! - input[i + 2]!);
    mean += delta; squared += delta * delta;
  }
  const count = input.length / 4; mean /= count;
  return {mean, std: Math.sqrt(squared / count - mean * mean)};
}
test('native 720p default, exact off setting and caller-owned input are retained', () => {
  const defaults = new CcdSensor(); assert.equal(defaults.width, 1280); assert.equal(defaults.height, 720);
  const s = new CcdSensor({width: W, height: H, lumaStd: 0, shadowLumaBoost: 0, chromaStd: 0, shadowChromaBoost: 0});
  const input = solid(128); for (let i = 0; i < input.length; i += 4) {input[i] = i % 251; input[i + 2] = i % 199;}
  const copy = input.slice(); assert.deepEqual(s.process(input, 1), copy); assert.deepEqual(input, copy);
});
test('same content time matches independently rendered preview/output across histories', () => {
  const a = new CcdSensor({width: W, height: H, seed: 394});
  const b = new CcdSensor({width: W, height: H, seed: 394}); const input = solid(128);
  for (let i = 0; i < 13; i++) a.process(input, i / 8);
  for (let i = 0; i < 29; i++) b.process(input, i / 16);
  assert.equal(hash(a.process(input, 2.125)), hash(b.process(input, 2.125)));
  assert.notEqual(hash(a.process(input, 2.125)), hash(a.process(input, 2.125001)));
  assert.notEqual(hash(a.process(input, 2.125)), hash(new CcdSensor({width: W, height: H, seed: 395}).process(input, 2.125)));
  assert.equal(hash(a.process(input, 4294.967296)), hash(b.process(input, 4294.967296)));
});
test('alternating one-pixel detail is not blurred, displaced or downsampled', () => {
  const input = solid(0);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) input.set((x + y) % 2 ? [220, 220, 220, 255] : [32, 32, 32, 255], (y * W + x) * 4);
  const before = input.slice(); const sensor = new CcdSensor({width: W, height: H, seed: 394}); const output = sensor.process(input, 1);
  for (let i = 0; i < output.length; i += 4) {assert.ok(Math.abs(output[i]! - input[i]!) <= 5); assert.equal(output[i + 3], 255);}
  assert.deepEqual(input, before); assert.equal(sensor.lastDiagnostics.resampling, 'none');
});
test('centered fine noise keeps exposure, increases gently in shadows and has bounded chroma', () => {
  for (const preset of ['light', 'medium'] as const) {
    const sensor = new CcdSensor({width: W, height: H, seed: 7794, preset});
    const low = solid(24), mid = solid(128), high = solid(224);
    const lo = stats(low, sensor.process(low, .5)), mi = stats(mid, sensor.process(mid, .5)), hi = stats(high, sensor.process(high, .5));
    assert.ok(Math.abs(lo.mean) < .05); assert.ok(Math.abs(mi.mean) < .05); assert.ok(Math.abs(hi.mean) < .05);
    assert.ok(lo.std > hi.std * 1.35); assert.ok(lo.std < 2.4); assert.ok(hi.std < 1.4);
    const output = sensor.process(mid, .5); let chromaSquared = 0;
    for (let i = 0; i < output.length; i += 4) chromaSquared += (output[i]! - output[i + 2]!) ** 2;
    assert.ok(chromaSquared > 0); assert.ok(Math.sqrt(chromaSquared / (W * H)) < 2);
  }
  assert.ok(CCD_SENSOR_PRESETS.light.lumaStd < CCD_SENSOR_PRESETS.medium.lumaStd);
});
test('output cannot be cumulatively reprocessed and call order never leaves temporal trails', () => {
  const sensor = new CcdSensor({width: W, height: H}), input = solid(128);
  const before = hash(sensor.process(input, 1)); sensor.process(solid(32), 2);
  assert.equal(hash(sensor.process(input, 1)), before);
  const output = sensor.process(input, 3); assert.throws(() => sensor.process(output, 4), /original scene/);
  assert.throws(() => sensor.process(new Uint8Array(output.buffer), 4), /original scene/);
});
test('invalid dimensions, amplitude, alpha and content time fail before processing', () => {
  for (const options of [{width: 0}, {height: 2161}, {width: 4096, height: 2160}, {width: 1.5}, {seed: Infinity}, {seed: 2.5}, {lumaStd: -1}, {chromaStd: 1}, {shadowChromaBoost: NaN}, {preset: 'vhs' as 'light'}]) assert.throws(() => new CcdSensor(options));
  const s = new CcdSensor({width: W, height: H}), input = solid(128);
  assert.throws(() => s.process(new Uint8Array(4), 0), /dimensions/);
  for (const value of [-1, Infinity, NaN, Number.MAX_VALUE]) assert.throws(() => s.process(input, value), /content time/);
  input[3] = 0; assert.throws(() => s.process(input, 0), /opaque/);
});


test('legacy light and medium keep their exact pre-v2 bytes', () => {
  const expected = {light:'b1f9315013e8b284ce1a026857be1665bad8613f0289abfca46d74022d7fe69d',medium:'c9ecf408b0563cfccc74adcde02c5ac4a54f18a90a16af40ce1ad2f00a602f55'};
  for (const preset of ['light','medium'] as const) assert.equal(hash(new CcdSensor({width:W,height:H,seed:7794,preset}).process(solid(128),.5)),expected[preset]);
  assert.equal(new CcdSensor().options.preset,'light');
});
test('camera v2 grain has short spatial correlation and survives a two-pixel thumbnail average', () => {
  const measure = (preset:'light'|'camera'|'camera-strong') => {
    const input=solid(128),out=new CcdSensor({width:W,height:H,seed:7794,preset}).process(input,.5),noise=new Float64Array(W*H);
    let mean=0,variance=0,covariance=0;
    for(let p=0;p<noise.length;p++){const i=p*4;noise[p]=.2126*(out[i]!-128)+.7152*(out[i+1]!-128)+.0722*(out[i+2]!-128);mean+=noise[p]!;variance+=noise[p]!**2;if(p%W)covariance+=noise[p]!*noise[p-1]!;}
    let reduced=0,count=0;for(let y=0;y<H;y+=2)for(let x=0;x<W;x+=2){const p=y*W+x,v=(noise[p]!+noise[p+1]!+noise[p+W]!+noise[p+W+1]!)/4;reduced+=v*v;count++;}
    return {mean:mean/noise.length,std:Math.sqrt(variance/noise.length),retained:Math.sqrt(reduced/count/(variance/noise.length)),adjacent:covariance/variance};
  };
  const legacy=measure('light'),normal=measure('camera'),strong=measure('camera-strong');
  assert.ok(Math.abs(legacy.adjacent)<.1);assert.ok(normal.adjacent>.35);assert.ok(strong.adjacent>.35);
  assert.ok(normal.retained>legacy.retained+.15);assert.ok(strong.std>normal.std);assert.ok(Math.abs(normal.mean)<.2);assert.ok(Math.abs(strong.mean)<.25);
});
test('camera candidates retain no-history determinism, opaque pixels and exact off behavior',()=>{
  for(const preset of ['camera','camera-strong'] as const){
    const input=solid(128),copy=input.slice(),a=new CcdSensor({width:W,height:H,seed:47,preset}),b=new CcdSensor({width:W,height:H,seed:47,preset});
    const first=hash(a.process(input,2.125));for(let i=0;i<17;i++)b.process(input,i/8);
    assert.equal(hash(b.process(input,2.125)),first);assert.notEqual(hash(a.process(input,2.125001)),first);assert.deepEqual(input,copy);
    const result=a.process(input,4);assert.throws(()=>a.process(result,5),/original scene/);assert.ok(result.every((v,i)=>i%4!==3||v===255));
    const off=new CcdSensor({width:W,height:H,preset,lumaStd:0,shadowLumaBoost:0,chromaStd:0,shadowChromaBoost:0,saturation:1});assert.deepEqual(off.process(input,1),copy);
  }
  for(const value of [{spatialGrain:'yes'}, {fixedPatternFraction:.26}, {saturation:.89}, {preset:'camera',lumaStd:3.51}, {preset:'camera-strong',shadowChromaBoost:1.1}])assert.throws(()=>new CcdSensor(value as any));
});
