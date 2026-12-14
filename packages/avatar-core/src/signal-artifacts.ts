/** Optional synthetic packet-loss appearance, not an H.264 decoder or network model.
 * All events depend only on source frame, shared epoch-relative time and session seed.
 * No image history, face analysis, clocks, timers, devices or codec dependencies.
 * Reference concepts: FFmpeg codecview (block partitions / motion vectors / QP),
 * https://ffmpeg.org/ffmpeg-filters.html#codecview ; RFC6184 section5.8 loss handling,
 * https://www.rfc-editor.org/rfc/rfc6184#section-5.8 . Neither specifies this visual recipe.
 */
export const SIGNAL_ARTIFACTS_VERSION='sparse-local-blocks-v1' as const;
export interface SignalArtifactsOptions {readonly width?:number;readonly height?:number;readonly seed?:number;readonly enabled?:boolean}
export interface SignalArtifactRectangle {readonly x:number;readonly y:number;readonly width:number;readonly height:number}
export type SignalArtifactEvent=
 |{readonly kind:'quiet'}
 |{readonly kind:'freeze';readonly id:number;readonly startSeconds:number;readonly endSeconds:number}
 |{readonly kind:'block-corruption';readonly id:number;readonly startSeconds:number;readonly endSeconds:number;readonly rectangle:SignalArtifactRectangle};
const BLOCK=16,PERIOD_MS=64000,FIRST_MS=12000;
function mix(v:number):number{v=Math.imul(v^(v>>>16),0x7feb352d);v=Math.imul(v^(v>>>15),0x846ca68b);return(v^(v>>>16))>>>0;}
function seedValue(v:number):number{if(!Number.isSafeInteger(v))throw new RangeError('Signal seed must be a safe integer.');return v>>>0;}
function milliseconds(v:number):number{if(!Number.isFinite(v)||v<0||v>Number.MAX_SAFE_INTEGER/1000)throw new RangeError('Signal content time must be finite nonnegative seconds.');return Math.floor(v*1000+1e-6);}
function size(w:number,h:number):void{if(!Number.isInteger(w)||!Number.isInteger(h)||w<64||h<64||w>3840||h>2160||w*h>3840*2160)throw new RangeError('Signal dimensions must be 64..3840 by 64..2160 pixels.');}
function schedule(ms:number,seed:number):{id:number;key:number;blockStart:number;blockEnd:number;freezeStart:number;freezeEnd:number}{
 const id=Math.floor(ms/PERIOD_MS),key=mix(seed^mix(id)^0x51a1),blockStart=id*PERIOD_MS+FIRST_MS+mix(key^0x913)%12001,blockEnd=blockStart+120+mix(key^0x22d)%121,freezeStart=blockStart+6000+mix(key^0x6f1)%5001;
 return{id,key,blockStart,blockEnd,freezeStart,freezeEnd:freezeStart+150+mix(key^0xf12)%251};
}
/** Very short hold advice only. Callers must check the feature flag and possess a prior
 * rendered frame; never delay the player clock or create a history buffer in this module.
 * The first hold cannot begin before 18 seconds. Low producer FPS can miss a short event.
 */
export function shouldFreezeFrame(contentSeconds:number,seed:number):boolean{const ms=milliseconds(contentSeconds),s=schedule(ms,seedValue(seed));return ms>=s.freezeStart&&ms<s.freezeEnd;}
/** At most one brief local block event and one hold per 64s cycle; any 30s window
 * has at most .64s event duty. First visible artifact is at least 12s after reset.
 */
export function signalArtifactEvent(contentSeconds:number,seed:number,width=1280,height=720):SignalArtifactEvent{
 size(width,height);const ms=milliseconds(contentSeconds),s=schedule(ms,seedValue(seed));
 if(ms>=s.freezeStart&&ms<s.freezeEnd)return{kind:'freeze',id:s.id,startSeconds:s.freezeStart/1000,endSeconds:s.freezeEnd/1000};
 if(ms<s.blockStart||ms>=s.blockEnd)return{kind:'quiet'};
 const columns=Math.floor(width/BLOCK),rows=Math.floor(height/BLOCK),maximumBlocks=Math.floor(width*height*.075/(BLOCK*BLOCK));
 const maxW=Math.max(1,Math.min(columns,Math.floor(columns*.35),maximumBlocks)),minW=Math.max(1,Math.floor(maxW*.5)),w=minW+mix(s.key^0x37)%(maxW-minW+1);
 const maxH=Math.max(1,Math.min(rows,Math.floor(rows*.25),Math.floor(maximumBlocks/w))),minH=Math.max(1,Math.floor(maxH*.5)),h=minH+mix(s.key^0x81)%(maxH-minH+1);
 const x=mix(s.key^0x24)%(columns-w+1),y=mix(s.key^0x35)%(rows-h+1);
 return{kind:'block-corruption',id:s.id,startSeconds:s.blockStart/1000,endSeconds:s.blockEnd/1000,rectangle:{x:x*BLOCK,y:y*BLOCK,width:w*BLOCK,height:h*BLOCK}};
}
/** Stateless transform with caller-owned input and a fresh result. Disabled and
 * quiet frames are byte-for-byte copies. Only RGB inside one aligned rectangle may
 * change; original alpha is retained at each destination pixel. Always process the
 * clean source frame rather than feeding a processed result back into this method.
 */
export class SignalArtifacts{
 readonly width:number;readonly height:number;readonly seed:number;readonly enabled:boolean;
 constructor(options:SignalArtifactsOptions={}){this.width=options.width??1280;this.height=options.height??720;size(this.width,this.height);this.seed=seedValue(options.seed??1);this.enabled=options.enabled??false;if(typeof this.enabled!=='boolean')throw new TypeError('Signal enabled must be boolean.');}
 process(source:Uint8Array|Uint8ClampedArray,contentSeconds:number):Uint8ClampedArray{
  if(!(source instanceof Uint8Array||source instanceof Uint8ClampedArray)||source.length!==this.width*this.height*4)throw new RangeError('Signal RGBA length must match dimensions.');milliseconds(contentSeconds);
  const result=new Uint8ClampedArray(source),event=this.enabled?signalArtifactEvent(contentSeconds,this.seed,this.width,this.height):{kind:'quiet' as const};if(event.kind!=='block-corruption')return result;
  const r=event.rectangle,key=mix(this.seed^mix(event.id)^0xb10c),cols=Math.floor(this.width/BLOCK),rows=Math.floor(this.height/BLOCK);
  for(let by=0;by<r.height/BLOCK;by++)for(let bx=0;bx<r.width/BLOCK;bx++){
   const random=mix(key^mix(by*257+bx)),mode=random%3,offsetX=((random>>>6)%5-2),offsetY=((random>>>11)%3-1),dx=r.x+bx*BLOCK,dy=r.y+by*BLOCK;
   const sx=Math.max(0,Math.min(cols-1,dx/BLOCK+offsetX))*BLOCK,sy=Math.max(0,Math.min(rows-1,dy/BLOCK+offsetY))*BLOCK,step=mode===1?16:8;
   for(let y=0;y<BLOCK;y++)for(let x=0;x<BLOCK;x++){
    const from=((sy+(mode===2?Math.floor(y/4)*4:y))*this.width+sx+(mode===2?Math.floor(x/4)*4:x))*4,to=((dy+y)*this.width+dx+x)*4;
    for(let c=0;c<3;c++){const value=source[from+c]!;result[to+c]=mode===0?value:Math.round(value/step)*step;}
   }
  }
  return result;
 }
}