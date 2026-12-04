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
