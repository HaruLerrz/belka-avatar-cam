"""Fixed historical-source rebuild identity and clean Git archive gates.

No App or native camera code is imported or executed. No network is used.
"""
from __future__ import annotations
import hashlib, io, json, re, stat, subprocess, zipfile
from pathlib import Path, PurePosixPath

BASES={
 '28a':('0de3f21352c8affc8df88e8af580430f88f80cd1','28a4942d4d103c75e2d677e2e33d0e11807e64706266b291482fd49c45ae7f60'),
 '94b':('c953ea17ecc09d0a79842f4d0f421fe5e7f83be5','94b07fb411ad48a8709e3420f212aec172ca4165c59156c9a8de1cb6ec5f13e3'),
}
LICENSE_BASE=BASES['28a'][0]
COMMON_PATCHES={'.gitattributes','package.json','HISTORICAL-REBUILD.md','tools/package.py','tools/package-bootstrap.py','tools/package-macos-bootstrap.py','tools/build-bootstrap-installer.py','tools/publication_inputs.py','tools/historical_rebuild.py','tools/test_publication_inputs.py','tools/test_historical_macos_package.py','tools/test_historical_windows_package.py','tools/licenses/Undici-MIT.txt'}
LEGAL_94={'LICENSE','tools/light-motion/component-manifest-win32-x64.json','tools/licenses/Microsoft-DirectML-1.15.4.txt','tools/licenses/Microsoft-DirectML-1.15.4.provenance.json'}

def _need(ok,message):
 if not ok: raise ValueError(message)
def _git(root,args,limit=1024*1024):
 r=subprocess.run(['git',*args],cwd=root,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=30,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
 _need(r.returncode==0,'Historical Git operation failed; inspect the local repository without publishing diagnostics')
 _need(len(r.stdout)<=limit,'Historical Git response exceeds its bound')
 return r.stdout
def _json(data): return (json.dumps(data,ensure_ascii=False,indent=2,allow_nan=False)+'\n').encode('utf-8')
def _sha(data): return hashlib.sha256(data).hexdigest()

def rebuild_context(root):
 root=Path(root)
 _need(not _git(root,['status','--porcelain=v1','--untracked-files=all']).strip(),'Historical rebuild requires a clean, fully committed source tree; no untracked source is packaged')
 head=_git(root,['rev-parse','HEAD'],1024).decode().strip()
 _need(re.fullmatch('[0-9a-f]{40}',head),'Historical source revision missing')
 pkg=json.loads(_git(root,['show',head+':package.json']))
 mark=pkg.pop('belkaHistoricalRebuild',None)
 required={'schemaVersion','kind','family','label','historicalTag','historicalFingerprint','safeSourceRef','rebuildDate'}
 _need(isinstance(mark,dict) and set(mark)==required,'Exact historical rebuild provenance required in root package.json')
 family=mark['family']; _need(family in BASES,'Unknown historical family')
 base,oldfp=BASES[family]
 _need(mark['schemaVersion']==1 and mark['kind']=='SANITIZED_REBUILD' and mark['safeSourceRef']==base and mark['historicalFingerprint']==oldfp,'Historical source/fingerprint identity differs')
 _need(mark['historicalTag']=='v0.1.0-dev.6-'+oldfp[:12] and re.fullmatch(r'rebuild-'+family+r'-[0-9]{8}-r[1-9][0-9]*',mark['label']) and re.fullmatch(r'[0-9]{4}-[0-9]{2}-[0-9]{2}',mark['rebuildDate']),'Invalid rebuild tag/label/date')
 original=json.loads(_git(root,['show',base+':package.json']))
 _need(pkg==original,'Rebuild must preserve every historical package field/dependency except its explicit provenance object')
 _git(root,['merge-base','--is-ancestor',base,head])
 changed=_git(root,['diff','--name-only',base,head]).decode('utf-8').splitlines()
 allowed=COMMON_PATCHES|(LEGAL_94 if family=='94b' else set())
 _need(set(changed)<=allowed,'Unexpected functional/source changes in historical rebuild')
 if family=='94b':
  for name in LEGAL_94:
   _need(_git(root,['show',head+':'+name])==_git(root,['show',LICENSE_BASE+':'+name]),'94b license-only backport differs from reviewed 28a source')
 return {'schemaVersion':1,**mark,'rebuiltSourceCommit':head,'changedSourcePaths':changed,'functionalSourcePolicy':'No apps/packages/native/schema/worker changes; root package differs only by provenance. 94b additionally takes the exact 28a license-only catalog/notice bytes.','originalBytesRecovered':False,'publicationStatus':'NOT_PUBLISHED'}

def git_source_zip(root):
 context=rebuild_context(root)
 body=_git(root,['archive','--format=zip',context['rebuiltSourceCommit']],16*1024*1024)
 with zipfile.ZipFile(io.BytesIO(body)) as archive:
  rows=archive.infolist(); _need(0<len(rows)<=2048 and sum(r.file_size for r in rows)<=40*1024*1024,'Historical source archive exceeds its bounds')
  names=set()
  for r in rows:
   name=r.filename.rstrip('/'); p=PurePosixPath(name)
   _need(name and not p.is_absolute() and '..' not in p.parts and '\\' not in name and ':' not in name and name not in names,'Unsafe/duplicate historical source archive path')
   mode=r.external_attr>>16
   _need(not stat.S_ISLNK(mode) and not r.flag_bits&1,'Linked/encrypted historical source entries are refused')
   names.add(name)
 _need(_git(root,['rev-parse','HEAD'],1024).decode().strip()==context['rebuiltSourceCommit'],'Historical source changed during archive generation')
 return body,context

def rebuild_provenance_bytes(root,build,source_zip=None):
 context=rebuild_context(root)
 _need(isinstance(build,dict) and build.get('sourceRevision')==context['rebuiltSourceCommit'],'App build must bind the actual new historical rebuild commit')
 fp=build.get('sourceFingerprint','')
 _need(re.fullmatch('[0-9a-f]{64}',fp) and build.get('buildHash')==fp[:12] and fp!=context['historicalFingerprint'],'A rebuild must have its own fingerprint, not the original package identity')
 if source_zip is None: source_zip,_=git_source_zip(root)
 return _json({**context,'buildIdentity':build,'sourceSnapshotSha256':_sha(source_zip),'sourceSnapshotKind':'git archive of exact clean rebuiltSourceCommit','identityNotice':'SANITIZED_REBUILD, not recovered original bytes. Original tags and original package hashes remain historical records.','scopeLimits':['Historical functionality retained; no b6/PR6 feature backport','Mac remains unsigned OBS candidate; no Mac hardware/Gatekeeper/Webex acceptance','No binary publication has been authorized yet']})
