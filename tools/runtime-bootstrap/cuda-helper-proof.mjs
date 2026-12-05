/** Independent proof of the exact production CUDA helper. No model loads, downloads, media or copied environment. */
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {build,version as esbuildVersion} from 'esbuild';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const HELPER_SHA='1ad04563795003f78744b9bd124b5f54767b0b17ef7032b4b2524e4769260da9';
const GPU_MANIFEST_SHA='b26bb930b705eea9d8bac2a864b89f9b6feee85176dced5dbd7c642b72afcb00';
const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
async function noLinks(filename){const actual=path.resolve(filename),parent=path.dirname(actual);if(parent!==actual)await noLinks(parent);const entry=await fs.lstat(actual);if(entry.isSymbolicLink())throw new Error('Reparse/junction path refused');}
const source=path.join(root,'apps/desktop/acceleration.ts'),sourceBytes=await fs.readFile(source);
if(sha(sourceBytes)!==HELPER_SHA)throw new Error('Production acceleration helper differs from the root-confirmed SHA');
if(process.argv[2]==='--check'){
 console.log(JSON.stringify({status:'PASS-source-check',execute:false,helperSha256:HELPER_SHA,gpuManifestSha256:GPU_MANIFEST_SHA,action:'Exact production probeCudaRuntime against the new Python311 CUDA runtime; only one small CUDA tensor; run after benchmark completion'}));
}else{
 const args=process.argv.slice(2);if(args.length!==3||args[0]!=='--runtime'||args[2]!=='--execute'||!path.isAbsolute(args[1]))throw new Error('Use --runtime <exact new GPU runtime root> --execute after the GPU196 benchmark finishes');
 const runtime=path.resolve(args[1]),allowedParent=path.join(root,'.cache/gpu-runtime-proof/components');
 if(path.dirname(runtime)!==allowedParent||path.basename(runtime)!=='runtime-'+GPU_MANIFEST_SHA.slice(0,24))throw new Error('Only the newly installed isolated GPU proof runtime is allowed');
 await noLinks(runtime);const python=path.join(runtime,'python/python.exe'),readyPath=path.join(runtime,'COMPONENT-READY.json'),fullPath=path.join(runtime,'RUNTIME.json');for(const file of [python,readyPath,fullPath])await noLinks(file);
 const readyBytes=await fs.readFile(readyPath);if(readyBytes.length>65536)throw new Error('Oversized GPU readiness receipt');const ready=JSON.parse(readyBytes),fullBytes=await fs.readFile(fullPath);
 if(ready.schemaVersion!==1||ready.status!=='ready'||ready.manifestSha256!==GPU_MANIFEST_SHA||ready.runtimeId!=='belka-motion-cuda118-win32-x64-v1'||ready.verification?.actualDevice!=='cuda'||ready.verification?.cudaAvailable!==true||ready.runtimeReceiptSha256!==sha(fullBytes)||ready.runtimeReceiptBytes!==fullBytes.length)throw new Error('The exact verified GPU installation receipt is required');
 const out=path.join(root,'artifacts/local/runtime-cuda-proof','production-helper-'+new Date().toISOString().replace(/[:.]/g,'-')+'-'+crypto.randomBytes(4).toString('hex'));
 await fs.mkdir(out,{recursive:false});const tempRoot=path.join(out,'probe-temp'),diagnosticsRoot=path.join(out,'diagnostics');
 const evidence={schemaVersion:1,status:'running',startedAtUtc:new Date().toISOString(),runtime,python,helperSource:source,helperSha256:HELPER_SHA,gpuManifestSha256:GPU_MANIFEST_SHA,readySha256:sha(readyBytes),fullReceiptSha256:sha(fullBytes),tempRoot,diagnosticsRoot,boundaries:{modelLoaded:false,modelCopied:false,runtimeCopied:false,download:false,camera:false,productUI:false,probe:'production helper imports torch and computes tensor([1,2], device=cuda).sum only; not a196-frame inference benchmark'}};
 const checkpoint=()=>fs.writeFile(path.join(out,'evidence.json'),JSON.stringify(evidence,null,2)+'\n');
 try{
  const compiled=await build({entryPoints:[source],outfile:'acceleration.mjs',write:false,bundle:true,platform:'node',format:'esm',packages:'external'}),moduleBytes=compiled.outputFiles[0].contents,modulePath=path.join(out,'acceleration.mjs');await fs.writeFile(modulePath,moduleBytes,{flag:'wx'});evidence.compilation={esbuildVersion,modulePath,bytes:moduleBytes.length,sha256:sha(moduleBytes)};
  const {probeCudaRuntime}=await import(pathToFileURL(modulePath).href);console.log(JSON.stringify({event:'production-helper-probe-started',runtime,out}));const started=performance.now();
  evidence.result=await probeCudaRuntime(python,{expectedCudaBuild:'11.8',tempRoot,diagnosticsRoot});evidence.elapsedSeconds=(performance.now()-started)/1000;
  if(evidence.result.available!==true||evidence.result.torchCudaBuild!=='11.8'||evidence.result.cudaTensorProbe!=='PASS')throw new Error('Production helper did not confirm the CUDA kernel');
  evidence.unchanged={helper:sha(await fs.readFile(source))===HELPER_SHA,ready:sha(await fs.readFile(readyPath))===evidence.readySha256,fullReceipt:sha(await fs.readFile(fullPath))===evidence.fullReceiptSha256};if(Object.values(evidence.unchanged).some(value=>!value))throw new Error('A pinned source/receipt changed during the helper proof');evidence.status='PASS';
 }catch(error){evidence.status='FAIL';evidence.error=String(error.stack??error);if(error.details)evidence.details=error.details;process.exitCode=1;}
 evidence.finishedAtUtc=new Date().toISOString();await checkpoint();console.log(JSON.stringify({status:evidence.status,evidence:path.join(out,'evidence.json'),result:evidence.result,error:evidence.error}));
}