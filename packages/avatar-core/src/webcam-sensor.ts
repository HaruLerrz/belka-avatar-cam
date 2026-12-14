/** A small whole-scene low-resolution camera texture, not a camera-quality classifier.
 * Feed the untouched opaque 320x180 scene each time, then upscale the returned pixels.
 * No crop, geometric warp, bokeh, exposure curve, white balance, media device or model.
 */
export const WEBCAM_SENSOR_WIDTH=320,WEBCAM_SENSOR_HEIGHT=180;
export const WEBCAM_SENSOR_VERSION='webcam-sensor-b-1' as const;
const WIDTH=WEBCAM_SENSOR_WIDTH,HEIGHT=WEBCAM_SENSOR_HEIGHT,PIXELS=WIDTH*HEIGHT;
const HALF_WIDTH=WIDTH/2,HALF_HEIGHT=HEIGHT/2;
export interface WebcamSensorOptions {
 readonly seed?:number;
 /** 240 uses a centered 320x180 -> 240x135 -> 320x180 bilinear sampling pass. */
 readonly effectiveWidth?:240|320;
 /** Optional legacy luma softening. Default zero avoids stacking blur on the resample. */
 readonly blurSigma?:number;
 /** Neutral luma noise in 8-bit code values; zero disables it. */
 readonly grainStd?:number;
 readonly chromaSubsampling?:boolean;
 /** Quantize content time, never count callbacks; shared 4Hz buckets avoid 60Hz particles. */
 readonly grainHz?:number;
 readonly adaptiveSoftening?:boolean;
 /** Small Y/Cb/Cr code steps with seeded subtractive dither; zero disables quantization. */
 readonly lumaQuantizationStep?:number;
 readonly chromaQuantizationStep?:number;
}
export interface WebcamSensorDiagnostics {
 readonly timeBucket:number;readonly effectiveWidth:240|320;readonly effectiveHeight:135|180;
 readonly resampling:'center-bilinear'|'none';readonly lumaQuantizationStep:number;readonly chromaQuantizationStep:number;
 readonly appliedBlurMix:number;readonly edgeRatio:number;readonly edgeSamples:number;
 readonly grainStd:number;readonly grainHz:number;readonly chromaSubsampling:boolean;
}
export const DEFAULT_WEBCAM_SENSOR=Object.freeze({seed:1,effectiveWidth:240 as 240|320,blurSigma:0,grainStd:1.2,chromaSubsampling:true,grainHz:4,adaptiveSoftening:true,lumaQuantizationStep:2,chromaQuantizationStep:4});
const bounded=(value:number,name:string,min:number,max:number):number=>{
 if(!Number.isFinite(value)||value<min||value>max)throw new RangeError(name+' is outside the supported camera-texture range.');
 return value;
};
function mix32(value:number):number{value=Math.imul(value^(value>>>16),0x7feb352d);value=Math.imul(value^(value>>>15),0x846ca68b);return(value^(value>>>16))>>>0;}
interface SamplingAxis {lo:Int16Array;hi:Int16Array;weight:Float32Array}
function samplingAxis(sourceSize:number,targetSize:number):SamplingAxis{
 const lo=new Int16Array(targetSize),hi=new Int16Array(targetSize),weight=new Float32Array(targetSize);
 for(let p=0;p<targetSize;p++){const position=(p+.5)*sourceSize/targetSize-.5,lower=Math.floor(position);lo[p]=Math.max(0,Math.min(sourceSize-1,lower));hi[p]=Math.max(0,Math.min(sourceSize-1,lower+1));weight[p]=position-lower;}
 return{lo,hi,weight};
}
function resample(input:Uint8Array|Uint8ClampedArray,sourceWidth:number,target:Uint8ClampedArray,targetWidth:number,targetHeight:number,x:SamplingAxis,y:SamplingAxis):void{
 for(let py=0;py<targetHeight;py++){const row0=y.lo[py]!*sourceWidth,row1=y.hi[py]!*sourceWidth,fy=y.weight[py]!;
  for(let px=0;px<targetWidth;px++){const x0=x.lo[px]!,x1=x.hi[px]!,fx=x.weight[px]!,out=(py*targetWidth+px)*4,i00=(row0+x0)*4,i01=(row0+x1)*4,i10=(row1+x0)*4,i11=(row1+x1)*4;
   for(let c=0;c<3;c++)target[out+c]=(input[i00+c]!*(1-fx)+input[i01+c]!*fx)*(1-fy)+(input[i10+c]!*(1-fx)+input[i11+c]!*fx)*fy;
   target[out+3]=255;
  }
 }
}
function quantize(value:number,step:number,state:number):number{
 if(step===0)return value;const d=(mix32(state)/4294967296-.5)*step;return Math.round((value+d)/step)*step-d;
}
/** Returns a reused owned buffer; consume it before the next call. Equal options, original
 * pixels and shared content time produce equal bytes in Node/browser regardless of history.
 * Legacy A: effectiveWidth:320, blurSigma:.5, grainStd:.8, both quantization steps:0.
 */
export class WebcamSensor {
 readonly width=WIDTH;readonly height=HEIGHT;
 readonly options:Readonly<Required<WebcamSensorOptions>>;
 private readonly originalY=new Float32Array(PIXELS);
 private readonly horizontalY=new Float32Array(PIXELS);
 private readonly cb=new Float32Array(HALF_WIDTH*HALF_HEIGHT);
 private readonly cr=new Float32Array(HALF_WIDTH*HALF_HEIGHT);
 private readonly output=new Uint8ClampedArray(PIXELS*4);
 private readonly reduced=new Uint8ClampedArray(240*135*4);
 private readonly reconstructed=new Uint8ClampedArray(PIXELS*4);
 private readonly downX=samplingAxis(WIDTH,240);private readonly downY=samplingAxis(HEIGHT,135);
 private readonly upX=samplingAxis(240,WIDTH);private readonly upY=samplingAxis(135,HEIGHT);
 private readonly ix=samplingAxis(HALF_WIDTH,WIDTH);private readonly iy=samplingAxis(HALF_HEIGHT,HEIGHT);
 private readonly sideWeight:number;
 private diagnostics:WebcamSensorDiagnostics={timeBucket:0,effectiveWidth:240,effectiveHeight:135,resampling:'center-bilinear',lumaQuantizationStep:2,chromaQuantizationStep:4,appliedBlurMix:0,edgeRatio:0,edgeSamples:0,grainStd:0,grainHz:4,chromaSubsampling:true};
 get lastDiagnostics():Readonly<WebcamSensorDiagnostics>{return this.diagnostics;}
 constructor(options:WebcamSensorOptions={}){
  const settings={...DEFAULT_WEBCAM_SENSOR,...options};
  if(!Number.isSafeInteger(settings.seed))throw new RangeError('Sensor seed must be a safe integer.');
  bounded(settings.blurSigma,'blurSigma',0,.55);bounded(settings.grainStd,'grainStd',0,1.2);bounded(settings.grainHz,'grainHz',1,8);
  bounded(settings.lumaQuantizationStep,'lumaQuantizationStep',0,4);bounded(settings.chromaQuantizationStep,'chromaQuantizationStep',0,8);
  if((settings.effectiveWidth!==240&&settings.effectiveWidth!==320)||!Number.isInteger(settings.grainHz)||!Number.isInteger(settings.lumaQuantizationStep)||!Number.isInteger(settings.chromaQuantizationStep)||typeof settings.chromaSubsampling!=='boolean'||typeof settings.adaptiveSoftening!=='boolean')throw new TypeError('Invalid sensor resolution, quantization or time-grid setting.');
  this.options=Object.freeze({...settings,seed:settings.seed>>>0});
  const side=settings.blurSigma===0?0:Math.exp(-1/(2*settings.blurSigma**2));this.sideWeight=side/(1+2*side);
 }
 process(input:Uint8Array|Uint8ClampedArray,contentSeconds:number):Uint8ClampedArray{
  if(!(input instanceof Uint8Array||input instanceof Uint8ClampedArray)||input.length!==PIXELS*4)throw new RangeError('Sensor input must be native opaque 320x180 RGBA.');
  if(input.buffer===this.output.buffer)throw new Error('Feed the untouched scene, not the previous sensor output.');
  const bucket=Math.floor(contentSeconds*this.options.grainHz);
  if(!Number.isFinite(contentSeconds)||contentSeconds<0||!Number.isSafeInteger(bucket))throw new RangeError('Sensor content time must be finite, nonnegative seconds.');
  for(let i=3;i<input.length;i+=4)if(input[i]!==255)throw new Error('Sensor requires a complete opaque scene.');
  let scene=input;
  if(this.options.effectiveWidth===240){resample(input,WIDTH,this.reduced,240,135,this.downX,this.downY);resample(this.reduced,240,this.reconstructed,WIDTH,HEIGHT,this.upX,this.upY);scene=this.reconstructed;}
  const y=this.originalY,temporary=this.horizontalY,out=this.output;
  for(let p=0,i=0;p<PIXELS;p++,i+=4)y[p]=.299*scene[i]!+.587*scene[i+1]!+.114*scene[i+2]!;
  // Optional legacy hint only limits a blur; it never establishes webcam quality.
  let edges=0,curvature=0,gradient=0;
  if(this.options.adaptiveSoftening&&this.sideWeight>0){
   for(let py=2;py<HEIGHT-2;py+=2)for(let px=2;px<WIDTH-2;px+=2){const p=py*WIDTH+px,c=y[p]!,l=y[p-1]!,r=y[p+1]!,u=y[p-WIDTH]!,d=y[p+WIDTH]!;
    const slope=Math.max(Math.abs(r-l),Math.abs(d-u))/2;if(slope<4)continue;
    edges++;gradient+=slope;curvature+=Math.abs(4*c-l-r-u-d);
   }
  }
  const ratio=gradient?curvature/gradient:0,blurMix=this.sideWeight===0?0:!this.options.adaptiveSoftening?1:edges<32||ratio<.65?.35:1;
  const side=this.sideWeight*blurMix,center=1-2*side;
  if(side>0){for(let py=0;py<HEIGHT;py++){const row=py*WIDTH;for(let px=0;px<WIDTH;px++){const p=row+px;temporary[p]=center*y[p]!+side*(y[row+Math.max(0,px-1)]!+y[row+Math.min(WIDTH-1,px+1)]!);}}}
  if(this.options.chromaSubsampling){
   for(let py=0;py<HEIGHT;py+=2)for(let px=0;px<WIDTH;px+=2){let cb=0,cr=0;
    for(let dy=0;dy<2;dy++)for(let dx=0;dx<2;dx++){const p=(py+dy)*WIDTH+px+dx,i=p*4;cb+=(scene[i+2]!-y[p]!)/1.772;cr+=(scene[i]!-y[p]!)/1.402;}
    const q=(py/2)*HALF_WIDTH+px/2;this.cb[q]=cb/4;this.cr[q]=cr/4;
   }
  }
  const timeSeed=mix32(this.options.seed^mix32(bucket>>>0)^mix32(Math.floor(bucket/4294967296)));let state=timeSeed;if(state===0)state=0x9e3779b9;
  const noiseScale=this.options.grainStd*Math.sqrt(6);
  for(let py=0;py<HEIGHT;py++){
   const row=py*WIDTH,up=Math.max(0,py-1)*WIDTH,down=Math.min(HEIGHT-1,py+1)*WIDTH;
   const cy0=this.iy.lo[py]!*HALF_WIDTH,cy1=this.iy.hi[py]!*HALF_WIDTH,fy=this.iy.weight[py]!;
   for(let px=0;px<WIDTH;px++){
    const p=row+px,i=p*4;let luminance=side>0?center*temporary[p]!+side*(temporary[up+px]!+temporary[down+px]!):y[p]!;
    let noise=0;if(noiseScale){state^=state<<13;state^=state>>>17;state^=state<<5;const a=(state>>>0)/4294967296;state^=state<<13;state^=state>>>17;state^=state<<5;noise=(a+(state>>>0)/4294967296-1)*noiseScale;}
    luminance+=noise;
    if(this.options.chromaSubsampling){
     const x0=this.ix.lo[px]!,x1=this.ix.hi[px]!,fx=this.ix.weight[px]!;
     const cb0=this.cb[cy0+x0]!*(1-fx)+this.cb[cy0+x1]!*fx,cb1=this.cb[cy1+x0]!*(1-fx)+this.cb[cy1+x1]!*fx;
     const cr0=this.cr[cy0+x0]!*(1-fx)+this.cr[cy0+x1]!*fx,cr1=this.cr[cy1+x0]!*(1-fx)+this.cr[cy1+x1]!*fx;
     const cb=cb0*(1-fy)+cb1*fy,cr=cr0*(1-fy)+cr1*fy,red=luminance+1.402*cr,blue=luminance+1.772*cb;
     out[i]=red;out[i+1]=(luminance-.299*red-.114*blue)/.587;out[i+2]=blue;
    }else{const delta=luminance-y[p]!;out[i]=scene[i]!+delta;out[i+1]=scene[i+1]!+delta;out[i+2]=scene[i+2]!+delta;}
    out[i+3]=255;
   }
  }
  const yStep=this.options.lumaQuantizationStep,cStep=this.options.chromaQuantizationStep;
  if(yStep||cStep){for(let p=0,i=0;p<PIXELS;p++,i+=4){const r=out[i]!,g=out[i+1]!,b=out[i+2]!,luma=.299*r+.587*g+.114*b,s=mix32(timeSeed^p);
   const qy=quantize(luma,yStep,s^0x49cb),qcb=quantize((b-luma)/1.772,cStep,s^0x920d),qcr=quantize((r-luma)/1.402,cStep,s^0x86ab),red=qy+1.402*qcr,blue=qy+1.772*qcb;
   out[i]=red;out[i+1]=(qy-.299*red-.114*blue)/.587;out[i+2]=blue;
  }}
  this.diagnostics=Object.freeze({timeBucket:bucket,effectiveWidth:this.options.effectiveWidth,effectiveHeight:this.options.effectiveWidth===240?135:180,resampling:this.options.effectiveWidth===240?'center-bilinear':'none',lumaQuantizationStep:yStep,chromaQuantizationStep:cStep,appliedBlurMix:blurMix,edgeRatio:ratio,edgeSamples:edges,grainStd:this.options.grainStd,grainHz:this.options.grainHz,chromaSubsampling:this.options.chromaSubsampling});
  return out;
 }
}
