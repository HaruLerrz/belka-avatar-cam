import test from 'node:test';
import assert from 'node:assert/strict';
import {zipSync,strToU8} from 'fflate';
import {importMotionBundle,MotionBundleError,hasSpeaking} from '../src/motion-bundle.js';
import {fixture,hash,opaque} from './motion-bundle-fixtures.js';
import {previewWarnings} from '../../../apps/desktop/preview-warnings.js';

test('older avatar hints render once without changing the saved warnings or unrelated errors', () => {
  const saved = Object.freeze([
    '已核對來源、圖集雜湊、實際尺寸與共用中性首尾。請檢查完整動態品質。',
    '播放使用預生成影格，不需 Python 或 CUDA。GUI、目標平台或會議軟體相關說明。',
    '無法讀取備份，請重試。',
    '播放使用預生成影格，請檢查檔案。',
  ]);
  const shown = previewWarnings(saved);
  assert.equal(shown.length, 3);
  assert.match(shown[0]!, /眨眼、嘴型和人物邊緣/);
  assert.deepEqual(shown.slice(1), saved.slice(2));
  assert.deepEqual(previewWarnings(shown), shown);
  assert.equal(saved.length, 4);
});

test('six-file and ZIP imports verify canonical bytes, opaque frame hashes, padding and return plain copies',()=>{
 const f=fixture();
 for(const input of [f.files(),[{name:'bank.zip',bytes:zipSync(Object.fromEntries(f.files().map(x=>[x.name,x.bytes])))}]]){
  const bundle=importMotionBundle(input,{decodePng:f.decode,expectedSource:f.source});
  assert.deepEqual(bundle.sourcePng,f.sourcePng);assert.notEqual(bundle.sourcePng,f.sourcePng);
  assert.deepEqual(bundle.manifest,f.manifest);assert.notEqual(bundle.manifest,f.manifest);
  for(const id of ['idle','nod','look-left','look-right'] as const){assert.equal(bundle.stats.distinctFrames[id],2);assert.equal(bundle.atlases[id].width,640);assert.notEqual(bundle.atlases[id].png,f.images[id+'.png']);}
  assert.equal(bundle.stats.decodedBytes,16+4*640*360*4);assert.match(bundle.warnings.join(' '),/請在預覽中檢查眨眼、嘴型和人物邊緣/);
  assert.equal(Object.hasOwn(bundle,'ready'),false);assert.deepEqual(structuredClone(bundle),bundle);
 }
});

test('source mismatch, altered source bytes and atlas hash mismatch are rejected independently',()=>{
 const f=fixture();assert.throws(()=>importMotionBundle(f.files(),{decodePng:f.decode,expectedSource:{...f.source,source_sha256:'c'.repeat(64)}}),/其他照片/);
 const corrupt=f.files().map(x=>x.name==='source.png'?{...x,bytes:x.bytes.slice()}:x);const corruptBytes=corrupt.find(x=>x.name==='source.png')!.bytes;corruptBytes[40]=(corruptBytes[40]??0)^1;
 assert.throws(()=>importMotionBundle(corrupt,{decodePng:f.decode}),/鎖定資訊|PNG/);
 (f.manifest.clips[0] as {sha256:string}).sha256='c'.repeat(64);assert.throws(()=>importMotionBundle(f.files(),{decodePng:f.decode}),/鎖定資訊|雜湊/);
});

test('all endpoint pixels and unused padding must match the same neutral hash',()=>{
 for(const index of [0,2,3]){
  const f=fixture();f.replaceImage('nod',pixels=>{const x=(index%2)*320,y=Math.floor(index/2)*180;pixels[(y*640+x)*4]=1;});
  assert.throws(()=>importMotionBundle(f.files(),{decodePng:f.decode}),/首尾或填充格/);
 }
 const f=fixture();(f.manifest as {neutral_frame_sha256:string}).neutral_frame_sha256='d'.repeat(64);
 assert.throws(()=>importMotionBundle(f.files(),{decodePng:f.decode}),/中性錨點/);
});

test('transparent output and static action banks cannot pass as complete moving frames',()=>{
 const f=fixture();f.replaceImage('idle',pixels=>{pixels[(320+2)*4+3]=0;});assert.throws(()=>importMotionBundle(f.files(),{decodePng:f.decode}),/不透明/);
 const g=fixture();g.replaceImage('look-left',pixels=>pixels.set(opaque(640,360)));assert.throws(()=>importMotionBundle(g.files(),{decodePng:g.decode}),/完全相同/);
});

test('layout, clip IDs, durations, source dimensions and decoded budgets fail before image allocation',()=>{
 const mutations=[
  (m:any)=>m.clips[1].id='idle',(m:any)=>m.clips[0].file='nod.png',
  (m:any)=>m.clips[0].frame_count=5,(m:any)=>m.clips[0].rows=3,
  (m:any)=>{m.clips[0].frame_count=240;m.clips[0].fps=1;m.clips[0].columns=16;m.clips[0].rows=15;},
  (m:any)=>{m.source.canonical={width:16384,height:16384};},
  (m:any)=>{m.frame={width:1280,height:180};},
 ];
 for(const mutate of mutations){const f=fixture();mutate(f.manifest);let decoded=0;assert.throws(()=>importMotionBundle(f.files(),{decodePng:bytes=>{decoded++;return f.decode(bytes);}}),MotionBundleError);assert.equal(decoded,0);}
 const f=fixture();f.source.canonical.width=3;let decoded=0;assert.throws(()=>importMotionBundle(f.files(),{decodePng:bytes=>{decoded++;return f.decode(bytes);}}),/尺寸/);assert.equal(decoded,0);
});

test('wrong decoded dimensions and truncated RGBA are rejected despite valid manifests',()=>{
 const f=fixture();assert.throws(()=>importMotionBundle(f.files(),{decodePng:bytes=>({...f.decode(bytes),width:1})}),/解碼/);
 assert.throws(()=>importMotionBundle(f.files(),{decodePng:bytes=>({...f.decode(bytes),rgba:new Uint8Array(0)})}),/解碼/);
});

test('unknown manifest fields, commands, paths, executables, missing and duplicate files are refused',()=>{
 const f=fixture();
 for(const extra of ['command','url','ready']){
  const files=f.files();files[0]={name:'motion.json',bytes:strToU8(JSON.stringify({...f.manifest,[extra]:'anything'}))};assert.throws(()=>importMotionBundle(files,{decodePng:f.decode}),/格式不符/);
 }
 for(const name of ['../idle.png','C:\\evil.exe','helper.exe','IDLE.PNG','https://example.test/a.png'])assert.throws(()=>importMotionBundle([...f.files(),{name,bytes:new Uint8Array([1])}],{decodePng:f.decode}),/只能包含/);
 assert.throws(()=>importMotionBundle(f.files().slice(0,-1),{decodePng:f.decode}),/不完整/);
 assert.throws(()=>importMotionBundle([...f.files(),f.files()[1]!],{decodePng:f.decode}),/重複/);
 assert.throws(()=>importMotionBundle([{name:'bad.zip',bytes:zipSync({'../evil.exe':new Uint8Array([1])})}],{decodePng:f.decode}),MotionBundleError);
});

test('manifest frame hash is RGBA order and no source or asset mutation leaks out of the validated result',()=>{
 const f=fixture(),bundle=importMotionBundle(f.files(),{decodePng:f.decode});
 const expected=hash(opaque(320,180));assert.equal(bundle.manifest.neutral_frame_sha256,expected);
 f.source.canonical.width=99;f.images['idle.png']![0]=0;
 assert.equal(bundle.manifest.source.canonical.width,2);assert.equal(bundle.atlases.idle.png[0],137);
});


test('optional speaking imports as exactly seven flat files or ZIP while legacy six-file banks stay unchanged',()=>{
 const legacy=fixture(),old=importMotionBundle(legacy.files(),{decodePng:legacy.decode});
 assert.equal(hasSpeaking(old),false);assert.equal(old.atlases.speaking,undefined);assert.equal(old.stats.distinctFrames.speaking,undefined);
 const f=fixture({speaking:true});
 for(const input of [f.files(),[{name:'speaking-bank.zip',bytes:zipSync(Object.fromEntries(f.files().map(x=>[x.name,x.bytes])))}]]){
  const bundle=importMotionBundle(input,{decodePng:f.decode,expectedSource:f.source});
  assert.equal(hasSpeaking(bundle),true);assert.equal(bundle.manifest.clips.length,5);assert.equal(bundle.stats.distinctFrames.speaking,2);
  assert.equal(bundle.atlases.speaking!.width,640);assert.equal(bundle.stats.decodedBytes,16+5*640*360*4);
  assert.deepEqual(structuredClone(bundle),bundle);assert.notEqual(bundle.atlases.speaking!.png,f.images['speaking.png']);
 }
});

test('optional speaking cannot smuggle sidecars, undeclared atlases, missing files or unsafe ZIP paths',()=>{
 const f=fixture({speaking:true});
 assert.throws(()=>importMotionBundle(f.files().filter(x=>x.name!=='speaking.png'),{decodePng:f.decode}),/不完整/);
 assert.throws(()=>importMotionBundle(f.files().filter(x=>x.name!=='motion.json'),{decodePng:f.decode}),MotionBundleError);
 const old=fixture();assert.throws(()=>importMotionBundle([...old.files(),f.files().find(x=>x.name==='speaking.png')!],{decodePng:f.decode}),/manifest/);
 assert.throws(()=>importMotionBundle([...f.files(),{name:'speaking.json',bytes:strToU8('{}')}],{decodePng:f.decode}),/只能包含/);
 assert.throws(()=>importMotionBundle([{name:'speaking.zip',bytes:zipSync({...Object.fromEntries(f.files().map(x=>[x.name,x.bytes])),'../speaking.png':f.images['speaking.png']!})}],{decodePng:f.decode}),MotionBundleError);
 const duplicate=fixture({speaking:true});(duplicate.manifest.clips[4] as {id:string}).id='idle';
 assert.throws(()=>importMotionBundle(duplicate.files(),{decodePng:duplicate.decode}),/重複|動作不符/);
});

test('speaking must retain opaque real motion, matching SHA and the same neutral endpoints and padding',()=>{
 for(const index of [0,2,3]){
  const f=fixture({speaking:true});f.replaceImage('speaking',pixels=>{pixels[(Math.floor(index/2)*180*640+(index%2)*320)*4]=1;});
  assert.throws(()=>importMotionBundle(f.files(),{decodePng:f.decode}),/中性錨點/);
 }
 const transparent=fixture({speaking:true});transparent.replaceImage('speaking',pixels=>{pixels[(320+2)*4+3]=0;});
 assert.throws(()=>importMotionBundle(transparent.files(),{decodePng:transparent.decode}),/不透明/);
 const still=fixture({speaking:true});still.replaceImage('speaking',pixels=>pixels.set(opaque(640,360)));
 assert.throws(()=>importMotionBundle(still.files(),{decodePng:still.decode}),/完全相同/);
 const hashMismatch=fixture({speaking:true});(hashMismatch.manifest.clips[4] as {sha256:string}).sha256='0'.repeat(64);
 assert.throws(()=>importMotionBundle(hashMismatch.files(),{decodePng:hashMismatch.decode}),/鎖定資訊|雜湊/);
});
