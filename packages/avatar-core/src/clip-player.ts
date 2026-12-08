import {sampleAim,createAimTransition,validateAimTransition,type AimTransition,type AimPoint} from './aim-control.js';
import {NaturalSpeech,SPEECH_PHRASE_ANCHORS} from './natural-speech.js';
import {NaturalIdle} from './natural-idle.js';
import type {MotionBundle,MotionClipManifest} from './motion-bundle.js';
import {BASE_MOTION_CLIP_IDS,MOTION_CLIP_IDS,REQUIRED_MOTION_CLIP_IDS,hasExpression as bundleHasExpression,hasCurrentExpression as bundleHasCurrentExpression,EXPRESSION_VERSION,hasExpressionProfile,type ExpressionLevel,hasLookControl as bundleHasLookControl,hasCameraGaze as bundleHasCameraGaze,LOOK_CONTROL_GRID,type MotionClipId} from './motion-clips.js';
export {hasSpeaking} from './motion-clips.js';

export type ClipAction='nod'|'look-left'|'look-right'|'neutral'|'talk';
type ActionClip=Exclude<MotionClipId,'idle'|'look-control'|'look-camera'|'expression'>;
export interface ClipSample {
 readonly clipId:MotionClipId;readonly frameIndex:number;
 readonly sourceRect:{readonly x:number;readonly y:number;readonly width:number;readonly height:number};
 readonly overlay?:{readonly clipId:'look-camera';readonly frameIndex:number;readonly sourceRect:{readonly x:number;readonly y:number;readonly width:number;readonly height:number};readonly destinationRect:{readonly x:number;readonly y:number;readonly width:number;readonly height:number}};
 readonly destinationRect?:{readonly x:number;readonly y:number;readonly width:number;readonly height:number};
 readonly phase:'idle'|'action'|'speaking'|'returning'|'aim';readonly pendingAction:ActionClip|null;
}
export interface ClipPlayerOptions {
 /** Shared monotonic epoch, not a per-render-frame timer. Default zero also synchronizes independent views. */
 readonly idleEpochSeconds?:number;
 readonly seed?:number;
 readonly outputFps?:number;
 readonly blinkEnabled?:boolean;
 readonly eyesFollowHead?:boolean;
 readonly expressionLevel?:ExpressionLevel;
 /** App playback requires one consistent expression for every phase. Legacy table playback remains opt-in compatible. */
 readonly requireConsistentExpression?:boolean;
 /** Reverse/finish the current segment to its nearest exact neutral endpoint before the latest intent. */
 readonly returnToNeutralMs?:number;
}
type State=
 |{phase:'idle';startSeconds:number}
 |{phase:'action';clipId:Exclude<ActionClip,'speaking'>;startSeconds:number}
 |{phase:'speaking';clipId:'speaking';startSeconds:number}
 |{phase:'aim';transition:AimTransition;pendingAction:ActionClip|null}
 |{phase:'returning';clipId:MotionClipId;startSeconds:number;durationSeconds:number;fromFrame:number;toFrame:number;pendingAction:ActionClip|null};
// The v3 atlas contains two identical 24-cell opening/closing phrases. Authoring
// at12FPS is storage timing, not a reason to hold one vowel for two seconds.
// Keep a visible closed interval even when an output consumer only draws at4FPS.
const V3_SPEECH_CYCLE_SECONDS=.8,V3_SPEECH_MOTION_SECONDS=.55;
const V3_SPEECH_CLOSED_FRAMES=[0,20,21,22,23,24,44,45,46,47,48] as const;
function v3SpeechFrame(elapsed:number):number {
 const cycle=Math.floor((elapsed+1e-9)/V3_SPEECH_CYCLE_SECONDS),phase=Math.max(0,elapsed-cycle*V3_SPEECH_CYCLE_SECONDS);
 // Use smaller existing neural mouth poses on one opening/closing path. No
 // crossfade of two mouths and no new generation is needed for older v3 banks.
 return phase+1e-9>=V3_SPEECH_MOTION_SECONDS?20:Math.round(7*Math.sin(Math.PI*phase/V3_SPEECH_MOTION_SECONDS));
}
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
 private blinkEnabled:boolean;private readonly nativePatches:boolean;private readonly nativeSpeakingV3:boolean;private readonly nativeSpeakingV4:boolean;private readonly naturalSpeech:NaturalSpeech;private readonly idleSeed:number;private naturalIdle:NaturalIdle;private idleEpochSeconds:number;
 private state:State;
 private lastSampleSeconds:number;
 private lastEventSeconds=-Infinity;private aimSnapshot:AimTransition|null=null;private lastAimSeq=-1;private readonly lookControlAvailable:boolean;private readonly cameraGazeAvailable:boolean;private eyesFollowHead:boolean;private readonly expressionAvailable:boolean;private readonly currentExpressionAvailable:boolean;private desiredExpression:ExpressionLevel=0;private readonly consistentExpression:boolean;private readonly profileLevel:ExpressionLevel;
 constructor(bundle:Pick<MotionBundle,'manifest'>,options:ClipPlayerOptions={}){
  const {manifest}=bundle;
  if(manifest.kind!=='belka-motion-bundle'||manifest.schema_version!=='1.0.0')throw new Error('Unsupported motion bundle.');
  this.width=manifest.frame.width;this.height=manifest.frame.height;this.nativePatches=manifest.composition?.mode==='native-patches-v1'||manifest.composition?.mode==='foreground-patches-v2';this.nativeSpeakingV3=this.nativePatches&&manifest.preparation.speaking_version==='lp-speaking-motion-v3';this.nativeSpeakingV4=this.nativePatches&&manifest.preparation.speaking_version==='lp-speaking-phrases-v4';this.naturalSpeech=new NaturalSpeech({seed:options.seed??1});if(manifest.composition&&!this.nativePatches)throw new Error('Unsupported native composition.');if(this.nativePatches&&(this.width!==1280||this.height!==720||manifest.preparation.recipe_version!=='lp-native-camera-v5'||manifest.composition?.direction_semantics!=='subject-relative'))throw new Error('Unsupported native camera recipe.');this.idleSeed=options.seed??1;this.blinkEnabled=options.blinkEnabled??true;this.naturalIdle=new NaturalIdle({seed:this.idleSeed,outputFps:options.outputFps??6,blinkEnabled:this.blinkEnabled});
  if(!Number.isInteger(this.width)||!Number.isInteger(this.height)||this.width<=0||this.height<=0)throw new Error('Invalid frame dimensions.');
  const ids:readonly MotionClipId[]=MOTION_CLIP_IDS;
  for(const clip of manifest.clips){
   if(!ids.includes(clip.id)||this.clips.has(clip.id)||!Number.isInteger(clip.frame_count)||clip.frame_count<3||clip.frame_count>240
    ||!Number.isInteger(clip.fps)||clip.fps<1||clip.fps>30||!Number.isInteger(clip.columns)||clip.columns<1
    ||!Number.isInteger(clip.rows)||clip.rows<1||clip.frame_count>clip.columns*clip.rows)throw new Error('Invalid clip timing or layout.');
   if(this.nativePatches){const region=(clip as typeof clip&{region?:{x:number;y:number;width:number;height:number}}).region;if(!region||Object.values(region).some(value=>!Number.isInteger(value))||region.x<0||region.y<0||region.width<1||region.height<1||region.x+region.width>this.width||region.y+region.height>this.height)throw new Error('Invalid native patch region.');if(clip.id==='idle'&&clip.frame_count!==8)throw new Error('Native idle requires eight authored states.');const expected=clip.id==='idle'?[8,12]:clip.id==='speaking'?[49,12]:clip.id==='expression'?[manifest.preparation.expression_version===EXPRESSION_VERSION?16:12,12]:(clip.id==='look-control'||clip.id==='look-camera')?[16,12]:[17,8];if(clip.frame_count!==expected[0]||clip.fps!==expected[1])throw new Error('Invalid native camera clip recipe.');}
   this.clips.set(clip.id,clip);
  }
  if((this.nativePatches?BASE_MOTION_CLIP_IDS:REQUIRED_MOTION_CLIP_IDS).some(id=>!this.clips.has(id)))throw new Error('Missing motion clip.');
  this.expressionAvailable=bundleHasExpression(bundle);this.currentExpressionAvailable=bundleHasCurrentExpression(bundle);this.consistentExpression=options.requireConsistentExpression??false;this.profileLevel=hasExpressionProfile(bundle)?manifest.preparation.expression_profile!.level:0;this.setExpression(options.expressionLevel??this.profileLevel);
  this.lookControlAvailable=this.nativePatches&&bundleHasLookControl(bundle);if(this.clips.has('look-control')&&!this.lookControlAvailable)throw new Error('Invalid authored look-control metadata.');
  this.cameraGazeAvailable=bundleHasCameraGaze(bundle);if(this.clips.has('look-camera')&&!this.cameraGazeAvailable)throw new Error('Invalid camera-gaze metadata.');this.eyesFollowHead=options.eyesFollowHead??false;if(typeof this.eyesFollowHead!=='boolean')throw new TypeError('Eyes-follow-head must be boolean.');
  const returnMs=options.returnToNeutralMs??350;
  if(!Number.isFinite(returnMs)||returnMs<0||returnMs>1000)throw new RangeError('Neutral return must be within 0–1000 ms.');
  this.returnSeconds=returnMs/1000;
  const epoch=finiteTime(options.idleEpochSeconds??0);
  this.idleEpochSeconds=epoch;this.state={phase:'idle',startSeconds:epoch};this.lastSampleSeconds=epoch;
 }
 get hasCameraGaze():boolean{return this.cameraGazeAvailable;}
 setEyesFollowHead(enabled:boolean):void{if(typeof enabled!=='boolean')throw new TypeError('Eyes-follow-head must be boolean.');this.eyesFollowHead=enabled;}
 get hasLookControl():boolean{return this.lookControlAvailable;}
 get hasExpression():boolean{return this.expressionAvailable;}
 get expressionLevel():ExpressionLevel{return this.desiredExpression;}
 get effectiveExpressionLevel():ExpressionLevel{if(this.profileLevel)return this.profileLevel;if(this.consistentExpression)return 0;return this.expressionAvailable&&(this.desiredExpression!==3||this.currentExpressionAvailable)?this.desiredExpression:0;}
 setExpression(level:ExpressionLevel):void{if(level!==0&&level!==1&&level!==2&&level!==3)throw new RangeError('Expression level must be0,1,2or3.');this.desiredExpression=level;}
 get isAiming():boolean{return this.state.phase==='aim';}
 get hasSpeaking():boolean{return this.clips.has('speaking');}
 /** Desired toggle state, including a speaking intent waiting for its shared neutral anchor. */
 get isSpeaking():boolean{return this.state.phase==='speaking'||(this.state.phase==='returning'||this.state.phase==='aim')&&this.state.pendingAction==='speaking';}
 private begin(pending:ActionClip|null,at:number):State{
  return pending==='speaking'?{phase:'speaking',clipId:'speaking',startSeconds:at}:pending?{phase:'action',clipId:pending,startSeconds:at}:{phase:'idle',startSeconds:at};
 }
 reset(atSeconds=0):void{
  const at=finiteTime(atSeconds);this.idleEpochSeconds=at;this.state={phase:'idle',startSeconds:at};this.lastSampleSeconds=at;this.lastEventSeconds=-Infinity;this.aimSnapshot=null;this.lastAimSeq=-1;
 }
 /** Both views sample the same physical-time event at the current producer rate; missed peaks stay missed. */
 setOutputFps(fps:number):void{this.naturalIdle=new NaturalIdle({seed:this.idleSeed,outputFps:fps,blinkEnabled:this.blinkEnabled});}
 setBlinkEnabled(enabled:boolean):void{this.naturalIdle=new NaturalIdle({seed:this.idleSeed,outputFps:this.naturalIdle.outputFps,blinkEnabled:enabled});this.blinkEnabled=enabled;}
 /** Accept one authoritative shared transition; legacy native banks deliberately ignore vertical aim. */
 applyAim(value:AimTransition):boolean {
  const incoming=validateAimTransition(value);if(!this.nativePatches)return false;
  if(incoming.seq<=this.lastAimSeq||incoming.atSeconds<this.lastEventSeconds||this.aimSnapshot&&incoming.atSeconds<this.aimSnapshot.atSeconds)return false;
  const horizontal=(p:AimPoint):AimPoint=>({x:p.x,y:this.lookControlAvailable?p.y:0});
  const transition=validateAimTransition({...incoming,from:horizontal(incoming.from),to:horizontal(incoming.to)});
  this.lastAimSeq=transition.seq;this.aimSnapshot=transition;this.lastEventSeconds=Math.max(this.lastEventSeconds,transition.atSeconds);
  const nonneutral=transition.from.x!==0||transition.from.y!==0||transition.to.x!==0||transition.to.y!==0;
  if(transition.held||this.state.phase==='aim'||nonneutral){const pending=this.state.phase==='aim'&&!transition.held?this.state.pendingAction:null;this.state={phase:'aim',transition,pendingAction:pending};this.settle(this.lastSampleSeconds);}
  return true;
 }
 private aimFrame(point:AimPoint):{clipId:MotionClipId;index:number}{
  if(this.lookControlAvailable){const xs=LOOK_CONTROL_GRID.x,ys=LOOK_CONTROL_GRID.y;let col=0,row=0;for(let i=1;i<xs.length;i++)if(Math.abs(xs[i]!-point.x)<Math.abs(xs[col]!-point.x))col=i;for(let i=1;i<ys.length;i++)if(Math.abs(ys[i]!-point.y)<Math.abs(ys[row]!-point.y))row=i;return {clipId:'look-control',index:LOOK_CONTROL_GRID.frame_indices[row]![col]!};}
  const gain=Math.abs(point.x);let nearest=0,distance=gain;for(let index=1;index<=8;index++){const d=Math.abs(Math.sin(Math.PI*index/16)**2-gain);if(d<distance){nearest=index;distance=d;}}
  return nearest===0?{clipId:'idle',index:0}:{clipId:point.x<0?'look-left':'look-right',index:nearest};
 }
 /** Latest pending intent replaces its predecessor. There is never an accumulated action queue. */
 trigger(action:ClipAction,atSeconds:number):boolean{
  finiteTime(atSeconds);
  if(!['nod','look-left','look-right','neutral','talk'].includes(action))throw new RangeError('Unsupported clip action.');
  if(atSeconds<this.lastEventSeconds||action==='talk'&&!this.hasSpeaking)return false;
  this.lastEventSeconds=atSeconds;
  if(this.state.phase==='aim'){
   const pending:ActionClip|null=action==='talk'?(this.isSpeaking?null:'speaking'):action==='neutral'?null:action;
   let transition=this.state.transition;
   // Main normally sends the release first. Direct callers still get a coordinate return,
   // never an index walk through blink/pose lookup cells. It does not consume an IPC sequence.
   if(transition.held)transition=createAimTransition(transition,{atSeconds:Math.max(atSeconds,transition.atSeconds),held:false,durationSeconds:.30});
   this.state={phase:'aim',transition,pendingAction:pending};this.settle(this.lastSampleSeconds);return true;
  }
  // IPC delivery can arrive just behind the latest drawn frame; never rewind the player clock.
  const at=Math.max(atSeconds,this.lastSampleSeconds),current=this.sample(at),pending:ActionClip|null=action==='talk'?(this.isSpeaking?null:'speaking'):action==='neutral'?null:action;
  if(this.state.phase==='returning'){
   this.state.pendingAction=pending;
   return true;
  }
  // Eight idle states are a lookup table, never a trajectory to reverse through poses/blinks.
  if(this.nativePatches&&current.phase==='idle'){this.state=this.begin(pending,at);return true;}
  const clip=this.clips.get(current.clipId)!,last=clip.frame_count-1;
  let target=current.frameIndex<=last-current.frameIndex?0:last;
  const v3Speech=this.nativeSpeakingV3&&current.clipId==='speaking';
  // Closed v3 cells are exact neutral anchors too. Stopping on one must never
  // reverse through an open mouth before becoming idle or starting a new action.
  if(v3Speech||this.nativeSpeakingV4&&current.clipId==='speaking')for(const candidate of (this.nativeSpeakingV4?SPEECH_PHRASE_ANCHORS:V3_SPEECH_CLOSED_FRAMES))if(Math.abs(candidate-current.frameIndex)<Math.abs(target-current.frameIndex))target=candidate;
  const distance=Math.abs(target-current.frameIndex);
  const fps=this.nativeSpeakingV4&&current.clipId==='speaking'?24:v3Speech?20/V3_SPEECH_MOTION_SECONDS:clip.fps;
  const duration=Math.min(this.returnSeconds,distance/fps);
  if(duration===0){this.state=this.begin(pending,at);return true;}
  this.state={phase:'returning',clipId:current.clipId,startSeconds:at,durationSeconds:duration,fromFrame:current.frameIndex,toFrame:target,pendingAction:pending};
  return true;
 }
 private settle(at:number):void{
  // At most return -> action -> idle. Large frame gaps skip elapsed media rather than slowing actions.
  for(let count=0;count<3;count++){
   const state=this.state;
   if(state.phase==='idle'||state.phase==='speaking')return;
   if(state.phase==='aim'){const end=state.transition.atSeconds+state.transition.durationSeconds;if(state.transition.held||at+1e-10<end&&(state.transition.from.x!==0||state.transition.from.y!==0))return;this.state=this.begin(state.pendingAction,end);continue;}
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
  const state=this.state,aim=state.phase==='aim'?this.aimFrame(sampleAim(state.transition,at)):undefined;let clipId=aim?.clipId??(state.phase==='idle'?'idle':state.phase==='aim'?'idle':state.clipId),clip=this.clips.get(clipId)!;
  let index:number;
  if(state.phase==='aim'){index=aim!.index;}else if(this.nativePatches&&state.phase==='idle'){const elapsed=Math.max(0,at-this.idleEpochSeconds),entered=Math.min(elapsed,Math.max(0,state.startSeconds-this.idleEpochSeconds));index=this.naturalIdle.sample(elapsed,entered).frameIndex;}else if(state.phase==='returning'){
   const progress=Math.min(1,Math.max(0,(at-state.startSeconds)/state.durationSeconds));
   index=Math.round(state.fromFrame+(state.toFrame-state.fromFrame)*progress);
  }else{
   const elapsed=Math.max(0,at-state.startSeconds),frame=Math.floor(elapsed*clip.fps+1e-9);
   // Only native v3 uses paced speech; legacy/native-v2 authored timing stays intact.
   // Physical elapsed time keeps independent views and low-FPS consumers in sync.
   index=state.phase==='speaking'&&this.nativeSpeakingV4?this.naturalSpeech.sample(elapsed).frameIndex:state.phase==='speaking'&&this.nativeSpeakingV3?v3SpeechFrame(elapsed):state.phase==='idle'||state.phase==='speaking'?frame%(clip.frame_count-1):Math.min(clip.frame_count-1,frame);
  }
  const expression=this.effectiveExpressionLevel;if(state.phase==='idle'&&expression!==0&&this.profileLevel===0&&!this.consistentExpression){const column=index===5?1:index===2?2:index===6||index===1?3:0;clipId='expression';clip=this.clips.get(clipId)!;index=expression*4+column;}
  const region=this.nativePatches?(clip as typeof clip&{region:{x:number;y:number;width:number;height:number}}).region:undefined,width=region?.width??this.width,height=region?.height??this.height;
  const eyeClip=state.phase==='aim'&&clipId==='look-control'&&this.cameraGazeAvailable&&!this.eyesFollowHead?this.clips.get('look-camera'):undefined,eye=eyeClip?.region;
  const overlay:ClipSample['overlay']=eyeClip&&eye?{clipId:'look-camera',frameIndex:index,sourceRect:{x:index%eyeClip.columns*eye.width,y:Math.floor(index/eyeClip.columns)*eye.height,width:eye.width,height:eye.height},destinationRect:eye}:undefined;
  return {clipId,frameIndex:index,...(overlay?{overlay}:{}),sourceRect:{x:(index%clip.columns)*width,y:Math.floor(index/clip.columns)*height,width,height},...(region?{destinationRect:region}:{}),phase:state.phase,pendingAction:state.phase==='returning'||state.phase==='aim'?state.pendingAction:null};
 }
}
export function createClipPlayer(bundle:Pick<MotionBundle,'manifest'>,options:ClipPlayerOptions={}):ClipPlayer{return new ClipPlayer(bundle,options);}
