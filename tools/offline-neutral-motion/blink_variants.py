"""Preview-only A/B blink isolation. Not an importable/accepted motion bank."""
from __future__ import annotations
import argparse,contextlib,datetime,hashlib,json,shutil,subprocess,sys,time,traceback
from pathlib import Path
from PIL import Image,ImageDraw
from bank_math import zero,short_blink
from bank import rgba_hash
from render_core import HumanRenderer
from proof import sha,write_json

def main():
 p=argparse.ArgumentParser(description=__doc__)
 for name in ("source-root","source-receipt","models-root","image","landmarks","output"):p.add_argument("--"+name,type=Path,required=True)
 p.add_argument("--source-sha256",required=True);p.add_argument("--device",choices=("cpu","cuda","auto"),default="auto")
 args=p.parse_args();out=args.output.resolve()
 allowed=Path(__file__).resolve().parents[2]/"artifacts/local/neutral-motion-proof"
 if out==allowed or not out.is_relative_to(allowed):raise ValueError("Preview output must be a new child of ignored proof folder")
 out.mkdir(parents=True,exist_ok=False)
 e={"schemaVersion":1,"status":"running","recipeVersion":"experimental-blink-v3-250ms","notForBankImport":True,"sourceSha256":args.source_sha256,
    "qualityAcceptance":"PENDING fresh user review; previous v2 blink was REJECTED","fps":12,"durationSeconds":4,"controls":[],"timings":[]}
 try:
  snapshot=out/"runner-snapshot";snapshot.mkdir();e["runnerInputs"]=[]
  for name in ("blink_variants.py","bank_math.py","render_core.py","bank.py","proof.py","neutral_math.py"):
   src=Path(__file__).with_name(name);shutil.copyfile(src,snapshot/name);e["runnerInputs"].append({"name":name,"sha256":sha(src)})
  write_json(out/"evidence.json",e)
  with contextlib.redirect_stdout(sys.stderr):
   r=HumanRenderer(args.source_root,args.source_receipt,args.models_root,args.models_root.resolve().parent/"models-receipt.json",args.image,args.landmarks,args.source_sha256,args.device)
   neutral,raw_neutral,diag=r.render(zero())
  neutral.save(out/"neutral.png");raw_neutral.save(out/"neutral-raw-512.png")
  cache={0.:(neutral,raw_neutral,None)}
  for value in sorted({round(short_blink(i/12),8) for i in range(48)}-{0.}):
   params=zero();params["eyeClosure"]=value
   with contextlib.redirect_stdout(sys.stderr):frame,raw,d=r.render(params)
   cache[value]=(frame,raw,d)
   raw.save(out/("closure-%.5f-raw512.png"%value));frame.save(out/("closure-%.5f-output320.png"%value));e["timings"].append(d)
  for variant in ("A-no-blink","B-short-blink"):
   folder=out/variant;folder.mkdir();(folder/"frames").mkdir()
   for i in range(48):
    closure=0. if variant.startswith("A") else round(short_blink(i/12),8)
    frame=cache[closure][0];frame.save(folder/"frames"/("frame-%03d.png"%i))
    e["controls"].append({"variant":variant,"frame":i,"timeSeconds":i/12,"eyeClosure":closure,"otherMotionAndExpressionControls":0})
   command=[shutil.which("ffmpeg"),"-hide_banner","-loglevel","error","-nostdin","-n","-framerate","12","-i",str(folder/"frames/frame-%03d.png"),"-frames:v","48","-an","-c:v","libvpx-vp9","-crf","18","-b:v","0","-pix_fmt","yuv420p",str(folder/(variant+".webm"))]
   result=subprocess.run(command,capture_output=True,text=True,timeout=60)
   (folder/"ffmpeg-stderr.txt").write_text(result.stderr,encoding="utf-8")
   if result.returncode:raise RuntimeError("Preview video encode failed")
  # Static-pose comparison isolates learned eye retargeting from head/gaze movement.
  np=r.np
  source_raw=np.array(raw_neutral).astype(float)
  closed=np.array(cache[max(cache)][1]).astype(float)
  diff=np.abs(closed-source_raw).mean(axis=2)
  points=[(float(x),float(y)) for x,y in (np.column_stack((np.array(r.points),np.ones(len(r.points))))@r.matrix.T)[:,:2]]
  def metric(indices,pad):
   pts=[points[i] for i in indices];xs=[p[0] for p in pts];ys=[p[1] for p in pts]
   box=(max(0,int(min(xs)-pad)),max(0,int(min(ys)-pad)),min(512,int(max(xs)+pad+1)),min(512,int(max(ys)+pad+1)))
   data=diff[box[1]:box[3],box[0]:box[2]]
   return {"boxCrop512":box,"meanAbsoluteChannelDifference":float(data.mean()),"pixelsAbove8":int((data>8).sum()),"pixelCount":int(data.size)}
  e["rawStaticPoseEyeRetargetDrift"]={"comparison":"Neutral vs fullyclosed output; same pose/gaze/sourcefeature. Pixel differences are diagnostics, not smile/naturalness proof.",
   "eyeImageLeft":metric((33,133,159,145),8),"eyeImageRight":metric((263,362,386,374),8),
   "cheekImageLeft":metric((50,),20),"cheekImageRight":metric((280,),20),"mouth":metric((61,291,13,14),8)}
  Image.fromarray(np.clip(diff*10,0,255).astype("uint8")).save(out/"DIAGNOSTIC-raw-difference-times10.png")
  vals=[0.]+sorted(set(cache)-{0.});sheet=Image.new("RGB",(512*len(vals),540),(15,15,15));draw=ImageDraw.Draw(sheet)
  for i,v in enumerate(vals):
   sheet.paste(cache[v][1],(i*512,0));draw.text((i*512+8,518),"RAW512 eyeClosure=%.5f"%v,fill="white")
  sheet.save(out/"raw-eye-cheek-comparison.png")
  output_sheet=Image.new("RGB",(320*4,210),(15,15,15));draw=ImageDraw.Draw(output_sheet)
  for column,index in enumerate((24,25,26,27)):
   closure=round(short_blink(index/12),8);output_sheet.paste(cache[closure][0].convert("RGB"),(column*320,0))
   draw.text((column*320+6,185),"B frame%d t%.3f closure%.3f"%(index,index/12,closure),fill="white")
  output_sheet.save(out/"short-blink-frame-strip.png")
  e.update(status="generated-awaiting-user-review",preparation=r.provenance(),fullyClosedSourceFrames=[i for i in range(48) if short_blink(i/12)>.999],
   blinkTiming={"closeSeconds":.07,"closedPlateauSeconds":.02,"openSeconds":.16,"totalSeconds":.25,"sourceFullClosedFrames":1,"fullyClosedDisplayedSecondsAt12FPS":1/12,"lowFPSPolicy":"4–8FPS may naturally miss blinks; never stretch a hold to guarantee a closed sample."},
   videos=[{"variant":v,"path":str(out/v/(v+".webm")),"sha256":sha(out/v/(v+".webm")),"bytes":(out/v/(v+".webm")).stat().st_size} for v in ("A-no-blink","B-short-blink")])
  write_json(out/"evidence.json",e);print(json.dumps({"status":e["status"],"evidence":str(out/"evidence.json"),"videos":e["videos"],"closedFrames":e["fullyClosedSourceFrames"]}),flush=True)
  return 0
 except BaseException as err:
  e.update(status="failed",error={"message":str(err),"traceback":traceback.format_exc()});write_json(out/"evidence.json",e);print(traceback.format_exc(),file=sys.stderr);return 1

if __name__=="__main__":raise SystemExit(main())
