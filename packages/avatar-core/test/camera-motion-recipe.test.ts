import test from 'node:test';
import assert from 'node:assert/strict';
import {hasCurrentCameraMotion,NATIVE_CAMERA_MOTION_RECIPE,BASE_MOTION_CLIP_IDS} from '../src/motion-clips.js';
const fixture=()=>({manifest:{frame:{width:1280,height:720},composition:{mode:'native-patches-v1',direction_semantics:'subject-relative'},preparation:{recipe_version:NATIVE_CAMERA_MOTION_RECIPE as string},clips:BASE_MOTION_CLIP_IDS.map(id=>{const frame_count=id==='idle'?8:id==='speaking'?49:17;return {id,frame_count,fps:id==='idle'||id==='speaking'?12:8,columns:4,rows:Math.ceil(frame_count/4),region:{x:300,y:100,width:320,height:300},neutral_frame_sha256:'a'.repeat(64)};})}});

test('native detail recipe upgrades all low-resolution v1–v3 banks rather than keeping old blink/direction pixels',()=>{
 assert.equal(hasCurrentCameraMotion(fixture()),true);
 for(const recipe of ['lp-neutral-speaking-v1','lp-neutral-speaking-v2','lp-neutral-speaking-v3','lp-native-camera-v4']){const old=fixture();old.manifest.preparation.recipe_version=recipe;assert.equal(hasCurrentCameraMotion(old),false);}
 const missing=fixture();missing.manifest.clips.pop();assert.equal(hasCurrentCameraMotion(missing),false);
});
test('current recipe requires native frame, direction semantics and complete authored states',()=>{
 const oldFrame=fixture();oldFrame.manifest.frame={width:320,height:180};assert.equal(hasCurrentCameraMotion(oldFrame),false);
 const wrongDirection=fixture();wrongDirection.manifest.composition.direction_semantics='screen-relative';assert.equal(hasCurrentCameraMotion(wrongDirection),false);
 for(const i of [0,1,2,3,4])for(const field of ['frame_count','fps','rows'] as const){const wrong=fixture();wrong.manifest.clips[i]![field]++;assert.equal(hasCurrentCameraMotion(wrong),false);}
 const hash=fixture();hash.manifest.clips[0]!.neutral_frame_sha256='bad';assert.equal(hasCurrentCameraMotion(hash),false);
});
