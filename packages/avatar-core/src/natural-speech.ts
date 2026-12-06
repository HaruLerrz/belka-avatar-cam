/** Bounded, seekable scheduling of authored whole speech phrases. No microphone,
 * phoneme claim, per-frame randomness, interpolation between mouth images, or
 * person-specific amplitude. Every phrase moves forward between exact anchors.
 */
export const SPEECH_PHRASE_ANCHORS=Object.freeze([0,12,24,36,48] as const);
export const SPEECH_SCHEDULE_BLOCK_SECONDS=18;
export interface SpeechPhraseSample {readonly frameIndex:number;readonly phrase:number;readonly phase:'motion'|'pause';readonly phraseStartSeconds:number;readonly motionEndSeconds:number;readonly phraseEndSeconds:number}
interface Span {phrase:number;start:number;motionEnd:number;end:number}
function mix(n:number):number{let x=n>>>0;x^=x>>>16;x=Math.imul(x,0x7feb352d);x^=x>>>15;x=Math.imul(x,0x846ca68b);return(x^(x>>>16))>>>0;}
function unit(seed:number,block:number,index:number):number{return mix(seed^Math.imul(block>>>0,0x9e3779b9)^Math.imul(index+1,0x85ebca6b))/4294967296;}
function plan(seed:number,block:number):Span[]{
 const order:number[]=[];for(let round=0;round<2;round++){const p=[0,1,2,3];for(let i=3;i>0;i--){const j=Math.floor(unit(seed,block,round*16+i)*(i+1));[p[i],p[j]]=[p[j]!,p[i]!];}if(order.length&&p[0]===order[order.length-1])[p[0],p[1]]=[p[1]!,p[0]!];order.push(...p);}
 const weights=order.map((phrase,i)=>({phrase,motion:.8+unit(seed,block,40+i*2)*.45,pause:.27+unit(seed,block,41+i*2)*.23})),scale=SPEECH_SCHEDULE_BLOCK_SECONDS/weights.reduce((n,v)=>n+v.motion+v.pause,0);let at=0;
 return weights.map((p,i)=>{const start=at,motionEnd=start+p.motion*scale;at=motionEnd+p.pause*scale;return{phrase:p.phrase,start,motionEnd,end:i===weights.length-1?SPEECH_SCHEDULE_BLOCK_SECONDS:at};});
}
/** Eight bounded spans per block. Directly seeking hours ahead does not replay
 * earlier speech events. A different plan is derived for each block and seed.
 */
export class NaturalSpeech {
 readonly seed:number;private block=-1;private spans:Span[]=[];
 constructor({seed=1}:{readonly seed?:number}={}){if(!Number.isInteger(seed)||seed<0||seed>0xffffffff)throw new RangeError('Speech seed must be uint32.');this.seed=seed;}
 sample(elapsed:number):SpeechPhraseSample {
  if(!Number.isFinite(elapsed)||elapsed<0||elapsed>Number.MAX_SAFE_INTEGER/2)throw new RangeError('Speech elapsed time must be finite bounded seconds.');const block=Math.floor(elapsed/SPEECH_SCHEDULE_BLOCK_SECONDS),local=elapsed-block*SPEECH_SCHEDULE_BLOCK_SECONDS;
  if(block!==this.block){this.spans=plan(this.seed,block);this.block=block;}
  const p=this.spans.find(p=>local<p.end-1e-10)??this.spans[this.spans.length-1]!,phase=local<p.motionEnd-1e-10?'motion':'pause',frame=phase==='pause'?12:Math.min(11,Math.floor(Math.max(0,(local-p.start)/(p.motionEnd-p.start))*12+1e-9)),origin=block*SPEECH_SCHEDULE_BLOCK_SECONDS;
  return{frameIndex:p.phrase*12+frame,phrase:p.phrase,phase,phraseStartSeconds:origin+p.start,motionEndSeconds:origin+p.motionEnd,phraseEndSeconds:origin+p.end};
 }
}
