import test from 'node:test';
import assert from 'node:assert/strict';
import {zipSync,strToU8} from 'fflate';
import {importMotionBundle,motionBundleFiles,attachLookControlBundle,MotionBundleError,MOTION_BUNDLE_LIMITS} from '../src/motion-bundle.js';
import {hasLookControl,hasCurrentCameraMotion,LOOK_CONTROL_GRID} from '../src/motion-clips.js';
import {BUNDLE_LIMITS} from '../src/prepared-bundle.js';
import {lookControlFixture} from './motion-look-control-fixtures.js';
import {hash} from './motion-bundle-fixtures.js';
import {cropPixels} from './motion-native-fixtures.js';
const imported=(f:ReturnType<typeof lookControlFixture>)=>importMotionBundle(f.baseFiles(),{decodePng:f.decode});

test('optional sixth look-control clip attaches to real decoded base pixels without changing any original PNG',()=>{
 const f=lookControlFixture(),base=imported(f),attached=attachLookControlBundle(base,f.addonFiles(),f.decode);
 assert.equal(hasCurrentCameraMotion(base),true);assert.equal(hasLookControl(base),false);assert.equal(hasCurrentCameraMotion(attached),true);assert.equal(hasLookControl(attached),true);
 assert.deepEqual(attached.manifest.look_control,LOOK_CONTROL_GRID);assert.equal(attached.manifest.clips.length,6);assert.equal(motionBundleFiles(base).length,8);assert.equal(motionBundleFiles(attached).length,9);
 for(const file of motionBundleFiles(base).filter(file=>file.name!=='motion.json'))assert.deepEqual(motionBundleFiles(attached).find(v=>v.name===file.name)!.bytes,file.bytes);
 assert.notEqual(attached.atlases['look-control']!.png,f.images['look-control.png']);assert.equal(attached.stats.distinctFrames['look-control'],15);assert.equal(attached.stats.decodedBytes,base.stats.decodedBytes+4*72*4*48*4);
 const full=f.fullFiles(),fromLoose=importMotionBundle(full,{decodePng:f.decode}),fromZip=importMotionBundle([{name:'look.zip',bytes:zipSync(Object.fromEntries(full.map(x=>[x.name,x.bytes])))}],{decodePng:f.decode});assert.deepEqual(fromLoose,attached);assert.deepEqual(fromZip,attached);assert.deepEqual(importMotionBundle(motionBundleFiles(attached),{decodePng:f.decode}),attached);
 assert.equal(BUNDLE_LIMITS.files,20);assert.equal(MOTION_BUNDLE_LIMITS.files,10);assert.equal(MOTION_BUNDLE_LIMITS.compressedBytes,32*1024*1024);assert.equal(MOTION_BUNDLE_LIMITS.decodedBytes,96*1024*1024);
});
test('look center and final anchor reconstruct the same full neutral scene while lookup cells change only their region',()=>{
 const f=lookControlFixture(),b=attachLookControlBundle(imported(f),f.addonFiles(),f.decode),neutral=f.decode(b.neutral!.png),a=f.decode(b.atlases['look-control']!.png),r=f.addon.clip.region!;
 for(const index of [0,15])assert.equal(hash(cropPixels(a.rgba,a.width,{x:index%4*r.width,y:Math.floor(index/4)*r.height,width:r.width,height:r.height})),f.addon.clip.neutral_frame_sha256);
 const patch=cropPixels(a.rgba,a.width,{x:r.width,y:0,width:r.width,height:r.height}),reconstructed=neutral.rgba.slice();for(let y=0;y<r.height;y++)reconstructed.set(patch.subarray(y*r.width*4,(y+1)*r.width*4),((r.y+y)*1280+r.x)*4);
 let changed=0;for(let y=0;y<720;y++)for(let x=0;x<1280;x++)for(let c=0;c<4;c++){const i=(y*1280+x)*4+c;if(x<r.x||x>=r.x+r.width||y<r.y||y>=r.y+r.height)assert.equal(reconstructed[i],neutral.rgba[i]);else if(reconstructed[i]!==neutral.rgba[i])changed++;}assert.equal(changed,1);
});
test('addon rejects other source identifiers, image hashes, frame and neutral identity before PNG decoding',()=>{
 const cases=[(a:any)=>a.source.source_id='other',(a:any)=>a.source.source_sha256='f'.repeat(64),(a:any)=>a.source.canonical.width=640,(a:any)=>a.frame.height=360,(a:any)=>a.neutral_frame_sha256='0'.repeat(64)];
 for(const mutate of cases){const f=lookControlFixture(),base=imported(f);mutate(f.addon);let decoded=0;assert.throws(()=>attachLookControlBundle(base,f.addonFiles(),bytes=>{decoded++;return f.decode(bytes);}),MotionBundleError);assert.equal(decoded,0);assert.equal(base.manifest.clips.length,5);}
});
test('addon requires same model/source/recipe preparation and exact immutable grid with no extra attributes',()=>{
 const mutations=[(a:any)=>a.preparation.model_manifest_sha256='c'.repeat(64),(a:any)=>a.preparation.source_revision='d'.repeat(40),(a:any)=>a.preparation.recipe_version='lp-native-camera-v4',(a:any)=>a.preparation.look_control_version='unknown',(a:any)=>a.look_control.x[1]=-.4,(a:any)=>a.look_control.frame_indices[1][2]=7,(a:any)=>a.look_control.extra=true,(a:any)=>a.clip.extra=true,(a:any)=>a.extra=true];
 for(const mutate of mutations){const f=lookControlFixture(),base=imported(f);mutate(f.addon);let decoded=0;assert.throws(()=>attachLookControlBundle(base,f.addonFiles(),bytes=>{decoded++;return f.decode(bytes);}),MotionBundleError);assert.equal(decoded,0);}
});
test('full importer rejects incomplete extension flags or invalid clip layout before decoding any image',()=>{
 const mutations=[(m:any)=>delete m.look_control,(m:any)=>delete m.preparation.look_control_version,(m:any)=>m.clips.pop(),(m:any)=>m.clips[5].frame_count=15,(m:any)=>m.clips[5].fps=8,(m:any)=>m.clips[5].columns=8,(m:any)=>m.clips[5].rows=2,(m:any)=>m.clips[5].id='speaking',(m:any)=>delete m.composition,(m:any)=>m.preparation.recipe_version='lp-native-camera-v4'];
 for(const mutate of mutations){const f=lookControlFixture(),files=f.fullFiles(),m=JSON.parse(new TextDecoder().decode(files[0]!.bytes));mutate(m);files[0]={name:'motion.json',bytes:strToU8(JSON.stringify(m))};let decoded=0;assert.throws(()=>importMotionBundle(files,{decodePng:bytes=>{decoded++;return f.decode(bytes);}}),MotionBundleError);assert.equal(decoded,0);assert.equal(hasLookControl({manifest:m}),false);}
});
test('addon requires exactly two immutable flat files, correct PNG file SHA and only one attachment',()=>{
 const f=lookControlFixture(),base=imported(f),files=f.addonFiles();for(const input of [files.slice(0,1),[...files,files[0]!],[files[0]!,{...files[1]!,name:'../look-control.png'}],[{name:'look-control.zip',bytes:zipSync(Object.fromEntries(files.map(v=>[v.name,v.bytes])))}]])assert.throws(()=>attachLookControlBundle(base,input,f.decode),MotionBundleError);
 const corrupt=f.addonFiles();corrupt[1]={name:'look-control.png',bytes:corrupt[1]!.bytes.slice()};corrupt[1]!.bytes[40]=corrupt[1]!.bytes[40]!^1;assert.throws(()=>attachLookControlBundle(base,corrupt,f.decode),/圖集.*雜湊/);
 const attached=attachLookControlBundle(base,f.addonFiles(),f.decode);assert.throws(()=>attachLookControlBundle(attached,f.addonFiles(),f.decode),/只可附加一次/);
});
test('look-control validates crop bounds, both neutral endpoints, opaque pixels and actual movement',()=>{
 for(const index of [0,15]){const f=lookControlFixture(),base=imported(f);f.editAtlas((p,w,r)=>{const i=(Math.floor(index/4)*r.height*w+(index%4)*r.width)*4;p[i]=p[i]!^1;});assert.throws(()=>attachLookControlBundle(base,f.addonFiles(),f.decode),/首尾或填充格/);}
 const alpha=lookControlFixture(),alphaBase=imported(alpha);alpha.editAtlas((p,w,r)=>{p[(w+r.width+1)*4+3]=254;});assert.throws(()=>attachLookControlBundle(alphaBase,alpha.addonFiles(),alpha.decode),/不透明/);
 const crop=lookControlFixture(),cropBase=imported(crop);(crop.addon.clip as any).neutral_frame_sha256='a'.repeat(64);assert.throws(()=>attachLookControlBundle(cropBase,crop.addonFiles(),crop.decode),/中性裁切/);
 const bounds=lookControlFixture(),boundsBase=imported(bounds);(bounds.addon.clip.region as any).x=1279;let decoded=0;assert.throws(()=>attachLookControlBundle(boundsBase,bounds.addonFiles(),bytes=>{decoded++;return bounds.decode(bytes);}),MotionBundleError);assert.equal(decoded,0);
 const still=lookControlFixture(),stillBase=imported(still);still.editAtlas((p,w,r)=>{const neutral=cropPixels(still.decode(still.images['neutral.png']!).rgba,1280,r);for(let i=0;i<16;i++)for(let y=0;y<r.height;y++)p.set(neutral.subarray(y*r.width*4,(y+1)*r.width*4),((Math.floor(i/4)*r.height+y)*w+(i%4)*r.width)*4);});assert.throws(()=>attachLookControlBundle(stillBase,still.addonFiles(),still.decode),/完全相同/);
});
test('ninth atlas still counts against fixed 96MiB decoded budget before allocation and rejects tenth or unknown files',()=>{
 const f=lookControlFixture(),base=imported(f);Object.assign(f.addon.clip,{region:{x:0,y:0,width:1280,height:720}});Object.assign(base.manifest.source.canonical,{width:4096,height:3000});Object.assign(f.addon.source.canonical,{width:4096,height:3000});let decoded=0;assert.throws(()=>attachLookControlBundle(base,f.addonFiles(),bytes=>{decoded++;return f.decode(bytes);}),/解碼預算/);assert.equal(decoded,0);
 const full=f.fullFiles();assert.throws(()=>importMotionBundle([...full,{name:'notes.txt',bytes:new Uint8Array([1])}],{decodePng:f.decode}),/不接受路徑|六至十/);
 const good=lookControlFixture();assert.throws(()=>importMotionBundle([...good.fullFiles(),{name:'photo.png',bytes:new Uint8Array([1])}],{decodePng:good.decode}),MotionBundleError);
});