"""Build small Mac component manifests from pinned catalogs and existing shared files.
No artifact download, dependency resolver, model copy or runtime installation.
"""
from __future__ import annotations
import argparse,hashlib,json,os
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];HERE=Path(__file__).resolve().parent
PVC={
 'darwin-arm64':{'package':'pyvirtualcam','version':'0.15.0','name':'pyvirtualcam-0.15.0-cp311-cp311-macosx_11_0_arm64.whl','size':629443,'sha256':'034518d0e2936ff03cca36c36725a7c0d824a41f802f39bade1378b6d8c0cf3e','url':'https://files.pythonhosted.org/packages/3a/b9/4857bf44246428490a2322bee2529e2ae954190b9975bfd03d366419a4ae/pyvirtualcam-0.15.0-cp311-cp311-macosx_11_0_arm64.whl'},
 'darwin-x64':{'package':'pyvirtualcam','version':'0.15.0','name':'pyvirtualcam-0.15.0-cp311-cp311-macosx_10_9_x86_64.whl','size':622552,'sha256':'15398592c2cd1fd5907580b97e4c9784f21d5d0eae294513b7ac6adb50809b4b','url':'https://files.pythonhosted.org/packages/25/91/b9b48c08953d6f910efcd2beac76218aa037c95a849b8826171224bcd235/pyvirtualcam-0.15.0-cp311-cp311-macosx_10_9_x86_64.whl'}}
BOOTSTRAP={
 'darwin-arm64':{'expandedBytes':69174539,'entries':2078,'regularFiles':2068,'symlinks':10,'pythonBytes':17412336,'pythonSha256':'37b509b913eeb9201f066a58e1349aa1b514a8c85586d3046c793e962dfdf471','pythonMinimumMacOS':[11,0,0]},
 'darwin-x64':{'expandedBytes':69775845,'entries':2074,'regularFiles':2064,'symlinks':10,'pythonBytes':17808048,'pythonSha256':'0fd643e35c88ec4c84ffdc0b49d0e0860feeb5531655ebb3439465e1ef8802cd','pythonMinimumMacOS':[10,15,0]}}
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def encode(v):return (json.dumps(v,ensure_ascii=False,indent=2)+'\n').encode('utf8')
def main():
 ap=argparse.ArgumentParser(description=__doc__);ap.add_argument('--shared-root',type=Path,required=True);a=ap.parse_args();shared=a.shared_root.resolve();catalog_path=ROOT/'tools/motion-runtime-macos-artifacts.json';catalog=json.loads(catalog_path.read_text('utf8'));assets=HERE/'mac-assets';assets.mkdir(exist_ok=True)
 def resolve_input(rel):
  p=ROOT/rel
  if not p.is_file():p=shared/rel
  if not p.is_file() or p.is_symlink():raise ValueError('Missing regular shared small input: '+rel)
  return p
 generated={'source-receipt.json':catalog['sourceReceipt'],'models-receipt.json':catalog['modelsReceipt']}
 for name,data in generated.items():(assets/name).write_bytes(encode(data))
 bundled=[]
 def bundle(rel,target,expected=None):
  p=resolve_input(rel);size=p.stat().st_size;digest=sha(p)
  if size>1024**2:raise ValueError('Only small production source/notices may be bundled')
  if expected and (size,digest)!=(expected['bytes'],expected['sha256']):raise ValueError('Source/catalog mismatch: '+rel)
  bundled.append({'input':rel,'bundlePath':'assets/'+target,'targetPath':target,'size':size,'sha256':digest,'phase':'install','mode':0o644})
 for item in catalog['sourceReceipt']['files']:bundle('local-data/motion-runtime/win32-x64/source/'+item['path'],'source/'+item['path'],item)
 for name in generated:bundle('tools/runtime-bootstrap/mac-assets/'+name,name)
 for folder,names in [('tools/offline-neutral-motion',('bank.py','proof.py','bank_math.py','neutral_math.py','render_core.py')),('tools/speaking-motion',('speaking_worker.py','speaking_math.py'))]:
  for name in names:
   rel=folder+'/'+name;original=resolve_input(rel).read_bytes()
   if original.replace(b'\r\n',b'\n')!=original:raise ValueError('Immutable worker must use its pinned LF bytes: '+rel)
   bundle(rel,'tools/'+name)
 for name in ('virtualcam_helper.py','frame_protocol.py'):bundle('helpers/virtualcam/'+name,'tools/'+name)
 bundle('local-data/motion-runtime/win32-x64/source/LICENSE','licenses/LivePortrait-MIT.txt',catalog['sourceReceipt']['files'][0])
 (assets/'MAC-ARTIFACT-PINS.json').write_bytes(encode(catalog));bundle('tools/runtime-bootstrap/mac-assets/MAC-ARTIFACT-PINS.json','licenses/MAC-ARTIFACT-PINS.json')
 notice=catalog['notices'][0];bundle('local-data/motion-runtime/win32-x64/licenses/MODEL-CARD.md','licenses/MODEL-CARD.md',{'bytes':notice['size'],'sha256':notice['sha256']})
 installer=HERE/'installer-macos.py';dependency=HERE/'mac_archive.py';required=['python/bin/python3.11','python/lib/python3.11/site-packages/torch/lib/libtorch_cpu.dylib','python/lib/python3.11/site-packages/numpy/__init__.py','python/lib/python3.11/site-packages/pyvirtualcam/__init__.py','source/src/live_portrait_wrapper.py','source/src/config/models.yaml','source-receipt.json','models-receipt.json']+['tools/'+n for n in ('bank.py','proof.py','bank_math.py','neutral_math.py','render_core.py','speaking_worker.py','speaking_math.py','virtualcam_helper.py','frame_protocol.py')]
 models=[{'name':Path(i['path']).name,'targetPath':'models/'+i['path'],'size':i['bytes'],'sha256':i['sha256'],'url':i['url']}for i in catalog['modelsReceipt']['files']];required += [i['targetPath']for i in models]
 receipts=8*1024**2;expanded=3*1024**3
 for target,spec in catalog['targets'].items():
  wheels=[{k:i[k]for k in ('package','version','name','url','sha256','size')}for i in spec['wheels']]+[PVC[target]]
  if sum(i['size']for i in wheels[:-1])!=spec['wheelBytes']:raise ValueError('Catalog wheel size sum mismatch')
  download=spec['python']['size']+sum(i['size']for i in wheels+models);peak=download+expanded+receipts+64*1024**2
  result={'schemaVersion':1,'schemaKind':'belka-macos-component-manifest-v1','runtimeId':'belka-cpu-camera-'+target+'-v1','target':target,'arch':spec['arch'],'minimumSystemVersion':'13.0','pythonRelative':'python/bin/python3.11','sitePackagesRelative':'python/lib/python3.11/site-packages','python':spec['python'],'wheels':wheels,'models':models,'bundledFiles':bundled,'installer':{'input':'tools/runtime-bootstrap/installer-macos.py','bundlePath':'installer-macos.py','size':installer.stat().st_size,'sha256':sha(installer)},'installerDependencies':[{'input':'tools/runtime-bootstrap/mac_archive.py','bundlePath':'mac_archive.py','size':dependency.stat().st_size,'sha256':sha(dependency)}],'requiredPaths':required,'expectedEnvironment':{'python':'3.11.18','torch':spec['torchVersion'],'numpy':'1.26.4','pyvirtualcam':'0.15.0','device':'cpu'},'sizes':{'downloadBytes':download,'expandedBytes':expanded,'peakDiskBytes':peak,'expandedBytesIsUpperBound':True,'peakIsUpperBound':True,'diskEstimateBasis':'conservative3GiB runtime limit + all pinned downloads + receipts +64MiB temporary reserve; not measured Mac expansion','bundledBytes':sum(i['size']for i in bundled)+installer.stat().st_size+dependency.stat().st_size},'limits':{'bootstrapExpandedBytes':BOOTSTRAP[target]['expandedBytes'],'bootstrapEntries':50000,'maximumRuntimeBytes':expanded,'maximumRuntimeFiles':50000,'maximumReceiptBytes':receipts},'bootstrapInventory':BOOTSTRAP[target],'sourceCatalogSha256':sha(catalog_path),'cameraProfile':{'backend':'obs-cmioextension','sharedPython':True,'numpy':'1.26.4','opensCameraDuringInstall':False},'acceptance':{'hardware':'NOT_RUN; no Mac host used to generate this manifest','quickStartup':'required during installation, CPU tensor + exact package imports only','full196Frames':'NOT_RUN','speakingV3':'NOT_RUN','cameraDevice':'NOT_RUN','meetingApp':'NOT_RUN','MPS':'NOT_RUN'}}
  p=HERE/('runtime-manifest-'+target+'.json');p.write_bytes(encode(result));print(json.dumps({'manifest':str(p),'sha256':sha(p),'bytes':p.stat().st_size,'downloadBytes':download,'expandedUpperBound':expanded,'peakUpperBound':peak,'bundledFiles':len(bundled),'wheels':len(wheels),'downloaded':False,'runtimeExecuted':False}))
if __name__=='__main__':main()
