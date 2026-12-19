"""Stage a pinned Windows x64 CPU-only preparation runtime; never modify the old prototype.
No package resolver, user Python, CUDA package, camera, network inference, or source mutation.
"""
from __future__ import annotations
import argparse,concurrent.futures,datetime,hashlib,json,os,shutil,stat,subprocess,sys,tarfile,time,urllib.request,zipfile
from pathlib import Path,PurePosixPath
ROOT=Path(__file__).resolve().parent.parent
MANIFEST=ROOT/"tools/motion-runtime-artifacts.json"
CACHE=ROOT/".cache/motion-runtime-downloads"
DEFAULT=ROOT/"local-data/motion-runtime/win32-x64"
FORBIDDEN=("pyvirtualcam","insightface","onnxruntime","nvidia-","nvidia_","gradio","xpose")
def sha(path):
 h=hashlib.sha256()
 with Path(path).open("rb") as f:
  while block:=f.read(1024*1024):h.update(block)
 return h.hexdigest()
def check(path,a):
 if not path.is_file() or path.stat().st_size!=a["size"] or sha(path)!=a["sha256"]:raise ValueError("Missing or modified fixed artifact: "+str(path))
 return path
def safe(name):
 p=PurePosixPath(name)
 if not name or p.is_absolute() or "\\" in name or ":" in name or any(x in ("..","") for x in p.parts):raise ValueError("Unsafe archive path")
 return p
def download(a):
 if "cached" in a:return check(ROOT/a["cached"],a)
 path=CACHE/a["name"]
 if path.exists():return check(path,a)
 if a["name"].startswith("cpython-"):
  old=ROOT/".cache/package-downloads"/a["name"]
  if old.exists():return check(old,a)
 CACHE.mkdir(parents=True,exist_ok=True);part=path.with_name(path.name+".partial")
 offset=part.stat().st_size if part.exists() else 0
 if offset>a["size"]:raise ValueError("Oversize partial retained")
 headers={"User-Agent":"BelkaAvatarCam-runtime-prepare"}
 if offset:headers["Range"]=f"bytes={offset}-"
 with urllib.request.urlopen(urllib.request.Request(a["url"],headers=headers),timeout=120) as response:
  if offset and response.status!=206:raise ValueError("Server refused resume; partial retained")
  with part.open("ab") as f:
   while block:=response.read(1024*1024):
    offset+=len(block)
    if offset>a["size"]:raise ValueError("Artifact exceeds fixed byte bound")
    f.write(block)
 check(part,a);part.rename(path);print("Verified "+a["name"],flush=True);return path
def fixed_receipt(source,destination,rootkey,rootvalue):
 receipt=json.loads(source.read_text(encoding="utf8"));receipt[rootkey]=rootvalue
 for item in receipt["files"]:
  src=source.parent/("source" if rootkey=="sourceRoot" else "models")/str(safe(item["path"]))
  if not src.is_file() or src.stat().st_size!=item["bytes"] or sha(src)!=item["sha256"]:raise ValueError("Modified source/model: "+item["path"])
  dst=destination.parent/rootvalue/str(safe(item["path"]));dst.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(src,dst)
 destination.write_text(json.dumps(receipt,indent=2)+"\n",encoding="utf8")
 return receipt
def stage(args,m):
 target=args.output.resolve()
 if not target.is_relative_to((ROOT/"local-data/motion-runtime").resolve()):raise ValueError("Runtime output must stay inside project local-data/motion-runtime")
 if target.exists():raise ValueError("Fresh output required; existing runtime preserved: "+str(target))
 if m["newDownloadBytes"]>500*1024*1024:raise ValueError("New wheels exceed approved500MiB limit")
 with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:wheels=list(pool.map(download,m["wheels"]))
 python=download(m["python"])
 notices=[download(a) for a in m["notices"]]
 crt=args.crt_root.resolve()
 for item in m["crt"]["files"]:check(crt/item["name"],item)
 target.mkdir(parents=True)
 print("Extracting pinned portable CPython",flush=True)
 with tarfile.open(python,"r:gz") as archive:
  for entry in archive:
   name=safe(entry.name)
   if name.parts[0]!="python":raise ValueError("Unexpected CPython root")
   destination=target/str(name)
   if entry.isdir():destination.mkdir(parents=True,exist_ok=True)
   elif entry.isfile():
    destination.parent.mkdir(parents=True,exist_ok=True)
    with archive.extractfile(entry) as src,destination.open("xb") as dst:shutil.copyfileobj(src,dst)
   else:raise ValueError("Links/special files forbidden in Windows runtime")
 site=target/"python/Lib/site-packages";notice_index=[]
 for spec,path in zip(m["wheels"],wheels):
  print("Extracting "+spec["name"],flush=True)
  with zipfile.ZipFile(path) as archive:
   expanded=0
   for entry in archive.infolist():
    name=safe(entry.filename)
    if entry.is_dir():continue
    if stat.S_ISLNK(entry.external_attr>>16):raise ValueError("Wheel link forbidden")
    expanded+=entry.file_size
    if expanded>2*1024**3:raise ValueError("Wheel expanded size exceeds bound")
    destination=site/str(name)
    # Build headers/CMake files are unused by this fixed eager inference path.
    omitted=name.parts[:2] in (("torch","include"),("torch","share"))
    is_notice=any("license" in part.lower() or part.lower().startswith("copying") for part in name.parts)
    if is_notice:
     relative=Path("licenses")/"wheels"/spec["package"]/(hashlib.sha256(entry.filename.encode()).hexdigest()[:16]+"-"+name.name)
     notice=target/relative;notice.parent.mkdir(parents=True,exist_ok=True);notice.write_bytes(archive.read(entry))
     notice_index.append({"package":spec["package"],"wheelPath":entry.filename,"path":relative.as_posix(),"sha256":sha(notice)})
    if omitted or (len(str(destination))>245 and is_notice):continue
    destination.parent.mkdir(parents=True,exist_ok=True)
    if destination.exists():raise ValueError("Wheel collision: "+str(name))
    with archive.open(entry) as src,destination.open("xb") as dst:shutil.copyfileobj(src,dst)
 for item in m["crt"]["files"]:shutil.copyfile(crt/item["name"],target/"python"/item["name"])
 print("Copying verified MIT human core and five official model files",flush=True)
 original=ROOT/".cache/liveportrait-proof"
 fixed_receipt(original/"source-receipt.json",target/"source-receipt.json","sourceRoot","source")
 fixed_receipt(original/"models-receipt.json",target/"models-receipt.json","modelsRoot","models")
 licenses=target/"licenses";licenses.mkdir(exist_ok=True)
 shutil.copyfile(target/"source/LICENSE",licenses/"LivePortrait-MIT.txt")
 for name in ("MODEL-CARD.md","license-provenance.json"):shutil.copyfile(original/name,licenses/name)
 for path in notices:shutil.copyfile(path,licenses/path.name)
 (licenses/"WHEEL-LICENSE-INDEX.json").write_text(json.dumps(notice_index,indent=2)+"\n",encoding="utf8")
 (licenses/"ARTIFACTS.json").write_text(json.dumps(m,indent=2)+"\n",encoding="utf8")
 for path in site.iterdir():
  if any(word in path.name.lower() for word in FORBIDDEN):raise ValueError("Forbidden runtime package: "+path.name)
 print("Runtime staged; actual CPU inference still required",flush=True)

PROOF=r'''
import contextlib,hashlib,importlib.metadata,json,os,sys,time
from pathlib import Path
runtime,image,landmarks,out,worker=map(Path,sys.argv[1:])
sys.dont_write_bytecode=True
sys.path.insert(0,str(worker))
from render_core import HumanRenderer
from bank_math import zero
def sha(p):return hashlib.sha256(Path(p).read_bytes()).hexdigest()
start=time.perf_counter()
engine=HumanRenderer(runtime/"source",runtime/"source-receipt.json",runtime/"models",runtime/"models-receipt.json",image,landmarks,sha(image),"cpu",4)
torch=engine.torch
if torch.version.cuda is not None or torch.cuda.is_available() or str(engine.feature.device)!="cpu":raise RuntimeError("CPU-only build required")
frame,raw,details=engine.render(zero())
frame.save(out/"frame-cpu.png");raw.save(out/"raw-neural-512.png")
if frame.size!=(320,180) or raw.size!=(512,512):raise RuntimeError("Actual neural output size mismatch")
packages={d.metadata["Name"]:d.version for d in importlib.metadata.distributions()}
for name in packages:
 if any(word in name.lower() for word in ("nvidia","cuda","insightface","pyvirtualcam","gradio","onnxruntime")):raise RuntimeError("Forbidden package present")
data={"status":"PASS","kind":"actual-neural-cpu-one-frame","device":"cpu","cudaBuild":torch.version.cuda,"cudaAvailable":torch.cuda.is_available(),"sourceSha256":sha(image),"framePngSha256":sha(out/"frame-cpu.png"),"frameRGBA8Sha256":hashlib.sha256(frame.tobytes()).hexdigest(),"frameSize":list(frame.size),"neuralSize":list(raw.size),"seconds":time.perf_counter()-start,"details":details,"qualityAcceptance":"PENDING user visual review; successful inference is not naturalness acceptance","camera":"NOT_RUN","meetingApp":"NOT_RUN","environment":{"python":sys.version,"packages":packages,"torch":torch.__version__,"numpy":engine.np.__version__,"opencv":engine.cv2.__version__},"provenance":engine.provenance()}
(out/"CPU-PROOF.json").write_text(json.dumps(data,indent=2)+"\n",encoding="utf8")
print(json.dumps({"status":data["status"],"device":data["device"],"seconds":data["seconds"],"framePngSha256":data["framePngSha256"]}),flush=True)
'''
def prove(args,m):
 target=args.output.resolve()
 if not target.is_relative_to((ROOT/"local-data/motion-runtime").resolve()):raise ValueError("Out-of-project runtime rejected")
 if not args.image or not args.landmarks:raise ValueError("--image and --landmarks required for actual one-frame proof")
 out=ROOT/"artifacts/local/motion-runtime-proof"/datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
 out.mkdir(parents=True,exist_ok=False);worker=ROOT/"tools/offline-neutral-motion"
 env=dict(os.environ,PYTHONNOUSERSITE="1",PYTHONUTF8="1",PYTHONDONTWRITEBYTECODE="1",MPLBACKEND="Agg")
 for key in ("PYTHONPATH","PYTHONHOME","PYTHONSTARTUP","PYTHONINSPECT","PYTHONBREAKPOINT"):env.pop(key,None)
 print("Running actual CPU neural frame in isolated portable Python",flush=True)
 with (out/"stdout.txt").open("w",encoding="utf8") as stdout,(out/"stderr.txt").open("w",encoding="utf8") as stderr:
  result=subprocess.run([str(target/"python/python.exe"),"-I","-B","-u","-c",PROOF,str(target),str(args.image.resolve()),str(args.landmarks.resolve()),str(out),str(worker)],cwd=out,env=env,stdin=subprocess.DEVNULL,stdout=stdout,stderr=stderr,timeout=600,creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0))
 if result.returncode:raise RuntimeError("CPU neural proof failed; raw evidence retained: "+str(out))
 proof=json.loads((out/"CPU-PROOF.json").read_text(encoding="utf8"))
 receipt={"schemaVersion":1,"target":"win32-x64","pythonRelative":"python/python.exe","createdUtc":datetime.datetime.now(datetime.timezone.utc).isoformat(),"artifactsManifestSha256":sha(MANIFEST),"verification":{"cpuNeuralFrame":"PASS","pythonStartup":"PASS","torchCudaBuild":None,"cudaAvailable":False},"environment":proof["environment"],"proof":{k:v for k,v in proof.items() if k not in ("environment","provenance")},"workerInputs":[{"path":p.relative_to(ROOT).as_posix(),"sha256":sha(p),"bytes":p.stat().st_size} for p in [worker/name for name in ("bank.py","proof.py","neutral_math.py","bank_math.py","render_core.py")]],"distribution":{"usage":"Local preparation only; ordinary playback has no Python requirement","cpuOnly":True,"modifiedOfficialCore":False,"modelRevision":m["modelRevision"],"sourceRevision":m["sourceRevision"],"buildHeadersExcluded":True,"licenses":"licenses/ARTIFACTS.json and WHEEL-LICENSE-INDEX.json","crt":m["crt"]},"files":[]}
 for path in sorted(target.rglob("*")):
  if path.is_symlink():raise ValueError("Unexpected runtime symlink")
  if path.is_file() and path.name!="RUNTIME.json":receipt["files"].append({"path":path.relative_to(target).as_posix(),"sha256":sha(path),"bytes":path.stat().st_size})
 (target/"RUNTIME.json").write_text(json.dumps(receipt,indent=2)+"\n",encoding="utf8")
 print(json.dumps({"runtime":str(target),"receipt":str(target/"RUNTIME.json"),"receiptSha256":sha(target/"RUNTIME.json"),"files":len(receipt["files"]),"expandedBytes":sum(x["bytes"] for x in receipt["files"]),"actualCPUFrame":"PASS","evidence":str(out)}),flush=True)
def main():
 ap=argparse.ArgumentParser(description=__doc__);ap.add_argument("--stage",action="store_true");ap.add_argument("--prove",action="store_true")
 ap.add_argument("--output",type=Path,default=DEFAULT)
 ap.add_argument("--crt-root",type=Path,default=Path(os.environ.get("ProgramFiles(x86)","C:/Program Files (x86)"))/"Microsoft Visual Studio/2022/BuildTools/VC/Redist/MSVC/14.44.35112/x64/Microsoft.VC143.CRT")
 ap.add_argument("--image",type=Path);ap.add_argument("--landmarks",type=Path);args=ap.parse_args()
 if sys.platform!="win32":raise RuntimeError("Windows x64 runtime preparation requires a Windows host")
 if not (args.stage or args.prove):ap.error("Choose --stage and/or --prove; no runtime is ready without actual proof")
 m=json.loads(MANIFEST.read_text(encoding="utf8"))
 if args.stage:stage(args,m)
 if args.prove:prove(args,m)
if __name__=="__main__":main()
