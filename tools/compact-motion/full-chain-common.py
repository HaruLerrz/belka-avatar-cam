"""Shared, bounded helpers for the isolated full-chain proof; no Torch import."""
from __future__ import annotations
import hashlib,importlib.util,json,math,os,stat,sys,time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
PROOFS=ROOT/'artifacts/local/compact-motion-full-chain'
PUBLIC=ROOT/'artifacts/local/neutral-motion-proof/source-neutral-8499301/canonical-neutral.png'
LANDMARKS=PUBLIC.with_name('landmarks.json')
PUBLIC_SHA='289c5d371b02260e9316e76cb332b9bf8cbeab3457f22ce0ebf2e8a3200f6d4f'
SOURCE=ROOT/'local-data/motion-runtime/win32-x64/source'
SOURCE_RECEIPT=SOURCE.parent/'source-receipt.json'
MODELS=ROOT/'.cache/liveportrait-proof/models'
MODELS_RECEIPT=MODELS.parent/'models-receipt.json'
MAX_BYTES=700_000_000
CASES=[{'name':'neutral','pitch':0.,'yaw':0.,'roll':0.,'eyeballX':0.,'eyeClosure':0.,'lipTarget':None},{'name':'turn-left-blink','pitch':0.,'yaw':-3.,'roll':0.,'eyeballX':14.,'eyeClosure':.7,'lipTarget':None},{'name':'mouth-open','pitch':0.,'yaw':0.,'roll':0.,'eyeballX':0.,'eyeClosure':0.,'lipTarget':.10}]
MOTION_KEYS=('pitch','yaw','roll','t','exp','scale','kp')

def plain(path):
 p=Path(os.path.abspath(path))
 for x in [*reversed(p.parents),p]:
  try:s=x.lstat()
  except FileNotFoundError:continue
  if stat.S_ISLNK(s.st_mode) or getattr(s,'st_file_attributes',0)&0x400:raise ValueError('Reparse path refused: '+str(x))
 return p

def sha(path):
 h=hashlib.sha256()
 with plain(path).open('rb') as f:
  while b:=f.read(1024*1024):h.update(b)
 return h.hexdigest()

def offline():
 sys.dont_write_bytecode=True
 def audit(event,args):
  if event=='socket.connect':raise RuntimeError('Full-chain proof refuses network connections')
 sys.addaudithook(audit)

def deps():
 expected=ROOT/'local-data/motion-runtime/win32-x64/python/python.exe'
 if Path(sys.executable).resolve()!=expected.resolve() or sys.version_info[:2]!=(3,11):raise ValueError('Use the existing CPU CPython311 only')
 spec=importlib.util.spec_from_file_location('existing_compact_dependency_guard',Path(__file__).with_name('prepare-deps.py'));guard=importlib.util.module_from_spec(spec);spec.loader.exec_module(guard)
 guard.assert_python();receipt=guard.verify_deps();sys.path.insert(0,str(guard.DEPS))
 import numpy as np,onnxruntime as ort
 if np.__version__!='1.26.4' or ort.__version__!='1.32.0':raise ValueError('Existing isolated dependency version mismatch')
 if not Path(ort.__file__).resolve().is_relative_to(guard.DEPS.resolve()):raise ValueError('ORT did not come from the existing isolated target')
 return np,ort,{'dependencyReceiptSha256':sha(guard.CACHE/'extraction-receipt.json'),'numpy':np.__version__,'onnxruntime':ort.__version__,'ortModule':str(ort.__file__)}

class Budget:
 def __init__(self,folder):
  self.folder=plain(folder)
  if self.folder==PROOFS or not self.folder.is_relative_to(PROOFS):raise ValueError('New proof must stay in owned full-chain root')
  self.peak=0
 def used(self):
  total=0
  for parent,dirs,files in os.walk(self.folder,followlinks=False):
   for name in dirs+files:plain(Path(parent)/name)
   total+=sum((Path(parent)/name).stat().st_size for name in files)
  total+=sum(p.stat().st_size for p in Path(__file__).parent.glob('full-chain-*') if p.is_file())
  self.peak=max(self.peak,total)
  if total>MAX_BYTES:raise ValueError('New proof exceeded700000000 bytes')
  return total
 def write(self,path,data,reserve=1_000_000):
  path=plain(path)
  if path==self.folder or not path.is_relative_to(self.folder):raise ValueError('Output leaves owned proof')
  if self.used()+len(data)+reserve>MAX_BYTES:raise ValueError('New proof byte preflight would exceed700000000')
  path.parent.mkdir(parents=True,exist_ok=True)
  with path.open('xb') as f:f.write(data)
  self.used()
 def json(self,path,value):
  data=(json.dumps(value,indent=2,ensure_ascii=False,allow_nan=False)+'\n').encode('utf8');path=plain(path);pending=path.with_name(path.name+'.pending')
  if self.used()+len(data)>MAX_BYTES:raise ValueError('Evidence would exceed hard disk budget')
  with pending.open('xb') as f:f.write(data)
  os.replace(pending,path);self.used()

def session(ort,file):
 options=ort.SessionOptions();options.intra_op_num_threads=4;options.inter_op_num_threads=1;options.log_severity_level=3;options.execution_mode=ort.ExecutionMode.ORT_SEQUENTIAL
 s=ort.InferenceSession(str(file),sess_options=options,providers=['CPUExecutionProvider']);s.disable_fallback()
 if s.get_providers()!=['CPUExecutionProvider']:raise ValueError('Unexpected provider')
 return s

def metrics(np,reference,actual):
 if reference.shape!=actual.shape:raise ValueError('Output shape mismatch')
 a,b=reference.astype(np.float64),actual.astype(np.float64);delta=np.abs(a-b)
 return {'shape':list(actual.shape),'finite':bool(np.isfinite(a).all() and np.isfinite(b).all()),'maxAbs':float(delta.max()),'meanAbs':float(delta.mean()),'relativeL2':float(np.linalg.norm(a-b)/max(float(np.linalg.norm(a)),1e-30)),'allcloseAtol1e4Rtol1e4':bool(np.allclose(reference,actual,atol=1e-4,rtol=1e-4))}

def refine_motion(np,raw):
 out={k:np.asarray(raw[k],dtype=np.float32).copy() for k in MOTION_KEYS}
 for key in ('pitch','yaw','roll'):
  v=out[key]
  if v.shape[-1]==66:
   v=v-v.max(axis=1,keepdims=True);prob=np.exp(v);prob/=prob.sum(axis=1,keepdims=True);v=(prob*np.arange(66,dtype=np.float32)).sum(axis=1)*np.float32(3.)-np.float32(97.5)
  out[key]=v.reshape(-1,1).astype(np.float32)
 out['kp']=out['kp'].reshape(-1,21,3);out['exp']=out['exp'].reshape(-1,21,3)
 return out

def rotation(np,pitch,yaw,roll):
 x=np.asarray(pitch,dtype=np.float32).reshape(-1)*np.float32(np.pi/180);y=np.asarray(yaw,dtype=np.float32).reshape(-1)*np.float32(np.pi/180);z=np.asarray(roll,dtype=np.float32).reshape(-1)*np.float32(np.pi/180)
 mats=[]
 for a,b,c in zip(x,y,z):
  rx=np.array([[1,0,0],[0,np.cos(a),-np.sin(a)],[0,np.sin(a),np.cos(a)]],dtype=np.float32);ry=np.array([[np.cos(b),0,np.sin(b)],[0,1,0],[-np.sin(b),0,np.cos(b)]],dtype=np.float32);rz=np.array([[np.cos(c),-np.sin(c),0],[np.sin(c),np.cos(c),0],[0,0,1]],dtype=np.float32);mats.append((rz@ry@rx).T)
 return np.stack(mats).astype(np.float32)

def keypoints(np,info,case=None):
 if case is None:
  value=(info['kp']@rotation(np,info['pitch'],info['yaw'],info['roll'])+info['exp'])*info['scale'][...,None];value[...,:2]+=info['t'][:,None,:2];return value.astype(np.float32)
 delta=info['exp'].copy();gx=case['eyeballX'];delta[0,11,0]+=gx*(.0007 if gx>0 else .001);delta[0,15,0]+=gx*(.001 if gx>0 else .0007)
 return (info['scale'][...,None]*(info['kp']@rotation(np,info['pitch']+case['pitch'],info['yaw']+case['yaw'],info['roll']+case['roll'])+delta)+info['t'][:,None,:]).astype(np.float32)

def input_from_photo(np):
 import cv2
 from PIL import Image
 if sha(PUBLIC)!=PUBLIC_SHA:raise ValueError('Only fixed public neutral source allowed')
 sys.path.insert(0,str(ROOT/'tools/offline-neutral-motion'));from neutral_math import points_from_json,crop_geometry,baseline_ratios
 original=np.array(Image.open(PUBLIC).convert('RGB'));h,w=original.shape[:2];metadata=json.loads(plain(LANDMARKS).read_text(encoding='utf8'))
 if metadata['source_sha256']!=PUBLIC_SHA:raise ValueError('Public478 source binding changed')
 points=points_from_json(metadata,w,h);geometry=crop_geometry(points,w,h);ratios=baseline_ratios(points);matrix=np.array(geometry['originalToCrop'],dtype=np.float32)
 crop=cv2.warpAffine(original,matrix[:2],(512,512),flags=cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE);small=cv2.resize(crop,(256,256),interpolation=cv2.INTER_AREA);value=np.clip(small[None].astype(np.float32)/255.,0,1).transpose(0,3,1,2).copy()
 return value,original,crop,geometry,ratios
