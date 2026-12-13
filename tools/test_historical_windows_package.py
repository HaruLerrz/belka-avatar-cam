"""Tiny synthetic ZIP/metadata guards; never build or launch an application."""
from pathlib import Path
import copy
import hashlib
import importlib.util
import io
import json
import subprocess
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch
import zipfile

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'tools'))
spec = importlib.util.spec_from_file_location('historical_windows_builder', ROOT / 'tools/build-bootstrap-installer.py')
subject = importlib.util.module_from_spec(spec)
spec.loader.exec_module(subject)
import historical_rebuild
import package as shared_package

def encoded(value):
    return (json.dumps(value, ensure_ascii=False, indent=2) + '\n').encode('utf-8')

def sha(value):
    return hashlib.sha256(value).hexdigest()

class WindowsHistoricalPackageTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='belka-historical-windows-tiny-')
        self.addCleanup(self.temp.cleanup)
        self.folder = Path(self.temp.name)
        self.marker = {'schemaVersion': 1, 'kind': 'SANITIZED_REBUILD', 'family': '28a', 'label': 'rebuild-28a-20261211-r1',
                       'historicalTag': 'v0.1.0-dev.6-28a4942d4d10', 'historicalFingerprint': '28a4942d4d103c75e2d677e2e33d0e11807e64706266b291482fd49c45ae7f60',
                       'safeSourceRef': '0de3f21352c8affc8df88e8af580430f88f80cd1', 'rebuildDate': '2026-12-11'}
        self.identity = {'schemaVersion': 1, 'version': subject.VERSION, 'buildHash': 'e' * 12, 'sourceFingerprint': 'e' * 64,
                         'sourceRevision': 'd' * 40, 'productionFiles': 1}
        source = io.BytesIO()
        with zipfile.ZipFile(source, 'w', zipfile.ZIP_DEFLATED) as archive:
            archive.writestr('package.json', encoded({'version': subject.VERSION, 'belkaHistoricalRebuild': self.marker}))
        self.source = source.getvalue()
        self.context = {**self.marker, 'rebuiltSourceCommit': self.identity['sourceRevision'], 'publicationStatus': 'NOT_PUBLISHED'}
        self.provenance = {**self.context, 'buildIdentity': self.identity, 'sourceSnapshotSha256': sha(self.source)}
        self.git = patch.object(historical_rebuild, 'git_source_zip', return_value=(self.source, self.context)).start()
        self.prov = patch.object(historical_rebuild, 'rebuild_provenance_bytes', return_value=encoded(self.provenance)).start()
        self.addCleanup(patch.stopall)

    def fixture(self, *, legacy=False, changes=None):
        rows = {'Belka Avatar Cam.exe': b'MZ tiny fixture; never executed\n', 'belka-portable.json': subject.PORTABLE_MARKER}
        if not legacy:
            rows.update({'SOURCE-CODE.zip': self.source, 'resources/REBUILD-PROVENANCE.json': encoded(self.provenance),
                         'resources/app/dist/build-info.json': encoded(self.identity),
                         'resources/app/package.json': encoded({'version': subject.VERSION, 'main': 'dist/main.cjs', 'belkaHistoricalRebuild': self.marker})})
        for name, value in (changes or {}).items():
            if value is None:
                rows.pop(name, None)
            else:
                rows[name] = value
        payload = self.folder / 'tiny-fixture.zip'
        with zipfile.ZipFile(payload, 'w', zipfile.ZIP_DEFLATED) as archive:
            for name, body in rows.items():
                info = zipfile.ZipInfo(subject.PREFIX + name); info.compress_type = zipfile.ZIP_DEFLATED; info.external_attr = 0o100644 << 16
                archive.writestr(info, body)
        receipt = {'schemaVersion': 1, 'kind': 'windows-bootstrap-app', 'version': subject.VERSION, 'target': 'win32-x64', 'file': payload.name,
                   'bytes': payload.stat().st_size, 'sha256': sha(payload.read_bytes()), 'buildIdentity': copy.deepcopy(self.identity),
                   'bootstrap': {'sizes': {'totalDownloadBytes': subject.FIRST_USE['firstUseDownloadBytes'], 'expandedBytes': subject.FIRST_USE['firstUseExpandedBytes'], 'peakDiskBytes': subject.FIRST_USE['firstUsePeakDiskBytes']}},
                   'files': [{'path': subject.PREFIX + name, 'bytes': len(body), 'sha256': sha(body)} for name, body in rows.items()]}
        if not legacy:
            receipt['rebuildProvenance'] = copy.deepcopy(self.provenance)
        return payload, receipt

    def test_valid_fixture_binds_actual_payload_and_canonical_source(self):
        payload, receipt = self.fixture()
        self.assertEqual(len(subject.validate_payload(payload, receipt)['files']), 6)
        identity = subject.app_payload_identity(receipt)
        self.assertEqual(identity['rebuildProvenance'], self.provenance)
        self.assertIn('Build-time snapshot', identity['rebuildPublicationStatusScope'])
        self.git.assert_called_once_with(ROOT)

    def test_original_tiny_fixture_contract_does_not_require_rebuild(self):
        payload, receipt = self.fixture(legacy=True)
        self.assertEqual(len(subject.validate_payload(payload, receipt)['files']), 2)
        self.assertNotIn('rebuildProvenance', subject.app_payload_identity(receipt))
        self.git.assert_not_called()

    def test_legacy_build_info_stays_opaque_without_rebuild_metadata(self):
        payload, receipt = self.fixture(legacy=True, changes={'resources/app/dist/build-info.json': b'opaque legacy fixture; never executed\n'})
        self.assertEqual(len(subject.validate_payload(payload, receipt)['files']), 3)
        self.git.assert_not_called()

    def test_payload_cannot_hide_provenance_by_stripping_sidecar_field(self):
        payload, receipt = self.fixture(); del receipt['rebuildProvenance']
        with self.assertRaisesRegex(ValueError, 'both payload and receipt'):
            subject.validate_payload(payload, receipt)

    def test_sidecar_cannot_add_provenance_to_legacy_payload(self):
        payload, receipt = self.fixture(legacy=True); receipt['rebuildProvenance'] = self.provenance
        with self.assertRaisesRegex(ValueError, 'both payload and receipt'):
            subject.validate_payload(payload, receipt)

    def test_changed_sidecar_cannot_override_verified_payload(self):
        payload, receipt = self.fixture(); receipt['rebuildProvenance']['label'] += '-changed'
        with self.assertRaisesRegex(ValueError, 'differs from its sidecar'):
            subject.validate_payload(payload, receipt)

    def test_payload_and_sidecar_agreement_cannot_override_clean_source_context(self):
        changed = copy.deepcopy(self.provenance); changed['label'] += '-changed'
        payload, receipt = self.fixture(changes={'resources/REBUILD-PROVENANCE.json': encoded(changed)}); receipt['rebuildProvenance'] = changed
        with self.assertRaisesRegex(ValueError, 'reviewed clean source context'):
            subject.validate_payload(payload, receipt)

    def test_rehashed_source_zip_with_different_bytes_is_refused(self):
        payload, receipt = self.fixture(changes={'SOURCE-CODE.zip': b'other synthetic source archive'})
        with self.assertRaisesRegex(ValueError, 'Embedded source snapshot differs'):
            subject.validate_payload(payload, receipt)

    def test_rehashed_build_info_with_different_identity_is_refused(self):
        changed = {**self.identity, 'sourceRevision': 'a' * 40}
        payload, receipt = self.fixture(changes={'resources/app/dist/build-info.json': encoded(changed)})
        with self.assertRaisesRegex(ValueError, 'differs from its sidecar'):
            subject.validate_payload(payload, receipt)

    def test_packaged_app_marker_cannot_claim_different_family(self):
        app = {'version': subject.VERSION, 'main': 'dist/main.cjs', 'belkaHistoricalRebuild': {**self.marker, 'family': '94b'}}
        payload, receipt = self.fixture(changes={'resources/app/package.json': encoded(app)})
        with self.assertRaisesRegex(ValueError, 'Packaged application metadata differs'):
            subject.validate_payload(payload, receipt)

    def test_oversized_metadata_stops_before_json_parse(self):
        payload, receipt = self.fixture(changes={'resources/REBUILD-PROVENANCE.json': b' ' * 65537})
        with self.assertRaisesRegex(ValueError, 'metadata exceeds its bound'):
            subject.validate_payload(payload, receipt)

    def test_sidecar_published_status_is_not_accepted_as_build_snapshot(self):
        _, receipt = self.fixture(); receipt['rebuildProvenance']['publicationStatus'] = 'PUBLISHED_VERIFIED'
        with self.assertRaisesRegex(ValueError, 'build-time publication snapshot differs'):
            subject.app_payload_identity(receipt)

    def test_source_snapshot_preserves_shared_three_value_contract(self):
        with patch.object(shared_package, 'git_source_zip', return_value=(b'only committed fixture', self.context)) as capture:
            self.assertEqual(shared_package.source_snapshot((2026, 12, 11, 0, 0, 0)), (b'only committed fixture', 'd' * 40, ''))
        capture.assert_called_once_with(ROOT)

    def test_readonly_verifier_subprocess_is_hidden(self):
        with patch.object(subject.subprocess, 'run', return_value=SimpleNamespace(returncode=0, stdout='{"status":"pass"}', stderr='')) as run:
            self.assertEqual(subject.invoke_verifier(Path('not-executed.exe'), Path('not-read.exe')), {'status': 'pass'})
        self.assertEqual(run.call_args.kwargs['creationflags'], getattr(subprocess, 'CREATE_NO_WINDOW', 0))

if __name__ == '__main__':
    unittest.main()
