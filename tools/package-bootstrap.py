"""Windows dev.6 bootstrap package: cached inputs, streamed ZIP, no embedded Python runtime or neural models.

A dry compression pass measures the exact archive before any ZIP is written.
The app remains below its delivery budget; first-use public downloads are disclosed
separately and do not count as a reduction of the complete first-use download.
"""
from __future__ import annotations
import argparse
import copy
import datetime as dt
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path, PurePosixPath
import re
import stat
import sys
import zipfile
from dataclasses import dataclass
sys.dont_write_bytecode = True
from package import ROOT, RELEASE, CACHE, MANIFEST, MODELS, native_architecture, safe_name, sha256, source_snapshot, zip_info
from publication_inputs import publication_notice_inputs
from historical_rebuild import rebuild_provenance_bytes

TARGET = 'win32-x64'
VERSION = '0.1.0-dev.6'
BOOTSTRAP_MANIFEST = ROOT / 'tools/runtime-bootstrap/runtime-manifest-win32-x64.json'
RECEIPT_RESERVE = 2 * 1024 * 1024
CHUNK = 1024 * 1024
_NATIVE_SPEC = importlib.util.spec_from_file_location('belka_bootstrap_native_inputs', ROOT / 'tools/package-native.py')
_NATIVE = importlib.util.module_from_spec(_NATIVE_SPEC)
sys.modules[_NATIVE_SPEC.name] = _NATIVE
_NATIVE_SPEC.loader.exec_module(_NATIVE)  # Definitions only; motion_inputs is never called.

class BudgetError(ValueError):
    pass

def safe_relative(value: str) -> str:
    if not isinstance(value, str) or not value or len(value) > 220 or safe_name(value) != value:
        raise ValueError('Unsafe package input path')
    if re.search(r'[\\<>:"|?*\x00-\x1f]', value):
        raise ValueError('Unsafe Windows package path: ' + value)
    for part in value.split('/'):
        if not part or part in ('.', '..') or part.endswith(('.', ' ')) or re.match(r'(?i)^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)', part):
            raise ValueError('Unsafe Windows package path: ' + value)
    return value

def normal_path(value: Path, must_exist=True) -> Path:
    """Refuse reparse traversal, including a linked ancestor; never follow it."""
    absolute = Path(os.path.abspath(value))
    cursor = Path(absolute.anchor)
    for part in absolute.parts[1:]:
        cursor /= part
        try:
            info = cursor.lstat()
        except FileNotFoundError:
            if must_exist:
                raise ValueError('Missing package input: ' + str(cursor))
            continue
        if stat.S_ISLNK(info.st_mode) or getattr(info, 'st_file_attributes', 0) & 0x400:
            raise ValueError('Reparse package paths are forbidden: ' + str(cursor))
    return absolute

def repo_file(relative: str, expected_size=None, expected_sha=None) -> Path:
    relative = safe_relative(relative)
    file = normal_path(ROOT.joinpath(*PurePosixPath(relative).parts))
    if not file.is_file():
        raise ValueError('Expected a regular input file: ' + relative)
    if expected_size is not None and (type(expected_size) is not int or file.stat().st_size != expected_size):
        raise ValueError('Input size mismatch: ' + relative)
    if expected_sha is not None and (not isinstance(expected_sha, str) or not re.fullmatch(r'[0-9a-f]{64}', expected_sha) or sha256(file) != expected_sha):
        raise ValueError('Input SHA-256 mismatch: ' + relative)
    return file

def cached(artifact: dict) -> Path:
    name = safe_relative(artifact['name'])
    if '/' in name:
        raise ValueError('Cached artifact must use one filename')
    file = normal_path(CACHE / name)
    if not file.is_file() or file.stat().st_size != artifact['size'] or sha256(file) != artifact['sha256']:
        raise ValueError('Missing or changed fixed cache input; packaging never downloads: ' + name)
    return file

def load_budget() -> dict:
    text = repo_file('tools/release-budget.mjs').read_text(encoding='utf-8')
    def literal(name):
        found = re.search(r'export\s+const\s+' + name + r'\s*=\s*([0-9][0-9_]*)\s*;', text)
        if not found:
            raise ValueError('Release budget must expose fixed integer literals')
        return int(found.group(1).replace('_', ''))
    delivery, release = literal('MAX_DELIVERY_BYTES'), literal('MAX_RELEASE_BYTES')
    if not 0 < delivery <= 200_000_000 or not delivery <= release <= 1_200_000_000:
        raise BudgetError('Bootstrap package refuses a relaxed 200 MB / 1.2 GB budget')
    return {'maxDeliveryBytes': delivery, 'maxReleaseBytes': release}

def release_bytes() -> int:
    root = normal_path(RELEASE, must_exist=False)
    if not root.exists():
        return 0
    total = 0
    pending = [root]
    while pending:
        folder = pending.pop()
        for file in folder.iterdir():
            normal_path(file)
            if file.is_dir():
                pending.append(file)
            elif file.is_file():
                total += file.stat().st_size
            else:
                raise ValueError('Unknown release entry; preserve it and inspect')
    return total

def assert_budget(proposed: int, existing: int, policy: dict, reserve=RECEIPT_RESERVE):
    if type(proposed) is not int or proposed < 0 or proposed > policy['maxDeliveryBytes']:
        raise BudgetError('ZIP exceeds the 200 MB download budget; no delivery was created')
    if existing + proposed + reserve > policy['maxReleaseBytes']:
        raise BudgetError('Release would exceed 1.2 GB; existing artifacts are preserved')
    return {'existingBytes': existing, 'zipBytes': proposed, 'receiptReserveBytes': reserve, **policy}

class CountedSink:
    """Identical non-seekable ZIP layout for estimate and real streamed output."""
    def __init__(self, limit: int, destination=None):
        self.limit, self.destination, self.count = limit, destination, 0
    def tell(self):
        return self.count
    def seek(self, *_):
        raise OSError('Streaming output is not seekable')
    def write(self, data):
        if self.count + len(data) > self.limit:
            raise BudgetError('Compressed archive exceeds the available download/storage budget')
        if self.destination is not None:
            done = self.destination.write(data)
            if done != len(data):
                raise OSError('Incomplete ZIP write')
        self.count += len(data)
        return len(data)
    def flush(self):
        if self.destination is not None:
            self.destination.flush()

@dataclass
class Entry:
    name: str
    data: bytes | None = None
    file: Path | None = None
    electron_member: str | None = None
    mode: int = 0o100644
    size: int = 0
    expected_sha: str | None = None

def validate_native():
    folder, names, receipt = _NATIVE.native_inputs(TARGET)
    resources = receipt.get('buildProvenance', {}).get('staticAudit', {}).get('installerResources', [])
    resource_map = {row.get('name'): row for row in resources}
    for name, kind, resource in [
        ('BelkaAvatarCamBroker.exe', 'broker', 'BelkaAvatarCam.Embedded.Broker'),
        ('BelkaAvatarCamSource.dll', 'source', 'BelkaAvatarCam.Embedded.Source'),
    ]:
        file = normal_path(folder / name)
        row = resource_map.get(resource)
        if receipt.get(kind + 'Name') != name or receipt.get(kind + 'Bytes') != file.stat().st_size or not row or row.get('bytes') != file.stat().st_size or row.get('sha256') != receipt.get(kind + 'Sha256'):
            raise ValueError('Native installer resource audit is not bound to the packaged payload')
    manifest_file = normal_path(folder / 'camera-installer-manifest.json')
    manifest_bytes = manifest_file.read_bytes()
    if json.loads(manifest_bytes.decode('utf-8-sig')) != receipt:
        raise ValueError('Native binding manifest changed while validating inputs')
    return folder, names, receipt, hashlib.sha256(manifest_bytes).hexdigest()

def require_pin(row):
    if type(row.get('size')) is not int or not 0 <= row['size'] <= 16 * 1024 * 1024 or not isinstance(row.get('sha256'), str) or not re.fullmatch(r'[0-9a-f]{64}', row['sha256']):
        raise ValueError('Bootstrap installer/asset must have a bounded size and exact SHA-256')

def bootstrap_inputs():
    manifest_file = repo_file(BOOTSTRAP_MANIFEST.relative_to(ROOT).as_posix())
    if manifest_file.stat().st_size > 4 * 1024 * 1024:
        raise ValueError('Bootstrap manifest is excessive')
    manifest_bytes = manifest_file.read_bytes()
    manifest = json.loads(manifest_bytes.decode('utf-8-sig'))
    manifest_sha = hashlib.sha256(manifest_bytes).hexdigest()
    if manifest.get('schemaVersion') != 1 or manifest.get('target') != TARGET:
        raise ValueError('Unsupported bootstrap manifest version or target')
    sizes = manifest.get('sizes', {})
    for key in ('totalDownloadBytes', 'expandedBytes', 'peakDiskBytes'):
        if type(sizes.get(key)) is not int or sizes[key] <= 0:
            raise ValueError('Bootstrap manifest must disclose positive sizes.' + key)
    if sizes.get('downloadBytes', sizes['totalDownloadBytes']) != sizes['totalDownloadBytes'] or sizes['peakDiskBytes'] < sizes['expandedBytes'] + sizes['totalDownloadBytes']:
        raise ValueError('Bootstrap download/disk disclosure fields disagree')
    if not isinstance(manifest.get('wheels'), list) or not manifest['wheels'] or not isinstance(manifest.get('models'), list) or len(manifest['models']) != 5:
        raise ValueError('Bootstrap must declare CPU wheels and all five human models')
    downloads = [manifest.get('python'), *manifest['wheels'], *manifest['models']]
    if not downloads or any(not isinstance(row, dict) or type(row.get('size')) is not int or row['size'] <= 0 or not re.fullmatch(r'[0-9a-f]{64}', str(row.get('sha256', ''))) or not str(row.get('url', '')).startswith('https://') for row in downloads):
        raise ValueError('Every first-use download must have a fixed public HTTPS URL, size and SHA-256')
    if sum(row['size'] for row in downloads) != sizes['totalDownloadBytes']:
        raise ValueError('First-use download total must include all CPython, wheel and model bytes')
    installer = manifest.get('installer')
    if not isinstance(installer, dict) or installer.get('input') != 'tools/runtime-bootstrap/installer.py' or installer.get('bundlePath') != 'installer.py':
        raise ValueError('Missing fixed installer.py bootstrap binding')
    require_pin(installer)
    files = [('runtime-manifest-win32-x64.json', manifest_file, manifest_sha)]
    files.append(('installer.py', repo_file(installer['input'], installer['size'], installer['sha256']), installer['sha256']))
    seen = {'runtime-manifest-win32-x64.json', 'installer.py'}
    rows = manifest.get('bundledFiles')
    if not isinstance(rows, list) or not rows or len(rows) > 512:
        raise ValueError('Missing declared bootstrap source/worker/license/CRT assets')
    for row in rows:
        member = safe_relative(row.get('bundlePath', ''))
        safe_relative(row.get('targetPath', ''))
        if not member.startswith('assets/') or member.lower() in seen or row.get('phase') not in ('bootstrap', 'install'):
            raise ValueError('Invalid bootstrap asset declaration')
        if member.lower().endswith(('.exe', '.pth', '.pt', '.onnx', '.safetensors', '.whl', '.zip', '.tar.gz')):
            raise ValueError('Interpreters, neural weights and archives cannot be embedded in the bootstrap app')
        require_pin(row)
        seen.add(member.lower())
        files.append((member, repo_file(row['input'], row['size'], row['sha256']), row['sha256']))
    if sum(file.stat().st_size for _, file, _ in files) > 32 * 1024 * 1024:
        raise ValueError('Bootstrap assets unexpectedly exceed 32 MiB')
    return manifest, manifest_file, files


def cuda_bootstrap_inputs(cpu, cpu_files):
    """Package only the CUDA catalog/entrypoint; common pinned assets appear once."""
    file = repo_file('tools/runtime-bootstrap/runtime-manifest-win32-x64-cuda.json')
    if file.stat().st_size > 4 * 1024 * 1024:
        raise ValueError('CUDA manifest is excessive')
    raw = file.read_bytes()
    manifest = json.loads(raw.decode('utf-8-sig'))
    if manifest.get('schemaVersion') != 1 or manifest.get('target') != TARGET or manifest.get('modeExpected') != {'device': 'cuda', 'torchCudaBuild': '11.8'}:
        raise ValueError('Unsupported CUDA profile')
    sizes = manifest.get('sizes', {})
    artifacts = [manifest.get('python'), *manifest.get('wheels', []), *manifest.get('models', [])]
    if any(not isinstance(row, dict) or type(row.get('size')) is not int or row['size'] <= 0 or not re.fullmatch(r'[0-9a-f]{64}', str(row.get('sha256', ''))) or not str(row.get('url', '')).startswith('https://') for row in artifacts):
        raise ValueError('Every CUDA artifact requires a public HTTPS pin')
    if sizes.get('downloadBytes') != sizes.get('totalDownloadBytes') or sum(row['size'] for row in artifacts) != sizes.get('downloadBytes') or not 0 < sizes.get('expandedBytes', 0) < 8_000_000_000 or not sizes['expandedBytes'] + sizes['downloadBytes'] <= sizes.get('peakDiskBytes', 0) < 10_000_000_000:
        raise ValueError('CUDA download/disk disclosure differs from its fixed artifacts')
    if manifest.get('python') != cpu['python'] or manifest.get('models') != cpu['models'] or manifest.get('baseInstaller') != cpu['installer']:
        raise ValueError('CUDA profile must share the original pinned CPython/models/base installer')
    common = {row['bundlePath']: row for row in cpu['bundledFiles']}
    if not manifest.get('bundledFiles') or any(common.get(row.get('bundlePath')) != row for row in manifest['bundledFiles']):
        raise ValueError('CUDA assets must match the original common payload')
    installer = manifest.get('installer')
    if not isinstance(installer, dict) or installer.get('input') != 'tools/runtime-bootstrap/installer-cuda.py' or installer.get('bundlePath') != 'installer-cuda.py':
        raise ValueError('Missing fixed CUDA entrypoint binding')
    require_pin(installer)
    files = [('runtime-manifest-win32-x64-cuda.json', file, hashlib.sha256(raw).hexdigest()),
             ('installer-cuda.py', repo_file(installer['input'], installer['size'], installer['sha256']), installer['sha256'])]
    if sum(item.stat().st_size for _, item, _ in cpu_files + files) > 32 * 1024 * 1024:
        raise ValueError('Combined bootstrap assets exceed 32 MiB')
    return manifest, files

def build_plan(timestamp):
    app = json.loads(repo_file('package.json').read_text(encoding='utf-8'))
    if app.get('name') != 'belka-avatar-cam' or app.get('version') != VERSION or app.get('main') != 'dist/main.cjs' or app.get('private') is not True:
        raise ValueError('Only the explicitly labelled Windows dev.6 bootstrap app may be packaged')
    build_info_file = repo_file('dist/build-info.json')
    if build_info_file.stat().st_size > 16384:
        raise ValueError('Excessive build identity')
    build_identity = json.loads(build_info_file.read_text(encoding='utf-8'))
    if build_identity.get('schemaVersion') != 1 or build_identity.get('version') != VERSION or not re.fullmatch(r'[0-9a-f]{64}', str(build_identity.get('sourceFingerprint', ''))) or build_identity.get('buildHash') != build_identity['sourceFingerprint'][:12] or build_identity.get('sourceRevision') is not None and not re.fullmatch(r'[0-9a-f]{40}', str(build_identity['sourceRevision'])):
        raise ValueError('Invalid build identity; rebuild the desktop app')
    policy = load_budget()
    native_folder, native_names, native, native_manifest_sha = validate_native()
    bootstrap, bootstrap_file, bootstrap_files = bootstrap_inputs()
    cuda_bootstrap, cuda_files = cuda_bootstrap_inputs(bootstrap, bootstrap_files)
    bootstrap_files += cuda_files
    electron = cached(MANIFEST['targets'][TARGET]['electron'])
    source, revision, status = source_snapshot(timestamp)
    provenance_bytes = rebuild_provenance_bytes(ROOT, build_identity, source)
    provenance = json.loads(provenance_bytes)
    base = 'Belka Avatar Cam-' + TARGET + '/'
    resources = base + 'resources/'
    entries, names = [], set()
    def add(name, data=None, file=None, electron_member=None, mode=0o100644, size=0, expected_sha=None):
        safe_relative(name)
        if name.lower() in names:
            raise ValueError('Duplicate case-insensitive package member: ' + name)
        names.add(name.lower())
        if file is not None:
            normal_path(file)
            size = file.stat().st_size
            actual_sha = sha256(file)
            if expected_sha and actual_sha != expected_sha:
                raise ValueError('Fixed input changed while planning: ' + name)
            expected_sha = expected_sha or actual_sha
        elif data is not None:
            size = len(data)
            expected_sha = hashlib.sha256(data).hexdigest()
        entries.append(Entry(name, data, file, electron_member, mode, size, expected_sha))
    with zipfile.ZipFile(electron) as archive:
        for info in archive.infolist():
            safe_relative(info.filename.rstrip('/'))
            if info.filename == 'resources/default_app.asar' or info.is_dir():
                continue
            mode = (info.external_attr >> 16) & 0xffff
            if mode and not stat.S_ISREG(mode):
                raise ValueError('Windows Electron cache contains a special/link entry')
            add(base + ('Belka Avatar Cam.exe' if info.filename == 'electron.exe' else info.filename),
                electron_member=info.filename, mode=mode or 0o100644, size=info.file_size)
    add(base + 'belka-portable.json', data=(json.dumps({'schemaVersion': 1, 'kind': 'belka-portable', 'dataDirectory': 'data'}, separators=(',', ':')) + '\n').encode())
    app_package = {key: app[key] for key in ('name', 'version', 'description', 'main', 'private')}
    app_package['belkaHistoricalRebuild'] = app['belkaHistoricalRebuild']
    add(resources + 'app/package.json', data=(json.dumps(app_package, ensure_ascii=False, indent=2) + '\n').encode())
    add(resources + 'REBUILD-PROVENANCE.json', data=provenance_bytes)
    dist = normal_path(ROOT / 'dist')
    required = {'main.cjs', 'preload.cjs', 'renderer/renderer.js', 'renderer/index.html', 'renderer/style.css', 'controller-preload.cjs', 'renderer/controller.js', 'renderer/controller.html', 'renderer/controller.css', 'native-motion/native_worker.py', 'native-motion/native_math.py', 'native-motion/speech-motion-v3.json','native-motion/speech-motion-v4.json','native-motion/speech-motion-v4-provenance.json', 'light-motion/light_renderer.py', 'light-motion/component-manifest-win32-x64.json'}
    actual_dist = set()
    pending = [dist]
    while pending:
        folder = pending.pop()
        for file in sorted(folder.iterdir()):
            normal_path(file)
            if file.is_dir():
                pending.append(file)
            elif file.is_file():
                relative = file.relative_to(dist).as_posix()
                actual_dist.add(relative)
                add(resources + 'app/dist/' + relative, file=file)
            else:
                raise ValueError('Unknown desktop build entry')
    if not required <= actual_dist:
        raise ValueError('Missing complete desktop build; run the explicit build first')
    native_pins = {'BelkaAvatarCamBroker.exe': native['brokerSha256'], 'BelkaAvatarCamSource.dll': native['sourceSha256'], 'BelkaAvatarCamCameraSetup.exe': native['installerSha256'], 'camera-installer-manifest.json': native_manifest_sha}
    for name in native_names:
        add(resources + 'native-windows/' + name, file=normal_path(native_folder / name), expected_sha=native_pins[name])
    for name, (digest, size) in MODELS.items():
        add(resources + 'models/' + name, file=repo_file('local-data/models/' + name, size, digest), expected_sha=digest)
    for member, file, digest in bootstrap_files:
        add(resources + 'runtime-bootstrap/' + member, file=file, expected_sha=digest)
    bootstrap_manifest_sha = bootstrap_files[0][2]
    add(base + 'SOURCE-CODE.zip', data=source)
    add(resources + 'licenses/BUILD-SOURCE-REVISION.txt', data=('Source revision: ' + revision + '\nSOURCE-CODE.zip is the exact clean committed historical rebuild tree.\nSANITIZED_REBUILD; original package bytes were not recovered.\n').encode())
    add(resources + 'licenses/Microsoft-Windows-Camera-MIT.txt', file=repo_file('native/windows/LICENSE.microsoft.txt'))
    for artifact in MANIFEST['sources']:
        if artifact['name'].startswith(('mediapipe-', 'model-card-')):
            add(resources + 'licenses/models/' + artifact['name'], file=cached(artifact), expected_sha=artifact['sha256'])
    for file in sorted(normal_path(ROOT / 'native/windows/licenses').iterdir()):
        if file.is_file():
            add(resources + 'licenses/native/' + file.name, file=file)
    modules = normal_path(ROOT / 'node_modules')
    dependencies = []
    for package in sorted(modules.iterdir()):
        if package.is_dir() and not package.name.startswith('.'):
            dependencies.extend(sorted(package.iterdir()) if package.name.startswith('@') else [package])
    for dependency in dependencies:
        if not dependency.is_dir():
            continue
        normal_path(dependency)
        for file in sorted(dependency.iterdir()):
            if file.is_file() and file.name.lower().startswith(('license', 'licence', 'copying', 'notice')):
                add(resources + 'licenses/npm/' + file.relative_to(modules).as_posix(), file=file)
    for relative, notice, digest in publication_notice_inputs(ROOT):
        name = resources + relative
        existing = next((entry for entry in entries if entry.name.lower() == name.lower()), None)
        if existing is not None:
            if existing.expected_sha != digest or existing.size != notice.stat().st_size:
                raise ValueError('Existing npm notice differs from the fixed retained publication notice')
        else:
            add(name, file=notice, expected_sha=digest)
    sizes = bootstrap['sizes']
    readme = ('Belka Avatar Cam Windows dev.6 安裝版\n\n'
        '1. 雙擊安裝檔，選擇目的資料夾並按「安裝」，完成後開啟 Belka Avatar Cam。\n'
        '2. 程式會檢查顯示卡，建議相容 NVIDIA 使用 GPU；也可選較慢的 CPU。確認該方式的下載與磁碟需求，再按安裝運算元件。\n'
        '3. 按介面指引準備照片；需要 AI 時，複製指令、儲存附件，再匯入 AI 結果。\n'
        '4. 首次安裝 Belka 鏡頭元件後，開始輸出，在 Webex 選擇名稱以 Belka Avatar Cam 開頭的鏡頭。\n\n'
        f'CPU 全新安裝另下載：{sizes["totalDownloadBytes"]:,} bytes（{sizes["totalDownloadBytes"]/1_000_000:.1f} MB）。\n'
        f'NVIDIA GPU 全新安裝另下載：{cuda_bootstrap["sizes"]["totalDownloadBytes"]:,} bytes；安裝後 {cuda_bootstrap["sizes"]["expandedBytes"]:,} bytes，安裝時預留 {cuda_bootstrap["sizes"]["peakDiskBytes"]:,} bytes。\n'
        f'CPU 元件展開資料：{sizes["expandedBytes"]:,} bytes；首次準備所需尖峰磁碟空間：{sizes["peakDiskBytes"]:,} bytes。\n'
        '以上依固定 manifest 實算，沒有用開發機快取扣減。主程式小於 200 MB，不代表完整首次下載總量變小。\n'
        '照片處理使用已訓練模型進行推論，不是在你的電腦上訓練模型。CPU 準備可能需要數十分鐘，依電腦與照片而異；介面顯示進度並可取消。\n'
        '下載與備料完成後，一般播放不載入 Python/PyTorch，可沿用已準備的人物素材。\n'
        '日常操作不必另外安裝 OBS、Python 或 Node.js；不啟動實體鏡頭或麥克風。\n'
        '模型、照片與設定放在程式旁 data/，關閉程式後可整包搬移或刪除，沒有主程式反安裝器。\n'
        '系統鏡頭元件需另外管理；在程式內按「管理／移除系統鏡頭」，或從 Windows 已安裝的應用程式移除 Belka 虛擬鏡頭元件。\n'
        '這是 Windows 11 x64 候選版，尚未由專案數位簽章；實際 Windows/Webex 驗收狀態見交付收據。Mac 可安裝版仍待完成。\n')
    add(base + 'START-HERE.txt', data=readme.encode('utf-8'))
    inputs = {'schemaVersion': 1, 'kind': 'windows-bootstrap-app', 'version': VERSION, 'target': TARGET,
        'electron': MANIFEST['targets'][TARGET]['electron'], 'native': native, 'models': MODELS,
        'buildIdentity': build_identity, 'bootstrapManifestSha256': bootstrap_manifest_sha, 'firstUseDownloadBytes': sizes['totalDownloadBytes'],
        'runtimePlans': {'cpu': sizes, 'cuda': cuda_bootstrap['sizes']}, 'cudaManifestSha256': cuda_files[0][2],
        'embeddedPythonRuntime': False, 'embeddedNeuralModels': False, 'playbackRequiresPython': False,
        'rebuildProvenance': provenance,
        'correspondingSourceMediaOmissions': 'NOT_APPLICABLE_TO_WINDOWS_PAYLOAD',
        'correspondingSourceMediaOmissionsReason': 'The historical Windows payload contains neither pyvirtualcam nor libyuv corresponding-source TAR archives; no new source dependency was added.'}
    add(resources + 'BOOTSTRAP-PACKAGE-INPUTS.json', data=(json.dumps(inputs, ensure_ascii=False, indent=2) + '\n').encode())
    return {'entries': entries, 'electron': electron, 'electronSha256': MANIFEST['targets'][TARGET]['electron']['sha256'], 'base': base, 'resources': resources,
        'buildIdentity': build_identity, 'rebuildProvenance': provenance,
        'source': {'baseRevision': revision, 'workingChanges': status, 'sourceSnapshotSha256': hashlib.sha256(source).hexdigest()},
        'bootstrap': {'manifestSha256': bootstrap_manifest_sha, 'sizes': sizes, 'cuda': {'manifestSha256': cuda_files[0][2], 'sizes': cuda_bootstrap['sizes']}}, 'native': native, 'policy': policy}

def stream_plan(plan, sink, timestamp):
    if plan.get('electronSha256') and sha256(normal_path(plan['electron'])) != plan['electronSha256']:
        raise ValueError('Cached Electron archive changed before streaming')
    rows = []
    with zipfile.ZipFile(plan['electron']) as electron, zipfile.ZipFile(sink, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=6) as output:
        for entry in plan['entries']:
            if entry.data is not None:
                source = io.BytesIO(entry.data)
            elif entry.file is not None:
                source = normal_path(entry.file).open('rb')
            else:
                source = electron.open(entry.electron_member)
            digest, size = hashlib.sha256(), 0
            with source, output.open(zip_info(entry.name, entry.mode, timestamp), 'w', force_zip64=True) as target:
                while block := source.read(CHUNK):
                    size += len(block)
                    if size > entry.size:
                        raise ValueError('Input grew while packaging: ' + entry.name)
                    digest.update(block)
                    target.write(block)
            actual_sha = digest.hexdigest()
            if size != entry.size or (entry.expected_sha and actual_sha != entry.expected_sha):
                raise ValueError('Input changed while packaging: ' + entry.name)
            rows.append({'path': entry.name, 'bytes': size, 'sha256': actual_sha})
    return rows

def verify_archive(file, expected, base):
    expected_map = {row['path']: row for row in expected}
    native_names = {base + 'Belka Avatar Cam.exe', *[base + 'resources/native-windows/' + name for name in ('BelkaAvatarCamBroker.exe', 'BelkaAvatarCamSource.dll', 'BelkaAvatarCamCameraSetup.exe')]}
    checked_native = set()
    with zipfile.ZipFile(file) as archive:
        names = archive.namelist()
        if len(names) != len(expected_map) or len(set(name.lower() for name in names)) != len(names) or set(names) != set(expected_map):
            raise ValueError('Archive has extra, duplicate or missing entries')
        for info in archive.infolist():
            safe_relative(info.filename)
            lower = info.filename.lower()
            if any(fragment in lower for fragment in ('/motion-prepare/', '/virtualcam/', 'pyvirtualcam', 'obs-studio')) or lower.endswith(('.pth', '.onnx', '.whl', '.safetensors')) or lower.endswith('/python.exe'):
                raise ValueError('Bootstrap app accidentally embeds a runtime or neural weights')
            expected_file = expected_map[info.filename]
            digest, length, head = hashlib.sha256(), 0, b''
            with archive.open(info) as source:  # Reading to EOF verifies each ZIP CRC.
                while block := source.read(CHUNK):
                    if len(head) < 8192:
                        head += block[:8192 - len(head)]
                    digest.update(block); length += len(block)
            if length != expected_file['bytes'] or digest.hexdigest() != expected_file['sha256']:
                raise ValueError('Archived file SHA/size mismatch: ' + info.filename)
            if info.filename in native_names:
                if native_architecture(head) != {'x64'}:
                    raise ValueError('Archived executable architecture mismatch')
                checked_native.add(info.filename)
    if checked_native != native_names:
        raise ValueError('Required native architecture checks are incomplete')
    return {'zipCrc': 'pass', 'everyArchivedFileSha256': 'pass', 'electronAndNativeArchitecture': 'x64', 'nativeInstallerBinding': 'manifest-and-existing-static-resource-audit', 'embeddedCpuRuntime': False, 'embeddedNeuralModels': False}

def package(check_only=False):
    now = dt.datetime.now(dt.timezone.utc)
    stamp = now.strftime('%Y%m%dT%H%M%SZ')
    timestamp = (now.year, now.month, now.day, now.hour, now.minute, now.second)
    plan = build_plan(timestamp)
    existing = release_bytes()
    limit = min(plan['policy']['maxDeliveryBytes'], plan['policy']['maxReleaseBytes'] - existing - RECEIPT_RESERVE)
    if limit <= 0:
        raise BudgetError('Release has no space for another candidate; existing files were preserved')
    estimate_sink = CountedSink(limit)
    print('Measuring exact ZIP bytes without writing an archive or staging application...', flush=True)
    rows = stream_plan(plan, estimate_sink, timestamp)
    budget = assert_budget(estimate_sink.count, existing, plan['policy'])
    preflight = {'status': 'inputs-verified', 'target': TARGET, 'version': VERSION, 'fileCount': len(rows),
        'estimatedZipBytes': estimate_sink.count, 'budget': budget, 'bootstrap': plan['bootstrap'],
        'source': plan['source'], 'networkUsed': False, 'productExecuted': False, 'applicationStaged': False, 'zipWritten': False}
    if check_only:
        print(json.dumps(preflight, ensure_ascii=False, indent=2), flush=True)
        return preflight
    RELEASE.mkdir(parents=True, exist_ok=True)
    normal_path(RELEASE)
    lock = RELEASE / '.bootstrap-package.lock'
    lock_descriptor = os.open(lock, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    try:
        # No public filename exists until all byte-level checks pass.
        label = plan['rebuildProvenance']['label']
        build_hash = plan['buildIdentity']['buildHash']
        final = RELEASE / f'belka-avatar-cam-{VERSION}-{label}-{build_hash}-{TARGET}.zip'
        pending = final.with_suffix('.zip.partial')
        receipt_file = final.with_suffix('.receipt.json')
        checksum_file = final.with_suffix('.sha256')
        if any(file.exists() for file in (final, pending, receipt_file, checksum_file)):
            raise ValueError('Refusing to overwrite an existing delivery or failure evidence')
        assert_budget(estimate_sink.count, release_bytes(), plan['policy'])
        with pending.open('xb') as output:
            sink = CountedSink(estimate_sink.count, output)
            written_rows = stream_plan(plan, sink, timestamp)
            output.flush(); os.fsync(output.fileno())
        if sink.count != estimate_sink.count or written_rows != rows:
            raise ValueError('Input or compression changed since the no-write estimate; partial preserved')
        checks = verify_archive(pending, rows, plan['base'])
        receipt = {'schemaVersion': 1, 'kind': 'windows-bootstrap-app', 'file': final.name, 'version': VERSION,
            'target': TARGET, 'createdUtc': stamp, 'bytes': pending.stat().st_size, 'sha256': sha256(pending),
            'budget': budget, 'buildIdentity': plan['buildIdentity'], **plan['source'], 'bootstrap': plan['bootstrap'], 'nativeInputs': plan['native'],
            'structuralChecks': checks, 'files': rows, 'signedByProject': False,
            'rebuildProvenance': plan['rebuildProvenance'],
            'rebuildPublicationStatusScope': 'Build-time snapshot only; later server publication evidence is recorded separately without rewriting this receipt.',
            'correspondingSourceMediaOmissions': 'NOT_APPLICABLE_TO_WINDOWS_PAYLOAD',
            'firstUseInstall': 'not-tested', 'realOSConsumer': 'not-tested', 'Webex': 'not-tested',
            'deliveryState': 'review-candidate', 'productExecuted': False, 'applicationStaged': False}
        receipt_bytes = (json.dumps(receipt, ensure_ascii=False, indent=2) + '\n').encode()
        checksum_bytes = (receipt['sha256'] + '  ' + final.name + '\n').encode()
        if len(receipt_bytes) + len(checksum_bytes) > RECEIPT_RESERVE:
            raise BudgetError('Receipts exceed their reserved storage bound')
        if release_bytes() + len(receipt_bytes) + len(checksum_bytes) > plan['policy']['maxReleaseBytes']:
            raise BudgetError('Release changed concurrently; partial preserved and no final delivery published')
        # Publish the ZIP last: a final ZIP always has its metadata beside it.
        with receipt_file.open('xb') as output:
            output.write(receipt_bytes); output.flush(); os.fsync(output.fileno())
        with checksum_file.open('xb') as output:
            output.write(checksum_bytes); output.flush(); os.fsync(output.fileno())
        pending.rename(final)
        print(json.dumps({'package': str(final), 'receipt': str(receipt_file), 'sha256': receipt['sha256'], 'bytes': receipt['bytes'], 'firstUseDownloadBytes': plan['bootstrap']['sizes']['totalDownloadBytes']}, ensure_ascii=False), flush=True)
        return receipt
    finally:
        os.close(lock_descriptor)
        # This exact lock was created above by this invocation; no artifact is removed.
        lock.unlink()

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--target', choices=[TARGET], default=TARGET)
    parser.add_argument('--check-inputs', action='store_true', help='Verify all inputs and count exact ZIP bytes, without writing a ZIP')
    args = parser.parse_args()
    package(check_only=args.check_inputs)

if __name__ == '__main__':
    main()
