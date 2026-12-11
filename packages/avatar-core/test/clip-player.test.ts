import test from 'node:test';
import assert from 'node:assert/strict';
import {createClipPlayer,type ClipAction} from '../src/clip-player.js';
import {createAimTransition,type AimTransition} from '../src/aim-control.js';
import {LOOK_CONTROL_GRID,LOOK_CONTROL_VERSION} from '../src/motion-clips.js';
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
test('native idle is a sparse eight-state lookup, not an eight-cell looping animation',()=>{const p=nativePlayer(8);for(let t=0;t<=3;t+=.125)assert.equal(p.sample(t).frameIndex,0);const states=new Set<number>();for(let tick=25;tick<1200;tick++){const frame=p.sample(tick/8);assert.equal(frame.phase,'idle');states.add(frame.frameIndex);}assert(states.has(1)&&states.has(5)&&states.has(3)&&states.has(4));assert(!states.has(7));});

test('native preview/output use the same causal closed-cell representative and manual input takes immediate ownership',()=>{
 for(const fps of[4,6,8,24]){
  const create=()=>createClipPlayer({manifest:nativeManifest()},{seed:44,outputFps:fps,idleEpochSeconds:0,blinkEnabled:true}),preview=create(),output=create();
  const closedAt=Math.ceil(7.442*fps)/fps;
  for(let tick=0;tick<=Math.ceil(7.6*fps);tick++){const t=tick/fps,actual=preview.sample(t);assert.deepEqual(output.sample(t),actual);if(t===closedAt)assert.equal(actual.frameIndex,1);}
  const late=create();assert.equal(late.sample(7.75).frameIndex,0);
  const manual=create();assert.equal(manual.sample(closedAt).frameIndex,1);assert(manual.trigger('nod',closedAt));assert.equal(manual.sample(closedAt).phase,'action');assert.equal(manual.sample(closedAt).frameIndex,0);
 }
});
test('manual input from a native blink or pose starts at exact neutral without reversing through idle lookup states',()=>{for(const desired of [2,3,4,5,6]){const p=nativePlayer(8);let at=0;for(let tick=0;tick<4000;tick++){const t=tick/8;if(p.sample(t).frameIndex===desired){at=t;break;}}assert(at>0);assert.equal(p.trigger('look-left',at),true);const action=p.sample(at);assert.equal(action.phase,'action');assert.equal(action.clipId,'look-left');assert.equal(action.frameIndex,0);assert.equal(action.pendingAction,null);}});
test('native content-time is shared across sampling histories, manual events and FPS changes',()=>{const a=nativePlayer(8),b=nativePlayer(8);for(let tick=0;tick<1600;tick++){const t=tick/8;if(tick===80){a.trigger('talk',t);b.trigger('talk',t);}if(tick===103){a.trigger('neutral',t);b.trigger('neutral',t);}const expected=a.sample(t);if(tick%7===0)assert.deepEqual(b.sample(t),expected);}a.reset(300);b.reset(300);a.setOutputFps(4);b.setOutputFps(4);for(let tick=0;tick<200;tick++)assert.deepEqual(a.sample(300+tick/4),b.sample(300+tick/4));});
test('native patch bounds and authored idle state count fail before drawing',()=>{const m=nativeManifest();(m.clips[0] as any).region.x=1200;assert.throws(()=>createClipPlayer({manifest:m}),/region/);const bad=nativeManifest();(bad.clips[0] as any).frame_count=7;assert.throws(()=>createClipPlayer({manifest:bad}),/eight/);});

test('native eye toggle preserves producer FPS, manual actions and quiet microposes',()=>{const p=nativePlayer(8);p.setBlinkEnabled(false);p.setOutputFps(4);const observed=new Set<number>();for(let tick=0;tick<4*180;tick++)observed.add(p.sample(tick/4).frameIndex);assert.deepEqual([...observed].sort(),[0,3,4]);p.trigger('nod',181);assert.equal(p.sample(182).frameIndex,8);p.sample(184);p.setBlinkEnabled(true);let sawEye=false;for(let tick=184*4;tick<4*240;tick++)if([1,2,5,6].includes(p.sample(tick/4).frameIndex))sawEye=true;assert(sawEye);assert.throws(()=>p.setBlinkEnabled('yes' as any));});

function lookManifest():MotionManifest {const m=nativeManifest();return {...m,preparation:{...m.preparation,look_control_version:LOOK_CONTROL_VERSION},look_control:LOOK_CONTROL_GRID,clips:[...m.clips,{id:'look-control',file:'look-control.png',sha256:'4'.repeat(64),neutral_frame_sha256:'3'.repeat(64),frame_count:16,fps:12,columns:4,rows:4,region:{x:400,y:160,width:288,height:240}}]};}
const lookPlayer=(fps=6,epoch=0)=>createClipPlayer({manifest:lookManifest()},{seed:44,outputFps:fps,idleEpochSeconds:epoch});
test('look-control selects every exact5x3 authored pose, preserves native region and never loops the lookup',()=>{let seq=0;for(let row=0;row<3;row++)for(let col=0;col<5;col++){const p=lookPlayer();const snapshot=createAimTransition(null,{seq:seq++,atSeconds:0,held:true,durationSeconds:0,to:{x:LOOK_CONTROL_GRID.x[col]!,y:LOOK_CONTROL_GRID.y[row]!}});assert(p.hasLookControl);assert(p.applyAim(snapshot));const at=p.sample(1000);assert.equal(at.phase,'aim');assert.equal(at.clipId,'look-control');assert.equal(at.frameIndex,LOOK_CONTROL_GRID.frame_indices[row]![col]);assert.deepEqual(at.destinationRect,{x:400,y:160,width:288,height:240});assert.deepEqual(at.sourceRect,{x:at.frameIndex%4*288,y:Math.floor(at.frameIndex/4)*240,width:288,height:240});assert(p.isAiming&&!p.isSpeaking);}});
test('old nativev5 provides true held horizontal authored levels and forcibly ignores vertical coordinates',()=>{const p=nativePlayer();assert.equal(p.hasLookControl,false);let state:AimTransition|null=null;for(let i=0;i<=8;i++){state=createAimTransition(state,{atSeconds:i,held:true,durationSeconds:0,to:{x:-(Math.sin(Math.PI*i/16)**2),y:1}});assert(p.applyAim(state));const selected=p.sample(i);assert.equal(selected.phase,'aim');assert.equal(selected.clipId,i?'look-left':'idle');assert.equal(selected.frameIndex,i);}assert.equal(p.sample(1000).frameIndex,8);state=createAimTransition(state,{atSeconds:1001,held:true,durationSeconds:0,to:{x:1,y:-1}});p.applyAim(state);assert.equal(p.sample(1001).clipId,'look-right');assert.equal(p.sample(2000).frameIndex,8);assert.equal(player().applyAim(createAimTransition(null,{held:true,to:{x:1,y:0},atSeconds:0})),false);});
test('release returns along aim coordinates rather than reversing lookup indices through unrelated eye states',()=>{const p=lookPlayer();const held=createAimTransition(null,{held:true,to:{x:1,y:0},atSeconds:0,durationSeconds:0});p.applyAim(held);assert.equal(p.sample(1).frameIndex,9);p.applyAim(createAimTransition(held,{held:false,atSeconds:1}));const mid=p.sample(1.15);assert.equal(mid.phase,'aim');assert.equal(mid.clipId,'look-control');assert.equal(mid.frameIndex,8);assert.equal(p.sample(1.3).clipId,'idle');assert.equal(p.sample(1.3).frameIndex,0);assert.equal(p.isAiming,false);});
test('manual and talk wait for the same release endpoint, latest intent wins, and talking intent toggles off',()=>{const p=lookPlayer();const held=createAimTransition(null,{held:true,to:{x:1,y:1},atSeconds:0,durationSeconds:0});p.applyAim(held);p.sample(1);p.applyAim(createAimTransition(held,{held:false,atSeconds:1}));p.trigger('talk',1);assert(p.isSpeaking);assert.equal(p.sample(1.1).phase,'aim');p.trigger('nod',1.1);assert(!p.isSpeaking);const action=p.sample(1.3);assert.equal(action.clipId,'nod');assert.equal(action.frameIndex,0);assert.equal(p.sample(4).clipId,'idle');const q=lookPlayer();q.applyAim(held);q.trigger('talk',1);assert(q.isSpeaking);q.trigger('talk',1.1);assert(!q.isSpeaking);assert.equal(q.sample(1.3).clipId,'idle');});
test('a fresh held aim suspends speech and natural eye/pose cells; stale snapshots cannot undo a newer intent',()=>{const p=lookPlayer();p.trigger('talk',0);p.sample(1);assert(p.isSpeaking);const snapshot=createAimTransition(null,{seq:5,held:true,to:{x:0,y:0},atSeconds:1});assert(p.applyAim(snapshot));assert(!p.isSpeaking);for(const at of [1,8,16,40]){const f=p.sample(at);assert.equal(f.clipId,'look-control');assert.equal(f.frameIndex,0);assert.equal(f.phase,'aim');}assert.equal(p.applyAim(snapshot),false);assert.equal(p.applyAim({...snapshot,seq:4}),false);p.trigger('neutral',41);assert.equal(p.applyAim({...snapshot,seq:6,atSeconds:40}),false);assert.throws(()=>p.applyAim({...snapshot,to:{x:NaN,y:0}}));});
test('independent preview/output histories, FPS changes and late snapshot hydration share the same aim cells',()=>{const a=lookPlayer(4),b=lookPlayer(8);let state:AimTransition|null=null;for(let i=0;i<50;i++){const at=i/25;state=createAimTransition(state,{held:true,to:{x:Math.sin(i*.14),y:Math.cos(i*.14)},atSeconds:at});a.applyAim(state);b.applyAim(state);a.sample(at);if(i%3===0)b.sample(at);assert.deepEqual(a.sample(at+.01),b.sample(at+.01));}a.setOutputFps(6);b.setOutputFps(6);const late=lookPlayer(6);late.applyAim(JSON.parse(JSON.stringify(state)));for(const at of [2,2.1,3,10])assert.deepEqual(a.sample(at),late.sample(at));a.reset(20);assert(!a.isAiming&&!a.isSpeaking);assert(a.applyAim(createAimTransition(null,{held:true,to:{x:.5,y:-1},atSeconds:20,seq:0})));assert.equal(a.sample(21).frameIndex,4);});
test('malformed look-control metadata/layout is rejected while the original five required clips remain mandatory',()=>{const malformed=lookManifest();(malformed.clips[5] as any).columns=2;(malformed.clips[5] as any).rows=8;assert.throws(()=>createClipPlayer({manifest:malformed}),/metadata/);const wrongGrid=lookManifest();(wrongGrid as any).look_control={...LOOK_CONTROL_GRID,x:[-1,0,1]};assert.throws(()=>createClipPlayer({manifest:wrongGrid}),/metadata/);const missing=lookManifest();(missing as any).clips=missing.clips.filter(c=>c.id!=='speaking');assert.throws(()=>createClipPlayer({manifest:missing}),/Missing/);});


const nativeV3Player=(fps=6,version:'lp-speaking-motion-v3'|'lp-speaking-shapes-v2'='lp-speaking-motion-v3')=>{const m=nativeManifest();return createClipPlayer({manifest:{...m,preparation:{...m.preparation,speaking_version:version}}},{seed:44,outputFps:fps});};
const exactV3Closed=new Set([0,20,21,22,23,24,44,45,46,47,48]);

test('native v3 speech uses gentle existing poses within a second and preserves a quarter-second closed interval',()=>{
 const p=nativeV3Player();p.trigger('talk',0);
 assert.equal(p.sample(.25).frameIndex,7);assert.equal(p.sample(.5).frameIndex,2);
 for(const t of [.55,.6,.7,.799]){const f=p.sample(t);assert.equal(f.phase,'speaking');assert.equal(f.frameIndex,20);}
 assert.equal(p.sample(.8).frameIndex,0);assert.equal(p.sample(1.05).frameIndex,7);assert.equal(p.sample(1.6).frameIndex,0);
 const legacy=nativeV3Player(6,'lp-speaking-shapes-v2');legacy.trigger('talk',0);assert.equal(legacy.sample(1).frameIndex,12);assert.equal(legacy.sample(2).frameIndex,24);
});

test('native v3 speech retains a visible closed sample at4/6/8FPS for shifted draw phases',()=>{
 for(const fps of [4,6,8])for(let phase=0;phase<=40;phase++){
  const p=nativeV3Player(fps);p.trigger('talk',0);const closed=new Set<number>();
  for(let tick=0;tick<fps*9;tick++){const t=phase/(40*fps)+tick/fps,f=p.sample(t);if(exactV3Closed.has(f.frameIndex))closed.add(Math.floor((t+1e-9)/.8));}
  for(let cycle=1;cycle<10;cycle++)assert(closed.has(cycle),'no closed frame at '+fps+'FPS / draw phase '+phase+' / cycle '+cycle);
 }
});

test('stopping native v3 during an exact closed cell never reopens the mouth',()=>{
 for(const action of ['talk','neutral','nod'] as const){
  const p=nativeV3Player();p.trigger('talk',0);let at=0;
  for(let step=1;step<=40;step++){const t=step/20;if(p.sample(t).frameIndex===20){at=t;break;}}
  assert(at>0);p.trigger(action,at);assert.equal(p.isSpeaking,false);
  const stopped=p.sample(at);assert.equal(stopped.clipId,action==='nod'?'nod':'idle');assert.equal(stopped.frameIndex,0);assert.notEqual(stopped.phase,'returning');
  if(action!=='nod')for(const dt of [.025,.1,.2]){const f=p.sample(at+dt);assert.equal(f.clipId,'idle');assert.equal(f.frameIndex,0);}
 }
});

test('native v3 open-mouth cancellation reaches neutral within350ms and does not queue speech',()=>{
 for(let index=1;index<=7;index++){
  const p=nativeV3Player();p.trigger('talk',0);const at=Math.asin(index/7)*.55/Math.PI;assert.equal(p.sample(at).frameIndex,index);p.trigger('neutral',at);assert.equal(p.isSpeaking,false);
  const end=p.sample(at+.35);assert.equal(end.clipId,'idle');assert.equal(end.frameIndex,0);assert.equal(end.phase,'idle');assert.equal(p.sample(5).phase,'idle');
 }
});

test('paced native v3 is determined by shared physical time, including late consumers and skipped frames',()=>{
 const a=nativeV3Player(4),b=nativeV3Player(8);a.trigger('talk',0);b.trigger('talk',0);
 for(let tick=0;tick<160;tick++){const t=tick/8,expected=b.sample(t);if(tick%2===0)assert.deepEqual(a.sample(t),expected);}
 const late=nativeV3Player(6);late.trigger('talk',0);assert.deepEqual(late.sample(20),b.sample(20));late.reset(30);assert.equal(late.isSpeaking,false);late.trigger('talk',30);assert.equal(late.sample(30.6).frameIndex,20);
});


test('gentle native-v3 speech never selects wide mouth states or reopens wide while stopping',()=>{
 for(const fps of [4,6,8]){
  const p=nativeV3Player(fps);p.trigger('talk',0);const states=new Set<number>();
  for(let tick=0;tick<fps*12;tick++){const f=p.sample(tick/fps);states.add(f.frameIndex);assert(f.frameIndex<=7||f.frameIndex===20);}
  assert(states.size>=4,'speech must remain visibly varied at '+fps+'FPS');
 }
 const p=nativeV3Player();p.trigger('talk',0);p.sample(.275);p.trigger('neutral',.275);
 for(let tick=0;tick<=28;tick++){const f=p.sample(.275+tick/80);if(f.clipId==='speaking')assert(f.frameIndex<=7);}
 assert.equal(p.isSpeaking,false);
});


test('true foreground patches retain native local rectangles and gentle v3 speech selection',()=>{const m=nativeManifest();const foreground={...m,composition:{...m.composition!,mode:'foreground-patches-v2' as const},preparation:{...m.preparation,speaking_version:'lp-speaking-motion-v3' as const}};const p=createClipPlayer({manifest:foreground},{seed:44,outputFps:4});p.trigger('talk',0);const open=p.sample(.25);assert.equal(open.frameIndex,7);assert.deepEqual(open.destinationRect,{x:400,y:160,width:288,height:240});assert.equal(open.sourceRect.width,288);assert.equal(p.sample(.6).frameIndex,20);p.trigger('neutral',.61);assert.equal(p.sample(.7).clipId,'idle');});
const nativeV4Player=(fps=6,seed=44)=>{const m=nativeManifest();return createClipPlayer({manifest:{...m,preparation:{...m.preparation,speaking_version:'lp-speaking-phrases-v4'},clips:m.clips.map(c=>c.id==='speaking'?{...c,columns:7,rows:7}:c)}},{seed,outputFps:fps});};
test('native v4 selects four forward whole phrases across all49cells instead of one repeated opening curve',()=>{const p=nativeV4Player(),families=new Set<number>(),states=new Set<number>();p.trigger('talk',0);for(let i=0;i<18*24;i++){const f=p.sample(i/24);assert.equal(f.clipId,'speaking');states.add(f.frameIndex);if(![0,12,24,36,48].includes(f.frameIndex))families.add(Math.floor(f.frameIndex/12));}assert.equal(families.size,4);assert(states.size>35);});
test('native v4 exact closed anchors stop immediately, and every sampled open state closes within350ms',()=>{const times=new Map<number,number>(),probe=nativeV4Player();probe.trigger('talk',0);for(let i=0;i<18*100;i++){const f=probe.sample(i/100);if(!times.has(f.frameIndex))times.set(f.frameIndex,i/100);}for(const[index,t]of times){const p=nativeV4Player();p.trigger('talk',0);assert.equal(p.sample(t).frameIndex,index);p.trigger('neutral',t);if([0,12,24,36,48].includes(index))assert.equal(p.sample(t).phase,'idle');const done=p.sample(t+.35);assert.equal(done.phase,'idle');assert.equal(p.isSpeaking,false);assert.equal(p.sample(t+5).phase,'idle');}});
test('native v4 shares physical-time phrases across4/6/8FPS histories, late consumers, foreground mode and toggles',()=>{const a=nativeV4Player(4),b=nativeV4Player(8);a.trigger('talk',0);b.trigger('talk',0);for(let tick=0;tick<8*54;tick++){const t=tick/8,f=b.sample(t);if(tick%2===0)assert.deepEqual(a.sample(t),f);}const late=nativeV4Player();late.trigger('talk',0);assert.deepEqual(late.sample(1e8),b.sample(1e8));a.reset(1e8+1);assert.equal(a.isSpeaking,false);a.trigger('talk',1e8+1);assert.equal(a.isSpeaking,true);a.trigger('nod',1e8+1);assert.equal(a.isSpeaking,false);const m=nativeManifest(),fg=createClipPlayer({manifest:{...m,composition:{...m.composition!,mode:'foreground-patches-v2'},preparation:{...m.preparation,speaking_version:'lp-speaking-phrases-v4'},clips:m.clips.map(c=>c.id==='speaking'?{...c,columns:7,rows:7}:c)}},{seed:44});fg.trigger('talk',0);const v=nativeV4Player();v.trigger('talk',0);assert.deepEqual(fg.sample(13.25),v.sample(13.25));});
