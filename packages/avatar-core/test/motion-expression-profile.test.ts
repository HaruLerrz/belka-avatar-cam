import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {zipSync} from 'fflate';
import {expressionProfileFixture as profileFixture} from './motion-expression-profile-fixtures.js';
import {hash} from './motion-bundle-fixtures.js';
import {expressionAddonFixture} from './motion-expression-fixtures.js';
import {importMotionBundle,motionBundleFiles,motionBundleDigest,attachExpressionBundle,attachSpeakingBundle,attachLookControlBundle,attachLookCameraBundle,MOTION_BUNDLE_LIMITS} from '../src/motion-bundle.js';
import {hasExpressionProfile,hasCurrentCameraMotion} from '../src/motion-clips.js';
import {createClipPlayer} from '../src/clip-player.js';
import {createAimTransition} from '../src/aim-control.js';

test('complete seven-clip profiles bind both original bank identities and retain all existing capacity limits',()=>{
 for(const level of [1,2,3] as const){const f=profileFixture(level),b=f.bundle();assert(hasExpressionProfile(b,level)&&hasCurrentCameraMotion(b));assert.equal(hasExpressionProfile(b,level===3?1:3),false);assert(!b.atlases.expression);assert.equal(b.manifest.clips.length,7);assert.equal(MOTION_BUNDLE_LIMITS.decodedBytes,96*1024*1024);assert.equal(MOTION_BUNDLE_LIMITS.compressedBytes,32*1024*1024);const zipped=zipSync(Object.fromEntries(motionBundleFiles(b).map(file=>[file.name,file.bytes])));assert.deepEqual(importMotionBundle([{name:'motion.zip',bytes:zipped}],{decodePng:f.decode,expectedExpressionParent:f.expected}),b);}
});
test('unknown, missing, zero or unbounded profile fields reject before any PNG allocation',()=>{
 for(const edit of [(p:any)=>p.version='future',(p:any)=>p.level=0,(p:any)=>p.level=4,(p:any)=>p.base_bundle_sha256='A'.repeat(64),(p:any)=>delete p.base_neutral_sha256,(p:any)=>p.extra=true]){const f=profileFixture(),m=structuredClone(f.manifest);edit(m.preparation.expression_profile);let calls=0;assert.throws(()=>importMotionBundle(f.files.map(file=>file.name==='motion.json'?{name:file.name,bytes:new TextEncoder().encode(JSON.stringify(m))}:file),{decodePng:b=>{calls++;return f.decode(b);}}));assert.equal(calls,0);}
});
test('profile rejects partial direction sets, old speech and idle-only expression markers',()=>{
 for(const edit of[(m:any)=>m.clips=m.clips.filter((c:any)=>c.id!=='look-camera'),(m:any)=>m.preparation.speaking_version='lp-speaking-motion-v3',(m:any)=>m.preparation.expression_version='lp-expression-v2']){const f=profileFixture(),m=structuredClone(f.manifest);edit(m);let calls=0;assert.throws(()=>importMotionBundle(f.files.map(file=>file.name==='motion.json'?{name:file.name,bytes:new TextEncoder().encode(JSON.stringify(m))}:file),{decodePng:b=>{calls++;return f.decode(b);}}));assert.equal(calls,0);}
});
test('expected original bank or neutral mismatch and excess decode budget fail before allocation',()=>{
 const f=profileFixture();for(const expected of[{...f.expected,bundleSha256:'0'.repeat(64)},{...f.expected,neutralSha256:'0'.repeat(64)}]){let calls=0;assert.throws(()=>importMotionBundle(f.files,{decodePng:b=>{calls++;return f.decode(b);},expectedExpressionParent:expected}),/原人物/);assert.equal(calls,0);}
 const m=structuredClone(f.manifest);Object.assign(m.source,{canonical:{width:5000,height:5000}});let calls=0;assert.throws(()=>importMotionBundle(f.files.map(file=>file.name==='motion.json'?{name:file.name,bytes:new TextEncoder().encode(JSON.stringify(m))}:file),{decodePng:b=>{calls++;return f.decode(b);}}),/解碼預算/);assert.equal(calls,0);
});
test('bank digest is exactly persistedMotionKey, includes every encoded member and is distinct from manifest-only SHA',()=>{
 const f=profileFixture(),h=createHash('sha256');for(const file of motionBundleFiles(f.parent).sort((a,b)=>a.name.localeCompare(b.name)))h.update(file.name).update('\0').update(String(file.bytes.byteLength)).update('\0').update(hash(file.bytes)).update('\0');assert.equal(motionBundleDigest(f.parent),h.digest('hex'));assert.notEqual(motionBundleDigest(f.parent),hash(motionBundleFiles(f.parent)[0]!.bytes));const changed={...f.parent,sourcePng:f.parent.sourcePng.slice()};changed.sourcePng[40]=changed.sourcePng[40]!^1;assert.notEqual(motionBundleDigest(changed),motionBundleDigest(f.parent));
});
test('App consistent mode never applies idle-only expression tables; profiles select the same bank in all phases',()=>{
 const table=expressionAddonFixture(),tableBundle=attachExpressionBundle(table.base,table.files(),table.decode),legacy=createClipPlayer(tableBundle,{requireConsistentExpression:true,expressionLevel:3});assert.equal(legacy.effectiveExpressionLevel,0);assert.equal(legacy.sample(0).clipId,'idle');
 const f=profileFixture(),b=f.bundle(),a=createClipPlayer(b,{requireConsistentExpression:true,seed:9}),p=createClipPlayer(b,{requireConsistentExpression:true,seed:9});assert.equal(a.effectiveExpressionLevel,3);
 for(const time of[0,.3,1])assert.deepEqual(a.sample(time),p.sample(time));
 for(const player of[a,p])player.trigger('nod',2);for(const time of[2,2.5,5]){const x=a.sample(time);assert.deepEqual(x,p.sample(time));assert.notEqual(x.clipId,'expression');assert.equal(a.effectiveExpressionLevel,3);}
 for(const player of[a,p])player.trigger('talk',6);for(const time of[6,6.3,7]){assert.deepEqual(a.sample(time),p.sample(time));assert.equal(a.effectiveExpressionLevel,3);}for(const player of[a,p])player.trigger('neutral',7.1);a.sample(8);p.sample(8);
 const aim=createAimTransition(null,{atSeconds:9,held:true,to:{x:-1,y:1},durationSeconds:0});for(const player of[a,p])player.applyAim(aim);assert.deepEqual(a.sample(9),p.sample(9));assert.equal(a.sample(9).clipId,'look-control');assert.equal(a.sample(9).overlay?.clipId,'look-camera');assert.equal(a.effectiveExpressionLevel,3);a.setExpression(1);assert.equal(a.effectiveExpressionLevel,3);assert.notEqual(a.sample(10).clipId,'expression');
});

test('profile getter always reports the actual baked style even when desired state is late or mismatched',()=>{
 const f=profileFixture(3),p=createClipPlayer(f.bundle(),{requireConsistentExpression:true});for(const desired of[0,1,2,3] as const){p.setExpression(desired);assert.equal(p.expressionLevel,desired);assert.equal(p.effectiveExpressionLevel,3);assert.equal(p.sample(desired).clipId,'idle');}
});

test('profile rejects every legacy neural addon before decoding instead of preserving a false uniform-style tag',()=>{
 const f=profileFixture(),base=f.bundle();let calls=0;for(const attach of[attachSpeakingBundle,attachLookControlBundle,attachLookCameraBundle,attachExpressionBundle])assert.throws(()=>attach(base,[],bytes=>{calls++;return f.decode(bytes);}),/全動作表情需整套更新/);assert.equal(calls,0);
});
