import type {Stats} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {lstat,mkdir,open,readFile,rename,unlink} from 'node:fs/promises';
import path from 'node:path';

export interface MotionFailureContext {operation:'prepare'|'speaking'|'look-control'|'look-camera'|'expression';mode:'cpu'|'cuda'|'light';stage?:string}
export interface MotionFailureDiagnostic {id:string;code:string;stage?:string;reason:string;saved:boolean}
const MAX_FILE=65536,MAX_STDERR=32768,FILE='last-motion-error.json',KIND='belka-motion-diagnostic';
const text=(v:unknown,n:number)=>typeof v==='string'?v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,' ').slice(0,n):'';
const token=(v:unknown,n=100)=>text(v,n).replace(/[^\w.-]/g,'_');
function privatePayloads(v:unknown,n:number):string{
 const value=text(v,n).replace(/data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=\s]+/gi,'[image omitted]').replace(/[A-Za-z0-9+/=]{256,}/g,'[binary omitted]'),key=/["']?(?:landmarks(?:478)?|pixels|rgba)["']?\s*[:=]\s*\[/gi;let cursor=0,out='',match:RegExpExecArray|null;
 while((match=key.exec(value))){out+=value.slice(cursor,match.index)+'[pixel/landmark data omitted]';let end=key.lastIndex,depth=1,quote='';for(;end<value.length&&depth;end++){const c=value[end]!;if(quote){if(c==='\\')end++;else if(c===quote)quote='';}else if(c==='"'||c==="'")quote=c;else if(c==='[')depth++;else if(c===']')depth--;}
  cursor=end;key.lastIndex=end;
 }return out+value.slice(cursor);
}
function reasonFor(message:string,workerMessage:string,stderr:string,code:string,workerCode:string):string{
 const actual=workerMessage||stderr.trim().split(/[\r\n]+/).filter(Boolean).at(-1)||message;
 if(workerCode==='NativeDecodedBudgetError'||/decoded.{0,80}(budget|96\s*MiB)|96\s*MiB.{0,40}(budget|解碼)/i.test(actual+' '+stderr))return '這張場景產生的動態素材超過 96 MiB 解碼容量，已停止製作；原人物仍保留。請按「讓 AI 重整鏡頭畫面」，在第 1 階段補足人物周圍場景，再製作；原圖與元件保留。';
 if(code==='timeout')return '本機製作超過等待時間，已停止工作；原人物仍保留。';
 const short=actual.replace(/(?:[A-Za-z]:[\\/]|\/)(?:[^\s"'<>]*[\\/])*[^\s"'<>]*/g,'[本機路徑]').replace(/https?:\/\/\S+/g,'[網址]').replace(/[\r\n\t]+/g,' ').slice(0,240);
 return (short&&short!==message?'製作未完成：'+short:message||'本機製作未完成。')+' 原人物仍保留。';
}
function same(a:{dev:number;ino:number;size:number;mtimeMs:number},b:{dev:number;ino:number;size:number;mtimeMs:number}):boolean{return a.dev===b.dev&&a.ino===b.ino&&a.size===b.size&&a.mtimeMs===b.mtimeMs;}
async function absentOrStat(file:string){try{return await lstat(file);}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return null;throw e;}}
/** Only error metadata is accepted. Photo bytes, landmarks and arbitrary context objects never enter the receipt. */
export function createMotionDiagnostics(config:{root:string}){
 const root=path.resolve(config.root);let writes:Promise<void>=Promise.resolve();
 async function save(receipt:any):Promise<boolean>{
  await mkdir(root,{recursive:true});const directory=await lstat(root);if(!directory.isDirectory()||directory.isSymbolicLink())return false;
  const target=path.join(root,FILE),before=await absentOrStat(target);
  if(before){if(!before.isFile()||before.isSymbolicLink()||before.nlink!==1||before.size>MAX_FILE)return false;const previous=JSON.parse(await readFile(target,'utf8'));if(previous.kind!==KIND||previous.schemaVersion!==1)return false;}
  let json=JSON.stringify(receipt,null,2);while(Buffer.byteLength(json)>MAX_FILE&&receipt.error.details.stderr.length){receipt.error.details.stderr=receipt.error.details.stderr.slice(Math.ceil(receipt.error.details.stderr.length/2));json=JSON.stringify(receipt,null,2);}if(Buffer.byteLength(json)>MAX_FILE)return false;
  const pending=path.join(root,'.last-motion-'+receipt.id+'.pending');let owned:Stats|undefined,moved=false;
  try{const handle=await open(pending,'wx',0o600);try{owned=await handle.stat();await handle.writeFile(json,'utf8');await handle.sync();owned=await handle.stat();}finally{await handle.close();}
   const now=await absentOrStat(target);if(before?(!now||!same(before,now)):Boolean(now))return false;
   await rename(pending,target);moved=true;return true;
  }finally{if(owned&&!moved){const current=await absentOrStat(pending);if(current?.isFile()&&!current.isSymbolicLink()&&current.nlink===1&&owned.dev===current.dev&&owned.ino===current.ino)await unlink(pending);}}
 }
 return{async capture(error:unknown,context:MotionFailureContext):Promise<MotionFailureDiagnostic|null>{
  const e=error&&typeof error==='object'?error as Record<string,unknown>:{},code=token(e.code)||'unexpected';if(code==='cancelled'||e.name==='AbortError')return null;
  const d=e.details&&typeof e.details==='object'?e.details as Record<string,unknown>:{},message=privatePayloads(e.message,2048),stderr=privatePayloads(d.stderr,MAX_STDERR),workerMessage=privatePayloads(d.workerMessage,2048),stage=token(d.stage)||token(context.stage),id=randomUUID();
  const details={stderr,...(typeof d.exitCode==='number'&&Number.isInteger(d.exitCode)?{exitCode:d.exitCode}:{}),...(stage?{stage}:{}),...(token(d.workerCode)?{workerCode:token(d.workerCode)}:{}),...(workerMessage?{workerMessage}:{})};
  const receipt={schemaVersion:1,kind:KIND,id,createdAt:new Date().toISOString(),context:{operation:context.operation,mode:context.mode},error:{name:token(e.name)||'Error',code,message,details}};
  const reason=reasonFor(message,workerMessage,stderr,code,token(d.workerCode));let saved=false;
  const task=writes.then(async()=>{try{saved=await save(receipt);}catch{/* Diagnostics must never replace the original failure. */}});writes=task;await task;
  return{id,code,...(stage?{stage}:{}),reason,saved};
 }};
}
