import test from 'node:test';
import assert from 'node:assert/strict';
import {hasCurrentCameraMotion,CALM_MOTION_RECIPE} from '../src/motion-clips.js';
const fixture=()=>({manifest:{preparation:{recipe_version:CALM_MOTION_RECIPE as string},clips:[{id:'idle',frame_count:193,fps:12,columns:8,rows:25},{id:'speaking',frame_count:49,fps:12,columns:8,rows:7}]}});
test('old animated or incomplete optional talking recipes are upgraded rather than reused as quiet idle',()=>{
 assert.equal(hasCurrentCameraMotion(fixture()),true);
 for(const recipe of ['lp-neutral-speaking-v1','lp-neutral-speaking-v2']){const old=fixture();old.manifest.preparation.recipe_version=recipe;assert.equal(hasCurrentCameraMotion(old),false);}
 const lively=fixture();lively.manifest.clips[0]!.frame_count=49;assert.equal(hasCurrentCameraMotion(lively),false);
 const missing=fixture();missing.manifest.clips.pop();assert.equal(hasCurrentCameraMotion(missing),false);
});

test('the photo-relative recipe still requires the exact speaking49 frame layout',()=>{
 for(const field of ['frame_count','fps','columns','rows'] as const){const wrong=fixture();wrong.manifest.clips[1]![field]++;assert.equal(hasCurrentCameraMotion(wrong),false);}
});
