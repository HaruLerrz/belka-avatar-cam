"""Fetch only the five approved fixed ORT Web CPU artifacts. No install or extraction."""
from pathlib import Path
import datetime,hashlib,json,os,stat,urllib.request
ROOT=Path(__file__).resolve().parents[2]
MANIFEST=Path(__file__).with_name('wasm-proof-artifacts.json')
def sha(p):
 h=hashlib.sha256()
 with p.open('rb') as f:
  while block:=f.read(1024*1024):h.update(block)
 return h.hexdigest()
def main():
 m=json.loads(MANIFEST.read_text(encoding='utf8'));cache=(ROOT/m['cache']).resolve();allowed=(ROOT/'.cache/compact-motion-wasm').resolve()
 if not cache.is_relative_to(allowed) or cache==allowed:raise ValueError('Dedicated cache required')
 if sum(x['bytes']for x in m['files'])!=m['expectedArtifactBytes'] or m['expectedArtifactBytes']>=m['downloadLimitBytes']:raise ValueError('Manifest byte budget differs')
 cache.mkdir(parents=True,exist_ok=True)
 names={x['name']for x in m['files']};permitted=names|{name+'.partial'for name in names}|{'RECEIPT.json'}
 for p in cache.iterdir():
  if p.name not in permitted or p.is_dir() or p.lstat().st_file_attributes&stat.FILE_ATTRIBUTE_REPARSE_POINT:raise ValueError('Unexpected cache entry: '+p.name)
 def diskbytes():return sum(p.stat().st_size for p in cache.iterdir() if p.is_file())
 if diskbytes()>m['downloadLimitBytes']:raise ValueError('Cache exceeds fixed byte budget')
 records=[];networkbytes=0
 for artifact in m['files']:
  name=artifact['name'];destination=cache/name
  if Path(name).name!=name:raise ValueError('Flat artifact names only')
  if destination.exists():
   if destination.stat().st_size!=artifact['bytes'] or sha(destination)!=artifact['sha256']:raise ValueError('Modified existing artifact retained: '+name)
   records.append({**artifact,'cacheReuse':True});continue
  partial=cache/(name+'.partial')
  if partial.exists():raise ValueError('Prior partial retained; inspect before retry: '+partial.name)
  request=urllib.request.Request(artifact['url'],headers={'User-Agent':'Belka-compact-motion-fixed-wasm-proof'})
  length=0
  with urllib.request.urlopen(request,timeout=45)as response,partial.open('xb')as f:
   while block:=response.read(128*1024):
    length+=len(block)
    if length>artifact['bytes'] or diskbytes()+len(block)>m['downloadLimitBytes']:raise ValueError('Artifact/cache would exceed fixed byte budget')
    f.write(block);networkbytes+=len(block)
  if length!=artifact['bytes'] or sha(partial)!=artifact['sha256']:raise ValueError('Artifact length/hash mismatch; partial retained: '+name)
  partial.rename(destination);print('Verified '+name+' '+str(length)+' bytes',flush=True);records.append({**artifact,'cacheReuse':False})
 receipt={'schemaVersion':1,'status':'PASS','kind':'fixed-five-artifact-download-only','createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'package':m['package'],'version':m['version'],'manifestSha256':sha(MANIFEST),'artifactBytes':sum(p.stat().st_size for p in cache.iterdir()if p.name in names),'networkBytesThisRun':networkbytes,'hardLimitBytes':m['downloadLimitBytes'],'files':records,'packageInstalled':False,'archiveDownloaded':False,'archiveExtracted':False,'modelDownloaded':False,'modelConverted':False,'productExecuted':False}
 encoded=(json.dumps(receipt,indent=2)+'\n').encode('utf8')
 if diskbytes()+len(encoded)>m['downloadLimitBytes']:raise ValueError('Receipt would exceed cache budget')
 (cache/'RECEIPT.json').write_bytes(encoded)
 print(json.dumps({'status':'PASS','cache':str(cache),'artifactBytes':receipt['artifactBytes'],'networkBytesThisRun':networkbytes,'receipt':str(cache/'RECEIPT.json')}))
if __name__=='__main__':main()
