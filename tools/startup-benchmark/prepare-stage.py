"""Stage one explicit, fixed Electron runtime for startup-only comparisons.
Defaults to a read-only plan; --write creates a NEW round and stage. Never downloads.
"""
import argparse, hashlib, json, os, re, shutil, uuid
from pathlib import Path, PurePosixPath
from guards import (ROUND_KIND, STAGE_KIND, ELECTRON_EXE_SHA256, sha, no_links, json_file)
RUNTIME_FILES = ('chrome_100_percent.pak','chrome_200_percent.pak','d3dcompiler_47.dll','dxcompiler.dll','electron_wer.dll','ffmpeg.dll','icudtl.dat','LICENSE','LICENSES.chromium.html','resources.pak','snapshot_blob.bin','v8_context_snapshot.bin','version','vk_swiftshader_icd.json','vk_swiftshader.dll','vulkan-1.dll')
RESOURCE_FILES = {
 'models': ('face_landmarker.task','selfie_multiclass_256x256.tflite'),
 'native-windows': ('BelkaAvatarCamBroker.exe','BelkaAvatarCamCameraSetup.exe','BelkaAvatarCamSource.dll','camera-installer-manifest.json'),
 'runtime-bootstrap': ('installer.py','installer-cuda.py','runtime-manifest-win32-x64.json','runtime-manifest-win32-x64-cuda.json'),
}

def regular(file, limit):
 file=no_links(file)
 if not file.is_file() or not 0<file.stat().st_size<=limit: raise ValueError('Missing/bounded regular input required: '+file.name)
 return file


BOOTSTRAP_MANIFESTS = {
 'runtime-manifest-win32-x64.json':'belka-motion-cpu-win32-x64-v1',
 'runtime-manifest-win32-x64-cuda.json':'belka-motion-cuda118-win32-x64-v1',
}
BOOTSTRAP_CRT = frozenset(('concrt140.dll','msvcp140.dll','msvcp140_1.dll','msvcp140_2.dll','msvcp140_atomic_wait.dll','msvcp140_codecvt_ids.dll','vcruntime140.dll','vcruntime140_1.dll','vcruntime140_threads.dll'))
BOOTSTRAP_TOOLS = frozenset(('bank.py','proof.py','neutral_math.py','bank_math.py','render_core.py'))

def bootstrap_assets(root):
 # Only declared bundlePath is a source location; never follow input/targetPath/URLs.
 root=no_links(root);declared={};pins={}
 for name,runtime_id in BOOTSTRAP_MANIFESTS.items():
  file=regular(root/name,8*1024*1024);raw=file.read_bytes();manifest=json.loads(raw.decode('utf-8-sig'))
  if manifest.get('schemaVersion')!=1 or manifest.get('target')!='win32-x64' or manifest.get('runtimeId')!=runtime_id:raise ValueError('Unknown bootstrap manifest identity')
  pins['resources/runtime-bootstrap/'+name]={'bytes':len(raw),'sha256':hashlib.sha256(raw).hexdigest()}
  rows=manifest.get('bundledFiles')
  if not isinstance(rows,list) or not 1<=len(rows)<=2000:raise ValueError('Bounded bootstrap bundledFiles required')
  for row in rows:
   if not isinstance(row,dict):raise ValueError('Invalid bootstrap asset row')
   name=row.get('bundlePath');size=row.get('size');digest=row.get('sha256')
   if not isinstance(name,str):raise ValueError('Unsafe bootstrap asset path')
   path=PurePosixPath(name)
   if not name or '\\' in name or ':' in name or path.is_absolute() or '..' in path.parts or path.as_posix()!=name or len(path.parts)<2 or path.parts[0]!='assets':raise ValueError('Unsafe bootstrap asset path')
   parts=path.parts
   allowed=(parts[1] in ('licenses','source') and len(parts)>=3) or (len(parts)==2 and parts[1] in ('source-receipt.json','models-receipt.json')) or (len(parts)==3 and parts[1]=='tools' and parts[2] in BOOTSTRAP_TOOLS) or (len(parts)==3 and parts[1]=='python' and parts[2] in BOOTSTRAP_CRT)
   if not allowed or path.suffix.lower() in ('.whl','.pth','.pt','.onnx','.safetensors','.exe','.pyd') or (path.suffix.lower()=='.dll' and parts[1]!='python'):raise ValueError('Python interpreter/wheel/model or unknown bootstrap asset refused')
   if type(size) is not int or not 0<=size<=4*1024*1024 or not isinstance(digest,str) or not re.fullmatch('[a-f0-9]{64}',digest):raise ValueError('Invalid bootstrap asset identity')
   identity=(name,size,digest);key=name.casefold()
   if key in declared and declared[key]!=identity:raise ValueError('Conflicting shared bootstrap asset identity')
   declared[key]=identity
 if sum(size for _,size,_ in declared.values())>16*1024*1024:raise ValueError('Bootstrap assets exceed small-resource budget')
 copies=[]
 for name,size,digest in sorted(declared.values()):
  file=no_links(root.joinpath(*PurePosixPath(name).parts))
  if not file.is_file() or file.stat().st_size!=size or sha(file)!=digest:raise ValueError('Bootstrap asset byte/SHA mismatch')
  relative='resources/runtime-bootstrap/'+name;copies.append((file,relative));pins[relative]={'bytes':size,'sha256':digest}
 return copies,pins

def stage_plan(runtime, resources, exe_name, package):
 runtime=no_links(runtime); resources=no_links(resources)
 if exe_name not in ('electron.exe','Belka Avatar Cam.exe'): raise ValueError('Only the explicit Electron executable name is allowed')
 exe=regular(runtime/exe_name,251000000)
 if exe.stat().st_size!=250806784: raise ValueError('Fixed Electron45.6.1 executable size mismatch')
 if (runtime/'version').read_text(encoding='utf-8-sig').strip()!='45.6.1': raise ValueError('Runtime version mismatch')
 copies=[(exe,'Belka Avatar Cam.exe')]
 for name in RUNTIME_FILES: copies.append((regular(runtime/name,64*1024*1024),name))
 locales=no_links(runtime/'locales')
 for file in sorted(locales.iterdir()):
  if file.suffix!='.pak' or not file.stem.replace('-','').isalnum(): raise ValueError('Unknown locale entry')
  copies.append((regular(file,4*1024*1024),'locales/'+file.name))
 if not 1<=len(copies)<=100: raise ValueError('Unexpected runtime inventory')
 for folder,names in RESOURCE_FILES.items():
  for name in names: copies.append((regular(resources/folder/name,32*1024*1024),'resources/'+folder+'/'+name))
 assets,pins=bootstrap_assets(resources/'runtime-bootstrap');copies.extend(assets)
 # Licenses are explicit legal text only; other resources, app/data/debug/manifests are excluded.
 license_root=no_links(resources/'licenses')
 count=0
 for folder,dirs,files in os.walk(license_root,followlinks=False):
  for name in dirs: no_links(Path(folder)/name)
  for name in sorted(files):
   file=regular(Path(folder)/name,4*1024*1024);rel=file.relative_to(license_root)
   if file.suffix.lower() not in ('','.txt','.md','.html','.json','.pdf') or any(':' in p for p in rel.parts): raise ValueError('Unknown license resource')
   count+=1
   if count>1000: raise ValueError('Too many license files')
   copies.append((file,'resources/licenses/'+rel.as_posix()))
 if not count: raise ValueError('Retained licenses required')
 total=sum(f.stat().st_size for f,_ in copies)
 if total>600*1024*1024: raise ValueError('Stage inventory exceeds runtime-only budget')
 meta=json_file(package,100000)
 if meta.get('name')!='belka-avatar-cam' or meta.get('devDependencies',{}).get('electron')!='45.6.1': raise ValueError('Explicit repository package with fixed Electron required')
 return copies,{'name':'belka-avatar-cam','version':meta['version'],'private':True,'main':'dist/main.cjs','type':'module'},total,pins

def main():
 p=argparse.ArgumentParser(description=__doc__)
 for name in ('round','runtime-root','resource-root','package'):p.add_argument('--'+name,type=Path,required=True)
 p.add_argument('--exe-name',choices=('electron.exe','Belka Avatar Cam.exe'),required=True)
 mode=p.add_mutually_exclusive_group();mode.add_argument('--write',action='store_true');mode.add_argument('--plan',action='store_true')
 a=p.parse_args()
 for value in (a.round,a.runtime_root,a.resource_root,a.package):
  if not value.is_absolute():raise ValueError('Explicit absolute paths required')
 root=no_links(a.round,missing=True);no_links(root.parent)
 if root.exists():raise ValueError('Round must be new; preserve all existing rounds')
 copies,package,total,pins=stage_plan(a.runtime_root,a.resource_root,a.exe_name,a.package)
 plan={'schemaVersion':1,'kind':'startup-stage-plan','files':len(copies),'bytes':total,'runtimeVersion':'45.6.1','hashesVerified':False,'bootstrapManifestAssetsVerified':len(pins)-2,'noDownload':True,'noAppExecuted':True,'writesRequested':a.write,'excluded':['data','debug','installed manifests','existing app/dist','Python motion runtime','models other than the two MediaPipe models']}
 if not a.write:print(json.dumps(plan,indent=2));return
 if os.name!='nt':raise ValueError('Windows runtime staging requires Windows; plan is available elsewhere')
 if sha(copies[0][0])!=ELECTRON_EXE_SHA256:raise ValueError('Executable differs from fixed official Electron45.6.1')
 for name,size,digest in [('face_landmarker.task',3758596,'64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff'),('selfie_multiclass_256x256.tflite',16371837,'c6748b1253a99067ef71f7e26ca71096cd449baefa8f101900ea23016507e0e0')]:
  model=a.resource_root/'models'/name
  if model.stat().st_size!=size or sha(model)!=digest:raise ValueError('Fixed MediaPipe model mismatch')
 root.mkdir();round_id=str(uuid.uuid4());stage=root/'stage';stage.mkdir()
 (root/'BENCHMARK-ROUND.json').write_text(json.dumps({'schemaVersion':1,'kind':ROUND_KIND,'purpose':'startup-only-no-camera','id':round_id},indent=2)+'\n',encoding='utf-8')
 rows=[]
 for source,relative in copies:
  target=stage/relative;target.parent.mkdir(parents=True,exist_ok=True)
  pin=pins.get(relative)
  if pin and source.stat().st_size!=pin['bytes']:raise ValueError('Bootstrap input changed after plan')
  expected=pin['sha256'] if pin else sha(source);shutil.copy2(source,target)
  if sha(target)!=expected:raise ValueError('Source changed or stage copy failed')
  rows.append({'path':relative,'bytes':target.stat().st_size,'sha256':expected})
 app=stage/'resources/app';app.mkdir(parents=True,exist_ok=True)
 (app/'package.json').write_text(json.dumps(package)+'\n',encoding='utf-8')
 (stage/'belka-portable.json').write_text('{"schemaVersion":1,"kind":"belka-portable","dataDirectory":"data"}\n',encoding='utf-8')
 marker={'schemaVersion':1,'kind':STAGE_KIND,'roundId':round_id,'stageRelative':'stage','containsInstalledUserData':False,'runtimeVersion':'45.6.1','runtimeExecutableSha256':ELECTRON_EXE_SHA256,'copies':rows,'copiedFileHashesVerified':True,'officialWholeArchiveVerification':'NOT_PERFORMED_BY_THIS_TOOL','noDownload':True,'noAppExecuted':True}
 (stage/'BENCHMARK-OWNED.json').write_text(json.dumps(marker,indent=2)+'\n',encoding='utf-8')
 print(json.dumps({**plan,'hashesVerified':True,'status':'STAGED_NOT_EXECUTED','round':str(root),'stage':str(stage)},indent=2))
if __name__=='__main__':main()
