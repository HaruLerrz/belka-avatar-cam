"""Reassemble redacted B1 records in memory and verify their recorded byte SHA.

No candidate packages or private needles are needed or read. Integrity of these
records does not grant access to, or verify, the actual candidate byte streams.
Use an approved Git reference/manifest SHA for provenance of this manifest.
"""
from pathlib import Path,PurePosixPath
import argparse,hashlib,json,stat,sys

def digest(data):return hashlib.sha256(data).hexdigest()
def encoded(value):return (json.dumps(value,ensure_ascii=False,indent=2)+'\n').encode('utf-8')
def need(value,code):
 if not value:raise ValueError(code)
def read(root,name):
 p=PurePosixPath(name);need(not p.is_absolute() and '..' not in p.parts and ':' not in name and '\\' not in name,'UNSAFE_RELATIVE_RECORD_PATH')
 target=root.joinpath(*p.parts)
 for q in [target,*target.parents]:
  s=q.lstat();need(not stat.S_ISLNK(s.st_mode) and not getattr(s,'st_file_attributes',0)&0x400,'REPARSE_RECORD_PATH_REFUSED')
 need(target.stat().st_size<200000,'PUBLIC_RECORD_SIZE_BOUND');return target.read_bytes()

def main():
 ap=argparse.ArgumentParser(description=__doc__);ap.add_argument('--root',required=True);ap.add_argument('--expected-manifest-sha256');a=ap.parse_args()
 try:
  root=Path(a.root).absolute();raw=read(root,'manifest.json');manifest_sha=digest(raw)
  if a.expected_manifest_sha256:need(manifest_sha==a.expected_manifest_sha256,'MANIFEST_SHA_MISMATCH')
  manifest=json.loads(raw);need(manifest['formalSupervisorBytesAccess']=='INDEPENDENT_BYTES_ACCESS_BLOCKED','MISSING_BYTES_ACCESS_BOUNDARY')
  need(len(manifest['files'])<=512 and sum(r['bytes'] for r in manifest['files'])<=64*1024*1024,'TOTAL_PUBLIC_RECORD_BOUND')
  known={}
  for f in manifest['files']:
   data=read(root,f['file']);need(len(data)==f['bytes'] and digest(data)==f['sha256'],'PUBLIC_FILE_SHA_OR_SIZE_MISMATCH');known[f['file']]=data
  outputs=[]
  for row in manifest['rows']:
   summary=json.loads(known[row['summary']['file']]);source=summary['completeReport'];counter=[0]
   def restore(value,depth=0):
    need(depth<=64,'RECORD_NESTING_BOUND');counter[0]+=1;need(counter[0]<=200000,'RECORD_NODE_BOUND')
    if isinstance(value,dict) and set(value)=={'$listShards','length','sha256OfOriginalList'}:
     collected=[]
     for ref in value['$listShards']:
      need(ref['file'] in known,'UNINDEXED_SHARD');data=known[ref['file']];need(digest(data)==ref['sha256'],'SHARD_REFERENCE_SHA_MISMATCH');part=json.loads(data);need(part['firstIndex']==len(collected) and part['count']==ref['count']==len(part['rows']),'SHARD_ORDER_MISMATCH');collected.extend(part['rows'])
     collected=[restore(v,depth+1) for v in collected];need(len(collected)==value['length'] and digest(encoded(collected))==value['sha256OfOriginalList'],'RESTORED_LIST_SHA_MISMATCH');return collected
    if isinstance(value,dict):return {k:restore(v,depth+1) for k,v in value.items()}
    if isinstance(value,list):return [restore(v,depth+1) for v in value]
    return value
   restored=restore(source);data=encoded(restored);original=summary['rawReport'];need(original['lineEnding'] in ['LF','CRLF'],'UNKNOWN_REPORT_EOL')
   if original['lineEnding']=='CRLF':data=data.replace(b'\n',b'\r\n')
   need(len(data)==original['bytes'] and digest(data)==original['sha256']==row['rawReportSha256'],'REASSEMBLED_REPORT_SHA_MISMATCH')
   need(restored['family']==row['family'] and restored['target']==row['target'] and restored['candidate']==row['candidate'],'REPORT_IDENTITY_MISMATCH')
   need(restored['knownWithheldLocator']['count']==0 and restored['technicalGateStatus']==row['technicalGateStatus'],'REPORT_GATE_RECORD_MISMATCH')
   outputs.append({'family':row['family'],'target':row['target'],'rawReportSha256':digest(data),'exitCode':restored['exitCode'],'candidateSha256':restored['candidate']['sha256'],'reportReassembly':'PASS'})
  need(len(outputs)==6 and {(r['family'],r['target']) for r in outputs}=={(f,t) for f in ['28a','94b'] for t in ['win32-x64','darwin-arm64','darwin-x64']},'EXACT_SIX_RECORDS_REQUIRED')
  print(json.dumps({'status':'PASS_PUBLIC_RECORD_INTEGRITY_AND_EXACT_REASSEMBLY','manifestSha256':manifest_sha,'records':outputs,'candidateBytesRead':False,'formalSupervisorBytesAccess':'INDEPENDENT_BYTES_ACCESS_BLOCKED'}));return 0
 except Exception as error:
  print(json.dumps({'status':'FAILED_OR_INCOMPLETE','errorType':type(error).__name__,'detail':'VALUE_AND_PATH_DETAILS_WITHHELD','candidateBytesRead':False}));return 2

if __name__=='__main__':sys.exit(main())
