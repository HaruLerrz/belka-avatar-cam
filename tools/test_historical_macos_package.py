"""Tiny historical Mac packaging fixtures. No real App, model, runtime or native execution."""
from pathlib import Path
import contextlib,hashlib,importlib.util,io,json,plistlib,stat,struct,sys,tarfile,tempfile,unittest,zipfile
from unittest.mock import patch
TOOLS=Path(__file__).resolve().parent
sys.path.insert(0,str(TOOLS))
import publication_inputs as publication
spec=importlib.util.spec_from_file_location('historical_mac_package_tested',TOOLS/'package-macos-bootstrap.py')
m=importlib.util.module_from_spec(spec);sys.modules[spec.name]=m;spec.loader.exec_module(m)
STAMP=(2026,12,11,0,0,0)
MAPS={'main.cjs.map','preload.cjs.map','controller-preload.cjs.map','renderer/renderer.js.map','renderer/controller.js.map'}
REQUIRED={'main.cjs','preload.cjs','renderer/renderer.js','renderer/index.html','renderer/style.css','controller-preload.cjs','renderer/controller.js','renderer/controller.html','renderer/controller.css','native-motion/native_worker.py','native-motion/native_math.py','native-motion/speech-motion-v3.json','native-motion/speech-motion-v4.json','native-motion/speech-motion-v4-provenance.json','light-motion/light_renderer.py','light-motion/component-manifest-win32-x64.json','speaking-motion/speaking_worker.py','speaking-motion/speaking_math.py'}
def sha(data):return hashlib.sha256(data).hexdigest()
def tar_fixture(name):
 prefix='pyvirtualcam-fixture/' if name.startswith('pyvirtualcam') else ''
 rows=[(prefix+n,b'public synthetic media placeholder',0o644) for n in publication.OMISSIONS[name]]
 rows.extend([(prefix+'LICENSE',b'preserve fixture source license',0o644),(prefix+'src/build.py',b'fixture; never execute',0o755),(prefix+'other-reference.jpg',b'not on the exact omission list',0o644)])
 out=io.BytesIO()
 with tarfile.open(fileobj=out,mode='w:gz') as archive:
  if prefix:
   directory=tarfile.TarInfo(prefix.rstrip('/'));directory.type=tarfile.DIRTYPE;archive.addfile(directory)
  for path,data,mode in rows:
   info=tarfile.TarInfo(path);info.size=len(data);info.mode=mode;archive.addfile(info,io.BytesIO(data))
 return out.getvalue()
class HistoricalMacPackageTests(unittest.TestCase):
 def setUp(self):
  temp=tempfile.TemporaryDirectory(prefix='belka-historical-mac-test-');self.addCleanup(temp.cleanup)
  self.parent=Path(temp.name).resolve();self.assertEqual(self.parent.parent,Path(tempfile.gettempdir()).resolve())
  self.root=self.parent/'source';self.shared=self.parent/'shared';self.root.mkdir();self.shared.mkdir()
  self.stack=contextlib.ExitStack();self.addCleanup(self.stack.close)
  self.marker={'schemaVersion': 1, 'kind': 'SANITIZED_REBUILD', 'family': '28a', 'label': 'rebuild-28a-20261213-r3', 'historicalTag': 'v0.1.0-dev.6-28a4942d4d10', 'historicalFingerprint': '28a4942d4d103c75e2d677e2e33d0e11807e64706266b291482fd49c45ae7f60', 'safeSourceRef': '0de3f21352c8affc8df88e8af580430f88f80cd1', 'rebuildDate': '2026-12-13'}
  app={'name':'belka-avatar-cam','version':'0.1.0-dev.6','description':'synthetic fixture','main':'dist/main.cjs','private':True,'belkaHistoricalRebuild':self.marker}
  (self.root/'package.json').write_text(json.dumps(app),encoding='utf-8')
  self.identity={'schemaVersion':1,'version':app['version'],'buildHash':'f'*12,'sourceFingerprint':'f'*64,'sourceRevision':'e'*40,'productionFiles':132}
  for name in REQUIRED|MAPS:
   file=self.root/'dist'/name;file.parent.mkdir(parents=True,exist_ok=True);file.write_bytes(b'fixture never executed: '+name.encode())
  (self.root/'dist/build-info.json').write_text(json.dumps(self.identity),encoding='utf-8')
  for name in ['virtualcam_helper.py','frame_protocol.py']:
   file=self.root/'helpers/virtualcam'/name;file.parent.mkdir(parents=True,exist_ok=True);file.write_bytes(b'fixture never executed')
  source=io.BytesIO()
  with zipfile.ZipFile(source,'w') as archive:archive.writestr('README.md','synthetic committed-source fixture')
  self.source=source.getvalue()
  self.provenance={**self.marker,'rebuiltSourceCommit':'e'*40,'publicationStatus':'NOT_PUBLISHED','sourceSnapshotSha256':sha(self.source),'buildIdentity':self.identity}
  self.provenance_bytes=(json.dumps(self.provenance,indent=2)+'\n').encode()
  (self.root/'LICENSE').write_bytes((TOOLS.parent/'LICENSE').read_bytes().replace(b'\r\n',b'\n'))
  notice=self.root/'tools/licenses/Undici-MIT.txt';notice.parent.mkdir(parents=True);notice.write_bytes((TOOLS/'licenses/Undici-MIT.txt').read_bytes())
  for owner,data in [('undici',notice.read_bytes()),('fixture-dependency',b'fixture dependency license')]:
   file=self.root/'node_modules'/owner/'LICENSE';file.parent.mkdir(parents=True);file.write_bytes(data)
  evil=self.shared/'node_modules/never-read/LICENSE';evil.parent.mkdir(parents=True);evil.write_bytes(b'shared source notices must not be used')
  cache=self.shared/'.cache/package-downloads';cache.mkdir(parents=True)
  self.tar_bytes={name:tar_fixture(name) for name in publication.OMISSIONS}
  sources=[]
  for name,data in self.tar_bytes.items():
   (cache/name).write_bytes(data);sources.append({'name':name,'size':len(data),'sha256':sha(data)})
  electron=cache/'tiny-electron.zip';header=b'\xcf\xfa\xed\xfe'+struct.pack('<I',0x0100000C)+bytes(48)
  with zipfile.ZipFile(electron,'w') as archive:
   for name,data,mode in [('Electron.app/Contents/Info.plist',plistlib.dumps({'CFBundleName':'Electron'}),0o100644),('Electron.app/Contents/MacOS/Electron',header,0o100755),('Electron.app/Contents/Frameworks/Versions/A/file',b'abc',0o100644),('Electron.app/Contents/Frameworks/Versions/Current',b'A',0o120755),('LICENSE',b'synthetic upstream notice',0o100644)]:
    info=zipfile.ZipInfo(name);info.create_system=3;info.external_attr=mode<<16;archive.writestr(info,data)
  artifact={'name':electron.name,'size':electron.stat().st_size,'sha256':m.sha256(electron),'url':'https://example.invalid/fixture-not-downloaded'}
  self.manifest={'targets':{'darwin-arm64':{'electron':artifact}},'sources':sources}
  asset=self.root/'tiny-runtime-manifest.json';asset.write_bytes(b'fixture bootstrap only')
  self.bootstrap=self.stack.enter_context(patch.object(m,'bootstrap',return_value=({'sizes':{'downloadBytes':2}},[('runtime-manifest-darwin-arm64.json',asset,m.sha256(asset))])))
  self.snapshot=self.stack.enter_context(patch.object(m,'source_snapshot',return_value=(self.source,'e'*40,'')))
  self.current=self.stack.enter_context(patch.object(m,'current_identity',return_value=self.identity))
  self.provenance_call=self.stack.enter_context(patch.object(m,'rebuild_provenance_bytes',return_value=self.provenance_bytes))
  self.stack.enter_context(patch.multiple(m,ROOT=self.root,MANIFEST=self.manifest,MODELS={},ORIGINAL_MAIN_PINS={'darwin-arm64':{'sha256':sha(header),'signing':'synthetic fixture','outerResourceSeal':False}}))
  self.stack.enter_context(patch.dict(publication.TAR_SHAS,{name:sha(data) for name,data in self.tar_bytes.items()}))
 def plan(self):return m.make_plan('darwin-arm64',self.shared,STAMP)
 def test_complete_tiny_plan_preserves_history_and_adds_exact_privacy_publication_inputs(self):
  plan=self.plan();entries={e.name:e for e in plan['entries']};resources=plan['bundle']+'Contents/Resources/';licenses=resources+'licenses/'
  self.assertEqual(entries[resources+'REBUILD-PROVENANCE.json'].data,self.provenance_bytes)
  self.assertEqual(json.loads(entries[resources+'app/package.json'].data)['belkaHistoricalRebuild'],self.marker)
  self.provenance_call.assert_called_once_with(self.root,self.identity,source_zip=self.source)
  self.assertEqual(entries[plan['base']+'BelkaAvatarCam/SOURCE-CODE.zip'].data,self.source)
  self.assertTrue({resources+'app/dist/'+name for name in MAPS}<=set(entries))
  self.assertEqual(entries[licenses+'npm/undici/LICENSE'].digest,publication.UNDICI_NOTICE_SHA256)
  self.assertIn(licenses+'Belka-Avatar-Cam-MIT.txt',entries);self.assertIn(licenses+'npm/fixture-dependency/LICENSE',entries)
  self.assertFalse(any('never-read' in name for name in entries))
  index=json.loads(entries[licenses+'sources/BELKA-SOURCE-OMISSIONS.json'].data)
  self.assertEqual(sum(len(row['removed']) for row in index['modifiedArchives']),9)
  for report in index['modifiedArchives']:
   self.assertNotIn(licenses+'sources/'+report['originalFile'],entries)
   raw=entries[licenses+'sources/'+report['newFile']].data;self.assertEqual(sha(raw),report['newSha256'])
   with tarfile.open(fileobj=io.BytesIO(raw),mode='r:gz') as archive:
    kept=archive.getmembers();build=next(row for row in kept if row.name.endswith('src/build.py'))
    self.assertEqual(stat.S_IMODE(build.mode),0o755);self.assertEqual(archive.extractfile(build).read(),b'fixture; never execute')
    self.assertTrue(any(row.name.endswith('other-reference.jpg') for row in kept))
  self.assertEqual(plan['inputs']['cameraBackend'],'obs-cmioextension')
  self.assertEqual(plan['inputs']['historicalRebuild']['label'],self.provenance['label'])
  self.assertEqual(plan['inputs']['rebuildProvenance']['sha256'],sha(self.provenance_bytes))
  public=json.dumps(plan['inputs']);self.assertNotIn(str(self.root),public);self.assertNotIn(str(self.shared),public)
  # Only a tiny synthetic ZIP is streamed into memory; no App bundle or runtime is created.
  data=io.BytesIO();rows=m.stream(plan,m.Sink(100000,data),STAMP);self.assertLess(len(data.getvalue()),100000)
  self.assertEqual(len(rows),len(entries))
  with zipfile.ZipFile(io.BytesIO(data.getvalue())) as archive:
   self.assertTrue((archive.getinfo(plan['bundle']+'Contents/MacOS/Electron').external_attr>>16)&0o111)
   self.assertTrue(stat.S_ISLNK(archive.getinfo(plan['bundle']+'Contents/Frameworks/Versions/Current').external_attr>>16))
 def test_shared_source_never_supplies_npm_notices(self):
  (self.root/'node_modules').rename(self.root/'owned-modules-hidden')
  with self.assertRaises((ValueError,FileNotFoundError)):self.plan()
 def test_shared_source_never_supplies_desktop_dist(self):
  (self.shared/'dist').mkdir();(self.shared/'dist/build-info.json').write_text(json.dumps(self.identity))
  (self.root/'dist/build-info.json').unlink()
  with self.assertRaises((ValueError,FileNotFoundError)):self.plan()
 def test_dirty_source_is_refused_before_bootstrap_inputs(self):
  self.snapshot.return_value=(self.source,'e'*40,' M README.md')
  with self.assertRaisesRegex(ValueError,'fully committed'):self.plan()
  self.bootstrap.assert_not_called()
 def test_same_fingerprint_cannot_hide_a_changed_source_revision(self):
  self.current.return_value={**self.identity,'sourceRevision':'d'*40}
  with self.assertRaisesRegex(ValueError,'source/build identity'):self.plan()
  self.snapshot.assert_not_called();self.bootstrap.assert_not_called()
 def test_conflicting_installed_undici_notice_is_refused(self):
  (self.root/'node_modules/undici/LICENSE').write_bytes(b'changed installed notice')
  with self.assertRaisesRegex(ValueError,'conflicts'):self.plan()
 def test_missing_second_corresponding_source_cannot_make_complete_omission_index(self):
  self.manifest['sources']=self.manifest['sources'][:1]
  with self.assertRaisesRegex(ValueError,'Both fixed'):self.plan()
if __name__=='__main__':unittest.main()
