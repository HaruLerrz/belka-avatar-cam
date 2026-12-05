import test from 'node:test';
import assert from 'node:assert/strict';
import {strToU8,zipSync} from 'fflate';
import {attachLookCameraBundle,attachSpeakingBundle,importMotionBundle,motionBundleFiles,MotionBundleError,MOTION_BUNDLE_LIMITS} from '../src/motion-bundle.js';
import {hasCameraGaze,hasLookControl,hasCurrentSpeaking,hasCurrentCameraMotion,LOOK_CAMERA_VERSION,CAMERA_GAZE_LIMITS} from '../src/motion-clips.js';
import {lookCameraFixture} from './motion-look-camera-fixtures.js';
import {speakingAddonFixture} from './motion-speaking-fixtures.js';
import {cropPixels} from './motion-native-fixtures.js';
import {hash} from './motion-bundle-fixtures.js';
const base=(f:ReturnType<typeof lookCameraFixture>)=>importMotionBundle(f.baseFiles(),{decodePng:f.decode});

test('optional seventh camera-eye clip attaches to exact head atlas, retains all old PNGs and roundtrips ten files',()=>{
 const f=lookCameraFixture(),old=base(f),b=attachLookCameraBundle(old,f.addonFiles(),f.decode);assert(hasCurrentCameraMotion(old));assert(hasLookControl(old));assert(!hasCameraGaze(old));assert(hasCameraGaze(b));assert(hasCurrentCameraMotion(b));assert(hasLookControl(b));
 assert.equal(b.manifest.preparation.look_gaze_version,LOOK_CAMERA_VERSION);assert.deepEqual(b.manifest.look_camera,{base_look_sha256:f.head.addon.clip.sha256});assert.equal(b.manifest.clips.length,7);assert.equal(motionBundleFiles(b).length,10);
 for(const file of motionBundleFiles(old).filter(f=>f.name!=='motion.json'))assert.deepEqual(motionBundleFiles(b).find(x=>x.name===file.name)!.bytes,file.bytes);
 assert.equal(b.stats.decodedBytes,old.stats.decodedBytes+32*12*16*4);assert.equal(b.stats.distinctFrames['look-camera'],15);
 assert.deepEqual(importMotionBundle(motionBundleFiles(b),{decodePng:f.decode}),b);assert.deepEqual(importMotionBundle([{name:'camera.zip',bytes:zipSync(Object.fromEntries(f.fullFiles().map(x=>[x.name,x.bytes])))}],{decodePng:f.decode}),b);
 assert.equal(MOTION_BUNDLE_LIMITS.files,12);assert.equal(MOTION_BUNDLE_LIMITS.compressedBytes,32*1024*1024);assert.equal(MOTION_BUNDLE_LIMITS.decodedBytes,96*1024*1024);
});

test('head and eye patch native composition changes only eye rectangle, with exact neutral endpoints',()=>{
 const f=lookCameraFixture(),b=attachLookCameraBundle(base(f),f.addonFiles(),f.decode),neutral=f.decode(b.neutral!.png),eyes=f.decode(b.atlases['look-camera']!.png),head=f.decode(b.atlases['look-control']!.png),r=f.region,h=f.head.addon.clip.region!;
 for(const index of[0,15])assert.equal(hash(cropPixels(eyes.rgba,eyes.width,{x:index%4*r.width,y:Math.floor(index/4)*r.height,width:r.width,height:r.height})),hash(f.anchor));
 const index=9,headOnly=neutral.rgba.slice(),combined=neutral.rgba.slice();for(let y=0;y<h.height;y++){const row=head.rgba.subarray(((Math.floor(index/4)*h.height+y)*head.width+index%4*h.width)*4,((Math.floor(index/4)*h.height+y)*head.width+index%4*h.width+h.width)*4);headOnly.set(row,((h.y+y)*1280+h.x)*4);combined.set(row,((h.y+y)*1280+h.x)*4);}
 for(let y=0;y<r.height;y++){const row=eyes.rgba.subarray(((Math.floor(index/4)*r.height+y)*eyes.width+index%4*r.width)*4,((Math.floor(index/4)*r.height+y)*eyes.width+index%4*r.width+r.width)*4);combined.set(row,((r.y+y)*1280+r.x)*4);}
 let changed=0;for(let y=0;y<720;y++)for(let x=0;x<1280;x++)for(let c=0;c<4;c++){const i=(y*1280+x)*4+c;if(x<r.x||x>=r.x+r.width||y<r.y||y>=r.y+r.height)assert.equal(combined[i],headOnly[i]);else if(combined[i]!==headOnly[i])changed++;}assert.ok(changed>0);
});

test('source, neutral, original head PNG and preparation binding fail before any PNG decoding',()=>{
 const changes=[(a:any)=>a.source.source_id='other',(a:any)=>a.source.source_sha256='f'.repeat(64),(a:any)=>a.source.canonical.width=640,(a:any)=>a.neutral_frame_sha256='0'.repeat(64),(a:any)=>a.base_look_sha256='0'.repeat(64),(a:any)=>a.preparation.model_manifest_sha256='f'.repeat(64),(a:any)=>a.preparation.source_revision='f'.repeat(40),(a:any)=>a.preparation.recipe_version='other'];
 for(const edit of changes){const f=lookCameraFixture(),old=base(f);edit(f.addon);let decodes=0;assert.throws(()=>attachLookCameraBundle(old,f.addonFiles(),p=>{decodes++;return f.decode(p);}),MotionBundleError);assert.equal(decodes,0);assert.equal(old.manifest.clips.length,6);}
 const f=lookCameraFixture(),old=base(f);old.atlases['look-control']!.png[45]=old.atlases['look-control']!.png[45]!^1;let decodes=0;assert.throws(()=>attachLookCameraBundle(old,f.addonFiles(),p=>{decodes++;return f.decode(p);}),/頭部方向圖集/);assert.equal(decodes,0);
});

test('partial extension, mismatched head SHA, extra keys, version and fixed layout are all rejected',()=>{
 const changes=[(m:any)=>delete m.look_camera,(m:any)=>delete m.preparation.look_gaze_version,(m:any)=>delete m.look_control,(m:any)=>delete m.preparation.look_control_version,(m:any)=>m.look_camera.base_look_sha256='0'.repeat(64),(m:any)=>m.look_camera.extra=true,(m:any)=>m.preparation.look_gaze_version='unknown',(m:any)=>m.clips[6].frame_count=15,(m:any)=>m.clips[6].fps=8,(m:any)=>m.clips[6].columns=8,(m:any)=>m.clips[6].rows=2,(m:any)=>m.clips.splice(5,1)];
 for(const edit of changes){const f=lookCameraFixture(),m=f.fullManifest();edit(m);const files=f.fullFiles();files[0]={name:'motion.json',bytes:strToU8(JSON.stringify(m))};let decodes=0;assert.throws(()=>importMotionBundle(files,{decodePng:p=>{decodes++;return f.decode(p);}}),MotionBundleError);assert.equal(decodes,0);assert.equal(hasCameraGaze({manifest:m}),false);}
 for(const edit of [(a:any)=>a.extra=true,(a:any)=>a.look_control={},(a:any)=>a.preparation.look_control_version='lp-look-control-v1',(a:any)=>a.clip.extra=true]){const f=lookCameraFixture(),old=base(f);edit(f.addon);assert.throws(()=>attachLookCameraBundle(old,f.addonFiles(),f.decode),MotionBundleError);}
});

test('eye region is inside the exact head region and bounded below four MiB without relaxing full budget',()=>{
 const changes=[(r:any)=>r.x=159,(r:any)=>r.y=99,(r:any)=>r.width=73,(r:any)=>r.height=25,(r:any)=>{r.width=72;r.height=24;},(r:any)=>r.x=.5,(r:any)=>r.width=385,(r:any)=>r.height=161];
 for(const edit of changes){const f=lookCameraFixture(),old=base(f);edit(f.addon.clip.region);let decodes=0;assert.throws(()=>attachLookCameraBundle(old,f.addonFiles(),p=>{decodes++;return f.decode(p);}),MotionBundleError);assert.equal(decodes,0);}
 const f=lookCameraFixture(),files=f.fullFiles(),m=f.fullManifest();Object.assign(m.source.canonical,{width:8192,height:4096});files[0]={name:'motion.json',bytes:strToU8(JSON.stringify(m))};let decodes=0;assert.throws(()=>importMotionBundle(files,{decodePng:p=>{decodes++;return f.decode(p);}}),/解碼預算/);assert.equal(decodes,0);assert.equal(CAMERA_GAZE_LIMITS.decodedBytes,4*1024*1024);
});

test('opaque real eye changes and exact anchor endpoints are required after verified PNG SHA',()=>{
 for(const index of[0,15]){const f=lookCameraFixture(),old=base(f);f.editAtlas((p,w,r)=>{const i=(Math.floor(index/4)*r.height*w+index%4*r.width)*4;p[i]=p[i]!^1;});assert.throws(()=>attachLookCameraBundle(old,f.addonFiles(),f.decode),/首尾或填充格/);}
 const f=lookCameraFixture(),old=base(f);f.editAtlas((p,w,r)=>{p[(r.width+1)*4+3]=254;});assert.throws(()=>attachLookCameraBundle(old,f.addonFiles(),f.decode),/不透明/);
 const still=lookCameraFixture(),stillBase=base(still);still.editAtlas((p,w,r)=>{for(let i=0;i<16;i++)for(let y=0;y<r.height;y++)p.set(still.anchor.subarray(y*r.width*4,(y+1)*r.width*4),((Math.floor(i/4)*r.height+y)*w+i%4*r.width)*4);});assert.throws(()=>attachLookCameraBundle(stillBase,still.addonFiles(),still.decode),/完全相同/);
});

test('only the exact two flat addon files are accepted, then repeated attach and unknown tenth files refuse',()=>{
 const f=lookCameraFixture(),old=base(f),input=f.addonFiles();for(const files of [input.slice(0,1),[...input,input[0]!],[input[0]!,{...input[1]!,name:'../look-camera.png'}]])assert.throws(()=>attachLookCameraBundle(old,files,f.decode),MotionBundleError);
 const corrupt=f.addonFiles();corrupt[1]={...corrupt[1]!,bytes:corrupt[1]!.bytes.slice()};corrupt[1]!.bytes[40]=corrupt[1]!.bytes[40]!^1;assert.throws(()=>attachLookCameraBundle(old,corrupt,f.decode),/雜湊/);
 const attached=attachLookCameraBundle(old,f.addonFiles(),f.decode);assert.throws(()=>attachLookCameraBundle(attached,f.addonFiles(),f.decode),/一次/);
 assert.throws(()=>importMotionBundle([...f.fullFiles(),{name:'private.png',bytes:new Uint8Array([1])}],{decodePng:f.decode}),MotionBundleError);assert.throws(()=>importMotionBundle([{name:'oversized.zip',bytes:new Uint8Array(32*1024*1024+1)}],{decodePng:f.decode}),MotionBundleError);
});

test('mouth and camera-eye addons compose in either order while retaining exact head and eye bindings',()=>{
 const f=lookCameraFixture(),old=base(f),speech=speakingAddonFixture(true),eyesFirst=attachLookCameraBundle(old,f.addonFiles(),f.decode),both=attachSpeakingBundle(eyesFirst,speech.files(),f.decode),mouthFirst=attachSpeakingBundle(old,speech.files(),f.decode),reverse=attachLookCameraBundle(mouthFirst,f.addonFiles(),f.decode);
 assert.deepEqual(both,reverse);assert(hasCurrentSpeaking(both)&&hasCameraGaze(both));assert.deepEqual(both.atlases['look-control']!.png,old.atlases['look-control']!.png);assert.deepEqual(both.atlases['look-camera']!.png,eyesFirst.atlases['look-camera']!.png);
});
