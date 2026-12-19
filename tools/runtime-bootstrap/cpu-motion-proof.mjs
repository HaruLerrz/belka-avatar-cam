/** Real CPU bank using the exact on-demand-installed runtime. No camera or network. */
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {unzipSync} from 'fflate';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const runtimeEvidence=process.argv[2];
if(!runtimeEvidence||!path.isAbsolute(runtimeEvidence))throw new Error('Pass the absolute successful real-cache-proof evidence.json');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const inside=(parent,child)=>{const r=path.relative(parent,child);return r&&r!=='..'&&!r.startsWith('..'+path.sep)&&!path.isAbsolute(r);};
if(!inside(path.join(root,'.cache','ri-proof-4b8f21c6'),path.resolve(runtimeEvidence)))throw new Error('Expected this dedicated first-run proof only');
const installed=JSON.parse(await fs.readFile(runtimeEvidence,'utf8'));
if(installed.status!=='PASS'||!installed.runtimePaths)throw new Error('Actual component installation must pass before neural evaluation');
const stamp=new Date().toISOString().replace(/[:.]/g,'-'),id=crypto.randomBytes(5).toString('hex');
const out=path.join(root,'artifacts/local/neutral-motion-proof','cpu-first-run-'+stamp),work=path.join(root,'.cache','cpu-motion-proof-'+id);
await fs.mkdir(out);await fs.mkdir(work);
const report={schemaVersion:1,status:'running',started:new Date().toISOString(),scope:'Production createMotionPreparation with public source, real newly installed Python/CPU Torch/models. No app UI/camera/meeting receiver.',runtimeEvidence,runtimeEvidenceSha256:sha(await fs.readFile(runtimeEvidence)),sourceFiles:[],progressEvents:0,requestedDevice:'cpu',work,bankDirectory:path.join(out,'bank')};
async function checkpoint(){await fs.writeFile(path.join(out,'evidence.json'),JSON.stringify(report,null,2)+'\n');}
const runtime=installed.runtimePaths;
for(const target of [runtime.pythonPath,runtime.scriptPath,runtime.sourceRoot,runtime.modelsRoot])if(!inside(path.join(root,'.cache','ri-proof-4b8f21c6','components'),target))throw new Error('Runtime escaped the dedicated installed proof root');
for(const file of ['apps/desktop/motion-preparation.ts',...['bank.py','proof.py','neutral_math.py','bank_math.py','render_core.py'].map(name=>'tools/offline-neutral-motion/'+name)])report.sourceFiles.push({file,sha256:sha(await fs.readFile(path.join(root,file)))});
const moduleFile=path.join(work,'motion-preparation.mjs');
await build({entryPoints:[path.join(root,'apps/desktop/motion-preparation.ts')],outfile:moduleFile,bundle:true,platform:'node',format:'esm',packages:'external'});
const {createMotionPreparation}=await import(pathToFileURL(moduleFile).href);
const worker=createMotionPreparation({...runtime,workRoot:work,device:'cpu',keepJobFiles:true});
const sourceRoot=path.join(root,'artifacts/local/neutral-motion-proof/source-neutral-8499301'),png=await fs.readFile(path.join(sourceRoot,'canonical-neutral.png'));
const landmarks=JSON.parse(await fs.readFile(path.join(sourceRoot,'landmarks.json'),'utf8'));
const expectedSha='289c5d371b02260e9316e76cb332b9bf8cbeab3457f22ce0ebf2e8a3200f6d4f';
if(sha(png)!==expectedSha||landmarks.landmarks.length!==478)throw new Error('Public evaluation source changed');
report.sourceSha256=expectedSha;await checkpoint();
let lastLog=0;
const progressFile=path.join(out,'progress.jsonl');
try{
 const files=await worker.prepare({png:new Uint8Array(png),landmarks:landmarks.landmarks,sourceId:'neutral-public-cpu-first-run',sourceSha256:expectedSha,onProgress:value=>{
  report.progressEvents++;report.lastProgress=value;
  fs.appendFile(progressFile,JSON.stringify({at:new Date().toISOString(),...value})+'\n').catch(()=>{});
  if(Date.now()-lastLog>10000||value.stage!=='rendering'){lastLog=Date.now();console.log(JSON.stringify({evidence:path.join(out,'evidence.json'),...value}));void checkpoint();}
 }});
 if(files.length!==1||files[0].name!=='motion.zip')throw new Error('Unexpected production bank result');
 const zip=files[0].bytes,members=unzipSync(zip),names=Object.keys(members).sort(),expected=['idle.png','look-left.png','look-right.png','motion.json','nod.png','source.png'];
 if(JSON.stringify(names)!==JSON.stringify(expected)||zip.length>32*1024*1024)throw new Error('Six-file production contract violated');
 const manifest=JSON.parse(new TextDecoder().decode(members['motion.json']));
 if(manifest.source.source_sha256!==expectedSha||manifest.preparation.recipe_version!=='lp-neutral-bank-v2b'||manifest.clips.reduce((n,c)=>n+c.frame_count,0)!==196)throw new Error('Wrong source, recipe or frame count');
 const jobs=(await fs.readdir(work)).filter(name=>name.startsWith('motion-job-'));
 if(jobs.length!==1)throw new Error('Unexpected owned job directory count');
 const workerEvidence=JSON.parse(await fs.readFile(path.join(work,jobs[0],'output','evidence.json'),'utf8'));
 if(workerEvidence.preparation.environment.actualDevice!=='cpu'||workerEvidence.preparation.environment.requestedDevice!=='cpu'||workerEvidence.preparation.sourceCache.device!=='cpu'||workerEvidence.renderSummary.storedFrames!==196)throw new Error('The full bank did not use CPU');
 await fs.mkdir(report.bankDirectory);
 for(const [name,bytes]of Object.entries(members))await fs.writeFile(path.join(report.bankDirectory,name),bytes,{flag:'wx'});
 await fs.writeFile(path.join(out,'motion.zip'),zip,{flag:'wx'});
 await fs.writeFile(path.join(out,'worker-evidence.json'),JSON.stringify(workerEvidence,null,2)+'\n',{flag:'wx'});
 report.package={bytes:zip.length,sha256:sha(zip),members:names};report.neural={environment:workerEvidence.preparation.environment,sourceCache:workerEvidence.preparation.sourceCache,renderSummary:workerEvidence.renderSummary,processSeconds:workerEvidence.totalProcessSeconds,memory:workerEvidence.preparation.memory};
 for(const pin of report.sourceFiles)if(sha(await fs.readFile(path.join(root,pin.file)))!==pin.sha256)throw new Error('Production source changed during the full CPU job');
 // Only this invocation's unique cache folder; refuse links or oversized/unknown trees.
 const full=await fs.realpath(work);if(full!==path.resolve(work)||path.dirname(full)!==path.join(root,'.cache')||!/^cpu-motion-proof-[a-f0-9]{10}$/.test(path.basename(full)))throw new Error('Unsafe work cleanup root');
 let bytes=0,count=0;const stack=[full];while(stack.length){const parent=stack.pop(),info=await fs.lstat(parent);if(info.isSymbolicLink())throw new Error('Reparse cleanup refused');for(const name of await fs.readdir(parent)){const child=path.join(parent,name),stat=await fs.lstat(child);if(stat.isSymbolicLink()||!inside(full,child)||++count>3000)throw new Error('Unsafe work entry');if(stat.isDirectory())stack.push(child);else if(stat.isFile()){bytes+=stat.size;if(bytes>150*1024*1024)throw new Error('Work folder exceeded its 150 MiB bound');}else throw new Error('Unknown work entry');}}
 await fs.rm(full,{recursive:true,force:false});report.cleanup={removedOwnWork:true,bytes,entries:count};report.status='PASS-generated-awaiting-renderer-and-visual-review';report.finished=new Date().toISOString();await checkpoint();console.log(JSON.stringify({status:report.status,evidence:path.join(out,'evidence.json'),bank:report.bankDirectory,neural:report.neural,package:report.package}));
}catch(error){await worker.cancel().catch(()=>{});report.status='FAIL';report.error={message:error.message,code:error.code,details:error.details};report.finished=new Date().toISOString();await checkpoint();console.error(JSON.stringify(report.error));process.exitCode=1;}