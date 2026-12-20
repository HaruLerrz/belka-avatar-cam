"""Small synthetic installer fixtures: no actual model/runtime downloads or neural inference."""
import sys
sys.dont_write_bytecode=True
import ast,copy,hashlib,importlib.util,io,json,shutil,stat,subprocess,tempfile,unittest,zipfile
from pathlib import Path
from unittest.mock import patch
spec=importlib.util.spec_from_file_location('runtime_installer',Path(__file__).with_name('installer.py'))
module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
sha=lambda data:hashlib.sha256(data).hexdigest()
class Response(io.BytesIO):
 def __init__(self,data,url,offset=0,cancel=None):
  super().__init__(data[offset:]);self.url=url;self.status=206 if offset else 200;self.headers={'Content-Range':f'bytes {offset}-{len(data)-1}/{len(data)}'};self.cancel=cancel
 def geturl(self):return self.url
 def read(self,size=-1):
  data=super().read(size)
  if self.cancel and data:self.cancel.event.set()
  return data
class Fixture:
 def __init__(self,*,bad_path=False):
  self.root=Path(tempfile.mkdtemp(prefix='BelkaInstallerFixture-'));self.bundle=self.root/'bundle';self.target=self.root/'pending';self.cache=self.root/'downloads';self.bundle.mkdir();self.target.mkdir()
  self.events=[];self.calls=[];self.ranges=[];self.cancel=module.Cancellation();self.fail_data=False;self.cancel_model=False
  source=Path(__file__).with_name('installer.py').read_bytes();(self.bundle/'installer.py').write_bytes(source)
  self.files={'python/python.exe':b'bootstrap fixture only','python/crt.dll':b'crt fixture','source/core.py':b'CORE=1','tools/bank.py':b'WORKER=1','python/Lib/site-packages/toy/__init__.py':b'TOY=1','models/model.pth':b'not a real model; synthetic bytes'}
  for name in ('python/python.exe','python/crt.dll'):
   p=self.target/name;p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(self.files[name])
  bundled=[]
  for name in ('python/crt.dll','source/core.py','tools/bank.py'):
   p=self.bundle/'assets'/name;p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(self.files[name]);bundled.append({'bundlePath':'assets/'+name,'targetPath':name,'size':len(self.files[name]),'sha256':sha(self.files[name]),'phase':'bootstrap' if name=='python/crt.dll' else 'install'})
  body=io.BytesIO()
  with zipfile.ZipFile(body,'w',compression=zipfile.ZIP_DEFLATED) as z:z.writestr('../outside.txt' if bad_path else 'toy/__init__.py',self.files['python/Lib/site-packages/toy/__init__.py'])
  wheel=body.getvalue();model=self.files['models/model.pth']
  w={'package':'toy','version':'1','name':'toy-1-py3-none-any.whl','url':'https://files.pythonhosted.org/packages/fixture/toy.whl','size':len(wheel),'sha256':sha(wheel),'expandedBytes':5,'installedBytes':5}
  mo={'name':'model.pth','targetPath':'models/model.pth','url':'https://huggingface.co/fixture/model.pth','size':len(model),'sha256':sha(model)}
  self.network={w['url']:wheel,mo['url']:model};expected=[{'path':name,'size':len(data),'sha256':sha(data)} for name,data in self.files.items()]
  expanded=sum(i['size'] for i in expected);download=10+len(wheel)+len(model)
  self.manifest={'schemaVersion':1,'runtimeId':'fixture-cpu-v1','target':'win32-x64','python':{'name':'fixture-python.tar.gz','size':10},'wheels':[w],'models':[mo],'bundledFiles':bundled,'expectedFiles':expected,'installer':{'bundlePath':'installer.py','size':len(source),'sha256':sha(source)},'requiredFiles':[{'path':p,'size':len(d)} for p,d in self.files.items()],'sizes':{'downloadBytes':download,'expandedBytes':expanded,'receiptReserveBytes':131072,'peakDiskBytes':download+expanded+131072,'bootstrapInstalledBytes':len(self.files['python/python.exe'])+len(self.files['python/crt.dll'])},'expectedEnvironment':{'python':'3.11.18'}}
  self.save_manifest()
 def save_manifest(self):
  data=(json.dumps(self.manifest)+chr(10)).encode();(self.bundle/module.MANIFEST_NAME).write_bytes(data)
  self.request={'protocolVersion':1,'action':'install','runtimeId':'fixture-cpu-v1','manifestSha256':sha(data),'installRoot':str(self.target),'cacheRoot':str(self.cache),'bundledRoot':str(self.bundle)}
 def open(self,req,timeout=0):
  self.calls.append(req.full_url);self.ranges.append((req.full_url,req.headers.get('Range')));data=self.network[req.full_url]
  if self.fail_data:data=bytes(len(data))
  offset=int(req.headers.get('Range','bytes=0-').split('=')[1].split('-')[0])
  return Response(data,req.full_url,offset,self.cancel if self.cancel_model and req.full_url.endswith('model.pth') else None)
 def installer(self,probe=None):
  return module.Installer(self.request,emit=self.events.append,cancel=self.cancel,opener=self.open,probe=probe or (lambda:{'cpuModulesImported':True,'torchCudaBuild':None,'cudaAvailable':False,'cpuNeuralFrame':'NOT_RUN'}))
 def assert_payload(self,test):
  for name,data in self.files.items():test.assertEqual((self.target/name).read_bytes(),data)

class RepositoryInstallerBindings(unittest.TestCase):
 """Actual checkout bytes, separate from the self-consistent synthetic fixtures below."""
 def test_cpu_cuda_entrypoints_match_exact_catalog_pins(self):
  here=Path(__file__).resolve().parent
  cpu=json.loads((here/'runtime-manifest-win32-x64.json').read_bytes())
  cuda=json.loads((here/'runtime-manifest-win32-x64-cuda.json').read_bytes())
  for name,row in [('installer.py',cpu['installer']),('installer-cuda.py',cuda['installer'])]:
   with self.subTest(entrypoint=name):
    raw=(here/name).read_bytes()
    self.assertEqual(row['input'],'tools/runtime-bootstrap/'+name)
    self.assertEqual(row['bundlePath'],name)
    self.assertEqual(len(raw),row['size'],'Checkout newline conversion changed a byte-pinned entrypoint')
    self.assertEqual(sha(raw),row['sha256'])
  self.assertEqual(cuda['baseInstaller'],cpu['installer'])
  tree=ast.parse((here/'installer-cuda.py').read_text(encoding='utf-8'))
  pins=[node.value.value for node in tree.body if isinstance(node,ast.Assign) and any(isinstance(target,ast.Name) and target.id=='CPU_BASE_SHA256' for target in node.targets) and isinstance(node.value,ast.Constant)]
  self.assertEqual(pins,[sha((here/'installer.py').read_bytes())])
 def test_shared_cpu_manifest_provenance_matches_actual_bytes(self):
  here=Path(__file__).resolve().parent
  raw=(here/'runtime-manifest-win32-x64.json').read_bytes();cpu=json.loads(raw)
  cuda=json.loads((here/'runtime-manifest-win32-x64-cuda.json').read_bytes())
  self.assertEqual(cuda['gpuProvenance']['sharedCpuManifestSha256'],sha(raw),'Shared manifest provenance must bind shipped raw bytes, including newlines')
  for key in ('python','models','sourceRevision'):
   with self.subTest(shared=key):self.assertEqual(cuda[key],cpu[key])
  assets={row['bundlePath']:row for row in cpu['bundledFiles']}
  for row in cuda['bundledFiles']:
   with self.subTest(shared_asset=row['bundlePath']):self.assertEqual(row,assets[row['bundlePath']])
 def test_git_pins_windows_cpu_bound_inputs_to_crlf(self):
  root=Path(__file__).resolve().parents[2]
  if not (root/'.git').exists() or not shutil.which('git'):self.skipTest('Git checkout required to verify applied eol attributes')
  for relative in ('tools/runtime-bootstrap/installer.py','tools/runtime-bootstrap/runtime-manifest-win32-x64.json'):
   with self.subTest(input=relative):
    result=subprocess.run(['git','-C',str(root),'check-attr','-z','text','eol','--',relative],check=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=5)
    fields=result.stdout.decode('utf-8').rstrip('\0').split('\0')
    self.assertEqual(len(fields),6)
    attributes={fields[index+1]:fields[index+2] for index in range(0,len(fields),3)}
    if attributes=={'text':'set','eol':'crlf'}:continue
    self.assertEqual(attributes,{'text':'unset','eol':'unspecified'})
    policy=json.loads((root/'SOURCE-POLICY.json').read_bytes())
    self.assertEqual((policy['schemaVersion'],policy['kind']),(1,'CLEAN_SOURCE_FILE_POLICY'))
    rows=[row for row in policy['files'] if row['path']==relative];self.assertEqual(len(rows),1)
    raw=(root/relative).read_bytes();self.assertEqual((len(raw),sha(raw)),(rows[0]['bytes'],rows[0]['sha256']))
    self.assertGreater(raw.count(b'\r\n'),0);self.assertEqual(raw.count(b'\r\n'),raw.count(b'\n'))

class InstallerTests(unittest.TestCase):
 def test_success_separate_ready_receipt_no_neural_claim_and_no_final_rename(self):
  f=Fixture();ready=f.installer().run();f.assert_payload(self)
  self.assertEqual(ready['verification']['cpuNeuralFrame'],'NOT_RUN');self.assertTrue(ready['verification']['cpuModulesImported']);self.assertEqual(f.events[-1]['receipt'],'COMPONENT-READY.json')
  full=json.loads((f.target/'RUNTIME.json').read_text(encoding='utf8'));self.assertEqual(full['schemaKind'],'belka-runtime-install-v1');self.assertNotIn('proof',full)
  self.assertTrue(f.target.exists());self.assertTrue(all(len(module.encoded(e))<=16384 for e in f.events));self.assertLess(sum(len(module.encoded(e)) for e in f.events),4*1024**2)
 def test_retry_reuses_one_pending_and_verified_cache_without_network(self):
  f=Fixture();f.installer().run();calls=len(f.calls);f.installer().run();f.assert_payload(self);self.assertEqual(len(f.calls),calls);self.assertEqual(len(list(f.root.glob('pending*'))),1)
 def test_cancel_preserves_partial_and_retry_resumes(self):
  f=Fixture();f.cancel_model=True
  with self.assertRaises(module.InstallError) as e:f.installer().run()
  self.assertEqual(e.exception.code,'cancelled');self.assertFalse((f.target/module.READY_NAME).exists());self.assertTrue((f.cache/'model.pth.partial').exists())
  f.cancel=module.Cancellation();f.cancel_model=False;f.installer().run();f.assert_payload(self)
 def test_nonzero_range_resume_completes_exact_verified_model(self):
  f=Fixture();f.cache.mkdir();model=f.files['models/model.pth'];(f.cache/'model.pth.partial').write_bytes(model[:8]);f.installer().run()
  self.assertIn((f.manifest['models'][0]['url'],'bytes=8-'),f.ranges);self.assertEqual((f.cache/'model.pth').read_bytes(),model);self.assertFalse((f.cache/'model.pth.partial').exists());f.assert_payload(self)
 def test_refused_range_keeps_partial_and_does_not_mark_ready(self):
  f=Fixture();f.cache.mkdir();model=f.files['models/model.pth'];partial=f.cache/'model.pth.partial';partial.write_bytes(model[:8]);instance=f.installer();original=instance.opener
  instance.opener=lambda req,timeout=0:Response(model,req.full_url) if req.full_url.endswith('model.pth') else original(req,timeout)
  with self.assertRaises(module.InstallError) as e:instance.run()
  self.assertEqual(e.exception.code,'download_resume');self.assertEqual(partial.read_bytes(),model[:8]);self.assertFalse((f.target/module.READY_NAME).exists())
 def test_bad_download_never_executes_or_marks_ready(self):
  f=Fixture();f.fail_data=True
  with self.assertRaises(module.InstallError) as e:f.installer().run()
  self.assertEqual(e.exception.code,'integrity');self.assertFalse((f.target/module.READY_NAME).exists());self.assertFalse((f.target/'python/Lib/site-packages/toy/__init__.py').exists())
 def test_zip_slip_is_refused_and_does_not_write_outside_pending(self):
  f=Fixture(bad_path=True)
  with self.assertRaises(module.InstallError) as e:f.installer().run()
  self.assertEqual(e.exception.code,'unsafe_path');self.assertFalse((f.root/'outside.txt').exists());self.assertFalse((f.target/module.READY_NAME).exists())
 def test_dangling_partial_symlink_metadata_is_refused_before_writing(self):
  f=Fixture();dangling=f.target/'source/core.py.installing';real_lstat=Path.lstat
  def metadata(path,*args,**kwargs):
   if path==dangling:return type('Dangling',(),{'st_mode':stat.S_IFLNK,'st_file_attributes':0})()
   return real_lstat(path,*args,**kwargs)
  self.assertFalse(dangling.exists())
  with patch.object(Path,'lstat',metadata):
   with self.assertRaises(module.InstallError) as e:f.installer().run()
  self.assertEqual(e.exception.code,'unsafe_path');self.assertFalse((f.target/'source/core.py').exists());self.assertFalse((f.target/module.READY_NAME).exists())
 def test_unknown_pending_file_is_preserved_and_refused_before_download(self):
  f=Fixture();note=f.target/'my-photo.txt';note.write_bytes(b'KEEP')
  with self.assertRaises(module.InstallError) as e:f.installer().run()
  self.assertEqual(e.exception.code,'unexpected_file');self.assertEqual(note.read_bytes(),b'KEEP');self.assertEqual(f.calls,[])
 def test_manifest_sha_mismatch_is_refused_before_cache_creation(self):
  f=Fixture();f.request['manifestSha256']='0'*64
  with self.assertRaises(module.InstallError) as e:f.installer()
  self.assertEqual(e.exception.code,'manifest');self.assertFalse(f.cache.exists())
 def test_failed_cpu_startup_never_gets_ready(self):
  f=Fixture()
  with self.assertRaises(module.InstallError) as e:f.installer(lambda:{'cpuModulesImported':False,'torchCudaBuild':None}).run()
  self.assertEqual(e.exception.code,'startup');self.assertFalse((f.target/module.READY_NAME).exists())
 def test_main_consumes_one_request_then_delegates_without_a_stdin_thread(self):
  request={'protocolVersion':1,'action':'install'};data=iter((json.dumps(request)+chr(10)).encode());reads=[]
  def read(fd,count):
   reads.append((fd,count))
   try:return bytes([next(data)])
   except StopIteration:return b''
  with patch.object(module.os,'read',read),patch.object(module.threading,'Thread') as thread,patch.object(module,'Installer') as installer:
   module.main();thread.assert_not_called();installer.assert_called_once();self.assertEqual(installer.call_args.args[0],request);installer.return_value.run.assert_called_once()
  self.assertEqual(len(reads),len((json.dumps(request)+chr(10)).encode()))
 def test_progress_total_is_capped_with_room_for_completion(self):
  buffer=io.BytesIO();output=type('Output',(),{'buffer':buffer})()
  event={'event':'progress','stage':'verify','message':'x'*1000,'completedBytes':1,'totalBytes':2}
  with patch.object(module,'_stdout_bytes',0),patch.object(module.sys,'stdout',output):
   for _ in range(6000):module.Installer.stdout(event)
   module.Installer.stdout({'event':'complete','runtimeId':'fixture','receipt':module.READY_NAME})
  self.assertLessEqual(len(buffer.getvalue()),4*1024**2);self.assertEqual(json.loads(buffer.getvalue().splitlines()[-1])['event'],'complete')
 def test_disk_shortage_is_reported_before_download(self):
  f=Fixture()
  with patch.object(module.shutil,'disk_usage',return_value=type('Disk',(),{'free':0})()):
   with self.assertRaises(module.InstallError) as e:f.installer().run()
  self.assertEqual(e.exception.code,'insufficient_space');self.assertEqual(f.calls,[])
 def test_declared_corrupt_pending_file_is_repaired_without_touching_unrelated_paths(self):
  f=Fixture();target=f.target/'source/core.py';target.parent.mkdir(parents=True);target.write_bytes(b'corrupt')
  outside=f.root/'keep-user-photo.png';outside.write_bytes(b'KEEP');f.installer().run();f.assert_payload(self);self.assertEqual(outside.read_bytes(),b'KEEP')

if __name__=='__main__':unittest.main(verbosity=2)
