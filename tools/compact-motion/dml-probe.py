"""Bounded official DirectML wheel + real operator/appearance execution. No Torch/CUDA install."""
from pathlib import Path,PurePosixPath
import sys,os,json,hashlib,urllib.request,urllib.parse,zipfile,stat,time,argparse
sys.dont_write_bytecode=True
ROOT=Path(__file__).resolve().parents[2]
CACHE=ROOT/'.cache/compact-motion-dml/ort-1.24.4'
SPEC={'name':'onnxruntime_directml-1.24.4-cp311-cp311-win_amd64.whl','bytes':25106000,'sha256':'96642a787e5a6f33bf043521c0f06eb1eb663f6b830e5862a2026d03f9c90543','url':'https://files.pythonhosted.org/packages/be/90/99566dc6398028e7691a5b12720fd85f757a0901818b84599d28abb3f085/onnxruntime_directml-1.24.4-cp311-cp311-win_amd64.whl'}
CAP=160_000_000

def plain(p):
 p=Path(os.path.abspath(p))
 for q in [*reversed(p.parents),p]:
  try:s=q.lstat()
  except FileNotFoundError:continue
  if stat.S_ISLNK(s.st_mode) or getattr(s,'st_file_attributes',0)&0x400:raise ValueError('Reparse path refused')
 return p

def sha(p):
 h=hashlib.sha256()
 with p.open('rb') as f:
  while b:=f.read(1024*1024):h.update(b)
 return h.hexdigest()

def write(p,x):p.write_text(json.dumps(x,indent=2,allow_nan=False)+'\n',encoding='utf-8')

def prepare():
 plain(CACHE);CACHE.mkdir(parents=True,exist_ok=True);wheel=CACHE/SPEC['name']
 if wheel.exists():
  if wheel.stat().st_size!=SPEC['bytes'] or sha(wheel)!=SPEC['sha256']:raise ValueError('Existing wheel differs')
 else:
  partial=wheel.with_suffix('.partial')
  with urllib.request.urlopen(SPEC['url'],timeout=45) as r,partial.open('xb') as f:
   if urllib.parse.urlparse(r.url).hostname!='files.pythonhosted.org':raise ValueError('Unexpected download host')
   done=0;h=hashlib.sha256()
   while b:=r.read(1024*1024):
    done+=len(b)
    if done>SPEC['bytes']:raise ValueError('Wheel exceeds fixed size')
    h.update(b);f.write(b)
  if done!=SPEC['bytes'] or h.hexdigest()!=SPEC['sha256']:raise ValueError('Wheel checksum differs')
  partial.rename(wheel)
 target=CACHE/'engine'
 if target.exists():
  receipt=json.loads((CACHE/'receipt.json').read_text());assert receipt['wheel']==SPEC
  for row in receipt['files']:
   p=plain(target/row['path']);assert p.is_file() and p.stat().st_size==row['bytes'] and sha(p)==row['sha256']
  return receipt
 with zipfile.ZipFile(wheel) as z:
  infos=z.infolist();total=sum(i.file_size for i in infos)
  if len(infos)>1000 or total+SPEC['bytes']>CAP:raise ValueError('Expanded engine exceeds160MB cap')
  seen=set()
  for i in infos:
   name=i.filename;parts=PurePosixPath(name).parts
   if not parts or name.startswith('/') or '\\' in name or ':' in name or any(p in ('.','..') for p in parts) or name.lower() in seen or stat.S_IFMT(i.external_attr>>16)==stat.S_IFLNK:raise ValueError('Unsafe wheel path')
   seen.add(name.lower())
  target.mkdir();rows=[]
  for i in infos:
   if i.is_dir():continue
   p=plain(target.joinpath(*PurePosixPath(i.filename).parts));p.parent.mkdir(parents=True,exist_ok=True)
   with z.open(i) as src,p.open('xb') as dst:
    while b:=src.read(1024*1024):dst.write(b)
   rows.append({'path':i.filename,'bytes':p.stat().st_size,'sha256':sha(p)})
 receipt={'wheel':SPEC,'expandedBytes':total,'cacheBytes':total+SPEC['bytes'],'files':rows,'source':'Official PyPI metadata/TLS; no pip or global install','TorchOrCudaInstalled':False}
 write(CACHE/'receipt.json',receipt);return receipt

def run(device):
 if sys.version_info[:2]!=(3,11):raise ValueError('Use the existing CPython3.11, never a copied environment')
 receipt=prepare();sys.path.insert(0,str(ROOT/'.cache/compact-motion/deps'));sys.path.insert(0,str(CACHE/'engine'))
 handle=os.add_dll_directory(str(CACHE/'engine/onnxruntime/capi')) if os.name=='nt' else None
 import numpy as np,onnxruntime as ort
 if ort.__version__!='1.24.4' or 'DmlExecutionProvider' not in ort.get_available_providers():raise ValueError('Actual DirectML provider missing')
 out=ROOT/'artifacts/local/compact-motion-dml'/time.strftime('%Y%m%dT%H%M%SZ',time.gmtime());plain(out);out.mkdir(parents=True,exist_ok=False)
 proof={'status':'running','version':ort.__version__,'availableProviders':ort.get_available_providers(),'deviceId':device,'runtimePath':ort.__file__,'cacheBytes':receipt['cacheBytes'],'cases':[],'scope':'Actual DirectML/CPU assignment and numeric comparison only, not full model pipeline/Mac','TorchLoaded':False,'camera':False,'networkDuringInference':False}
 try:
  def session(file,providers,prefix):
   o=ort.SessionOptions();o.enable_mem_pattern=False;o.execution_mode=ort.ExecutionMode.ORT_SEQUENTIAL;o.intra_op_num_threads=4;o.enable_profiling=True;o.profile_file_prefix=str(out/prefix)
   return ort.InferenceSession(str(file),sess_options=o,providers=providers)
  graphs=json.loads((ROOT/'artifacts/local/compact-motion/tinygraph-inputs-v1/manifest.json').read_text())
  tests=[]
  for case in graphs['cases']:
   feeds={k:np.asarray(v['data'],dtype=np.float32).reshape(v['shape']) for k,v in case['feeds'].items()};expected=[np.asarray(v['data'],dtype=np.float32).reshape(v['shape']) for v in case['expected'].values()]
   tests.append((case['name'],ROOT/'artifacts/local/compact-motion/tinygraph-inputs-v1'/case['modelFile'],feeds,expected))
  model=ROOT/'artifacts/local/compact-motion/appearance-v1/appearance-fp32.onnx'
  if sha(model)!='b8115ab34201f27f461db8bc9b41cbb3768109be722c39aed71c7a47bf16b8a0':raise ValueError('Known appearance graph changed')
  image=np.linspace(0,1,3*256*256,dtype=np.float32).reshape(1,3,256,256)
  cpu=session(model,['CPUExecutionProvider'],'appearance-cpu');expected=cpu.run(None,{'image':image});cpu.end_profiling();del cpu
  tests.append(('appearance',model,{'image':image},expected))
  for name,file,feeds,expected in tests:
   before=time.perf_counter();s=session(file,[('DmlExecutionProvider',{'device_id':device}),'CPUExecutionProvider'],name)
   loaded=time.perf_counter()-before;before=time.perf_counter();actual=s.run(None,feeds);first=time.perf_counter()-before;before=time.perf_counter();again=s.run(None,feeds);warm=time.perf_counter()-before
   stats=[]
   for ref,value in zip(expected,actual):
    if ref.shape!=value.shape or not np.isfinite(value).all():raise ValueError(name+' output shape/finite failed')
    delta=np.abs(ref-value);stats.append({'maxAbs':float(delta.max()),'meanAbs':float(delta.mean()),'relativeL2':float(np.linalg.norm(ref-value)/max(np.linalg.norm(ref),1e-9))})
    if not np.allclose(ref,value,atol=2e-3,rtol=2e-3):raise ValueError(name+' numerical mismatch')
   profile=Path(s.end_profiling());events=json.loads(profile.read_text());providers={}
   for e in events:
    p=e.get('args',{}).get('provider')
    if p:providers[p]=providers.get(p,0)+1
   proof['cases'].append({'name':name,'loadSeconds':loaded,'firstSeconds':first,'warmSeconds':warm,'providers':providers,'metrics':stats});print(json.dumps(proof['cases'][-1]),flush=True);del s
  if not any(c['providers'].get('DmlExecutionProvider',0)>0 for c in proof['cases']):raise ValueError('No node actually used DirectML')
  if 'torch' in sys.modules:raise ValueError('Unexpected Torch import')
  proof['status']='PASS'
 finally:write(out/'evidence.json',proof)
 print(json.dumps({'status':proof['status'],'evidence':str(out/'evidence.json'),'cacheBytes':receipt['cacheBytes']}),flush=True)

if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('phase',choices=['prepare','run']);p.add_argument('--device-id',type=int,default=0);a=p.parse_args()
 if a.phase=='prepare':r=prepare();print(json.dumps({'expandedBytes':r['expandedBytes'],'cacheBytes':r['cacheBytes'],'wheelBytes':SPEC['bytes']}))
 else:run(a.device_id)
