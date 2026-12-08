import test from 'node:test';
import assert from 'node:assert/strict';
import {strToU8,zipSync} from 'fflate';
import {importMotionBundle,attachBodyLeanBundle,attachLookCameraBundle,attachSpeakingBundle,motionBundleFiles,MotionBundleError,MOTION_BUNDLE_LIMITS,type BodyLeanAddonManifest,type MotionBundle} from '../src/motion-bundle.js';
import {hasBodyLean,hasReliableBodyLean,hasCameraGaze,hasCurrentSpeaking,hasCurrentCameraMotion,BODY_LEAN_VERSION,BODY_LEAN_DECODED_BYTES} from '../src/motion-clips.js';
import {lookCameraFixture} from './motion-look-camera-fixtures.js';
import {speakingAddonFixture} from './motion-speaking-fixtures.js';
import {png,hash} from './motion-bundle-fixtures.js';
function fixture(){
 const camera=lookCameraFixture(),base=importMotionBundle(camera.baseFiles(),{decodePng:camera.decode}),background=new Uint8Array(320*180*4),mask=new Uint8Array(background.length);
 for(let y=0;y<180;y++)for(let x=0;x<320;x++){const i=(y*320+x)*4,a=x>=80&&x<240&&y>=30&&y<170?(x===80?128:200):0;background.set([80+x%32,100+y%40,120,255],i);mask.set([a,a,a,255],i);}
 let bgPng=png(320,180,background),maskPng=png(320,180,mask);const addon:BodyLeanAddonManifest={schema_version:'1.0.0',kind:'belka-body-lean-addon',source:structuredClone(base.manifest.source),frame:{width:1280,height:720},neutral_frame_sha256:base.manifest.neutral_frame_sha256,body_lean:{version:BODY_LEAN_VERSION,neutral_frame_sha256:base.manifest.neutral_frame_sha256,background:{file:'body-background.png',sha256:hash(bgPng),width:320,height:180},mask:{file:'body-mask.png',sha256:hash(maskPng),width:320,height:180}}};
 const files=()=>[{name:'body-lean.json',bytes:strToU8(JSON.stringify(addon))},{name:'body-background.png',bytes:bgPng},{name:'body-mask.png',bytes:maskPng}];
 const editMask=(change:(rgba:Uint8Array)=>void)=>{const decoded=camera.decode(maskPng);change(decoded.rgba);maskPng=png(320,180,decoded.rgba);(addon.body_lean.mask as {sha256:string}).sha256=hash(maskPng);};
 return {camera,base,addon,files,editMask,decode:camera.decode};
}

test('body assets attach to five/six/seven clips with exact +460800 decoded bytes and full 10/11/12-file roundtrip',()=>{
 const f=fixture(),five=importMotionBundle(f.camera.head.baseFiles(),{decodePng:f.decode}),seven=attachLookCameraBundle(f.base,f.camera.addonFiles(),f.decode);
 for(const [old,expectedFiles]of[[five,10],[f.base,11],[seven,12]]as const){const b=attachBodyLeanBundle(old,f.files(),f.decode);assert(hasBodyLean(b)&&hasCurrentCameraMotion(b));assert(!hasReliableBodyLean(b));assert.equal(b.stats.decodedBytes,old.stats.decodedBytes+BODY_LEAN_DECODED_BYTES);assert.equal(BODY_LEAN_DECODED_BYTES,460800);assert.equal(motionBundleFiles(b).length,expectedFiles);assert(b.bodyLean?.version===BODY_LEAN_VERSION);assert.deepEqual(b.bodyLean.mask&&{width:b.bodyLean.mask.width,height:b.bodyLean.mask.height},{width:320,height:180});
  for(const file of motionBundleFiles(old).filter(f=>f.name!=='motion.json'))assert.deepEqual(motionBundleFiles(b).find(x=>x.name===file.name)!.bytes,file.bytes);
  assert.deepEqual(importMotionBundle(motionBundleFiles(b),{decodePng:f.decode}),b);
 }
 const complete=attachBodyLeanBundle(seven,f.files(),f.decode),files=motionBundleFiles(complete);assert.deepEqual(importMotionBundle([{name:'body.zip',bytes:zipSync(Object.fromEntries(files.map(f=>[f.name,f.bytes])))}],{decodePng:f.decode}),complete);assert.equal(MOTION_BUNDLE_LIMITS.files,12);assert.equal(MOTION_BUNDLE_LIMITS.decodedBytes,96*1024*1024);assert.equal(MOTION_BUNDLE_LIMITS.compressedBytes,32*1024*1024);
});

test('body source, frame, full-neutral binding and fixed metadata reject before decoding',()=>{
 const edits=[(a:any)=>a.source.source_id='other',(a:any)=>a.source.source_sha256='0'.repeat(64),(a:any)=>a.source.canonical.width=512,(a:any)=>a.frame.height=360,(a:any)=>a.neutral_frame_sha256='0'.repeat(64),(a:any)=>a.body_lean.neutral_frame_sha256='0'.repeat(64),(a:any)=>a.body_lean.version='unknown',(a:any)=>a.body_lean.mask.width=321,(a:any)=>a.body_lean.mask.file='../body-mask.png',(a:any)=>a.body_lean.extra=true,(a:any)=>a.extra=true];
 for(const edit of edits){const f=fixture();edit(f.addon);let count=0;assert.throws(()=>attachBodyLeanBundle(f.base,f.files(),p=>{count++;return f.decode(p);}),MotionBundleError);assert.equal(count,0);assert(!hasBodyLean(f.base));}
 const f=fixture(),files=motionBundleFiles(attachBodyLeanBundle(f.base,f.files(),f.decode)),m=JSON.parse(new TextDecoder().decode(files[0]!.bytes));delete m.body_lean.mask;files[0]={name:'motion.json',bytes:strToU8(JSON.stringify(m))};assert.throws(()=>importMotionBundle(files,{decodePng:f.decode}),MotionBundleError);
});

test('soft grayscale masks need bounded foreground/background but never require binary values or255',()=>{
 const good=fixture(),b=attachBodyLeanBundle(good.base,good.files(),good.decode),mask=good.decode((b.bodyLean?.version===BODY_LEAN_VERSION?b.bodyLean.mask.png:assert.fail('Expectedlegacybody'))).rgba;let max=0;for(let i=0;i<mask.length;i+=4)max=Math.max(max,mask[i]!);assert.equal(max,200);
 for(const change of[(p:Uint8Array)=>{for(let i=0;i<p.length;i+=4)p.set([0,0,0,255],i);},(p:Uint8Array)=>p.fill(255),(p:Uint8Array)=>{for(let i=0;i<p.length;i+=4)p.set([127,127,127,255],i);},(p:Uint8Array)=>{for(let i=0;i<p.length;i+=4)if(p[i]===0)p.set([64,64,64,255],i);},(p:Uint8Array)=>{p[1]=1;},(p:Uint8Array)=>{p[3]=254;}]){const f=fixture();f.editMask(change);assert.throws(()=>attachBodyLeanBundle(f.base,f.files(),f.decode),/遮罩|不透明/);}
});

test('fixed file names, actual PNG hash and dimensions remain strict and new textures never bypass total budget',()=>{
 const f=fixture(),files=f.files();for(const input of[files.slice(0,2),[...files,files[0]!],[files[0]!,files[1]!,{...files[2]!,name:'private.png'}]])assert.throws(()=>attachBodyLeanBundle(f.base,input,f.decode),MotionBundleError);
 const corrupt=f.files().map(x=>({...x,bytes:x.bytes.slice()}));corrupt[2]!.bytes[40]=corrupt[2]!.bytes[40]!^1;assert.throws(()=>attachBodyLeanBundle(f.base,corrupt,f.decode),MotionBundleError);
 const b=attachBodyLeanBundle(f.base,f.files(),f.decode),full=motionBundleFiles(b),m=structuredClone(b.manifest);Object.assign(m.source.canonical,{width:8192,height:4096});full[0]={name:'motion.json',bytes:strToU8(JSON.stringify(m))};let count=0;assert.throws(()=>importMotionBundle(full,{decodePng:p=>{count++;return f.decode(p);}}),/解碼預算/);assert.equal(count,0);
 const incomplete={...b,bodyLean:undefined}as unknown as MotionBundle;assert.throws(()=>motionBundleFiles(incomplete),/身體微動素材/);const wrongDim=f.files();wrongDim[1]={name:'body-background.png',bytes:png(321,180,new Uint8Array(321*180*4).fill(255))};assert.throws(()=>attachBodyLeanBundle(f.base,wrongDim,f.decode),MotionBundleError);
});

test('body/eye/mouth addons compose without dropping another optional texture or motion PNG',()=>{
 const f=fixture(),bodyFirst=attachBodyLeanBundle(f.base,f.files(),f.decode),eyeThen=attachLookCameraBundle(bodyFirst,f.camera.addonFiles(),f.decode),eyesFirst=attachLookCameraBundle(f.base,f.camera.addonFiles(),f.decode),reverse=attachBodyLeanBundle(eyesFirst,f.files(),f.decode);assert.deepEqual(eyeThen,reverse);assert(hasBodyLean(reverse)&&hasCameraGaze(reverse));
 const speech=speakingAddonFixture(true),mouthThen=attachSpeakingBundle(reverse,speech.files(),f.decode),mouthFirst=attachSpeakingBundle(eyesFirst,speech.files(),f.decode),all=attachBodyLeanBundle(mouthFirst,f.files(),f.decode);assert.deepEqual(mouthThen,all);assert(hasCurrentSpeaking(all)&&hasCameraGaze(all)&&hasBodyLean(all));assert.deepEqual(all.bodyLean,reverse.bodyLean);
 const bad=fixture();bad.base.atlases.idle.png[40]=bad.base.atlases.idle.png[40]!^1;assert.throws(()=>attachBodyLeanBundle(bad.base,bad.files(),bad.decode),MotionBundleError);
});
