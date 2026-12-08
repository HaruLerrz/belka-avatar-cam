import {execFile} from 'node:child_process';
import {lstat} from 'node:fs/promises';
import path from 'node:path';
import {promisify} from 'node:util';
const run=promisify(execFile);
export const OBS_CAMERA_EXTENSION='com.obsproject.obs-studio.mac-camera-extension';
export interface MacOBSHostState {obsDetected:boolean;supportedHost:boolean;hostVersion:string|null;extensionPresent:boolean}
interface Entry {kind:'file'|'directory';size:number}
/** Dependencies are main-only test seams; no path is accepted from renderer IPC. */
export interface MacOBSHostReaders {entry:(filename:string)=>Promise<Entry|null>;version:(plist:string)=>Promise<string>}
const readers:MacOBSHostReaders={
 entry:async filename=>{try{let current=filename;while(true){const item=await lstat(current);if(item.isSymbolicLink())return null;const parent=path.posix.dirname(current);if(parent===current)break;current=parent;}const item=await lstat(filename);return item.isDirectory()?{kind:'directory',size:item.size}:item.isFile()?{kind:'file',size:item.size}:null;}catch{return null;}},
 version:async plist=>{const {stdout}=await run('/usr/bin/plutil',['-extract','CFBundleShortVersionString','raw','-o','-',plist],{timeout:5000,maxBuffer:1024,encoding:'utf8'});return stdout.trim();},
};
/** Read-only minimum host metadata, not a signature, registration, device-open or frame claim. */
export async function inspectMacOBSHosts(home:string,read:MacOBSHostReaders=readers):Promise<MacOBSHostState&{appPath:string|null}>{
 const found:Array<MacOBSHostState&{appPath:string}>=[];
 for(const appPath of ['/Applications/OBS.app',path.posix.join(home,'Applications','OBS.app')]){
  if((await read.entry(appPath))?.kind!=='directory')continue;
  const plist=path.posix.join(appPath,'Contents/Info.plist');let hostVersion:string|null=null;
  const info=await read.entry(plist);if(info?.kind==='file'&&info.size>0&&info.size<=1024*1024){try{const value=(await read.version(plist)).trim();if(/^\d{1,4}\.\d{1,4}(?:\.\d{1,4})?$/.test(value))hostVersion=value;}catch{/* Unreadable metadata is not supported. */}}
  const extension=path.posix.join(appPath,'Contents/Library/SystemExtensions',OBS_CAMERA_EXTENSION+'.systemextension');
  const extensionInfo=await read.entry(path.posix.join(extension,'Contents/Info.plist')),binary=await read.entry(path.posix.join(extension,'Contents/MacOS',OBS_CAMERA_EXTENSION));
  const extensionPresent=(await read.entry(extension))?.kind==='directory'&&extensionInfo?.kind==='file'&&extensionInfo.size>0&&extensionInfo.size<=1024*1024&&binary?.kind==='file'&&binary.size>0;
  found.push({appPath,obsDetected:true,hostVersion,extensionPresent,supportedHost:hostVersion!==null&&Number(hostVersion.split('.')[0])>=30&&extensionPresent});
 }
 return found.find(item=>item.supportedHost)??found[0]??{appPath:null,obsDetected:false,supportedHost:false,hostVersion:null,extensionPresent:false};
}
