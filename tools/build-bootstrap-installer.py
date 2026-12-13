"""Build an unsigned Windows GUI installer from a verified bootstrap app ZIP.

No network, SDK install, runtime staging or product execution. Full builds are
explicit; --selftest-package uses only tiny fake files under a guarded temp root.
"""
from __future__ import annotations
import argparse
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import stat
import struct
import subprocess
import sys
import tempfile
import uuid
import zipfile

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / 'native/windows/bootstrap-installer'
CACHE = ROOT / '.cache/bootstrap-installer'
MAGIC = b'BELKA-SETUP-v1\0\0'
FOOTER = struct.Struct('<16sQQQQ32s32s')
MAX_BYTES = 200_000_000
MAX_MANIFEST = 1024 * 1024
FIRST_USE = {'firstUseDownloadBytes': 789_711_373, 'firstUseExpandedBytes': 1_395_437_567, 'firstUsePeakDiskBytes': 2_189_343_244}
PREFIX = 'Belka Avatar Cam-win32-x64/'
VERSION = '0.1.0-dev.6'
INSTALLER_UI_REVISION = '2'
PORTABLE_MARKER = b'{"schemaVersion":1,"kind":"belka-portable","dataDirectory":"data"}\n'
CHUNK = 1024 * 1024

def digest(file):
    result = hashlib.sha256()
    with Path(file).open('rb') as source:
        for chunk in iter(lambda: source.read(CHUNK), b''):
            result.update(chunk)
    return result.hexdigest()

def normal_path(file, *, missing=False):
    value = Path(os.path.abspath(file))
    cursor = Path(value.anchor)
    for part in value.parts[1:]:
        cursor /= part
        try:
            info = cursor.lstat()
        except FileNotFoundError:
            if missing:
                continue
            raise ValueError('Missing input: ' + str(cursor))
        if stat.S_ISLNK(info.st_mode) or getattr(info, 'st_file_attributes', 0) & 0x400:
            raise ValueError('Reparse paths are forbidden: ' + str(cursor))
    return value

def relative(name):
    if not isinstance(name, str) or not name or len(name) > 220 or re.search(r'[\\<>:"|?*\x00-\x1f\x7f]', name):
        raise ValueError('Unsafe payload path')
    for part in name.split('/'):
        if not part or part in ('.', '..') or part.endswith(('.', ' ')) or re.match(r'(?i)^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)', part):
            raise ValueError('Unsafe payload path: ' + name)
    return name

def compiler():
    candidate = Path(os.environ.get('WINDIR', r'C:\Windows')) / 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
    normal_path(candidate)
    return candidate

def compile_stub(destination, *, selftest=False):
    normal_path(destination.parent, missing=True)
    destination.parent.mkdir(parents=True, exist_ok=True)
    if destination.exists():
        raise ValueError('Compiler output already exists; use a fresh path')
    manifest = destination.with_suffix('.application.manifest')
    with manifest.open('x', encoding='utf-8') as output:
        output.write('''<?xml version="1.0" encoding="utf-8"?>
<assembly manifestVersion="1.0" xmlns="urn:schemas-microsoft-com:asm.v1">
<assemblyIdentity version="0.1.0.6" name="BelkaAvatarCam.BootstrapSetup"/>
<trustInfo xmlns="urn:schemas-microsoft-com:asm.v3"><security><requestedPrivileges><requestedExecutionLevel level="asInvoker" uiAccess="false"/></requestedPrivileges></security></trustInfo>
<compatibility xmlns="urn:schemas-microsoft-com:compatibility.v1"><application><supportedOS Id="{8e0f7a12-bfb3-4fe8-b9a5-48fd50a15a9a}"/></application></compatibility>
<application xmlns="urn:schemas-microsoft-com:asm.v3"><windowsSettings><dpiAware xmlns="http://schemas.microsoft.com/SMI/2005/WindowsSettings">true</dpiAware></windowsSettings></application>
</assembly>''')
    command = [str(compiler()), '/nologo', '/platform:x64', '/optimize+', '/checked+', '/langversion:5', '/codepage:65001', '/utf8output', '/nowarn:649',
        '/target:' + ('exe' if selftest else 'winexe'), '/out:' + str(destination), '/win32manifest:' + str(manifest)]
    if selftest:
        command += ['/define:SELFTEST']
    command += ['/reference:' + name for name in ['System.dll', 'System.Core.dll', 'System.Drawing.dll', 'System.Windows.Forms.dll', 'System.Web.Extensions.dll', 'System.IO.Compression.dll']]
    command += [str(normal_path(SOURCE / 'Setup.cs')), str(normal_path(SOURCE / 'SelfTest.cs'))]
    result = subprocess.run(command, capture_output=True, text=True, encoding='utf-8', errors='replace', timeout=60, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    if result.returncode:
        raise RuntimeError('C# compile failed:\n' + result.stdout + result.stderr)
    if not destination.is_file() or not 4096 <= destination.stat().st_size <= 2_097_152:
        raise ValueError('Unexpected installer stub size')
    return {'compiler': str(compiler()), 'stubBytes': destination.stat().st_size, 'stubSha256': digest(destination), 'diagnostics': result.stdout.strip()}

def installer_metadata():
    return {'installerUiRevision': INSTALLER_UI_REVISION,
            'installerSources': {name: digest(SOURCE / name) for name in ('Setup.cs', 'SelfTest.cs')}}


def app_payload_identity(receipt):
    # This identity belongs to the existing application payload, not this setup
    # source revision or the current checkout/build-info on the packaging machine.
    value = receipt.get('buildIdentity')
    if receipt.get('kind') != 'windows-bootstrap-app' or receipt.get('version') != VERSION or receipt.get('target') != 'win32-x64' or not isinstance(value, dict):
        raise ValueError('An explicit verified app payload receipt with buildIdentity is required; use the main builder with that receipt')
    fingerprint = value.get('sourceFingerprint')
    revision = value.get('sourceRevision')
    if value.get('schemaVersion') != 1 or value.get('version') != VERSION or not isinstance(fingerprint, str) or not re.fullmatch('[a-f0-9]{64}', fingerprint) or value.get('buildHash') != fingerprint[:12] or revision is not None and (not isinstance(revision, str) or not re.fullmatch('[a-f0-9]{40}', revision)):
        raise ValueError('Payload receipt application identity is invalid')
    identity = {'buildIdentity': json.loads(json.dumps(value)), 'appBuildHash': value['buildHash'], 'appSourceRevision': revision}
    if 'rebuildProvenance' in receipt:
        provenance = receipt['rebuildProvenance']
        if (not isinstance(provenance, dict) or provenance.get('kind') != 'SANITIZED_REBUILD'
                or provenance.get('rebuiltSourceCommit') != revision or provenance.get('buildIdentity') != value
                or provenance.get('publicationStatus') != 'NOT_PUBLISHED'):
            raise ValueError('Rebuild receipt identity or build-time publication snapshot differs')
        identity['rebuildProvenance'] = json.loads(json.dumps(provenance))
        identity['rebuildPublicationStatusScope'] = 'Build-time snapshot only; later server publication evidence is recorded separately without rewriting this receipt.'
    return identity


def verify_rebuild_binding(receipt, known, payload_json):
    """Bind optional new metadata to payload bytes and the exact clean source commit.

    Tiny historical fixtures without either provenance field/member keep their
    existing contract. A sidecar alone cannot add or strip rebuild identity.
    """
    member = 'resources/rebuild-provenance.json'
    has_receipt = 'rebuildProvenance' in receipt
    if has_receipt != (member in known):
        raise ValueError('Rebuild provenance must exist in both payload and receipt')
    if not has_receipt:
        return
    identity = app_payload_identity(receipt)['buildIdentity']
    names = ['resources/REBUILD-PROVENANCE.json', 'resources/app/dist/build-info.json', 'resources/app/package.json']
    if any(name not in payload_json for name in names) or 'source-code.zip' not in known:
        raise ValueError('Rebuild payload requires provenance, build-info, app metadata and clean source snapshot')
    provenance = payload_json[names[0]]
    if provenance != receipt['rebuildProvenance'] or payload_json[names[1]] != identity:
        raise ValueError('Payload provenance/build-info differs from its sidecar identity')
    from historical_rebuild import git_source_zip, rebuild_provenance_bytes
    canonical_source, context = git_source_zip(ROOT)
    source = known['source-code.zip']
    if source['bytes'] != len(canonical_source) or source['sha256'] != hashlib.sha256(canonical_source).hexdigest():
        raise ValueError('Embedded source snapshot differs from the exact clean committed rebuild source')
    expected = json.loads(rebuild_provenance_bytes(ROOT, identity, canonical_source))
    if provenance != expected or provenance.get('rebuiltSourceCommit') != context['rebuiltSourceCommit']:
        raise ValueError('Payload rebuild provenance differs from the reviewed clean source context')
    app = payload_json[names[2]]
    marker = {key: provenance[key] for key in ('schemaVersion', 'kind', 'family', 'label', 'historicalTag', 'historicalFingerprint', 'safeSourceRef', 'rebuildDate')}
    if (not isinstance(app, dict) or app.get('belkaHistoricalRebuild') != marker
            or app.get('version') != identity['version'] or app.get('main') != 'dist/main.cjs'):
        raise ValueError('Packaged application metadata differs from its historical rebuild identity')


def validate_payload(payload, receipt):
    normal_path(payload)
    if payload.stat().st_size > MAX_BYTES:
        raise ValueError('Payload exceeds the 200 MB delivery limit')
    if receipt.get('schemaVersion') != 1 or receipt.get('kind') != 'windows-bootstrap-app' or receipt.get('target') != 'win32-x64' or receipt.get('version') != VERSION or receipt.get('file') != payload.name:
        raise ValueError('Expected the verified Windows dev.6 folder-install bootstrap app receipt')
    if receipt.get('bytes') != payload.stat().st_size or receipt.get('sha256') != digest(payload):
        raise ValueError('Payload ZIP does not match its verified receipt')
    sizes = receipt.get('bootstrap', {}).get('sizes', {})
    for source, expected in [('totalDownloadBytes', FIRST_USE['firstUseDownloadBytes']), ('expandedBytes', FIRST_USE['firstUseExpandedBytes']), ('peakDiskBytes', FIRST_USE['firstUsePeakDiskBytes'])]:
        if sizes.get(source) != expected:
            raise ValueError('First-use disclosure differs from the fixed runtime manifest')
    rows = receipt.get('files')
    if not isinstance(rows, list) or not 1 <= len(rows) <= 10_000:
        raise ValueError('Payload receipt requires its complete file inventory')
    known, files = {}, []
    for row in rows:
        name = row.get('path')
        if not isinstance(name, str) or not name.startswith(PREFIX):
            raise ValueError('Unexpected payload root')
        name = relative(name[len(PREFIX):])
        if name.casefold() == 'data' or name.casefold().startswith('data/'):
            raise ValueError('Application payload must never contain private data files')
        if name.casefold() in known or name.casefold() == '_belka-install.json' or type(row.get('bytes')) is not int or not 0 <= row['bytes'] <= 1_000_000_000 or not re.fullmatch('[a-f0-9]{64}', row.get('sha256', '')):
            raise ValueError('Invalid payload file inventory')
        mapped = {'path': name, 'bytes': row['bytes'], 'sha256': row['sha256']}
        known[name.casefold()] = mapped
        files.append(mapped)
    for name in known:
        parts = name.split('/')
        if any('/'.join(parts[:index]) in known for index in range(1, len(parts))):
            raise ValueError('Payload file/directory collision')
    payload_json = {}
    binding_required = 'rebuildProvenance' in receipt or 'resources/rebuild-provenance.json' in known
    json_limits = {'resources/REBUILD-PROVENANCE.json': 65536, 'resources/app/dist/build-info.json': 16384, 'resources/app/package.json': 16384} if binding_required else {}
    with zipfile.ZipFile(payload) as archive:
        if len(archive.infolist()) != len(files):
            raise ValueError('ZIP entries differ from receipt')
        seen = set()
        for info in archive.infolist():
            if not info.filename.startswith(PREFIX):
                raise ValueError('Unexpected ZIP root')
            name = relative(info.filename[len(PREFIX):])
            row = known.get(name.casefold())
            mode = (info.external_attr >> 16) & 0xf000
            if row is None or row['path'] != name or name.casefold() in seen or info.file_size != row['bytes'] or mode not in (0, 0x8000) or info.external_attr & 0x410 or info.flag_bits & 1 or info.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED):
                raise ValueError('Unsafe, duplicate or changed ZIP entry')
            seen.add(name.casefold())
            with archive.open(info) as source:
                calculated = hashlib.sha256()
                count = 0
                marker_bytes = bytearray()
                binding_bytes = bytearray()
                for chunk in iter(lambda: source.read(CHUNK), b''):
                    calculated.update(chunk)
                    count += len(chunk)
                    if name in json_limits:
                        if count > json_limits[name]:
                            raise ValueError('Rebuild JSON metadata exceeds its bound')
                        binding_bytes.extend(chunk)
                    if name == 'belka-portable.json':
                        if count > 4096:
                            raise ValueError('Application data marker exceeds its bound')
                        marker_bytes.extend(chunk)
                if count != row['bytes'] or calculated.hexdigest() != row['sha256']:
                    raise ValueError('ZIP file hash differs from receipt')
                if name in json_limits:
                    payload_json[name] = json.loads(binding_bytes.decode('utf-8'))
                if name == 'belka-portable.json':
                    marker_value = json.loads(marker_bytes)
                    if not isinstance(marker_value, dict) or type(marker_value.get('schemaVersion')) is not int or marker_value != {'schemaVersion': 1, 'kind': 'belka-portable', 'dataDirectory': 'data'}:
                        raise ValueError('Application data marker differs from its fixed schema')
    verify_rebuild_binding(receipt, known, payload_json)
    expanded = sum(row['bytes'] for row in files)
    if not 0 < expanded <= 1_000_000_000 or 'belka avatar cam.exe' not in known or 'belka-portable.json' not in known:
        raise ValueError('Payload expansion or entry point is invalid')
    return {'schemaVersion': 1, 'kind': 'belka-bootstrap-setup-v1', 'version': receipt['version'], 'target': 'win32-x64', 'rootPrefix': PREFIX,
        'executable': 'Belka Avatar Cam.exe', 'payloadBytes': payload.stat().st_size, 'payloadSha256': receipt['sha256'], 'expandedBytes': expanded, **FIRST_USE, 'files': files}

def append_bundle(stub, payload, manifest, destination):
    encoded = json.dumps(manifest, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
    if len(encoded) > MAX_MANIFEST - 1024:
        raise ValueError('Complete payload manifest exceeds the 1 MiB bound')
    predicted = stub.stat().st_size + payload.stat().st_size + len(encoded) + FOOTER.size
    if predicted > MAX_BYTES:
        raise ValueError('Single EXE would exceed 200 MB; no installer was written')
    normal_path(destination, missing=True)
    if shutil.disk_usage(destination.parent).free < predicted + 1024 * 1024:
        raise ValueError('Insufficient free space for this single EXE')
    with destination.open('xb') as output:
        for file in (stub, payload):
            with file.open('rb') as source:
                shutil.copyfileobj(source, output, CHUNK)
        output.write(encoded)
        output.write(FOOTER.pack(MAGIC, stub.stat().st_size, payload.stat().st_size, stub.stat().st_size + payload.stat().st_size, len(encoded), bytes.fromhex(manifest['payloadSha256']), hashlib.sha256(encoded).digest()))
        output.flush()
        os.fsync(output.fileno())
    if destination.stat().st_size != predicted:
        raise ValueError('Incomplete installer write; partial preserved')
    return {'bytes': predicted, 'sha256': digest(destination), 'manifestBytes': len(encoded), 'manifestSha256': hashlib.sha256(encoded).hexdigest(), 'payloadBytes': payload.stat().st_size, 'payloadSha256': manifest['payloadSha256'], 'appExpandedBytes': manifest['expandedBytes'], 'entryCount': len(manifest['files']), **FIRST_USE}

def invoke_verifier(stub, bundle):
    result = subprocess.run([str(stub), '--verify-payload', str(bundle)], capture_output=True, text=True, encoding='utf-8', errors='replace', timeout=600, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    try:
        value = json.loads(result.stdout)
    except ValueError as error:
        raise RuntimeError('Verifier did not return bounded JSON: ' + result.stdout[:4096] + result.stderr[:4096]) from error
    if result.returncode or value.get('status') != 'pass':
        raise ValueError('Read-only verifier failed: ' + json.dumps(value, ensure_ascii=False))
    return value

def selftest_package():
    # Fake executable bytes are deliberately never launched. Production install is not invoked.
    fixture = Path(tempfile.gettempdir()) / ('.belka-installer-fixture-' + uuid.uuid4().hex)
    normal_path(fixture, missing=True)
    fixture.mkdir()
    (fixture / 'FIXTURE-GUARD.txt').write_bytes(b'Belka installer isolated fixture v1\n')
    (fixture / 'junction-outside').mkdir()
    (fixture / 'junction-outside/keep.txt').write_bytes(b'outside stays untouched')
    # A real same-fixture NTFS junction; hidden helper, no elevated privilege needed.
    for link_name in ('linked-target', 'private-data-link', 'private-root-link'):
        junction = "New-Item -ItemType Junction -Path '" + str(fixture / link_name).replace("'", "''") + "' -Target '" + str(fixture / 'junction-outside').replace("'", "''") + "' -ErrorAction Stop | Out-Null"
        subprocess.run(['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', junction], check=True, capture_output=True, timeout=30, creationflags=0x08000000)
    stub = fixture / 'stub.exe'
    compiled = compile_stub(stub, selftest=True)
    contents = [('Belka Avatar Cam.exe', b'MZ tiny non-executable fixture\n'), ('resources/fixture.txt', b'tiny local fixture\n'), ('belka-portable.json', PORTABLE_MARKER)]
    def create(name, *, entries=None, mutate=None, manifest_entries=None, version=VERSION):
        rows = entries if entries is not None else contents
        archive = fixture / (name + '.zip')
        class StreamingSink:
            def __init__(self, target):
                self.target = target
            def write(self, data):
                return self.target.write(data)
            def tell(self):
                return self.target.tell()
            def seek(self, *_):
                raise OSError('Nonseekable fixture matches production stream_plan')
            def flush(self):
                self.target.flush()
        with archive.open('xb') as target, zipfile.ZipFile(StreamingSink(target), 'w', compression=zipfile.ZIP_DEFLATED) as output:
            for path, data in rows:
                info = zipfile.ZipInfo(PREFIX + path)
                info.compress_type = zipfile.ZIP_DEFLATED
                info.external_attr = (0o100644 << 16)
                if name == 'symlink' and path == 'resources/fixture.txt':
                    info.external_attr = 0o120777 << 16
                with output.open(info, 'w', force_zip64=True) as entry:
                    entry.write(data)
        if name == 'bad-central':
            with archive.open('r+b') as changed:
                changed.seek(-14, 2)
                changed.write(struct.pack('<HH', 65535, 65535))
        if name == 'bad-local-name':
            with archive.open('r+b') as changed:
                changed.seek(30)
                changed.write(b'X')
        manifest_rows = [{'path': path, 'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest()} for path, data in (manifest_entries if manifest_entries is not None else contents)]
        manifest = {'schemaVersion': 1, 'kind': 'belka-bootstrap-setup-v1', 'version': version, 'target': 'win32-x64', 'rootPrefix': PREFIX, 'executable': 'Belka Avatar Cam.exe',
            'payloadBytes': archive.stat().st_size, 'payloadSha256': digest(archive), 'expandedBytes': sum(row['bytes'] for row in manifest_rows), **FIRST_USE, 'files': manifest_rows}
        if mutate:
            mutate(manifest)
        bundle = fixture / (name + '.exe')
        append_bundle(stub, archive, manifest, bundle)
        return bundle
    create('good')
    legacy = [row for row in contents if row[0] != 'belka-portable.json']
    create('legacy', entries=legacy, manifest_entries=legacy, version='0.1.0-dev.4')
    create('previous-version', version='0.1.0-dev.5')
    create('missing-previous-marker', entries=legacy, manifest_entries=legacy, version='0.1.0-dev.5')
    private_payload = contents + [('data/private.txt', b'must never ship user data')]
    create('private-payload', entries=private_payload, manifest_entries=private_payload)
    invalid_marker = [row if row[0] != 'belka-portable.json' else (row[0], b'{"schemaVersion":1,"kind":"belka-portable","dataDirectory":"../outside"}') for row in contents]
    create('invalid-marker', entries=invalid_marker, manifest_entries=invalid_marker)
    long_rows = contents + [('resources/runtime-bootstrap/assets/licenses/wheels/opencv-python-headless/c9025a9fcfa511d5-haarcascade_license_plate_rus_16stages.xml', b'tiny long-path license\n')]
    create('long-license', entries=long_rows, manifest_entries=long_rows)
    create('traversal', entries=[contents[0], ('../outside.txt', contents[1][1]), contents[2]])
    create('symlink')
    create('duplicate', entries=contents + [('BELKA AVATAR CAM.EXE', b'other')])
    create('bad-central')
    create('bad-local-name')
    bad = create('bad-hash')
    with bad.open('r+b') as output:
        output.seek(stub.stat().st_size + 12)
        current = output.read(1)
        output.seek(-1, 1)
        output.write(bytes([current[0] ^ 1]))
    create('bad-entry', mutate=lambda value: value['files'][1].update(sha256='0' * 64))
    bad_footer = create('bad-footer')
    with bad_footer.open('r+b') as output:
        output.seek(-FOOTER.size + 16, 2)
        output.write(struct.pack('<Q', 2**63 - 1))
    result = subprocess.run([str(stub), '--selftest-package', str(fixture)], capture_output=True, text=True, encoding='utf-8', errors='replace', timeout=120, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    try:
        evidence = json.loads(result.stdout)
    except ValueError as error:
        raise RuntimeError('Selftest failed without JSON: ' + result.stdout + result.stderr) from error
    # Exercise the real winexe entry point in read-only mode, still with a 50-byte app fixture.
    production = fixture / 'production-stub.exe'
    production_compiled = compile_stub(production)
    fake_receipt = {'schemaVersion': 1, 'kind': 'windows-bootstrap-app', 'version': VERSION, 'target': 'win32-x64', 'file': 'good.zip',
        'bytes': (fixture / 'good.zip').stat().st_size, 'sha256': digest(fixture / 'good.zip'),
        'bootstrap': {'sizes': {'totalDownloadBytes': FIRST_USE['firstUseDownloadBytes'], 'expandedBytes': FIRST_USE['firstUseExpandedBytes'], 'peakDiskBytes': FIRST_USE['firstUsePeakDiskBytes']}},
        'files': [{'path': PREFIX + name, 'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest()} for name, data in contents]}
    python_checks = []
    try:
        manifest = validate_payload(fixture / 'good.zip', fake_receipt)
        production_bundle = fixture / 'production-good.exe'
        append_bundle(production, fixture / 'good.zip', manifest, production_bundle)
        production_verification = invoke_verifier(production, production_bundle)
        python_checks.append({'name': 'production winexe read-only verifier and Python receipt contract', 'status': 'pass', 'verification': production_verification})
    except Exception as error:
        python_checks.append({'name': 'production winexe read-only verifier and Python receipt contract', 'status': 'failed', 'error': str(error)})
    changed = json.loads(json.dumps(fake_receipt))
    changed['sha256'] = '0' * 64
    try:
        validate_payload(fixture / 'good.zip', changed)
        python_checks.append({'name': 'builder refuses receipt SHA mismatch before output', 'status': 'failed'})
    except ValueError:
        python_checks.append({'name': 'builder refuses receipt SHA mismatch before output', 'status': 'pass'})
    evidence.setdefault('tests', []).extend(python_checks)
    evidence['passed'] = sum(row['status'] == 'pass' for row in evidence['tests'])
    evidence['failed'] = sum(row['status'] != 'pass' for row in evidence['tests'])
    evidence['status'] = 'pass' if evidence['failed'] == 0 else 'failed'
    evidence.update({'createdUtc': dt.datetime.now(dt.timezone.utc).isoformat(), 'fixtureRoot': str(fixture), 'compiler': compiled, 'productionCompiler': production_compiled, 'sourceHashes': {file.name: digest(file) for file in (SOURCE / 'Setup.cs', SOURCE / 'SelfTest.cs', Path(__file__))}, 'firstUseDisclosures': FIRST_USE})
    destination = ROOT / 'artifacts/local/bootstrap-installer-proof' / dt.datetime.now(dt.timezone.utc).strftime('%Y%m%dT%H%M%SZ')
    normal_path(destination, missing=True)
    destination.mkdir(parents=True)
    (destination / 'evidence.json').write_text(json.dumps(evidence, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    (destination / 'stdout.json').write_text(result.stdout + '\n', encoding='utf-8')
    (destination / 'stderr.txt').write_text(result.stderr, encoding='utf-8')
    screenshots = []
    for name in ['installer-fixture.png', 'installer-progress-fixture.png']:
        screenshot = fixture / name
        if screenshot.exists():
            if screenshot.stat().st_size > 500000:
                raise ValueError('Offscreen UI screenshot exceeds 500KB')
            shutil.copyfile(screenshot, destination / screenshot.name)
            screenshots.append({'path': str(destination / screenshot.name), 'bytes': screenshot.stat().st_size, 'sha256': digest(screenshot), 'windowShown': False, 'fixtureOnly': True})
    if screenshots:
        evidence['offscreenScreenshot'] = screenshots[0]
        evidence['offscreenScreenshots'] = screenshots
        (destination / 'evidence.json').write_text(json.dumps(evidence, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'evidence': str(destination / 'evidence.json'), 'status': evidence.get('status'), 'passed': evidence.get('passed'), 'failed': evidence.get('failed'), 'fixtureRoot': str(fixture)}, ensure_ascii=False))
    if result.returncode or evidence['failed']:
        raise SystemExit(result.returncode or 1)
    # The bounded <1MB fixture is retained with its guard so failures remain reviewable.
    return evidence

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--selftest-package', action='store_true', help='compile and run only tiny guarded no-GUI fixtures')
    parser.add_argument('--payload', type=Path)
    parser.add_argument('--receipt', type=Path)
    parser.add_argument('--output', type=Path, help='new .exe under .cache/bootstrap-installer; never writes release directly')
    args = parser.parse_args()
    if args.selftest_package:
        if args.payload or args.receipt or args.output:
            parser.error('Selftest cannot be mixed with full payload arguments')
        selftest_package()
        return
    if not args.payload or not args.receipt or not args.output:
        parser.error('Specify --selftest-package, or all of --payload/--receipt/--output')
    payload = normal_path(args.payload)
    receipt_file = normal_path(args.receipt)
    if receipt_file.stat().st_size > 4 * 1024 * 1024:
        raise ValueError('Payload receipt exceeds 4 MiB')
    payload_receipt = json.loads(receipt_file.read_text(encoding='utf-8-sig'))
    manifest = validate_payload(payload, payload_receipt)
    app_identity = app_payload_identity(payload_receipt)
    destination = normal_path(args.output, missing=True)
    cache = normal_path(CACHE, missing=True)
    if not destination.is_relative_to(cache) or destination.suffix.lower() != '.exe':
        raise ValueError('Full installer output must be a new .exe inside .cache/bootstrap-installer')
    destination.parent.mkdir(parents=True, exist_ok=True)
    if destination.exists() or destination.with_suffix('.receipt.json').exists():
        raise ValueError('Installer/receipt already exists; use a new versioned filename')
    stub = destination.with_name(destination.stem + '.stub.exe')
    compiled = compile_stub(stub)
    partial = destination.with_name(destination.stem + '.partial.exe')
    measured = append_bundle(stub, payload, manifest, partial)
    verification = invoke_verifier(stub, partial)
    partial.rename(destination)
    receipt = {'schemaVersion': 1, 'kind': 'windows-bootstrap-installer', 'file': destination.name, 'version': manifest['version'], 'target': 'win32-x64', 'createdUtc': dt.datetime.now(dt.timezone.utc).isoformat(),
        **measured, **installer_metadata(), **app_identity, 'inputReceiptSha256': digest(receipt_file), 'compiler': compiled, 'verification': verification, 'signedByProject': False, 'productExecuted': False, 'guiOpened': False,
        'portable': True, 'dataDirectory': 'data', 'defaultCreatesShortcuts': False, 'registersApplicationUninstaller': False,
        'applicationStaged': False, 'firstUseInstall': 'not-tested', 'realOSConsumer': 'not-tested', 'Webex': 'not-tested',
        'storagePolicy': 'Candidate remains in dedicated cache. Source ZIP is preserved; root must retire the intermediate ZIP before publishing EXE plus receipt under the release budget.'}
    with destination.with_suffix('.receipt.json').open('x', encoding='utf-8') as output:
        output.write(json.dumps(receipt, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps({'installer': str(destination), 'receipt': str(destination.with_suffix('.receipt.json')), **measured}, ensure_ascii=False))

if __name__ == '__main__':
    main()
