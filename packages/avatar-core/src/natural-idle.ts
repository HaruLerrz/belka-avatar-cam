/** Shared physical-time selection for eight authored idle states; no timers or devices. */
export interface NaturalIdleOptions {readonly seed?:number;readonly outputFps?:number;readonly blinkEnabled?:boolean}
export interface NaturalIdleSample {
 readonly frameIndex:0|1|2|3|4|5|6;readonly phase:'quiet'|'closed'|'half-open'|'micro-pose';
 readonly contentTick:number;readonly eventStartTick:number|null;readonly eventStartSeconds:number|null;
}
const BLINK_PERIOD_MS=7500,BLINK_JITTER_MS=1750,BLINK_MS=250;
const EYE_STATES=Object.freeze([{closure:0,frame:0},{closure:.25,frame:5},{closure:.531,frame:2},{closure:.7,frame:6},{closure:.85,frame:1}] as const);
function mix(value:number):number {value=Math.imul(value^(value>>>16),0x7feb352d);value=Math.imul(value^(value>>>15),0x846ca68b);return (value^(value>>>16))>>>0;}
function number(value:number,label:string):number {if(!Number.isFinite(value)||value<0)throw new RangeError(label+' must be finite nonnegative seconds.');return value;}
/** A quick closure followed by reopening; no peak hold. Scalars select authored images, not measured eye gaps. */
export function shortBlinkClosure(elapsedSeconds:number):number {
 if(!Number.isFinite(elapsedSeconds))throw new RangeError('Blink time must be finite.');
 if(elapsedSeconds<=0||elapsedSeconds>=.25)return 0;
 return .7*(elapsedSeconds<.07?elapsedSeconds/.07:1-(elapsedSeconds-.07)/.18);
}
/** Event starts use milliseconds, independent of producer FPS. Each output slot
 * preserves an authored closure peak that occurred since the preceding slot.
 * The peak slot selects the existing most-closed authored pose. Neural controls
 * and the continuous blink duration are unchanged; no new image is generated.
 */
export class NaturalIdle {
 readonly seed:number;readonly outputFps:number;readonly blinkEnabled:boolean;
 constructor(options:NaturalIdleOptions={}) {
  const seed=options.seed??1,fps=options.outputFps??6,enabled=options.blinkEnabled??true;
  if(!Number.isSafeInteger(seed))throw new RangeError('Idle seed must be a safe integer.');
  if(!Number.isInteger(fps)||fps<4||fps>24)throw new RangeError('Idle output FPS must be 4–24.');
  if(typeof enabled!=='boolean')throw new TypeError('Idle blink option must be boolean.');
  this.seed=seed>>>0;this.outputFps=fps;this.blinkEnabled=enabled;
 }
 private random(index:number,salt:number):number {return mix(this.seed^mix(index)^salt);}
 private blinkStart(index:number):number {return index*BLINK_PERIOD_MS+this.random(index,0xb11e)%(2*BLINK_JITTER_MS+1)-BLINK_JITTER_MS;}
 private blinkNear(milliseconds:number):number[] {const center=Math.floor(milliseconds/BLINK_PERIOD_MS),result:number[]=[];for(let i=Math.max(1,center-2);i<=center+2;i++)result.push(this.blinkStart(i));return result;}
 private pose(index:number):{start:number;duration:number;frame:3|4} {
  const base=index*16500+this.random(index,0x905e)%4501-2250,duration=500+this.random(index,0xd09e)%751;
  // Keep poses clear of the same short blink timeline, including when blinks are disabled.
  for(let delay=0;delay<=2500;delay+=25){const start=base+delay,end=start+duration;const collision=this.blinkNear(start).some(blink=>blink<end+250&&blink+BLINK_MS>start-250);if(!collision)return {start,duration,frame:this.random(index,0xab)%2===0?3:4};}
  return {start:base,duration:0,frame:3};
 }
 sample(contentSeconds:number,idleSinceSeconds=0):NaturalIdleSample {
  number(contentSeconds,'Idle content time');number(idleSinceSeconds,'Idle entry time');if(idleSinceSeconds>contentSeconds+1e-8)throw new RangeError('Idle entry cannot follow content time.');
  const tick=Math.floor(contentSeconds*this.outputFps+1e-8),milliseconds=tick*1000/this.outputFps;
  if(!Number.isSafeInteger(tick)||!Number.isSafeInteger(Math.floor(milliseconds)))throw new RangeError('Idle content time exceeds safe range.');
  const notBefore=idleSinceSeconds*1000+500;
  const result=(frameIndex:NaturalIdleSample['frameIndex'],phase:NaturalIdleSample['phase'],start:number|null):NaturalIdleSample=>({frameIndex,phase,contentTick:tick,eventStartTick:start===null?null:Math.floor(start*this.outputFps/1000),eventStartSeconds:start===null?null:start/1000});
  if(this.blinkEnabled)for(const start of this.blinkNear(milliseconds)){
   if(start<notBefore)continue;const closure=shortBlinkClosure((milliseconds-start)/1000);
   // Sampling only the instant at a low-rate tick could show a half-open eye and
   // omit the whole closure. Represent that peak with the existing most-closed
   // cell1 in its first causal slot, once per event. This is a common authored
   // pose choice, not photo-specific calibration. Skipped draws are not replayed.
   const peakTick=Math.ceil((start+70)*this.outputFps/1000-1e-8);
   if(tick===peakTick)return result(1,'closed',start);
   // At4/6FPS one closure sample already occupies167–250ms. Adding a leading
   // half-open sample would lengthen a short blink into a visible slow squint.
   if(this.outputFps<=6)continue;
   if(closure<=0)continue;let nearest:typeof EYE_STATES[number]=EYE_STATES[0];for(const state of EYE_STATES)if(Math.abs(state.closure-closure)<Math.abs(nearest.closure-closure))nearest=state;
   if(nearest.frame!==0)return result(nearest.frame,nearest.frame===1||nearest.frame===6?'closed':'half-open',start);
  }
  const center=Math.floor(milliseconds/16500);for(let index=Math.max(1,center-2);index<=center+2;index++){const pose=this.pose(index);if(pose.start>=notBefore&&milliseconds>=pose.start&&milliseconds<pose.start+pose.duration)return result(pose.frame,'micro-pose',pose.start);}
  return result(0,'quiet',null);
 }
}
