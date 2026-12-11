"""Small, non-launching ownership/fixture guards shared by startup benchmark tools."""
from pathlib import Path,PurePosixPath
import hashlib,json,os,stat
PUBLIC_SOURCE_SHA256="289c5d371b02260e9316e76cb332b9bf8cbeab3457f22ce0ebf2e8a3200f6d4f"
ROUND_KIND="belka-startup-benchmark-round-v1"
STAGE_KIND="belka-startup-benchmark-stage-v1"
ELECTRON_EXE_SHA256="31ad458e4d8d04164652574f4cbf9cf05e3e661975110e58585bbdcd1b035f32"
def sha(file):
 h=hashlib.sha256()
 with Path(file).open("rb") as f:
  for b in iter(lambda:f.read(1048576),b""):h.update(b)
 return h.hexdigest()
def no_links(value,missing=False):
 p=Path(os.path.abspath(value))
 for parent in [*reversed(p.parents),p]:
  try:s=parent.lstat()
  except FileNotFoundError:
   if missing:continue
   raise
  if stat.S_ISLNK(s.st_mode) or getattr(s,"st_file_attributes",0)&0x400:raise ValueError("Linked/reparse path refused")
 return p
def beneath(root,value,missing=False):
 root=no_links(root);value=no_links(value,missing)
 if value==root or root not in value.parents:raise ValueError("Expected a child of the owned round/stage")
 return value
def json_file(file,limit=1024*1024):
 file=no_links(file);s=file.stat()
 if not file.is_file() or s.st_size>limit:raise ValueError("Expected bounded regular JSON")
 return json.loads(file.read_text(encoding="utf-8-sig"))
def owned_round(value):
 root=no_links(value);m=json_file(root/"BENCHMARK-ROUND.json",16384)
 if m.get("schemaVersion")!=1 or m.get("kind")!=ROUND_KIND or m.get("purpose")!="startup-only-no-camera" or not isinstance(m.get("id"),str):raise ValueError("Unknown benchmark round marker")
 return root,m
def owned_stage(root,value):
 stage=beneath(root,value);m=json_file(stage/"BENCHMARK-OWNED.json",1024*1024)
 if m.get("schemaVersion")!=1 or m.get("kind")!=STAGE_KIND or m.get("roundId")!=owned_round(root)[1]["id"] or m.get("containsInstalledUserData") is not False:raise ValueError("Missing/mismatched stage ownership marker")
 if Path(m.get("stageRelative",""))!=stage.relative_to(root):raise ValueError("Stage marker path mismatch")
 exe=stage/"Belka Avatar Cam.exe"
 if exe.stat().st_size!=250806784 or sha(exe)!=ELECTRON_EXE_SHA256:raise ValueError("Runtime executable differs from fixed official Electron45.6.1")
 return stage,m
def validate_fixture(root,profile,receipt):
 root,_=owned_round(root);profile=beneath(root,profile);receipt=beneath(root,receipt)
 r=json_file(receipt,2*1024*1024);source=r.get("source",{});synthetic=r.get("synthetic",{});prov=r.get("provenance",{})
 if r.get("kind")!="startup-benchmark-fixture" or r.get("schemaVersion")!=1 or Path(r.get("profile","")).resolve()!=profile.resolve():raise ValueError("Only a generated benchmark fixture profile is accepted")
 if source.get("sha256")!=PUBLIC_SOURCE_SHA256 or source.get("bytes")!=735115 or source.get("width")!=640 or source.get("height")!=960 or prov.get("photoId")!=8499301 or prov.get("license")!="https://www.pexels.com/license/" or prov.get("localQAOnly") is not True:raise ValueError("Public fixture provenance/source mismatch")
 if synthetic.get("neutralAndSevenAtlases") is not True or synthetic.get("layers") is not True or synthetic.get("trainedOrInferred") is not False or synthetic.get("photoPixelsInAtlases") is not False:raise ValueError("Arbitrary/private profiles cannot be benchmark fixtures")
 rows=r.get("files")
 if not isinstance(rows,list) or not 1<=len(rows)<=100:raise ValueError("Invalid bounded fixture inventory")
 expected={};total=0
 for row in rows:
  name=row.get("path","");p=PurePosixPath(name)
  if not name or "\\" in name or ":" in name or p.is_absolute() or ".." in p.parts or p.as_posix()!=name:raise ValueError("Unsafe fixture inventory path")
  file=beneath(receipt.parent,receipt.parent.joinpath(*p.parts))
  if file==profile or profile not in file.parents or name in expected:raise ValueError("Fixture inventory mismatch")
  if not file.is_file() or file.stat().st_size!=row.get("bytes") or sha(file)!=row.get("sha256"):raise ValueError("Fixture hash/bytes mismatch")
  expected[name]=file;total+=file.stat().st_size
  if total>32*1024*1024:raise ValueError("Fixture encoded inventory too large")
 actual=set()
 for folder,dirs,files in os.walk(profile,followlinks=False):
  for name in [*dirs,*files]:no_links(Path(folder)/name)
  for name in files:actual.add((Path(folder)/name).relative_to(receipt.parent).as_posix())
 if set(expected)!=actual:raise ValueError("Fixture has undeclared or missing files; no user profile is accepted")
 meta=json_file(profile/"prepared-avatar/manifest.json",350000)
 bank=meta.get("bundleFolder","")
 if not bank.startswith("motion-") or Path(bank).name!=bank:raise ValueError("Unknown fixture bank")
 original=profile/"prepared-avatar"/bank/"source.png"
 if sha(original)!=PUBLIC_SOURCE_SHA256:raise ValueError("Fixture source bytes drifted")
 return r
