import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {reusableSpeakingBase,requiredMotionBase} from '../../../apps/desktop/speaking-base.js';
import type {MotionBundle} from '../src/motion-bundle.js';
const sourcePng=new Uint8Array([137,80,78,71]),hash=createHash('sha256').update(sourcePng).digest('hex');
const source={source_id:'photo-'+hash.slice(0,16),source_sha256:hash,canonical:{width:640,height:960}};
const bundle=()=>({manifest:{source:{...source,source_id:'custom-legacy-source'}},sourcePng,atlases:{idle:{png:new Uint8Array([1])},nod:{png:new Uint8Array([2])},'look-left':{png:new Uint8Array([3])},'look-right':{png:new Uint8Array([4])}},stats:{decodedBytes:5},warnings:[]} as unknown as MotionBundle);
test('legacy source alias changes preserve all original image bytes and avoid regenerating base motion',()=>{const old=bundle(),next=reusableSpeakingBase(old,source)!;assert(next);assert.equal(next.sourcePng,old.sourcePng);assert.equal(next.atlases,old.atlases);assert.equal(next.manifest.source.source_id,source.source_id);assert.equal(old.manifest.source.source_id,'custom-legacy-source');assert.notEqual(next.manifest,old.manifest);});
test('changed canonical pixels, dimensions or claimed source hash never reuse old frames',()=>{assert.equal(reusableSpeakingBase(bundle(),{...source,source_sha256:'0'.repeat(64)}),undefined);assert.equal(reusableSpeakingBase(bundle(),{...source,canonical:{width:641,height:960}}),undefined);assert.equal(reusableSpeakingBase({...bundle(),sourcePng:new Uint8Array([0])},source),undefined);});
test('matching current source preserves a valid existing bundle and missing bundles stay missing',()=>{const old=bundle();assert.equal(reusableSpeakingBase(old,old.manifest.source),old);assert.equal(reusableSpeakingBase(undefined,source),undefined);});


test('upgrading an old talking recipe retains required atlas bytes and strips only the optional atlas',()=>{
 const old={...bundle(),manifest:{...bundle().manifest,clips:[{id:'idle'},{id:'nod'},{id:'look-left'},{id:'look-right'},{id:'speaking'}]},atlases:{...bundle().atlases,speaking:{png:new Uint8Array([5])}},stats:{decodedBytes:6,distinctFrames:{idle:4,nod:5,'look-left':6,'look-right':7,speaking:8}}} as unknown as MotionBundle;
 const next=requiredMotionBase(old);
 assert.deepEqual(next.manifest.clips.map(c=>c.id),['idle','nod','look-left','look-right']);
 assert.equal(next.sourcePng,old.sourcePng);assert.equal(next.atlases.idle,old.atlases.idle);assert.equal(next.atlases.nod,old.atlases.nod);
 assert.equal(next.atlases.speaking,undefined);assert.equal(next.stats.distinctFrames.speaking,undefined);assert(old.atlases.speaking);assert.equal(old.manifest.clips.length,5);
});
