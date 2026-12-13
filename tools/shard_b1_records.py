"""Publishable JSON list shards, with exact logical reassembly verification."""
from pathlib import Path
import argparse,hashlib,json,re

def sha(data):return hashlib.sha256(data).hexdigest()
def dump(value):return (json.dumps(value,ensure_ascii=False,indent=2)+'\n').encode('utf-8')
def pointer(path,key):return path+'/'+str(key).replace('~','~0').replace('/','~1')

ap=argparse.ArgumentParser();ap.add_argument('--input-dir',required=True);ap.add_argument('--attempt',required=True);ap.add_argument('--output-dir',required=True);ap.add_argument('--needles-file',required=True);a=ap.parse_args()
source=Path(a.input_dir);output=Path(a.output_dir);assert not output.exists();output.mkdir(parents=True)
private=json.loads(Path(a.needles_file).read_text(encoding='utf-8'));needles=[r['literal'] for r in private['needles']]
def safe(data):
 text=data.decode('utf-8')
 assert not any(re.search(re.escape(n),text,re.I) for n in needles)
 assert not re.search(r'[A-Za-z]:[\\/]+Users[\\/]+|/(?:Users|home)/[A-Za-z0-9_.-]+',text,re.I)
def write(name,value):
 data=dump(value);safe(data);p=output/name;p.parent.mkdir(parents=True,exist_ok=True);p.open('xb').write(data)
 return {'file':name,'bytes':len(data),'sha256':sha(data)}

manifest={'schemaVersion':1,'kind':'B1_COMPLETE_REDACTED_RECORDS_AND_REASSEMBLY_MANIFEST','formalSupervisorBytesAccess':'INDEPENDENT_BYTES_ACCESS_BLOCKED','candidateBytesUploaded':False,'rows':[],'files':[],'rangeAndPrivacyPolicy':'Collector source and README define distinct physical/logical ranges. Redacted evidence and reviewer-access status do not authorize publication.'}
for family in ['28a','94b']:
 for target in ['win32-x64','darwin-arm64','darwin-x64']:
  stem='b1-'+family+'-'+target+'-'+a.attempt
  raw=(source/(stem+'.json')).read_bytes();record=json.loads(raw.decode('utf-8-sig'));execution_raw=(source/(stem+'.execution.json')).read_bytes();execution=json.loads(execution_raw)
  assert record['tool']['version']=='1.0.3' and record['technicalGateStatus']=='PASS_ACTUAL_CONTAINER_SOURCE_IDENTITY_AND_KNOWN_LOCATOR_GATES'
  assert record['knownWithheldLocator']['count']==0 and record['formalSupervisorBytesAccess']=='INDEPENDENT_BYTES_ACCESS_BLOCKED'
  assert execution['exitCode']==record['exitCode'] and execution['report']['sha256']==sha(raw)
  lf=dump(record);style='LF' if raw==lf else 'CRLF' if raw==lf.replace(b'\n',b'\r\n') else None;assert style
  folder=family+'-'+target;counter=[0];created=[]
  def transform(value,path=''):
   if isinstance(value,dict):return {k:transform(v,pointer(path,k)) for k,v in value.items()}
   if not isinstance(value,list):return value
   items=[transform(v,pointer(path,i)) for i,v in enumerate(value)]
   if len(dump(items))<=90000:return items
   refs=[];group=[];first=0
   def flush():
    nonlocal first,group
    if not group:return
    counter[0]+=1;name=folder+'/part-'+str(counter[0]).zfill(3)+'.json'
    ref=write(name,{'schemaVersion':1,'kind':'B1_ORDERED_LIST_SHARD','jsonPointer':path,'firstIndex':first,'count':len(group),'rows':group});ref.update({'firstIndex':first,'count':len(group)});refs.append(ref);created.append(ref);first+=len(group);group=[]
   for item in items:
    if group and len(dump(group+[item]))>90000:flush()
    group.append(item)
   flush()
   return {'$listShards':refs,'length':len(items),'sha256OfOriginalList':sha(dump(value))}
  transformed=transform(record)
  def restore(value):
   if isinstance(value,dict) and set(value)=={'$listShards','length','sha256OfOriginalList'}:
    rows=[]
    for ref in value['$listShards']:
     data=(output/ref['file']).read_bytes();assert sha(data)==ref['sha256'];chunk=json.loads(data);assert chunk['firstIndex']==len(rows);rows.extend(chunk['rows'])
    rows=[restore(v) for v in rows];assert len(rows)==value['length'] and sha(dump(rows))==value['sha256OfOriginalList'];return rows
   if isinstance(value,dict):return {k:restore(v) for k,v in value.items()}
   if isinstance(value,list):return [restore(v) for v in value]
   return value
  restored=dump(restore(transformed));restored=restored if style=='LF' else restored.replace(b'\n',b'\r\n');assert restored==raw
  summary={'schemaVersion':1,'kind':'B1_COMPLETE_REDACTED_REPORT_WITH_ORDERED_LIST_SHARDS','rawReport':{'file':stem+'.json','bytes':len(raw),'sha256':sha(raw),'jsonIndent':2,'ensureAscii':False,'lineEnding':style,'reassembledBytesAndShaVerified':True},'actualExecution':execution,'rawExecutionReceipt':{'file':stem+'.execution.json','bytes':len(execution_raw),'sha256':sha(execution_raw)},'completeReport':transformed}
  ref=write(folder+'/summary.json',summary);created.append(ref);manifest['files'].extend(created)
  manifest['rows'].append({'family':family,'target':target,'candidate':record['candidate'],'tool':record['tool'],'exitCode':record['exitCode'],'technicalGateStatus':record['technicalGateStatus'],'patternFindings':record['sensitivePatternEvidence']['count'],'patternReviewRequired':record['sensitivePatternEvidence']['reviewRequired'],'tiers':record['sensitivePatternEvidence']['tiers'],'knownLocatorCount':record['knownWithheldLocator']['count'],'formalSupervisorBytesAccess':record['formalSupervisorBytesAccess'],'sourceContentBindings':record['sourcesContentCount'],'outerMembers':record['outerMemberCount'],'summary':ref,'rawReportSha256':sha(raw),'rawReportBytes':len(raw),'publishedShardCount':len(created)})
assert len({r['tool']['sha256'] for r in manifest['rows']})==1
assert all(f['bytes']<200000 for f in manifest['files'])
index=write('manifest.json',manifest)
print(json.dumps({'status':'COMPLETE_LOGICAL_REASSEMBLY_AND_RAW_REPORT_SHA_VERIFIED','manifest':index,'rows':len(manifest['rows']),'files':len(manifest['files']),'maxPublicFileBytes':max(f['bytes'] for f in manifest['files'])}))
