"""Meaningful tiny native recipe/patch/safety checks; never instantiate a model."""
import hashlib,importlib.util,json,pathlib,subprocess,sys,tempfile,unittest
HERE=pathlib.Path(__file__).resolve().parent;REPO=HERE.parents[1]
sys.path.insert(0,str(HERE))
import native_math as m
import native_worker as w
from PIL import Image
class NativeMotionTests(unittest.TestCase):
 def test_default_neural_anchor_avoids_source_reconstruction_switch(self):
  source=Image.new('RGBA',(8,8),(10,20,30,255));neural=Image.new('RGBA',(8,8),(12,23,28,255))
  self.assertIs(w.select_neutral_anchor(source,neural),neural);self.assertIs(w.select_neutral_anchor(source,neural,'source'),source)
  with self.assertRaises(ValueError):w.select_neutral_anchor(source,neural,'automatic')
 def test_subject_relative_direction_has_consistent_separate_signs(self):
  left=m.action_controls('look-left',8);right=m.action_controls('look-right',8)
  self.assertEqual((left['yawDegrees'],left['eyeballX']),(-3.,14.));self.assertEqual((right['yawDegrees'],right['eyeballX']),(3.,-14.))
  for action in ('nod','look-left','look-right'):
   self.assertEqual(m.action_controls(action,0),m.zero());self.assertEqual(m.action_controls(action,16),m.zero())
 def test_idle_is_eight_states_not_baked_blink_clock(self):
  self.assertEqual(m.IDLE_FRAMES,8);self.assertEqual(m.IDLE_FPS,12)
  self.assertEqual(m.idle_controls(0),m.idle_controls(7));self.assertEqual(m.idle_controls(1)['eyeClosure'],.85)
  self.assertEqual(m.idle_controls(2)['eyeClosure'],.531)
  self.assertEqual(m.idle_controls(5)['eyeClosure'],.25);self.assertEqual(m.idle_controls(6)['eyeClosure'],.7)
  for i in (3,4):self.assertLessEqual(abs(m.idle_controls(i)['yawDegrees']),.5)
 def test_speaking_has_no_automatic_head_eye_smile_or_blink(self):
  baseline=.012;controls=[m.speaking_controls(i,'a'*64,baseline) for i in range(49)]
  for p in controls:
   for key in ('pitchDegrees','yawDegrees','rollDegrees','eyeballX','eyeballY','eyeClosure','smile','wink','eyebrow'):self.assertEqual(p[key],0.)
   self.assertGreaterEqual(p['lipTargetRatio'],baseline);self.assertLessEqual(p['lipTargetRatio'],.102)
  self.assertEqual(controls[0]['lipTargetRatio'],baseline);self.assertEqual(controls[-1]['lipTargetRatio'],baseline)
  self.assertGreater(len({p['lipTargetRatio'] for p in controls}),8)
 def test_photo_peak_is_bound_and_invalid_photos_rejected(self):
  self.assertEqual(m.photo_lip_peak(.08),.14);self.assertAlmostEqual(m.photo_lip_peak(.01),.10)
  for value in (-.1,.081,float('nan')):
   with self.assertRaises(ValueError):m.photo_lip_peak(value)
 def test_local_compositing_preserves_every_other_pixel(self):
  neutral=Image.new('RGBA',(20,12),(80,90,100,255));neural=Image.new('RGBA',(20,12),(200,180,10,255));mask=Image.new('L',(20,12));mask.paste(128,(8,4,12,8))
  result=w.composite_local(neural,neutral,mask)
  self.assertEqual(result.getpixel((0,0)),neutral.getpixel((0,0)));self.assertNotEqual(result.getpixel((9,5)),neutral.getpixel((9,5)))
  self.assertEqual(w.changed_region(neutral,[result]),{'x':8,'y':4,'width':4,'height':4})
 def test_patch_grid_reconstructs_frames_and_exact_endpoints_padding(self):
  neutral=Image.new('RGBA',(20,12),(80,90,100,255));changed=neutral.copy();changed.paste((0,10,20,255),(8,4,12,8));frames=[neutral]+[changed]*15+[neutral]
  with tempfile.TemporaryDirectory(prefix='belka-native-tiny-') as directory:
   out=pathlib.Path(directory);clip,decoded=w.pack_clip(out,'nod',frames,8,neutral,m);self.assertLess(decoded,20*12*4*17)
   atlas=Image.open(out/'nod.png');r=clip['region'];self.assertEqual(r,{'x':8,'y':4,'width':4,'height':4})
   self.assertEqual(clip['neutral_frame_sha256'],w.rgba_hash(w.crop_region(neutral,r)))
   for i in range(clip['columns']*clip['rows']):
    x=(i%clip['columns'])*4;y=(i//clip['columns'])*4;patch=atlas.crop((x,y,x+4,y+4));reconstructed=neutral.copy();reconstructed.paste(patch,(8,4))
    expected=frames[i] if i<len(frames) else neutral;self.assertEqual(reconstructed.tobytes(),expected.tobytes())
 def test_no_changed_pixels_rejected(self):
  neutral=Image.new('RGBA',(8,8),(0,0,0,255))
  with self.assertRaisesRegex(ValueError,'no actual changed'):w.changed_region(neutral,[neutral])
 def test_atlas_budget_rejected_before_large_allocation(self):
  from types import SimpleNamespace
  neutral=Image.new('RGBA',(20,12),(80,90,100,255));changed=neutral.copy();changed.paste((0,0,0,255),(8,4,12,8))
  with tempfile.TemporaryDirectory(prefix='belka-native-bound-') as directory:
   with self.assertRaisesRegex(ValueError,'atlas pixel bound'):w.pack_clip(pathlib.Path(directory),'nod',[neutral,changed,neutral],8,neutral,SimpleNamespace(ATLAS_PIXELS_LIMIT=1,PNG_BYTES_LIMIT=32*1024*1024))
   self.assertEqual(list(pathlib.Path(directory).iterdir()),[])
 def test_calibration_larger_target_never_relaxes_normal_generation(self):
  control=m.zero();w.validate_lip_target(control,.004,.044,.044)
  with self.assertRaises(ValueError):w.validate_lip_target(control,.004,.13,.044)
  w.validate_lip_target(control,.004,.13,.044,calibration=True)
  for target in (.201,float('nan'),-.01):
   with self.assertRaises(ValueError):w.validate_lip_target(control,.004,target,.044,calibration=True)
  control['eyeClosure']=.1
  with self.assertRaises(ValueError):w.validate_lip_target(control,.004,.13,.044,calibration=True)
 def test_source_id_and_sha_follow_bundle_schema_before_models(self):
  w.validate_source_binding('photo-valid_01.test','a'*64)
  for invalid in ('photo:invalid','../photo','x'*129,''):
   with self.assertRaises(ValueError):w.validate_source_binding(invalid,'a'*64)
  with self.assertRaises(ValueError):w.validate_source_binding('photo-valid','A'*64)
 def test_math_and_immutable_core_pins_match(self):
  self.assertEqual(hashlib.sha256((HERE/'native_math.py').read_bytes()).hexdigest(),w.NATIVE_MATH_SHA256)
  for name,pin in w.CORE_PINS.items():self.assertEqual(hashlib.sha256((REPO/'tools/offline-neutral-motion'/name).read_bytes()).hexdigest(),pin)
 def test_changed_app_math_is_refused_before_execution(self):
  with tempfile.TemporaryDirectory(prefix='belka-native-untrusted-') as directory:
   root=pathlib.Path(directory);(root/'native_worker.py').write_bytes((HERE/'native_worker.py').read_bytes());(root/'native_math.py').write_text('raise RuntimeError('+repr('UNTRUSTED_MATH_EXECUTED')+')')
   result=subprocess.run([sys.executable,'-I','-B','-c',"import sys;sys.path.insert(0,sys.argv[1]);import native_worker;native_worker.load_math()",str(root)],capture_output=True,text=True,encoding='utf8',timeout=15)
   self.assertNotEqual(result.returncode,0);self.assertIn('Fixed native math SHA differs',result.stderr);self.assertNotIn('UNTRUSTED_MATH_EXECUTED',result.stderr)
 def test_changed_core_and_unknown_cli_fail_without_output(self):
  with tempfile.TemporaryDirectory(prefix='belka-native-safety-') as directory:
   root=pathlib.Path(directory);core=root/'core';core.mkdir();(core/'bank.py').write_text('changed')
   argv=[]
   for key,value in {'core-root':core,'source-root':root/'source','source-receipt':root/'source-receipt.json','models-root':root/'models','models-receipt':root/'models-receipt.json','input-root':root/'input','image':root/'input/source.png','landmarks':root/'input/landmarks.json','output-root':root,'output':root/'output','source-id':'tiny','source-sha256':'a'*64,'device':'cpu'}.items():argv+=['--'+key,str(value)]
   result=subprocess.run([sys.executable,'-I','-B',str(HERE/'native_worker.py'),*argv],capture_output=True,text=True,encoding='utf8',timeout=15)
   self.assertNotEqual(result.returncode,0);self.assertIn('Verified runtime core changed',result.stdout);self.assertFalse((root/'output').exists())
   result=subprocess.run([sys.executable,'-I','-B',str(HERE/'native_worker.py'),*argv,'--camera-device','0'],capture_output=True,text=True,encoding='utf8',timeout=15)
   self.assertNotEqual(result.returncode,0);self.assertIn('unrecognized arguments',result.stderr);self.assertFalse((root/'output').exists())
if __name__=='__main__':unittest.main()
