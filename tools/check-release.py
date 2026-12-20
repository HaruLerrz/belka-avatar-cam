"""Read-only release/catalog audit. --self-test writes only its own tiny Temp fixtures."""
from __future__ import annotations
import argparse
import hashlib
import io
import json
import os
from pathlib import Path
import re
import stat
import struct
import tempfile
import zipfile

MAGIC = b"BELKA-SETUP-v1\0\0"
FOOTER = struct.Struct("<16sQQQQ32s32s")
BUILD_MEMBER = "Belka Avatar Cam-win32-x64/resources/app/dist/build-info.json"
TARGETS = {"win32-x64", "darwin-arm64", "darwin-x64"}
RETAINED = re.compile(r"^retained-(?:main|foreground|scene-flow|layer-prompts)(?:-|$)", re.I)
SAFE_FILE = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,239}\Z")
SHA = re.compile(r"[0-9a-f]{64}\Z")
BUILD = re.compile(r"[0-9a-f]{12}\Z")


def digest(file: Path) -> str:
    value = hashlib.sha256()
    with file.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            value.update(block)
    return value.hexdigest()


def plain(path: Path) -> os.stat_result:
    """lstat every ancestor, including dangling links; never follow a reparse path."""
    path = Path(os.path.abspath(path))
    result = path.lstat()
    for item in (path, *path.parents):
        info = result if item == path else item.lstat()
        if stat.S_ISLNK(info.st_mode) or getattr(info, "st_file_attributes", 0) & 0x400:
            raise ValueError("Linked/reparse path is not inspected")
    return result


def regular(path: Path) -> os.stat_result:
    info = plain(path)
    if not stat.S_ISREG(info.st_mode):
        raise ValueError("Expected a regular file")
    return info


def read_json(path: Path, limit: int = 1024 * 1024) -> dict:
    if regular(path).st_size > limit:
        raise ValueError("JSON exceeds its byte bound")
    result = json.loads(path.read_bytes().decode("utf-8-sig"))
    if not isinstance(result, dict):
        raise ValueError("Expected a JSON object")
    return result


def package_binary(name: str) -> bool:
    value = name.casefold()
    if value.endswith(".zip.partial"):
        value = value[:-len(".partial")]
    belka = value.startswith(("belka-avatar-cam-", "belka avatar cam"))
    return belka and ((value.endswith(".exe") and "setup" in value) or
                      (value.endswith(".zip") and any(marker in value for marker in ("bootstrap", "-macos-", "-darwin-"))))


class PayloadView(io.RawIOBase):
    def __init__(self, path: Path, start: int, size: int):
        self.file, self.start, self.size, self.position = path.open("rb"), start, size, 0

    def readable(self):
        return True

    def seekable(self):
        return True

    def tell(self):
        return self.position

    def seek(self, value, whence=0):
        value = value if whence == 0 else self.position + value if whence == 1 else self.size + value
        if not 0 <= value <= self.size:
            raise OSError("Seek outside the fixed embedded ZIP")
        self.position = value
        return value

    def read(self, count=-1):
        count = self.size - self.position if count < 0 else min(count, self.size - self.position)
        self.file.seek(self.start + self.position)
        result = self.file.read(count)
        self.position += len(result)
        return result

    def close(self):
        self.file.close()
        super().close()


def windows_build(path: Path) -> str:
    """Read actual app identity inside the SFX; never extract or execute it."""
    size = regular(path).st_size
    if size < FOOTER.size:
        raise ValueError("Not a complete Belka Setup")
    with path.open("rb") as stream:
        stream.seek(-FOOTER.size, 2)
        magic, start, length, manifest_at, manifest_size, payload_sha, manifest_sha = FOOTER.unpack(stream.read(FOOTER.size))
        if magic != MAGIC or start + length != manifest_at or manifest_at + manifest_size + FOOTER.size != size or not 0 < manifest_size <= 1024 * 1024:
            raise ValueError("Invalid Setup footer or payload bounds")
        stream.seek(manifest_at)
        encoded = stream.read(manifest_size)
        if hashlib.sha256(encoded).digest() != manifest_sha:
            raise ValueError("Setup manifest hash differs")
        manifest = json.loads(encoded.decode("utf-8"))
        if not isinstance(manifest, dict):
            raise ValueError("Setup manifest must be an object")
        if manifest.get("payloadSha256") != payload_sha.hex():
            raise ValueError("Setup payload binding differs")
    with PayloadView(path, start, length) as view, zipfile.ZipFile(view) as archive:
        members = [entry for entry in archive.infolist() if entry.filename == BUILD_MEMBER]
        if len(members) != 1 or not 0 < members[0].file_size <= 65536:
            raise ValueError("Missing or oversized embedded app identity")
        with archive.open(members[0]) as stream:
            encoded = stream.read(65537)
        if len(encoded) > 65536:
            raise ValueError("Embedded app identity exceeds bound")
        value = json.loads(encoded.decode("utf-8"))
    if not isinstance(value, dict):
        raise ValueError("Embedded app identity must be an object")
    result = value.get("buildHash")
    if not isinstance(result, str) or not BUILD.fullmatch(result):
        raise ValueError("Invalid embedded app build hash")
    return result


def check_release(root: Path) -> dict:
    root = Path(os.path.abspath(root))
    issues, checked, checked_bytes, release_bytes, stale_bytes = [], 0, 0, 0, 0

    def issue(code, path, message):
        try:
            label = str(path.relative_to(root))
        except ValueError:
            label = str(path)
        issues.append({"code": code, "path": label, "message": message})

    release, cache = root / "release", root / ".cache"
    try:
        if not stat.S_ISDIR(plain(root).st_mode) or not stat.S_ISDIR(plain(release).st_mode):
            raise ValueError("Project/release must be ordinary directories")
        catalog = read_json(release / "delivery.json")
        dist = read_json(root / "dist/build-info.json", 65536)
    except (OSError, ValueError, json.JSONDecodeError) as error:
        issue("INPUT_UNREADABLE", release / "delivery.json", str(error))
        return {"status": "FAIL", "issues": issues, "checkedArtifacts": 0, "readOnly": True}
    current = dist.get("buildHash")
    if not isinstance(current, str) or not BUILD.fullmatch(current):
        issue("INVALID_DIST_BUILD", root / "dist/build-info.json", "Missing valid app buildHash")
    rows = catalog.get("files")
    if catalog.get("schemaVersion") != 1 or not isinstance(rows, list) or not 1 <= len(rows) <= 100:
        issue("INVALID_CATALOG", release / "delivery.json", "Expected schemaVersion1 and a bounded files list")
        rows = []
    names, platforms, lights = set(), {}, 0
    for row in rows:
        if not isinstance(row, dict):
            issue("INVALID_ENTRY", release / "delivery.json", "Artifact entry must be an object")
            continue
        name = row.get("file")
        if not isinstance(name, str) or not SAFE_FILE.fullmatch(name) or name.endswith("."):
            issue("UNSAFE_ENTRY", release / "delivery.json", "Artifact file must be a plain relative basename")
            continue
        file = release / name
        if name.casefold() in names:
            issue("DUPLICATE_ENTRY", file, "Duplicate/case-alias artifact entry")
            continue
        names.add(name.casefold())
        light = row.get("kind") == "optional-light-components"
        if light:
            lights += 1
            if row.get("target") != "win32-x64" or not name.startswith("Belka-Light-") or not name.endswith(".zip"):
                issue("INVALID_LIGHT", file, "Light must be the Windows component archive")
        elif row.get("kind") in ("desktop-setup", "desktop-candidate"):
            target = row.get("target")
            if not isinstance(target, str) or target not in TARGETS:
                issue("UNKNOWN_PLATFORM", file, "Unknown desktop target")
            else:
                platforms[target] = platforms.get(target, 0) + 1
        else:
            issue("INVALID_KIND", file, "Expected a desktop or Light artifact")
        if type(row.get("bytes")) is not int or row["bytes"] <= 0 or not isinstance(row.get("sha256"), str) or not SHA.fullmatch(row["sha256"]):
            issue("INVALID_ENTRY", file, "Artifact requires exact positive bytes and lowercase SHA256")
            continue
        if not light and row.get("target") == "win32-x64":
            app_build = row.get("appBuild", catalog.get("build"))
            declared = app_build if isinstance(app_build, str) else app_build.get("buildHash") if isinstance(app_build, dict) else None
            if declared != current:
                issue("WINDOWS_BUILD_MISMATCH", release / "delivery.json", "Catalog Windows per-file appBuild differs from dist/build-info.json")
        try:
            before = regular(file)
            if before.st_size != row["bytes"]:
                issue("SIZE_MISMATCH", file, "Actual size differs from delivery.json")
                continue
            actual = digest(file)
            after = regular(file)
            if (before.st_size, before.st_mtime_ns) != (after.st_size, after.st_mtime_ns):
                issue("ARTIFACT_CHANGED", file, "Artifact changed during verification")
                continue
            if actual != row["sha256"]:
                issue("HASH_MISMATCH", file, "Actual SHA256 differs from delivery.json")
                continue
            checked += 1
            checked_bytes += before.st_size
            if not light and row.get("target") == "win32-x64":
                # Installer UI/source can change without rebuilding the app payload.
                # Prefer per-file appBuild and never compare repository HEAD/global FP.
                if not isinstance(current, str) or current not in name:
                    issue("WINDOWS_FILENAME_BUILD", file, "Windows filename does not identify the current app build")
                if windows_build(file) != current:
                    issue("EMBEDDED_WINDOWS_BUILD_MISMATCH", file, "Actual Setup app identity differs from dist")
            # macOS candidates intentionally keep their own version; never compare them to Windows dist.
        except FileNotFoundError:
            issue("MISSING_ARTIFACT", file, "Listed artifact is missing")
        except (OSError, ValueError, zipfile.BadZipFile, json.JSONDecodeError) as error:
            issue("UNREADABLE_ARTIFACT", file, str(error))
    for target in sorted(TARGETS):
        if platforms.get(target) != 1:
            issue("PLATFORM_COUNT", release / "delivery.json", "Expected exactly one desktop artifact for " + target)
    if lights != 1:
        issue("LIGHT_REQUIRED", release / "delivery.json", "Exactly one required Light distribution archive must remain")
    try:
        for file in release.iterdir():
            info = plain(file)
            if stat.S_ISDIR(info.st_mode):
                issue("NONFLAT_RELEASE", file, "Release must remain flat; subdirectories are not traversed")
                continue
            if not stat.S_ISREG(info.st_mode):
                issue("UNSAFE_RELEASE_ENTRY", file, "Special release entry is not inspected")
                continue
            release_bytes += info.st_size
            if package_binary(file.name) and file.name.casefold() not in names:
                stale_bytes += info.st_size
                issue("STALE_RELEASE_PACKAGE", file, "Unlisted Setup/bootstrap package; review catalog or superseded artifact")
        if release_bytes > 1_200_000_000:
            issue("RELEASE_BUDGET", release, "Release exceeds1,200,000,000 bytes")
    except (OSError, ValueError) as error:
        issue("UNSAFE_RELEASE_ENTRY", release, str(error))
    try:
        plain(cache)
        for folder in cache.iterdir():
            if not RETAINED.match(folder.name):
                continue
            if not stat.S_ISDIR(plain(folder).st_mode):
                issue("UNSAFE_RETAINED_ROOT", folder, "Expected a plain retained-package directory")
                continue
            for file in folder.iterdir():
                info = plain(file)
                if stat.S_ISDIR(info.st_mode):
                    issue("NONFLAT_RETAINED", file, "Retained subdirectory requires review; never traversed")
                elif stat.S_ISREG(info.st_mode) and package_binary(file.name):
                    stale_bytes += info.st_size
                    issue("RETAINED_PACKAGE", file, "Duplicate package remains in a retained cache; final count must be zero")
    except FileNotFoundError:
        pass
    except (OSError, ValueError) as error:
        issue("UNSAFE_RETAINED_ROOT", cache, str(error))
    return {"status": "PASS" if not issues else "FAIL", "issues": issues, "checkedArtifacts": checked,
            "checkedArtifactBytes": checked_bytes, "releaseBytes": release_bytes, "stalePackageBytes": stale_bytes,
            "readOnly": True, "scanScope": "release flat entries and only .cache/retained-{main,foreground,scene-flow,layer-prompts}* flat entries; no runtime/model/userdata scan"}


def self_test() -> dict:
    owned = Path(tempfile.mkdtemp(prefix="BelkaCheckRelease-"))
    cases = []
    current, old = "e116df381a2b", "64237c9daa5a"

    def fixture(name):
        root = owned / name
        (root / "release").mkdir(parents=True)
        (root / "dist").mkdir()
        (root / ".cache").mkdir()
        identity = {"schemaVersion": 1, "buildHash": current}
        (root / "dist/build-info.json").write_text(json.dumps(identity), encoding="utf-8")
        z = io.BytesIO()
        with zipfile.ZipFile(z, "w", compression=zipfile.ZIP_DEFLATED) as archive:
            archive.writestr(BUILD_MEMBER, json.dumps(identity))
        payload, stub = z.getvalue(), b"MZ tiny inert fixture\n"
        manifest = json.dumps({"payloadSha256": hashlib.sha256(payload).hexdigest()}).encode()
        setup = stub + payload + manifest + FOOTER.pack(MAGIC, len(stub), len(payload), len(stub) + len(payload), len(manifest), hashlib.sha256(payload).digest(), hashlib.sha256(manifest).digest())
        specs = [(f"Belka-Avatar-Cam-{current}-win32-x64-Setup.exe", setup, "win32-x64", "desktop-setup"),
                 (f"belka-avatar-cam-{old}-macOS-Apple-arm64-candidate.zip", b"tiny old Apple candidate", "darwin-arm64", "desktop-candidate"),
                 (f"belka-avatar-cam-{old}-macOS-Intel-x64-candidate.zip", b"tiny old Intel candidate", "darwin-x64", "desktop-candidate"),
                 ("Belka-Light-fixture.zip", b"tiny required Light", "win32-x64", "optional-light-components")]
        rows = []
        for filename, data, target, kind in specs:
            (root / "release" / filename).write_bytes(data)
            rows.append({"file": filename, "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest(), "target": target, "kind": kind})
        catalog = {"schemaVersion": 1, "build": identity, "files": rows}
        save = lambda: (root / "release/delivery.json").write_text(json.dumps(catalog), encoding="utf-8")
        save()
        return root, catalog, save

    def run(name, change=None, expected=None):
        root, catalog, save = fixture(name)
        if change:
            change(root, catalog)
            save()
        report = check_release(root)
        codes = [r["code"] for r in report["issues"]]
        ok = report["status"] == "PASS" if expected is None else codes.count(expected[0]) == expected[1] if isinstance(expected, tuple) else expected in codes
        cases.append({"name": name, "passed": ok, "issues": [r["code"] for r in report["issues"]]})

    try:
        run("valid-mixed-platform")
        run("stale-catalog", lambda r, c: c.update(build={"buildHash": old}), "WINDOWS_BUILD_MISMATCH")
        def installer_only(_, catalog):
            catalog["build"] = {"buildHash": "a" * 12, "sourceRevision": "b" * 40}
            catalog["files"][0]["appBuild"] = {"buildHash": current}
        run("installer-global-revision-independent-of-app", installer_only)
        run("dangling-file", lambda r, c: (r / "release" / c["files"][1]["file"]).unlink(), "MISSING_ARTIFACT")
        def hidden(r, _):
            for part in ("main", "foreground", "scene-flow", "layer-prompts"):
                folder = r / ".cache" / ("retained-" + part + "-fixture")
                folder.mkdir()
                (folder / "Belka-Avatar-Cam-old-Setup.exe").write_bytes(b"tiny stale")
        run("hidden-retained-families", hidden, ("RETAINED_PACKAGE", 4))
        def intermediates(r, _):
            for suffix in (".zip", ".zip.partial"):
                (r / ("release/belka-avatar-cam-old-bootstrap-win32-x64" + suffix)).write_bytes(b"tiny stale")
        run("unlisted-bootstrap", intermediates, ("STALE_RELEASE_PACKAGE", 2))
        def old_mac(r, _):
            (r / "release/belka-avatar-cam-old-macOS-Apple-arm64-candidate.zip").write_bytes(b"tiny old Mac app")
            (r / "release/Belka-Light-unlisted-fixture.zip").write_bytes(b"not an app package")
            (r / "release/belka-avatar-backup-student.zip").write_bytes(b"not an app package")
        run("unlisted-old-mac-not-light-or-avatar-backup", old_mac, ("STALE_RELEASE_PACKAGE", 1))
        run("changed-sha", lambda r, c: c["files"][1].update(sha256="0" * 64), "HASH_MISMATCH")
        run("unsafe-relative-name", lambda r, c: c["files"][1].update(file="../models/not-read.zip"), "UNSAFE_ENTRY")
        run("light-must-remain", lambda r, c: c.update(files=c["files"][:3]), "LIGHT_REQUIRED")
    finally:
        # Only our own small, ordinary Temp tree; never delete check_release targets.
        assert owned.parent.resolve() == Path(tempfile.gettempdir()).resolve() and re.fullmatch(r"BelkaCheckRelease-[A-Za-z0-9_-]+", owned.name)
        pending, dirs, files, total = [owned], [], [], 0
        while pending:
            folder = pending.pop()
            assert stat.S_ISDIR(plain(folder).st_mode)
            dirs.append(folder)
            for file in folder.iterdir():
                info = plain(file)
                assert file.is_relative_to(owned)
                if stat.S_ISDIR(info.st_mode):
                    pending.append(file)
                else:
                    assert stat.S_ISREG(info.st_mode)
                    files.append(file)
                    total += info.st_size
                    assert len(files) <= 200 and total <= 1024 * 1024
        for file in files:
            file.unlink()
        for folder in sorted(dirs, key=lambda p: len(p.parts), reverse=True):
            folder.rmdir()
    return {"status": "PASS" if all(c["passed"] for c in cases) else "FAIL", "tests": len(cases), "cases": cases, "ownedTinyTempRemoved": True}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parent.parent)
    parser.add_argument("--json", action="store_true", help="machine-readable report")
    parser.add_argument("--self-test", action="store_true", help="only tiny owned Temp fixtures; no real release scan")
    args = parser.parse_args()
    report = self_test() if args.self_test else check_release(args.root)
    if args.json or args.self_test:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print("Release check: " + report["status"])
        for row in report["issues"]:
            print(row["code"] + " " + row["path"] + ": " + row["message"])
        print("Read-only; no package, runtime, model or user data was changed.")
    return 0 if report["status"] == "PASS" else 1


if __name__ == "__main__":
    raise SystemExit(main())
