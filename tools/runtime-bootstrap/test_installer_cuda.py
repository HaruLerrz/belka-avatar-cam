"""Small mocked CUDA orchestration fixtures, not actual CUDA/inference evidence."""
from __future__ import annotations
import sys
sys.dont_write_bytecode=True
import hashlib,importlib.util,json,os,shutil,tempfile,unittest,zipfile
from pathlib import Path
HERE=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('_cuda_installer_test',HERE/'installer-cuda.py');cuda=importlib.util.module_from_spec(spec);spec.loader.exec_module(cuda)
def digest(value):return hashlib.sha256(value).hexdigest()
class CudaFixtures(unittest.TestCase):
 def fixture(self,*,probe=None,bad_shared=False):
  root=Path(tempfile.mkdtemp(prefix='belka-cuda-installer-test-'));bundle=root/'bundle';target=root/'pending';cache=root/'cache';reuse=root/'source';bundle.mkdir();target.mkdir();cache.mkdir();reuse.mkdir()
  def clean():
   resolved=root.resolve();temporary=Path(tempfile.gettempdir()).resolve()
   if resolved.parent!=temporary or not resolved.name.startswith('belka-cuda-installer-test-'):raise ValueError('Fixture cleanup root differs')
   shutil.rmtree(resolved)
  self.addCleanup(clean)
  for name in ('installer.py','installer-cuda.py'):(bundle/name).write_bytes((HERE/name).read_bytes())
  payload={'python/python.exe':b'never executed mock Python','python/Lib/site-packages/torch/lib/torch_cpu.dll':b'fake cpu lib','python/Lib/site-packages/torch/lib/torch_cuda.dll':b'fake cuda lib','models/model.pth':b'shared mock model'}
  for name,data in payload.items():
   source=reuse/name;source.parent.mkdir(parents=True,exist_ok=True);source.write_bytes(b'wrong reused model' if bad_shared and name=='models/model.pth' else data)
  (reuse/'private-unrelated.txt').write_bytes(b'not enumerated or copied')
  python=target/'python/python.exe';python.parent.mkdir();python.write_bytes(payload['python/python.exe'])
  wheel=cache/'torch-fixture.whl'
  names=[name for name in payload if name.startswith('python/Lib/')]
  with zipfile.ZipFile(wheel,'w',compression=zipfile.ZIP_DEFLATED) as archive:
   for name in names:archive.writestr(name[len('python/Lib/site-packages/'):],payload[name])
  model=cache/'model-fixture.pth';model.write_bytes(payload['models/model.pth'])
  artifacts={'python':{'name':'mock-python.tar.gz','size':len(payload['python/python.exe']),'sha256':digest(payload['python/python.exe']),'url':'https://download.pytorch.org/mock-python.tar.gz'},'wheel':{'name':wheel.name,'package':'torch','version':'2.0.1+cu118','size':wheel.stat().st_size,'sha256':cuda.base.sha(wheel),'url':'https://download.pytorch.org/torch-fixture.whl','expandedBytes':sum(len(payload[name]) for name in names),'files':names},'model':{'name':model.name,'size':model.stat().st_size,'sha256':cuda.base.sha(model),'url':'https://huggingface.co/model-fixture.pth','targetPath':'models/model.pth'}}
  expected=[{'path':name,'size':len(data),'sha256':digest(data)} for name,data in payload.items()]
  expanded=sum(row['size'] for row in expected);downloads=sum(artifacts[key]['size'] for key in artifacts)
  manifest={'schemaVersion':1,'runtimeId':'mock-cuda-win32-x64','target':'win32-x64','modeExpected':{'device':'cuda','torchCudaBuild':'11.8'},'python':artifacts['python'],'wheels':[artifacts['wheel']],'models':[artifacts['model']],'bundledFiles':[],'expectedFiles':expected,'requiredFiles':[{'path':name,'size':len(data)} for name,data in payload.items()],
   'installer':{'bundlePath':'installer-cuda.py','size':(bundle/'installer-cuda.py').stat().st_size,'sha256':cuda.base.sha(bundle/'installer-cuda.py')},'baseInstaller':{'bundlePath':'installer.py','size':(bundle/'installer.py').stat().st_size,'sha256':cuda.base.sha(bundle/'installer.py')},
   'sizes':{'downloadBytes':downloads,'expandedBytes':expanded,'peakDiskBytes':downloads+expanded+4*1024**2,'receiptReserveBytes':4*1024**2,'bootstrapInstalledBytes':len(payload['python/python.exe'])}}
  raw=json.dumps(manifest).encode();(bundle/cuda.MANIFEST_NAME).write_bytes(raw)
  request={'protocolVersion':2,'action':'install','runtimeId':manifest['runtimeId'],'manifestSha256':digest(raw),'installRoot':str(target),'cacheRoot':str(cache),'bundledRoot':str(bundle),'reuseRoots':[str(reuse)]}
  events=[]
  def no_network(*args,**kwargs):raise AssertionError('Mock fixture must never use network')
  device=probe or (lambda:{'cpuModulesImported':True,'actualDevice':'cuda','torchCudaBuild':'11.8','cudaAvailable':True,'cudaTensorProbe':'PASS','mockOnly':True})
  installer=cuda.CudaInstaller(request,emit=events.append,opener=no_network,probe=device)
  return root,target,reuse,cache,manifest,request,installer,events
 def test_cuda_mock_ready_and_exact_shared_hardlinks(self):
  root,target,reuse,cache,m,r,installer,events=self.fixture();before={name:cuda.base.sha(reuse/name) for name in installer.expected};ready=installer.run()
  self.assertEqual(ready['verification']['actualDevice'],'cuda');self.assertEqual(ready['verification']['cudaTensorProbe'],'PASS');self.assertTrue(ready['verification']['mockOnly']);self.assertEqual(ready['verification']['reusedFileCount'],3)
  self.assertEqual((target/'models/model.pth').stat().st_ino,(reuse/'models/model.pth').stat().st_ino);self.assertFalse((target/'private-unrelated.txt').exists());self.assertEqual(before,{name:cuda.base.sha(reuse/name) for name in installer.expected});self.assertTrue((target/'RUNTIME.json').exists())
 def test_cpu_probe_cannot_claim_cuda_ready(self):
  *_,installer,events=self.fixture(probe=lambda:{'cpuModulesImported':True,'actualDevice':'cpu','torchCudaBuild':None,'cudaAvailable':False,'cudaTensorProbe':'PASS'})
  with self.assertRaises(cuda.base.InstallError) as caught:installer.run()
  self.assertEqual(caught.exception.code,'startup');self.assertFalse((installer.target/'COMPONENT-READY.json').exists())
 def test_unknown_pending_file_is_preserved(self):
  *_,installer,events=self.fixture();note=installer.target/'personal.txt';note.write_text('keep private')
  with self.assertRaises(cuda.base.InstallError) as caught:installer.run()
  self.assertEqual(caught.exception.code,'unexpected_file');self.assertEqual(note.read_text(),'keep private')
 def test_wrong_reused_bytes_are_not_linked_or_changed(self):
  root,target,reuse,cache,m,r,installer,events=self.fixture(bad_shared=True);before=(reuse/'models/model.pth').read_bytes();installer.run()
  self.assertEqual((reuse/'models/model.pth').read_bytes(),before);self.assertEqual((target/'models/model.pth').read_bytes(),b'shared mock model');self.assertNotEqual((target/'models/model.pth').stat().st_ino,(reuse/'models/model.pth').stat().st_ino)
 def test_changed_byte_pinned_base_is_refused(self):
  root,target,reuse,cache,m,r,installer,events=self.fixture();(root/'bundle/installer.py').write_text('changed base')
  with self.assertRaises(cuda.base.InstallError) as caught:cuda.CudaInstaller(r,probe=lambda:{})
  self.assertEqual(caught.exception.code,'manifest')
 def test_cpu_protocol_or_extra_paths_are_refused(self):
  root,target,reuse,cache,m,r,installer,events=self.fixture()
  for change in ({'protocolVersion':1},{'unknown':'value'},{'reuseRoots':[str(target)]}):
   with self.assertRaises(cuda.base.InstallError):cuda.CudaInstaller({**r,**change},probe=lambda:{})
 def test_cancel_keeps_reused_source_and_no_ready_receipt(self):
  root,target,reuse,cache,m,r,installer,events=self.fixture()
  def emit(event):
   events.append(event)
   if event.get('stage')=='reuse':installer.cancel.event.set()
  installer.emit=emit
  with self.assertRaises(cuda.base.InstallError) as caught:installer.run()
  self.assertEqual(caught.exception.code,'cancelled');self.assertTrue((reuse/'models/model.pth').exists());self.assertFalse((target/'COMPONENT-READY.json').exists());self.assertTrue((cache/'torch-fixture.whl').exists())
 def test_exact_prior_download_cache_is_reused_without_network(self):
  root,target,reuse,cache,m,r,installer,events=self.fixture();shared=root/'prior-download-cache';shared.mkdir();wheel=cache/'torch-fixture.whl';old=shared/wheel.name;wheel.rename(old);installer.reuse_roots.append(shared)
  installer.run();self.assertEqual(wheel.stat().st_ino,old.stat().st_ino);self.assertEqual(cuda.base.sha(wheel),m['wheels'][0]['sha256']);self.assertTrue(any(event.get('stage')=='reuse-download' for event in events))
if __name__=='__main__':unittest.main(verbosity=2)
