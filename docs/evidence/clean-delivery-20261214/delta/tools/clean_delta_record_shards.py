"""Publish/verify complete redacted delta records without raw candidate/log bytes.

`verify` needs only a fixed public manifest and its JSON shards. A successful
record-integrity check does not grant access to candidate streams.
"""
from pathlib import Path,PurePosixPath
import argparse,hashlib,importlib.util,json,stat,sys
def need(value,code):
 if not value:raise ValueError(code)
def sha(data):return hashlib.sha256(data).hexdigest()
def encoded(value):return (json.dumps(value,ensure_ascii=False,indent=2)+'\n').encode('utf-8')
TARGETS={(family,target) for family in ['28a','94b'] for target in ['win32-x64','darwin-arm64','darwin-x64']}
VERIFIER_SHA='9446f2e0c574e796b4c3ff22a2902b97adb43d0bdd3837667c359c1a87bc809d'
def read(root,name):
 p=PurePosixPath(name);need(name and not p.is_absolute() and '..' not in p.parts and ':' not in name and '\\' not in name,'UNSAFE_PUBLIC_RELATIVE_PATH')
 path=root.joinpath(*p.parts)
 for part in [path,*path.parents]:
  s=part.lstat();need(not stat.S_ISLNK(s.st_mode) and not getattr(s,'st_file_attributes',0)&0x400,'REPARSE_PUBLIC_PATH')
 need(path.stat().st_size<200000,'PUBLIC_FILE_BYTE_BOUND');return path.read_bytes()
def verify(root,expected):
 raw=read(root,'manifest.json');need(sha(raw)==expected,'FIXED_PUBLIC_MANIFEST_SHA_DIFFERS');m=json.loads(raw)
 need(m['verifierSourceSha256']==VERIFIER_SHA,'FROZEN_FINAL_VERIFIER_SHA_DIFFERS')
 need(m['status']['supervisorBytes']=='SUPERVISOR_BYTES_UNVERIFIED' and m['status']['historyExposure']=='HISTORY_EXPOSURE_OPEN' and m['status']['publication']=='NOT_PUBLISHED','PUBLIC_STATUS_BOUNDARY_MISSING')
 need(len(m['files'])<=512 and sum(r['bytes'] for r in m['files'])<=64*1024*1024,'PUBLIC_PACKET_BOUND')
 known={}
 for row in m['files']:
  need(row['file'] not in known,'PUBLIC_DUPLICATE_FILE_INDEX');body=read(root,row['file']);need(len(body)==row['bytes'] and sha(body)==row['sha256'],'PUBLIC_INDEX_BYTES_SHA_DIFFERS');known[row['file']]=body
 outputs=[]
 for row in m['rows']:
  summary=json.loads(known[row['summary']['file']]);nodes=[0]
  def restore(value,depth=0):
   nodes[0]+=1;need(depth<=64 and nodes[0]<=200000,'PUBLIC_REASSEMBLY_NODE_BOUND')
   if isinstance(value,dict) and set(value)=={'$listShards','length','sha256OfOriginalList'}:
    items=[]
    for ref in value['$listShards']:
     need(ref['file'] in known,'UNINDEXED_LIST_SHARD');body=known[ref['file']];need(sha(body)==ref['sha256'],'SHARD_REF_SHA_DIFFERS');part=json.loads(body)
     need(part['firstIndex']==len(items) and part['count']==ref['count']==len(part['rows']),'SHARD_ORDER_OR_COUNT_DIFFERS');items.extend(part['rows'])
    items=[restore(v,depth+1) for v in items];need(len(items)==value['length'] and sha(encoded(items))==value['sha256OfOriginalList'],'RESTORED_LIST_SHA_DIFFERS');return items
   if isinstance(value,dict):return {key:restore(item,depth+1) for key,item in value.items()}
   if isinstance(value,list):return [restore(item,depth+1) for item in value]
   return value
  report=restore(summary['completeReport']);body=encoded(report);original=summary['rawReport']
  need(original['lineEnding'] in ['LF','CRLF'],'UNSUPPORTED_REPORT_EOL')
  if original['lineEnding']=='CRLF':body=body.replace(b'\n',b'\r\n')
  need(len(body)==original['bytes'] and sha(body)==original['sha256']==row['rawReportSha256'],'EXACT_RAW_REPORT_REASSEMBLY_SHA_DIFFERS')
  need(report['family']==row['family'] and report['target']==row['target'] and report['candidate']==row['candidate'] and report['status']==m['status'] and report['knownReferenceScan']['count']==0 and report['exitCode']==3 and report['tool']['sha256']==VERIFIER_SHA and report['technicalGateStatus']=='PASS_FIXED_SOURCE_DELTA_AND_KNOWN_REFERENCE_GATES','RESTORED_REPORT_IDENTITY_STATUS_OR_KNOWN_GATE_DIFFERS')
  need(row['sourceCommit']==report['sourceGate']['sourceCommit'] and row['sourcePolicySha256']==report['sourceGate']['policy']['sha256'] and row['originalThreeBytePins']==report['sourceGate']['originalSourceBytePins'],'PUBLIC_SUMMARY_SOURCE_BINDING_DIFFERS')
  execution=summary['rawExecutionReceipt'];name='executions/'+execution['file'];need(name in known,'RAW_EXECUTION_RECEIPT_NOT_INDEXED');execution_raw=known[name]
  need(len(execution_raw)==execution['bytes'] and sha(execution_raw)==execution['sha256'],'RAW_EXECUTION_RECEIPT_BYTES_SHA_DIFFERS')
  actual=json.loads(execution_raw);need(actual==summary['actualExecution'],'SUMMARY_EXECUTION_DIFFERS_FROM_RAW_INDEXED_RECEIPT')
  need(actual['family']==report['family'] and actual['target']==report['target'] and actual['actualVerifierExitCode']==3 and actual['tool']['sha256']==VERIFIER_SHA and actual['manifestRawSha256']==report['expectedManifest']['sha256'],'EXECUTION_IDENTITY_TOOL_MANIFEST_OR_EXIT_DIFFERS')
  need(actual['report']=={'file':original['file'],'bytes':len(body),'sha256':sha(body)},'EXECUTION_REPORT_RAW_BYTES_SHA_BINDING_DIFFERS')
  outputs.append({'family':row['family'],'target':row['target'],'rawReportSha256':sha(body),'candidateSha256':report['candidate']['sha256'],'reportReassembly':'PASS'})
 need(len(outputs)==6 and {(r['family'],r['target']) for r in outputs}==TARGETS,'EXACT_SIX_PUBLIC_REPORTS_REQUIRED')
 return {'status':'PASS_EXACT_PUBLIC_RECORD_REASSEMBLY','manifestSha256':expected,'records':outputs,'candidateBytesRead':False,'rawLogContentsRead':False,'supervisorBytes':'SUPERVISOR_BYTES_UNVERIFIED','historyExposure':'HISTORY_EXPOSURE_OPEN','publication':'NOT_PUBLISHED'}

def shard(a):
 source=Path(a.input_dir);root=Path(a.output_dir);need(not root.exists(),'NO_PACKET_OVERWRITE');root.mkdir(parents=True)
 verifier=Path(a.verifier_source);need(a.verifier_sha256==VERIFIER_SHA and sha(verifier.read_bytes())==VERIFIER_SHA,'FROZEN_VERIFIER_SOURCE_SHA_DIFFERS')
 spec=importlib.util.spec_from_file_location('delta_packet_guard',verifier);module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
 groups,catalog=module.configured_groups(Path(a.private_input).read_bytes(),Path(a.needle_catalog).read_bytes())
 needles=[value.encode(encoding).lower() for group in groups for value in module.string_variants(group) for encoding in ['utf-8','utf-16-le','utf-16-be']]
 files=[]
 def write(name,value,raw=None):
  body=encoded(value) if raw is None else raw
  need(len(body)<200000,'PUBLIC_SINGLE_FILE_BOUND');need(all(n not in body.lower() for n in needles),'PRIVATE_REFERENCE_IN_PUBLIC_PACKET')
  path=root/name;need(not path.exists(),'NO_PUBLIC_FILE_OVERWRITE');path.parent.mkdir(parents=True,exist_ok=True);path.write_bytes(body)
  row={'file':name,'bytes':len(body),'sha256':sha(body)};files.append(row);return row
 rows=[];status=None
 for family,target in sorted(TARGETS):
  stem='delta-'+family+'-'+target+'-'+a.attempt;raw=(source/(stem+'.json')).read_bytes();report=json.loads(raw)
  receipt_raw=(source/(stem+'.execution.json')).read_bytes();receipt=json.loads(receipt_raw)
  need(report['tool']['sha256']==a.verifier_sha256 and report['technicalGateStatus']=='PASS_FIXED_SOURCE_DELTA_AND_KNOWN_REFERENCE_GATES' and report['knownReferenceScan']['count']==0 and report['exitCode']==receipt['actualVerifierExitCode']==3,'FINAL_ACTUAL_REPORT_GATE_OR_TOOL_DIFFERS')
  need(receipt['report']=={'file':stem+'.json','bytes':len(raw),'sha256':sha(raw)},'ACTUAL_EXECUTION_REPORT_BINDING_DIFFERS')
  if status is None:status=report['status']
  need(report['status']==status,'SIX_REPORT_STATUS_DIFFERS')
  key=family+'-'+target;counter=[0]
  def split(value,pointer):
   if isinstance(value,dict):return {name:split(item,pointer+'/'+name.replace('~','~0').replace('/','~1')) for name,item in value.items()}
   if not isinstance(value,list):return value
   transformed=[split(item,pointer+'/'+str(i)) for i,item in enumerate(value)]
   if len(encoded(transformed))<80000:return transformed
   refs=[];chunk=[];first=0
   def flush():
    nonlocal chunk,first
    name=key+'/part-%04d.json'%counter[0];counter[0]+=1
    row=write(name,{'schemaVersion':1,'jsonPointer':pointer,'firstIndex':first,'count':len(chunk),'rows':chunk})
    refs.append({'file':name,'count':len(chunk),'sha256':row['sha256']});first+=len(chunk);chunk=[]
   for item in transformed:
    if chunk and len(encoded(chunk+[item]))>80000:flush()
    chunk.append(item)
   if chunk:flush()
   return {'$listShards':refs,'length':len(value),'sha256OfOriginalList':sha(encoded(value))}
  complete=split(report,'')
  lf=encoded(report);ending='LF' if lf==raw else 'CRLF' if lf.replace(b'\n',b'\r\n')==raw else None;need(ending,'ORIGINAL_REPORT_SERIALIZATION_UNKNOWN')
  summary=write(key+'/summary.json',{'schemaVersion':1,'rawReport':{'file':stem+'.json','bytes':len(raw),'sha256':sha(raw),'lineEnding':ending},'rawExecutionReceipt':{'file':stem+'.execution.json','bytes':len(receipt_raw),'sha256':sha(receipt_raw)},'actualExecution':receipt,'completeReport':complete})
  rows.append({'family':family,'target':target,'candidate':report['candidate'],'sourceCommit':report['sourceGate']['sourceCommit'],'sourcePolicySha256':report['sourceGate']['policy']['sha256'],'originalThreeBytePins':report['sourceGate']['originalSourceBytePins'],'knownReferenceCount':0,'actualVerifierExitCode':3,'outerUnchangedMembers':report['outerDelta']['unchangedMemberCount'],'outerChangedMembers':len(report['outerDelta']['changedMembers']),'unchangedOpaqueObjects':report['riskBoundary']['unchangedOpaqueObjectCount'],'summary':summary,'rawReportSha256':sha(raw),'rawReportBytes':len(raw)})
  write('executions/'+stem+'.execution.json',None,receipt_raw)
 for name in ['new-delta-reader-fixtures-20261214-final.json','clean-delta-reader-source-peer-review-20261214-v1.json']:
  path=verifier.parent/name;need(path.is_file(),'FINAL_FIXTURE_OR_PEER_RECEIPT_MISSING');write('reviews/'+name,None,path.read_bytes())
 supplement=verifier.parent/'new-windows-setup-stub-supplement-20261214.json'
 need(supplement.is_file() and sha(supplement.read_bytes())=='d91a2f77d1d584fa411871adf8fec6cfe0f1662691e193ec9e23f7708485c5ae','NEW_STUB_SAFE_SUPPLEMENT_SHA_DIFFERS')
 write('supplements/'+supplement.name,None,supplement.read_bytes())
 write('known-reference-catalog.json',None,Path(a.needle_catalog).read_bytes())
 write('tools/clean_delta_record_shards.py',None,Path(__file__).read_bytes())
 manifest={'schemaVersion':1,'kind':'COMPLETE_REDACTED_CLEAN_DELTA_RECORDS','status':status,'verifierSourceSha256':a.verifier_sha256,'rows':rows,'files':files,'candidateBytesIncluded':False,'privateLocatorsIncluded':False,'rawLogContentsIncluded':False,'meaning':'Exact reconstruction of complete locally collected delta reports only. No supervisor raw candidate access, universal privacy clearance or publication permission.'}
 data=encoded(manifest);need(len(data)<200000 and all(n not in data.lower() for n in needles),'PUBLIC_MANIFEST_BOUND_OR_PRIVATE_REFERENCE');(root/'manifest.json').write_bytes(data)
 check=verify(root,sha(data))
 return {'status':'PUBLIC_PACKET_CREATED_AND_EXACTLY_REASSEMBLED','manifest':{'file':'manifest.json','bytes':len(data),'sha256':sha(data)},'indexedFiles':len(files),'candidateRows':6,'reassembly':check}

def main():
 parser=argparse.ArgumentParser(description=__doc__);sub=parser.add_subparsers(dest='mode',required=True)
 verify_parser=sub.add_parser('verify');verify_parser.add_argument('--root',required=True);verify_parser.add_argument('--manifest-sha256',required=True)
 shard_parser=sub.add_parser('shard')
 for key in ['input-dir','output-dir','attempt','verifier-source','verifier-sha256','private-input','needle-catalog']:shard_parser.add_argument('--'+key,required=True)
 args=parser.parse_args()
 try:
  result=verify(Path(args.root).absolute(),args.manifest_sha256) if args.mode=='verify' else shard(args)
  print(json.dumps(result));return 0
 except Exception as error:
  print(json.dumps({'status':'FAILED_OR_INCOMPLETE','errorType':type(error).__name__,'details':'PATHS_AND_VALUES_WITHHELD','candidateBytesRead':False}));return 2
if __name__=='__main__':sys.exit(main())
