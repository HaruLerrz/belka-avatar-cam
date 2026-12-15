import {createHash,randomUUID} from 'node:crypto';
import {createReadStream,type BigIntStats} from 'node:fs';
import {lstat,readFile,readdir,realpath,open,unlink,rmdir} from 'node:fs/promises';
import {basename,dirname,isAbsolute,join,parse,relative,resolve,sep} from 'node:path';
import {inspectWindowsStorageLocation,type WindowsLocationInspection} from './portable-storage.js';

export type ComponentStorageMode='cpu'|'cuda';
export interface ComponentStorageItem {mode:ComponentStorageMode;bytes:number;logicalBytes:number;removable:boolean;reason?:string}
export interface ComponentStorageSnapshot {supported:boolean;totalBytes:number;logicalBytes:number;items:ComponentStorageItem[]}
export interface ComponentStorageProgress {phase:'checking'|'removing';completedBytes:number;totalBytes:number}
export interface ComponentStorageConfig {
 /** Trusted main-process paths. Never accept either path from renderer IPC. */
 componentsRoot:string;bootstrapRoot:string;platform?:NodeJS.Platform;arch?:string;
 /** Metadata boundary for small cross-platform fixtures. Normal callers use the built-in Windows query. */
 inspectWindowsLocation?:(driveRoot:string,paths:readonly string[])=>WindowsLocationInspection;
 /** Small fixture I/O failure boundary; production callers omit it. */
 unlinkFile?:(file:string)=>Promise<void>;
}
export interface ComponentStorage {
 inspect():Promise<ComponentStorageSnapshot>;
 remove(modes:readonly ComponentStorageMode[],onProgress?:(value:ComponentStorageProgress)=>void):Promise<{removedBytes:number}>;
}
export class ComponentStorageError extends Error {
 constructor(readonly code:'unsupported'|'busy'|'unsafe'|'changed'|'incomplete',message:string){super(message);this.name='ComponentStorageError';}
}
interface Row {path:string;size:number;sha256:string}
interface Catalog {mode:ComponentStorageMode;sha256:string;runtimeId:string;folder:string;pointer:string;manifestPath:string;expected:Map<string,Row>;expandedBytes:number}
interface Entry {path:string;relative:string;info:BigIntStats;sha256?:string}
interface Intent {path:string;bytes:Buffer;entry:Entry;value:Record<string,any>}
interface Owned {catalog:Catalog;pointer:Entry|undefined;pointerBytes:Buffer;files:Entry[];directories:Entry[];logicalBytes:number;intent?:Intent;recovery?:boolean}
const MODES=['cpu','cuda'] as const,READY='COMPONENT-READY.json',FULL='RUNTIME.json',MAX_FILES=20000,MAX_BYTES=10_000_000_000;
const HASH=/^[a-f0-9]{64}$/,sha=(v:Uint8Array)=>createHash('sha256').update(v).digest('hex');
function invalid(message='無法完整核對這份製作元件，所有檔案均已保留。'):never{throw new ComponentStorageError('unsafe',message);}
const int=(v:unknown,max=MAX_BYTES):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=max;
const inside=(root:string,file:string):boolean=>{const r=relative(root,file);return !!r&&r!=='..'&&!r.startsWith('..'+sep)&&!isAbsolute(r);};
const key=(v:string)=>v.toLowerCase();
function relativeFile(value:unknown):string {
 if(typeof value!=='string'||!value||value.length>220||value.includes('\\')||/[\u0000-\u001f\u007f<>:"|?*]/.test(value))invalid();
 if(value.split('/').some(p=>!p||p==='.'||p==='..'||/[. ]$/.test(p)||/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(p)))invalid();return value;
}
function object(v:unknown):v is Record<string,any>{return !!v&&typeof v==='object'&&!Array.isArray(v);}
function fileId(e:Entry):string{return e.info.ino===0n?'path:'+e.path:e.info.dev+':'+e.info.ino;}
function matches(a:Entry,b:BigIntStats,deletedLinks=0n):boolean {
 return b.isFile()&&!b.isSymbolicLink()&&a.info.dev===b.dev&&a.info.ino===b.ino&&a.info.size===b.size&&a.info.mtimeNs===b.mtimeNs&&a.info.birthtimeNs===b.birthtimeNs&&b.nlink===a.info.nlink-deletedLinks&&(deletedLinks>0n||a.info.ctimeNs===b.ctimeNs);
}
async function noLinks(file:string):Promise<void>{
 const parts:string[]=[];let at=resolve(file);for(;;){parts.push(at);const parent=dirname(at);if(parent===at)break;at=parent;}
 for(const p of parts.reverse()){const s=await lstat(p);if(s.isSymbolicLink())invalid('製作元件路徑含有連結或重新導向，已完整保留。');}
}
async function bounded(file:string,max:number):Promise<{bytes:Buffer;entry:Entry}>{
 await noLinks(file);const info=await lstat(file,{bigint:true});if(!info.isFile()||info.size>BigInt(max))invalid();
 const bytes=await readFile(file),after=await lstat(file,{bigint:true}),entry={path:file,relative:basename(file),info};if(!matches(entry,after)||bytes.length!==Number(info.size))invalid();return {bytes,entry};
}
function parseJson(raw:Uint8Array):Record<string,any>{const value:unknown=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));if(!object(value))invalid();return value;}
function rows(value:unknown):Map<string,Row>{
 if(!Array.isArray(value)||!value.length||value.length>MAX_FILES)invalid();const result=new Map<string,Row>();
 for(const entry of value){if(!object(entry)||!int(entry.size)||typeof entry.sha256!=='string'||!HASH.test(entry.sha256))invalid();const path=relativeFile(entry.path),lower=key(path);if(result.has(lower)||[key(READY),key(FULL)].includes(lower))invalid();result.set(lower,{path,size:entry.size,sha256:entry.sha256});}
 for(const row of result.values()){const parts=row.path.split('/');for(let i=1;i<parts.length;i++)if(result.has(key(parts.slice(0,i).join('/'))))invalid();}
 return result;
}
function verification(value:unknown,mode:ComponentStorageMode):boolean{
 return object(value)&&value.cpuModulesImported===true&&(mode==='cpu'?value.torchCudaBuild===null:value.torchCudaBuild==='11.8'&&value.cudaAvailable===true&&value.actualDevice==='cuda'&&value.cudaTensorProbe==='PASS');
}
function freedBytes(entries:readonly Entry[]):number{
 const groups=new Map<string,{size:bigint;links:bigint;count:bigint}>();
 for(const e of entries){const id=fileId(e),old=groups.get(id);if(old){if(old.size!==e.info.size||old.links!==e.info.nlink)invalid('元件共用檔案在檢查時變更，請稍後重試。');old.count++;}else groups.set(id,{size:e.info.size,links:e.info.nlink,count:1n});}
 let total=0;for(const g of groups.values())if(g.count===g.links)total+=Number(g.size);return total;
}
/** Windows-only optional release. It does not inspect photographs or decide whether the
 * current avatar is saved: main must hold its busy/persisted-avatar guard around remove.
 * bytes are a conservative unique-content estimate, excluding externally hard-linked files;
 * they are not disk-allocation/cluster-size measurements. No cache/pending/developer roots.
 */
export function createComponentStorage(config:ComponentStorageConfig):ComponentStorage{
 const root=resolve(config.componentsRoot),bootstrap=resolve(config.bootstrapRoot),platform=config.platform??process.platform,arch=config.arch??process.arch;
 if([config.componentsRoot,config.bootstrapRoot].some(p=>typeof p!=='string'||!isAbsolute(p)||/[\u0000-\u001f]/.test(p))||root===parse(root).root||basename(root).toLowerCase()!=='components'||inside(root,bootstrap)||root===bootstrap||inside(bootstrap,root)||[root,bootstrap].some(p=>p.startsWith('\\\\')))throw new Error('Component release requires trusted absolute components/bootstrap paths');
 const removePath=config.unlinkFile??unlink;
 const supported=platform==='win32'&&arch==='x64',inspectWindows=config.inspectWindowsLocation??inspectWindowsStorageLocation;let busy=false;
 const changed=():never=>{throw new ComponentStorageError('changed','製作元件在檢查後有變更，已停止釋放；照片與人物素材保留。');};
 async function checkRoot():Promise<void>{await noLinks(root);const s=await lstat(root);if(!s.isDirectory()||resolve(await realpath(root))!==root)invalid('元件資料夾位置無法安全確認，已完整保留。');}
 async function catalog(mode:ComponentStorageMode):Promise<Catalog>{
  const name=mode==='cpu'?'runtime-manifest-win32-x64.json':'runtime-manifest-win32-x64-cuda.json',manifestPath=join(bootstrap,name),raw=await bounded(manifestPath,4*1024*1024),m=parseJson(raw.bytes);
  if(m.schemaVersion!==1||m.target!=='win32-x64'||typeof m.runtimeId!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(m.runtimeId)||mode==='cuda'&&(!object(m.modeExpected)||m.modeExpected.device!=='cuda'||m.modeExpected.torchCudaBuild!=='11.8'))invalid();
  const expected=rows(m.expectedFiles),expandedBytes=[...expected.values()].reduce((n,r)=>n+r.size,0);if(!int(expandedBytes)||m.sizes?.expandedBytes!==expandedBytes)invalid();const digest=sha(raw.bytes);
  return {mode,sha256:digest,runtimeId:m.runtimeId,manifestPath,expected,expandedBytes,folder:join(root,'runtime-'+digest.slice(0,24)),pointer:join(root,mode==='cpu'?'CURRENT.json':'CURRENT-CUDA.json')};
 }
 async function owned(c:Catalog):Promise<Owned>{
  await checkRoot();const pointer=await bounded(c.pointer,16384),p=parseJson(pointer.bytes);
  if(Object.keys(p).sort().join(',')!=='directory,manifestSha256,runtimeId,schemaVersion'||p.schemaVersion!==1||p.runtimeId!==c.runtimeId||p.manifestSha256!==c.sha256||p.directory!==basename(c.folder)||!/^runtime-[a-f0-9]{24}$/.test(p.directory))invalid('元件指標與這個版本不符，已完整保留。');
  await noLinks(c.folder);const folderInfo=await lstat(c.folder,{bigint:true}),canonical=await realpath(c.folder);if(!folderInfo.isDirectory()||canonical!==c.folder||!inside(root,canonical)||relative(root,canonical)!==basename(c.folder))invalid();
  const ready=await bounded(join(c.folder,READY),65536),r=parseJson(ready.bytes);
  if(r.schemaVersion!==1||r.status!=='ready'||r.runtimeId!==c.runtimeId||r.manifestSha256!==c.sha256||!verification(r.verification,c.mode)||!int(r.runtimeReceiptBytes,4*1024*1024)||!r.runtimeReceiptBytes||typeof r.runtimeReceiptSha256!=='string'||!HASH.test(r.runtimeReceiptSha256))invalid('這份元件沒有完整的已完成收據，已保留。');
  const full=await bounded(join(c.folder,FULL),4*1024*1024);if(full.bytes.length!==r.runtimeReceiptBytes||sha(full.bytes)!==r.runtimeReceiptSha256)invalid('元件完整收據的大小或雜湊不符，已保留。');
  const f=parseJson(full.bytes);if(f.schemaVersion!==1||f.schemaKind!=='belka-runtime-install-v1'||f.status!=='ready'||f.runtimeId!==c.runtimeId||f.manifestSha256!==c.sha256||!verification(f.verification,c.mode))invalid();
  const complete=rows(f.files);if(complete.size!==c.expected.size)invalid();for(const [name,row]of complete){const expected=c.expected.get(name);if(!expected||row.path!==expected.path||row.size!==expected.size||row.sha256!==expected.sha256)invalid();}
  const allowedDirectories=new Set<string>();for(const row of complete.values()){const parts=row.path.split('/');for(let i=1;i<parts.length;i++)allowedDirectories.add(key(parts.slice(0,i).join('/')));}
  const files:Entry[]=[],directories:Entry[]=[{path:c.folder,relative:'',info:folderInfo}],found=new Set<string>();
  const pending=[c.folder];while(pending.length){const parent=pending.pop()!;for(const name of await readdir(parent)){
   const file=join(parent,name),rel=relative(c.folder,file).split(sep).join('/'),lower=key(rel),info=await lstat(file,{bigint:true});
   if(!inside(c.folder,file)||info.isSymbolicLink()||found.has(lower)||found.size>MAX_FILES+2)invalid('製作元件含有連結或其他檔案，整個資料夾已保留。');found.add(lower);
   if(info.isDirectory()){if(!allowedDirectories.has(lower))invalid('製作元件含有其他資料夾，整個資料夾已保留。');directories.push({path:file,relative:rel,info});pending.push(file);}
   else if(info.isFile()){
    const row=complete.get(lower),special=lower===key(READY)?ready:lower===key(FULL)?full:undefined;
    if(!row&&!special||row&&Number(info.size)!==row.size||special&&!matches(special.entry,info))invalid('製作元件含有額外或不完整檔案，整個資料夾已保留。');
    files.push({path:file,relative:rel,info,...(row?{sha256:row.sha256}:{sha256:sha(special!.bytes)})});
   }else invalid();
  }}
  if(files.length!==complete.size+2||[...complete.keys()].some(name=>!found.has(name)))invalid('製作元件尚未完整安裝，已保留所有內容。');
  return {catalog:c,pointer:pointer.entry,pointerBytes:pointer.bytes,files,directories,logicalBytes:files.reduce((n,e)=>n+Number(e.info.size),0)+pointer.bytes.length};
 }

 function checkPointer(c:Catalog,bytes:Buffer):void{const p=parseJson(bytes);if(Object.keys(p).sort().join(',')!=='directory,manifestSha256,runtimeId,schemaVersion'||p.schemaVersion!==1||p.runtimeId!==c.runtimeId||p.manifestSha256!==c.sha256||p.directory!==basename(c.folder))invalid('元件指標已變更，已完整保留。');}
 const entries=(o:Owned):Entry[]=>[...o.files,...(o.pointer?[o.pointer]:[])];
 async function readIntent(c:Catalog):Promise<Intent|undefined>{
  const path=join(root,'.release-'+c.sha256.slice(0,24)+'.json');let saved;try{saved=await bounded(path,256*1024);}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return undefined;throw e;}
  const j=parseJson(saved.bytes),fields=['createdUtc','directory','kind','manifestSha256','mode','nonce','pointerSha256','pointerText','readySha256','readyText','runtimeId','schemaVersion'];
  if(Object.keys(j).sort().join(',')!==fields.sort().join(',')||j.schemaVersion!==1||j.kind!=='belka-component-release-v1'||j.mode!==c.mode||j.runtimeId!==c.runtimeId||j.manifestSha256!==c.sha256||j.directory!==basename(c.folder)||typeof j.nonce!=='string'||!/^[a-f0-9-]{36}$/.test(j.nonce)||typeof j.createdUtc!=='string'||typeof j.pointerText!=='string'||Buffer.byteLength(j.pointerText)>16384||sha(Buffer.from(j.pointerText))!==j.pointerSha256||typeof j.readyText!=='string'||Buffer.byteLength(j.readyText)>65536||sha(Buffer.from(j.readyText))!==j.readySha256)invalid('上次釋放紀錄無法完整核對，已保留所有內容。');
  checkPointer(c,Buffer.from(j.pointerText));const r=parseJson(Buffer.from(j.readyText));if(r.schemaVersion!==1||r.status!=='ready'||r.runtimeId!==c.runtimeId||r.manifestSha256!==c.sha256||!verification(r.verification,c.mode)||!int(r.runtimeReceiptBytes,4*1024*1024)||!HASH.test(r.runtimeReceiptSha256??''))invalid();
  return {path,bytes:saved.bytes,entry:saved.entry,value:j};
 }
 async function recover(c:Catalog,intent:Intent):Promise<Owned>{
  await checkRoot();const r=parseJson(Buffer.from(intent.value.readyText)),pointerBytes=Buffer.from(intent.value.pointerText);let pointer:Entry|undefined;
  try{const p=await bounded(c.pointer,16384);if(!p.bytes.equals(pointerBytes))invalid('元件指標已更新，舊釋放紀錄已保留。');pointer=p.entry;}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
  let folder:BigIntStats;try{await noLinks(c.folder);folder=await lstat(c.folder,{bigint:true});}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return {catalog:c,pointer,pointerBytes,files:[],directories:[],logicalBytes:pointer?Number(pointer.info.size):0,intent,recovery:true};throw e;}
  if(!pointer||!folder.isDirectory()||await realpath(c.folder)!==c.folder||!inside(root,c.folder))invalid();
  const allowedDirectories=new Set<string>();for(const row of c.expected.values()){const parts=row.path.split('/');for(let i=1;i<parts.length;i++)allowedDirectories.add(key(parts.slice(0,i).join('/')));}
  const files:Entry[]=[],directories:Entry[]=[{path:c.folder,relative:'',info:folder}],seen=new Set<string>(),pending=[c.folder];
  while(pending.length){const parent=pending.pop()!;for(const name of await readdir(parent)){
   const path=join(parent,name),rel=relative(c.folder,path).split(sep).join('/'),lower=key(rel),info=await lstat(path,{bigint:true});if(info.isSymbolicLink()||seen.has(lower)||seen.size>MAX_FILES+2||!inside(c.folder,path))invalid();seen.add(lower);
   if(info.isDirectory()){if(!allowedDirectories.has(lower))invalid('未完成釋放的元件含有其他資料夾，已完整保留。');directories.push({path,relative:rel,info});pending.push(path);}
   else if(info.isFile()){
    const row=c.expected.get(lower);let digest:string|undefined;
    if(row){if(Number(info.size)!==row.size)invalid();digest=row.sha256;}
    else if(lower===key(READY)){const saved=await bounded(path,65536);if(!saved.bytes.equals(Buffer.from(intent.value.readyText)))invalid();digest=intent.value.readySha256;}
    else if(lower===key(FULL)){const saved=await bounded(path,4*1024*1024);if(saved.bytes.length!==r.runtimeReceiptBytes||sha(saved.bytes)!==r.runtimeReceiptSha256)invalid();const full=parseJson(saved.bytes);if(full.schemaVersion!==1||full.schemaKind!=='belka-runtime-install-v1'||full.status!=='ready'||full.runtimeId!==c.runtimeId||full.manifestSha256!==c.sha256||!verification(full.verification,c.mode))invalid();const expected=rows(full.files);if(expected.size!==c.expected.size)invalid();for(const [name,row]of expected){const fixed=c.expected.get(name);if(!fixed||fixed.path!==row.path||fixed.size!==row.size||fixed.sha256!==row.sha256)invalid();}digest=r.runtimeReceiptSha256;}
    else invalid('未完成釋放的元件含有其他檔案，已完整保留。');
    files.push({path,relative:rel,info,sha256:digest!});
   }else invalid();
  }}
  return {catalog:c,pointer,pointerBytes,files,directories,logicalBytes:files.reduce((n,e)=>n+Number(e.info.size),0)+Number(pointer.info.size),intent,recovery:true};
 }
 async function resolveOwned(c:Catalog):Promise<Owned>{const intent=await readIntent(c);try{const value=await owned(c);return {...value,...(intent?{intent}:{})};}catch(error){if(intent)return recover(c,intent);throw error;}}
 async function prepareIntent(o:Owned):Promise<void>{
  if(o.recovery)return;
  const ready=await bounded(join(o.catalog.folder,READY),65536),value={schemaVersion:1,kind:'belka-component-release-v1',mode:o.catalog.mode,runtimeId:o.catalog.runtimeId,manifestSha256:o.catalog.sha256,directory:basename(o.catalog.folder),nonce:randomUUID(),createdUtc:new Date().toISOString(),pointerText:o.pointerBytes.toString('utf8'),pointerSha256:sha(o.pointerBytes),readyText:ready.bytes.toString('utf8'),readySha256:sha(ready.bytes)};
  const path=join(root,'.release-'+o.catalog.sha256.slice(0,24)+'.json'),bytes=Buffer.from(JSON.stringify(value)+'\n');
  if(o.intent){const current=await bounded(path,256*1024);if(!matches(o.intent.entry,current.entry.info)||!current.bytes.equals(o.intent.bytes))changed();await unlink(path);}
  const handle=await open(path,'wx',0o600);try{await handle.writeFile(bytes);await handle.sync();}finally{await handle.close();}
  const entry=(await bounded(path,256*1024)).entry;o.intent={path,bytes,entry,value};
 }
 async function clearIntent(o:Owned):Promise<void>{if(!o.intent)return;const current=await bounded(o.intent.path,256*1024);if(!matches(o.intent.entry,current.entry.info)||!current.bytes.equals(o.intent.bytes))changed();await unlink(o.intent.path);}
 function windowsGuard(items:readonly Owned[]):void{
  const paths=new Set<string>();for(const o of items)for(const e of [...entries(o),...o.directories,...(o.intent?[o.intent.entry]:[])]){let at=e.path;for(;;){paths.add(at);const parent=dirname(at);if(parent===at)break;at=parent;}}
  const result=inspectWindows(parse(root).root,[...paths]);if(![2,3,6].includes(result.driveType)||result.reparsePath!==null)invalid('元件位置含有重新導向或不是本機磁碟，已完整保留。');
 }
 const failure=(mode:ComponentStorageMode,error:unknown):ComponentStorageItem=>({mode,bytes:0,logicalBytes:0,removable:false,reason:(error as NodeJS.ErrnoException)?.code==='ENOENT'?'沒有這個版本的完整製作元件。':error instanceof ComponentStorageError?error.message:'無法完整核對這份製作元件，已保留。'});
 async function recheck(original:Owned):Promise<void>{
  const current=await resolveOwned(original.catalog);if(current.files.length!==original.files.length||current.directories.length!==original.directories.length||Boolean(original.pointer)!==Boolean(current.pointer)||original.pointer&&current.pointer&&!matches(original.pointer,current.pointer.info)||!current.pointerBytes.equals(original.pointerBytes))changed();
  const files=new Map(current.files.map(e=>[e.relative,e]));for(const e of original.files)if(!files.has(e.relative)||!matches(e,files.get(e.relative)!.info))changed();
  const dirs=new Map(current.directories.map(e=>[e.relative,e]));for(const e of original.directories){const n=dirs.get(e.relative)?.info;if(!n||n.isSymbolicLink()||!n.isDirectory()||n.dev!==e.info.dev||n.ino!==e.info.ino)changed();}
 }
 return {
  async inspect(){
   if(!supported)return {supported:false,totalBytes:0,logicalBytes:0,items:[]};
   if(busy)return {supported:true,totalBytes:0,logicalBytes:0,items:MODES.map(mode=>({mode,bytes:0,logicalBytes:0,removable:false,reason:'正在檢查或釋放製作元件。'}))};
   const ownedItems:Owned[]=[],items:ComponentStorageItem[]=[];
   for(const mode of MODES){try{const c=await catalog(mode);try{await lstat(join(root,'.install-'+c.sha256.slice(0,24)+'.lock'));throw new ComponentStorageError('busy','元件仍有安裝鎖，請先完成或取消安裝。');}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
     const value=await resolveOwned(c);windowsGuard([value]);ownedItems.push(value);const bytes=freedBytes(entries(value));items.push({mode,bytes,logicalBytes:value.logicalBytes,removable:true,...(value.recovery?{reason:'上次釋放未完成，可重試清理剩餘製作元件。'}:bytes<value.logicalBytes?{reason:'部分內容與其他位置共用，只計入能釋放的檔案。'}:{})});
    }catch(e){items.push(failure(mode,e));}}
   return {supported:true,totalBytes:freedBytes(ownedItems.flatMap(entries)),logicalBytes:ownedItems.reduce((n,o)=>n+o.logicalBytes,0),items};
  },
  async remove(modes,onProgress){
   if(!supported)throw new ComponentStorageError('unsupported','Mac 鏡頭仍與製作元件共用 Python，這個版本無法釋放。');
   if(!Array.isArray(modes)||modes.length<1||modes.length>2||modes.some(m=>!MODES.includes(m))||new Set(modes).size!==modes.length)throw new ComponentStorageError('unsafe','請選擇要釋放的 CPU 或 GPU 製作元件。');
   if(busy)throw new ComponentStorageError('busy','製作元件正在處理中，請稍後重試。');busy=true;
   const locks:{path:string;info:BigIntStats;handle:Awaited<ReturnType<typeof open>>}[]=[];
   const emit=(phase:ComponentStorageProgress['phase'],completedBytes:number,totalBytes:number,force=false):void=>{const now=Date.now();if(!force&&phase===lastPhase&&now-lastAt<120)return;lastAt=now;lastPhase=phase;try{onProgress?.({phase,completedBytes,totalBytes});}catch{}};let lastAt=0,lastPhase='';
   try{
    const catalogs:Catalog[]=[];for(const mode of MODES){try{catalogs.push(await catalog(mode));}catch(e){if(modes.includes(mode))throw e;}}
    await checkRoot();
    for(const c of catalogs){const path=join(root,'.install-'+c.sha256.slice(0,24)+'.lock');await noLinks(root);let handle:Awaited<ReturnType<typeof open>>;
     try{handle=await open(path,'wx',0o600);}catch(e){if((e as NodeJS.ErrnoException).code==='EEXIST')throw new ComponentStorageError('busy','元件仍有安裝或釋放工作，已保留所有內容。');throw e;}
     try{await handle.writeFile(String(process.pid));locks.push({path,handle,info:await handle.stat({bigint:true})});}catch(e){await handle.close();throw e;}
    }
    const selected:Owned[]=[];for(const mode of modes)selected.push(await resolveOwned(catalogs.find(c=>c.mode===mode)!));windowsGuard(selected);
    const allEntries=selected.flatMap(entries),total=allEntries.reduce((n,e)=>n+Number(e.info.size),0),estimated=freedBytes(allEntries);let completed=0;
    emit('checking',0,total,true);const checked=new Map<string,string>();
    for(const e of allEntries){const id=fileId(e);if(!checked.has(id)){const hash=createHash('sha256'),stream=createReadStream(e.path);for await(const chunk of stream)hash.update(chunk as Buffer);checked.set(id,hash.digest('hex'));}
     if(checked.get(id)!==(e.sha256??sha(selected.find(o=>o.pointer?.path===e.path)!.pointerBytes)))invalid('元件檔案雜湊不符，整個資料夾已保留。');if(!matches(e,await lstat(e.path,{bigint:true})))changed();completed+=Number(e.info.size);emit('checking',completed,total);
    }
    emit('checking',total,total,true);emit('removing',0,total,true);
    for(const o of selected){if((await catalog(o.catalog.mode)).sha256!==o.catalog.sha256)changed();await recheck(o);}windowsGuard(selected);
    for(const o of selected)await prepareIntent(o);
    completed=0;const deleted=new Map<string,bigint>();
    const removeFile=async(e:Entry):Promise<void>=>{await noLinks(e.path);await checkRoot();const info=await lstat(e.path,{bigint:true}),count=deleted.get(fileId(e))??0n;if(!matches(e,info,count))changed();await removePath(e.path);deleted.set(fileId(e),count+1n);completed+=Number(e.info.size);emit('removing',completed,total);};
    for(const o of selected){
     for(const e of o.files.filter(e=>![key(FULL),key(READY)].includes(key(e.relative))))await removeFile(e);
     for(const d of [...o.directories].filter(d=>d.relative).sort((a,b)=>b.path.length-a.path.length)){await noLinks(d.path);const info=await lstat(d.path,{bigint:true});if(!info.isDirectory()||info.dev!==d.info.dev||info.ino!==d.info.ino)changed();await rmdir(d.path);}
     for(const name of [FULL,READY]){const file=o.files.find(e=>key(e.relative)===key(name));if(file)await removeFile(file);}
     if(o.directories.length){await noLinks(o.catalog.folder);await rmdir(o.catalog.folder);}
     if(o.pointer)await removeFile(o.pointer);
     await clearIntent(o);
    }
    emit('removing',total,total,true);return {removedBytes:estimated};
   }catch(error){if(error instanceof ComponentStorageError)throw error;throw new ComponentStorageError('incomplete','元件釋放未完成，已保留未處理的檔案；照片與已準備人物不受影響。');}
   finally{
    for(const lock of locks.reverse()){await lock.handle.close().catch(()=>{});try{const now=await lstat(lock.path,{bigint:true});if(now.isFile()&&!now.isSymbolicLink()&&now.dev===lock.info.dev&&now.ino===lock.info.ino&&now.nlink===1n&&Number(now.size)===String(process.pid).length&&(await readFile(lock.path,'utf8'))===String(process.pid))await unlink(lock.path);}catch{}}
    busy=false;
   }
  }
 };
}
