"""Build end-user pins from the previously verified CPU runtime; metadata only, no downloads/copies."""
from __future__ import annotations
import sys
sys.dont_write_bytecode=True
import hashlib,json,os,tarfile,uuid,zipfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
HERE=Path(__file__).resolve().parent
BASE=ROOT/'local-data/motion-runtime/win32-x64'
def sha(p):
 h=hashlib.sha256()
 with p.open('rb') as f:
  for b in iter(lambda:f.read(1024*1024),b''):h.update(b)
 return h.hexdigest()
def main():
 old=json.loads((ROOT/'tools/motion-runtime-artifacts.json').read_text(encoding='utf8'))
 baseline=json.loads((BASE/'RUNTIME.json').read_text(encoding='utf8'))
 if baseline['artifactsManifestSha256']!=sha(ROOT/'tools/motion-runtime-artifacts.json'):raise ValueError('Development pins differ from the verified runtime')
 expected={i['path']:{'path':i['path'],'size':i['bytes'],'sha256':i['sha256']} for i in baseline['files']}
 bundled=[]
 def bundle(input_path,target,phase):
  spec=expected[target]
  if input_path.stat().st_size!=spec['size'] or sha(input_path)!=spec['sha256']:raise ValueError('Bundled source changed: '+str(input_path))
  bundled.append({'input':input_path.relative_to(ROOT).as_posix(),'bundlePath':'assets/'+target,'targetPath':target,'size':spec['size'],'sha256':spec['sha256'],'phase':phase})
 for target in sorted(expected):
  if not target.startswith(('python/','models/')):bundle(BASE/target,target,'install')
 for item in old['crt']['files']:
  bundle(BASE/'python'/item['name'],'python/'+item['name'],'bootstrap')
 for name in ('bank.py','proof.py','neutral_math.py','bank_math.py','render_core.py'):
  source=ROOT/'tools/offline-neutral-motion'/name;target='tools/'+name
  expected[target]={'path':target,'size':source.stat().st_size,'sha256':sha(source)};bundle(source,target,'install')
 python=dict(old['python'])
 archive=ROOT/'.cache/package-downloads'/python['name']
 if not archive.exists():archive=ROOT/'.cache/motion-runtime-downloads'/python['name']
 if archive.stat().st_size!=python['size'] or sha(archive)!=python['sha256']:raise ValueError('Pinned CPython archive unavailable')
 bootstrap={}
 with tarfile.open(archive,'r:gz') as t:
  for entry in t:
   if not entry.isfile():raise ValueError('Only regular CPython tar entries are supported')
   bootstrap[entry.name]=entry.size
 bootstrap_expanded=sum(bootstrap.values())
 bootstrap_final=set(bootstrap)|{i['targetPath'] for i in bundled if i['phase']=='bootstrap'}
 wheels=[]
 for item in old['wheels']:
  candidates=[ROOT/item['cached']] if 'cached' in item else []
  candidates.extend([ROOT/'.cache/motion-runtime-downloads'/item['name'],ROOT/'.cache/package-downloads'/item['name']])
  wheel=next((p for p in candidates if p.is_file()),None)
  if wheel is None or wheel.stat().st_size!=item['size'] or sha(wheel)!=item['sha256']:raise ValueError('Verified wheel unavailable: '+item['name'])
  spec={k:item[k] for k in ('package','version','name','url','sha256','size')};installed=0
  with zipfile.ZipFile(wheel) as z:
   entries=[i for i in z.infolist() if not i.is_dir()]
   spec['expandedBytes']=sum(i.file_size for i in entries)
   for i in entries:
    dest='python/Lib/site-packages/'+i.filename
    if dest in expected:
     if expected[dest]['size']!=i.file_size:raise ValueError('Wheel payload size differs from verified runtime')
     installed+=i.file_size
  spec['installedBytes']=installed;wheels.append(spec)
 models_receipt=json.loads((BASE/'models-receipt.json').read_text(encoding='utf8'))
 models=[{'name':Path(i['path']).name,'targetPath':'models/'+i['path'],'size':i['bytes'],'sha256':i['sha256'],'url':i['url']} for i in models_receipt['files']]
 payload=sum(i['size'] for i in expected.values());download=python['size']+sum(i['size'] for i in wheels+models)
 required=['python/python.exe','python/Lib/site-packages/torch/lib/torch_cpu.dll','source/src/live_portrait_wrapper.py','source/src/config/models.yaml','source-receipt.json','models-receipt.json']+[i['targetPath'] for i in models]+['tools/'+name for name in ('bank.py','proof.py','neutral_math.py','bank_math.py','render_core.py')]
 installer=HERE/'installer.py';reserve=4*1024**2
 result={'schemaVersion':1,'runtimeId':'belka-motion-cpu-win32-x64-v1','target':'win32-x64','python':python,'wheels':wheels,'models':models,'bundledFiles':bundled,
  'installer':{'input':installer.relative_to(ROOT).as_posix(),'bundlePath':'installer.py','size':installer.stat().st_size,'sha256':sha(installer)},
  'expectedFiles':[expected[k] for k in sorted(expected)],'requiredFiles':[{'path':name,'size':expected[name]['size']} for name in required],
  'expectedEnvironment':{'python':old['pythonVersion'],'torch':next(w['version'] for w in wheels if w['package']=='torch'),'numpy':next(w['version'] for w in wheels if w['package']=='numpy')},
  'sourceRevision':old['sourceRevision'],'modelRevision':old['modelRevision'],'readyReceipt':'COMPONENT-READY.json','fullReceipt':'RUNTIME.json','receiptSchemaKind':'belka-runtime-install-v1',
  'sizes':{'downloadBytes':download,'totalDownloadBytes':download,'expandedBytes':payload,'receiptReserveBytes':reserve,'peakDiskBytes':download+payload+reserve,'requiredFreeDiskBytes':download+payload+reserve,'peakIsUpperBound':True,'bootstrapInstalledBytes':sum(expected[k]['size'] for k in bootstrap_final),'bundledBytes':sum(i['size'] for i in bundled)+installer.stat().st_size},
  'limits':{'bootstrapExpandedBytes':bootstrap_expanded,'bootstrapEntries':len(bootstrap),'bootstrapMaxNameBytes':max(len(k.encode()) for k in bootstrap),'maximumRuntimeBytes':3*1024**3,'maximumReceiptBytes':reserve,'maximumProgressLineBytes':16384,'maximumStdoutBytes':4*1024**2},
  'acceptance':{'cpuStartup':'required at installation','cpuNeuralFrame':'NOT_RUN at installation; first actual preparation verifies separately','platforms':'Windows x64 only; Mac pending its own validated runtime'}}
 output=HERE/'runtime-manifest-win32-x64.json';temporary=HERE/(output.name+'.next-'+uuid.uuid4().hex);temporary.write_text(json.dumps(result,ensure_ascii=False,indent=2)+chr(10),encoding='utf8');os.replace(temporary,output)
 print(json.dumps({'manifest':str(output),'sha256':sha(output),'bytes':output.stat().st_size,'expectedFiles':len(expected),'bundledFiles':len(bundled),'sizes':result['sizes'],'limits':result['limits']}),flush=True)
if __name__=='__main__':main()
