"""Offline-only human LivePortrait proof. No GUI, devices, network or product integration."""
from __future__ import annotations
import argparse,contextlib,datetime,hashlib,json,os,platform,shutil,socket,statistics,subprocess,sys,time,traceback
import importlib.abc
from pathlib import Path
from neutral_math import CONTROL_VERSION,SOURCE_REVISION,FPS,FRAME_COUNT,DURATION_SECONDS,MODEL_INPUTS,controls,points_from_json,baseline_ratios,crop_geometry

REPO=Path(__file__).resolve().parents[2]
ALLOWED_OUTPUT=REPO/"artifacts/local/neutral-motion-proof"
FORBIDDEN_IMPORTS=("insightface","src.utils.face_analysis_diy","src.utils.cropper","gradio","src.gradio_pipeline","src.live_portrait_pipeline")

def sha(path):
 h=hashlib.sha256()
 with Path(path).open("rb") as f:
  for b in iter(lambda:f.read(1048576),b""):h.update(b)
 return h.hexdigest()

def write_json(path,value):
 path=Path(path);pending=path.with_name(path.name+".pending")
 pending.write_text(json.dumps(value,ensure_ascii=False,indent=2,allow_nan=False)+"\n",encoding="utf-8")
 os.replace(pending,path)

def verify_source(root,receipt):
 required=["src/live_portrait_wrapper.py","src/config/models.yaml","src/config/inference_config.py","src/utils/helper.py","src/utils/camera.py","src/utils/crop.py","src/utils/resources/mask_template.png","src/utils/resources/lip_array.pkl"]
 result={"root":str(root),"requiredFiles":[]}
 if receipt:
  value=json.loads(receipt.read_text(encoding="utf-8-sig"))
  revision=value.get("revision",value.get("sourceRevision",value.get("commit")))
  if revision!=SOURCE_REVISION:raise ValueError("Source receipt revision differs from pinned official revision")
  entries=value.get("files",[])
  if isinstance(entries,dict):entries=[dict(path=k,**(v if isinstance(v,dict) else {"sha256":v})) for k,v in entries.items()]
  checked=set()
  for entry in entries:
   rel=entry.get("path",entry.get("name",""));p=(root/rel).resolve()
   if not p.is_relative_to(root) or not p.is_file():raise ValueError("Unsafe/missing declared source file")
   if sha(p)!=entry["sha256"]:raise ValueError("Source snapshot hash mismatch: "+rel)
   if "bytes" in entry and p.stat().st_size!=entry["bytes"]:raise ValueError("Source size mismatch")
   checked.add(rel.replace("\\","/"))
  if not set(required)<=checked:raise ValueError("Source receipt must include every required core/resource file")
  result.update(revision=revision,receipt=str(receipt),receiptSha256=sha(receipt),declaredFilesChecked=len(checked))
 else:
  revision=subprocess.check_output(["git","-C",str(root),"rev-parse","HEAD"],text=True).strip()
  dirty=subprocess.check_output(["git","-C",str(root),"status","--porcelain"],text=True)
  if revision!=SOURCE_REVISION or dirty:raise ValueError("Official source checkout must match exact pinned revision and be clean")
  result.update(revision=revision,clean=True)
 for rel in required:
  p=root/rel
  if not p.is_file():raise ValueError("Missing pinned source resource: "+rel)
  result["requiredFiles"].append({"path":rel,"sha256":sha(p),"bytes":p.stat().st_size})
 return result

def peak_memory():
 if sys.platform!="win32":return None
 try:
  import ctypes
  from ctypes import wintypes
  class Counters(ctypes.Structure):
   _fields_=[("cb",wintypes.DWORD),("PageFaultCount",wintypes.DWORD)]+[(n,ctypes.c_size_t) for n in ("PeakWorkingSetSize","WorkingSetSize","QuotaPeakPagedPoolUsage","QuotaPagedPoolUsage","QuotaPeakNonPagedPoolUsage","QuotaNonPagedPoolUsage","PagefileUsage","PeakPagefileUsage")]
  c=Counters();c.cb=ctypes.sizeof(c);handle=ctypes.windll.kernel32.GetCurrentProcess
  handle.restype=wintypes.HANDLE
  fn=ctypes.windll.psapi.GetProcessMemoryInfo;fn.argtypes=[wintypes.HANDLE,ctypes.c_void_p,wintypes.DWORD]
  if fn(handle(),ctypes.byref(c),c.cb):return {"peakWorkingSetBytes":c.PeakWorkingSetSize,"workingSetBytes":c.WorkingSetSize,"peakCommitBytes":c.PeakPagefileUsage}
 except Exception:return None

def main():
 p=argparse.ArgumentParser(description=__doc__)
 p.add_argument("--source-root",type=Path,required=True);p.add_argument("--source-receipt",type=Path)
 p.add_argument("--models-root",type=Path,required=True);p.add_argument("--image",type=Path,required=True)
 p.add_argument("--landmarks",type=Path,required=True);p.add_argument("--output",type=Path,required=True)
 p.add_argument("--phase",choices=("preflight","render"),default="preflight")
 p.add_argument("--device",choices=("cpu","cuda"),default="cpu")
 p.add_argument("--cpu-preflight",type=Path);p.add_argument("--threads",type=int,default=4)
 p.add_argument("--ffmpeg",default="ffmpeg");p.add_argument("--no-video",action="store_true")
 args=p.parse_args()
 sys.dont_write_bytecode=True
 out=args.output.resolve()
 if not out.is_relative_to(ALLOWED_OUTPUT.resolve()) or out==ALLOWED_OUTPUT.resolve():raise ValueError("Use a new child directory of artifacts/local/neutral-motion-proof")
 out.mkdir(parents=True,exist_ok=False)
 evidence={"schemaVersion":1,"status":"running","phase":args.phase,"device":args.device,"startedAtUtc":datetime.datetime.now(datetime.timezone.utc).isoformat(),"offlineOnly":True,"sourceRevision":SOURCE_REVISION,"controlVersion":CONTROL_VERSION,"pid":os.getpid(),
  "quality":{"naturalness":"NOT_REVIEWED","neutralAppearance":"NOT_REVIEWED","headMotion":"NOT_REVIEWED","gaze":"NOT_REVIEWED","blink":"NOT_REVIEWED","breathing":"NOT_IMPLEMENTED"},
  "boundaries":{"appOrUIOpened":False,"physicalCameraOpened":False,"virtualCameraOpened":False,"meetingAppOpened":False,"networkUsedByRunner":False,"paidServiceUsed":False,"CUDARequiredForPlayback":False,"InsightFaceImported":False,"InsightFaceWeightsLoaded":False,"203LandmarkModelLoaded":False},
  "frameTimings":[],"failures":[]}
 receipt=out/"evidence.json";write_json(receipt,evidence)
 started=time.perf_counter()
 try:
  if args.phase=="preflight" and args.device!="cpu":raise ValueError("Initial eight-frame preflight must use CPU")
  class BlockNonCoreImports(importlib.abc.MetaPathFinder):
   def find_spec(self,fullname,path=None,target=None):
    if any(fullname==bad or fullname.startswith(bad+".") for bad in FORBIDDEN_IMPORTS):
     raise ImportError("Offline core proof refuses import: "+fullname)
    return None
  sys.meta_path.insert(0,BlockNonCoreImports())
  def deny_outbound(event,args):
   if event=="socket.connect":raise RuntimeError("Offline proof refuses any outgoing network connection")
  sys.addaudithook(deny_outbound)
  evidence["runnerInputs"]=[{"path":str(Path(__file__).resolve()),"sha256":sha(__file__)},{"path":str(Path(__file__).with_name("neutral_math.py")),"sha256":sha(Path(__file__).with_name("neutral_math.py"))}]
  snapshot=out/"runner-snapshot";snapshot.mkdir()
  for item in evidence["runnerInputs"]:
   copied=snapshot/Path(item["path"]).name;shutil.copyfile(item["path"],copied)
   if sha(copied)!=item["sha256"]:raise RuntimeError("Runner changed during snapshot")
  root=args.source_root.resolve();models=args.models_root.resolve()
  evidence["upstream"]=verify_source(root,args.source_receipt)
  evidence["modelInputs"]=[]
  for receipt_name in ("environment.json","models-metadata.json","models-receipt.json","license-provenance.json"):
   bound=models.parent/receipt_name
   if bound.is_file():evidence[receipt_name]={"path":str(bound),"sha256":sha(bound)}
  for rel,(length,digest) in MODEL_INPUTS.items():
   f=models/rel
   if not f.is_file() or f.stat().st_size!=length or sha(f)!=digest:raise ValueError("Official model byte/hash mismatch: "+rel)
   evidence["modelInputs"].append({"file":str(f),"relativePath":rel,"bytes":length,"sha256":digest})
  if args.phase=="render":
   if args.cpu_preflight is None:raise ValueError("Render requires a completed --cpu-preflight evidence JSON")
   pre=json.loads(args.cpu_preflight.read_text(encoding="utf-8"))
   if pre.get("status")!="generated-awaiting-review" or pre.get("phase")!="preflight" or pre.get("device")!="cpu" or pre.get("sourceRevision")!=SOURCE_REVISION or len(pre.get("frameTimings",[]))!=8:raise ValueError("CPU preflight did not complete successfully")
   evidence["cpuPreflight"]={"path":str(args.cpu_preflight.resolve()),"sha256":sha(args.cpu_preflight),"role":"Core CPU FP32 compatibility/timing only; original v1 control timing differs. Current v2 has exactly2 closed samples perblink; see runner snapshots and this run controls.json.","controlTimingChanged":True,"originalRunnerInputs":pre.get("runnerInputs")}
  if not 1<=args.threads<=16:raise ValueError("CPU threads must be1..16")
  import numpy as np
  import cv2
  import torch
  from PIL import Image,ImageDraw
  torch.set_num_threads(args.threads)
  if args.device=="cuda" and not torch.cuda.is_available():raise ValueError("Requested optional preparation GPU is not available")
  torch.manual_seed(8317);np.random.seed(8317)
  evidence["environment"]={"python":sys.version,"platform":platform.platform(),"torch":torch.__version__,"numpy":np.__version__,"opencv":cv2.__version__,"threads":args.threads,"halfPrecision":False,"torchCompile":False,"deviceName":torch.cuda.get_device_name(0) if args.device=="cuda" else platform.processor()}
  source=Image.open(args.image);source.load()
  if source.width*source.height>40000000 or min(source.size)<128:raise ValueError("Invalid bounded canonical source")
  source=source.convert("RGB");width,height=source.size;source_digest=sha(args.image)
  lm=json.loads(args.landmarks.read_text(encoding="utf-8-sig"))
  declared=lm.get("source_sha256",lm.get("canonical_sha256",lm.get("sha256")))
  if not isinstance(declared,str) or len(declared)!=64 or declared!=source_digest:raise ValueError("MediaPipe metadata must bind the exact canonical PNG SHA-256")
  pts=points_from_json(lm,width,height);ratios=baseline_ratios(pts);geometry=crop_geometry(pts,width,height)
  evidence["source"]={"image":str(args.image.resolve()),"sha256":source_digest,"width":width,"height":height,"landmarks":str(args.landmarks.resolve()),"landmarksSha256":sha(args.landmarks),"pointCount":len(pts),"metadata":{k:v for k,v in lm.items() if k not in ("landmarks","faceLandmarks")},"ratios":ratios}
  if args.phase=="render" and pre.get("source",{}).get("sha256")!=source_digest:raise ValueError("CPU preflight source differs from render source")
  shutil.copyfile(args.image,out/"source.png");shutil.copyfile(args.landmarks,out/"landmarks.json")
  write_json(out/"crop-geometry.json",geometry)
  for f in ("LICENSE","readme.md"):
   if (root/f).is_file():shutil.copyfile(root/f,out/("upstream-"+Path(f).name))
  orig=np.array(source);m=np.array(geometry["originalToCrop"],dtype=np.float32)
  inverse=np.array(geometry["cropToOriginal"],dtype=np.float32)
  cropped=cv2.warpAffine(orig,m[:2],(512,512),flags=cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE)
  Image.fromarray(cropped).save(out/"source-crop-512.png")
  # Import ONLY the core wrapper and pure geometry. Never import the stock pipeline/Cropper.
  sys.path.insert(0,str(root))
  from src.config.inference_config import InferenceConfig
  from src.live_portrait_wrapper import LivePortraitWrapper
  from src.utils.camera import get_rotation_matrix
  from src.utils.crop import prepare_paste_back,paste_back
  cfg=InferenceConfig(flag_force_cpu=args.device=="cpu",flag_use_half_precision=False,flag_do_torch_compile=False)
  cfg.models_config=str(root/"src/config/models.yaml")
  for key,rel in zip(("checkpoint_F","checkpoint_M","checkpoint_W","checkpoint_G","checkpoint_S"),MODEL_INPUTS):
   setattr(cfg,key,str(models/rel))
  load_start=time.perf_counter();wrapper=LivePortraitWrapper(cfg)
  wrapper.inference_ctx=contextlib.nullcontext  # Explicit FP32, also avoids unsupported CPU float16 autocast warnings in Torch2.0.
  evidence["FP32Context"]="contextlib.nullcontext; no AMP"
  if args.device=="cuda":torch.cuda.synchronize()
  evidence["modelLoadSeconds"]=time.perf_counter()-load_start
  cache_start=time.perf_counter()
  with torch.inference_mode():
   prepared=wrapper.prepare_source(cv2.resize(cropped,(256,256),interpolation=cv2.INTER_AREA))
   feature=wrapper.extract_feature_3d(prepared)
   info=wrapper.get_kp_info(prepared)
   source_kp=wrapper.transform_keypoint(info)
  if args.device=="cuda":torch.cuda.synchronize()
  if feature.device.type!=args.device or source_kp.device.type!=args.device or feature.dtype!=torch.float32 or source_kp.dtype!=torch.float32:raise RuntimeError("Actual cached tensors do not match requested FP32 device")
  evidence["sourceCacheSeconds"]=time.perf_counter()-cache_start
  evidence["sourceCache"]={"featureShape":list(feature.shape),"keypointShape":list(source_kp.shape),"featureDevice":str(feature.device),"keypointDevice":str(source_kp.device),"featureDtype":str(feature.dtype),"keypointDtype":str(source_kp.dtype),"computedOnce":True}
  mask=np.array(Image.open(root/"src/utils/resources/mask_template.png").convert("RGB"))
  mask_orig=prepare_paste_back(mask,inverse,(width,height))
  Image.fromarray(np.round(mask_orig*255).astype(np.uint8)).save(out/"pasteback-mask.png")
  (out/"frames").mkdir();(out/"raw-crops").mkdir()
  indices=[0,14,15,33,54,69,80,95] if args.phase=="preflight" else list(range(FRAME_COUNT))
  evidence["proofPlan"]={"fps":FPS,"durationSeconds":DURATION_SECONDS,"frameCount":FRAME_COUNT,"renderedIndices":indices,"outputSize":[320,180],"controls":"direct official gradio pose/gaze formulas; neutral source expression; MediaPipe scalar eye ratios",
   "stitching":True,"lipRetargeting":False,"smileOffsets":0,"winkOffsets":0,"eyebrowOffsets":0,"mouthExpressionOffsets":0,"breathing":False}
  write_json(receipt,evidence)
  selected=[];control_log=[]
  write_json(out/"controls.json",[controls(i) for i in indices])
  evidence["proofPlan"]["fullyClosedSampleCounts"]={name:sum(controls(i)["label"]==name and controls(i)["eyeClosure"]>.999 for i in range(FRAME_COUNT)) for name in ("blink-one","blink-two")}
  evidence["proofPlan"]["blinkEventSeconds"]=.5
  evidence["proofPlan"]["closedSampledDurationSeconds"]=2/FPS
  for index in indices:
   control=controls(index);before=time.perf_counter()
   with torch.inference_mode():
    rotation=get_rotation_matrix(info["pitch"]+control["pitchDegrees"],info["yaw"]+control["yawDegrees"],info["roll"]+control["rollDegrees"])
    delta=info["exp"].clone()  # Every frame starts from the SOURCE expression; never accumulates offsets.
    gx,gy=control["eyeballX"],control["eyeballY"]
    # Official gradio_pipeline.update_delta_new_eyeball_direction, with gy=0 in this proof.
    delta[0,11,0]+=gx*(.0007 if gx>0 else .001)
    delta[0,15,0]+=gx*(.001 if gx>0 else .0007)
    delta[0,11,1]+=gy*-.001
    delta[0,15,1]+=gy*-.001
    blink=-gy/2.
    delta[0,11,1]+=blink*-.001;delta[0,13,1]+=blink*.0003
    delta[0,15,1]+=blink*-.001;delta[0,16,1]+=blink*.0003
    driven=info["scale"][...,None]*(info["kp"]@rotation+delta)+info["t"][:,None,:]
    eye_delta_norm=0.
    if control["eyeClosure"]>0:
     left,right=ratios["eyeRatios"];target=ratios["targetOpenEyeRatio"]*(1-control["eyeClosure"])
     eye_ratio=torch.tensor([[left,right,target]],dtype=torch.float32,device=wrapper.device)
     eye_delta=wrapper.retarget_eye(source_kp,eye_ratio)
     eye_delta_norm=float(torch.linalg.vector_norm(eye_delta).item());driven=driven+eye_delta
    driven=wrapper.stitching(source_kp,driven)
    raw=wrapper.parse_output(wrapper.warp_decode(feature,source_kp,driven)["out"])[0]
   if args.device=="cuda":torch.cuda.synchronize()
   if raw.shape!=(512,512,3):raise ValueError("Unexpected decoder image dimensions")
   if not np.isfinite(raw).all() or float(raw.mean())<3:raise ValueError("Decoder output is invalid/black")
   Image.fromarray(raw).save(out/"raw-crops"/("frame-%03d.png"%index))
   full=paste_back(raw,inverse,orig,mask_orig)
   sx,sy,cw,ch=geometry["outputViewport"]
   output=Image.fromarray(full).transform((320,180),Image.Transform.EXTENT,(sx,sy,sx+cw,sy+ch),resample=Image.Resampling.BICUBIC)
   target=out/"frames"/("frame-%03d.png"%index);output.save(target)
   if index in (0,14,15,33,54,69,80,95):
    Image.fromarray(full).save(out/("full-frame-%03d.png"%index));selected.append((index,control["label"],output.copy()))
   elapsed=time.perf_counter()-before
   row={"frame":index,"timeSeconds":index/FPS,"label":control["label"],"renderAndSaveSeconds":elapsed,"eyeDeltaL2":eye_delta_norm,"outputSha256":sha(target),"memory":peak_memory()}
   evidence["frameTimings"].append(row);control_log.append(control);write_json(receipt,evidence)
   print(json.dumps({"event":"frame","frame":index,"label":control["label"],"seconds":round(elapsed,3)}),flush=True)
  forbidden=[name for name in sys.modules if any(name==bad or name.startswith(bad+".") for bad in FORBIDDEN_IMPORTS)]
  if forbidden:raise RuntimeError("Forbidden model/UI pipeline unexpectedly imported: "+repr(forbidden))
  evidence["moduleAudit"]={"forbiddenImported":[],"onlyCoreWrapper":True}
  write_json(out/"controls.json",control_log)
  sheet=Image.new("RGB",(960,3*210),(15,15,15));draw=ImageDraw.Draw(sheet)
  for j,(index,label,img) in enumerate(selected):
   x=(j%3)*320;y=(j//3)*210;sheet.paste(img,(x,y));draw.text((x+6,y+184),"%03d %.3fs %s"%(index,index/FPS,label),fill="white")
  sheet.save(out/"contact-sheet.png")
  if args.phase=="render" and not args.no_video:
   exe=shutil.which(args.ffmpeg) if not Path(args.ffmpeg).is_file() else str(Path(args.ffmpeg).resolve())
   if not exe:raise FileNotFoundError("FFmpeg unavailable; PNG proof retained")
   video=out/"neutral-motion-16s-6fps-320x180.webm"
   command=[exe,"-hide_banner","-loglevel","error","-nostdin","-n","-framerate",str(FPS),"-i",str(out/"frames/frame-%03d.png"),"-frames:v",str(FRAME_COUNT),"-an","-c:v","libvpx-vp9","-crf","20","-b:v","0","-pix_fmt","yuv420p",str(video)]
   encoded=subprocess.run(command,capture_output=True,text=True,timeout=180)
   (out/"ffmpeg-stderr.txt").write_text(encoded.stderr,encoding="utf-8")
   if encoded.returncode:raise RuntimeError("Offline CPU video encoding failed; raw PNG frames retained")
   evidence["video"]={"encoderExecutable":exe,"encoderExecutableSha256":sha(exe),"path":str(video),"sha256":sha(video),"bytes":video.stat().st_size,"fps":FPS,"frames":FRAME_COUNT,"durationSeconds":DURATION_SECONDS,"encoder":"libvpx-vp9 CPU","command":command}
  times=[r["renderAndSaveSeconds"] for r in evidence["frameTimings"]]
  evidence.update(status="generated-awaiting-review",timingSummary={"frames":len(times),"totalFrameSeconds":sum(times),"meanFrameSeconds":statistics.mean(times),"medianFrameSeconds":statistics.median(times),"estimated96FrameSeconds":statistics.mean(times)*FRAME_COUNT,"totalProcessSeconds":time.perf_counter()-started},memory=peak_memory())
  if args.device=="cuda":evidence["preparationGPU"]={"name":torch.cuda.get_device_name(0),"peakAllocatedBytes":torch.cuda.max_memory_allocated(),"playbackUsesTorch":False}
 except BaseException as error:
  evidence["status"]="interrupted" if isinstance(error,KeyboardInterrupt) else "failed"
  evidence["failures"].append({"type":type(error).__name__,"message":str(error),"traceback":traceback.format_exc()})
  evidence["elapsedSeconds"]=time.perf_counter()-started
  print(json.dumps({"event":"failed","error":str(error),"evidence":str(receipt)}),flush=True)
 finally:
  evidence["finishedAtUtc"]=datetime.datetime.now(datetime.timezone.utc).isoformat();write_json(receipt,evidence)
 print(json.dumps({"event":"completed","status":evidence["status"],"evidence":str(receipt),"timing":evidence.get("timingSummary")}),flush=True)
 return 0 if evidence["status"]=="generated-awaiting-review" else 1

if __name__=="__main__":raise SystemExit(main())
