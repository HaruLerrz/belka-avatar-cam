import {lstatSync,readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {configureDesktopStorage,PortableStorageError,type StorageApp,type StorageOptions,type StorageLocation} from './portable-storage.js';

export interface MacVolumeInspection {local:boolean;readOnly:boolean;mountPoint:string;deviceIdentifier:string}
export interface PlatformStorageOptions extends StorageOptions {inspectMacVolume?:(folder:string)=>MacVolumeInspection}
const fixed=['session','logs','crashDumps','canonical','prepared-avatar','components','motion-jobs','speaking-jobs'];
class MacPortableStorageError extends PortableStorageError{
 constructor(code:'unsafe-location'|'invalid-marker',detail:string,options?:ErrorOptions){super(code,detail,options);this.message=detail;}
}
function fail(detail:string):never{throw new MacPortableStorageError('unsafe-location',detail);}
function normalAncestors(filename:string):void{
 const resolved=path.resolve(filename);let current=path.parse(resolved).root;
 for(const part of resolved.slice(current.length).split(path.sep)){if(!part)continue;current=path.join(current,part);try{const entry=lstatSync(current);if(entry.isSymbolicLink())fail('Mac 的程式或資料位置包含連結，請移動完整資料夾後重試。');}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}}
}
/** Read-only, bounded built-in volume metadata. No model traversal or shell source. */
export function inspectMacStorageVolume(folder:string):MacVolumeInspection{
 try{
  const options={encoding:'utf8' as const,timeout:5000,maxBuffer:65536,windowsHide:true,shell:false};
  const mountPoint=execFileSync('/usr/bin/stat',['-f','%m',folder],options).trim();
  if(!path.isAbsolute(mountPoint)||/[\r\n\0]/.test(mountPoint))throw new Error('Invalid mount point');
  const xml=execFileSync('/usr/sbin/diskutil',['info','-plist',mountPoint],options);
  const value:unknown=JSON.parse(execFileSync('/usr/bin/plutil',['-convert','json','-o','-','-'],{...options,input:xml}));
  if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('Invalid volume metadata');
  const v=value as Record<string,unknown>,deviceIdentifier=typeof v.DeviceIdentifier==='string'?v.DeviceIdentifier:'';
  const local=/^disk\d+(?:s\d+)*$/.test(deviceIdentifier)&&v.MountPoint===mountPoint;
  const readOnly=v.ReadOnlyMedia===true||v.ReadOnlyVolume===true||!(v.ReadOnlyVolume===false||v.Writable===true);
  return{local,readOnly,mountPoint,deviceIdentifier};
 }catch(error){throw new PortableStorageError('unsafe-location','無法確認資料夾是否可寫入，已停止下載。請選擇 Mac 上可寫入的本機資料夾。',{cause:error});}
}
/** A complete portable folder is required on packaged Mac: never silently choose App Support. */
export function configurePlatformStorage(app:StorageApp,options:PlatformStorageOptions):StorageLocation{
 if(options.platform!=='darwin'||!options.packaged||options.testUserData)return configureDesktopStorage(app,options);
 const macOS=path.dirname(options.exePath),contents=path.dirname(macOS),bundle=path.dirname(contents),appFolder=path.dirname(bundle);
 if(path.basename(macOS)!=='MacOS'||path.basename(contents)!=='Contents'||!path.basename(bundle).endsWith('.app'))fail('Mac 程式的資料夾結構不完整，請重新取得完整候選套件。');
 const marker=path.join(appFolder,'belka-portable.json'),dataPath=path.join(appFolder,'data');
 try{
  normalAncestors(options.exePath);normalAncestors(marker);
  const before=lstatSync(marker);if(!before.isFile()||before.isSymbolicLink()||before.size>4096)throw new Error('Invalid marker');
  const value:unknown=JSON.parse(readFileSync(marker,'utf8').replace(/^\uFEFF/,''));
  if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('Invalid marker');
  const v=value as Record<string,unknown>;if(Object.keys(v).sort().join(',')!=='dataDirectory,kind,schemaVersion'||v.schemaVersion!==1||v.kind!=='belka-portable'||v.dataDirectory!=='data')throw new Error('Invalid marker schema');
  const after=lstatSync(marker);if(before.ino!==after.ino||before.size!==after.size||before.mtimeMs!==after.mtimeMs)throw new Error('Marker changed');
 }catch(error){if(error instanceof PortableStorageError)throw error;throw new MacPortableStorageError('invalid-marker','請完整解壓縮 Mac 預覽版套件，使用 Finder 把「Belka Avatar Cam.app」本身拖進旁邊的「BelkaAvatarCam」資料夾，再開啟裡面的 App。照片與元件會留在目的資料夾的 data；不會改用 App Support。若 macOS 仍拒絕開啟，請保留提示供協助測試者確認。',{cause:error});}
 for(const name of ['',...fixed])normalAncestors(path.join(dataPath,name));
 const volume=(options.inspectMacVolume??inspectMacStorageVolume)(appFolder);
 if(!volume.local||volume.readOnly)fail('請把完整 Mac 套件移到本機可寫入的資料夾；無法直接從網路磁碟或唯讀映像儲存照片與元件。');
 // The existing test-override implementation routes all four Electron paths together;
 // this trusted path is derived only from the validated adjacent marker, never IPC.
 configureDesktopStorage(app,{...options,testUserData:dataPath});
 return{portable:true,dataPath,appFolder};
}
