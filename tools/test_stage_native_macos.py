"""Small offline staging fixtures. No Mac code, system signing, camera or ML runtime executes."""
from __future__ import annotations
import argparse
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import plistlib
import sys
import tempfile
import unittest
from unittest.mock import patch
import zipfile

sys.dont_write_bytecode = True
TOOLS = Path(__file__).resolve().parent
sys.path.insert(0, str(TOOLS))
SPEC = importlib.util.spec_from_file_location('belka_native_stager_tested', TOOLS / 'stage-native-macos.py')
m = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(m)
REVISION = 'a' * 40
VERSION = '0.1.0-dev.6'


def put(root, name, data=b'fixture'):
    file = root / name
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_bytes(data)
    return file


class NativeStagingTests(unittest.TestCase):
    def temp(self):
        temp = tempfile.TemporaryDirectory(prefix='belka-native-stage-fixture-')
        root = Path(temp.name).resolve()
        self.assertEqual(root.parent, Path(tempfile.gettempdir()).resolve())
        self.addCleanup(temp.cleanup)
        return root

    def desktop(self, root):
        for name in m.DESKTOP_RUNTIME | m.LOCAL_DEBUG_MAPS:
            put(root, 'dist/' + name, ('fixture:' + name).encode())
        put(root, 'node_modules/@mediapipe/tasks-vision/wasm/vision.wasm', b'fixture-wasm')
        put(root, 'dist/renderer/wasm/vision.wasm', b'fixture-wasm')
        identity = {'schemaVersion': 1, 'version': VERSION, 'sourceRevision': REVISION,
            'sourceFingerprint': 'b' * 64, 'buildHash': 'b' * 12, 'productionFiles': 135}
        put(root, 'dist/build-info.json', json.dumps(identity).encode())
        return identity

    def test_complete_current_runtime_keeps_controller_workers_wasm_and_build_identity(self):
        root = self.temp()
        self.desktop(root)
        with patch.object(m, 'ROOT', root):
            result = m.desktop_runtime_inputs()
            self.assertEqual(m.desktop_build_identity(REVISION, VERSION)['buildHash'], 'b' * 12)
        for name in ('controller-preload.cjs', 'renderer/controller.js', 'native-motion/native_worker.py',
                     'native-motion/speech-motion-v4.json', 'build-info.json', 'renderer/wasm/vision.wasm'):
            self.assertIn(name, result)
        self.assertTrue(m.LOCAL_DEBUG_MAPS.isdisjoint(result))
        self.assertTrue(all((root / 'dist' / name).is_file() for name in m.LOCAL_DEBUG_MAPS))

    def test_missing_current_asset_and_stale_extra_dist_are_rejected(self):
        root = self.temp()
        self.desktop(root)
        worker = root / 'dist/native-motion/native_worker.py'
        original = worker.read_bytes()
        worker.unlink()
        with patch.object(m, 'ROOT', root), self.assertRaisesRegex(ValueError, 'runtime files'):
            m.desktop_runtime_inputs()
        worker.write_bytes(original)
        put(root, 'dist/foreign-stale.js')
        with patch.object(m, 'ROOT', root), self.assertRaisesRegex(ValueError, 'runtime files'):
            m.desktop_runtime_inputs()

    def test_wrong_revision_or_fingerprint_cannot_be_staged_as_current_build(self):
        root = self.temp()
        identity = self.desktop(root)
        with patch.object(m, 'ROOT', root):
            with self.assertRaisesRegex(ValueError, 'build identity'):
                m.desktop_build_identity('c' * 40, VERSION)
            identity['buildHash'] = 'd' * 12
            put(root, 'dist/build-info.json', json.dumps(identity).encode())
            with self.assertRaisesRegex(ValueError, 'build identity'):
                m.desktop_build_identity(REVISION, VERSION)

    def test_runtime_and_bootstrap_are_copied_with_hash_binding_and_maps_stay_local(self):
        root = self.temp()
        self.desktop(root)
        installer = put(root, 'fixture-inputs/installer-macos.py', b'not executed')
        with patch.object(m, 'ROOT', root):
            runtime = m.desktop_runtime_inputs()
            resources = root / 'staged/Contents/Resources'
            copied = m.copy_runtime_inputs(resources, runtime, [('installer-macos.py', installer, m.sha256(installer))])
        self.assertEqual(copied['installer-macos.py'], hashlib.sha256(b'not executed').hexdigest())
        self.assertEqual((resources / 'runtime-bootstrap/installer-macos.py').read_bytes(), b'not executed')
        self.assertTrue((resources / 'app/dist/native-motion/native_worker.py').is_file())
        self.assertFalse((resources / 'app/dist/main.cjs.map').exists())

    def test_mutated_bootstrap_refuses_before_its_bytes_are_written(self):
        root = self.temp()
        installer = put(root, 'fixture-inputs/installer-macos.py', b'original')
        digest = m.sha256(installer)
        installer.write_bytes(b'changed')
        with patch.object(m, 'ROOT', root), self.assertRaisesRegex(ValueError, 'bootstrap input changed'):
            m.copy_runtime_inputs(root / 'resources', {}, [('installer-macos.py', installer, digest)])
        self.assertFalse((root / 'resources/runtime-bootstrap/installer-macos.py').exists())

    def test_unshippable_validation_and_incomplete_native_receipts_never_stage(self):
        root = self.temp()
        folder = root / 'build/native-fixture'
        file = put(root, 'build/native-fixture/BUILD-RECEIPT-1.json', b'{}')
        receipt = {'nativeCompilation': 'PASS', 'purpose': 'UNSIGNED_API_VALIDATION_ONLY',
            'signingEligible': False, 'unshippable': True, 'teamID': None}
        file.write_text(json.dumps(receipt))
        with patch.object(m, 'ROOT', root), patch.object(m, 'run', side_effect=AssertionError('No command before receipt gate')):
            with self.assertRaisesRegex(ValueError, 'unshippable'):
                m.compile_input(folder, 'arm64')
        receipt.update(purpose='FORMAL_NATIVE_BUILD', signingEligible=True, unshippable=False,
            teamID='TESTTEAM01', sourceDirty=False, sourceGit=REVISION, configuration=m.CONFIG,
            sourceHashes={}, targets=[{'arch': 'arm64', 'binaries': []}])
        file.write_text(json.dumps(receipt))
        with patch.object(m, 'ROOT', root), patch.object(m, 'run', return_value=REVISION):
            with self.assertRaisesRegex(ValueError, 'three exact native binaries'):
                m.compile_input(folder, 'arm64')

    def test_distribution_has_empty_adjacent_destination_and_no_user_data(self):
        data = io.BytesIO()
        with zipfile.ZipFile(data, 'w') as archive:
            m.add_installation_assets(archive)
            m.verify_installation_assets(archive)
            self.assertEqual(set(archive.namelist()), {'BelkaAvatarCam/belka-portable.json', 'START-HERE.txt'})
            self.assertIn('應用程式/BelkaAvatarCam', archive.read('START-HERE.txt').decode())
            archive.writestr('BelkaAvatarCam/data/personal-fixture.txt', 'not shipped')
            with self.assertRaisesRegex(ValueError, 'user data'):
                m.verify_installation_assets(archive)

    def test_installation_assets_refuse_overwrite_and_tampering(self):
        for name in ('BelkaAvatarCam/belka-portable.json', 'START-HERE.txt'):
            data = io.BytesIO()
            with zipfile.ZipFile(data, 'w') as archive:
                archive.writestr(name, b'changed')
                with self.assertRaisesRegex(ValueError, 'overwrite'):
                    m.add_installation_assets(archive)

    def test_windows_main_refuses_real_staging_before_commands_or_outputs(self):
        root = self.temp()
        with patch.object(m.sys, 'argv', ['stage-native-macos.py']), patch.object(m.sys, 'platform', 'win32'), \
             patch.object(m, 'ROOT', root), patch.object(m.subprocess, 'run', side_effect=AssertionError('No Mac process')), \
             self.assertRaisesRegex(ValueError, 'actual Mac'):
            m.main()
        self.assertEqual(list(root.iterdir()), [])

    def test_staging_flow_copies_current_gui_first_use_assets_without_running_foreign_code(self):
        root = self.temp()
        identity = self.desktop(root)
        app_config = {'name': 'belka-avatar-cam', 'version': VERSION, 'description': 'fixture',
            'main': 'dist/main.cjs', 'private': True}
        put(root, 'package.json', json.dumps(app_config).encode())
        put(root, 'docs/native-macos-camera.md', b'fixture scope')
        native_folder = root / 'build/native-fixture'
        for name in ('belka-camera-producer', 'belka-camera-host.node',
                     m.CONFIG['extensionBundleID'] + '.systemextension/Contents/MacOS/BelkaCameraExtension'):
            put(native_folder, 'arm64/' + name, b'not executable fixture')
        electron = root / 'tiny-electron.zip'
        with zipfile.ZipFile(electron, 'w') as archive:
            archive.writestr('Electron.app/Contents/Info.plist', plistlib.dumps({'CFBundleName': 'Electron'}))
            archive.writestr('Electron.app/Contents/MacOS/Electron', b'not executable fixture')
            for name in ('LICENSE', 'LICENSES.chromium.html', 'version'):
                archive.writestr(name, 'fixture')
        model = put(root, 'local-data/models/face_landmarker.task', b'not a model')
        installer = put(root, 'bootstrap/installer-macos.py', b'not executed')
        manifest = put(root, 'bootstrap/runtime-manifest-darwin-arm64.json', b'fixture manifest')
        notices = [(name, put(root, 'notices/' + str(i), payload), hashlib.sha256(payload).hexdigest()) for i, (name, payload) in enumerate([
            ('licenses/Belka-Avatar-Cam-MIT.txt', b'project notice'), ('licenses/npm/undici/LICENSE', b'undici notice')])]
        native = {'sourceGit': REVISION, 'buildVersion': '1', 'teamID': 'TESTTEAM01'}
        commands = []
        def inspect_staged(app, arch):
            # Windows cannot verify Mac framework links or run native code. This fixture checks real staged bytes only.
            self.assertEqual(arch, 'arm64')
            resources = app / 'Contents/Resources'
            self.assertEqual(json.loads((resources / 'app/package.json').read_text())['belkaMacCameraBackend'], 'native-cmio')
            self.assertEqual((resources / 'runtime-bootstrap/installer-macos.py').read_bytes(), b'not executed')
            self.assertFalse((resources / 'virtualcam').exists())
            return 1
        args = argparse.Namespace(arch='arm64', native_build=str(native_folder), node='node-not-executed')
        with patch.object(m, 'ROOT', root), patch.object(m, 'MODELS', {model.name: (m.sha256(model), model.stat().st_size)}), \
             patch.object(m, 'MANIFEST', {'sources': []}), patch.object(m, 'run', return_value=''), \
             patch.object(m.subprocess, 'run', side_effect=lambda command, **_: commands.append(command)), \
             patch.object(m, 'compile_input', return_value=(native, {'file': 'fixture', 'sha256': '0' * 64})), \
             patch.object(m, 'inspect_electron', return_value=(electron, {'sha256': m.sha256(electron)}, 1)), \
             patch.object(m, 'native_first_use_inputs', return_value=({'sizes': {'downloadBytes': 123}}, [(manifest.name, manifest, m.sha256(manifest)), (installer.name, installer, m.sha256(installer))])), \
             patch.object(m, 'source_snapshot', return_value=(b'fixture-source-zip', REVISION, '')), \
             patch.object(m, 'publication_notice_inputs', return_value=notices), \
             patch.object(m, 'validate_app_files', side_effect=inspect_staged):
            app, receipt, _ = m.stage(args)
        self.assertEqual(commands, [['node-not-executed', 'tools/build.mjs']])
        self.assertEqual(receipt['buildIdentity'], identity)
        self.assertEqual(receipt['cameraBackend'], 'native-cmio')
        self.assertEqual(receipt['signing'], 'NOT_RUN')
        self.assertEqual(receipt['meetingApp'], 'NOT_RUN')
        self.assertEqual((app.parent / 'BelkaAvatarCam/belka-portable.json').read_bytes(), m.PORTABLE_MARKER)
        self.assertEqual(len(receipt['bootstrapFiles']), 2)
        self.assertTrue((app / 'Contents/Resources/app/dist/renderer/controller.html').is_file())
        self.assertFalse((app / 'Contents/Resources/app/dist/main.cjs.map').exists())
        self.assertTrue((app / 'Contents/Resources/licenses/Belka-Avatar-Cam-MIT.txt').is_file())


if __name__ == '__main__':
    unittest.main(verbosity=2)
