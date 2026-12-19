"""Prepare Mac native-architecture CPU motion assets. SOURCE ONLY until a real Mac proof passes.
--check is portable/cache-only. --stage/--prove require a matching native Mac (no Rosetta).
Missing fixed artifacts are never downloaded unless --download is explicitly supplied on that Mac.
This does not sign/notarize a deliverable, activate a camera, use MPS, or run cloud jobs.
"""
from __future__ import annotations
import argparse,datetime,hashlib,json,os,platform,posixpath,re,shutil,stat,struct,subprocess,sys,tarfile,urllib.request,zipfile
from pathlib import Path,PurePosixPath
ROOT=Path(__file__).resolve().parent.parent
MANIFEST=ROOT/"tools/motion-runtime-macos-artifacts.json"
CACHE=ROOT/".cache/motion-runtime-macos-downloads"
WORKERS=("bank.py","proof.py","neutral_math.py","bank_math.py","render_core.py")
HUMAN_MODELS={"liveportrait/base_models/appearance_feature_extractor.pth","liveportrait/base_models/motion_extractor.pth","liveportrait/base_models/warping_module.pth","liveportrait/base_models/spade_generator.pth","liveportrait/retargeting_models/stitching_retargeting_module.pth"}
SOURCE_REVISION="9b294b3d0536135442ea73cb01e6cb3ca7029dd3"
MODEL_REVISION="82a4fa6735ca58432b6ce39301b4b9ee066dea47"
MAC13=(13,0,0)
def sha(path):
 h=hashlib.sha256()
 with Path(path).open("rb") as f:
  while b:=f.read(1048576):h.update(b)
 return h.hexdigest()
def safe(name):
 if not isinstance(name,str) or not name or "\\" in name or ":" in name or any(ord(c)<32 for c in name):raise ValueError("Unsafe archive path")
 p=PurePosixPath(name)
 if p.is_absolute() or ".." in p.parts or p.as_posix()!=name.rstrip("/") or not p.parts:raise ValueError("Unsafe archive path")
 return p
def link_target(name,target,allowed):
 if not isinstance(target,str) or not target or "\\" in target or ":" in target or any(ord(c)<32 for c in target) or PurePosixPath(target).is_absolute():raise ValueError("Unsafe link")
 result=posixpath.normpath(posixpath.join(posixpath.dirname(name),target))
 if result!=allowed and not result.startswith(allowed+"/"):raise ValueError("Link escapes runtime")
 return result
def inspect_links(names,links,allowed):
 for name in names:
  if any(str(parent) in links for parent in PurePosixPath(name).parents):raise ValueError("Archive writes through symlink parent")
 for name in links:
  seen=set();current=name
  while current in links:
   if current in seen:raise ValueError("Link cycle")
   seen.add(current);current=link_target(current,links[current],allowed)
  if current not in names:raise ValueError("Dangling link")
def inspect_tar(archive):
 names,links,entries={}, {}, [];folded=set()
 total=0
 for entry in archive.getmembers():
  name=safe(entry.name).as_posix()
  if name!="python" and not name.startswith("python/"):raise ValueError("Unexpected Python archive root")
  if name in names or name.casefold() in folded:raise ValueError("Duplicate archive path")
  if not (entry.isdir() or entry.isfile() or entry.issym()):raise ValueError("Archive special/hardlink forbidden")
  if entry.issym():links[name]=entry.linkname
  names[name]=entry;folded.add(name.casefold());entries.append((name,entry));total+=entry.size
 if total>1024**3 or len(entries)>50000:raise ValueError("Unexpected Python archive size")
 inspect_links(names,links,"python")
 return entries
def extract_tar(archive,target):
 entries=inspect_tar(archive)
 for name,entry in entries:
  if entry.issym():continue
  path=target/name
  if entry.isdir():path.mkdir(parents=True,exist_ok=True)
  else:
   path.parent.mkdir(parents=True,exist_ok=True)
   with archive.extractfile(entry) as src,path.open("xb") as dst:shutil.copyfileobj(src,dst)
   path.chmod(stat.S_IMODE(entry.mode)&0o777 or 0o644)
 for name,entry in entries:
  if entry.issym():
   path=target/name;path.parent.mkdir(parents=True,exist_ok=True);os.symlink(entry.linkname,path)
 for name,entry in sorted(entries,key=lambda x:len(x[0]),reverse=True):
  if entry.isdir():(target/name).chmod(stat.S_IMODE(entry.mode)&0o777 or 0o755)
def inspect_zip(archive):
 names,links,entries={}, {}, [];total=0;folded=set()
 for entry in archive.infolist():
  name=safe(entry.filename).as_posix()
  if name in names or name.casefold() in folded:raise ValueError("Duplicate wheel path")
  mode=entry.external_attr>>16;kind=stat.S_IFMT(mode)
  if kind not in (0,stat.S_IFREG,stat.S_IFDIR,stat.S_IFLNK):raise ValueError("Wheel special file forbidden")
  if stat.S_ISLNK(mode):
   target=archive.read(entry)
   if len(target)>4096:raise ValueError("Long wheel link")
   links[name]=target.decode("utf8")
  names[name]=entry;folded.add(name.casefold());entries.append((name,entry));total+=entry.file_size
 if total>2*1024**3 or len(entries)>50000:raise ValueError("Unexpected wheel size")
 # Wheel symlinks may refer to sibling package directories, but never leave site-packages.
 wrapped={("site/"+n):v for n,v in names.items()};wrapped_links={("site/"+n):v for n,v in links.items()}
 inspect_links(wrapped,wrapped_links,"site")
 return entries
def extract_zip(archive,site,target,package):
 entries=inspect_zip(archive);notices=[]
 for name,entry in entries:
  mode=entry.external_attr>>16
  if entry.is_dir() or stat.S_ISLNK(mode):continue
  notice=any("license" in p.lower() or p.lower().startswith("copying") for p in PurePosixPath(name).parts)
  if notice:
   relative=Path("licenses/wheels")/package/(hashlib.sha256(name.encode()).hexdigest()[:16]+"-"+PurePosixPath(name).name)
   path=target/relative;path.parent.mkdir(parents=True,exist_ok=True)
   with archive.open(entry) as src,path.open("xb") as dst:shutil.copyfileobj(src,dst)
   notices.append({"package":package,"wheelPath":name,"path":relative.as_posix(),"sha256":sha(path)})
  if PurePosixPath(name).parts[:2] in (("torch","include"),("torch","share")):continue
  path=site/name;path.parent.mkdir(parents=True,exist_ok=True)
  with archive.open(entry) as src,path.open("xb") as dst:shutil.copyfileobj(src,dst)
  path.chmod(stat.S_IMODE(mode)&0o777 or 0o644)
 for name,entry in entries:
  if stat.S_ISLNK(entry.external_attr>>16):
   path=site/name;path.parent.mkdir(parents=True,exist_ok=True);os.symlink(archive.read(entry).decode("utf8"),path)
 return notices
def host_gate(target):
 if sys.platform!="darwin":raise RuntimeError("Actual Mac staging/proof is refused outside macOS")
 wanted={"darwin-arm64":"arm64","darwin-x64":"x86_64"}[target]
 if platform.machine()!=wanted:raise RuntimeError("A native matching-architecture Mac is required")
 translated=subprocess.run(["/usr/sbin/sysctl","-in","sysctl.proc_translated"],capture_output=True,text=True,check=False)
 if translated.returncode==0 and translated.stdout.strip()=="1":raise RuntimeError("Rosetta is not a native Intel validation host")
 version=tuple(int(x) for x in platform.mac_ver()[0].split("."))
 if (version+(0,0,0))[:3]<MAC13:raise RuntimeError("macOS13+ host required")
 return {"platform":"darwin","arch":wanted,"macOS":platform.mac_ver()[0],"rosetta":False}
def validate_manifest(m,target):
 if m.get("schemaVersion")!=1 or m["sourceReceipt"]["revision"]!=SOURCE_REVISION or m["modelsReceipt"]["revision"]!=MODEL_REVISION or len(m["modelsReceipt"]["files"])!=5:raise ValueError("Unpinned source/model contract")
 if {row["path"] for row in m["modelsReceipt"]["files"]}!=HUMAN_MODELS:raise ValueError("Only five pinned human models are allowed")
 spec=m["targets"][target]
 if spec["pythonVersion"]!="3.11.18" or spec["pythonRelative"]!="python/bin/python3.11" or spec["minimumSystemVersion"]!="13.0":raise ValueError("Unsupported runtime matrix")
 for item in [spec["python"],*spec["wheels"],*m["notices"]]:
  if not re.fullmatch("[0-9a-f]{64}",item["sha256"]) or not isinstance(item["size"],int) or not 0<item["size"]<=1024**3 or not item["url"].startswith("https://"):raise ValueError("Invalid pinned artifact")
  safe(item["name"])
 for wheel in spec["wheels"]:
  name=wheel["name"];tag=re.search(r"-macosx_(\d+)_(\d+)_(arm64|x86_64|universal2)\.whl$",name)
  if tag:
   if (int(tag[1]),int(tag[2]),0)>MAC13 or tag[3] not in ({"darwin-arm64":"arm64","darwin-x64":"x86_64"}[target],"universal2"):raise ValueError("Wheel needs another OS/CPU")
  elif not name.endswith("none-any.whl"):raise ValueError("Foreign wheel in Mac runtime")
 return spec
def artifact_file(a,local=None,allow_download=False):
 candidates=[local] if local else []
 candidates += [ROOT/".cache/package-downloads"/a["name"],ROOT/".cache/motion-runtime-downloads"/a["name"],CACHE/(a["sha256"][:16]+"-"+a["name"])]
 for path in candidates:
  if path and path.exists():
   if not path.is_file() or path.stat().st_size!=a["size"] or sha(path)!=a["sha256"]:raise ValueError("Modified artifact retained: "+str(path))
   return path
 if not allow_download:raise ValueError("Missing fixed cache artifact; transfer cache or explicitly use --download on the Mac: "+a["name"])
 CACHE.mkdir(parents=True,exist_ok=True);path=candidates[-1];part=path.with_name(path.name+".partial")
 if part.exists():raise ValueError("Incomplete download retained for inspection: "+str(part))
 count=0
 with urllib.request.urlopen(urllib.request.Request(a["url"],headers={"User-Agent":"BelkaAvatarCam-MacRuntimePrepare"}),timeout=120) as response,part.open("xb") as dst:
  while chunk:=response.read(1048576):
   count+=len(chunk)
   if count>a["size"]:raise ValueError("Artifact exceeds bound")
   dst.write(chunk)
 if count!=a["size"] or sha(part)!=a["sha256"]:raise ValueError("Artifact integrity mismatch; partial retained")
 part.rename(path);return path
def macho_info(file):
 with Path(file).open("rb") as f:
  def thin(offset):
   f.seek(offset);data=f.read(65536);magic=data[:4]
   if magic not in (b"\xcf\xfa\xed\xfe",b"\xce\xfa\xed\xfe",b"\xfe\xed\xfa\xcf",b"\xfe\xed\xfa\xce"):raise ValueError("Invalid Mach-O slice")
   endian="<" if magic[0] in (0xcf,0xce) else ">";header=32 if magic in (b"\xcf\xfa\xed\xfe",b"\xfe\xed\xfa\xcf") else 28
   cpu=struct.unpack_from(endian+"I",data,4)[0];arch={0x1000007:"x64",0x100000c:"arm64"}.get(cpu)
   if not arch:raise ValueError("Unsupported Mach-O CPU")
   ncmds,commands=struct.unpack_from(endian+"II",data,16)
   if ncmds>4096 or header+commands>len(data):raise ValueError("Mach-O command bound")
   at=header;minimum=None
   for _ in range(ncmds):
    if at+8>header+commands:raise ValueError("Truncated command")
    cmd,size=struct.unpack_from(endian+"II",data,at)
    if size<8 or at+size>header+commands:raise ValueError("Invalid Mach-O command")
    if cmd in (0x24,0x32):
     if size<(16 if cmd==0x24 else 24):raise ValueError("Invalid version command")
     if cmd==0x32 and struct.unpack_from(endian+"I",data,at+8)[0]!=1:raise ValueError("Non-macOS Mach-O")
     version=struct.unpack_from(endian+"I",data,at+(8 if cmd==0x24 else 12))[0]
     v=(version>>16,(version>>8)&255,version&255);minimum=max(minimum or v,v)
    at+=size
   if minimum is None:raise ValueError("No Mach-O minimum OS")
   return arch,minimum
  f.seek(0);head=f.read(4096)
  if head[:4] in (b"\xca\xfe\xba\xbe",b"\xca\xfe\xba\xbf",b"\xbe\xba\xfe\xca",b"\xbf\xba\xfe\xca"):
   endian=">" if head[0]==0xca else "<";is64=head[:4] in (b"\xca\xfe\xba\xbf",b"\xbf\xba\xfe\xca");count=struct.unpack_from(endian+"I",head,4)[0]
   if not 1<=count<=16:raise ValueError("Fat Mach-O slice bound")
   result={}
   for index in range(count):
    at=8+index*(32 if is64 else 20);cpu=struct.unpack_from(endian+"I",head,at)[0];offset=struct.unpack_from(endian+("Q" if is64 else "I"),head,at+8)[0];arch,minimum=thin(offset)
    if {0x1000007:"x64",0x100000c:"arm64"}.get(cpu)!=arch:raise ValueError("Fat/thin CPU disagreement")
    if arch in result:raise ValueError("Duplicate Mach-O CPU")
    result[arch]=minimum
   return result
  if head[:4] in (b"\xcf\xfa\xed\xfe",b"\xce\xfa\xed\xfe",b"\xfe\xed\xfa\xcf",b"\xfe\xed\xfa\xce"):
   arch,minimum=thin(0);return {arch:minimum}
  return {}
def validate_native_tree(target,arch):
 binaries=[];expanded=0;count=0
 for path in target.rglob("*"):
  if path.is_symlink():
   if not path.exists() or not path.resolve().is_relative_to(target.resolve()):raise ValueError("Dangling/escaping staged link")
   continue
  if not path.is_file():continue
  expanded+=path.stat().st_size;count+=1
  if expanded>3*1024**3 or count>50000:raise ValueError("Runtime size/file count exceeds bound")
  lower=path.name.lower()
  if path.suffix.lower() in (".dylib",".so") and any(word in lower for word in ("cuda","cudnn","cublas","cufft","curand","cusolver","cusparse","nvrtc","nvjitlink","nccl")):raise ValueError("GPU runtime binary is not allowed")
  info=macho_info(path)
  if info:
   if arch not in info or info[arch]>MAC13:raise ValueError("Runtime Mach-O needs another CPU/newer OS: "+str(path))
   binaries.append({"path":path.relative_to(target).as_posix(),"architectures":list(info),"minimumMacOS":list(info[arch])})
  elif path.suffix in (".so",".dylib"):raise ValueError("Non-Mach-O native runtime file")
 if not any(p["path"]=="python/bin/python3.11" for p in binaries):raise ValueError("Missing actual Python Mach-O")
 return binaries
def stage(args,m):
 host_gate(args.target);spec=validate_manifest(m,args.target);target=args.output.resolve()
 if not target.is_relative_to((ROOT/"local-data/motion-runtime").resolve()) or target.exists():raise ValueError("Fresh project motion-runtime directory required")
 python=artifact_file(spec["python"],allow_download=args.download)
 wheels=[artifact_file(a,allow_download=args.download) for a in spec["wheels"]];asset_files=[]
 for key,part in (("sourceReceipt","source"),("modelsReceipt","models")):
  for row in m[key]["files"]:
   relative=safe(row["path"]);a={"name":relative.name,"url":row["url"],"size":row["bytes"],"sha256":row["sha256"]}
   asset_files.append((part,row,artifact_file(a,args.assets/part/str(relative),args.download)))
 notices=[artifact_file(a,args.assets/a["name"],args.download) for a in m["notices"]]
 target.mkdir(parents=True);print("Extracting verified Mac Python and wheels; runtime remains unverified",flush=True)
 with tarfile.open(python,"r:gz") as archive:extract_tar(archive,target)
 site=target/"python/lib/python3.11/site-packages";license_index=[]
 for spec_wheel,file in zip(spec["wheels"],wheels):
  with zipfile.ZipFile(file) as archive:license_index+=extract_zip(archive,site,target,spec_wheel["package"])
 for part,row,file in asset_files:
  out=target/part/str(safe(row["path"]));out.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(file,out)
 for key,name in (("sourceReceipt","source-receipt.json"),("modelsReceipt","models-receipt.json")):(target/name).write_text(json.dumps(m[key],indent=2)+"\n",encoding="utf8")
 licenses=target/"licenses";licenses.mkdir(exist_ok=True);shutil.copyfile(target/"source/LICENSE",licenses/"LivePortrait-MIT.txt")
 for file,a in zip(notices,m["notices"]):shutil.copyfile(file,licenses/a["name"])
 (licenses/"WHEEL-LICENSE-INDEX.json").write_text(json.dumps(license_index,indent=2)+"\n",encoding="utf8")
 (licenses/"ARTIFACTS.json").write_text(json.dumps(m,indent=2)+"\n",encoding="utf8")
 validate_native_tree(target,spec["arch"]);print("Staged only; actual CPU proof is still NOT_RUN",flush=True)
PROOF = '\nimport contextlib,hashlib,importlib.metadata,json,os,sys,time\nfrom pathlib import Path\nruntime,image,landmarks,out,worker=map(Path,sys.argv[1:])\nsys.dont_write_bytecode=True\nsys.path.insert(0,str(worker))\nfrom render_core import HumanRenderer\nfrom bank_math import zero\ndef sha(p):return hashlib.sha256(Path(p).read_bytes()).hexdigest()\nstart=time.perf_counter()\nengine=HumanRenderer(runtime/"source",runtime/"source-receipt.json",runtime/"models",runtime/"models-receipt.json",image,landmarks,sha(image),"cpu",4)\ntorch=engine.torch\nif torch.version.cuda is not None or torch.cuda.is_available() or str(engine.feature.device)!="cpu":raise RuntimeError("CPU-only build required")\nframe,raw,details=engine.render(zero())\nframe.save(out/"frame-cpu.png");raw.save(out/"raw-neural-512.png")\nif frame.size!=(320,180) or raw.size!=(512,512):raise RuntimeError("Actual neural output size mismatch")\npackages={d.metadata["Name"]:d.version for d in importlib.metadata.distributions()}\nfor name in packages:\n if any(word in name.lower() for word in ("nvidia","cuda","insightface","pyvirtualcam","gradio","onnxruntime")):raise RuntimeError("Forbidden package present")\ndata={"status":"PASS","kind":"actual-neural-cpu-one-frame","device":"cpu","cudaBuild":torch.version.cuda,"cudaAvailable":torch.cuda.is_available(),"sourceSha256":sha(image),"framePngSha256":sha(out/"frame-cpu.png"),"frameRGBA8Sha256":hashlib.sha256(frame.tobytes()).hexdigest(),"frameSize":list(frame.size),"neuralSize":list(raw.size),"seconds":time.perf_counter()-start,"details":details,"qualityAcceptance":"PENDING user visual review; successful inference is not naturalness acceptance","camera":"NOT_RUN","meetingApp":"NOT_RUN","environment":{"python":sys.version,"packages":packages,"torch":torch.__version__,"numpy":engine.np.__version__,"opencv":engine.cv2.__version__},"provenance":engine.provenance()}\n(out/"CPU-PROOF.json").write_text(json.dumps(data,indent=2)+"\\n",encoding="utf8")\nprint(json.dumps({"status":data["status"],"device":data["device"],"seconds":data["seconds"],"framePngSha256":data["framePngSha256"]}),flush=True)\n'
def prove(args,m):
 host=host_gate(args.target);spec=validate_manifest(m,args.target);target=args.output.resolve()
 if not target.is_relative_to((ROOT/"local-data/motion-runtime").resolve()) or not args.image or not args.landmarks:raise ValueError("Project runtime plus image/landmarks required")
 if (target/"RUNTIME.json").exists() or (target/"RUNTIME.pending.json").exists():raise ValueError("Existing runtime proof/pending receipt preserved")
 binaries=validate_native_tree(target,spec["arch"]);worker=ROOT/"tools/offline-neutral-motion"
 out=ROOT/"artifacts/local/motion-runtime-macos-proof"/(datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%dT%H%M%SZ")+"-"+spec["arch"]);out.mkdir(parents=True,exist_ok=False)
 env=dict(os.environ,PYTHONNOUSERSITE="1",PYTHONUTF8="1",PYTHONDONTWRITEBYTECODE="1",MPLBACKEND="Agg")
 for key in ("PYTHONPATH","PYTHONHOME","PYTHONSTARTUP","PYTHONINSPECT","PYTHONBREAKPOINT","DYLD_LIBRARY_PATH","DYLD_INSERT_LIBRARIES","DYLD_FRAMEWORK_PATH"):env.pop(key,None)
 with (out/"stdout.txt").open("w",encoding="utf8") as stdout,(out/"stderr.txt").open("w",encoding="utf8") as stderr:
  result=subprocess.run([str(target/spec["pythonRelative"]),"-I","-B","-u","-c",PROOF,str(target),str(args.image.resolve()),str(args.landmarks.resolve()),str(out),str(worker)],cwd=out,env=env,stdin=subprocess.DEVNULL,stdout=stdout,stderr=stderr,timeout=900)
 if result.returncode:raise RuntimeError("Actual Mac CPU proof failed; evidence retained: "+str(out))
 proof=json.loads((out/"CPU-PROOF.json").read_text(encoding="utf8"))
 if proof["environment"]["torch"]!=spec["torchVersion"]:raise ValueError("Unexpected Torch build")
 receipt={"schemaVersion":1,"target":args.target,"pythonRelative":spec["pythonRelative"],"host":host,"artifactsManifestSha256":sha(MANIFEST),"verification":{"cpuNeuralFrame":"PASS","pythonStartup":"PASS","torchCudaBuild":None,"cudaAvailable":False,"mpsExecution":"NOT_RUN"},"environment":proof["environment"],"proof":{k:v for k,v in proof.items() if k not in ("environment","provenance")},"nativeBinaries":binaries,"workerInputs":[{"path":(worker/name).relative_to(ROOT).as_posix(),"sha256":sha(worker/name),"bytes":(worker/name).stat().st_size} for name in WORKERS],"files":[],"symlinks":[],"signing":"NOT_RUN; outer app signing/notarization remains required","qualityAcceptance":"PENDING user visual review"}
 for file in sorted(target.rglob("*")):
  relative=file.relative_to(target).as_posix()
  if file.is_symlink():
   if not file.resolve().is_relative_to(target):raise ValueError("Escaping runtime link")
   receipt["symlinks"].append({"path":relative,"target":os.readlink(file)})
  elif file.is_file() and relative!="RUNTIME.json":receipt["files"].append({"path":relative,"sha256":sha(file),"bytes":file.stat().st_size,"mode":stat.S_IMODE(file.stat().st_mode)})
 pending=target/"RUNTIME.pending.json"
 with pending.open("x",encoding="utf8") as output:json.dump(receipt,output,indent=2);output.write("\n")
 if (target/"RUNTIME.json").exists():raise ValueError("Existing proof receipt preserved")
 pending.rename(target/"RUNTIME.json");print(json.dumps({"status":"ACTUAL_MAC_CPU_FRAME_PASS","runtime":str(target),"receiptSha256":sha(target/"RUNTIME.json"),"evidence":str(out)}),flush=True)
def main():
 ap=argparse.ArgumentParser(description=__doc__);ap.add_argument("--target",choices=("darwin-arm64","darwin-x64"),required=True);ap.add_argument("--check",action="store_true");ap.add_argument("--stage",action="store_true");ap.add_argument("--prove",action="store_true");ap.add_argument("--download",action="store_true");ap.add_argument("--output",type=Path);ap.add_argument("--assets",type=Path,default=ROOT/".cache/liveportrait-proof");ap.add_argument("--image",type=Path);ap.add_argument("--landmarks",type=Path)
 args=ap.parse_args();args.output=args.output or ROOT/"local-data/motion-runtime"/args.target;m=json.loads(MANIFEST.read_text(encoding="utf8"));spec=validate_manifest(m,args.target)
 if args.check:
  if args.stage or args.prove or args.download:ap.error("--check cannot stage/prove/download")
  print(json.dumps({"status":"SOURCE_ONLY_UNVERIFIED","target":args.target,"python":spec["pythonVersion"],"torch":spec["torchVersion"],"minimumMacOS":"13.0","wheelBytes":spec["wheelBytes"],"runtimeExecuted":False,"RUNTIMEWritten":False}));return
 if not (args.stage or args.prove):ap.error("Choose --check, --stage and/or --prove")
 if args.download and not args.stage:ap.error("--download requires explicit --stage on matching Mac")
 host_gate(args.target)
 if args.stage:stage(args,m)
 if args.prove:prove(args,m)
if __name__=="__main__":main()
