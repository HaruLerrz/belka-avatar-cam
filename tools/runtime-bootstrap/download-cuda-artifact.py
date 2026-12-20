"""One fixed official Windows CPython 3.11 CUDA artifact, one resumable cache file.
No pip resolver, system/runtime installation, archive extraction, model or runtime copy.
"""
from __future__ import annotations
import argparse, concurrent.futures, datetime, hashlib, json, os, re, shutil, stat, sys, threading, time, urllib.parse, urllib.request
from pathlib import Path
sys.dont_write_bytecode=True
ROOT=Path(__file__).resolve().parents[2]
CACHE=ROOT/'.cache/cuda-runtime-downloads'
ARTIFACT={'package':'torch','version':'2.0.1+cu118','name':'torch-2.0.1+cu118-cp311-cp311-win_amd64.whl','size':2619152705,
 'url':'https://download-r2.pytorch.org/whl/cu118/torch-2.0.1%2Bcu118-cp311-cp311-win_amd64.whl','sha256':'b663a4ee744d574095dbd612644de345944247c0605692309fd9f6c7ccdea022',
 'expandedBytes':4904241826,'installedBytesExcludingHeadersShare':4879059747}
NEW_DATA_BUDGET=8479434490
def normal(path,missing=False):
 path=Path(os.path.abspath(path))
 for part in [*reversed(path.parents),path]:
  try:info=part.lstat()
  except FileNotFoundError:
   if missing:continue
   raise
  if stat.S_ISLNK(info.st_mode) or getattr(info,'st_file_attributes',0)&0x400:raise ValueError('Reparse cache path refused')
 return path
def sha(path):
 value=hashlib.sha256()
 with path.open('rb') as source:
  while block:=source.read(4*1024*1024):value.update(block)
 return value.hexdigest()
def parallel(partial,connections,adopt):
 state_file=normal(CACHE/'download-ranges.json',True);state_next=normal(CACHE/'download-ranges.next',True);lock=threading.Lock();live={};started=time.monotonic()
 def range_sha(start,end):
  digest=hashlib.sha256()
  with partial.open('rb') as source:
   source.seek(start);remaining=end-start+1
   while remaining:
    block=source.read(min(4*1024*1024,remaining))
    if not block:raise ValueError('Incomplete checkpointed range')
    digest.update(block);remaining-=len(block)
  return digest.hexdigest()
 if state_file.exists():
  state=json.loads(state_file.read_text())
  if state.get('schemaVersion')!=1 or state.get('artifactSha256')!=ARTIFACT['sha256'] or state.get('size')!=ARTIFACT['size']:raise ValueError('Unknown range checkpoint preserved')
  if not partial.is_file() or partial.stat().st_size!=ARTIFACT['size']:raise ValueError('Range cache length differs')
  prior=-1
  for row in state['ranges']:
   if row['start']!=prior+1 or not row['start']<=row['end']<ARTIFACT['size']:raise ValueError('Range map is not contiguous')
   if row.get('sha256') and range_sha(row['start'],row['end'])!=row['sha256']:raise ValueError('Checkpointed range changed; preserved')
   prior=row['end']
  if prior!=ARTIFACT['size']-1:raise ValueError('Range map does not cover exact artifact')
 else:
  size=partial.stat().st_size if partial.exists() else 0
  if size and not adopt:raise ValueError('Use explicit --adopt-sequential for this owned previous sequential download')
  state={'schemaVersion':1,'artifactSha256':ARTIFACT['sha256'],'size':ARTIFACT['size'],'ranges':[]}
  if size:state['ranges'].append({'start':0,'end':size-1,'sha256':range_sha(0,size-1)})
  cursor=size
  while cursor<ARTIFACT['size']:
   end=min(cursor+64*1024*1024,ARTIFACT['size'])-1;state['ranges'].append({'start':cursor,'end':end,'sha256':None});cursor=end+1
  with partial.open('r+b' if partial.exists() else 'xb') as output:output.truncate(ARTIFACT['size']);output.flush();os.fsync(output.fileno())
 def save():
  state_next.write_text(json.dumps(state,separators=(',',':'))+'\n',encoding='utf8');os.replace(state_next,state_file)
 save()
 def worker(row):
  if row['sha256']:return
  start,end=row['start'],row['end'];key=str(start)
  for attempt in range(3):
   try:
    with lock:live[key]=0
    request=urllib.request.Request(ARTIFACT['url'],headers={'Range':f'bytes={start}-{end}','User-Agent':'BelkaAvatarCam-fixed-gpu-runtime/1'})
    with urllib.request.urlopen(request,timeout=30) as response,partial.open('r+b',buffering=0) as output:
     final=urllib.parse.urlparse(response.geturl())
     if final.scheme!='https' or final.hostname not in ('download-r2.pytorch.org','download.pytorch.org') or response.status!=206 or response.headers.get('Content-Range')!=f'bytes {start}-{end}/{ARTIFACT["size"]}':raise ValueError('Range response differs')
     if int(response.headers.get('Content-Length','-1'))!=end-start+1:raise ValueError('Range response size differs')
     output.seek(start);digest=hashlib.sha256();count=0
     while block:=response.read(1024*1024):
      count+=len(block)
      if count>end-start+1:raise ValueError('Range exceeds bound')
      view=memoryview(block)
      while view:
       written=output.write(view)
       if not written:raise OSError('Incomplete range write')
       view=view[written:]
      digest.update(block)
      with lock:live[key]=count
     if count!=end-start+1:raise ValueError('Range truncated')
     output.flush();os.fsync(output.fileno())
    with lock:row['sha256']=digest.hexdigest();live.pop(key,None);save()
    return
   except Exception:
    if attempt==2:raise
    time.sleep(attempt+1)
 with concurrent.futures.ThreadPoolExecutor(max_workers=connections) as pool:
  pending={pool.submit(worker,row) for row in state['ranges'] if not row['sha256']};last=0
  while pending:
   done,pending=concurrent.futures.wait(pending,timeout=1,return_when=concurrent.futures.FIRST_COMPLETED)
   for future in done:future.result()
   if time.monotonic()-last>=5:
    with lock:completed=sum(row['end']-row['start']+1 for row in state['ranges'] if row['sha256'])+sum(live.values())
    print(json.dumps({'event':'parallel-download','completedBytes':completed,'totalBytes':ARTIFACT['size'],'elapsedSeconds':round(time.monotonic()-started,1),'connections':connections,'preallocatedFileIsNotCompletedDownload':True}),flush=True);last=time.monotonic()
def main():
 parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--execute',action='store_true');parser.add_argument('--connections',type=int,default=6);parser.add_argument('--adopt-sequential',action='store_true');args=parser.parse_args()
 if not 1<=args.connections<=8:raise ValueError('Only 1..8 bounded connections are allowed')
 if not args.execute:print(json.dumps({'status':'PLAN','artifact':ARTIFACT,'newPhysicalDiskUpperBound':NEW_DATA_BUDGET,'singleNewArtifactBytes':ARTIFACT['size'],'cache':str(CACHE),'networkUsed':False}));return
 normal(CACHE,True);CACHE.mkdir(parents=True,exist_ok=True);normal(CACHE)
 target=normal(CACHE/ARTIFACT['name'],True);partial=normal(target.with_name(target.name+'.partial'),True)
 if target.exists():
  if not target.is_file() or target.stat().st_size!=ARTIFACT['size'] or sha(target)!=ARTIFACT['sha256']:raise ValueError('Existing exact artifact is not the expected download; preserved')
  print(json.dumps({'status':'PASS-reused','artifact':ARTIFACT,'path':str(target),'networkUsed':False}));return
 offset=partial.stat().st_size if partial.exists() else 0
 if offset>ARTIFACT['size']:raise ValueError('Oversized existing partial is preserved')
 if shutil.disk_usage(CACHE).free<NEW_DATA_BUDGET-offset:raise ValueError('Insufficient free disk for the complete conservative GPU proof budget')
 if args.connections>1:
  parallel(partial,args.connections,args.adopt_sequential)
 elif offset<ARTIFACT['size']:
  headers={'User-Agent':'BelkaAvatarCam-fixed-gpu-runtime/1'}
  if offset:headers['Range']=f'bytes={offset}-'
  request=urllib.request.Request(ARTIFACT['url'],headers=headers);started=time.monotonic();last=started
  with urllib.request.urlopen(request,timeout=30) as response:
   final=urllib.parse.urlparse(response.geturl())
   if final.scheme!='https' or final.hostname not in ('download-r2.pytorch.org','download.pytorch.org'):raise ValueError('Unexpected official artifact redirect')
   if offset and (response.status!=206 or response.headers.get('Content-Range','')!=f'bytes {offset}-{ARTIFACT["size"]-1}/{ARTIFACT["size"]}'):raise ValueError('Server did not honor exact resume range; partial preserved')
   expected=ARTIFACT['size']-offset
   if int(response.headers.get('Content-Length','-1'))!=expected:raise ValueError('Fixed artifact response length differs')
   with partial.open('ab' if offset else 'xb') as output:
    while block:=response.read(4*1024*1024):
     offset+=len(block)
     if offset>ARTIFACT['size']:raise ValueError('Response exceeds fixed artifact')
     output.write(block)
     if time.monotonic()-last>=5:print(json.dumps({'event':'download','completedBytes':offset,'totalBytes':ARTIFACT['size'],'elapsedSeconds':round(time.monotonic()-started,1)}),flush=True);last=time.monotonic()
    output.flush();os.fsync(output.fileno())
 if partial.stat().st_size!=ARTIFACT['size'] or sha(partial)!=ARTIFACT['sha256']:raise ValueError('Official artifact size/SHA mismatch; partial preserved')
 partial.rename(target)
 evidence={'schemaVersion':1,'status':'PASS','verifiedUtc':datetime.datetime.now(datetime.timezone.utc).isoformat(),'artifact':ARTIFACT,'path':str(target),'physicalNewDownloadBytes':ARTIFACT['size'],'singleArtifactOnly':True,'archiveExtracted':False,'runtimeCopied':False,'source':'https://download.pytorch.org/whl/cu118/torch/'}
 receipt=CACHE/'download-receipt.json';receipt.write_text(json.dumps(evidence,indent=2)+'\n',encoding='utf8');print(json.dumps(evidence),flush=True)
if __name__=='__main__':main()
