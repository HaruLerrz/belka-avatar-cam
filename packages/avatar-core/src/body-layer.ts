/** True straight-RGBA foreground over a fixed real room. No inferred plate or
 * coverage subtraction. Positive sideways is raw image-right.
 */
import {validateBodyLeanPose,type BodyLeanPose,type BodyLeanAssessment} from './body-lean.js';
import {compositeForegroundRgba} from './rgba-png.js';
export type BodyLayerPixels=Uint8Array|Uint8ClampedArray;
export interface BodyLayerAssets {readonly width:number;readonly height:number;readonly foreground:BodyLayerPixels;readonly background:BodyLayerPixels}
export function assessBodyLayerAssets(a:BodyLayerAssets):BodyLeanAssessment {
 const {width:w,height:h,foreground:f,background:b}=a;if(!Number.isInteger(w)||!Number.isInteger(h)||w<16||h<16||w>1920||h>1080||w*h>1920*1080||!(f instanceof Uint8Array||f instanceof Uint8ClampedArray)||!(b instanceof Uint8Array||b instanceof Uint8ClampedArray)||f.length!==w*h*4||b.length!==f.length)throw new RangeError('True body layers need aligned bounded native RGBA arrays.');
 let sum=0,x0=w,y0=h,x1=-1,y1=-1,weightedX=0,weight=0;for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y*w+x)*4,alpha=f[i+3]!;if(b[i+3]!==255)throw new RangeError('Fixed room background must be opaque.');sum+=alpha;if(alpha>=128){x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);}}
 const coverage=sum/(w*h*255);if(coverage<.02||coverage>.90||x1<x0)throw new RangeError('True foreground needs transparent room space and a visible person.');for(let y=Math.floor(y0+(y1-y0)*.7);y<=y1;y++)for(let x=x0;x<=x1;x++){const alpha=f[(y*w+x)*4+3]!/255;weightedX+=(x+.5)*alpha;weight+=alpha;}
 return {coverage,bounds:{x:x0,y:y0,width:x1-x0+1,height:y1-y0+1},touchesTop:y0<=1,touchesSides:x0<=1||x1>=w-2,touchesBottom:y1>=h-2,pivot:{x:weight?weightedX/weight:(x0+x1+1)/2,y:Math.min(h-1,y1+1)}};
}
const clamp=(x:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,x));
export function bodyLayerSourcePoint(x:number,y:number,w:number,h:number,a:BodyLeanAssessment,pose:BodyLeanPose):{x:number;y:number}{
 const angle=pose.sideways*.0122,co=Math.cos(angle),si=Math.sin(angle),scale=1+pose.forward*.008,dx=x-a.pivot.x-pose.sideways*w*.001,dy=y-a.pivot.y,rx=(co*dx+si*dy)/scale,ry=(-si*dx+co*dy)/scale,denom=1-pose.forward*.018*ry/h;
 const edge=(d:number,band:number)=>{const t=clamp(d/band,0,1);return t*t*(3-2*t);};let gain=1;if(a.bounds.x<=2)gain*=edge(x,w*.1);if(a.bounds.x+a.bounds.width>=w-2)gain*=edge(w-1-x,w*.1);if(a.touchesTop)gain*=edge(y,h*.1);if(a.touchesBottom)gain*=edge(h-1-y,h*.1);return {x:x+(a.pivot.x+rx/denom-x)*gain,y:y+(a.pivot.y+ry/denom-y)*gain};
}
/** Premultiply EACH source texel before interpolation, including transparent
 * neighbors. This prevents RGB from hidden pixels or fixed room entering hair.
 */
function sampled(p:BodyLayerPixels,w:number,h:number,x:number,y:number):readonly number[]{const px=clamp(x,0,w-1),py=clamp(y,0,h-1),x0=Math.floor(px),y0=Math.floor(py),x1=Math.min(w-1,x0+1),y1=Math.min(h-1,y0+1),tx=px-x0,ty=py-y0,out=[0,0,0,0];for(const [xx,yy,k]of[[x0,y0,(1-tx)*(1-ty)],[x1,y0,tx*(1-ty)],[x0,y1,(1-tx)*ty],[x1,y1,tx*ty]]){const i=(yy!*w+xx!)*4,alpha=p[i+3]!/255;for(let c=0;c<3;c++)out[c]=out[c]!+p[i+c]!*alpha*k!;out[3]=out[3]!+alpha*k!;}return out;}
export function checkBodyLayerFrame(input:BodyLayerPixels,output:BodyLayerPixels,w:number,h:number,frameKey?:string):void {const n=w*h*4;if(!(input instanceof Uint8Array||input instanceof Uint8ClampedArray)||!(output instanceof Uint8Array||output instanceof Uint8ClampedArray)||input.length!==n||output.length!==n)throw new RangeError('Body layer RGBA arrays must match native size.');if(input.buffer===output.buffer&&input.byteOffset<output.byteOffset+n&&output.byteOffset<input.byteOffset+n)throw new RangeError('Body layer output must not overlap input.');if(frameKey!==undefined&&(typeof frameKey!=='string'||frameKey.length<1||frameKey.length>512))throw new RangeError('Body source frame key is invalid.');}
export class BodyLayerComposer {
 readonly width:number;readonly height:number;readonly assessment:BodyLeanAssessment;readonly retainedAssetBytes:number;readonly internalFrameBytes=0;
 private readonly background:Uint8Array;
 constructor(assets:BodyLayerAssets){this.assessment=assessBodyLayerAssets(assets);this.width=assets.width;this.height=assets.height;this.background=new Uint8Array(assets.background);this.retainedAssetBytes=this.background.length;}
 composeInto(foreground:BodyLayerPixels,pose:BodyLeanPose,output:BodyLayerPixels):void {const p=validateBodyLeanPose(pose);checkBodyLayerFrame(foreground,output,this.width,this.height);if(!p.sideways&&!p.forward){compositeForegroundRgba(foreground,this.background,output);return;}for(let y=0;y<this.height;y++)for(let x=0;x<this.width;x++){const q=bodyLayerSourcePoint(x,y,this.width,this.height,this.assessment,p),f=sampled(foreground,this.width,this.height,q.x,q.y),i=(y*this.width+x)*4;for(let c=0;c<3;c++)output[i+c]=Math.round(f[c]!+this.background[i+c]!*(1-f[3]!));output[i+3]=255;}}
}
