import {lstatSync,readFileSync} from 'node:fs';
import path from 'node:path';

export type MacCameraBackend='native-cmio'|'obs-cmioextension';
export type MacCameraRoute={backend:MacCameraBackend;error?:never}|{backend:null;error:string};
const invalid='這份 Mac 程式的鏡頭設定不完整，請重新取得對應的完整版本；原有人物與設定保留。';

/** The fixed app manifest selects a route; it does not establish signing, activation or device readiness.
 * Native components are checked separately. Missing/corrupt native code never selects OBS implicitly.
 * Developers can retain the OBS prototype by explicitly setting this tracked manifest field.
 */
export function parseMacCameraRoute(value:unknown,packaged:boolean):MacCameraRoute{
 if(!value||typeof value!=='object'||Array.isArray(value))return{backend:null,error:invalid};
 const pkg=value as Record<string,unknown>;
 if(pkg.name!=='belka-avatar-cam')return{backend:null,error:invalid};
 const selected=pkg.belkaMacCameraBackend;
 if(selected==='native-cmio'||selected==='obs-cmioextension')return{backend:selected};
 if(!packaged&&!Object.hasOwn(pkg,'belkaMacCameraBackend'))return{backend:'native-cmio'};
 return{backend:null,error:invalid};
}

/** Main supplies app.getAppPath(); no renderer path, environment override or loose sidecar is accepted. */
export function readMacCameraRoute(appRoot:string,packaged:boolean):MacCameraRoute{
 try{
  const file=path.join(appRoot,'package.json'),before=lstatSync(file);
  if(!before.isFile()||before.isSymbolicLink()||before.size===0||before.size>16384)return{backend:null,error:invalid};
  const bytes=readFileSync(file),after=lstatSync(file);
  if(after.isSymbolicLink()||before.ino!==after.ino||before.size!==after.size||before.mtimeMs!==after.mtimeMs)return{backend:null,error:invalid};
  return parseMacCameraRoute(JSON.parse(bytes.toString('utf8')),packaged);
 }catch{return{backend:null,error:invalid};}
}
