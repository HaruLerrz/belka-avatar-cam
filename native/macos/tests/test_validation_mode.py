"""Risk checks for the unsigned validation mode. No Mac build, activation or cloud job is started."""
from pathlib import Path
import importlib.util
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[3]
NODE = os.environ.get('BELKA_BUILD_NODE', 'node')
TOOL = ROOT / 'tools/build-native-macos.mjs'

class ValidationBoundaries(unittest.TestCase):
    def invoke(self, *arguments):
        return subprocess.run([NODE, str(TOOL), *arguments], cwd=ROOT, text=True,
            capture_output=True, encoding='utf-8', timeout=20)

    def test_validation_rejects_signing_identity_embedding_and_release_operations(self):
        for option, value in [('--sign', None), ('--compile', None), ('--embed', None),
            ('--notarize', None), ('--verify', None), ('--app', '/Applications/Other.app'),
            ('--team-id', 'TESTTEAM01'), ('--identity', 'Developer ID Application: test'),
            ('--host-profile', 'host.profile'), ('--extension-profile', 'extension.profile'),
            ('--keychain-profile', 'unused')]:
            with self.subTest(option=option):
                arguments = ['--validate-api', option] + ([value] if value else [])
                result = self.invoke(*arguments)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn('--validate-api cannot be combined', result.stderr)
                self.assertNotIn('SDK_AVAILABLE', result.stdout)

    def test_changed_official_header_is_rejected_before_any_mac_action(self):
        with tempfile.TemporaryDirectory(prefix='belka-header-reject-') as raw:
            folder = Path(raw)
            (folder / 'config.gypi').write_bytes(b'corrupt')
            result = self.invoke('--verify-headers', '--headers', str(folder))
            self.assertNotEqual(result.returncode, 0)
            self.assertIn('Pinned Electron header SHA-256 mismatch', result.stderr)
            self.assertNotIn('SDK_AVAILABLE', result.stdout)

    @unittest.skipUnless(os.environ.get('BELKA_TEST_HEADERS'), 'official cached headers not supplied')
    def test_actual_pinned_headers_pass_portable_verification(self):
        result = self.invoke('--verify-headers', '--headers', os.environ['BELKA_TEST_HEADERS'])
        self.assertEqual(result.returncode, 0, result.stderr)
        record = json.loads(result.stdout)
        self.assertEqual(record['result'], 'PASS')
        self.assertEqual(record['headers']['electronVersion'], '45.6.1')
        self.assertEqual(len(record['headers']['files']), 6)
        self.assertNotIn('SDK_AVAILABLE', result.stdout)

    def test_stager_refuses_validation_only_receipt(self):
        sys.path.insert(0, str(ROOT / 'tools'))
        spec = importlib.util.spec_from_file_location('belka_mac_stager_test', ROOT / 'tools/stage-native-macos.py')
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        build = ROOT / 'build'
        build.mkdir(exist_ok=True)
        with tempfile.TemporaryDirectory(prefix='mac-validation-reject-', dir=build) as raw:
            folder = Path(raw).resolve()
            self.assertTrue(folder.is_relative_to(build.resolve()))
            (folder / 'BUILD-RECEIPT-1.json').write_text(json.dumps({
                'purpose': 'UNSIGNED_API_VALIDATION_ONLY', 'unshippable': True,
                'signingEligible': False, 'nativeCompilation': 'VALIDATION_ONLY_UNSHIPPABLE',
                'validationCompilation': 'PASS', 'teamID': None
            }))
            with self.assertRaisesRegex(ValueError, 'genuine native compile receipt'):
                module.compile_input(folder, 'arm64')

    def test_workflow_is_manual_bounded_and_uses_immutable_actions(self):
        text = (ROOT / '.github/workflows/macos-native-compile-check.yml').read_text(encoding='utf-8-sig')
        self.assertIn('  workflow_dispatch:', text)
        self.assertNotRegex(text, re.compile(r'^\s+(?:push|pull_request|pull_request_target|schedule|repository_dispatch):', re.M))
        self.assertIn('timeout-minutes: 20', text)
        self.assertIn('contents: read', text)
        self.assertIn('runner: macos-15\n', text)
        self.assertIn('runner: macos-15-intel\n', text)
        self.assertIn('retention-days: 1', text)
        uses = re.findall(r'uses:\s*(\S+)', text)
        self.assertEqual(len(uses), 3)
        self.assertTrue(all(re.fullmatch(r'actions/[a-z-]+@[0-9a-f]{40}', value) for value in uses))
        self.assertNotIn('secrets.', text)
        self.assertNotRegex(text, r'\b(?:codesign|notarytool|systemextensionsctl)\b')
        self.assertIn('node tools/build-native-macos.mjs --validate-api', text)
        self.assertIn('d8770b151d5c252ba2808c19cca3caefc38e862df02bfba6b0b187e932127989', text)

if __name__ == '__main__':
    unittest.main(verbosity=2)
