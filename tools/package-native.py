"""Package native camera output with isolated CPU portrait preparation; no OBS/pyvirtualcam."""
from __future__ import annotations
import argparse
import copy
import datetime as dt
import hashlib
import json
from pathlib import Path
import plistlib
import shutil
import stat
import sys
import zipfile
from package import ROOT, RELEASE, MANIFEST, MODELS, download, native_architecture, safe_name, sha256, source_snapshot, zip_info


def native_inputs(target):
    if target == 'win32-x64':
        folder = ROOT / 'artifacts/local/native-windows/bin'
        receipt = json.loads((folder / 'camera-installer-manifest.json').read_text(encoding='utf-8'))
        names = ['BelkaAvatarCamBroker.exe', 'BelkaAvatarCamSource.dll', 'BelkaAvatarCamCameraSetup.exe']
        if receipt.get('protocolVersion') != 1 or receipt.get('installerName') != names[2]:
            raise ValueError('Native installer manifest identity mismatch')
        for name, key in zip(names, ['brokerSha256', 'sourceSha256', 'installerSha256']):
            if sha256(folder / name) != receipt.get(key):
                raise ValueError('Native payload has changed since installer build: ' + name)
            if native_architecture((folder / name).read_bytes()[:8192]) != {'x64'}:
                raise ValueError('Native Windows camera payload must be x64: ' + name)
        if (folder / names[2]).stat().st_size != receipt.get('installerBytes'):
            raise ValueError('Native installer size mismatch')
        return folder, names + ['camera-installer-manifest.json'], receipt
    if sys.platform != 'darwin':
        raise ValueError('Native Mac packaging requires a Mac build/signing host; source-only files cannot become a working Mac camera package')
    raise ValueError('Use python tools/stage-native-macos.py on the Mac build host with compiled native inputs and an explicitly supplied signing identity; unsigned native Mac packages are not deliverable')


MOTION_WORKERS = ('bank.py', 'proof.py', 'neutral_math.py', 'bank_math.py', 'render_core.py')

def motion_inputs(target):
    if target != 'win32-x64':
        raise ValueError('CPU preparation runtime must be verified on its target platform')
    folder = ROOT / 'local-data/motion-runtime' / target
    receipt_file = folder / 'RUNTIME.json'
    if not receipt_file.is_file() or receipt_file.stat().st_size > 16 * 1024 * 1024:
        raise ValueError('Missing verified CPU preparation runtime; import-only builds cannot be labelled complete')
    receipt = json.loads(receipt_file.read_text(encoding='utf-8'))
    proof, checks = receipt.get('proof', {}), receipt.get('verification', {})
    if (receipt.get('schemaVersion') != 1 or receipt.get('target') != target
            or receipt.get('pythonRelative') != 'python/python.exe'
            or checks.get('cpuNeuralFrame') != 'PASS' or checks.get('pythonStartup') != 'PASS'
            or checks.get('torchCudaBuild', 'unverified') is not None or checks.get('cudaAvailable') is not False
            or proof.get('status') != 'PASS' or proof.get('kind') != 'actual-neural-cpu-one-frame'
            or proof.get('device') != 'cpu' or proof.get('cudaBuild', 'unverified') is not None
            or proof.get('cudaAvailable') is not False or proof.get('frameSize') != [320, 180]
            or proof.get('neuralSize') != [512, 512]
            or not receipt.get('environment', {}).get('torch', '').endswith('+cpu')):
        raise ValueError('CPU runtime requires successful isolated startup and an actual CPU neural frame')
    declared = receipt.get('files')
    if not isinstance(declared, list) or not 1 <= len(declared) <= 50000:
        raise ValueError('Invalid runtime file manifest')
    paths, files, expanded = set(), [], 0
    for item in declared:
        relative = item.get('path', '')
        safe_name(relative)
        if relative in paths or relative == 'RUNTIME.json' or '\\' in relative:
            raise ValueError('Duplicate/unsafe runtime path')
        paths.add(relative)
        lower = relative.lower()
        gpu_dll = Path(lower).suffix == '.dll' and any(word in Path(lower).name for word in ('cuda', 'cudnn', 'cublas', 'cufft', 'curand', 'cusolver', 'cusparse', 'nvrtc', 'nvjitlink', 'nccl'))
        if gpu_dll or any(word in lower for word in ('pyvirtualcam', 'obs-studio')) or '/nvidia/' in lower:
            raise ValueError('Prototype or GPU runtime is not part of the CPU preparation package')
        file = folder / relative
        info = file.lstat()
        if (not file.is_file() or file.is_symlink() or getattr(info, 'st_file_attributes', 0) & 0x400
                or info.st_size != item.get('bytes') or sha256(file) != item.get('sha256')):
            raise ValueError('CPU runtime file integrity mismatch: ' + relative)
        expanded += info.st_size
        files.append((relative, file))
    actual = set()
    for file in folder.rglob('*'):
        if file.is_symlink() or getattr(file.lstat(), 'st_file_attributes', 0) & 0x400:
            raise ValueError('Reparse points are forbidden in the runtime')
        if file.is_file() and file.name != 'RUNTIME.json': actual.add(file.relative_to(folder).as_posix())
    required = {'python/python.exe', 'source-receipt.json', 'models-receipt.json', 'source/LICENSE', 'licenses/ARTIFACTS.json'}
    if paths != actual or not required <= paths or expanded > 3 * 1024 ** 3:
        raise ValueError('Runtime contains undeclared files, missing requirements or excessive data')
    inputs = {item['path']: item for item in receipt.get('workerInputs', [])}
    workers = []
    for name in MOTION_WORKERS:
        relative = 'tools/offline-neutral-motion/' + name
        file = ROOT / relative
        item = inputs.get(relative)
        if not item or file.stat().st_size != item.get('bytes') or sha256(file) != item.get('sha256'):
            raise ValueError('Worker source changed since CPU proof: ' + name)
        workers.append((name, file))
    return folder, files, workers, receipt, sha256(receipt_file)


def package(target, stamp, timestamp, source, revision, status):
    folder, names, native = native_inputs(target)
    motion_folder, motion_files, motion_workers, motion_receipt, motion_sha = motion_inputs(target)
    spec = MANIFEST['targets'][target]
    app = json.loads((ROOT / 'package.json').read_text(encoding='utf-8'))
    base = 'Belka Avatar Cam-' + target + '/'
    resources = base + 'resources/'
    final = RELEASE / ('belka-avatar-cam-' + app['version'] + '-native-' + stamp + '-' + target + '.zip')
    if final.exists(): raise ValueError('Refusing to overwrite a delivery: ' + str(final))
    pending = final.with_suffix('.zip.partial')
    RELEASE.mkdir(parents=True, exist_ok=True)
    members = set()
    with zipfile.ZipFile(pending, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=6) as output:
        def add(name, data, mode=0o100644):
            safe_name(name)
            if name in members: raise ValueError('Duplicate package member: ' + name)
            members.add(name)
            output.writestr(zip_info(name, mode, timestamp), data)
        with zipfile.ZipFile(download(spec['electron'])) as electron:
            for info in electron.infolist():
                safe_name(info.filename)
                if info.filename == 'resources/default_app.asar': continue
                renamed = copy.copy(info)
                renamed.filename = base + ('Belka Avatar Cam.exe' if info.filename == 'electron.exe' else info.filename)
                if renamed.filename in members: raise ValueError('Duplicate Electron package member')
                members.add(renamed.filename)
                with electron.open(info) as src, output.open(renamed, 'w', force_zip64=True) as dst:
                    shutil.copyfileobj(src, dst, 1024 * 1024)
        runtime = {key: app[key] for key in ('name', 'version', 'description', 'main', 'private')}
        add(resources + 'app/package.json', (json.dumps(runtime, ensure_ascii=False, indent=2) + '\n').encode())
        for file in sorted((ROOT / 'dist').rglob('*')):
            if file.is_file(): add(resources + 'app/dist/' + file.relative_to(ROOT / 'dist').as_posix(), file.read_bytes())
        for name in names: add(resources + 'native-windows/' + name, (folder / name).read_bytes())
        for name, (digest, size) in MODELS.items():
            file = ROOT / 'local-data/models' / name
            if file.stat().st_size != size or sha256(file) != digest: raise ValueError('Model integrity mismatch: ' + name)
            add(resources + 'models/' + name, file.read_bytes())
        for relative, file in motion_files: add(resources + 'motion-prepare/' + relative, file.read_bytes())
        add(resources + 'motion-prepare/RUNTIME.json', (motion_folder / 'RUNTIME.json').read_bytes())
        for name, file in motion_workers: add(resources + 'motion-prepare/tools/' + name, file.read_bytes())
        add(base + 'SOURCE-CODE.zip', source)
        add(resources + 'licenses/BUILD-SOURCE-REVISION.txt', ('Base revision: ' + revision + '\nWorking changes included in SOURCE-CODE.zip:\n' + status).encode())
        add(resources + 'licenses/Microsoft-Windows-Camera-MIT.txt', (ROOT / 'native/windows/LICENSE.microsoft.txt').read_bytes())
        for artifact in MANIFEST['sources']:
            if artifact['name'].startswith(('mediapipe-', 'model-card-')):
                add(resources + 'licenses/models/' + artifact['name'], download(artifact).read_bytes())
        for file in sorted((ROOT / 'native/windows/licenses').glob('*')):
            if file.is_file(): add(resources + 'licenses/native/' + file.name, file.read_bytes())
        modules = ROOT / 'node_modules'
        packages = [p for p in modules.iterdir() if p.is_dir() and not p.name.startswith('.')]
        packages = [child for p in packages for child in (list(p.iterdir()) if p.name.startswith('@') else [p]) if child.is_dir()]
        for dependency in packages:
            for file in dependency.iterdir():
                if file.is_file() and file.name.lower().startswith(('license', 'licence', 'copying', 'notice')):
                    add(resources + 'licenses/npm/' + dependency.relative_to(modules).as_posix() + '/' + file.name, file.read_bytes())
        for name in ('native-windows-camera.md', 'native-camera-workflow.md'):
            add(base + name, (ROOT / 'docs' / name).read_bytes())
        add(base + 'START-HERE.txt', ('Belka Avatar Cam 原生鏡頭開發測試版\n\n解壓縮整個資料夾，開啟 Belka Avatar Cam.exe。\n第一次使用，在程式中按「安裝鏡頭元件」，依 Windows 提示允許安裝，再按「重新檢查」。\n選擇照片、確認預覽、開始輸出後，在會議軟體中選擇 Belka Avatar Cam Windows Virtual Camera。\n不必另裝 OBS、Python 或 Node.js。\n本套件未由專案數位簽章；Windows 11 x64 及 會議軟體 實測狀態請見交付收據。\n').encode('utf-8'))
        add(resources + 'NATIVE-PACKAGE-INPUTS.json', json.dumps({'target': target, 'electron': spec['electron'], 'native': native, 'models': MODELS, 'motionRuntime': {'receiptSha256': motion_sha, 'target': target, 'verification': motion_receipt['verification']}}, indent=2).encode())
    with zipfile.ZipFile(pending) as archive:
        if archive.testzip(): raise ValueError('Package CRC failure')
        if any(('/python/' in name and not name.startswith(resources + 'motion-prepare/python/')) or '/virtualcam/' in name or 'pyvirtualcam' in name.lower() or 'obs-studio' in name.lower() for name in archive.namelist()):
            raise ValueError('Unexpected prototype backend in native package')
        if native_architecture(archive.read(base + 'Belka Avatar Cam.exe')[:8192]) != {'x64'}: raise ValueError('Electron architecture mismatch')
    pending.replace(final)
    receipt = {'file': final.name, 'sha256': sha256(final), 'bytes': final.stat().st_size, 'target': target, 'cameraBackend': 'native-mf', 'version': app['version'], 'baseRevision': revision, 'sourceSnapshotSha256': hashlib.sha256(source).hexdigest(), 'createdUtc': stamp, 'nativeInputs': native, 'motionRuntime': {'receiptSha256': motion_sha, 'verification': motion_receipt['verification'], 'playbackRequiresPython': False}, 'signedByProject': False, 'structuralChecks': {'crc': 'pass', 'electronArchitecture': 'pass', 'nativeArchitecture': 'pass', 'embeddedInstallerBinding': 'pass'}, 'installation': 'not-tested', 'realOSConsumer': 'not-tested', 'meetingApp': 'not-tested', 'deliveryState': 'review-candidate-until-real-camera-and-receiver-acceptance'}
    final.with_suffix('.receipt.json').write_text(json.dumps(receipt, indent=2) + '\n', encoding='utf-8')
    final.with_suffix('.sha256').write_text(receipt['sha256'] + '  ' + final.name + '\n', encoding='utf-8')
    print(json.dumps({'package': str(final), 'receipt': str(final.with_suffix('.receipt.json')), 'sha256': receipt['sha256'], 'bytes': receipt['bytes']}), flush=True)
    return receipt


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--target', choices=['win32-x64', 'darwin-arm64', 'darwin-x64'], default='win32-x64' if sys.platform == 'win32' else 'darwin-arm64')
    args = parser.parse_args()
    native_inputs(args.target)  # fail before making a misleading artifact
    motion_inputs(args.target)
    for name in ['dist/main.cjs', 'dist/preload.cjs', 'dist/renderer/renderer.js']:
        if not (ROOT / name).is_file(): raise ValueError('Missing desktop build: ' + name)
    now = dt.datetime.now(tz=dt.timezone.utc)
    stamp, timestamp = now.strftime('%Y%m%dT%H%M%SZ'), (now.year, now.month, now.day, now.hour, now.minute, now.second)
    source, revision, status = source_snapshot(timestamp)
    package(args.target, stamp, timestamp, source, revision, status)

if __name__ == '__main__': main()
