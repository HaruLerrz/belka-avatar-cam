"""Offline fresh-desktop repack over three exact audited 28a input packages.
Default PLAN writes no files. EXECUTE writes a fresh owned output round only.
Windows output is a payload ZIP for build-bootstrap-installer.py, never an EXE.
No downloads, installs, source builds, Git mutations, apps or devices are run.
"""
from __future__ import annotations
import argparse, copy, hashlib, io, json, os, posixpath, re, shutil, stat, subprocess, sys, zipfile
from pathlib import Path, PurePosixPath

CHUNK = 1024 * 1024
LIMIT = 200_000_000
SOURCE_LIMIT = 32 * CHUNK
BASE_BUILD = '28a4942d4d10'
BASE_REVISION = '0de3f21352c8affc8df88e8af580430f88f80cd1'
BASE_SOURCE_SHA = 'e25a0dd397d0f207ce4243e9e509805262a9ee1482c499d8d48ee6228d7ec87d'
ORIGINALS = {
 'win32-x64': ('belka-avatar-cam-0.1.0-dev.6-28a4942d4d10-privacy1-win32-x64-Setup.exe', 198675937, '34c371adf46542a5ba144a5ff9dc7ff1bfeee8ece90c0e844b94df59c923a5a2'),
 'darwin-arm64': ('belka-avatar-cam-0.1.0-dev.6-28a4942d4d10-privacy1-macOS-Apple-arm64-candidate.zip', 158208208, 'e88816d9a96c5176fb70f880a942be4fca1030aa5bd6856d20e0acc477c6c582'),
 'darwin-x64': ('belka-avatar-cam-0.1.0-dev.6-28a4942d4d10-privacy1-macOS-Intel-x64-candidate.zip', 162663857, '71cd7053bba5b254b566e358715e65ceae040d0cf12cf5656316438992b99870'),
}
ENTRY_POINTS = {'main.cjs':'apps/desktop/main.ts', 'preload.cjs':'apps/desktop/preload.ts', 'controller-preload.cjs':'apps/desktop/controller-preload.ts', 'renderer/renderer.js':'apps/desktop/renderer.ts', 'renderer/controller.js':'apps/desktop/controller.ts'}
COPIES = {
 'renderer/index.html':'apps/desktop/index.html', 'renderer/style.css':'apps/desktop/style.css',
 'renderer/controller.html':'apps/desktop/controller.html', 'renderer/controller.css':'apps/desktop/controller.css',
 **{'speaking-motion/'+n:'tools/speaking-motion/'+n for n in ('speaking_worker.py','speaking_math.py')},
 **{'native-motion/'+n:'tools/native-motion/'+n for n in ('native_worker.py','native_math.py','speech-motion-v3.json','speech-motion-v4.json','speech-motion-v4-provenance.json')},
 **{'light-motion/'+n:'tools/light-motion/'+n for n in ('light_renderer.py','component-manifest-win32-x64.json')},
}
WASM = {'renderer/wasm/vision_wasm_'+n for n in ('internal.js','internal.wasm','nosimd_internal.js','nosimd_internal.wasm')}
DIST_NAMES = set(ENTRY_POINTS) | {n+'.map' for n in ENTRY_POINTS} | set(COPIES) | WASM | {'build-info.json'}
PROTECTED_PREFIXES = ('native/','helpers/virtualcam/','tools/runtime-bootstrap/','tools/offline-neutral-motion/','tools/native-motion/','tools/speaking-motion/','tools/light-motion/','tools/licenses/')
PROTECTED_FILES = {'package.json','package-lock.json','tsconfig.json','tools/build.mjs','tools/build-fingerprint.mjs','LICENSE'}
MAC_START_SHA = {'darwin-arm64':'e4c46c62db97ea054deb16787aa23c7f6aecb764397407c4711f6535b5faa9ab','darwin-x64':'2267a29b575d851a6d90c8e0c44adcf768b351813f904ab2e5480c0dbdfcea65'}
MAC_COPY_OLD = '\u5b78\u6821\uff0f\u7d44\u7e54\u7ba1\u7406\u54e1'.encode('utf-8')
MAC_COPY_NEW = '\u7d44\u7e54\u7ba1\u7406\u54e1'.encode('utf-8')

class Refused(ValueError):
    """Only deidentified errors, never absolute input paths or subprocess stderr."""

def need(ok, message):
    if not ok: raise Refused(message)

def safe_name(name, directory=False):
    need(isinstance(name,str) and 0<len(name)<=1024, 'Invalid relative member name')
    value = name[:-1] if directory and name.endswith('/') else name
    need(not value.startswith('/') and not any(c in value for c in ('\\',':','\x00','\r','\n')), 'Unsafe relative member name')
    need(all(p not in ('','.','..') for p in value.split('/')), 'Unsafe relative member component')
    return value

def plain(path, missing=False):
    path=Path(os.path.abspath(path))
    for item in [*reversed(path.parents),path]:
        try: info=item.lstat()
        except FileNotFoundError:
            need(missing,'Required path is missing'); continue
        need(not stat.S_ISLNK(info.st_mode) and not getattr(info,'st_file_attributes',0)&0x400,'Reparse path refused')
    return path

def regular(path):
    path=plain(path); info=path.stat()
    need(path.is_file() and info.st_nlink==1,'Expected independent regular file')
    return path

def sha_file(path):
    h=hashlib.sha256()
    with regular(path).open('rb') as handle:
        for b in iter(lambda:handle.read(CHUNK),b''): h.update(b)
    return h.hexdigest()

def sha(data): return hashlib.sha256(data).hexdigest()
def normalized(data): return data.replace(b'\r\n',b'\n')
def jb(value): return (json.dumps(value,ensure_ascii=False,indent=2,allow_nan=False)+'\n').encode('utf-8')

def read_small(path, limit=SOURCE_LIMIT):
    path=regular(path); need(path.stat().st_size<=limit,'Input exceeds byte bound')
    with path.open('rb') as handle: data=handle.read(limit+1)
    need(len(data)<=limit,'Input grew beyond byte bound'); return data

def command(args,cwd,limit,timeout=60):
    try:
        result=subprocess.run(args,cwd=cwd,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,timeout=timeout,check=False,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    except (OSError,subprocess.TimeoutExpired): raise Refused('Read-only source command failed or timed out') from None
    need(result.returncode==0 and len(result.stdout)<=limit,'Read-only source command failed or exceeded bound')
    return result.stdout

def git(root,*args,limit=SOURCE_LIMIT): return command(['git',*args],root,limit)

def archive_index(archive,prefix=None):
    infos=archive.infolist(); need(0<len(infos)<=10000 and sum(i.file_size for i in infos)<=1_000_000_000,'Archive expansion exceeds bound')
    result={}; folded=set()
    for info in infos:
        name=safe_name(info.filename,directory=info.is_dir()); kind=stat.S_IFMT((info.external_attr>>16)&0xffff)
        need(name.casefold() not in folded and not info.flag_bits&1 and info.compress_type in (0,8),'Duplicate/encrypted/unsupported member')
        need(prefix is None or info.filename.startswith(prefix),'Unexpected package root')
        need(kind in (0,stat.S_IFREG,stat.S_IFLNK,stat.S_IFDIR),'Special archive member refused')
        folded.add(name.casefold()); result[info.filename]=info
    files={n.rstrip('/').casefold() for n,i in result.items() if not i.is_dir()}
    for name in result:
        parts=name.rstrip('/').casefold().split('/')
        need(not any('/'.join(parts[:i]) in files for i in range(1,len(parts))),'Archive file/directory collision')
    return result

def member(archive,name,limit=SOURCE_LIMIT):
    info=archive.getinfo(name); need(info.file_size<=limit,'Metadata member exceeds bound')
    with archive.open(info) as handle: data=handle.read(limit+1)
    need(len(data)==info.file_size,'Metadata length differs'); return data

def source_proof(src,revision,node):
    need(re.fullmatch('[0-9a-f]{40}',revision or ''),'Exact lowercase source revision required')
    need(git(src,'rev-parse','HEAD',limit=1024).decode().strip()==revision,'Source HEAD differs from approved revision')
    need(not git(src,'status','--porcelain','--untracked-files=normal',limit=CHUNK).strip(),'Source checkout must be clean')
    need(Path(node).name.lower() in ('node','node.exe'),'Explicit Node CLI executable required')
    script="import{collectProductionFiles,fingerprintProductionFiles,createBuildMetadata}from'./tools/build-fingerprint.mjs';console.log(JSON.stringify({node:process.versions.node,identity:await createBuildMetadata(process.cwd()),...fingerprintProductionFiles(await collectProductionFiles(process.cwd()))}));"
    result=json.loads(command([node,'--input-type=module','-e',script],src,CHUNK)); identity=result['identity']
    need(tuple(int(n) for n in result['node'].split('.')[:2])>=(22,12),'Node22.12 or newer required')
    need(identity.get('sourceRevision')==revision and re.fullmatch('[0-9a-f]{64}',identity.get('sourceFingerprint','')) and identity['sourceFingerprint']==result['sourceFingerprint'] and identity.get('buildHash')==result['sourceFingerprint'][:12] and identity['buildHash']!=BASE_BUILD and identity.get('version')=='0.1.0-dev.6','Fresh desktop identity invalid or unchanged')
    need(json.loads(read_small(src/'dist/build-info.json',16384))==identity,'Build-info differs from current source')
    # Bound committed data before capturing the clean archive in memory.
    tree=git(src,'ls-tree','-rlz','--full-tree',revision,limit=4*CHUNK); total=0
    for row in tree.split(b'\0'):
        if not row: continue
        metadata,name=row.split(b'\t',1); mode,kind,oid,size=metadata.split(); name=safe_name(name.decode('utf-8'))
        need(kind==b'blob' and mode in (b'100644',b'100755'),'Source links/submodules refused')
        need(not name.startswith(('.git/','node_modules/','dist/','release/','artifacts/local/','local-data/','.cache/')) and not PurePosixPath(name).name.lower().startswith('.env'),'Generated/environment/private data in source snapshot')
        total+=int(size)
    need(total<=64*CHUNK,'Committed source exceeds expansion bound')
    raw=git(src,'archive','--format=zip',revision,limit=SOURCE_LIMIT)
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        infos=archive_index(archive); need('LICENSE' in infos and all(not stat.S_ISLNK(i.external_attr>>16) for i in infos.values()),'Source license missing or link refused')
        files={n:member(archive,n) for n,i in infos.items() if not i.is_dir()}
    for row in result['files']:
        name=safe_name(row['path']); need(name in files,'Production source missing from committed archive')
        data=files[name] if re.search(r'\.(png|ico|woff2?)$',name,re.I) else normalized(files[name])
        need(len(data)==row['bytes'] and sha(data)==row['sha256'],'Committed source differs from production fingerprint')
    return result,raw,files

def dist_proof(src,source_files):
    folder=plain(src/'dist'); rows={}
    for current,dirs,files in os.walk(folder,followlinks=False):
        for name in dirs: plain(Path(current)/name)
        for name in files:
            path=regular(Path(current)/name); relative=path.relative_to(folder).as_posix()
            need(relative in DIST_NAMES,'Unexpected fresh-dist file; rebuild in empty dist')
            need(path.stat().st_size<=32*CHUNK,'Desktop member exceeds bound')
            rows[relative]={'path':relative,'bytes':path.stat().st_size,'sha256':sha_file(path)}
    need(set(rows)==DIST_NAMES and sum(r['bytes'] for r in rows.values())<=96*CHUNK,'Incomplete or excessive fresh dist')
    for dest,source in COPIES.items():
        need(normalized(read_small(folder/dest))==normalized(source_files[source]),'Copied asset differs from committed source')
    for output,entry in ENTRY_POINTS.items():
        need(('sourceMappingURL='+PurePosixPath(output).name+'.map').encode() in read_small(folder/output),'Missing fresh sourcemap link')
        mapping=json.loads(read_small(folder/(output+'.map'))); names=mapping.get('sources'); contents=mapping.get('sourcesContent')
        need(mapping.get('version')==3 and isinstance(names,list) and isinstance(contents,list) and len(names)==len(contents),'Incomplete sourcemap')
        seen=False
        for name,content in zip(names,contents):
            need(isinstance(name,str) and isinstance(content,str) and not name.startswith(('/','\\')) and ':' not in name and '\\' not in name,'Absolute/invalid sourcemap source')
            relative=posixpath.normpath(posixpath.join('dist',posixpath.dirname(output),name)); need(not relative.startswith('../'),'Sourcemap escapes project')
            if relative.startswith(('apps/','packages/')): need(relative in source_files and normalized(content.encode())==normalized(source_files[relative]),'Sourcemap embeds stale project source')
            if relative==entry: seen=True
        need(seen,'Sourcemap lacks committed entry point')
    return rows

def layout(target):
    base='Belka Avatar Cam-'+target+'/'
    resources=base+('resources/' if target=='win32-x64' else 'Belka Avatar Cam.app/Contents/Resources/')
    source=base+('SOURCE-CODE.zip' if target=='win32-x64' else 'BelkaAvatarCam/SOURCE-CODE.zip')
    return base,resources,source

def original_inputs(distribution,target):
    name,size,digest=ORIGINALS[target]; path=regular(distribution/'release'/name)
    need(path.stat().st_size==size and sha_file(path)==digest,'Pinned audited input package differs')
    receipt_name=name.replace('.exe','').replace('.zip','')+'.receipt.json'
    receipt_path=regular(distribution/'release'/receipt_name); receipt=json.loads(read_small(receipt_path,4*CHUNK)); identity=receipt.get('buildIdentity',{})
    need(receipt.get('file')==name and receipt.get('bytes')==size and receipt.get('sha256')==digest and identity.get('buildHash')==BASE_BUILD and identity.get('sourceRevision')==BASE_REVISION,'Previous receipt does not bind pinned input')
    return path,{'file':name,'bytes':size,'sha256':digest,'receiptFile':receipt_name,'receiptSha256':sha_file(receipt_path)}

def check_reuse(old_source,new_source,production):
    with zipfile.ZipFile(io.BytesIO(old_source)) as archive:
        old={n:member(archive,n) for n,i in archive_index(archive).items() if not i.is_dir()}
    for name in set(old)|set(new_source):
        if name in PROTECTED_FILES or name.startswith(PROTECTED_PREFIXES):
            need(name in old and name in new_source and normalized(old[name])==normalized(new_source[name]),'Unbundled component/dependency/license/build contract changed; different rebuild route required')
    changed=[]
    for row in production:
        name=row['path']; before=old.get(name)
        if before is None or normalized(before)!=normalized(new_source[name]):
            need(name.startswith(('apps/','packages/')) or name=='schemas/motion-bundle.schema.json','Production delta outside bundled desktop source')
            changed.append(name)
    need(changed,'No bundled desktop production delta'); return sorted(changed)

def check_links(rows,links,base,target):
    need(len(links)==(0 if target=='win32-x64' else 14),'Pinned framework symlink count changed')
    paths=set(rows)
    for name in rows:
        parts=name.rstrip('/').split('/'); paths.update('/'.join(parts[:i]) for i in range(1,len(parts)))
    def resolve(name,depth=0,visiting=()):
        need(depth<64 and name not in visiting,'Framework link cycle'); parts=name.split('/')
        for i in range(1,len(parts)+1):
            prefix='/'.join(parts[:i])
            if prefix in links:
                link=links[prefix]
                need(isinstance(link,str) and link and not link.startswith('/') and not any(c in link for c in ('\\',':','\x00')),'Unsafe framework link target')
                dest=posixpath.normpath(posixpath.join(posixpath.dirname(prefix),link,*parts[i:])); need(dest.startswith(base) and not dest.startswith('../'),'Framework link escapes package')
                return resolve(dest,depth+1,(*visiting,name))
        need(name in paths,'Framework link target missing'); return name
    for name in links: resolve(name)

def make_plan(src,distribution,target,identity,source_raw,source_files,production,dist_rows):
    original,binding=original_inputs(distribution,target); base,resources,source_entry=layout(target); prefix=resources+'app/dist/'
    with zipfile.ZipFile(original) as archive:
        infos=archive_index(archive,base); old_source=member(archive,source_entry)
        need(sha(old_source)==BASE_SOURCE_SHA,'Original source snapshot differs')
        old_info=json.loads(member(archive,prefix+'build-info.json',16384)); inputs_name=resources+'BOOTSTRAP-PACKAGE-INPUTS.json'; old_inputs=json.loads(member(archive,inputs_name,CHUNK))
        need(old_info.get('buildHash')==BASE_BUILD and old_info.get('sourceRevision')==BASE_REVISION and old_inputs.get('buildIdentity')==old_info,'Original build metadata differs')
        package=json.loads(source_files['package.json'])
        need(json.loads(member(archive,resources+'app/package.json',16384))=={k:package[k] for k in ('name','version','description','main','private')},'App metadata changed outside replacement allowlist')
        need(member(archive,resources+'licenses/Belka-Avatar-Cam-MIT.txt',16384)==source_files['LICENSE'],'Approved shipped MIT differs from source')
        delta=check_reuse(old_source,source_files,production)
        copy_replacements={}; copy_changes=[]
        if target in MAC_START_SHA:
            generator=source_files['tools/package-macos-bootstrap.py']
            need(MAC_COPY_OLD not in generator and MAC_COPY_NEW in generator,'Mac guide generator has not adopted approved general-purpose wording')
            for name in (base+'START-HERE.txt',base+'BelkaAvatarCam/START-HERE.txt'):
                before=member(archive,name,8192)
                need(len(before)==1829 and sha(before)==MAC_START_SHA[target] and before.count(MAC_COPY_OLD)==1,'Pinned Mac guide copy differs')
                after=before.replace(MAC_COPY_OLD,MAC_COPY_NEW,1); copy_replacements[name]=after
                copy_changes.append({'path':name,'oldBytes':len(before),'oldSha256':sha(before),'newBytes':len(after),'newSha256':sha(after),'rule':'one approved school-or-organization phrase to organization-only; all other bytes preserved'})
        note={'kind':'fresh-built-desktop-repack-v1','sourceRevision':identity['sourceRevision'],'buildHash':identity['buildHash'],
              'compiledCodeInput':'complete externally rebuilt dist; committed entry-point sourcemaps checked','originalPackageFile':original.name,'originalPackageSha256':binding['sha256'],
              'reusedNonDesktopMembers':'byte-and-metadata preserved','sourceSnapshotSha256':sha(source_raw),'approvedGuideCopyChanges':copy_changes,'productExecution':'NOT_RUN'}
        new_inputs=copy.deepcopy(old_inputs); new_inputs['buildIdentity']=identity; new_inputs['publicationRepack']=note
        need({k:v for k,v in new_inputs.items() if k not in ('buildIdentity','publicationRepack')}=={k:v for k,v in old_inputs.items() if k not in ('buildIdentity','publicationRepack')},'Unexpected bootstrap metadata delta')
        revision_entry=resources+'licenses/BUILD-SOURCE-REVISION.txt'
        replacements={source_entry:source_raw,inputs_name:jb(new_inputs),revision_entry:('Source revision: '+identity['sourceRevision']+'\nBuild hash: '+identity['buildHash']+'\nComplete clean committed source; desktop rebuilt externally and source-bound.\n').encode()}
        replacements.update(copy_replacements)
        old_dist={n for n in infos if n.startswith(prefix)}
        need(old_dist and all(not i.is_dir() and not stat.S_ISLNK(i.external_attr>>16) for n,i in infos.items() if n in old_dist),'Original dist must contain regular files')
        entries=[]
        for name,info in infos.items():
            if name in old_dist: continue  # Whole-prefix replacement removes stale old files.
            entries.append((name,copy.copy(info),'bytes' if name in replacements else 'old',replacements.get(name)))
        if revision_entry not in infos: entries.append((revision_entry,None,'bytes',replacements[revision_entry]))
        for relative in sorted(dist_rows): entries.append((prefix+relative,copy.copy(infos.get(prefix+relative)),'dist',relative))
        need(len({n.casefold() for n,*_ in entries})==len(entries),'Replacement member collision')
        unchanged=sorted(n for n in infos if n not in old_dist and n not in replacements)
    label='win32-x64-payload' if target=='win32-x64' else 'macOS-Apple-arm64-candidate' if target=='darwin-arm64' else 'macOS-Intel-x64-candidate'
    filename='belka-avatar-cam-'+identity['version']+'-'+identity['buildHash']+'-'+label+'.zip'
    return {'original':original,'binding':binding,'target':target,'base':base,'resources':resources,'sourceEntry':source_entry,'distPrefix':prefix,
            'entries':entries,'oldDist':sorted(old_dist),'removed':sorted(old_dist-{prefix+n for n in dist_rows}),'unchanged':unchanged,
            'replacementMembers':sorted(replacements),'identity':identity,'sourceSha':sha(source_raw),'sourceBytes':len(source_raw),
            'bootstrapSizes':old_inputs.get('runtimePlans',{}).get('cpu'),'delta':delta,'filename':filename,'guideCopyChanges':copy_changes}

class Sink:
    def __init__(self,output=None,limit=LIMIT): self.output=output; self.count=0; self.limit=limit
    def write(self,data):
        need(self.count+len(data)<=self.limit,'Archive exceeds delivery budget')
        if self.output is not None: self.output.write(data)
        self.count+=len(data); return len(data)
    def tell(self): return self.count
    def flush(self):
        if self.output is not None: self.output.flush()
    def seek(self,*args): raise OSError('Streaming ZIP')

def stream_plan(plan,src,dist_rows,sink):
    rows={}; links={}
    with zipfile.ZipFile(plan['original']) as original, zipfile.ZipFile(sink,'w',compression=8,compresslevel=6) as output:
        # Check CRC even for every old member that will be replaced or removed.
        for name in set(plan['oldDist']+plan['replacementMembers']):
            if name in original.namelist():
                with original.open(name) as handle:
                    for _ in iter(lambda:handle.read(CHUNK),b''): pass
        for name,old_info,kind,value in plan['entries']:
            info=copy.copy(old_info) if old_info else zipfile.ZipInfo(name,(1980,1,1,0,0,0))
            if old_info is None: info.create_system=3; info.external_attr=(stat.S_IFREG|0o644)<<16; info.compress_type=8
            data=value if kind=='bytes' else None; path=regular(src/'dist'/value) if kind=='dist' else None
            if kind=='dist':
                expected=dist_rows[value]; need(path.stat().st_size==expected['bytes'] and sha_file(path)==expected['sha256'],'Fresh dist changed during packaging')
            size=len(data) if data is not None else path.stat().st_size if path else original.getinfo(name).file_size
            info.file_size=size; digest=hashlib.sha256(); count=0; link_bytes=bytearray()
            handle=io.BytesIO(data) if data is not None else path.open('rb') if path else original.open(name)
            with handle, output.open(info,'w',force_zip64=True) as destination:
                for chunk in iter(lambda:handle.read(CHUNK),b''):
                    count+=len(chunk); need(count<=size,'Member grew while streaming'); digest.update(chunk); destination.write(chunk)
                    if stat.S_ISLNK(info.external_attr>>16): need(count<=4096,'Framework link exceeds bound'); link_bytes.extend(chunk)
            need(count==size,'Streamed member length differs')
            if kind=='dist': need(digest.hexdigest()==expected['sha256'],'Fresh dist SHA changed during read')
            rows[name]={'path':name,'bytes':count,'sha256':digest.hexdigest(),'mode':(info.external_attr>>16)&0xffff,'externalAttr':info.external_attr,
                        'internalAttr':info.internal_attr,'createSystem':info.create_system,'dateTime':list(info.date_time),'commentSha256':sha(info.comment),'extraSha256':sha(info.extra)}
            if link_bytes: links[name]=link_bytes.decode('utf-8')
    check_links(rows,links,plan['base'],plan['target']); need(sum(r['bytes'] for r in rows.values())<=1_000_000_000,'Output expansion exceeds bound')
    return rows

def verify_output(path,plan,expected):
    with zipfile.ZipFile(path) as output, zipfile.ZipFile(plan['original']) as original:
        infos=archive_index(output,plan['base']); need(set(infos)==set(expected),'Output extra or missing members'); links={}
        for name,info in infos.items():
            row=expected[name]
            need(info.file_size==row['bytes'] and info.external_attr==row['externalAttr'] and info.internal_attr==row['internalAttr'] and info.create_system==row['createSystem'] and list(info.date_time)==row['dateTime'] and sha(info.comment)==row['commentSha256'] and sha(info.extra)==row['extraSha256'],'Output member metadata differs')
            digest=hashlib.sha256(); count=0
            with output.open(info) as stream:
                for chunk in iter(lambda:stream.read(CHUNK),b''): digest.update(chunk); count+=len(chunk)
            need(count==row['bytes'] and digest.hexdigest()==row['sha256'],'Output SHA or CRC differs')
            if stat.S_ISLNK(info.external_attr>>16): links[name]=member(output,name,4096).decode('utf-8')
            if name in plan['unchanged']:
                before=original.getinfo(name)
                need((before.external_attr,before.internal_attr,before.create_system,before.date_time,before.comment,before.extra)==(info.external_attr,info.internal_attr,info.create_system,info.date_time,info.comment,info.extra),'Original unchanged metadata differs')
                digest=hashlib.sha256()
                with original.open(before) as stream:
                    for chunk in iter(lambda:stream.read(CHUNK),b''): digest.update(chunk)
                need(digest.hexdigest()==row['sha256'],'Non-allowlisted original content changed')
        check_links(expected,links,plan['base'],plan['target'])
    return {'crcAndEveryEntrySHA256':'PASS','nonAllowlistedContentAndMetadata':'PASS','frameworkSymlinks':len(links),'oldDistPrefixFullyReplaced':True,
            'productExecuted':False,'firstUseInstall':'NOT_RUN','macOSExecution':'NOT_RUN','Gatekeeper':'NOT_RUN','meetingApp':'NOT_RUN'}

def output_round(path,src,distribution,identity,execute):
    path=plain(path,missing=True); protected=[src,distribution]
    need(path not in protected and not any(p.is_relative_to(path) for p in protected),'Output round must be independent of input roots')
    for root in protected:
        for name in ('.git','release','dist','node_modules','local-data','data'):
            need(not path.is_relative_to(root/name),'Output round overlaps protected inputs')
    marker={'kind':'belka-built-desktop-output-round-v1','sourceRevision':identity['sourceRevision'],'buildHash':identity['buildHash'],'inputBuild':BASE_BUILD}
    token=path/'ROUND.json'
    if path.exists():
        need(path.is_dir(),'Output round is not a directory')
        if any(path.iterdir()): need(token.is_file() and json.loads(read_small(token,16384))==marker,'Existing round is not owned by this source/build')
    if execute:
        path.mkdir(parents=True,exist_ok=True); plain(path)
        if not token.exists():
            with token.open('xb') as handle: handle.write(jb(marker))
    return path

def main(argv=None):
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--source-root',required=True,type=Path); ap.add_argument('--distribution-root',required=True,type=Path)
    ap.add_argument('--output-root',required=True,type=Path); ap.add_argument('--source-revision',required=True)
    ap.add_argument('--target',required=True,choices=ORIGINALS); ap.add_argument('--node',default=os.environ.get('BELKA_NODE_EXE','node'))
    mode=ap.add_mutually_exclusive_group(); mode.add_argument('--plan',action='store_true',help='default: verify/measure with no files written'); mode.add_argument('--execute',action='store_true')
    args=ap.parse_args(argv); src=plain(args.source_root); distribution=plain(args.distribution_root)
    proof,source_raw,source_files=source_proof(src,args.source_revision,args.node); dist_rows=dist_proof(src,source_files)
    plan=make_plan(src,distribution,args.target,proof['identity'],source_raw,source_files,proof['files'],dist_rows)
    out=output_round(args.output_root,src,distribution,proof['identity'],False)
    destination=out/plan['filename']; receipt_path=out/(plan['filename']+'.receipt.json'); checksum_path=out/(plan['filename']+'.sha256'); partial=out/(plan['filename']+'.partial')
    need(not any(p.exists() for p in (destination,receipt_path,checksum_path,partial)),'Existing output or failure evidence preserved')
    # Reserve256KiB for this unchanged Windows wrapper. The installer builder must
    # still measure its complete SFX and enforce its own exact200MB final bound.
    payload_limit=LIMIT-256*1024 if args.target=='win32-x64' else LIMIT
    counter=Sink(limit=payload_limit); rows=stream_plan(plan,src,dist_rows,counter)
    summary={'kind':'belka-built-desktop-repack-plan-v1','mode':'EXECUTE' if args.execute else 'PLAN_ONLY','target':args.target,'file':plan['filename'],
             'buildIdentity':proof['identity'],'original':plan['binding'],'estimatedExactZipBytes':counter.count,'payloadByteLimit':payload_limit,
             'files':len(rows),'freshDistFiles':len(dist_rows),'productionDelta':plan['delta'],'sourceSnapshotBytes':len(source_raw),'sourceSnapshotSha256':plan['sourceSha'],
             'removedOldDistEntries':plan['removed'],'replacementMembers':plan['replacementMembers'],'unchangedMembers':len(plan['unchanged']),'approvedGuideCopyChanges':plan['guideCopyChanges'],
             'network':False,'productExecuted':False,'windowsOutputIsPayloadNotInstaller':args.target=='win32-x64',
             'windowsFinalSfxBudgetMustBeVerifiedByInstallerBuilder':args.target=='win32-x64'}
    print(json.dumps(summary,ensure_ascii=True),flush=True)
    if not args.execute: return summary
    need(source_proof(src,args.source_revision,args.node)[0]==proof and dist_proof(src,source_files)==dist_rows,'Source/dist changed after plan')
    out=output_round(out,src,distribution,proof['identity'],True); need(shutil.disk_usage(out).free>=counter.count+8*CHUNK,'Insufficient output disk space')
    with partial.open('xb') as handle:
        sink=Sink(handle,payload_limit); actual=stream_plan(plan,src,dist_rows,sink); handle.flush(); os.fsync(handle.fileno())
    need(sink.count==counter.count and actual==rows,'Inputs changed after plan; partial evidence retained')
    checks=verify_output(partial,plan,rows)
    need(sha_file(plan['original'])==plan['binding']['sha256'],'Original changed during repack')
    need(source_proof(src,args.source_revision,args.node)[0]==proof and dist_proof(src,source_files)==dist_rows,'Source/dist changed during repack')
    receipt={'schemaVersion':1,'kind':'windows-bootstrap-app' if args.target=='win32-x64' else 'macos-obs-bootstrap-candidate',
             'file':plan['filename'],'version':proof['identity']['version'],'target':args.target,'bytes':partial.stat().st_size,'sha256':sha_file(partial),
             'buildIdentity':proof['identity'],'sourceRevision':args.source_revision,'sourceSnapshotSha256':plan['sourceSha'],'files':list(rows.values()),
             'verification':checks,'builtDesktopRepack':summary,'signedByProject':False,'notarized':False,'productExecuted':False,'guiOpened':False,
             'firstUseInstall':'NOT_RUN','macOSExecution':'NOT_RUN','Gatekeeper':'NOT_RUN','meetingApp':'NOT_RUN'}
    if args.target=='win32-x64':
        need(isinstance(plan['bootstrapSizes'],dict),'CPU first-use sizes missing'); receipt['bootstrap']={'sizes':plan['bootstrapSizes']}
    # Receipts contain basenames and relative member names, not input/output paths.
    # Metadata first: final ZIP appears only after complete verification and fsync.
    with receipt_path.open('xb') as handle: handle.write(jb(receipt)); handle.flush(); os.fsync(handle.fileno())
    with checksum_path.open('xb') as handle: handle.write((receipt['sha256']+'  '+destination.name+'\n').encode('ascii')); handle.flush(); os.fsync(handle.fileno())
    need(not destination.exists(),'Final output appeared concurrently')
    if os.name=='nt': partial.rename(destination)  # Windows rename refuses overwrite.
    else: os.link(partial,destination); partial.unlink()  # POSIX no-replace publish.
    print(json.dumps({'status':'REPACK_VERIFIED_PRODUCT_NOT_RUN','file':destination.name,'bytes':receipt['bytes'],'sha256':receipt['sha256']}),flush=True)
    return receipt

if __name__=='__main__':
    try: main()
    except Refused as error:
        print(json.dumps({'status':'REFUSED','reason':str(error)}),file=sys.stderr); sys.exit(2)
    except (OSError,ValueError,KeyError,TypeError,zipfile.BadZipFile,UnicodeError):
        print(json.dumps({'status':'REFUSED','reason':'Malformed/missing/changing input; no private input values printed'}),file=sys.stderr); sys.exit(2)
