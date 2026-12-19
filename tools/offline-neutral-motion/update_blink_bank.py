"""Developer-only derivative bank: preserve old PNGs and rerender short-B idle cells."""
import argparse,contextlib,copy,datetime,json,shutil,sys,time,traceback,zipfile
from pathlib import Path
from PIL import Image,ImageDraw
from bank import rgba_hash,validate_assets
from bank_math import FPS,RECIPE_VERSION,clip_controls
from render_core import HumanRenderer
from proof import sha,write_json

def main():
 p=argparse.ArgumentParser(description=__doc__)
 for flag in ("base","source-root","source-receipt","models-root","image","landmarks","output"):p.add_argument("--"+flag,type=Path,required=True)
 p.add_argument("--device",choices=("auto","cpu","cuda"),default="auto");args=p.parse_args()
 root=Path(__file__).resolve().parents[2];out=args.output.resolve()
 if out==root/"artifacts/local/neutral-motion-proof" or not out.is_relative_to(root/"artifacts/local/neutral-motion-proof"):raise ValueError("Output must be new ignored proof child")
 out.mkdir(parents=True,exist_ok=False);started=time.perf_counter()
 base=args.base.resolve();old=json.loads((base/"motion.json").read_text(encoding="utf-8"));validate_assets(base,old)
 e={"status":"running","recipeVersion":RECIPE_VERSION,"base":{"path":str(base),"manifestSHA256":sha(base/"motion.json"),"packageSHA256":sha(base/"motion.zip")},
    "feedback":"User said short-B blink much better; new candidate, visual/integration acceptance still pending.",
    "oldLongBlink":"rejected; never reused","updates":[],"reusedFiles":[]}
 write_json(out/"evidence.json",e)
 try:
  snap=out/"runner-snapshot";snap.mkdir();e["runnerInputs"]=[]
  for name in ("update_blink_bank.py","bank.py","bank_math.py","render_core.py","proof.py","neutral_math.py"):
   f=Path(__file__).with_name(name);shutil.copyfile(f,snap/name);e["runnerInputs"].append({"name":name,"sha256":sha(f)})
  for name in ("source.png","nod.png","look-left.png","look-right.png"):
   shutil.copyfile(base/name,out/name);e["reusedFiles"].append({"name":name,"sha256":sha(out/name),"unchanged":sha(out/name)==sha(base/name)})
  with contextlib.redirect_stdout(sys.stderr):
   r=HumanRenderer(args.source_root,args.source_receipt,args.models_root,args.models_root.resolve().parent/"models-receipt.json",args.image,args.landmarks,old["source"]["source_sha256"],args.device)
  manifest=copy.deepcopy(old);manifest["preparation"]["recipe_version"]=RECIPE_VERSION
  if r.model_manifest_sha256!=old["preparation"]["model_manifest_sha256"]:raise ValueError("Model manifest differs from base bank")
  idle=next(c for c in manifest["clips"] if c["id"]=="idle")
  atlas=Image.open(base/"idle.png").convert("RGBA");source_atlas=atlas.copy();(out/"raw-crops").mkdir();(out/"changed-frames").mkdir()
  base_controls=json.loads((base/"controls.json").read_text(encoding="utf-8"))["idle"]
  updated_indices=[]
  for i in range(idle["frame_count"]):
   params=clip_controls("idle",i);without=clip_controls("idle",i,False)
   if without!=base_controls[i]:raise ValueError("Nonblink control differs; cannot reuse baseline PNG cells")
   if params["eyeClosure"]<=0:continue
   with contextlib.redirect_stdout(sys.stderr):frame,raw,details=r.render(params)
   raw.save(out/"raw-crops"/("idle-%03d.png"%i));frame.save(out/"changed-frames"/("idle-%03d.png"%i))
   atlas.paste(frame,((i%idle["columns"])*320,(i//idle["columns"])*180))
   row={"frame":i,"timeSeconds":i/FPS,"control":params,"details":details};e["updates"].append(row);updated_indices.append(i)
   write_json(out/"evidence.json",e)
  unchanged=[]
  for i in range(idle["columns"]*idle["rows"]):
   if i in updated_indices:continue
   x,y=(i%idle["columns"])*320,(i//idle["columns"])*180;box=(x,y,x+320,y+180)
   if rgba_hash(source_atlas.crop(box))!=rgba_hash(atlas.crop(box)):raise RuntimeError("Unrequested idle cell changed")
   unchanged.append(i)
  atlas.save(out/"idle.png");idle["sha256"]=sha(out/"idle.png")
  write_json(out/"motion.json",manifest)
  write_json(out/"controls.json",{c:[clip_controls(c,i) for i in range(round(s*FPS)+1)] for c,s in __import__("bank_math").CLIP_DURATIONS.items()})
  files,decoded=validate_assets(out,manifest)
  pack=out/"motion-short-b.zip"
  with zipfile.ZipFile(pack,"x",compression=zipfile.ZIP_DEFLATED,compresslevel=6) as z:
   for name in files:z.write(out/name,name)
  if pack.stat().st_size>32*1024*1024:raise ValueError("ZIP bound exceeded")
  with zipfile.ZipFile(pack) as z:
   if z.testzip() is not None:raise ValueError("ZIP CRC failure")
  sheet=Image.new("RGB",(4*320,210),(15,15,15));draw=ImageDraw.Draw(sheet)
  for column,i in enumerate(updated_indices):
   f=Image.open(out/"changed-frames"/("idle-%03d.png"%i)).convert("RGB");sheet.paste(f,(column*320,0))
   draw.text((column*320+5,185),"idle%d %.3fs closure%.3f"%(i,i/FPS,clip_controls("idle",i)["eyeClosure"]),fill="white")
  sheet.save(out/"changed-idle-strip.png")
  e.update(status="generated-awaiting-integrated-visual-review",preparation=r.provenance(),totalProcessSeconds=time.perf_counter()-started,
    idleUpdatedIndices=updated_indices,idleUnchangedCellCount=len(unchanged),fullyClosedFrames=[i for i in range(idle["frame_count"]) if clip_controls("idle",i)["eyeClosure"]>.999],
    blinkTiming={"closeSeconds":.07,"plateauSeconds":.02,"openSeconds":.16,"totalSeconds":.25,"sourceFPS":12,"fullClosedFramesPerEvent":1,"noLowFPSHoldStretch":True},
    package={"path":str(pack),"sha256":sha(pack),"bytes":pack.stat().st_size,"decodedRGBABytes":decoded,"members":files,"neutralRGBA8SHA256":manifest["neutral_frame_sha256"]},
    actions={"UIOpened":False,"cameraOpened":False,"meetingAppOpened":False,"networkUsed":False})
  write_json(out/"evidence.json",e);print(json.dumps({"status":e["status"],"packPath":str(pack),"sha256":e["package"]["sha256"],"bytes":pack.stat().st_size,"updatedFrames":updated_indices,"fullyClosed":e["fullyClosedFrames"],"evidencePath":str(out/"evidence.json")}),flush=True);return 0
 except BaseException as error:
  e.update(status="failed",error={"message":str(error),"traceback":traceback.format_exc()});write_json(out/"evidence.json",e);print(traceback.format_exc(),file=sys.stderr);return 1
if __name__=="__main__":raise SystemExit(main())
