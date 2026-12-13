"""Small new-reader security fixtures, unrelated to product regression suites."""
import io
import gzip
import json
from pathlib import Path
import stat
import struct
import tarfile
import unittest
import zipfile
import verify_release_candidate_readonly as verifier


class IndependentReaderFixtures(unittest.TestCase):
    def scanner(self):
        return verifier.Patterns([b'a' * 40])

    def test_manifest_digest_is_read_from_repeated_provenance_not_assumed_row_key(self):
        h = verifier.digest(b'a' * 40)
        record = {'source': {'noPerRowNeedleField': True}, 'provenance': {'needleSha256': h}, 'earlier': [{'needleSha256': h}]}
        self.assertEqual(verifier.withheld_digest_from_manifest(record), h)

    def test_disagreeing_manifest_withheld_digests_are_refused(self):
        with self.assertRaises(verifier.GateError):
            verifier.withheld_digest_from_manifest([{'needleSha256': 'a' * 64}, {'needleSha256': 'b' * 64}])

    def test_window_cannot_read_or_seek_outside_its_region(self):
        window = verifier.Window(io.BytesIO(b'private-prefixPAYLOADprivate-tail'), 14, 7)
        self.assertEqual(window.read(), b'PAYLOAD')
        self.assertEqual(window.read(), b'')
        with self.assertRaises(verifier.GateError): window.seek(-1)
        with self.assertRaises(verifier.GateError): window.seek(8)

    def test_zip_traversal_is_refused_before_any_disk_write(self):
        data = io.BytesIO()
        with zipfile.ZipFile(data, 'w') as archive: archive.writestr('../outside.txt', b'fixture')
        data.seek(0)
        with zipfile.ZipFile(data) as archive, self.assertRaises(verifier.GateError):
            verifier.zip_inventory(archive, data, self.scanner(), '', 'fixture expanded bytes')

    def test_relative_symlink_cannot_escape_archive_root(self):
        data = io.BytesIO()
        with zipfile.ZipFile(data, 'w') as archive:
            info = zipfile.ZipInfo('link');info.create_system = 3;info.external_attr = (stat.S_IFLNK | 0o777) << 16
            archive.writestr(info, b'../../outside')
        data.seek(0)
        with zipfile.ZipFile(data) as archive, self.assertRaises(verifier.GateError):
            verifier.zip_inventory(archive, data, self.scanner(), '', 'fixture expanded bytes')

    def framework_zip(self, cycle=False):
        data = io.BytesIO()
        with zipfile.ZipFile(data, 'w') as archive:
            archive.writestr('Framework/Versions/A/Binary', b'synthetic file')
            entries = {'Framework/Versions/Current': 'A', 'Framework/Binary': 'Versions/Current/Binary'}
            if cycle: entries = {'a': 'b', 'b': 'a'}
            for name, target in entries.items():
                info = zipfile.ZipInfo(name);info.create_system = 3;info.external_attr = (stat.S_IFLNK | 0o777) << 16;archive.writestr(info, target.encode())
        data.seek(0)
        return data

    def test_valid_transitive_framework_file_symlink_has_no_added_slash(self):
        data = self.framework_zip()
        with zipfile.ZipFile(data) as archive:
            rows, _, links = verifier.zip_inventory(archive, data, self.scanner(), '', 'fixture expanded bytes')
        self.assertEqual(len(links), 2)
        self.assertEqual(len(rows), 3)

    def test_framework_current_accepts_implicit_target_directory(self):
        data = self.framework_zip()
        with zipfile.ZipFile(data) as archive:
            self.assertNotIn('Framework/Versions/A/', archive.namelist())
            verifier.zip_inventory(archive, data, self.scanner(), '', 'fixture expanded bytes')

    def test_symlink_cycle_is_refused(self):
        data = self.framework_zip(cycle=True)
        with zipfile.ZipFile(data) as archive, self.assertRaises(verifier.GateError):
            verifier.zip_inventory(archive, data, self.scanner(), '', 'fixture expanded bytes')

    def test_crc_corruption_fails_the_new_reader(self):
        data = io.BytesIO()
        with zipfile.ZipFile(data, 'w', compression=zipfile.ZIP_STORED) as archive: archive.writestr('item', b'original')
        raw = bytearray(data.getvalue());raw[30 + 4] ^= 1
        data = io.BytesIO(raw)
        with zipfile.ZipFile(data) as archive, self.assertRaises(zipfile.BadZipFile):
            verifier.zip_inventory(archive, data, self.scanner(), '', 'fixture expanded bytes')

    def test_exact_private_needle_crosses_chunk_boundary_in_three_encodings(self):
        scanner = self.scanner();needle = b'a' * 40
        for encoding, raw in [('ascii', needle), ('utf16le', needle.decode().encode('utf-16-le')), ('utf16be', needle.decode().encode('utf-16-be'))]:
            data = b'!' * (verifier.BLOCK - 9) + raw + b'!'
            scanner.data('fixture-' + encoding, 'fixture bytes', data)
        self.assertEqual(len(scanner.known_hits), 3)
        self.assertTrue(all(x['byteOffset'] == verifier.BLOCK - 9 for x in scanner.known_hits))
        self.assertNotIn(needle.decode(), json.dumps(scanner.known_hits))

    def test_review_items_never_emit_plain_match_or_context(self):
        scanner = self.scanner();data = b'author=actor@example.invalid; path=/home/fixture_actor/file'
        scanner.data('synthetic.txt', 'fixture bytes', data)
        serialized = json.dumps(scanner.findings)
        self.assertNotIn('actor@example.invalid', serialized)
        self.assertNotIn('/home/fixture_actor', serialized)
        self.assertTrue(any(x['tier'] == 'PATH_REVIEW_REQUIRED' for x in scanner.findings))
        self.assertTrue(all(x['contextSha256'] and not x['rawValueEmitted'] for x in scanner.findings))

    def test_known_locator_in_filename_and_other_metadata_is_redacted(self):
        needle = b'a' * 40;scanner = self.scanner()
        scanner.data('nested/' + needle.decode() + '.txt', 'fixture bytes', needle)
        self.assertNotIn(needle.decode(), json.dumps(scanner.known_hits))
        value = verifier.redact_output({'candidate': {'file': needle.decode().upper()}, 'untrusted': 'reference=' + needle.decode()}, [needle])
        self.assertNotIn(needle.decode(), json.dumps(value).lower())

    def test_lowercase_windows_users_path_is_a_review_item(self):
        scanner = self.scanner();scanner.data('synthetic.txt', 'fixture bytes', b'C:\\users\\fixture_actor\\file')
        self.assertTrue(any(x['rule'] == 'personal-home-path-like' for x in scanner.findings))

    def test_source_zip_declared_size_is_rejected_before_member_read(self):
        data = io.BytesIO()
        with zipfile.ZipFile(data, 'w') as archive: archive.writestr('tiny.txt', b'tiny')
        raw = bytearray(data.getvalue());at = raw.index(b'PK\x01\x02');struct.pack_into('<I', raw, at + 24, verifier.MAX_SOURCE + 1)
        with self.assertRaises(verifier.GateError): verifier.zip_preflight(io.BytesIO(raw), verifier.MAX_SOURCE)

    def test_gzip_bound_refuses_small_bomb_without_full_expansion(self):
        raw = gzip.compress(b'x' * 1024)
        with self.assertRaises(verifier.GateError): verifier.gunzip_bounded(raw, 64)

    def test_declared_tar_member_size_is_refused_before_body_read(self):
        info = tarfile.TarInfo('oversized');info.size = verifier.MAX_CAPTURE + 1
        raw = info.tobuf() + bytes(1024)
        with tarfile.open(fileobj=io.BytesIO(raw), mode='r:') as archive, self.assertRaises(verifier.GateError): next(verifier.bounded_tar_members(archive))

    def tar_pair(self, add_extra=False, change_mode=False, extra_pax=False):
        removed = {'unit_test/testdata/test' + str(i) + '.jpg': ('synthetic-media-' + str(i)).encode() for i in range(5)}
        kept = {'LICENSE': b'synthetic public notice', 'src/build.c': b'int fixture;'}
        def make(items, mode=0o644, pax=False):
            data = io.BytesIO()
            with tarfile.open(fileobj=data, mode='w:gz') as archive:
                for name, body in items.items():
                    info = tarfile.TarInfo(name);info.mode = mode if name == 'LICENSE' else 0o644;info.size = len(body)
                    if pax and name == 'LICENSE': info.pax_headers = {'comment': 'unapproved synthetic metadata'}
                    archive.addfile(info, io.BytesIO(body))
            return data.getvalue()
        before = make({**removed, **kept})
        report = {'originalFile': 'libyuv-19bbedfd.tar.gz', 'originalSha256': verifier.digest(before), 'removed': [{'path': n, 'bytes': len(b), 'sha256': verifier.digest(b)} for n, b in removed.items()], 'keptRegularFiles': [{'path': n, 'bytes': len(b), 'sha256': verifier.digest(b)} for n, b in kept.items()]}
        after_items = {**kept, 'BELKA-SOURCE-OMISSIONS.json': json.dumps(report).encode()}
        if add_extra: after_items['injected.c'] = b'extra'
        return before, make(after_items, 0o600 if change_mode else 0o644, extra_pax), report

    def test_corresponding_tar_refuses_injected_regular_member(self):
        before, after, report = self.tar_pair(add_extra=True)
        with self.assertRaises(verifier.GateError): verifier.tar_inventory('synthetic.tar.gz', after, self.scanner(), before, report)

    def test_corresponding_tar_refuses_effective_permission_change(self):
        before, after, report = self.tar_pair(change_mode=True)
        with self.assertRaises(verifier.GateError): verifier.tar_inventory('synthetic.tar.gz', after, self.scanner(), before, report)

    def test_corresponding_tar_refuses_new_nonpath_pax_metadata(self):
        before, after, report = self.tar_pair(extra_pax=True)
        with self.assertRaises(verifier.GateError): verifier.tar_inventory('synthetic.tar.gz', after, self.scanner(), before, report)

    def test_corresponding_tar_accepts_only_bound_omissions_and_retained_bytes(self):
        before, after, report = self.tar_pair()
        result = verifier.tar_inventory('synthetic.tar.gz', after, self.scanner(), before, report)
        self.assertEqual(len(result['removedNonBuildMedia']), 5)
        self.assertEqual(result['retainedContentAndEffectiveMetadata'], 'MATCH')


if __name__ == '__main__': unittest.main()
