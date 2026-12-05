import test from 'node:test';
import assert from 'node:assert/strict';
import {zipSync,strToU8} from 'fflate';
import {importMotionBundle,motionBundleFiles,MotionBundleError,MOTION_BUNDLE_LIMITS} from '../src/motion-bundle.js';
import {hasForegroundPatches,hasReliableBodyLean,hasBodyLean,hasCurrentCameraMotion,hasCameraGaze,hasCurrentSpeaking,BODY_LAYERS_VERSION,BODY_LAYERS_ADDITIONAL_DECODED_BYTES} from '../src/motion-clips.js';
import {foregroundFixture} from './motion-foreground-fixtures.js';
import {hash} from './motion-bundle-fixtures.js';

test('trueFG v2 retains all seven actions, decodes neutralonce and adds onlyonefull room plate with11file roundtrip',()=>{
 const f=foregroundFixture(),counts=new Map<string,number>(),b=importMotionBundle(f.files(),{decodePng:p=>{const h=hash(p);counts.set(h,(counts.get(h)??0)+1);return f.decode(p);}});
 assert(hasForegroundPatches(b)&&hasReliableBodyLean(b)&&hasBodyLean(b)&&hasCurrentCameraMotion(b)&&hasCameraGaze(b)&&hasCurrentSpeaking(b));
 assert.equal(b.bodyLean?.version,BODY_LAYERS_VERSION);assert(b.bodyLean?.version===BODY_LAYERS_VERSION);assert.strictEqual(b.bodyLean.foreground,b.neutral);assert.strictEqual(b.bodyLean.foreground.png,b.neutral!.png);assert.equal(counts.get(f.manifest.composition!.neutral.sha256),1);
 const atlasBytes=f.manifest.clips.reduce((n,c)=>n+c.columns*c.region!.width*c.rows*c.region!.height*4,0);assert.equal(b.stats.decodedBytes,1280*720*4*2+BODY_LAYERS_ADDITIONAL_DECODED_BYTES+atlasBytes);assert.equal(BODY_LAYERS_ADDITIONAL_DECODED_BYTES,3686400);
 const files=motionBundleFiles(b);assert.equal(files.length,11);assert.equal(files.filter(f=>f.name==='neutral.png').length,1);assert(!files.some(f=>f.name==='body-mask.png'));assert.deepEqual(importMotionBundle(files,{decodePng:f.decode}),b);assert.deepEqual(importMotionBundle([{name:'received.zip',bytes:zipSync(Object.fromEntries(files.map(f=>[f.name,f.bytes])))}],{decodePng:f.decode}),b);
 assert.equal(MOTION_BUNDLE_LIMITS.files,12);assert.equal(MOTION_BUNDLE_LIMITS.decodedBytes,96*1024*1024);assert.equal(MOTION_BUNDLE_LIMITS.compressedBytes,32*1024*1024);
});

test('FGv2 rejects mixedlegacy mode/body versions, missingplate and forgedforeground alias before decoding',()=>{
 for(const edit of[(m:any)=>m.composition.mode='native-patches-v1',(m:any)=>delete m.body_lean,(m:any)=>m.body_lean.version='body-lean-v1',(m:any)=>m.body_lean.foreground.sha256='0'.repeat(64),(m:any)=>m.body_lean.foreground.file='body-mask.png',(m:any)=>m.body_lean.foreground.width=640,(m:any)=>m.body_lean.extra=true,(m:any)=>m.source.canonical.height=721]){
  const f=foregroundFixture();edit(f.manifest);let count=0;assert.throws(()=>importMotionBundle(f.files(),{decodePng:p=>{count++;return f.decode(p);}}),MotionBundleError);assert.equal(count,0);
 }
 const f=foregroundFixture();delete f.images['body-background.png'];let count=0;assert.throws(()=>importMotionBundle(f.files(),{decodePng:p=>{count++;return f.decode(p);}}),/不完整/);assert.equal(count,0);
});

test('trueforeground rejects allopaque/alltransparent, hiddenRGB and transparent source orroom',()=>{
 for(const kind of['opaque','empty','hidden-rgb','source-alpha','room-alpha']){
  const f=foregroundFixture();
  if(kind==='source-alpha'){const p=f.source.slice();p[3]=0;f.replace('source.png',p);}
  else if(kind==='room-alpha'){const p=f.background.slice();p[3]=254;f.replace('body-background.png',p);}
  else {const p=f.foreground.slice();if(kind==='opaque')for(let i=3;i<p.length;i+=4)p[i]=255;else if(kind==='empty')p.fill(0);else p[0]=7;f.replace('neutral.png',p);}
  assert.throws(()=>importMotionBundle(f.files(),{decodePng:f.decode}),/前景|不透明/);
 }
});

test('source/room exactoutsideA and softedgepixelbinding preserve allowedopaque LPtexture difference',()=>{
 const f=foregroundFixture();assert.doesNotThrow(()=>importMotionBundle(f.files(),{decodePng:f.decode}));
 for(const xy of[[0,0],[143,100]]){const bad=foregroundFixture(),p=bad.source.slice(),i=(xy[1]!*1280+xy[0]!)*4;p[i]=p[i]!+3;bad.replace('source.png',p);assert.throws(()=>importMotionBundle(bad.files(),{decodePng:bad.decode}),/同一來源|外緣/);}
 const bad=foregroundFixture(),p=bad.background.slice();p[0]=p[0]!+1;bad.replace('body-background.png',p);assert.throws(()=>importMotionBundle(bad.files(),{decodePng:bad.decode}),/同一來源/);
});

test('everyRGBA atlas cell has fixedtruealpha and unchanged soft-hair RGB; anchor corruption stays rejected',()=>{
 for(const kind of['alpha','soft-rgb','anchor']){
  const f=foregroundFixture(),c=f.manifest.clips.find(c=>c.id==='idle')!;
  f.editAtlas('idle',p=>{const i=(kind==='anchor'?0:c.region!.width)*4;if(kind==='alpha')p[i+3]=255;else p[i]=1;});
  assert.throws(()=>importMotionBundle(f.files(),{decodePng:f.decode}),/alpha|半透明|錨點/);
 }
});

test('FGv2 budgets before decode and serialization requires the exactforegroundalias instead of anotherfulltexture',()=>{
 const f=foregroundFixture();for(const id of['nod','look-left'])Object.assign(f.manifest.clips.find(c=>c.id===id)!.region!,{x:10,y:10,width:600,height:600});Object.assign(f.manifest.clips.find(c=>c.id==='speaking')!.region!,{x:10,y:10,width:450,height:450});let count=0;assert.throws(()=>importMotionBundle(f.files(),{decodePng:p=>{count++;return f.decode(p);}}),/解碼預算/);assert.equal(count,0);
 const good=foregroundFixture(),b=importMotionBundle(good.files(),{decodePng:good.decode});const body=b.bodyLean;assert(body?.version===BODY_LAYERS_VERSION);assert.throws(()=>motionBundleFiles({...b,bodyLean:{...body,foreground:{...b.neutral!}}}),/alias/);
 const files=motionBundleFiles(b),m=JSON.parse(new TextDecoder().decode(files[0]!.bytes));m.body_lean.background.sha256='0'.repeat(64);files[0]={name:'motion.json',bytes:strToU8(JSON.stringify(m))};assert.throws(()=>importMotionBundle(files,{decodePng:good.decode}),MotionBundleError);
});