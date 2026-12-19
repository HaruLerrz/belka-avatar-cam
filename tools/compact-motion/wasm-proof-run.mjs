/** Tiny ONNX graphs on ORT Web's WASM CPU backend in Node; no Electron or product imports. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const here=path.dirname(fileURLToPath(import.meta.url)),root=path.resolve(here,'../..');
const argv=process.argv.slice(2),options={};
for(let i=0;i<argv.length;i+=2){assert(['--graphs','--out'].includes(argv[i])&&argv[i+1],'Usage: node tools/compact-motion/wasm-proof-run.mjs [--graphs DIR] [--out NEWDIR]');options[argv[i]]=argv[i+1];}
const graphs=path.resolve(options['--graphs']??path.join(root,'artifacts/local/compact-motion/tinygraph-inputs-v1'));
const out=path.resolve(options['--out']??path.join(root,'artifacts/local/compact-motion/wasm-proof',new Date().toISOString().replace(/[:.]/g,'-')));
const isWithin=(candidate,base)=>{const relative=path.relative(base,candidate);return relative!==''&&!relative.startsWith('..'+path.sep)&&relative!=='..'&&!path.isAbsolute(relative);};
assert(isWithin(graphs,path.join(root,'artifacts/local/compact-motion')),'Tiny graph directory must stay within local compact-motion artifacts');
assert(isWithin(out,path.join(root,'artifacts/local/compact-motion/wasm-proof')),'Evidence directory must stay within local WASM proof artifacts');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const evidence={schemaVersion:1,status:'running',kind:'tiny-onnx-opset20-wasm-cpu-numeric-proof',startedAt:new Date().toISOString(),host:{platform:process.platform,arch:process.arch,node:process.version},graphsDirectory:graphs,outputDirectory:out,checks:[],cases:[],networkAttempts:[],
 boundaries:{productMainLoaded:false,productAppLaunched:false,electronLaunched:false,visibleWindows:false,desktopInput:false,physicalCameraOpened:false,virtualCameraOpened:false,microphoneOpened:false,meetingAppOpened:false,networkInference:false,modelConversion:false,largeModelLoaded:false,cudaRequired:false,gpuRequired:false,executionProviders:['wasm'],numThreads:1,graphOptimizationLevel:'disabled',runtimeCopied:false}};
let created=false;
function check(name,condition,details={}){evidence.checks.push({name,passed:Boolean(condition),...details});assert(condition,name);}
function boundedTensor(value,name){assert(value?.dtype==='float32'&&Array.isArray(value.shape)&&value.shape.length<=8&&value.shape.every(x=>Number.isInteger(x)&&x>=1),name+' invalid float32 tensor descriptor');const count=value.shape.reduce((a,b)=>a*b,1);assert(count<=50000&&Array.isArray(value.data)&&value.data.length===count&&value.data.every(Number.isFinite),name+' tensor data bound/count');return new Float32Array(value.data);}
function compare(actual,expected,atol,rtol){assert(actual.length===expected.length,'Tensor length mismatch');let maxAbs=0,maxRel=0,squared=0,violations=0;const firstViolations=[];for(let i=0;i<actual.length;i++){const abs=Math.abs(actual[i]-expected[i]),rel=abs/Math.max(1e-12,Math.abs(expected[i]));maxAbs=Math.max(maxAbs,abs);maxRel=Math.max(maxRel,rel);squared+=abs*abs;if(!Number.isFinite(actual[i])||abs>atol+rtol*Math.abs(expected[i])){violations++;if(firstViolations.length<8)firstViolations.push({index:i,actual:actual[i],expected:expected[i],abs});}}return{elements:actual.length,maxAbs,maxRel,rmse:Math.sqrt(squared/actual.length),violations,firstViolations,atol,rtol};}
async function main(){
 await mkdir(path.dirname(out),{recursive:true});await mkdir(out);created=true;
 const artifactManifestBytes=await readFile(path.join(here,'wasm-proof-artifacts.json')),artifactManifest=JSON.parse(artifactManifestBytes),cache=path.resolve(root,artifactManifest.cache);
 assert(isWithin(cache,path.join(root,'.cache/compact-motion-wasm')),'Unexpected runtime cache');
 let cacheTotal=0;for(const name of await readdir(cache)){const s=await stat(path.join(cache,name));assert(s.isFile(),'Cache must contain only flat files');cacheTotal+=s.size;}
 check('Single runtime cache stays below approved hard cap',cacheTotal<=artifactManifest.downloadLimitBytes,{cacheTotalBytes:cacheTotal,hardLimitBytes:artifactManifest.downloadLimitBytes});
 evidence.runtime={package:artifactManifest.package,version:artifactManifest.version,cache,manifestSha256:sha(artifactManifestBytes),files:[]};
 for(const item of artifactManifest.files){const bytes=await readFile(path.join(cache,item.name));check('Fixed runtime artifact: '+item.name,bytes.length===item.bytes&&sha(bytes)===item.sha256);evidence.runtime.files.push({...item,actualBytes:bytes.length,actualSha256:sha(bytes)});}
 const manifestFile=path.join(graphs,'manifest.json'),manifestBytes=await readFile(manifestFile);check('Tiny graph manifest stays below 1 MB',manifestBytes.length<=1000000,{bytes:manifestBytes.length});
 const manifest=JSON.parse(manifestBytes);assert(Array.isArray(manifest.cases)&&manifest.cases.length>=2&&manifest.cases.length<=8,'Two to eight tiny cases required');
 evidence.inputs={manifest:path.relative(root,manifestFile),sha256:sha(manifestBytes),provenance:manifest.provenance??manifest.reference??null};
 await writeFile(path.join(out,'inputs-manifest.json'),manifestBytes);
 // The runtime and loader are pinned local files. Any accidental HTTP/data fetch is an error.
 globalThis.fetch=async(input)=>{evidence.networkAttempts.push(String(input));throw new Error('Tiny WASM proof forbids network fetch: '+String(input));};
 if(globalThis.WebSocket)globalThis.WebSocket=class{constructor(url){evidence.networkAttempts.push(String(url));throw new Error('Tiny WASM proof forbids WebSocket');}};
 const ort=await import(pathToFileURL(path.join(cache,'ort.wasm.min.mjs')).href);
 ort.env.wasm.numThreads=1;ort.env.wasm.proxy=false;ort.env.wasm.wasmPaths={mjs:pathToFileURL(path.join(cache,'ort-wasm-simd-threaded.mjs')).href};
 ort.env.wasm.wasmBinary=new Uint8Array(await readFile(path.join(cache,'ort-wasm-simd-threaded.wasm')));ort.env.logLevel='warning';
 evidence.runtime.loadedVersions={...ort.env.versions};
 let graphBytes=0;
 for(const entry of manifest.cases){
  assert(typeof entry.name==='string'&&typeof entry.modelFile==='string'&&path.basename(entry.modelFile)===entry.modelFile&&entry.modelFile.endsWith('.onnx'),'Flat tiny ONNX model path required');
  const model=await readFile(path.join(graphs,entry.modelFile));graphBytes+=model.length;assert(model.length<=250000&&graphBytes+manifestBytes.length<=1000000,'Tiny graphs and data exceed 1 MB');
  const feeds={};for(const[name,value]of Object.entries(entry.feeds??{}))feeds[name]=new ort.Tensor('float32',boundedTensor(value,entry.name+'/'+name),value.shape);
  assert(Object.keys(feeds).length>=1&&Object.keys(entry.expected??{}).length>=1,'Inputs and expected outputs required');
  const atol=entry.atol??1e-6,rtol=entry.rtol??1e-5;assert(Number.isFinite(atol)&&atol>=0&&atol<=.0001&&Number.isFinite(rtol)&&rtol>=0&&rtol<=.001,'Bounded tolerances required');
  let session;const result={name:entry.name,modelFile:entry.modelFile,modelBytes:model.length,modelSha256:sha(model),executionProviders:['wasm'],outputs:{},status:'running'};evidence.cases.push(result);
  try{
   const started=performance.now();session=await ort.InferenceSession.create(new Uint8Array(model),{executionProviders:['wasm'],graphOptimizationLevel:'disabled'});result.sessionCreationMs=performance.now()-started;result.inputNames=[...session.inputNames];result.outputNames=[...session.outputNames];
   const runStart=performance.now(),outputs=await session.run(feeds);result.runMs=performance.now()-runStart;
   for(const[name,expected]of Object.entries(entry.expected)){
    const tensor=outputs[name];assert(tensor,'Missing output '+name);const reference=boundedTensor(expected,entry.name+'/'+name+'/expected');
    check(entry.name+' '+name+' output type and shape',tensor.type==='float32'&&JSON.stringify(tensor.dims)===JSON.stringify(expected.shape),{type:tensor.type,shape:tensor.dims,expectedShape:expected.shape});
    const comparison=compare(tensor.data,reference,atol,rtol);result.outputs[name]={shape:[...tensor.dims],dtype:tensor.type,...comparison,actual:[...tensor.data]};check(entry.name+' '+name+' matches actual PyTorch CPU reference',comparison.violations===0,comparison);
   }
   result.status='passed';
  }finally{if(session)await session.release();}
 }
 check('WASM cases made zero network requests',evidence.networkAttempts.length===0);
 check('Both GridSample and Conv3D were numerically exercised',evidence.cases.some(entry=>/grid/i.test(entry.name))&&evidence.cases.some(entry=>/conv/i.test(entry.name)),{caseNames:evidence.cases.map(entry=>entry.name)});
 evidence.sourceFiles=[];for(const name of ['wasm-proof-artifacts.json','wasm-proof-download.py','wasm-proof-run.mjs']){const bytes=await readFile(path.join(here,name));evidence.sourceFiles.push({file:'tools/compact-motion/'+name,sha256:sha(bytes),bytes:bytes.length});}
 evidence.status='passed';evidence.finishedAt=new Date().toISOString();evidence.limitations=['This numerically checks deliberately tiny standard ONNX opset20 graphs on ORT Web WASM CPU in Node, not the LivePortrait graph, INT8 quality, browser/WKWebView/WebView2 integration, CPU throughput, OS camera or meeting receiver.','No NVIDIA/CUDA or GPU provider is selected. Node WASM is single-threaded; browser cross-origin isolation and browser-specific behavior require separate proof.','Session creation and run timings are diagnostic only, not a warmed-up benchmark.','PyTorch reference is generated separately; inputs and outputs are frozen in the copied small manifest, and model files are referenced by SHA without copying runtime or model binaries.'];
}
try{await main();}catch(error){evidence.status='failed';evidence.error=String(error.stack??error);process.exitCode=1;}finally{if(created)await writeFile(path.join(out,'evidence.json'),JSON.stringify(evidence,null,2)+'\n');console.log(JSON.stringify({status:evidence.status,checks:evidence.checks.length,failed:evidence.checks.filter(row=>!row.passed),evidence:created?path.join(out,'evidence.json'):null,error:evidence.error}));}
