"""Tiny Mac installer fixtures only. No Mac binary, Torch import, network or camera."""
from __future__ import annotations
import hashlib,importlib.util,io,json,os,stat,struct,sys,tempfile,unittest,zipfile
from pathlib import Path
HERE=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('belka_mac_installer',HERE/'installer-macos.py');module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
from mac_archive import inspect_zip,macho_info
sha=lambda b:hashlib.sha256(b).hexdigest()
def encoded(x):return json.dumps(x,separators=(',',':')).encode('utf8')
def wheel(files):
 b=io.BytesIO()
 with zipfile.ZipFile(b,'w',zipfile.ZIP_DEFLATED) as z:
  for name,data in files.items():z.writestr(name,data)
 return b.getvalue()
class Fixture:
 def __init__(self):
  self.tmp=tempfile.TemporaryDirectory(prefix='belka-mac-installer-');self.root=Path(self.tmp.name);self.bundle=self.root/'bundle';self.pending=self.root/'pending';self.cache=self.root/'cache'
  for p in (self.bundle,self.pending,self.cache):p.mkdir()
  (self.bundle/'installer-macos.py').write_bytes(b'not executed fixture');(self.bundle/'mac_archive.py').write_bytes(b'not executed dependency')
  python=b'not executed Mach-O fixture';p=self.pending/'python/bin/python3.11';p.parent.mkdir(parents=True);p.write_bytes(python)
  self.wheels=[]
  for package,version in [('numpy','1.26.4'),('pyvirtualcam','0.15.0')]:
   data=wheel({package+'/__init__.py':b'# fixture only',package+'-'+version+'.dist-info/LICENSE':b'fixture license'});name=package+'.whl';(self.cache/name).write_bytes(data);self.wheels.append({'package':package,'version':version,'name':name,'size':len(data),'sha256':sha(data),'url':'https://files.pythonhosted.org/fixture/'+name})
  self.models=[]
  for name in sorted(module.HUMAN):
   data=('fixture:'+name).encode();artifact=Path(name).name;(self.cache/artifact).write_bytes(data);self.models.append({'name':artifact,'targetPath':'models/'+name,'size':len(data),'sha256':sha(data),'url':'https://huggingface.co/fixture/'+artifact})
  data=b'# fixture worker';(self.bundle/'bank.py').write_bytes(data);bundle={'bundlePath':'bank.py','targetPath':'tools/bank.py','phase':'install','size':len(data),'sha256':sha(data)}
  self.manifest={'schemaVersion':1,'schemaKind':'belka-macos-component-manifest-v1','runtimeId':'fixture-darwin-x64','target':'darwin-x64','arch':'x64','pythonRelative':'python/bin/python3.11','sitePackagesRelative':'python/lib/python3.11/site-packages','python':{'name':'python.tar.gz','size':1,'sha256':sha(b'x'),'url':'https://github.com/astral-sh/fixture'},'wheels':self.wheels,'models':self.models,'bundledFiles':[bundle],'installer':{'bundlePath':'installer-macos.py','size':len(b'not executed fixture'),'sha256':sha(b'not executed fixture')},'installerDependencies':[{'bundlePath':'mac_archive.py','size':len(b'not executed dependency'),'sha256':sha(b'not executed dependency')}],'expectedEnvironment':{'python':'3.11.18','torch':'2.2.2','numpy':'1.26.4','pyvirtualcam':'0.15.0','device':'cpu'},'requiredPaths':['python/bin/python3.11','tools/bank.py','python/lib/python3.11/site-packages/numpy/__init__.py','python/lib/python3.11/site-packages/pyvirtualcam/__init__.py'],'sizes':{'downloadBytes':1+sum(i['size']for i in self.wheels+self.models),'expandedBytes':100000,'peakDiskBytes':100000},'limits':{'maximumRuntimeBytes':100000,'maximumRuntimeFiles':200,'maximumReceiptBytes':131072}}
  self.boot={'schemaVersion':1,'target':'darwin-x64','artifactSha256':sha(b'x'),'files':[{'path':'python/bin/python3.11','size':len(python),'sha256':sha(python),'mode':0o755}],'symlinks':[],'directories':[]};self.refresh();self.events=[];self.network=0
 def refresh(self):
  raw=encoded(self.manifest);(self.bundle/module.MANIFESTS['darwin-x64']).write_bytes(raw);self.boot['manifestSha256']=sha(raw);(self.pending/module.BOOT).write_bytes(encoded(self.boot));self.request={'protocolVersion':3,'action':'install','runtimeId':'fixture-darwin-x64','target':'darwin-x64','manifestSha256':sha(raw),'installRoot':str(self.pending),'cacheRoot':str(self.cache),'bundledRoot':str(self.bundle)}
 def opener(self,*a,**k):self.network+=1;raise AssertionError('Fixture forbids all network')
 def probe(self):return {'cpuModulesImported':True,'cpuTensorProbe':'PASS','actualDevice':'cpu','torchCudaBuild':None,'pyvirtualcamImported':True,'cameraDeviceOpened':False,'cpuNeuralFrame':'NOT_RUN','full196Frames':'NOT_RUN','speakingV3':'NOT_RUN'}
 def installer(self,**kwargs):return module.Installer(self.request,emit=self.events.append,opener=self.opener,probe=self.probe,**kwargs)
 def close(self):
  assert self.root.resolve().parent==Path(tempfile.gettempdir()).resolve() and self.root.name.startswith('belka-mac-installer-') and not self.root.is_symlink();self.tmp.cleanup()
class Tests(unittest.TestCase):
 def setUp(self):self.f=Fixture()
 def tearDown(self):self.f.close()
 def test_full_tiny_install_and_retry_reuse(self):
  result=self.f.installer().run();self.assertEqual(self.f.network,0);self.assertEqual(result['verification']['full196Frames'],'NOT_RUN');self.assertFalse(result['verification']['cameraDeviceOpened']);full=json.loads((self.f.pending/module.FULL).read_text());self.assertEqual(full['schemaKind'],'belka-macos-runtime-install-v1');self.assertTrue(any(i['path'].endswith('dist-info/LICENSE')for i in full['files']));self.f.installer().run();self.assertEqual(self.f.network,0);self.assertNotIn('torch',sys.modules)
 def test_unknown_user_file_retained_without_ready(self):
  p=self.f.pending/'user-note.txt';p.write_text('preserve')
  with self.assertRaisesRegex(module.InstallError,'未知'):self.f.installer().run()
  self.assertEqual(p.read_text(),'preserve');self.assertFalse((self.f.pending/module.READY).exists())
 def test_manifest_numpy2_and_unknown_protocol_are_refused(self):
  self.f.manifest['expectedEnvironment']['numpy']='2.2.6';self.f.refresh()
  with self.assertRaises(module.InstallError):self.f.installer()
  self.f.request['extra']='not accepted'
  with self.assertRaises(module.InstallError):self.f.installer()
 def test_corrupt_cached_model_does_not_execute_or_replace_user_cache(self):
  p=self.f.cache/self.f.models[0]['name'];p.write_bytes(b'corrupt')
  with self.assertRaisesRegex(module.InstallError,'內容不符'):self.f.installer().run()
  self.assertEqual(p.read_bytes(),b'corrupt');self.assertEqual(self.f.network,0)
 def test_cancel_never_publishes_ready_and_keeps_verified_cache(self):
  cancel=module.Cancellation();cancel.cancelled=True
  with self.assertRaisesRegex(module.InstallError,'取消'):self.f.installer(cancel=cancel).run()
  self.assertFalse((self.f.pending/module.READY).exists());self.assertTrue((self.f.cache/self.f.wheels[0]['name']).exists())
 def test_unsafe_zip_paths_and_symlink_escape_are_refused(self):
  for name in ['../../escape.py','/escape.py','pkg/../escape.py']:
   with zipfile.ZipFile(io.BytesIO(wheel({name:b'no'}))) as z:
    with self.assertRaises(ValueError):inspect_zip(z)
  # Windows ZipInfo normalizes its OS separator before returning a member. Inject the
  # original member name to exercise the Darwin backslash rejection without that rewrite.
  with zipfile.ZipFile(io.BytesIO(wheel({'pkg/escape.py':b'no'}))) as z:
   entry=z.infolist()[0];entry.filename='pkg\\escape.py';z.infolist=lambda:[entry]
   with self.assertRaises(ValueError):inspect_zip(z)
  b=io.BytesIO()
  with zipfile.ZipFile(b,'w') as z:
   i=zipfile.ZipInfo('pkg/link');i.external_attr=(stat.S_IFLNK|0o777)<<16;z.writestr(i,'../../escape')
  with zipfile.ZipFile(io.BytesIO(b.getvalue())) as z:
   with self.assertRaises(ValueError):inspect_zip(z)
 def test_incomplete_or_wrong_bootstrap_receipt_refused(self):
  p=self.f.pending/module.BOOT;boot=json.loads(p.read_text());boot['artifactSha256']='0'*64;p.write_bytes(encoded(boot))
  with self.assertRaises(module.InstallError):self.f.installer()
 def test_macho_architecture_and_minimum_os_parser_uses_real_load_commands(self):
  p=self.f.root/'tiny-macho';header=struct.pack('<IIIIIIII',0xfeedfacf,0x100000c,0,2,1,24,0,0);cmd=struct.pack('<IIIIII',0x32,24,1,13<<16,13<<16,0);p.write_bytes(header+cmd);self.assertEqual(macho_info(p),{'arm64':(13,0,0)})
  p.write_bytes(header+struct.pack('<IIIIII',0x32,24,1,14<<16,14<<16,0));self.assertEqual(macho_info(p),{'arm64':(14,0,0)})
  p.write_bytes(header+struct.pack('<IIIIII',0x32,24,7,13<<16,13<<16,0))
  with self.assertRaises(ValueError):macho_info(p)
if __name__=='__main__':unittest.main()
