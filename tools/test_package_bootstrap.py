"""Small in-memory checks only. No product, model copies or delivery ZIP is produced."""
import hashlib
import importlib.util
import io
from pathlib import Path
import struct
import sys
import unittest
import zipfile
sys.dont_write_bytecode = True
TOOLS = Path(__file__).resolve().parent
sys.path.insert(0, str(TOOLS))
spec = importlib.util.spec_from_file_location('belka_package_bootstrap_tested', TOOLS / 'package-bootstrap.py')
module = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = module
spec.loader.exec_module(module)

class BootstrapPackageTests(unittest.TestCase):
    def test_rejects_unsafe_windows_members(self):
        for value in ('../x', '/x', 'C:/x', 'dist/../x', 'dist//x', 'dist/x:stream', 'dist/con.txt', 'dist/x.', 'dist/x ', 'dist\\x'):
            with self.subTest(value=value), self.assertRaises(ValueError):
                module.safe_relative(value)
        self.assertEqual(module.safe_relative('resources/runtime-bootstrap/assets/source/src/config/models.yaml'), 'resources/runtime-bootstrap/assets/source/src/config/models.yaml')

    def test_download_and_release_limits_stop_before_any_output(self):
        policy = {'maxDeliveryBytes': 200_000_000, 'maxReleaseBytes': 1_200_000_000}
        with self.assertRaises(module.BudgetError):
            module.assert_budget(200_000_001, 0, policy)
        with self.assertRaises(module.BudgetError):
            module.assert_budget(190_000_000, 1_020_000_000, policy)
        self.assertEqual(module.assert_budget(190_000_000, 938_480_888, policy)['zipBytes'], 190_000_000)

    def test_bounded_sink_does_not_write_the_over_budget_chunk(self):
        destination = io.BytesIO()
        sink = module.CountedSink(4, destination)
        sink.write(b'abc')
        with self.assertRaises(module.BudgetError):
            sink.write(b'de')
        self.assertEqual(destination.getvalue(), b'abc')
        self.assertEqual(sink.count, 3)

    def test_installer_and_asset_pins_cannot_be_omitted_or_weakened(self):
        for row in ({}, {'size': 1}, {'size': 1, 'sha256': 'abc'}, {'size': True, 'sha256': 'a' * 64}):
            with self.subTest(row=row), self.assertRaises(ValueError):
                module.require_pin(row)
        module.require_pin({'size': 0, 'sha256': hashlib.sha256(b'').hexdigest()})

    @staticmethod
    def tiny_plan():
        raw = bytearray(256)
        raw[:2] = b'MZ'
        struct.pack_into('<I', raw, 60, 128)
        raw[128:132] = b'PE\0\0'
        struct.pack_into('<H', raw, 132, 0x8664)
        data = bytes(raw)
        base = 'Belka Avatar Cam-win32-x64/'
        names = [base + 'Belka Avatar Cam.exe'] + [base + 'resources/native-windows/' + name for name in ('BelkaAvatarCamBroker.exe', 'BelkaAvatarCamSource.dll', 'BelkaAvatarCamCameraSetup.exe')]
        empty = io.BytesIO()
        with zipfile.ZipFile(empty, 'w'):
            pass
        return {'electron': empty, 'entries': [module.Entry(name, data=data, size=len(data), expected_sha=hashlib.sha256(data).hexdigest()) for name in names]}, base

    def archive_bytes(self):
        plan, base = self.tiny_plan()
        timestamp = (2026, 12, 5, 0, 0, 0)
        estimate = module.CountedSink(100_000)
        rows = module.stream_plan(plan, estimate, timestamp)
        destination = io.BytesIO()
        real = module.CountedSink(estimate.count, destination)
        actual = module.stream_plan(plan, real, timestamp)
        self.assertEqual(rows, actual)
        self.assertEqual(estimate.count, len(destination.getvalue()))
        return destination.getvalue(), rows, base

    def test_measurement_and_real_stream_have_identical_bytes_and_sha_rows(self):
        data, rows, base = self.archive_bytes()
        result = module.verify_archive(io.BytesIO(data), rows, base)
        self.assertEqual(result['zipCrc'], 'pass')
        self.assertEqual(result['electronAndNativeArchitecture'], 'x64')

    def test_pinned_source_sha_cannot_drift_during_streaming(self):
        plan, _ = self.tiny_plan()
        plan['entries'][0].expected_sha = '0' * 64
        with self.assertRaises(ValueError):
            module.stream_plan(plan, module.CountedSink(100_000), (2026, 12, 5, 0, 0, 0))

    def test_archived_sha_is_verified(self):
        data, rows, base = self.archive_bytes()
        rows[0]['sha256'] = '0' * 64
        with self.assertRaises(ValueError):
            module.verify_archive(io.BytesIO(data), rows, base)

    def test_crc_corruption_is_detected_while_reading_to_eof(self):
        data, rows, base = self.archive_bytes()
        corrupt = bytearray(data)
        central = corrupt.rfind(b'PK\x01\x02')
        self.assertGreater(central, 0)
        corrupt[central + 16] ^= 1
        with self.assertRaises(zipfile.BadZipFile):
            module.verify_archive(io.BytesIO(corrupt), rows, base)

if __name__ == '__main__':
    unittest.main()
