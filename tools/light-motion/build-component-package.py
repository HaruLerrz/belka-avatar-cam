"""Build an offline, app-bound light Windows component ZIP from verified existing inputs."""
from __future__ import annotations
import argparse,dataclasses,hashlib,io,json,os,re,stat,struct,sys,time,unicodedata,zipfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
MODEL_SHA='1e50a628c13e041b0f3a849a0f60ea005500ef5986171c09daf7f7e754d87e33'
DML_SHA='96642a787e5a6f33bf043521c0f06eb1eb663f6b830e5862a2026d03f9c90543'
ID='belka-light-win32-x64-onnx-v1'
MAX_ARCHIVE,MAX_EXPANDED,MAX_OUTPUT=400_000_000,700_000_000,500_000_000
CORE={'bank.py':'9e45cabd0597f1f0eaf183b5a8bfcf13ce1fde0d44c95da79815d77ed56cc098','bank_math.py':'b54192edc1a00f9c0e0870804df7436e7ad99bcf6de5e210f131cafc7ba94d27','neutral_math.py':'5c1c140fbcd4e0e56cf7eafe584abfc10dc54377eeaafd37d08f75a435ad8adc','proof.py':'a92bb09fed64eda98c2d7c47ffa516c506c4fdca9254483263110c1e70eba781','render_core.py':'6bc77b62a33642fbf9a7ce4b3764b9e102570977e99ac6aab62588a818384001'}
ROLES=('appearance','motion','stitch','eye','lip','warping','generator')

def emit(**value):print(json.dumps(value,ensure_ascii=False),flush=True)
def plain(path):
 p=Path(os.path.abspath(path))
 for q in [*reversed(p.parents),p]:
  try:s=q.lstat()
  except FileNotFoundError:continue
  if stat.S_ISLNK(s.st_mode) or getattr(s,'st_file_attributes',0)&0x400:raise ValueError('Linked path refused')
 return p

def safe(path,maxlen=220):
 if not isinstance(path,str) or not path or len(path)>maxlen or path!=unicodedata.normalize('NFC',path) or re.search(r'[\\\x00-\x1f\x7f<>:"|?*]',path) or any(not p or p in ('.','..') or p.endswith(('.',' ')) or re.match(r'^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)',p,re.I) for p in path.split('/')):raise ValueError('Unsafe relative payload path')
 return path

def sha(file):
 h=hashlib.sha256()
 with plain(file).open('rb') as f:
  while b:=f.read(1024*1024):h.update(b)
 return h.hexdigest()

def json_bytes(value):return (json.dumps(value,indent=2,ensure_ascii=False,allow_nan=False)+'\n').encode('utf8')
def read_json(file,maxbytes=12*1024*1024):
 p=plain(file);s=p.stat()
 if not stat.S_ISREG(s.st_mode) or s.st_size>maxbytes:raise ValueError('Input receipt size/type bound')
 return json.loads(p.read_text(encoding='utf-8-sig'))

def inventory(root,value):
 result={}
 for row in value:
  rel=safe(row['path'],400);size=row.get('bytes',row.get('size'));digest=row['sha256']
  if type(size) is not int or size<0 or not re.fullmatch('[a-f0-9]{64}',digest) or rel.lower() in result:raise ValueError('Invalid source inventory')
  result[rel.lower()]={'path':rel,'bytes':size,'sha256':digest,'file':plain(root.joinpath(*rel.split('/')))}
 return result

def verify_rows(rows,label):
 total=0
 for i,row in enumerate(rows,1):
  p=plain(row['file']);before=p.stat()
  if not stat.S_ISREG(before.st_mode) or before.st_size!=row['bytes'] or sha(p)!=row['sha256']:raise ValueError('Changed declared '+label+' file: '+row['path'])
  after=p.stat()
  if (before.st_dev,before.st_ino,before.st_size,before.st_mtime_ns)!=(after.st_dev,after.st_ino,after.st_size,after.st_mtime_ns):raise ValueError('Source changed while verifying')
  total+=row['bytes']
  if i%2000==0:emit(stage='verify-source',source=label,files=i,bytes=total)
 emit(stage='source-verified',source=label,files=len(rows),bytes=total)

@dataclasses.dataclass
class Entry:
 path:str;bytes:int;sha256:str;file:Path|None=None;data:bytes|None=None

def selected_runtime(rel):
 if rel.startswith('source/'):return True
 if not rel.startswith('python/'):return False
 parts=rel.split('/')
 if '__pycache__' in parts or rel.endswith(('.pyc','.pyo')):return False
 site='python/Lib/site-packages/'
 if not rel.startswith(site):
  if rel.startswith(('python/include/','python/libs/','python/tcl/','python/Lib/tkinter/','python/Lib/idlelib/','python/Lib/ensurepip/')):return False
  return Path(rel).name.lower() not in ('_tkinter.pyd','tcl86t.dll','tk86t.dll')
 rest=rel[len(site):];head=rest.split('/')[0];lower=head.lower()
 allowed=head in ('numpy','numpy.libs','cv2','PIL','pillow.libs','sympy','mpmath','typing_extensions.py') or bool(re.fullmatch(r'(numpy|opencv_python_headless|pillow|sympy|mpmath|typing_extensions)-[^/]+\.dist-info',lower))
 if not allowed:return False
 if any(p in ('tests','test','benchmarks') for p in rest.split('/')):return False
 if head=='cv2' and (Path(rest).name.startswith('opencv_videoio_ffmpeg') or rest.startswith('cv2/data/') and rest.endswith('.xml')):return False
 if head=='PIL' and Path(rest).name.startswith('_avif.'):return False
 return True

class SeekCounter:
 def __init__(self):self.pos=0;self.length=0
 def write(self,b):self.pos+=len(b);self.length=max(self.length,self.pos);return len(b)
 def tell(self):return self.pos
 def seek(self,offset,whence=0):
  self.pos=offset if whence==0 else self.pos+offset if whence==1 else self.length+offset
  if self.pos<0:raise ValueError('Negative seek')
  return self.pos
 def flush(self):pass
 def seekable(self):return True

def stream_zip(entries,sink):
 with zipfile.ZipFile(sink,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=6,allowZip64=False) as z:
  for entry in entries:
   info=zipfile.ZipInfo(entry.path,(1980,1,1,0,0,0));info.create_system=3;info.compress_type=zipfile.ZIP_DEFLATED;info.external_attr=(stat.S_IFREG|0o644)<<16;info.file_size=entry.bytes
   h=hashlib.sha256();size=0
   source=io.BytesIO(entry.data) if entry.data is not None else plain(entry.file).open('rb')
   with source,z.open(info,'w',force_zip64=False) as dst:
    while b:=source.read(1024*1024):
     size+=len(b)
     if size>entry.bytes:raise ValueError('Payload grew during stream')
     h.update(b);dst.write(b)
   if size!=entry.bytes or h.hexdigest()!=entry.sha256:raise ValueError('Payload changed during stream: '+entry.path)
 return sink.tell()

def verify_zip(file,rows):
 expected={r['path']:r for r in rows};boundary=0
 with zipfile.ZipFile(file) as z,Path(file).open('rb') as raw:
  if len(z.infolist())!=len(rows):raise ValueError('ZIP file count differs')
  for info in z.infolist():
   safe(info.filename);row=expected.get(info.filename)
   if row is None or info.file_size!=row['bytes'] or info.flag_bits&9 or info.compress_type!=8 or info.extract_version>=45 or info.extra or stat.S_IFMT(info.external_attr>>16)!=stat.S_IFREG:raise ValueError('Unexpected ZIP method/flags/path/type')
   if info.header_offset!=boundary:raise ValueError('ZIP has hidden/noncontiguous bytes')
   raw.seek(info.header_offset);header=raw.read(30)
   if len(header)!=30 or header[:4]!=b'PK\x03\x04':raise ValueError('Local ZIP header missing')
   flags,method=struct.unpack_from('<HH',header,6);crc,compressed,expanded=struct.unpack_from('<III',header,14);nl,el=struct.unpack_from('<HH',header,26)
   if flags!=info.flag_bits or method!=8 or (crc,compressed,expanded)!=(info.CRC,info.compress_size,info.file_size) or el or raw.read(nl)!=info.filename.encode('ascii'):raise ValueError('Local ZIP metadata differs')
   boundary=info.header_offset+30+nl+info.compress_size
   h=hashlib.sha256()
   with z.open(info) as source:
    while b:=source.read(1024*1024):h.update(b)
   if h.hexdigest()!=row['sha256']:raise ValueError('ZIP entry SHA differs')
  if boundary!=z.start_dir:raise ValueError('ZIP payload boundary differs')
 return {'crcOnEveryFullEntryRead':'PASS','everyEntrySHA256':'PASS','centralAndLocalHeaders':'PASS','noEncryption':True,'noDataDescriptor':True,'noZip64':True,'relativeRegularFilesOnly':True}

def usage(root):
 total=0
 for parent,dirs,files in os.walk(root,followlinks=False):
  for name in dirs+files:plain(Path(parent)/name)
  total+=sum((Path(parent)/name).stat().st_size for name in files)
 return total

def plan(args):
 runtime=plain(args.runtime_root);r=read_json(runtime/'RUNTIME.json');anchor=r.get('artifactsManifestSha256',r.get('manifestSha256'))
 if anchor not in ('b390532054c35988800548f5e5c12b5ea5a9e5323c2c89316462c2da4ffda3ec','b26bb930b705eea9d8bac2a864b89f9b6feee85176dced5dbd7c642b72afcb00') or r.get('schemaVersion')!=1:raise ValueError('Unrecognized trusted runtime receipt binding')
 rt=inventory(runtime,r['files']);entries={};omitted=[]
 def add(rel,file=None,data=None,size=None,digest=None):
  safe(rel)
  if not rel.isascii() or rel.lower() in entries or rel in ('RUNTIME.json','COMPONENT-READY.json'):raise ValueError('Duplicate/unknown payload entry')
  if data is not None:size=len(data);digest=hashlib.sha256(data).hexdigest()
  if type(size) is not int or size>200_000_000:raise ValueError('Payload per-file size bound')
  entries[rel.lower()]=Entry(rel,size,digest,plain(file) if file else None,data)
 for row in rt.values():
  if selected_runtime(row['path']):add(row['path'],file=row['file'],size=row['bytes'],digest=row['sha256'])
  elif row['path'].startswith('python/'):omitted.append(row['path'])
 source_receipt=read_json(runtime/'source-receipt.json')
 if source_receipt.get('revision')!='9b294b3d0536135442ea73cb01e6cb3ca7029dd3':raise ValueError('Source revision changed')
 for row in source_receipt['files']:
  expected=rt.get(('source/'+row['path']).lower())
  if expected is None or expected['sha256']!=row['sha256'] or expected['bytes']!=row['bytes']:raise ValueError('Source receipt and runtime binding differ')
 add('source-receipt.json',data=json_bytes({'revision':source_receipt['revision'],'upstreamUrl':source_receipt['upstreamUrl'],'files':[{k:x[k] for k in ('path','bytes','sha256')} for x in source_receipt['files']]}))
 worker_bindings={Path(x['path']).name:x for x in r.get('workerInputs',[])}
 for name,digest in CORE.items():
  old=rt.get(('tools/'+name).lower());binding=old or worker_bindings.get(name)
  if binding is None or binding['sha256']!=digest:raise ValueError('Missing immutable core binding: '+name)
  file=old['file'] if old else ROOT/'tools/offline-neutral-motion'/name
  if sha(file)!=digest:raise ValueError('Changed immutable worker')
  add('tools/'+name,file=file,size=file.stat().st_size,digest=digest)
 for name in ('LivePortrait-MIT.txt','MODEL-CARD.md','Microsoft-VS2022-redistribution.html','Microsoft-Visual-C-Runtime-2015-2022-License.docx'):
  row=rt.get(('licenses/'+name).lower())
  if row is None:raise ValueError('Missing redistributable license')
  add(row['path'],file=row['file'],size=row['bytes'],digest=row['sha256'])
 deps=plain(args.deps_root);dr=read_json(deps.parent/'extraction-receipt.json')
 if dr['pinsSha256']!=sha(ROOT/'tools/compact-motion/dependency-pins-win32-cp311.json'):raise ValueError('Isolated dependency receipt binding changed')
 dep_rows=inventory(deps,dr['files'])
 for row in dep_rows.values():
  path=row['path'];head=path.split('/')[0]
  if head in ('flatbuffers','packaging') or re.fullmatch(r'(flatbuffers|packaging|protobuf)-[^/]+\.dist-info',head) or path.startswith(('google/protobuf/','google/_upb/')) or path=='google/__init__.py':add('python/Lib/site-packages/'+path,file=row['file'],size=row['bytes'],digest=row['sha256'])
 dml=plain(args.dml_root);receipt=read_json(dml.parent/'receipt.json');wheel=plain(dml.parent/receipt['wheel']['name'])
 if receipt['wheel']['sha256']!=DML_SHA or receipt['wheel']['bytes']!=25106000 or wheel.stat().st_size!=25106000 or sha(wheel)!=DML_SHA:raise ValueError('Official DML wheel binding differs')
 dml_rows=inventory(dml,receipt['files'])
 with zipfile.ZipFile(wheel) as z:
  wheel_files={i.filename:i for i in z.infolist() if not i.is_dir()}
  if set(wheel_files)!=set(x['path'] for x in dml_rows.values()):raise ValueError('DML receipt contains missing/extra files')
  for name,info in wheel_files.items():
   row=dml_rows[name.lower()];h=hashlib.sha256()
   with z.open(info) as f:
    while b:=f.read(1024*1024):h.update(b)
   if h.hexdigest()!=row['sha256'] or info.file_size!=row['bytes']:raise ValueError('DML extracted entry differs from official wheel')
   if not (name.startswith('onnxruntime/') or name.startswith('onnxruntime_directml-1.24.4.dist-info/')):raise ValueError('Unexpected wheel namespace')
   add('python/Lib/site-packages/'+name,file=row['file'],size=row['bytes'],digest=row['sha256'])
 models=plain(args.models_root);manifest_file=models/'model-manifest.json'
 if sha(manifest_file)!=MODEL_SHA:raise ValueError('App-bound ONNX model manifest differs')
 m=read_json(manifest_file,65536)
 if m.get('storage')!='fp16-initializers-cast-to-fp32' or set(m['models'])!=set(ROLES):raise ValueError('Wrong model precision/roles')
 add('models/model-manifest.json',file=manifest_file,size=manifest_file.stat().st_size,digest=MODEL_SHA)
 for name in ROLES:
  row=m['models'][name];file=models/row['file']
  if row['file']!=name+'.onnx' or file.stat().st_size!=row['bytes'] or sha(file)!=row['sha256']:raise ValueError('Model graph binding differs')
  add('models/'+row['file'],file=file,size=row['bytes'],digest=row['sha256'])
 add('licenses/LIGHT-COMPONENT-SOURCES.json',data=json_bytes({'schemaVersion':1,'description':'Photo-only numeric/image runtime subset; no Torch/CUDA/SciPy/pip/Tk/video capture. Model weights are lossy FP16 storage with FP32 compute.','python':'3.11.18','numpy':'1.26.4','opencv-python-headless':'4.10.0.84','pillow':'13.0.0','onnxruntime-directml':'1.24.4','DmlWheel':receipt['wheel'],'modelManifestSha256':MODEL_SHA,'sourceRevision':m['sourceRevision'],'excludedRuntimeData':['NumPy/Sympy tests and benchmarks','OpenCV videoio FFmpeg and Haar XML','Pillow optional AVIF binary','Python pip bootstrap, Tcl/Tk/IDLE, headers/libraries and bytecode caches']}))
 result=sorted(entries.values(),key=lambda x:x.path)
 if len(result)>5000 or sum(x.bytes for x in result)>MAX_EXPANDED:raise ValueError('Light payload exceeds5000 files/700MB: '+str((len(result),sum(x.bytes for x in result))))
 # Verify every declared original runtime file, not just selected prefixes.
 verify_rows(list(rt.values()),'trusted-runtime');verify_rows(list(dep_rows.values()),'isolated-deps');verify_rows(list(dml_rows.values()),'official-DML-engine')
 return result,{'runtimeReceiptSha256':sha(runtime/'RUNTIME.json'),'runtimeAnchor':anchor,'runtimeFilesVerified':len(rt),'runtimeBytesVerified':sum(x['bytes'] for x in rt.values()),'dependencyReceiptSha256':sha(deps.parent/'extraction-receipt.json'),'dmlWheelSha256':DML_SHA,'sourceRoots':{'runtime':str(runtime),'dml':str(dml),'models':str(models),'deps':str(deps)},'runtimeSelectionOmittedFiles':len(omitted)}

def main():
 ap=argparse.ArgumentParser(description=__doc__);ap.add_argument('--runtime-root',type=Path,required=True);ap.add_argument('--dml-root',type=Path,required=True);ap.add_argument('--models-root',type=Path,required=True);ap.add_argument('--deps-root',type=Path,default=ROOT/'.cache/compact-motion/deps');ap.add_argument('--output-root',type=Path,default=ROOT/'.cache/light-component-package');ap.add_argument('--catalog',type=Path,default=ROOT/'tools/light-motion/component-manifest-win32-x64.json');ap.add_argument('--plan-only',action='store_true');args=ap.parse_args();started=time.perf_counter()
 out=plain(args.output_root)
 if out!=ROOT/'.cache/light-component-package':raise ValueError('Fixed owned package output root required')
 out.mkdir(parents=True,exist_ok=True);entries,provenance=plan(args);rows=[{'path':e.path,'bytes':e.bytes,'sha256':e.sha256} for e in entries];expanded=sum(e.bytes for e in entries);counter=SeekCounter();stream_zip(entries,counter);measured=counter.length
 if measured>MAX_ARCHIVE or usage(out)+measured+8*1024*1024>MAX_OUTPUT:raise ValueError('Archive/new physical output budget exceeded')
 inventory_sha=hashlib.sha256(json_bytes(rows)).hexdigest();name='Belka-Light-win32-x64-onnx-v1-'+inventory_sha[:12]+'.zip';file=out/name;partial=out/(name+'.partial');emit(stage='DRY-PASS',file=name,archiveBytes=measured,expandedBytes=expanded,files=len(rows),newPhysicalMaxBytes=MAX_OUTPUT,downloadsPerformed=0)
 if args.plan_only:return 0
 if file.exists() or partial.exists():raise ValueError('Refusing to overwrite existing component archive')
 with partial.open('x+b') as handle:stream_zip(entries,handle);handle.flush();os.fsync(handle.fileno())
 if partial.stat().st_size!=measured:raise ValueError('Dry/actual ZIP sizes differ')
 checks=verify_zip(partial,rows);digest=sha(partial);partial.rename(file)
 catalog={'schemaVersion':1,'kind':'belka-light-component-package','runtimeId':ID,'target':'win32-x64','modelManifestSha256':MODEL_SHA,'archive':{'file':name,'bytes':measured,'sha256':digest},'sizes':{'downloadBytes':measured,'expandedBytes':expanded,'peakDiskBytes':measured+expanded+64*1024*1024},'files':rows}
 cat=plain(args.catalog)
 if cat!=ROOT/'tools/light-motion/component-manifest-win32-x64.json':raise ValueError('Fixed app-bound catalog path required')
 data=json_bytes(catalog)
 if len(data)>4*1024*1024:raise ValueError('Catalog bound exceeded')
 pending=cat.with_suffix('.json.pending')
 with pending.open('xb') as f:f.write(data)
 os.replace(pending,cat)
 evidence={'schemaVersion':1,'status':'PACKAGE-VERIFIED-FIRST-INFERENCE-PENDING','file':str(file),'archiveSha256':digest,'archiveBytes':measured,'expandedBytes':expanded,'files':len(rows),'catalog':str(cat),'catalogSha256':hashlib.sha256(data).hexdigest(),'zipChecks':checks,'sourceValidation':provenance,'isolatedRuntimeProof':'PENDING root-owned single guarded installation and first inference; producer has not claimed installed/ready','actions':{'downloaded':False,'GPUStarted':False,'cameraOrAudioOpened':False,'originalRuntimeModified':False,'secondModelOrScratchTreeCreated':False},'newPhysicalOutputBytes':usage(out),'maximumNewPhysicalBytes':MAX_OUTPUT,'seconds':time.perf_counter()-started}
 with (out/(name+'.evidence.json')).open('xb') as f:f.write(json_bytes(evidence))
 emit(**{k:evidence[k] for k in ('status','file','archiveSha256','archiveBytes','expandedBytes','files','catalog','catalogSha256','newPhysicalOutputBytes','seconds')});return 0
if __name__=='__main__':raise SystemExit(main())
