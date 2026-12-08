import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {WebcamSensor,WEBCAM_SENSOR_WIDTH,WEBCAM_SENSOR_HEIGHT} from '../src/webcam-sensor.js';
const W=320,H=180;
const NATIVE={effectiveWidth:320 as const,lumaQuantizationStep:0,chromaQuantizationStep:0};
function solid(r=128,g=r,b=r):Uint8ClampedArray{const a=new Uint8ClampedArray(W*H*4);for(let i=0;i<a.length;i+=4)a.set([r,g,b,255],i);return a;}
function scene():Uint8ClampedArray{const a=solid();for(let y=0;y<H;y++)for(let x=0;x<W;x++){const i=(y*W+x)*4;a[i]=(x*7+y*3)%256;a[i+1]=(x*2+y*5)%256;a[i+2]=(x*3+y*11)%256;}return a;}
const hash=(a:Uint8ClampedArray)=>createHash('sha256').update(a).digest('hex');
const luma=(a:Uint8ClampedArray,i:number)=>.299*a[i]!+.587*a[i+1]!+.114*a[i+2]!;

test('native scene dimensions, opaque alpha and all-off processing preserve exact input bytes',()=>{
 const a=scene(),copy=a.slice(),s=new WebcamSensor({...NATIVE,blurSigma:0,grainStd:0,chromaSubsampling:false});
 assert.equal(WEBCAM_SENSOR_WIDTH,W);assert.equal(WEBCAM_SENSOR_HEIGHT,H);assert.equal(s.process(a,0).length,a.length);assert.deepEqual(s.process(a,0),copy);assert.deepEqual(a,copy);
 assert.throws(()=>s.process(new Uint8Array(4),0),/320x180/);a[3]=0;assert.throws(()=>s.process(a,0),/opaque/);
});

test('whole-scene sensor retains solid-color exposure and hue with no spatial displacement',()=>{
 const s=new WebcamSensor({...NATIVE,grainStd:0});
 for(const [r,g,b]of [[0,0,0],[255,255,255],[128,128,128],[142,83,57],[40,120,210],[255,0,0],[0,255,0],[0,0,255]]){
  const input=solid(r,g,b),out=s.process(input,0);assert.deepEqual(out,input);
 }
 const impulse=solid(0);const center=(90*W+160)*4;impulse.set([255,255,255,255],center);
 const blurred=new WebcamSensor({...NATIVE,grainStd:0,blurSigma:.5,adaptiveSoftening:false}).process(impulse,0);let total=0,cx=0,cy=0,max=0,maximum=-1;
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){const value=blurred[(y*W+x)*4]!;total+=value;cx+=x*value;cy+=y*value;if(value>max){max=value;maximum=y*W+x;}}
 assert.equal(maximum,90*W+160);assert.equal(cx/total,160);assert.equal(cy/total,90);assert.ok(blurred[center]!<255);assert.equal(blurred[center-4],blurred[center+4]);assert.equal(blurred[center-W*4],blurred[center+W*4]);
});

test('chroma subsampling reduces alternating color detail while preserving native luma structure',()=>{
 const input=solid();for(let y=0;y<H;y++)for(let x=0;x<W;x++)input.set(x%2?[160,76,76,255]:[76,119,76,255],(y*W+x)*4);
 const output=new WebcamSensor({...NATIVE,blurSigma:0,grainStd:0}).process(input,0);let before=0,after=0,maxLumaError=0;
 for(let x=10;x<310;x++){const i=(90*W+x)*4;before+=Math.abs((input[i]!-input[i+1]!)-(input[i-4]!-input[i-3]!));after+=Math.abs((output[i]!-output[i+1]!)-(output[i-4]!-output[i-3]!));maxLumaError=Math.max(maxLumaError,Math.abs(luma(input,i)-luma(output,i)));}
 assert.ok(after<before*.2);assert.ok(maxLumaError<1);assert.ok(output.every((value,index)=>index%4!==3||value===255));
});

test('grain remains gray, weak and unbiased without a color cast or global darkening',()=>{
 const input=solid(128),output=new WebcamSensor({...NATIVE,blurSigma:0,chromaSubsampling:false,grainStd:.8,seed:7331}).process(input,1);let mean=0,min=255,max=0;
 for(let i=0;i<output.length;i+=4){assert.equal(output[i],output[i+1]);assert.equal(output[i],output[i+2]);mean+=output[i]!;min=Math.min(min,output[i]!);max=Math.max(max,output[i]!);}
 mean/=W*H;assert.ok(Math.abs(mean-128)<.03);assert.ok(min>=126&&max<=130);assert.ok(min<128&&max>128);
});

test('equal options and content time produce identical pixels after different 4 and 8 FPS histories',()=>{
 const input=scene(),low=new WebcamSensor({seed:194}),high=new WebcamSensor({seed:194});
 for(let tick=0;tick<=32;tick++){const time=tick/8,actual=hash(high.process(input,time));if(tick%2===0)assert.equal(hash(low.process(input,time)),actual);}
 assert.equal(hash(low.process(input,9.375)),hash(high.process(input,9.375)));
});

test('repeated idle draws keep one grain pattern within a content bucket, independent of call order',()=>{
 const input=solid(),s=new WebcamSensor({seed:31}),a=hash(s.process(input,1));
 for(const t of [1.01,1.125,1.24,1.249999])assert.equal(hash(s.process(input,t)),a);
 assert.equal(s.lastDiagnostics.timeBucket,4);assert.notEqual(hash(s.process(input,1.25)),a);assert.equal(hash(s.process(input,1)),a);
 assert.notEqual(hash(new WebcamSensor({seed:32}).process(input,1)),a);
});

test('conservative detail hint reduces a fixed small blur on smooth inputs and never certifies quality',()=>{
 const ramp=solid();for(let y=0;y<H;y++)for(let x=0;x<W;x++){const v=Math.round(x/2);ramp.set([v,v,v,255],(y*W+x)*4);}
 const s=new WebcamSensor({...NATIVE,grainStd:0,blurSigma:.55});s.process(ramp,0);assert.equal(s.lastDiagnostics.appliedBlurMix,.35);
 const checker=solid();for(let y=0;y<H;y++)for(let x=0;x<W;x++){const v=(Math.floor(x/16)+Math.floor(y/16))%2?230:25;checker.set([v,v,v,255],(y*W+x)*4);}
 s.process(checker,0);assert.equal(s.lastDiagnostics.appliedBlurMix,1);assert.ok(s.lastDiagnostics.edgeSamples>=32);assert.ok(s.options.blurSigma<=.55);assert.equal(Object.hasOwn(s.lastDiagnostics,'cameraQuality'),false);
});

test('buffers are reused without touching caller pixels and previous output cannot be reprocessed cumulatively',()=>{
 const input=scene(),copy=input.slice(),s=new WebcamSensor();const first=s.process(input,0),saved=first.slice();assert.deepEqual(input,copy);
 const second=s.process(input,1);assert.equal(first,second);assert.notDeepEqual(second,saved);assert.throws(()=>s.process(second,2),/untouched scene/);assert.deepEqual(input,copy);
});

test('invalid configuration or time fails without opening devices or accepting unbounded texture settings',()=>{
 for(const settings of [{blurSigma:.56},{blurSigma:-.1},{grainStd:1.21},{grainStd:NaN},{grainHz:60},{grainHz:2.5},{seed:Infinity},{seed:1.5},{effectiveWidth:241 as 240},{lumaQuantizationStep:5},{lumaQuantizationStep:1.5},{chromaQuantizationStep:9}])assert.throws(()=>new WebcamSensor(settings));
 const s=new WebcamSensor(),input=solid();for(const time of [-1,NaN,Infinity,Number.MAX_VALUE])assert.throws(()=>s.process(input,time),/content time/);
});


test('B defaults use effective 240x135 with no stacked Gaussian blur and bounded Y/C quantization',()=>{
 const s=new WebcamSensor();s.process(scene(),0);assert.equal(s.options.effectiveWidth,240);assert.equal(s.options.blurSigma,0);assert.equal(s.options.grainStd,1.2);assert.equal(s.options.lumaQuantizationStep,2);assert.equal(s.options.chromaQuantizationStep,4);assert.equal(s.lastDiagnostics.effectiveHeight,135);assert.equal(s.lastDiagnostics.resampling,'center-bilinear');assert.equal(s.lastDiagnostics.appliedBlurMix,0);
});

test('centered resolution reduction preserves scene position and suppresses fine detail without a geometric warp',()=>{
 const input=solid(0);for(let y=60;y<120;y++)for(let x=128;x<192;x++)input.set([220,220,220,255],(y*W+x)*4);
 const output=new WebcamSensor({grainStd:0,chromaSubsampling:false,lumaQuantizationStep:0,chromaQuantizationStep:0}).process(input,0);let total=0,cx=0,cy=0;
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){const v=output[(y*W+x)*4]!;total+=v;cx+=v*x;cy+=v*y;if(x<126||x>193||y<58||y>121)assert.equal(v,0);}
 assert.ok(Math.abs(cx/total-159.5)<.05);assert.ok(Math.abs(cy/total-89.5)<.05);
 const stripes=solid(0);for(let y=0;y<H;y++)for(let x=0;x<W;x++)stripes.set(x%2?[255,255,255,255]:[0,0,0,255],(y*W+x)*4);
 const reduced=new WebcamSensor({grainStd:0,chromaSubsampling:false,lumaQuantizationStep:0,chromaQuantizationStep:0}).process(stripes,0);let variation=0;for(let x=1;x<W;x++)variation+=Math.abs(reduced[(90*W+x)*4]!-reduced[(90*W+x-1)*4]!);assert.ok(variation<(W-1)*255*.6);
});

test('default B keeps solid-scene mean exposure and hue near the source across brightness levels',()=>{
 const sensor=new WebcamSensor({seed:7331});for(const rgb of [[0,0,0],[16,16,16],[128,128,128],[240,240,240],[255,255,255],[142,83,57],[40,120,210]]){
  const input=solid(...rgb as [number,number,number]),output=sensor.process(input,1.25),means=[0,0,0];for(let i=0;i<output.length;i+=4)for(let c=0;c<3;c++)means[c]!+=output[i+c]!;
  // Clipping zero-mean noise at 0/255 has a small unavoidable bias; midtones remain unbiased.
  const tolerance=rgb.every(v=>v===0)||rgb.every(v=>v===255)?1.5:.05;
  for(let c=0;c<3;c++)assert.ok(Math.abs(means[c]!/(W*H)-rgb[c]!)<tolerance,'Bounded clipped noise, no exposure curve or persistent cast: '+rgb+' channel '+c);
 }
});

test('legacy A remains exactly available and disabling B resampling/quantization is explicit',()=>{
 const sensor=new WebcamSensor({...NATIVE,blurSigma:.5,grainStd:.8});sensor.process(scene(),0);assert.equal(sensor.lastDiagnostics.resampling,'none');assert.equal(sensor.lastDiagnostics.lumaQuantizationStep,0);assert.equal(sensor.lastDiagnostics.chromaQuantizationStep,0);
 const native=new WebcamSensor({...NATIVE,blurSigma:0,grainStd:0,chromaSubsampling:false});assert.deepEqual(native.process(scene(),0),scene());
});
