"""SHA-bound, Torch-free LivePortrait ONNX renderer for the native720 worker.

No camera, UI, downloads, subprocesses, upstream Python execution or graph export.
FP16 storage is lossy; every graph input/output and inference computation is FP32.
"""
from __future__ import annotations
import hashlib, importlib.abc, importlib.util, io, json, math, os, re, stat, sys, time
from pathlib import Path

MODEL_MANIFEST_SHA256 = "1e50a628c13e041b0f3a849a0f60ea005500ef5986171c09daf7f7e754d87e33"
GEOMETRY_SHA256 = "5c1c140fbcd4e0e56cf7eafe584abfc10dc54377eeaafd37d08f75a435ad8adc"
SOURCE_REVISION = "9b294b3d0536135442ea73cb01e6cb3ca7029dd3"
MOTION_KEYS = ("pitch", "yaw", "roll", "t", "exp", "scale", "kp")
FORBIDDEN = ("torch", "insightface", "gradio", "src", "onnx", "onnxruntime_extensions")
HASH = re.compile(r"[a-f0-9]{64}\Z")
MODEL_LIMIT = 700_000_000
OFFICIAL_WEIGHTS = {
 "liveportrait/base_models/appearance_feature_extractor.pth": (3387959,"5279bb8654293dbdf327030b397f107237dd9212fb11dd75b83dfb635211ceb5"),
 "liveportrait/base_models/motion_extractor.pth": (112545506,"251e6a94ad667a1d0c69526d292677165110ef7f0cf0f6d199f0e414e8aa0ca5"),
 "liveportrait/base_models/warping_module.pth": (182180086,"2f61a6f265fe344f14132364859a78bdbbc2068577170693da57fb96d636e282"),
 "liveportrait/base_models/spade_generator.pth": (221813590,"4780afc7909a9f84e24c01d73b31a555ef651521a1fe3b2429bd04534d992aee"),
 "liveportrait/retargeting_models/stitching_retargeting_module.pth": (2393098,"3652d5a3f95099141a56986aaddec92fadf0a73c87a20fac9a2c07c32b28b611"),
}
SOURCE_REQUIRED = {
 "src/live_portrait_wrapper.py":"d6eb64875ad76a7067758a995d6ba9d664dc374f63bccf3aedfe47c134607542",
 "src/config/models.yaml":"da135e5d5104441675411caba2ededdf26606bfa8a511a2504018d2d149512c4",
 "src/config/inference_config.py":"ac4e6eaa6cc00569cf23dbb7d831e4a991ed77225f96f9ae9041f78afc711315",
 "src/utils/helper.py":"711d0fe1ee8c52544ebd6e905050f68cf3a57f020331992f1ab0ff1ee77b418f",
 "src/utils/camera.py":"8f8f5c31d688c8a67b0497430fe0fa96b1d268fa446b9fd495cb923dc55eb003",
 "src/utils/crop.py":"253379a34b7747fc6a8d8ec9bfdbdb15364354ed031b2181a4c8a4dce604b9e8",
 "src/utils/resources/mask_template.png":"4c53e64a07ae3056af2b38548ae5b6cceb04d5c3e6514c7a8d2c3aff9da1ee76",
 "src/utils/resources/lip_array.pkl":"2d61aab1cc37a2741f4774fe9963b2db2566e063f798b1d28d791dd119352738",
}
# Exact public graph interfaces; symbolic/dynamic dimensions and alternate dtype are refused.
IO = {
 "appearance": (("image",(1,3,256,256)), ("feature",(1,32,16,64,64))),
 "motion": (("image",(1,3,256,256)), *((k,(1,66) if k in ("pitch","yaw","roll") else (1,3) if k=="t" else (1,1) if k=="scale" else (1,63)) for k in MOTION_KEYS)),
 "stitch": (("features",(1,126)), ("delta",(1,65))),
 "eye": (("features",(1,66)), ("delta",(1,63))),
 "lip": (("features",(1,65)), ("delta",(1,63))),
 "warping": (("feature",(1,32,16,64,64)),("driving",(1,21,3)),("source",(1,21,3)),("warped",(1,256,64,64))),
 "generator": (("warped",(1,256,64,64)),("image",(1,3,512,512))),
}
INPUT_COUNT = {name:3 if name=="warping" else 1 for name in IO}
_GUARDS_INSTALLED = False

def _plain(path):
 p=Path(os.path.abspath(path))
 for q in [*reversed(p.parents),p]:
  try:info=q.lstat()
  except FileNotFoundError:continue
  if stat.S_ISLNK(info.st_mode) or getattr(info,"st_file_attributes",0)&0x400:raise ValueError("Light renderer refuses reparse paths")
 return p

def _stamp(info):return (info.st_dev,info.st_ino,info.st_size,info.st_mtime_ns,info.st_ctime_ns)
def _digest_file(path,limit=MODEL_LIMIT):
 p=_plain(path);before=p.stat()
 if not stat.S_ISREG(before.st_mode) or not 0<=before.st_size<=limit:raise ValueError("Light input size/type bound exceeded")
 h=hashlib.sha256()
 with p.open("rb") as handle:
  if _stamp(os.fstat(handle.fileno()))!=_stamp(before):raise ValueError("Light file changed before read")
  while block:=handle.read(1024*1024):h.update(block)
 if _stamp(p.stat())!=_stamp(before):raise ValueError("Light file changed during read")
 return h.hexdigest(),before

def _read(path,limit):
 p=_plain(path);digest,before=_digest_file(p,limit);data=p.read_bytes()
 if len(data)!=before.st_size or hashlib.sha256(data).hexdigest()!=digest or _stamp(p.stat())!=_stamp(before):raise ValueError("Light file changed during bounded read")
 return data,digest

def _json(data):
 def unique(pairs):
  result={}
  for key,value in pairs:
   if key in result:raise ValueError("Duplicate metadata key")
   result[key]=value
  return result
 def invalid(_):raise ValueError("Nonfinite metadata number")
 value=json.loads(data.decode("utf-8-sig"),object_pairs_hook=unique,parse_constant=invalid)
 if not isinstance(value,dict):raise ValueError("Object metadata required")
 return value

def _relative(value):
 if not isinstance(value,str) or not value or len(value)>220 or "\\" in value or any(ord(c)<32 or c in '<>:"|?*' for c in value):raise ValueError("Unsafe relative model/source path")
 parts=value.split("/")
 if any(not p or p in (".","..") or p.endswith(("."," ")) or re.match(r"(?i)^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)",p) for p in parts):raise ValueError("Unsafe relative model/source path")
 return value

def _within(root,value):
 rel=_relative(value);root=_plain(root);path=_plain(root/rel)
 if path==root or not path.is_relative_to(root):raise ValueError("Light asset leaves its root")
 return path

def _assert_no_heavy_imports():
 bad=[name for name in sys.modules if any(name==p or name.startswith(p+".") for p in FORBIDDEN)]
 if bad:raise RuntimeError("Torch-free renderer found forbidden imports: "+repr(bad[:8]))

def _offline_guards():
 global _GUARDS_INSTALLED
 _assert_no_heavy_imports();sys.dont_write_bytecode=True
 if _GUARDS_INSTALLED:return
 class Deny(importlib.abc.MetaPathFinder):
  def find_spec(self,fullname,path=None,target=None):
   if any(fullname==p or fullname.startswith(p+".") for p in FORBIDDEN):raise ImportError("Torch-free renderer refuses "+fullname)
   return None
 sys.meta_path.insert(0,Deny())
 def audit(event,args):
  if event in ("socket.connect","socket.getaddrinfo","socket.gethostbyname"):raise RuntimeError("Light renderer refuses network connections")
 sys.addaudithook(audit);_GUARDS_INSTALLED=True

def _geometry(core_root=None):
 root=Path(core_root) if core_root is not None else Path(__file__).parent.parent/"offline-neutral-motion"
 file=_plain(root/"neutral_math.py")
 if _digest_file(file,128*1024)[0]!=GEOMETRY_SHA256:raise ValueError("Immutable light geometry SHA differs")
 spec=importlib.util.spec_from_file_location("_belka_light_geometry_v1",file);module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
 if module.SOURCE_REVISION!=SOURCE_REVISION:raise ValueError("Geometry source revision differs")
 return module

def verify_model_manifest(models_root,models_receipt,expected_sha256=MODEL_MANIFEST_SHA256):
 if not isinstance(expected_sha256,str) or not HASH.fullmatch(expected_sha256):raise ValueError("Trusted light manifest SHA required")
 data,digest=_read(models_receipt,64*1024)
 if digest!=expected_sha256:raise ValueError("Light model manifest SHA differs")
 m=_json(data)
 required={"schemaVersion","kind","modelSetRevision","sourceRevision","storage","opset","irVersion","models","officialWeights"}
 if set(m)!=required or m["schemaVersion"]!=1 or m["kind"]!="belka-liveportrait-onnx-models" or m["modelSetRevision"]!="lp-onnx-fp16-storage-v1" or m["sourceRevision"]!=SOURCE_REVISION or m["storage"]!="fp16-initializers-cast-to-fp32" or m["opset"]!=20 or m["irVersion"]!=10:raise ValueError("Unsupported light model manifest schema/revision")
 models=m["models"]
 if not isinstance(models,dict) or set(models)!=set(IO):raise ValueError("Exactly seven light graph roles required")
 weights=m["officialWeights"]
 if not isinstance(weights,list) or len(weights)!=len(OFFICIAL_WEIGHTS):raise ValueError("All five official weight provenance entries required")
 seen=set()
 for row in weights:
  if not isinstance(row,dict) or set(row)!={"path","bytes","sha256"} or row["path"] in seen or row["path"] not in OFFICIAL_WEIGHTS or (row["bytes"],row["sha256"])!=OFFICIAL_WEIGHTS[row["path"]]:raise ValueError("Official light source-weight provenance differs")
  seen.add(row["path"])
 verified=[];total=0
 for role,row in models.items():
  n=INPUT_COUNT[role];expected=IO[role]
  if not isinstance(row,dict) or set(row)!={"file","bytes","sha256","inputs","outputs"} or row["file"]!=role+".onnx" or type(row["bytes"]) is not int or not 0<row["bytes"]<=MODEL_LIMIT or not isinstance(row["sha256"],str) or not HASH.fullmatch(row["sha256"]) or row["inputs"]!=[x[0] for x in expected[:n]] or row["outputs"]!=[x[0] for x in expected[n:]]:raise ValueError("Light graph metadata/interface differs: "+role)
  path=_within(models_root,row["file"]);actual,info=_digest_file(path)
  if actual!=row["sha256"] or info.st_size!=row["bytes"]:raise ValueError("Light graph SHA/bytes differ: "+role)
  total+=info.st_size
  if total>MODEL_LIMIT:raise ValueError("Complete light graph byte bound exceeded")
  verified.append({"role":role,"path":row["file"],"bytes":info.st_size,"sha256":actual,"_file":path,"_stamp":_stamp(info)})
 return m,digest,verified

def _verify_source(root,receipt):
 root=_plain(root);data,digest=_read(receipt,1024*1024);value=_json(data)
 revision=value.get("revision",value.get("sourceRevision",value.get("commit")))
 if revision!=SOURCE_REVISION:raise ValueError("Official source receipt revision differs")
 entries=value.get("files")
 if isinstance(entries,dict):entries=[dict(path=k,**(v if isinstance(v,dict) else {"sha256":v})) for k,v in entries.items()]
 if not isinstance(entries,list) or not 8<=len(entries)<=256:raise ValueError("Bounded source receipt files required")
 found={};total=0
 for entry in entries:
  if not isinstance(entry,dict):raise ValueError("Source receipt entry differs")
  rel=_relative(entry.get("path",entry.get("name")));pin=entry.get("sha256")
  if rel in found or not isinstance(pin,str) or not HASH.fullmatch(pin):raise ValueError("Duplicate or invalid source receipt file")
  file=_within(root,rel);actual,info=_digest_file(file,2*1024*1024)
  if actual!=pin or "bytes" in entry and entry["bytes"]!=info.st_size or rel in SOURCE_REQUIRED and actual!=SOURCE_REQUIRED[rel]:raise ValueError("Official source file SHA/size differs")
  found[rel]={"path":rel,"bytes":info.st_size,"sha256":actual};total+=info.st_size
  if total>4*1024*1024:raise ValueError("Source snapshot byte bound exceeded")
 if not set(SOURCE_REQUIRED)<=set(found):raise ValueError("Source receipt omits a required immutable input")
 return {"root":str(root),"revision":revision,"receipt":str(_plain(receipt)),"receiptSha256":digest,"declaredFilesChecked":len(found),"requiredFiles":[found[k] for k in SOURCE_REQUIRED],"upstreamPythonExecuted":False}

def refine_motion(np,raw):
 out={k:np.asarray(raw[k],dtype=np.float32).copy() for k in MOTION_KEYS}
 for key in ("pitch","yaw","roll"):
  v=out[key];v=v-v.max(axis=1,keepdims=True);prob=np.exp(v);prob/=prob.sum(axis=1,keepdims=True)
  out[key]=((prob*np.arange(66,dtype=np.float32)).sum(axis=1)*np.float32(3.)-np.float32(97.5)).reshape(-1,1).astype(np.float32)
 out["kp"]=out["kp"].reshape(-1,21,3);out["exp"]=out["exp"].reshape(-1,21,3)
 return out

def rotation(np,pitch,yaw,roll):
 angles=[np.asarray(a,dtype=np.float32).reshape(-1)*np.float32(np.pi/180) for a in (pitch,yaw,roll)];matrices=[]
 for a,b,c in zip(*angles):
  rx=np.array([[1,0,0],[0,np.cos(a),-np.sin(a)],[0,np.sin(a),np.cos(a)]],dtype=np.float32);ry=np.array([[np.cos(b),0,np.sin(b)],[0,1,0],[-np.sin(b),0,np.cos(b)]],dtype=np.float32);rz=np.array([[np.cos(c),-np.sin(c),0],[np.sin(c),np.cos(c),0],[0,0,1]],dtype=np.float32);matrices.append((rz@ry@rx).T)
 return np.stack(matrices).astype(np.float32)

def lip_shape_values(p):
 values=[]
 for name,low,high in (("lipPouting",0.,.06),("lipPursing",0.,12.),("lipCloseOpen",-8.,0.)):
  value=p.get(name,0.)
  if type(value) not in (int,float) or not math.isfinite(value) or not low<=value<=high:raise ValueError("Native lip shape exceeds bound: "+name)
  values.append(float(value))
 if any(values) and any(p.get(k,0)!=0 for k in ("pitchDegrees","yawDegrees","rollDegrees","eyeballX","eyeballY","eyeClosure","smile","wink","eyebrow")):raise ValueError("Native lip shapes must stay local with head, eyes and smile still")
 return tuple(values)

def apply_smile_expression(delta,p):
 smile=p.get('smile',0)
 if type(smile) not in (int,float) or not math.isfinite(smile) or not -.30<=smile<=.60:raise ValueError('Idle expression smile exceeds bound')
 if smile and (any(p.get(k,0)!=0 for k in ('pitchDegrees','yawDegrees','rollDegrees','eyeballX','eyeballY','wink','eyebrow','lipPouting','lipPursing','lipCloseOpen')) or p.get('lipTargetRatio') is not None or 'lipExpressionDelta18' in p):raise ValueError('Idle expression cannot mix with head, gaze or speech')
 # LivePortrait9b294b3d0536135442ea73cb01e6cb3ca7029dd3, src/gradio_pipeline.py
 # update_delta_new_smile L61-71; existing upstream license applies, source-relative.
 for index,axis,coefficient in ((20,1,-.01),(14,1,-.02),(17,1,.0065),(17,2,.003),(13,1,-.00275),(16,1,-.00275),(3,1,-.0035),(7,1,-.0035)):
  delta[0,index,axis]+=smile*coefficient
 return delta

def apply_profile_expression(delta,p,profile_bias,lip_target=None):
 """Trusted baked profile channel, independent of the legacy idle smile input.
 Source expression, source-relative lip motion and this fixed profile delta are
 summed before a single stitching/warping/decoding pass. Shared lip indices are
 intentional; no RGB/pose overlay is used.
 """
 if type(profile_bias)not in(int,float)or not math.isfinite(profile_bias)or profile_bias not in (0.,.25,.60,-.30):raise ValueError('Unknown fixed expression profile bias')
 if profile_bias==0:return delta
 if lip_target is not None or p.get('lipTargetRatio')is not None or any(p.get(k,0)!=0 for k in ('smile','wink','eyebrow','lipPouting','lipPursing','lipCloseOpen')):raise ValueError('Baked profile cannot mix idle smile, scalar or manual lip shapes')
 return apply_smile_expression(delta,{'smile':profile_bias})

def apply_lip_shape(delta,p):
 """Edit caller-owned expression clone using pinned official gradio rules L93-116.
 No grin, teeth paint, personal tracking or inferred phoneme controls.
 """
 pout,purse,close_open=lip_shape_values(p)
 if pout:delta[0,19,0]+=pout
 if purse:
  delta[0,14,1]+=purse*.001;delta[0,3,1]+=purse*-.0005;delta[0,7,1]+=purse*-.0005;delta[0,17,2]+=purse*-.0005
 if close_open:
  delta[0,19,1]+=close_open*.001;delta[0,19,2]+=close_open*.0001;delta[0,17,1]+=close_open*-.0001
 return delta

LIP_EXPRESSION_INDICES=(6,12,14,17,19,20)
LIP_EXPRESSION_BOUND=.08

def lip_expression_values(p):
 if 'lipExpressionDelta18' not in p:return None
 values=p['lipExpressionDelta18']
 if not isinstance(values,(list,tuple)) or len(values)!=18 or any(type(v) not in (int,float) or not math.isfinite(v) or abs(v)>LIP_EXPRESSION_BOUND for v in values):raise ValueError("Bounded finite18D lip expression required")
 if any(p.get(k,0)!=0 for k in ("pitchDegrees","yawDegrees","rollDegrees","eyeballX","eyeballY","eyeClosure","smile","wink","eyebrow","lipPouting","lipPursing","lipCloseOpen")) or p.get('lipTargetRatio') is not None:raise ValueError("Lip motion cannot mix with head, eyes, smile or scalar shapes")
 return tuple(float(v) for v in values)

def apply_lip_expression(delta,p):
 """Source-relative delta on pinned official lip-only indices; no driver pose/eyes."""
 values=lip_expression_values(p)
 if values is not None:
  for row,index in enumerate(LIP_EXPRESSION_INDICES):
   for axis in range(3):
    value=values[row*3+axis]
    if value:delta[0,index,axis]+=value
 return delta

def validate_controls(p,lip_target,baseline):
 if not isinstance(p,dict):raise ValueError("Native control object required")
 for name,bound in (("pitchDegrees",4),("yawDegrees",3),("rollDegrees",0),("eyeballX",14),("eyeballY",0),("smile",.60),("wink",0),("eyebrow",0)):
  value=p.get(name,0)
  if type(value) not in (int,float) or not math.isfinite(value) or abs(value)>bound:raise ValueError("Light native control exceeds bound: "+name)
 if p.get("smile",0)<-.30:raise ValueError("Idle expression smile below official lower bound")
 lip_shape_values(p)
 if lip_expression_values(p) is not None and lip_target is not None:raise ValueError("Lip motion cannot use a scalar retarget")
 closure=p.get("eyeClosure",0)
 if type(closure) not in (int,float) or not math.isfinite(closure) or not 0<=closure<=1:raise ValueError("Light eye closure exceeds bound")
 if lip_target is not None:
  if type(lip_target) not in (int,float) or not math.isfinite(lip_target) or not baseline<=lip_target<=.20 or any(p.get(k,0)!=0 for k in ("pitchDegrees","yawDegrees","rollDegrees","eyeballX","eyeballY","eyeClosure","smile")):raise ValueError("Light mouth target must be local, finite and bounded")
 return float(closure)

def choose_directml_adapter(adapters):
 if not isinstance(adapters,list) or len(adapters)>64:raise ValueError("Bounded DXGI adapter metadata required")
 hardware=[];seen=set()
 for row in adapters:
  if not isinstance(row,dict) or any(type(row.get(k)) is not int or row[k]<0 for k in ("index","vendorId","dedicatedVideoMemory","flags")) or row["index"] in seen:raise ValueError("Invalid DXGI adapter metadata")
  seen.add(row["index"])
  if not row["flags"]&2:hardware.append(row)
 if not hardware:raise RuntimeError("No hardware DirectML adapter")
 return dict(max(hardware,key=lambda x:(x["dedicatedVideoMemory"],-x["index"])))

def enumerate_directml_adapters():
 """Read-only DXGI metadata; no D3D device, camera, UI or adapter benchmarking."""
 if sys.platform!="win32":raise RuntimeError("DXGI is Windows-only")
 import ctypes,uuid
 from ctypes import wintypes
 class GUID(ctypes.Structure):_fields_=[("Data1",wintypes.DWORD),("Data2",wintypes.WORD),("Data3",wintypes.WORD),("Data4",ctypes.c_ubyte*8)]
 class LUID(ctypes.Structure):_fields_=[("LowPart",wintypes.DWORD),("HighPart",wintypes.LONG)]
 class DESC(ctypes.Structure):_fields_=[("Description",wintypes.WCHAR*128),("VendorId",wintypes.UINT),("DeviceId",wintypes.UINT),("SubSysId",wintypes.UINT),("Revision",wintypes.UINT),("DedicatedVideoMemory",ctypes.c_size_t),("DedicatedSystemMemory",ctypes.c_size_t),("SharedSystemMemory",ctypes.c_size_t),("AdapterLuid",LUID),("Flags",wintypes.UINT)]
 call=ctypes.WINFUNCTYPE
 def method(obj,index,result,*args):
  table=ctypes.cast(obj,ctypes.POINTER(ctypes.POINTER(ctypes.c_void_p))).contents
  return call(result,ctypes.c_void_p,*args)(table[index])
 def release(obj):
  if obj:method(obj,2,wintypes.ULONG)(obj)
 iid=GUID.from_buffer_copy(uuid.UUID("770aae78-f26f-4dba-a829-253c83d1b387").bytes_le);factory=ctypes.c_void_p();dxgi=ctypes.WinDLL("dxgi")
 create=dxgi.CreateDXGIFactory1;create.argtypes=[ctypes.POINTER(GUID),ctypes.POINTER(ctypes.c_void_p)];create.restype=wintypes.LONG
 if create(ctypes.byref(iid),ctypes.byref(factory))!=0:raise RuntimeError("DXGI factory unavailable")
 rows=[]
 try:
  enum=method(factory,12,wintypes.LONG,wintypes.UINT,ctypes.POINTER(ctypes.c_void_p))
  for index in range(64):
   adapter=ctypes.c_void_p();result=enum(factory,index,ctypes.byref(adapter))
   if result&0xffffffff==0x887a0002:break
   if result!=0 or not adapter:raise RuntimeError("DXGI adapter enumeration failed")
   try:
    desc=DESC();get=method(adapter,10,wintypes.LONG,ctypes.POINTER(DESC))
    if get(adapter,ctypes.byref(desc))!=0:raise RuntimeError("DXGI adapter description unavailable")
    rows.append({"index":index,"description":desc.Description,"vendorId":int(desc.VendorId),"deviceId":int(desc.DeviceId),"dedicatedVideoMemory":int(desc.DedicatedVideoMemory),"sharedSystemMemory":int(desc.SharedSystemMemory),"luid":f"{desc.AdapterLuid.HighPart&0xffffffff:08x}:{desc.AdapterLuid.LowPart:08x}","flags":int(desc.Flags)})
   finally:release(adapter)
  else:raise RuntimeError("DXGI adapter enumeration bound exceeded")
 finally:release(factory)
 return rows

def _peak_memory():
 if sys.platform!="win32":return None
 try:
  import ctypes
  from ctypes import wintypes
  class Counters(ctypes.Structure):_fields_=[("cb",wintypes.DWORD),("PageFaultCount",wintypes.DWORD)]+[(n,ctypes.c_size_t) for n in ("PeakWorkingSetSize","WorkingSetSize","QuotaPeakPagedPoolUsage","QuotaPagedPoolUsage","QuotaPeakNonPagedPoolUsage","QuotaNonPagedPoolUsage","PagefileUsage","PeakPagefileUsage")]
  value=Counters();value.cb=ctypes.sizeof(value);current=ctypes.windll.kernel32.GetCurrentProcess;current.restype=wintypes.HANDLE;query=ctypes.windll.psapi.GetProcessMemoryInfo;query.argtypes=[wintypes.HANDLE,ctypes.c_void_p,wintypes.DWORD]
  if query(current(),ctypes.byref(value),value.cb):return {"peakWorkingSetBytes":value.PeakWorkingSetSize,"workingSetBytes":value.WorkingSetSize,"peakCommitBytes":value.PeakPagefileUsage}
 except (OSError,AttributeError):pass
 return None

class LightRenderer:
 def __init__(self,source_root,source_receipt,models_root,models_receipt,image,landmarks,expected_sha,device="directml",threads=4,*,device_id=None,core_root=None,manifest_sha256=None):
  _offline_guards()
  if device not in ("cpu","directml") or device=="directml" and sys.platform!="win32":raise ValueError("Requested light preparation provider is unavailable")
  if type(threads) is not int or not 1<=threads<=16 or device_id is not None and (type(device_id) is not int or not 0<=device_id<=65535):raise ValueError("Invalid light threads/device id")
  if not isinstance(expected_sha,str) or not HASH.fullmatch(expected_sha):raise ValueError("Exact source SHA required")
  self.requested_device=device;self.device=device;self.device_id=device_id;self.threads=threads;self.fallback_reason=None;self.adapter_selection={"strategy":"not-requested","adapters":[],"selected":None};self.upstream=_verify_source(source_root,source_receipt);geometry=_geometry(core_root)
  import numpy as np
  import cv2
  from PIL import Image
  self.np,self.cv2,self.Image=np,cv2,Image;cv2.setNumThreads(threads)
  raw,actual_sha=_read(image,20*1024*1024)
  if actual_sha!=expected_sha:raise ValueError("Source PNG differs from program-provided SHA")
  original=Image.open(io.BytesIO(raw))
  if original.format!="PNG" or original.width*original.height>40000000 or min(original.size)<128:raise ValueError("A bounded canonical PNG is required")
  original.load()
  if original.convert("RGBA").getchannel("A").getextrema()!=(255,255):raise ValueError("Light source must have an opaque photographic background")
  self.source=original.convert("RGB");self.source_sha256=actual_sha;w,h=self.source.size
  metadata=_json(_read(landmarks,512*1024)[0]);points=metadata.get("landmarks")
  if points is None:
   faces=metadata.get("faceLandmarks");points=faces[0] if isinstance(faces,list) and len(faces)==1 else None
  if metadata.get("source_sha256")!=expected_sha or not isinstance(points,list) or len(points)!=478:raise ValueError("Exact source-bound 478 landmarks required")
  points=geometry.points_from_json(metadata,w,h);self.points=np.array(points,dtype=np.float64);self.ratios=geometry.baseline_ratios(points);self.geometry=geometry.crop_geometry(points,w,h)
  self.source_metadata={k:v for k,v in metadata.items() if k not in ("landmarks","faceLandmarks")};self.original=np.array(self.source)
  self.matrix=np.array(self.geometry["originalToCrop"],dtype=np.float32);self.inverse=np.array(self.geometry["cropToOriginal"],dtype=np.float32)
  self.crop=cv2.warpAffine(self.original,self.matrix[:2],(512,512),flags=cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE)
  mask_bytes=_read(_within(source_root,"src/utils/resources/mask_template.png"),1024*1024)[0];mask=np.array(Image.open(io.BytesIO(mask_bytes)).convert("RGB"))
  self.mask_orig=cv2.warpAffine(mask,self.inverse[:2],(w,h),flags=cv2.INTER_LINEAR).astype(np.float32)/255.
  self.manifest,self.model_manifest_sha256,verified=verify_model_manifest(models_root,models_receipt,manifest_sha256 or MODEL_MANIFEST_SHA256)
  self.model_inputs=[{k:v for k,v in row.items() if not k.startswith("_")} for row in verified]
  import onnxruntime as ort
  ort.disable_telemetry_events();available=ort.get_available_providers()
  if "CPUExecutionProvider" not in available:raise ValueError("CPU ONNX provider is not installed")
  self.sessions={};self.session_load_seconds={};started=time.perf_counter()
  if device=="directml":
   try:
    adapters=enumerate_directml_adapters();chosen=choose_directml_adapter(adapters) if device_id is None else next(row for row in adapters if row["index"]==device_id and not row["flags"]&2)
    self.adapter_selection={"strategy":"largest-dedicated-memory" if device_id is None else "explicit-developer-override","adapters":adapters,"selected":dict(chosen)};self.device_id=chosen["index"]
   except (RuntimeError,StopIteration,OSError):self.device="cpu";self.device_id=None;self.fallback_reason="未找到可使用的相容顯示卡，這次改用 CPU。"
   if "DmlExecutionProvider" not in available:self.device="cpu";self.device_id=None;self.fallback_reason="相容顯示卡元件目前無法使用，這次改用 CPU。"
  try:self._load_sessions(ort,verified)
  except Exception as error:
   if self.device!="directml" or isinstance(error,ValueError):raise
   self.sessions.clear();self.session_load_seconds.clear();self.device="cpu";self.device_id=None;self.fallback_reason="相容顯示卡無法啟動，這次改用 CPU。";self._load_sessions(ort,verified)
  expected_providers=["DmlExecutionProvider","CPUExecutionProvider"] if self.device=="directml" else ["CPUExecutionProvider"]
  self.device_label=("相容顯示卡（"+self.adapter_selection["selected"]["description"]+"）") if self.device=="directml" else "CPU"
  self.model_load_seconds=time.perf_counter()-started
  started=time.perf_counter();small=cv2.resize(self.crop,(256,256),interpolation=cv2.INTER_AREA);input=np.clip(small[None].astype(np.float32)/255.,0,1).transpose(0,3,1,2).copy()
  self.feature=self._run("appearance",{"image":input})[0];self.info=refine_motion(np,dict(zip(MOTION_KEYS,self._run("motion",{"image":input}))))
  self.source_kp=(self.info["kp"]@rotation(np,self.info["pitch"],self.info["yaw"],self.info["roll"])+self.info["exp"])*self.info["scale"][...,None];self.source_kp[...,:2]+=self.info["t"][:,None,:2];self.source_kp=self.source_kp.astype(np.float32)
  self.lip_baseline=float(self.ratios["lipGapRatio"]);self._neutral_lip_delta=None;self.initialize_lips();self.cache_seconds=time.perf_counter()-started;self.render_calls=0
  self.environment={"python":sys.version,"numpy":np.__version__,"opencv":cv2.__version__,"onnxruntime":ort.__version__,"engine":"onnxruntime","requestedDevice":device,"actualDevice":self.device,"providers":expected_providers,"deviceId":self.device_id,"deviceName":self.adapter_selection["selected"]["description"] if self.device=="directml" else "CPU","adapterSelection":self.adapter_selection,"fallbackReason":self.fallback_reason,"cpuNodeFallbackAllowed":self.device=="directml","wholeGraphErrorFallbackEnabled":False,"halfPrecision":False,"weightStorage":"fp16-initializers-cast-to-fp32","weightStorageIsLossy":True,"providerMeaning":"DirectML with allowed per-node CPU fallback" if self.device=="directml" else "CPU only","threads":threads,"torchImported":False,"upstreamPythonExecuted":False}
  self.cache_provenance={"featureShape":list(self.feature.shape),"keypointShape":list(self.source_kp.shape),"device":self.device,"dtype":"float32","computedOnce":True,"inputFloat32Sha256":hashlib.sha256(input.tobytes()).hexdigest()}
  _assert_no_heavy_imports()

 def _load_sessions(self,ort,verified):
  expected=["DmlExecutionProvider","CPUExecutionProvider"] if self.device=="directml" else ["CPUExecutionProvider"]
  for row in verified:
   role=row["role"];options=ort.SessionOptions();options.intra_op_num_threads=self.threads;options.inter_op_num_threads=1;options.execution_mode=ort.ExecutionMode.ORT_SEQUENTIAL;options.log_severity_level=3
   if self.device=="directml":options.enable_mem_pattern=False
   providers=[("DmlExecutionProvider",{"device_id":self.device_id}),"CPUExecutionProvider"] if self.device=="directml" else ["CPUExecutionProvider"]
   before=time.perf_counter();session=ort.InferenceSession(str(row["_file"]),sess_options=options,providers=providers);session.disable_fallback()
   if session.get_providers()!=expected:raise RuntimeError("ONNX provider silently fell back")
   self._validate_session(role,session)
   if _stamp(_plain(row["_file"]).stat())!=row["_stamp"]:raise ValueError("Light graph changed during session load")
   self.sessions[role]=session;self.session_load_seconds[role]=time.perf_counter()-before

 @staticmethod
 def _validate_session(role,session):
  n=INPUT_COUNT[role];expected=IO[role]
  for metadata,wanted in ((session.get_inputs(),expected[:n]),(session.get_outputs(),expected[n:])):
   if len(metadata)!=len(wanted) or any(x.name!=name or x.type!="tensor(float)" or tuple(x.shape)!=shape for x,(name,shape) in zip(metadata,wanted)):raise ValueError("Actual ONNX graph interface/dtype/shape differs: "+role)

 def _run(self,role,feeds):
  np=self.np;n=INPUT_COUNT[role];spec=IO[role]
  if set(feeds)!={name for name,_ in spec[:n]}:raise ValueError("Light inference feed names differ")
  for name,shape in spec[:n]:
   value=feeds[name]
   if not isinstance(value,np.ndarray) or value.dtype!=np.float32 or value.shape!=shape or not np.isfinite(value).all():raise ValueError("Invalid finite FP32 light input: "+role)
  result=self.sessions[role].run([name for name,_ in spec[n:]],feeds)
  if len(result)!=len(spec[n:]):raise ValueError("Light output count differs")
  for value,(_,shape) in zip(result,spec[n:]):
   if not isinstance(value,np.ndarray) or value.dtype!=np.float32 or value.shape!=shape or not np.isfinite(value).all():raise ValueError("Invalid finite FP32 light output: "+role)
  return result

 def initialize_lips(self):
  if self._neutral_lip_delta is None:
   np=self.np;ratio=np.array([[self.lip_baseline,self.lip_baseline]],dtype=np.float32)
   self._neutral_lip_delta=self._run("lip",{"features":np.concatenate([self.source_kp.reshape(1,-1),ratio],axis=1)})[0].reshape(1,21,3)

 def native_from_full(self,full):
  np,Image=self.np,self.Image
  if not isinstance(full,np.ndarray) or full.dtype!=np.uint8 or full.shape!=self.original.shape:raise ValueError("Native paste-back must match original RGB scene")
  sx,sy,cw,ch=self.geometry["outputViewport"]
  if tuple(full.shape[:2])==(720,1280) and [sx,sy,cw,ch]==[0,0,1280,720]:return Image.fromarray(full).convert("RGBA")
  return Image.fromarray(full).transform((1280,720),Image.Transform.EXTENT,(sx,sy,sx+cw,sy+ch),resample=Image.Resampling.BICUBIC).convert("RGBA")

 def native(self,p,lip_target=None,*,profile_bias=0.):
  np,cv2,Image=self.np,self.cv2,self.Image;closure=validate_controls(p,lip_target,self.lip_baseline);before=time.perf_counter();info=self.info
  delta=apply_profile_expression(apply_smile_expression(apply_lip_expression(apply_lip_shape(info["exp"].copy(),p),p),p),p,profile_bias,lip_target);gx=p.get("eyeballX",0);delta[0,11,0]+=gx*(.0007 if gx>0 else .001);delta[0,15,0]+=gx*(.001 if gx>0 else .0007)
  driving=(info["scale"][...,None]*(info["kp"]@rotation(np,info["pitch"]+p.get("pitchDegrees",0),info["yaw"]+p.get("yawDegrees",0),info["roll"]+p.get("rollDegrees",0))+delta)+info["t"][:,None,:]).astype(np.float32)
  if closure>0:
   ratio=np.array([[*self.ratios["eyeRatios"],self.ratios["targetOpenEyeRatio"]*(1-closure)]],dtype=np.float32)
   driving+=self._run("eye",{"features":np.concatenate([self.source_kp.reshape(1,-1),ratio],axis=1)})[0].reshape(1,21,3)
  if lip_target is not None:
   ratio=np.array([[self.lip_baseline,lip_target]],dtype=np.float32)
   driving+=self._run("lip",{"features":np.concatenate([self.source_kp.reshape(1,-1),ratio],axis=1)})[0].reshape(1,21,3)-self._neutral_lip_delta
  stitched=self._run("stitch",{"features":np.concatenate([self.source_kp.reshape(1,-1),driving.reshape(1,-1)],axis=1)})[0];driving+=stitched[:,:63].reshape(1,21,3);driving[...,:2]+=stitched[:,63:65].reshape(1,1,2)
  warped=self._run("warping",{"feature":self.feature,"driving":driving,"source":self.source_kp})[0];actual=self._run("generator",{"warped":warped})[0]
  raw=np.clip(actual[0].transpose(1,2,0)*255,0,255).astype(np.uint8)
  if float(raw.mean())<3:raise ValueError("Invalid black light neural result")
  full=np.clip(self.mask_orig*cv2.warpAffine(raw,self.inverse[:2],(self.original.shape[1],self.original.shape[0]),flags=cv2.INTER_LINEAR)+(1-self.mask_orig)*self.original,0,255).astype(np.uint8)
  output=self.native_from_full(full);self.render_calls+=1;_assert_no_heavy_imports()
  return output,Image.fromarray(raw),{"renderSeconds":time.perf_counter()-before,"rawNeuralSize":[512,512],"nativeFromOriginalPasteBack":True,"resized320Used":False,"lipTargetRatio":lip_target,"profileBias":profile_bias,"engine":"onnxruntime","actualDevice":self.device,"fallbackReason":self.fallback_reason,"computeDtype":"float32"}

 def provenance(self):
  _assert_no_heavy_imports()
  return {"upstream":self.upstream,"modelInputs":self.model_inputs,"modelManifestSha256":self.model_manifest_sha256,"officialWeightProvenance":self.manifest["officialWeights"],"environment":self.environment,"source":{"sha256":self.source_sha256,"size":list(self.source.size),"metadata":self.source_metadata,"ratios":self.ratios},"geometry":self.geometry,"sourceCache":self.cache_provenance,"modelLoadSeconds":self.model_load_seconds,"sessionLoadSeconds":self.session_load_seconds,"sourceCacheSeconds":self.cache_seconds,"modelRenderCalls":self.render_calls,"moduleAudit":{"forbiddenImported":[],"TorchImported":False,"InsightFaceWeightsLoaded":False,"203ModelLoaded":False},"weightStorageIsLossy":True,"memory":_peak_memory()}
