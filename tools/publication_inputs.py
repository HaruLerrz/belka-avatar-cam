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

def _regular(file,limit):
 file=Path(file).absolute()
 for parent in [*reversed(file.parents),file]:
  info=parent.lstat();_need(not stat.S_ISLNK(info.st_mode) and not getattr(info,'st_file_attributes',0)&0x400,'Linked publication input refused')
 _need(file.is_file() and 0<file.stat().st_size<=limit,'Missing/bounded publication notice required')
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
