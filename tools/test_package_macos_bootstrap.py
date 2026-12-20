"""Small fixtures only: no real app archive, native execution or model data."""
import hashlib,importlib.util,io,json,os,stat,struct,sys,tempfile,unittest,zipfile
from pathlib import Path
sys.dont_write_bytecode=True
TOOLS=Path(__file__).resolve().parent;sys.path.insert(0,str(TOOLS))
spec=importlib.util.spec_from_file_location('mac_candidate_package_tested',TOOLS/'package-macos-bootstrap.py');m=importlib.util.module_from_spec(spec);sys.modules[spec.name]=m;spec.loader.exec_module(m)
STAMP=(2026,12,5,0,0,0)
B='Candidate/Belka.app/'
class MacPackageTests(unittest.TestCase):
 def temp(self):
  temp=tempfile.TemporaryDirectory(prefix='belka-mac-package-test-');root=Path(temp.name).resolve();self.assertEqual(root.parent,Path(tempfile.gettempdir()).resolve());self.addCleanup(temp.cleanup);return root
 def plan(self,arch='arm64'):
  root=self.temp();electron=root/'tiny-electron.zip';header=b'\xcf\xfa\xed\xfe'+struct.pack('<I',0x0100000C if arch=='arm64' else 0x01000007)+bytes(48)
  with zipfile.ZipFile(electron,'w') as z:z.writestr('original-macho',header)
  entries=[m.Entry(B+'Contents/MacOS/Electron',len(header),0o100755,electron_member='original-macho'),m.Entry(B+'Contents/Frameworks/Versions/A/file',3,data=b'abc'),m.Entry(B+'Contents/Frameworks/Versions/Current',1,0o120755,data=b'A'),m.Entry('Candidate/BelkaAvatarCam/belka-portable.json',len(b'{"schemaVersion":1,"kind":"belka-portable","dataDirectory":"data"}'),data=b'{"schemaVersion":1,"kind":"belka-portable","dataDirectory":"data"}')]
  return root,{'electron':electron,'electronSha256':m.sha256(electron),'entries':entries}
 def test_unsafe_names_rejected(self):
  for s in ['../x','/x','x/../y','a//b','a\\b','a:x','a\x00b','a/./b']:
   with self.subTest(s=s),self.assertRaises(ValueError):m.safe(s)
  self.assertEqual(m.safe('Belka.app/Contents/MacOS/Electron'),'Belka.app/Contents/MacOS/Electron')
 def test_relative_framework_symlink_resolves_within_app(self):
  link=B+'Contents/Frameworks/Versions/Current';target=B+'Contents/Frameworks/Versions/A/file';self.assertEqual(m.resolve_link(link,'A',{link,target},{link:'A'}),B+'Contents/Frameworks/Versions/A')
 def test_symlink_escape_dangling_cycle_refused(self):
  n=B+'Contents/link'
  for target,links,names in [('/etc/passwd',{},set()),('../../outside',{},set()),('missing',{},set()),('other',{n:'other',B+'Contents/other':'link'},{n,B+'Contents/other'})]:
   with self.subTest(target=target),self.assertRaises(ValueError):m.resolve_link(n,target,names,links)
 def test_tiny_zip_preserves_exec_mode_links_marker_and_all_entry_sha(self):
  root,p=self.plan();data=io.BytesIO();sink=m.Sink(100000,data);rows=m.stream(p,sink,STAMP);f=root/'result.zip';f.write_bytes(data.getvalue());r=m.verify(f,rows,B,'darwin-arm64');self.assertEqual(r['symlinkCount'],1);self.assertEqual(r['macOSExecution'],'NOT_RUN');self.assertEqual(r['meetingApp'],'NOT_RUN')
  with zipfile.ZipFile(f) as z:self.assertEqual(json.loads(z.read('Candidate/BelkaAvatarCam/belka-portable.json'))['dataDirectory'],'data');self.assertNotIn('Candidate/belka-portable.json',z.namelist());self.assertTrue((z.getinfo(B+'Contents/MacOS/Electron').external_attr>>16)&0o111)
 def test_wrong_architecture_is_not_hidden_by_structure_pass(self):
  root,p=self.plan('x64');data=io.BytesIO();rows=m.stream(p,m.Sink(100000,data),STAMP);f=root/'wrong.zip';f.write_bytes(data.getvalue())
  with self.assertRaises(ValueError):m.verify(f,rows,B,'darwin-arm64')
 def test_mutated_entry_is_rejected_against_receipt(self):
  root,p=self.plan();data=io.BytesIO();rows=m.stream(p,m.Sink(100000,data),STAMP);rows[1]['sha256']='0'*64;f=root/'changed.zip';f.write_bytes(data.getvalue())
  with self.assertRaises(ValueError):m.verify(f,rows,B,'darwin-arm64')
 def test_changed_cached_electron_refuses_before_streaming(self):
  _root,p=self.plan();p['electron'].write_bytes(b'changed');sink=m.Sink(100000)
  with self.assertRaises(ValueError):m.stream(p,sink,STAMP)
  self.assertEqual(sink.count,0)
 def test_budget_stops_before_overflow_write(self):
  data=io.BytesIO();s=m.Sink(3,data);s.write(b'ab')
  with self.assertRaises(ValueError):s.write(b'cd')
  self.assertEqual(data.getvalue(),b'ab');self.assertEqual(s.count,2)
 def test_dry_and_real_nonseekable_zip_size_hash_are_identical(self):
  _root,p=self.plan();dry=m.Sink(100000);rows=m.stream(p,dry,STAMP);data=io.BytesIO();real=m.Sink(100000,data);actual=m.stream(p,real,STAMP);self.assertEqual(rows,actual);self.assertEqual(dry.count,real.count)
 def test_old_parent_marker_layout_is_rejected(self):
  root,p=self.plan();p['entries'][-1].name='Candidate/belka-portable.json';data=io.BytesIO();rows=m.stream(p,m.Sink(100000,data),STAMP);f=root/'old-layout.zip';f.write_bytes(data.getvalue())
  with self.assertRaisesRegex(ValueError,'Finder install destination'):m.verify(f,rows,B,'darwin-arm64')
 def test_candidate_cannot_embed_user_data(self):
  root,p=self.plan();p['entries'].append(m.Entry('Candidate/BelkaAvatarCam/data/private.txt',7,data=b'fixture'));data=io.BytesIO();rows=m.stream(p,m.Sink(100000,data),STAMP);f=root/'data.zip';f.write_bytes(data.getvalue())
  with self.assertRaisesRegex(ValueError,'user data'):m.verify(f,rows,B,'darwin-arm64')
class ReleaseBudgetTests(unittest.TestCase):
 def test_platform_subfolders_count_toward_shared_release_limit(self):
  with tempfile.TemporaryDirectory() as temp:
   root=Path(temp);(root/'Windows').mkdir();(root/'macOS').mkdir()
   (root/'Windows'/'candidate.exe').write_bytes(b'1'*7);(root/'macOS'/'candidate.zip').write_bytes(b'2'*11);(root/'guide.txt').write_bytes(b'3'*3)
   self.assertEqual(m.release_usage(root),21)

if __name__=='__main__':unittest.main()
