"""Stage a single self-contained native Belka macOS app; release only after signing/notarization verification.

--check is portable and read-only. Real staging/signing is refused on non-Mac hosts.
No OBS/Python runtime is shipped; no network downloads, identity creation, or cloud jobs occur here.
"""
from __future__ import annotations
import argparse
import datetime as dt
import hashlib
import importlib.util
import json
import os
from pathlib import Path, PurePosixPath
import plistlib
import posixpath
import re
import shutil
import stat
import subprocess
import sys
import zipfile

sys.dont_write_bytecode = True
from package import ROOT, CACHE, RELEASE, MANIFEST, MODELS, sha256, safe_name, native_architecture, source_snapshot
from package_dist_policy import include_runtime_dist, LOCAL_DEBUG_MAPS
from publication_inputs import publication_notice_inputs

_BOOTSTRAP_SPEC = importlib.util.spec_from_file_location('belka_native_macos_bootstrap_inputs', ROOT / 'tools/package-macos-bootstrap.py')
_BOOTSTRAP = importlib.util.module_from_spec(_BOOTSTRAP_SPEC)
sys.modules[_BOOTSTRAP_SPEC.name] = _BOOTSTRAP
_BOOTSTRAP_SPEC.loader.exec_module(_BOOTSTRAP)

CONFIG = json.loads((ROOT / 'native/macos/camera-config.json').read_text(encoding='utf-8-sig'))
MAC_TARGETS = ('arm64', 'x64')
DESKTOP_RUNTIME = frozenset({
    'main.cjs', 'preload.cjs', 'controller-preload.cjs', 'build-info.json',
    'renderer/index.html', 'renderer/style.css', 'renderer/renderer.js',
    'renderer/controller.html', 'renderer/controller.css', 'renderer/controller.js',
    'native-motion/native_worker.py', 'native-motion/native_math.py',
    'native-motion/speech-motion-v3.json', 'native-motion/speech-motion-v4.json',
    'native-motion/speech-motion-v4-provenance.json', 'light-motion/light_renderer.py',
    'light-motion/component-manifest-win32-x64.json',
    'speaking-motion/speaking_worker.py', 'speaking-motion/speaking_math.py',
})
PORTABLE_MARKER = b'{"schemaVersion":1,"kind":"belka-portable","dataDirectory":"data"}\n'
NATIVE_INSTALL_TEXT = ('Belka Avatar Cam Mac 原生鏡頭候選\n\n'
    '此候選須完成對應版本的簽章、公證與實機驗收。先完整解壓縮。\n'
    '1. 使用 Finder 將隨包的 BelkaAvatarCam 目的資料夾放進「應用程式」。\n'
    '2. 再把「Belka Avatar Cam.app」本身拖進「應用程式/BelkaAvatarCam」，開啟裡面的 App。\n'
    '照片、人物、設定與按需製作元件保存在該資料夾的 data；請保留同層資料標記。\n'
    '第一次依程式提示，由本人允許 Belka 鏡頭延伸功能；此原生鏡頭不需 OBS。\n'
    '人物仍依兩階段圖片 AI 準備，首次本機 CPU 製作另有元件下載與容量說明。\n'
    '鏡頭啟用、本機送幀與 會議軟體 接收各自驗證；未有對應證據不代表可用性已通過。\n').encode('utf-8')


def run(command, **options):
    return subprocess.check_output(command, cwd=ROOT, text=True, **options).strip()


def within(base: Path, target: Path):
    try:
        target.resolve().relative_to(base.resolve())
        return target.resolve() != base.resolve()
    except ValueError:
        return False


def cached(artifact):
    file = CACHE / artifact['name']
    if not file.is_file() or file.stat().st_size != artifact['size'] or sha256(file) != artifact['sha256']:
        raise ValueError('Missing/corrupt pinned cache input; prepare it separately: ' + artifact['name'])
    return file


def safe_link(member, target):
    if not target or '\\' in target or '\x00' in target or PurePosixPath(target).is_absolute():
        raise ValueError('Unsafe Electron symbolic link')
    normalized = posixpath.normpath(posixpath.join(posixpath.dirname(member), target))
    if not normalized.startswith('Electron.app/'):
        raise ValueError('Electron symbolic link escapes app bundle')
    return target


def inspect_electron(arch):
    artifact = MANIFEST['targets']['darwin-' + arch]['electron']
    file = cached(artifact)
    with zipfile.ZipFile(file) as archive:
        if archive.testzip(): raise ValueError('Electron ZIP CRC mismatch')
        if archive.read('version').decode().strip() != CONFIG['electronVersion']:
            raise ValueError('Pinned Electron version mismatch')
        if native_architecture(archive.read('Electron.app/Contents/MacOS/Electron')[:8192]) != {arch}:
            raise ValueError('Electron CPU architecture mismatch')
        links, names = {}, set()
        expanded = 0
        for entry in archive.infolist():
            name = safe_name(entry.filename)
            if name in names: raise ValueError('Duplicate Electron ZIP path')
            names.add(name); expanded += entry.file_size
            if stat.S_ISLNK(entry.external_attr >> 16):
                links[name] = safe_link(name, archive.read(entry).decode('utf-8'))
        if expanded > 2 * 1024**3 or len(names) > 20000: raise ValueError('Unexpected Electron archive bounds')
        for name in names:
            if any(str(parent) in links for parent in PurePosixPath(name).parents):
                raise ValueError('Electron archive attempts to write through a symbolic-link parent')
        if not links: raise ValueError('Electron framework symbolic links are missing')
        info = plistlib.loads(archive.read('Electron.app/Contents/Info.plist'))
        minimum = tuple((list(map(int, info['LSMinimumSystemVersion'].split('.'))) + [0, 0, 0])[:3])
        if minimum > (13, 0, 0): raise ValueError('Electron requires a newer OS than the advertised macOS 13 target')
    return file, artifact, len(links)


def compile_input(folder: Path, arch: str):
    if not within(ROOT / 'build', folder): raise ValueError('Native build must be inside this repository build/')
    receipts = sorted(folder.glob('BUILD-RECEIPT-*.json'), reverse=True)
    for file in receipts:
        receipt = json.loads(file.read_text(encoding='utf-8-sig'))
        if receipt.get('nativeCompilation') == 'PASS': break
    else: raise ValueError('A genuine native compile receipt is required; source-only files cannot be packaged')
    if receipt.get('purpose') != 'FORMAL_NATIVE_BUILD' or receipt.get('signingEligible') is not True or receipt.get('unshippable') is not False:
        raise ValueError('Unsigned API validation is unshippable and cannot be staged as a native app')
    if not isinstance(receipt.get('teamID'), str) or not re.fullmatch('[A-Z0-9]{10}', receipt['teamID']):
        raise ValueError('A genuine formal native build must identify its authorized Developer Team')
    revision = run(['git', 'rev-parse', 'HEAD'])
    if receipt.get('sourceDirty') or receipt.get('sourceGit') != revision:
        raise ValueError('Compile a clean committed source revision before staging a native package')
    if receipt.get('configuration') != CONFIG: raise ValueError('Native compile configuration changed')
    for name, digest in receipt['sourceHashes'].items():
        source = ROOT / name
        if not within(ROOT, source) or sha256(source) != digest: raise ValueError('Source changed since native compilation: ' + name)
    target = next((target for target in receipt['targets'] if target['arch'] == arch), None)
    if not target: raise ValueError('Compile receipt has no requested architecture')
    required = {arch + '/belka-camera-producer', arch + '/belka-camera-host.node',
        arch + '/' + CONFIG['extensionBundleID'] + '.systemextension/Contents/MacOS/BelkaCameraExtension'}
    if len(target['binaries']) != len(required) or {row.get('file') for row in target['binaries']} != required:
        raise ValueError('Native compile receipt must bind all three exact native binaries')
    for binary in target['binaries']:
        path = folder / binary['file']
        if not within(folder, path) or sha256(path) != binary['sha256'] or native_architecture(path.read_bytes()[:8192]) != {arch}:
            raise ValueError('Native binary provenance/CPU mismatch: ' + binary['file'])
    return receipt, {'file': file.name, 'sha256': sha256(file)}


def write(path: Path, data: bytes):
    if path.exists() or path.is_symlink(): raise ValueError('Refusing to overwrite staging input: ' + str(path))
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open('xb') as file: file.write(data)
    path.chmod(0o644)


def desktop_runtime_inputs():
    """Require the complete current build, retaining local maps but omitting only the shared five debug maps from the app."""
    dist = ROOT / 'dist'
    wasm = ROOT / 'node_modules/@mediapipe/tasks-vision/wasm'
    expected = set(DESKTOP_RUNTIME) | set(LOCAL_DEBUG_MAPS)
    expected.update('renderer/wasm/' + file.relative_to(wasm).as_posix() for file in wasm.rglob('*') if file.is_file())
    if not any(name.startswith('renderer/wasm/') and name.endswith('.wasm') for name in expected):
        raise ValueError('Missing fixed MediaPipe WASM inputs')
    actual = set()
    for file in dist.rglob('*'):
        if file.is_symlink(): raise ValueError('Runtime staging refuses symbolic links')
        if file.is_file(): actual.add(file.relative_to(dist).as_posix())
    if actual != expected: raise ValueError('Missing, unexpected or stale desktop runtime files')
    return {name: sha256(dist / name) for name in sorted(expected) if include_runtime_dist(name)}


def native_first_use_inputs(arch):
    """Reuse the fixed CPU preparation contract; its unused pyvirtualcam library is not a native camera backend."""
    manifest, files = _BOOTSTRAP.bootstrap('darwin-' + arch, ROOT)
    return manifest, files


def desktop_build_identity(revision, version):
    info = json.loads((ROOT / 'dist/build-info.json').read_text(encoding='utf-8'))
    fingerprint = info.get('sourceFingerprint') if isinstance(info, dict) else None
    if not isinstance(info, dict) or info.get('schemaVersion') != 1 or info.get('version') != version or info.get('sourceRevision') != revision or not isinstance(fingerprint, str) or not re.fullmatch('[a-f0-9]{64}', fingerprint) or info.get('buildHash') != fingerprint[:12]:
        raise ValueError('Desktop build identity is not bound to this clean native source revision')
    return info


def copy_runtime_inputs(resources, runtime, bootstrap_files):
    for name, digest in runtime.items():
        file = ROOT / 'dist' / name
        if sha256(file) != digest: raise ValueError('Desktop runtime changed before staging')
        write(resources / 'app/dist' / name, file.read_bytes())
    copied = {}
    for name, file, digest in bootstrap_files:
        if sha256(file) != digest: raise ValueError('First-use bootstrap input changed before staging')
        payload = file.read_bytes()
        if hashlib.sha256(payload).hexdigest() != digest: raise ValueError('First-use bootstrap changed during read')
        write(resources / 'runtime-bootstrap' / name, payload)
        copied[name] = digest
    return copied


def extract_electron(file: Path, app: Path):
    with zipfile.ZipFile(file) as archive:
        for entry in archive.infolist():
            name = safe_name(entry.filename)
            if not name.startswith('Electron.app/'): continue
            relative = name[len('Electron.app/'):]
            if not relative or relative.startswith('Contents/_CodeSignature/') or relative == 'Contents/Resources/default_app.asar': continue
            destination = app.joinpath(*PurePosixPath(relative).parts)
            if not within(app, destination): raise ValueError('Unsafe Electron destination')
            mode = entry.external_attr >> 16
            if entry.is_dir(): destination.mkdir(parents=True, exist_ok=True)
            elif stat.S_ISLNK(mode):
                target = safe_link(name, archive.read(entry).decode('utf-8'))
                destination.parent.mkdir(parents=True, exist_ok=True)
                os.symlink(target, destination)
            else:
                destination.parent.mkdir(parents=True, exist_ok=True)
                with archive.open(entry) as source, destination.open('xb') as output:
                    shutil.copyfileobj(source, output, 1024 * 1024)
                destination.chmod(stat.S_IMODE(mode) or 0o644)
        resources = app / 'Contents/Resources/licenses/electron'
        for name in ('LICENSE', 'LICENSES.chromium.html', 'version'):
            write(resources / name, archive.read(name))


def validate_app_files(app: Path, arch: str):
    count = 0
    for file in app.rglob('*'):
        if file.is_symlink():
            if not file.exists() or not within(app, file.resolve()): raise ValueError('Dangling/escaping app symbolic link')
            count += 1
        elif file.is_file():
            with file.open('rb') as handle: header = handle.read(8192)
            if header[:4] in (b'\xcf\xfa\xed\xfe', b'\xce\xfa\xed\xfe', b'\xfe\xed\xfa\xcf', b'\xfe\xed\xfa\xce', b'\xca\xfe\xba\xbe', b'\xca\xfe\xba\xbf'):
                if arch not in native_architecture(header): raise ValueError('Wrong native app CPU: ' + str(file))
    if count == 0: raise ValueError('App lost framework symbolic links')
    resources = app / 'Contents/Resources'
    package = json.loads((resources / 'app/package.json').read_text(encoding='utf-8'))
    if package.get('name') != 'belka-avatar-cam' or package.get('belkaMacCameraBackend') != 'native-cmio':
        raise ValueError('Native app manifest must explicitly select the native CMIO backend')
    for forbidden in ('python', 'virtualcam', 'native-windows'):
        if (resources / forbidden).exists(): raise ValueError('Prototype/foreign backend present in Mac native app')
    return count


def stage(args):
    if run(['git', 'status', '--porcelain']): raise ValueError('Commit the source first; native delivery staging requires a clean tree')
    folder = Path(args.native_build).resolve()
    native, native_record = compile_input(folder, args.arch)
    electron, artifact, original_links = inspect_electron(args.arch)
    now = dt.datetime.now(tz=dt.timezone.utc)
    stamp = now.strftime('%Y%m%dT%H%M%SZ')
    app_config = json.loads((ROOT / 'package.json').read_text(encoding='utf-8-sig'))
    stage_root = (ROOT / 'build/native-macos-staging' / (app_config['version'] + '-' + stamp + '-' + args.arch)).resolve()
    if not within(ROOT / 'build', stage_root): raise ValueError('Unsafe staged app path')
    if stage_root.exists(): raise ValueError('Refusing to overwrite prior app staging/evidence')
    # Build desktop from this exact clean source; no stale dist or foreign project is consumed.
    subprocess.run([args.node, 'tools/build.mjs'], cwd=ROOT, check=True)
    runtime = desktop_runtime_inputs()
    first_use, bootstrap_files = native_first_use_inputs(args.arch)
    notices = publication_notice_inputs(ROOT)
    for name, (digest, size) in MODELS.items():
        file = ROOT / 'local-data/models' / name
        if file.stat().st_size != size or sha256(file) != digest: raise ValueError('Model integrity mismatch: ' + name)
    timestamp = (now.year, now.month, now.day, now.hour, now.minute, now.second)
    snapshot, revision, status = source_snapshot(timestamp)
    if status or revision != native['sourceGit']: raise ValueError('Source changed during native staging')
    identity = desktop_build_identity(revision, app_config['version'])
    stage_root.mkdir(parents=True)
    app = stage_root / 'Belka Avatar Cam.app'
    app.mkdir()
    extract_electron(electron, app)
    info_file = app / 'Contents/Info.plist'
    info = plistlib.loads(info_file.read_bytes())
    info.update(CFBundleName='Belka Avatar Cam', CFBundleDisplayName='Belka Avatar Cam',
        CFBundleIdentifier=CONFIG['hostBundleID'], CFBundleShortVersionString=app_config['version'].split('-')[0],
        CFBundleVersion=native['buildVersion'], LSMinimumSystemVersion=CONFIG['minimumMacOS'])
    info_file.write_bytes(plistlib.dumps(info))
    resources = app / 'Contents/Resources'
    package = {key: app_config[key] for key in ('name', 'version', 'description', 'main', 'private')}
    package['belkaMacCameraBackend'] = 'native-cmio'
    write(resources / 'app/package.json', (json.dumps(package, ensure_ascii=False, indent=2) + '\n').encode())
    bootstrap_hashes = copy_runtime_inputs(resources, runtime, bootstrap_files)
    for name in MODELS: write(resources / 'models' / name, (ROOT / 'local-data/models' / name).read_bytes())
    for name in ('belka-camera-producer', 'belka-camera-host.node'):
        destination = resources / 'native-macos' / name
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(folder / args.arch / name, destination)
    extension_name = CONFIG['extensionBundleID'] + '.systemextension'
    shutil.copytree(folder / args.arch / extension_name, app / 'Contents/Library/SystemExtensions' / extension_name, symlinks=True)
    write(resources / 'licenses/SOURCE-CODE.zip', snapshot)
    write(resources / 'licenses/BUILD-SOURCE-REVISION.txt', (revision + '\nCLEAN source snapshot\n').encode())
    for name, file, digest in notices:
        payload = file.read_bytes()
        if hashlib.sha256(payload).hexdigest() != digest: raise ValueError('Publication notice changed before staging')
        write(resources / name, payload)
    for artifact_source in MANIFEST['sources']:
        if artifact_source['name'].startswith(('mediapipe-', 'model-card-')):
            write(resources / 'licenses/models' / artifact_source['name'], cached(artifact_source).read_bytes())
    modules = ROOT / 'node_modules'
    packages = [file for file in modules.iterdir() if file.is_dir() and not file.name.startswith('.')]
    packages = [child for file in packages for child in (list(file.iterdir()) if file.name.startswith('@') else [file]) if child.is_dir()]
    for package_folder in packages:
        for file in package_folder.iterdir():
            if file.is_file() and file.name.lower().startswith(('license', 'licence', 'copying', 'notice')):
                destination = resources / 'licenses/npm' / package_folder.relative_to(modules) / file.name
                if destination.exists():
                    if destination.read_bytes() != file.read_bytes(): raise ValueError('Canonical npm notice differs from fixed publication notice')
                else: write(destination, file.read_bytes())
    write(resources / 'licenses/native-macos-camera.md', (ROOT / 'docs/native-macos-camera.md').read_bytes())
    write(resources / 'START-HERE.txt', NATIVE_INSTALL_TEXT)
    write(stage_root / 'BelkaAvatarCam/belka-portable.json', PORTABLE_MARKER)
    write(stage_root / 'START-HERE.txt', NATIVE_INSTALL_TEXT)
    link_count = validate_app_files(app, args.arch)
    if link_count != original_links: raise ValueError('Electron symbolic links changed during staging')
    receipt = {'schemaVersion': 1, 'createdUtc': stamp, 'version': app_config['version'], 'arch': args.arch,
        'cameraBackend': 'native-cmio', 'baseRevision': revision, 'sourceState': 'CLEAN', 'buildIdentity': identity,
        'sourceSnapshotSha256': hashlib.sha256(snapshot).hexdigest(), 'electron': artifact,
        'nativeCompileReceipt': native_record, 'nativeBuildVersion': native['buildVersion'], 'teamID': native['teamID'],
        'runtimeFiles': runtime, 'models': MODELS, 'symlinkCount': link_count,
        'bootstrapFiles': bootstrap_hashes, 'firstUseDownloadBytes': first_use['sizes']['downloadBytes'],
        'preparationRuntime': 'fixed shared Mac CPU manifest; includes unused pyvirtualcam library, not used by native camera output',
        'installation': {'method': 'Finder-place-destination-in-Applications-then-move-app-itself',
            'destinationFolder': 'Applications/BelkaAvatarCam', 'portableMarker': 'BelkaAvatarCam/belka-portable.json',
            'dataDirectory': 'Applications/BelkaAvatarCam/data', 'FinderGatekeeperAndWritableAcceptance': 'NOT_RUN'},
        'nativeCompilation': 'COMPILE_RECEIPT_AND_BYTES_VERIFIED', 'signing': 'NOT_RUN', 'notarization': 'NOT_RUN',
        'systemExtensionActivation': 'NOT_RUN', 'nativeConsumer': 'NOT_RUN', 'meetingApp': 'NOT_RUN',
        'deliveryState': 'staged-app-not-an-end-user-release'}
    write(resources / 'NATIVE-STAGE-RECEIPT.json', (json.dumps(receipt, indent=2) + '\n').encode())
    write(stage_root / 'STAGE-RECEIPT.json', (json.dumps(receipt, indent=2) + '\n').encode())
    return app, receipt, native


def signing_arguments(args, app, native):
    command = [args.node, 'tools/build-native-macos.mjs', '--out', str(Path(args.native_build).resolve()),
        '--arch', args.arch, '--team-id', native['teamID'], '--build-version', native['buildVersion'], '--app', str(app)]
    if args.sign:
        if not all((args.identity, args.host_profile, args.extension_profile)):
            raise ValueError('--sign requires explicit existing identity and both existing provisioning profiles')
        command += ['--sign', '--identity', args.identity, '--host-profile', args.host_profile, '--extension-profile', args.extension_profile]
    if args.notarize:
        if not args.sign or not args.keychain_profile: raise ValueError('--notarize requires --sign and an existing keychain profile')
        command += ['--notarize', '--keychain-profile', args.keychain_profile]
    if args.verify: command += ['--verify']
    return command


def add_installation_assets(archive):
    """Outside the sealed app: a fresh, empty Finder destination and explicit installation instructions."""
    for name, payload in [('BelkaAvatarCam/belka-portable.json', PORTABLE_MARKER), ('START-HERE.txt', NATIVE_INSTALL_TEXT)]:
        if name in archive.namelist(): raise ValueError('Native installation asset would overwrite an existing ZIP member')
        entry = zipfile.ZipInfo(name)
        entry.create_system = 3
        entry.external_attr = (stat.S_IFREG | 0o644) << 16
        archive.writestr(entry, payload, compress_type=zipfile.ZIP_DEFLATED)


def verify_installation_assets(archive):
    if archive.read('BelkaAvatarCam/belka-portable.json') != PORTABLE_MARKER or archive.read('START-HERE.txt') != NATIVE_INSTALL_TEXT:
        raise ValueError('Native Finder installation assets changed')
    names = archive.namelist()
    if len(names) != len(set(names)): raise ValueError('Duplicate native distribution ZIP members')
    if any(name.startswith('BelkaAvatarCam/') and name != 'BelkaAvatarCam/belka-portable.json' for name in names):
        raise ValueError('Native installation destination must not contain user data or extra files')


def release(args, app, receipt, native):
    # Always independently check sealed code, native identity, stapled ticket and Gatekeeper before making a ZIP.
    verify = signing_arguments(args, app, native)
    # Prior signing was explicit and separate; this check does not sign or upload a second time.
    verify = verify[:verify.index('--app') + 2] + ['--verify']
    subprocess.run(verify, cwd=ROOT, check=True)
    resources = app / 'Contents/Resources'
    for name, expected in receipt['runtimeFiles'].items():
        if sha256(resources / 'app/dist' / name) != expected: raise ValueError('Runtime changed since staging')
    for name, expected in receipt['bootstrapFiles'].items():
        if sha256(resources / 'runtime-bootstrap' / name) != expected: raise ValueError('First-use runtime bootstrap changed since staging')
    for name, (digest, size) in MODELS.items():
        file = resources / 'models' / name
        if sha256(file) != digest or file.stat().st_size != size: raise ValueError('Model changed since staging')
    if sha256(resources / 'licenses/SOURCE-CODE.zip') != receipt['sourceSnapshotSha256']: raise ValueError('Source snapshot changed since staging')
    links = validate_app_files(app, args.arch)
    if links != receipt['symlinkCount']: raise ValueError('App symbolic links changed after signing')
    now = dt.datetime.now(tz=dt.timezone.utc).strftime('%Y%m%dT%H%M%SZ')
    final = RELEASE / ('belka-avatar-cam-' + receipt['version'] + '-native-' + now + '-darwin-' + args.arch + '.zip')
    if final.exists(): raise ValueError('Refusing to overwrite a delivery ZIP')
    RELEASE.mkdir(exist_ok=True)
    subprocess.run(['ditto', '-c', '-k', '--sequesterRsrc', '--keepParent', str(app), str(final)], check=True)
    with zipfile.ZipFile(final, 'a') as archive:
        add_installation_assets(archive)
    if final.stat().st_size > 200_000_000: raise ValueError('Native Mac candidate exceeds the 200 MB main-package limit')
    if sum(file.stat().st_size for file in RELEASE.rglob('*') if file.is_file() and not file.is_symlink()) > 1_200_000_000:
        raise ValueError('Local release files exceed 1.2 GB; preserve existing files and review the explicit delivery inventory')
    with zipfile.ZipFile(final) as archive:
        if archive.testzip(): raise ValueError('Final ZIP CRC failure')
        verify_installation_assets(archive)
        for name, expected in receipt['runtimeFiles'].items():
            data = archive.read(app.name + '/Contents/Resources/app/dist/' + name)
            if hashlib.sha256(data).hexdigest() != expected: raise ValueError('Final ZIP runtime binding mismatch')
        for name, expected in receipt['bootstrapFiles'].items():
            if hashlib.sha256(archive.read(app.name + '/Contents/Resources/runtime-bootstrap/' + name)).hexdigest() != expected:
                raise ValueError('Final ZIP first-use runtime bootstrap mismatch')
        signed_parts = ['Contents/Info.plist', 'Contents/Resources/native-macos/belka-camera-producer',
            'Contents/Resources/native-macos/belka-camera-host.node',
            'Contents/Library/SystemExtensions/' + CONFIG['extensionBundleID'] + '.systemextension/Contents/Info.plist',
            'Contents/Library/SystemExtensions/' + CONFIG['extensionBundleID'] + '.systemextension/Contents/MacOS/BelkaCameraExtension']
        native_hashes = {}
        for part in signed_parts:
            data = (app / part).read_bytes()
            if archive.read(app.name + '/' + part) != data: raise ValueError('Final ZIP native byte mismatch')
            native_hashes[part] = hashlib.sha256(data).hexdigest()
        for name, (digest, _) in MODELS.items():
            if hashlib.sha256(archive.read(app.name + '/Contents/Resources/models/' + name)).hexdigest() != digest:
                raise ValueError('Final ZIP model binding mismatch')
        if hashlib.sha256(archive.read(app.name + '/Contents/Resources/licenses/SOURCE-CODE.zip')).hexdigest() != receipt['sourceSnapshotSha256']:
            raise ValueError('Final ZIP source snapshot mismatch')
        for file in app.rglob('*'):
            if file.is_symlink():
                name = app.name + '/' + file.relative_to(app).as_posix()
                if not stat.S_ISLNK(archive.getinfo(name).external_attr >> 16) or archive.read(name).decode() != os.readlink(file):
                    raise ValueError('Final ZIP symbolic link was not preserved')
    final_receipt = {**receipt, 'file': final.name, 'sha256': sha256(final), 'bytes': final.stat().st_size,
        'signedByProject': True, 'notarized': True, 'gatekeeper': 'PASS', 'createdUtc': now, 'signedNativeFiles': native_hashes,
        'systemExtensionActivation': 'NOT_RUN', 'nativeConsumer': 'NOT_RUN', 'meetingApp': 'NOT_RUN',
        'deliveryState': 'signed-notarized-review-candidate-until-native-and-receiver-acceptance'}
    write(final.with_suffix('.receipt.json'), (json.dumps(final_receipt, indent=2) + '\n').encode())
    write(final.with_suffix('.sha256'), (final_receipt['sha256'] + '  ' + final.name + '\n').encode())
    print(json.dumps({'zip': str(final), 'sha256': final_receipt['sha256'], 'nativeConsumer': 'NOT_RUN', 'meetingApp': 'NOT_RUN'}))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true')
    parser.add_argument('--arch', choices=MAC_TARGETS, default='arm64')
    parser.add_argument('--native-build', default=str(ROOT / 'build/native-macos'))
    parser.add_argument('--node', default='node')
    parser.add_argument('--release-app')
    parser.add_argument('--sign', action='store_true')
    parser.add_argument('--notarize', action='store_true')
    parser.add_argument('--verify', action='store_true')
    parser.add_argument('--release', action='store_true')
    parser.add_argument('--identity')
    parser.add_argument('--host-profile')
    parser.add_argument('--extension-profile')
    parser.add_argument('--keychain-profile')
    args = parser.parse_args()
    if args.check:
        if any((args.sign, args.notarize, args.verify, args.release, args.release_app)):
            raise ValueError('--check cannot be combined with staging/signing/release actions')
        records = []
        for arch in MAC_TARGETS:
            _, artifact, links = inspect_electron(arch)
            first_use, files = native_first_use_inputs(arch)
            records.append({'arch': arch, 'electronSHA256': artifact['sha256'], 'symlinkCount': links,
                'firstUseBootstrapFiles': len(files), 'firstUseDownloadBytes': first_use['sizes']['downloadBytes']})
        publication_notice_inputs(ROOT)
        for target in ('../../../escape', '/absolute', '../../external'):
            try: safe_link('Electron.app/Contents/link', target)
            except ValueError: pass
            else: raise AssertionError('Unsafe symlink accepted')
        print(json.dumps({'check': 'macos-stager-static-inputs', 'result': 'PASS', 'inputs': records,
            'nativeCompilation': 'NOT_RUN', 'appStaging': 'NOT_RUN', 'signing': 'NOT_RUN', 'meetingApp': 'NOT_RUN'}))
        return
    if sys.platform != 'darwin': raise ValueError('Real macOS staging requires an actual Mac and compiled native inputs; no Mac app/ZIP was created')
    if args.release_app:
        app = Path(args.release_app).resolve()
        if not within(ROOT / 'build', app) or app.name != 'Belka Avatar Cam.app': raise ValueError('Refusing a foreign/non-staged app')
        receipt = json.loads((app / 'Contents/Resources/NATIVE-STAGE-RECEIPT.json').read_text(encoding='utf-8-sig'))
        native, _ = compile_input(Path(args.native_build).resolve(), args.arch)
        if receipt['baseRevision'] != native['sourceGit'] or receipt['arch'] != args.arch: raise ValueError('Stage/compile receipt mismatch')
    else:
        app, receipt, native = stage(args)
    if args.sign or args.notarize or args.verify:
        subprocess.run(signing_arguments(args, app, native), cwd=ROOT, check=True)
    if args.release: release(args, app, receipt, native)
    else: print(json.dumps({'stagedApp': str(app), 'nativeCompilation': receipt['nativeCompilation'], 'meetingApp': 'NOT_RUN', 'ZIP': 'NOT_CREATED'}))


if __name__ == '__main__':
    try: main()
    except Exception as error:
        print('Mac native staging stopped: ' + str(error), file=sys.stderr)
        raise SystemExit(1)
