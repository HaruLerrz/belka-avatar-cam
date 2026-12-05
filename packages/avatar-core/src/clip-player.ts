import {NaturalIdle} from './natural-idle.js';
import type {MotionBundle,MotionClipManifest} from './motion-bundle.js';
import {MOTION_CLIP_IDS,REQUIRED_MOTION_CLIP_IDS,type MotionClipId} from './motion-clips.js';
export {hasSpeaking} from './motion-clips.js';

export type ClipAction='nod'|'look-left'|'look-right'|'neutral'|'talk';
type ActionClip=Exclude<MotionClipId,'idle'>;
export interface ClipSample {
 readonly clipId:MotionClipId;readonly frameIndex:number;
 readonly sourceRect:{readonly x:number;readonly y:number;readonly width:number;readonly height:number};
 readonly destinationRect?:{readonly x:number;readonly y:number;readonly width:number;readonly height:number};
 readonly phase:'idle'|'action'|'speaking'|'returning';readonly pendingAction:ActionClip|null;
}
export interface ClipPlayerOptions {
 /** Shared monotonic epoch, not a per-render-frame timer. Default zero also synchronizes independent views. */
 readonly idleEpochSeconds?:number;
 readonly seed?:number;
 readonly outputFps?:number;
 readonly blinkEnabled?:boolean;
 /** Reverse/finish the current segment to its nearest exact neutral endpoint before the latest intent. */
 readonly returnToNeutralMs?:number;
}
type State=
 |{phase:'idle';startSeconds:number}
 |{phase:'action';clipId:Exclude<ActionClip,'speaking'>;startSeconds:number}
 |{phase:'speaking';clipId:'speaking';startSeconds:number}
 |{phase:'returning';clipId:MotionClipId;startSeconds:number;durationSeconds:number;fromFrame:number;toFrame:number;pendingAction:ActionClip|null};
const finiteTime=(value:number):number=>{
 if(!Number.isFinite(value)||value<0)throw new RangeError('Clip time must be finite, monotonic seconds.');
 return value;
};
/** Pure CPU frame selection. It selects authored states only; it never opens media/devices or runs a generation model. */
export class ClipPlayer {
 private readonly clips=new Map<MotionClipId,MotionClipManifest>();
 private readonly width:number;
 private readonly height:number;
 private readonly returnSeconds:number;
 private blinkEnabled:boolean;private readonly nativePatches:boolean;private readonly idleSeed:number;private naturalIdle:NaturalIdle;private idleEpochSeconds:number;
 private state:State;
 private lastSampleSeconds:number;
 private lastEventSeconds=-Infinity;
 constructor(bundle:Pick<MotionBundle,'manifest'>,options:ClipPlayerOptions={}){
  const {manifest}=bundle;
  if(manifest.kind!=='belka-motion-bundle'||manifest.schema_version!=='1.0.0')throw new Error('Unsupported motion bundle.');
  this.width=manifest.frame.width;this.height=manifest.frame.height;this.nativePatches=manifest.composition?.mode==='native-patches-v1';if(manifest.composition&&!this.nativePatches)throw new Error('Unsupported native composition.');if(this.nativePatches&&(this.width!==1280||this.height!==720||manifest.preparation.recipe_version!=='lp-native-camera-v5'||manifest.composition?.direction_semantics!=='subject-relative'))throw new Error('Unsupported native camera recipe.');this.idleSeed=options.seed??1;this.blinkEnabled=options.blinkEnabled??true;this.naturalIdle=new NaturalIdle({seed:this.idleSeed,outputFps:options.outputFps??6,blinkEnabled:this.blinkEnabled});
  if(!Number.isInteger(this.width)||!Number.isInteger(this.height)||this.width<=0||this.height<=0)throw new Error('Invalid frame dimensions.');
  const ids:readonly MotionClipId[]=MOTION_CLIP_IDS;
  for(const clip of manifest.clips){
   if(!ids.includes(clip.id)||this.clips.has(clip.id)||!Number.isInteger(clip.frame_count)||clip.frame_count<3||clip.frame_count>240
    ||!Number.isInteger(clip.fps)||clip.fps<1||clip.fps>30||!Number.isInteger(clip.columns)||clip.columns<1
    ||!Number.isInteger(clip.rows)||clip.rows<1||clip.frame_count>clip.columns*clip.rows)throw new Error('Invalid clip timing or layout.');
   if(this.nativePatches){const region=(clip as typeof clip&{region?:{x:number;y:number;width:number;height:number}}).region;if(!region||Object.values(region).some(value=>!Number.isInteger(value))||region.x<0||region.y<0||region.width<1||region.height<1||region.x+region.width>this.width||region.y+region.height>this.height)throw new Error('Invalid native patch region.');if(clip.id==='idle'&&clip.frame_count!==8)throw new Error('Native idle requires eight authored states.');const expected=clip.id==='idle'?[8,12]:clip.id==='speaking'?[49,12]:[17,8];if(clip.frame_count!==expected[0]||clip.fps!==expected[1])throw new Error('Invalid native camera clip recipe.');}
   this.clips.set(clip.id,clip);
  }
  if((this.nativePatches?MOTION_CLIP_IDS:REQUIRED_MOTION_CLIP_IDS).some(id=>!this.clips.has(id)))throw new Error('Missing motion clip.');
  const returnMs=options.returnToNeutralMs??350;
  if(!Number.isFinite(returnMs)||returnMs<0||returnMs>1000)throw new RangeError('Neutral return must be within 0–1000 ms.');
  this.returnSeconds=returnMs/1000;
  const epoch=finiteTime(options.idleEpochSeconds??0);
  this.idleEpochSeconds=epoch;this.state={phase:'idle',startSeconds:epoch};this.lastSampleSeconds=epoch;
 }
 get hasSpeaking():boolean{return this.clips.has('speaking');}
 /** Desired toggle state, including a speaking intent waiting for its shared neutral anchor. */
 get isSpeaking():boolean{return this.state.phase==='speaking'||this.state.phase==='returning'&&this.state.pendingAction==='speaking';}
 private begin(pending:ActionClip|null,at:number):State{
  return pending==='speaking'?{phase:'speaking',clipId:'speaking',startSeconds:at}:pending?{phase:'action',clipId:pending,startSeconds:at}:{phase:'idle',startSeconds:at};
 }
 reset(atSeconds=0):void{
  const at=finiteTime(atSeconds);this.idleEpochSeconds=at;this.state={phase:'idle',startSeconds:at};this.lastSampleSeconds=at;this.lastEventSeconds=-Infinity;
 }
 /** Both views sample the same physical-time event at the current producer rate; missed peaks stay missed. */
 setOutputFps(fps:number):void{this.naturalIdle=new NaturalIdle({seed:this.idleSeed,outputFps:fps,blinkEnabled:this.blinkEnabled});}
 setBlinkEnabled(enabled:boolean):void{this.naturalIdle=new NaturalIdle({seed:this.idleSeed,outputFps:this.naturalIdle.outputFps,blinkEnabled:enabled});this.blinkEnabled=enabled;}
 /** Latest pending intent replaces its predecessor. There is never an accumulated action queue. */
 trigger(action:ClipAction,atSeconds:number):boolean{
  finiteTime(atSeconds);
  if(!['nod','look-left','look-right','neutral','talk'].includes(action))throw new RangeError('Unsupported clip action.');
  if(atSeconds<this.lastEventSeconds||action==='talk'&&!this.hasSpeaking)return false;
  this.lastEventSeconds=atSeconds;
  // IPC delivery can arrive just behind the latest drawn frame; never rewind the player clock.
  const at=Math.max(atSeconds,this.lastSampleSeconds),current=this.sample(at),pending:ActionClip|null=action==='talk'?(this.isSpeaking?null:'speaking'):action==='neutral'?null:action;
  if(this.state.phase==='returning'){
   this.state.pendingAction=pending;
   return true;
  }
  // Eight idle states are a lookup table, never a trajectory to reverse through poses/blinks.
  if(this.nativePatches&&current.phase==='idle'){this.state=this.begin(pending,at);return true;}
  const clip=this.clips.get(current.clipId)!,last=clip.frame_count-1;
  const target=current.frameIndex<=last-current.frameIndex?0:last;
  const distance=Math.abs(target-current.frameIndex);
  const duration=Math.min(this.returnSeconds,distance/clip.fps);
  if(duration===0){this.state=this.begin(pending,at);return true;}
  this.state={phase:'returning',clipId:current.clipId,startSeconds:at,durationSeconds:duration,fromFrame:current.frameIndex,toFrame:target,pendingAction:pending};
  return true;
 }
 private settle(at:number):void{
  // At most return -> action -> idle. Large frame gaps skip elapsed media rather than slowing actions.
  for(let count=0;count<3;count++){
   const state=this.state;
   if(state.phase==='idle'||state.phase==='speaking')return;
   const end=state.startSeconds+(state.phase==='returning'?state.durationSeconds:(this.clips.get(state.clipId)!.frame_count-1)/this.clips.get(state.clipId)!.fps);
   if(at+1e-10<end)return;
   this.state=state.phase==='returning'&&state.pendingAction
    ?this.begin(state.pendingAction,end)
    :{phase:'idle',startSeconds:end};
  }
 }
 sample(atSeconds:number):ClipSample{
  const at=finiteTime(atSeconds);
  if(at<this.lastSampleSeconds)throw new RangeError('Clip sample time must not move backwards.');
  this.lastSampleSeconds=at;this.settle(at);
  const state=this.state,clipId=state.phase==='idle'?'idle':state.clipId,clip=this.clips.get(clipId)!;
  let index:number;
  if(this.nativePatches&&state.phase==='idle'){const elapsed=Math.max(0,at-this.idleEpochSeconds),entered=Math.min(elapsed,Math.max(0,state.startSeconds-this.idleEpochSeconds));index=this.naturalIdle.sample(elapsed,entered).frameIndex;}else if(state.phase==='returning'){
   const progress=Math.min(1,Math.max(0,(at-state.startSeconds)/state.durationSeconds));
   index=Math.round(state.fromFrame+(state.toFrame-state.fromFrame)*progress);
  }else{
   const elapsed=Math.max(0,at-state.startSeconds),frame=Math.floor(elapsed*clip.fps+1e-9);
   // The final atlas cell duplicates frame zero and is not an additional idle-loop tick.
   index=state.phase==='idle'||state.phase==='speaking'?frame%(clip.frame_count-1):Math.min(clip.frame_count-1,frame);
  }
  const region=this.nativePatches?(clip as typeof clip&{region:{x:number;y:number;width:number;height:number}}).region:undefined,width=region?.width??this.width,height=region?.height??this.height;
  return {clipId,frameIndex:index,sourceRect:{x:(index%clip.columns)*width,y:Math.floor(index/clip.columns)*height,width,height},...(region?{destinationRect:region}:{}),phase:state.phase,pendingAction:state.phase==='returning'?state.pendingAction:null};
 }
}
export function createClipPlayer(bundle:Pick<MotionBundle,'manifest'>,options:ClipPlayerOptions={}):ClipPlayer{return new ClipPlayer(bundle,options);}
