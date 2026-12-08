import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative } from 'node:path';
import test from 'node:test';
import { createMotionPreparation, MotionPreparationError, type MotionPreparationConfig, type MotionPreparationInput } from '../../../apps/desktop/motion-preparation.js';

const pythonPath = execFileSync(process.env.BELKA_TEST_PYTHON ?? 'python', ['-c','import sys;print(sys.executable)'], { encoding:'utf8', windowsHide:true }).trim();
const models = ['base_models/appearance_feature_extractor.pth','base_models/motion_extractor.pth','base_models/warping_module.pth','base_models/spade_generator.pth','retargeting_models/stitching_retargeting_module.pth'];
const fixture = String.raw`
import argparse, hashlib, json, os, pathlib, sys, time, zipfile
p=argparse.ArgumentParser()
for key in ['source-root','source-receipt','models-root','models-receipt','input-root','image','landmarks','source-id','source-sha256','output-root','output','device','threads']:
 p.add_argument('--'+key,required=True)
p.add_argument('--core-root',required=False)
p.add_argument('--decoded-reserve-bytes',type=int,default=0)
p.add_argument('--phase',choices=['look-control','look-camera','speaking','expression','profile'],required=False)
p.add_argument('--base-neutral',required=False)
p.add_argument('--base-neutral-rgba-sha256',required=False)
p.add_argument('--base-expression',required=False)
p.add_argument('--base-expression-sha256',required=False)
p.add_argument('--base-expression-region',nargs=4,type=int,required=False)
p.add_argument('--expression-profile-level',type=int,required=False)
p.add_argument('--base-bundle-sha256',required=False)
p.add_argument('--base-neutral-sha256',required=False)
p.add_argument('--base-idle',required=False)
p.add_argument('--base-idle-sha256',required=False)
p.add_argument('--base-idle-region',nargs=4,type=int,required=False)
p.add_argument('--base-idle-columns',type=int,required=False)
p.add_argument('--available-decoded-bytes',type=int,required=False)
p.add_argument('--base-look-control',required=False)
p.add_argument('--base-look-sha256',required=False)
p.add_argument('--base-look-region',nargs=4,type=int,required=False)
p.add_argument('--with-look-control',action='store_true')
p.add_argument('--with-look-camera',action='store_true')
a=p.parse_args()
source=pathlib.Path(a.image); input_root=pathlib.Path(a.input_root)
assert source.parent==input_root and pathlib.Path(a.landmarks).parent==input_root
assert not pathlib.Path(a.output).exists()
assert os.environ.get('PYTHONNOUSERSITE')=='1' and 'PYTHONPATH' not in os.environ
(input_root/'worker.pid').write_text(str(os.getpid()))
print(json.dumps({'event':'progress','stage':'fixture-running','message':'fixture lifecycle only, no inference','progress':0.1}),flush=True)
mode=MODE
if mode=='native-reserve':assert a.decoded_reserve_bytes==3686400
if mode=='native-encoding':
 assert sys.flags.isolated==1 and sys.flags.utf8_mode==1
 text=json.dumps({'event':'progress','stage':'light-device','message':'輕量製作使用 相容顯示卡（測試顯示卡）','progress':0.2},ensure_ascii=False).encode('utf-8')+b'\n'
 split=text.index('輕'.encode('utf-8'))+1
 sys.stdout.buffer.write(text[:split]);sys.stdout.buffer.flush();time.sleep(.01);sys.stdout.buffer.write(text[split:]);sys.stdout.buffer.flush()
if mode in ('sleep','native-profile-sleep'): time.sleep(30)
if mode=='flood': print('x'*18000,flush=True);time.sleep(30)
if mode=='failed': print(json.dumps({'event':'failed','code':'fixture','message':'intentional'}),flush=True);raise SystemExit(1)
if mode=='failed-detail':
 text=('x'*40000+'worker fixture: 人物來源尺寸不符\n').encode('utf-8');cut=text.index('人'.encode('utf-8'))+1
 sys.stderr.buffer.write(text[:cut]);sys.stderr.buffer.flush();time.sleep(.01);sys.stderr.buffer.write(text[cut:]);sys.stderr.buffer.flush()
 print(json.dumps({'event':'failed','code':'ValueError','message':'source dimensions mismatch\u0000; bounded fixture reason'}),flush=True);time.sleep(30)

out=pathlib.Path(a.output);out.mkdir()
pack=out/'motion.zip'
with zipfile.ZipFile(pack,'w',zipfile.ZIP_DEFLATED) as archive:
 names=['motion.json','source.png','neutral.png','idle.png','nod.png','look-left.png','look-right.png','speaking.png'] if mode.startswith('native') else [str(i)+'.json' for i in range(5 if mode=='five' else 6)]
 if a.with_look_control: names.append('look-control.png')
 if a.with_look_camera: names.append('look-camera.png')
 if a.phase=='expression':
  q=pathlib.Path(a.base_idle);assert q.parent==input_root and hashlib.sha256(q.read_bytes()).hexdigest()==a.base_idle_sha256 and a.base_idle_region==[400,200,64,32] and a.base_idle_columns==4
  if a.base_expression:
   q=pathlib.Path(a.base_expression);assert q.parent==input_root and hashlib.sha256(q.read_bytes()).hexdigest()==a.base_expression_sha256 and a.base_expression_region==[416,208,32,16] and a.available_decoded_bytes==32768
  else:assert a.available_decoded_bytes==1000000
 if a.phase=='look-camera':
  q=pathlib.Path(a.base_look_control);assert q.parent==input_root and hashlib.sha256(q.read_bytes()).hexdigest()==a.base_look_sha256 and a.base_look_region==[400,200,64,32]
 if a.phase and a.phase!='profile':
  assert pathlib.Path(a.base_neutral).parent==input_root and pathlib.Path(a.base_neutral).is_file() and a.base_neutral_rgba_sha256=='a'*64
  names=[a.phase+'.json',a.phase+'.png']
  if mode=='native-addon-wrong': names[-1]='look-control.png' if a.phase=='speaking' else 'speaking.png'
 if mode=='native-wrong-name': names[-1]='unexpected.png'
 if a.core_root: assert pathlib.Path(a.core_root).is_absolute()
 for name in names:
  if name=='motion.json' and a.phase=='profile':
   data=source.read_bytes();profile={'version':'lp-expression-profile-v1','level':a.expression_profile_level,'base_bundle_sha256':a.base_bundle_sha256,'base_neutral_sha256':a.base_neutral_sha256}
   manifest={'schema_version':'1.0.0','kind':'belka-motion-bundle','source':{'source_id':a.source_id,'source_sha256':a.source_sha256,'canonical':{'width':int.from_bytes(data[16:20],'big'),'height':int.from_bytes(data[20:24],'big')}},'frame':{'width':1280,'height':720},'preparation':{'engine':'LivePortrait','source_revision':'9b294b3d0536135442ea73cb01e6cb3ca7029dd3','model_manifest_sha256':hashlib.sha256(pathlib.Path(a.models_receipt).read_bytes()).hexdigest(),'recipe_version':'lp-native-camera-v5','expression_profile':profile},'clips':[{'id':key}for key in ['idle','nod','look-left','look-right','speaking','look-control','look-camera']]}
   if mode=='native-profile-wrong-parent':profile['base_bundle_sha256']='0'*64
   if mode=='native-profile-wrong-model':manifest['preparation']['model_manifest_sha256']='0'*64
   if mode=='native-profile-wrong-source':manifest['source']['source_sha256']='0'*64
   if mode=='native-profile-wrong-level':profile['level']=1
   archive.writestr(name,json.dumps(manifest))
  else:archive.writestr(name,'fixture data')
if mode=='escape': pack=source
print(json.dumps({'event':'complete','packPath':str(pack.resolve()),'sourceId':a.source_id,'sourceSha256':('b'*64 if mode=='wrong-source' else a.source_sha256)}),flush=True)
`;
function crc32(bytes:Uint8Array):number{let value=0xffffffff;for(const byte of bytes){value^=byte;for(let bit=0;bit<8;bit++)value=value&1?(value>>>1)^0xedb88320:value>>>1;}return(value^0xffffffff)>>>0;}
function pngHeader(width=320,height=180):Uint8Array{
 const b=Buffer.alloc(33);Buffer.from([137,80,78,71,13,10,26,10]).copy(b);b.writeUInt32BE(13,8);b.write('IHDR',12);b.writeUInt32BE(width,16);b.writeUInt32BE(height,20);b[24]=8;b[25]=6;b.writeUInt32BE(crc32(b.subarray(12,29)),29);return b;
}
const png=pngHeader();
const input=():MotionPreparationInput=>({png:png.slice(),sourceId:'photo-test',sourceSha256:createHash('sha256').update(png).digest('hex'),landmarks:Array.from({length:478},()=>({x:.5,y:.5,z:-.01}))});
async function setup(mode='success'):Promise<{root:string;config:MotionPreparationConfig}>{
 const root=await mkdtemp(join(tmpdir(),'belka-motion-worker-test-')),sourceRoot=join(root,'source'),modelsRoot=join(root,'models');
 const scriptPath=join(root,'bank.py'),sourceReceipt=join(root,'source-receipt.json'),modelsReceipt=join(root,'models-receipt.json');
 const files=[...['bank_math.py','neutral_math.py','proof.py','render_core.py'].map(name=>join(root,name)),sourceReceipt,modelsReceipt,join(sourceRoot,'src','live_portrait_wrapper.py'),join(sourceRoot,'src','config','models.yaml'),...models.map(name=>join(modelsRoot,'liveportrait',name))];
 for(const file of files){await mkdir(dirname(file),{recursive:true});await writeFile(file,'fixture, not real source/model');}
 // Lifecycle fake worker never parses or runs the production motion templates.
 // Keep every current app-bound JSON present; availability must still fail when
 // one is missing rather than bypassing the production fixed-file gate.
 for(const name of ['speech-motion-v3.json','speech-motion-v4.json','speech-motion-v4-provenance.json'])await writeFile(join(root,name),JSON.stringify({fixtureOnly:true,noInference:true,kind:name.includes('provenance')?'fixture-provenance':'fixture-lip-template',version:name.includes('v4')?'lp-speaking-phrases-v4':'lp-speaking-motion-v3'}));
 await writeFile(scriptPath,fixture.replace('mode=MODE','mode='+JSON.stringify(mode)));
 return{root,config:{pythonPath,scriptPath,sourceRoot,sourceReceipt,modelsRoot,modelsReceipt,workRoot:join(root,'jobs'),timeoutMs:5000,keepJobFiles:true}};
}
async function remove(root:string):Promise<void>{
 const path=relative(tmpdir(),root);assert.ok(path&&!isAbsolute(path)&&!path.startsWith('..'));assert.match(path,/^belka-motion-worker-test-/);
 await rm(root,{recursive:true,force:true});
}

test('availability only checks fixed files and never starts the fixture worker',async t=>{
 const {root,config}=await setup();t.after(()=>remove(root));const worker=createMotionPreparation(config);
 assert.deepEqual(await worker.available(),{available:true});await assert.rejects(readdir(config.workRoot));
 await rm(join(config.modelsRoot,'liveportrait',models[0]!));const result=await worker.available();assert.equal(result.available,false);assert.match(result.reason!,/完整/);
 await assert.rejects(worker.prepare(input()),(error:unknown)=>error instanceof MotionPreparationError&&error.code==='unavailable');
});

test('an isolated fixture process completes only with a source-bound six-file ZIP and fresh job directories',async t=>{
 const {root,config}=await setup();t.after(()=>remove(root));const worker=createMotionPreparation(config),progress:string[]=[];
 for(let i=0;i<2;i++){const result=await worker.prepare({...input(),onProgress:value=>progress.push(value.stage)});assert.equal(result.length,1);assert.equal(result[0]!.name,'motion.zip');assert.equal(Buffer.from(result[0]!.bytes).readUInt32LE(0),0x04034b50);}
 assert.deepEqual(progress,['fixture-running','fixture-running']);const jobs=await readdir(config.workRoot);assert.equal(jobs.length,2);
 for(const job of jobs){const stored=JSON.parse(await readFile(join(config.workRoot,job,'input','landmarks.json'),'utf8'));assert.equal(stored.width,320);assert.equal(stored.height,180);assert.equal(stored.landmarks.length,478);assert.equal(stored.source_sha256,input().sourceSha256);}
});

test('invalid source hashes, point count and normalized coordinates are rejected before any worker or job starts',async t=>{
 const {root,config}=await setup();t.after(()=>remove(root));const worker=createMotionPreparation(config);
 for(const bad of [{...input(),sourceSha256:'b'.repeat(64)},{...input(),landmarks:input().landmarks.slice(1)},{...input(),landmarks:input().landmarks.map((p,i)=>i?p:{...p,x:NaN})}])
  await assert.rejects(worker.prepare(bad),(error:unknown)=>error instanceof MotionPreparationError&&error.code==='invalid-input');
 await assert.rejects(readdir(config.workRoot));
});

test('one-job exclusion and cancellation wait for only the owned process to close, then permit restart',async t=>{
 const {root,config}=await setup('sleep'),worker=createMotionPreparation(config);t.after(async()=>{await worker.cancel();await remove(root);});
 let notify!:()=>void;const running=new Promise<void>(resolve=>{notify=resolve;});
 const result=worker.prepare({...input(),onProgress:()=>notify()});const rejected=assert.rejects(result,(error:unknown)=>error instanceof MotionPreparationError&&error.code==='cancelled');
 await running;await assert.rejects(worker.prepare(input()),(error:unknown)=>error instanceof MotionPreparationError&&error.code==='busy');
 const job=(await readdir(config.workRoot))[0]!,pid=Number(await readFile(join(config.workRoot,job,'input','worker.pid'),'utf8'));
 await worker.cancel();await rejected;assert.throws(()=>process.kill(pid,0));
 await writeFile(config.scriptPath,fixture.replace('mode=MODE','mode="success"'));assert.equal((await worker.prepare(input())).length,1);
});

test('abort signal and timeout terminate the fixture without touching an existing source file',async t=>{
 const {root,config}=await setup('sleep');t.after(()=>remove(root));const original=join(root,'original-photo.png');await writeFile(original,png);
 const worker=createMotionPreparation({...config,timeoutMs:200});await assert.rejects(worker.prepare(input()),(error:unknown)=>error instanceof MotionPreparationError&&error.code==='timeout');
 const controller=new AbortController(),aborted=worker.prepare({...input(),signal:controller.signal});const rejected=assert.rejects(aborted,(error:unknown)=>error instanceof MotionPreparationError&&error.code==='cancelled');controller.abort();await rejected;
 assert.deepEqual(new Uint8Array(await readFile(original)),new Uint8Array(png));
});

test('escaped output paths, non-six-file archives, excessive stdout and failed workers are rejected',async t=>{
 for(const mode of ['escape','five','wrong-source','flood','failed']){const {root,config}=await setup(mode),worker=createMotionPreparation(config);t.after(async()=>{await worker.cancel();await remove(root);});await assert.rejects(worker.prepare(input()),(error:unknown)=>error instanceof MotionPreparationError&&['invalid-output','worker-failed'].includes(error.code));}
});


test('ordinary preparation retains the returned pack and removes its private per-frame job after success or failure',async t=>{
 for(const mode of ['success','failed']){
  const {root,config}=await setup(mode);t.after(()=>remove(root));const original=join(root,'original-photo.png');await writeFile(original,png);
  const worker=createMotionPreparation({...config,keepJobFiles:false});
  if(mode==='success'){const files=await worker.prepare(input());assert.equal(files.length,1);assert.ok(files[0]!.bytes.length>22);}
  else await assert.rejects(worker.prepare(input()),(error:unknown)=>error instanceof MotionPreparationError&&error.code==='worker-failed');
  assert.deepEqual(await readdir(config.workRoot),[]);assert.deepEqual(new Uint8Array(await readFile(original)),new Uint8Array(png));
 }
});


test('native generator receives a fixed separate core root and returns only the complete eight-file package',async t=>{
 for(const mode of ['native-success','native-wrong-name']){
  const {root,config}=await setup(mode);t.after(()=>remove(root));
  await writeFile(join(root,'native_math.py'),'fixture math, no real inference');
  const worker=createMotionPreparation({...config,nativeCamera:true,coreRoot:root,device:'cpu'});
  assert.deepEqual(await worker.available(),{available:true});
  if(mode==='native-success'){const result=await worker.prepare(input());assert.equal(result.length,1);assert.equal(Buffer.from(result[0]!.bytes).readUInt16LE(result[0]!.bytes.length-14),8);}
  else await assert.rejects(worker.prepare(input()),(error:unknown)=>error instanceof MotionPreparationError&&error.code==='invalid-output');
 }
});

test('native generation refuses unspecified acceleration and missing app-bound math before launching',async t=>{
 const {root,config}=await setup('native-success');t.after(()=>remove(root));
 assert.throws(()=>createMotionPreparation({...config,nativeCamera:true,device:'cpu'}));
 assert.throws(()=>createMotionPreparation({...config,nativeCamera:true,coreRoot:root,device:'auto'}));
 const worker=createMotionPreparation({...config,nativeCamera:true,coreRoot:root,device:'cuda'});
 assert.equal((await worker.available()).available,false);await assert.rejects(readdir(config.workRoot));
});


test('source-bound speaking or direction upgrades accept only their own two-file addon and retain original neutral input',async t=>{
 for(const addon of ['speaking','look-control'] as const)for(const wrong of [false,true]){
  const {root,config}=await setup(wrong?'native-addon-wrong':'native-addon-success');t.after(()=>remove(root));
  await writeFile(join(root,'native_math.py'),'fixture math, no real inference');
  const base=Buffer.from(png);base.writeUInt32BE(1280,16);base.writeUInt32BE(720,20);base.writeUInt32BE(crc32(base.subarray(12,29)),29);
  const worker=createMotionPreparation({...config,nativeCamera:true,coreRoot:root,device:'cpu',speakingAddon:addon==='speaking',lookControlAddon:addon==='look-control'});
  const request={...input(),baseNeutral:{png:base,rgbaSha256:'a'.repeat(64)}};
  if(wrong)await assert.rejects(worker.prepare(request),(e:unknown)=>e instanceof MotionPreparationError&&e.code==='invalid-output');
  else{const result=await worker.prepare(request);assert.equal(result.length,1);assert.equal(Buffer.from(result[0]!.bytes).readUInt16LE(result[0]!.bytes.length-14),2);}
  assert.equal(base.readUInt32BE(16),1280);assert.equal(base.readUInt32BE(20),720);
 }
});
test('addon generation refuses an absent base and incompatible two-addon configuration before starting a process',async t=>{
 const {root,config}=await setup('native-addon-success');t.after(()=>remove(root));const native={...config,nativeCamera:true,coreRoot:root,device:'cpu' as const};
 assert.throws(()=>createMotionPreparation({...native,speakingAddon:true,lookControlAddon:true}));
 const worker=createMotionPreparation({...native,speakingAddon:true});await assert.rejects(worker.prepare(input()),(e:unknown)=>e instanceof MotionPreparationError&&e.code==='invalid-input');await assert.rejects(readdir(config.workRoot));
});


test('native isolated worker forces UTF-8 and decodes Traditional Chinese across byte chunk boundaries',async t=>{
 const {root,config}=await setup('native-encoding');t.after(()=>remove(root));await writeFile(join(root,'native_math.py'),'fixture math, no inference');
 const received:string[]=[];const worker=createMotionPreparation({...config,nativeCamera:true,coreRoot:root,device:'cpu'});
 await worker.prepare({...input(),onProgress:p=>{if(p.stage==='light-device')received.push(p.message);}});
 assert.deepEqual(received,['輕量製作使用 相容顯示卡（測試顯示卡）']);assert(!received[0]!.includes('\ufffd'));
});


test('camera-gaze addon passes only a hash-bound head atlas and fixed region to the isolated worker',async t=>{
 const {root,config}=await setup('native-addon-success');t.after(()=>remove(root));await writeFile(join(root,'native_math.py'),'fixture');
 const head=pngHeader(256,128),request={...input(),baseNeutral:{png:pngHeader(1280,720),rgbaSha256:'a'.repeat(64)},baseLookControl:{png:head,sha256:createHash('sha256').update(head).digest('hex'),region:{x:400,y:200,width:64,height:32}}};
 const worker=createMotionPreparation({...config,nativeCamera:true,coreRoot:root,device:'cpu',lookCameraAddon:true});
 const result=await worker.prepare(request);assert.equal(Buffer.from(result[0]!.bytes).readUInt16LE(result[0]!.bytes.length-14),2);
});
test('camera-gaze addon rejects missing or changed head data before creating a job',async t=>{
 const {root,config}=await setup('native-addon-success');t.after(()=>remove(root));await writeFile(join(root,'native_math.py'),'fixture');
 const worker=createMotionPreparation({...config,nativeCamera:true,coreRoot:root,device:'cpu',lookCameraAddon:true}),base={...input(),baseNeutral:{png:pngHeader(1280,720),rgbaSha256:'a'.repeat(64)}};
 await assert.rejects(worker.prepare(base),(e:unknown)=>e instanceof MotionPreparationError&&e.code==='invalid-input');
 await assert.rejects(worker.prepare({...base,baseLookControl:{png:pngHeader(256,128),sha256:'a'.repeat(64),region:{x:400,y:200,width:64,height:32}}}),(e:unknown)=>e instanceof MotionPreparationError&&e.code==='invalid-input');await assert.rejects(readdir(config.workRoot));
});
test('a full new native bank accepts exactly ten declared files when both direction modes are requested',async t=>{
 const {root,config}=await setup('native-success');t.after(()=>remove(root));await writeFile(join(root,'native_math.py'),'fixture');
 const worker=createMotionPreparation({...config,nativeCamera:true,coreRoot:root,device:'cpu',withLookControl:true,withLookCamera:true});const result=await worker.prepare(input());assert.equal(Buffer.from(result[0]!.bytes).readUInt16LE(result[0]!.bytes.length-14),10);
});


test('native availability requires both v4 template and provenance before creating any job',async t=>{
 for(const missing of ['speech-motion-v4.json','speech-motion-v4-provenance.json']){
  const {root,config}=await setup('native-success');t.after(()=>remove(root));await writeFile(join(root,'native_math.py'),'fixture math, no inference');
  const worker=createMotionPreparation({...config,nativeCamera:true,coreRoot:root,device:'cpu'});assert.deepEqual(await worker.available(),{available:true});
  await rm(join(root,missing));assert.equal((await worker.available()).available,false);await assert.rejects(worker.prepare(input()),(e:unknown)=>e instanceof MotionPreparationError&&e.code==='unavailable');await assert.rejects(readdir(config.workRoot));
 }
});


test('a failed receipt retains bounded stage, reason and complete UTF-8 stderr after owned cleanup',async t=>{
 const {root,config}=await setup('failed-detail');t.after(()=>remove(root));const worker=createMotionPreparation({...config,keepJobFiles:false});let failure:MotionPreparationError|undefined;
 await assert.rejects(worker.prepare(input()),(e:unknown)=>{assert(e instanceof MotionPreparationError);failure=e;return e.code==='worker-failed';});
 assert.equal(failure!.details?.stage,'fixture-running');assert.equal(failure!.details?.workerCode,'ValueError');assert.match(failure!.details?.workerMessage??'',/source dimensions mismatch/);assert(!failure!.details?.workerMessage?.includes('\u0000'));assert.match(failure!.details?.stderr??'',/人物來源尺寸不符/);assert(!failure!.details?.stderr.includes('\ufffd'));assert((failure!.details?.stderr.length??0)<=32768);assert.deepEqual(await readdir(config.workRoot),[]);await worker.cancel();
});


test('full native preparation forwards only the fixed foreground decode reserve',async t=>{
 const {root,config}=await setup('native-reserve');t.after(()=>remove(root));await writeFile(join(root,'native_math.py'),'fixture');
 const fixed={...config,nativeCamera:true,coreRoot:root,device:'cpu' as const,decodedReserveBytes:3686400 as const};
 const worker=createMotionPreparation(fixed);assert.equal((await worker.prepare(input()))[0]?.name,'motion.zip');
 assert.throws(()=>createMotionPreparation({...fixed,decodedReserveBytes:96*1024*1024 as 3686400}),/解碼預留/);
});

function expressionRequest():MotionPreparationInput{const idle=pngHeader(256,64);return {...input(),baseNeutral:{png:pngHeader(1280,720),rgbaSha256:'a'.repeat(64)},baseIdle:{png:idle,sha256:createHash('sha256').update(idle).digest('hex'),region:{x:400,y:200,width:64,height:32},columns:4},availableDecodedBytes:1000000};}
test('expression coordinator forwards a source-bound copied idle and exact budget into an isolated two-file addon job',async t=>{const {root,config}=await setup('native-addon-success');t.after(()=>remove(root));await writeFile(join(root,'native_math.py'),'fixture');const worker=createMotionPreparation({...config,nativeCamera:true,coreRoot:root,device:'cpu',expressionAddon:true}),result=await worker.prepare(expressionRequest());assert.equal(Buffer.from(result[0]!.bytes).readUInt16LE(result[0]!.bytes.length-14),2);assert.throws(()=>createMotionPreparation({...config,expressionAddon:true,speakingAddon:true}),/一種/);});
test('expression coordinator rejects absent/mismatched idle and insufficient remaining96MiB budget before a job or worker',async t=>{const {root,config}=await setup('native-addon-success');t.after(()=>remove(root));await writeFile(join(root,'native_math.py'),'fixture');const worker=createMotionPreparation({...config,nativeCamera:true,coreRoot:root,device:'cpu',expressionAddon:true}),good=expressionRequest();for(const bad of[{...good,baseIdle:undefined},{...good,availableDecodedBytes:undefined},{...good,availableDecodedBytes:0},{...good,availableDecodedBytes:65535},{...good,baseIdle:{...good.baseIdle!,sha256:'a'.repeat(64)}},{...good,baseIdle:{...good.baseIdle!,columns:3}}])await assert.rejects(worker.prepare(bad as MotionPreparationInput),(e:unknown)=>e instanceof MotionPreparationError&&e.code==='invalid-input');await assert.rejects(readdir(config.workRoot));});
test('expression cancellation waits for its own child and leaves no partial addon',async t=>{const {root,config}=await setup('sleep');await writeFile(join(root,'native_math.py'),'fixture');const worker=createMotionPreparation({...config,nativeCamera:true,coreRoot:root,device:'cpu',expressionAddon:true,keepJobFiles:false});t.after(async()=>{await worker.cancel();await remove(root);});let notify!:()=>void;const running=new Promise<void>(yes=>{notify=yes;}),result=worker.prepare({...expressionRequest(),onProgress:()=>notify()}),rejected=assert.rejects(result,(e:unknown)=>e instanceof MotionPreparationError&&e.code==='cancelled');await running;await worker.cancel();await rejected;assert.deepEqual(await readdir(config.workRoot),[]);});

function expressionUpgradeRequest():MotionPreparationInput{const png=pngHeader(128,48);return{...expressionRequest(),baseExpression:{png,sha256:createHash('sha256').update(png).digest('hex'),region:{x:416,y:208,width:32,height:16}},availableDecodedBytes:32768};}
test('expression upgrade snapshots a trusted v1 atlas and budgets16cells of its exact smaller region',async t=>{const {root,config}=await setup('native-addon-success');t.after(()=>remove(root));await writeFile(join(root,'native_math.py'),'fixture');const worker=createMotionPreparation({...config,nativeCamera:true,coreRoot:root,device:'cpu',expressionAddon:true}),request=expressionUpgradeRequest(),result=await worker.prepare(request);assert.equal(Buffer.from(result[0]!.bytes).readUInt16LE(result[0]!.bytes.length-14),2);});
test('expression upgrade rejects wrong SHA, non-v1 layout, escaping region and budget before worker startup',async t=>{const {root,config}=await setup('native-addon-success');t.after(()=>remove(root));await writeFile(join(root,'native_math.py'),'fixture');const worker=createMotionPreparation({...config,nativeCamera:true,coreRoot:root,device:'cpu',expressionAddon:true}),good=expressionUpgradeRequest();for(const bad of[{...good,availableDecodedBytes:32767},{...good,baseExpression:{...good.baseExpression!,sha256:'a'.repeat(64)}},{...good,baseExpression:{...good.baseExpression!,png:pngHeader(128,64)}},{...good,baseExpression:{...good.baseExpression!,region:{x:399,y:208,width:32,height:16}}}])await assert.rejects(worker.prepare(bad),(e:unknown)=>e instanceof MotionPreparationError&&e.code==='invalid-input');const other=createMotionPreparation({...config,nativeCamera:true,coreRoot:root,device:'cpu',speakingAddon:true});await assert.rejects(other.prepare(good),(e:unknown)=>e instanceof MotionPreparationError&&e.code==='invalid-input');await assert.rejects(readdir(config.workRoot));});

const profileConfig=(config:MotionPreparationConfig,root:string)=>({...config,nativeCamera:true,coreRoot:root,device:'cpu' as const,withLookControl:true,withLookCamera:true,decodedReserveBytes:3686400 as const,expressionProfile:{level:3 as const,baseBundleSha256:'a'.repeat(64),baseNeutralSha256:'b'.repeat(64)}});
test('baked expression profile forwards immutable parent hashes and validates full7clip source/model binding',async t=>{const {root,config}=await setup('native-profile-success');t.after(()=>remove(root));await writeFile(join(root,'native_math.py'),'fixture');const c=profileConfig(config,root),worker=createMotionPreparation(c);(c.expressionProfile as {level:number}).level=1;const result=await worker.prepare(input());assert.equal(Buffer.from(result[0]!.bytes).readUInt16LE(result[0]!.bytes.length-14),10);for(const edit of[(c:any)=>c.expressionProfile.level=0,(c:any)=>c.expressionProfile.baseBundleSha256='x',(c:any)=>c.withLookCamera=false,(c:any)=>c.speakingAddon=true]){const bad=profileConfig(config,root);edit(bad);assert.throws(()=>createMotionPreparation(bad),/完整表情/);}});
test('baked profile rejects wrong source, model, level and parent output rather than publishing a different family',async t=>{for(const mode of['native-profile-wrong-parent','native-profile-wrong-model','native-profile-wrong-source','native-profile-wrong-level']){const {root,config}=await setup(mode);t.after(()=>remove(root));await writeFile(join(root,'native_math.py'),'fixture');const worker=createMotionPreparation(profileConfig(config,root));await assert.rejects(worker.prepare(input()),(e:unknown)=>e instanceof MotionPreparationError&&e.code==='invalid-output');}});
test('baked profile cancel stops only its owned worker and preserves no partial bank',async t=>{const {root,config}=await setup('native-profile-sleep');await writeFile(join(root,'native_math.py'),'fixture');const worker=createMotionPreparation({...profileConfig(config,root),keepJobFiles:false});t.after(async()=>{await worker.cancel();await remove(root);});let ready!:()=>void;const began=new Promise<void>(yes=>{ready=yes;}),job=worker.prepare({...input(),onProgress:()=>ready()}),rejected=assert.rejects(job,(e:unknown)=>e instanceof MotionPreparationError&&e.code==='cancelled');await began;await worker.cancel();await rejected;assert.deepEqual(await readdir(config.workRoot),[]);});
