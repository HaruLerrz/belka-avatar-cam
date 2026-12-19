import type { ChildProcess, SpawnOptions } from 'node:child_process';

export interface ComponentPlan {
  runtimeId: string; target: 'win32-x64' | 'darwin-arm64' | 'darwin-x64'; manifestSha256: string;
  downloadBytes: number; expandedBytes: number; peakDiskBytes: number; sources: string[];
  /** This is a one-time local CPU preparation component; the application ZIP size is separate. */
  ready: boolean; reusedDeveloperRuntime: boolean;
  /** Optional honest disclosure when target-OS expansion has not yet been measured. */
  expandedBytesIsUpperBound?: boolean; peakIsUpperBound?: boolean; diskEstimateBasis?: string;
}
export interface ComponentRuntimePaths {
  root: string; pythonPath: string; scriptPath: string; sourceRoot: string; sourceReceipt: string;
  modelsRoot: string; modelsReceipt: string;
  /** Optional shared-runtime camera helper; no second Python installation. */
  cameraHelperPath?: string;
}
export interface ComponentProgress {
  phase: string; message: string; completedBytes?: number; totalBytes?: number;
  completedFiles?: number; totalFiles?: number;
}
export interface ComponentStatus { ready: boolean; paths?: ComponentRuntimePaths; origin?: 'installed' | 'developer'; reason?: string }
export interface ComponentArtifact { name: string; url: string; sha256: string; size: number }
export interface ComponentInstallationConfig {
  /** All paths come from trusted main-process configuration, never renderer IPC. */
  componentsRoot: string; manifestPath: string; installerPath: string; bundledRoot: string;
  developerRuntimeRoot?: string; timeoutMs?: number;
  mode?: 'cpu' | 'cuda';
  /** Trusted verified CPU runtimes/download caches, used only by the separate GPU installer. */
  reuseRoots?: () => Promise<readonly string[]>;
  diagnosticsRoot?: string;
  /** Entire CPU import/probe phase, beginning at its first startup progress event. */
  startupTimeoutMs?: number;
  /** Small local test fixtures can inject transport/process boundaries without downloading real components. */
  openDownload?: (artifact: ComponentArtifact, signal: AbortSignal) => Promise<{ chunks: AsyncIterable<Uint8Array>; contentLength?: number; finalUrl?: string }>;
  spawnWorker?: (pythonPath: string, args: readonly string[], options: SpawnOptions) => ChildProcess;
  freeDiskBytes?: (root: string) => Promise<number>;
}
export interface ComponentInstallation {
  plan(): Promise<ComponentPlan>; installedReady(): Promise<ComponentStatus>;
  install(input?: { onProgress?: (progress: ComponentProgress) => void; signal?: AbortSignal }): Promise<ComponentRuntimePaths>;
  cancel(): Promise<void>;
}
export class ComponentInstallationError extends Error {
  constructor(readonly code: 'invalid-manifest' | 'unavailable' | 'busy' | 'cancelled' | 'timeout' | 'download-failed' | 'invalid-archive' | 'worker-failed' | 'invalid-output' | 'insufficient-space', message: string, readonly details?: { stderr?: string; exitCode?: number; stage?:string; causeCode?:string; retrySuggestion?:string; category?:'network'|'timeout'|'disk-space'|'checksum'|'permission'|'path'|'other'; cause?:string }) { super(message); this.name = 'ComponentInstallationError'; }
}


import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { copyFile, link, lstat, mkdir, open, readFile, realpath, rename, rm, stat, statfs, unlink, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { createGunzip } from 'node:zlib';

interface BundledFile { bundlePath: string; targetPath: string; size: number; sha256: string; phase: 'bootstrap' | 'install' }
interface RuntimeManifest {
  schemaVersion: 1; runtimeId: string; target: 'win32-x64'; python: ComponentArtifact;
  wheels: ComponentArtifact[]; models: ComponentArtifact[]; bundledFiles: BundledFile[];
  installer: { bundlePath: string; size: number; sha256: string };
  requiredFiles: { path: string; size: number }[];
  sizes: { downloadBytes: number; expandedBytes: number; peakDiskBytes: number };
  limits: { bootstrapExpandedBytes: number; bootstrapEntries: number };
  modeExpected?: { device: 'cuda'; torchCudaBuild: string };
  bootstrapFiles?: { path:string; size:number; sha256:string }[];
  baseInstaller?: { bundlePath:string; size:number; sha256:string };
}
interface Loaded { manifest: RuntimeManifest; sha256: string; pending: string; final: string; cache: string }
interface Job {
  abort: AbortController; failure?: ComponentInstallationError; child?: ChildProcess;
  finished: Promise<void>; finish(): void; killTimer?: ReturnType<typeof setTimeout>;
  stage:string;events:{at:string;stage:string;message:string}[];stderrTail?:string;diagnosticError?:ComponentInstallationError;lastDownloadName?:string;
}
const MAX_TIMEOUT = 6 * 60 * 60 * 1000, DEFAULT_TIMEOUT = 90 * 60 * 1000, DEFAULT_STARTUP_TIMEOUT = 120000;
const MAX_LINE = 16384, MAX_STDOUT = 4 * 1024 * 1024, MAX_STDERR = 8 * 1024 * 1024;
const READY = 'COMPONENT-READY.json', POINTER = 'CURRENT.json';
const DEV_RECEIPT_SHA = '578ef0aebaa4ad61da03df03a0ea1afbca2408238ebb5ebf5e35941e97e9842d';
const MODEL_PATHS = ['appearance_feature_extractor.pth','motion_extractor.pth','warping_module.pth','spade_generator.pth'].map(name=>'models/liveportrait/base_models/'+name)
  .concat('models/liveportrait/retargeting_models/stitching_retargeting_module.pth');
const KNOWN_PATHS = ['python/python.exe','python/Lib/site-packages/torch/lib/torch_cpu.dll','source/src/live_portrait_wrapper.py',
  'source/src/config/models.yaml','source-receipt.json','models-receipt.json','tools/bank.py','tools/bank_math.py','tools/neutral_math.py','tools/proof.py','tools/render_core.py',...MODEL_PATHS];
const inside = (parent: string, child: string): boolean => { const part=relative(parent,child);return Boolean(part)&&part!=='..'&&!part.startsWith('..'+sep)&&!isAbsolute(part); };
// Existing installations are keyed by the hash of the runtime manifest.
// Translate messages from the pinned workers without changing that identity.
const runtimeNotices: ReadonlyArray<readonly [string, string, string]> = [
  ['下載元件SHA不符', '執行任何下載內容。', '下載檔案的校驗碼不符，已停止安裝。請重新下載元件。'],
  ['固定CPU共用安裝器SHA不符', '執行。', '共用安裝程式的校驗碼不符，已停止安裝。請重新取得完整的主程式。'],
  ['CUDA', '成功。', '無法啟用 CUDA，沒有切換至 CPU。請檢查 NVIDIA 驅動與顯示卡，或手動選用 CPU。'],
  ['檢查CPU元件是否可啟動', '製作人物動態', '正在檢查 CPU 元件…'],
  ['CPU元件已就緒', '首次製作', 'CPU 元件已就緒，可以製作人物動態。'],
  ['正在實際啟動CUDA', '製作人物動態', '正在檢查 GPU 的 CUDA 運算功能…'],
  ['GPU元件已通過真CUDA檢查', '製作', 'GPU 元件已就緒，可以製作人物動態。'],
  ['下載完成但 SHA 不符', '執行。', '下載檔案的校驗碼不符，已停止安裝。請重新下載元件。'],
  ['下載元件 SHA 不符', '執行。', '下載元件的校驗碼不符，已停止安裝。請重新下載元件。'],
  ['檢查 CPU 與鏡頭函式庫能否載入', '啟動鏡頭', '正在檢查 CPU 與鏡頭元件。鏡頭保持關閉。'],
];
export function workerMessage(text: string): string {
  return runtimeNotices.find(([start, end]) =>
    text.startsWith(start) && text.endsWith(end)
    && (start !== 'CUDA' || text.includes('請確認NVIDIA驅動與支援裝置。'))
  )?.[2] ?? text;
}

const clean = (value: unknown, max=500): string => String(value??'').replace(/[\u0000-\u001f\u007f]/g,' ').slice(0,max);
const hash = (value: Uint8Array): string => createHash('sha256').update(value).digest('hex');
const integer = (value: unknown, max=5*1024**3): value is number => typeof value==='number'&&Number.isSafeInteger(value)&&value>=0&&value<=max;
function badManifest(): never { throw new ComponentInstallationError('invalid-manifest','本機 CPU 元件清單不完整，請重新取得完整的主程式安裝包。'); }
function safeRelative(value: unknown): string {
  if(typeof value!=='string'||!value||value.length>220||value.includes('\\')||value.startsWith('/')||/[\u0000-\u001f<>:"|?*]/.test(value))badManifest();
  const parts=value.split('/');
  if(parts.some(part=>!part||part==='.'||part==='..'||/[. ]$/.test(part)||/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part)))badManifest();
  return value;
}
function artifact(value: unknown): ComponentArtifact {
  if(!value||typeof value!=='object')badManifest();const a=value as ComponentArtifact;
  if(basename(safeRelative(a.name))!==a.name||!integer(a.size)||a.size===0||!/^https:\/\//.test(a.url)||a.url.length>2048||!/^[a-f0-9]{64}$/.test(a.sha256))badManifest();
  const url=new URL(a.url);if(url.username||url.password)badManifest();return a;
}
async function readBounded(file: string, max: number): Promise<Buffer> { const info=await lstat(file);if(!info.isFile()||info.isSymbolicLink()||info.size>max)throw new Error('Invalid bounded file');return readFile(file); }
async function writeAll(file: Awaited<ReturnType<typeof open>>, bytes: Uint8Array): Promise<void> {let offset=0;while(offset<bytes.length){const result=await file.write(bytes,offset,bytes.length-offset,null);if(result.bytesWritten<=0)throw new Error('Incomplete component file write');offset+=result.bytesWritten;}}
async function shaFile(file: string, job?: Job): Promise<string> {
  if(job)throwIfStopped(job);const h=createHash('sha256'),stream=createReadStream(file);
  const abort=():void=>{stream.destroy(job?.failure);};job?.abort.signal.addEventListener('abort',abort,{once:true});
  try{for await(const chunk of stream){if(job)throwIfStopped(job);h.update(chunk as Buffer);}if(job)throwIfStopped(job);return h.digest('hex');}
  catch(error){if(job?.failure)throw job.failure;throw error;}
  finally{job?.abort.signal.removeEventListener('abort',abort);stream.destroy();}
}
async function noLinks(root: string, file: string, allowMissing=false): Promise<void> {
  if(file!==root&&!inside(root,file))throw new Error('Path outside component root');
  const parts=relative(root,file).split(sep).filter(Boolean);let current=root;
  for(const part of ['',...parts]){if(part)current=join(current,part);try{const info=await lstat(current);if(info.isSymbolicLink())throw new Error('Component path contains a link');}catch(error){if(allowMissing&&(error as NodeJS.ErrnoException).code==='ENOENT')return;throw error;}}
}
function runtimePaths(root: string): ComponentRuntimePaths {return{root,pythonPath:join(root,'python','python.exe'),scriptPath:join(root,'tools','bank.py'),sourceRoot:join(root,'source'),sourceReceipt:join(root,'source-receipt.json'),modelsRoot:join(root,'models'),modelsReceipt:join(root,'models-receipt.json')};}
function throwIfStopped(job: Job): void {if(job.failure)throw job.failure;}

/** Strict tar reader for the pinned install-only Windows archive. No links, PAX, device entries or system tar process. */
async function inspectOrExtractTar(archive: string, root: string, maxBytes: number, maxEntries: number, job: Job,
  expected?: readonly {name:string;size:number;sha256:string}[]): Promise<{name:string;size:number;sha256:string}[]> {
  const input=createReadStream(archive),gunzip=createGunzip();input.on('error',error=>gunzip.destroy(error));input.pipe(gunzip);
  const abort=():void=>{input.destroy(job.failure);gunzip.destroy(job.failure);};job.abort.signal.addEventListener('abort',abort,{once:true});
  const iterator=gunzip[Symbol.asyncIterator]();let buffered=Buffer.alloc(0),ended=false,inflated=0;
  async function bytes(count: number): Promise<Buffer> {
    while(buffered.length<count&&!ended){throwIfStopped(job);const next=await iterator.next();if(next.done){ended=true;break;}const chunk=Buffer.from(next.value as Buffer);inflated+=chunk.length;if(inflated>maxBytes+maxEntries*1024+1024*1024)throw new ComponentInstallationError('invalid-archive','CPU 元件壓縮檔展開超過清單限制。');buffered=buffered.length?Buffer.concat([buffered,chunk]):chunk;}
    if(buffered.length<count)throw new ComponentInstallationError('invalid-archive','CPU 元件壓縮檔不完整，請重試。');const value=buffered.subarray(0,count);buffered=buffered.subarray(count);return value;
  }
  const number=(block:Buffer,start:number,length:number):number=>{const raw=block.toString('ascii',start,start+length).replace(/\0.*$/,'').trim();if(!/^[0-7]+$/.test(raw))throw new Error('Invalid tar number');const value=parseInt(raw,8);if(!integer(value))throw new Error('Oversized tar number');return value;};
  const text=(block:Buffer,start:number,length:number):string=>new TextDecoder('utf-8',{fatal:true}).decode(block.subarray(start,start+length)).replace(/\0.*$/,'');
  const rows:{name:string;size:number;sha256:string}[]=[],names=new Set<string>(),parents=new Set<string>();let total=0,zeroBlocks=0;
  try{
    while(true){
      const block=await bytes(512);throwIfStopped(job);
      if(block.every(value=>value===0)){zeroBlocks++;if(zeroBlocks<2)continue;while(!ended){if(buffered.some(value=>value!==0))throw new Error('Nonzero tar trailer');buffered=Buffer.alloc(0);const next=await iterator.next();if(next.done){ended=true;break;}inflated+=(next.value as Buffer).length;if(inflated>maxBytes+maxEntries*1024+1024*1024||(next.value as Buffer).some(value=>value!==0))throw new Error('Invalid tar trailer');}break;}
      if(zeroBlocks)throw new Error('Invalid tar end marker');
      const checksum=number(block,148,8);let sum=0;for(let i=0;i<512;i++)sum+=i>=148&&i<156?32:block[i]!;if(sum!==checksum)throw new Error('Invalid tar checksum');
      const type=block[156];if(type!==0&&type!==48&&type!==53)throw new Error('Tar links or special entries forbidden');
      const prefix=text(block,345,155),leaf=text(block,0,100);let name=(prefix?prefix+'/':'')+leaf;if(type===53)name=name.replace(/\/$/,'');
      name=safeRelative(name);if(name.split('/')[0]!=='python'||name==='python'&&type!==53)throw new Error('Unexpected tar root');
      const key=name.toLowerCase();if(key.endsWith('.installing'))throw new Error('Reserved extraction partial path');if(names.has(key)||parents.has(key)&&type!==53)throw new Error('Duplicate tar target');
      const parts=key.split('/');for(let i=1;i<parts.length;i++){const parent=parts.slice(0,i).join('/');if(names.has(parent)&&!parents.has(parent))throw new Error('Tar file/parent conflict');parents.add(parent);}
      names.add(key);if(type===53)parents.add(key);
      const size=number(block,124,12);if(type===53&&size!==0)throw new Error('Tar directory contains data');total+=size;if(total>maxBytes||rows.length>=maxEntries)throw new Error('Tar exceeds fixed expanded limit');
      const wanted=expected?.[rows.length];if(expected&&(!wanted||wanted.name!==name||wanted.size!==size))throw new Error('Tar changed between validation and extraction');
      const h=createHash('sha256');let file:Awaited<ReturnType<typeof open>>|undefined,temp:string|undefined,destination:string|undefined;
      if(expected&&type!==53){destination=join(root,...name.split('/'));await noLinks(root,destination,true);await mkdir(dirname(destination),{recursive:true});await noLinks(root,dirname(destination));
        let reuse=false;try{const old=await lstat(destination);if(old.isSymbolicLink()||!old.isFile())throw new Error('Nonregular extraction target');reuse=old.size===size&&await shaFile(destination,job)===wanted!.sha256;}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
        if(!reuse){temp=destination+'.installing';await noLinks(root,temp,true);await unlink(temp).catch(error=>{if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;});file=await open(temp,'wx');}
      }
      try{let remaining=size;while(remaining){const chunk=await bytes(Math.min(remaining,65536));h.update(chunk);if(file)await writeAll(file,chunk);remaining-=chunk.length;throwIfStopped(job);}if(size%512)await bytes(512-size%512);
        const digest=h.digest('hex');if(wanted&&digest!==wanted.sha256)throw new Error('Tar content changed between validation and extraction');
        if(file){await file.close();file=undefined;if(destination){await noLinks(root,destination,true);try{await unlink(destination);}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}await rename(temp!,destination);temp=undefined;}}
        rows.push({name,size,sha256:digest});
      }finally{await file?.close();if(temp)await unlink(temp).catch(()=>{});}
    }
    if(total!==maxBytes||rows.length!==maxEntries||expected&&rows.length!==expected.length)throw new Error('Tar totals differ from fixed manifest');return rows;
  }catch(error){if(job.failure)throw job.failure;if(error instanceof ComponentInstallationError&&error.code!=='invalid-manifest')throw error;throw new ComponentInstallationError('invalid-archive','CPU 元件壓縮檔的內容或路徑不符合固定清單，請重新下載主程式後重試。');}
  finally{job.abort.signal.removeEventListener('abort',abort);input.destroy();gunzip.destroy();}
}

/** Main-process orchestration only. It never imports Electron or discovers a system Python. */
export function createComponentInstallation(config: ComponentInstallationConfig): ComponentInstallation {
  const requiredPaths=[config.componentsRoot,config.manifestPath,config.installerPath,config.bundledRoot,...(config.developerRuntimeRoot?[config.developerRuntimeRoot]:[]),...(config.diagnosticsRoot?[config.diagnosticsRoot]:[])];
  if(requiredPaths.some(value=>typeof value!=='string'||!isAbsolute(value)||/[\u0000-\u001f]/.test(value))||!inside(resolve(config.bundledRoot),resolve(config.manifestPath))||!inside(resolve(config.bundledRoot),resolve(config.installerPath)))throw new Error('CPU component configuration requires trusted absolute bundled paths');
  const mode=config.mode??'cpu';if(mode!=='cpu'&&mode!=='cuda')throw new Error('Invalid compute mode');
  const pointerName=mode==='cuda'?'CURRENT-CUDA.json':POINTER,progressLimit=mode==='cuda'?10000000000:5*1024**3;
  const root=resolve(config.componentsRoot),timeout=config.timeoutMs??DEFAULT_TIMEOUT,startupTimeout=config.startupTimeoutMs??DEFAULT_STARTUP_TIMEOUT;
  if(!integer(timeout,MAX_TIMEOUT)||timeout<50||!integer(startupTimeout,MAX_TIMEOUT)||startupTimeout<50)throw new Error('Invalid component installation timeout');
  let current:Job|undefined;
  const emit=(callback:((value:ComponentProgress)=>void)|undefined,value:ComponentProgress):void=>{if(current){current.stage=value.phase;current.events.push({at:new Date().toISOString(),stage:clean(value.phase,80),message:clean(value.message,1500)});if(current.events.length>200)current.events.shift();}try{callback?.(value);}catch{/* A UI callback cannot interrupt safe installation cleanup. */}};
  async function load():Promise<Loaded>{
    if(process.platform!=='win32'||process.arch!=='x64')throw new ComponentInstallationError('unavailable','這份 CPU 元件適用於 Windows x64。Mac 請使用對應的安裝包。');
    try{
      const raw=await readBounded(config.manifestPath,4*1024*1024),m=JSON.parse(raw.toString()) as RuntimeManifest;
      if(m.schemaVersion!==1||m.target!=='win32-x64'||!/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(m.runtimeId)||!Array.isArray(m.wheels)||!Array.isArray(m.models)||!Array.isArray(m.bundledFiles)||!Array.isArray(m.requiredFiles))badManifest();
      if(mode==='cuda'){
        if(m.modeExpected?.device!=='cuda'||m.modeExpected.torchCudaBuild!=='11.8'||!Array.isArray(m.bootstrapFiles)||m.bootstrapFiles.length<m.limits?.bootstrapEntries)badManifest();
        if(!m.baseInstaller||safeRelative(m.baseInstaller.bundlePath)!=='installer.py'||!integer(m.baseInstaller.size,2*1024*1024)||!/^[a-f0-9]{64}$/.test(m.baseInstaller.sha256))badManifest();
        const bootstrapNames=new Set<string>();for(const item of m.bootstrapFiles){safeRelative(item.path);if(!item.path.startsWith('python/')||!integer(item.size)||!/^[a-f0-9]{64}$/.test(item.sha256)||bootstrapNames.has(item.path.toLowerCase()))badManifest();bootstrapNames.add(item.path.toLowerCase());}
      }else if(m.modeExpected?.device==='cuda')badManifest();
      artifact(m.python);if(m.python.size>100*1024*1024)badManifest();const downloads=[m.python,...m.wheels.map(artifact),...m.models.map(artifact)];
      if(new Set(downloads.map(item=>item.name.toLowerCase())).size!==downloads.length)badManifest();
      const sizeLimit=mode==='cuda'?10000000000:5*1024**3;if(!m.sizes||!integer(m.sizes.downloadBytes,sizeLimit)||m.sizes.downloadBytes!==downloads.reduce((sum,a)=>sum+a.size,0)||!integer(m.sizes.expandedBytes,sizeLimit)||!integer(m.sizes.peakDiskBytes,sizeLimit)||m.sizes.peakDiskBytes<m.sizes.downloadBytes+m.sizes.expandedBytes)badManifest();
      if(!m.limits||!integer(m.limits.bootstrapExpandedBytes,512*1024*1024)||m.limits.bootstrapExpandedBytes===0||!integer(m.limits.bootstrapEntries,20000)||m.limits.bootstrapEntries===0)badManifest();
      for(const item of m.bundledFiles){safeRelative(item.bundlePath);safeRelative(item.targetPath);if(!integer(item.size)||!/^[a-f0-9]{64}$/.test(item.sha256)||!['bootstrap','install'].includes(item.phase)||item.phase==='bootstrap'&&!item.targetPath.startsWith('python/'))badManifest();}
      const unique=new Set<string>();for(const item of m.requiredFiles){safeRelative(item.path);if(!integer(item.size)||item.size===0||unique.has(item.path.toLowerCase()))badManifest();unique.add(item.path.toLowerCase());}
      if(KNOWN_PATHS.some(name=>!unique.has(name.toLowerCase()))||!m.installer||safeRelative(m.installer.bundlePath)!==relative(config.bundledRoot,config.installerPath).split(sep).join('/')||!integer(m.installer.size)||!/^[a-f0-9]{64}$/.test(m.installer.sha256))badManifest();
      const digest=hash(raw);return{manifest:m,sha256:digest,pending:join(root,'pending-'+digest.slice(0,24)),final:join(root,'runtime-'+digest.slice(0,24)),cache:join(root,'downloads-'+digest.slice(0,24))};
    }catch(error){if(error instanceof ComponentInstallationError)throw error;badManifest();}
  }
  async function checkRequired(folder:string,required:readonly {path:string;size:number}[]):Promise<void>{for(const item of required){const file=join(folder,...item.path.split('/'));await noLinks(folder,file);const info=await lstat(file);if(!info.isFile()||info.size!==item.size)throw new Error('Missing/changed known component file');}}
  async function readyFolder(folder:string,loaded:Loaded):Promise<ComponentRuntimePaths|null>{try{await noLinks(root,folder);const receipt=JSON.parse((await readBounded(join(folder,READY),65536)).toString());if(receipt.schemaVersion!==1||receipt.status!=='ready'||receipt.runtimeId!==loaded.manifest.runtimeId||receipt.manifestSha256!==loaded.sha256||receipt.verification?.cpuModulesImported!==true||(mode==='cpu'?receipt.verification?.torchCudaBuild!==null:receipt.verification?.torchCudaBuild!==loaded.manifest.modeExpected?.torchCudaBuild||receipt.verification?.cudaAvailable!==true||receipt.verification?.actualDevice!=='cuda'||receipt.verification?.cudaTensorProbe!=='PASS'))return null;await checkRequired(folder,loaded.manifest.requiredFiles);return runtimePaths(folder);}catch{return null;}}
  async function developerReady():Promise<ComponentRuntimePaths|null>{if(mode!=='cpu'||!config.developerRuntimeRoot||process.platform!=='win32'||process.arch!=='x64')return null;try{const folder=resolve(config.developerRuntimeRoot),raw=await readBounded(join(folder,'RUNTIME.json'),8*1024*1024);if(hash(raw)!==DEV_RECEIPT_SHA)return null;const receipt=JSON.parse(raw.toString());if(receipt.target!=='win32-x64'||receipt.verification?.cpuNeuralFrame!=='PASS'||receipt.verification?.torchCudaBuild!==null||receipt.proof?.device!=='cpu')return null;const files=new Map<string,{path:string;bytes:number}>(receipt.files.map((item:{path:string;bytes:number})=>[item.path,item]));await checkRequired(folder,KNOWN_PATHS.filter(name=>!name.startsWith('tools/')).map(name=>{const item=files.get(name);if(!item)throw new Error('Developer receipt missing known file');return{path:name,size:item.bytes};}));
      if(basename(folder)!=='win32-x64'||basename(dirname(folder))!=='motion-runtime'||basename(dirname(dirname(folder)))!=='local-data')return null;const projectRoot=resolve(folder,'../../..');
      for(const name of ['bank.py','bank_math.py','neutral_math.py','proof.py','render_core.py']){const expectedPath='tools/offline-neutral-motion/'+name,worker=receipt.workerInputs?.find((item:{path:string})=>item.path===expectedPath);if(!worker)return null;const workerPath=join(projectRoot,...expectedPath.split('/'));await noLinks(projectRoot,workerPath);const info=await lstat(workerPath);if(!info.isFile()||info.size!==worker.bytes||await shaFile(workerPath)!==worker.sha256)return null;}
      return{...runtimePaths(folder),scriptPath:join(projectRoot,'tools','offline-neutral-motion','bank.py')};}catch{return null;}}
  const installedReady=async():Promise<ComponentStatus>=>{
    const developer=await developerReady();if(developer)return{ready:true,paths:developer,origin:'developer'};
    try{const loaded=await load(),pointer=JSON.parse((await readBounded(join(root,pointerName),16384)).toString());if(pointer.schemaVersion!==1||pointer.manifestSha256!==loaded.sha256||pointer.runtimeId!==loaded.manifest.runtimeId||pointer.directory!==basename(loaded.final))throw new Error('Pointer differs');const paths=await readyFolder(loaded.final,loaded);if(paths)return{ready:true,paths,origin:'installed'};}catch{/* Incomplete state is surfaced as not ready; no partial runtime is executed. */}
    return{ready:false,reason:mode==='cuda'?'請安裝 NVIDIA GPU 元件並完成 CUDA 檢查。如要使用 CPU，請手動切換。':'請先下載並安裝本機 CPU 動態元件。'};
  };
  function stop(job:Job,error:ComponentInstallationError):void{if(job.failure)return;job.failure=error;job.abort.abort();if(job.child){try{job.child.stdin?.write(JSON.stringify({protocolVersion:1,action:'cancel'})+'\n');}catch{}job.killTimer=setTimeout(()=>{job.child?.kill('SIGTERM');job.killTimer=setTimeout(()=>job.child?.kill('SIGKILL'),500);},1500);}}
  async function trustedReuseRoots():Promise<string[]>{
    if(mode!=='cuda'||!config.reuseRoots)return[];const sources=await config.reuseRoots();if(!Array.isArray(sources)||sources.length>16)throw new Error('Invalid trusted reuse roots');const accepted:string[]=[];
    for(const candidate of sources){if(typeof candidate!=='string'||!isAbsolute(candidate)||/[\u0000-\u001f]/.test(candidate))throw new Error('Invalid reuse source');const source=resolve(candidate);try{const canonical=await realpath(source);if(canonical.toLowerCase()!==source.toLowerCase())throw new Error('Reparse reuse root');await noLinks(source,source);if((await lstat(source)).isDirectory())accepted.push(source);}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}}
    return[...new Set(accepted)];
  }
  async function reuseGpuBootstrap(loaded:Loaded,job:Job,onProgress?: (value:ComponentProgress)=>void):Promise<boolean>{
    if(mode!=='cuda'||!loaded.manifest.bootstrapFiles)return false;const sources=await trustedReuseRoots();if(!sources.length)return false;let complete=true,reusedBytes=0;
    for(const item of loaded.manifest.bootstrapFiles){throwIfStopped(job);const target=join(loaded.pending,...item.path.split('/'));await noLinks(loaded.pending,target,true);let valid=false;try{const entry=await lstat(target);if(!entry.isFile()||entry.isSymbolicLink())throw new Error('Unsafe bootstrap reuse target');valid=entry.size===item.size&&await shaFile(target,job)===item.sha256;}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
      if(!valid)for(const sourceRoot of sources){const source=join(sourceRoot,...item.path.split('/'));try{await noLinks(sourceRoot,source);const entry=await lstat(source);if(!entry.isFile()||entry.size!==item.size||await shaFile(source,job)!==item.sha256)continue;await mkdir(dirname(target),{recursive:true});await noLinks(loaded.pending,dirname(target));await unlink(target).catch(error=>{if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;});throwIfStopped(job);try{await link(source,target);}catch(error){if((error as NodeJS.ErrnoException).code!=='EXDEV')throw error;await copyFile(source,target);}valid=true;reusedBytes+=item.size;break;}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}}
      if(!valid)complete=false;
    }
    if(reusedBytes)emit(onProgress,{phase:'bootstrap-reuse',message:'已核對並沿用本機相同的 Python 啟動檔案，沒有複製整套舊環境。',completedBytes:reusedBytes,totalBytes:loaded.manifest.sizes.downloadBytes});return complete;
  }
  async function downloadPython(loaded:Loaded,job:Job,onProgress?: (value:ComponentProgress)=>void):Promise<string>{
    job.stage='bootstrap-download';const a=loaded.manifest.python,output=join(loaded.cache,a.name);await mkdir(loaded.cache,{recursive:true});await noLinks(root,loaded.cache);await noLinks(loaded.cache,output,true);
    try{const info=await lstat(output);if(!info.isFile()||info.isSymbolicLink())throw new Error('Nonregular cached artifact');if(info.size===a.size&&await shaFile(output,job)===a.sha256){emit(onProgress,{phase:'bootstrap-download',message:'已找到並核對本機 Python 元件，沿用下載。',completedBytes:a.size,totalBytes:loaded.manifest.sizes.downloadBytes});return output;}throwIfStopped(job);await unlink(output);emit(onProgress,{phase:'bootstrap-download',message:'先前下載的 Python 元件不完整，正在重新下載…'});}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
    const partial=output+'.partial';await noLinks(loaded.cache,partial,true);await unlink(partial).catch(error=>{if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;});let handle:Awaited<ReturnType<typeof open>>|undefined;
    try{
      const source=config.openDownload?await config.openDownload(a,job.abort.signal):await(async()=>{const response=await fetch(a.url,{signal:job.abort.signal,redirect:'follow'});if(!response.ok||!response.body||new URL(response.url).protocol!=='https:')throw new Error('Component HTTP response failed');const value=response.headers.get('content-length');return{chunks:response.body as unknown as AsyncIterable<Uint8Array>,...(value?{contentLength:Number(value)}:{}),finalUrl:response.url};})();
      if(source.contentLength!==undefined&&source.contentLength!==a.size)throw new Error('Download length header differs');handle=await open(partial,'wx');const h=createHash('sha256');let length=0;
      for await(const chunk of source.chunks){throwIfStopped(job);if(!(chunk instanceof Uint8Array)||length+chunk.length>a.size)throw new Error('Download exceeds fixed size');length+=chunk.length;h.update(chunk);await writeAll(handle,chunk);emit(onProgress,{phase:'bootstrap-download',message:'正在下載本機 Python 元件…',completedBytes:length,totalBytes:loaded.manifest.sizes.downloadBytes});}
      throwIfStopped(job);await handle.close();handle=undefined;if(length!==a.size||h.digest('hex')!==a.sha256||await shaFile(partial,job)!==a.sha256)throw new Error('Download checksum differs');throwIfStopped(job);await rename(partial,output);return output;
    }catch(error){if(job.failure)throw job.failure;if(error instanceof ComponentInstallationError)throw error;throw new ComponentInstallationError('download-failed','Python 元件下載未完成：'+clean(error instanceof Error?error.message:String(error),900),{stage:'bootstrap-download',cause:clean(error instanceof Error?error.message:String(error),900),...((error as NodeJS.ErrnoException).code?{causeCode:String((error as NodeJS.ErrnoException).code)}:{})});}
    finally{await handle?.close();await unlink(partial).catch(()=>{});}
  }
  async function copyBootstrap(loaded:Loaded,job:Job):Promise<void>{for(const item of loaded.manifest.bundledFiles.filter(value=>value.phase==='bootstrap')){throwIfStopped(job);const source=join(config.bundledRoot,...item.bundlePath.split('/')),target=join(loaded.pending,...item.targetPath.split('/'));await noLinks(config.bundledRoot,source);const info=await lstat(source);if(!info.isFile()||info.size!==item.size||await shaFile(source,job)!==item.sha256)throw new ComponentInstallationError('invalid-manifest','主程式內附的 Python 啟動元件不完整，請重新下載主程式。');await noLinks(loaded.pending,target,true);await mkdir(dirname(target),{recursive:true});let same=false;try{same=(await stat(target)).size===item.size&&await shaFile(target,job)===item.sha256;}catch(error){throwIfStopped(job);}throwIfStopped(job);if(!same){await unlink(target).catch(error=>{if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;});await copyFile(source,target);}if(await shaFile(target,job)!==item.sha256)throw new ComponentInstallationError('invalid-output','Python 啟動元件寫入失敗，請檢查磁碟空間後重試。');}}
  async function runInstaller(loaded:Loaded,job:Job,onProgress?: (value:ComponentProgress)=>void):Promise<void>{
    const installer=await readBounded(config.installerPath,2*1024*1024);throwIfStopped(job);if(installer.length!==loaded.manifest.installer.size||hash(installer)!==loaded.manifest.installer.sha256)badManifest();
    const reuseRoots=mode==='cuda'?await trustedReuseRoots():[];if(mode==='cuda'){const base=loaded.manifest.baseInstaller!,basePath=join(config.bundledRoot,...base.bundlePath.split('/'));await noLinks(config.bundledRoot,basePath);const raw=await readBounded(basePath,2*1024*1024);if(raw.length!==base.size||hash(raw)!==base.sha256)badManifest();}throwIfStopped(job);
    const env:NodeJS.ProcessEnv={...process.env,PYTHONNOUSERSITE:'1',PYTHONDONTWRITEBYTECODE:'1',PYTHONUTF8:'1',PYTHONUNBUFFERED:'1'};for(const key of ['PYTHONPATH','PYTHONHOME','PYTHONSTARTUP','PYTHONINSPECT','PYTHONBREAKPOINT'])delete env[key];
    const options:SpawnOptions={cwd:loaded.pending,env,stdio:['pipe','pipe','pipe'],windowsHide:true};
    const child=config.spawnWorker?config.spawnWorker(join(loaded.pending,'python','python.exe'),['-I','-B','-u','-X','utf8',config.installerPath],options):spawn(join(loaded.pending,'python','python.exe'),['-I','-B','-u','-X','utf8',config.installerPath],options);job.child=child;
    const decoder=new StringDecoder('utf8');let pending='',stdout=0,stderr=0,tail='',complete=false,protocolFailure:ComponentInstallationError|undefined,startupTimer:ReturnType<typeof setTimeout>|undefined;
    const fail=(message:string):void=>{protocolFailure??=new ComponentInstallationError('worker-failed',message,{stderr:tail});stop(job,protocolFailure);};
    const line=(text:string):void=>{if(job.failure)return;try{if(Buffer.byteLength(text)>MAX_LINE)throw new Error('Large line');const event=JSON.parse(text);if(event.event==='progress'){if(typeof event.stage!=='string'||event.stage.length>80||event.completedBytes!==undefined&&!integer(event.completedBytes,progressLimit)||event.totalBytes!==undefined&&!integer(event.totalBytes,progressLimit))throw new Error('Malformed progress');if(event.stage==='download'&&typeof event.message==='string'){const match=[loaded.manifest.python,...loaded.manifest.wheels,...loaded.manifest.models].find(a=>event.message==='下載 '+a.name);if(match)job.lastDownloadName=match.name;}if(event.stage==='startup'&&!startupTimer)startupTimer=setTimeout(()=>stop(job,new ComponentInstallationError('timeout','CPU 元件啟動檢查超過時間限制，已停止；可重試安裝，並檢查防毒隔離與程式檔案。',{stderr:tail})),startupTimeout);emit(onProgress,{phase:event.stage,message:workerMessage(clean(event.message||'正在安裝本機 CPU 動態元件…')),...(integer(event.completedBytes,progressLimit)?{completedBytes:event.completedBytes}:{}),...(integer(event.totalBytes,progressLimit)?{totalBytes:event.totalBytes}:{}),...(integer(event.completedFiles)?{completedFiles:event.completedFiles}:{}),...(integer(event.totalFiles)?{totalFiles:event.totalFiles}:{})});}else if(event.event==='complete'){if(complete||event.runtimeId!==loaded.manifest.runtimeId||event.receipt!==READY)throw new Error('Invalid complete receipt');complete=true;}else if(event.event==='failed'){const causeCode=typeof event.code==='string'?clean(event.code,80):'worker-failed',cause=typeof event.message==='string'?workerMessage(clean(event.message,1500)):'安裝程序沒有提供原因';protocolFailure=new ComponentInstallationError('worker-failed','元件設定未完成：'+cause,{stderr:tail,stage:job.stage,causeCode,cause});if(retryKind(protocolFailure,job)){job.killTimer=setTimeout(()=>{child.kill('SIGTERM');job.killTimer=setTimeout(()=>child.kill('SIGKILL'),500);},1500);}else stop(job,protocolFailure);}else throw new Error('Unknown installer event');}catch{fail('CPU 元件安裝程序回報的資料不完整，已停止安裝，可重試。');}};
    child.stdout?.on('data',(chunk:Buffer)=>{stdout+=chunk.length;if(stdout>MAX_STDOUT){fail('CPU 元件安裝程序回報過多資料，已停止安裝。');return;}pending+=decoder.write(chunk);if(Buffer.byteLength(pending)>MAX_LINE&&!pending.includes('\n')){fail('CPU 元件安裝程序回報的資料過長，已停止安裝。');return;}let end:number;while((end=pending.indexOf('\n'))>=0){const text=pending.slice(0,end);pending=pending.slice(end+1);if(text.trim())line(text);}});
    child.stderr?.on('data',(chunk:Buffer)=>{stderr+=chunk.length;tail=(tail+chunk.toString('utf8')).slice(-32768);job.stderrTail=tail;if(stderr>MAX_STDERR)fail('CPU 元件安裝程序發生持續錯誤，已停止安裝。');});
    await new Promise<void>((done,reject)=>{let settled=false;const finish=(error?:Error):void=>{if(settled)return;settled=true;if(startupTimer)clearTimeout(startupTimer);if(job.killTimer)clearTimeout(job.killTimer);delete job.child;if(error)reject(error);else done();};child.once('error',()=>finish(new ComponentInstallationError('worker-failed','無法啟動內附的 Python 元件，請檢查防毒隔離與主程式檔案。',{stderr:tail})));child.once('close',(code)=>{pending+=decoder.end();if(pending.trim())line(pending);finish(job.failure??protocolFailure??(code!==0||!complete?new ComponentInstallationError('worker-failed','CPU 元件安裝未完成，可重試；已驗證下載會在本機重用。',{stderr:tail,...(code===null?{}:{exitCode:code})}):undefined));});
      child.stdin?.on('error',()=>{if(!job.failure)fail('CPU 元件安裝程序中斷，請重試。');});
      const request={protocolVersion:mode==='cuda'?2:1,action:'install',runtimeId:loaded.manifest.runtimeId,manifestSha256:loaded.sha256,installRoot:loaded.pending,cacheRoot:loaded.cache,bundledRoot:config.bundledRoot,...(mode==='cuda'?{reuseRoots}: {})};const encoded=JSON.stringify(request)+'\n';if(Buffer.byteLength(encoded)>MAX_LINE){fail('CPU 元件安裝路徑資料過長，請重新啟動後重試。');return;}child.stdin?.write(encoded);
    });
  }
  function retryKind(error:ComponentInstallationError,job:Job):'resume'|'transient'|null{
    if(job.abort.signal.aborted||job.stage!=='download'||!job.lastDownloadName)return null;
    if(error.details?.causeCode==='download_resume')return'resume';
    if(error.details?.causeCode!=='installation_failed')return null;
    return /timed? out|timeout|connection (?:reset|aborted|closed)|remote end closed|10054|10053|10060|ECONNRESET|ETIMEDOUT|temporarily unavailable|name resolution|network is unreachable|HTTP Error (?:408|429|5\d\d)\b/i.test(error.details.cause??error.message)?'transient':null;
  }
  async function resetOwnedResumePartial(loaded:Loaded,job:Job):Promise<boolean>{
    const artifact=[loaded.manifest.python,...loaded.manifest.wheels,...loaded.manifest.models].find(item=>item.name===job.lastDownloadName);if(!artifact)return false;
    const filename=join(loaded.cache,artifact.name+'.partial');await noLinks(root,filename);const entry=await lstat(filename);if(!entry.isFile()||entry.isSymbolicLink()||entry.nlink!==1||entry.size<=0||entry.size>=artifact.size)return false;
    throwIfStopped(job);await unlink(filename);return true;
  }
  function installationFailure(error:unknown,job:Job):ComponentInstallationError{
    const original=job.failure??error,cause=original instanceof Error?original.message:String(original),nativeCode=original&&typeof original==='object'&&'code'in original?String(original.code):undefined;
    const code=original instanceof ComponentInstallationError?original.code:'worker-failed',previous=original instanceof ComponentInstallationError?original.details:undefined,stage=previous?.stage??job.stage??'initializing',causeCode=previous?.causeCode??nativeCode,text=[cause,causeCode,previous?.stderr].join(' ');
    const category:NonNullable<ComponentInstallationError['details']>['category']=code==='timeout'||/timed? out|timeout|10060|ETIMEDOUT|逾時/i.test(text)?'timeout':causeCode==='ENOSPC'||/insufficient_space|磁碟空間|disk.{0,20}(?:space|full)/i.test(text)||code==='insufficient-space'?'disk-space':/integrity|checksum|SHA|校驗|完整性/i.test(text)?'checksum':/EACCES|EPERM|permission|access denied/i.test(text)?'permission':/ENAMETOOLONG|path.{0,15}long/i.test(text)?'path':/HTTP|network|connection|10054|10053|ECONNRESET|URLError|download_resume|download_source|網路|續傳/i.test(text)||code==='download-failed'?'network':'other';
    const retry=code==='invalid-manifest'?'請重新取得完整主程式，原有元件與個人資料會保留。':code==='busy'?'請先關閉其他 Belka，再稍候重試；現有元件不會刪除。':category==='network'||category==='timeout'?'請確認網路穩定後重試；已下載並通過驗證的元件會重用，不必全部重抓。':category==='disk-space'?'請先釋放磁碟空間再重試；已驗證的下載會重用。':category==='checksum'?'此元件未通過完整性檢查，沒有執行；請重試重新核對，其他通過驗證的元件會重用。':category==='path'?'請關閉 Belka，把完整程式資料夾移到較短路徑，再重試。':category==='permission'?'請檢查資料夾寫入權限與防毒隔離，或把完整程式資料夾移到可寫入位置再重試。':code==='invalid-output'?'程式已保留原檔；請先備份或移開額外檔案，再重試。':'已驗證的下載與完成部分會保留，可重試，不必自行刪除資料。';
    const stageLabel:Record<string,string>={initializing:'準備元件設定','bootstrap-download':'下載啟動元件','bootstrap-validation':'檢查啟動元件','bootstrap-extraction':'展開啟動元件','installer-launch':'啟動元件設定',download:'下載運算元件','download-retry':'重試下載',install:'安裝運算元件',verify:'核對運算元件',startup:'檢查運算元件',ready:'完成元件設定'};
    const human=code==='cancelled'?'元件設定已取消。':code==='invalid-manifest'?'主程式內附的元件清單不完整。':code==='busy'?'另一個元件設定工作正在進行。':category==='network'?'下載運算元件時連線中斷。':category==='timeout'?(stage==='download'||stage==='bootstrap-download'?'下載運算元件時連線逾時。':'檢查運算元件超過等候時間。'):category==='disk-space'?'磁碟空間不足。請騰出空間後重試安裝。':category==='checksum'?'下載元件的完整性檢查未通過。':category==='permission'?'無法寫入程式的資料夾。':category==='path'?'目前程式資料夾的路徑過長。':(stageLabel[stage]??'元件設定')+'未完成。';
    return new ComponentInstallationError(code,human+' '+retry,{...previous,stage,...(causeCode?{causeCode}:{}),cause:previous?.cause??clean(cause,1700),category,retrySuggestion:retry,...(job.stderrTail?{stderr:job.stderrTail}:{})});
  }
  async function saveDiagnostic(job:Job):Promise<void>{
    try{const directory=config.diagnosticsRoot??join(root,'diagnostics'),anchor=config.diagnosticsRoot?dirname(directory):root;await noLinks(anchor,directory,true);await mkdir(directory,{recursive:true});await noLinks(anchor,directory);const value={schemaVersion:1,at:new Date().toISOString(),mode,status:job.diagnosticError?'failed':'complete',stage:job.diagnosticError?.details?.stage??job.stage,code:job.diagnosticError?.code,cause:job.diagnosticError?.details?.cause,category:job.diagnosticError?.details?.category,events:job.events,...(job.diagnosticError?{error:{code:job.diagnosticError.code,message:job.diagnosticError.message,details:job.diagnosticError.details}}:{})};const bytes=Buffer.from(JSON.stringify(value,null,2)+'\n');if(bytes.length>512*1024)return;await writeFile(join(directory,'component-installation-'+mode+'-'+Date.now()+'-'+randomUUID()+'.json'),bytes,{flag:'wx'});}catch{/* A diagnostic write must never alter installation or overwrite a user's unknown file. */}
  }
  async function ownedBytes(folder:string,job:Job):Promise<number>{
    try{throwIfStopped(job);await noLinks(root,folder);let total=0;for(const name of await (await import('node:fs/promises')).readdir(folder)){throwIfStopped(job);const file=join(folder,name),info=await lstat(file);if(info.isSymbolicLink())throw new ComponentInstallationError('invalid-archive','CPU 元件暫存路徑含有連結，已停止安裝以保護其他檔案。');if(info.isDirectory())total+=await ownedBytes(file,job);else if(info.isFile())total+=info.size;else throw new Error('Special component staging entry');}return total;}catch(error){if(job.failure)throw job.failure;if((error as NodeJS.ErrnoException).code==='ENOENT')return 0;throw error;}
  }
  async function removeOwnedRuntime(folder:string,manifestSha256:string,runtimeId:string,job?:Job):Promise<void>{
    if(job)throwIfStopped(job);
    if(!/^[a-f0-9]{64}$/.test(manifestSha256)||basename(folder)!=='runtime-'+manifestSha256.slice(0,24)||!inside(root,folder))throw new Error('Unsafe managed runtime cleanup target');
    await noLinks(root,folder);const canonicalRoot=await realpath(root),canonicalFolder=await realpath(folder);if(!inside(canonicalRoot,canonicalFolder)||relative(canonicalRoot,canonicalFolder)!==basename(folder))throw new Error('Managed runtime escaped component root');
    const receipt=JSON.parse((await readBounded(join(folder,READY),65536)).toString());if(receipt.schemaVersion!==1||receipt.status!=='ready'||receipt.runtimeId!==runtimeId||receipt.manifestSha256!==manifestSha256)throw new Error('Managed runtime ownership receipt differs');
    if(!/^[a-f0-9]{64}$/.test(receipt.runtimeReceiptSha256)||!integer(receipt.runtimeReceiptBytes,4*1024*1024))throw new Error('Missing managed full-receipt binding');
    const fullBytes=await readBounded(join(canonicalFolder,'RUNTIME.json'),4*1024*1024);if(fullBytes.length!==receipt.runtimeReceiptBytes||hash(fullBytes)!==receipt.runtimeReceiptSha256)throw new Error('Managed full receipt differs');
    const full=JSON.parse(fullBytes.toString());if(full.schemaVersion!==1||full.schemaKind!=='belka-runtime-install-v1'||full.status!=='ready'||full.runtimeId!==runtimeId||full.manifestSha256!==manifestSha256||!Array.isArray(full.files)||full.files.length>20000)throw new Error('Managed full receipt ownership differs');
    const allowedFiles=new Set<string>(['runtime.json',READY.toLowerCase()]),allowedDirectories=new Set<string>();
    for(const item of full.files){const name=safeRelative(item.path).toLowerCase();if(allowedFiles.has(name))throw new Error('Duplicate managed receipt path');allowedFiles.add(name);const parts=name.split('/');for(let i=1;i<parts.length;i++)allowedDirectories.add(parts.slice(0,i).join('/'));}
    async function inspect(directory:string):Promise<void>{for(const name of await (await import('node:fs/promises')).readdir(directory)){if(job)throwIfStopped(job);const file=join(directory,name),info=await lstat(file),key=relative(canonicalFolder,file).split(sep).join('/').toLowerCase();if(info.isSymbolicLink()||info.isDirectory()&&!allowedDirectories.has(key)||info.isFile()&&!allowedFiles.has(key)||!info.isDirectory()&&!info.isFile())throw new ComponentInstallationError('invalid-output','CPU 元件資料夾含有其他檔案或連結，已完整保留；請先備份或移出額外檔案，再重試。');if(info.isDirectory())await inspect(file);}}
    await inspect(canonicalFolder);
    // Every existing path is now bound to the verified full receipt; unknown user files are preserved by rejection above.
    if(job)throwIfStopped(job);await rm(canonicalFolder,{recursive:true,force:true});
  }
  async function cleanDownloads(loaded:Loaded,job:Job):Promise<void>{
    // Only exact fixed artifacts belonging to this manifest are eligible, never a recursive cache delete.
    for(const item of [loaded.manifest.python,...loaded.manifest.wheels,...loaded.manifest.models]){if(job.failure)return;const file=join(loaded.cache,item.name);try{await noLinks(root,file);const info=await lstat(file);if(info.isFile()&&info.size===item.size&&await shaFile(file,job)===item.sha256){throwIfStopped(job);await unlink(file);}}catch{/* Successful installation is usable even when optional cleanup is cancelled or denied. */}}
  }
  async function publish(loaded:Loaded,job:Job):Promise<ComponentRuntimePaths>{
    let final=await readyFolder(loaded.final,loaded);const ready=final??await readyFolder(loaded.pending,loaded);if(!ready)throw new ComponentInstallationError('invalid-output','CPU 元件校驗失敗，已停止啟用。請重試安裝。');
    throwIfStopped(job);if(!final){try{await lstat(loaded.final);throw new ComponentInstallationError('invalid-output','原有的 CPU 元件資料夾不完整，已保留原檔。請重新啟動後重試。');}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}throwIfStopped(job);await rename(loaded.pending,loaded.final);final=runtimePaths(loaded.final);}
    let previous:{schemaVersion?:number;runtimeId?:string;manifestSha256?:string;directory?:string}|undefined;try{previous=JSON.parse((await readBounded(join(root,pointerName),16384)).toString());}catch{}
    const temporary=join(root,'.current-'+randomUUID()+'.json');await writeFile(temporary,JSON.stringify({schemaVersion:1,runtimeId:loaded.manifest.runtimeId,manifestSha256:loaded.sha256,directory:basename(loaded.final)})+'\n',{flag:'wx'});try{throwIfStopped(job);await rename(temporary,join(root,pointerName));}finally{await unlink(temporary).catch(()=>{});}
    if(previous?.schemaVersion===1&&previous.runtimeId===loaded.manifest.runtimeId&&previous.directory!==basename(loaded.final)&&typeof previous.directory==='string'&&/^runtime-[a-f0-9]{24}$/.test(previous.directory)&&typeof previous.manifestSha256==='string'&&typeof previous.runtimeId==='string')await removeOwnedRuntime(join(root,previous.directory),previous.manifestSha256,previous.runtimeId,job).catch(()=>{});return final;
  }
  return{
    installedReady,
    async plan(){const loaded=await load(),status=await installedReady();return{runtimeId:loaded.manifest.runtimeId,target:loaded.manifest.target,manifestSha256:loaded.sha256,...loaded.manifest.sizes,sources:[...new Set([loaded.manifest.python,...loaded.manifest.wheels,...loaded.manifest.models].map(item=>item.url))],ready:status.ready,reusedDeveloperRuntime:status.origin==='developer'};},
    async cancel(){if(!current)return;const job=current;stop(job,new ComponentInstallationError('cancelled','CPU 元件安裝已取消；已驗證的下載保留，可稍後重試。'));await job.finished;},
    async install(input={}){
      if(current)throw new ComponentInstallationError('busy','已有一項 CPU 元件安裝正在進行，請等待或取消後重試。');
      if(input.signal?.aborted)throw new ComponentInstallationError('cancelled','CPU 元件安裝已取消。');
      let finish!:()=>void;const job:Job={abort:new AbortController(),finished:new Promise<void>(done=>{finish=done;}),finish:()=>finish(),stage:'initializing',events:[]};current=job;
      const abort=():void=>stop(job,new ComponentInstallationError('cancelled','CPU 元件安裝已取消；已驗證的下載保留，可稍後重試。'));input.signal?.addEventListener('abort',abort,{once:true});
      const timer=setTimeout(()=>stop(job,new ComponentInstallationError('timeout','CPU 元件安裝已超過時間限制，已停止；可檢查網路與磁碟後重試。')),timeout);
      let lock:Awaited<ReturnType<typeof open>>|undefined,lockPath:string|undefined;
      try{
        const ready=await installedReady();throwIfStopped(job);if(ready.ready&&ready.paths)return ready.paths;
        const loaded=await load();await mkdir(root,{recursive:true});await noLinks(root,root);await mkdir(loaded.pending,{recursive:true});await noLinks(root,loaded.pending);
        const candidateLock=join(root,'.install-'+loaded.sha256.slice(0,24)+'.lock');await noLinks(root,candidateLock,true);
        try{const owner=Number((await readBounded(candidateLock,64)).toString().trim());if(!Number.isSafeInteger(owner)||owner<1)throw new ComponentInstallationError('busy','CPU 元件安裝鎖定資料不完整，請重新啟動程式後重試。');try{process.kill(owner,0);throw new ComponentInstallationError('busy','另一個程式正在設定相同的 CPU 元件，請稍後重試。');}catch(error){if((error as NodeJS.ErrnoException).code!=='ESRCH')throw error;}await unlink(candidateLock);}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
        try{lock=await open(candidateLock,'wx');lockPath=candidateLock;await lock.writeFile(String(process.pid));}catch(error){if((error as NodeJS.ErrnoException).code==='EEXIST')throw new ComponentInstallationError('busy','另一個程式正在設定相同的 CPU 元件，請稍後重試。');throw error;}
        try{if(!(await readyFolder(loaded.final,loaded))){await lstat(loaded.final);await removeOwnedRuntime(loaded.final,loaded.sha256,loaded.manifest.runtimeId,job);}}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
        if(await readyFolder(loaded.final,loaded)||await readyFolder(loaded.pending,loaded)){await lock.close();lock=undefined;await unlink(lockPath!);lockPath=undefined;const paths=await publish(loaded,job);throwIfStopped(job);return paths;}
        const free=config.freeDiskBytes?await config.freeDiskBytes(root):await statfs(root).then(info=>Number(info.bavail)*Number(info.bsize));if(!Number.isFinite(free)||free<Math.max(4*1024*1024,loaded.manifest.sizes.peakDiskBytes-Math.min(await ownedBytes(loaded.pending,job)+await ownedBytes(loaded.cache,job),loaded.manifest.sizes.downloadBytes+loaded.manifest.sizes.expandedBytes)))throw new ComponentInstallationError('insufficient-space','可用磁碟空間不足以完成 CPU 元件安裝，請先釋放空間後重試。');
        if(!await reuseGpuBootstrap(loaded,job,input.onProgress)){
          const archive=await downloadPython(loaded,job,input.onProgress);throwIfStopped(job);
          emit(input.onProgress,{phase:'bootstrap-validation',message:'正在檢查 Python 元件的完整路徑與內容…'});
          const entries=await inspectOrExtractTar(archive,loaded.pending,loaded.manifest.limits.bootstrapExpandedBytes,loaded.manifest.limits.bootstrapEntries,job);throwIfStopped(job);
          emit(input.onProgress,{phase:'bootstrap-extraction',message:'正在展開本機 Python 元件…'});
          await inspectOrExtractTar(archive,loaded.pending,loaded.manifest.limits.bootstrapExpandedBytes,loaded.manifest.limits.bootstrapEntries,job,entries);
        }
        await copyBootstrap(loaded,job);throwIfStopped(job);
        emit(input.onProgress,{phase:'installer-launch',message:mode==='cuda'?'正在啟動 NVIDIA GPU 元件安裝與 CUDA 檢查…':'正在啟動本機 CPU 元件安裝程序…'});
        for(let attempt=1;attempt<=2;attempt++){try{await runInstaller(loaded,job,input.onProgress);break;}catch(error){if(!(error instanceof ComponentInstallationError)||attempt===2)throw error;const retry=retryKind(error,job);if(!retry)throw error;if(retry==='resume'&&!await resetOwnedResumePartial(loaded,job))throw error;throwIfStopped(job);emit(input.onProgress,{phase:'download-retry',message:retry==='resume'?'伺服器未接受此元件續傳，已僅重設該筆不完整下載，正在重試一次；完整且通過驗證的元件會保留。':'下載遇到暫時網路問題，正在重試一次；已完成與可續傳的部分會保留。'});}}
        throwIfStopped(job);
        await lock.close();lock=undefined;await unlink(lockPath);lockPath=undefined;
        const paths=await publish(loaded,job);await cleanDownloads(loaded,job);throwIfStopped(job);emit(input.onProgress,{phase:'ready',message:mode==='cuda'?'NVIDIA GPU 元件已通過 CUDA 檢查，之後會沿用這份元件。':'本機 CPU 動態元件已備妥，之後會沿用這份元件。',completedBytes:loaded.manifest.sizes.downloadBytes,totalBytes:loaded.manifest.sizes.downloadBytes});throwIfStopped(job);return paths;
      }catch(error){const failure=installationFailure(error,job);job.diagnosticError=failure;throw failure;}
      finally{clearTimeout(timer);if(job.killTimer)clearTimeout(job.killTimer);input.signal?.removeEventListener('abort',abort);await lock?.close().catch(()=>{});if(lockPath)await unlink(lockPath).catch(()=>{});await saveDiagnostic(job);if(current===job)current=undefined;job.finish();}
    },
  };
}
