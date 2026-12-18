import test from 'node:test';
import assert from 'node:assert/strict';
import {createClipPlayer} from '../src/clip-player.js';
import {createAimTransition,type AimTransition} from '../src/aim-control.js';
import {LOOK_CONTROL_GRID} from '../src/motion-clips.js';
import {importMotionBundle,attachLookCameraBundle} from '../src/motion-bundle.js';
import {lookCameraFixture} from './motion-look-camera-fixtures.js';
const bundle=()=>{const f=lookCameraFixture();return attachLookCameraBundle(importMotionBundle(f.baseFiles(),{decodePng:f.decode}),f.addonFiles(),f.decode);};

test('unchecked by default adds exact matching eye cell to every head lookup without replacing base head',()=>{
 const b=bundle(),p=createClipPlayer(b);assert(p.hasLookControl);assert(p.hasCameraGaze);assert.equal(p.sample(0).overlay,undefined);const eye=b.manifest.clips.find(c=>c.id==='look-camera')!.region!;let state:AimTransition|null=null,index=0;
 for(let row=0;row<3;row++)for(let col=0;col<5;col++){
  const time=++index;state=createAimTransition(state,{atSeconds:time,held:true,to:{x:LOOK_CONTROL_GRID.x[col]!,y:LOOK_CONTROL_GRID.y[row]!},durationSeconds:0});assert(p.applyAim(state));const sampled=p.sample(time),frame=LOOK_CONTROL_GRID.frame_indices[row]![col]!;
  assert.equal(sampled.clipId,'look-control');assert.equal(sampled.frameIndex,frame);assert.deepEqual(sampled.overlay,{clipId:'look-camera',frameIndex:frame,sourceRect:{x:frame%4*eye.width,y:Math.floor(frame/4)*eye.height,width:eye.width,height:eye.height},destinationRect:eye});
 }
});

test('follow-head constructor and live boolean setter remove eye overlay without changing head/time/intent',()=>{
 const b=bundle(),p=createClipPlayer(b,{eyesFollowHead:true}),transition=createAimTransition(null,{atSeconds:1,held:true,to:{x:1,y:-1},durationSeconds:0});p.applyAim(transition);const follow=p.sample(1);assert.equal(follow.overlay,undefined);
 p.setEyesFollowHead(false);const camera=p.sample(1);assert.equal(camera.frameIndex,follow.frameIndex);assert.deepEqual(camera.sourceRect,follow.sourceRect);assert.equal(camera.overlay?.clipId,'look-camera');p.setEyesFollowHead(true);assert.deepEqual(p.sample(1),follow);
 assert.throws(()=>p.setEyesFollowHead('false' as any),/boolean/);assert.throws(()=>createClipPlayer(b,{eyesFollowHead:'false' as any}),/boolean/);
});

test('coordinate release keeps same-index eyes only until exact front, then idle has no overlay',()=>{
 const p=createClipPlayer(bundle()),held=createAimTransition(null,{atSeconds:1,held:true,to:{x:-1,y:1},durationSeconds:0});p.applyAim(held);p.sample(1);const release=createAimTransition(held,{atSeconds:2,held:false,durationSeconds:.3});p.applyAim(release);
 for(const at of[2,2.05,2.1,2.15,2.2,2.25]){const sample=p.sample(at);assert.equal(sample.phase,'aim');assert.equal(sample.overlay?.frameIndex,sample.frameIndex);assert.equal(sample.overlay?.clipId,'look-camera');}
 const front=p.sample(2.3);assert.equal(front.phase,'idle');assert.equal(front.frameIndex,0);assert.equal(front.overlay,undefined);
});

test('pending talk/nod never paste eye lookup on speech, discrete action or their return clips',()=>{
 const p=createClipPlayer(bundle()),held=createAimTransition(null,{atSeconds:1,held:true,to:{x:1,y:1},durationSeconds:0});p.applyAim(held);p.sample(1);p.trigger('talk',2);const back=p.sample(2.1);assert.equal(back.phase,'aim');assert.equal(back.pendingAction,'speaking');assert(back.overlay);
 const talking=p.sample(2.3);assert.equal(talking.clipId,'speaking');assert.equal(talking.overlay,undefined);p.trigger('nod',2.5);for(const time of[2.5,2.6,2.8,3,4,5]){const sample=p.sample(time);assert.notEqual(sample.clipId,'look-camera');assert.equal(sample.overlay,undefined);}
});

test('old five/six-clip banks stay current-capable without pretending to have separated camera eyes',()=>{
 const f=lookCameraFixture(),six=importMotionBundle(f.baseFiles(),{decodePng:f.decode}),five=importMotionBundle(f.head.baseFiles(),{decodePng:f.decode});
 for(const b of[five,six]){const p=createClipPlayer(b);assert(!p.hasCameraGaze);p.applyAim(createAimTransition(null,{atSeconds:1,held:true,to:{x:1,y:1},durationSeconds:0}));assert.equal(p.sample(1).overlay,undefined);p.setEyesFollowHead(false);assert.equal(p.sample(2).overlay,undefined);}
});

test('same authoritative state gives identical overlays across FPS/histories and reset drops stale eye intent',()=>{
 const b=bundle(),a=createClipPlayer(b,{outputFps:4}),c=createClipPlayer(b,{outputFps:8}),aim=createAimTransition(null,{atSeconds:1,held:true,to:{x:.5,y:-1},durationSeconds:.2});a.applyAim(aim);c.applyAim(aim);for(let frame=1;frame<24;frame++)c.sample(1+frame/8);assert.deepEqual(a.sample(4),c.sample(4));a.reset(5);assert.equal(a.sample(5).overlay,undefined);assert.equal(a.sample(5).phase,'idle');
});
