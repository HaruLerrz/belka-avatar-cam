"""Publication input guards: pure tiny TAR fixtures, plus available fixed-cache goldens."""
from pathlib import Path
import hashlib,importlib.util,io,json,stat,tarfile,tempfile,unittest
from unittest.mock import patch
import publication_inputs as subject
ROOT=Path(__file__).resolve().parent.parent
GOLDENS={
 'pyvirtualcam-dbac4732.tar.gz':('bd90a9ef5b81a2b83c50d1f12403a04d5169fffb219f42e6d86a298e98fb055f',70),
 'libyuv-19bbedfd.tar.gz':('fa08fc0f21303a7c7f6e1fdf1b070947f8d3450c55c6c0cbfb173a0de905d155',171),
}

def fixture(name,missing=False,special=None):
 prefix='pyvirtualcam-test/' if name.startswith('pyvirtualcam') else '';rows=[]
 if prefix:rows.append((prefix[:-1],None))
 rows.extend((prefix+path,b'approved-public-media-fixture') for path in subject.OMISSIONS[name][1 if missing else 0:])
 rows.extend([(prefix+'LICENSE',b'preserve license exactly'),(prefix+'src/build.py',b'print("build fixture")\n'),(prefix+'other-reference.jpg',b'not on the approved omission list')])
 output=io.BytesIO()
 with tarfile.open(fileobj=output,mode='w:gz',format=tarfile.PAX_FORMAT) as archive:
  for path,data in rows:
   info=tarfile.TarInfo(path);info.mode=0o755 if path.endswith('build.py') else 0o644
   if data is None:info.type=tarfile.DIRTYPE;archive.addfile(info)
   else:info.size=len(data);archive.addfile(info,io.BytesIO(data))
  if special:
   info=tarfile.TarInfo(prefix+special[0]);info.type=special[1];info.linkname='LICENSE'
   archive.addfile(info)
 return output.getvalue()

class PublicationInputsTests(unittest.TestCase):
 def test_policy_matches_the_previously_approved_repack(self):
  if not (ROOT/'tools/repack-publication-privacy.py').is_file():self.skipTest('Historical one-off repack excluded from curated build source')
  spec=importlib.util.spec_from_file_location('legacy_repack_policy',ROOT/'tools/repack-publication-privacy.py');legacy=importlib.util.module_from_spec(spec);spec.loader.exec_module(legacy)
  self.assertEqual(subject.OMISSIONS,legacy.OMISSIONS);self.assertEqual(subject.TAR_SHAS,legacy.TAR_SHAS)
  self.assertEqual(sum(map(len,subject.OMISSIONS.values())),9)
 def test_changed_upstream_archive_fails_before_rewrite(self):
  with self.assertRaisesRegex(ValueError,'SHA differs'):subject.tar_without_demo(b'unpinned source','pyvirtualcam-dbac4732.tar.gz')
 def test_unknown_source_archive_refused(self):
  with self.assertRaisesRegex(ValueError,'SHA differs'):subject.tar_without_demo(b'unknown','other.tar.gz')
 def test_only_exact_approved_media_removed_and_source_mode_kept(self):
  for name in subject.OMISSIONS:
   with self.subTest(name=name):
    raw=fixture(name)
    with patch.dict(subject.TAR_SHAS,{name:hashlib.sha256(raw).hexdigest()}):out,_,report=subject.tar_without_demo(raw,name)
    self.assertEqual(len(report['removed']),len(subject.OMISSIONS[name]));self.assertEqual(report['keptRegularFiles'],3)
    with tarfile.open(fileobj=io.BytesIO(out),mode='r:gz') as archive:
     rows=archive.getmembers();build=next(m for m in rows if m.name.endswith('src/build.py'));self.assertEqual(stat.S_IMODE(build.mode),0o755)
     self.assertEqual(archive.extractfile(build).read(),b'print("build fixture")\n');self.assertTrue(any(m.name.endswith('other-reference.jpg') for m in rows))
     notice=json.loads(archive.extractfile(next(m for m in rows if m.name.endswith('BELKA-SOURCE-OMISSIONS.json'))).read());self.assertEqual(len(notice['removed']),len(subject.OMISSIONS[name]))
 def test_missing_required_omission_refused(self):
  name='libyuv-19bbedfd.tar.gz';raw=fixture(name,missing=True)
  with patch.dict(subject.TAR_SHAS,{name:hashlib.sha256(raw).hexdigest()}):
   with self.assertRaisesRegex(ValueError,'exact non-build'):subject.tar_without_demo(raw,name)
 def test_special_link_member_refused(self):
  name='libyuv-19bbedfd.tar.gz';raw=fixture(name,special=('linked',tarfile.SYMTYPE))
  with patch.dict(subject.TAR_SHAS,{name:hashlib.sha256(raw).hexdigest()}):
   with self.assertRaisesRegex(ValueError,'Special'):subject.tar_without_demo(raw,name)
 def test_traversal_and_duplicate_member_refused(self):
  name='libyuv-19bbedfd.tar.gz'
  for path in ('../escape','LICENSE'):
   raw=fixture(name,special=(path,tarfile.DIRTYPE))
   with self.subTest(path=path),patch.dict(subject.TAR_SHAS,{name:hashlib.sha256(raw).hexdigest()}):
    with self.assertRaisesRegex(ValueError,'Unsafe|Duplicate'):subject.tar_without_demo(raw,name)
 def test_missing_second_report_cannot_make_complete_index(self):
  with self.assertRaisesRegex(ValueError,'Both fixed'):subject.source_omission_index([{'originalFile':'libyuv-19bbedfd.tar.gz'}])
 def test_fixed_notices_resolve_without_installing_undici(self):
  rows=subject.publication_notice_inputs(ROOT);self.assertEqual([r[0] for r in rows],['licenses/Belka-Avatar-Cam-MIT.txt','licenses/npm/undici/LICENSE'])
  self.assertEqual(rows[0][1].read_bytes(),(ROOT/'LICENSE').read_bytes());self.assertEqual(rows[1][2],subject.UNDICI_NOTICE_SHA256)
 def test_changed_retained_undici_notice_refused(self):
  with tempfile.TemporaryDirectory(prefix='belka-public-notice-test-') as folder:
   root=Path(folder);(root/'tools/licenses').mkdir(parents=True);(root/'LICENSE').write_bytes((ROOT/'LICENSE').read_bytes());(root/'tools/licenses/Undici-MIT.txt').write_bytes(b'MIT License\nchanged')
   with self.assertRaisesRegex(ValueError,'Undici MIT notice changed'):subject.publication_notice_inputs(root)
 @unittest.skipUnless(all((ROOT/'.cache/package-downloads'/name).is_file() for name in GOLDENS),'Pinned upstream archive cache not available; no network is performed')
 def test_fixed_cached_archives_match_published_safe_bytes_and_index(self):
  reports=[]
  for name,(digest,kept) in GOLDENS.items():
   out,_,report=subject.tar_without_demo((ROOT/'.cache/package-downloads'/name).read_bytes(),name);reports.append(report)
   self.assertEqual(hashlib.sha256(out).hexdigest(),digest);self.assertEqual(report['keptRegularFiles'],kept)
  self.assertEqual(hashlib.sha256(subject.source_omission_index(reports)).hexdigest(),'773da903014881d5c3e33d580da8e64d5ee38e13d767b45d6d27d6e43a9fbba1')

class CleanSourceFixture:
 def __init__(self,known_value=False,bad_policy=False):
  import subprocess
  self.tmp=tempfile.TemporaryDirectory(prefix='belka-source-policy-');self.folder=Path(self.tmp.name);self.root=self.folder/'repo';self.root.mkdir();self.hooks=self.folder/'no-hooks';self.hooks.mkdir()
  self.groups=[{'alias':'fixture_'+str(n),'kind':'KNOWN_GIT_OBJECT','literal':hashlib.sha256(('synthetic-reference-'+str(n)).encode()).hexdigest(),'prefix':hashlib.sha256(('synthetic-reference-'+str(n)).encode()).hexdigest()[:7]} for n in range(22)]
  self.private=self.folder/'references.private.json';raw=subject.json_bytes({'privateInput':True,'groups':self.groups});self.private.write_bytes(raw);self.private_sha=hashlib.sha256(raw).hexdigest()
  self.git('init','--quiet');self.git('config','core.filemode','false')
  files={'LICENSE':b'MIT License\nfixture only\n','src/core.js':b'export const n=1;\n','README.md':b'build source fixture\n','empty.txt':b''}
  if known_value:files['README.md']+=self.groups[0]['prefix'].upper().encode('utf-16-be')
  package={'name':'fixture-source','version':'1.0.0'};(self.root/'package.json').write_bytes(subject.json_bytes(package));rows=[]
  for name,body in sorted(files.items()):
   p=self.root/name;p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(body);rows.append({'path':name,'mode':'100644','bytes':len(body),'sha256':hashlib.sha256(body).hexdigest()})
  if bad_policy:rows[0]['sha256']='f'*64
  self.policy={'schemaVersion':1,'kind':'CLEAN_SOURCE_FILE_POLICY','rootPackageWithoutRebuildMarkerSha256':hashlib.sha256(subject.json_bytes(package)).hexdigest(),'files':rows};raw=subject.json_bytes(self.policy);(self.root/'SOURCE-POLICY.json').write_bytes(raw);self.policy_sha=hashlib.sha256(raw).hexdigest();self.git('add','--all');self.git('commit','--quiet','--no-gpg-sign','-m','Synthetic root source')
  self.head=self.git('rev-parse','HEAD').decode().strip();self.identity={'sourceRevision':self.head}
 def git(self,*args):
  import os,subprocess
  env=os.environ.copy();env.update(GIT_CONFIG_NOSYSTEM='1',GIT_CONFIG_GLOBAL=os.devnull,GIT_TERMINAL_PROMPT='0',GIT_NO_LAZY_FETCH='1')
  return subprocess.run(['git','-c','protocol.allow=never','-c','core.autocrlf=false','-c','commit.gpgsign=false','-c','user.name=Synthetic Fixture','-c','user.email=fixture@example.invalid','-c','core.hooksPath='+str(self.hooks),*args],cwd=self.root,env=env,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=10,check=True,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0)).stdout
 def options(self):return {'publication_source_root':self.root,'source_policy_sha256':self.policy_sha,'reference_input':self.private,'reference_input_sha256':self.private_sha}
 def run(self,**changes):
  options=self.options();options.update(changes);return subject.project_source_inputs(self.root,None,lambda _:(_ for _ in ()).throw(AssertionError('Legacy source used in clean mode')),self.identity,**options)

class PublicationSourceTests(unittest.TestCase):
 def fixture(self,**kw):
  f=CleanSourceFixture(**kw);self.addCleanup(f.tmp.cleanup);return f
 def test_ordinary_development_snapshot_remains_available_but_not_validated_for_publication(self):
  raw,revision,status,context=subject.project_source_inputs(ROOT,None,lambda _:(b'development bytes','development-head','dirty local work'),{})
  self.assertEqual((raw,revision,status),(b'development bytes','development-head','dirty local work'));self.assertFalse(context['publicationSourceValidated']);self.assertEqual(context['knownReferenceGate'],'NOT_RUN');self.assertFalse(context['grantsPublicationPermission'])
 def test_clean_root_full_policy_archive_empty_file_and_private_gate_bind(self):
  f=self.fixture();raw,revision,status,ctx=f.run();self.assertEqual((revision,status),(f.head,''));self.assertEqual(ctx['sourcePolicy']['sha256'],f.policy_sha);self.assertEqual(ctx['knownReferenceGuard']['matches'],0);self.assertFalse(ctx['grantsPublicationPermission'])
  import zipfile
  with zipfile.ZipFile(io.BytesIO(raw)) as z:self.assertEqual(z.comment.decode(),f.head);self.assertEqual(z.read('empty.txt'),b'');self.assertEqual(z.read('src/core.js'),(f.root/'src/core.js').read_bytes())
  self.assertNotIn(str(f.folder),json.dumps(ctx));self.assertNotIn('Base revision:',subject.source_revision_notice(revision,status,ctx).decode())
 def test_dirty_root_refused_before_archive(self):
  f=self.fixture();(f.root/'src/core.js').write_bytes(b'changed')
  with self.assertRaisesRegex(ValueError,'must be clean'):f.run()
 def test_nonzero_parent_root_refused(self):
  f=self.fixture();f.git('commit','--quiet','--allow-empty','--no-gpg-sign','-m','Synthetic child')
  with self.assertRaisesRegex(ValueError,'zero-parent'):f.run()
 def test_policy_digest_and_whole_file_policy_mismatch_refused(self):
  f=self.fixture()
  with self.assertRaisesRegex(ValueError,'policy digest'):f.run(source_policy_sha256='0'*64)
  g=self.fixture(bad_policy=True)
  with self.assertRaisesRegex(ValueError,'policy bytes/mode'):g.run()
 def test_original_known_reference_utf16_case_variant_refused(self):
  f=self.fixture(known_value=True)
  with self.assertRaisesRegex(ValueError,'Known historical/private'):f.run()
 def test_private_input_pin_missing_options_and_build_commit_mismatch_refused(self):
  f=self.fixture()
  with self.assertRaisesRegex(ValueError,'input SHA'):f.run(reference_input_sha256='0'*64)
  with self.assertRaisesRegex(ValueError,'pinned private'):f.run(reference_input_sha256=None)
  f.identity={'sourceRevision':'0'*40}
  with self.assertRaisesRegex(ValueError,'build must bind'):f.run()
 def test_different_packaging_root_cannot_claim_external_archive_identity(self):
  f=self.fixture()
  with self.assertRaisesRegex(ValueError,'must come from'):subject.project_source_inputs(ROOT,None,None,f.identity,**f.options())


if __name__=='__main__':unittest.main()
