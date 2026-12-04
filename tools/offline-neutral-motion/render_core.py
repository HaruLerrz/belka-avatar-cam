"""Pinned local human core shared by offline asset generators. No stock pipeline."""
from __future__ import annotations
import contextlib,hashlib,importlib.abc,json,os,sys,time
from pathlib import Path
from proof import verify_source,sha,peak_memory,FORBIDDEN_IMPORTS
from neutral_math import MODEL_INPUTS,points_from_json,baseline_ratios,crop_geometry,SOURCE_REVISION

def install_offline_guards():
 sys.dont_write_bytecode=True
 class Block(importlib.abc.MetaPathFinder):
  def find_spec(self,fullname,path=None,target=None):
   if any(fullname==bad or fullname.startswith(bad+".") for bad in FORBIDDEN_IMPORTS):
    raise ImportError("Local human generator refuses "+fullname)
   return None
 sys.meta_path.insert(0,Block())
 def audit(event,args):
  if event=="socket.connect":raise RuntimeError("Local generator refuses outgoing network connections")
 sys.addaudithook(audit)

class HumanRenderer:
 def __init__(self,source_root,source_receipt,models_root,models_receipt,image,landmarks,expected_sha,device="auto",threads=4):
  install_offline_guards()
  self.upstream=verify_source(Path(source_root).resolve(),Path(source_receipt).resolve())
  self.model_inputs=[]
  models=Path(models_root).resolve()
  for rel,(length,digest) in MODEL_INPUTS.items():
   p=models/rel
   if not p.is_file() or p.stat().st_size!=length or sha(p)!=digest:raise ValueError("Missing or changed official model: "+rel)
   self.model_inputs.append({"path":rel,"bytes":length,"sha256":digest})
  self.model_manifest_sha256=sha(models_receipt)
  import numpy as np
  import cv2
  import torch
  from PIL import Image
  self.np,self.cv2,self.torch,self.Image=np,cv2,torch,Image
  if not 1<=threads<=16:raise ValueError("threads must be1..16")
  torch.set_num_threads(threads);torch.manual_seed(8317);np.random.seed(8317)
  self.device=("cuda" if torch.cuda.is_available() else "cpu") if device=="auto" else device
  if self.device not in ("cpu","cuda") or self.device=="cuda" and not torch.cuda.is_available():raise ValueError("Requested preparation device is unavailable; use CPU/auto")
  self.environment={"python":sys.version,"torch":torch.__version__,"numpy":np.__version__,"opencv":cv2.__version__,"requestedDevice":device,"actualDevice":self.device,"halfPrecision":False,"torchCompile":False,"threads":threads,"deviceName":torch.cuda.get_device_name(0) if self.device=="cuda" else "CPU","mps":"not enabled/tested by this generator"}
  self.image_path=Path(image).resolve();self.landmark_path=Path(landmarks).resolve()
  self.source_sha256=sha(self.image_path)
  if self.source_sha256!=expected_sha:raise ValueError("Source PNG differs from program-provided SHA-256")
  original=Image.open(self.image_path);original.load()
  if original.format!="PNG" or original.width*original.height>40000000 or min(original.size)<128:raise ValueError("A bounded canonical PNG is required")
  if original.convert("RGBA").getchannel("A").getextrema()!=(255,255):raise ValueError("Motion source must have an opaque photographic background")
  self.source=original.convert("RGB");w,h=self.source.size
  metadata=json.loads(self.landmark_path.read_text(encoding="utf-8-sig"))
  if metadata.get("source_sha256")!=expected_sha:raise ValueError("Landmark metadata is bound to another source")
  self.points=points_from_json(metadata,w,h)
  self.ratios=baseline_ratios(self.points);self.geometry=crop_geometry(self.points,w,h)
  self.source_metadata={k:v for k,v in metadata.items() if k not in ("landmarks","faceLandmarks")}
  self.original=np.array(self.source)
  self.matrix=np.array(self.geometry["originalToCrop"],dtype=np.float32)
  self.inverse=np.array(self.geometry["cropToOriginal"],dtype=np.float32)
  self.crop=cv2.warpAffine(self.original,self.matrix[:2],(512,512),flags=cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE)
  root=Path(source_root).resolve();sys.path.insert(0,str(root))
  from src.config.inference_config import InferenceConfig
  from src.live_portrait_wrapper import LivePortraitWrapper
  from src.utils.camera import get_rotation_matrix
  from src.utils.crop import prepare_paste_back,paste_back
  self.rotation,self.paste_back=get_rotation_matrix,paste_back
  cfg=InferenceConfig(flag_force_cpu=self.device=="cpu",flag_use_half_precision=False,flag_do_torch_compile=False)
  cfg.models_config=str(root/"src/config/models.yaml")
  for key,rel in zip(("checkpoint_F","checkpoint_M","checkpoint_W","checkpoint_G","checkpoint_S"),MODEL_INPUTS):setattr(cfg,key,str(models/rel))
  started=time.perf_counter();self.wrapper=LivePortraitWrapper(cfg);self.wrapper.inference_ctx=contextlib.nullcontext
  if self.device=="cuda":torch.cuda.synchronize()
  self.model_load_seconds=time.perf_counter()-started
  started=time.perf_counter()
  with torch.inference_mode():
   inp=self.wrapper.prepare_source(cv2.resize(self.crop,(256,256),interpolation=cv2.INTER_AREA))
   self.feature=self.wrapper.extract_feature_3d(inp)
   self.info=self.wrapper.get_kp_info(inp)
   self.source_kp=self.wrapper.transform_keypoint(self.info)
  if self.device=="cuda":torch.cuda.synchronize()
  if self.feature.device.type!=self.device or self.feature.dtype!=torch.float32:raise RuntimeError("Actual feature device/dtype mismatch")
  self.cache_seconds=time.perf_counter()-started;self.render_calls=0
  mask=np.array(Image.open(root/"src/utils/resources/mask_template.png").convert("RGB"))
  self.mask_orig=prepare_paste_back(mask,self.inverse,(w,h))
  self.cache_provenance={"featureShape":list(self.feature.shape),"keypointShape":list(self.source_kp.shape),"device":str(self.feature.device),"dtype":str(self.feature.dtype),"computedOnce":True}

 def render(self,p):
  forbidden=("smile","wink","eyebrow","lipVariation0","lipVariation1","lipVariation2","lipVariation3")
  if any(p.get(k,0)!=0 for k in forbidden) or p.get("lipRetargeting",False):raise ValueError("Non-neutral expression controls are prohibited")
  torch,np,Image=self.torch,self.np,self.Image;info=self.info
  started=time.perf_counter();eye_details=None
  with torch.inference_mode():
   rotation=self.rotation(info["pitch"]+p.get("pitchDegrees",0),info["yaw"]+p.get("yawDegrees",0),info["roll"]+p.get("rollDegrees",0))
   delta=info["exp"].clone()
   gx,gy=p.get("eyeballX",0),p.get("eyeballY",0)
   if abs(gx)>30 or abs(gy)>63:raise ValueError("Gaze exceeds official slider limits")
   delta[0,11,0]+=gx*(.0007 if gx>0 else .001);delta[0,15,0]+=gx*(.001 if gx>0 else .0007)
   delta[0,11,1]+=gy*-.001;delta[0,15,1]+=gy*-.001
   blink=-gy/2.
   delta[0,11,1]+=blink*-.001;delta[0,13,1]+=blink*.0003
   delta[0,15,1]+=blink*-.001;delta[0,16,1]+=blink*.0003
   driven=info["scale"][...,None]*(info["kp"]@rotation+delta)+info["t"][:,None,:]
   closure=float(p.get("eyeClosure",0))
   if not 0<=closure<=1:raise ValueError("Invalid eye closure")
   if closure>0:
    left,right=self.ratios["eyeRatios"];target=self.ratios["targetOpenEyeRatio"]*(1-closure)
    ratio=torch.tensor([[left,right,target]],dtype=torch.float32,device=self.wrapper.device)
    d=self.wrapper.retarget_eye(self.source_kp,ratio)
    eye_details={"closure":closure,"targetRatio":target,"deltaL2":float(torch.linalg.vector_norm(d).item()),"keypointDeltas":d[0].detach().cpu().tolist()}
    driven=driven+d
   driven=self.wrapper.stitching(self.source_kp,driven)
   raw=self.wrapper.parse_output(self.wrapper.warp_decode(self.feature,self.source_kp,driven)["out"])[0]
  if self.device=="cuda":torch.cuda.synchronize()
  if raw.shape!=(512,512,3) or float(raw.mean())<3:raise RuntimeError("Invalid/black neural output")
  full=self.paste_back(raw,self.inverse,self.original,self.mask_orig)
  sx,sy,cw,ch=self.geometry["outputViewport"]
  output=Image.fromarray(full).transform((320,180),Image.Transform.EXTENT,(sx,sy,sx+cw,sy+ch),resample=Image.Resampling.BICUBIC).convert("RGBA")
  self.render_calls+=1
  return output,Image.fromarray(raw),{"renderSeconds":time.perf_counter()-started,"eyeRetargeting":eye_details}

 def provenance(self):
  imported=[n for n in sys.modules if any(n==b or n.startswith(b+".") for b in FORBIDDEN_IMPORTS)]
  if imported:raise RuntimeError("Forbidden imports: "+repr(imported))
  value={"upstream":self.upstream,"modelInputs":self.model_inputs,"modelManifestSha256":self.model_manifest_sha256,"environment":self.environment,
   "source":{"sha256":self.source_sha256,"size":list(self.source.size),"metadata":self.source_metadata,"ratios":self.ratios},"geometry":self.geometry,
   "sourceCache":self.cache_provenance,"modelLoadSeconds":self.model_load_seconds,"sourceCacheSeconds":self.cache_seconds,"modelRenderCalls":self.render_calls,
   "moduleAudit":{"forbiddenImported":[],"InsightFaceWeightsLoaded":False,"203ModelLoaded":False},"memory":peak_memory()}
  if self.device=="cuda":value["GPUpeakAllocatedBytes"]=self.torch.cuda.max_memory_allocated()
  return value
