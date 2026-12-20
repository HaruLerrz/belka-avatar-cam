"""Fixed-input macOS CPU + camera dependency installation into Node-owned pending.
No pip/Git/system Python, subprocess, inference, camera activation or final publication.
"""
from __future__ import annotations
import sys
sys.dont_write_bytecode=True
import ctypes,datetime,hashlib,importlib,importlib.metadata,json,os,platform,re,shutil,stat,time,urllib.error,urllib.parse,urllib.request,zipfile
from pathlib import Path,PurePosixPath
sys.path.insert(0,str(Path(__file__).resolve().parent))
from mac_archive import inspect_zip,inspect_links,macho_info
READY='COMPONENT-READY.json';FULL='RUNTIME.json';BOOT='BOOTSTRAP.json';MAX_LINE=16384;MAX_STDOUT=4*1024**2
MANIFESTS={'darwin-arm64':'runtime-manifest-darwin-arm64.json','darwin-x64':'runtime-manifest-darwin-x64.json'}
HUMAN={'liveportrait/base_models/'+n for n in ('appearance_feature_extractor.pth','motion_extractor.pth','warping_module.pth','spade_generator.pth')}|{'liveportrait/retargeting_models/stitching_retargeting_module.pth'}
_stdout_bytes=0
class InstallError(Exception):
 def __init__(self,code,message):super().__init__(message);self.code=code
class Cancellation:
 def __init__(self):self.cancelled=False
 def check(self):
  if self.cancelled:raise InstallError('cancelled','已取消；已驗證元件保留，下次可繼續。')
def relative(name):
 if not isinstance(name,str) or not name or len(name)>512 or '\\' in name or ':' in name or any(ord(c)<32 for c in name):raise InstallError('unsafe_path','元件含不安全路徑。')
 p=PurePosixPath(name)
 if p.is_absolute() or p.as_posix()!=name or any(n in ('','..','.') for n in name.split('/')):raise InstallError('unsafe_path','元件含不安全路徑。')
 return name
def normal(path,leaf_link=False):
 p=Path(os.path.abspath(path))
 for q in [p,*p.parents]:
  try:s=q.lstat()
  except FileNotFoundError:continue
  if not(stat.S_ISREG(s.st_mode) or stat.S_ISDIR(s.st_mode) or stat.S_ISLNK(s.st_mode)):raise InstallError('unsafe_path','元件路徑不可包含特殊檔案。')
  if stat.S_ISLNK(s.st_mode) or getattr(s,'st_file_attributes',0)&1024:
   if q==p and leaf_link:continue
   raise InstallError('unsafe_path','元件資料夾不可經過符號連結或重新解析點。')
 return p
def sha(p,cancel=None):
 h=hashlib.sha256()
 with Path(p).open('rb') as f:
  for b in iter(lambda:f.read(1048576),b''):
   if cancel:cancel.check()
   h.update(b)
 return h.hexdigest()
def encoded(value):return (json.dumps(value,ensure_ascii=False,separators=(',',':'),allow_nan=False)+'\n').encode('utf8')
def file_ok(p,spec,cancel=None):
 try:s=p.lstat()
 except FileNotFoundError:return False
 return stat.S_ISREG(s.st_mode) and not getattr(s,'st_file_attributes',0)&1024 and s.st_size==spec['size'] and sha(p,cancel)==spec['sha256']
def approved(url):
 u=urllib.parse.urlsplit(url);return u.scheme=='https' and not u.username and not u.password and (u.hostname in ('files.pythonhosted.org','huggingface.co') or bool(u.hostname and u.hostname.endswith(('.hf.co','.huggingface.co'))))
class Redirects(urllib.request.HTTPRedirectHandler):
 def redirect_request(self,req,fp,code,msg,headers,newurl):
  if not approved(newurl):raise InstallError('download_source','元件重新導向不在固定公開來源內。')
  return super().redirect_request(req,fp,code,msg,headers,newurl)
class Installer:
 def __init__(self,request,*,emit=None,cancel=None,opener=None,probe=None):
  keys={'protocolVersion','action','runtimeId','manifestSha256','installRoot','cacheRoot','bundledRoot','target'}
  if not isinstance(request,dict) or set(request)!=keys or request.get('protocolVersion')!=3 or request.get('action')!='install' or request.get('target') not in MANIFESTS:raise InstallError('protocol','Mac 元件安裝要求格式不符。')
  self.target=normal(request['installRoot']);self.cache=normal(request['cacheRoot']);self.bundle=normal(request['bundledRoot']);self.cancel=cancel or Cancellation();self.emit=emit or self.stdout;self.opener=opener or urllib.request.build_opener(Redirects()).open;self.probe=probe or self.quick_probe
  if self.target==self.cache or self.target.is_relative_to(self.cache) or self.cache.is_relative_to(self.target) or self.bundle==self.target or self.bundle.is_relative_to(self.target):raise InstallError('unsafe_path','下載、安裝與隨附元件資料夾必須分開。')
  p=normal(self.bundle/MANIFESTS[request['target']]);b=p.read_bytes()
  if len(b)>4*1024**2 or hashlib.sha256(b).hexdigest()!=request['manifestSha256']:raise InstallError('manifest','Mac 元件清單大小或 SHA 不符。')
  self.manifest=json.loads(b);self.manifest_sha=request['manifestSha256'];m=self.manifest;self.runtime_id=request['runtimeId'];self.platform_target=request['target']
  if m.get('schemaVersion')!=1 or m.get('schemaKind')!='belka-macos-component-manifest-v1' or m.get('target')!=request['target'] or m.get('runtimeId')!=self.runtime_id or m.get('pythonRelative')!='python/bin/python3.11' or m.get('sitePackagesRelative')!='python/lib/python3.11/site-packages':raise InstallError('manifest','Mac 元件平台、版本或位置不符。')
  if {s['targetPath'].removeprefix('models/') for s in m['models']}!=HUMAN or len(m['models'])!=5 or m['expectedEnvironment']['numpy']!='1.26.4' or m['expectedEnvironment']['pyvirtualcam']!='0.15.0':raise InstallError('manifest','Mac 共用 CPU／鏡頭依賴契約不符。')
  for spec in [m['python'],*m['wheels'],*m['models']]:
   if not isinstance(spec['size'],int) or not 0<spec['size']<=1024**3 or not re.fullmatch('[a-f0-9]{64}',spec['sha256']) or '/' in relative(spec['name']):raise InstallError('manifest','元件檔案固定值無效。')
  if m['sizes']['downloadBytes']!=sum(i['size']for i in [m['python'],*m['wheels'],*m['models']]) or m['limits']['maximumRuntimeBytes']>3*1024**3:raise InstallError('manifest','Mac 元件大小上限不符。')
  for item in [m['installer'],*m['installerDependencies']]:
   if not file_ok(normal(self.bundle/relative(item['bundlePath'])),item):raise InstallError('manifest','Mac 安裝器與隨附清單版本不符。')
  if probe is None and (sys.flags.isolated!=1 or sys.platform!='darwin' or Path(sys.executable).resolve()!=(self.target/m['pythonRelative']).resolve()):raise InstallError('bootstrap','必須由程式使用本次隔離的 Mac Python 安裝元件。')
  boot_path=normal(self.target/BOOT);boot_raw=boot_path.read_bytes()
  if len(boot_raw)>8*1024**2:raise InstallError('bootstrap','Python 初始清單超過限制。')
  boot=json.loads(boot_raw)
  if boot.get('manifestSha256')!=self.manifest_sha or boot.get('artifactSha256')!=m['python']['sha256'] or boot.get('target')!=self.platform_target:raise InstallError('bootstrap','Python 初始清單未關聯目前元件。')
  self.expected={};self.links={};self.directories=set();self.sources={};self.download_done=m['python']['size'];self.installed_done=0;self.last_progress=0.;self.last_stage=''
  for item in boot['files']:
   if not relative(item['path']).startswith('python/') or item['path'] in self.expected:raise InstallError('bootstrap','Python 初始檔案位置不符。')
   self.expected[item['path']]=item
  for item in boot['symlinks']:self.links[relative(item['path'])]=item['target']
  for name in boot['directories']:self.directories.add(relative(name))
  self.expected[BOOT]={'path':BOOT,'size':len(boot_raw),'sha256':hashlib.sha256(boot_raw).hexdigest(),'mode':0o600}
  self.folded={n.casefold()for n in self.expected}|{n.casefold()for n in self.links}
  self.cache.mkdir(parents=True,exist_ok=True)
 @staticmethod
 def stdout(value):
  global _stdout_bytes
  b=encoded(value);_stdout_bytes+=len(b)
  if len(b)>MAX_LINE or _stdout_bytes>MAX_STDOUT:raise InstallError('protocol','元件安裝回報超過上限。')
  sys.stdout.buffer.write(b);sys.stdout.buffer.flush()
 def progress(self,stage,done,total,message,force=False):
  now=time.monotonic()
  if force or stage!=self.last_stage or now-self.last_progress>=.15:self.emit({'event':'progress','stage':stage,'completedBytes':int(done),'totalBytes':int(total),'message':message});self.last_stage=stage;self.last_progress=now
 def download(self,spec):
  if not approved(spec['url']):raise InstallError('download_source','Mac 元件只能使用固定公開來源。')
  path=normal(self.cache/relative(spec['name']));part=normal(path.with_name(path.name+'.partial'))
  if file_ok(path,spec,self.cancel):self.download_done+=spec['size'];self.progress('download',self.download_done,self.manifest['sizes']['downloadBytes'],'沿用已驗證元件',True);return path
  if path.exists():raise InstallError('integrity','已存在的元件下載內容不符，已保留；請重新取得元件下載資料夾。')
  for attempt in range(3):
   self.cancel.check();offset=part.stat().st_size if part.exists() else 0
   if offset>spec['size']:raise InstallError('integrity','未完成下載超過固定大小，已保留。')
   if offset==spec['size']:
    if file_ok(part,spec,self.cancel):os.replace(part,path);self.download_done+=spec['size'];return path
    raise InstallError('integrity','下載完成但 SHA 不符，尚未執行。')
   headers={'User-Agent':'BelkaAvatarCam-MacRuntime/1'}
   if offset:headers['Range']=f'bytes={offset}-'
   try:
    with self.opener(urllib.request.Request(spec['url'],headers=headers),timeout=30) as response:
     if not approved(response.geturl()):raise InstallError('download_source','下載來源不符。')
     if offset and (response.status!=206 or not response.headers.get('Content-Range','').startswith(f'bytes {offset}-') or not response.headers.get('Content-Range','').endswith('/'+str(spec['size']))):raise InstallError('download_resume','伺服器暫不接受續傳；完成部分保留，可稍後重試。')
     with part.open('ab') as dst:
      for b in iter(lambda:response.read(1048576),b''):
       self.cancel.check();offset+=len(b)
       if offset>spec['size']:raise InstallError('integrity','下載超過固定大小。')
       dst.write(b);self.progress('download',self.download_done+offset,self.manifest['sizes']['downloadBytes'],'下載 Mac 運算與鏡頭元件')
    if not file_ok(part,spec,self.cancel):raise InstallError('integrity','下載元件 SHA 不符，尚未執行。')
    self.cancel.check();os.replace(part,path);self.download_done+=spec['size'];return path
   except (urllib.error.URLError,TimeoutError,ConnectionError) as error:
    if attempt==2:raise InstallError('download_failed','下載元件時連線逾時或中斷；完成部分保留，下次可重試。') from error
    self.progress('download-retry',self.download_done+offset,self.manifest['sizes']['downloadBytes'],'連線中斷，重試並沿用已完成部分',True)
  raise InstallError('download_failed','下載未完成，請稍後重試。')
 def add(self,item,source):
  name=relative(item['path']);key=name.casefold()
  if key in self.folded:raise InstallError('unsafe_archive','元件檔案重複或與 Python 初始檔案衝突。')
  self.folded.add(key);self.expected[name]=item;self.sources[name]=source
 def plan(self):
  m=self.manifest
  for item in m['bundledFiles']:
   p=normal(self.bundle/relative(item['bundlePath']))
   if not file_ok(p,item,self.cancel):raise InstallError('integrity','隨附元件 SHA 不符。')
   self.add({'path':relative(item['targetPath']),'size':item['size'],'sha256':item['sha256'],'mode':item.get('mode',0o644)},('file',p))
  for spec in m['wheels']:
   path=self.download(spec)
   with zipfile.ZipFile(path) as archive:
    for name,entry in inspect_zip(archive):
     self.cancel.check()
     if entry.is_dir() or name.startswith(('torch/include/','torch/share/')):continue
     target=m['sitePackagesRelative']+'/'+name
     if stat.S_ISLNK(entry.external_attr>>16):
      if target.casefold() in self.folded:raise InstallError('unsafe_archive','wheel 符號連結重複。')
      self.folded.add(target.casefold());self.links[target]=archive.read(entry).decode('utf8');continue
     h=hashlib.sha256()
     with archive.open(entry) as f:
      for b in iter(lambda:f.read(1048576),b''):self.cancel.check();h.update(b)
     self.add({'path':target,'size':entry.file_size,'sha256':h.hexdigest(),'mode':stat.S_IMODE(entry.external_attr>>16)&0o777 or 0o644},('zip',path,name))
  for spec in m['models']:
   p=self.download(spec);self.add({'path':relative(spec['targetPath']),'size':spec['size'],'sha256':spec['sha256'],'mode':0o644},('file',p))
  if len(self.expected)+len(self.links)>m['limits']['maximumRuntimeFiles'] or sum(i['size']for i in self.expected.values())>m['limits']['maximumRuntimeBytes']:raise InstallError('size_limit','元件展開超過固定上限。')
  names={**self.expected,**{n:{} for n in self.directories},**{n:{} for n in self.links}}
  for name in list(names):
   for parent in PurePosixPath(name).parents:
    if str(parent)!='.':names.setdefault(str(parent),{})
  inspect_links(names,self.links,'python') if self.links else None
  self.check_pending()
 def check_pending(self):
  allowed=set(self.expected)|set(self.links)|{READY,FULL,BOOT};dirs=set(self.directories)
  for name in allowed:
   for p in PurePosixPath(name).parents:
    if str(p)!='.':dirs.add(str(p))
  for directory,folders,files in os.walk(self.target,followlinks=False):
   for leaf in folders+files:
    p=Path(directory)/leaf;rel=p.relative_to(self.target).as_posix();info=p.lstat()
    if stat.S_ISLNK(info.st_mode):
     if self.links.get(rel)!=os.readlink(p):raise InstallError('unexpected_file','暫存資料夾含未知連結，已保留。')
    elif getattr(info,'st_file_attributes',0)&1024:raise InstallError('unsafe_path','暫存資料夾含重新解析點。')
    elif info and stat.S_ISDIR(info.st_mode):
     if rel not in dirs:raise InstallError('unexpected_file','暫存資料夾含未知資料夾，已保留。')
    elif not stat.S_ISREG(info.st_mode) or rel not in allowed and not(rel.endswith('.installing') and rel[:-11] in allowed):raise InstallError('unexpected_file','暫存資料夾含未知或特殊檔案，已保留。')
 def install_file(self,item,source):
  self.cancel.check();p=normal(self.target/item['path'])
  if file_ok(p,item,self.cancel):self.installed_done+=item['size'];return
  if p.exists():
   if not p.is_file():raise InstallError('unexpected_file','元件位置不是一般檔案，已保留。')
   p.unlink()
  part=normal(p.with_name(p.name+'.installing'));part.parent.mkdir(parents=True,exist_ok=True);h=hashlib.sha256();count=0
  with part.open('wb') as dst:
   for b in iter(lambda:source.read(1048576),b''):
    self.cancel.check();count+=len(b)
    if count>item['size']:raise InstallError('integrity','元件展開超過固定大小。')
    dst.write(b);h.update(b);self.installed_done+=len(b);self.progress('install',self.installed_done,self.manifest['sizes']['expandedBytes'],'安裝 Mac 本機元件')
  if count!=item['size'] or h.hexdigest()!=item['sha256']:raise InstallError('integrity','安裝檔案 SHA 不符。')
  self.cancel.check();os.chmod(part,item.get('mode',0o644)&0o777);os.replace(part,p)
 def quick_probe(self):
  m=self.manifest;expected=m['expectedEnvironment'];arch={'darwin-arm64':'arm64','darwin-x64':'x86_64'}[self.platform_target]
  if sys.platform!='darwin' or platform.machine()!=arch or '.'.join(map(str,sys.version_info[:3]))!=expected['python'] or tuple(int(n)for n in platform.mac_ver()[0].split('.')[:2])<(13,0):raise InstallError('startup','需要對應原生架構的 macOS 13 以上與固定 Python。')
  translated=ctypes.c_int(0);length=ctypes.c_size_t(ctypes.sizeof(translated));libc=ctypes.CDLL(None)
  if libc.sysctlbyname(b'sysctl.proc_translated',ctypes.byref(translated),ctypes.byref(length),None,0)==0 and translated.value==1:raise InstallError('startup','目前是 Rosetta 模式；請使用 Apple Silicon 對應版本。')
  sys.path.insert(0,str(self.target/m['sitePackagesRelative']));importlib.invalidate_caches()
  import torch,numpy,cv2,yaml,rich,pyvirtualcam
  versions={s['package']:importlib.metadata.version(s['package']) for s in m['wheels']}
  if any(versions[s['package']]!=s['version'] for s in m['wheels']) or torch.version.cuda is not None or torch.cuda.is_available() or numpy.__version__!='1.26.4':raise InstallError('startup','Mac CPU／鏡頭元件的固定版本檢查失敗。')
  x=torch.tensor([1.,2.],device='cpu');result=(x*x).sum()
  if str(result.device)!='cpu' or float(result)!=5.:raise InstallError('startup','CPU 張量啟動檢查失敗。')
  return {'cpuModulesImported':True,'cpuTensorProbe':'PASS','actualDevice':'cpu','torchCudaBuild':None,'cudaAvailable':False,'pyvirtualcamImported':True,'cameraDeviceOpened':False,'cpuNeuralFrame':'NOT_RUN','full196Frames':'NOT_RUN','speakingV3':'NOT_RUN','mpsExecution':'NOT_RUN','python':expected['python'],'numpy':numpy.__version__,'torch':torch.__version__,'pyvirtualcam':versions['pyvirtualcam'],'platform':'darwin','arch':m['arch'],'macOS':platform.mac_ver()[0],'versions':versions}
 def write_receipt(self,name,data):
  p=normal(self.target/name);part=normal(p.with_name(p.name+'.installing'))
  with part.open('wb') as f:f.write(data)
  self.cancel.check();os.replace(part,p)
 def run(self):
  m=self.manifest;self.cancel.check()
  occupied=0;count=0
  for owned in (self.target,self.cache):
   for directory,folders,files in os.walk(owned,followlinks=False):
    for name in folders+files:
     self.cancel.check();p=normal(Path(directory)/name,leaf_link=True);info=p.lstat();count+=1
     if count>m['limits']['maximumRuntimeFiles']*2:raise InstallError('size_limit','暫存資料夾檔案數超過上限，已保留。')
     if stat.S_ISREG(info.st_mode):occupied+=info.st_size
     if occupied>m['sizes']['peakDiskBytes']:raise InstallError('size_limit','暫存資料夾大小超過上限，已保留。')
  if shutil.disk_usage(self.target).free<max(0,m['sizes']['peakDiskBytes']-occupied):raise InstallError('insufficient_space','Mac 元件暫存空間不足，請釋放清單顯示的磁碟空間後重試。')
  self.plan();self.progress('install',0,m['sizes']['expandedBytes'],'安裝已驗證的 Mac 元件',True)
  for name,item in self.expected.items():
   self.cancel.check();source=self.sources.get(name)
   if not source:continue
   if source[0]=='file':
    with source[1].open('rb') as f:self.install_file(item,f)
   else:
    with zipfile.ZipFile(source[1]) as archive:
     with archive.open(source[2]) as f:self.install_file(item,f)
  for name,target in self.links.items():
   p=normal(self.target/name,leaf_link=True)
   if p.is_symlink():
    if os.readlink(p)!=target:raise InstallError('unexpected_file','元件符號連結內容不符，已保留。')
   elif p.exists():raise InstallError('unexpected_file','符號連結位置已有其他內容，已保留。')
   else:p.parent.mkdir(parents=True,exist_ok=True);os.symlink(target,p)
  self.check_pending();done=0;total=sum(i['size']for i in self.expected.values())
  for name,item in self.expected.items():
   if not file_ok(normal(self.target/name),item,self.cancel):raise InstallError('integrity','Mac 安裝檔案驗證失敗。')
   done+=item['size'];self.progress('verify',done,total,'驗證 Mac 安裝元件')
  self.progress('startup',0,1,'檢查 CPU 與鏡頭函式庫能否載入；尚未製作動態或啟動鏡頭',True);verification=self.probe();self.cancel.check()
  if verification.get('cpuModulesImported') is not True or verification.get('actualDevice')!='cpu' or verification.get('torchCudaBuild','unknown') is not None or verification.get('pyvirtualcamImported') is not True or verification.get('cpuTensorProbe')!='PASS':raise InstallError('startup','Mac 共用元件啟動檢查未通過。')
  if self.probe==self.quick_probe:
   for name in self.expected:
    p=self.target/name;info=macho_info(p)
    if info and (m['arch']not in info or info[m['arch']]>(13,0,0)):raise InstallError('startup','元件含不符合架構或 macOS 版本的原生檔案。')
    if p.suffix in ('.so','.dylib') and not info:raise InstallError('startup','原生函式庫不是有效 Mach-O。')
  full={'schemaVersion':1,'schemaKind':'belka-macos-runtime-install-v1','runtimeId':self.runtime_id,'manifestSha256':self.manifest_sha,'target':self.platform_target,'status':'ready','verification':verification,'files':list(self.expected.values()),'symlinks':[{'path':n,'target':t}for n,t in self.links.items()],'directories':sorted(self.directories),'neuralInferenceAcceptance':'NOT_RUN; actual196+v3 and camera/meeting receiver must be separately verified'};raw=encoded(full)
  if len(raw)>m['limits']['maximumReceiptBytes']-65536:raise InstallError('size_limit','Mac 元件收據超過限制。')
  self.write_receipt(FULL,raw);required=[self.expected[n] for n in m['requiredPaths']];ready={'schemaVersion':1,'schemaKind':'belka-macos-component-ready-v1','runtimeId':self.runtime_id,'manifestSha256':self.manifest_sha,'target':self.platform_target,'status':'ready','verification':verification,'requiredFiles':required,'runtimeReceiptSha256':hashlib.sha256(raw).hexdigest(),'runtimeReceiptBytes':len(raw)}
  if len(encoded(ready))>65536:raise InstallError('size_limit','Mac 快速收據超過限制。')
  self.write_receipt(READY,encoded(ready));self.cancel.check();self.emit({'event':'complete','runtimeId':self.runtime_id,'receipt':READY});return ready

def main():
 try:
  raw=bytearray()
  while len(raw)<=MAX_LINE:
   b=os.read(sys.stdin.fileno(),1)
   if not b:break
   raw.extend(b)
   if b==b'\n':break
  if not raw or len(raw)>MAX_LINE:raise InstallError('protocol','Mac 元件要求缺失或超過限制。')
  Installer(json.loads(raw)).run()
 except Exception as e:Installer.stdout({'event':'failed','code':e.code if isinstance(e,InstallError) else 'installation_failed','message':str(e).replace(chr(0),' ')[:800]});sys.exit(1)
if __name__=='__main__':main()
