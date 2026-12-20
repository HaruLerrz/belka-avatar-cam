"""Offline publication-only main-package maintenance repack. Default plan; --execute is explicit.
Requires original artifacts listed by ORIGINALS; never publish private historical inputs to run this tool.
This tool preserves verified compiled code; it is not a replacement for a fresh source build.
Reuse is refused unless production sources differ from original embedded source ONLY in the Light catalog.
No network, installs, runtime/model trees, Git writes, old-package writes, deletions or remote mutation.
"""
from pathlib import Path
import argparse,copy,gzip,hashlib,importlib.util,io,json,os,re,shutil,stat,subprocess,sys,tarfile,time,zipfile
ROOT=None;ROUND=None;OUT=None
ORIGINALS={
 'win32-x64':('Belka-Avatar-Cam-0.1.0-dev.6-94b07fb411ad-SetupUI2-win32-x64-Setup.exe',198643674,'34b5181b587f90aba15a3869353e0f63dffcb8eeac290b9fa2c8790236433a3b'),
 'darwin-arm64':('belka-avatar-cam-0.1.0-dev.6-94b07fb411ad-macOS-Apple-arm64-candidate.zip',160764530,'7b4433ef969998dd86e63268ef2259edd4f2e270b5c2afa737ab988a9d26357b'),
 'darwin-x64':('belka-avatar-cam-0.1.0-dev.6-94b07fb411ad-macOS-Intel-x64-candidate.zip',165220192,'0ce3f25fe86e4f80279320f8f4782ad8bb7502d97ec456524e43ac877e59a5b9')}
CAT='tools/light-motion/component-manifest-win32-x64.json';OLD_SOURCE_SHA={'win32-x64':'5be334acb27aec775a300cf86ce12e8b43e402f4677761a514e333c144ffa7d1','darwin-arm64':'dc236f36b8392e936adbe27661b5d283e5599452c56a236f29c6a332c8b1a5cf','darwin-x64':'bf4a9b064a36de7be283c9d56023e600c04df15dfc4f4dad3fc5127b0272f97e'}
OMISSIONS={'pyvirtualcam-dbac4732.tar.gz':['examples/nyancat.gif','examples/screencasts/latency.gif','examples/screencasts/simple.gif','examples/screencasts/video.gif'],'libyuv-19bbedfd.tar.gz':['unit_test/testdata/test0.jpg','unit_test/testdata/test1.jpg','unit_test/testdata/test2.jpg','unit_test/testdata/test3.jpg','unit_test/testdata/test4.jpg']}
TAR_SHAS={'pyvirtualcam-dbac4732.tar.gz':'c4a706bc192a5914b0aa02761daa755ba5d72c2724b77b207c6b17a4c6609782','libyuv-19bbedfd.tar.gz':'f47c7c8757ba56fcf5b20572c034f54be33e3a49c1666265e81fbba74cb704f0'}
def need(ok,msg):
 if not ok:raise ValueError(msg)
def plain(path,missing=False):
 p=Path(os.path.abspath(path))
 for q in [*reversed(p.parents),p]:
  try:s=q.lstat()
  except FileNotFoundError:
   if missing:continue
   raise
  need(not stat.S_ISLNK(s.st_mode) and not(getattr(s,'st_file_attributes',0)&0x400),'Reparse path refused')
 return p
def sha(p):
 h=hashlib.sha256()
 with plain(p).open('rb') as f:
  for b in iter(lambda:f.read(1048576),b''):h.update(b)
 return h.hexdigest()
def shab(b):return hashlib.sha256(b).hexdigest()
def jb(o):return (json.dumps(o,indent=2,ensure_ascii=False,allow_nan=False)+'\n').encode('utf-8')
def fresh(path,data):
 need(path.is_relative_to(ROUND),'Output outside fixed remediation round');plain(path.parent);need(not path.exists(),'Existing output preserved')
 with path.open('xb') as f:f.write(data)
def load_module(name,p):
 s=importlib.util.spec_from_file_location(name,p);m=importlib.util.module_from_spec(s);sys.modules[name]=m;s.loader.exec_module(m);return m
def git(src,*args):return subprocess.check_output(['git',*args],cwd=src,stderr=subprocess.PIPE,timeout=60)
def identity(src,node,expected):
 need(re.fullmatch('[a-f0-9]{40}',expected),'Expected clean source commit required')
 need(git(src,'rev-parse','HEAD').decode().strip()==expected,'Source revision differs from root-approved commit')
 need(not git(src,'status','--porcelain','--untracked-files=normal').strip(),'Source checkout is not clean; commit final code/catalog first')
 script="import{collectProductionFiles,fingerprintProductionFiles,createBuildMetadata}from'./tools/build-fingerprint.mjs';console.log(JSON.stringify({identity:await createBuildMetadata(process.cwd()),...fingerprintProductionFiles(await collectProductionFiles(process.cwd()))}));"
 r=subprocess.run([node,'--input-type=module','-e',script],cwd=src,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=60)
 need(r.returncode==0 and len(r.stdout)<256*1024,'Production fingerprint command failed or exceeded its bound');return json.loads(r.stdout)
def tar_without_demo(raw,name):
 need(shab(raw)==TAR_SHAS[name],'Original GPL source archive SHA differs')
 omit=OMISSIONS[name];removed=[];kept=[];out=io.BytesIO();prefix=''
 with tarfile.open(fileobj=io.BytesIO(raw),mode='r:gz') as tin:
  members=tin.getmembers()
  if name.startswith('pyvirtualcam-'):prefix=members[0].name.split('/')[0]+'/'
  source_manifest={'kind':'belka-upstream-source-media-omission-v1','originalFile':name,'originalSha256':shab(raw),'originalBytes':len(raw),'modified':True,'reason':'Omit only non-build demo/test media; keep all remaining source, headers, build files and notices byte-identical. No native source compilation was performed by this repack.','removed':removed,'keptRegularFiles':kept}
  with gzip.GzipFile(filename='',fileobj=out,mode='wb',mtime=0) as gz,tarfile.open(fileobj=gz,mode='w',format=tarfile.PAX_FORMAT) as tout:
   for m in members:
    relative=m.name[len(prefix):] if prefix and m.name.startswith(prefix) else m.name
    if relative in omit:
     need(m.isfile(),'Expected omitted media regular file');b=tin.extractfile(m).read();removed.append({'path':m.name,'bytes':len(b),'sha256':shab(b)});continue
    handle=tin.extractfile(m) if m.isfile() else None
    if handle:
     b=handle.read();kept.append({'path':m.name,'bytes':len(b),'sha256':shab(b)});handle=io.BytesIO(b)
    tout.addfile(copy.copy(m),handle)
   need(len(removed)==len(omit),'Expected exact non-build media omission set')
   manifest=jb(source_manifest);i=tarfile.TarInfo(prefix+'BELKA-SOURCE-OMISSIONS.json');i.size=len(manifest);i.mode=0o644;i.mtime=0;tout.addfile(i,io.BytesIO(manifest))
 result=out.getvalue()
 with tarfile.open(fileobj=io.BytesIO(result),mode='r:gz') as t:
  actual={m.name:m for m in t.getmembers() if m.isfile()};need(len(actual)==len(kept)+1,'Modified source regular-file count differs')
  for r in kept:need(r['path'] in actual and shab(t.extractfile(actual[r['path']]).read())==r['sha256'],'Modified GPL archive changed a retained source file')
 newname=name.replace('.tar.gz','-source-no-demo-media.tar.gz' if name.startswith('pyvirtualcam') else '-source-no-test-media.tar.gz')
 return result,newname,{'originalFile':name,'originalSha256':shab(raw),'newFile':newname,'newSha256':shab(result),'removed':removed,'keptRegularFiles':len(kept),'allKeptRegularFileSHA256':'PASS','modifiedSourceNotice':'BELKA-SOURCE-OMISSIONS.json'}
def read_original(target):
 name,size,digest=ORIGINALS[target];p=plain(ROOT/'release'/name);need(p.stat().st_size==size and sha(p)==digest,'Original platform package binding differs');return p

def main():
 global ROOT,ROUND,OUT
 ap=argparse.ArgumentParser(description=__doc__);ap.add_argument('--source-root',type=Path,required=True);ap.add_argument('--distribution-root',type=Path,help='Checkout/folder containing release/ with original fixed-SHA main packages; defaults to source-root');ap.add_argument('--output-root',type=Path,help='Dedicated round output directory; defaults to source-root/artifacts/local/publication-repack');ap.add_argument('--source-revision',required=True);ap.add_argument('--node',required=True);ap.add_argument('--target',choices=list(ORIGINALS),required=True);ap.add_argument('--execute',action='store_true');a=ap.parse_args();start=time.monotonic();src=plain(a.source_root)
 ROOT=plain(a.distribution_root or src);ROUND=plain(a.output_root or src/'artifacts/local/publication-repack',missing=True);OUT=ROUND/'candidates';need(ROUND not in (ROOT,src,ROOT/'release') and not ROUND.is_relative_to(ROOT/'release') and not ROUND.is_relative_to(src/'.git'),'Output must be a dedicated directory outside input release and Git metadata')
 proof=identity(src,a.node,a.source_revision);build=proof['identity'];old=read_original(a.target)
 need(build['sourceRevision']==a.source_revision and build['sourceFingerprint']==proof['sourceFingerprint'] and build['buildHash']!='94b07fb411ad','Fresh reviewed production/catalog identity required')
 with zipfile.ZipFile(old) as z:
  names=z.namelist();source_entry=next(n for n in names if n.endswith('/SOURCE-CODE.zip'));old_source=z.read(source_entry);need(shab(old_source)==OLD_SOURCE_SHA[a.target],'Original embedded source binding differs')
  with zipfile.ZipFile(io.BytesIO(old_source)) as original_source:
   oldrows={}
   for r in proof['files']:
    need(r['path'] in original_source.namelist(),'New production input missing in original; real rebuild required')
    b=original_source.read(r['path']);b=b if re.search(r'\.(png|ico|woff2?)$',r['path'],re.I) else b.decode('utf-8').replace('\r\n','\n').encode('utf-8');oldrows[r['path']]={'bytes':len(b),'sha256':shab(b)}
   changed=[r['path'] for r in proof['files'] if oldrows[r['path']]!={'bytes':r['bytes'],'sha256':r['sha256']}]
  need(changed==[CAT],'Compiled-code reuse refused: production delta must be exactly the external Light catalog')
  base=names[0].split('/')[0]+'/'
  resources=base+'resources/' if a.target=='win32-x64' else base+'Belka Avatar Cam.app/Contents/Resources/'
  bi=resources+'app/dist/build-info.json';catalog=resources+'app/dist/light-motion/component-manifest-win32-x64.json';inputs=resources+'BOOTSTRAP-PACKAGE-INPUTS.json'
  need(all(n in names for n in (bi,catalog,inputs)),'Required dynamic metadata locations missing')
  newcat=(src/CAT).read_bytes();cat=json.loads(newcat);light=plain(OUT/cat['archive']['file']);need(light.stat().st_size==cat['archive']['bytes'] and sha(light)==cat['archive']['sha256'],'New Light candidate does not bind the finalized source catalog')
  own_license=plain(src/'LICENSE').read_bytes();need(b'MIT License' in own_license,'Approved project MIT text missing')
  inputs_value=json.loads(z.read(inputs));need(inputs_value.get('buildIdentity',{}).get('buildHash')=='94b07fb411ad','Original package input identity differs')
  inputs_value['buildIdentity']=build;inputs_value['publicationRepack']={'kind':'privacy-license-only-v1','sourceRevision':a.source_revision,'compiledCodeRebuilt':False,'compiledProductionInputsUnchangedExceptExternalCatalog':True,'originalPackageSha256':ORIGINALS[a.target][2]}
  replacements={bi:jb(build),catalog:newcat,inputs:jb(inputs_value)};newfiles={resources+'licenses/Belka-Avatar-Cam-MIT.txt':own_license};renames={};source_reports=[]
  if a.target=='win32-x64':replacements[resources+'licenses/BUILD-SOURCE-REVISION.txt']=('Source revision: '+a.source_revision+'\nSource snapshot is the complete clean committed tree; production delta is the external Light catalog.\n').encode()
  else:
   for oldname in OMISSIONS:
    entry=next(n for n in names if n.endswith('/'+oldname));raw,newname,report=tar_without_demo(z.read(entry),oldname);replacements[entry]=raw;renames[entry]=entry.rsplit('/',1)[0]+'/'+newname;source_reports.append(report)
   newfiles[resources+'licenses/sources/BELKA-SOURCE-OMISSIONS.json']=jb({'kind':'belka-corresponding-source-media-omission-index-v1','modifiedArchives':source_reports,'noCompileInputOmitted':True,'correspondingNativeBuildRun':'NOT_RUN'})
  sourcezip=git(src,'archive','--format=zip',a.source_revision);need(0<len(sourcezip)<32*1024*1024,'Clean source snapshot bound exceeded')
  with zipfile.ZipFile(io.BytesIO(sourcezip)) as ss:
   need('LICENSE' in ss.namelist(),'Clean source snapshot missing project license')
   for r in proof['files']:
    b=ss.read(r['path']);b=b if re.search(r'\.(png|ico|woff2?)$',r['path'],re.I) else b.decode('utf-8').replace('\r\n','\n').encode();need(len(b)==r['bytes'] and shab(b)==r['sha256'],'Clean source archive differs from production proof')
  replacements[source_entry]=sourcezip
  suffix='win32-x64-Setup' if a.target=='win32-x64' else 'macOS-Apple-arm64-candidate' if a.target=='darwin-arm64' else 'macOS-Intel-x64-candidate';ext='.exe' if a.target=='win32-x64' else '.zip';name='belka-avatar-cam-'+build['version']+'-'+build['buildHash']+'-privacy1-'+suffix+ext
  plan={'kind':'belka-main-publication-repack-plan-v1','mode':'EXECUTE' if a.execute else 'PLAN_ONLY','target':a.target,'file':name,'buildIdentity':build,'productionDelta':changed,'compiledCodeRebuilt':False,'original':{'file':old.name,'bytes':old.stat().st_size,'sha256':ORIGINALS[a.target][2]},'sourceSnapshotSha256':shab(sourcezip),'sourceSnapshotBytes':len(sourcezip),'replacementEntries':list(replacements),'renamedEntries':renames,'newEntries':list(newfiles),'modifiedCorrespondingSourceArchives':source_reports,'modelsWasmNativeBytesUnchanged':True,'outputByteCapPerMain':200000000,'network':False,'runtimeOrModelExecuted':False,'oldPackagesDeleted':False}
  ROUND.mkdir(parents=True,exist_ok=True);OUT.mkdir(exist_ok=True);fresh(ROUND/('main-repack-plan-'+a.target+('-execute' if a.execute else '')+'.json'),jb(plan));print(json.dumps(plan,ensure_ascii=True),flush=True)
  if not a.execute:return
  need(shutil.disk_usage(OUT).free>450000000,'Insufficient bounded repack disk space');dest=OUT/name;need(not dest.exists(),'Existing candidate preserved')
  payload=OUT/(name[:-4]+'.payload.zip') if a.target=='win32-x64' else dest.with_suffix('.zip.partial');need(not payload.exists(),'Existing payload/partial preserved')
  rows=[];unchanged=[];before=old.stat()
  with payload.open('x+b') as raw_out,zipfile.ZipFile(raw_out,'w',compression=8,compresslevel=6) as output:
   for i,info in enumerate(z.infolist()):
    oldname=info.filename;outname=renames.get(oldname,oldname);zi=copy.copy(info);zi.filename=outname;zi.orig_filename=outname;zi.compress_type=8;zi.flag_bits&=~9;zi.extra=b'';zi.comment=b''
    data=replacements.get(oldname);handle=io.BytesIO(data) if data is not None else z.open(info);size=len(data) if data is not None else info.file_size;zi.file_size=size;h=hashlib.sha256();count=0
    with handle,output.open(zi,'w',force_zip64=True) as dst:
     for b in iter(lambda:handle.read(1048576),b''):h.update(b);count+=len(b);dst.write(b)
    need(count==size,'Input member changed while streaming');row={'path':outname,'bytes':count,'sha256':h.hexdigest(),'mode':(zi.external_attr>>16)&0xffff};rows.append(row)
    if oldname not in replacements:unchanged.append(row)
    need(raw_out.tell()<=200000000,'Main candidate payload exceeded200MB')
   for n,data in newfiles.items():
    need(n not in names,'New notice collision');zi=zipfile.ZipInfo(n,(1980,1,1,0,0,0));zi.create_system=3;zi.external_attr=(stat.S_IFREG|0o644)<<16;zi.compress_type=8;output.writestr(zi,data);rows.append({'path':n,'bytes':len(data),'sha256':shab(data),'mode':(zi.external_attr>>16)&0xffff})
  need(payload.stat().st_size<=200000000,'Main candidate archive cap exceeded')
  # Existing package verifier checks every expanded member; do not run the product.
  sys.path.insert(0,str(src/'tools'))
  checks={}
  if a.target=='win32-x64':
   b=load_module('belka_remediation_setup_builder',src/'tools/build-bootstrap-installer.py');old_inputs=json.loads(z.read(inputs));original_manifest=z.read(resources+'runtime-bootstrap/runtime-manifest-win32-x64.json');sizes=json.loads(original_manifest)['sizes'];payload_receipt={'schemaVersion':1,'kind':'windows-bootstrap-app','version':build['version'],'target':a.target,'file':payload.name,'bytes':payload.stat().st_size,'sha256':sha(payload),'buildIdentity':build,'bootstrap':{'sizes':sizes},'files':[{k:r[k] for k in ('path','bytes','sha256')} for r in rows]};fresh(OUT/(payload.name+'.receipt.json'),jb(payload_receipt))
   manifest=b.validate_payload(payload,payload_receipt);stub=OUT/(name[:-4]+'.stub.exe');compiled=b.compile_stub(stub);measured=b.append_bundle(stub,payload,manifest,dest);verification=b.invoke_verifier(stub,dest);checks={'PythonPayloadInventory':'PASS','SetupReadOnlyVerifier':verification,'productExecuted':False}
   receipt={'schemaVersion':1,'kind':'windows-bootstrap-installer','file':name,'version':build['version'],'target':a.target,**measured,**b.installer_metadata(),**b.app_payload_identity(payload_receipt),'compiler':{'stubBytes':compiled['stubBytes'],'stubSha256':compiled['stubSha256']},'verification':verification,'signedByProject':False,'productExecuted':False,'guiOpened':False,'portable':True,'dataDirectory':'data','defaultCreatesShortcuts':False,'registersApplicationUninstaller':False,'firstUseInstall':'NOT_RUN','realOSConsumer':'NOT_RUN','meetingApp':'NOT_RUN','sourceRevision':a.source_revision,'sourceSnapshotSha256':shab(sourcezip),'publicationRepack':plan,'middlePayloadZipRetainedForRootCleanup':payload.name}
  else:
   m=load_module('belka_remediation_mac_verifier',src/'tools/package-macos-bootstrap.py');checks=m.verify(payload,rows,base+'Belka Avatar Cam.app/',a.target);payload.rename(dest);receipt={'schemaVersion':1,'kind':'macos-obs-bootstrap-candidate','file':name,'version':build['version'],'target':a.target,'bytes':dest.stat().st_size,'sha256':sha(dest),'buildIdentity':build,'sourceRevision':a.source_revision,'sourceSnapshotSha256':shab(sourcezip),'files':rows,'verification':checks,'publicationRepack':plan,'signedByProject':False,'notarized':False,'macOSExecution':'NOT_RUN','Gatekeeper':'NOT_RUN','meetingApp':'NOT_RUN'}
  # Ensure every nominally unchanged entry really preserves original member bytes and mode.
  with zipfile.ZipFile(dest) as final_zip:
   for r in unchanged:
    orig=z.getinfo(r['path']);actual=final_zip.getinfo(r['path']);need(orig.external_attr==actual.external_attr,'Unchanged entry lost UNIX permissions/link metadata');h=hashlib.sha256()
    with final_zip.open(actual) as f:
     for b in iter(lambda:f.read(1048576),b''):h.update(b)
    need(h.hexdigest()==r['sha256'],'Unchanged entry SHA mismatch')
  after=old.stat();need((before.st_dev,before.st_ino,before.st_size,before.st_mtime_ns)==(after.st_dev,after.st_ino,after.st_size,after.st_mtime_ns) and sha(old)==ORIGINALS[a.target][2],'Original package changed')
  need(identity(src,a.node,a.source_revision)==proof,'Source changed during repack');receipt['staticUnchangedEntrySHA256']='PASS';receipt['unchangedEntryCount']=len(unchanged);receipt['originalPackagePreserved']=True;receipt['seconds']=round(time.monotonic()-start,3);fresh(OUT/(name+'.receipt.json'),jb(receipt));fresh(OUT/(name+'.sha256'),(sha(dest)+'  '+name+'\n').encode());print(json.dumps({'status':'REPACK_VERIFIED_PRODUCT_NOT_RUN','file':name,'bytes':dest.stat().st_size,'sha256':sha(dest),'unchangedEntryCount':len(unchanged),'checks':checks},ensure_ascii=True),flush=True)
if __name__=='__main__':main()
