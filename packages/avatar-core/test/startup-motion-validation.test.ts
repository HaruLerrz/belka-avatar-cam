import test from 'node:test';
import assert from 'node:assert/strict';
import {createStartupBundleHandoff} from '../../../apps/desktop/startup-motion-validation.js';
import {importMotionBundle,motionBundleFiles} from '../src/motion-bundle.js';
import {fixture} from './motion-bundle-fixtures.js';
test('fresh disk bank crosses metadata validation once without a second PNG decode',()=>{
 const f=fixture();let decodes=0;const decode=(bytes:Uint8Array)=>{decodes++;return f.decode(bytes);},handoff=createStartupBundleHandoff(decode);
 const bundle=handoff.read(f.files(),f.source),afterRead=decodes;
 assert.ok(afterRead>0);assert.equal(handoff.take(bundle,f.source),bundle);assert.equal(decodes,afterRead);
 assert.equal(handoff.take(bundle,f.source),undefined);
 importMotionBundle(motionBundleFiles(bundle),{decodePng:decode,expectedSource:f.source});assert.ok(decodes>afterRead);
});
test('IPC clone and forged ready properties cannot consume an owned disk validation',()=>{
 const f=fixture(),handoff=createStartupBundleHandoff(f.decode),bundle=handoff.read(f.files(),f.source),clone=structuredClone(bundle);
 (clone as any).ready=true;(clone as any).verifiedMotionBundle=true;
 assert.equal(handoff.take(clone,f.source),undefined);assert.equal(handoff.take(bundle,f.source),undefined);
 const verified=importMotionBundle(motionBundleFiles(clone),{decodePng:f.decode,expectedSource:f.source});assert.deepEqual(verified.manifest,bundle.manifest);
});
test('mutating a captured bank or its expected source discards reuse and full validation rejects corruption',()=>{
 const f=fixture(),handoff=createStartupBundleHandoff(f.decode),bundle=handoff.read(f.files(),f.source);
 bundle.sourcePng[40]=(bundle.sourcePng[40]??0)^1;
 assert.equal(handoff.take(bundle,f.source),undefined);
 assert.throws(()=>importMotionBundle(motionBundleFiles(bundle),{decodePng:f.decode,expectedSource:f.source}));
 const clean=handoff.read(f.files(),f.source),other={...f.source,source_sha256:'c'.repeat(64)};
 assert.equal(handoff.take(clean,other),undefined);assert.throws(()=>importMotionBundle(motionBundleFiles(clean),{decodePng:f.decode,expectedSource:other}));
});
test('failed read, superseding read and explicit cancellation never leave a reusable stale bank',()=>{
 const f=fixture(),handoff=createStartupBundleHandoff(f.decode),one=handoff.read(f.files(),f.source),two=handoff.read(f.files(),f.source);
 assert.equal(handoff.take(one,f.source),undefined);assert.equal(handoff.take(two,f.source),undefined);
 const three=handoff.read(f.files(),f.source);handoff.clear();assert.equal(handoff.take(three,f.source),undefined);
 const four=handoff.read(f.files(),f.source);assert.throws(()=>handoff.read([],f.source));assert.equal(handoff.take(four,f.source),undefined);
});
