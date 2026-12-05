import test from 'node:test';
import assert from 'node:assert/strict';
import {zipSync} from 'fflate';
import {importMotionBundle,motionBundleFiles,MOTION_BUNDLE_LIMITS,MotionBundleError} from '../src/motion-bundle.js';
import {BUNDLE_LIMITS} from '../src/prepared-bundle.js';
import {fixture,hash} from './motion-bundle-fixtures.js';
import {nativeFixture,cropPixels} from './motion-native-fixtures.js';

test('native seven/eight-file and ZIP imports bind full neutral, actual patch crops and independent copies',()=>{
 for(const speaking of [false,true]){
  const f=nativeFixture({speaking});
  for(const input of [f.files(),[{name:'native.zip',bytes:zipSync(Object.fromEntries(f.files().map(x=>[x.name,x.bytes])))}]]){
   const bundle=importMotionBundle(input,{decodePng:f.decode,expectedSource:f.source});
   assert.deepEqual(bundle.manifest,f.manifest);assert.equal(bundle.neutral!.width,1280);assert.equal(bundle.neutral!.height,720);
   assert.deepEqual(bundle.neutral!.png,f.images['neutral.png']);assert.notEqual(bundle.neutral!.png,f.images['neutral.png']);
   let budget=2*1280*720*4;
   for(const clip of f.manifest.clips){const r=clip.region!,atlas=bundle.atlases[clip.id]!;assert.equal(atlas.width,2*r.width);assert.equal(atlas.height,2*r.height);budget+=atlas.width*atlas.height*4;assert.equal(bundle.stats.distinctFrames[clip.id],2);}
   assert.equal(bundle.stats.decodedBytes,budget);assert.deepEqual(structuredClone(bundle),bundle);
  }
 }
});

test('patch grid cell reconstructs a true 720p frame with all pixels outside its region exactly unchanged',()=>{
 const f=nativeFixture(),bundle=importMotionBundle(f.files(),{decodePng:f.decode});
 const neutral=f.decode(bundle.neutral!.png).rgba;assert.equal(hash(neutral),bundle.manifest.neutral_frame_sha256);
 for(const clip of bundle.manifest.clips){
  const r=clip.region!,decoded=f.decode(bundle.atlases[clip.id]!.png),patch=cropPixels(decoded.rgba,decoded.width,{x:r.width,y:0,width:r.width,height:r.height});
  const reconstructed=neutral.slice();for(let y=0;y<r.height;y++)reconstructed.set(patch.subarray(y*r.width*4,(y+1)*r.width*4),((r.y+y)*1280+r.x)*4);
  const expected=f.neutralPixels.slice();expected[((r.y+3)*1280+r.x+2)*4]=expected[((r.y+3)*1280+r.x+2)*4]!^64;
  assert.deepEqual(reconstructed,expected);assert.equal(hash(cropPixels(neutral,1280,r)),clip.neutral_frame_sha256);
 }
});

test('portable export includes neutral.png, returns owned bytes and strictly roundtrips native and legacy bundles',()=>{
 for(const f of [fixture(),fixture({speaking:true}),nativeFixture({speaking:false}),nativeFixture()]){
  const imported=importMotionBundle(f.files(),{decodePng:f.decode}),files=motionBundleFiles(imported),roundtrip=importMotionBundle(files,{decodePng:f.decode});
  assert.deepEqual(roundtrip,imported);assert.equal(files.length,imported.manifest.clips.length+2+(imported.neutral?1:0));
  const exportedSource=files.find(x=>x.name==='source.png')!.bytes;assert.notEqual(exportedSource,imported.sourcePng);exportedSource[0]=0;assert.equal(imported.sourcePng[0],137);
  if(imported.neutral){const neutral=files.find(x=>x.name==='neutral.png')!.bytes;assert.notEqual(neutral,imported.neutral.png);neutral[0]=0;assert.equal(imported.neutral.png[0],137);}
 }
 assert.equal(BUNDLE_LIMITS.files,20);assert.equal(MOTION_BUNDLE_LIMITS.files,12);assert.equal(MOTION_BUNDLE_LIMITS.decodedBytes,96*1024*1024);
});

test('native region integers and in-bounds constraints reject malicious rectangles before any PNG decoding',()=>{
 const cases=[{x:-1},{y:720},{width:0},{height:721},{x:1279,width:2},{y:719,height:2},{width:1.5},{x:Number.MAX_SAFE_INTEGER}];
 for(const patch of cases){const f=nativeFixture();Object.assign(f.manifest.clips[0]!.region!,patch);let decoded=0;
  assert.throws(()=>importMotionBundle(f.files(),{decodePng:bytes=>{decoded++;return f.decode(bytes);}}),MotionBundleError);assert.equal(decoded,0);
 }
});

test('native composition is all-or-nothing and cannot mix partial extensions or legacy clip metadata',()=>{
 const mutations=[
  (m:any)=>delete m.composition,(m:any)=>delete m.clips[0].region,(m:any)=>delete m.clips[0].neutral_frame_sha256,
  (m:any)=>{m.frame={width:640,height:360};},(m:any)=>m.composition.direction_semantics='image-relative',
  (m:any)=>m.composition.mode='unknown',(m:any)=>m.composition.neutral.file='../neutral.png',
  (m:any)=>m.composition.neutral.extra=true,(m:any)=>m.preparation.recipe_version='legacy-v1',
 ];
 for(const mutate of mutations){const f=nativeFixture();mutate(f.manifest);let decoded=0;
  assert.throws(()=>importMotionBundle(f.files(),{decodePng:bytes=>{decoded++;return f.decode(bytes);}}),MotionBundleError);assert.equal(decoded,0);
 }
 const legacy=fixture();(legacy.manifest.clips[0] as any).region={x:0,y:0,width:320,height:180};
 assert.throws(()=>importMotionBundle(legacy.files(),{decodePng:legacy.decode}),/格式不符/);
 const legacyHash=fixture();(legacyHash.manifest.clips[0] as any).neutral_frame_sha256='a'.repeat(64);
 assert.throws(()=>importMotionBundle(legacyHash.files(),{decodePng:legacyHash.decode}),/格式不符/);
});

test('neutral PNG file hash, full RGBA anchor, crop anchor, dimensions and opaque alpha are checked independently',()=>{
 const wrongPng=nativeFixture();(wrongPng.manifest.composition!.neutral as any).sha256='0'.repeat(64);
 assert.throws(()=>importMotionBundle(wrongPng.files(),{decodePng:wrongPng.decode}),/鎖定資訊|雜湊/);
 const wrongGlobal=nativeFixture();(wrongGlobal.manifest as any).neutral_frame_sha256='1'.repeat(64);
 assert.throws(()=>importMotionBundle(wrongGlobal.files(),{decodePng:wrongGlobal.decode}),/完整中性影格 RGBA/);
 const wrongCrop=nativeFixture();(wrongCrop.manifest.clips[2] as any).neutral_frame_sha256='2'.repeat(64);
 assert.throws(()=>importMotionBundle(wrongCrop.files(),{decodePng:wrongCrop.decode}),/中性裁切/);
 const alpha=nativeFixture(),pixels=alpha.neutralPixels.slice();pixels[3]=254;alpha.replaceNeutral(pixels);
 assert.throws(()=>importMotionBundle(alpha.files(),{decodePng:alpha.decode}),/不透明/);
 const size=nativeFixture();size.replaceNeutral(new Uint8Array(1279*720*4),1279,720);
 assert.throws(()=>importMotionBundle(size.files(),{decodePng:size.decode}),/尺寸/);
});

test('each patch endpoint and every padding cell must equal its actual neutral crop and contain opaque motion',()=>{
 for(const index of [0,2,3]){const f=nativeFixture();f.replaceAtlas('nod',(pixels,r,width)=>{pixels[((Math.floor(index/2)*r.height)*width+(index%2)*r.width)*4]=pixels[((Math.floor(index/2)*r.height)*width+(index%2)*r.width)*4]!^1;});
  assert.throws(()=>importMotionBundle(f.files(),{decodePng:f.decode}),/首尾或填充格/);
 }
 const alpha=nativeFixture();alpha.replaceAtlas('speaking',(pixels,r,width)=>{pixels[(3*width+r.width+2)*4+3]=0;});
 assert.throws(()=>importMotionBundle(alpha.files(),{decodePng:alpha.decode}),/不透明/);
 const still=nativeFixture();still.replaceAtlas('look-left',(pixels,r,width)=>{const a=cropPixels(still.neutralPixels,1280,r);for(let index=0;index<4;index++)for(let y=0;y<r.height;y++)pixels.set(a.subarray(y*r.width*4,(y+1)*r.width*4),((Math.floor(index/2)*r.height+y)*width+(index%2)*r.width)*4);});
 assert.throws(()=>importMotionBundle(still.files(),{decodePng:still.decode}),/完全相同/);
});

test('decoded budget includes full neutral, source and every padded patch cell before allocation',()=>{
 const f=nativeFixture();
 for(const clip of f.manifest.clips)Object.assign(clip,{region:{x:0,y:0,width:640,height:370},frame_count:17,fps:8,columns:4,rows:5});
 const atlasBytes=5*(4*640)*(5*370)*4,withoutNeutral=atlasBytes+1280*720*4;
 assert.ok(withoutNeutral<MOTION_BUNDLE_LIMITS.decodedBytes);assert.ok(withoutNeutral+1280*720*4>MOTION_BUNDLE_LIMITS.decodedBytes);
 let decoded=0;assert.throws(()=>importMotionBundle(f.files(),{decodePng:bytes=>{decoded++;return f.decode(bytes);}}),/解碼預算/);assert.equal(decoded,0);
});

test('new eight-file cap, source binding, missing neutral and undeclared files stay strict without changing other workflows',()=>{
 const f=nativeFixture();assert.throws(()=>importMotionBundle(f.files().filter(x=>x.name!=='neutral.png'),{decodePng:f.decode}),/不完整/);
 assert.throws(()=>importMotionBundle(f.files(),{decodePng:f.decode,expectedSource:{...f.source,source_sha256:'f'.repeat(64)}}),/其他照片/);
 const extra=[...f.files(),{name:'notes.txt',bytes:new Uint8Array([1])}];assert.throws(()=>importMotionBundle(extra,{decodePng:f.decode}),/不接受路徑|六至十/);
 assert.throws(()=>importMotionBundle([{name:'nine.zip',bytes:zipSync(Object.fromEntries(extra.map(x=>[x.name,x.bytes])))}],{decodePng:f.decode}),/不接受路徑|九個/);
 const old=fixture();assert.throws(()=>importMotionBundle([...old.files(),{name:'neutral.png',bytes:f.images['neutral.png']!}],{decodePng:old.decode}),/manifest/);
 const bundle=importMotionBundle(f.files(),{decodePng:f.decode});assert.throws(()=>motionBundleFiles({...bundle,neutral:undefined} as any),/不一致/);
});
