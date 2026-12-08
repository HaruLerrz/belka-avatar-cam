"""Meaningful tiny native recipe/patch/safety checks; never instantiate a model."""
import contextlib,hashlib,importlib.util,io,json,pathlib,subprocess,sys,tempfile,unittest
HERE=pathlib.Path(__file__).resolve().parent;REPO=HERE.parents[1]
sys.path.insert(0,str(HERE))
import native_math as m
import native_worker as w
from PIL import Image
class NativeMotionTests(unittest.TestCase):
 def test_expression_controls_keep_sixteen_states_and_original_blink_mapping(self):
  self.assertEqual(m.EXPRESSION_AMOUNTS,(0.,.25,.60,-.30));self.assertEqual(m.EXPRESSION_IDLE_FRAMES,(0,5,2,6))
  for index in range(16):
   p=m.expression_controls(index);self.assertEqual(p['smile'],m.EXPRESSION_AMOUNTS[index//4]);self.assertEqual(p['eyeClosure'],m.EXPRESSION_CLOSURES[index%4])
   for key in ('pitchDegrees','yawDegrees','rollDegrees','eyeballX','eyeballY','wink','eyebrow'):self.assertEqual(p[key],0.)
  for value in (-1,16,True,.5):
   with self.assertRaises(ValueError):m.expression_controls(value)
 def test_expression_delta_is_small_source_relative_official_smile_and_cannot_mix_actions(self):
  class Delta(dict):
   def __getitem__(self,key):return self.get(key,0.)
  d=Delta();self.assertIs(w.apply_smile_expression(d,{'smile':.08}),d);self.assertEqual(len(d),8);self.assertAlmostEqual(d[0,14,1],-.0016);self.assertAlmostEqual(d[0,17,2],.00024);negative=Delta();w.apply_smile_expression(negative,{'smile':-.3});self.assertAlmostEqual(negative[0,14,1],.006);self.assertAlmostEqual(negative[0,17,2],-.0009)
  for control in ({'smile':.601},{'smile':float('nan')},{'smile':-.301},{'smile':.04,'yawDegrees':1},{'smile':.04,'lipExpressionDelta18':[0]*18}):
   with self.assertRaises(ValueError):w.apply_smile_expression(Delta(),control)
 def test_expression_pack_preserves_all_sixteen_states_without_wrong_endpoint_neutral_requirement(self):
  neutral=Image.new('RGBA',(20,12),(80,90,100,255));region={'x':8,'y':4,'width':4,'height':4};frames=[neutral]
  for index in range(1,16):
   image=neutral.copy();image.putpixel((9,5),(80+index,90,100,255));frames.append(image)
  with tempfile.TemporaryDirectory(prefix='belka-expression-pack-')as directory:
   root=pathlib.Path(directory)
   with self.assertRaises(w.NativeDecodedBudgetError):w.pack_expression(root,frames,neutral,region,m,1023)
   self.assertEqual(list(root.iterdir()),[]);clip,decoded=w.pack_expression(root,frames,neutral,region,m,1024);self.assertEqual(decoded,1024);self.assertEqual((clip['frame_count'],clip['columns'],clip['rows']),(16,4,4));atlas=Image.open(root/'expression.png');self.assertEqual(atlas.crop((0,0,4,4)).tobytes(),w.crop_region(neutral,region).tobytes());self.assertEqual(atlas.crop((12,12,16,16)).tobytes(),w.crop_region(frames[15],region).tobytes())
 def test_expression_reuse_checks_v1_sha_layout_and_trusted_idle_before_copying_twelve_cells(self):
  neutral=Image.new('RGBA',(20,12),(80,90,100,255));region={'x':8,'y':4,'width':4,'height':4};idle=Image.new('RGBA',(16,8),(80,90,100,255))
  for index in range(1,7):idle.putpixel((index%4*4+1,index//4*4+1),(80+index,90,100,255))
  atlas=Image.new('RGBA',(16,12))
  for row in range(3):
   for col,index in enumerate(m.EXPRESSION_IDLE_FRAMES):
    cell=idle.crop((index%4*4,index//4*4,index%4*4+4,index//4*4+4))
    if row:cell.putpixel((2,2),(80+row*20,90,100,255))
    atlas.paste(cell,(col*4,row*4))
  with tempfile.TemporaryDirectory(prefix='belka-expression-reuse-')as directory:
   root=pathlib.Path(directory);file=root/'expression.png';atlas.save(file);digest=w.sha(file);loaded,actual=w.load_base_expression(root,file,digest,list(region.values()),idle,region,4,neutral,m);self.assertEqual(loaded.tobytes(),atlas.tobytes());self.assertEqual(actual,region)
   frames=[w.reconstruct_idle(loaded,region,4,i,neutral)for i in range(12)]
   for i in range(4):
    frame=neutral.copy();frame.putpixel((9,5),(60-i,90,100,255));frames.append(frame)
   output=root/'output';output.mkdir();clip,total=w.pack_expression(output,frames,neutral,region,m,1024);packed=Image.open(output/'expression.png');self.assertEqual(packed.crop((0,0,16,12)).tobytes(),atlas.tobytes());self.assertEqual(w.sha(file),digest);self.assertEqual(total,1024)
   with self.assertRaisesRegex(ValueError,'SHA'):w.load_base_expression(root,file,'0'*64,list(region.values()),idle,region,4,neutral,m)
   atlas.putpixel((5,1),(1,2,3,255));atlas.save(file)
   with self.assertRaisesRegex(ValueError,'blink row'):w.load_base_expression(root,file,w.sha(file),list(region.values()),idle,region,4,neutral,m)
   with self.assertRaisesRegex(ValueError,'inside'):w.load_base_expression(root,file,w.sha(file),[0,0,4,4],idle,region,4,neutral,m)
 def test_baked_profile_adds_shared_lip_components_once_without_loosening_idle_mix_guards(self):
  class Delta(dict):
   def __getitem__(self,key):return self.get(key,0.)
  for level,bias in [(1,.25),(2,.60),(3,-.30)]:self.assertEqual(m.expression_profile_bias(level),bias)
  for bad in (0,4,True,.5):
   with self.assertRaises(ValueError):m.expression_profile_bias(bad)
  p=m.zero();p['lipExpressionDelta18']=[.002]*18;d=Delta();w.apply_lip_expression(d,p);w.apply_profile_expression(d,p,-.3);self.assertAlmostEqual(d[0,14,1],.008);self.assertAlmostEqual(d[0,17,2],.0011)
  head=m.look_control_controls(10);d=Delta();w.apply_profile_expression(d,head,-.3);self.assertAlmostEqual(d[0,14,1],.006)
  explicit=dict(head,smile=-.3)
  with self.assertRaises(ValueError):w.apply_smile_expression(Delta(),explicit)
  for bias,control,target in [(.1,m.zero(),None),(-.31,m.zero(),None),(-.3,dict(m.zero(),lipPursing=1),None),(-.3,dict(m.zero(),smile=.25),None),(-.3,m.zero(),.10)]:
   with self.assertRaises(ValueError):w.apply_profile_expression(Delta(),control,bias,target)
 def test_progress_wire_survives_legacy_windows_stdout_encoding(self):
  expected='輕量製作使用 相容顯示卡（NVIDIA GeForce RTX 2080 Super with Max-Q Design）／顯示器™ 🖥'
  buffer=io.BytesIO();stream=io.TextIOWrapper(buffer,encoding='cp950',errors='strict')
  with contextlib.redirect_stdout(stream):w.emit('progress',stage='light-device',message=expected,progress=.01)
  stream.flush();wire=buffer.getvalue();self.assertTrue(all(b<128 for b in wire));self.assertEqual(json.loads(wire.decode('utf-8'))['message'],expected)
  self.assertNotIn('\ufffd',wire.decode('utf-8'));stream.detach()
 def test_look_grid_has_fourteen_real_noncenter_states_and_two_exact_anchors(self):
  self.assertEqual((m.LOOK_CONTROL_FRAMES,m.LOOK_CONTROL_FPS),(16,12));self.assertEqual(m.look_control_controls(0),m.zero());self.assertEqual(m.look_control_controls(15),m.zero())
  points=m.LOOK_CONTROL_POINTS[1:15];self.assertEqual(len(set(points)),14);self.assertNotIn((0.,0.),points)
  grid=m.look_control_grid()
  for row,y in enumerate(grid['y']):
   for column,x in enumerate(grid['x']):
    i=grid['frame_indices'][row][column];self.assertEqual(m.LOOK_CONTROL_POINTS[i],(x,y));p=m.look_control_controls(i)
    self.assertEqual(p['pitchDegrees'],y*2);self.assertEqual(p['yawDegrees'],x*3);self.assertEqual(p['eyeballX'],-x*14)
    for key in ('eyeballY','eyeClosure','smile','wink','eyebrow','rollDegrees'):self.assertEqual(p[key],0.)
  self.assertEqual(m.look_control_controls(7)['yawDegrees'],-1.5);self.assertEqual(m.look_control_controls(8)['yawDegrees'],1.5)
  for i in (-1,16,True,1.5):
   with self.assertRaises(ValueError):m.look_control_controls(i)
 def test_base_neutral_is_native_opaque_hash_bound_and_inside_input_root(self):
  with tempfile.TemporaryDirectory(prefix='belka-look-neutral-') as directory:
   root=pathlib.Path(directory).resolve();self.assertEqual(root.parent,pathlib.Path(tempfile.gettempdir()).resolve());input_root=root/'input';input_root.mkdir();image=Image.new('RGBA',(1280,720),(11,22,33,255));file=input_root/'neutral.png';image.save(file);digest=w.rgba_hash(image)
   self.assertEqual(w.load_base_neutral(input_root,file,digest).tobytes(),image.tobytes())
   with self.assertRaisesRegex(ValueError,'RGBA binding'):w.load_base_neutral(input_root,file,'0'*64)
   with self.assertRaisesRegex(ValueError,'within owned root'):w.load_base_neutral(input_root,root/'outside.png',digest)
   image.putpixel((0,0),(11,22,33,0));image.save(file)
   with self.assertRaisesRegex(ValueError,'RGBA binding'):w.load_base_neutral(input_root,file,w.rgba_hash(image))
   Image.new('RGB',(320,180)).save(file)
   with self.assertRaisesRegex(ValueError,'native1280x720'):w.load_base_neutral(input_root,file,digest)
 def test_look_atlas_sixteen_cells_keep_original_neutral_and_exact_center_resources(self):
  neutral=Image.new('RGBA',(20,12),(80,90,100,255));frames=[neutral]
  for i in range(1,15):
   frame=neutral.copy();frame.paste((i,20,30,255),(8,4,12,8));frames.append(frame)
  frames.append(neutral)
  with tempfile.TemporaryDirectory(prefix='belka-look-atlas-') as directory:
   clip,decoded=w.pack_clip(pathlib.Path(directory),'look-control',frames,12,neutral,m);self.assertEqual((clip['frame_count'],clip['fps'],clip['columns'],clip['rows']),(16,12,4,4));self.assertEqual(decoded,4*4*4*4*4)
   atlas=Image.open(pathlib.Path(directory)/'look-control.png');self.assertEqual(atlas.crop((0,0,4,4)).tobytes(),w.crop_region(neutral,clip['region']).tobytes());self.assertEqual(atlas.crop((12,12,16,16)).tobytes(),w.crop_region(neutral,clip['region']).tobytes());self.assertEqual(len({frame.tobytes() for frame in frames}),15)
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
  template=w.load_speech_template(m);controls=[m.speaking_controls(i,'a'*64,.012,template)for i in range(49)]
  for p in controls:
   for key in ('pitchDegrees','yawDegrees','rollDegrees','eyeballX','eyeballY','eyeClosure','smile','wink','eyebrow','lipPouting','lipPursing','lipCloseOpen'):self.assertEqual(p[key],0.)
   self.assertNotIn('lipTargetRatio',p);self.assertLessEqual(max(map(abs,p['lipExpressionDelta18'])),.08*.65)
  for i in (0,12,24,36,48):self.assertFalse(any(controls[i]['lipExpressionDelta18']))
  self.assertGreater(len({tuple(p['lipExpressionDelta18'])for p in controls}),15)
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
 def test_exact_cell_layout_removes_only_unused_padding_and_keeps_fixed_control_grids(self):
  self.assertEqual(w.atlas_layout('idle',8,556,554,m),(2,4))
  self.assertEqual(w.atlas_layout('nod',17,556,554,m),(1,17))
  for name,count,expected in [('speaking',49,(7,7)),('look-control',16,(4,4)),('look-camera',16,(4,4))]:self.assertEqual(w.atlas_layout(name,count,100,80,m),expected)
  # A full-width action must select the tall layout rather than exceed16384.
  self.assertEqual(w.atlas_layout('nod',17,1280,720,m),(1,17))
  self.assertEqual(17*556*554*4,20945632);self.assertLess(17*556*554*4,20*556*554*4)
 def test_native_remaining_budget_rejects_before_allocating_or_writing_an_atlas(self):
  neutral=Image.new('RGBA',(20,12),(80,90,100,255));changed=neutral.copy();changed.paste((0,10,20,255),(8,4,12,8));frames=[neutral]+[changed]*15+[neutral]
  with tempfile.TemporaryDirectory(prefix='belka-native-remaining-')as directory:
   out=pathlib.Path(directory)
   with self.assertRaisesRegex(w.NativeDecodedBudgetError,'clip=nod requiredBytes=1088 availableBytes=1087'):w.pack_clip(out,'nod',frames,8,neutral,m,remaining_decoded=1087)
   self.assertEqual(list(out.iterdir()),[])
   clip,decoded=w.pack_clip(out,'nod',frames,8,neutral,m,remaining_decoded=1088);self.assertEqual(decoded,1088);self.assertEqual(clip['columns']*clip['rows'],17)
 def test_complete_decode_preflight_includes_every_clip_and_layer_background_without_inference(self):
  from types import SimpleNamespace
  import numpy as np
  source=Image.new('RGB',(1280,720));mask=np.zeros((720,1280,1),dtype=np.float32);mask[120:320,500:700]=1
  renderer=SimpleNamespace(source=source,original=np.zeros((720,1280,3),dtype=np.uint8),mask_orig=mask,geometry={'outputViewport':[0,0,1280,720]})
  eyes=Image.new('L',(1280,720));eyes.paste(255,(540,180,650,200));mouth=Image.new('L',(1280,720));mouth.paste(255,(560,240,620,280))
  plan=w.full_decoded_plan(renderer,eyes,mouth,m,True,True,1280*720*4);self.assertTrue(plan['fits']);self.assertTrue(plan['beforeFirstNeuralFrame']);self.assertEqual(plan['reservedLayerBytes'],3686400);self.assertEqual(len(plan['clips']),7);self.assertEqual(plan['requiredUpperBoundBytes'],3*3686400+sum(c['decodedUpperBoundBytes']for c in plan['clips']))
  renderer.mask_orig=np.repeat(renderer.mask_orig,3,axis=2);self.assertEqual(w.full_decoded_plan(renderer,eyes,mouth,m,True,True,3686400),plan)
  renderer.mask_orig[:]=1;oversized=w.full_decoded_plan(renderer,eyes,mouth,m,True,True,3686400);self.assertFalse(oversized['fits']);self.assertEqual(oversized['limitBytes'],96*1024*1024)
  with self.assertRaisesRegex(ValueError,'reserve'):w.full_decoded_plan(renderer,eyes,mouth,m,True,True,96*1024*1024)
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
 def test_speaking_v4_uses_four_distinct_contiguous_public_phrases_not_one_scalar_curve(self):
  import numpy as np
  template=w.load_speech_template(m);self.assertEqual(m.SPEAKING_VERSION,'lp-speaking-phrases-v4');self.assertEqual(len(template['samples']),65)
  rows=[m.speaking_controls(i,'a'*64,.005,template)for i in range(49)]
  for p in rows:
   self.assertFalse(p['audioSynchronized']);self.assertEqual(p['speakingVersion'],m.SPEAKING_VERSION);self.assertEqual(len(w.lip_expression_values(p)),18)
   self.assertTrue(all(p[k]==0 for k in ('lipPouting','lipPursing','lipCloseOpen')))
  self.assertEqual([rows[i]['phraseEnvelope']for i in (0,12,24,36,48)],[0.]*5)
  sequences=[tuple(tuple(rows[start+i]['lipExpressionDelta18'])for i in range(13))for start in (0,12,24,36)]
  self.assertEqual(len(set(sequences)),4);self.assertTrue(all(any(any(v)for v in phrase)for phrase in sequences))
  # Rank>=3 is a bounded control diagnostic only, never a naturalness or viseme claim.
  controls=np.array([p['lipExpressionDelta18']for p in rows]);self.assertGreaterEqual(np.linalg.matrix_rank(controls,tol=1e-5),3)
  other=[m.speaking_controls(i,'b'*64,.02,template)for i in range(49)];self.assertEqual(rows,other)
  with self.assertRaises(ValueError):m.speaking_controls(True,'a'*64,.005,template)
  with self.assertRaises(ValueError):m.speaking_controls(2,'bad',.005,template)
 def test_public_lip_motion_template_rejects_metadata_drift_nonfinite_and_extra_commands(self):
  import copy
  good=w.load_speech_template(m)
  for mutate in (lambda v:v.update(extra='command'),lambda v:v['source'].update(license='unknown'),lambda v:v['sampling'].update(frame_count=38),lambda v:v.update(gain=True),lambda v:v['samples'][2].__setitem__(3,.081),lambda v:v['samples'][2].__setitem__(3,float('nan')),lambda v:v['samples'][0].__setitem__(0,.001),lambda v:v.update(lip_indices=[0,1,2,3,4,5])):
   bad=copy.deepcopy(good);mutate(bad)
   with self.assertRaises(ValueError):m.validate_speech_template(bad)
  with tempfile.TemporaryDirectory(prefix='belka-template-')as directory:
   from unittest import mock
   file=pathlib.Path(directory)/'speech-motion-v4.json';file.write_bytes((HERE/'speech-motion-v4.json').read_bytes()+b' ')
   with mock.patch.object(w,'MODULE_ROOT',pathlib.Path(directory)):
    with self.assertRaisesRegex(ValueError,'SHA/bytes'):w.load_speech_template(m)
 def test_relative_lip18_is_local_source_preserving_and_cannot_mix_other_motion(self):
  import numpy as np
  source=np.arange(63,dtype=np.float32).reshape(1,21,3)/100;before=source.tobytes();zero=source.copy();self.assertIs(w.apply_lip_expression(zero,{}),zero);self.assertEqual(zero.tobytes(),before)
  values=[.001*(i+1)for i in range(18)];p={'lipExpressionDelta18':values};changed=w.apply_lip_expression(source.copy(),p)
  self.assertEqual({int(row[1])for row in np.argwhere(source!=changed)},set(m.SPEECH_LIP_INDICES));self.assertEqual(source.tobytes(),before)
  for bad in ({'lipExpressionDelta18':values[:-1]},{'lipExpressionDelta18':[float('nan')]*18},{'lipExpressionDelta18':[True]*18},{'lipExpressionDelta18':[.081]*18},dict(p,yawDegrees=1),dict(p,eyeClosure=.1),dict(p,smile=.1),dict(p,lipPursing=1),dict(p,lipTargetRatio=.03)):
   with self.assertRaises(ValueError):w.apply_lip_expression(source.copy(),bad)
  with self.assertRaises(ValueError):w.validate_lip_target(p,.005,.03,.08)
 def test_official_mouth_shape_edits_preserve_source_and_legacy_zero_bytes(self):
  import numpy as np
  source=np.arange(63,dtype=np.float32).reshape(1,21,3)/100;before=source.tobytes();zero=source.copy();self.assertIs(w.apply_lip_shape(zero,{}),zero);self.assertEqual(zero.tobytes(),before)
  changed=w.apply_lip_shape(source.copy(),{'lipPouting':.04,'lipPursing':8.,'lipCloseOpen':-8.});self.assertEqual(source.tobytes(),before)
  self.assertEqual({tuple(x)for x in np.argwhere(changed!=source)},{(0,19,0),(0,14,1),(0,3,1),(0,7,1),(0,17,2),(0,19,1),(0,19,2),(0,17,1)})
  for bad in ({'lipPouting':.061},{'lipPursing':12.1},{'lipCloseOpen':-8.1},{'lipPouting':True},{'lipPursing':float('nan')},{'lipPouting':.01,'yawDegrees':1},{'lipPursing':1,'smile':.1}):
   with self.assertRaises(ValueError):w.apply_lip_shape(source.copy(),bad)
 def test_speaking_atlas_has_fortynine_cells_and_exact_original_neutral_anchors(self):
  neutral=Image.new('RGBA',(24,16),(80,90,100,255));frames=[neutral]
  for i in range(1,48):
   frame=neutral.copy();frame.paste((i,20,30,255),(8,6,12,10));frames.append(frame)
  frames.append(neutral)
  with tempfile.TemporaryDirectory(prefix='belka-speaking-atlas-')as directory:
   out=pathlib.Path(directory);clip,decoded=w.pack_clip(out,'speaking',frames,12,neutral,m);self.assertEqual((clip['frame_count'],clip['fps'],clip['columns'],clip['rows']),(49,12,7,7));atlas=Image.open(out/'speaking.png');anchor=w.crop_region(neutral,clip['region']);self.assertEqual(decoded,49*4*4*4)
   self.assertEqual(atlas.crop((0,0,4,4)).tobytes(),anchor.tobytes());self.assertEqual(atlas.crop((24,24,28,28)).tobytes(),anchor.tobytes());self.assertEqual(clip['neutral_frame_sha256'],w.rgba_hash(anchor))
 def test_camera_gaze_keeps_identical_head_controls_and_removes_only_added_eye_direction(self):
  self.assertEqual(m.LOOK_GAZE_VERSION,'lp-look-camera-v1')
  for i in range(16):
   follow=m.look_control_controls(i);camera=m.look_camera_controls(i)
   self.assertEqual(camera['eyeballX'],0.);self.assertEqual(camera['eyeballY'],0.)
   for key in follow:
    if key not in ('eyeballX','eyeballY'):self.assertEqual(camera[key],follow[key])
  for i in (-1,16,True):
   with self.assertRaises(ValueError):m.look_camera_controls(i)
 def test_camera_base_head_atlas_is_sha_region_opaque_and_neutral_endpoint_bound(self):
  with tempfile.TemporaryDirectory(prefix='belka-camera-base-')as directory:
   root=pathlib.Path(directory).resolve();neutral=Image.new('RGBA',(1280,720),(80,90,100,255));region=[500,200,200,160];atlas=Image.new('RGBA',(800,640),(80,90,100,255));file=root/'head.png';atlas.save(file)
   head,r=w.load_base_look(root,file,hashlib.sha256(file.read_bytes()).hexdigest(),region,neutral);self.assertEqual(r,{'x':500,'y':200,'width':200,'height':160});self.assertEqual(w.reconstruct_head(head,r,6,neutral).tobytes(),neutral.tobytes())
   with self.assertRaisesRegex(ValueError,'SHA'):w.load_base_look(root,file,'0'*64,region,neutral)
   with self.assertRaisesRegex(ValueError,'outside native'):w.validate_head_region([1200,0,200,100])
   for bad in ([0,0,True,10],[0,0,0,10],[0,0,10]):
    with self.assertRaises(ValueError):w.validate_head_region(bad)
   atlas.putpixel((0,0),(10,20,30,255));atlas.save(file)
   with self.assertRaisesRegex(ValueError,'endpoints'):w.load_base_look(root,file,hashlib.sha256(file.read_bytes()).hexdigest(),region,neutral)
   atlas.putpixel((0,0),(80,90,100,255));atlas.putpixel((300,100),(80,90,100,0));atlas.save(file)
   with self.assertRaisesRegex(ValueError,'opaque'):w.load_base_look(root,file,hashlib.sha256(file.read_bytes()).hexdigest(),region,neutral)
 def test_eye_region_caps_refuse_fullface_and_outside_head_before_allocating_atlas(self):
  eyes=Image.new('L',(1280,720));eyes.paste(255,(500,200,650,230));head={'x':400,'y':0,'width':500,'height':470};r=w.eye_overlay_region(eyes,head,m);self.assertEqual(r,{'x':500,'y':200,'width':150,'height':30});self.assertLess(r['width']*r['height']*16*4,4*1024*1024)
  with self.assertRaisesRegex(ValueError,'inside'):w.eye_overlay_region(eyes,{'x':500,'y':200,'width':100,'height':100},m)
  eyes.paste(255,(300,200,800,230))
  with self.assertRaisesRegex(ValueError,'budget'):w.eye_overlay_region(eyes,head,m)
 def test_eye_overlay_atlas_encodes_only_eyes_even_when_base_head_moves_elsewhere(self):
  neutral=Image.new('RGBA',(24,16),(80,90,100,255));frames=[neutral]
  for i in range(1,15):
   head=neutral.copy();head.paste((i,11,22,255),(0,0,24,4));eyes=head.copy();eyes.paste((30,i,40,255),(8,6,12,10));frames.append(eyes)
  frames.append(neutral);region={'x':8,'y':6,'width':4,'height':4}
  with tempfile.TemporaryDirectory(prefix='belka-camera-atlas-')as directory:
   out=pathlib.Path(directory);clip,decoded=w.pack_clip(out,'look-camera',frames,12,neutral,m,region_override=region);self.assertEqual((clip['columns'],clip['rows']),(4,4));self.assertEqual(decoded,16*4*4*4);atlas=Image.open(out/'look-camera.png');self.assertEqual(atlas.size,(16,16));self.assertEqual(clip['region'],region)
   self.assertEqual(atlas.crop((0,0,4,4)).tobytes(),w.crop_region(neutral,region).tobytes());self.assertEqual(atlas.crop((12,12,16,16)).tobytes(),w.crop_region(neutral,region).tobytes())
   with self.assertRaisesRegex(ValueError,'only'):w.pack_clip(out,'look-control',frames,12,neutral,m,region_override=region)
if __name__=='__main__':unittest.main()
