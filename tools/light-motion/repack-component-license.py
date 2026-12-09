"""Offline license-only Light maintenance repack. Default plans only; --execute is explicit.
Requires the exact original artifact listed by OLD_SHA; keep historical private inputs private.
For a new source build use build-component-package.py; this tool does not install dependencies.
No network, runtime tree, model inference, source edit, deletion, or remote mutation.
"""
from pathlib import Path,PurePosixPath
import argparse,hashlib,json,zipfile,io,os,stat,shutil,time
ROOT=None;ROUND=None;OUT=None
OLD='Belka-Light-win32-x64-onnx-v1-8d95d0d36c26.zip';OLD_SHA='2fb27d701b634da979dc174d97f6a1b5f7ab5a9718770e581f0f7812028fb338';OLD_BYTES=381790103
MODEL_SHA='1e50a628c13e041b0f3a849a0f60ea005500ef5986171c09daf7f7e754d87e33';MAX_ARCHIVE=400000000;MAX_EXPANDED=700000000
ADDITIONS={'licenses/Belka-Avatar-Cam-MIT.txt':'LICENSE','licenses/Microsoft-DirectML-1.15.4.txt':'tools/licenses/Microsoft-DirectML-1.15.4.txt','licenses/Microsoft-DirectML-1.15.4.provenance.json':'tools/licenses/Microsoft-DirectML-1.15.4.provenance.json'}
def require(ok,message):
 if not ok:raise ValueError(message)
def plain(path,missing=False):
 p=Path(os.path.abspath(path))
 for q in [*reversed(p.parents),p]:
  try:s=q.lstat()
  except FileNotFoundError:
   if missing:continue
   raise
  require(not stat.S_ISLNK(s.st_mode) and not(getattr(s,'st_file_attributes',0)&0x400),'Reparse paths refused')
 return p
def sha(path):
 h=hashlib.sha256()
 with plain(path).open('rb') as f:
  for b in iter(lambda:f.read(1024*1024),b''):h.update(b)
 return h.hexdigest()
def jb(o):return (json.dumps(o,ensure_ascii=False,indent=2,allow_nan=False)+'\n').encode('utf-8')
def save(path,o):
 require(path.is_relative_to(ROUND),'Output escaped fixed remediation round');plain(path.parent);require(not path.exists(),'Existing evidence/output preserved')
 with path.open('xb') as f:f.write(jb(o))
def safe_name(n):
 require(isinstance(n,str) and n.isascii() and 0<len(n)<=220 and not any(c in n for c in '\\:\x00') and not n.startswith('/') and all(x not in('','..','.') for x in n.split('/')),'Unsafe payload name');return n

def main():
 global ROOT,ROUND,OUT
 ap=argparse.ArgumentParser(description=__doc__);ap.add_argument('--source-root',type=Path,required=True);ap.add_argument('--distribution-root',type=Path,help='Checkout/folder containing release/ with the original pinned Light ZIP; defaults to source-root');ap.add_argument('--output-root',type=Path,help='Dedicated new-output directory; defaults to source-root/artifacts/local/publication-repack');ap.add_argument('--execute',action='store_true');args=ap.parse_args();start=time.monotonic()
 source_checkout=plain(args.source_root);ROOT=plain(args.distribution_root or source_checkout);ROUND=plain(args.output_root or source_checkout/'artifacts/local/publication-repack',missing=True);OUT=ROUND/'candidates';require(ROUND not in (ROOT,source_checkout,ROOT/'release') and not ROUND.is_relative_to(ROOT/'release') and not ROUND.is_relative_to(source_checkout/'.git'),'Output must be a dedicated directory outside input release and Git metadata')
 src=plain(args.source_root);old=plain(ROOT/'release'/OLD);require(old.stat().st_size==OLD_BYTES and sha(old)==OLD_SHA,'Original Light package identity differs')
 original_rows=[]
 with zipfile.ZipFile(old) as original_zip:
  require(len(original_zip.infolist())==2771,'Original Light file count differs')
  for info in original_zip.infolist():
   safe_name(info.filename);require(not info.is_dir() and not(info.flag_bits&1) and info.file_size<=200000000,'Unsafe original member')
   h=hashlib.sha256();count=0
   with original_zip.open(info) as f:
    for b in iter(lambda:f.read(1048576),b''):h.update(b);count+=len(b)
   require(count==info.file_size,'Original Light expanded length differs')
   original_rows.append({'path':info.filename,'bytes':count,'sha256':h.hexdigest()})
  require(sum(x['bytes'] for x in original_rows)==580705648,'Original Light expanded bytes differ')
  require(hashlib.sha256(original_zip.read('models/model-manifest.json')).hexdigest()==MODEL_SHA,'Original model manifest binding differs')
 oldcat={'schemaVersion':1,'kind':'belka-light-component-package','runtimeId':'belka-light-win32-x64-onnx-v1','target':'win32-x64','modelManifestSha256':MODEL_SHA,'archive':{'file':OLD,'bytes':OLD_BYTES,'sha256':OLD_SHA},'sizes':{'downloadBytes':OLD_BYTES,'expandedBytes':580705648,'peakDiskBytes':1029604615},'files':sorted(original_rows,key=lambda x:x['path'])}
 rows={r['path']:dict(r) for r in oldcat['files']};require(len(rows)==2771,'Original duplicate catalog names')
 added={};provenance=[]
 for target,relative in ADDITIONS.items():
  safe_name(target);p=plain(src/relative);require(p.is_file() and 0<p.stat().st_size<=131072,'Missing or excessive license input')
  raw=p.read_bytes();require(b'\x00' not in raw,'Unexpected binary license');raw.decode('utf-8-sig');require(target not in rows,'Addition collides with original payload')
  added[target]=raw;rows[target]={'path':target,'bytes':len(raw),'sha256':hashlib.sha256(raw).hexdigest()};provenance.append({'input':relative,'target':target,'bytes':len(raw),'sha256':rows[target]['sha256']})
 # Author choice already made by root/user; guard against accidental wrong/license placeholder input.
 require(b'MIT License' in added['licenses/Belka-Avatar-Cam-MIT.txt'],'Expected approved MIT license text')
 require(b'MICROSOFT' in added['licenses/Microsoft-DirectML-1.15.4.txt'].upper() and b'DIRECTML' in added['licenses/Microsoft-DirectML-1.15.4.txt'].upper(),'Expected independently verified DirectML EULA text')
 finalrows=[rows[k] for k in sorted(rows)];expanded=sum(r['bytes'] for r in finalrows);inventory_sha=hashlib.sha256(jb(finalrows)).hexdigest();name='Belka-Light-win32-x64-onnx-v1-'+inventory_sha[:12]+'.zip'
 require(expanded<MAX_EXPANDED and len(finalrows)==2774,'Unexpected modified Light payload count/size')
 with zipfile.ZipFile(old) as z:
  require(len(z.infolist())==2771 and set(z.namelist())==set(r['path'] for r in oldcat['files']),'Original ZIP members differ from reviewed catalog')
  for info in z.infolist():
   r=rows[safe_name(info.filename)];require(not info.is_dir() and info.file_size==r['bytes'] and not(info.flag_bits&1),'Original member metadata differs')
 plan={'kind':'belka-light-license-repack-plan-v1','mode':'EXECUTE' if args.execute else 'PLAN_ONLY','original':{'file':OLD,'bytes':OLD_BYTES,'sha256':OLD_SHA,'files':2771},'proposed':{'file':name,'files':2774,'expandedBytes':expanded,'maxArchiveBytes':MAX_ARCHIVE,'added':provenance,'modelManifestSha256':MODEL_SHA},'unchangedOriginalPayloadRows':2771,'productionCatalogMustUpdate':True,'sourceCommitEmbeddedInLight':False,'network':False,'runtimeOrModelExecution':False,'fullRuntimeTreeCreated':False,'deletes':False}
 ROUND.mkdir(parents=True,exist_ok=True);OUT.mkdir(exist_ok=True);plain(OUT)
 planpath=ROUND/('light-repack-plan-execute.json' if args.execute else 'light-repack-plan.json');save(planpath,plan)
 print(json.dumps(plan,ensure_ascii=True),flush=True)
 if not args.execute:return
 require(shutil.disk_usage(OUT).free>=MAX_ARCHIVE+16*1024*1024,'Insufficient bounded candidate disk space')
 dest=OUT/name;partial=OUT/(name+'.partial');require(not dest.exists() and not partial.exists(),'Candidate already exists; no overwrite')
 before=old.stat();written=[]
 with zipfile.ZipFile(old) as source,partial.open('x+b') as f,zipfile.ZipFile(f,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=6,allowZip64=False) as output:
  for i,r in enumerate(finalrows):
   n=r['path'];info=zipfile.ZipInfo(n,(1980,1,1,0,0,0));info.create_system=3;info.compress_type=8;info.external_attr=(stat.S_IFREG|0o644)<<16;info.file_size=r['bytes'];h=hashlib.sha256();count=0
   handle=io.BytesIO(added[n]) if n in added else source.open(n)
   with handle,output.open(info,'w',force_zip64=False) as target:
    for b in iter(lambda:handle.read(1024*1024),b''):h.update(b);count+=len(b);target.write(b)
   require(count==r['bytes'] and h.hexdigest()==r['sha256'],'Original input member changed during copy');written.append(r)
   require(f.tell()<=MAX_ARCHIVE,'Candidate exceeded400MB archive cap')
   if (i+1)%400==0:print('Light candidate copied '+str(i+1)+'/'+str(len(finalrows))+' members',flush=True)
 after=old.stat();require((before.st_dev,before.st_ino,before.st_size,before.st_mtime_ns)==(after.st_dev,after.st_ino,after.st_size,after.st_mtime_ns),'Original package changed during repack')
 require(0<partial.stat().st_size<=MAX_ARCHIVE,'Candidate archive cap exceeded')
 with zipfile.ZipFile(partial) as z:
  require(len(z.infolist())==2774 and z.namelist()==[r['path'] for r in finalrows],'Candidate members differ')
  for info,r in zip(z.infolist(),finalrows):
   require(info.file_size==r['bytes'] and info.compress_type==8 and not(info.flag_bits&9) and info.extract_version<45 and not info.extra,'Candidate incompatible with fixed installer contract')
   h=hashlib.sha256()
   with z.open(info) as handle:
    for b in iter(lambda:handle.read(1024*1024),b''):h.update(b)
   require(h.hexdigest()==r['sha256'],'Candidate CRC/SHA mismatch')
 digest=sha(partial);size=partial.stat().st_size;partial.rename(dest)
 catalog={**oldcat,'archive':{'file':name,'bytes':size,'sha256':digest},'sizes':{'downloadBytes':size,'expandedBytes':expanded,'peakDiskBytes':size+expanded+64*1024*1024},'files':finalrows}
 save(OUT/'component-manifest-win32-x64.preview.json',catalog)
 result={'kind':'belka-light-license-repack-result-v1','status':'PACKAGE_BYTES_VERIFIED_INFERENCE_NOT_RUN','original':plan['original'],'candidate':{'file':name,'bytes':size,'sha256':digest,'expandedBytes':expanded,'files':2774},'catalogSha256':hashlib.sha256(jb(catalog)).hexdigest(),'unchangedOriginalPayloadRows':2771,'newLicenseRows':provenance,'modelsAndNativeRuntimeChanged':False,'CRCAndEveryEntrySHA256':'PASS','originalPackagePreserved':True,'originalPackageSha256After':sha(old),'network':False,'cameraOrModelExecuted':False,'productExecuted':False,'sourceCommitEmbedded':False,'seconds':round(time.monotonic()-start,3)}
 save(OUT/(name+'.repack-receipt.json'),result)
 save(OUT/(name+'.sha256.json'),{'file':name,'sha256':digest,'bytes':size})
 print(json.dumps(result,ensure_ascii=True),flush=True)
if __name__=='__main__':main()
