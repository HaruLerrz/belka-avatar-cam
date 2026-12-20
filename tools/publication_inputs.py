"""Offline, fixed publication inputs shared by the canonical platform packagers.
No downloads, package execution or extraction to disk. Original source archives stay intact.
"""
from pathlib import Path,PurePosixPath
import copy,gzip,hashlib,io,json,stat,tarfile

OMISSIONS={
 'pyvirtualcam-dbac4732.tar.gz':['examples/nyancat.gif','examples/screencasts/latency.gif','examples/screencasts/simple.gif','examples/screencasts/video.gif'],
 'libyuv-19bbedfd.tar.gz':['unit_test/testdata/test0.jpg','unit_test/testdata/test1.jpg','unit_test/testdata/test2.jpg','unit_test/testdata/test3.jpg','unit_test/testdata/test4.jpg'],
}
TAR_SHAS={
 'pyvirtualcam-dbac4732.tar.gz':'c4a706bc192a5914b0aa02761daa755ba5d72c2724b77b207c6b17a4c6609782',
 'libyuv-19bbedfd.tar.gz':'f47c7c8757ba56fcf5b20572c034f54be33e3a49c1666265e81fbba74cb704f0',
}
UNDICI_NOTICE_SHA256='a6db8096b2707bc0102d256917d4d33f298ba36d8c3f25de067a2b5bb379db27'

def _sha(data):return hashlib.sha256(data).hexdigest()
def json_bytes(value):return (json.dumps(value,indent=2,ensure_ascii=False,allow_nan=False)+'\n').encode('utf-8')
def _need(ok,message):
 if not ok:raise ValueError(message)
def _safe_member(name):
 _need(isinstance(name,str) and name and len(name)<=1024 and '\\' not in name and ':' not in name and not any(ord(c)<32 or ord(c)==127 for c in name),'Unsafe source archive member')
 path=PurePosixPath(name)
 _need(not path.is_absolute() and '..' not in path.parts and '.' not in name.split('/') and path.as_posix()==name,'Unsafe source archive member')
 return name

def _regular(file,limit,allow_empty=False):
 file=Path(file).absolute()
 for parent in [*reversed(file.parents),file]:
  info=parent.lstat();_need(not stat.S_ISLNK(info.st_mode) and not getattr(info,'st_file_attributes',0)&0x400,'Linked publication input refused')
 _need(file.is_file() and (0<=file.stat().st_size if allow_empty else 0<file.stat().st_size) and file.stat().st_size<=limit,'Missing/bounded publication notice required')
 return file

def publication_notice_inputs(root):
 """Keep the current project's LICENSE and the exact previously published Undici notice.
 The retained notice does not infer which runtime/package version consumes Undici.
 """
 root=Path(root);own=_regular(root/'LICENSE',16384);own_bytes=own.read_bytes()
 _need(own_bytes.startswith(b'MIT License\n') and b'Permission is hereby granted, free of charge' in own_bytes,'Project MIT license required')
 undici=_regular(root/'tools/licenses/Undici-MIT.txt',4096);raw=undici.read_bytes()
 _need(len(raw)==1090 and _sha(raw)==UNDICI_NOTICE_SHA256,'Retained Undici MIT notice changed')
 return [('licenses/Belka-Avatar-Cam-MIT.txt',own,_sha(own_bytes)),('licenses/npm/undici/LICENSE',undici,UNDICI_NOTICE_SHA256)]

def tar_without_demo(raw,name):
 """Remove only the nine approved media members from the two exact pinned archives."""
 _need(name in TAR_SHAS and isinstance(raw,bytes) and len(raw)<=4*1024*1024 and _sha(raw)==TAR_SHAS[name],'Original fixed source archive SHA differs')
 removed=[];kept=[];out=io.BytesIO();omit=OMISSIONS[name]
 with tarfile.open(fileobj=io.BytesIO(raw),mode='r:gz') as tin:
  members=tin.getmembers();_need(0<len(members)<=2000 and sum(m.size for m in members)<=32*1024*1024,'Source archive inventory exceeds its bound')
  prefix=members[0].name.split('/')[0]+'/' if name.startswith('pyvirtualcam-') else ''
  manifest_name=prefix+'BELKA-SOURCE-OMISSIONS.json';names=set();kept_metadata={}
  for member in members:
   _safe_member(member.name);_need(member.name not in names and member.name!=manifest_name,'Duplicate source archive member')
   _need(member.isfile() or member.isdir(),'Special source archive member refused');names.add(member.name)
   if prefix:_need(member.name==prefix[:-1] or member.name.startswith(prefix),'Unexpected upstream source root')
  notice={'kind':'belka-upstream-source-media-omission-v1','originalFile':name,'originalSha256':_sha(raw),'originalBytes':len(raw),'modified':True,'reason':'Omit only non-build demo/test media; keep all remaining source, headers, build files and notices byte-identical. No native source compilation was performed by this repack.','removed':removed,'keptRegularFiles':kept}
  with gzip.GzipFile(filename='',fileobj=out,mode='wb',mtime=0) as gz,tarfile.open(fileobj=gz,mode='w',format=tarfile.PAX_FORMAT) as tout:
   for member in members:
    relative=member.name[len(prefix):] if prefix and member.name.startswith(prefix) else member.name
    handle=tin.extractfile(member) if member.isfile() else None
    data=handle.read() if handle else None
    if handle:handle.close()
    if relative in omit:
     _need(member.isfile(),'Expected omitted media regular file');removed.append({'path':member.name,'bytes':len(data),'sha256':_sha(data)});continue
    if data is not None:kept.append({'path':member.name,'bytes':len(data),'sha256':_sha(data)})
    kept_metadata[member.name]=(member.type,stat.S_IMODE(member.mode),member.size,member.linkname)
    tout.addfile(copy.copy(member),io.BytesIO(data) if data is not None else None)
   removed_rel=[row['path'][len(prefix):] if prefix else row['path'] for row in removed]
   _need(len(removed_rel)==len(omit) and set(removed_rel)==set(omit),'Expected exact non-build media omission set')
   payload=json_bytes(notice);extra=tarfile.TarInfo(manifest_name);extra.size=len(payload);extra.mode=0o644;extra.mtime=0;tout.addfile(extra,io.BytesIO(payload))
 result=out.getvalue()
 with tarfile.open(fileobj=io.BytesIO(result),mode='r:gz') as final:
  actual={member.name:member for member in final.getmembers()}
  _need(len(actual)==len(kept_metadata)+1 and set(actual)==set(kept_metadata)|{manifest_name},'Modified source member inventory differs')
  for path,metadata in kept_metadata.items():
   member=actual[path];_need((member.type,stat.S_IMODE(member.mode),member.size,member.linkname)==metadata,'Retained source member metadata changed')
  for row in kept:
   data=final.extractfile(actual[row['path']]).read();_need(len(data)==row['bytes'] and _sha(data)==row['sha256'],'Modified source changed a retained file')
  _need(json.loads(final.extractfile(actual[manifest_name]).read())==notice,'Source omission notice changed')
 newname=name.replace('.tar.gz','-source-no-demo-media.tar.gz' if name.startswith('pyvirtualcam') else '-source-no-test-media.tar.gz')
 return result,newname,{'originalFile':name,'originalSha256':_sha(raw),'newFile':newname,'newSha256':_sha(result),'removed':removed,'keptRegularFiles':len(kept),'allKeptRegularFileSHA256':'PASS','modifiedSourceNotice':'BELKA-SOURCE-OMISSIONS.json'}

def source_omission_index(reports):
 _need({row['originalFile'] for row in reports}==set(TAR_SHAS) and len(reports)==len(TAR_SHAS),'Both fixed source archive reports required')
 return json_bytes({'kind':'belka-corresponding-source-media-omission-index-v1','modifiedArchives':reports,'noCompileInputOmitted':True,'correspondingNativeBuildRun':'NOT_RUN'})

# The ordinary developer snapshot remains available. Publication candidates must
# opt into an independently curated, clean zero-parent source and private gate.
def _git_source(root,args,stdin=None,maximum=64*1024*1024):
 import os,subprocess
 env=os.environ.copy();env.update(GIT_NO_LAZY_FETCH='1',GIT_TERMINAL_PROMPT='0',GIT_OPTIONAL_LOCKS='0',GIT_PAGER='cat')
 result=subprocess.run(['git','--no-pager','-c','protocol.allow=never','-c','core.autocrlf=false','-c','core.fsmonitor=false',*args],cwd=root,env=env,input=stdin,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,timeout=30,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
 _need(result.returncode==0 and len(result.stdout)<=maximum,'Offline publication source Git read failed or exceeded bound')
 return result.stdout

def _clean_source_head(root):
 import re
 _need(not _git_source(root,['status','--porcelain=v1','--untracked-files=all'],maximum=1024*1024).strip(),'Publication source root must be clean')
 row=_git_source(root,['rev-list','--parents','-n','1','HEAD'],maximum=4096).decode('ascii').split()
 _need(len(row)==1 and re.fullmatch('[0-9a-f]{40}',row[0]),'Publication source must be a zero-parent root')
 return row[0]

def _reference_gate(source_files,reference_input,reference_input_sha256):
 import re
 raw=_regular(reference_input,65536).read_bytes()
 _need(re.fullmatch('[0-9a-f]{64}',reference_input_sha256 or '') and _sha(raw)==reference_input_sha256,'Private reference input SHA differs')
 value=json.loads(raw);groups=value.get('groups');_need(value.get('privateInput') is True and isinstance(groups,list) and len(groups)==22,'Exact private reference group input required')
 aliases=set();needles=set()
 for group in groups:
  _need(set(group)=={'alias','kind','literal','prefix'} and isinstance(group['alias'],str) and re.fullmatch('[A-Za-z0-9_-]{1,80}',group['alias']) and group['alias'] not in aliases,'Private reference group schema differs');aliases.add(group['alias'])
  literal=group['literal'];prefix=group['prefix'];_need(isinstance(literal,str) and isinstance(prefix,str) and prefix==literal[:len(prefix)] and len(prefix)>=7,'Private reference prefix differs')
  _need(group['kind']=='KNOWN_PRIVATE_HOME_PREFIX' and prefix==literal and len(prefix)>=12 or re.fullmatch('[0-9a-f]{40}|[0-9a-f]{64}',literal),'Private reference kind/value differs')
  for form in {prefix,prefix.replace('\\','/'),prefix.replace('/','\\')}:
   variants={form,form.replace('\\','\\\\'),form.replace('/','\\/'),json.dumps(form,ensure_ascii=True)[1:-1],json.dumps(form,ensure_ascii=False)[1:-1],form.replace('~','~0').replace('/','~1')}
   needles.update(v.encode(enc).lower() for v in variants for enc in ('utf-8','utf-16le','utf-16be'))
 for name,body in source_files.items():
  for raw_body in (name.encode('utf-8'),body):
   folded=raw_body.lower();_need(not any(n in folded for n in needles),'Known historical/private reference remains in publication source')
 return {'inputSha256':_sha(raw),'groups':len(groups),'matches':0,'encodings':['UTF8','UTF16LE','UTF16BE'],'slashAndJsonVariants':True,'scope':'Configured known references only; not universal privacy clearance.'}

def project_source_inputs(root,timestamp,legacy_snapshot,build_identity,publication_source_root=None,source_policy_sha256=None,reference_input=None,reference_input_sha256=None):
 """Return source, revision, status, and public provenance without local paths.

 No target code/helper is imported. Clean mode reads committed Git blobs and
 canonical archive bytes, binds the complete policy and caller build identity,
 and checks the separately pinned private known-reference input without saving it.
 """
 import re,zipfile
 options=(source_policy_sha256,reference_input,reference_input_sha256)
 if publication_source_root is None:
  _need(not any(v is not None for v in options),'Publication source root is required with source gate options')
  raw,revision,status=legacy_snapshot(timestamp)
  return raw,revision,status,{'schemaVersion':1,'kind':'DEVELOPMENT_WORKING_SOURCE_SNAPSHOT','sourceRevision':revision,'sourceSnapshotSha256':_sha(raw),'publicationSourceValidated':False,'knownReferenceGate':'NOT_RUN','grantsPublicationPermission':False}
 _need(all(v is not None for v in options),'Publication source policy and pinned private reference input required')
 root=Path(root).resolve();source_root=Path(publication_source_root).resolve();_need(root==source_root,'Publication package inputs must come from the reviewed clean source root');head=_clean_source_head(source_root)
 _need(isinstance(build_identity,dict) and build_identity.get('sourceRevision')==head,'Desktop build must bind the clean publication source commit')
 rows={}
 for item in _git_source(source_root,['ls-tree','-r','-z',head],maximum=1024*1024).split(b'\0'):
  if not item:continue
  info,name=item.split(b'\t',1);mode,kind,oid=info.decode('ascii').split();name=_safe_member(name.decode('utf-8'))
  _need(kind=='blob' and mode in {'100644','100755'} and name not in rows,'Only unique regular publication source files allowed');rows[name]={'mode':mode,'oid':oid}
 _need(2<len(rows)<=2048 and len({n.casefold() for n in rows})==len(rows) and {'package.json','SOURCE-POLICY.json','LICENSE'}<=set(rows),'Publication source inventory differs')
 oids=list(dict.fromkeys(r['oid'] for r in rows.values()));request=('\n'.join(oids)+'\n').encode();sizes=[]
 checks=_git_source(source_root,['cat-file','--batch-check'],request,maximum=2048*128).splitlines();_need(len(checks)==len(oids),'Publication source size inventory differs')
 for oid,line in zip(oids,checks):
  fields=line.split();_need(len(fields)==3 and fields[:2]==[oid.encode(),b'blob'] and fields[2].isdigit(),'Publication source blob size header differs');sizes.append(int(fields[2]))
 _need(sum(sizes)<=64*1024*1024 and max(sizes)<=16*1024*1024,'Publication source expanded budget exceeded')
 blob_bytes=_git_source(source_root,['cat-file','--batch'],request,maximum=sum(sizes)+len(oids)*128);at=0;blobs={}
 for oid,size in zip(oids,sizes):
  header=(oid+' blob '+str(size)+'\n').encode();_need(blob_bytes[at:at+len(header)]==header,'Publication source blob header differs');at+=len(header);blobs[oid]=blob_bytes[at:at+size];at+=size;_need(blob_bytes[at:at+1]==b'\n','Publication source blob truncated');at+=1
 _need(at==len(blob_bytes),'Publication source blob stream trailing bytes')
 bodies={name:blobs[row['oid']] for name,row in rows.items()};policy_raw=bodies['SOURCE-POLICY.json'];policy=json.loads(policy_raw)
 _need(re.fullmatch('[0-9a-f]{64}',source_policy_sha256 or '') and _sha(policy_raw)==source_policy_sha256 and set(policy)=={'schemaVersion','kind','rootPackageWithoutRebuildMarkerSha256','files'} and policy['schemaVersion']==1 and policy['kind']=='CLEAN_SOURCE_FILE_POLICY','Publication source policy digest/schema differs')
 package=json.loads(bodies['package.json']);package.pop('belkaHistoricalRebuild',None);_need(_sha(json_bytes(package))==policy['rootPackageWithoutRebuildMarkerSha256'],'Publication source package metadata differs')
 declared=[]
 for row in policy['files']:
  _need(isinstance(row,dict) and set(row)=={'path','mode','bytes','sha256'},'Publication source policy row schema differs');name=_safe_member(row['path']);declared.append(name)
  _need(name in bodies and name not in {'package.json','SOURCE-POLICY.json'} and type(row['bytes']) is int and len(bodies[name])==row['bytes'] and _sha(bodies[name])==row['sha256'] and rows[name]['mode']==row['mode'],'Publication source policy bytes/mode differs')
 _need(declared==sorted(set(declared)) and set(declared)==set(bodies)-{'package.json','SOURCE-POLICY.json'},'Publication source policy must bind every other file exactly once')
 for name,body in bodies.items():
  file=_regular(source_root/name,64*1024*1024,allow_empty=True);_need(file.resolve().is_relative_to(source_root) and file.read_bytes()==body,'Publication source disk differs from committed raw bytes')
 guard=_reference_gate(bodies,reference_input,reference_input_sha256)
 archive_raw=_git_source(source_root,['archive','--format=zip',head],maximum=64*1024*1024)
 with zipfile.ZipFile(io.BytesIO(archive_raw)) as archive:
  infos=archive.infolist();_need(archive.comment.decode('ascii')==head and len({i.filename.casefold() for i in infos})==len(infos),'Canonical publication source ZIP differs')
  files={i.filename:i for i in infos if not i.is_dir()};_need(set(files)==set(bodies),'Publication source archive file set differs')
  for name,body in bodies.items():
   item=files[name];mode=item.external_attr>>16;_need(not item.flag_bits&1 and (mode==int(rows[name]['mode'],8) or rows[name]['mode']=='100644' and mode==0) and archive.read(item)==body,'Publication source archive bytes/mode differs')
 _need(_clean_source_head(source_root)==head,'Publication source changed during capture')
 context={'schemaVersion':1,'kind':'CLEAN_COMMITTED_PUBLICATION_SOURCE','sourceRevision':head,'rootParentCount':0,'sourceSnapshotSha256':_sha(archive_raw),'sourceFileCount':len(bodies),'sourcePolicy':{'path':'SOURCE-POLICY.json','bytes':len(policy_raw),'sha256':_sha(policy_raw)},'knownReferenceGuard':guard,'publicationSourceValidated':True,'grantsPublicationPermission':False,'limits':['Source integrity/known-reference scope only. Opaque/runtime/device/meeting receiver/legal acceptance is separate.']}
 return archive_raw,head,'',context

def source_revision_notice(revision,status,context):
 if context['publicationSourceValidated']:
  return ('Source revision: '+revision+'\nSource snapshot SHA256: '+context['sourceSnapshotSha256']+'\nCanonical committed source; known-reference scope is recorded separately.\n').encode()
 return ('Base revision: '+revision+'\nWorking changes included in SOURCE-CODE.zip:\n'+status).encode()

def add_publication_source_arguments(parser):
 parser.add_argument('--publication-source-root',type=Path)
 parser.add_argument('--publication-source-policy-sha256')
 parser.add_argument('--publication-reference-input',type=Path)
 parser.add_argument('--publication-reference-input-sha256')

def publication_source_options(args):
 return {'publication_source_root':args.publication_source_root,'source_policy_sha256':args.publication_source_policy_sha256,'reference_input':args.publication_reference_input,'reference_input_sha256':args.publication_reference_input_sha256}
