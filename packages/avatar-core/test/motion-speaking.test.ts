import test from 'node:test';
import assert from 'node:assert/strict';
import {zipSync,strToU8} from 'fflate';
import {attachSpeakingBundle,attachLookControlBundle,importMotionBundle,motionBundleFiles,MotionBundleError,MOTION_BUNDLE_LIMITS} from '../src/motion-bundle.js';
import {createClipPlayer} from '../src/clip-player.js';
import {attachLookCameraBundle} from '../src/motion-bundle.js';
import {lookCameraFixture} from './motion-look-camera-fixtures.js';
import {hasCurrentCameraMotion,hasCurrentSpeaking,hasLookControl,SPEAKING_VERSION,PREVIOUS_SPEAKING_VERSION,LEGACY_SPEAKING_VERSION,hasSpeaking} from '../src/motion-clips.js';
import {speakingAddonFixture} from './motion-speaking-fixtures.js';
import {cropPixels} from './motion-native-fixtures.js';
import {hash} from './motion-bundle-fixtures.js';

test('optional new speech replaces one atlas in five/six-clip banks and preserves every unrelated PNG byte',()=>{
 for(const withLook of [false,true]){const f=speakingAddonFixture(withLook),before=motionBundleFiles(f.base),next=attachSpeakingBundle(f.base,f.files(),f.decode),after=motionBundleFiles(next);
  assert(hasCurrentCameraMotion(f.base)&&!hasCurrentSpeaking(f.base));assert(hasCurrentCameraMotion(next)&&hasCurrentSpeaking(next));assert.equal(hasLookControl(next),withLook);assert.equal(after.length,withLook?9:8);assert.equal(next.manifest.preparation.speaking_version,SPEAKING_VERSION);assert.equal(f.base.manifest.preparation.speaking_version,undefined);
  for(const old of before.filter(file=>!['motion.json','speaking.png'].includes(file.name)))assert.deepEqual(after.find(file=>file.name===old.name)!.bytes,old.bytes);assert.notDeepEqual(next.atlases.speaking!.png,f.base.atlases.speaking!.png);assert.notEqual(next.atlases.speaking!.png,f.files()[1]!.bytes);assert.equal(after.some(file=>file.name==='speaking.json'),false);
  assert.deepEqual(importMotionBundle(after,{decodePng:f.decode}),next);assert.deepEqual(importMotionBundle([{name:'updated.zip',bytes:zipSync(Object.fromEntries(after.map(file=>[file.name,file.bytes])))}],{decodePng:f.decode}),next);assert.deepEqual(attachSpeakingBundle(next,f.files(),f.decode),next);
 }
});
test('source/full-neutral/model/source-revision and recipe mismatches fail before decoding replacement pixels',()=>{
 const mutations=[(a:any)=>a.source.source_id='other',(a:any)=>a.source.source_sha256='f'.repeat(64),(a:any)=>a.source.canonical.width=640,(a:any)=>a.frame.height=360,(a:any)=>a.neutral_frame_sha256='0'.repeat(64),(a:any)=>a.preparation.model_manifest_sha256='c'.repeat(64),(a:any)=>a.preparation.source_revision='d'.repeat(40),(a:any)=>a.preparation.recipe_version='lp-native-camera-v4'];
 for(const mutate of mutations){const f=speakingAddonFixture();mutate(f.addon);let calls=0;assert.throws(()=>attachSpeakingBundle(f.base,f.files(),bytes=>{calls++;return f.decode(bytes);}),MotionBundleError);assert.equal(calls,0);assert.equal(f.base.manifest.preparation.speaking_version,undefined);}
});
test('new revision has exact speaking shape and permits no commands, controls or unrelated preparation metadata',()=>{
 const mutations=[(a:any)=>a.kind='belka-look-control-addon',(a:any)=>delete a.preparation.speaking_version,(a:any)=>a.preparation.speaking_version='v99',(a:any)=>a.preparation.look_control_version='lp-look-control-v1',(a:any)=>a.clip.id='look-control',(a:any)=>a.clip.frame_count=48,(a:any)=>a.clip.fps=8,(a:any)=>{a.clip.columns=4;a.clip.rows=13;},(a:any)=>a.clip.command='run',(a:any)=>a.control={action:'talk'},(a:any)=>a.url='https://example.test/'];
 for(const mutate of mutations){const f=speakingAddonFixture();mutate(f.addon);let calls=0;assert.throws(()=>attachSpeakingBundle(f.base,f.files(),bytes=>{calls++;return f.decode(bytes);}),MotionBundleError);assert.equal(calls,0);}
});
test('addon accepts exactly two flat files, enforces encoded SHA and refuses malformed JSON and oversized input',()=>{
 const f=speakingAddonFixture(),files=f.files();for(const input of [files.slice(0,1),[...files,files[0]!],[files[0]!,files[0]!],[files[0]!,{...files[1]!,name:'../speaking.png'}],[{name:'speech.zip',bytes:zipSync(Object.fromEntries(files.map(v=>[v.name,v.bytes])))}],[{name:'speaking.json',bytes:new Uint8Array([255])},files[1]!]])assert.throws(()=>attachSpeakingBundle(f.base,input,f.decode),MotionBundleError);
 const corrupt=files.map(file=>({...file,bytes:file.bytes.slice()}));corrupt[1]!.bytes[40]=corrupt[1]!.bytes[40]!^1;assert.throws(()=>attachSpeakingBundle(f.base,corrupt,f.decode),/圖集.*雜湊/);
 const tooLarge=[files[0]!,{name:'speaking.png',bytes:new Uint8Array(32*1024*1024+1)}];assert.throws(()=>attachSpeakingBundle(f.base,tooLarge,f.decode),/大小/);
 const totalLimit=[files[0]!,{name:'speaking.png',bytes:new Uint8Array(32*1024*1024)}];assert.throws(()=>attachSpeakingBundle(f.base,totalLimit,f.decode),/32 MB/);
});
test('speech endpoints are exact crops of full neutral and alpha, crop-hash, bounds or static replacement fail',()=>{
 for(const index of [0,48]){const f=speakingAddonFixture();f.edit((p,w,r)=>{const at=(Math.floor(index/7)*r.height*w+index%7*r.width)*4;p[at]=p[at]!^1;});assert.throws(()=>attachSpeakingBundle(f.base,f.files(),f.decode),/首尾或填充格/);}
 const alpha=speakingAddonFixture();alpha.edit((p,w,r)=>{p[(w+r.width+1)*4+3]=254;});assert.throws(()=>attachSpeakingBundle(alpha.base,alpha.files(),alpha.decode),/不透明/);
 const crop=speakingAddonFixture();(crop.addon.clip as any).neutral_frame_sha256='a'.repeat(64);assert.throws(()=>attachSpeakingBundle(crop.base,crop.files(),crop.decode),/中性裁切/);
 const bounds=speakingAddonFixture();(bounds.addon.clip.region as any).x=1279;let calls=0;assert.throws(()=>attachSpeakingBundle(bounds.base,bounds.files(),bytes=>{calls++;return bounds.decode(bytes);}),MotionBundleError);assert.equal(calls,0);
 const still=speakingAddonFixture();still.edit((p,w,r)=>{const neutral=cropPixels(still.decode(still.base.neutral!.png).rgba,1280,r);for(let i=0;i<49;i++)for(let y=0;y<r.height;y++)p.set(neutral.subarray(y*r.width*4,(y+1)*r.width*4),((Math.floor(i/7)*r.height+y)*w+i%7*r.width)*4);});assert.throws(()=>attachSpeakingBundle(still.base,still.files(),still.decode),/完全相同/);
});
test('speech revision never relaxes total decoded and compressed budgets, including an existing ninth atlas',()=>{
 assert.equal(MOTION_BUNDLE_LIMITS.files,12);assert.equal(MOTION_BUNDLE_LIMITS.compressedBytes,32*1024*1024);assert.equal(MOTION_BUNDLE_LIMITS.decodedBytes,96*1024*1024);
 for(const withLook of [false,true]){const f=speakingAddonFixture(withLook);Object.assign(f.base.manifest.source.canonical,{width:4096,height:3000});Object.assign(f.addon.source.canonical,{width:4096,height:3000});Object.assign(f.addon.clip.region!,{x:0,y:0,width:512,height:512});let calls=0;assert.throws(()=>attachSpeakingBundle(f.base,f.files(),bytes=>{calls++;return f.decode(bytes);}),/解碼預算/);assert.equal(calls,0);}
});
test('full imports reject incomplete new revision markers before allocation while unmarked old v5 stays current',()=>{
 const f=speakingAddonFixture(),good=attachSpeakingBundle(f.base,f.files(),f.decode);for(const mutate of [(m:any)=>m.preparation.speaking_version='wrong',(m:any)=>m.clips[4].columns=4,(m:any)=>m.clips[4].frame_count=48,(m:any)=>m.clips[4].fps=8,(m:any)=>m.preparation.recipe_version='lp-native-camera-v4',(m:any)=>delete m.composition]){const files=motionBundleFiles(good),m=structuredClone(good.manifest);mutate(m);files[0]={name:'motion.json',bytes:strToU8(JSON.stringify(m))};let calls=0;assert.throws(()=>importMotionBundle(files,{decodePng:bytes=>{calls++;return f.decode(bytes);}}),MotionBundleError);assert.equal(calls,0);assert.equal(hasCurrentSpeaking({manifest:m}),false);}
 assert.equal(hasCurrentCameraMotion(f.base),true);assert.equal(hasCurrentSpeaking(f.base),false);
});
test('speech and look addons compose in either order without dropping either optional revision or PNG',()=>{
 const f=speakingAddonFixture(),speechFirst=attachSpeakingBundle(f.base,f.files(),f.decode),both=attachLookControlBundle(speechFirst,f.look.addonFiles(),f.decode),lookFirst=attachLookControlBundle(f.base,f.look.addonFiles(),f.decode),reverse=attachSpeakingBundle(lookFirst,f.files(),f.decode);assert.deepEqual(both,reverse);assert(hasCurrentSpeaking(both)&&hasLookControl(both));assert.equal(hash(both.atlases['look-control']!.png),hash(f.look.images['look-control.png']!));
});
test('replacement still revalidates unrelated base PNG bytes and rejects a legacy bank lacking current native anchors',()=>{
 const f=speakingAddonFixture();f.base.atlases.idle.png[40]=f.base.atlases.idle.png[40]!^1;assert.throws(()=>attachSpeakingBundle(f.base,f.files(),f.decode),/雜湊|鎖定|PNG/);
 const old=speakingAddonFixture();(old.base.manifest.preparation as any).recipe_version='lp-native-camera-v4';assert.throws(()=>attachSpeakingBundle(old.base,old.files(),old.decode),/原生 v5/);
});
test('full v2 and v3 speech banks restore and play while only v4 is current',()=>{
 assert.equal(SPEAKING_VERSION,'lp-speaking-phrases-v4');assert.equal(PREVIOUS_SPEAKING_VERSION,'lp-speaking-motion-v3');assert.equal(LEGACY_SPEAKING_VERSION,'lp-speaking-shapes-v2');
 for(const version of [LEGACY_SPEAKING_VERSION,PREVIOUS_SPEAKING_VERSION]){
  const f=speakingAddonFixture(true);
  if(version===PREVIOUS_SPEAKING_VERSION)f.edit((pixels,width,region)=>{
   const neutral=cropPixels(f.decode(f.base.neutral!.png).rgba,1280,region);
   for(const index of [20,21,22,23,24,44,45,46,47])for(let y=0;y<region.height;y++)pixels.set(neutral.subarray(y*region.width*4,(y+1)*region.width*4),((Math.floor(index/7)*region.height+y)*width+index%7*region.width)*4);
   // A v3 phrase may move at frame12: never impose v4 internal anchors on old banks.
   const at=(Math.floor(12/7)*region.height*width+12%7*region.width)*4;pixels[at]=pixels[at]!^1;
  });
  const m=structuredClone(f.base.manifest);(m.preparation as any).speaking_version=version;(m as any).clips=m.clips.map(c=>c.id==='speaking'?f.addon.clip:c);
  const files=motionBundleFiles(f.base).filter(v=>!['motion.json','speaking.png'].includes(v.name));files.push({name:'motion.json',bytes:strToU8(JSON.stringify(m))},f.files()[1]!);
  const old=importMotionBundle(files,{decodePng:f.decode});assert(hasCurrentCameraMotion(old)&&hasSpeaking(old)&&!hasCurrentSpeaking(old)&&hasLookControl(old));
  const player=createClipPlayer(old);assert(player.hasSpeaking);assert(player.trigger('talk',0));assert.equal(player.sample(.5).clipId,'speaking');assert.deepEqual(importMotionBundle(motionBundleFiles(old),{decodePng:f.decode}),old);
  const eyes=lookCameraFixture(),oldWithEyes=attachLookCameraBundle(old,eyes.addonFiles(),f.decode),fresh=speakingAddonFixture(true),upgraded=attachSpeakingBundle(oldWithEyes,fresh.files(),f.decode);assert(hasCurrentSpeaking(upgraded));assert.deepEqual(upgraded.atlases['look-camera']!.png,oldWithEyes.atlases['look-camera']!.png);assert.deepEqual(upgraded.atlases['look-control']!.png,oldWithEyes.atlases['look-control']!.png);
 }
});
test('old v2 and v3 addons are not new v4 while their full banks remain supported',()=>{for(const version of [LEGACY_SPEAKING_VERSION,PREVIOUS_SPEAKING_VERSION]){const f=speakingAddonFixture();(f.addon.preparation as any).speaking_version=version;let calls=0;assert.throws(()=>attachSpeakingBundle(f.base,f.files(),p=>{calls++;return f.decode(p);}),MotionBundleError);assert.equal(calls,0);}});
test('v4 rejects each damaged internal neutral anchor even after encoded SHA is rebound',()=>{
 for(const index of [12,24,36]){const f=speakingAddonFixture();f.edit((pixels,width,region)=>{const at=(Math.floor(index/7)*region.height*width+index%7*region.width)*4;pixels[at]=pixels[at]!^1;});assert.throws(()=>attachSpeakingBundle(f.base,f.files(),f.decode),/閉嘴段落錨點/);}
});
test('v4 requires four nonempty pixel phrases and rejects an exact same-phrase copy',()=>{
 const empty=speakingAddonFixture();empty.edit((pixels,width,region)=>{const neutral=cropPixels(empty.decode(empty.base.neutral!.png).rgba,1280,region);for(let index=13;index<24;index++)for(let y=0;y<region.height;y++)pixels.set(neutral.subarray(y*region.width*4,(y+1)*region.width*4),((Math.floor(index/7)*region.height+y)*width+index%7*region.width)*4);});assert.throws(()=>attachSpeakingBundle(empty.base,empty.files(),empty.decode),/四段短句/);
 const repeated=speakingAddonFixture();repeated.edit((pixels,width,region)=>{const cells=Array.from({length:13},(_,index)=>{const p=new Uint8Array(region.width*region.height*4);for(let y=0;y<region.height;y++)p.set(pixels.subarray(((Math.floor(index/7)*region.height+y)*width+index%7*region.width)*4,((Math.floor(index/7)*region.height+y)*width+(index%7+1)*region.width)*4),y*region.width*4);return p;});for(let phrase=1;phrase<4;phrase++)for(let i=0;i<=12;i++){const index=phrase*12+i;for(let y=0;y<region.height;y++)pixels.set(cells[i]!.subarray(y*region.width*4,(y+1)*region.width*4),((Math.floor(index/7)*region.height+y)*width+index%7*region.width)*4);}});assert.throws(()=>attachSpeakingBundle(repeated.base,repeated.files(),repeated.decode),/相同影格序列/);
});
