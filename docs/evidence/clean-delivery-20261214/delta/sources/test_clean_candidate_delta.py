"""New delta gate/redaction fixtures; no producer or target module imported."""
from pathlib import Path
import importlib.util,io,json,subprocess,tempfile,unittest,zipfile
BASE=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('new_delta_reader',BASE/'verify_clean_candidate_delta.py')
D=importlib.util.module_from_spec(spec);spec.loader.exec_module(D)
R=D.load_reader(BASE.parent/'bac02-b1-b2-20261213/verify_release_candidate_readonly.py')
GROUPS=[{'alias':'synthetic-reference','kind':'PROJECT_GIT_LOCATOR','literal':'a'*40,'prefix':'a'*7}]
class DeltaGateFixtures(unittest.TestCase):
 def fixture(self,normalize_pins=False):
  parent=BASE/'delta-reader-fixture-roots';parent.mkdir(exist_ok=True)
  root=Path(tempfile.mkdtemp(prefix='root-',dir=parent))
  def git(*args):
   result=subprocess.run(['git','-c','core.fsmonitor=false',*args],cwd=root,stdout=subprocess.PIPE,stderr=subprocess.PIPE,check=False,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
   self.assertEqual(result.returncode,0,'ISOLATED_FIXTURE_GIT_FAILED');return result.stdout
  git('init','-q');git('config','user.name','Fixture');git('config','user.email','fixture@example.invalid');git('config','commit.gpgsign','false');git('config','core.autocrlf','false');git('config','core.hooksPath',str(root/'.git/no-hooks'))
  package={'name':'fixture-package','version':'0.1.0-dev.6','main':'dist/main.cjs','description':'Fixture','private':True}
  files={'LICENSE':b'Synthetic test license.\n','source.txt':b'Explicit raw byte pin.\r\n'}
  trusted={name:('Trusted byte pin '+str(i)+'\r\n').encode() for i,name in enumerate(D.SOURCE_BYTE_PINS)}
  pins={name:{'bytes':len(data),'sha256':D.sha(data)} for name,data in trusted.items()}
  files.update({name:data.replace(b'\r\n',b'\n') if normalize_pins else data for name,data in trusted.items()})
  policy={'schemaVersion':1,'kind':'CLEAN_SOURCE_FILE_POLICY','rootPackageWithoutRebuildMarkerSha256':D.sha(D.packed(package)),'files':[{'path':name,'mode':'100644','bytes':len(data),'sha256':D.sha(data)} for name,data in sorted(files.items())]}
  policy_raw=D.packed(policy)
  marker={'schemaVersion':2,'kind':'SANITIZED_REBUILD','family':'28a','label':'rebuild-28a-20261214-r99','rebuildDate':'2026-12-14','sourcePolicySha256':D.sha(policy_raw)}
  files.update({'SOURCE-POLICY.json':policy_raw,'package.json':D.packed({**package,'belkaHistoricalRebuild':marker})})
  for name,data in files.items():
   target=root/name;target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(data)
  git('add','.');git('commit','-qm','Synthetic independent delta fixture')
  revision=git('rev-parse','HEAD').decode().strip()
  expected={'sourceCommit':revision,'sourcePolicySha256':D.sha(policy_raw),'fingerprint':'b'*64,'productionFiles':1,'label':marker['label']}
  return root,git,expected,files,pins
 def source_gate(self,root,expected,body,pins):
  old=D.SOURCE_BYTE_PINS;D.SOURCE_BYTE_PINS=pins
  try:
   known=D.scanner_type(R)(GROUPS);generic=R.Patterns([g['prefix'].encode() for g in GROUPS])
   return D.source_gate(body,root,'28a',expected,R,known,generic,{'embeddedSource':{'files':[]}})
  finally:D.SOURCE_BYTE_PINS=old
 def test_exact_clean_root_policy_and_raw_crlf_archive_bind(self):
  root,git,expected,files,pins=self.fixture();body=git('archive','--format=zip','HEAD')
  facts,bodies,marker,package=self.source_gate(root,expected,body,pins)
  self.assertEqual(facts['regularFileCount'],7);self.assertTrue(facts['independentCanonicalGitArchiveBytesMatch']);self.assertEqual(bodies['source.txt'],files['source.txt']);self.assertEqual(len(facts['originalSourceBytePins']),3)
 def test_injected_source_zip_member_is_refused(self):
  root,git,expected,files,pins=self.fixture();body=io.BytesIO(git('archive','--format=zip','HEAD'))
  with zipfile.ZipFile(body,'a') as archive:archive.writestr('untracked.txt','injected')
  with self.assertRaises(D.GateError):self.source_gate(root,expected,body.getvalue(),pins)
 def test_descendant_commit_cannot_claim_clean_root(self):
  root,git,expected,files,pins=self.fixture();git('commit','--allow-empty','-qm','Descendant disallowed')
  expected['sourceCommit']=git('rev-parse','HEAD').decode().strip()
  with self.assertRaises(D.GateError):self.source_gate(root,expected,git('archive','--format=zip','HEAD'),pins)
 def test_self_consistent_lf_policy_git_and_zip_cannot_replace_original_crlf_pins(self):
  root,git,expected,files,pins=self.fixture(normalize_pins=True)
  with self.assertRaisesRegex(D.GateError,'ORIGINAL_SOURCE_BYTE_PIN_DIFFERS'):self.source_gate(root,expected,git('archive','--format=zip','HEAD'),pins)
 def test_schema2_rejects_nested_lineage_keys(self):
  with self.assertRaises(D.GateError):D.safe_json_metadata({'outer':[{'baselineGitBlob':'synthetic'}]})
  D.safe_json_metadata({'historicalRebuild':{'kind':'SANITIZED_REBUILD','sourcePolicySha256':'b'*64}})
 def test_extra_build_metadata_is_refused(self):
  expected={'sourceCommit':'c'*40,'fingerprint':'b'*64,'productionFiles':1}
  identity={'schemaVersion':1,'version':'0.1.0-dev.6','buildHash':'b'*12,'sourceFingerprint':'b'*64,'sourceRevision':'c'*40,'productionFiles':1,'lineage':'synthetic'}
  with self.assertRaises(D.GateError):D.identity_gate(identity,expected,{'version':'0.1.0-dev.6'})
 def test_source_revision_notice_rejects_wrong_root_and_appended_content(self):
  raw=('Source revision: '+'c'*40+'\nSOURCE-CODE.zip is the exact clean committed historical rebuild tree.\nSANITIZED_REBUILD; original package bytes were not recovered.\n').encode()
  D.revision_notice_gate(raw,'c'*40)
  with self.assertRaises(D.GateError):D.revision_notice_gate(raw,'d'*40)
  with self.assertRaises(D.GateError):D.revision_notice_gate(raw+b'extra','c'*40)
 def test_duplicate_declared_inventory_cannot_be_collapsed_into_valid_set(self):
  rows=[{'path':'one.txt','bytes':1,'sha256':'b'*64},{'path':'two.txt','bytes':2,'sha256':'c'*64}]
  observed={'base/one.txt':{},'base/two.txt':{}}
  self.assertEqual(len(D.declared_outer_rows(rows,'base/',observed)),2)
  with self.assertRaises(D.GateError):D.declared_outer_rows([rows[0],rows[0]],'base/',observed)
 def test_known_prefix_boundary_scanned_in_three_encodings(self):
  scanner=D.scanner_type(R)(GROUPS);old_block=R.BLOCK;R.BLOCK=19
  try:
   for encoding in ['utf-8','utf-16-le','utf-16-be']:
    data=b'x'*18+('A'*12).encode(encoding)+b'z'*23
    scanner.stream('fixture-'+encoding,'synthetic bytes',io.BytesIO(data),len(data))
  finally:R.BLOCK=old_block
  self.assertEqual({hit['encoding'] for hit in scanner.known_hits},{'utf-8','utf-16-le','utf-16-be'})
  self.assertTrue(all(hit['matchDigest']=='WITHHELD_SHORT_OR_PRIVATE_MATCH' for hit in scanner.known_hits))
 def test_json_escaped_reference_is_scanned_after_decoding(self):
  scanner=D.scanner_type(R)(GROUPS);raw=('"'+'\\u0061'*12+'"').encode()
  scanner.data('fixture.json','physical JSON bytes',raw);self.assertFalse(scanner.known_hits)
  D.json_value_scan(D.decoded(raw),'fixture.json',scanner);self.assertTrue(scanner.known_hits)
 def test_public_failure_values_and_keys_are_redacted(self):
  value={'prefix-'+('a'*12):{'path':'source/'+('A'*12)+'/file'}}
  raw=D.packed(R.redact_output(value,[b'a'*7]));self.assertNotIn(b'a'*7,raw.lower())
 def test_full_personal_home_escape_variants_do_not_match_generic_home(self):
  literal='C:\\Users\\Fixture Person';groups=[{'alias':'synthetic-home','kind':'KNOWN_PRIVATE_HOME_PREFIX','literal':literal,'prefix':literal}]
  scanner=D.scanner_type(R)(groups);scanner.data('generic','synthetic bytes',b'C:\\Users\\');self.assertFalse(scanner.known_hits)
  for i,value in enumerate(sorted(D.string_variants(groups[0]))):
   scanner.data('variant-'+str(i),'synthetic complete private-home bytes',value.encode('utf-16-le'))
  self.assertTrue(scanner.known_hits)
  report={'name':literal.replace('\\','/').replace('/','~1'),'hits':scanner.known_hits}
  raw=D.packed(R.redact_output(report,D.redaction_needles(groups)))
  self.assertNotIn(b'Fixture Person',raw)

if __name__=='__main__':unittest.main(verbosity=2)
