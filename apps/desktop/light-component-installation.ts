import {createHash,randomUUID} from 'node:crypto';
import {type BigIntStats} from 'node:fs';
import {open,lstat,mkdir,readFile,readdir,realpath,rename,unlink,statfs,type FileHandle} from 'node:fs/promises';
import {basename,dirname,isAbsolute,join,parse,relative,resolve,sep} from 'node:path';
import {createInflateRaw} from 'node:zlib';
import {Readable} from 'node:stream';
import {ComponentInstallationError,type ComponentInstallation,type ComponentRuntimePaths,type ComponentProgress,type ComponentStatus} from './component-installation.js';
import {inspectWindowsStorageLocation,type WindowsLocationInspection} from './portable-storage.js';

export interface LightComponentInstallationConfig {
 /** Trusted main-process paths, never renderer-supplied destinations or catalog. */
 componentsRoot:string;catalogPath:string;selectArchive?:()=>Promise<string|null>;archivePath?:string;
 platform?:NodeJS.Platform;arch?:string;timeoutMs?:number;
 /** Bounded fixture boundaries; normal callers omit these. */
 inspectWindowsLocation?:(driveRoot:string,paths:readonly string[])=>WindowsLocationInspection;
 freeDiskBytes?:(root:string)=>Promise<number>;
}
interface Row {path:string;bytes:number;sha256:string}
interface Catalog {runtimeId:string;archive:{file:string;bytes:number;sha256:string};sizes:{downloadBytes:number;expandedBytes:number;peakDiskBytes:number};files:Row[]}
interface Loaded {catalog:Catalog;sha256:string;pending:string;final:string;lock:string;rows:Map<string,Row>;directories:Set<string>}
interface Entry {row:Row;method:number;flags:number;crc:number;compressed:number;local:number;start:number;end:number}
interface Job {abort:AbortController;failure?:ComponentInstallationError;finished:Promise<void>;finish():void}
const MODEL_SHA='1e50a628c13e041b0f3a849a0f60ea005500ef5986171c09daf7f7e754d87e33';
const ID='belka-light-win32-x64-onnx-v1',READY='COMPONENT-READY.json',FULL='RUNTIME.json',GUARD='LIGHT-INSTALLING.json',POINTER='CURRENT-LIGHT.json';
const MAX_ARCHIVE=400_000_000,MAX_EXPANDED=700_000_000,MAX_FILE=200_000_000,MAX_FILES=5000,MAX_JSON=4*1024*1024;
const HASH=/^[a-f0-9]{64}$/,hash=(b:Uint8Array)=>createHash('sha256').update(b).digest('hex');
const integer=(v:unknown,max=MAX_EXPANDED):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=max;
const inside=(a:string,b:string)=>{const r=relative(a,b);return !!r&&r!=='..'&&!r.startsWith('..'+sep)&&!isAbsolute(r);};
const same=(a:BigIntStats,b:BigIntStats)=>a.dev===b.dev&&a.ino===b.ino&&a.size===b.size&&a.mtimeNs===b.mtimeNs&&a.ctimeNs===b.ctimeNs&&b.isFile()&&!b.isSymbolicLink();
function fail(code:ComponentInstallationError['code'],message:string):never{throw new ComponentInstallationError(code,message);}
function safePath(v:unknown):string {
 if(typeof v!=='string'||!v||v.length>220||v!==v.normalize('NFC')||/[\\\u0000-\u001f\u007f<>:"|?*]/.test(v)||v.split('/').some(p=>!p||p==='.'||p==='..'||/[. ]$/.test(p)||/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(p)))fail('invalid-manifest','輕量元件清單含有不安全的路徑。');return v;
}
async function noLinks(file:string,missing=false):Promise<void>{const parts:string[]=[];let p=resolve(file);for(;;){parts.push(p);const parent=dirname(p);if(parent===p)break;p=parent;}for(const path of parts.reverse()){try{const s=await lstat(path);if(s.isSymbolicLink())fail('invalid-output','元件位置包含連結或重新導向，已保留。');}catch(e){if(missing&&(e as NodeJS.ErrnoException).code==='ENOENT')return;throw e;}}}
async function small(file:string,max=MAX_JSON):Promise<Buffer>{await noLinks(file);const before=await lstat(file,{bigint:true});if(!before.isFile()||before.size>BigInt(max))fail('invalid-output','元件收據或清單大小不符合限制。');const raw=await readFile(file);if(!same(before,await lstat(file,{bigint:true})))fail('invalid-output','元件檔案在讀取時有變更。');return raw;}
function json(raw:Buffer):any {return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));}
function runtimePaths(root:string):ComponentRuntimePaths{return {root,pythonPath:join(root,'python/python.exe'),scriptPath:join(root,'tools/bank.py'),sourceRoot:join(root,'source'),sourceReceipt:join(root,'source-receipt.json'),modelsRoot:join(root,'models'),modelsReceipt:join(root,'models/model-manifest.json')};}
function stop(job:Job):void{if(job.failure)throw job.failure;}
const crcTable=Uint32Array.from({length:256},(_,i)=>{let c=i;for(let j=0;j<8;j++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
function crcUpdate(crc:number,b:Uint8Array):number{for(const value of b)crc=(crcTable[(crc^value)&255]!^(crc>>>8))>>>0;return crc;}
async function bytes(f:FileHandle,at:number,count:number):Promise<Buffer>{const out=Buffer.alloc(count);let p=0;while(p<count){const r=await f.read(out,p,count-p,at+p);if(!r.bytesRead)fail('invalid-archive','輕量元件 ZIP 已截斷。');p+=r.bytesRead;}return out;}
function extras(raw:Buffer):void{for(let at=0;at<raw.length;){if(at+4>raw.length)fail('invalid-archive','ZIP 附加欄位已截斷。');const id=raw.readUInt16LE(at),n=raw.readUInt16LE(at+2);if(id===1||at+4+n>raw.length)fail('invalid-archive','輕量元件不接受 ZIP64。');at+=4+n;}}
/** Metadata-only pass, all local/central headers checked before any payload write. */
async function inspectZip(f:FileHandle,size:number,l:Loaded,job:Job):Promise<Entry[]>{
 const tail=await bytes(f,Math.max(0,size-65557),Math.min(size,65557));let end=-1;
 for(let i=tail.length-22;i>=0;i--)if(tail.readUInt32LE(i)===0x06054b50&&i+22+tail.readUInt16LE(i+20)===tail.length){end=i;break;}
 if(end<0)fail('invalid-archive','ZIP 中央目錄無效。');const count=tail.readUInt16LE(end+10),length=tail.readUInt32LE(end+12),offset=tail.readUInt32LE(end+16),absolute=size-tail.length+end;
 if(!count||count>MAX_FILES||count!==l.catalog.files.length||tail.readUInt16LE(end+4)||tail.readUInt16LE(end+6)||tail.readUInt16LE(end+8)!==count||length>2*1024*1024||offset+length!==absolute)fail('invalid-archive','ZIP 檔數、範圍或磁碟格式不符。');
 const central=await bytes(f,offset,length),entries:Entry[]=[],seen=new Set<string>();let cursor=0;
 for(let i=0;i<count;i++){
  stop(job);if(cursor+46>central.length||central.readUInt32LE(cursor)!==0x02014b50)fail('invalid-archive','ZIP 中央檔案記錄無效。');
  const flags=central.readUInt16LE(cursor+8),method=central.readUInt16LE(cursor+10),crc=central.readUInt32LE(cursor+16),compressed=central.readUInt32LE(cursor+20),expanded=central.readUInt32LE(cursor+24),nameLength=central.readUInt16LE(cursor+28),extraLength=central.readUInt16LE(cursor+30),commentLength=central.readUInt16LE(cursor+32),attributes=central.readUInt32LE(cursor+38),local=central.readUInt32LE(cursor+42),next=cursor+46+nameLength+extraLength+commentLength;
  if(next>central.length||!nameLength||nameLength>880||central.readUInt16LE(cursor+34)||flags&~0x080e||![0,8].includes(method)||method===8&&compressed===0||[compressed,expanded,local].includes(0xffffffff)||(attributes&0x10)||![0,0x8000].includes((attributes>>>16)&0xf000))fail('invalid-archive','ZIP 含有加密、連結、目錄或不支援的格式。');
  const raw=central.subarray(cursor+46,cursor+46+nameLength);if(!(flags&0x800)&&raw.some(v=>v>127))fail('invalid-archive','ZIP 檔名編碼不明。');const name=safePath(new TextDecoder('utf-8',{fatal:true}).decode(raw)),key=name.toLowerCase(),row=l.rows.get(key);
  if(seen.has(key)||!row||row.path!==name||expanded!==row.bytes||!integer(compressed,MAX_ARCHIVE)||method===0&&compressed!==expanded)fail('invalid-archive','ZIP 內容與固定元件清單不符。');seen.add(key);extras(central.subarray(cursor+46+nameLength,cursor+46+nameLength+extraLength));
  if(local+30>offset)fail('invalid-archive','ZIP 本機標頭越界。');const header=await bytes(f,local,30),localName=header.readUInt16LE(26),localExtra=header.readUInt16LE(28),start=local+30+localName+localExtra;
  if(header.readUInt32LE(0)!==0x04034b50||header.readUInt16LE(6)!==flags||header.readUInt16LE(8)!==method||localName!==nameLength||start+compressed>offset)fail('invalid-archive','ZIP 本機標頭與中央目錄不符。');const extra=await bytes(f,local+30,localName+localExtra);if(!extra.subarray(0,localName).equals(raw))fail('invalid-archive','ZIP 本機檔名不符。');extras(extra.subarray(localName));
  const values=[crc,compressed,expanded],localValues=[header.readUInt32LE(14),header.readUInt32LE(18),header.readUInt32LE(22)];let endAt=start+compressed;
  if(flags&8){if(localValues.some((v,i)=>v!==0&&v!==values[i])||endAt+12>offset)fail('invalid-archive','ZIP 資料描述不符。');let d=await bytes(f,endAt,12);if(d.readUInt32LE(0)===0x08074b50){endAt+=4;if(endAt+12>offset)fail('invalid-archive','ZIP 資料描述截斷。');d=await bytes(f,endAt,12);}if([0,4,8].some((p,i)=>d.readUInt32LE(p)!==values[i]))fail('invalid-archive','ZIP 資料描述不符。');endAt+=12;
  }else if(localValues.some((v,i)=>v!==values[i]))fail('invalid-archive','ZIP 本機大小或 CRC 不符。');
  entries.push({row,method,flags,crc,compressed,local,start,end:endAt});cursor=next;
 }
 if(cursor!==central.length)fail('invalid-archive','ZIP 中央目錄長度不符。');let boundary=0;for(const e of [...entries].sort((a,b)=>a.local-b.local)){if(e.local!==boundary)fail('invalid-archive','ZIP 有重疊或未列出的檔案。');boundary=e.end;}if(boundary!==offset)fail('invalid-archive','ZIP 資料範圍不連續。');return entries;
}
/** Offline, fixed-catalog installer. No network and no execution of package contents. */
export function createLightComponentInstallation(config:LightComponentInstallationConfig):ComponentInstallation {
 const root=resolve(config.componentsRoot),catalogPath=resolve(config.catalogPath),platform=config.platform??process.platform,arch=config.arch??process.arch,supported=platform==='win32'&&arch==='x64';
 if(!isAbsolute(config.componentsRoot)||!isAbsolute(config.catalogPath)||basename(root).toLowerCase()!=='components'||root===parse(root).root||root.startsWith('\\\\')||inside(root,catalogPath)||/[\u0000-\u001f]/.test(root+catalogPath))throw new Error('Light installer requires trusted absolute component/catalog paths');
 let active:Job|undefined;const windows=config.inspectWindowsLocation??inspectWindowsStorageLocation;
 function platformCheck():void{if(!supported)fail('unavailable','輕量 ONNX 元件目前只提供 Windows x64；Mac 請使用原有 CPU 方式。');}
 function emit(cb:((p:ComponentProgress)=>void)|undefined,value:ComponentProgress):void{try{cb?.(value);}catch{}}
 async function guard(paths:readonly string[]):Promise<void>{const existing=new Set<string>();for(const file of paths){let p=resolve(file);for(;;){try{const s=await lstat(p);if(s.isSymbolicLink())fail('invalid-output','元件位置含有連結，已保留。');existing.add(p);}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}const parent=dirname(p);if(parent===p)break;p=parent;}}const result=windows(parse(root).root,[...existing]);if(![2,3,6].includes(result.driveType)||result.reparsePath!==null)fail('invalid-output','輕量元件須儲存在沒有重新導向的本機磁碟。');}
 async function load():Promise<Loaded>{platformCheck();try{const raw=await small(catalogPath),c=json(raw) as Catalog&{schemaVersion:number;kind:string;target:string;modelManifestSha256:string};
  if(c.schemaVersion!==1||c.kind!=='belka-light-component-package'||c.runtimeId!==ID||c.target!=='win32-x64'||c.modelManifestSha256!==MODEL_SHA||!c.archive||safePath(c.archive.file)!==basename(c.archive.file)||!integer(c.archive.bytes,MAX_ARCHIVE)||!c.archive.bytes||!HASH.test(c.archive.sha256)||!Array.isArray(c.files)||!c.files.length||c.files.length>MAX_FILES)throw new Error('Invalid catalog');
  const rows=new Map<string,Row>(),directories=new Set<string>();let expanded=0;
  for(const r of c.files){const path=safePath(r.path),key=path.toLowerCase();if(!integer(r.bytes,MAX_FILE)||!HASH.test(r.sha256)||rows.has(key)||[READY,FULL,GUARD].some(p=>p.toLowerCase()===key)||key.endsWith('.light-part'))throw new Error('Invalid catalog row');expanded+=r.bytes;rows.set(key,{path,bytes:r.bytes,sha256:r.sha256});const parts=path.split('/');for(let i=1;i<parts.length;i++)directories.add(parts.slice(0,i).join('/'));}
  if(expanded>MAX_EXPANDED||[...directories].some(p=>rows.has(p.toLowerCase()))||!c.sizes||c.sizes.expandedBytes!==expanded||c.sizes.downloadBytes!==c.archive.bytes||!integer(c.sizes.peakDiskBytes,1_200_000_000)||c.sizes.peakDiskBytes<expanded+c.archive.bytes)throw new Error('Invalid sizes');
  for(const p of ['python/python.exe','tools/bank.py','source-receipt.json','source/src/live_portrait_wrapper.py','models/model-manifest.json'])if(!rows.has(p.toLowerCase()))throw new Error('Missing required path');if(rows.get('models/model-manifest.json')!.sha256!==MODEL_SHA)throw new Error('Wrong model manifest');
  const sha256=hash(raw),suffix=sha256.slice(0,24);return {catalog:c,sha256,rows,directories,pending:join(root,'.pending-light-'+suffix),final:join(root,'light-'+suffix),lock:join(root,'.install-light-'+suffix+'.lock')};
 }catch(e){if(e instanceof ComponentInstallationError&&e.code==='unavailable')throw e;fail('invalid-manifest','輕量元件清單不完整，請重新取得完整主程式。');}}
 async function inventory(folder:string,l:Loaded,pending:boolean):Promise<string[]>{await noLinks(folder);if(await realpath(folder)!==folder||!(await lstat(folder)).isDirectory())fail('invalid-output','元件資料夾位置不符。');const found=new Set<string>(),paths:string[]=[folder],queue=[folder];let count=0;
  while(queue.length){const parent=queue.pop()!;for(const name of await readdir(parent)){const p=join(parent,name),rel=relative(folder,p).split(sep).join('/'),lower=rel.toLowerCase(),s=await lstat(p);if(++count>MAX_FILES*4||s.isSymbolicLink()||found.has(lower))fail('invalid-output','元件資料夾含有連結或重複路徑。');found.add(lower);paths.push(p);
   if(s.isDirectory()){if(!l.directories.has(rel))fail('invalid-output','元件資料夾含有其他資料夾，已全部保留。');queue.push(p);}else if(s.isFile()){
    const row=l.rows.get(lower),partial=pending&&rel.endsWith('.light-part')?l.rows.get(lower.slice(0,-11)):undefined;
    if(row){if(row.path!==rel||s.size!==row.bytes)fail('invalid-output','元件檔案大小或路徑不符。');}
    else if(partial){if(partial.path+'.light-part'!==rel||s.size>partial.bytes)fail('invalid-output','元件暫存檔不符。');}
    else if(![READY,FULL,...(pending?[GUARD]:[])].includes(rel)||s.size>MAX_JSON)fail('invalid-output','元件資料夾含有其他檔案，已全部保留。');
   }else fail('invalid-output','元件資料夾含有特殊檔案。');
  }}return paths;
 }
 async function ready(folder:string,l:Loaded,complete=false):Promise<ComponentRuntimePaths|null>{try{
  await noLinks(folder);const r=json(await small(join(folder,READY),65536));if(r.schemaVersion!==1||r.kind!=='belka-light-component-ready-v1'||r.status!=='ready'||r.runtimeId!==ID||r.catalogSha256!==l.sha256||r.target!=='win32-x64'||r.modelManifestSha256!==MODEL_SHA||r.capability?.engine!=='onnx'||r.capability?.torchRequired!==false||r.capability?.packageFilesVerified!==true||r.capability?.firstInference!=='NOT_RUN'||!integer(r.runtimeReceiptBytes,MAX_JSON))return null;
  const raw=await small(join(folder,FULL));if(raw.length!==r.runtimeReceiptBytes||hash(raw)!==r.runtimeReceiptSha256)return null;const full=json(raw);if(full.schemaVersion!==1||full.kind!=='belka-light-runtime-install-v1'||full.status!=='ready'||full.runtimeId!==ID||full.catalogSha256!==l.sha256||full.modelManifestSha256!==MODEL_SHA||JSON.stringify(full.files)!==JSON.stringify(l.catalog.files))return null;
  for(const row of l.catalog.files){const file=join(folder,...row.path.split('/'));await noLinks(file);const s=await lstat(file);if(!s.isFile()||s.size!==row.bytes)return null;}if(complete)await guard(await inventory(folder,l,false));return runtimePaths(folder);
 }catch{return null;}}
 async function pointer():Promise<{raw:Buffer;info:BigIntStats}|undefined>{try{const p=join(root,POINTER),raw=await small(p,16384),v=json(raw);if(v.schemaVersion!==1||v.runtimeId!==ID||v.target!=='win32-x64'||!HASH.test(v.catalogSha256??'')||v.directory!=='light-'+v.catalogSha256.slice(0,24)||Object.keys(v).sort().join(',')!=='catalogSha256,directory,runtimeId,schemaVersion,target')fail('invalid-output','既有輕量元件指標不明，已完整保留。');return {raw,info:await lstat(p,{bigint:true})};}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return undefined;throw e;}}
 async function status(l:Loaded):Promise<ComponentStatus>{try{const p=await pointer();if(p&&json(p.raw).catalogSha256===l.sha256){const paths=await ready(l.final,l,true);if(paths)return {ready:true,origin:'installed',paths};}}catch{}return {ready:false,reason:'輕量元件尚未安裝；請選擇隨附的離線元件 ZIP。'};}
 async function fileHash(file:string,job:Job):Promise<string>{const f=await open(file,'r');try{return await handleHash(f,job);}finally{await f.close();}}
 async function handleHash(f:FileHandle,job:Job):Promise<string>{const h=createHash('sha256'),buffer=Buffer.alloc(65536);let at=0;for(;;){stop(job);const r=await f.read(buffer,0,buffer.length,at);if(!r.bytesRead)break;h.update(buffer.subarray(0,r.bytesRead));at+=r.bytesRead;}stop(job);return h.digest('hex');}
 async function writeJson(file:string,value:unknown):Promise<void>{await noLinks(file,true);const f=await open(file,'wx',0o600);try{await f.writeFile(JSON.stringify(value)+'\n');await f.sync();}finally{await f.close();}}
 async function acquireLock(l:Loaded):Promise<{handle:FileHandle;info:BigIntStats}>{for(let attempt=0;attempt<2;attempt++){
  let created:FileHandle|undefined,identity:BigIntStats|undefined;
  try{created=await open(l.lock,'wx',0o600);identity=await created.stat({bigint:true});await created.writeFile(String(process.pid));return {handle:created,info:await created.stat({bigint:true})};}catch(e){
   if(created){identity??=await created.stat({bigint:true}).catch(()=>undefined);await created.close().catch(()=>{});if(identity){try{await noLinks(l.lock);const now=await lstat(l.lock,{bigint:true}),raw=await small(l.lock,32);if(now.isFile()&&!now.isSymbolicLink()&&now.dev===identity.dev&&now.ino===identity.ino&&now.nlink===1n&&String(process.pid).startsWith(raw.toString()))await unlink(l.lock);}catch{}}throw e;}
   if((e as NodeJS.ErrnoException).code!=='EEXIST')throw e;
  }
  if(attempt)fail('busy','另一個程序正在安裝輕量元件。');const before=await lstat(l.lock,{bigint:true}),raw=await small(l.lock,32),pid=raw.toString();if(!/^[1-9][0-9]{0,9}$/.test(pid)||Number(pid)>2147483647)fail('busy','輕量元件安裝鎖內容不明，已保留。');let dead=false;try{process.kill(Number(pid),0);}catch(e){dead=(e as NodeJS.ErrnoException).code==='ESRCH';}if(!dead||!same(before,await lstat(l.lock,{bigint:true}))||!(await small(l.lock,32)).equals(raw))fail('busy','另一個程序可能仍在安裝輕量元件。');await unlink(l.lock);
 }throw new Error('Unreachable lock acquisition');}
 async function extract(f:FileHandle,e:Entry,l:Loaded,job:Job,cb:((p:ComponentProgress)=>void)|undefined,done:{bytes:number;files:number;last:number}):Promise<void>{
  const target=join(l.pending,...e.row.path.split('/')),part=target+'.light-part';await noLinks(target,true);await mkdir(dirname(target),{recursive:true});await noLinks(dirname(target));
  try{const s=await lstat(target);if(!s.isFile()||s.size!==e.row.bytes||await fileHash(target,job)!==e.row.sha256)fail('invalid-output','既有暫存元件與固定清單不符，已保留。');done.bytes+=e.row.bytes;done.files++;return;}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
  try{const s=await lstat(part);if(!s.isFile()||s.isSymbolicLink()||s.size>e.row.bytes)fail('invalid-output','既有暫存檔不明，已保留。');await unlink(part);}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
  stop(job);const out=await open(part,'wx',0o600),h=createHash('sha256');let actual=0,crc=0xffffffff;
  const source=e.compressed?Readable.from((async function*(){let at=0;while(at<e.compressed){stop(job);const data=await bytes(f,e.start+at,Math.min(32768,e.compressed-at));at+=data.length;yield data;}})()):undefined,inflate=e.method===8?createInflateRaw({chunkSize:32768}):undefined;
  if(source&&inflate){source.on('error',error=>inflate.destroy(error));source.pipe(inflate);}const stream=inflate??source,abort=()=>{source?.destroy(job.failure);inflate?.destroy(job.failure);};job.abort.signal.addEventListener('abort',abort,{once:true});
  try{if(stream)for await(const chunk of stream){stop(job);const b=chunk as Buffer;actual+=b.length;if(actual>e.row.bytes)fail('invalid-archive','ZIP 實際展開量超過固定清單。');h.update(b);crc=crcUpdate(crc,b);await out.writeFile(b);const now=Date.now();if(now-done.last>120){done.last=now;emit(cb,{phase:'extracting',message:'正在安裝輕量製作元件',completedBytes:done.bytes+actual,totalBytes:l.catalog.sizes.expandedBytes,completedFiles:done.files,totalFiles:l.catalog.files.length});}stop(job);}
   if(actual!==e.row.bytes||h.digest('hex')!==e.row.sha256||((crc^0xffffffff)>>>0)!==e.crc||inflate&&inflate.bytesWritten!==e.compressed)fail('invalid-archive','ZIP 檔案雜湊、大小或 CRC 不符。');await out.sync();
  }finally{job.abort.signal.removeEventListener('abort',abort);source?.destroy();inflate?.destroy();await out.close();}
  stop(job);await noLinks(target,true);try{await lstat(target);fail('invalid-output','安裝目標在展開期間出現其他檔案，已保留。');}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}await rename(part,target);done.bytes+=actual;done.files++;
 }
 async function publish(l:Loaded,old:Awaited<ReturnType<typeof pointer>>,job:Job):Promise<void>{
  stop(job);const current=await pointer();if(Boolean(old)!==Boolean(current)||old&&current&&(!old.raw.equals(current.raw)||!same(old.info,current.info)))fail('invalid-output','輕量元件指標在設定期間變更，尚未啟用。');await noLinks(join(root,POINTER),true);
  const temp=join(root,'.CURRENT-LIGHT-'+randomUUID()+'.tmp');try{await writeJson(temp,{schemaVersion:1,runtimeId:ID,target:'win32-x64',catalogSha256:l.sha256,directory:basename(l.final)});stop(job);await rename(temp,join(root,POINTER));}finally{try{await unlink(temp);}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}}stop(job);
 }
 return {
  async plan(){const l=await load(),s=await status(l);return {runtimeId:ID,target:'win32-x64',manifestSha256:l.sha256,downloadBytes:l.catalog.sizes.downloadBytes,expandedBytes:l.catalog.sizes.expandedBytes,peakDiskBytes:l.catalog.sizes.peakDiskBytes,sources:[l.catalog.archive.file],ready:s.ready,reusedDeveloperRuntime:false};},
  async installedReady(){if(!supported)return {ready:false,reason:'輕量元件目前只提供 Windows x64。'};try{return await status(await load());}catch(e){return {ready:false,reason:e instanceof Error?e.message:'輕量元件清單未就緒。'};}},
  async install(input={}){
   platformCheck();if(active)fail('busy','輕量元件正在安裝中。');if(input.signal?.aborted)fail('cancelled','已取消輕量元件安裝。');let finish!:()=>void;const job:Job={abort:new AbortController(),finished:new Promise<void>(r=>{finish=r;}),finish:()=>finish()};active=job;
   const cancel=()=>{job.failure??=new ComponentInstallationError('cancelled','已取消；完成的輕量元件暫存保留，可重新選擇同一 ZIP 繼續。');job.abort.abort();};input.signal?.addEventListener('abort',cancel,{once:true});const timer=setTimeout(()=>{job.failure??=new ComponentInstallationError('timeout','輕量元件安裝逾時；完成部分已保留。');job.abort.abort();},config.timeoutMs??30*60*1000);
   let l:Loaded|undefined,lock:Awaited<ReturnType<typeof acquireLock>>|undefined,archive:FileHandle|undefined;
   try{l=await load();stop(job);const oldStatus=await status(l);if(oldStatus.paths){stop(job);return oldStatus.paths;}
    await guard([root]);await noLinks(root,true);await mkdir(root,{recursive:true});if(await realpath(root)!==root)fail('invalid-output','元件資料位置與設定不符。');lock=await acquireLock(l);const old=await pointer();stop(job);
    try{await lstat(l.final);const orphan=await ready(l.final,l,true);if(!orphan)fail('invalid-output','同名輕量元件資料夾未通過檢查，已完整保留。');await publish(l,old,job);return orphan;}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
    emit(input.onProgress,{phase:'selecting',message:'請選擇隨附的輕量元件 ZIP；不需要自行解壓縮。'});stop(job);const selected=config.archivePath??await new Promise<string|null|undefined>((resolveChoice,reject)=>{const aborted=()=>reject(job.failure);job.abort.signal.addEventListener('abort',aborted,{once:true});if(job.failure){aborted();return;}Promise.resolve(config.selectArchive?.()).then(resolveChoice,reject).finally(()=>job.abort.signal.removeEventListener('abort',aborted));});stop(job);if(!selected)fail('cancelled','已取消選擇輕量元件包。');if(!isAbsolute(selected)||selected.startsWith('\\\\'))fail('invalid-archive','請選擇本機磁碟上的輕量元件 ZIP。');await noLinks(selected);archive=await open(selected,'r');const archiveInfo=await archive.stat({bigint:true});if(!archiveInfo.isFile()||archiveInfo.size!==BigInt(l.catalog.archive.bytes))fail('invalid-archive','所選 ZIP 大小不符合這個版本的元件包。');
    emit(input.onProgress,{phase:'checking-archive',message:'正在核對完整輕量元件 ZIP',completedBytes:0,totalBytes:l.catalog.archive.bytes});if(await handleHash(archive,job)!==l.catalog.archive.sha256)fail('invalid-archive','所選 ZIP 的 SHA-256 不符，尚未展開任何元件。');stop(job);const entries=await inspectZip(archive,l.catalog.archive.bytes,l,job);stop(job);
    const free=config.freeDiskBytes?await config.freeDiskBytes(root):await statfs(root).then(s=>Number(s.bavail)*Number(s.bsize));if(free<l.catalog.sizes.expandedBytes+4*1024*1024)fail('insufficient-space','輕量元件展開需要更多可用空間；請釋放空間後重試。');
    await noLinks(l.pending,true);let fresh=false;try{await lstat(l.pending);}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;await mkdir(l.pending);fresh=true;}
    const marker={schemaVersion:1,kind:'belka-light-pending-v1',runtimeId:ID,catalogSha256:l.sha256};if(fresh)await writeJson(join(l.pending,GUARD),marker);else {try{if(JSON.stringify(json(await small(join(l.pending,GUARD),16384)))!==JSON.stringify(marker))fail('invalid-output','既有暫存資料夾沒有這次安裝的所有權紀錄，已保留。');}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT'||!await ready(l.pending,l,true))throw error;await writeJson(join(l.pending,GUARD),marker);}}await guard(await inventory(l.pending,l,true));stop(job);
    const done={bytes:0,files:0,last:0};emit(input.onProgress,{phase:'extracting',message:'正在安裝輕量製作元件',completedBytes:0,totalBytes:l.catalog.sizes.expandedBytes,completedFiles:0,totalFiles:l.catalog.files.length});stop(job);for(const entry of entries)await extract(archive,entry,l,job,input.onProgress,done);stop(job);
    if(!same(archiveInfo,await archive.stat({bigint:true})))fail('invalid-archive','ZIP 在安裝期間變更，尚未啟用。');for(const row of l.catalog.files){stop(job);if(await fileHash(join(l.pending,...row.path.split('/')),job)!==row.sha256)fail('invalid-output','元件在展開後有變更，尚未啟用。');}
    if(hash(await small(join(l.pending,'models/model-manifest.json')))!==MODEL_SHA)fail('invalid-output','輕量模型清單不符。');
    const full={schemaVersion:1,kind:'belka-light-runtime-install-v1',status:'ready',runtimeId:ID,catalogSha256:l.sha256,modelManifestSha256:MODEL_SHA,files:l.catalog.files};
    for(const name of [FULL,READY]){try{const raw=await small(join(l.pending,name));const prior=json(raw);if(prior.catalogSha256!==l.sha256||prior.runtimeId!==ID)fail('invalid-output','暫存收據與這次安裝不符，已保留。');await unlink(join(l.pending,name));}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}}
    await writeJson(join(l.pending,FULL),full);const fullRaw=await small(join(l.pending,FULL));await writeJson(join(l.pending,READY),{schemaVersion:1,kind:'belka-light-component-ready-v1',status:'ready',runtimeId:ID,target:'win32-x64',catalogSha256:l.sha256,modelManifestSha256:MODEL_SHA,capability:{engine:'onnx',providers:['DmlExecutionProvider','CPUExecutionProvider'],torchRequired:false,packageFilesVerified:true,firstInference:'NOT_RUN'},runtimeReceiptBytes:fullRaw.length,runtimeReceiptSha256:hash(fullRaw)});stop(job);
    await guard(await inventory(l.pending,l,true));const markerRaw=await small(join(l.pending,GUARD),16384);if(JSON.stringify(json(markerRaw))!==JSON.stringify(marker))fail('invalid-output','安裝所有權紀錄在過程中變更。');await unlink(join(l.pending,GUARD));stop(job);
    if(!await ready(l.pending,l,true))fail('invalid-output','輕量元件最終收據或內容不完整。');emit(input.onProgress,{phase:'publishing',message:'輕量元件已通過檔案檢查，正在啟用。',completedBytes:done.bytes,totalBytes:l.catalog.sizes.expandedBytes,completedFiles:done.files,totalFiles:l.catalog.files.length});stop(job);
    try{await lstat(l.final);fail('invalid-output','輕量元件目的資料夾已存在，沒有覆寫。');}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}await noLinks(l.pending);await rename(l.pending,l.final);stop(job);await publish(l,old,job);const paths=await ready(l.final,l);if(!paths)fail('invalid-output','啟用後的元件收據檢查未通過。');stop(job);emit(input.onProgress,{phase:'ready',message:'輕量元件檔案已備妥；首次製作時會實際驗證 ONNX 推論。',completedBytes:done.bytes,totalBytes:l.catalog.sizes.expandedBytes,completedFiles:done.files,totalFiles:l.catalog.files.length});stop(job);return paths;
   }catch(e){if(job.failure)throw job.failure;if(e instanceof ComponentInstallationError)throw e;const code=(e as NodeJS.ErrnoException).code;throw new ComponentInstallationError(code==='ENOSPC'?'insufficient-space':'invalid-output',code==='ENOSPC'?'輕量元件安裝空間不足；完成部分已保留。':'輕量元件安裝未完成；完成部分及原有元件已保留。',{cause:e instanceof Error?e.message:String(e)});}
   finally{clearTimeout(timer);input.signal?.removeEventListener('abort',cancel);await archive?.close().catch(()=>{});if(lock&&l){await lock.handle.close().catch(()=>{});try{const now=await lstat(l.lock,{bigint:true});if(same(lock.info,now)&&(await small(l.lock,32)).toString()===String(process.pid))await unlink(l.lock);}catch{}}active=undefined;job.finish();}
  },
  async cancel(){if(!active)return;const job=active;job.failure??=new ComponentInstallationError('cancelled','已取消輕量元件安裝；完成部分已保留。');job.abort.abort();await job.finished;},
 };
}