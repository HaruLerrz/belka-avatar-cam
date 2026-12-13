"""Independent, offline candidate-byte evidence collector (Python standard library).

Reads explicit inputs only. It never executes target code, extracts payloads to
disk, connects to a network, edits a package, or grants publication approval.
Exit 0: collection complete without pattern review items; 3: collection complete
with review items/opaque limits; 2: deterministic identity/format/known-needle gate
failed. All successful collections still say INDEPENDENT_BYTES_ACCESS_BLOCKED:
running this collector locally does not give an external reviewer the bytes.
"""
from __future__ import annotations

import argparse
import collections
import datetime as dt
import gzip
import hashlib
import io
import json
import os
from pathlib import Path, PurePosixPath
import posixpath
import re
import stat
import struct
import subprocess
import sys
import tarfile
import time
import traceback
import zlib
import zipfile

VERSION = '1.0.3'
BLOCK = 1024 * 1024
OVERLAP = 2048
MAX_ENTRY = 384 * 1024 * 1024
MAX_CAPTURE = 32 * 1024 * 1024
MAX_SOURCE = 48 * 1024 * 1024
SFX_TRAILER = struct.Struct('<16sQQQQ32s32s')
SFX_SIGNATURE = b'BELKA-SETUP-v1\0\0'
APPROVED_MANIFEST_LF_SHA256 = '9fc45c2a658b46da7ccbf1d60aa3d615d30a467765b4e9cdeb34d862a5c7c591'
APPROVED_SOURCE_REVISIONS = {'28a': '0b8608574b062692712026ac70f4ac015bc6863a', '94b': '883c140d353195831a94237875f338ff76aaeb1c'}
OUTPUT_NEEDLES = ()
RULES = {
    'private-key-header': rb'-----BEGIN (?:[A-Z ]{0,24})PRIVATE KEY-----',
    'github-token-like': rb'(?<![A-Za-z0-9_])(?:gh[pousr]_[A-Za-z0-9]{30,200}|github_pat_[A-Za-z0-9_]{50,255})(?![A-Za-z0-9_])',
    'openai-token-like': rb'(?<![A-Za-z0-9_-])sk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{24,200}(?![A-Za-z0-9_-])',
    'aws-access-id-like': rb'(?<![A-Za-z0-9])(?:AKIA|ASIA)[A-Z0-9]{16}(?![A-Za-z0-9])',
    'huggingface-token-like': rb'(?<![A-Za-z0-9_])hf_[A-Za-z0-9]{28,200}(?![A-Za-z0-9_])',
    'personal-home-path-like': rb'(?:[A-Za-z]:[\\/]+Users[\\/]+|/(?:Users|home)/)[^\x00\r\n\t"\x27<>|?*]{1,120}',
    'email-like': rb'(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]{1,100}@[A-Za-z0-9.-]{1,100}\.[A-Za-z]{2,20}',
}
REGEX = {name: re.compile(pattern, re.I if name == 'personal-home-path-like' else 0) for name, pattern in RULES.items()}
UTF16_RUNS = {
    'utf16le-ascii': re.compile(rb'(?:[\x09\x0a\x0d\x20-\x7e]\x00){6,}'),
    'utf16be-ascii': re.compile(rb'(?:\x00[\x09\x0a\x0d\x20-\x7e]){6,}'),
}
NOTICE_WORDS = ('license', 'licence', 'copying', 'notice')
SOURCE_LIKE = ('.py', '.js', '.cjs', '.mjs', '.ts', '.tsx', '.json', '.md', '.txt', '.html', '.css', '.yml', '.yaml', '.ps1', '.cmd', '.bat', '.sh', '.swift', '.h', '.cpp', '.c')


class GateError(Exception):
    pass


def require(condition, code):
    if not condition:
        raise GateError(code)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def json_bytes(data):
    return json.loads(data.decode('utf-8-sig'))


def normalized(data):
    return data.replace(b'\r\n', b'\n')


def withheld_digest_from_manifest(manifest):
    """The published record repeats this hash in provenance, not in every row."""
    values = set()
    def visit(value):
        if isinstance(value, dict):
            for key, child in value.items():
                if key == 'needleSha256':
                    require(isinstance(child, str) and re.fullmatch('[0-9a-f]{64}', child) is not None, 'INVALID_DECLARED_NEEDLE_DIGEST')
                    values.add(child)
                else: visit(child)
        elif isinstance(value, list):
            for child in value: visit(child)
    visit(manifest)
    require(len(values) == 1, 'ONE_CONSISTENT_DECLARED_NEEDLE_DIGEST_REQUIRED')
    return next(iter(values))


def safe_name(name):
    p = PurePosixPath(name.rstrip('/'))
    require(bool(p.parts) and not p.is_absolute() and '..' not in p.parts and '\\' not in name and ':' not in name and '\x00' not in name, 'UNSAFE_ARCHIVE_NAME')
    return name


def label(name, needles=None):
    """Relative archive paths are useful evidence; redact pattern-bearing names."""
    data = name.encode('utf-8', 'surrogatepass')
    for needle in OUTPUT_NEEDLES if needles is None else needles:
        data = re.sub(re.escape(needle), b'[WITHHELD-KNOWN-LOCATOR]', data, flags=re.I)
    for pattern in REGEX.values():
        data = pattern.sub(lambda m: ('[REDACTED-' + digest(m.group())[:16] + ']').encode(), data)
    return data.decode('utf-8', 'replace')


def redact_output(value, needles):
    """Defense in depth for untrusted metadata as well as archive filenames."""
    if isinstance(value, str): return label(value, needles)
    if isinstance(value, list): return [redact_output(child, needles) for child in value]
    if isinstance(value, dict): return {label(str(key), needles): redact_output(child, needles) for key, child in value.items()}
    return value


def zip_preflight(view, maximum_expanded):
    """Bound the classic central directory before ZipFile allocates its entries."""
    length = view.seek(0, 2);require(length >= 22, 'ZIP_TOO_SHORT')
    tail_start = max(0, length - 65557);view.seek(tail_start);tail = view.read(length - tail_start)
    at = tail.rfind(b'PK\x05\x06');require(at >= 0 and at + 22 <= len(tail), 'ZIP_EOCD_MISSING')
    _, disk, central_disk, on_disk, total, central_size, central_at, comment_len = struct.unpack_from('<4s4H2IH', tail, at)
    require(disk == central_disk == 0 and on_disk == total and total <= 4096 and total != 65535, 'UNSUPPORTED_MULTIDISK_ZIP64_OR_ENTRY_COUNT')
    require(at + 22 + comment_len == len(tail) and central_size <= 16*1024*1024 and central_at + central_size == tail_start + at, 'ZIP_CENTRAL_DIRECTORY_RANGE')
    view.seek(central_at);directory = view.read(central_size);require(len(directory) == central_size, 'ZIP_CENTRAL_DIRECTORY_TRUNCATED')
    offset, expanded, count = 0, 0, 0
    while offset < len(directory):
        require(offset + 46 <= len(directory) and directory[offset:offset+4] == b'PK\x01\x02', 'ZIP_CENTRAL_HEADER_INVALID')
        flags = struct.unpack_from('<H', directory, offset + 8)[0]
        compressed, size = struct.unpack_from('<II', directory, offset + 20)
        name_len, extra_len, comment_len = struct.unpack_from('<HHH', directory, offset + 28)
        require(not flags & 1 and compressed != 0xffffffff and size != 0xffffffff and size <= MAX_ENTRY, 'ZIP_ENCRYPTED_ZIP64_OR_MEMBER_SIZE')
        expanded += size;count += 1
        require(expanded <= maximum_expanded and count <= total, 'ZIP_DECLARED_EXPANDED_SIZE_BOUND')
        offset += 46 + name_len + extra_len + comment_len
        require(offset <= len(directory), 'ZIP_CENTRAL_VARIABLE_FIELDS_TRUNCATED')
    require(offset == len(directory) and count == total, 'ZIP_CENTRAL_COUNT_MISMATCH')
    view.seek(0)
    return {'centralDirectoryRange': [central_at, central_at + central_size], 'eocdRange': [tail_start + at, length], 'declaredEntries': count, 'declaredExpandedBytes': expanded, 'rangeBase': 'logical ZIP container bytes', 'ZIP64EOCD': 'UNSUPPORTED_AND_REFUSED'}


def gunzip_bounded(data, maximum=64*1024*1024):
    """Include TAR headers/PAX/padding in the decompression and scanning bound."""
    chunks, length = [], 0
    with gzip.GzipFile(fileobj=io.BytesIO(data), mode='rb') as stream:
        while True:
            block = stream.read(min(BLOCK, maximum - length + 1))
            if not block: break
            length += len(block);require(length <= maximum, 'GZIP_EXPANSION_BOUND')
            chunks.append(block)
    return b''.join(chunks)


def bounded_tar_members(archive):
    count, expanded = 0, 0
    for member in archive:
        count += 1;expanded += member.size
        require(count <= 4096 and 0 <= member.size <= MAX_CAPTURE and expanded <= 64*1024*1024, 'TAR_DECLARED_MEMBER_BOUND')
        yield member


def regular_file(path, root=None, maximum=None):
    path = Path(path).absolute()
    if root is not None:
        require(path.is_relative_to(Path(root).absolute()), 'INPUT_ESCAPES_EXPLICIT_ROOT')
    for part in [path, *path.parents]:
        s = part.lstat()
        require(not stat.S_ISLNK(s.st_mode) and not getattr(s, 'st_file_attributes', 0) & 0x400, 'REPARSE_INPUT_REFUSED')
    s = path.lstat()
    require(stat.S_ISREG(s.st_mode), 'REGULAR_INPUT_REQUIRED')
    if maximum is not None:
        require(s.st_size <= maximum, 'INPUT_SIZE_BOUND')
    return path


def snapshot(path):
    s = path.stat()
    return (s.st_dev, s.st_ino, s.st_size, s.st_mtime_ns)


def sha_file(path, start=0, length=None):
    h = hashlib.sha256()
    with path.open('rb') as f:
        f.seek(start)
        left = path.stat().st_size - start if length is None else length
        while left:
            b = f.read(min(BLOCK, left))
            require(bool(b), 'TRUNCATED_INPUT_RANGE')
            h.update(b)
            left -= len(b)
    return h.hexdigest()


class Window(io.RawIOBase):
    """A seekable read-only view. All seeks are relative to its bounded region."""
    def __init__(self, file, offset, length):
        self.file, self.offset, self.length, self.position = file, offset, length, 0

    def readable(self): return True
    def seekable(self): return True
    def tell(self): return self.position

    def seek(self, value, whence=0):
        where = value if whence == 0 else self.position + value if whence == 1 else self.length + value if whence == 2 else -1
        require(0 <= where <= self.length, 'ZIP_SEEK_OUTSIDE_PAYLOAD')
        self.position = where
        return where

    def read(self, length=-1):
        length = self.length - self.position if length < 0 else min(length, self.length - self.position)
        self.file.seek(self.offset + self.position)
        data = self.file.read(length)
        self.position += len(data)
        return data


class Patterns:
    def __init__(self, private_needles):
        self.needles = private_needles
        self.findings = []
        self.known_hits = []
        self.seen = set()
        self.scanned_bytes = collections.Counter()

    def _add(self, name, base, rule, encoding, offset, value, context, context_start):
        key = (name, base, rule, encoding, offset, digest(value))
        if key in self.seen:
            return
        self.seen.add(key)
        notice = any(word in PurePosixPath(name.split('!')[-1]).name.lower() for word in NOTICE_WORDS)
        tier = 'HIGH_RISK_REVIEW_REQUIRED' if 'token' in rule or 'private-key' in rule or 'access-id' in rule else 'PATH_REVIEW_REQUIRED' if 'home' in rule else 'ATTRIBUTION_OR_CONTACT_REVIEW_REQUIRED' if notice else 'EMAIL_OR_SYNTAX_REVIEW_REQUIRED'
        if rule == 'email-like' and value.rsplit(b'@', 1)[-1].lower().endswith((b'.invalid', b'.test')):
            tier = 'RESERVED_EXAMPLE_DOMAIN'
        row = {'relativePath': label(name, self.needles), 'originalPathSha256': digest(name.encode('utf-8')), 'rangeBase': base, 'rule': rule, 'encoding': encoding, 'byteOffset': offset, 'matchBytes': len(value), 'matchSha256': digest(value), 'contextByteOffset': context_start, 'contextBytes': len(context), 'maskedContext': '[CONTENT WITHHELD; SHA256 ONLY]', 'contextSha256': digest(context), 'tier': tier, 'reviewRequired': tier != 'RESERVED_EXAMPLE_DOMAIN', 'rawValueEmitted': False}
        self.findings.append(row)

    def _piece(self, name, base, chunk, origin):
        for needle in self.needles:
            for encoding, value in [('ascii', needle), ('utf16le', needle.decode('ascii').encode('utf-16-le')), ('utf16be', needle.decode('ascii').encode('utf-16-be'))]:
                for match in re.finditer(re.escape(value), chunk, re.I):
                    found = match.start()
                    key = ('known', name, base, encoding, origin + found)
                    if key not in self.seen:
                        self.seen.add(key)
                        self.known_hits.append({'relativePath': label(name, self.needles), 'rangeBase': base, 'encoding': encoding, 'byteOffset': origin + found, 'bytes': len(value), 'needleSha256': digest(needle), 'rawValueEmitted': False})
        for rule, pattern in REGEX.items():
            for match in pattern.finditer(chunk):
                lo, hi = max(0, match.start() - 64), min(len(chunk), match.end() + 64)
                self._add(name, base, rule, 'byte-ascii-or-utf8', origin + match.start(), match.group(), chunk[lo:hi], origin + lo)
        for encoding, runs in UTF16_RUNS.items():
            for run in runs.finditer(chunk):
                ascii_bytes = run.group()[0::2] if encoding.startswith('utf16le') else run.group()[1::2]
                for rule, pattern in REGEX.items():
                    for match in pattern.finditer(ascii_bytes):
                        lo = max(0, run.start() + 2 * match.start() - 64)
                        hi = min(len(chunk), run.start() + 2 * match.end() + 64)
                        raw = chunk[run.start() + 2 * match.start():run.start() + 2 * match.end()]
                        self._add(name, base, rule, encoding, origin + run.start() + 2 * match.start(), raw, chunk[lo:hi], origin + lo)

    def stream(self, name, base, stream, maximum, capture=False):
        h, crc, length, tail, parts, prefix = hashlib.sha256(), 0, 0, b'', [], b''
        while True:
            block = stream.read(BLOCK)
            if not block: break
            require(length + len(block) <= maximum, 'EXPANDED_MEMBER_SIZE_BOUND')
            if len(prefix) < 65536: prefix += block[:65536 - len(prefix)]
            self._piece(name, base, tail + block, length - len(tail))
            tail = (tail + block)[-OVERLAP:]
            length += len(block)
            h.update(block); crc = zlib.crc32(block, crc)
            if capture:
                require(length <= MAX_CAPTURE, 'CAPTURE_SIZE_BOUND')
                parts.append(block)
        self.scanned_bytes[base] += length
        return {'bytes': length, 'sha256': h.hexdigest(), 'crc32': '%08x' % (crc & 0xffffffff)}, b''.join(parts) if capture else None, prefix

    def data(self, name, base, data):
        return self.stream(name, base, io.BytesIO(data), len(data), False)[0]


def identify(prefix, length):
    if prefix.startswith(b'MZ') and len(prefix) >= 64:
        pe = struct.unpack_from('<I', prefix, 60)[0]
        if pe + 24 <= len(prefix) and prefix[pe:pe + 4] == b'PE\0\0':
            return {'format': 'PE', 'machine': hex(struct.unpack_from('<H', prefix, pe + 4)[0]), 'headerOffset': pe, 'headerRange': [pe, pe + 24], 'opaqueSemanticInterpretation': 'UNDETERMINED'}
        return {'format': 'DOS_MZ_WITH_UNRESOLVED_PE_HEADER', 'opaqueSemanticInterpretation': 'UNDETERMINED'}
    if prefix[:4] in (b'\xcf\xfa\xed\xfe', b'\xfe\xed\xfa\xcf', b'\xce\xfa\xed\xfe', b'\xfe\xed\xfa\xce'):
        endian = '<' if prefix[:1] in (b'\xcf', b'\xce') else '>'
        return {'format': 'Mach-O', 'cpuTypes': [hex(struct.unpack_from(endian + 'I', prefix, 4)[0])], 'headerRange': [0, 32 if prefix[:1] in (b'\xcf', b'\xfe') else 28], 'opaqueSemanticInterpretation': 'UNDETERMINED'}
    if prefix[:4] in (b'\xca\xfe\xba\xbe', b'\xbe\xba\xfe\xca'):
        endian = '>' if prefix[:1] == b'\xca' else '<'
        count = struct.unpack_from(endian + 'I', prefix, 4)[0]
        if count <= 32 and 8 + count * 20 <= len(prefix):
            cpus = []
            for i in range(count):
                cpu, _, offset, size, _ = struct.unpack_from(endian + 'IIIII', prefix, 8 + 20 * i)
                require(offset + size <= length, 'FAT_MACHO_SLICE_RANGE')
                cpus.append(hex(cpu))
            return {'format': 'Mach-O-fat', 'cpuTypes': cpus, 'headerRange': [0, 8 + 20 * count], 'opaqueSemanticInterpretation': 'UNDETERMINED'}
    for magic, name in [(b'\x00asm', 'WebAssembly'), (b'%PDF', 'PDF'), (b'\x89PNG\r\n\x1a\n', 'PNG'), (b'\x1f\x8b', 'gzip'), (b'PK\x03\x04', 'ZIP')]:
        if prefix.startswith(magic): return {'format': name, 'magicRange': [0, len(magic)], 'opaqueSemanticInterpretation': 'UNDETERMINED'}
    try:
        prefix.decode('utf-8-sig')
        if b'\x00' not in prefix: return {'format': 'UTF8_TEXT_PREFIX', 'formatRecognitionScope': 'first 65536 bytes at most'}
    except UnicodeError:
        pass
    return {'format': 'OPAQUE_OR_UNRECOGNIZED', 'opaqueSemanticInterpretation': 'UNDETERMINED'}


def zip_inventory(z, view, scanner, namespace, base, physical_base=None):
    infos = z.infolist()
    require(0 < len(infos) <= 4096 and sum(i.file_size for i in infos) <= 1024 * 1024 * 1024, 'ZIP_INVENTORY_BOUND')
    names, rows, captured, links = set(), [], {}, {}
    for entry in infos:
        safe_name(entry.filename)
        require(entry.filename not in names and not entry.flag_bits & 1, 'DUPLICATE_OR_ENCRYPTED_ZIP_MEMBER')
        names.add(entry.filename)
        require(entry.file_size <= MAX_ENTRY, 'ZIP_MEMBER_TOO_LARGE')
        view.seek(entry.header_offset)
        local = view.read(30)
        require(len(local) == 30 and local[:4] == b'PK\x03\x04', 'ZIP_LOCAL_HEADER_MISSING')
        name_len, extra_len = struct.unpack_from('<HH', local, 26)
        compressed_start = entry.header_offset + 30 + name_len + extra_len
        require(compressed_start + entry.compress_size <= view.seek(0, 2), 'ZIP_COMPRESSED_RANGE_OUTSIDE_REGION')
        capture = entry.filename.endswith(('.map', '/SOURCE-CODE.zip', '.tar.gz', '.json')) or any(word in PurePosixPath(entry.filename).name.lower() for word in NOTICE_WORDS) or stat.S_ISLNK(entry.external_attr >> 16)
        capture = capture and entry.file_size <= MAX_CAPTURE
        name = namespace + entry.filename
        scanner.data(name + '!ZIP-name', base + ':filename-utf8', entry.filename.encode())
        with z.open(entry) as stream:
            facts, body, prefix = scanner.stream(name, base, stream, entry.file_size, capture)
        require(facts['bytes'] == entry.file_size and facts['crc32'] == '%08x' % entry.CRC, 'ZIP_SIZE_OR_CRC_MISMATCH')
        row = {'relativePath': label(entry.filename), **facts, 'compressionMethod': entry.compress_type, 'zipLocalHeaderRange': [entry.header_offset, compressed_start], 'compressedDataRange': [compressed_start, compressed_start + entry.compress_size], 'rangeBase': 'logical bytes of this ZIP container', 'expandedDataRange': [0, entry.file_size], 'expandedRangeBase': base, 'mode': oct(entry.external_attr >> 16), 'format': identify(prefix, facts['bytes'])}
        if physical_base is not None:
            row['candidateFileCompressedDataRange'] = [physical_base + compressed_start, physical_base + compressed_start + entry.compress_size]
            row['candidateFileRangeNote'] = 'Compressed bytes; not a direct byte mapping to expanded findings.'
        if body is not None: captured[entry.filename] = body
        if stat.S_ISLNK(entry.external_attr >> 16):
            require(body is not None and len(body) <= 2048, 'ZIP_SYMLINK_BOUND')
            target = body.decode('utf-8')
            require(not target.startswith('/') and ':' not in target and '\\' not in target, 'ABSOLUTE_ZIP_SYMLINK')
            resolved = posixpath.normpath(posixpath.join(posixpath.dirname(entry.filename), target))
            require(not resolved.startswith('../') and resolved != '..', 'ESCAPING_ZIP_SYMLINK')
            links[entry.filename] = resolved
            row['relativeSymlinkTargetSha256'] = digest(body)
        rows.append(row)
    def expand(path, seen=()):
        parts = path.split('/')
        for i in range(1, len(parts) + 1):
            prefix = '/'.join(parts[:i])
            if prefix in links:
                require(prefix not in seen and len(seen) < 32, 'CYCLIC_ZIP_SYMLINK')
                suffix = '/'.join(parts[i:])
                return expand(posixpath.normpath(posixpath.join(links[prefix], suffix)), seen + (prefix,))
        return path
    for source in links:
        target = expand(source)
        require(target in names or any(n.startswith(target.rstrip('/') + '/') for n in names), 'BROKEN_ZIP_SYMLINK')
    return rows, captured, links


def git_blobs(root, revision):
    require(re.fullmatch('[0-9a-f]{40}', revision) is not None and revision in APPROVED_SOURCE_REVISIONS.values(), 'GIT_REVISION_OUTSIDE_PINNED_SOURCE_SCOPE')
    def command(args, stdin=None):
        env = dict(os.environ);env['GIT_NO_LAZY_FETCH'] = '1';env['GIT_TERMINAL_PROMPT'] = '0';env['GIT_OPTIONAL_LOCKS'] = '0'
        result = subprocess.run(['git', '-c', 'protocol.allow=never', '-c', 'core.askPass=', *args], cwd=root, env=env, input=stdin, stdout=subprocess.PIPE, stderr=subprocess.PIPE, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0), timeout=120)
        require(result.returncode == 0, 'READ_ONLY_GIT_OPERATION_FAILED')
        return result.stdout
    raw = command(['ls-tree', '-rz', '--full-tree', revision])
    wanted = []
    for item in raw.split(b'\0'):
        if not item: continue
        head, path = item.split(b'\t', 1); mode, kind, oid = head.decode().split()
        require(kind == 'blob' and mode in ('100644', '100755'), 'GIT_SOURCE_NONREGULAR_MEMBER')
        name = path.decode('utf-8'); safe_name(name); wanted.append((name, oid))
    require(0 < len(wanted) <= 2048, 'GIT_SOURCE_COUNT_BOUND')
    requests = ''.join(oid + '\n' for _, oid in wanted).encode()
    preflight = command(['cat-file', '--batch-check'], requests).splitlines()
    require(len(preflight) == len(wanted), 'GIT_SIZE_PREFLIGHT_COUNT')
    declared_total = 0
    for (_, oid), response in zip(wanted, preflight):
        fields = response.split();require(len(fields) == 3 and fields[:2] == [oid.encode(), b'blob'], 'GIT_SIZE_PREFLIGHT_TYPE')
        size = int(fields[2]);require(0 <= size <= MAX_CAPTURE, 'GIT_SINGLE_SOURCE_SIZE_BOUND');declared_total += size
    require(declared_total <= MAX_SOURCE, 'GIT_TOTAL_SOURCE_SIZE_BOUND')
    raw = command(['cat-file', '--batch'], requests)
    require(len(raw) <= declared_total + len(wanted)*128, 'GIT_BATCH_CAPTURE_BOUND')
    at, total, output = 0, 0, {}
    for name, oid in wanted:
        end = raw.index(b'\n', at); fields = raw[at:end].split(); require(fields[:2] == [oid.encode(), b'blob'], 'GIT_BATCH_RESPONSE')
        length = int(fields[2]); total += length; require(total <= MAX_SOURCE, 'GIT_SOURCE_BYTE_BOUND')
        data = raw[end + 1:end + 1 + length]; require(len(data) == length and raw[end + 1 + length:end + 2 + length] == b'\n', 'GIT_BLOB_TRUNCATED')
        output[name] = data; at = end + length + 2
    require(at == len(raw), 'GIT_BATCH_TRAILING_BYTES')
    return output


def source_inventory(source_raw, scanner, git_root, revision):
    scanner.data('SOURCE-CODE.zip', 'logical nested ZIP bytes after outer decompression', source_raw)
    view = io.BytesIO(source_raw)
    central = zip_preflight(view, MAX_SOURCE)
    with zipfile.ZipFile(view) as z:
        rows, _, _ = zip_inventory(z, view, scanner, 'SOURCE-CODE.zip!', 'expanded SOURCE member bytes')
        bodies = {i.filename: z.read(i) for i in z.infolist() if not i.is_dir()}
    require(sum(map(len, bodies.values())) <= MAX_SOURCE, 'SOURCE_ARCHIVE_SIZE_BOUND')
    original = git_blobs(git_root, revision)
    require(set(bodies) == set(original), 'SOURCE_ARCHIVE_GIT_FILE_SET_MISMATCH')
    proof = []
    for name, data in bodies.items():
        canonical = original[name]
        exact = data == canonical
        require(exact or normalized(data) == normalized(canonical), 'SOURCE_ARCHIVE_DIFFERS_FROM_PINNED_GIT')
        proof.append({'relativePath': label(name), 'archivedSha256': digest(data), 'gitBlobContentSha256': digest(canonical), 'comparison': 'RAW_EXACT' if exact else 'CRLF_LF_ONLY'})
    return {'bytes': len(source_raw), 'sha256': digest(source_raw), 'regularFileCount': len(bodies), 'gitRevision': revision, 'centralDirectoryPreflight': central, 'files': rows, 'gitContentBinding': proof, 'rawEqualityUniversal': False}, bodies


def tar_inventory(name, body, scanner, original, omissions_report):
    scanner.data(name + '!gzip-container', 'gzip bytes after outer decompression', body)
    raw_tar = gunzip_bounded(body)
    scanner.data(name + '!RAW-TAR', 'whole ungzipped TAR logical bytes including headers/PAX/padding', raw_tar)
    rows, retained, new_members = [], {}, {}
    with tarfile.open(fileobj=io.BytesIO(raw_tar), mode='r:') as archive:
        seen, expanded = set(), 0
        for member in bounded_tar_members(archive):
            expanded += member.size;require(len(seen) < 4096 and 0 <= member.size <= MAX_CAPTURE and expanded <= 64*1024*1024, 'TAR_SIZE_BOUND')
            safe_name(member.name); require(member.name not in seen, 'DUPLICATE_TAR_MEMBER'); seen.add(member.name)
            require(member.isfile() or member.isdir(), 'TAR_SPECIAL_OR_LINK_MEMBER_REFUSED')
            new_members[member.name] = member
            scanner.data(name + '!TAR-name', 'TAR filename metadata UTF8', member.name.encode())
            metadata_bytes = json.dumps({'type': member.type.hex(), 'mode': member.mode, 'uid': member.uid, 'gid': member.gid, 'uname': member.uname, 'gname': member.gname, 'mtime': member.mtime, 'pax': member.pax_headers, 'linkname': member.linkname, 'devmajor': member.devmajor, 'devminor': member.devminor}, sort_keys=True).encode()
            scanner.data(name + '!' + member.name + '!TAR-metadata', 'decoded TAR metadata JSON UTF8 logical bytes', metadata_bytes)
            row = {'relativePath': label(member.name), 'type': 'file' if member.isfile() else 'directory', 'bytes': member.size, 'headerRange': [member.offset, member.offset_data], 'dataRange': [member.offset_data, member.offset_data + member.size], 'rangeBase': 'ungzipped TAR logical bytes; no direct gzip physical mapping', 'modePermissions': oct(stat.S_IMODE(member.mode)), 'metadataSha256': digest(metadata_bytes)}
            if member.isfile():
                stream = archive.extractfile(member)
                facts, data, prefix = scanner.stream(name + '!' + member.name, 'expanded TAR member bytes', stream, member.size, member.size <= MAX_CAPTURE)
                require(facts['bytes'] == member.size, 'TAR_MEMBER_TRUNCATED');row.update(facts);row['format'] = identify(prefix, member.size)
                retained[member.name] = (member, data, facts['sha256'])
            rows.append(row)
    original_sha = digest(original)
    require(original_sha == omissions_report['originalSha256'], 'ORIGINAL_TAR_PIN_MISMATCH')
    expected_removals = {r['path']: r for r in omissions_report['removed']}
    if omissions_report['originalFile'] == 'pyvirtualcam-dbac4732.tar.gz':
        prefix = 'pyvirtualcam-dbac4732168c21f1337e30182957130f678aa058/'
        allowed = {prefix + p for p in ['examples/nyancat.gif', 'examples/screencasts/latency.gif', 'examples/screencasts/simple.gif', 'examples/screencasts/video.gif']}
    elif omissions_report['originalFile'] == 'libyuv-19bbedfd.tar.gz':
        allowed = {'unit_test/testdata/test' + str(i) + '.jpg' for i in range(5)}
    else:
        raise GateError('UNAPPROVED_CORRESPONDING_SOURCE_TAR')
    require(set(expected_removals) == allowed, 'TAR_OMISSION_SET_NOT_APPROVED_NINE_MEDIA_POLICY')
    removed, notes = [], []
    original_raw = gunzip_bounded(original)
    original_members, original_expanded = [], 0
    with tarfile.open(fileobj=io.BytesIO(original_raw), mode='r:') as before:
        for item in bounded_tar_members(before):
            original_expanded += item.size;require(len(original_members) < 4096 and 0 <= item.size <= MAX_CAPTURE and original_expanded <= 64*1024*1024, 'ORIGINAL_TAR_SIZE_BOUND');original_members.append(item)
            if item.name in expected_removals:
                require(item.isfile() and item.name not in retained, 'TAR_OMISSION_NOT_EXACT')
                b = before.extractfile(item).read();p = expected_removals[item.name]
                require(len(b) == p['bytes'] and digest(b) == p['sha256'], 'TAR_OMISSION_DIGEST_DIFFERS');removed.append(item.name);continue
            require(item.name in new_members, 'CORRESPONDING_SOURCE_MEMBER_MISSING')
            after = new_members[item.name]
            require((item.type, stat.S_IMODE(item.mode), item.uid, item.gid, item.uname, item.gname, item.mtime, item.size, item.linkname, item.devmajor, item.devminor) == (after.type, stat.S_IMODE(after.mode), after.uid, after.gid, after.uname, after.gname, after.mtime, after.size, after.linkname, after.devmajor, after.devminor), 'CORRESPONDING_SOURCE_EFFECTIVE_METADATA_CHANGED')
            if item.isfile():require(retained[item.name][2] == digest(before.extractfile(item).read()), 'CORRESPONDING_SOURCE_CONTENT_CHANGED')
            if item.mode != after.mode or item.pax_headers != after.pax_headers:
                if item.mode != after.mode:
                    require(after.mode == stat.S_IMODE(item.mode) and item.mode & ~0o7777 in (stat.S_IFREG, stat.S_IFDIR), 'UNCLASSIFIED_TAR_MODE_DIFFERENCE')
                before_pax, after_pax = dict(item.pax_headers), dict(after.pax_headers)
                for headers in [before_pax, after_pax]:
                    if 'path' in headers:
                        path = headers.pop('path');require(path == item.name or item.isdir() and path.rstrip('/') == item.name.rstrip('/'), 'NONREDUNDANT_TAR_PAX_PATH')
                require(before_pax == after_pax, 'UNCLASSIFIED_TAR_PAX_METADATA_DIFFERENCE')
                notes.append({'relativePath': label(item.name), 'representationDifferenceOnlyAfterEffectiveMetadataAndBytesEqual': True, 'rawModeEqual': item.mode == after.mode, 'rawPaxEqual': item.pax_headers == after.pax_headers})
    require(set(removed) == set(expected_removals), 'OMISSION_SET_DIFFERS')
    expected_kept = {r['path']: r for r in omissions_report['keptRegularFiles']}
    notice_members = [n for n in retained if n.endswith('BELKA-SOURCE-OMISSIONS.json')]
    require(len(notice_members) == 1 and set(retained) == set(expected_kept) | set(notice_members), 'TAR_ADDITIONAL_OR_MISSING_REGULAR_MEMBERS')
    require(set(new_members) == ({m.name for m in original_members} - set(expected_removals)) | set(notice_members), 'TAR_MEMBER_SET_EXCEEDS_OMISSION_POLICY')
    for path, row in expected_kept.items():
        require(path in retained and retained[path][2] == row['sha256'] and retained[path][0].size == row['bytes'], 'TAR_KEPT_INVENTORY_DIFFERS')
    return {'relativePath': label(name), 'gzipBytes': len(body), 'sha256': digest(body), 'ungzippedTarBytes': len(raw_tar), 'ungzippedTarSha256': digest(raw_tar), 'wholeTarIncludingHeaderPaxPaddingScanned': True, 'format': 'gzip-compressed TAR', 'members': rows, 'originalPinnedTarSha256': original_sha, 'removedNonBuildMedia': sorted(removed), 'retainedContentAndEffectiveMetadata': 'MATCH', 'serializationNotes': notes}


def source_maps(captures, source, dependency_root, scanner):
    maps = []
    lock = json_bytes(source['package-lock.json'])
    for name, body in captures.items():
        if not name.endswith('.map'): continue
        obj = json_bytes(body)
        require(obj.get('version') == 3 and isinstance(obj.get('sources'), list) and isinstance(obj.get('sourcesContent'), list) and len(obj['sources']) == len(obj['sourcesContent']), 'SOURCEMAP_FORMAT')
        require('/dist/' in name, 'SOURCEMAP_LOCATION')
        local_map = 'dist/' + name.split('/dist/', 1)[1]
        bindings = []
        for index, (path, content) in enumerate(zip(obj['sources'], obj['sourcesContent'])):
            require(isinstance(path, str) and isinstance(content, str), 'SOURCEMAP_SOURCE_CONTENT_MISSING')
            logical = posixpath.normpath(posixpath.join(posixpath.dirname(local_map), path))
            safe_name(logical)
            data = content.encode('utf-8');scanner.data(name + '!sourcesContent[' + str(index) + ']', 'decoded sourcesContent UTF8 logical bytes', data)
            dependency = None
            if logical.startswith('node_modules/'):
                relative = logical[len('node_modules/'):];p = regular_file(Path(dependency_root)/relative, dependency_root, MAX_CAPTURE);actual = p.read_bytes()
                parts = PurePosixPath(relative).parts;package = '/'.join(parts[:2]) if parts[0].startswith('@') else parts[0]
                metadata = json_bytes(regular_file(Path(dependency_root)/package/'package.json', dependency_root, MAX_CAPTURE).read_bytes())
                declared = lock.get('packages', {}).get('node_modules/' + package)
                require(declared is not None and metadata.get('version') == declared.get('version'), 'SOURCEMAP_DEPENDENCY_VERSION_DIFFERS')
                dependency = {'name': package, 'version': metadata['version'], 'lockIntegrity': declared.get('integrity'), 'scope': 'Explicit installed file bytes/version, not a complete npm tarball attestation'}
            else:
                require(logical in source, 'SOURCEMAP_SOURCE_NOT_IN_EMBEDDED_SOURCE')
                actual = source[logical]
            require(normalized(data) == normalized(actual), 'SOURCEMAP_CONTENT_BINDING_FAILED')
            bindings.append({'sourceIndex': index, 'relativeSourcePath': label(logical), 'contentBytes': len(data), 'contentSha256': digest(data), 'referenceSha256': digest(actual), 'comparison': 'RAW_EXACT' if data == actual else 'CRLF_LF_ONLY', 'range': [0, len(data)], 'rangeBase': 'decoded UTF8 sourcesContent value; JSON escaping prevents direct physical byte mapping', 'dependency': dependency})
        maps.append({'relativePath': label(name), 'sha256': digest(body), 'sourceCount': len(bindings), 'bindings': bindings})
    require(len(maps) == 5, 'EXPECTED_FIVE_SOURCEMAPS')
    return maps


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__)
    for key in ['expected-manifest', 'family', 'target', 'candidate', 'sidecar', 'git-root', 'dependency-root', 'reference-cache', 'needles-file', 'output']:
        p.add_argument('--' + key, required=True)
    a = p.parse_args(argv)
    started = dt.datetime.now(dt.timezone.utc).isoformat();timer = time.monotonic()
    output = Path(a.output)
    if output.exists():
        print(json.dumps({'exitCode': 2, 'failure': 'OUTPUT_EXISTS_NO_OVERWRITE'}));return 2
    result = {'schemaVersion': 1, 'kind': 'INDEPENDENT_OFFLINE_READONLY_CANDIDATE_BYTE_EVIDENCE', 'tool': {'file': Path(__file__).name, 'version': VERSION, 'sha256': sha_file(Path(__file__)), 'implementation': 'New standard-library implementation; no producer or earlier audit imports'}, 'startedUtc': started, 'formalSupervisorBytesAccess': 'INDEPENDENT_BYTES_ACCESS_BLOCKED', 'publicationPermission': 'NONE', 'boundaries': {'network': False, 'targetCodeExecuted': False, 'targetSourceImported': False, 'payloadWrittenToDisk': False, 'packageModified': False, 'foreground': False, 'legalOpinion': 'NOT_PROVIDED'}}
    scanner = None
    try:
        manifest_raw = regular_file(a.expected_manifest, maximum=4*1024*1024).read_bytes()
        require(digest(normalized(manifest_raw)) == APPROVED_MANIFEST_LF_SHA256, 'EXPECTED_MANIFEST_NOT_FIXED_C535_RECORD')
        declaration = json_bytes(manifest_raw)
        result['expectedManifest'] = {'file': Path(a.expected_manifest).name, 'bytes': len(manifest_raw), 'rawSha256': digest(manifest_raw), 'normalizedLfSha256': digest(normalized(manifest_raw)), 'basisCommit': 'c5355e188ecf6aea8c1542296d25626bc48b726e'}
        require(a.family in APPROVED_SOURCE_REVISIONS and a.target in ('win32-x64', 'darwin-arm64', 'darwin-x64'), 'FAMILY_OR_TARGET_OUTSIDE_FIXED_SIX_SCOPE')
        expected = next(r for r in declaration['candidateMainFilesFreshlyRehashedByAssembler'] if r['family'] == a.family and r['target'] == a.target)
        family = declaration['candidateSets'][a.family];pin = next(r for r in family['rows'] if r['target'] == a.target)
        require(family['sourceCommit'] == APPROVED_SOURCE_REVISIONS[a.family], 'SOURCE_REVISION_OUTSIDE_FIXED_SIX_SCOPE')
        require(re.fullmatch('[0-9a-f]{64}', family['fingerprint']) is not None, 'INVALID_FIXED_FINGERPRINT')
        candidate = regular_file(a.candidate);sidecar = regular_file(a.sidecar, maximum=8*1024*1024)
        require(candidate.name == expected['file'] and sidecar.name == pin['sidecar']['file'], 'INPUT_BASENAME_DIFFERS_FROM_FIXED_MANIFEST')
        private = json_bytes(regular_file(a.needles_file, maximum=8192).read_bytes())
        expected_needle_sha = withheld_digest_from_manifest(declaration)
        needles = []
        for n in private['needles']:
            b = n['literal'].encode('ascii');require(len(b) == 40 and re.fullmatch(rb'[0-9a-f]{40}', b) is not None and digest(b) == n['sha256'] == expected_needle_sha, 'PRIVATE_NEEDLE_PIN_MISMATCH');needles.append(b)
        require(len(needles) == 1, 'ONE_PRIVATE_KNOWN_NEEDLE_REQUIRED')
        global OUTPUT_NEEDLES
        OUTPUT_NEEDLES = tuple(needles)
        result['configuredKnownNeedleDigests'] = [digest(n) for n in needles]
        scanner = Patterns(needles)
        before = snapshot(candidate)
        with candidate.open('rb') as f: facts, _, prefix = scanner.stream(candidate.name, 'candidate file physical bytes', f, expected['bytes'], False)
        require(facts['bytes'] == expected['bytes'] and facts['sha256'] == expected['sha256'], 'OUTER_SIZE_SHA_GATE_FAILED')
        result.update({'family': a.family, 'target': a.target, 'candidate': {'file': candidate.name, **facts, 'format': identify(prefix, facts['bytes'])}, 'expectedSourceCommit': family['sourceCommit'], 'expectedFingerprint': family['fingerprint']})
        side_raw = sidecar.read_bytes();side = json_bytes(side_raw);scanner.data(sidecar.name, 'sidecar file physical bytes', side_raw)
        require(len(side_raw) == pin['sidecar']['bytes'] and digest(side_raw) == pin['sidecar']['sha256'], 'SIDECAR_SIZE_SHA_GATE_FAILED')
        require(side['bytes'] == facts['bytes'] and side['sha256'] == facts['sha256'], 'SIDECAR_OUTER_IDENTITY_DIFFERS')
        result['sidecar'] = {'file': sidecar.name, 'bytes': len(side_raw), 'sha256': digest(side_raw)}
        with candidate.open('rb') as f:
            manifest = None
            if a.target == 'win32-x64':
                require(facts['bytes'] >= SFX_TRAILER.size and prefix.startswith(b'MZ'), 'SFX_FORMAT_REQUIRED')
                f.seek(-SFX_TRAILER.size, 2);trailer = f.read(SFX_TRAILER.size)
                signature, payload_at, payload_len, manifest_at, manifest_len, payload_sha, manifest_sha = SFX_TRAILER.unpack(trailer)
                require(signature == SFX_SIGNATURE and payload_at >= 64 and payload_at + payload_len == manifest_at and manifest_at + manifest_len + SFX_TRAILER.size == facts['bytes'] and manifest_len <= 8*1024*1024, 'SFX_REGION_LAYOUT_INVALID')
                require(sha_file(candidate, payload_at, payload_len) == payload_sha.hex() and sha_file(candidate, manifest_at, manifest_len) == manifest_sha.hex(), 'SFX_REGION_SHA_MISMATCH')
                f.seek(manifest_at);manifest_raw = f.read(manifest_len);manifest = json_bytes(manifest_raw);scanner.data('SFX-manifest.json', 'candidate file manifest logical bytes', manifest_raw)
                result['container'] = {'format': 'BELKA-SETUP-v1 followed by bounded ZIP and JSON manifest', 'stubRange': [0, payload_at], 'stubSha256': sha_file(candidate, 0, payload_at), 'payloadCompressedZipRange': [payload_at, payload_at + payload_len], 'payloadSha256': payload_sha.hex(), 'manifestRange': [manifest_at, manifest_at + manifest_len], 'manifestSha256': manifest_sha.hex(), 'footerRange': [facts['bytes'] - 112, facts['bytes']], 'footerSha256': digest(trailer), 'rangeBase': 'candidate file physical bytes'}
                require(side['payloadBytes'] == payload_len and side['payloadSha256'] == payload_sha.hex() and side['manifestSha256'] == manifest_sha.hex(), 'SFX_SIDECAR_REGION_BINDING_FAILED')
            else:
                require(prefix.startswith(b'PK\x03\x04'), 'MAC_ZIP_FORMAT_REQUIRED');payload_at, payload_len = 0, facts['bytes'];result['container'] = {'format': 'ZIP', 'payloadRange': [0, payload_len], 'rangeBase': 'candidate file physical bytes'}
            view = Window(f, payload_at, payload_len)
            result['outerCentralDirectoryPreflight'] = zip_preflight(view, 1024*1024*1024)
            with zipfile.ZipFile(view) as archive:
                outer, captures, links = zip_inventory(archive, view, scanner, '', 'expanded outer member bytes', payload_at)
        result['outerMembers'] = outer;result['outerMemberCount'] = len(outer);result['relativeSymlinkCount'] = len(links)
        observed = {r['relativePath']: r for r in outer}
        if manifest:
            declared = {manifest['rootPrefix'] + r['path']: r for r in manifest['files']}
            require(set(declared) == set(observed), 'SFX_MANIFEST_FILE_SET_DIFFERS')
        else:
            declared = {r['path']: r for r in side['files']};require(set(declared) == set(observed), 'MAC_SIDECAR_FILE_SET_DIFFERS')
        for name, row in observed.items():require(row['bytes'] == declared[name]['bytes'] and row['sha256'] == declared[name]['sha256'], 'DECLARED_FILE_DIGEST_DIFFERS_FROM_ACTUAL')
        result['declaredInventoryVsActual'] = 'ALL_FILES_SIZE_SHA_MATCH'
        source_name = next(n for n in captures if n.endswith('/SOURCE-CODE.zip'));source_raw = captures[source_name]
        require(digest(source_raw) == pin['source']['snapshotSha256'], 'EMBEDDED_SOURCE_ARCHIVE_PIN_DIFFERS')
        source_facts, source = source_inventory(source_raw, scanner, a.git_root, family['sourceCommit']);result['embeddedSource'] = source_facts
        provenance_name = next(n for n in captures if n.endswith('/REBUILD-PROVENANCE.json'));prov = json_bytes(captures[provenance_name]);build_names = [n for n in captures if n.endswith('/dist/build-info.json')]
        require(len(build_names) == 1, 'ONE_APP_BUILD_IDENTITY_REQUIRED');identity = json_bytes(captures[build_names[0]])
        require(identity['sourceRevision'] == family['sourceCommit'] and identity['sourceFingerprint'] == family['fingerprint'] and identity['buildHash'] == family['fingerprint'][:12] and identity['productionFiles'] == family['productionFiles'], 'APP_IDENTITY_MISMATCH')
        require(prov['rebuiltSourceCommit'] == family['sourceCommit'] and prov['buildIdentity'] == identity and prov['sourceSnapshotSha256'] == digest(source_raw) and prov['family'] == a.family and prov['kind'] == 'SANITIZED_REBUILD', 'REBUILD_PROVENANCE_BINDING_FAILED')
        pkg_name = next(n for n in captures if n.endswith('/app/package.json'));pkg = json_bytes(captures[pkg_name]);marker = pkg['belkaHistoricalRebuild'];require(marker['family'] == a.family and marker['label'] == family['label'], 'PACKAGED_APP_MARKER_MISMATCH')
        require(side['buildIdentity'] == identity, 'SIDECAR_APP_IDENTITY_DIFFERS')
        result['appIdentity'] = identity;result['provenance'] = {'path': label(provenance_name), 'sha256': digest(captures[provenance_name]), 'sourceArchiveSha256': digest(source_raw), 'marker': marker, 'allIdentityFieldsBound': True}
        maps = source_maps(captures, source, a.dependency_root, scanner);result['sourceMaps'] = maps;result['sourcesContentCount'] = sum(x['sourceCount'] for x in maps)
        notices, configs = [], []
        source_specs = json_bytes(source['tools/package-artifacts.json'])['sources']
        for name, row in observed.items():
            leaf = PurePosixPath(name).name.lower()
            if any(word in leaf for word in NOTICE_WORDS):
                item = {'relativePath': label(name), 'bytes': row['bytes'], 'sha256': row['sha256'], 'binding': 'READ_ACTUAL_BYTES; license interpretation requires review'}
                if '/licenses/npm/' in name:
                    rel = name.split('/licenses/npm/', 1)[1];p = Path(a.dependency_root)/rel
                    if p.exists():
                        p = regular_file(p, a.dependency_root, MAX_CAPTURE);require(sha_file(p) == row['sha256'], 'NPM_NOTICE_DIFFERS_FROM_EXPLICIT_DEPENDENCY');item['binding'] = 'EXACT_EXPLICIT_DEPENDENCY_NOTICE_BYTES'
                if name.endswith('/licenses/Belka-Avatar-Cam-MIT.txt'):
                    require(normalized(captures[name]) == normalized(source['LICENSE']), 'OWN_MIT_NOTICE_DIFFERS_FROM_SOURCE');item['binding'] = 'EMBEDDED_SOURCE_ROOT_MIT_CRLF_LF_COMPARISON'
                if name.endswith('/licenses/npm/undici/LICENSE'):
                    require(captures[name] == source['tools/licenses/Undici-MIT.txt'], 'RETAINED_UNDICI_NOTICE_DIFFERS_FROM_SOURCE');item['binding'] = 'EXACT_RETAINED_SOURCE_NOTICE_WITHOUT_VERSION_INFERENCE'
                notices.append(item)
            if name.endswith('.json'):
                configs.append({'relativePath': label(name), 'bytes': row['bytes'], 'sha256': row['sha256'], 'format': 'JSON' if name in captures and isinstance(json_bytes(captures[name]), (dict, list)) else 'JSON_NAMED_NOT_PARSED_SIZE_BOUND'})
        result['licenseNoticeInventory'] = notices;result['jsonConfigurationInventory'] = configs
        tars = []
        for name, body in captures.items():
            if not name.endswith('.tar.gz'): continue
            tar_raw = gunzip_bounded(body)
            with tarfile.open(fileobj=io.BytesIO(tar_raw), mode='r:') as t:
                n = next(m for m in bounded_tar_members(t) if m.name.endswith('BELKA-SOURCE-OMISSIONS.json'))
                require(n.size <= 1024*1024, 'TAR_OMISSION_NOTICE_BOUND')
                report = json_bytes(t.extractfile(n).read())
            spec = next(s for s in source_specs if s['name'] == report['originalFile'])
            original_path = regular_file(Path(a.reference_cache)/spec['name'], a.reference_cache, 8*1024*1024);original = original_path.read_bytes();require(len(original) == spec['size'] and digest(original) == spec['sha256'], 'UPSTREAM_CORRESPONDING_SOURCE_PIN_DIFFERS')
            tars.append(tar_inventory(name, body, scanner, original, report))
        require(len(tars) == (0 if a.target == 'win32-x64' else 2), 'PLATFORM_CORRESPONDING_SOURCE_TAR_COUNT')
        result['correspondingSourceTars'] = tars
        main = next(r for r in outer if r['relativePath'].endswith('/Belka Avatar Cam.exe') or r['relativePath'].endswith('/Contents/MacOS/Electron'))
        if a.target == 'win32-x64':require(main['format'].get('machine') == '0x8664', 'MAIN_PE_ARCHITECTURE_MISMATCH')
        else:require(('0x100000c' if a.target.endswith('arm64') else '0x1000007') in main['format'].get('cpuTypes', []), 'MAIN_MACHO_ARCHITECTURE_MISMATCH')
        result['mainArchitectureHeader'] = main['format']
        require(snapshot(candidate) == before and sha_file(candidate) == expected['sha256'], 'CANDIDATE_CHANGED_DURING_READ')
        require(not scanner.known_hits, 'KNOWN_WITHHELD_HISTORY_LOCATOR_PRESENT')
        result['technicalGateStatus'] = 'PASS_ACTUAL_CONTAINER_SOURCE_IDENTITY_AND_KNOWN_LOCATOR_GATES'
        opaque = any(r['format'].get('opaqueSemanticInterpretation') == 'UNDETERMINED' for r in outer)
        exit_code = 3 if opaque or any(r['reviewRequired'] for r in scanner.findings) else 0
        result['verifierStatus'] = 'EVIDENCE_COMPLETE_WITH_REVIEW_ITEMS' if exit_code == 3 else 'EVIDENCE_COMPLETE_NO_PATTERN_REVIEW_ITEMS'
    except Exception as error:
        result['technicalGateStatus'] = 'FAILED_OR_INCOMPLETE'
        result['verifierStatus'] = 'DETERMINISTIC_GATE_FAILED'
        result['failure'] = {'type': type(error).__name__, 'code': str(error) if isinstance(error, GateError) else 'DETAIL_WITHHELD_TO_AVOID_PATH_OR_VALUE_DISCLOSURE'}
        result['failure']['sanitizedStack'] = [{'file': Path(frame.filename).name, 'function': frame.name, 'line': frame.lineno} for frame in traceback.extract_tb(error.__traceback__)]
        exit_code = 2
    if scanner:
        result['knownWithheldLocator'] = {'count': len(scanner.known_hits), 'findings': scanner.known_hits, 'rawNeedleEmitted': False, 'scope': 'ASCII/UTF16LE/UTF16BE exact configured needle; not all possible private information'}
        result['sensitivePatternEvidence'] = {'rules': list(RULES), 'findings': scanner.findings, 'count': len(scanner.findings), 'reviewRequired': sum(r['reviewRequired'] for r in scanner.findings), 'tiers': dict(collections.Counter(r['tier'] for r in scanner.findings)), 'scannedBytesByRangeBase': dict(scanner.scanned_bytes), 'rawValuesOrImagesEmitted': False, 'policy': 'Pattern/category labels are conservative review items, not a broad upstream whitelist or a privacy clearance.'}
    result['limitations'] = ['External supervisor still has no safe access channel to the complete candidate byte streams; local execution cannot remove INDEPENDENT_BYTES_ACCESS_BLOCKED.', 'Opaque PE/Mach-O/WASM/model/PDF/image bytes are hashed and scanned, not completely decoded for all possible secrets or personal images.', 'No legal opinion, no target OS installation/upgrade, signing, Gatekeeper, Webex, camera, microphone, runtime/model inference or product acceptance.', 'Source maps are bound to embedded Git source or explicitly supplied dependency file bytes/version; no remote npm archive download or full upstream rebuild.', 'Logical expanded/nested ranges do not establish a direct physical mapping through ZIP/gzip/JSON escaping.']
    result['exitCode'] = exit_code;result['finishedUtc'] = dt.datetime.now(dt.timezone.utc).isoformat();result['seconds'] = round(time.monotonic() - timer, 3)
    result = redact_output(result, scanner.needles if scanner else ())
    serialized = json.dumps(result, ensure_ascii=False, indent=2) + '\n'
    if scanner and any(re.search(re.escape(n.decode('ascii')), serialized, re.I) for n in scanner.needles):
        print(json.dumps({'exitCode': 2, 'failure': 'FINAL_OUTPUT_REDACTION_GATE_FAILED'}));return 2
    try:
        output.parent.mkdir(parents=True, exist_ok=True)
        output.open('x', encoding='utf-8').write(serialized)
        written_sha = sha_file(output)
    except OSError:
        print(json.dumps({'exitCode': 2, 'failure': 'REPORT_WRITE_REFUSED'}));return 2
    print(json.dumps({'report': label(output.name), 'reportSha256': written_sha, 'exitCode': exit_code, 'verifierStatus': result['verifierStatus'], 'technicalGateStatus': result['technicalGateStatus'], 'formalSupervisorBytesAccess': result['formalSupervisorBytesAccess']}))
    return exit_code


if __name__ == '__main__':
    sys.exit(main())
