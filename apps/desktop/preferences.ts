/** Portable preferences only. No output, pose, talking or window-session state. */
import {lstat,mkdir,open,rename,unlink} from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {ACTIONS,DEFAULT_OUTPUT_SETTINGS,validateOutputSettings,type AppPreferences,type PreferencesPatch,type OutputSettings} from './shared.js';
import {normalizeShortcutAccelerator} from './shortcut-labels.js';
export const PREFERENCES_MAX_BYTES=16*1024;
const KIND='belka-preferences';
const outputKeys=['quality','bufferMs','fpsMin','fpsMax','cameraTexture','blinkEnabled','signalArtifacts'];
const controllerKeys=['pinned','eyesFollowHead','hold','mode','expressionLevel'];
export class PreferencesError extends Error {
 constructor(readonly code:'invalid'|'unreadable'|'changed'|'write-failed',message:string,options?:ErrorOptions){super(message,options);this.name='PreferencesError';}
}
export function defaultPreferences():AppPreferences{return {schemaVersion:1,outputSettings:validateOutputSettings({...DEFAULT_OUTPUT_SETTINGS}) as Required<OutputSettings>,globalEnabled:true,shortcuts:null,controller:{pinned:true,eyesFollowHead:false,hold:false,mode:'head',expressionLevel:0}};}
function object(value:unknown):Record<string,unknown>{if(!value||typeof value!=='object'||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))throw invalid();return value as Record<string,unknown>;}
function keys(value:Record<string,unknown>,allowed:readonly string[],complete=false):void{if(Object.keys(value).some(k=>!allowed.includes(k))||(complete&&allowed.some(k=>!Object.hasOwn(value,k))))throw invalid();}
function invalid():PreferencesError{return new PreferencesError('invalid','偏好設定格式不正確，原設定已保留。');}
function bool(value:unknown):boolean{if(typeof value!=='boolean')throw invalid();return value;}
function shortcuts(value:unknown,platform:string):AppPreferences['shortcuts']{
 if(value===null)return null;const record=object(value);keys(record,ACTIONS,true);const result={} as NonNullable<AppPreferences['shortcuts']>,used=new Set<string>();
 for(const action of ACTIONS){const raw=record[action];if(typeof raw!=='string'||!raw.trim()||raw.length>80)throw invalid();const normalized=normalizeShortcutAccelerator(raw,platform);if(!normalized||used.has(normalized))throw new PreferencesError('invalid','快捷鍵格式無效或重複，請選擇不同的組合鍵；原設定已保留。');used.add(normalized);result[action]=raw;}
 return result;
}
function merge(current:AppPreferences,input:unknown,platform:string):AppPreferences{
 const patch=object(input);keys(patch,['outputSettings','globalEnabled','shortcuts','controller']);const next=structuredClone(current);
 if(Object.hasOwn(patch,'outputSettings')){const output=object(patch.outputSettings);keys(output,outputKeys);try{next.outputSettings=validateOutputSettings({...next.outputSettings,...output} as OutputSettings) as Required<OutputSettings>;}catch(error){throw new PreferencesError('invalid','畫質或更新率設定不正確，原設定已保留。',{cause:error});}}
 if(Object.hasOwn(patch,'globalEnabled'))next.globalEnabled=bool(patch.globalEnabled);
 if(Object.hasOwn(patch,'shortcuts'))next.shortcuts=shortcuts(patch.shortcuts,platform);
 if(Object.hasOwn(patch,'controller')){const controller=object(patch.controller);keys(controller,controllerKeys);for(const key of ['pinned','eyesFollowHead','hold'] as const)if(Object.hasOwn(controller,key))next.controller[key]=bool(controller[key]);if(Object.hasOwn(controller,'mode')){if(controller.mode!=='head'&&controller.mode!=='body')throw invalid();next.controller.mode=controller.mode;}if(Object.hasOwn(controller,'expressionLevel')){if(![0,1,2,3].includes(controller.expressionLevel as number))throw invalid();next.controller.expressionLevel=controller.expressionLevel as 0|1|2|3;}}
 return next;
}
function stored(value:unknown,platform:string):AppPreferences{
 const raw=object(value);keys(raw,['kind','schemaVersion','outputSettings','globalEnabled','shortcuts','controller'],true);if(raw.kind!==KIND||raw.schemaVersion!==1)throw invalid();keys(object(raw.outputSettings),outputKeys,true);keys(object(raw.controller),controllerKeys,true);return merge(defaultPreferences(),{outputSettings:raw.outputSettings,globalEnabled:raw.globalEnabled,shortcuts:raw.shortcuts,controller:raw.controller},platform);
}
function encoded(value:AppPreferences):Buffer{const bytes=Buffer.from(JSON.stringify({kind:KIND,...value})+'\n');if(bytes.length>PREFERENCES_MAX_BYTES)throw invalid();return bytes;}
/** Check only the fixed path and its ancestors; never walk userData contents. */
async function safeAncestors(target:string):Promise<void>{for(let current=path.resolve(target);;current=path.dirname(current)){try{const info=await lstat(current);if(info.isSymbolicLink()||!info.isDirectory())throw invalid();}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}const parent=path.dirname(current);if(parent===current)break;}}
async function readFixed(file:string):Promise<Buffer|null>{
 let info;try{info=await lstat(file);}catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return null;throw error;}
 if(!info.isFile()||info.isSymbolicLink()||info.nlink!==1||info.size<2||info.size>PREFERENCES_MAX_BYTES)throw invalid();
 const handle=await open(file,'r');try{const actual=await handle.stat();if(!actual.isFile()||actual.nlink!==1||actual.dev!==info.dev||actual.ino!==info.ino||actual.size!==info.size)throw invalid();const bytes=Buffer.alloc(PREFERENCES_MAX_BYTES+1),result=await handle.read(bytes,0,bytes.length,0);if(result.bytesRead!==info.size)throw invalid();return bytes.subarray(0,result.bytesRead);}finally{await handle.close();}
}
export interface PreferencesStore {get():Promise<AppPreferences>;update(patch:PreferencesPatch):Promise<AppPreferences>}
export function createPreferencesStore(config:{root:string;platform?:string;/** Focused fault injection; never supplied by IPC. */commitFile?:typeof rename}):PreferencesStore{
 const root=path.resolve(config.root),file=path.join(root,'preferences.json'),platform=config.platform??process.platform;
 let current=defaultPreferences(),known:Buffer|null=null,loaded:Promise<void>|undefined,tail:Promise<unknown>=Promise.resolve();
 const load=():Promise<void>=>loaded??=(async()=>{try{await safeAncestors(root);known=await readFixed(file);if(known)current=stored(JSON.parse(known.toString('utf8')),platform);}catch(error){throw new PreferencesError('unreadable','無法讀取偏好設定，已使用安全預設值；原檔案已保留。請確認資料夾可讀寫後重試。',{cause:error});}})();
 return {
  async get(){await tail;await load();return structuredClone(current);},
  update(input){
   // Snapshot before the queue so a caller cannot mutate a pending patch.
   let snapshot:unknown;try{snapshot=structuredClone(input);object(snapshot);}catch(error){return Promise.reject(error instanceof PreferencesError?error:invalid());}
   const work=tail.then(async()=>{
    await load();const next=merge(current,snapshot,platform),data=encoded(next);let temporary:string|undefined;
    try{
     await safeAncestors(root);await mkdir(root,{recursive:true});await safeAncestors(root);
     const disk=await readFixed(file);if((known===null)!==(disk===null)||(known&&disk&&!known.equals(disk)))throw new PreferencesError('changed','偏好設定檔已在其他地方變更，原檔案已保留。請重新開啟程式後再設定。');
     if(known?.equals(data))return structuredClone(current);
     temporary=path.join(root,'.preferences-'+randomUUID()+'.tmp');const handle=await open(temporary,'wx',0o600);try{await handle.writeFile(data);await handle.sync();}finally{await handle.close();}
     await safeAncestors(root);const beforeCommit=await readFixed(file);if((known===null)!==(beforeCommit===null)||(known&&beforeCommit&&!known.equals(beforeCommit)))throw new PreferencesError('changed','偏好設定檔已變更，原檔案已保留。請重新開啟程式後再設定。');
     await(config.commitFile??rename)(temporary,file);temporary=undefined;current=next;known=data;return structuredClone(current);
    }catch(error){if(error instanceof PreferencesError)throw error;throw new PreferencesError('write-failed','無法儲存偏好設定，請確認程式資料夾可寫入且磁碟空間足夠後重試；原設定已保留。',{cause:error});}
    finally{if(temporary)try{await unlink(temporary);}catch{/* Preserve the original failure. Only this operation owns this random temp path. */}}
   });tail=work.then(()=>undefined,()=>undefined);return work;
  }
 };
}
