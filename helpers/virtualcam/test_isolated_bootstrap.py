"""Only stdlib simulation: does not import NumPy or open a camera."""
import json,os,subprocess,sys,tempfile,unittest
from pathlib import Path
from frame_protocol import encode_stop
ROOT=Path(__file__).resolve().parent
SESSION='12345678-1234-4234-8234-123456789abc'
class IsolatedBootstrapTests(unittest.TestCase):
 def fixture(self):
  temp=tempfile.TemporaryDirectory(prefix='belka-mac-helper-test-');root=Path(temp.name).resolve()
  self.assertEqual(root.parent,Path(tempfile.gettempdir()).resolve());self.addCleanup(temp.cleanup)
  trusted=root/'trusted';trusted.mkdir();cwd=root/'untrusted';cwd.mkdir()
  for name in ['virtualcam_helper.py','frame_protocol.py']:(trusted/name).write_bytes((ROOT/name).read_bytes())
  return trusted,cwd
 def run_helper(self,trusted,cwd):
  env=dict(os.environ,PYTHONPATH=str(cwd));return subprocess.run([sys.executable,'-I','-B','-u','-X','utf8',str(trusted/'virtualcam_helper.py'),'--session',SESSION,'--width','2','--height','2','--simulate'],input=encode_stop(SESSION),cwd=cwd,env=env,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=8,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
 def test_isolated_helper_loads_only_bound_sibling_not_cwd_or_pythonpath(self):
  trusted,cwd=self.fixture();(cwd/'frame_protocol.py').write_text("raise RuntimeError('untrusted import')",encoding='utf-8')
  r=self.run_helper(trusted,cwd);self.assertEqual(r.returncode,0,r.stderr.decode());rows=[json.loads(x) for x in r.stdout.splitlines()];self.assertTrue(any(x['event']=='device_opened' for x in rows));self.assertTrue(all(x['evidence']=='simulated' for x in rows));self.assertNotIn(b'untrusted import',r.stderr)
 def test_changed_protocol_refuses_before_camera_or_numpy_initialization(self):
  trusted,cwd=self.fixture();(trusted/'frame_protocol.py').write_bytes((trusted/'frame_protocol.py').read_bytes()+b'\n#changed\n');r=self.run_helper(trusted,cwd);self.assertNotEqual(r.returncode,0);self.assertIn(b'SHA-256 mismatch',r.stderr);self.assertEqual(r.stdout,b'')
 def test_missing_protocol_refuses_before_any_device_receipt(self):
  trusted,cwd=self.fixture();(trusted/'frame_protocol.py').unlink();r=self.run_helper(trusted,cwd);self.assertNotEqual(r.returncode,0);self.assertEqual(r.stdout,b'')
if __name__=='__main__':unittest.main()
