"""Fixed Windows CUDA installer; imports the byte-pinned CPU implementation unchanged.
No system Python execution, pip resolution, driver/toolkit install, camera or background stdin reader.
"""
from __future__ import annotations
import sys
sys.dont_write_bytecode=True
import datetime,hashlib,importlib,importlib.metadata,importlib.util,json,os,re,stat,urllib.request
from pathlib import Path

HERE=Path(__file__).resolve().parent
CPU_BASE_SHA256='4b2f192f5faa8955a148340d6193316ca2c9d6e53f019d5be17686a1cba0ab40'
if hashlib.sha256((HERE/'installer.py').read_bytes()).hexdigest()!=CPU_BASE_SHA256:
 sys.stdout.write(json.dumps({'event':'failed','code':'base_integrity','message':'固定CPU共用安裝器SHA不符，尚未執行。'})+'\n');raise SystemExit(1)
spec=importlib.util.spec_from_file_location('_belka_pinned_cpu_installer',HERE/'installer.py')
base=importlib.util.module_from_spec(spec);spec.loader.exec_module(base)
MANIFEST_NAME='runtime-manifest-win32-x64-cuda.json'
MAX_RUNTIME_BYTES=8_000_000_000

class CudaInstaller(base.Installer):
 def __init__(self,request,*,emit=None,cancel=None,opener=None,probe=None):
  if not isinstance(request,dict) or request.get('protocolVersion')!=2 or request.get('action')!='install' or set(request)!={'protocolVersion','action','runtimeId','manifestSha256','installRoot','cacheRoot','bundledRoot','reuseRoots'}:
   raise base.InstallError('protocol','GPU元件安裝要求不完整。')
  self.target=base.normal(request['installRoot']);self.cache=base.normal(request['cacheRoot']);self.bundle=base.normal(request['bundledRoot'])
  if self.target==self.cache or self.target.is_relative_to(self.cache) or self.cache.is_relative_to(self.target):raise base.InstallError('unsafe_path','GPU下載與安裝資料夾必須分開。')
  if not isinstance(request['reuseRoots'],list) or len(request['reuseRoots'])>8 or any(not isinstance(root,str) for root in request['reuseRoots']):raise base.InstallError('protocol','GPU共用來源清單無效。')
  self.reuse_roots=[]
  for root in request['reuseRoots']:
   root=base.normal(root)
   if root==self.target or root.is_relative_to(self.target) or self.target.is_relative_to(root):raise base.InstallError('unsafe_path','GPU共用來源不可涵蓋本次安裝位置。')
   if root.is_dir() and root not in self.reuse_roots:self.reuse_roots.append(root)
  self.cancel=cancel or base.Cancellation();self.emit=emit or self.stdout;self.opener=opener or urllib.request.build_opener(base.PublicRedirects()).open;self.probe=probe or self.quick_probe
  self.last_progress=0.;self.progress_stage='';self.download_done=0;self.installed_done=0;self.reused_bytes=0;self.reused_files=0;self.reuse_attempted=set()
  file=base.normal(self.bundle/MANIFEST_NAME)
  if not file.is_file() or file.stat().st_size>4*1024**2 or base.sha(file)!=request['manifestSha256']:raise base.InstallError('manifest','GPU元件清單缺失或SHA不符。')
  self.manifest=json.loads(file.read_text(encoding='utf8'));self.manifest_sha=request['manifestSha256'];m=self.manifest
  if m.get('schemaVersion')!=1 or m.get('target')!='win32-x64' or m.get('runtimeId')!=request['runtimeId'] or m.get('modeExpected')!={'device':'cuda','torchCudaBuild':'11.8'}:raise base.InstallError('manifest','GPU元件版本或裝置契約不符。')
  self.runtime_id=m['runtimeId'];self.expected={};seen=set()
  for row in m['expectedFiles']:
   name=base.safe_relative(row['path']);key=name.lower()
   if key in seen or type(row['size']) is not int or row['size']<0 or not re.fullmatch('[a-f0-9]{64}',row['sha256']):raise base.InstallError('manifest','GPU檔案清單無效。')
   seen.add(key);self.expected[name]=row
  if len(self.expected)>20000 or sum(row['size'] for row in self.expected.values())!=m['sizes']['expandedBytes'] or not 0<m['sizes']['expandedBytes']<=MAX_RUNTIME_BYTES or m['sizes']['peakDiskBytes']>10_000_000_000:raise base.InstallError('manifest','GPU磁碟需求超過固定上限。')
  for field,name in [('installer','installer-cuda.py'),('baseInstaller','installer.py')]:
   item=m[field]
   if item['bundlePath']!=name or not base.file_ok(base.normal(self.bundle/name),item):raise base.InstallError('manifest','GPU安裝器或固定CPU共用基底SHA不符。')
  if probe is None and (sys.flags.isolated!=1 or sys.platform!='win32' or Path(sys.executable).resolve()!=(self.target/'python/python.exe').resolve()):raise base.InstallError('bootstrap','GPU元件必須由本次隔離的固定CPython啟動。')
  self.cache.mkdir(parents=True,exist_ok=True);self.installed_done=m['sizes'].get('bootstrapInstalledBytes',0);self.download_done=m['python']['size']
  self.wheel_files={}
  for item in m['wheels']:
   if not isinstance(item['files'],list) or any(not isinstance(name,str) or name not in self.expected for name in item['files']):raise base.InstallError('manifest','GPU wheel檔案對應不完整。')
   self.wheel_files[item['name']]=item['files']

 def try_reuse(self,name):
  self.cancel.check();spec=self.expected[name];target=self.target_path(name)
  if base.file_ok(target,spec,self.cancel):return True
  if name in self.reuse_attempted:return False
  self.reuse_attempted.add(name)
  for root in self.reuse_roots:
   candidates=[root/name]
   # Explicit trusted local-proof reuse roots may be an installed CPython root.
   # Only exact manifest-relative file names are examined; never discover or scan Python installations.
   if name.startswith('python/') and (root/'python.exe').is_file():candidates.append(root/name[len('python/'):])
   for source in candidates:
    self.cancel.check()
    try:
     info=source.lstat()
     if not stat.S_ISREG(info.st_mode) or stat.S_ISLNK(info.st_mode) or getattr(info,'st_file_attributes',0)&0x400 or info.st_size!=spec['size']:continue
     source=base.normal(source)
     if base.sha(source,self.cancel)!=spec['sha256']:continue
     if target.exists():target.unlink()
     target.parent.mkdir(parents=True,exist_ok=True);base.normal(target.parent)
     os.link(source,target)
     if not base.file_ok(target,spec,self.cancel):raise base.InstallError('integrity','GPU共用檔案寫入後SHA不符。')
     self.reused_bytes+=spec['size'];self.reused_files+=1
     self.progress('reuse',self.reused_bytes,self.manifest['sizes']['expandedBytes'],'共用已逐項驗證的本機檔案；沒有複製整套環境')
     return True
    except FileNotFoundError:continue
    except OSError as error:
     if getattr(error,'winerror',None)==17 or getattr(error,'errno',None)==18:continue
     raise
  return False

 def install_stream(self,name,source):
  if self.try_reuse(name):self.installed_done+=self.expected[name]['size'];return
  return super().install_stream(name,source)

 def download(self,item):
  name=base.safe_relative(item['name'])
  if '/' in name:raise base.InstallError('manifest','GPU共用下載檔名不可含資料夾。')
  target=base.normal(self.cache/name)
  if not base.file_ok(target,item,self.cancel):
   for root in self.reuse_roots:
    self.cancel.check();source=root/name
    try:
     info=source.lstat()
     if not stat.S_ISREG(info.st_mode) or stat.S_ISLNK(info.st_mode) or getattr(info,'st_file_attributes',0)&0x400 or info.st_size!=item['size']:continue
     source=base.normal(source)
     if base.sha(source,self.cancel)!=item['sha256']:continue
     if target.exists():target.unlink()
     os.link(source,target)
     if not base.file_ok(target,item,self.cancel):raise base.InstallError('integrity','GPU共用下載檔案SHA不符。')
     self.progress('reuse-download',item['size'],self.manifest['sizes']['downloadBytes'],'沿用先前已驗證的下載檔案：'+name,True);break
    except FileNotFoundError:continue
    except OSError as error:
     if getattr(error,'winerror',None)==17 or getattr(error,'errno',None)==18:continue
     raise
  return super().download(item)

 def quick_probe(self):
  expected=self.manifest['expectedEnvironment']
  if sys.platform!='win32' or tuple(sys.version_info[:3])!=tuple(map(int,expected['python'].split('.'))) or Path(sys.executable).resolve()!=(self.target/'python/python.exe').resolve():raise base.InstallError('startup','GPU CPython平台、版本或啟動位置不符。')
  sys.path.insert(0,str(self.target/'python/Lib/site-packages'));importlib.invalidate_caches()
  import torch,numpy,cv2,yaml,rich
  versions={row['package']:importlib.metadata.version(row['package']) for row in self.manifest['wheels']}
  if any(versions[row['package']]!=row['version'] for row in self.manifest['wheels']) or torch.__version__!=expected['torch'] or torch.version.cuda!=expected['cudaBuild']:raise base.InstallError('startup','GPU依賴版本或CUDA build不符。')
  if not torch.cuda.is_available() or torch.cuda.device_count()<1:raise base.InstallError('cuda_unavailable','CUDA尚未可用；請確認NVIDIA驅動與支援裝置。沒有改用CPU冒充成功。')
  index=torch.cuda.current_device();properties=torch.cuda.get_device_properties(index);capability=list(torch.cuda.get_device_capability(index));arches=torch.cuda.get_arch_list()
  if 'sm_75' not in arches:raise base.InstallError('cuda_arch','固定GPU元件缺少RTX2080所需sm75。')
  value=torch.arange(16,dtype=torch.float32,device='cuda').reshape(4,4);actual=value@value.T;reference=torch.arange(16,dtype=torch.float32).reshape(4,4);reference=reference@reference.T
  volume=torch.arange(8,dtype=torch.float32,device='cuda').reshape(1,1,2,2,2);grid=torch.zeros((1,1,1,1,3),device='cuda');sample=torch.nn.functional.grid_sample(volume,grid,mode='bilinear',padding_mode='border',align_corners=False)
  torch.cuda.synchronize()
  if value.device.type!='cuda' or actual.device.type!='cuda' or sample.device.type!='cuda' or not torch.equal(actual.cpu(),reference) or abs(sample.item()-3.5)>1e-6:raise base.InstallError('cuda_tensor','GPU實際張量或5D GridSample檢查未通過。')
  return {'cpuModulesImported':True,'actualDevice':'cuda','torchCudaBuild':torch.version.cuda,'cudaAvailable':True,'cudaDeviceCount':torch.cuda.device_count(),'deviceIndex':index,'deviceName':properties.name,'capability':capability,'compiledArchitectures':arches,'sm75Supported':True,'cudaTensorProbe':'PASS','cudaGridSample5D':'PASS','totalVramBytes':properties.total_memory,'python':'.'.join(map(str,sys.version_info[:3])),'torch':torch.__version__,'numpy':numpy.__version__,'opencv':cv2.__version__,'versions':versions,'gpuNeuralFrames':'NOT_RUN'}

 def run(self):
  m=self.manifest;self.cancel.check();self.check_pending();self.check_disk();self.bundled()
  for item in m['wheels']:
   names=self.wheel_files[item['name']]
   # Reuse only exact expected files. A fresh GPU torch artifact still has its full fixed SHA verified.
   all_reused=all(self.try_reuse(name) for name in names)
   if all_reused and item['package']!='torch':
    self.installed_done+=sum(self.expected[name]['size'] for name in names);self.download_done+=item['size'];self.progress('reuse',self.reused_bytes,m['sizes']['expandedBytes'],'沿用已驗證的 '+item['package'],True)
   else:
    artifact=self.download(item);self.wheel(item,artifact)
   self.progress('install',self.installed_done,m['sizes']['expandedBytes'],'已準備 '+item['package'],True)
  for item in m['models']:
   if self.try_reuse(item['targetPath']):self.installed_done+=item['size'];self.download_done+=item['size']
   else:
    artifact=self.download(item)
    with artifact.open('rb') as source:self.install_stream(item['targetPath'],source)
  self.verify();self.progress('startup',0,1,'正在實際啟動CUDA與GPU小型張量檢查；尚未製作人物動態',True)
  verification=self.probe();self.cancel.check()
  if verification.get('actualDevice')!='cuda' or verification.get('cudaAvailable') is not True or verification.get('torchCudaBuild')!='11.8' or verification.get('cudaTensorProbe')!='PASS':raise base.InstallError('startup','GPU真實裝置檢查未完成。')
  verification['reusedFileCount']=self.reused_files;verification['reusedFileBytes']=self.reused_bytes
  full={'schemaVersion':1,'schemaKind':'belka-runtime-install-v1','runtimeId':self.runtime_id,'manifestSha256':self.manifest_sha,'status':'ready','verification':verification,'files':list(self.expected.values()),'neuralInferenceAcceptance':'NOT_RUN; complete GPU bank is a separate actual verification'}
  raw=base.encoded(full)
  if len(raw)>m['sizes']['receiptReserveBytes']-65536:raise base.InstallError('manifest','GPU收據超過上限。')
  self.write_receipt('RUNTIME.json',raw)
  ready={'schemaVersion':1,'runtimeId':self.runtime_id,'manifestSha256':self.manifest_sha,'status':'ready','verification':verification,'requiredFiles':m['requiredFiles'],'runtimeReceiptSha256':hashlib.sha256(raw).hexdigest(),'runtimeReceiptBytes':len(raw)}
  if len(base.encoded(ready))>65536:raise base.InstallError('manifest','GPU就緒收據超過上限。')
  self.write_receipt(base.READY_NAME,base.encoded(ready));self.progress('startup',1,1,'GPU元件已通過真CUDA檢查；人物動態仍待製作',True);self.cancel.check();self.emit({'event':'complete','runtimeId':self.runtime_id,'receipt':base.READY_NAME});return ready

def main():
 try:
  line=bytearray()
  while len(line)<=base.MAX_LINE:
   byte=os.read(sys.stdin.fileno(),1)
   if not byte:break
   line.extend(byte)
   if byte==b'\n':break
  if not line or len(line)>base.MAX_LINE:raise base.InstallError('protocol','GPU安裝要求缺失或過長。')
  CudaInstaller(json.loads(line)).run()
 except Exception as error:
  base.Installer.stdout({'event':'failed','code':error.code if isinstance(error,base.InstallError) else 'installation_failed','message':str(error).replace(chr(0),' ')[:800]});sys.exit(1)
if __name__=='__main__':main()
