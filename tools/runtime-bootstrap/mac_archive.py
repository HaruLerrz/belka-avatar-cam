"""Pinned Mac archive/Mach-O validation; pure stdlib, no network or subprocess.
Adapted from the existing source-only Mac staging tool; hardware execution remains separate.
"""
from __future__ import annotations
import hashlib,os,posixpath,shutil,stat,struct
from pathlib import Path,PurePosixPath
MAC13=(13,0,0)
def sha(path):
 h=hashlib.sha256()
 with Path(path).open("rb") as f:
  for block in iter(lambda:f.read(1048576),b""):h.update(block)
 return h.hexdigest()
def safe(name):
 if not isinstance(name,str) or not name or "\\" in name or ":" in name or any(ord(c)<32 for c in name):raise ValueError("Unsafe archive path")
 p=PurePosixPath(name)
 if p.is_absolute() or ".." in p.parts or p.as_posix()!=name.rstrip("/") or not p.parts:raise ValueError("Unsafe archive path")
 return p
def link_target(name,target,allowed):
 if not isinstance(target,str) or not target or "\\" in target or ":" in target or any(ord(c)<32 for c in target) or PurePosixPath(target).is_absolute():raise ValueError("Unsafe link")
 result=posixpath.normpath(posixpath.join(posixpath.dirname(name),target))
 if result!=allowed and not result.startswith(allowed+"/"):raise ValueError("Link escapes runtime")
 return result
def inspect_links(names,links,allowed):
 for name in names:
  if any(str(parent) in links for parent in PurePosixPath(name).parents):raise ValueError("Archive writes through symlink parent")
 for name in links:
  seen=set();current=name
  while current in links:
   if current in seen:raise ValueError("Link cycle")
   seen.add(current);current=link_target(current,links[current],allowed)
  if current not in names:raise ValueError("Dangling link")
def inspect_tar(archive):
 names,links,entries={}, {}, [];folded=set()
 total=0
 for entry in archive.getmembers():
  name=safe(entry.name).as_posix()
  if name!="python" and not name.startswith("python/"):raise ValueError("Unexpected Python archive root")
  if name in names or name.casefold() in folded:raise ValueError("Duplicate archive path")
  if not (entry.isdir() or entry.isfile() or entry.issym()):raise ValueError("Archive special/hardlink forbidden")
  if entry.issym():links[name]=entry.linkname
  names[name]=entry;folded.add(name.casefold());entries.append((name,entry));total+=entry.size
 if total>1024**3 or len(entries)>50000:raise ValueError("Unexpected Python archive size")
 inspect_links(names,links,"python")
 return entries
def inspect_zip(archive):
 names,links,entries={}, {}, [];total=0;folded=set()
 for entry in archive.infolist():
  name=safe(entry.filename).as_posix()
  if name in names or name.casefold() in folded:raise ValueError("Duplicate wheel path")
  mode=entry.external_attr>>16;kind=stat.S_IFMT(mode)
  if kind not in (0,stat.S_IFREG,stat.S_IFDIR,stat.S_IFLNK):raise ValueError("Wheel special file forbidden")
  if stat.S_ISLNK(mode):
   target=archive.read(entry)
   if len(target)>4096:raise ValueError("Long wheel link")
   links[name]=target.decode("utf8")
  names[name]=entry;folded.add(name.casefold());entries.append((name,entry));total+=entry.file_size
 if total>2*1024**3 or len(entries)>50000:raise ValueError("Unexpected wheel size")
 # Wheel symlinks may refer to sibling package directories, but never leave site-packages.
 wrapped={("site/"+n):v for n,v in names.items()};wrapped_links={("site/"+n):v for n,v in links.items()}
 inspect_links(wrapped,wrapped_links,"site")
 return entries
def macho_info(file):
 with Path(file).open("rb") as f:
  def thin(offset):
   f.seek(offset);data=f.read(65536);magic=data[:4]
   if magic not in (b"\xcf\xfa\xed\xfe",b"\xce\xfa\xed\xfe",b"\xfe\xed\xfa\xcf",b"\xfe\xed\xfa\xce"):raise ValueError("Invalid Mach-O slice")
   endian="<" if magic[0] in (0xcf,0xce) else ">";header=32 if magic in (b"\xcf\xfa\xed\xfe",b"\xfe\xed\xfa\xcf") else 28
   cpu=struct.unpack_from(endian+"I",data,4)[0];arch={0x1000007:"x64",0x100000c:"arm64"}.get(cpu)
   if not arch:raise ValueError("Unsupported Mach-O CPU")
   ncmds,commands=struct.unpack_from(endian+"II",data,16)
   if ncmds>4096 or header+commands>len(data):raise ValueError("Mach-O command bound")
   at=header;minimum=None
   for _ in range(ncmds):
    if at+8>header+commands:raise ValueError("Truncated command")
    cmd,size=struct.unpack_from(endian+"II",data,at)
    if size<8 or at+size>header+commands:raise ValueError("Invalid Mach-O command")
    if cmd in (0x24,0x32):
     if size<(16 if cmd==0x24 else 24):raise ValueError("Invalid version command")
     if cmd==0x32 and struct.unpack_from(endian+"I",data,at+8)[0]!=1:raise ValueError("Non-macOS Mach-O")
     version=struct.unpack_from(endian+"I",data,at+(8 if cmd==0x24 else 12))[0]
     v=(version>>16,(version>>8)&255,version&255);minimum=max(minimum or v,v)
    at+=size
   if minimum is None:raise ValueError("No Mach-O minimum OS")
   return arch,minimum
  f.seek(0);head=f.read(4096)
  if head[:4] in (b"\xca\xfe\xba\xbe",b"\xca\xfe\xba\xbf",b"\xbe\xba\xfe\xca",b"\xbf\xba\xfe\xca"):
   endian=">" if head[0]==0xca else "<";is64=head[:4] in (b"\xca\xfe\xba\xbf",b"\xbf\xba\xfe\xca");count=struct.unpack_from(endian+"I",head,4)[0]
   if not 1<=count<=16:raise ValueError("Fat Mach-O slice bound")
   result={}
   for index in range(count):
    at=8+index*(32 if is64 else 20);cpu=struct.unpack_from(endian+"I",head,at)[0];offset=struct.unpack_from(endian+("Q" if is64 else "I"),head,at+8)[0];arch,minimum=thin(offset)
    if {0x1000007:"x64",0x100000c:"arm64"}.get(cpu)!=arch:raise ValueError("Fat/thin CPU disagreement")
    if arch in result:raise ValueError("Duplicate Mach-O CPU")
    result[arch]=minimum
   return result
  if head[:4] in (b"\xcf\xfa\xed\xfe",b"\xce\xfa\xed\xfe",b"\xfe\xed\xfa\xcf",b"\xfe\xed\xfa\xce"):
   arch,minimum=thin(0);return {arch:minimum}
  return {}
def validate_native_tree(target,arch):
 binaries=[];expanded=0;count=0
 for path in target.rglob("*"):
  if path.is_symlink():
   if not path.exists() or not path.resolve().is_relative_to(target.resolve()):raise ValueError("Dangling/escaping staged link")
   continue
  if not path.is_file():continue
  expanded+=path.stat().st_size;count+=1
  if expanded>3*1024**3 or count>50000:raise ValueError("Runtime size/file count exceeds bound")
  lower=path.name.lower()
  if path.suffix.lower() in (".dylib",".so") and any(word in lower for word in ("cuda","cudnn","cublas","cufft","curand","cusolver","cusparse","nvrtc","nvjitlink","nccl")):raise ValueError("GPU runtime binary is not allowed")
  info=macho_info(path)
  if info:
   if arch not in info or info[arch]>MAC13:raise ValueError("Runtime Mach-O needs another CPU/newer OS: "+str(path))
   binaries.append({"path":path.relative_to(target).as_posix(),"architectures":list(info),"minimumMacOS":list(info[arch])})
  elif path.suffix in (".so",".dylib"):raise ValueError("Non-Mach-O native runtime file")
 if not any(p["path"]=="python/bin/python3.11" for p in binaries):raise ValueError("Missing actual Python Mach-O")
 return binaries
