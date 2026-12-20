"""Build a fixed CUDA catalog from official wheel RECORD and unchanged CPU common pins.
--metadata-only fetches bounded official ZIP ranges while the one large wheel downloads.
Installer activation still requires the complete torch wheel to match its indexed SHA256.
"""
from __future__ import annotations
import sys
sys.dont_write_bytecode=True
import argparse,base64,copy,csv,hashlib,importlib.util,io,json,os,stat,struct,tarfile,urllib.request,uuid,zipfile,zlib
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];HERE=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('_cuda_fixed_download',HERE/'download-cuda-artifact.py');download=importlib.util.module_from_spec(spec);spec.loader.exec_module(download)
ARTIFACT=download.ARTIFACT
def sha(p):return download.sha(p)
def ranged(start,end):
 if start<0 or end<start or end-start+1>4*1024**2:raise ValueError('Metadata range exceeds bound')
 request=urllib.request.Request(ARTIFACT['url'],headers={'Range':f'bytes={start}-{end}'})
 with urllib.request.urlopen(request,timeout=30) as response:
  if response.status!=206 or response.headers.get('Content-Range')!=f'bytes {start}-{end}/{ARTIFACT["size"]}':raise ValueError('Official range response differs')
  value=response.read(end-start+2)
  if len(value)!=end-start+1:raise ValueError('Official range length differs')
  return value
def remote_wheel():
 tail=ranged(ARTIFACT['size']-65557,ARTIFACT['size']-1);end=tail.rfind(b'PK\x05\x06');header=struct.unpack_from('<4s4H2IH',tail,end)
 directory=ranged(header[6],header[6]+header[5]-1);cursor=0;entries=[]
 for _ in range(header[4]):
  row=struct.unpack_from('<4s6H3I5H2I',directory,cursor)
  if row[0]!=b'PK\x01\x02':raise ValueError('Wheel central header differs')
  name=directory[cursor+46:cursor+46+row[10]].decode('utf8');extra=directory[cursor+46+row[10]:cursor+46+row[10]+row[11]];expanded,compressed,offset=row[9],row[8],row[16];position=0
  while position+4<=len(extra):
   tag,length=struct.unpack_from('<HH',extra,position);payload=extra[position+4:position+4+length];position+=4+length
   if tag==1:
    at=0
    if expanded==0xffffffff:expanded=struct.unpack_from('<Q',payload,at)[0];at+=8
    if compressed==0xffffffff:compressed=struct.unpack_from('<Q',payload,at)[0];at+=8
    if offset==0xffffffff:offset=struct.unpack_from('<Q',payload,at)[0]
  entries.append({'name':name,'size':expanded,'compressed':compressed,'method':row[4],'offset':offset,'attributes':row[15]});cursor+=46+row[10]+row[11]+row[12]
 if cursor!=len(directory) or sum(item['size'] for item in entries)!=ARTIFACT['expandedBytes']:raise ValueError('Official wheel inventory totals differ')
 def read(name):
  row=next(row for row in entries if row['name']==name);head=struct.unpack('<4s5H3I2H',ranged(row['offset'],row['offset']+29));start=row['offset']+30+head[9]+head[10]
  raw=ranged(start,start+row['compressed']-1);value=zlib.decompress(raw,-15) if row['method']==8 else raw
  if len(value)!=row['size']:raise ValueError('Official metadata length differs')
  return value
 return entries,read
def local_wheel(file):
 if file.stat().st_size!=ARTIFACT['size'] or sha(file)!=ARTIFACT['sha256']:raise ValueError('Cached whole CUDA wheel SHA differs')
 archive=zipfile.ZipFile(file);entries=[{'name':row.filename,'size':row.file_size,'attributes':row.external_attr} for row in archive.infolist()]
 return entries,archive.read
def cached(item):
 old=json.loads((ROOT/'tools/motion-runtime-artifacts.json').read_text())
 original=next((row for row in old.get('wheels',[]) if row.get('name')==item['name']),{})
 candidates=([ROOT/original['cached']] if original.get('cached') else [])+[ROOT/'.cache/package-downloads'/item['name'],ROOT/'.cache/motion-runtime-downloads'/item['name']]
 file=next((file for file in candidates if file.is_file()),None)
 if file is None or file.stat().st_size!=item['size'] or sha(file)!=item['sha256']:raise ValueError('Missing unchanged common artifact: '+item['name'])
 return file
def main():
 parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--metadata-only',action='store_true');args=parser.parse_args()
 cpu_file=HERE/'runtime-manifest-win32-x64.json';cpu_raw=cpu_file.read_bytes();cpu=json.loads(cpu_raw)
 baseline=copy.deepcopy(cpu);expected={row['path']:dict(row) for row in baseline['expectedFiles']};old_torch=next(row for row in baseline['wheels'] if row['package']=='torch')
 with zipfile.ZipFile(cached(old_torch)) as archive:
  for row in archive.infolist():expected.pop('python/Lib/site-packages/'+row.filename,None)
 baseline['bundledFiles']=[row for row in baseline['bundledFiles'] if not row['targetPath'].startswith('licenses/wheels/torch/')]
 for key in list(expected):
  if key.startswith('licenses/wheels/torch/'):del expected[key]
 file=ROOT/'.cache/cuda-runtime-downloads'/ARTIFACT['name']
 entries,read=remote_wheel() if args.metadata_only else local_wheel(file)
 record_name=next(row['name'] for row in entries if row['name'].endswith('.dist-info/RECORD'));record=read(record_name);record_sha=hashlib.sha256(record).hexdigest();recorded={}
 for name,digest,size in csv.reader(io.StringIO(record.decode('utf8'))):
  if name==record_name:recorded[name]=(len(record),record_sha);continue
  if not digest.startswith('sha256='):raise ValueError('Official wheel uses an unexpected RECORD digest')
  value=digest.split('=',1)[1];recorded[name]=(int(size),base64.urlsafe_b64decode(value+'='*((-len(value))%4)).hex())
 gpu_files=[]
 for row in entries:
  name=row['name']
  if name.endswith('/'):continue
  if stat.S_ISLNK(row['attributes']>>16) or '\\' in name or name.startswith('/') or '..' in Path(name).parts:raise ValueError('Unsafe GPU wheel entry')
  size,digest=recorded[name]
  if size!=row['size']:raise ValueError('Official RECORD size mismatch')
  if name.startswith(('torch/include/','torch/share/')):continue
  target='python/Lib/site-packages/'+name;spec={'path':target,'size':size,'sha256':digest};expected[target]=spec;gpu_files.append(spec)
 torch=dict(ARTIFACT);torch['installedBytes']=sum(row['size'] for row in gpu_files);torch['files']=[row['path'] for row in gpu_files]
 wheels=[]
 for item in baseline['wheels']:
  if item['package']=='torch':wheels.append(torch);continue
  item['files']=[]
  with zipfile.ZipFile(cached(item)) as archive:
   for row in archive.infolist():
    target='python/Lib/site-packages/'+row.filename
    if target in expected:item['files'].append(target)
  wheels.append(item)
 baseline['wheels']=wheels
 bootstrap=[]
 python_archive=cached(cpu['python'])
 with tarfile.open(python_archive,'r:gz') as archive:
  for row in archive:
   if not row.isfile() or row.name not in expected:raise ValueError('GPU bootstrap differs from pinned CPU bootstrap')
   bootstrap.append(expected[row.name])
 bootstrap={row['path']:row for row in bootstrap}
 for item in baseline['bundledFiles']:
  if item['phase']=='bootstrap':bootstrap[item['targetPath']]=expected[item['targetPath']]
 installer=HERE/'installer-cuda.py';base_installer=HERE/'installer.py'
 baseline['runtimeId']='belka-motion-cuda118-win32-x64-v1';baseline['modeExpected']={'device':'cuda','torchCudaBuild':'11.8'}
 baseline['installer']={'input':installer.relative_to(ROOT).as_posix(),'bundlePath':'installer-cuda.py','size':installer.stat().st_size,'sha256':sha(installer)}
 baseline['baseInstaller']={'input':base_installer.relative_to(ROOT).as_posix(),'bundlePath':'installer.py','size':base_installer.stat().st_size,'sha256':sha(base_installer)}
 baseline['bootstrapFiles']=[bootstrap[key] for key in sorted(bootstrap)]
 baseline['expectedFiles']=[expected[key] for key in sorted(expected)]
 required=[row['path'] for row in cpu['requiredFiles']]+['python/Lib/site-packages/torch/lib/torch_cuda.dll','python/Lib/site-packages/torch/lib/c10_cuda.dll']
 baseline['requiredFiles']=[{'path':name,'size':expected[name]['size']} for name in required]
 baseline['expectedEnvironment']={'python':cpu['expectedEnvironment']['python'],'torch':ARTIFACT['version'],'numpy':cpu['expectedEnvironment']['numpy'],'cudaBuild':'11.8'}
 expanded=sum(row['size'] for row in expected.values());download_total=baseline['python']['size']+sum(row['size'] for row in wheels+baseline['models']);reserve=4*1024**2
 baseline['sizes']={'downloadBytes':download_total,'totalDownloadBytes':download_total,'expandedBytes':expanded,'receiptReserveBytes':reserve,'peakDiskBytes':download_total+expanded+reserve,'requiredFreeDiskBytes':download_total+expanded+reserve,'peakIsUpperBound':True,'bootstrapInstalledBytes':sum(row['size'] for row in bootstrap.values()),'bundledBytes':sum(row['size'] for row in baseline['bundledFiles'])+installer.stat().st_size+base_installer.stat().st_size}
 baseline['limits'].update({'maximumRuntimeBytes':MAX_RUNTIME_BYTES if 'MAX_RUNTIME_BYTES' in globals() else 8_000_000_000,'maximumPeakDiskBytes':10_000_000_000})
 baseline['gpuProvenance']={'officialIndex':'https://download.pytorch.org/whl/cu118/torch/','officialPreviousVersions':'https://pytorch.org/get-started/previous-versions/','wheelSha256':ARTIFACT['sha256'],'recordSha256':record_sha,'recordBytes':len(record),'wholeWheelShaRequiredBeforeActivation':True,'minimumRecommendedWindowsDriver':'522.06','driverSource':'https://docs.nvidia.com/cuda/archive/11.8.0/cuda-toolkit-release-notes/index.html','supportedArchitectures':'sm50..sm90; actual tensor probe required; sm75 required in compiled wheel','license':'BSD-3 plus bundled third-party notices in torch dist-info LICENSE','sharedCpuManifestSha256':hashlib.sha256(cpu_raw).hexdigest()}
 baseline['acceptance']={'gpuStartup':'actual CUDA available/device/tensor/GridSample5D required','gpuNeuralFrames':'NOT_RUN at installation; complete 196-frame bank verified separately','platforms':'Windows NVIDIA CUDA only; original CPU profile remains separate'}
 if expanded+download_total+reserve>=10_000_000_000:raise ValueError('CUDA profile exceeds hard 10GB disk bound')
 output=HERE/'runtime-manifest-win32-x64-cuda.json';raw=(json.dumps(baseline,ensure_ascii=False,indent=2)+'\n').encode();temporary=output.with_name(output.name+'.next-'+uuid.uuid4().hex);temporary.write_bytes(raw);os.replace(temporary,output)
 print(json.dumps({'manifest':str(output),'manifestSha256':sha(output),'manifestBytes':len(raw),'expectedFiles':len(expected),'bootstrapFiles':len(bootstrap),'sizes':baseline['sizes'],'wheelSource':'official bounded metadata' if args.metadata_only else 'whole cached wheel SHA verified','wholeWheelStillRequiredAtInstall':True}),flush=True)
if __name__=='__main__':main()
