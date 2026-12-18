"""Assemble portable review packages without running foreign-platform native code.

Electron ZIP entries are copied with their UNIX modes and symbolic links intact.
Python/wheels are pinned by package-artifacts.json; no end-user Python/pip needed.
"""
from __future__ import annotations
import argparse
import copy
import datetime as dt
import hashlib
import io
import json
import os
from pathlib import Path, PurePosixPath
import plistlib
import shutil
import stat
import struct
import subprocess
import sys
import tarfile
import time
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / '.cache' / 'package-downloads'
RELEASE = ROOT / 'release'
MANIFEST = json.loads((ROOT / 'tools/package-artifacts.json').read_text(encoding='utf-8'))
MODELS = {
    'face_landmarker.task': ('64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff', 3758596),
    'selfie_multiclass_256x256.tflite': ('c6748b1253a99067ef71f7e26ca71096cd449baefa8f101900ea23016507e0e0', 16371837),
}


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open('rb') as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b''):
            digest.update(block)
    return digest.hexdigest()


def safe_name(name: str) -> str:
    path = PurePosixPath(name)
    if not name or '\\' in name or '\x00' in name or path.is_absolute() or '..' in path.parts or ':' in path.parts[0]:
        raise ValueError(f'Unsafe archive member: {name!r}')
    return str(path)


def download(artifact: dict) -> Path:
    CACHE.mkdir(parents=True, exist_ok=True)
    name = artifact['name']
    if safe_name(name) != name or '/' in name:
        raise ValueError('Artifact filename must be a single basename')
    target = CACHE / name
    if target.exists():
        if target.stat().st_size != artifact['size'] or sha256(target) != artifact['sha256']:
            raise ValueError(f'Cached download is corrupt; preserve/check it before retrying: {target}')
        print(f'Verified cache: {name}', flush=True)
        return target
    pending = target.with_name(target.name + '.download')
    error = None
    for attempt in range(1, 4):
        try:
            print(f'Downloading ({attempt}/3): {name}', flush=True)
            request = urllib.request.Request(artifact['url'], headers={'User-Agent': 'belka-avatar-cam-reproducible-packager/1'})
            digest, length = hashlib.sha256(), 0
            with urllib.request.urlopen(request, timeout=120) as source, pending.open('wb') as output:
                while block := source.read(1024 * 1024):
                    length += len(block)
                    if length > artifact['size']:
                        raise ValueError('Download exceeds pinned size')
                    digest.update(block)
                    output.write(block)
            if length != artifact['size'] or digest.hexdigest() != artifact['sha256']:
                raise ValueError(f'Download integrity mismatch for {name}')
            pending.replace(target)
            print(f'Verified SHA-256: {name}', flush=True)
            return target
        except Exception as caught:
            error = caught
            if attempt < 3:
                time.sleep(attempt)
    raise RuntimeError(f'Cannot download {name}: {error}') from error


def wheel_members(path: Path):
    with zipfile.ZipFile(path) as archive:
        for info in archive.infolist():
            name = safe_name(info.filename)
            if '.data/' in name:
                prefix, name = name.split('.data/', 1)
                section, _, name = name.partition('/')
                if section not in ('purelib', 'platlib'):
                    raise ValueError(f'Unexpected wheel installation scheme: {prefix}.data/{section}')
            if not info.is_dir():
                yield name, archive.read(info), (info.external_attr >> 16) & 0xFFFF


def prepare_runtime(target: str) -> Path:
    """Developer native test runtime; distribution itself is assembled directly into ZIP."""
    if target != 'win32-x64' or sys.platform != 'win32':
        raise ValueError('--prepare-runtime currently supports the Windows x64 developer host only')
    spec = MANIFEST['targets'][target]
    base = ROOT / 'local-data/runtime' / target
    base.mkdir(parents=True, exist_ok=True)
    with tarfile.open(download(spec['python']), 'r:gz') as archive:
        for member in archive:
            name = safe_name(member.name)
            if not name.startswith('python/') and name != 'python':
                raise ValueError('Python archive has an unexpected root')
            destination = base.joinpath(*PurePosixPath(name).parts)
            if member.isdir():
                destination.mkdir(parents=True, exist_ok=True)
            elif member.isfile() or member.islnk():
                destination.parent.mkdir(parents=True, exist_ok=True)
                source = archive.extractfile(member)
                if source is None:
                    raise ValueError('Python file has no data')
                with source, destination.open('wb') as output:
                    shutil.copyfileobj(source, output)
            else:
                raise ValueError(f'Unexpected link/special file in Windows Python runtime: {name}')
    site = base / 'python/Lib/site-packages'
    for artifact in spec['wheels']:
        for name, data, mode in wheel_members(download(artifact)):
            destination = site.joinpath(*PurePosixPath(name).parts)
            destination.parent.mkdir(parents=True, exist_ok=True)
            destination.write_bytes(data)
    receipt = {'target': target, 'python': MANIFEST['python_version'], 'artifacts': [spec['python'], *spec['wheels']]}
    (base / 'RUNTIME-RECEIPT.json').write_text(json.dumps(receipt, indent=2) + '\n', encoding='utf-8')
    print(f'Prepared native test runtime: {base / "python/python.exe"}', flush=True)
    return base


def zip_info(name: str, mode: int = 0o100644, timestamp=None) -> zipfile.ZipInfo:
    info = zipfile.ZipInfo(name, timestamp or (2026, 12, 4, 0, 0, 0))
    info.create_system = 3
    info.external_attr = mode << 16
    if stat.S_ISDIR(mode):
        info.external_attr |= 0x10
    info.compress_type = zipfile.ZIP_DEFLATED
    return info


def source_snapshot(timestamp) -> tuple[bytes, str, str]:
    files = subprocess.check_output(['git', 'ls-files', '--cached', '--others', '--exclude-standard', '-z'], cwd=ROOT)
    revision = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip()
    status = subprocess.check_output(['git', 'status', '--short'], cwd=ROOT, text=True)
    output = io.BytesIO()
    with zipfile.ZipFile(output, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
        for raw in sorted(set(files.split(b'\0'))):
            if not raw:
                continue
            name = safe_name(raw.decode('utf-8'))
            path = ROOT.joinpath(*PurePosixPath(name).parts)
            if path.is_symlink():
                raise ValueError(f'Source snapshot refuses symlinks: {name}')
            if path.is_file():
                archive.writestr(zip_info(name, timestamp=timestamp), path.read_bytes())
    return output.getvalue(), revision, status


def native_architecture(data: bytes) -> set[str]:
    if data[:2] == b'MZ':
        offset = struct.unpack_from('<I', data, 60)[0]
        if data[offset:offset + 4] != b'PE\0\0':
            raise ValueError('Invalid PE binary')
        return { {0x8664: 'x64', 0xAA64: 'arm64'}.get(struct.unpack_from('<H', data, offset + 4)[0], 'unknown') }
    magic = data[:4]
    cpu_name = lambda cpu: {0x01000007: 'x64', 0x0100000C: 'arm64'}.get(cpu, 'unknown')
    if magic in (b'\xcf\xfa\xed\xfe', b'\xce\xfa\xed\xfe'):
        return {cpu_name(struct.unpack_from('<I', data, 4)[0])}
    if magic in (b'\xfe\xed\xfa\xcf', b'\xfe\xed\xfa\xce'):
        return {cpu_name(struct.unpack_from('>I', data, 4)[0])}
    if magic in (b'\xca\xfe\xba\xbe', b'\xca\xfe\xba\xbf'):
        count = struct.unpack_from('>I', data, 4)[0]
        stride = 32 if magic[-1] == 0xBF else 20
        return {cpu_name(struct.unpack_from('>I', data, 8 + index * stride)[0]) for index in range(count)}
    raise ValueError('Unknown native binary format')


def package(target: str, stamp: str, timestamp, source: bytes, revision: str, status: str) -> dict:
    spec = MANIFEST['targets'][target]
    app = json.loads((ROOT / 'package.json').read_text(encoding='utf-8'))
    name = f'belka-avatar-cam-{app["version"]}-{stamp}-{target}'
    RELEASE.mkdir(parents=True, exist_ok=True)
    final = RELEASE / (name + '.zip')
    if final.exists():
        raise ValueError(f'Refusing to overwrite a delivery: {final}')
    pending = final.with_suffix('.zip.partial')
    base = f'Belka Avatar Cam-{target}/'
    mac = target.startswith('darwin-')
    bundle = base + 'Belka Avatar Cam.app/' if mac else base
    resources = bundle + 'Contents/Resources/' if mac else base + 'resources/'
    site = resources + ('python/lib/python3.11/site-packages/' if mac else 'python/Lib/site-packages/')
    entry = bundle + 'Contents/MacOS/Electron' if mac else base + 'Belka Avatar Cam.exe'
    python_entry = resources + ('python/bin/python3.11' if mac else 'python/python.exe')
    archive_names = set()
    min_macos = None

    with zipfile.ZipFile(pending, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=6, allowZip64=True) as output:
        def add(name: str, data: bytes, mode=0o100644):
            safe_name(name)
            if name in archive_names:
                raise ValueError(f'Duplicate package member: {name}')
            archive_names.add(name)
            output.writestr(zip_info(name, mode, timestamp), data)

        with zipfile.ZipFile(download(spec['electron'])) as electron:
            for info in electron.infolist():
                safe_name(info.filename)
                if info.filename.endswith('/resources/default_app.asar') or info.filename == 'resources/default_app.asar':
                    continue
                if mac and info.filename.startswith('Electron.app/Contents/_CodeSignature/'):
                    continue  # app resources change; do not preserve an invalid outer resource signature
                target_name = base + info.filename
                if mac and info.filename.startswith('Electron.app/'):
                    target_name = bundle + info.filename[len('Electron.app/'):]
                elif not mac and info.filename == 'electron.exe':
                    target_name = entry
                if mac and info.filename == 'Electron.app/Contents/Info.plist':
                    plist = plistlib.loads(electron.read(info))
                    min_macos = plist.get('LSMinimumSystemVersion')
                    plist.update(CFBundleName='Belka Avatar Cam', CFBundleDisplayName='Belka Avatar Cam', CFBundleIdentifier='tw.belka.avatar-cam', CFBundleShortVersionString=app['version'].split('-')[0], CFBundleVersion=app['version'].split('-')[0])
                    add(target_name, plistlib.dumps(plist))
                    continue
                if target_name in archive_names:
                    raise ValueError('Duplicate Electron entry')
                archive_names.add(target_name)
                renamed = copy.copy(info)
                renamed.filename = target_name
                with electron.open(info) as source_stream, output.open(renamed, 'w', force_zip64=True) as destination:
                    shutil.copyfileobj(source_stream, destination, 1024 * 1024)

        with tarfile.open(download(spec['python']), 'r:gz') as python:
            for member in python:
                python_name = safe_name(member.name)
                if python_name != 'python' and not python_name.startswith('python/'):
                    raise ValueError('Python archive has unexpected root')
                target_name = resources + python_name
                if member.isdir():
                    if not target_name.endswith('/'):
                        target_name += '/'
                    add(target_name, b'', stat.S_IFDIR | member.mode)
                elif member.issym():
                    if PurePosixPath(member.linkname).is_absolute():
                        raise ValueError('Absolute Python symlink is not relocatable')
                    logical = PurePosixPath(python_name).parent
                    for part in PurePosixPath(member.linkname).parts:
                        logical = logical.parent if part == '..' else logical / part
                    if logical.parts[0] != 'python':
                        raise ValueError('Python symlink escapes its runtime')
                    add(target_name, member.linkname.encode('utf-8'), stat.S_IFLNK | member.mode)
                elif member.isfile() or member.islnk():
                    stream = python.extractfile(member)
                    if stream is None:
                        raise ValueError('Python member has no data')
                    with stream:
                        add(target_name, stream.read(), stat.S_IFREG | member.mode)
                else:
                    raise ValueError('Unsupported Python special file')
        for artifact in spec['wheels']:
            for relative, data, mode in wheel_members(download(artifact)):
                add(site + relative, data, mode or 0o100644)

        runtime_package = {key: app[key] for key in ('name', 'version', 'description', 'main', 'private')}
        add(resources + 'app/package.json', (json.dumps(runtime_package, ensure_ascii=False, indent=2) + '\n').encode())
        for path in sorted((ROOT / 'dist').rglob('*')):
            if path.is_file():
                add(resources + 'app/dist/' + path.relative_to(ROOT / 'dist').as_posix(), path.read_bytes())
        for filename in ('virtualcam_helper.py', 'frame_protocol.py'):
            add(resources + 'virtualcam/' + filename, (ROOT / 'helpers/virtualcam' / filename).read_bytes())
        for filename, (expected, size) in MODELS.items():
            path = ROOT / 'local-data/models' / filename
            if path.stat().st_size != size or sha256(path) != expected:
                raise ValueError(f'Prepared model integrity check failed: {filename}')
            add(resources + 'models/' + filename, path.read_bytes())
        add(base + 'SOURCE-CODE.zip', source)
        add(resources + 'licenses/BUILD-SOURCE-REVISION.txt', f'Base revision: {revision}\nWorking changes included in SOURCE-CODE.zip:\n{status}'.encode())
        for artifact in MANIFEST['sources']:
            add(resources + 'licenses/sources/' + artifact['name'], download(artifact).read_bytes())
        # Keep notices for bundled npm modules, including transitive modules and development tools.
        modules = ROOT / 'node_modules'
        packages = [p for p in modules.iterdir() if p.is_dir() and not p.name.startswith('.')]
        packages = [child for path in packages for child in (list(path.iterdir()) if path.name.startswith('@') else [path]) if child.is_dir()]
        for dependency in packages:
            for path in dependency.iterdir():
                if path.is_file() and path.name.lower().startswith(('license', 'licence', 'copying', 'notice')):
                    add(resources + 'licenses/npm/' + dependency.relative_to(modules).as_posix() + '/' + path.name, path.read_bytes())
        for filename in ('platform-setup.md', 'dependencies.md'):
            add(base + filename, (ROOT / 'docs' / filename).read_bytes())
        add(base + 'START-HERE.txt', ('Belka Avatar Cam 開發測試版\n\n解壓縮整個資料夾後，開啟 Belka Avatar Cam' + ('.app' if mac else '.exe') + '。\n照片、素材及設定保留在本機；使用者不必安裝 Node.js 或 Python。\n第一次使用虛擬鏡頭，請依 platform-setup.md 完成 OBS 官方元件設定。\n' + ('Mac 套件未簽章／公證且未在 Mac 真機驗證；系統是否允許啟動須由本人依系統提示判斷。\n' if mac else '') + '跨平台功能與 會議軟體 接收以實測紀錄為準。\n').encode('utf-8'))
        add(resources + 'PACKAGE-INPUTS.json', json.dumps({'target': target, 'versions': {key: value for key, value in MANIFEST.items() if key.endswith('_version')}, 'inputs': [spec['electron'], spec['python'], *spec['wheels'], *MANIFEST['sources']], 'models': MODELS}, indent=2).encode())

    with zipfile.ZipFile(pending) as archive:
        corrupt = archive.testzip()
        if corrupt:
            raise ValueError(f'Package CRC failure: {corrupt}')
        for binary in (entry, python_entry):
            with archive.open(binary) as handle:
                architectures = native_architecture(handle.read(8192))
            if target.split('-')[1] not in architectures:
                raise ValueError(f'Wrong native architecture for {binary}: {architectures}')
        native_wheels = [info for info in archive.infolist() if '/site-packages/pyvirtualcam/' in info.filename and info.filename.endswith(('.pyd', '.so'))]
        if not native_wheels:
            raise ValueError('Missing pyvirtualcam native module')
        for info in native_wheels:
            with archive.open(info) as handle:
                if target.split('-')[1] not in native_architecture(handle.read(8192)):
                    raise ValueError('pyvirtualcam wheel architecture mismatch')
        symlinks = sum(stat.S_ISLNK(info.external_attr >> 16) for info in archive.infolist())
        if mac and symlinks == 0:
            raise ValueError('Mac bundle lost its symbolic links')
    pending.replace(final)
    receipt = {'file': final.name, 'sha256': sha256(final), 'bytes': final.stat().st_size, 'target': target, 'baseRevision': revision, 'sourceSnapshotSha256': hashlib.sha256(source).hexdigest(), 'createdUtc': stamp, 'signedByProject': False, 'notarized': False, 'macMinimumSystemVersion': min_macos, 'structuralChecks': {'crc': 'pass', 'electronArchitecture': 'pass', 'pythonArchitecture': 'pass', 'pyvirtualcamArchitecture': 'pass', 'symlinkCount': symlinks}, 'realOS': 'pending', 'meetingApp': 'pending'}
    final.with_suffix('.receipt.json').write_text(json.dumps(receipt, indent=2) + '\n', encoding='utf-8')
    final.with_suffix('.sha256').write_text(f'{receipt["sha256"]}  {final.name}\n', encoding='utf-8')
    print(f'Packaged: {final} ({receipt["bytes"]} bytes)', flush=True)
    return receipt


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--target', choices=[*MANIFEST['targets'], 'all'], default='all')
    parser.add_argument('--download-only', action='store_true')
    parser.add_argument('--prepare-runtime', action='store_true')
    args = parser.parse_args()
    targets = list(MANIFEST['targets']) if args.target == 'all' else [args.target]
    if args.prepare_runtime:
        if len(targets) != 1:
            parser.error('--prepare-runtime requires --target win32-x64')
        prepare_runtime(targets[0])
        return
    if args.download_only:
        for artifact in MANIFEST['sources']:
            download(artifact)
        for target in targets:
            spec = MANIFEST['targets'][target]
            for artifact in (spec['electron'], spec['python'], *spec['wheels']):
                download(artifact)
        return
    for path in ('dist/main.cjs', 'dist/preload.cjs', 'dist/renderer/index.html'):
        if not (ROOT / path).is_file():
            raise ValueError(f'Missing build output: {path}; run npm run build first')
    now = dt.datetime.fromtimestamp(int(os.environ['SOURCE_DATE_EPOCH']), tz=dt.timezone.utc) if os.environ.get('SOURCE_DATE_EPOCH') else dt.datetime.now(tz=dt.timezone.utc)
    stamp, timestamp = now.strftime('%Y%m%dT%H%M%SZ'), (max(1980, now.year), now.month, now.day, now.hour, now.minute, now.second)
    source, revision, status = source_snapshot(timestamp)
    receipts = [package(target, stamp, timestamp, source, revision, status) for target in targets]
    (RELEASE / f'DELIVERY-{stamp}.json').write_text(json.dumps({'packages': receipts}, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        print(f'Packaging failed: {error}', file=sys.stderr, flush=True)
        raise