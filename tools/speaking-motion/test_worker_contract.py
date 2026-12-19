"""Tiny trust-boundary checks. Never instantiate a model, camera or product app."""
import ast,hashlib,json,pathlib,shutil,subprocess,sys,tempfile,unittest

HERE=pathlib.Path(__file__).resolve().parent
REPO=HERE.parents[1]
class SpeakingWorkerContractTest(unittest.TestCase):
 def setUp(self):
  self.temporary=tempfile.TemporaryDirectory(prefix='belka-speaking-contract-')
  self.root=pathlib.Path(self.temporary.name).resolve()
  self.temp_parent=pathlib.Path(tempfile.gettempdir()).resolve()
  self.assertEqual(self.root.parent,self.temp_parent)
 def tearDown(self):
  # This is the exact newly created tempfile root, never a computed user data folder.
  self.assertEqual(self.root.resolve().parent,self.temp_parent)
  self.temporary.cleanup()
 def argv(self,**overrides):
  values={'core-root':REPO/'tools/offline-neutral-motion','source-root':self.root/'source','source-receipt':self.root/'source-receipt.json','models-root':self.root/'models','models-receipt':self.root/'models-receipt.json','input-root':self.root/'input','image':self.root/'input/source.png','landmarks':self.root/'input/landmarks.json','base-bank':self.root/'base','output-root':self.root,'output':self.root/'output','source-id':'requested-source','source-sha256':'1'*64,'device':'cpu'}
  values.update(overrides);args=[]
  for key,value in values.items():args.extend(['--'+key,str(value)])
  return args
 def invoke(self,script=None,**overrides):
  return subprocess.run([sys.executable,'-I','-B',str(script or HERE/'speaking_worker.py'),*self.argv(**overrides)],capture_output=True,text=True,encoding='utf8',timeout=20)
 def test_changed_app_bound_math_is_not_executed(self):
  script=self.root/'speaking_worker.py';shutil.copyfile(HERE/'speaking_worker.py',script)
  (self.root/'speaking_math.py').write_text("raise RuntimeError('UNTRUSTED_MATH_EXECUTED')",encoding='utf8')
  result=self.invoke(script)
  self.assertNotEqual(result.returncode,0);self.assertIn('Fixed speaking math SHA differs',result.stderr);self.assertNotIn('UNTRUSTED_MATH_EXECUTED',result.stderr)
 def test_changed_runtime_core_fails_before_model_import(self):
  core=self.root/'core';core.mkdir();(core/'bank.py').write_text('changed',encoding='utf8')
  result=self.invoke(**{'core-root':core})
  self.assertNotEqual(result.returncode,0);self.assertIn('Verified runtime core changed: bank.py',result.stdout);self.assertFalse((self.root/'output').exists())
 def test_source_binding_mismatch_fails_without_models(self):
  (self.root/'input').mkdir();source=self.root/'input/source.png';source.write_bytes(b'bounded-fixture-no-decoding-needed')
  digest=hashlib.sha256(source.read_bytes()).hexdigest();base=self.root/'base';base.mkdir()
  (base/'motion.json').write_text(json.dumps({'kind':'belka-motion-bundle','source':{'source_id':'another-source','source_sha256':digest}}),encoding='utf8')
  result=self.invoke(**{'source-sha256':digest})
  self.assertNotEqual(result.returncode,0);self.assertIn('Speaking/base/source binding differs',result.stdout);self.assertFalse((self.root/'output').exists())
 def test_input_cannot_escape_owned_root(self):
  (self.root/'input').mkdir();outside=self.root/'outside.png';outside.write_bytes(b'outside')
  result=self.invoke(**{'image':outside})
  self.assertNotEqual(result.returncode,0);self.assertIn('Path must stay within owned root',result.stdout);self.assertEqual(outside.read_bytes(),b'outside')
 def test_unknown_cli_is_rejected_before_creating_output(self):
  result=subprocess.run([sys.executable,'-I','-B',str(HERE/'speaking_worker.py'),*self.argv(),'--microphone-device','default'],capture_output=True,text=True,encoding='utf8',timeout=20)
  self.assertNotEqual(result.returncode,0);self.assertIn('unrecognized arguments',result.stderr);self.assertFalse((self.root/'output').exists())
 def test_all_five_old_runtime_workers_remain_pinned(self):
  tree=ast.parse((HERE/'speaking_worker.py').read_text(encoding='utf8'))
  assignment=next(n for n in tree.body if isinstance(n,ast.Assign) and any(isinstance(t,ast.Name) and t.id=='CORE_PINS' for t in n.targets))
  pins=ast.literal_eval(assignment.value);self.assertEqual(len(pins),5)
  for name,expected in pins.items():self.assertEqual(hashlib.sha256((REPO/'tools/offline-neutral-motion'/name).read_bytes()).hexdigest(),expected)
if __name__=='__main__':unittest.main()
