"""Pure full-chain geometry/budget tests; no neural models or downloads."""
import importlib.util,pathlib,sys,tempfile,unittest
from unittest.mock import patch
import numpy as np
spec=importlib.util.spec_from_file_location('full_chain_common',pathlib.Path(__file__).with_name('full-chain-common.py'));c=importlib.util.module_from_spec(spec);spec.loader.exec_module(c)
class FullChainMathTests(unittest.TestCase):
 def info(self):return {'pitch':np.zeros((1,1),dtype=np.float32),'yaw':np.zeros((1,1),dtype=np.float32),'roll':np.zeros((1,1),dtype=np.float32),'kp':np.zeros((1,21,3),dtype=np.float32),'exp':np.zeros((1,21,3),dtype=np.float32),'scale':np.ones((1,1),dtype=np.float32),'t':np.array([[.03,-.04,.25]],dtype=np.float32)}
 def test_zero_rotation_identity_and_positive_yaw_convention(self):
  np.testing.assert_allclose(c.rotation(np,[[0]],[[0]],[[0]])[0],np.eye(3),atol=1e-7)
  value=np.array([[0.,0.,1.]],dtype=np.float32)@c.rotation(np,[[0]],[[90]],[[0]])[0]
  np.testing.assert_allclose(value,[[1.,0.,0.]],atol=1e-6)
  r=c.rotation(np,[[13]],[[-7]],[[3]])[0];np.testing.assert_allclose(r@r.T,np.eye(3),atol=2e-7);self.assertAlmostEqual(float(np.linalg.det(r)),1.,places=6)
 def test_source_and_driving_keep_the_existing_distinct_z_translation(self):
  info=self.info();source=c.keypoints(np,info);driven=c.keypoints(np,info,c.CASES[0])
  np.testing.assert_allclose(source[0,0],[.03,-.04,0]);np.testing.assert_allclose(driven[0,0],[.03,-.04,.25])
 def test_eye_gaze_only_changes_its_two_latent_coordinates(self):
  info=self.info();base=c.keypoints(np,info,c.CASES[0]);case=dict(c.CASES[0],eyeballX=14.);diff=c.keypoints(np,info,case)-base
  self.assertEqual(np.count_nonzero(diff),2);self.assertAlmostEqual(float(diff[0,11,0]),.0098,places=7);self.assertAlmostEqual(float(diff[0,15,0]),.014,places=7)
 def test_motion_logits_are_refined_without_torch(self):
  raw={key:np.zeros((1,66),dtype=np.float32) for key in ('pitch','yaw','roll')};raw.update(kp=np.arange(63,dtype=np.float32)[None],exp=np.zeros((1,63),dtype=np.float32),t=np.zeros((1,3),dtype=np.float32),scale=np.ones((1,1),dtype=np.float32))
  info=c.refine_motion(np,raw)
  self.assertEqual(info['kp'].shape,(1,21,3));np.testing.assert_allclose(info['pitch'],[[0]],atol=2e-5);self.assertEqual(info['kp'][0,20,2],62)
 def test_byte_guard_refuses_growth_and_outside_path_before_write(self):
  with tempfile.TemporaryDirectory(prefix='belka-fullchain-tiny-') as directory:
   root=pathlib.Path(directory).resolve();self.assertEqual(root.parent,pathlib.Path(tempfile.gettempdir()).resolve());self.assertTrue(root.name.startswith('belka-fullchain-tiny-'));folder=root/'proof';folder.mkdir()
   with patch.object(c,'PROOFS',root):
    budget=c.Budget(folder);base=budget.used()
    with patch.object(c,'MAX_BYTES',base+32):
     budget.write(folder/'exact.bin',bytes(32),reserve=0)
     with self.assertRaises(ValueError):budget.write(folder/'too-large.bin',b'x',reserve=0)
     self.assertFalse((folder/'too-large.bin').exists())
     with self.assertRaises(ValueError):budget.write(root/'outside.bin',b'x',reserve=0)
     self.assertFalse((root/'outside.bin').exists())
 def test_shape_mismatch_never_produces_fake_error_metric(self):
  with self.assertRaises(ValueError):c.metrics(np,np.zeros((1,2)),np.zeros((2,1)))
 def test_generated_graph_retirement_rejects_changed_and_shared_files(self):
  import hashlib,os
  spec=importlib.util.spec_from_file_location('full_chain_storage',pathlib.Path(__file__).with_name('full-chain-fp16-storage.py'));storage=importlib.util.module_from_spec(spec);spec.loader.exec_module(storage)
  with tempfile.TemporaryDirectory(prefix='belka-fullchain-retire-') as directory:
   root=pathlib.Path(directory).resolve();self.assertEqual(root.parent,pathlib.Path(tempfile.gettempdir()).resolve());self.assertTrue(root.name.startswith('belka-fullchain-retire-'));folder=root/'proof';folder.mkdir();graph=folder/'tiny.onnx';graph.write_bytes(b'oldgraph');original=hashlib.sha256(b'oldgraph').hexdigest()
   with patch.object(c,'PROOFS',root):
    budget=c.Budget(folder)
    with self.assertRaises(ValueError):storage.replace_owned(graph,b'new','0'*64,8,budget)
    self.assertEqual(graph.read_bytes(),b'oldgraph')
    alias=folder/'unowned-alias.bin';os.link(graph,alias)
    with self.assertRaises(ValueError):storage.replace_owned(graph,b'new',original,8,budget)
    self.assertEqual(alias.read_bytes(),b'oldgraph');alias.unlink()
    storage.replace_owned(graph,b'newgraph',original,8,budget);self.assertEqual(graph.read_bytes(),b'newgraph');self.assertEqual([x.name for x in folder.iterdir()],['tiny.onnx'])
 def test_helpers_do_not_import_torch(self):self.assertFalse(any(name=='torch' or name.startswith('torch.') for name in sys.modules))
if __name__=='__main__':unittest.main()
