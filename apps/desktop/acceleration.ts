import {execFile} from 'node:child_process';
import {lstat,mkdir,readFile,rename,unlink,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
export type AccelerationMode='light'|'cuda'|'cpu';
export interface NvidiaDevice {name:string;driverVersion:string;memoryMiB:number;computeCapability:[number,number]}
export interface GpuAdapter {name:string;vendor:'nvidia'|'amd'|'intel'|'unknown';pnpDeviceId:string;manufacturer:string}
export interface GpuInventory {available:boolean;adapters:GpuAdapter[]}
export interface NvidiaDetection {available:boolean;deviceName:string|null;devices:NvidiaDevice[];reason:string;inventory?:GpuAdapter[]}
export interface CudaProbe {available:true;deviceName:string;torchVersion:string;torchCudaBuild:string;cudaDeviceCount:number;capability:[number,number];cudaTensorProbe:'PASS'}
export const NVIDIA_SMI_PATHS=Object.freeze(['C:\\Windows\\System32\\nvidia-smi.exe','C:\\Program Files\\NVIDIA Corporation\\NVSMI\\nvidia-smi.exe']);
export class AccelerationError extends Error {constructor(readonly code:'invalid-selection'|'unsafe-tool'|'cuda-unavailable'|'busy'|'cancelled'|'preference',message:string,readonly details?:{cause:string;stage:string}){super(message);this.name='AccelerationError';}}
export function accelerationMode(value:unknown):AccelerationMode {if(value==='light'||value==='cuda'||value==='cpu')return value;throw new AccelerationError('invalid-selection','請選擇輕量、原版 NVIDIA GPU 或原版 CPU。');}
export function assertAccelerationIdle(state:{closing:boolean;selectionBusy:boolean;installBusy:boolean;motionBusy:boolean;starting:boolean;outputActive:boolean}):void{if(Object.values(state).some(Boolean))throw new AccelerationError('busy','請先停止輸出或目前的安裝／動態製作，再切換運算方式。');}
export function ensureAccelerationNotCancelled(signal:AbortSignal):void{if(signal.aborted)throw new AccelerationError('cancelled','元件設定或 GPU 檢查已取消，已保留完成部分。');}
export async function runAccelerationInstallation<T>(signal:AbortSignal,select:()=>Promise<void>,install:(signal:AbortSignal)=>Promise<T>):Promise<T>{ensureAccelerationNotCancelled(signal);await select();ensureAccelerationNotCancelled(signal);const result=await install(signal);ensureAccelerationNotCancelled(signal);return result;}
interface RunOptions {timeout:number;maxBuffer:number;windowsHide:true;env?:NodeJS.ProcessEnv;cwd?:string;signal?:AbortSignal}
type Runner=(executable:string,args:readonly string[],options:RunOptions)=>Promise<string>;
const run:Runner=(executable,args,options)=>new Promise((resolve,reject)=>{execFile(executable,[...args],{...options,encoding:'utf8'},(error,stdout)=>error?reject(error):resolve(stdout));});
const protectedPs='C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
export function parseWindowsGpuInventory(stdout:string):GpuAdapter[]{
 if(Buffer.byteLength(stdout)>32768)throw new Error('Oversized GPU inventory');const parsed:unknown=JSON.parse(stdout),rows=Array.isArray(parsed)?parsed:parsed&&typeof parsed==='object'?[parsed]:[];if(rows.length>16)throw new Error('Too many GPU adapters');
 const text=(value:unknown,max:number)=>typeof value==='string'?value.replace(/[\u0000-\u001f\u007f]/g,' ').slice(0,max):'';
 return rows.map(value=>{if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('Invalid GPU inventory');const row=value as Record<string,unknown>,name=text(row.Name,200)||'未識別的顯示卡',pnpDeviceId=text(row.PNPDeviceID,500),manufacturer=text(row.AdapterCompatibility,200),hint=name+' '+manufacturer;
  const vendor:GpuAdapter['vendor']=/VEN_10DE(?:&|$)/i.test(pnpDeviceId)?'nvidia':/VEN_1002(?:&|$)/i.test(pnpDeviceId)?'amd':/VEN_8086(?:&|$)/i.test(pnpDeviceId)?'intel':/NVIDIA/i.test(hint)?'nvidia':/AMD|Advanced Micro Devices|ATI|Radeon/i.test(hint)?'amd':/Intel/i.test(hint)?'intel':'unknown';return{name,vendor,pnpDeviceId,manufacturer};});
}
export async function detectWindowsGpuInventory(input:{platform?:NodeJS.Platform;run?:Runner}={}):Promise<GpuInventory>{
 if((input.platform??process.platform)!=='win32')return{available:false,adapters:[]};
 const script=`$ErrorActionPreference='Stop'; [Console]::OutputEncoding=New-Object Text.UTF8Encoding($false); Import-Module 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\Modules\\CimCmdlets\\CimCmdlets.psd1' -ErrorAction Stop; $rows=@(Get-CimInstance -ClassName Win32_VideoController | Select-Object -Property Name,PNPDeviceID,AdapterCompatibility); ConvertTo-Json -InputObject $rows -Depth 3 -Compress`;
 try{return{available:true,adapters:parseWindowsGpuInventory(await(input.run??run)(protectedPs,['-NoProfile','-NonInteractive','-Command',script],{timeout:5000,maxBuffer:32768,windowsHide:true}))};}catch{return{available:false,adapters:[]};}
}
function inventoryFallback(inventory:GpuInventory):{deviceName:string|null;reason:string}{
 const names=[...new Set(inventory.adapters.map(item=>item.name))],deviceName=names.length?names.join(' / ').slice(0,600):null,vendors=new Set(inventory.adapters.map(item=>item.vendor));
 const summary=deviceName?'偵測到 '+deviceName+'。':'顯示卡清單尚無法完整辨識。';
 const reason=vendors.has('nvidia')?'NVIDIA 驅動工具未能通過安全與相容性檢查，尚不能啟用 CUDA。':vendors.has('amd')&&vendors.has('intel')?'目前版本尚未提供 AMD 或 Intel GPU 加速。':vendors.has('amd')?'目前版本尚未提供 AMD GPU 加速。':vendors.has('intel')?'目前版本尚未提供 Intel GPU 加速。':'顯示卡廠牌或驅動目前無法確認，這一版尚不能驗證其 GPU 加速。';
 return{deviceName,reason:summary+reason+' 不會下載不適用的 CUDA 元件；可明確使用 CPU，製作可能需要數十分鐘。'};
}
/** Only these two OS/Admin protected NVIDIA locations are considered. PATH and environment overrides are ignored. */
export async function protectedNvidiaExecutable(executable:string,runner:Runner=run):Promise<boolean>{
 if(!NVIDIA_SMI_PATHS.includes(executable))return false;
 try{const item=await lstat(executable);if(!item.isFile()||item.isSymbolicLink()||item.size<1024||item.size>32*1024*1024)return false;}catch{return false;}
 const script=`$ErrorActionPreference='Stop'; [Console]::OutputEncoding=New-Object Text.UTF8Encoding($false); Import-Module 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\Modules\\Microsoft.PowerShell.Security\\Microsoft.PowerShell.Security.psd1' -ErrorAction Stop; $file=[string](ConvertFrom-Json ([Console]::In.ReadToEnd())); $trusted=@('S-1-5-18','S-1-5-32-544',([Security.Principal.NTAccount]'NT SERVICE\\TrustedInstaller').Translate([Security.Principal.SecurityIdentifier]).Value); $mask=[Security.AccessControl.FileSystemRights]::WriteData -bor [Security.AccessControl.FileSystemRights]::AppendData -bor [Security.AccessControl.FileSystemRights]::WriteExtendedAttributes -bor [Security.AccessControl.FileSystemRights]::WriteAttributes -bor [Security.AccessControl.FileSystemRights]::Delete -bor [Security.AccessControl.FileSystemRights]::DeleteSubdirectoriesAndFiles -bor [Security.AccessControl.FileSystemRights]::ChangePermissions -bor [Security.AccessControl.FileSystemRights]::TakeOwnership; $base=if($file.StartsWith('C:\\Windows\\',[StringComparison]::OrdinalIgnoreCase)){'C:\\Windows'}else{'C:\\Program Files'}; $current=$file; while($true){if(([IO.File]::GetAttributes($current) -band [IO.FileAttributes]::ReparsePoint) -ne 0){throw 'reparse'}; $acl=Get-Acl -LiteralPath $current; if($trusted -notcontains $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value){throw 'owner'}; foreach($rule in $acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])){if($rule.AccessControlType -eq 'Allow' -and ($rule.PropagationFlags -band [Security.AccessControl.PropagationFlags]::InheritOnly) -eq 0 -and ($rule.FileSystemRights -band $mask) -ne 0 -and $trusted -notcontains $rule.IdentityReference.Value){throw 'writable'}}; if($current.Equals($base,[StringComparison]::OrdinalIgnoreCase)){break};$current=[IO.Path]::GetDirectoryName($current);if(!$current){throw 'root'}}; $sig=Get-AuthenticodeSignature -LiteralPath $file; if($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch 'O=(Microsoft Corporation|NVIDIA Corporation)(,|$)'){throw 'signature'}; [Console]::Out.Write('BELKA_PROTECTED_NVIDIA_OK')`;
 // The fixed file path is encoded as base64, avoiding any shell interpolation or PATH lookup.
 const encoded=Buffer.from(JSON.stringify(executable),'utf8').toString('base64'),withInput=script.replace("[string](ConvertFrom-Json ([Console]::In.ReadToEnd()))",`[string](ConvertFrom-Json ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${encoded}'))))`);
 try{return(await runner(protectedPs,['-NoProfile','-NonInteractive','-Command',withInput],{timeout:5000,maxBuffer:16384,windowsHide:true})).trim()==='BELKA_PROTECTED_NVIDIA_OK';}catch{return false;}
}
export function parseNvidiaDevices(stdout:string):NvidiaDevice[]{
 if(Buffer.byteLength(stdout)>16384)throw new Error('Oversized NVIDIA response');const lines=stdout.trim().split(/\r?\n/).filter(Boolean);if(lines.length>16)throw new Error('Too many NVIDIA devices');
 return lines.map(line=>{const parts=line.split(',').map(value=>value.trim());if(parts.length!==4||!parts[0]||parts[0].length>160||/[\u0000-\u001f]/.test(parts[0])||!/^\d+(?:\.\d+){1,3}$/.test(parts[1]??'')||!/^\d+$/.test(parts[2]??'')||!/^\d+\.\d+$/.test(parts[3]??''))throw new Error('Invalid NVIDIA response');const memoryMiB=Number(parts[2]);if(!Number.isSafeInteger(memoryMiB)||memoryMiB<1||memoryMiB>1024*1024)throw new Error('Invalid NVIDIA memory');return{name:parts[0],driverVersion:parts[1]!,memoryMiB,computeCapability:parts[3]!.split('.').map(Number) as [number,number]};});
}
export function supportedNvidiaDevice(device:NvidiaDevice):{supported:boolean;reason:string}{
 const [major,minor]=device.computeCapability,sm=major*10+minor,known=new Set([50,52,53,60,61,62,70,72,75,80,86,87,89,90]);
 if(!known.has(sm))return{supported:false,reason:device.name+' 的計算能力 sm'+sm+' 不在此版 CUDA 11.8 的已知支援範圍，請先選 CPU；不需要下載不相容的 GPU 元件。'};
 if(device.memoryMiB<6144)return{supported:false,reason:device.name+' 的顯示記憶體少於本版保守建議的 6 GB，先提供 CPU 路徑，避免下載後無法製作。'};
 const driver=device.driverVersion.split('.').map(Number);if(driver[0]!<522||driver[0]===522&&(driver[1]??0)<6)return{supported:false,reason:'NVIDIA 驅動版本不足以使用此版 CUDA 11.8；請自行更新官方驅動後重試，或明確選 CPU。'};
 return{supported:true,reason:'偵測到 '+device.name+'，建議安裝 NVIDIA GPU 元件；通過真正 CUDA 檢查後才開始製作。'};
}
export async function detectNvidiaAcceleration(input:{platform?:NodeJS.Platform;inventory?:()=>Promise<GpuInventory>;verify?:(executable:string)=>Promise<boolean>;run?:Runner}={}):Promise<NvidiaDetection>{
 if((input.platform??process.platform)!=='win32')return{available:false,deviceName:null,devices:[],reason:'這一版的 NVIDIA GPU 元件目前提供 Windows x64；此平台可選 CPU。'};
 const inventory=await(input.inventory??(()=>detectWindowsGpuInventory({platform:input.platform??process.platform})))();
 for(const executable of NVIDIA_SMI_PATHS){if(!await(input.verify??protectedNvidiaExecutable)(executable))continue;try{const devices=parseNvidiaDevices(await(input.run??run)(executable,['--query-gpu=name,driver_version,memory.total,compute_cap','--format=csv,noheader,nounits'],{timeout:4000,maxBuffer:16384,windowsHide:true}));if(devices.length){const support=supportedNvidiaDevice(devices[0]!);return{available:support.supported,deviceName:support.supported?devices[0]!.name:inventoryFallback(inventory).deviceName??devices[0]!.name,devices,reason:support.reason+(!support.supported&&devices.length>1?' 此版本不會自動改用另一張 NVIDIA 卡，請明確使用 CPU。':''),inventory:inventory.adapters};}}catch{/* An untrusted, unavailable or malformed tool never selects CUDA. */}}
 return{available:false,...inventoryFallback(inventory),devices:[],inventory:inventory.adapters};
}
async function safeProbePath(filename:string):Promise<void>{const parent=path.dirname(filename);if(parent!==filename)await safeProbePath(parent);try{if((await lstat(filename)).isSymbolicLink())throw new Error('Reparse CUDA probe path');}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}}
const cudaProbeCode=`import json,torch\nr={'protocolVersion':1,'torchVersion':str(torch.__version__),'torchCudaBuild':torch.version.cuda,'cudaAvailable':bool(torch.cuda.is_available()),'cudaDeviceCount':torch.cuda.device_count()}\nif r['cudaAvailable'] and r['cudaDeviceCount']>0:\n r['deviceName']=torch.cuda.get_device_name(0);r['capability']=list(torch.cuda.get_device_capability(0));x=torch.tensor([1.0,2.0],device='cuda');r['cudaTensorProbe']='PASS' if x.sum().item()==3.0 else 'FAIL';torch.cuda.synchronize()\nprint(json.dumps(r,separators=(',',':')))\n`;
export async function persistAccelerationPreference(dataRoot:string,mode:AccelerationMode,input:{diagnosticsRoot:string;write?:(filename:string,content:string)=>Promise<void>}):Promise<void>{
 const preference=path.join(dataRoot,'acceleration-selection.json'),temporary=preference+'.'+randomUUID()+'.tmp';let ownsTemporary=false;
 try{
  if(!path.isAbsolute(dataRoot)||!path.isAbsolute(input.diagnosticsRoot))throw new Error('Invalid preference root');await safeProbePath(dataRoot);
  try{const entry=await lstat(preference);if(!entry.isFile()||entry.isSymbolicLink()||entry.size>1024)throw new Error('Unknown preference entry preserved');const old=JSON.parse(await readFile(preference,'utf8'));if(old.schemaVersion!==1||Object.keys(old).sort().join(',')!=='mode,schemaVersion'||!['light','cpu','cuda'].includes(old.mode))throw new Error('Unknown preference contents preserved');}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
  await(input.write??(async(filename,content)=>{await writeFile(filename,content,{flag:'wx'});}))(temporary,JSON.stringify({schemaVersion:1,mode})+'\n');ownsTemporary=true;await rename(temporary,preference);ownsTemporary=false;
 }catch(error){
  const cause=String(error instanceof Error?error.stack??error.message:error).replace(/[\u0000-\u001f]/g,' ').slice(0,12000);
  try{await safeProbePath(input.diagnosticsRoot);await mkdir(input.diagnosticsRoot,{recursive:true});await writeFile(path.join(input.diagnosticsRoot,'component-installation-selection-'+Date.now()+'-'+randomUUID()+'.json'),JSON.stringify({schemaVersion:1,at:new Date().toISOString(),stage:'save-selection',mode,code:(error as NodeJS.ErrnoException).code??'selection-failed',cause})+'\n',{flag:'wx'});}catch{}
  throw new AccelerationError('preference','無法儲存運算選擇，請檢查資料夾是否可寫入及磁碟空間後重試。原有資料會保留。',{cause,stage:'save-selection'});
 }finally{if(ownsTemporary)await unlink(temporary).catch(()=>{});}
}
export async function probeCudaRuntime(pythonPath:string,input:{expectedCudaBuild?:string;tempRoot:string;diagnosticsRoot?:string;signal?:AbortSignal;run?:Runner}):Promise<CudaProbe>{
 try{
  if(input.signal)ensureAccelerationNotCancelled(input.signal);if(!path.isAbsolute(pythonPath)||!path.isAbsolute(input.tempRoot))throw new Error('Invalid trusted CUDA path');
  await safeProbePath(pythonPath);await safeProbePath(input.tempRoot);await mkdir(input.tempRoot,{recursive:true});await safeProbePath(input.tempRoot);if(input.signal)ensureAccelerationNotCancelled(input.signal);
  const env:NodeJS.ProcessEnv={...process.env,PYTHONNOUSERSITE:'1',PYTHONDONTWRITEBYTECODE:'1',PYTHONUTF8:'1',TEMP:input.tempRoot,TMP:input.tempRoot};for(const key of ['PYTHONPATH','PYTHONHOME','PYTHONSTARTUP','PYTHONINSPECT','PYTHONBREAKPOINT'])delete env[key];
  const stdout=await(input.run??run)(pythonPath,['-I','-B','-u','-X','utf8','-c',cudaProbeCode],{timeout:120000,maxBuffer:16384,windowsHide:true,env,cwd:path.dirname(pythonPath),...(input.signal?{signal:input.signal}:{})});
  if(input.signal)ensureAccelerationNotCancelled(input.signal);if(stdout.trim().split(/\r?\n/).length!==1)throw new Error('Invalid CUDA probe line');const value=JSON.parse(stdout.trim());
  if(value.protocolVersion!==1||value.cudaAvailable!==true||value.torchCudaBuild!==(input.expectedCudaBuild??'11.8')||!Number.isSafeInteger(value.cudaDeviceCount)||value.cudaDeviceCount<1||value.cudaTensorProbe!=='PASS'||typeof value.deviceName!=='string'||!value.deviceName||value.deviceName.length>160||!Array.isArray(value.capability)||value.capability.length!==2||value.capability.some((n:unknown)=>!Number.isInteger(n)||Number(n)<0)||typeof value.torchVersion!=='string'||!value.torchVersion.includes('+cu118'))throw new Error('CUDA wheel/device/tensor verification failed');
  return{available:true,deviceName:value.deviceName,torchVersion:value.torchVersion,torchCudaBuild:value.torchCudaBuild,cudaDeviceCount:value.cudaDeviceCount,capability:value.capability as [number,number],cudaTensorProbe:'PASS'};
 }catch(error){
  const cause=String(error instanceof Error?error.stack??error.message:error).replace(/[\u0000-\u001f]/g,' ').slice(0,12000),cancelled=input.signal?.aborted===true;
  if(input.diagnosticsRoot&&path.isAbsolute(input.diagnosticsRoot))try{await safeProbePath(input.diagnosticsRoot);await mkdir(input.diagnosticsRoot,{recursive:true});await safeProbePath(input.diagnosticsRoot);await writeFile(path.join(input.diagnosticsRoot,'component-installation-cuda-probe-'+Date.now()+'-'+randomUUID()+'.json'),JSON.stringify({schemaVersion:1,at:new Date().toISOString(),mode:'cuda',stage:'cuda-probe',status:cancelled?'cancelled':'failed',code:cancelled?'cancelled':'cuda-unavailable',cause})+'\n',{flag:'wx'});}catch{/* Diagnostic failure never exposes raw paths in the product error. */}
  throw new AccelerationError(cancelled?'cancelled':'cuda-unavailable',cancelled?'GPU 檢查已取消，沒有改用 CPU 或開始製作動態。':'GPU 元件尚未通過 CUDA 運算檢查，沒有切回 CPU。請確認資料夾可寫入、NVIDIA 驅動與 GPU 元件，或明確選擇較慢的 CPU。',{cause,stage:'cuda-probe'});
 }
}
