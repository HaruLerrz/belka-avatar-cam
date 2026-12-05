/** Shared content-time selection for six authored idle states; no timers, models or devices. */
export interface NaturalIdleOptions {readonly seed?:number;readonly outputFps?:number}
export interface NaturalIdleSample {readonly frameIndex:0|1|2|3|4;readonly phase:'quiet'|'closed'|'half-open'|'micro-pose';readonly contentTick:number;readonly eventStartTick:number|null}
function mix(value:number):number {value=Math.imul(value^(value>>>16),0x7feb352d);value=Math.imul(value^(value>>>15),0x846ca68b);return (value^(value>>>16))>>>0;}
function number(value:number,label:string):number {if(!Number.isFinite(value)||value<0)throw new RangeError(label+' must be finite nonnegative seconds.');return value;}
/** Indexed jitter keeps neighboring blink starts 4–11 seconds apart, with constant-time random access. */
export class NaturalIdle {
 readonly seed:number;readonly outputFps:number;
 private readonly blinkPeriod:number;private readonly blinkJitter:number;
 constructor(options:NaturalIdleOptions={}) {const seed=options.seed??1,fps=options.outputFps??6;if(!Number.isSafeInteger(seed))throw new RangeError('Idle seed must be a safe integer.');if(!Number.isInteger(fps)||fps<4||fps>24)throw new RangeError('Idle output FPS must be 4–24.');this.seed=seed>>>0;this.outputFps=fps;this.blinkPeriod=Math.round(7.5*fps);this.blinkJitter=Math.floor(1.75*fps);}
 private random(index:number,salt:number):number {return mix(this.seed^mix(index)^salt);}
 private blinkStart(index:number):number {return index*this.blinkPeriod+this.random(index,0xb11e)%(2*this.blinkJitter+1)-this.blinkJitter;}
 private blinkNear(tick:number):number[] {const center=Math.floor(tick/this.blinkPeriod),result:number[]=[];for(let i=Math.max(1,center-2);i<=center+2;i++)result.push(this.blinkStart(i));return result;}
 private pose(index:number):{start:number;duration:number;frame:3|4} {
  const fps=this.outputFps,jitter=Math.floor(2.25*fps),base=index*Math.round(16.5*fps)+this.random(index,0x905e)%(2*jitter+1)-jitter;
  const duration=Math.max(1,Math.round((.5+(this.random(index,0xd09e)%751)/1000)*fps)),margin=Math.max(1,Math.round(.25*fps));
  // The smaller raw jitter leaves room to move a pose clear of a blink without a constant rocking cadence.
  for(let delay=0;delay<=Math.ceil(2.5*fps);delay++){const start=base+delay,end=start+duration;const collision=this.blinkNear(start).some(blink=>blink<end+margin&&blink+(fps>=8?2:1)>start-margin);if(!collision)return {start,duration,frame:this.random(index,0xab)%2===0?3:4};}
  return {start:base,duration:0,frame:3}; // A skipped subtle pose never interrupts a blink.
 }
 sample(contentSeconds:number,idleSinceSeconds=0):NaturalIdleSample {
  number(contentSeconds,'Idle content time');number(idleSinceSeconds,'Idle entry time');if(idleSinceSeconds>contentSeconds+1e-8)throw new RangeError('Idle entry cannot follow content time.');
  const tick=Math.floor(contentSeconds*this.outputFps+1e-8);if(!Number.isSafeInteger(tick))throw new RangeError('Idle content tick exceeds safe range.');const notBefore=Math.ceil(idleSinceSeconds*this.outputFps-1e-8)+Math.ceil(.5*this.outputFps);
  for(const start of this.blinkNear(tick)){if(start<notBefore)continue;if(tick===start)return {frameIndex:1,phase:'closed',contentTick:tick,eventStartTick:start};if(this.outputFps>=8&&tick===start+1)return {frameIndex:2,phase:'half-open',contentTick:tick,eventStartTick:start};}
  const poseCenter=Math.floor(tick/Math.round(16.5*this.outputFps));for(let index=Math.max(1,poseCenter-2);index<=poseCenter+2;index++){const pose=this.pose(index);if(pose.start>=notBefore&&tick>=pose.start&&tick<pose.start+pose.duration)return {frameIndex:pose.frame,phase:'micro-pose',contentTick:tick,eventStartTick:pose.start};}
  return {frameIndex:0,phase:'quiet',contentTick:tick,eventStartTick:null};
 }
}
