"""Small isolated Git-root fixtures for the new clean-source helper."""
import hashlib,importlib.util,io,json,os,subprocess,tempfile,unittest,zipfile
from pathlib import Path

BASE=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('new_clean_root_helper',BASE/'historical_rebuild.py')
helper=importlib.util.module_from_spec(spec);spec.loader.exec_module(helper)
def sha(data):return hashlib.sha256(data).hexdigest()
def packed(value):return (json.dumps(value,ensure_ascii=False,indent=2)+'\n').encode()
class CleanRootFixtures(unittest.TestCase):
 def fixture(self,change=None,source_bytes=b'fixture build source\n',extra_files=None):
  parent=BASE/'fixture-roots';parent.mkdir(exist_ok=True)
  root=Path(tempfile.mkdtemp(prefix='root-',dir=parent))
  def git(*args):
   r=subprocess.run(['git',*args],cwd=root,stdout=subprocess.PIPE,stderr=subprocess.PIPE,check=False,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
   self.assertEqual(r.returncode,0,'ISOLATED_FIXTURE_GIT_FAILED');return r.stdout
  git('init','-q');git('config','user.name','Fixture');git('config','user.email','fixture@example.invalid');git('config','core.autocrlf','false')
  package={'name':'fixture-source','version':'0.1.0-dev.6','private':True}
  body=source_bytes;license_body=b'Synthetic fixture license.\n'
  policy={'schemaVersion':1,'kind':'CLEAN_SOURCE_FILE_POLICY','rootPackageWithoutRebuildMarkerSha256':sha(packed(package)),'files':[{'path':'LICENSE','mode':'100644','bytes':len(license_body),'sha256':sha(license_body)},{'path':'source.txt','mode':'100644','bytes':len(body),'sha256':sha(body)}]}
  for path,data in sorted((extra_files or {}).items()):
   target=root/path;target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(data)
   policy['files'].append({'path':path,'mode':'100644','bytes':len(data),'sha256':sha(data)})
  policy['files'].sort(key=lambda row:row['path'])
  marker={'schemaVersion':2,'kind':'SANITIZED_REBUILD','family':'28a','label':'rebuild-28a-20261214-r4','rebuildDate':'2026-12-14','sourcePolicySha256':''}
  if change:change(package,policy,marker)
  policy_raw=packed(policy);marker['sourcePolicySha256']=sha(policy_raw)
  (root/'SOURCE-POLICY.json').write_bytes(policy_raw)
  (root/'package.json').write_bytes(packed({**package,'belkaHistoricalRebuild':marker}))
  (root/'source.txt').write_bytes(body);(root/'LICENSE').write_bytes(license_body)
  git('add','.');git('commit','-qm','Synthetic clean-root fixture')
  return root,git
 def test_exact_root_policy_archive_and_provenance_bind(self):
  root,git=self.fixture();context=helper.rebuild_context(root);body,again=helper.git_source_zip(root)
  self.assertEqual(context,again);self.assertEqual(context['rootCommitParentCount'],0)
  build={'schemaVersion':1,'version':'0.1.0-dev.6','sourceRevision':context['rebuiltSourceCommit'],'sourceFingerprint':'a'*64,'buildHash':'a'*12,'productionFiles':1}
  provenance=json.loads(helper.rebuild_provenance_bytes(root,build,body))
  self.assertEqual(provenance['sourceSnapshotSha256'],sha(body));self.assertEqual(provenance['schemaVersion'],2)
  self.assertFalse(any(k in provenance for k in ['safeSourceRef','historicalFingerprint','historicalTag','historicalPrivacyCorrection']))
  self.assertEqual(set(provenance['sourcePolicy']),{'path','bytes','sha256','fileCount','verification'})
 def test_dirty_source_is_refused(self):
  root,git=self.fixture();(root/'source.txt').write_bytes(b'changed\n')
  with self.assertRaises(ValueError):helper.rebuild_context(root)
 def test_many_source_files_batch_bind_without_pipe_deadlock(self):
  files={'batch/file-%03d.txt'%i:('fixture source %03d\n'%i).encode() for i in range(256)}
  root,git=self.fixture(extra_files=files);body,context=helper.git_source_zip(root)
  self.assertEqual(context['sourcePolicy']['fileCount'],258)
  with zipfile.ZipFile(io.BytesIO(body)) as archive:
   for name,data in files.items():self.assertEqual(archive.read(name),data)
 def test_autocrlf_true_preserves_committed_crlf_source_bytes(self):
  root,git=self.fixture(source_bytes=b'explicit byte pin\r\n');git('config','core.autocrlf','true')
  body,context=helper.git_source_zip(root)
  with zipfile.ZipFile(io.BytesIO(body)) as archive:self.assertEqual(archive.read('source.txt'),b'explicit byte pin\r\n')
 def test_nonroot_commit_is_refused(self):
  root,git=self.fixture();git('commit','--allow-empty','-qm','Descendant forbidden')
  with self.assertRaises(ValueError):helper.rebuild_context(root)
 def test_incorrect_file_hash_is_refused(self):
  root,git=self.fixture(lambda p,d,m:d['files'][1].update(sha256='0'*64))
  with self.assertRaises(ValueError):helper.rebuild_context(root)
 def test_unlisted_committed_file_is_refused(self):
  root,git=self.fixture();(root/'unlisted.txt').write_bytes(b'extra\n');git('add','.');git('commit','--amend','--no-edit','-q')
  with self.assertRaises(ValueError):helper.rebuild_context(root)
 def test_legacy_locator_marker_field_is_refused(self):
  root,git=self.fixture(lambda p,d,m:m.update(safeSourceRef='b'*40))
  with self.assertRaises(ValueError):helper.rebuild_context(root)
 def test_package_without_marker_metadata_is_bound(self):
  root,git=self.fixture(lambda p,d,m:p.update(description='mutation after policy digest'))
  with self.assertRaises(ValueError):helper.rebuild_context(root)
 def test_traversal_policy_path_is_refused(self):
  root,git=self.fixture(lambda p,d,m:d['files'][1].update(path='../source.txt'))
  with self.assertRaises(ValueError):helper.rebuild_context(root)
 def test_supplied_source_archive_cannot_add_content(self):
  root,git=self.fixture();context=helper.rebuild_context(root);body,_=helper.git_source_zip(root)
  build={'schemaVersion':1,'version':'0.1.0-dev.6','sourceRevision':context['rebuiltSourceCommit'],'sourceFingerprint':'a'*64,'buildHash':'a'*12,'productionFiles':1}
  fake=io.BytesIO(body)
  with zipfile.ZipFile(fake,'a') as archive:archive.writestr('injected.txt','extra')
  with self.assertRaises(ValueError):helper.rebuild_provenance_bytes(root,build,fake.getvalue())
 def test_extra_build_metadata_cannot_enter_public_provenance(self):
  root,git=self.fixture();context=helper.rebuild_context(root)
  build={'schemaVersion':1,'version':'0.1.0-dev.6','sourceRevision':context['rebuiltSourceCommit'],'sourceFingerprint':'a'*64,'buildHash':'a'*12,'productionFiles':1,'historicalLocator':'b'*40}
  with self.assertRaises(ValueError):helper.rebuild_provenance_bytes(root,build)

if __name__=='__main__':unittest.main(verbosity=2)
