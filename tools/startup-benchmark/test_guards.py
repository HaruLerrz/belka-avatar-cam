"""Tiny guard tests only. No product process, real user profile, model or camera."""
import importlib.util, json, tempfile, unittest
from pathlib import Path
from unittest.mock import patch
import guards

class GuardsTest(unittest.TestCase):
 def setUp(self):
  self.temp=tempfile.TemporaryDirectory(prefix='belka-startup-guard-');self.addCleanup(self.temp.cleanup)
  self.root=Path(self.temp.name);self.round=self.root/'round';self.round.mkdir()
  (self.round/'BENCHMARK-ROUND.json').write_text(json.dumps({'schemaVersion':1,'kind':guards.ROUND_KIND,'purpose':'startup-only-no-camera','id':'unit-test-round'}))
 def fixture(self):
  base=self.round/'fixture';profile=base/'profile';bank=profile/'prepared-avatar/motion-test';bank.mkdir(parents=True)
  (bank/'source.png').write_bytes(b'toy-public-hash-bound-source')
  (profile/'prepared-avatar/manifest.json').write_text('{"bundleFolder":"motion-test"}')
  files=[{'path':f.relative_to(base).as_posix(),'bytes':f.stat().st_size,'sha256':guards.sha(f)} for f in profile.rglob('*') if f.is_file()]
  row={'kind':'startup-benchmark-fixture','schemaVersion':1,'profile':str(profile),'source':{'sha256':guards.PUBLIC_SOURCE_SHA256,'bytes':735115,'width':640,'height':960},'provenance':{'photoId':8499301,'license':'https://www.pexels.com/license/','localQAOnly':True},'synthetic':{'neutralAndSevenAtlases':True,'layers':True,'trainedOrInferred':False,'photoPixelsInAtlases':False},'files':files}
  receipt=base/'FIXTURE.json';receipt.write_text(json.dumps(row));return profile,receipt,row
 def test_unknown_round_refused(self):
  (self.round/'BENCHMARK-ROUND.json').write_text('{}')
  with self.assertRaises(ValueError):guards.owned_round(self.round)
 def test_outside_and_root_paths_refused(self):
  for target in (self.round,self.root/'other'):
   with self.assertRaises(ValueError):guards.beneath(self.round,target,missing=True)
 def test_private_profile_source_refused(self):
  profile,receipt,row=self.fixture();row['source']['sha256']='0'*64;receipt.write_text(json.dumps(row))
  with self.assertRaisesRegex(ValueError,'Public fixture'):guards.validate_fixture(self.round,profile,receipt)
 def test_not_synthetic_refused(self):
  profile,receipt,row=self.fixture();row['synthetic']['trainedOrInferred']=True;receipt.write_text(json.dumps(row))
  with self.assertRaisesRegex(ValueError,'Arbitrary/private'):guards.validate_fixture(self.round,profile,receipt)
 def test_modified_file_refused(self):
  profile,receipt,_=self.fixture();(profile/'prepared-avatar/manifest.json').write_text('{"changed":true}')
  with self.assertRaisesRegex(ValueError,'hash/bytes'):guards.validate_fixture(self.round,profile,receipt)
 def test_undeclared_profile_file_refused(self):
  profile,receipt,_=self.fixture();(profile/'unlisted.txt').write_text('not an approved fixture')
  with self.assertRaisesRegex(ValueError,'undeclared'):guards.validate_fixture(self.round,profile,receipt)
 def test_inventory_path_traversal_refused(self):
  profile,receipt,row=self.fixture();row['files'][0]['path']='../outside';receipt.write_text(json.dumps(row))
  with self.assertRaisesRegex(ValueError,'Unsafe'):guards.validate_fixture(self.round,profile,receipt)
 def test_wrong_runtime_fails_without_hashing_or_launch(self):
  spec=importlib.util.spec_from_file_location('stage_tool',Path(__file__).with_name('prepare-stage.py'));module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
  runtime=self.root/'runtime';runtime.mkdir();(runtime/'electron.exe').write_bytes(b'not-electron')
  with patch.object(module,'sha',side_effect=AssertionError('must reject before large hash')):
   with self.assertRaisesRegex(ValueError,'size mismatch'):module.stage_plan(runtime,self.root,'electron.exe',self.root/'package.json')

class BootstrapAssetsTest(unittest.TestCase):
 def setUp(self):
  self.temp=tempfile.TemporaryDirectory(prefix='belka-bootstrap-guard-');self.addCleanup(self.temp.cleanup);self.root=Path(self.temp.name)
  spec=importlib.util.spec_from_file_location('stage_assets_tool',Path(__file__).with_name('prepare-stage.py'));self.stage=importlib.util.module_from_spec(spec);spec.loader.exec_module(self.stage)
 def row(self,path='assets/source/src/__init__.py',data=b''):
  return {'bundlePath':path,'size':len(data),'sha256':__import__('hashlib').sha256(data).hexdigest(),'input':'IGNORED/PRIVATE/PATH','targetPath':'IGNORED/TARGET'}
 def manifests(self,cpu,cuda):
  for (name,runtime_id),rows in zip(self.stage.BOOTSTRAP_MANIFESTS.items(),(cpu,cuda)):
   (self.root/name).write_text(json.dumps({'schemaVersion':1,'target':'win32-x64','runtimeId':runtime_id,'bundledFiles':rows}))
 def test_shared_empty_asset_deduplicated_and_unlisted_file_ignored(self):
  file=self.root/'assets/source/src/__init__.py';file.parent.mkdir(parents=True);file.write_bytes(b'')
  (file.parent/'not-listed.py').write_text('unlisted')
  self.manifests([self.row()],[self.row()]);copies,pins=self.stage.bootstrap_assets(self.root)
  self.assertEqual(len(copies),1);self.assertEqual(len(pins),3);self.assertEqual(copies[0][0],file)
 def test_shared_identity_conflict_refused(self):
  row=self.row();other={**row,'sha256':'0'*64};self.manifests([row],[other])
  with self.assertRaisesRegex(ValueError,'Conflicting'):self.stage.bootstrap_assets(self.root)
 def test_asset_hash_mismatch_refused(self):
  row=self.row(data=b'good');file=self.root/row['bundlePath'];file.parent.mkdir(parents=True);file.write_bytes(b'evil');self.manifests([row],[row])
  with self.assertRaisesRegex(ValueError,'byte/SHA'):self.stage.bootstrap_assets(self.root)
 def test_unsafe_paths_refused(self):
  for path in ('../outside','assets/source/../../escape','assets\\source\\file.py','assets/source/file.py:ads','/assets/source/file.py'):
   with self.subTest(path=path):
    self.manifests([self.row(path)],[self.row(path)])
    with self.assertRaisesRegex(ValueError,'Unsafe'):self.stage.bootstrap_assets(self.root)
 def test_runtime_wheel_and_model_refused(self):
  for path in ('assets/python/python.exe','assets/python/python311.dll','assets/wheels/torch.whl','assets/models/model.pth','assets/source/model.onnx'):
   with self.subTest(path=path):
    self.manifests([self.row(path)],[self.row(path)])
    with self.assertRaisesRegex(ValueError,'unknown bootstrap'):self.stage.bootstrap_assets(self.root)
 def test_windows_case_collision_refused(self):
  self.manifests([self.row('assets/source/a.py')],[self.row('assets/source/A.py')])
  with self.assertRaisesRegex(ValueError,'Conflicting'):self.stage.bootstrap_assets(self.root)

if __name__=='__main__':unittest.main()
