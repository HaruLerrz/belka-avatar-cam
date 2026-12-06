"""Tiny manifest/path/provider/control tests. No real model, GPU or network calls."""
import hashlib,importlib.util,json,math,pathlib,tempfile,types,unittest
from unittest import mock
HERE=pathlib.Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location("light_renderer_under_test",HERE/"light_renderer.py");L=importlib.util.module_from_spec(spec);spec.loader.exec_module(L)

def sha(data):return hashlib.sha256(data).hexdigest()
def fixture(folder):
 models={}
 for role,entries in L.IO.items():
  data=("tiny graph "+role).encode();(folder/(role+".onnx")).write_bytes(data);n=L.INPUT_COUNT[role]
  models[role]={"file":role+".onnx","bytes":len(data),"sha256":sha(data),"inputs":[x[0] for x in entries[:n]],"outputs":[x[0] for x in entries[n:]]}
 m={"schemaVersion":1,"kind":"belka-liveportrait-onnx-models","modelSetRevision":"lp-onnx-fp16-storage-v1","sourceRevision":L.SOURCE_REVISION,"storage":"fp16-initializers-cast-to-fp32","opset":20,"irVersion":10,"models":models,"officialWeights":[{"path":p,"bytes":b,"sha256":s}for p,(b,s)in L.OFFICIAL_WEIGHTS.items()]}
 return m

def write_manifest(folder,m):
 data=json.dumps(m).encode();file=folder/"model-manifest.json";file.write_bytes(data);return file,sha(data)

def nodes(role,output=False):
 n=L.INPUT_COUNT[role];entries=L.IO[role][n:]if output else L.IO[role][:n]
 return [types.SimpleNamespace(name=k,type="tensor(float)",shape=list(s))for k,s in entries]

class LightTests(unittest.TestCase):
 def setUp(self):
  self.temporary=tempfile.TemporaryDirectory(prefix="BelkaLightTiny-");self.root=pathlib.Path(self.temporary.name).resolve()
  assert self.root.parent==pathlib.Path(tempfile.gettempdir()).resolve() and self.root.name.startswith("BelkaLightTiny-") and not self.root.is_symlink()
 def tearDown(self):self.temporary.cleanup()
 def test_manifest_is_sha_bound_and_all_seven_graphs_verified_before_execution(self):
  m=fixture(self.root);file,pin=write_manifest(self.root,m);_,digest,rows=L.verify_model_manifest(self.root,file,pin);self.assertEqual(digest,pin);self.assertEqual(len(rows),7)
  (self.root/"eye.onnx").write_bytes(b"changed")
  with self.assertRaisesRegex(ValueError,"SHA/bytes"):L.verify_model_manifest(self.root,file,pin)
  with self.assertRaisesRegex(ValueError,"manifest SHA"):L.verify_model_manifest(self.root,file,"0"*64)
 def test_missing_graph_path_escape_and_changed_io_or_official_weights_are_refused(self):
  base=fixture(self.root)
  for change in (lambda m:m["models"].pop("eye"),lambda m:m["models"]["eye"].update(file="../private.onnx"),lambda m:m["models"]["eye"].update(inputs=["other"]),lambda m:m["officialWeights"][0].update(sha256="0"*64),lambda m:m.update(storage="float16-compute")):
   m=json.loads(json.dumps(base));change(m);file,pin=write_manifest(self.root,m)
   with self.assertRaises(ValueError):L.verify_model_manifest(self.root,file,pin)
 def test_json_duplicates_nonfinite_and_windows_unsafe_paths_are_refused(self):
  for data in (b'{"x":1,"x":2}',b'{"x":NaN}',b'[]'):
   with self.assertRaises(ValueError):L._json(data)
  for value in ("../other","/absolute","C:/other","foo\\bar","nul.txt","nested/../other","a./b"):
   with self.assertRaises(ValueError):L._within(self.root,value)
 def test_dangling_reparse_is_checked_without_exists_shortcut(self):
  original=pathlib.Path.lstat;bad=self.root/"dangling"
  def info(p,*a,**k):
   if p==bad:return types.SimpleNamespace(st_mode=0o120777,st_file_attributes=0)
   return original(p,*a,**k)
  with mock.patch.object(pathlib.Path,"lstat",info):
   with self.assertRaisesRegex(ValueError,"reparse"):L._plain(bad/"never-created")
 def test_source_receipt_checks_empty_official_package_init_without_executing_it(self):
  entries=[]
  for i in range(8):
   path="src/__init__.py" if i==0 else "src/f"+str(i)+".py";file=self.root/path;file.parent.mkdir(exist_ok=True);data=b"" if i==0 else b"not executed";file.write_bytes(data);entries.append({"path":path,"bytes":len(data),"sha256":sha(data)})
  receipt=self.root/"source-receipt.json";receipt.write_text(json.dumps({"revision":L.SOURCE_REVISION,"files":entries}),encoding="utf8")
  with mock.patch.object(L,"SOURCE_REQUIRED",{"src/__init__.py":sha(b"")}):
   result=L._verify_source(self.root,receipt);self.assertEqual(result["declaredFilesChecked"],8);self.assertFalse(result["upstreamPythonExecuted"])
   (self.root/"src/__init__.py").write_text("raise RuntimeError('must not run')",encoding="utf8")
   with self.assertRaisesRegex(ValueError,"SHA/size"):L._verify_source(self.root,receipt)
 def test_actual_session_float32_names_shapes_and_providers_cannot_silently_change(self):
  good=types.SimpleNamespace(get_inputs=lambda:nodes("eye"),get_outputs=lambda:nodes("eye",True));L.LightRenderer._validate_session("eye",good)
  for bad in (types.SimpleNamespace(name="features",type="tensor(float16)",shape=[1,66]),types.SimpleNamespace(name="features",type="tensor(float)",shape=["N",66]),types.SimpleNamespace(name="other",type="tensor(float)",shape=[1,66])):
   with self.assertRaisesRegex(ValueError,"interface"):L.LightRenderer._validate_session("eye",types.SimpleNamespace(get_inputs=lambda:[bad],get_outputs=lambda:nodes("eye",True)))
 def test_baked_profile_channel_combines_speech_and_smile_before_one_decode(self):
  import numpy as np
  source=np.zeros((1,21,3),np.float32);p={'lipExpressionDelta18':[.002]*18};delta=L.apply_lip_expression(source.copy(),p);L.apply_profile_expression(delta,p,-.3);self.assertAlmostEqual(float(delta[0,14,1]),.008,places=7);self.assertAlmostEqual(float(delta[0,17,2]),.0011,places=7);self.assertTrue(np.all(source==0))
  head={'yawDegrees':3,'pitchDegrees':2,'eyeballX':-14};L.validate_controls(head,None,.005);L.apply_profile_expression(source.copy(),head,-.3)
  with self.assertRaises(ValueError):L.apply_smile_expression(source.copy(),dict(head,smile=-.3))
  for control,bias,target in [({},-.31,None),({'lipPouting':.01},-.3,None),({'smile':-.3},-.3,None),({},-.3,.10)]:
   with self.assertRaises(ValueError):L.apply_profile_expression(source.copy(),control,bias,target)
 def test_bounded_local_controls_reject_nonfinite_expression_and_mouth_head_mix(self):
  L.validate_controls({"smile":-.3,"eyeClosure":.7},None,.005);L.validate_controls({"smile":.6,"eyeClosure":.7},None,.005);L.validate_controls({"eyeClosure":.7},None,.005);L.validate_controls({},.10,.005)
  for p,target in (({"eyeClosure":1.1},None),({"yawDegrees":3.1},None),({"pitchDegrees":float("nan")},None),({"eyeballY":.01},None),({"smile":-.301},None),({"smile":.601},None),({"wink":True},None),({},.201),({},.001),({"smile":.25},.10),({"eyeClosure":.25},.10),({"yawDegrees":1},.10)):
   with self.assertRaises(ValueError):L.validate_controls(p,target,.005)
 def test_adapter_auto_selection_handles_single_amd_intel_hybrid_and_software(self):
  amd={"index":0,"vendorId":0x1002,"dedicatedVideoMemory":2**30,"flags":0,"description":"AMD","luid":"a"};intel={**amd,"vendorId":0x8086,"dedicatedVideoMemory":128*2**20,"description":"Intel"};nvidia={**amd,"index":1,"vendorId":0x10de,"dedicatedVideoMemory":8*2**30,"description":"NVIDIA"};software={**nvidia,"index":2,"dedicatedVideoMemory":100*2**30,"flags":2}
  self.assertEqual(L.choose_directml_adapter([amd])["index"],0);self.assertEqual(L.choose_directml_adapter([intel])["index"],0);self.assertEqual(L.choose_directml_adapter([intel,nvidia,software])["index"],1)
  with self.assertRaises(RuntimeError):L.choose_directml_adapter([software])
  with self.assertRaises(ValueError):L.choose_directml_adapter([amd,amd])
 def test_changed_geometry_is_rejected_before_python_execution(self):
  file=self.root/"neutral_math.py";file.write_text("raise RuntimeError('untrusted executed')",encoding="utf8")
  with self.assertRaisesRegex(ValueError,"geometry SHA"):L._geometry(self.root)
 def test_failed_gpu_initialization_becomes_explicit_cpu_with_same_native_interface(self):
  import numpy as np
  from PIL import Image
  m=fixture(self.root);receipt,pin=write_manifest(self.root,m);source=io_bytes_image("RGB");image=self.root/"source.png";image.write_bytes(source)
  geometry=L._geometry();points=[{"x":.5,"y":.5,"z":0.}for _ in range(478)]
  for i,index in enumerate(geometry.FACE_OVAL):angle=2*math.pi*i/len(geometry.FACE_OVAL);points[index]={"x":.5+.16*math.sin(angle),"y":.48-.22*math.cos(angle),"z":0.}
  for index,x,y in ((33,.43,.42),(133,.47,.42),(159,.45,.41),(145,.45,.43),(263,.53,.42),(362,.57,.42),(386,.55,.41),(374,.55,.43),(61,.47,.58),(291,.53,.58),(13,.5,.58),(14,.5,.5803)):points[index]={"x":x,"y":y,"z":0.}
  landmarks=self.root/"landmarks.json";landmarks.write_text(json.dumps({"width":640,"height":360,"source_sha256":sha(source),"landmarks":points}),encoding="utf8")
  mask=self.root/"src/utils/resources/mask_template.png";mask.parent.mkdir(parents=True);Image.new("RGB",(512,512),"white").save(mask)
  calls=[]
  class Session:
   def __init__(self,role):self.role=role
   def disable_fallback(self):pass
   def get_providers(self):return ["CPUExecutionProvider"]
   def get_inputs(self):return nodes(self.role)
   def get_outputs(self):return nodes(self.role,True)
   def run(self,names,feeds):
    calls.append(self.role);result=[]
    for name,shape in L.IO[self.role][L.INPUT_COUNT[self.role]:]:
     v=np.zeros(shape,dtype=np.float32)
     if self.role=="generator":v.fill(.5)
     if self.role=="motion" and name=="scale":v.fill(1)
     result.append(v)
    return result
  def session(file,**kwargs):
   if isinstance(kwargs["providers"][0],tuple):raise RuntimeError("mock provider unavailable")
   return Session(pathlib.Path(file).stem)
  fake=types.SimpleNamespace(__version__="mock-only",disable_telemetry_events=lambda:None,get_available_providers=lambda:["DmlExecutionProvider","CPUExecutionProvider"],SessionOptions=lambda:types.SimpleNamespace(),ExecutionMode=types.SimpleNamespace(ORT_SEQUENTIAL=0),InferenceSession=session)
  adapter={"index":0,"vendorId":0x1002,"dedicatedVideoMemory":2**30,"flags":0,"description":"AMD","luid":"a"}
  with mock.patch.object(L,"_verify_source",return_value={}),mock.patch.object(L,"enumerate_directml_adapters",return_value=[adapter]),mock.patch.dict("sys.modules",{"onnxruntime":fake}):
   r=L.LightRenderer(self.root,self.root/"source-receipt.json",self.root,receipt,image,landmarks,sha(source),"directml",4,manifest_sha256=pin)
   self.assertEqual(r.device,"cpu");self.assertEqual(r.environment["actualDevice"],"cpu");self.assertEqual(r.environment["requestedDevice"],"directml");self.assertIn("CPU",r.environment["fallbackReason"]);self.assertEqual(calls.count("lip"),1);r.initialize_lips();self.assertEqual(calls.count("lip"),1)
   native,raw,diag=r.native({});self.assertEqual(native.size,(1280,720));self.assertEqual(raw.size,(512,512));self.assertEqual(diag["actualDevice"],"cpu");self.assertFalse(diag["resized320Used"]);self.assertEqual(r.render_calls,1)
   with self.assertRaisesRegex(ValueError,"Source PNG"):
    L.LightRenderer(self.root,self.root/"source-receipt.json",self.root,receipt,image,landmarks,"0"*64,"cpu",4,manifest_sha256=pin)
   bad=json.loads(landmarks.read_text());bad["landmarks"].pop();landmarks.write_text(json.dumps(bad))
   with self.assertRaisesRegex(ValueError,"478"):
    L.LightRenderer(self.root,self.root/"source-receipt.json",self.root,receipt,image,landmarks,sha(source),"cpu",4,manifest_sha256=pin)

 def test_lip_shape_controls_reject_nonfinite_and_head_eye_smile_mixes(self):
  for good in ({'lipPouting':.04,'lipPursing':8.},{'lipPouting':.06,'lipPursing':12.},{'lipPursing':4.,'lipCloseOpen':-8.}):L.validate_controls(good,.03,.005)
  for bad in ({'lipPouting':.061},{'lipPursing':12.1},{'lipCloseOpen':-8.1},{'lipPouting':True},{'lipPursing':float('nan')},{'lipPouting':.01,'yawDegrees':1},{'lipPursing':1,'eyeClosure':.1},{'lipPursing':1,'smile':.1}):
   with self.assertRaises(ValueError):L.validate_controls(bad,.03,.005)
 def test_lip_expression18_is_bounded_local_and_cannot_double_scalar_retarget(self):
  import numpy as np
  source=np.zeros((1,21,3),np.float32);values=[.001*(i+1)for i in range(18)];p={'lipExpressionDelta18':values};L.validate_controls(p,None,.005);out=L.apply_lip_expression(source.copy(),p)
  self.assertEqual({int(row[1])for row in np.argwhere(out)},set(L.LIP_EXPRESSION_INDICES));self.assertFalse(source.any())
  untouched=L.apply_lip_expression(source.copy(),{'lipExpressionDelta18':[0.]*18});self.assertEqual(untouched.tobytes(),source.tobytes())
  for bad in ({'lipExpressionDelta18':values[:-1]},{'lipExpressionDelta18':[.081]*18},{'lipExpressionDelta18':[True]*18},{'lipExpressionDelta18':[float('nan')]*18},dict(p,lipPouting=.01),dict(p,eyeClosure=.1),dict(p,yawDegrees=1),dict(p,smile=.1)):
   with self.assertRaises(ValueError):L.validate_controls(bad,None,.005)
  with self.assertRaises(ValueError):L.validate_controls(p,.03,.005)
 def test_default_native_controls_keep_exact_driving_and_new_lips_do_not_mutate_source(self):
  import numpy as np,cv2
  from PIL import Image
  r=L.LightRenderer.__new__(L.LightRenderer);r.np=np;r.cv2=cv2;r.Image=Image;r.info={'exp':np.arange(63,dtype=np.float32).reshape(1,21,3)/100,'kp':np.zeros((1,21,3),np.float32),'scale':np.ones((1,1),np.float32),'pitch':np.zeros((1,1),np.float32),'yaw':np.zeros((1,1),np.float32),'roll':np.zeros((1,1),np.float32),'t':np.zeros((1,3),np.float32)}
  r.source_kp=r.info['exp'].copy();r.lip_baseline=.005;r._neutral_lip_delta=np.zeros((1,21,3),np.float32);r.mask_orig=np.ones((8,8,1),np.float32);r.original=np.zeros((8,8,3),np.uint8);r.inverse=np.eye(3,dtype=np.float32);r.device='cpu';r.fallback_reason=None;r.render_calls=0;r.native_from_full=lambda a:Image.fromarray(a);drivings=[]
  def run(role,feeds):
   if role=='stitch':return [np.zeros((1,65),np.float32)]
   if role=='lip':return [np.zeros((1,63),np.float32)]
   if role=='warping':drivings.append(feeds['driving'].copy());return [np.zeros((1,256,64,64),np.float32)]
   if role=='generator':return [np.full((1,3,512,512),.5,np.float32)]
   raise AssertionError(role)
  r._run=run;r.feature=np.zeros((1,32,16,64,64),np.float32);before=r.info['exp'].tobytes();r.native({});r.native({'lipPouting':0.,'lipPursing':0.,'lipCloseOpen':0.})
  self.assertEqual(drivings[0].tobytes(),before);self.assertEqual(drivings[1].tobytes(),before)
  r.native({'lipPouting':.04,'lipPursing':8.,'lipCloseOpen':-8.},.03);self.assertNotEqual(drivings[2].tobytes(),before);self.assertEqual(r.info['exp'].tobytes(),before)
  r.native({});self.assertEqual(drivings[3].tobytes(),before)
  r.native({'lipExpressionDelta18':[.001]*18});self.assertNotEqual(drivings[4].tobytes(),before);self.assertEqual(r.info['exp'].tobytes(),before)
  r.native({});self.assertEqual(drivings[5].tobytes(),before)

def io_bytes_image(mode):
 import io
 from PIL import Image
 f=io.BytesIO();Image.new(mode,(640,360),(128,128,128)).save(f,format="PNG");return f.getvalue()
if __name__=="__main__":unittest.main()
