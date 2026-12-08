import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {execFileSync,spawn} from 'node:child_process';
import {mkdtemp,mkdir,readFile,readdir,writeFile,rm,symlink,unlink,lstat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname,relative,isAbsolute} from 'node:path';
import {createSpeakingPreparation,SpeakingPreparationError,type SpeakingPreparationConfig,type SpeakingPreparationInput} from '../../../apps/desktop/speaking-preparation.js';
import type {MotionBundle,MotionManifest} from '../src/motion-bundle.js';
const pythonPath=execFileSync(process.env.BELKA_TEST_PYTHON??'python',['-c','import sys;print(sys.executable)'],{encoding:'utf8',windowsHide:true}).trim();
const sha=(b:Uint8Array)=>createHash('sha256').update(b).digest('hex');
function png(w:number,h:number):Uint8Array{const b=Buffer.alloc(33);Buffer.from([137,80,78,71,13,10,26,10]).copy(b);b.writeUInt32BE(13,8);b.write('IHDR',12);b.writeUInt32BE(w,16);b.writeUInt32BE(h,20);b[24]=8;b[25]=6;let crc=0xffffffff;for(const v of b.subarray(12,29)){crc^=v;for(let bit=0;bit<8;bit++)crc=crc&1?(crc>>>1)^0xedb88320:crc>>>1;}b.writeUInt32BE((crc^0xffffffff)>>>0,29);return new Uint8Array(b);}
const fixture=String.raw`import argparse,json,os,pathlib,time,hashlib,struct,zlib,sys,math
p=argparse.ArgumentParser()
for key in ['core-root','source-root','source-receipt','models-root','models-receipt','input-root','image','landmarks','source-id','source-sha256','base-bank','output-root','output','device','threads']:p.add_argument('--'+key,required=True)
a=p.parse_args();root=pathlib.Path(__file__).parent;mode=MODE
assert sys.flags.isolated==1 and sys.dont_write_bytecode and sys.flags.utf8_mode==1
assert os.environ.get('PYTHONNOUSERSITE')=='1' and not any(k in os.environ for k in ('PYTHONPATH','PYTHONHOME','PYTHONSTARTUP','PYTHONINSPECT','PYTHONBREAKPOINT'))
assert a.device in ('cpu','cuda') and a.threads=='4' and pathlib.Path.cwd()==pathlib.Path(a.output_root)
bank=pathlib.Path(a.base_bank);source=pathlib.Path(a.image);m=json.loads((bank/'motion.json').read_text());lm=json.loads(pathlib.Path(a.landmarks).read_text())
assert len(list(bank.iterdir()))==6 and source.parent==pathlib.Path(a.input_root) and bank.parent==source.parent and not pathlib.Path(a.output).exists()
assert len(lm['landmarks'])==478 and lm['source_sha256']==a.source_sha256 and all(0<=x['x']<=1 for x in lm['landmarks'])
def sha(p):return hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
(root/'capture.json').write_text(json.dumps({'pid':os.getpid(),'isolated':sys.flags.isolated,'sourceSha256':sha(source),'baseManifestSha256':sha(bank/'motion.json'),'baseNames':sorted(p.name for p in bank.iterdir())}))
def emit(**kw):print(json.dumps(kw),flush=True)
emit(event='progress',stage='rendering',message='private C:/Fixture/torch.whl must never be UI copy',progress=.2,total=49,completed=10,estimatedRemainingSeconds=5)
if mode=='sleep':time.sleep(30)
if mode=='failed':
 print('bounded private stderr fixture',file=sys.stderr,flush=True);emit(event='failed',code='FixtureFailure',message='EACCES C:/FixturePrivate/secret.txt');raise SystemExit(1)
if mode=='flood':print('x'*40000,flush=True);time.sleep(30)
def png(w,h):
 body=b'IHDR'+struct.pack('>IIBBBBB',w,h,8,6,0,0,0)
 return b'\x89PNG\r\n\x1a\n'+struct.pack('>I',13)+body+struct.pack('>I',zlib.crc32(body)&0xffffffff)
out=pathlib.Path(a.output);out.mkdir();(out/'speaking.png').write_bytes(png(2560,1260));(out/'neutral-anchor.png').write_bytes(png(320,180))
clip={'id':'speaking','file':'speaking.png','sha256':sha(out/'speaking.png'),'frame_count':49,'fps':12,'columns':8,'rows':7}
addon={'schema_version':'1.0.0','kind':'belka-speaking-addon','source':m['source'],'frame':m['frame'],'neutral_frame_sha256':m['neutral_frame_sha256'],'base_motion_manifest_sha256':sha(bank/'motion.json'),'preparation':dict(m['preparation'],recipe_version='lp-neutral-speaking-v3'),'clip':clip,'control':{'action':'talk','mode':'manual-toggle','audio_synchronized':False}}
distance=lambda a,b:math.hypot((lm['landmarks'][a]['x']-lm['landmarks'][b]['x'])*(lm['width']-1),(lm['landmarks'][a]['y']-lm['landmarks'][b]['y'])*(lm['height']-1))
source_lip=distance(13,14)/distance(61,291);peak=min(.10,source_lip+.04)
controls=[{'frame':i,'lipTargetRatio':source_lip if i in (0,48) else source_lip+(peak-source_lip)*(i%7)/6,'pitchDegrees':0,'yawDegrees':0,'rollDegrees':0,'eyeballX':0,'eyeballY':0,'bodyMotion':0,'eyeClosure':0,'smile':0,'wink':0,'eyebrow':0,'audioSynchronized':False} for i in range(49)]
snapshot=out/'runner-snapshot';snapshot.mkdir();app=[]
for name in ('speaking_worker.py','speaking_math.py'):
 data=(root/name).read_bytes();(snapshot/name).write_bytes(data);app.append({'name':name,'bytes':len(data),'sha256':hashlib.sha256(data).hexdigest()})
core={name:sha(pathlib.Path(a.core_root)/name) for name in ('bank.py','bank_math.py','neutral_math.py','proof.py','render_core.py')}
e={'schemaVersion':1,'status':'generated-awaiting-visual-review','phase':'generate','recipeVersion':'lp-neutral-speaking-v3','sourceId':a.source_id,'sourceSha256':a.source_sha256,'baseManifestSha256':sha(bank/'motion.json'),'neutralFrameSha256':m['neutral_frame_sha256'],'clip':clip,'frames':[dict(frame=i,control=controls[i],sharedBaseAnchor=i in (0,48)) for i in range(49)],'distinctFrames':12,'neutralEndpointsAndPaddingVerified':True,'corePins':core,'appBoundInputs':app,'preparation':{'upstream':{'revision':m['preparation']['source_revision']},'modelManifestSha256':m['preparation']['model_manifest_sha256'],'source':{'sha256':a.source_sha256,'size':[m['source']['canonical']['width'],m['source']['canonical']['height']]},'environment':{'requestedDevice':a.device,'actualDevice':a.device}},'actions':{k:False for k in ('GUIOpened','cameraOpened','microphoneOpened','networkUsed','audioSynchronized','runtimeModified')}}
e['lipCalibration']={'method':'source-photo-relative-v1','source':'single-photo-mediapipe-pixel-gap','sourceLipRatio':source_lip,'derivedPeakTargetRatio':peak,'peakTargetRatio':peak,'cap':.10,'delta':.04,'debugOverride':False,'inputScalarIsActualOutputGap':False};e['peakTargetRatio']=peak
for i,row in enumerate(e['frames']):
 if i not in (0,48):row.update(lipSourceRatio=source_lip,lipTargetRatio=controls[i]['lipTargetRatio'])
if mode=='wrong-lip-source':e['lipCalibration']['sourceLipRatio']+=.01
if mode=='wrong-lip-peak':e['lipCalibration']['derivedPeakTargetRatio']-=.01
if mode=='lip-debug':e['lipCalibration']['debugOverride']=True
if mode=='lip-method':e['lipCalibration']['method']='private-video-fit'
if mode=='lip-cap':e['lipCalibration']['cap']=.20
if mode=='lip-actual-gap':e['lipCalibration']['inputScalarIsActualOutputGap']=True
if mode=='lip-control-over':controls[7]['lipTargetRatio']=peak+.005
if mode=='lip-endpoint':controls[0]['lipTargetRatio']=peak
if mode=='lip-diag':e['frames'][8]['lipSourceRatio']+=.01
(out/'idle.png').write_bytes(png(2560,4500));idle_clip={'id':'idle','file':'idle.png','sha256':sha(out/'idle.png'),'frame_count':193,'fps':12,'columns':8,'rows':25};schedule=[50,139]
calm={'schema_version':'1.0.0','kind':'belka-calm-idle-addon','source':m['source'],'frame':m['frame'],'neutral_frame_sha256':m['neutral_frame_sha256'],'base_motion_manifest_sha256':sha(bank/'motion.json'),'preparation':dict(m['preparation'],recipe_version='lp-calm-idle-v1'),'clip':idle_clip,'control':{'action':'idle','mode':'still-with-sparse-blinks','automatic_head_motion':False,'automatic_gaze':False,'automatic_body_motion':False,'neural_eye_states':3},'blink_schedule_frames':schedule}
e['calmIdle']={'recipeVersion':'lp-calm-idle-v1','clip':idle_clip,'nonNeutralFrames':[{'frame':start+i,'eyeClosure':closure} for start in schedule for i,closure in enumerate((.25,1,.55))],'anchorCopyFrames':187,'neuralEyeRenderCalls':3,'eyeOnlyFrames':[{'closure':closure,'rgbaSha256':str(i+1)*64,'neuralRenderSeconds':.1} for i,closure in enumerate((.25,1,.55))],'eyeRegions':[[120,60,140,70],[170,60,190,70]],'eyeMaskRawSha256':'d'*64,'outsideEyeMaskBitIdentical':True,'allHeadBodyGazeControlsZero':True,'blinkScheduleFrames':schedule}
if mode=='wrong-source':addon['source']=dict(m['source'],source_sha256='b'*64)
if mode=='wrong-neutral':addon['neutral_frame_sha256']='b'*64
if mode=='wrong-base':addon['base_motion_manifest_sha256']='b'*64
if mode=='wrong-atlas':clip['sha256']='b'*64
if mode=='wrong-grid':clip['rows']=8
if mode=='wrong-preparation':addon['preparation']['source_revision']='b'*40
if mode=='wrong-device':e['preparation']['environment']['actualDevice']='cuda' if a.device=='cpu' else 'cpu'
if mode=='bad-snapshot':(snapshot/'speaking_math.py').write_text('changed snapshot')
if mode=='wrong-idle':idle_clip['sha256']='b'*64
if mode=='calm-head':calm['control']['automatic_head_motion']=True
if mode=='calm-blink':
 schedule[1]=146;e['calmIdle']['nonNeutralFrames']=[{'frame':start+i,'eyeClosure':closure} for start in schedule for i,closure in enumerate((.25,1,.55))]
if mode=='speaking-head':controls[7]['pitchDegrees']=.1
if mode=='oversize':addon['extra']='x'*70000
if mode=='unknown':(out/'private-note.txt').write_text('private fixture must be preserved')
if mode=='unknown-input':(bank/'private-note.txt').write_text('private input fixture must be preserved')
if mode=='hardlink':
 (out/'speaking.png').unlink();os.link(root/'private.png',out/'speaking.png')
if mode=='reordered':
 addon=dict(reversed(list(addon.items())));addon['source']=dict(reversed(list(addon['source'].items())));addon['preparation']=dict(reversed(list(addon['preparation'].items())))
(out/'calm_idle.json').write_text(json.dumps(calm));(out/'speaking.json').write_text(json.dumps(addon));(out/'evidence.json').write_text(json.dumps(e));(out/'controls.json').write_text(json.dumps(controls))
emit(event='complete',atlasPath=str((root/'private.png') if mode=='escape' else out/'speaking.png'),manifestPath=str(out/'speaking.json'),idleAtlasPath=str(out/'idle.png'),idleManifestPath=str(out/'calm_idle.json'),evidencePath=str(out/'evidence.json'),sourceId=a.source_id,sourceSha256=('b'*64 if mode=='completion-source' else a.source_sha256),neutralFrameSha256=m['neutral_frame_sha256'])
if mode=='after-complete':emit(event='progress',stage='rendering',message='late',progress=1.)
`;
async function setup(mode='success',sourceLipRatio=.04){
 const root=await mkdtemp(join(tmpdir(),'belka-speaking-test-')),coreRoot=join(root,'core'),sourceRoot=join(root,'source'),modelsRoot=join(root,'models'),modelsReceipt=join(root,'models-receipt.json'),scriptPath=join(root,'speaking_worker.py');
 const files=[...['bank.py','bank_math.py','neutral_math.py','proof.py','render_core.py'].map(n=>join(coreRoot,n)),join(root,'speaking_math.py'),join(root,'source-receipt.json'),modelsReceipt,join(sourceRoot,'src','live_portrait_wrapper.py'),join(sourceRoot,'src','config','models.yaml'),...['base_models/appearance_feature_extractor.pth','base_models/motion_extractor.pth','base_models/warping_module.pth','base_models/spade_generator.pth','retargeting_models/stitching_retargeting_module.pth'].map(n=>join(modelsRoot,'liveportrait',n))];
 for(const f of files){await mkdir(dirname(f),{recursive:true});await writeFile(f,'tiny non-model fixture');}
 await writeFile(scriptPath,fixture.replace('mode=MODE','mode='+JSON.stringify(mode)));await writeFile(join(root,'private.png'),png(2560,1260));
 const source=png(320,180),atlas=png(320,360),manifest:MotionManifest={schema_version:'1.0.0',kind:'belka-motion-bundle',source:{source_id:'photo-speaking-fixture',source_sha256:sha(source),canonical:{width:320,height:180}},frame:{width:320,height:180},neutral_frame_sha256:'a'.repeat(64),preparation:{engine:'LivePortrait',source_revision:'a'.repeat(40),model_manifest_sha256:sha(new Uint8Array(await readFile(modelsReceipt))),recipe_version:'base-fixture-v1'},clips:['idle','nod','look-left','look-right'].map(id=>({id:id as any,file:id+'.png',sha256:sha(atlas),frame_count:2,fps:12,columns:1,rows:2}))};
 const base={manifest,sourcePng:source,atlases:Object.fromEntries(['idle','nod','look-left','look-right'].map(id=>[id,{png:atlas.slice(),width:320,height:360}])),stats:{decodedBytes:0,distinctFrames:{}},warnings:[]} as unknown as MotionBundle; // Header-only sentinels exercise coordinator boundaries; main still performs real pixel import.
 const config:SpeakingPreparationConfig={pythonPath,scriptPath,coreRoot,sourceRoot,sourceReceipt:join(root,'source-receipt.json'),modelsRoot,modelsReceipt,workRoot:join(root,'jobs'),device:'cpu',timeoutMs:5000};
 const landmarks=Array.from({length:478},()=>({x:.5,y:.5,z:0}));landmarks[61]={x:.4,y:.6,z:0};landmarks[291]={x:.6,y:.6,z:0};landmarks[13]={x:.5,y:.6,z:0};landmarks[14]={x:.5,y:.6+sourceLipRatio*(.2*319)/179,z:0};const input:SpeakingPreparationInput={base,landmarks};return{root,config,input};
}
async function remove(root:string){const rel=relative(tmpdir(),root);assert(rel&&!isAbsolute(rel)&&!rel.startsWith('..'));assert.match(rel,/^belka-speaking-test-[A-Za-z0-9]+$/);assert(!(await lstat(root)).isSymbolicLink());await rm(root,{recursive:true,force:true});}
async function jobs(root:string){try{return(await readdir(join(root,'jobs'),{withFileTypes:true})).filter(r=>r.isDirectory()).map(r=>r.name);}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;const fixture=await lstat(root);assert(fixture.isDirectory()&&!fixture.isSymbolicLink());return[];}}
test('stdlib-only isolated child validates provenance and merges seven files, preserving source and three manual-action PNG bytes while replacing calm idle',async t=>{
 const f=await setup();t.after(()=>remove(f.root));const service=createSpeakingPreparation(f.config),progress:any[]=[];const result=await service.prepare({...f.input,onProgress:p=>progress.push(p)});assert.equal(result.length,7);
 assert.deepEqual(result.map(f=>f.name).sort(),['idle.png','look-left.png','look-right.png','motion.json','nod.png','source.png','speaking.png']);const m=JSON.parse(new TextDecoder().decode(result.find(f=>f.name==='motion.json')!.bytes));assert.deepEqual(m.clips.filter((clip:any)=>!['idle','speaking'].includes(clip.id)),f.input.base.manifest.clips.filter(clip=>clip.id!=='idle'));assert.deepEqual(m.preparation,{...f.input.base.manifest.preparation,recipe_version:'lp-neutral-speaking-v3'});assert.equal(m.clips[4].id,'speaking');assert.equal(m.clips.find((clip:any)=>clip.id==='idle').frame_count,193);assert.equal(m.clips.find((clip:any)=>clip.id==='idle').rows,25);assert.notEqual(sha(result.find(file=>file.name==='idle.png')!.bytes),f.input.base.manifest.clips.find(clip=>clip.id==='idle')!.sha256);
 assert.deepEqual(result.find(f=>f.name==='source.png')!.bytes,f.input.base.sourcePng);for(const id of ['nod','look-left','look-right'] as const)assert.deepEqual(result.find(f=>f.name===id+'.png')!.bytes,f.input.base.atlases[id].png);
 assert.equal(progress[0].completed,10);assert.equal(progress[0].estimatedRemainingSeconds,5);assert.equal(progress[0].clip,'speaking');assert(!progress[0].message.includes('private'));assert.deepEqual(await jobs(f.root),[]);const c=JSON.parse(await readFile(join(f.root,'capture.json'),'utf8'));assert.equal(c.isolated,1);assert.equal(c.sourceSha256,f.input.base.manifest.source.source_sha256);assert.equal(c.baseNames.length,6);
});
test('semantic JSON order is accepted and caller mutation cannot change the snapped job',async t=>{
 const f=await setup('reordered');t.after(()=>remove(f.root));(f.input.base as any).sourcePng=Buffer.from(f.input.base.sourcePng);const promise=createSpeakingPreparation(f.config).prepare(f.input);f.input.base.sourcePng.fill(0);(f.input.landmarks as any)[0].x=Infinity;const result=await promise;assert.equal(result.length,7);assert.equal(sha(result.find(f=>f.name==='source.png')!.bytes),f.input.base.manifest.source.source_sha256);
});
test('invalid input and missing trusted files fail before a child is started',async t=>{
 const f=await setup();t.after(()=>remove(f.root));for(const input of [{...f.input,landmarks:f.input.landmarks.slice(1)},{...f.input,base:{...f.input.base,sourcePng:new Uint8Array(33)}}])await assert.rejects(createSpeakingPreparation(f.config).prepare(input),e=>e instanceof SpeakingPreparationError&&e.code==='invalid-input');await unlink(join(f.config.coreRoot,'proof.py'));await assert.rejects(createSpeakingPreparation(f.config).prepare(f.input),e=>e instanceof SpeakingPreparationError&&e.code==='unavailable');await assert.rejects(readFile(join(f.root,'capture.json')));await assert.rejects(readdir(f.config.workRoot));
});
test('cancel waits for the owned process, leaves an unrelated child running, excludes a second job and permits retry',async t=>{
 const f=await setup('sleep'),service=createSpeakingPreparation(f.config),other=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{windowsHide:true,stdio:'ignore'});t.after(async()=>{await service.cancel();other.kill();await remove(f.root);});
 let release!:()=>void;const started=new Promise<void>(yes=>{release=yes;});const promise=service.prepare({...f.input,onProgress:()=>release()});const rejected=assert.rejects(promise,e=>e instanceof SpeakingPreparationError&&e.code==='cancelled');await started;await assert.rejects(service.prepare(f.input),e=>e instanceof SpeakingPreparationError&&e.code==='busy');const pid=JSON.parse(await readFile(join(f.root,'capture.json'),'utf8')).pid;await service.cancel();await rejected;assert.throws(()=>process.kill(pid,0));assert.doesNotThrow(()=>process.kill(other.pid!,0));assert.deepEqual(await jobs(f.root),[]);await writeFile(f.config.scriptPath,fixture.replace('mode=MODE','mode=\"success\"'));assert.equal((await service.prepare(f.input)).length,7);
});
test('abort and timeout stop the owned worker without returning a partial addon',async t=>{
 for(const mode of ['abort','timeout']){const f=await setup('sleep');t.after(()=>remove(f.root));const c=new AbortController(),service=createSpeakingPreparation({...f.config,timeoutMs:mode==='timeout'?200:5000});let started!:()=>void;const signal=new Promise<void>(yes=>{started=yes;});const promise=service.prepare({...f.input,signal:c.signal,onProgress:()=>started()});const rejected=assert.rejects(promise,e=>e instanceof SpeakingPreparationError&&e.code===(mode==='abort'?'cancelled':'timeout'));if(mode==='abort'){await signal;c.abort();}await rejected;assert.deepEqual(await jobs(f.root),[]);const capture=await readFile(join(f.root,'capture.json'),'utf8').then(value=>JSON.parse(value),error=>{if(mode==='timeout'&&error.code==='ENOENT')return null;throw error;});if(capture)assert.throws(()=>process.kill(capture.pid,0));else assert.equal(mode,'timeout');}
});
test('hostile completion, source, neutral, base, atlas, grid, preparation, device and snapshot data are rejected',async t=>{
 for(const mode of ['completion-source','wrong-source','wrong-neutral','wrong-base','wrong-atlas','wrong-grid','wrong-preparation','wrong-device','bad-snapshot','wrong-idle','calm-head','calm-blink','speaking-head','escape','after-complete']){const f=await setup(mode);t.after(()=>remove(f.root));await assert.rejects(createSpeakingPreparation(f.config).prepare(f.input),e=>e instanceof SpeakingPreparationError&&e.code==='invalid-output');assert.deepEqual(new Uint8Array(await readFile(join(f.root,'private.png'))),png(2560,1260));}
});
test('oversized protocol or sidecar and hardlinked output cannot return or remove the original',async t=>{
 for(const mode of ['oversize','flood','hardlink']){const f=await setup(mode);t.after(()=>remove(f.root));await assert.rejects(createSpeakingPreparation(f.config).prepare(f.input),e=>e instanceof SpeakingPreparationError&&e.code==='invalid-output');assert.deepEqual(new Uint8Array(await readFile(join(f.root,'private.png'))),png(2560,1260));}
});
test('unknown input/output private fixture files and the job are preserved with a bounded diagnostic',async t=>{
 for(const mode of ['unknown','unknown-input']){const f=await setup(mode);t.after(()=>remove(f.root));await assert.rejects(createSpeakingPreparation(f.config).prepare(f.input),e=>e instanceof SpeakingPreparationError&&e.code==='invalid-output');const list=await jobs(f.root);assert.equal(list.length,1);const where=mode==='unknown'?'output/private-note.txt':'input/base-bank/private-note.txt';assert.match(await readFile(join(f.config.workRoot,list[0]!,...where.split('/')),'utf8'),/private .*fixture must be preserved/);const logs=(await readdir(f.config.workRoot)).filter(n=>n.startsWith('speaking-diagnostic-'));assert.equal(logs.length,1);assert((await lstat(join(f.config.workRoot,logs[0]!))).size<=64*1024);}
});
test('raw failure paths remain only in bounded diagnostics and structured error details',async t=>{
 const f=await setup('failed');t.after(()=>remove(f.root));await assert.rejects(createSpeakingPreparation(f.config).prepare(f.input),e=>e instanceof SpeakingPreparationError&&e.code==='worker-failed'&&!e.message.includes('FixturePrivate')&&e.details?.cause?.includes('FixturePrivate')===true);const name=(await readdir(f.config.workRoot)).find(n=>n.startsWith('speaking-diagnostic-'))!,d=JSON.parse(await readFile(join(f.config.workRoot,name),'utf8'));assert(d.error.details.cause.includes('FixturePrivate'));assert(d.stderr.includes('private stderr'));assert.deepEqual(await jobs(f.root),[]);
});
test('a reparse ancestor is refused without writing through it',async t=>{
 const f=await setup();t.after(()=>remove(f.root));const target=join(f.root,'private-target'),link=join(f.root,'junction');await mkdir(target);await writeFile(join(target,'preserve.txt'),'unchanged');await symlink(target,link,process.platform==='win32'?'junction':'dir');t.after(()=>unlink(link).catch(()=>{}));await assert.rejects(createSpeakingPreparation({...f.config,workRoot:join(link,'jobs')}).prepare(f.input),e=>e instanceof SpeakingPreparationError);assert.deepEqual(await readdir(target),['preserve.txt']);await assert.rejects(readFile(join(f.root,'capture.json')));
});

test('normal mouth limits derive from the snapped photo pixel geometry and remain capped without a debug CLI override',async t=>{
 for(const ratio of [0,.04,.075]){const f=await setup('success',ratio);t.after(()=>remove(f.root));const result=await createSpeakingPreparation(f.config).prepare(f.input);assert.equal(result.length,7);assert.deepEqual(await jobs(f.root),[]);}
 const invalid=await setup();t.after(()=>remove(invalid.root));const degenerate=invalid.input.landmarks.map(point=>({...point}));degenerate[291]={...degenerate[61]!};await assert.rejects(createSpeakingPreparation(invalid.config).prepare({...invalid.input,landmarks:degenerate}),e=>e instanceof SpeakingPreparationError&&e.code==='invalid-input');await assert.rejects(readFile(join(invalid.root,'capture.json')));
});

test('photo calibration, debug overrides, frame limits and claimed source diagnostics cannot be forged',async t=>{
 for(const mode of ['wrong-lip-source','wrong-lip-peak','lip-debug','lip-method','lip-cap','lip-actual-gap','lip-control-over','lip-endpoint','lip-diag']){const f=await setup(mode);t.after(()=>remove(f.root));await assert.rejects(createSpeakingPreparation(f.config).prepare(f.input),e=>e instanceof SpeakingPreparationError&&e.code==='invalid-output');}
});
