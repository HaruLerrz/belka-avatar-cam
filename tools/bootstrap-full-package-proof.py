"""Verify or install a finished SFX with the production algorithm in guarded Temp.

Default inspection is read-only. --install explicitly extracts the app only,
never starts it or creates shortcuts. No existing proof/cache/runtime is removed.
"""
from __future__ import annotations
import argparse
import datetime as dt
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import uuid
import zipfile

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / 'native/windows/bootstrap-installer'
CACHE = ROOT / '.cache/bootstrap-full-package-proof'
GUARD = b'Belka bootstrap full package proof v1\n'

def sha(file):
    value = hashlib.sha256()
    with Path(file).open('rb') as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b''):
            value.update(chunk)
    return value.hexdigest()

def normal(file, missing=False):
    value = Path(os.path.abspath(file))
    cursor = Path(value.anchor)
    for part in value.parts[1:]:
        cursor /= part
        try:
            info = cursor.lstat()
        except FileNotFoundError:
            if missing:
                continue
            raise ValueError('Missing proof input: ' + str(cursor))
        if stat.S_ISLNK(info.st_mode) or getattr(info, 'st_file_attributes', 0) & 0x400:
            raise ValueError('Reparse proof paths are forbidden')
    return value

def helper():
    spec = importlib.util.spec_from_file_location('belka_sfx_source_helpers', ROOT / 'tools/build-bootstrap-installer.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

def compile_runner(folder):
    normal(folder, True)
    folder.mkdir(parents=True, exist_ok=False)
    compiler = Path(os.environ.get('WINDIR', r'C:\Windows')) / 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
    normal(compiler)
    runner = folder / 'BelkaBootstrapFullPackageProof.exe'
    manifest = folder / 'runner.manifest'
    manifest.write_text('''<?xml version="1.0" encoding="utf-8"?>
<assembly manifestVersion="1.0" xmlns="urn:schemas-microsoft-com:asm.v1">
<assemblyIdentity version="0.1.0.6" name="BelkaAvatarCam.FullPackageProof"/>
<trustInfo xmlns="urn:schemas-microsoft-com:asm.v3"><security><requestedPrivileges><requestedExecutionLevel level="asInvoker" uiAccess="false"/></requestedPrivileges></security></trustInfo>
<compatibility xmlns="urn:schemas-microsoft-com:compatibility.v1"><application><supportedOS Id="{8e0f7a12-bfb3-4fe8-b9a5-48fd50a15a9a}"/></application></compatibility>
</assembly>''', encoding='utf-8')
    command = [str(compiler), '/nologo', '/target:exe', '/platform:x64', '/optimize+', '/checked+', '/langversion:5', '/codepage:65001', '/utf8output', '/nowarn:649',
        '/main:BelkaAvatarCam.BootstrapSetup.FullPackageProof', '/out:' + str(runner), '/win32manifest:' + str(manifest)]
    command += ['/reference:' + name for name in ['System.dll', 'System.Core.dll', 'System.Drawing.dll', 'System.Windows.Forms.dll', 'System.Web.Extensions.dll', 'System.IO.Compression.dll']]
    command += [str(normal(SOURCE / 'Setup.cs')), str(normal(SOURCE / 'FullPackageProof.cs'))]
    result = subprocess.run(command, capture_output=True, text=True, encoding='utf-8', errors='replace', timeout=60, creationflags=0x08000000)
    if result.returncode:
        raise RuntimeError('Independent console runner compile failed:\n' + result.stdout + result.stderr)
    if not runner.is_file() or not 4096 <= runner.stat().st_size <= 200000:
        raise ValueError('Unexpected console runner size')
    return runner, {'compiler': str(compiler), 'bytes': runner.stat().st_size, 'sha256': sha(runner), 'entryPoint': 'BelkaAvatarCam.BootstrapSetup.FullPackageProof', 'selftestDefined': False, 'diagnostics': result.stdout.strip()}

def guarded_root(requested=None, *, wrong_guard=False):
    root = requested or (Path(tempfile.gettempdir()) / ('BelkaBootstrapFullProof-' + uuid.uuid4().hex))
    if not root.is_absolute():
        raise ValueError('Proof root must be explicit and absolute')
    root = normal(root, True)
    temporary = normal(Path(tempfile.gettempdir()))
    if root.parent != temporary or not re.fullmatch('BelkaBootstrapFullProof-[a-f0-9]{32}', root.name):
        raise ValueError('Proof root must be a direct Temp child named BelkaBootstrapFullProof-<32 lowercase hex>')
    if root.exists():
        raise ValueError('Proof root already exists; it is preserved, never reused or cleaned')
    root.mkdir()
    with (root / 'FULL-PROOF-GUARD.txt').open('xb') as output:
        output.write(b'wrong guard\n' if wrong_guard else GUARD)
    return root

def run(runner, args, timeout):
    started = dt.datetime.now(dt.timezone.utc)
    try:
        result = subprocess.run([str(runner), *args], capture_output=True, text=True, encoding='utf-8', errors='replace', timeout=timeout, creationflags=0x08000000)
        output, stderr, code = result.stdout, result.stderr, result.returncode
    except subprocess.TimeoutExpired as error:
        # subprocess.run terminates only its own no-child console runner. Retain all proof files.
        output = (error.stdout or b'').decode('utf-8', 'replace') if isinstance(error.stdout, bytes) else error.stdout or ''
        stderr = 'Owned proof runner exceeded the explicit deadline; guarded files are preserved.'
        code = -1
    if len(output.encode('utf-8')) > 4 * 1024 * 1024 or len(stderr.encode('utf-8')) > 1024 * 1024:
        raise ValueError('Proof process output exceeded its bound')
    events = [json.loads(line) for line in output.splitlines() if line.strip()]
    finals = [event for event in events if event.get('eventType') == 'result']
    final = finals[-1] if len(finals) == 1 else {'status': 'FAIL', 'code': 'missing_result'}
    return {'startedUtc': started.isoformat(), 'finishedUtc': dt.datetime.now(dt.timezone.utc).isoformat(), 'exitCode': code, 'result': final,
        'stdout': output, 'stderr': stderr, 'progressEvents': sum(event.get('eventType') == 'progress' for event in events)}

def arguments(mode, setup, digest, root):
    return [mode, '--setup', str(setup), '--sha256', digest, '--root', str(root)]

def write_evidence(value):
    folder = ROOT / 'artifacts/local/bootstrap-full-package-proof' / (dt.datetime.now(dt.timezone.utc).strftime('%Y%m%dT%H%M%SZ') + '-' + uuid.uuid4().hex[:8])
    normal(folder, True)
    folder.mkdir(parents=True, exist_ok=False)
    value['sourceHashes'] = {str(file.relative_to(ROOT)).replace('\\', '/'): sha(file) for file in [SOURCE / 'Setup.cs', SOURCE / 'FullPackageProof.cs', Path(__file__)]}
    value['evidencePath'] = str(folder / 'evidence.json')
    (folder / 'evidence.json').write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'status': value['status'], 'evidence': value['evidencePath'], 'installedTarget': value.get('run', {}).get('result', {}).get('installedTarget'), 'applicationExecuted': False, 'guiOpened': False}, ensure_ascii=False))
    return value

def selftest():
    work = normal(CACHE / ('arguments-' + uuid.uuid4().hex), True)
    runner, compiled = compile_runner(work)
    build = helper()
    payload = work / 'tiny.zip'
    rows = [('Belka Avatar Cam.exe', b'MZ never executed tiny fixture\n'), ('resources/fixture.txt', b'no full application here\n'), ('belka-portable.json', build.PORTABLE_MARKER)]
    with zipfile.ZipFile(payload, 'x', compression=zipfile.ZIP_DEFLATED) as output:
        for name, data in rows:
            info = zipfile.ZipInfo(build.PREFIX + name)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o100644 << 16
            with output.open(info, 'w', force_zip64=True) as target:
                target.write(data)
    manifest = {'schemaVersion': 1, 'kind': 'belka-bootstrap-setup-v1', 'version': build.VERSION, 'target': 'win32-x64', 'rootPrefix': build.PREFIX, 'executable': 'Belka Avatar Cam.exe',
        'payloadBytes': payload.stat().st_size, 'payloadSha256': sha(payload), 'expandedBytes': sum(len(data) for _, data in rows), **build.FIRST_USE,
        'files': [{'path': name, 'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest()} for name, data in rows]}
    setup = work / 'tiny-format-fixture.exe'
    # Merely reads this SFX-shaped file: its fake executable and stub are never launched.
    build.append_bundle(runner, payload, manifest, setup)
    digest = sha(setup)
    cases = []
    roots = []
    for name, mode, input_path, input_sha, wrong_guard, expected in [
        ('read-only tiny format inspection', '--inspect', setup, digest, False, None),
        ('wrong whole-executable SHA refused', '--inspect', setup, '0' * 64, False, 'setup_sha'),
        ('relative setup path refused', '--inspect', Path('tiny-format-fixture.exe'), digest, False, 'arguments'),
        ('incorrect Temp guard refused', '--inspect', setup, digest, True, 'guard'),
        ('unknown mode never reaches production GUI', '--unknown', setup, digest, False, 'arguments')]:
        root = guarded_root(wrong_guard=wrong_guard)
        roots.append(str(root))
        result = run(runner, arguments(mode, input_path, input_sha, root), 30)
        actual = result['result']
        passed = (result['exitCode'] == 0 and actual.get('status') == 'PASS' and actual.get('runnerFilesWritten') is False) if expected is None else (result['exitCode'] != 0 and actual.get('code') == expected)
        if sorted(file.name for file in root.iterdir()) != ['FULL-PROOF-GUARD.txt']:
            passed = False
        cases.append({'name': name, 'status': 'PASS' if passed else 'FAIL', **result})
    evidence = {'schemaVersion': 1, 'scope': 'Tiny parameter and read-only inspect tests only; full package was not installed', 'status': 'PASS' if all(case['status'] == 'PASS' for case in cases) else 'FAIL',
        'tests': cases, 'passed': sum(case['status'] == 'PASS' for case in cases), 'failed': sum(case['status'] != 'PASS' for case in cases), 'compiler': compiled, 'fixtureWork': str(work), 'guardedRoots': roots,
        'fullPayloadExtracted': False, 'applicationExecuted': False, 'guiOpened': False, 'shortcutsCreated': False, 'networkUsed': False, 'existingDataCleaned': False}
    write_evidence(evidence)
    if evidence['status'] != 'PASS':
        raise SystemExit(1)

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--selftest-arguments', action='store_true')
    parser.add_argument('--setup', type=Path)
    parser.add_argument('--sha256')
    parser.add_argument('--proof-root', type=Path)
    parser.add_argument('--install', action='store_true', help='explicitly extract the complete app under fresh guarded Temp; never launch it')
    parser.add_argument('--timeout-seconds', type=int, default=900)
    args = parser.parse_args()
    if args.selftest_arguments:
        if args.setup or args.sha256 or args.proof_root or args.install:
            parser.error('Selftest cannot be combined with full payload arguments')
        selftest()
        return
    if not args.setup or not args.setup.is_absolute() or not re.fullmatch('[a-f0-9]{64}', args.sha256 or ''):
        parser.error('Provide --setup as an absolute path and its explicit lowercase --sha256')
    if not 10 <= args.timeout_seconds <= 1800:
        parser.error('Proof deadline must be 10..1800 seconds')
    setup = normal(args.setup)
    if setup.stat().st_size > 200000000:
        raise ValueError('Setup exceeds 200 MB; no proof root was created')
    root = guarded_root(args.proof_root)
    runner, compiled = compile_runner(CACHE / ('run-' + uuid.uuid4().hex))
    result = run(runner, arguments('--install' if args.install else '--inspect', setup, args.sha256, root), args.timeout_seconds)
    evidence = {'schemaVersion': 1, 'scope': 'Complete production SFX algorithm in guarded Temp' if args.install else 'Read-only package inspection',
        'status': 'PASS' if result['exitCode'] == 0 and result['result'].get('status') == 'PASS' else 'FAIL', 'compiler': compiled, 'run': result,
        'proofRootPreserved': str(root), 'existingDataCleaned': False, 'productSmoke': 'NOT_RUN', 'firstUseRuntimeInstall': 'NOT_RUN'}
    write_evidence(evidence)
    if evidence['status'] != 'PASS':
        raise SystemExit(1)

if __name__ == '__main__':
    main()
