/** Bounded manual 2D person-layer lean. No model, face coordinates, clock, UI or file I/O.
 * It cannot reconstruct hidden anatomy/background or turn one photograph into 3D.
 */
export interface BodyLeanPose {readonly sideways:number;readonly forward:number}
export interface BodyLeanAssets {
 readonly width:number;readonly height:number;
 readonly mask:{readonly width:number;readonly height:number;readonly alpha:Uint8Array};
 readonly background:{readonly width:number;readonly height:number;readonly rgba:Uint8Array};
}
export interface BodyLeanReport {
 readonly changedPixels:number;readonly revealedEquivalentPixels:number;
 readonly influencePixels:number;readonly retainedAssetBytes:number;readonly internalFrameBytes:0;
}
export interface BodyLeanAssessment {
 readonly coverage:number;readonly bounds:{readonly x:number;readonly y:number;readonly width:number;readonly height:number};
 readonly touchesTop:boolean;readonly touchesSides:boolean;readonly touchesBottom:boolean;
 readonly pivot:{readonly x:number;readonly y:number};
}
const clamp=(n:number,a=0,b=1)=>Math.max(a,Math.min(b,n));
const size=(w:number,h:number)=>{if(!Number.isInteger(w)||!Number.isInteger(h)||w<16||h<16||w>1920||h>1080||w*h>1920*1080)throw new RangeError('Body lean dimensions exceed the bounded frame.');};
export function validateBodyLeanPose(value:BodyLeanPose):BodyLeanPose {
 if(!value||typeof value!=='object'||Object.keys(value).sort().join(',')!=='forward,sideways'||!Number.isFinite(value.sideways)||Math.abs(value.sideways)>1||!Number.isFinite(value.forward)||value.forward<0||value.forward>1)throw new RangeError('Manual body lean must be sideways -1..1 and forward 0..1.');
 return Object.freeze({sideways:value.sideways,forward:value.forward});
}
function scalar(values:Uint8Array,w:number,h:number,x:number,y:number,frameW:number,frameH:number):number {
 // The photograph is a crop, not a transparent cutout; continue its edge alpha
 // with the same clamp rule used for RGB. Crop anchoring below avoids stretching.
 const mx=clamp((x+.5)/frameW*w-.5,0,w-1),my=clamp((y+.5)/frameH*h-.5,0,h-1),x0=Math.floor(mx),y0=Math.floor(my),x1=Math.min(w-1,x0+1),y1=Math.min(h-1,y0+1),tx=mx-x0,ty=my-y0;
 return ((values[y0*w+x0]!*(1-tx)+values[y0*w+x1]!*tx)*(1-ty)+(values[y1*w+x0]!*(1-tx)+values[y1*w+x1]!*tx)*ty)/255;
}
function pixel(values:Uint8Array|Uint8ClampedArray,w:number,h:number,x:number,y:number,channel:number):number {
 const px=clamp(x,0,w-1),py=clamp(y,0,h-1),x0=Math.floor(px),y0=Math.floor(py),x1=Math.min(w-1,x0+1),y1=Math.min(h-1,y0+1),tx=px-x0,ty=py-y0;
 return (values[(y0*w+x0)*4+channel]!*(1-tx)+values[(y0*w+x1)*4+channel]!*tx)*(1-ty)+(values[(y1*w+x0)*4+channel]!*(1-tx)+values[(y1*w+x1)*4+channel]!*tx)*ty;
}
function cropAnchor(a:BodyLeanAssessment,x:number,y:number,w:number,h:number,mw:number,mh:number):number {
 const edge=(distance:number,band:number)=>{const t=clamp(distance/band);return t*t*(3-2*t);};let gain=1;
 if(a.bounds.x<=2*w/mw)gain*=edge(x,w*.10);if(a.bounds.x+a.bounds.width>=w-2*w/mw)gain*=edge(w-1-x,w*.10);
 if(a.touchesTop)gain*=edge(y,h*.10);if(a.touchesBottom)gain*=edge(h-1-y,h*.10);return gain;
}
/** Mask-derived placement only. No face/person identity-specific pivot or room coordinates. */
function assess(mask:BodyLeanAssets['mask'],w:number,h:number):BodyLeanAssessment {
 let sum=0,x0=mask.width,y0=mask.height,x1=-1,y1=-1,lowerX=0,lowerWeight=0;
 for(let y=0;y<mask.height;y++)for(let x=0;x<mask.width;x++){const a=mask.alpha[y*mask.width+x]!/255;sum+=a;if(a>=.5){x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y);}}
 const coverage=sum/mask.alpha.length;if(coverage<.02||coverage>.90||x1<x0||y1<y0)throw new RangeError('No bounded reliable foreground/background separation.');
 for(let y=Math.floor(y0+(y1-y0)*.7);y<=y1;y++)for(let x=x0;x<=x1;x++){const a=mask.alpha[y*mask.width+x]!/255;lowerX+=(x+.5)*a;lowerWeight+=a;}
 return {coverage,bounds:{x:x0/mask.width*w,y:y0/mask.height*h,width:(x1-x0+1)/mask.width*w,height:(y1-y0+1)/mask.height*h},touchesTop:y0<=1,touchesSides:x0<=1||x1>=mask.width-2,touchesBottom:y1>=mask.height-2,pivot:{x:(lowerWeight?lowerX/lowerWeight:(x0+x1+1)/2)/mask.width*w,y:Math.min(h-1,(y1+1)/mask.height*h)}};
}
/** Same average-alpha and confident foreground/background gate as the portable asset importer. */
export function assessBodyLeanAssets(assets:BodyLeanAssets):BodyLeanAssessment {
 size(assets.width,assets.height);const m=assets.mask,b=assets.background;size(m.width,m.height);size(b.width,b.height);
 if(m.width>320||m.height>180||b.width>320||b.height>180||m.width*assets.height!==m.height*assets.width||b.width*assets.height!==b.height*assets.width||!(m.alpha instanceof Uint8Array)||m.alpha.length!==m.width*m.height||!(b.rgba instanceof Uint8Array)||b.rgba.length!==b.width*b.height*4)throw new RangeError('Body assets must be aligned bounded320x180 mask/background arrays.');
 let low=255,high=0;for(const a of m.alpha){low=Math.min(low,a);high=Math.max(high,a);}if(low>12||high<128)throw new RangeError('Body mask requires confident foreground and background; soft edges are supported.');
 for(let i=3;i<b.rgba.length;i+=4)if(b.rgba[i]!==255)throw new RangeError('Inpainted background must be opaque.');return assess(m,assets.width,assets.height);
}
/** Owns only low-resolution assets. Source/current composition and output are caller-owned
 * and must not overlap. Reuse an existing native compositor output rather than allocating
 * another 720p frame. A separately allocated output costs 3,686,400 bytes at1280x720.
 */
export class BodyLeanComposer {
 readonly width:number;readonly height:number;readonly assessment:BodyLeanAssessment;
 readonly retainedAssetBytes:number;readonly internalFrameBytes=0 as const;
 private readonly alpha:Uint8Array;private readonly background:Uint8Array;
 private readonly mw:number;private readonly mh:number;private readonly bw:number;private readonly bh:number;
 private readonly active:{x0:number;y0:number;x1:number;y1:number};
 constructor(assets:BodyLeanAssets){const assessment=assessBodyLeanAssets(assets),m=assets.mask,b=assets.background;this.width=assets.width;this.height=assets.height;this.mw=m.width;this.mh=m.height;this.bw=b.width;this.bh=b.height;this.alpha=m.alpha.slice();this.background=b.rgba.slice();this.retainedAssetBytes=this.alpha.byteLength+this.background.byteLength;this.assessment=assessment;
  let ax0=m.width,ay0=m.height,ax1=0,ay1=0;for(let y=0;y<m.height;y++)for(let x=0;x<m.width;x++)if(this.alpha[y*m.width+x]!>1){ax0=Math.min(ax0,x);ay0=Math.min(ay0,y);ax1=Math.max(ax1,x+1);ay1=Math.max(ay1,y+1);}
  this.active={x0:(ax0-1)/m.width*this.width,y0:(ay0-1)/m.height*this.height,x1:(ax1+1)/m.width*this.width,y1:(ay1+1)/m.height*this.height};}
 /** Positive sideways leans image-right. Forward is a shallow projective enlargement,
  * not synthesized depth. Event scheduling/interpolation belongs to the manual controller.
  */
 composeInto(source:Uint8Array|Uint8ClampedArray,output:Uint8Array|Uint8ClampedArray,value:BodyLeanPose):BodyLeanReport {
  const pose=validateBodyLeanPose(value),bytes=this.width*this.height*4;
  if(!(source instanceof Uint8Array||source instanceof Uint8ClampedArray)||!(output instanceof Uint8Array||output instanceof Uint8ClampedArray)||source.length!==bytes||output.length!==bytes)throw new RangeError('Body RGBA arrays must match the aligned native frame.');
  if(source.buffer===output.buffer&&source.byteOffset<output.byteOffset+bytes&&output.byteOffset<source.byteOffset+bytes)throw new RangeError('Body output must not overlap the current source.');
  if(pose.sideways===0&&pose.forward===0){output.set(source);return {changedPixels:0,revealedEquivalentPixels:0,influencePixels:0,retainedAssetBytes:this.retainedAssetBytes,internalFrameBytes:0};}
  const angle=pose.sideways*.0122,co=Math.cos(angle),si=Math.sin(angle),scale=1+pose.forward*.008,perspective=pose.forward*.018,shift=pose.sideways*this.width*.001,pivot=this.assessment.pivot;
  // Copy the unchanged background once. Iterate only the union of the old and
  // projectively moved nonzero-mask bounds; never resample the whole scene.
  output.set(source);const bounds=this.active,project=(x:number,y:number)=>{const u=x-pivot.x,v=y-pivot.y,d=1+perspective*v/this.height;return {x:pivot.x+shift+scale*(co*u-si*v)/d,y:pivot.y+scale*(si*u+co*v)/d};};
  const corners=[project(bounds.x0,bounds.y0),project(bounds.x1,bounds.y0),project(bounds.x0,bounds.y1),project(bounds.x1,bounds.y1)],pad=Math.max(this.width/this.mw,this.height/this.mh)*2;
  const x0=Math.max(0,Math.floor(Math.min(bounds.x0,...corners.map(p=>p.x))-pad)),y0=Math.max(0,Math.floor(Math.min(bounds.y0,...corners.map(p=>p.y))-pad)),x1=Math.min(this.width,Math.ceil(Math.max(bounds.x1,...corners.map(p=>p.x))+pad)),y1=Math.min(this.height,Math.ceil(Math.max(bounds.y1,...corners.map(p=>p.y))+pad));
  let changed=0,revealed=0,influence=0;
  for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
   const i=(y*this.width+x)*4,du=x-pivot.x-shift,dv=y-pivot.y;
   // Analytic inverse of rotation/scale divided by1+perspective*sourceY/H.
   const unrotX=(co*du+si*dv)/scale,unrotY=(-si*du+co*dv)/scale,denom=1-perspective*unrotY/this.height;
   const gain=cropAnchor(this.assessment,x,y,this.width,this.height,this.mw,this.mh),sx=x+(pivot.x+unrotX/denom-x)*gain,sy=y+(pivot.y+unrotY/denom-y)*gain;
   const oldAlpha=scalar(this.alpha,this.mw,this.mh,x,y,this.width,this.height),newAlpha=scalar(this.alpha,this.mw,this.mh,sx,sy,this.width,this.height);
   if(oldAlpha<=1/255&&newAlpha<=1/255)continue;
   influence++;revealed+=Math.max(0,oldAlpha-newAlpha);let different=false;
   if(newAlpha===1){for(let c=0;c<3;c++){const result=Math.round(pixel(source,this.width,this.height,sx,sy,c));output[i+c]=result;different ||= result!==source[i+c];}if(different)changed++;continue;}
   // Convex coverage transport: remove only newly vacated foreground coverage.
   // Never divide an uncertain edge color by alpha or replace an entire soft chair.
   const removal=Math.max(0,oldAlpha-newAlpha),remaining=1-newAlpha-removal,bx=(x+.5)/this.width*this.bw-.5,by=(y+.5)/this.height*this.bh-.5;
   for(let c=0;c<3;c++){
    const bg=pixel(this.background,this.bw,this.bh,bx,by,c),sampled=pixel(source,this.width,this.height,sx,sy,c);
    const result=Math.round(source[i+c]!*remaining+bg*removal+sampled*newAlpha);output[i+c]=result;different ||= result!==source[i+c];
   }
   output[i+3]=source[i+3]!;if(different)changed++;
  }
  return {changedPixels:changed,revealedEquivalentPixels:revealed,influencePixels:influence,retainedAssetBytes:this.retainedAssetBytes,internalFrameBytes:0};
 }
}
export function createBodyLeanComposer(assets:BodyLeanAssets):BodyLeanComposer{return new BodyLeanComposer(assets);}
/** One-time320x180 boundary-color fill. It does not infer the hidden room. The
 * actual background is retained during rendering except the newly exposed strip.
 * Encode returned opaque mask/background PNGs, then release preparation arrays.
 */
export function prepareBodyLeanAssets(source:Uint8Array|Uint8ClampedArray,width:number,height:number,personAlpha320:Uint8Array):BodyLeanAssets {
 size(width,height);if(width*9!==height*16||!(source instanceof Uint8Array||source instanceof Uint8ClampedArray)||source.length!==width*height*4||!(personAlpha320 instanceof Uint8Array)||personAlpha320.length!==320*180)throw new RangeError('Body preparation needs aligned opaque16:9 source pixels and320x180 person alpha.');
 for(let i=3;i<source.length;i+=4)if(source[i]!==255)throw new RangeError('Body source must be opaque.');
 const w=320,h=180,n=w*h,alpha=personAlpha320.slice(),background=new Uint8Array(n*4),hole=new Uint8Array(n),distance=new Int16Array(n).fill(-1),queue=new Int32Array(n);let tail=0;
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*w+x,a=alpha[i]!;const sx=(x+.5)/w*width-.5,sy=(y+.5)/h*height-.5;for(let c=0;c<3;c++)background[i*4+c]=Math.round(pixel(source,width,height,sx,sy,c));background[i*4+3]=255;for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const xx=x+dx,yy=y+dy;if(xx>=0&&yy>=0&&xx<w&&yy<h&&alpha[yy*w+xx]!>12)hole[i]=1;}}
 for(let i=0;i<n;i++)if(!hole[i]){distance[i]=0;queue[tail++]=i;}
 if(tail<n*.005)throw new RangeError('Too little reliable background remains for a bounded body lean.');
 const offsets=[[-1,0],[1,0],[0,-1],[0,1],[-1,-1],[1,-1],[-1,1],[1,1]] as const;
 for(let head=0;head<tail;head++){const i=queue[head]!,x=i%w,y=Math.floor(i/w),d=distance[i]!;for(const [dx,dy]of offsets){const xx=x+dx,yy=y+dy;if(xx<0||yy<0||xx>=w||yy>=h)continue;const at=yy*w+xx;if(distance[at]!==-1)continue;let weight=0,r=0,g=0,b=0;for(const [ax,ay]of offsets){const nx=xx+ax,ny=yy+ay;if(nx<0||ny<0||nx>=w||ny>=h)continue;const ni=ny*w+nx;if(distance[ni]!<0||distance[ni]!>d)continue;const gain=ax&&ay?Math.SQRT1_2:1;weight+=gain;r+=background[ni*4]!*gain;g+=background[ni*4+1]!*gain;b+=background[ni*4+2]!*gain;}if(weight===0)continue;background[at*4]=Math.round(r/weight);background[at*4+1]=Math.round(g/weight);background[at*4+2]=Math.round(b/weight);distance[at]=d+1;queue[tail++]=at;}}
 if(tail!==n)throw new Error('Body background fill was incomplete.');
 // One bounded smoothing pass inside the estimated region; photographed background seeds remain exact.
 const smooth=background.slice();for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*w+x;if(!hole[i])continue;let count=0,r=0,g=0,b=0;for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const xx=x+dx,yy=y+dy;if(xx<0||yy<0||xx>=w||yy>=h)continue;const at=(yy*w+xx)*4;count++;r+=smooth[at]!;g+=smooth[at+1]!;b+=smooth[at+2]!;}background[i*4]=Math.round(r/count);background[i*4+1]=Math.round(g/count);background[i*4+2]=Math.round(b/count);}
 const assets:BodyLeanAssets={width,height,mask:{width:w,height:h,alpha},background:{width:w,height:h,rgba:background}};assessBodyLeanAssets(assets);return assets;
}
