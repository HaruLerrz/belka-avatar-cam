"""Portable evidence only. Does not compile Swift, load the extension, or validate camera output."""
import hashlib
import importlib.util
import json
from pathlib import Path
import plistlib
import re
import struct
import sys
import unittest

BASE = Path(__file__).resolve().parents[1]
ROOT = BASE.parents[1]
sys.path.insert(0, str(ROOT / 'helpers' / 'virtualcam'))
from frame_protocol import Frame, FrameDecoder, ProtocolError, Stop

SESSION = '11111111-2222-4333-8444-555555555555'

class StaticMacSource(unittest.TestCase):
    def test_identity_is_own_stable_camera(self):
        config = json.loads((BASE / 'camera-config.json').read_text(encoding='utf-8-sig'))
        self.assertEqual(config['hostBundleID'], 'tw.belka.avatar-cam')
        self.assertEqual(config['extensionBundleID'], config['hostBundleID'] + '.camera-extension')
        self.assertEqual(config['cameraName'], 'Belka Avatar Cam')
        self.assertEqual((config['minimumFPS'], config['maximumFPS']), (4, 24))
        values = [config[k] for k in ('deviceUUID', 'sourceUUID', 'sinkUUID')]
        self.assertEqual(len(set(values)), 3)
        self.assertNotIn('7626645E-4425-469E-9D8B-97E0FA59AC75', values)
        for value in values:
            self.assertRegex(value, r'^[0-9A-F]{8}-[0-9A-F]{4}-4[0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}$')

    def test_plists_share_legal_host_group_and_explicit_usage(self):
        team = 'TESTTEAM01'
        def load(name):
            text = (BASE / 'plists' / (name + '.plist.in')).read_text(encoding='utf-8-sig')
            for key, value in {'TEAM_ID': team, 'VERSION': '0.1.0', 'BUILD_VERSION': '1'}.items():
                text = text.replace('@' + key + '@', value)
            self.assertNotRegex(text, r'@[A-Z_]+@')
            return plistlib.loads(text.encode())
        host = load('Host.entitlements')
        extension = load('Extension.entitlements')
        producer = load('Producer.entitlements')
        self.assertTrue(host['com.apple.developer.system-extension.install'])
        self.assertEqual(host['com.apple.application-identifier'], team + '.tw.belka.avatar-cam')
        self.assertEqual(host['com.apple.developer.team-identifier'], team)
        self.assertTrue(extension['com.apple.security.app-sandbox'])
        self.assertNotIn('com.apple.developer.system-extension.install', extension)
        group = [team + '.tw.belka.avatar-cam']
        for ent in (host, extension, producer):
            self.assertEqual(ent['com.apple.security.application-groups'], group)
            self.assertNotIn('com.apple.security.device.camera', ent)
            self.assertNotIn('com.apple.security.cs.disable-library-validation', ent)
            self.assertNotIn('com.apple.security.get-task-allow', ent)
        info = load('Extension-Info')
        self.assertEqual(info['CFBundlePackageType'], 'SYSX')
        self.assertEqual(info['CFBundleIdentifier'], 'tw.belka.avatar-cam.camera-extension')
        self.assertEqual(info['LSMinimumSystemVersion'], '13.0')
        self.assertTrue(info['CMIOExtension']['CMIOExtensionMachServiceName'].startswith(group[0] + '.'))
        self.assertTrue(info['NSSystemExtensionUsageDescription'])
        self.assertEqual(load('Producer-Info')['CFBundleIdentifier'], 'tw.belka.avatar-cam.producer')
        self.assertEqual(load('ElectronHelper.entitlements'), {'com.apple.security.cs.allow-jit': True})

    def test_protocol_fixture_hashes_and_wire_bytes(self):
        manifest = json.loads((BASE / 'fixtures' / 'manifest.json').read_text())
        for record in manifest['files']:
            data = (BASE / 'fixtures' / record['file']).read_bytes()
            self.assertEqual(len(data), record['bytes'])
            self.assertEqual(hashlib.sha256(data).hexdigest(), record['sha256'])
        valid = (BASE / 'fixtures' / 'valid-2x2.bvc1').read_bytes()
        self.assertEqual(valid[:8], b'BVC1\x01\x01\x01\x00')
        self.assertEqual(struct.unpack_from('<IHHIIQ', valid, 24), (0, 2, 2, 8, 16, 123456))
        self.assertEqual(valid[48:], bytes([255,0,0,255,0,255,0,255,0,0,255,255,255,255,255,255]))

    def test_real_python_contract_accepts_chunked_fixture_and_stop(self):
        wire = (BASE / 'fixtures' / 'valid-2x2.bvc1').read_bytes() + (BASE / 'fixtures' / 'valid-stop.bvc1').read_bytes()
        for size in (1, 7, 48, 65536):
            decoder = FrameDecoder(SESSION)
            result = []
            for offset in range(0, len(wire), size):
                result.extend(decoder.feed(wire[offset:offset + size]))
            decoder.finish()
            self.assertEqual(len(result), 2)
            self.assertIsInstance(result[0], Frame)
            self.assertIsInstance(result[1], Stop)
            self.assertEqual(result[0].captured_at_us, 123456)

    def test_risk_fixtures_reject_before_allocation_or_at_eof(self):
        for name in ('wrong-session.bvc1', 'oversized-length.bvc1', 'nonzero-stop-metadata.bvc1'):
            decoder = FrameDecoder(SESSION)
            with self.assertRaises(ProtocolError):
                list(decoder.feed((BASE / 'fixtures' / name).read_bytes()))
            self.assertLessEqual(decoder.allocated_bytes, 48)
        decoder = FrameDecoder(SESSION)
        list(decoder.feed((BASE / 'fixtures' / 'truncated-frame.bvc1').read_bytes()))
        with self.assertRaises(ProtocolError):
            decoder.finish()

    def test_status_never_asserts_native_readiness(self):
        status = json.loads((BASE / 'STATUS.json').read_text(encoding='utf-8-sig'))
        self.assertEqual(status['status'], 'SOURCE_ONLY_UNCOMPILED_UNVERIFIED')
        self.assertEqual(status['meetingCapture'], 'not-run')

if __name__ == '__main__':
    suite = unittest.defaultTestLoader.loadTestsFromTestCase(StaticMacSource)
    result = unittest.TextTestRunner(verbosity=2).run(suite)
    print(json.dumps({'staticTests': result.testsRun, 'pass': result.wasSuccessful(), 'nativeCompilation': 'NOT_RUN', 'macOSActivation': 'NOT_RUN', 'meetingApp': 'NOT_RUN'}))
    raise SystemExit(0 if result.wasSuccessful() else 1)
