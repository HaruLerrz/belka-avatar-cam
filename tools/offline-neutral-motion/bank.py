"""Local PNG-atlas worker. Stdout is bounded NDJSON; ordinary playback needs no Python/GPU."""
from __future__ import annotations
import argparse,contextlib,datetime,hashlib,json,math,os,re,shutil,sys,time,traceback,zipfile
from pathlib import Path
from bank_math import FPS,RECIPE_VERSION,CLIP_DURATIONS,clip_controls,zero
from neutral_math import SOURCE_REVISION
from proof import sha,write_json
from render_core import HumanRenderer

def emit(event,**values):
 print(json.dumps({"event":event,**values},ensure_ascii=True,allow_nan=False),flush=True)

def inside(root,file,kind="file"):
 root=Path(root).resolve();p=Path(file).resolve()
 if p==root or not p.is_relative_to(root):raise ValueError("Path must be a child of its fixed allowed root")
 if kind=="file" and not p.is_file():raise ValueError("Missing canonical input file")
 return p

def rgba_hash(image):return hashlib.sha256(image.convert("RGBA").tobytes()).hexdigest()

def pack_atlas(frames,neutral,columns=8):
 from PIL import Image
 if not frames or columns<1:raise ValueError("Invalid atlas")
 rows=math.ceil(len(frames)/columns)
 atlas=Image.new("RGBA",(columns*320,rows*180))
 for i in range(columns*rows):atlas.paste(frames[i] if i<len(frames) else neutral,((i%columns)*320,(i//columns)*180))
 return atlas,rows

def validate_assets(folder,manifest):
 from PIL import Image
 files=["motion.json","source.png","idle.png","nod.png","look-left.png","look-right.png"]
 if sha(folder/"source.png")!=manifest["source"]["source_sha256"]:raise ValueError("Source byte binding failed")
 src=Image.open(folder/"source.png");decoded=src.width*src.height*4
 if [src.width,src.height]!=[manifest["source"]["canonical"]["width"],manifest["source"]["canonical"]["height"]]:raise ValueError("Canonical source dimensions changed")
 neutral=manifest["neutral_frame_sha256"]
 for clip in manifest["clips"]:
  p=folder/clip["file"]
  if sha(p)!=clip["sha256"]:raise ValueError("Atlas byte hash mismatch")
  with Image.open(p) as source:
   image=source.convert("RGBA");w,h=image.size
   if (w,h)!=(clip["columns"]*320,clip["rows"]*180) or w*h>16*1024*1024 or max(w,h)>16384:raise ValueError("Atlas dimensions exceed contract")
   if image.getchannel("A").getextrema()!=(255,255):raise ValueError("Atlas must be opaque")
   decoded+=w*h*4
   hashes=[]
   for i in range(clip["columns"]*clip["rows"]):
    x,y=(i%clip["columns"])*320,(i//clip["columns"])*180
    value=rgba_hash(image.crop((x,y,x+320,y+180)))
    if i in (0,clip["frame_count"]-1) or i>=clip["frame_count"]:
     if value!=neutral:raise ValueError("Neutral endpoint/padding pixels differ")
    hashes.append(value)
   if all(h==neutral for h in hashes[:clip["frame_count"]]):raise ValueError("Clip has no actual pixel variation")
 if decoded>96*1024*1024:raise ValueError("Decoded source/atlas memory exceeds96MiB")
 for name in files:
  if (folder/name).stat().st_size>32*1024*1024:raise ValueError("Bundle member exceeds32MiB")
 if sum((folder/name).stat().st_size for name in files)>96*1024*1024:raise ValueError("Expanded ZIP bytes exceed96MiB")
 return files,decoded

def main():
 ap=argparse.ArgumentParser(description=__doc__)
 for flag in ("source-root","source-receipt","models-root","input-root","image","landmarks","output-root","output"):
  ap.add_argument("--"+flag,type=Path,required=True)
 ap.add_argument("--models-receipt",type=Path)
 ap.add_argument("--source-id",required=True);ap.add_argument("--source-sha256",required=True)
 ap.add_argument("--device",choices=("auto","cpu","cuda"),default="auto");ap.add_argument("--threads",type=int,default=4)
 args=ap.parse_args();sys.dont_write_bytecode=True
 out=None;evidence=None;started=time.perf_counter()
 try:
  if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}",args.source_id):raise ValueError("Invalid fixed source ID")
  if not re.fullmatch(r"[0-9a-f]{64}",args.source_sha256):raise ValueError("Invalid fixed source SHA-256")
  image=inside(args.input_root,args.image);landmarks=inside(args.input_root,args.landmarks)
  out=inside(args.output_root,args.output,"new")
  if out.exists():raise ValueError("Output directory already exists; use a fresh job")
  out.mkdir(parents=True,exist_ok=False)
  evidence={"schemaVersion":1,"status":"running","pid":os.getpid(),"recipeVersion":RECIPE_VERSION,"sourceId":args.source_id,"sourceSha256":args.source_sha256,
   "startedAtUtc":datetime.datetime.now(datetime.timezone.utc).isoformat(),"blinkEnabled":True,
   "blinkPolicy":"New short-B candidate after user said much better:250ms close70/plateau20/open160,max1fullyclosed12FPSframe/event. No stretched lowFPS hold. Earlier long-v2 remains rejected.",
   "qualityAcceptance":"PENDING visual review; complete means verified data generation, never naturalness acceptance",
   "playback":{"format":"opaque PNG atlas","requiresPython":False,"requiresCUDA":False,"requiresRuntimeNeuralInference":False},
   "actions":{"UIOpened":False,"cameraOpened":False,"meetingAppOpened":False,"networkUsed":False,"encoderSubprocessSpawned":False},
   "frames":[]}
  write_json(out/"evidence.json",evidence)
  snapshot=out/"runner-snapshot";snapshot.mkdir()
  evidence["runnerInputs"]=[]
  for name in ("bank.py","bank_math.py","render_core.py","proof.py","neutral_math.py"):
   file=Path(__file__).with_name(name);shutil.copyfile(file,snapshot/name);evidence["runnerInputs"].append({"name":name,"sha256":sha(file)})
  models_receipt=args.models_receipt or args.models_root.resolve().parent/"models-receipt.json"
  emit("progress",stage="initializing",message="正在檢查本機動態元件與照片…",progress=0.)
  with contextlib.redirect_stdout(sys.stderr):
   renderer=HumanRenderer(args.source_root,args.source_receipt,args.models_root,models_receipt,image,landmarks,args.source_sha256,args.device,args.threads)
  evidence["preparation"]=renderer.provenance();write_json(out/"evidence.json",evidence)
  emit("progress",stage="source-cache",message="已整理照片特徵，正在準備中性動態…",progress=.04,device=renderer.device)
  with contextlib.redirect_stdout(sys.stderr):neutral,raw,diag=renderer.render(zero())
  raw.save(out/"neutral-raw-512.png");neutral.save(out/"neutral-anchor.png")
  neutral_hash=rgba_hash(neutral)
  total=sum(round(seconds*FPS)+1 for seconds in CLIP_DURATIONS.values())
  completed=0;render_times=[];clip_entries=[];recipe={}
  (out/"frames").mkdir();(out/"raw-crops").mkdir()
  trace=(out/"render-trace.jsonl").open("w",encoding="utf-8")
  try:
   for clip,seconds in CLIP_DURATIONS.items():
    count=round(seconds*FPS)+1;frames=[]
    (out/"frames"/clip).mkdir();(out/"raw-crops"/clip).mkdir();recipe[clip]=[]
    for index in range(count):
     control=clip_controls(clip,index);before=time.perf_counter()
     if index in (0,count-1):
      frame=neutral.copy();details={"renderSeconds":0.,"sharedNeutralAnchor":True}
     else:
      with contextlib.redirect_stdout(sys.stderr):frame,raw,details=renderer.render(control)
      raw.save(out/"raw-crops"/clip/("frame-%03d.png"%index))
     frame.save(out/"frames"/clip/("frame-%03d.png"%index));frames.append(frame)
     completed+=1;elapsed=time.perf_counter()-before;render_times.append(elapsed)
     row={"clip":clip,"frame":index,"timeSeconds":index/FPS,"control":control,"details":details,"renderAndSaveSeconds":elapsed}
     trace.write(json.dumps(row,allow_nan=False)+"\n");trace.flush();recipe[clip].append(control)
     evidence["frames"].append({"clip":clip,"frame":index,"seconds":elapsed})
     write_json(out/"evidence.json",evidence)
     remaining=max(0,total-completed)*(sum(render_times[-12:])/len(render_times[-12:]))
     emit("progress",stage="rendering",message="正在準備"+{"idle":"待機動態","nod":"點頭","look-left":"左側視線","look-right":"右側視線"}[clip]+"…",progress=.04+.88*completed/total,clip=clip,frame=index,total=total,completed=completed,estimatedRemainingSeconds=round(remaining,1))
    atlas,rows=pack_atlas(frames,neutral)
    file=out/(clip+".png");atlas.save(file)
    clip_entries.append({"id":clip,"file":clip+".png","sha256":sha(file),"frame_count":count,"fps":FPS,"columns":8,"rows":rows})
  finally:trace.close()
  shutil.copyfile(image,out/"source.png")
  manifest={"schema_version":"1.0.0","kind":"belka-motion-bundle","source":{"source_id":args.source_id,"source_sha256":args.source_sha256,"canonical":{"width":renderer.source.width,"height":renderer.source.height}},
   "frame":{"width":320,"height":180},"neutral_frame_sha256":neutral_hash,
   "preparation":{"engine":"LivePortrait","source_revision":SOURCE_REVISION,"model_manifest_sha256":renderer.model_manifest_sha256,"recipe_version":RECIPE_VERSION},"clips":clip_entries}
  write_json(out/"motion.json",manifest);write_json(out/"controls.json",recipe)
  emit("progress",stage="validating",message="正在檢查圖集與來源綁定…",progress=.95)
  files,decoded=validate_assets(out,manifest)
  pack=out/"motion.zip"
  with zipfile.ZipFile(pack,"x",compression=zipfile.ZIP_DEFLATED,compresslevel=6) as z:
   for name in files:z.write(out/name,name)
  if pack.stat().st_size>32*1024*1024:raise ValueError("Compressed ZIP exceeds32MiB")
  with zipfile.ZipFile(pack) as z:
   if set(z.namelist())!=set(files) or len(z.namelist())!=6 or z.testzip() is not None:raise ValueError("Final ZIP member/CRC check failed")
  evidence.update(status="generated-awaiting-visual-review",finishedAtUtc=datetime.datetime.now(datetime.timezone.utc).isoformat(),
   totalProcessSeconds=time.perf_counter()-started,renderSummary={"sourceFPS":FPS,"clips":len(clip_entries),"storedFrames":total,"meanRenderAndSaveSeconds":sum(render_times)/len(render_times)},
   preparation=renderer.provenance(),package={"path":str(pack),"sha256":sha(pack),"bytes":pack.stat().st_size,"members":files,"decodedRGBABytes":decoded,"manifestSha256":sha(out/"motion.json"),"neutralRGBA8Sha256":neutral_hash})
  write_json(out/"evidence.json",evidence)
  emit("complete",packPath=str(pack),manifestPath=str(out/"motion.json"),evidencePath=str(out/"evidence.json"),sourceSha256=args.source_sha256,sourceId=args.source_id,blinkEnabled=True)
  return 0
 except BaseException as error:
  if evidence is not None and out is not None:
   evidence.update(status="interrupted" if isinstance(error,KeyboardInterrupt) else "failed",error={"type":type(error).__name__,"message":str(error),"traceback":traceback.format_exc()},elapsedSeconds=time.perf_counter()-started)
   write_json(out/"evidence.json",evidence)
  print(traceback.format_exc(),file=sys.stderr)
  emit("failed",code=type(error).__name__,message=str(error))
  return 1

if __name__=="__main__":raise SystemExit(main())
