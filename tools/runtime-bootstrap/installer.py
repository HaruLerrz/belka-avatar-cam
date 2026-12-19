"""Fixed-input end-user CPU component installer. Node owns CPython and final commit.
No repository, Git, pip resolver, system Python, subprocess, model inference or camera use.
"""
from __future__ import annotations
import sys
sys.dont_write_bytecode = True
import datetime, hashlib, importlib, importlib.metadata, json, os, re, shutil, stat, threading, time, urllib.parse, urllib.request, zipfile
from pathlib import Path, PurePosixPath

MANIFEST_NAME = 'runtime-manifest-win32-x64.json'
READY_NAME = 'COMPONENT-READY.json'
MAX_LINE = 16384
MAX_STDOUT = 4*1024**2
_stdout_bytes = 0
FORBIDDEN = ('pyvirtualcam','insightface','onnxruntime','nvidia-','nvidia_','gradio','xpose')

class InstallError(Exception):
    def __init__(self,code,message):super().__init__(message);self.code=code

class Cancellation:
    def __init__(self):self.event=threading.Event()
    def check(self):
        if self.event.is_set():raise InstallError('cancelled','已取消；已驗證的下載保留供下次繼續。')

def safe_relative(name):
    if not isinstance(name,str) or not name or len(name)>240 or '\\' in name or re.search(r'[<>:"|?*\x00-\x1f]',name):raise InstallError('unsafe_path','元件包含不安全路徑。')
    pieces=name.split('/')
    if any(not p or p in ('.','..') or p.endswith(('.', ' ')) or re.match(r'(?i)^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)',p) for p in pieces):raise InstallError('unsafe_path','元件包含不安全路徑。')
    if PurePosixPath(name).is_absolute():raise InstallError('unsafe_path','元件路徑不可為絕對路徑。')
    return name

def normal(path):
    p=Path(os.path.abspath(path))
    if sys.platform=='win32' and not re.match(r'^[A-Za-z]:[\\/]',str(p)):raise InstallError('unsafe_path','元件安裝只支援本機磁碟路徑。')
    for q in [p,*p.parents]:
        try:info=q.lstat()
        except FileNotFoundError:continue
        if stat.S_ISLNK(info.st_mode) or getattr(info,'st_file_attributes',0)&0x400:raise InstallError('unsafe_path','安裝資料夾不可包含重新解析點。')
    return p

def sha(path,cancel=None):
    h=hashlib.sha256()
    with Path(path).open('rb') as f:
        while block:=f.read(1024*1024):
            if cancel:cancel.check()
            h.update(block)
    return h.hexdigest()

def encoded(value):return (json.dumps(value,ensure_ascii=False,separators=(',',':'),allow_nan=False)+chr(10)).encode('utf8')
def file_ok(path,spec,cancel=None):return path.is_file() and not path.is_symlink() and path.stat().st_size==spec['size'] and sha(path,cancel)==spec['sha256']
def approved_host(host):return host in ('files.pythonhosted.org','download.pytorch.org','download-r2.pytorch.org','huggingface.co') or bool(host and host.endswith(('.hf.co','.huggingface.co')))
class PublicRedirects(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,req,fp,code,msg,headers,newurl):
        u=urllib.parse.urlparse(newurl)
        if u.scheme!='https' or u.username or u.password or not approved_host(u.hostname):raise InstallError('download_source','下載重新導向不在固定公開來源內。')
        return super().redirect_request(req,fp,code,msg,headers,newurl)

class Installer:
    def __init__(self,request,*,emit=None,cancel=None,opener=None,probe=None):
        if not isinstance(request,dict) or request.get('protocolVersion')!=1 or request.get('action')!='install':raise InstallError('protocol','不支援的元件安裝要求。')
        if set(request)-{'protocolVersion','action','runtimeId','manifestSha256','installRoot','cacheRoot','bundledRoot'}:raise InstallError('protocol','元件安裝要求含未知欄位。')
        self.target=normal(request['installRoot']);self.cache=normal(request['cacheRoot']);self.bundle=normal(request['bundledRoot'])
        if self.target==self.cache or self.target.is_relative_to(self.cache) or self.cache.is_relative_to(self.target):raise InstallError('unsafe_path','下載與安裝資料夾必須分開。')
        self.cancel=cancel or Cancellation();self.emit=emit or self.stdout;self.opener=opener or urllib.request.build_opener(PublicRedirects()).open;self.probe=probe or self.quick_probe
        self.last_progress=0.;self.progress_stage='';self.download_done=0;self.installed_done=0
        manifest_path=self.bundle/MANIFEST_NAME
        if not manifest_path.is_file() or manifest_path.stat().st_size>4*1024*1024:raise InstallError('manifest','元件清單缺失或超過上限。')
        if sha(manifest_path)!=request['manifestSha256']:raise InstallError('manifest','元件清單SHA不符。')
        self.manifest=json.loads(manifest_path.read_text(encoding='utf8'));self.manifest_sha=request['manifestSha256'];m=self.manifest
        if m.get('schemaVersion')!=1 or m.get('target')!='win32-x64' or m.get('runtimeId')!=request['runtimeId']:raise InstallError('manifest','元件版本與目前程式不符。')
        self.runtime_id=m['runtimeId'];self.expected={};seen=set()
        for item in m['expectedFiles']:
            name=safe_relative(item['path']);key=name.lower()
            if key in seen or not isinstance(item['size'],int) or item['size']<0 or not re.fullmatch('[a-f0-9]{64}',item['sha256']):raise InstallError('manifest','元件檔案清單無效或重複。')
            seen.add(key);self.expected[name]=item
        if sum(x['size'] for x in self.expected.values())!=m['sizes']['expandedBytes']:raise InstallError('manifest','元件展開大小與清單不符。')
        if len(self.expected)>20000 or m['sizes']['expandedBytes']>3*1024**3:raise InstallError('manifest','元件超過固定檔案與磁碟上限。')
        installer=m['installer']
        if installer['bundlePath']!='installer.py' or not file_ok(self.bundle/'installer.py',installer):raise InstallError('manifest','安裝器與元件清單版本不符。')
        if probe is None:
            if sys.flags.isolated!=1 or sys.platform!='win32' or Path(sys.executable).resolve()!=(self.target/'python/python.exe').resolve():raise InstallError('bootstrap','必須由程式以隔離的bootstrap Python啟動安裝器。')
        self.cache.mkdir(parents=True,exist_ok=True)
        self.installed_done=m['sizes'].get('bootstrapInstalledBytes',0)
        self.download_done=m['python']['size'] # Node already verified and extracted this archive.

    @staticmethod
    def stdout(event):
        global _stdout_bytes
        data=encoded(event)
        if len(data)>MAX_LINE:raise InstallError('protocol','進度訊息超過上限。')
        if event.get('event')=='progress' and _stdout_bytes+len(data)>MAX_STDOUT-2*MAX_LINE:return
        if _stdout_bytes+len(data)>MAX_STDOUT:raise InstallError('protocol','元件訊息超過總量上限。')
        sys.stdout.buffer.write(data);sys.stdout.buffer.flush();_stdout_bytes+=len(data)

    def progress(self,stage,done,total,message,force=False):
        self.cancel.check();now=time.monotonic()
        if force or stage!=self.progress_stage or now-self.last_progress>=0.12:
            self.emit({'event':'progress','stage':stage,'completedBytes':int(done),'totalBytes':int(total),'progress':min(1.,done/total) if total else 1.,'message':message[:400]})
            self.last_progress=now;self.progress_stage=stage

    def target_path(self,name):
        safe_relative(name)
        if name not in self.expected:raise InstallError('manifest','安裝器拒絕未列入清單的檔案：'+name)
        return normal(self.target/name)

    def install_stream(self,name,source):
        self.cancel.check();spec=self.expected[name];target=self.target_path(name)
        if file_ok(target,spec,self.cancel):
            self.installed_done+=spec['size'];return
        # Pending is owned by Node, never CURRENT. Only a declared file may be replaced.
        if target.exists():target.unlink() # Only a declared, corrupt file in Node-owned pending.
        partial=normal(target.with_name(target.name+'.installing'));partial.parent.mkdir(parents=True,exist_ok=True)
        h=hashlib.sha256();count=0
        with partial.open('wb') as dst:
            while block:=source.read(1024*1024):
                self.cancel.check();count+=len(block)
                if count>spec['size']:raise InstallError('integrity','解壓檔案超過固定大小。')
                dst.write(block);h.update(block)
                self.installed_done+=len(block);self.progress('install',self.installed_done,self.manifest['sizes']['expandedBytes'],'安裝 '+name)
        if count!=spec['size'] or h.hexdigest()!=spec['sha256']:raise InstallError('integrity','安裝檔案SHA不符：'+name)
        self.cancel.check();os.replace(partial,target)

    def download(self,spec):
        self.cancel.check();u=urllib.parse.urlparse(spec['url'])
        if u.scheme!='https' or u.username or u.password or not approved_host(u.hostname):raise InstallError('download_source','元件只能從固定公開來源下載。')
        safe_relative(spec['name'])
        if '/' in spec['name']:raise InstallError('manifest','下載檔名不能含資料夾。')
        final=normal(self.cache/spec['name']);partial=normal(final.with_name(final.name+'.partial'))
        if file_ok(final,spec,self.cancel):
            self.download_done+=spec['size'];self.progress('download',self.download_done,self.manifest['sizes']['downloadBytes'],'沿用已驗證元件：'+spec['name'],True);return final
        # Reset only this application's hash-addressed corrupt cache file, never user data/runtime.
        if final.exists():final.unlink()
        if partial.exists() and partial.stat().st_size>spec['size']:partial.unlink()
        offset=partial.stat().st_size if partial.exists() else 0
        if offset==spec['size']:
            if file_ok(partial,spec,self.cancel):os.replace(partial,final);self.download_done+=spec['size'];return final
            partial.unlink();offset=0
        headers={'User-Agent':'BelkaAvatarCam-runtime-install/1'}
        if offset:headers['Range']=f'bytes={offset}-'
        req=urllib.request.Request(spec['url'],headers=headers)
        self.progress('download',self.download_done+offset,self.manifest['sizes']['downloadBytes'],'下載 '+spec['name'],True)
        with self.opener(req,timeout=10) as response:
            if not approved_host(urllib.parse.urlparse(response.geturl()).hostname):raise InstallError('download_source','下載來源不符。')
            if offset:
                content=response.headers.get('Content-Range','')
                if response.status!=206 or not content.startswith(f'bytes {offset}-') or not content.endswith('/'+str(spec['size'])):raise InstallError('download_resume','伺服器暫不接受續傳；已下載部分保留，可稍後重試。')
            with partial.open('ab') as dst:
                while block:=response.read(1024*1024):
                    self.cancel.check();offset+=len(block)
                    if offset>spec['size']:raise InstallError('integrity','下載超過元件固定大小。')
                    dst.write(block);self.progress('download',self.download_done+offset,self.manifest['sizes']['downloadBytes'],'下載 '+spec['name'])
        if not file_ok(partial,spec,self.cancel):raise InstallError('integrity','下載元件SHA不符；尚未執行任何下載內容。')
        self.cancel.check();os.replace(partial,final);self.download_done+=spec['size']
        self.progress('download',self.download_done,self.manifest['sizes']['downloadBytes'],'已驗證 '+spec['name'],True)
        return final

    def bundled(self):
        for item in self.manifest['bundledFiles']:
            self.cancel.check();source=normal(self.bundle/safe_relative(item['bundlePath']));target=self.target_path(item['targetPath'])
            if not file_ok(source,item,self.cancel):raise InstallError('integrity','隨附資源SHA不符：'+item['bundlePath'])
            if item['phase']=='bootstrap':
                if not file_ok(target,item,self.cancel):raise InstallError('bootstrap','請程式先完成固定CRT元件設定後重試。')
            elif item['phase']=='install':
                with source.open('rb') as f:self.install_stream(item['targetPath'],f)
            else:raise InstallError('manifest','不支援的隨附資源階段。')

    def wheel(self,spec,path):
        with zipfile.ZipFile(path) as archive:
            total=0;seen=set();planned=[]
            for entry in archive.infolist():
                self.cancel.check();name=safe_relative(entry.filename.rstrip('/'))
                if entry.is_dir():continue
                if stat.S_ISLNK(entry.external_attr>>16):raise InstallError('unsafe_archive','wheel不可含符號連結。')
                if name.lower() in seen:raise InstallError('unsafe_archive','wheel含重複檔案。')
                seen.add(name.lower());total+=entry.file_size
                if total>spec['expandedBytes']:raise InstallError('unsafe_archive','wheel展開大小超過固定上限。')
                target='python/Lib/site-packages/'+name
                if target in self.expected:
                    if self.expected[target]['size']!=entry.file_size:raise InstallError('integrity','wheel檔案大小與固定payload不符。')
                    planned.append((entry,target))
                elif not name.startswith(('torch/include/','torch/share/')) and not any('license' in part.lower() or part.lower().startswith('copying') for part in PurePosixPath(name).parts):
                    raise InstallError('manifest','wheel含未宣告的執行檔案：'+name)
            if total!=spec['expandedBytes']:raise InstallError('integrity','wheel展開總量不符。')
            for entry,target in planned:
                with archive.open(entry) as f:self.install_stream(target,f)

    def check_pending(self):
        allowed=set(self.expected)|{'RUNTIME.json',READY_NAME}
        for directory,folders,files in os.walk(self.target,followlinks=False):
            for name in folders+files:normal(Path(directory)/name)
            for name in files:
                rel=(Path(directory)/name).relative_to(self.target).as_posix()
                if rel.endswith('.installing') and rel[:-11] in allowed:continue
                if rel not in allowed:raise InstallError('unexpected_file','暫存元件含未知檔案，已保留並停止。')

    def check_disk(self):
        if self.target.drive.lower()!=self.cache.drive.lower():raise InstallError('unsafe_path','下載與安裝元件必須位於同一磁碟。')
        current=0
        for name,item in self.expected.items():
            path=normal(self.target/name)
            for candidate in (path,normal(path.with_name(path.name+'.installing'))):
                if candidate.is_file():current+=min(candidate.stat().st_size,item['size'])
        for item in [self.manifest['python'],*self.manifest['wheels'],*self.manifest['models']]:
            path=normal(self.cache/item['name'])
            for candidate in (path,normal(path.with_name(path.name+'.partial'))):
                if candidate.is_file():current+=min(candidate.stat().st_size,item['size'])
        needed=max(0,self.manifest['sizes']['peakDiskBytes']-current)
        free=shutil.disk_usage(self.target).free
        if free<needed:raise InstallError('insufficient_space',f'元件安裝空間不足；目前仍需約{(needed+999999)//1000000} MB，磁碟可用約{free//1000000} MB。')
        self.progress('disk-check',0,needed,'已核對下載、安裝與暫存空間需求',True)

    def verify(self):
        self.check_pending()
        done=0;total=self.manifest['sizes']['expandedBytes']
        for name,item in self.expected.items():
            self.cancel.check()
            if not file_ok(self.target_path(name),item,self.cancel):raise InstallError('integrity','安裝元件不完整：'+name)
            done+=item['size'];self.progress('verify',done,total,'驗證安裝檔案')
        self.progress('verify',done,total,'全部安裝檔案已驗證',True)

    def quick_probe(self):
        expected=self.manifest['expectedEnvironment']
        if sys.platform!='win32' or tuple(sys.version_info[:3])!=tuple(map(int,expected['python'].split('.'))):raise InstallError('startup','CPython平台或版本不符。')
        if Path(sys.executable).resolve()!=(self.target/'python/python.exe').resolve():raise InstallError('startup','安裝器未使用這次bootstrap的Python。')
        sys.path.insert(0,str(self.target/'python/Lib/site-packages'));importlib.invalidate_caches()
        import torch,numpy,cv2,yaml,rich
        versions={p['package']:importlib.metadata.version(p['package']) for p in self.manifest['wheels']}
        if any(versions[p['package']]!=p['version'] for p in self.manifest['wheels']):raise InstallError('startup','CPU依賴版本不符。')
        if torch.version.cuda is not None or torch.cuda.is_available():raise InstallError('startup','此元件必須使用純CPU PyTorch。')
        if any(any(term in name.lower() for term in FORBIDDEN) for name in versions):raise InstallError('startup','元件含不允許的額外依賴。')
        return {'cpuModulesImported':True,'torchCudaBuild':None,'cudaAvailable':False,'python':'.'.join(map(str,sys.version_info[:3])),'torch':torch.__version__,'numpy':numpy.__version__,'opencv':cv2.__version__,'versions':versions,'cpuNeuralFrame':'NOT_RUN'}

    def run(self):
        m=self.manifest;self.cancel.check();self.check_pending();self.check_disk();self.bundled()
        for spec in m['wheels']:
            artifact=self.download(spec);self.wheel(spec,artifact)
            self.progress('install',self.installed_done,m['sizes']['expandedBytes'],'已安裝 '+spec['package'],True)
        for spec in m['models']:
            artifact=self.download(spec)
            with artifact.open('rb') as f:self.install_stream(spec['targetPath'],f)
        self.verify();self.progress('startup',0,1,'檢查CPU元件是否可啟動；尚未製作人物動態',True)
        self.cancel.check();verification=self.probe();self.cancel.check()
        if verification.get('cpuModulesImported') is not True or verification.get('torchCudaBuild','unverified') is not None:raise InstallError('startup','CPU元件檢查未完成。')
        full={'schemaVersion':1,'schemaKind':'belka-runtime-install-v1','runtimeId':self.runtime_id,'manifestSha256':self.manifest_sha,'status':'ready','verification':verification,'files':list(self.expected.values()),'neuralInferenceAcceptance':'NOT_RUN; first actual preparation is verified separately'}
        raw=encoded(full)
        if len(raw)>m['sizes']['receiptReserveBytes']-65536:raise InstallError('manifest','安裝收據超過預留大小。')
        self.write_receipt('RUNTIME.json',raw)
        ready={'schemaVersion':1,'runtimeId':self.runtime_id,'manifestSha256':self.manifest_sha,'status':'ready','verification':verification,'requiredFiles':m['requiredFiles'],'runtimeReceiptSha256':hashlib.sha256(raw).hexdigest(),'runtimeReceiptBytes':len(raw)}
        if len(encoded(ready))>65536:raise InstallError('manifest','就緒收據超過上限。')
        self.write_receipt(READY_NAME,encoded(ready));self.progress('startup',1,1,'CPU元件已就緒；人物動態尚待首次製作',True)
        self.cancel.check();self.emit({'event':'complete','runtimeId':self.runtime_id,'receipt':READY_NAME})
        return ready

    def write_receipt(self,name,data):
        self.cancel.check();path=normal(self.target/name);partial=normal(path.with_name(path.name+'.installing'))
        with partial.open('wb') as f:f.write(data)
        self.cancel.check();os.replace(partial,path)

def main():
    cancel=Cancellation()
    try:
        raw=bytearray()
        while len(raw)<=MAX_LINE:
            byte=os.read(sys.stdin.fileno(),1)
            if not byte:break
            raw.extend(byte)
            if byte==bytes([10]):break
        if not raw or len(raw)>MAX_LINE:raise InstallError('protocol','安裝要求缺失或超過上限。')
        request=json.loads(raw)
        # Blocking stdin reads can hold a Win CRT fd lock during NumPy native initialization.
        # Node owns cancellation of this process; never start a background stdin reader here.
        Installer(request,cancel=cancel).run()
    except Exception as error:
        event={'event':'failed','code':error.code if isinstance(error,InstallError) else 'installation_failed','message':str(error).replace(chr(0),' ')[:800]}
        Installer.stdout(event);sys.exit(2 if event['code']=='cancelled' else 1)
if __name__=='__main__':main()
