"""Offline Mac candidate packaging. Never download, execute Mac code, sign or install.

The official Electron ZIP is streamed, retaining validated relative framework
symlinks and UNIX executable modes. Python/ML/camera wheels are first-use assets.
"""
from __future__ import annotations
import argparse,datetime as dt,hashlib,io,json,os,plistlib,re,stat,subprocess,sys,zipfile
from dataclasses import dataclass
from pathlib import Path,PurePosixPath
from package import ROOT,MANIFEST,MODELS,sha256,native_architecture,source_snapshot,zip_info
from publication_inputs import publication_notice_inputs,tar_without_demo,source_omission_index,OMISSIONS
from historical_rebuild import rebuild_provenance_bytes
sys.dont_write_bytecode=True
LIMIT=200_000_000
RELEASE_LIMIT=1_200_000_000
CHUNK=1024*1024
ORIGINAL_MAIN_PINS={
 'darwin-arm64':{'sha256':'a4df6bb00127fd7ad51614b9baf6a0f1951c21c3bc3efe49f1504da940abdf20','signing':'original linker ad-hoc; CodeDirectory specialSlots=0; 9 code pages validated separately','outerResourceSeal':False},
 'darwin-x64':{'sha256':'95f07280c932fd3fdb10b44ddf1caa77dc5b401587f7b78dfaec9a48ca99c04f','signing':'original unsigned Mach-O; no LC_CODE_SIGNATURE','outerResourceSeal':False},
}

def safe(value):
    if not isinstance(value,str) or not value or len(value)>1024 or '\\' in value or ':' in value or re.search(r'[\x00-\x1f\x7f]',value):
        raise ValueError('Unsafe Mac ZIP name')
    if value.startswith('/') or any(p in ('','.','..') for p in value.split('/')):
        raise ValueError('Unsafe Mac ZIP name: '+value)
    return value

def normal(file):
    file=Path(os.path.abspath(file));cursor=Path(file.anchor)
    for name in file.parts[1:]:
        cursor/=name
        s=cursor.lstat()
        if stat.S_ISLNK(s.st_mode) or getattr(s,'st_file_attributes',0)&0x400:raise ValueError('Linked input refused: '+str(cursor))
    return file

def regular(file,size=None,digest=None):
    file=normal(file)
    if not file.is_file() or size is not None and file.stat().st_size!=size or digest is not None and sha256(file)!=digest:
        raise ValueError('Missing or changed fixed input: '+str(file))
    return file

def pinned(roots,relative,size=None,digest=None):
    safe(relative)
    for root in roots:
        candidate=Path(root).joinpath(*PurePosixPath(relative).parts)
        if candidate.exists():
            try:return regular(candidate,size,digest)
            except ValueError:continue
    raise ValueError('No verified input; packaging never downloads: '+relative)

def resolve_link(name,target,names,links):
    if not target or target.startswith('/') or '\\' in target or ':' in target or '\x00' in target:raise ValueError('Absolute or malformed symlink')
    parts=name.split('/')[:-1]
    for part in target.split('/'):
        if part in ('','.') :continue
        if part=='..':
            if not parts:raise ValueError('Symlink escapes bundle')
            parts.pop()
        else:parts.append(part)
    resolved='/'.join(parts)
    # All Electron links must stay within the one .app, not merely the ZIP folder.
    bundle=name.split('.app/',1)[0]+'.app'
    if resolved!=bundle and not resolved.startswith(bundle+'/'):raise ValueError('Symlink escapes app')
    seen={name}
    for _ in range(64):
        replaced=False
        components=resolved.split('/')
        for i in range(1,len(components)+1):
            prefix='/'.join(components[:i])
            if prefix in links:
                if prefix in seen:raise ValueError('Symlink cycle')
                seen.add(prefix)
                suffix=components[i:]
                base=prefix.split('/')[:-1]
                for part in links[prefix].split('/'):
                    if part in ('','.') :continue
                    if part=='..':
                        if not base:raise ValueError('Symlink escapes app')
                        base.pop()
                    else:base.append(part)
                resolved='/'.join(base+suffix);replaced=True;break
        if not replaced:break
    else:raise ValueError('Symlink chain too deep')
    if resolved!=bundle and not resolved.startswith(bundle+'/'):raise ValueError('Resolved symlink escapes app')
    if resolved not in names and not any(n.startswith(resolved+'/') for n in names):raise ValueError('Dangling symlink')
    return resolved

@dataclass
class Entry:
    name:str
    size:int
    mode:int=0o100644
    data:bytes|None=None
    file:Path|None=None
    electron_member:str|None=None
    digest:str|None=None

class Sink:
    def __init__(self,limit,destination=None):self.limit,self.destination,self.count=limit,destination,0
    def tell(self):return self.count
    def seek(self,*_):raise OSError('Streaming ZIP')
    def write(self,data):
        if self.count+len(data)>self.limit:raise ValueError('Mac candidate exceeds 200 MB')
        if self.destination is not None and self.destination.write(data)!=len(data):raise OSError('Short ZIP write')
        self.count+=len(data);return len(data)
    def flush(self):
        if self.destination is not None:self.destination.flush()

def bootstrap(target,shared):
    manifest=regular(ROOT/'tools/runtime-bootstrap'/('runtime-manifest-'+target+'.json'))
    if manifest.stat().st_size>8*1024*1024:raise ValueError('Manifest bound')
    m=json.loads(manifest.read_text(encoding='utf-8'))
    if m.get('schemaVersion')!=1 or m.get('target')!=target:raise ValueError('Wrong Mac component target')
    artifacts=[m['python'],*m['wheels'],*m['models']]
    download=sum(a['size'] for a in artifacts)
    if download!=m['sizes']['downloadBytes']:raise ValueError('Inconsistent complete first-use download')
    files=[(manifest.name,manifest,sha256(manifest))]
    installer=m['installer']
    if installer['bundlePath']!='installer-macos.py':raise ValueError('Wrong Mac installer')
    files.append((installer['bundlePath'],pinned([ROOT,shared],installer['input'],installer['size'],installer['sha256']),installer['sha256']))
    seen={manifest.name,'installer-macos.py'}
    for dependency in m.get('installerDependencies',[]):
        name=safe(dependency['bundlePath'])
        if name in seen or '/' in name or dependency['size']>1024*1024:raise ValueError('Invalid installer dependency')
        seen.add(name);files.append((name,pinned([ROOT,shared],dependency['input'],dependency['size'],dependency['sha256']),dependency['sha256']))
    for row in m['bundledFiles']:
        name=safe(row['bundlePath']);safe(row['targetPath'])
        if name in seen or not name.startswith('assets/') or row['size']>16*1024*1024:raise ValueError('Invalid bundled source row')
        seen.add(name);files.append((name,pinned([ROOT,shared],row['input'],row['size'],row['sha256']),row['sha256']))
    return m,files

def current_identity():
    node=os.environ.get('BELKA_NODE_EXE','node')
    script="import {createBuildMetadata} from './tools/build-fingerprint.mjs';console.log(JSON.stringify(await createBuildMetadata(process.cwd())));"
    result=subprocess.run([node,'--input-type=module','-e',script],cwd=ROOT,capture_output=True,timeout=30,check=True)
    if len(result.stdout)>16384:raise ValueError('Build identity output bound')
    return json.loads(result.stdout)

def make_plan(target,shared,timestamp):
    if target not in ('darwin-arm64','darwin-x64'):raise ValueError('Mac target required')
    app=json.loads(regular(ROOT/'package.json').read_text(encoding='utf-8'))
    identity=json.loads(regular(ROOT/'dist/build-info.json').read_text(encoding='utf-8'))
    if identity.get('version')!=app['version'] or not re.fullmatch('[0-9a-f]{64}',identity.get('sourceFingerprint','')) or identity.get('buildHash')!=identity['sourceFingerprint'][:12]:raise ValueError('Rebuild Mac desktop identity')
    if current_identity()!=identity:raise ValueError('Historical source/build identity changed since desktop build')
    source,revision,status=source_snapshot(timestamp)
    if status:raise ValueError('Historical source must be fully committed and clean')
    provenance=rebuild_provenance_bytes(ROOT,identity,source_zip=source)
    if len(provenance)>16384:raise ValueError('Historical rebuild provenance exceeds its bound')
    rebuild=json.loads(provenance)
    m,assets=bootstrap(target,shared)
    artifact=MANIFEST['targets'][target]['electron']
    electron=pinned([ROOT,shared],'.cache/package-downloads/'+artifact['name'],artifact['size'],artifact['sha256'])
    base='Belka Avatar Cam-'+target+'/'
    bundle=base+'Belka Avatar Cam.app/'
    resources=bundle+'Contents/Resources/'
    entries=[];names=set();links={}
    def add(name,data=None,file=None,member=None,mode=0o100644,size=None,digest=None):
        safe(name)
        if name.casefold() in names:raise ValueError('Duplicate case-insensitive ZIP entry')
        names.add(name.casefold())
        if file is not None:file=regular(file,size,digest);size=file.stat().st_size;digest=sha256(file)
        if data is not None:size=len(data);digest=hashlib.sha256(data).hexdigest()
        if type(size) is not int or size<0:raise ValueError('Missing entry size')
        entries.append(Entry(name,size,mode,data,file,member,digest))
    with zipfile.ZipFile(electron) as archive:
        if 'Electron.app/Contents/_CodeSignature/CodeResources' in archive.namelist():raise ValueError('Unexpected outer app resource seal; Mac signing review is required before modifying Info.plist')
        if hashlib.sha256(archive.read('Electron.app/Contents/MacOS/Electron')).hexdigest()!=ORIGINAL_MAIN_PINS[target]['sha256']:raise ValueError('Original Electron main Mach-O identity changed')
        for item in archive.infolist():
            name=item.filename.rstrip('/');safe(name)
            if item.is_dir():continue
            if name=='Electron.app/Contents/Resources/default_app.asar':continue
            if not name.startswith('Electron.app/'):
                add(base+name,member=item.filename,size=item.file_size);continue
            dest=bundle+name[len('Electron.app/'):];mode=(item.external_attr>>16)&0xffff
            if stat.S_ISLNK(mode):
                if item.file_size>4096:raise ValueError('Symlink value too large')
                target_string=archive.read(item).decode('utf-8');links[dest]=target_string
            elif mode and not stat.S_ISREG(mode):raise ValueError('Special Electron entry')
            if name=='Electron.app/Contents/Info.plist':
                plist=plistlib.loads(archive.read(item));plist.update(CFBundleName='Belka Avatar Cam',CFBundleDisplayName='Belka Avatar Cam',CFBundleIdentifier='tw.belka.avatar-cam',CFBundleShortVersionString=app['version'].split('-')[0],CFBundleVersion=app['version'].split('-')[0],LSMinimumSystemVersion='13.0')
                add(dest,data=plistlib.dumps(plist));continue
            add(dest,member=item.filename,mode=mode or 0o100644,size=item.file_size)
    for n,t in links.items():resolve_link(n,t,{e.name for e in entries},links)
    destination=base+'BelkaAvatarCam/'
    add(destination+'belka-portable.json',data=b'{"schemaVersion":1,"kind":"belka-portable","dataDirectory":"data"}\n')
    add(resources+'app/package.json',data=(json.dumps({k:app[k] for k in ('name','version','description','main','private','belkaHistoricalRebuild')},ensure_ascii=False,indent=2)+'\n').encode())
    dist=normal(ROOT/'dist');required={'main.cjs','preload.cjs','renderer/renderer.js','renderer/index.html','renderer/style.css', 'controller-preload.cjs', 'renderer/controller.js', 'renderer/controller.html', 'renderer/controller.css', 'native-motion/native_worker.py', 'native-motion/native_math.py', 'native-motion/speech-motion-v3.json','native-motion/speech-motion-v4.json','native-motion/speech-motion-v4-provenance.json', 'light-motion/light_renderer.py', 'light-motion/component-manifest-win32-x64.json','speaking-motion/speaking_worker.py','speaking-motion/speaking_math.py'};actual=set();stack=[dist]
    while stack:
        for file in sorted(stack.pop().iterdir()):
            file=normal(file)
            if file.is_dir():stack.append(file)
            elif file.is_file():
                rel=file.relative_to(dist).as_posix();actual.add(rel);add(resources+'app/dist/'+rel,file=file)
            else:raise ValueError('Unknown desktop build input')
    if not required<=actual:raise ValueError('Missing complete desktop build')
    for name in ('virtualcam_helper.py','frame_protocol.py'):add(resources+'virtualcam/'+name,file=regular(ROOT/'helpers/virtualcam'/name))
    for name,(digest,size) in MODELS.items():add(resources+'models/'+name,file=pinned([ROOT,shared],'local-data/models/'+name,size,digest),digest=digest)
    for name,file,digest in assets:add(resources+'runtime-bootstrap/'+name,file=file,digest=digest)
    add(destination+'SOURCE-CODE.zip',data=source)
    add(resources+'REBUILD-PROVENANCE.json',data=provenance)
    fixed_notices={}
    for relative,notice,digest in publication_notice_inputs(ROOT):
        fixed_notices[relative.casefold()]=digest
        add(resources+relative,file=notice,digest=digest)
    source_reports=[]
    for spec in MANIFEST['sources']:
        file=pinned([ROOT,shared],'.cache/package-downloads/'+spec['name'],spec['size'],spec['sha256'])
        if spec['name'] in OMISSIONS:
            data,name,report=tar_without_demo(file.read_bytes(),spec['name']);source_reports.append(report)
            add(resources+'licenses/sources/'+name,data=data)
        else:add(resources+'licenses/sources/'+spec['name'],file=file,digest=spec['sha256'])
    add(resources+'licenses/sources/BELKA-SOURCE-OMISSIONS.json',data=source_omission_index(source_reports))
    # Shared roots supply only explicitly SHA-pinned cache/model/bootstrap assets.
    # Notices belong to this historical checkout's lockfile, never a shared App/source.
    modules=normal(ROOT/'node_modules')
    dependencies=[]
    for item in sorted(modules.iterdir()):
        if item.is_dir() and not item.name.startswith('.'):
            dependencies.extend(sorted(item.iterdir()) if item.name.startswith('@') else [item])
    for dependency in dependencies:
        dependency=normal(dependency)
        if not dependency.is_dir():continue
        for item in sorted(dependency.iterdir()):
            if item.is_file() and item.name.lower().startswith(('license','licence','copying','notice')):
                relative='licenses/npm/'+item.relative_to(modules).as_posix()
                item=normal(item)
                if relative.casefold() in fixed_notices:
                    if sha256(item)!=fixed_notices[relative.casefold()]:raise ValueError('Installed notice conflicts with the exact retained publication notice')
                    continue
                add(resources+relative,file=item)
    readme=('Belka Avatar Cam Mac 候選版（尚無 Mac 實機驗證）\n\n先完整解壓縮。使用 Finder 把外層「Belka Avatar Cam.app」本身拖進旁邊的「BelkaAvatarCam」資料夾，再開啟裡面的 App。這是一次明確安裝步驟；不要直接開啟外層待安裝的 App。\n完成後，App、belka-portable.json 與同層 data 在同一目的資料夾；關閉程式後，可把整個目的資料夾搬到本人選擇的本機可寫位置或整包移除。照片、模型與設定不會寫進 .app，也不會在缺標記時默默安裝到 App Support。\n本候選尚未由專案簽章／公證，Gatekeeper、Finder 啟動、CPU 生成與 Webex 都待 Mac 本人實測。Apple 官方示例是以 Finder 移動 App 本身，不承諾只移動父資料夾可解除隔離；程式不偵測或推算原始 translocation 位置、不移除隔離標記、不更改系統安全設定。\n\n第一次依介面下載官方 OBS，放入應用程式並開啟；本人依 macOS 允許 Camera Extension，再按 OBS Start Virtual Camera、Stop，然後關閉 OBS。不需要設定 scene。首次開 OBS 可能啟用本人既有 OBS 來源，請自行確認；Belka 不背景開啟或修改 OBS 設定。之後 Belka 直接送畫面至 OBS Virtual Camera，日常不需 OBS 開著。\nWebex 請選 OBS Virtual Camera；學校／組織管理員可能禁止 Mac 虛擬鏡頭，需另行確認。\n\n此版 Mac 使用 CPU，Apple GPU/MPS 未驗證，每張照片可能需要數十分鐘。先確認下載量再安裝；完成後沿用動態，無麥克風／攝影機驅動與聲音同步。\n'+f'完整首次 AI／鏡頭 Python 元件下載 {m["sizes"]["downloadBytes"]:,} bytes；另需官方 OBS 主程式，詳介面。展開／尖峰磁碟依保守上界列出，不是已量測實機值。\n主程式低於 200 MB 不代表完整首次下載低於 200 MB。\n')
    add(base+'START-HERE.txt',data=readme.encode('utf-8'))
    add(destination+'START-HERE.txt',data=readme.encode('utf-8'))
    inputs={'schemaVersion':1,'kind':'macos-obs-bootstrap-candidate','target':target,'version':app['version'],'buildIdentity':identity,'electron':artifact,'originalElectronMain':ORIGINAL_MAIN_PINS[target],'nestedMachOPolicy':'unchanged bytes from fixed official Electron archive; no executable editing','installation':{'method':'explicit-Finder-move-app-into-adjacent-folder','initialApp':bundle,'destinationFolder':destination,'portableMarker':destination+'belka-portable.json','dataDirectoryAfterInstall':destination+'data','FinderAndGatekeeperAcceptance':'NOT_RUN'},'runtimeManifestSha256':assets[0][2],'runtimeSizes':m['sizes'],'cameraBackend':'obs-cmioextension','embeddedPythonRuntime':False,'embeddedNeuralModels':False,'signedByProject':False,'notarized':False,'macOSExecution':'NOT_RUN','Webex':'NOT_RUN'}
    inputs['historicalRebuild']={k:rebuild[k] for k in ('kind','family','label','historicalTag','historicalFingerprint','safeSourceRef','rebuiltSourceCommit','publicationStatus')}
    inputs['rebuildProvenance']={'path':'REBUILD-PROVENANCE.json','sha256':hashlib.sha256(provenance).hexdigest()}
    add(resources+'BOOTSTRAP-PACKAGE-INPUTS.json',data=(json.dumps(inputs,ensure_ascii=False,indent=2)+'\n').encode())
    return {'entries':entries,'electron':electron,'electronSha256':artifact['sha256'],'base':base,'bundle':bundle,'links':links,'inputs':inputs,'sourceRevision':revision,'sourceSnapshotSha256':hashlib.sha256(source).hexdigest(),'rebuildProvenance':provenance}

def stream(plan,sink,timestamp):
    if sha256(plan['electron'])!=plan['electronSha256']:raise ValueError('Electron cache changed')
    rows=[]
    with zipfile.ZipFile(plan['electron']) as original,zipfile.ZipFile(sink,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=6) as output:
        for e in plan['entries']:
            source=io.BytesIO(e.data) if e.data is not None else e.file.open('rb') if e.file is not None else original.open(e.electron_member)
            h=hashlib.sha256();size=0
            with source,output.open(zip_info(e.name,e.mode,timestamp),'w',force_zip64=True) as target:
                while b:=source.read(CHUNK):
                    size+=len(b)
                    if size>e.size:raise ValueError('Package input grew')
                    h.update(b);target.write(b)
            digest=h.hexdigest()
            if size!=e.size or e.digest and e.digest!=digest:raise ValueError('Package input changed: '+e.name)
            rows.append({'path':e.name,'bytes':size,'sha256':digest,'mode':e.mode})
    return rows

def verify(file,rows,bundle,target):
    with zipfile.ZipFile(file) as archive:
        if archive.testzip():raise ValueError('ZIP CRC error')
        if len(archive.infolist())!=len(rows):raise ValueError('Unexpected ZIP entries')
        expected={r['path']:r for r in rows};links={}
        if len(expected)!=len(rows) or len({r['path'].casefold() for r in rows})!=len(rows):raise ValueError('Duplicate receipt entries')
        archive_names=[i.filename.casefold() for i in archive.infolist()]
        if len(set(archive_names))!=len(archive_names):raise ValueError('Duplicate archive entries')
        for info in archive.infolist():
            safe(info.filename);row=expected.get(info.filename)
            if row is None or info.file_size!=row['bytes'] or (info.external_attr>>16)&0xffff!=row['mode']:raise ValueError('ZIP entry metadata mismatch')
            h=hashlib.sha256()
            with archive.open(info) as stream:
                while b:=stream.read(CHUNK):h.update(b)
            if h.hexdigest()!=row['sha256']:raise ValueError('ZIP entry SHA mismatch')
            if stat.S_ISLNK(row['mode']):links[info.filename]=archive.read(info).decode('utf-8')
        for n,t in links.items():resolve_link(n,t,set(expected),links)
        executable=bundle+'Contents/MacOS/Electron'
        with archive.open(executable) as handle:arch=native_architecture(handle.read(8192))
        if target.split('-')[1] not in arch or not expected[executable]['mode']&0o111:raise ValueError('Wrong Mac Electron architecture or executable mode')
        if len(links)<1:raise ValueError('Mac framework links lost')
        base=PurePosixPath(bundle.rstrip('/')).parent.as_posix()+'/'
        marker=base+'BelkaAvatarCam/belka-portable.json'
        if marker not in expected or base+'belka-portable.json' in expected:raise ValueError('Missing explicit Finder install destination marker')
        if json.loads(archive.read(marker))!={'schemaVersion':1,'kind':'belka-portable','dataDirectory':'data'}:raise ValueError('Invalid portable install marker')
        if any(n.startswith(base+'BelkaAvatarCam/data/') for n in expected):raise ValueError('Candidate must never contain user data')
    return {'crc':'PASS','allEntrySHA256':'PASS','macElectronArchitecture':'PASS','relativeSymlinks':'PASS','symlinkCount':len(links),'macOSExecution':'NOT_RUN','Gatekeeper':'NOT_RUN','Webex':'NOT_RUN'}

def package(target,shared,check_only):
    now=dt.datetime.now(dt.timezone.utc);stamp=now.strftime('%Y%m%dT%H%M%SZ');timestamp=(now.year,now.month,now.day,now.hour,now.minute,now.second)
    plan=make_plan(target,shared,timestamp);counter=Sink(LIMIT);rows=stream(plan,counter,timestamp)
    print(json.dumps({'status':'DRY-PASS','target':target,'zipBytes':counter.count,'expandedBytes':sum(r['bytes'] for r in rows),'symlinkCount':len(plan['links']),'firstUse':plan['inputs']['runtimeSizes'],'downloadsPerformed':0}))
    if check_only:return
    release=ROOT/'release';release.mkdir(exist_ok=True);normal(release)
    current=release_usage(release)
    if current+counter.count+2*1024*1024>RELEASE_LIMIT:raise ValueError('Mac worktree release exceeds 1.2 GB')
    label='macOS-Apple-arm64' if target=='darwin-arm64' else 'macOS-Intel-x64'
    rebuild_label=plan['inputs']['historicalRebuild']['label']
    name=f'belka-avatar-cam-{plan["inputs"]["version"]}-{rebuild_label}-{plan["inputs"]["buildIdentity"]["buildHash"]}-{label}-candidate.zip';final=release/name;partial=final.with_suffix('.zip.partial');receipt_file=final.with_suffix('.receipt.json')
    if final.exists() or partial.exists() or receipt_file.exists():raise ValueError('Refusing to overwrite candidate or receipt')
    with partial.open('xb') as destination:
        actual=Sink(LIMIT,destination);final_rows=stream(plan,actual,timestamp);destination.flush();os.fsync(destination.fileno())
    if actual.count!=counter.count or rows!=final_rows or current_identity()!=plan['inputs']['buildIdentity']:raise ValueError('Sources changed after dry pass; preserve partial and rebuild')
    snapshot=next(e.data for e in plan['entries'] if e.name==plan['base']+'BelkaAvatarCam/SOURCE-CODE.zip')
    if rebuild_provenance_bytes(ROOT,plan['inputs']['buildIdentity'],source_zip=snapshot)!=plan['rebuildProvenance']:raise ValueError('Historical provenance changed; preserve partial and rebuild')
    checks=verify(partial,rows,plan['bundle'],target);partial.rename(final)
    receipt={**plan['inputs'],'file':name,'bytes':final.stat().st_size,'sha256':sha256(final),'createdUtc':stamp,'files':rows,'structuralChecks':checks,'sourceRevision':plan['sourceRevision'],'sourceSnapshotSha256':plan['sourceSnapshotSha256'],'gatekeeperActivationAndMLAcceptance':'PENDING real Mac verification; candidate is not a validated Mac release'}
    with receipt_file.open('x',encoding='utf-8',newline='\n') as output:output.write(json.dumps(receipt,ensure_ascii=False,indent=2)+'\n')
    print(json.dumps({'status':'CANDIDATE-PACKAGED-NOT-MAC-VALIDATED','file':final.name,'bytes':receipt['bytes'],'sha256':receipt['sha256']}))

def release_usage(release):
    """Count all platform subfolders; a prior package is not invisible after being organized."""
    total=0;stack=[normal(release)]
    while stack:
        folder=stack.pop()
        for item in folder.iterdir():
            item=normal(item)
            if item.is_dir():stack.append(item)
            elif item.is_file():total+=item.stat().st_size
            else:raise ValueError('Unknown release storage entry')
    return total

def main():
    ap=argparse.ArgumentParser(description=__doc__);ap.add_argument('--target',required=True,choices=['darwin-arm64','darwin-x64']);ap.add_argument('--shared-root',type=Path,required=True);ap.add_argument('--check-inputs',action='store_true');args=ap.parse_args();package(args.target,normal(args.shared_root),args.check_inputs)
if __name__=='__main__':main()
