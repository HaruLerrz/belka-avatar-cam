"""Small deterministic contract fixtures; no application/package execution."""
import argparse,importlib.util,pathlib,unittest
p=argparse.ArgumentParser();p.add_argument('--verifier',required=True);a,rest=p.parse_known_args()
s=importlib.util.spec_from_file_location('cleanup_reader_under_test',a.verifier);v=importlib.util.module_from_spec(s);s.loader.exec_module(v)
class Contracts(unittest.TestCase):
 def test_duplicate_inventory_rejected(self):
  row={'relativePath':'bundle/file.txt','bytes':1,'sha256':'a'*64}
  with self.assertRaises(v.GateError):v.rows_by_name([row,row])
 def test_manifest_prefix_binding(self):
  row={'path':'resources/app/package.json','bytes':2,'sha256':'b'*64}
  self.assertEqual(list(v.rows_by_name([row],'bundle/')),['bundle/resources/app/package.json'])
 def test_inventory_digest_format(self):
  with self.assertRaises(v.GateError):v.rows_by_name([{'path':'file','bytes':0,'sha256':'bad'}])
 def test_inventory_negative_size(self):
  with self.assertRaises(v.GateError):v.rows_by_name([{'path':'file','bytes':-1,'sha256':'c'*64}])
 def test_runtime_not_allowlisted(self):
  for path in ['bundle/resources/app/dist/main.cjs','bundle/runtime/worker.py','bundle/models/model.onnx','bundle/Framework/Electron','bundle/resources/licenses/LICENSE.txt','bundle/resources/app/package.json']:
   with self.subTest(path=path):self.assertFalse(v.allowed_delta(path))
 def test_exact_metadata_allowlist(self):
  for suffix in ['/SOURCE-CODE.zip','/dist/build-info.json','/BOOTSTRAP-PACKAGE-INPUTS.json','/licenses/BUILD-SOURCE-REVISION.txt']:
   with self.subTest(suffix=suffix):self.assertTrue(v.allowed_delta('bundle'+suffix))
 def test_provenance_addition_exact_role(self):
  self.assertTrue(v.added_provenance('bundle/SOURCE-CLEANUP-PROVENANCE.json'))
  self.assertTrue(v.added_provenance('bundle/BelkaAvatarCam/SOURCE-CLEANUP-PROVENANCE.json'))
  self.assertFalse(v.added_provenance('bundle/app/Contents/Resources/unrelated.json'))
 def test_identity_extra_lineage_field_rejected(self):
  identity={'schemaVersion':1,'version':'0.1.0','buildHash':'a'*12,'sourceFingerprint':'a'*64,'sourceRevision':'b'*40,'productionFiles':2,'baselineGitBlob':'c'*40}
  with self.assertRaises(v.GateError):v.identity_gate(identity,{}, {})
 def test_identity_valid_synthetic(self):
  identity={'schemaVersion':1,'version':'0.1.0','buildHash':'a'*12,'sourceFingerprint':'a'*64,'sourceRevision':'b'*40,'productionFiles':2};pin={'sourceRevision':'b'*40,'sourceFingerprint':'a'*64,'buildHash':'a'*12,'productionFiles':2}
  v.identity_gate(identity,pin,{'version':'0.1.0'})
 def test_identity_bool_schema_rejected(self):
  identity={'schemaVersion':True,'version':'0.1.0','buildHash':'a'*12,'sourceFingerprint':'a'*64,'sourceRevision':'b'*40,'productionFiles':2}
  with self.assertRaises(v.GateError):v.identity_gate(identity,{}, {})
 def test_notice_exact_root_and_identity(self):
  raw=('Source revision: '+'b'*40+'\nBuild hash: '+'a'*12+'\nComplete sanitized committed source; original functional compiled members preserved.\n').encode()
  v.source_notice(raw,'b'*40,'a'*12)
 def test_notice_wrong_root_rejected(self):
  raw=('Source revision: '+'b'*40+'\nBuild hash: '+'a'*12+'\nComplete sanitized committed source; original functional compiled members preserved.\n').encode()
  with self.assertRaises(v.GateError):v.source_notice(raw,'c'*40,'a'*12)
 def test_notice_unapproved_eol_rejected(self):
  raw=('Source revision: '+'b'*40+'\r\nBuild hash: '+'a'*12+'\r\nComplete sanitized committed source; original functional compiled members preserved.\r\n').encode()
  with self.assertRaises(v.GateError):v.source_notice(raw,'b'*40,'a'*12)
if __name__=='__main__':unittest.main(argv=['fixtures',*rest])
