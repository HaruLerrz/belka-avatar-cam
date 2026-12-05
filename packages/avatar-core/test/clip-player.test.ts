import test from 'node:test';
import assert from 'node:assert/strict';
import {createClipPlayer,type ClipAction} from '../src/clip-player.js';
import type {MotionManifest} from '../src/motion-bundle.js';
const manifest=():MotionManifest=>({schema_version:'1.0.0',kind:'belka-motion-bundle',source:{source_id:'test',source_sha256:'a'.repeat(64),canonical:{width:640,height:960}},
 frame:{width:320,height:180},neutral_frame_sha256:'b'.repeat(64),preparation:{engine:'LivePortrait',source_revision:'c'.repeat(40),model_manifest_sha256:'d'.repeat(64),recipe_version:'test'},
 clips:([['idle',97],['nod',37],['look-left',31],['look-right',31]] as const).map(([id,count])=>({id,file:id+'.png',sha256:'e'.repeat(64),frame_count:count,fps:12,columns:8,rows:Math.ceil(count/8)}))});
const player=()=>createClipPlayer({manifest:manifest()});

test('idle uses absolute seconds, correct row-major crop and one shared-anchor tick per seamless loop',()=>{
 const p=player();assert.equal(p.sample(0).frameIndex,0);
 const frame=p.sample(9/12);assert.equal(frame.frameIndex,9);assert.deepEqual(frame.sourceRect,{x:320,y:180,width:320,height:180});
 assert.equal(p.sample(8-1/12).frameIndex,95);assert.equal(p.sample(8).frameIndex,0);assert.equal(p.sample(8+1/12).frameIndex,1);
});

test('4 FPS and 24 FPS sampling histories produce equal poses and action duration at the same monotonic times',()=>{
 const low=player(),high=player();low.trigger('nod',0);high.trigger('nod',0);
 for(let tick=1;tick<=72;tick++){
  const actual=high.sample(tick/24);
  if(tick%6===0)assert.deepEqual(low.sample(tick/24),actual);
 }
 assert.equal(low.sample(3).phase,'idle');assert.equal(high.sample(3).phase,'idle');
});

test('one-shot nod finishes at neutral and large render gaps skip expired frames instead of slowing playback',()=>{
 const p=player();p.trigger('nod',0);assert.equal(p.sample(1).frameIndex,12);assert.equal(p.sample(2.5).frameIndex,30);
 assert.deepEqual(p.sample(3),{clipId:'idle',frameIndex:0,sourceRect:{x:0,y:0,width:320,height:180},phase:'idle',pendingAction:null});
 assert.equal(p.sample(200).frameIndex,Math.floor((200-3)*12)%96);
});

test('latest intent replaces pending actions without restarting or accumulating a return queue',()=>{
 const p=player();p.trigger('nod',.5);assert.equal(p.sample(.6).phase,'returning');
 p.trigger('look-left',.65);p.trigger('look-right',.7);
 const returning=p.sample(.8);assert.equal(returning.pendingAction,'look-right');
 const next=p.sample(.85);assert.equal(next.phase,'action');assert.equal(next.clipId,'look-right');assert.equal(next.frameIndex,0);
 assert.equal(p.sample(3.35).phase,'idle'); // No nod or look-left is queued behind it.
});

test('neutral cancels pending intent and returns to the shared anchor before idle',()=>{
 const p=player();p.trigger('nod',.5);p.trigger('look-left',.6);p.trigger('neutral',.7);
 assert.equal(p.sample(.8).pendingAction,null);const idle=p.sample(.85);assert.equal(idle.clipId,'idle');assert.equal(idle.frameIndex,0);
 p.trigger('nod',1);p.trigger('neutral',1.1);assert.equal(p.sample(1.45).phase,'idle');
});

test('return chooses nearest endpoint and a neutral command never creates a separate synthetic pose',()=>{
 const p=player();p.trigger('nod',0);p.sample(2.75);p.trigger('neutral',2.75);
 const returning=p.sample(2.875);assert.equal(returning.clipId,'nod');assert.equal(returning.phase,'returning');assert.ok(returning.frameIndex>33);
 assert.equal(p.sample(3).clipId,'idle');assert.equal(p.sample(3).frameIndex,0);
});

test('stale events are discarded and slightly late IPC delivery never rewinds the frame clock',()=>{
 const p=player();p.trigger('nod',.5);p.trigger('look-left',.65);assert.equal(p.trigger('look-right',.6),false);
 p.sample(.8);assert.equal(p.trigger('look-right',.75),true);assert.equal(p.sample(.85).clipId,'look-right');
});

test('nonfinite/backward time, obsolete actions and invalid layouts fail explicitly; reset clears prior intent',()=>{
 const p=player();p.sample(1);assert.throws(()=>p.sample(.5),/backwards/);
 for(const time of [-1,NaN,Infinity])assert.throws(()=>p.sample(time),/finite/);
 assert.throws(()=>p.trigger('smile' as ClipAction,2),/Unsupported/);
 p.reset(10);assert.equal(p.sample(10).frameIndex,0);assert.equal(p.sample(10).phase,'idle');
 assert.throws(()=>createClipPlayer({manifest:manifest()},{returnToNeutralMs:1001}),/0–1000/);
 const broken=manifest();(broken.clips[0] as {fps:number}).fps=0;assert.throws(()=>createClipPlayer({manifest:broken}),/timing/);
});


const speakingPlayer=()=>{const m=manifest();return createClipPlayer({manifest:{...m,clips:[...m.clips,{id:'speaking',file:'speaking.png',sha256:'f'.repeat(64),frame_count:49,fps:12,columns:8,rows:7}]}});};

test('manual talk toggles authored speaking loop; legacy banks reject it without changing idle or pretending speech',()=>{
 const old=player();assert.equal(old.hasSpeaking,false);assert.equal(old.isSpeaking,false);assert.equal(old.trigger('talk',0),false);assert.equal(old.sample(1).clipId,'idle');
 const p=speakingPlayer();assert.equal(p.hasSpeaking,true);assert.equal(p.trigger('talk',0),true);assert.equal(p.isSpeaking,true);
 assert.equal(p.sample(1).clipId,'speaking');assert.equal(p.sample(1).frameIndex,12);assert.equal(p.sample(4).frameIndex,0);assert.equal(p.sample(9).frameIndex,12);
 assert.equal(p.trigger('talk',9),true);assert.equal(p.isSpeaking,false);assert.equal(p.sample(9.1).phase,'returning');
 const stopped=p.sample(9.35);assert.equal(stopped.clipId,'idle');assert.equal(stopped.frameIndex,0);assert.equal(stopped.phase,'idle');
 p.trigger('talk',10);assert.equal(p.isSpeaking,true);p.reset(20);assert.equal(p.isSpeaking,false);assert.equal(p.sample(20).frameIndex,0);
});

test('4 and 8 FPS histories choose identical mouth cells at equal elapsed times across multiple speaking loops',()=>{
 const low=speakingPlayer(),high=speakingPlayer();low.trigger('talk',0);high.trigger('talk',0);
 for(let tick=0;tick<=96;tick++){const t=tick/8,actual=high.sample(t);if(tick%2===0)assert.deepEqual(low.sample(t),actual);}
 assert.equal(low.isSpeaking,true);assert.equal(high.isSpeaking,true);assert.equal(low.sample(12).frameIndex,0);
 low.trigger('talk',12);high.trigger('talk',12);assert.deepEqual(low.sample(12),high.sample(12));assert.equal(low.sample(12).clipId,'idle');
});

test('neutral and other actions terminate speaking through an exact shared anchor with no queued restart',()=>{
 for(const action of ['neutral','nod','look-left','look-right'] as const){
  const p=speakingPlayer();p.trigger('talk',0);p.sample(1);p.trigger(action,1);assert.equal(p.isSpeaking,false);
  const anchored=p.sample(1.35);assert.equal(anchored.frameIndex,0);assert.equal(anchored.clipId,action==='neutral'?'idle':action);
  assert.equal(p.sample(10).clipId,'idle');assert.equal(p.isSpeaking,false);
 }
 const p=speakingPlayer();p.sample(.5);p.trigger('talk',.5);assert.equal(p.isSpeaking,true);assert.equal(p.sample(.6).pendingAction,'speaking');
 p.trigger('talk',.65);assert.equal(p.isSpeaking,false);assert.equal(p.sample(.85).clipId,'idle');
 p.trigger('talk',1);assert.equal(p.isSpeaking,true);p.trigger('neutral',1.01);assert.equal(p.isSpeaking,false);assert.equal(p.sample(1.36).clipId,'idle');
});

function nativeManifest():MotionManifest {const m=manifest();return {...m,frame:{width:1280,height:720},preparation:{...m.preparation,recipe_version:'lp-native-camera-v5'},composition:{mode:'native-patches-v1',neutral:{file:'neutral.png',sha256:'1'.repeat(64)},direction_semantics:'subject-relative'},clips:([['idle',8,12],['nod',17,8],['look-left',17,8],['look-right',17,8],['speaking',49,12]] as const).map(([id,count,fps])=>({id,file:id+'.png',sha256:'2'.repeat(64),neutral_frame_sha256:'3'.repeat(64),frame_count:count,fps,columns:8,rows:Math.ceil(count/8),region:{x:400,y:160,width:288,height:240}}))} as MotionManifest;}
const nativePlayer=(fps=6)=>createClipPlayer({manifest:nativeManifest()},{seed:44,outputFps:fps,idleEpochSeconds:0});
test('native patch atlas cells and destination use the region, never the 1280x720 scene size',()=>{const p=nativePlayer();p.trigger('nod',0);const frame=p.sample(1);assert.equal(frame.frameIndex,8);assert.deepEqual(frame.sourceRect,{x:0,y:240,width:288,height:240});assert.deepEqual(frame.destinationRect,{x:400,y:160,width:288,height:240});});
test('native idle is a sparse eight-state lookup, not an eight-cell looping animation',()=>{const p=nativePlayer();for(let t=0;t<=3;t+=.125)assert.equal(p.sample(t).frameIndex,0);const states=new Set<number>();for(let tick=25;tick<1200;tick++){const frame=p.sample(tick/8);assert.equal(frame.phase,'idle');states.add(frame.frameIndex);}assert(states.has(6)&&states.has(5)&&states.has(3)&&states.has(4));assert(!states.has(1)&&!states.has(7));});
test('manual input from a native blink or pose starts at exact neutral without reversing through idle lookup states',()=>{for(const desired of [2,3,4,5,6]){const p=nativePlayer(8);let at=0;for(let tick=0;tick<4000;tick++){const t=tick/8;if(p.sample(t).frameIndex===desired){at=t;break;}}assert(at>0);assert.equal(p.trigger('look-left',at),true);const action=p.sample(at);assert.equal(action.phase,'action');assert.equal(action.clipId,'look-left');assert.equal(action.frameIndex,0);assert.equal(action.pendingAction,null);}});
test('native content-time is shared across sampling histories, manual events and FPS changes',()=>{const a=nativePlayer(8),b=nativePlayer(8);for(let tick=0;tick<1600;tick++){const t=tick/8;if(tick===80){a.trigger('talk',t);b.trigger('talk',t);}if(tick===103){a.trigger('neutral',t);b.trigger('neutral',t);}const expected=a.sample(t);if(tick%7===0)assert.deepEqual(b.sample(t),expected);}a.reset(300);b.reset(300);a.setOutputFps(4);b.setOutputFps(4);for(let tick=0;tick<200;tick++)assert.deepEqual(a.sample(300+tick/4),b.sample(300+tick/4));});
test('native patch bounds and authored idle state count fail before drawing',()=>{const m=nativeManifest();(m.clips[0] as any).region.x=1200;assert.throws(()=>createClipPlayer({manifest:m}),/region/);const bad=nativeManifest();(bad.clips[0] as any).frame_count=7;assert.throws(()=>createClipPlayer({manifest:bad}),/eight/);});

test('native eye toggle preserves producer FPS, manual actions and quiet microposes',()=>{const p=nativePlayer(8);p.setBlinkEnabled(false);p.setOutputFps(4);const observed=new Set<number>();for(let tick=0;tick<4*180;tick++)observed.add(p.sample(tick/4).frameIndex);assert.deepEqual([...observed].sort(),[0,3,4]);p.trigger('nod',181);assert.equal(p.sample(182).frameIndex,8);p.sample(184);p.setBlinkEnabled(true);let sawEye=false;for(let tick=184*4;tick<4*240;tick++)if([2,5,6].includes(p.sample(tick/4).frameIndex))sawEye=true;assert(sawEye);assert.throws(()=>p.setBlinkEnabled('yes' as any));});
