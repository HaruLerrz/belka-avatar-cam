"""Offline clean-root source snapshot and build-provenance gates.

The public contract contains no previous project Git locators. This module reads
only the committed root HEAD and its manifest, never historical baselines.
"""
from __future__ import annotations
import hashlib,io,json,os,re,stat,subprocess,threading,zipfile
from pathlib import Path,PurePosixPath

POLICY_PATH='SOURCE-POLICY.json'
MARKER_KEY='belkaHistoricalRebuild'
MARKER_KEYS={'schemaVersion','kind','family','label','rebuildDate','sourcePolicySha256'}
POLICY_KEYS={'schemaVersion','kind','rootPackageWithoutRebuildMarkerSha256','files'}
MAX_FILES=2048
MAX_SOURCE=64*1024*1024

def _need(value,message):
 if not value:raise ValueError(message)
def _sha(data):return hashlib.sha256(data).hexdigest()
def _json(value):return (json.dumps(value,ensure_ascii=False,indent=2,allow_nan=False)+'\n').encode('utf-8')
def _pairs(rows):
 out={}
 for key,value in rows:
  _need(key not in out,'Duplicate JSON keys are refused')
  out[key]=value
 return out
def _decode(data):
 return json.loads(data.decode('utf-8'),object_pairs_hook=_pairs,parse_constant=lambda _:(_ for _ in ()).throw(ValueError('Nonfinite JSON is refused')))
def _safe_path(name):
 p=PurePosixPath(name)
 _need(isinstance(name,str) and name and not p.is_absolute() and '..' not in p.parts and '.' not in p.parts and '\\' not in name and ':' not in name and '\x00' not in name and name==p.as_posix(),'Unsafe clean-source path')
 return name
def _git(root,args,limit=MAX_SOURCE):
 env=os.environ.copy();env.update({'GIT_NO_LAZY_FETCH':'1','GIT_TERMINAL_PROMPT':'0','GIT_OPTIONAL_LOCKS':'0','GIT_PAGER':'cat'})
 command=['git','--no-pager','-c','protocol.allow=never','-c','core.fsmonitor=false','-c','core.autocrlf=false',*args]
 process=subprocess.Popen(command,cwd=root,env=env,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
 try:
  data=process.stdout.read(limit+1)
  if len(data)>limit:
   process.kill();process.wait();raise ValueError('Clean-source Git response exceeds its bound')
  _need(process.wait(timeout=30)==0,'Clean-source Git operation failed; raw diagnostics are withheld')
  return data
 finally:
  if process.poll() is None:process.kill();process.wait()
  process.stdout.close()
def _state(root):
 _need(not _git(root,['status','--porcelain=v1','--untracked-files=all'],1024*1024).strip(),'Clean-source root requires a clean committed worktree')
 row=_git(root,['rev-list','--parents','-n','1','HEAD'],4096).decode('ascii').strip().split()
 _need(len(row)==1 and re.fullmatch('[0-9a-f]{40}',row[0]),'Clean-source HEAD must be a zero-parent root commit')
 return row[0]
def _blob(root,head,path,limit=MAX_SOURCE):return _git(root,['cat-file','blob',head+':'+path],limit)
def _git_batch(root,args,request,limit):
 _need(len(request)<=MAX_FILES*41 and 0<limit<=MAX_SOURCE+MAX_FILES*96,'Invalid bounded Git batch request')
 env=os.environ.copy();env.update({'GIT_NO_LAZY_FETCH':'1','GIT_TERMINAL_PROMPT':'0','GIT_OPTIONAL_LOCKS':'0','GIT_PAGER':'cat'})
 command=['git','--no-pager','-c','protocol.allow=never','-c','core.fsmonitor=false','-c','core.autocrlf=false',*args]
 process=subprocess.Popen(command,cwd=root,env=env,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
 data=bytearray();faults=[]
 def feed():
  try:process.stdin.write(request);process.stdin.close()
  except (OSError,ValueError):faults.append('INPUT_FAILED')
 def drain():
  try:
   while True:
    chunk=process.stdout.read(min(65536,limit-len(data)+1))
    if not chunk:break
    data.extend(chunk)
    if len(data)>limit:
     faults.append('OUTPUT_BOUND');process.kill();break
  except (OSError,ValueError):faults.append('OUTPUT_FAILED')
 writer=threading.Thread(target=feed,daemon=True);reader=threading.Thread(target=drain,daemon=True)
 reader.start();writer.start()
 try:
  code=process.wait(timeout=30);writer.join(5);reader.join(5)
  _need(code==0 and not writer.is_alive() and not reader.is_alive() and not faults,'Bounded offline Git batch failed; raw diagnostics are withheld')
  return bytes(data)
 except subprocess.TimeoutExpired:
  raise ValueError('Bounded offline Git batch timed out') from None
 finally:
  if process.poll() is None:process.kill();process.wait()
  writer.join(5);reader.join(5)
  process.stdin.close();process.stdout.close()
def _tree_blobs(root,entries):
 oids=list(dict.fromkeys(row['oid'] for row in entries.values()))
 _need(0<len(oids)<=MAX_FILES and all(re.fullmatch('[0-9a-f]{40}',oid) for oid in oids),'Invalid fixed-tree blob identity')
 request=('\n'.join(oids)+'\n').encode('ascii')
 preflight=_git_batch(root,['cat-file','--batch-check=%(objectname) %(objecttype) %(objectsize)'],request,len(oids)*96)
 lines=preflight.splitlines();_need(len(lines)==len(oids),'Git blob preflight count differs')
 sizes={}
 for oid,line in zip(oids,lines):
  fields=line.split();_need(len(fields)==3 and fields[0].decode('ascii')==oid and fields[1]==b'blob' and re.fullmatch(b'[0-9]{1,9}',fields[2]),'Git blob preflight identity/type/size differs')
  size=int(fields[2]);_need(size<=MAX_SOURCE,'Git blob declared-byte bound exceeded');sizes[oid]=size
 _need(sum(sizes[row['oid']] for row in entries.values())<=MAX_SOURCE,'Complete committed-source declared-byte budget exceeded')
 expected=sum(sizes.values())+sum(len((oid+' blob '+str(sizes[oid])+'\n').encode('ascii'))+1 for oid in oids)
 raw=_git_batch(root,['cat-file','--batch'],request,expected)
 _need(len(raw)==expected,'Git blob batch byte length differs')
 bodies={};position=0
 for oid in oids:
  header=(oid+' blob '+str(sizes[oid])+'\n').encode('ascii')
  _need(raw[position:position+len(header)]==header,'Git blob batch header differs');position+=len(header)
  end=position+sizes[oid];bodies[oid]=raw[position:end]
  _need(raw[end:end+1]==b'\n','Git blob batch separator differs');position=end+1
 _need(position==len(raw),'Unexpected trailing Git blob batch bytes')
 return bodies
def _checked(root):
 root=Path(root);head=_state(root)
 tree_raw=_git(root,['ls-tree','-r','-z',head],1024*1024)
 entries={}
 for row in tree_raw.split(b'\x00'):
  if not row:continue
  info,path=row.split(b'\t',1);mode,kind,oid=info.decode('ascii').split();name=_safe_path(path.decode('utf-8'))
  _need(kind=='blob' and mode in {'100644','100755'} and name not in entries,'Only unique regular clean-source files are allowed')
  entries[name]={'mode':mode,'oid':oid}
 _need(2<len(entries)<=MAX_FILES and {'package.json',POLICY_PATH,'LICENSE'}<=set(entries),'Clean-source inventory is missing required files')
 blobs=_tree_blobs(root,entries)
 package_raw=blobs[entries['package.json']['oid']];_need(len(package_raw)<=1024*1024,'Root package metadata bound exceeded');package=_decode(package_raw)
 _need(isinstance(package,dict),'Root package metadata must be an object')
 mark=package.pop(MARKER_KEY,None)
 _need(isinstance(mark,dict) and set(mark)==MARKER_KEYS,'Exact schema2 clean-source marker required')
 family=mark['family']
 _need(mark['schemaVersion']==2 and mark['kind']=='SANITIZED_CLEANUP' and family in {'b6','75eb'},'Clean-source marker kind/family differs')
 _need(isinstance(mark['label'],str) and re.fullmatch(r'cleanup-'+family+r'-[0-9]{8}-r[1-9][0-9]*',mark['label']) and isinstance(mark['rebuildDate'],str) and re.fullmatch('[0-9]{4}-[0-9]{2}-[0-9]{2}',mark['rebuildDate']),'Invalid clean-source label/date')
 _need(isinstance(mark['sourcePolicySha256'],str) and re.fullmatch('[0-9a-f]{64}',mark['sourcePolicySha256']),'Missing source policy SHA256')
 policy_raw=blobs[entries[POLICY_PATH]['oid']];_need(len(policy_raw)<=1024*1024,'Source policy metadata bound exceeded');policy=_decode(policy_raw)
 _need(_sha(policy_raw)==mark['sourcePolicySha256'] and isinstance(policy,dict) and set(policy)==POLICY_KEYS,'Source policy bytes/schema differ')
 _need(policy['schemaVersion']==1 and policy['kind']=='CLEAN_SOURCE_FILE_POLICY' and policy['rootPackageWithoutRebuildMarkerSha256']==_sha(_json(package)),'Root package canonical metadata differs from source policy')
 files=policy['files'];_need(isinstance(files,list) and 0<len(files)<=MAX_FILES-2,'Invalid clean-source policy file list')
 names=[];total=0;verified={}
 for row in files:
  _need(isinstance(row,dict) and set(row)=={'path','mode','bytes','sha256'},'Exact source policy file fields required')
  name=_safe_path(row['path']);names.append(name)
  _need(name not in {'package.json',POLICY_PATH} and name in entries and row['mode']==entries[name]['mode'],'Source policy path/mode differs')
  _need(type(row['bytes']) is int and 0<=row['bytes']<=MAX_SOURCE and isinstance(row['sha256'],str) and re.fullmatch('[0-9a-f]{64}',row['sha256']),'Invalid source policy file size/SHA')
  total+=row['bytes'];_need(total<=MAX_SOURCE,'Source policy expanded-byte budget exceeded')
  body=blobs[entries[name]['oid']]
  _need(len(body)==row['bytes'] and _sha(body)==row['sha256'],'Committed source file bytes differ from policy')
  verified[name]=body
 _need(names==sorted(set(names)) and set(names)==set(entries)-{'package.json',POLICY_PATH},'Source policy must list every other tracked file exactly once in sorted order')
 verified['package.json']=package_raw;verified[POLICY_PATH]=policy_raw
 _need(sum(len(v) for v in verified.values())<=MAX_SOURCE,'Complete source byte budget exceeded')
 _need(_state(root)==head,'Clean-source root changed while validating')
 context={**mark,'rebuiltSourceCommit':head,'rootCommitParentCount':0,'cleanStatus':'CLEAN_COMMITTED_ROOT','sourcePolicy':{'path':POLICY_PATH,'bytes':len(policy_raw),'sha256':_sha(policy_raw),'fileCount':len(files),'verification':'ALL_COMMITTED_REGULAR_FILE_BYTES_MODES_AND_PACKAGE_METADATA_BOUND'},'sourceArchiveModePolicy':'Committed Git modes are exact. Windows Git ZIP mode0 is accepted only for a committed nonexecutable 100644 regular file; executable 100755 entries must retain their exact mode.','functionalSourcePolicy':'Curated build source; prior project lineage is kept only in private review records. Public provenance contains the new zero-parent root and content SHA256 identities.','publicationStatus':'NOT_PUBLISHED'}
 return context,entries,verified,package

def rebuild_context(root):
 return _checked(root)[0]

def git_source_zip(root):
 context,entries,verified,package=_checked(root)
 body=_git(root,['archive','--format=zip',context['rebuiltSourceCommit']],MAX_SOURCE)
 with zipfile.ZipFile(io.BytesIO(body)) as archive:
  rows=archive.infolist();_need(0<len(rows)<=MAX_FILES*2,'Clean-source ZIP entry bound exceeded')
  names=set()
  for item in rows:
   name=_safe_path(item.filename.rstrip('/'))
   _need(name not in names and not item.flag_bits&1 and not stat.S_ISLNK(item.external_attr>>16),'Unsafe/duplicate/linked/encrypted source archive member')
   names.add(name)
   if item.is_dir():
    _need(any(path.startswith(name+'/') for path in verified),'Unexpected source archive directory')
   else:
    _need(name in verified and item.file_size==len(verified[name]) and archive.read(item)==verified[name],'Source archive file bytes differ from committed policy')
    mode=item.external_attr>>16
    _need(mode==int(entries[name]['mode'],8) or os.name=='nt' and entries[name]['mode']=='100644' and mode==0,'Source archive mode differs from committed source')
  _need({i.filename for i in rows if not i.is_dir()}==set(verified),'Source archive omitted/added a committed source file')
  _need(archive.comment.decode('ascii')==context['rebuiltSourceCommit'],'Source archive commit comment differs')
 _need(_state(root)==context['rebuiltSourceCommit'],'Clean-source root changed during archive generation')
 return body,context

def rebuild_provenance_bytes(root,build,source_zip=None):
 _need(isinstance(build,dict) and set(build)=={'schemaVersion','version','buildHash','sourceFingerprint','sourceRevision','productionFiles'},'Exact generated application build-identity fields required; extra metadata is refused')
 _need(type(build['schemaVersion']) is int and build['schemaVersion']==1 and type(build['productionFiles']) is int and 0<build['productionFiles']<=MAX_FILES,'Invalid generated application identity schema/file count')
 _need(isinstance(build['version'],str) and re.fullmatch('[0-9A-Za-z][0-9A-Za-z.+-]{0,79}',build['version']),'Invalid application version identity')
 canonical,context=git_source_zip(root)
 _need(isinstance(build,dict) and build.get('sourceRevision')==context['rebuiltSourceCommit'],'Application identity must bind the new clean-root commit')
 fingerprint=build.get('sourceFingerprint','')
 _need(isinstance(fingerprint,str) and re.fullmatch('[0-9a-f]{64}',fingerprint) and build.get('buildHash')==fingerprint[:12],'Application fingerprint/buildHash differ')
 package=_decode(_blob(root,context['rebuiltSourceCommit'],'package.json',1024*1024))
 _need(build.get('version')==package.get('version'),'Application version differs from committed package')
 if source_zip is not None:_need(isinstance(source_zip,bytes) and source_zip==canonical,'Source snapshot must be the exact canonical clean-root Git archive')
 return _json({**context,'buildIdentity':build,'sourceSnapshotSha256':_sha(canonical),'sourceSnapshotKind':'git archive of exact clean zero-parent root commit','identityNotice':'SANITIZED_CLEANUP; new source and delivery identities with content-bound source snapshot. Compiled/runtime byte preservation is determined by the separate candidate receipt. Previous lineage is not embedded in this public provenance.','scopeLimits':['Local review candidate; no publication permission is granted by this metadata.','Mac remains unsigned OBS candidate; real hardware, Gatekeeper and Webex acceptance are separate.','Source integrity does not prove universal privacy, runtime safety or legal compliance.']})
