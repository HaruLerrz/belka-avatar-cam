import {spawn,type ChildProcess} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {lstat,mkdir,mkdtemp,readFile,readdir,realpath,rmdir,unlink,writeFile} from 'node:fs/promises';
import {basename,dirname,isAbsolute,join,relative,resolve,sep} from 'node:path';
import {StringDecoder} from 'node:string_decoder';
import type {MotionBundle,MotionManifest,MotionClipManifest} from '../../packages/avatar-core/src/motion-bundle.js';
import {CALM_MOTION_RECIPE} from '../../packages/avatar-core/src/motion-clips.js';
import type {NamedBytes} from '../../packages/avatar-core/src/prepared-bundle.js';
import type {MotionPreparationProgress} from './motion-preparation.js';

export interface SpeakingPreparationConfig {
 pythonPath:string;scriptPath:string;coreRoot:string;sourceRoot:string;sourceReceipt:string;
 modelsRoot:string;modelsReceipt:string;workRoot:string;device:'cpu'|'cuda';timeoutMs?:number;
}
export interface SpeakingPreparationInput {
 base:MotionBundle;landmarks:readonly Readonly<{x:number;y:number;z:number;visibility?:number}>[];
 onProgress?:(progress:MotionPreparationProgress)=>void;signal?:AbortSignal;
}
export interface SpeakingPreparation {
 prepare(input:SpeakingPreparationInput):Promise<NamedBytes[]>;cancel():Promise<void>;
}
type ErrorCode='unavailable'|'invalid-input'|'busy'|'cancelled'|'timeout'|'worker-failed'|'invalid-output';
export class SpeakingPreparationError extends Error {
 constructor(readonly code:ErrorCode,message:string,readonly details?:Readonly<{stderr?:string;cause?:string;exitCode?:number;jobFolder?:string}>){super(message);this.name='SpeakingPreparationError';}
}
const MAX_PNG=32*1024*1024,MAX_BASE=96*1024*1024,MAX_JSON=64*1024,MAX_MANIFEST=256*1024;
const MAX_LINE=32*1024,MAX_STDOUT=4*1024*1024,MAX_STDERR=4*1024*1024,TAIL=32768,MAX_DURATION=90*60*1000;
const IDS=['idle','nod','look-left','look-right'] as const,CORE=['bank.py','bank_math.py','neutral_math.py','proof.py','render_core.py'] as const;
const MODEL_FILES=['base_models/appearance_feature_extractor.pth','base_models/motion_extractor.pth','base_models/warping_module.pth','base_models/spade_generator.pth','retargeting_models/stitching_retargeting_module.pth'];
const HASH=/^[a-f0-9]{64}$/,REV=/^[a-f0-9]{40}$/;
const hash=(bytes:Uint8Array):string=>createHash('sha256').update(bytes).digest('hex');
const clean=(value:unknown,max=12000):string=>Buffer.from(String(value instanceof Error?value.stack??value.message:value).replace(/[\u0000-\u001f\u007f]/g,' '),'utf8').subarray(0,max).toString('utf8');
const finite=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value);
const object=(value:unknown):value is Record<string,any>=>Boolean(value)&&typeof value==='object'&&!Array.isArray(value);
const same=(left:string,right:string):boolean=>process.platform==='win32'?resolve(left).toLowerCase()===resolve(right).toLowerCase():resolve(left)===resolve(right);
const inside=(root:string,file:string):boolean=>{const part=relative(root,file);return Boolean(part)&&part!=='..'&&!part.startsWith('..'+sep)&&!isAbsolute(part);};
const fail=(code:ErrorCode,message:string):never=>{throw new SpeakingPreparationError(code,message);};
const badOutput=():never=>fail('invalid-output','說話動態的來源、檔案或校驗不一致，尚未套用；原照片與原有動態均已保留。');
async function normal(file:string,missing=false):Promise<void>{
 const parent=dirname(file);if(parent!==file)await normal(parent,missing);
 try{const info=await lstat(file);if(info.isSymbolicLink())throw new Error('Reparse path refused');}
 catch(error){if(!missing||(error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
}
async function regular(file:string,max:number):Promise<Uint8Array>{
 await normal(file);const before=await lstat(file);
 if(!before.isFile()||before.nlink!==1||before.size<1||before.size>max||!same(await realpath(file),file))throw new Error('Nonregular, linked or oversized owned file');
 const bytes=new Uint8Array(await readFile(file)),after=await lstat(file);
 if(bytes.length!==before.size||after.ino!==before.ino||after.size!==before.size||after.mtimeMs!==before.mtimeMs||after.nlink!==1)throw new Error('Owned file changed while reading');
 return bytes;
}
function pngShape(bytes:Uint8Array,max=MAX_PNG):{width:number;height:number}{
 if(!(bytes instanceof Uint8Array)||bytes.length<33||bytes.length>max)throw new Error('PNG bound');
 const b=Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 if(!b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||b.readUInt32BE(8)!==13||b.toString('ascii',12,16)!=='IHDR')throw new Error('PNG header');
 let crc=0xffffffff;for(const byte of bytes.subarray(12,29)){crc^=byte;for(let bit=0;bit<8;bit++)crc=crc&1?(crc>>>1)^0xedb88320:crc>>>1;}
 if(((crc^0xffffffff)>>>0)!==b.readUInt32BE(29))throw new Error('PNG CRC');
 const width=b.readUInt32BE(16),height=b.readUInt32BE(20);
 if(width<1||height<1||width>16384||height>16384||width*height>16*1024*1024)throw new Error('PNG dimensions');
 return{width,height};
}
function json(bytes:Uint8Array):any{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}
function exact(value:unknown,names:readonly string[]):boolean{return object(value)&&Object.keys(value).sort().join(',')===[...names].sort().join(',');}
const stable=(value:any):string=>Array.isArray(value)?'['+value.map(stable).join(',')+']':object(value)?'{'+Object.keys(value).sort().map(key=>JSON.stringify(key)+':'+stable(value[key])).join(',')+'}':JSON.stringify(value);
const sameJson=(left:any,right:any):boolean=>stable(left)===stable(right);
interface Snapshot {manifest:MotionManifest;files:NamedBytes[];manifestBytes:Uint8Array;manifestSha:string;landmarks:SpeakingPreparationInput['landmarks'];sourceLipRatio:number;derivedPeakTargetRatio:number}
const near=(left:unknown,right:number):boolean=>finite(left)&&Math.abs(left-right)<=1e-7;
function snapshot(input:SpeakingPreparationInput):Snapshot {
 try{
  const base=input.base,manifest=JSON.parse(JSON.stringify(base.manifest)) as MotionManifest,s=manifest.source,p=manifest.preparation;
  if(!object(manifest)||manifest.kind!=='belka-motion-bundle'||manifest.schema_version!=='1.0.0'||!s||!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(s.source_id)||!HASH.test(s.source_sha256)||!HASH.test(manifest.neutral_frame_sha256)||manifest.frame.width!==320||manifest.frame.height!==180||p.engine!=='LivePortrait'||!REV.test(p.source_revision)||!HASH.test(p.model_manifest_sha256)||typeof p.recipe_version!=='string'||p.recipe_version.length>100)throw new Error('Base metadata');
  const source=Uint8Array.from(base.sourcePng),shape=pngShape(source);
  if(hash(source)!==s.source_sha256||shape.width!==s.canonical.width||shape.height!==s.canonical.height||shape.width<128||shape.height<128||shape.width>2048||shape.height>2048||shape.width*shape.height>4*1024*1024)throw new Error('Source binding');
  if(manifest.clips.length!==4||new Set(manifest.clips.map(c=>c.id)).size!==4)throw new Error('Four base clips required');
  const files:NamedBytes[]=[{name:'source.png',bytes:source}];let total=source.length;
  for(const id of IDS){
   const clip=manifest.clips.find(c=>c.id===id),atlas=base.atlases[id];if(!clip||clip.file!==id+'.png'||!HASH.test(clip.sha256)||!Number.isInteger(clip.frame_count)||clip.frame_count<2||clip.frame_count>240||!finite(clip.fps)||clip.fps<=0||clip.fps>60||!Number.isInteger(clip.columns)||clip.columns<1||clip.columns>32||clip.rows!==Math.ceil(clip.frame_count/clip.columns)||!atlas)throw new Error('Base clip metadata');
   const bytes=Uint8Array.from(atlas.png),size=pngShape(bytes);
   if(hash(bytes)!==clip.sha256||size.width!==clip.columns*320||size.height!==clip.rows*180||atlas.width!==size.width||atlas.height!==size.height)throw new Error('Base atlas binding');
   files.push({name:clip.file,bytes});total+=bytes.length;
  }
  const manifestBytes=new TextEncoder().encode(JSON.stringify(manifest,null,2)+'\n');total+=manifestBytes.length;
  if(manifestBytes.length>MAX_MANIFEST||total>MAX_BASE||!Array.isArray(input.landmarks)||input.landmarks.length!==478)throw new Error('Input bounds');
  const landmarks=input.landmarks.map(point=>{if(!point||!finite(point.x)||point.x<0||point.x>1||!finite(point.y)||point.y<0||point.y>1||!finite(point.z)||Math.abs(point.z)>8||point.visibility!==undefined&&(!finite(point.visibility)||point.visibility<0||point.visibility>1))throw new Error('Landmarks');return{x:point.x,y:point.y,z:point.z,...(point.visibility===undefined?{}:{visibility:point.visibility})};});
  const distance=(a:number,b:number):number=>Math.hypot((landmarks[a]!.x-landmarks[b]!.x)*(shape.width-1),(landmarks[a]!.y-landmarks[b]!.y)*(shape.height-1));
  const mouthWidth=distance(61,291),sourceLipRatio=distance(13,14)/mouthWidth;
  if(mouthWidth<8||!finite(sourceLipRatio)||sourceLipRatio<0||sourceLipRatio>.08)throw new Error('Photo lip geometry');
  const derivedPeakTargetRatio=Math.min(.10,sourceLipRatio+.04);
  files.unshift({name:'motion.json',bytes:manifestBytes});return{manifest,files,manifestBytes,manifestSha:hash(manifestBytes),landmarks,sourceLipRatio,derivedPeakTargetRatio};
 }catch{return fail('invalid-input','需要同一張照片已通過校驗的四段動態與 478 點五官資料，才能補上說話；原有素材仍保留。');}
}
interface Owned {size:number;sha256:string}
interface Job {child?:ChildProcess;failure?:SpeakingPreparationError;timer?:ReturnType<typeof setTimeout>;finished:Promise<void>;finish:()=>void;stderr:string;exitCode?:number}
async function cleanup(root:string,folder:string,expected:Map<string,Owned>,remove=true):Promise<void>{
 await normal(root);await normal(folder);
 if(!same(await realpath(root),root)||!same(await realpath(folder),folder)||!inside(root,folder)||!/^speaking-job-[A-Za-z0-9]+$/.test(basename(folder)))throw new Error('Unsafe speaking cleanup root');
 const dirs=new Set(['input','input/base-bank','output','output/runner-snapshot']),files:{path:string;info:Awaited<ReturnType<typeof lstat>>}[]=[],directories:string[]=[],stack=[folder];let count=0,total=0;
 while(stack.length){const parent=stack.pop()!;for(const name of await readdir(parent)){const file=join(parent,name),rel=relative(folder,file).split(sep).join('/');if(++count>100||!inside(folder,file))throw new Error('Speaking cleanup inventory bounds');await normal(file);const info=await lstat(file);
  if(info.isDirectory()){if(!dirs.has(rel))throw new Error('Unknown speaking directory preserved');directories.push(file);stack.push(file);}
  else if(info.isFile()){const row=expected.get(rel);if(!row||info.nlink!==1||info.size!==row.size||hash(await regular(file,row.size))!==row.sha256)throw new Error('Unknown or changed speaking file preserved');total+=info.size;if(total>200*1024*1024)throw new Error('Speaking cleanup byte bound');files.push({path:file,info});}
  else throw new Error('Special speaking entry preserved');
 }}
 if(!remove)return;
 for(const item of files){await normal(item.path);const now=await lstat(item.path);if(!now.isFile()||now.nlink!==1||now.ino!==item.info.ino||now.size!==item.info.size||now.mtimeMs!==item.info.mtimeMs)throw new Error('Speaking cleanup changed');await unlink(item.path);}
 for(const dir of directories.sort((a,b)=>b.split(sep).length-a.split(sep).length)){await normal(dir);await rmdir(dir);}await normal(folder);await rmdir(folder);
}
/** One isolated app-owned child. Output pixel/anchor validation is deliberately performed by main's strict importer. */
export function createSpeakingPreparation(config:SpeakingPreparationConfig):SpeakingPreparation {
 const paths={pythonPath:config.pythonPath,scriptPath:config.scriptPath,coreRoot:config.coreRoot,sourceRoot:config.sourceRoot,sourceReceipt:config.sourceReceipt,modelsRoot:config.modelsRoot,modelsReceipt:config.modelsReceipt,workRoot:config.workRoot};
 const timeout=config.timeoutMs??MAX_DURATION;
 if(Object.values(paths).some(value=>typeof value!=='string'||!isAbsolute(value)||/[\u0000-\u001f]/.test(value))||!['cpu','cuda'].includes(config.device)||!Number.isInteger(timeout)||timeout<100||timeout>MAX_DURATION)throw new Error('說話動態必須使用主程序固定的本機路徑、運算方式與時間限制。');
 let current:Job|undefined;
 const stop=(job:Job,error:SpeakingPreparationError):void=>{job.failure??=error;if(job.child){job.child.kill('SIGTERM');job.timer??=setTimeout(()=>job.child?.kill('SIGKILL'),1500);}};
 const check=(job:Job):void=>{if(job.failure)throw job.failure;};
 return{
  async cancel(){const job=current;if(!job)return;stop(job,new SpeakingPreparationError('cancelled','已取消準備說話動態，原照片與原有動作均已保留。'));await job.finished;},
  async prepare(input){
   if(current)return fail('busy','已有說話動態正在準備，請等待或取消後重試。');
   if(input.signal?.aborted)return fail('cancelled','已取消準備說話動態，原有素材保留。');
   const base=snapshot(input);let finish!:()=>void;const job:Job={finished:new Promise(done=>{finish=done;}),finish:()=>finish(),stderr:''};current=job;
   const abort=():void=>stop(job,new SpeakingPreparationError('cancelled','已取消準備說話動態，原照片與原有動作均已保留。'));input.signal?.addEventListener('abort',abort,{once:true});if(input.signal?.aborted)abort();
   const deadline=setTimeout(()=>stop(job,new SpeakingPreparationError('timeout','準備說話動態超過等候時間，已停止；原照片與原有動作均已保留，可重試。')),timeout);
   let folder:string|undefined,ownedRoot:string|undefined,result:NamedBytes[]|undefined,failure:SpeakingPreparationError|undefined,cleanupWarning:string|undefined;
   const expected=new Map<string,Owned>(),remember=(name:string,bytes:Uint8Array):void=>{expected.set(name,{size:bytes.length,sha256:hash(bytes)});};
   try{
    const required=[paths.pythonPath,paths.scriptPath,join(dirname(paths.scriptPath),'speaking_math.py'),paths.sourceReceipt,paths.modelsReceipt,join(paths.sourceRoot,'src','live_portrait_wrapper.py'),join(paths.sourceRoot,'src','config','models.yaml'),...CORE.map(name=>join(paths.coreRoot,name)),...MODEL_FILES.map(name=>join(paths.modelsRoot,'liveportrait',name))];
    try{for(const file of required){await normal(file);const info=await lstat(file);if(!info.isFile()||!info.size||!same(await realpath(file),file))throw new Error('Missing trusted speaking component');check(job);}}catch(error){if(job.failure)throw job.failure;return fail('unavailable','本機說話動態元件尚未完整備妥，請重新檢查運算元件或取得完整版本。');}
    const appPins=[];for(const name of ['speaking_worker.py','speaking_math.py']){const file=name==='speaking_worker.py'?paths.scriptPath:join(dirname(paths.scriptPath),name),info=await lstat(file);if(info.size>2*1024*1024)throw new Error('Worker source bound');appPins.push({name,sha256:hash(new Uint8Array(await readFile(file))),bytes:info.size});}
    const corePins:Record<string,string>={};for(const name of CORE){const file=join(paths.coreRoot,name),info=await lstat(file);if(info.size>2*1024*1024)throw new Error('Core source bound');corePins[name]=hash(new Uint8Array(await readFile(file)));}
    const modelInfo=await lstat(paths.modelsReceipt);if(modelInfo.size>4*1024*1024)throw new Error('Models receipt bound');if(hash(new Uint8Array(await readFile(paths.modelsReceipt)))!==base.manifest.preparation.model_manifest_sha256)throw new Error('Base model receipt changed');check(job);
    await normal(paths.workRoot,true);await mkdir(paths.workRoot,{recursive:true});await normal(paths.workRoot);ownedRoot=await realpath(paths.workRoot);if(!same(ownedRoot,paths.workRoot))throw new Error('Work root redirected');
    folder=await mkdtemp(join(ownedRoot,'speaking-job-'));await normal(folder);check(job);
    const marker=new TextEncoder().encode(JSON.stringify({schemaVersion:1,kind:'belka-speaking-job',nonce:randomUUID(),sourceSha256:base.manifest.source.source_sha256,baseManifestSha256:base.manifestSha})+'\n');
    await writeFile(join(folder,'OWNED-SPEAKING-JOB.json'),marker,{flag:'wx'});remember('OWNED-SPEAKING-JOB.json',marker);
    const inputRoot=join(folder,'input'),bankRoot=join(inputRoot,'base-bank'),output=join(folder,'output');await mkdir(inputRoot);await mkdir(bankRoot);
    const source=base.files.find(file=>file.name==='source.png')!.bytes,landmarks=new TextEncoder().encode(JSON.stringify({width:base.manifest.source.canonical.width,height:base.manifest.source.canonical.height,source_sha256:base.manifest.source.source_sha256,landmarks:base.landmarks})+'\n');
    for(const item of [{name:'input/source.png',bytes:source},{name:'input/landmarks.json',bytes:landmarks},...base.files.map(file=>({name:'input/base-bank/'+file.name,bytes:file.bytes}))]){check(job);await writeFile(join(folder,...item.name.split('/')),item.bytes,{flag:'wx'});remember(item.name,item.bytes);}
    check(job);const env:NodeJS.ProcessEnv={...process.env,PYTHONNOUSERSITE:'1',PYTHONDONTWRITEBYTECODE:'1',PYTHONUTF8:'1',PYTHONUNBUFFERED:'1',MPLBACKEND:'Agg'};for(const name of ['PYTHONPATH','PYTHONHOME','PYTHONSTARTUP','PYTHONINSPECT','PYTHONBREAKPOINT'])delete env[name];
    const child=spawn(paths.pythonPath,['-I','-B','-u','-X','utf8',paths.scriptPath,'--core-root',paths.coreRoot,'--source-root',paths.sourceRoot,'--source-receipt',paths.sourceReceipt,'--models-root',paths.modelsRoot,'--models-receipt',paths.modelsReceipt,'--input-root',inputRoot,'--image',join(inputRoot,'source.png'),'--landmarks',join(inputRoot,'landmarks.json'),'--source-id',base.manifest.source.source_id,'--source-sha256',base.manifest.source.source_sha256,'--base-bank',bankRoot,'--output-root',folder,'--output',output,'--device',config.device,'--threads','4'],{shell:false,windowsHide:true,cwd:folder,env,stdio:['ignore','pipe','pipe']});job.child=child;
    const decoder=new StringDecoder('utf8');let pending='',stdout=0,stderr=0,completion:Record<string,any>|undefined;let rateBaseline:{completed:number;total:number;at:number}|undefined,lastRenderCount=0;
    const receipt=(line:string):void=>{
     if(job.failure||!line.trim())return;if(Buffer.byteLength(line)>MAX_LINE)throw new Error('Long JSONL');const event=JSON.parse(line);if(!object(event)||completion)throw new Error('Invalid or duplicate completion');
     if(event.event==='progress'){
      if(typeof event.stage!=='string'||event.stage.length>80||typeof event.message!=='string'||event.message.length>1500||!finite(event.progress)||event.progress<0||event.progress>1)throw new Error('Invalid progress');
      const progress:MotionPreparationProgress={stage:event.stage,clip:'speaking',message:event.stage==='initializing'?'正在載入說話動態元件，仍可取消。':event.stage==='validating'?'正在核對說話動態與原有素材。':event.stage==='calm-idle'?'正在準備安靜待機的少量眨眼，頭部與背景保持不動。':'正在製作手動說話動態，不與聲音同步。',progress:event.progress};
      for(const name of ['total','completed','frame'] as const)if(event[name]!==undefined){if(!Number.isSafeInteger(event[name])||event[name]<0||event[name]>1000000)throw new Error('Invalid progress count');progress[name]=event[name];}
      if(progress.completed!==undefined&&progress.total!==undefined&&progress.completed>progress.total)throw new Error('Invalid progress range');
      if(event.estimatedRemainingSeconds!==undefined){if(!finite(event.estimatedRemainingSeconds)||event.estimatedRemainingSeconds<0||event.estimatedRemainingSeconds>604800)throw new Error('Invalid ETA');progress.estimatedRemainingSeconds=event.estimatedRemainingSeconds;}
      if(event.stage==='rendering'&&progress.completed!==undefined&&progress.total!==undefined&&progress.total>0){const now=performance.now();if(!rateBaseline||rateBaseline.total!==progress.total||progress.completed<lastRenderCount)rateBaseline={completed:progress.completed,total:progress.total,at:now};const elapsed=(now-rateBaseline.at)/1000,delta=progress.completed-rateBaseline.completed;if(progress.estimatedRemainingSeconds===undefined&&progress.completed>=3&&delta>=2&&elapsed>=2)progress.estimatedRemainingSeconds=(progress.total-progress.completed)*elapsed/delta;lastRenderCount=progress.completed;}else{rateBaseline=undefined;lastRenderCount=0;}
      try{input.onProgress?.(progress);}catch{/* A detached view cannot interrupt owned-child cleanup. */}
     }else if(event.event==='complete'){
      if(event.sourceId!==base.manifest.source.source_id||event.sourceSha256!==base.manifest.source.source_sha256||event.neutralFrameSha256!==base.manifest.neutral_frame_sha256)throw new Error('Completion source binding');
      for(const [key,name]of [['atlasPath','speaking.png'],['manifestPath','speaking.json'],['idleAtlasPath','idle.png'],['idleManifestPath','calm_idle.json'],['evidencePath','evidence.json']])if(typeof event[key!]!=='string'||event[key!].length>32768||!isAbsolute(event[key!])||!same(event[key!],join(output,name!)))throw new Error('Completion output path');
      completion=event;
     }else if(event.event==='failed'){if(typeof event.code!=='string'||event.code.length>160||typeof event.message!=='string'||event.message.length>12000)throw new Error('Invalid failure');stop(job,new SpeakingPreparationError('worker-failed','說話動態未能完成，原有素材保留；請查看診斷資訊後重試。',{cause:clean(event.code+': '+event.message)}));}
     else throw new Error('Unknown JSONL event');
    };
    const consume=(text:string):void=>{pending+=text;let end:number;while((end=pending.indexOf('\n'))>=0){receipt(pending.slice(0,end));pending=pending.slice(end+1);}if(Buffer.byteLength(pending)>MAX_LINE)throw new Error('Oversized partial JSONL');};
    await new Promise<void>((yes,no)=>{
     child.stdout.on('data',(chunk:Buffer)=>{try{stdout+=chunk.length;if(stdout>MAX_STDOUT)throw new Error('stdout limit');consume(decoder.write(chunk));}catch(error){stop(job,new SpeakingPreparationError('invalid-output','說話動態程序的回覆不完整，已停止；原有素材保留。',{cause:clean(error)}));}});
     child.stderr.on('data',(chunk:Buffer)=>{stderr+=chunk.length;job.stderr=(job.stderr+chunk.toString('utf8')).slice(-TAIL);if(stderr>MAX_STDERR)stop(job,new SpeakingPreparationError('worker-failed','說話動態程序回報過多錯誤，已停止；原有素材保留。'));});
     child.once('error',error=>stop(job,new SpeakingPreparationError('worker-failed','無法啟動本機說話動態元件，請檢查完整版本與防毒隔離。',{cause:clean(error)})));
     child.once('close',code=>{if(job.timer)clearTimeout(job.timer);delete job.child;if(code!==null)job.exitCode=code;try{consume(decoder.end());if(pending.trim())receipt(pending);}catch(error){job.failure??=new SpeakingPreparationError('invalid-output','說話動態程序的最後回覆不完整，原有素材保留。',{cause:clean(error)});}if(job.failure)no(job.failure);else if(code!==0||!completion)no(new SpeakingPreparationError('worker-failed','說話動態尚未完成，原有素材保留；可重試。'));else yes();});
    });
    check(job);await normal(output);if(!same(await realpath(output),output)||(await readdir(output)).sort().join(',')!=='calm_idle.json,controls.json,evidence.json,idle.png,neutral-anchor.png,runner-snapshot,speaking.json,speaking.png')badOutput();
    const runnerSnapshot=join(output,'runner-snapshot');await normal(runnerSnapshot);if(!same(await realpath(runnerSnapshot),runnerSnapshot)||(await readdir(runnerSnapshot)).sort().join(',')!=='speaking_math.py,speaking_worker.py')badOutput();const runnerFiles:NamedBytes[]=[];for(const pin of appPins){const bytes=await regular(join(runnerSnapshot,pin.name),2*1024*1024);if(bytes.length!==pin.bytes||hash(bytes)!==pin.sha256)badOutput();runnerFiles.push({name:pin.name,bytes});}
    const idleAtlas=await regular(join(output,'idle.png'),MAX_PNG),calmBytes=await regular(join(output,'calm_idle.json'),MAX_JSON),atlas=await regular(join(output,'speaking.png'),MAX_PNG),addonBytes=await regular(join(output,'speaking.json'),MAX_JSON),evidenceBytes=await regular(join(output,'evidence.json'),MAX_JSON),controlsBytes=await regular(join(output,'controls.json'),MAX_JSON),anchor=await regular(join(output,'neutral-anchor.png'),MAX_PNG);check(job);
    const calm=json(calmBytes),idleShape=pngShape(idleAtlas),addon=json(addonBytes),evidence=json(evidenceBytes),controls=json(controlsBytes),shape=pngShape(atlas),anchorShape=pngShape(anchor),m=base.manifest;
    if(!exact(addon,['schema_version','kind','source','frame','neutral_frame_sha256','base_motion_manifest_sha256','preparation','clip','control'])||addon.schema_version!=='1.0.0'||addon.kind!=='belka-speaking-addon'||!sameJson(addon.source,m.source)||!sameJson(addon.frame,m.frame)||addon.neutral_frame_sha256!==m.neutral_frame_sha256||addon.base_motion_manifest_sha256!==base.manifestSha||!sameJson(addon.preparation,{...m.preparation,recipe_version:CALM_MOTION_RECIPE})||!exact(addon.control,['action','mode','audio_synchronized'])||addon.control.action!=='talk'||addon.control.mode!=='manual-toggle'||addon.control.audio_synchronized!==false)badOutput();
    const clip=addon.clip;if(!exact(clip,['id','file','sha256','frame_count','fps','columns','rows'])||clip.id!=='speaking'||clip.file!=='speaking.png'||clip.sha256!==hash(atlas)||clip.frame_count!==49||clip.fps!==12||clip.columns!==8||clip.rows!==7||shape.width!==2560||shape.height!==1260||anchorShape.width!==320||anchorShape.height!==180)badOutput();
    if(!object(evidence)||evidence.schemaVersion!==1||evidence.status!=='generated-awaiting-visual-review'||evidence.phase!=='generate'||evidence.recipeVersion!==CALM_MOTION_RECIPE||evidence.sourceId!==m.source.source_id||evidence.sourceSha256!==m.source.source_sha256||evidence.baseManifestSha256!==base.manifestSha||evidence.neutralFrameSha256!==m.neutral_frame_sha256||!sameJson(evidence.clip,clip)||evidence.neutralEndpointsAndPaddingVerified!==true||!Number.isSafeInteger(evidence.distinctFrames)||evidence.distinctFrames<8||evidence.distinctFrames>49||!Array.isArray(evidence.frames)||evidence.frames.length!==49||evidence.frames.some((row:any,index:number)=>!object(row)||row.frame!==index)||evidence.frames[0].sharedBaseAnchor!==true||evidence.frames[48].sharedBaseAnchor!==true)badOutput();
    const calibration=evidence.lipCalibration;
    if(!exact(calibration,['method','source','sourceLipRatio','derivedPeakTargetRatio','peakTargetRatio','cap','delta','debugOverride','inputScalarIsActualOutputGap'])||calibration.method!=='source-photo-relative-v1'||calibration.source!=='single-photo-mediapipe-pixel-gap'||!near(calibration.sourceLipRatio,base.sourceLipRatio)||!near(calibration.derivedPeakTargetRatio,base.derivedPeakTargetRatio)||!near(calibration.peakTargetRatio,base.derivedPeakTargetRatio)||calibration.peakTargetRatio>.10||calibration.cap!==.10||calibration.delta!==.04||calibration.debugOverride!==false||calibration.inputScalarIsActualOutputGap!==false||!near(evidence.peakTargetRatio,base.derivedPeakTargetRatio)||evidence.peakTargetRatio>.10)badOutput();
    const provenance=evidence.preparation;if(!object(provenance)||provenance.upstream?.revision!==m.preparation.source_revision||provenance.modelManifestSha256!==m.preparation.model_manifest_sha256||provenance.source?.sha256!==m.source.source_sha256||!sameJson(provenance.source?.size,[m.source.canonical.width,m.source.canonical.height])||provenance.environment?.actualDevice!==config.device||provenance.environment?.requestedDevice!==config.device||!sameJson(evidence.appBoundInputs,appPins)||!object(evidence.corePins)||CORE.some(name=>evidence.corePins[name]!==corePins[name])||!object(evidence.actions)||['GUIOpened','cameraOpened','microphoneOpened','networkUsed','audioSynchronized','runtimeModified'].some(name=>evidence.actions[name]!==false))badOutput();
    const schedule=calm?.blink_schedule_frames;
    if(!exact(calm,['schema_version','kind','source','frame','neutral_frame_sha256','base_motion_manifest_sha256','preparation','clip','control','blink_schedule_frames'])||calm.schema_version!=='1.0.0'||calm.kind!=='belka-calm-idle-addon'||!sameJson(calm.source,m.source)||!sameJson(calm.frame,m.frame)||calm.neutral_frame_sha256!==m.neutral_frame_sha256||calm.base_motion_manifest_sha256!==base.manifestSha||!sameJson(calm.preparation,{...m.preparation,recipe_version:'lp-calm-idle-v1'})||!sameJson(calm.control,{action:'idle',mode:'still-with-sparse-blinks',automatic_head_motion:false,automatic_gaze:false,automatic_body_motion:false,neural_eye_states:3})||!Array.isArray(schedule)||schedule.length!==2||schedule.some((frame:any)=>!Number.isInteger(frame)||frame<1||frame>189)||schedule[1]<=schedule[0]+2||Math.abs((schedule[1]-schedule[0])-(192-(schedule[1]-schedule[0])))<12)badOutput();
    const idleClip=calm.clip;if(!exact(idleClip,['id','file','sha256','frame_count','fps','columns','rows'])||idleClip.id!=='idle'||idleClip.file!=='idle.png'||idleClip.sha256!==hash(idleAtlas)||idleClip.frame_count!==193||idleClip.fps!==12||idleClip.columns!==8||idleClip.rows!==25||idleShape.width!==2560||idleShape.height!==4500)badOutput();
    const expectedBlinks=schedule.flatMap((frame:number)=>[.25,1,.55].map((eyeClosure,index)=>({frame:frame+index,eyeClosure}))),calmEvidence=evidence.calmIdle;
    if(!object(calmEvidence)||calmEvidence.recipeVersion!=='lp-calm-idle-v1'||!sameJson(calmEvidence.clip,idleClip)||!sameJson(calmEvidence.blinkScheduleFrames,schedule)||!sameJson(calmEvidence.nonNeutralFrames,expectedBlinks)||calmEvidence.anchorCopyFrames!==187||calmEvidence.neuralEyeRenderCalls!==3||calmEvidence.outsideEyeMaskBitIdentical!==true||calmEvidence.allHeadBodyGazeControlsZero!==true||!HASH.test(calmEvidence.eyeMaskRawSha256)||!Array.isArray(calmEvidence.eyeOnlyFrames)||calmEvidence.eyeOnlyFrames.length!==3||calmEvidence.eyeOnlyFrames.some((row:any,index:number)=>!object(row)||row.closure!==[.25,1,.55][index]||!HASH.test(row.rgbaSha256)||!finite(row.neuralRenderSeconds)||row.neuralRenderSeconds<0)||!Array.isArray(calmEvidence.eyeRegions)||calmEvidence.eyeRegions.length!==2||calmEvidence.eyeRegions.some((box:any)=>!Array.isArray(box)||box.length!==4||box.some((value:any)=>!Number.isInteger(value))||box[0]<0||box[1]<0||box[2]>320||box[3]>180||box[2]<=box[0]||box[3]<=box[1]))badOutput();
    if(!Array.isArray(controls)||controls.length!==49||controls.some((row:any,index:number)=>!object(row)||row.frame!==index||row.audioSynchronized!==false||!finite(row.lipTargetRatio)||row.lipTargetRatio<base.sourceLipRatio-1e-7||row.lipTargetRatio>base.derivedPeakTargetRatio+1e-7||row.lipTargetRatio>.10||!finite(row.eyeClosure)||row.eyeClosure<0||row.eyeClosure>1||['smile','wink','eyebrow','pitchDegrees','yawDegrees','rollDegrees','eyeballX','eyeballY','bodyMotion'].some(name=>row[name]!==0)||!sameJson(evidence.frames[index].control,row)))badOutput();
    if(!near(controls[0].lipTargetRatio,base.sourceLipRatio)||!near(controls[48].lipTargetRatio,base.sourceLipRatio)||evidence.frames.some((row:any,index:number)=>index!==0&&index!==48&&(!near(row.lipSourceRatio,base.sourceLipRatio)||!near(row.lipTargetRatio,controls[index].lipTargetRatio))))badOutput();
    for(const item of [{name:'speaking.png',bytes:atlas},{name:'speaking.json',bytes:addonBytes},{name:'evidence.json',bytes:evidenceBytes},{name:'controls.json',bytes:controlsBytes},{name:'neutral-anchor.png',bytes:anchor},{name:'idle.png',bytes:idleAtlas},{name:'calm_idle.json',bytes:calmBytes}])remember('output/'+item.name,item.bytes);
    for(const file of runnerFiles)remember('output/runner-snapshot/'+file.name,file.bytes);
    await cleanup(ownedRoot,folder,expected,false);check(job);
    const merged:MotionManifest={...m,preparation:{...m.preparation,recipe_version:CALM_MOTION_RECIPE},clips:[...m.clips.map(baseClip=>baseClip.id==='idle'?idleClip as MotionClipManifest:baseClip),clip as MotionClipManifest]};result=base.files.map(file=>file.name==='motion.json'?{name:file.name,bytes:new TextEncoder().encode(JSON.stringify(merged,null,2)+'\n')}:file.name==='idle.png'?{name:file.name,bytes:idleAtlas}:file);result.push({name:'speaking.png',bytes:atlas});check(job);
   }catch(error){const sourceError=job.failure??error;failure=sourceError instanceof SpeakingPreparationError?sourceError:new SpeakingPreparationError('invalid-output','無法核對說話動態結果，原照片與原有素材均已保留；請查看診斷資訊後重試。',{cause:clean(sourceError)});}
   finally{
    clearTimeout(deadline);if(job.timer)clearTimeout(job.timer);
    if(folder&&ownedRoot)try{await cleanup(ownedRoot,folder,expected);}catch(error){cleanupWarning=clean(error);}
    if(failure||cleanupWarning)try{await normal(paths.workRoot);const diagnostic={schemaVersion:1,at:new Date().toISOString(),sourceId:base.manifest.source.source_id,sourceSha256:base.manifest.source.source_sha256,jobFolder:folder,cleanupPreserved:Boolean(cleanupWarning),cleanupWarning,error:failure?{code:failure.code,message:failure.message,details:failure.details}:undefined,stderr:clean(job.stderr,TAIL),exitCode:job.exitCode};const bytes=Buffer.from(JSON.stringify(diagnostic,null,2)+'\n');if(bytes.length<=MAX_JSON)await writeFile(join(paths.workRoot,'speaking-diagnostic-'+randomUUID()+'.json'),bytes,{flag:'wx'});}catch{/* Diagnostics never overwrite unknown files or expose raw paths in product errors. */}
    input.signal?.removeEventListener('abort',abort);if(job.failure&&!failure)failure=job.failure;
    if(failure)failure=new SpeakingPreparationError(failure.code,failure.message,{...failure.details,...(job.stderr?{stderr:clean(job.stderr,TAIL)}:{}),...(job.exitCode===undefined?{}:{exitCode:job.exitCode}),...(folder?{jobFolder:folder}:{})});
    if(current===job)current=undefined;job.finish();
   }
   if(failure)throw failure;if(!result)return badOutput();return result;
  }
 };
}
