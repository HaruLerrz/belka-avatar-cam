import {closeSync,fsyncSync,lstatSync,mkdirSync,openSync,readFileSync,unlinkSync,writeSync,type Stats} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import path from 'node:path';

export interface StorageLocation {portable:boolean;dataPath:string;appFolder:string}
export type StoragePathName='userData'|'sessionData'|'logs'|'crashDumps';
export interface StorageApp {getPath(name:'userData'):string;setPath(name:StoragePathName,value:string):void}
export interface WindowsLocationInspection {driveType:number;reparsePath:string|null}
export interface StorageOptions {
 platform:NodeJS.Platform;packaged:boolean;exePath:string;testUserData?:string;
 inspectWindowsLocation?:(driveRoot:string,existingPaths:readonly string[])=>WindowsLocationInspection;
 checkWritable?:(directory:string)=>void;
}
export class PortableStorageError extends Error {
 constructor(readonly code:'invalid-marker'|'unsafe-location'|'not-writable'|'configuration',detail:string,options?:ErrorOptions){
  super(detail+' 請關閉程式，把完整程式資料夾移到本機可寫入的位置後重新開啟；設定檔不完整時，請重新安裝完整程式。',options);this.name='PortableStorageError';
 }
}
const markerName='belka-portable.json';
const fixedDirectories=['session','logs','crashDumps','canonical','prepared-avatar','components','motion-jobs','speaking-jobs'] as const;
function info(value:string):Stats|null {try{return lstatSync(value);}catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return null;throw error;}}
function existingAncestors(value:string):string[]{
 const current=path.resolve(value),parent=path.dirname(current),chain=parent===current?[]:existingAncestors(parent),entry=info(current);
 if(entry){if(entry.isSymbolicLink())throw new PortableStorageError('unsafe-location','這個程式資料夾包含連結或重新導向，無法把資料完整留在程式旁。');chain.push(current);}
 return chain;
}
export function assertLocalWindowsExecutable(exePath:string):void {
 if(!/^[a-zA-Z]:[\\/]/.test(exePath)||!path.win32.isAbsolute(exePath))throw new PortableStorageError('unsafe-location','程式需要從本機磁碟開啟，無法直接使用網路或特殊裝置路徑。');
}
/** One bounded, hidden, built-in Windows query: no downloads, traversal or external dependencies. */
export function inspectWindowsStorageLocation(driveRoot:string,existingPaths:readonly string[]):WindowsLocationInspection {
 const script=`$ErrorActionPreference='Stop'; [Console]::InputEncoding=New-Object Text.UTF8Encoding($false); [Console]::OutputEncoding=New-Object Text.UTF8Encoding($false); $request=ConvertFrom-Json ([Console]::In.ReadToEnd()); $drive=New-Object System.IO.DriveInfo([string]$request.driveRoot); $reparse=$null; foreach($candidate in $request.paths){$attrs=[System.IO.File]::GetAttributes([string]$candidate); if(($attrs -band [System.IO.FileAttributes]::ReparsePoint) -ne 0){$reparse=[string]$candidate; break}}; @{driveType=[int]$drive.DriveType;reparsePath=$reparse}|ConvertTo-Json -Compress`;
 try{
  const executable=path.join(process.env.SystemRoot??'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
  // A cold Windows guest needed nearly six seconds for this read-only query.
  // Keep one bounded attempt and fail closed before assigning any storage paths.
  const result=JSON.parse(execFileSync(executable,['-NoProfile','-NonInteractive','-Command',script],{input:JSON.stringify({driveRoot,paths:existingPaths}),encoding:'utf8',windowsHide:true,timeout:15000,maxBuffer:65536}));
  if(!result||!Number.isInteger(result.driveType)||(result.reparsePath!==null&&typeof result.reparsePath!=='string'))throw new Error('Invalid Windows storage inspection');
  return result as WindowsLocationInspection;
 }catch(error){throw new PortableStorageError('unsafe-location','無法確認這個程式資料夾可以安全儲存資料。',{cause:error});}
}
function directory(value:string,recursive=false):void {
 const entry=info(value);
 if(!entry){mkdirSync(value,{recursive});return;}
 if(entry.isSymbolicLink()||!entry.isDirectory())throw new PortableStorageError('unsafe-location','程式的資料位置不是一般資料夾，或包含重新導向。');
}
function writable(directoryPath:string):void {
 const filename=path.join(directoryPath,'.belka-write-check-'+randomUUID()+'.tmp');let descriptor:number|undefined,owned:Stats|undefined;
 try{descriptor=openSync(filename,'wx',0o600);owned=lstatSync(filename);writeSync(descriptor,'Belka local storage check');fsyncSync(descriptor);}
 finally{
  if(descriptor!==undefined)closeSync(descriptor);
  if(owned){const current=lstatSync(filename);if(current.isFile()&&!current.isSymbolicLink()&&current.ino===owned.ino)unlinkSync(filename);}
 }
}
function applyStorage(app:StorageApp,dataPath:string,checkWritable:(value:string)=>void):void {
 const paths:Record<StoragePathName,string>={userData:dataPath,sessionData:path.join(dataPath,'session'),logs:path.join(dataPath,'logs'),crashDumps:path.join(dataPath,'crashDumps')};
 for(const value of Object.values(paths))directory(value);
 for(const value of Object.values(paths))checkWritable(value);
 // All locations exist and were writable before Electron receives any override.
 for(const name of ['userData','sessionData','logs','crashDumps'] as const)app.setPath(name,paths[name]);
}
export function configureDesktopStorage(app:StorageApp,options:StorageOptions):StorageLocation {
 const appFolder=path.dirname(options.exePath),checkWritable=options.checkWritable??writable;
 if(options.testUserData){
  const dataPath=path.resolve(options.testUserData);
  try{directory(dataPath,true);applyStorage(app,dataPath,checkWritable);}catch(error){throw new PortableStorageError('not-writable','指定的測試資料夾無法寫入，程式已停止啟動。',{cause:error});}
  return {portable:false,dataPath,appFolder};
 }
 if(options.platform!=='win32'||!options.packaged)return {portable:false,dataPath:app.getPath('userData'),appFolder};
 assertLocalWindowsExecutable(options.exePath);
 const marker=path.join(appFolder,markerName);let markerInfo:Stats|null;
 try{markerInfo=info(marker);}catch(error){throw new PortableStorageError('invalid-marker','無法讀取程式設定檔。',{cause:error});}
 if(!markerInfo)return {portable:false,dataPath:app.getPath('userData'),appFolder};
 const dataPath=path.join(appFolder,'data');
 try{
  if(!markerInfo.isFile()||markerInfo.isSymbolicLink()||markerInfo.size>4096)throw new Error('Marker must be a small regular file');
  const value:unknown=JSON.parse(readFileSync(marker,'utf8').replace(/^\uFEFF/,''));
  if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('Invalid portable marker');
  const record=value as Record<string,unknown>;
  if(Object.keys(record).sort().join(',')!=='dataDirectory,kind,schemaVersion'||record.schemaVersion!==1||record.kind!=='belka-portable'||record.dataDirectory!=='data')throw new Error('Invalid portable marker schema');
  const after=lstatSync(marker);if(after.isSymbolicLink()||after.ino!==markerInfo.ino||after.size!==markerInfo.size||after.mtimeMs!==markerInfo.mtimeMs)throw new Error('Portable marker changed during read');
 }catch(error){throw new PortableStorageError('invalid-marker','這份程式的設定檔不完整或已變更。',{cause:error});}
 try{
  const checks=[options.exePath,marker,dataPath,...fixedDirectories.map(name=>path.join(dataPath,name))];
  const existing=[...new Set(checks.flatMap(existingAncestors))];
  const inspection=(options.inspectWindowsLocation??inspectWindowsStorageLocation)(path.parse(path.resolve(options.exePath)).root,existing);
  if(![2,3,6].includes(inspection.driveType)||inspection.reparsePath)throw new PortableStorageError('unsafe-location','這個位置是網路磁碟、唯讀磁碟或包含重新導向，無法作為程式資料夾。');
  directory(dataPath);applyStorage(app,dataPath,checkWritable);
 }catch(error){if(error instanceof PortableStorageError)throw error;throw new PortableStorageError('not-writable','程式無法在旁邊的 data 資料夾儲存照片、元件與設定，已停止啟動。',{cause:error});}
 return {portable:true,dataPath,appFolder};
}
/** No renderer-provided filesystem path is ever accepted. */
export function storageFolderFor(location:StorageLocation,target:unknown):string {
 if(target==='app')return location.appFolder;if(target==='data')return location.dataPath;throw new Error('請選擇程式資料夾或資料資料夾。');
}
