"""Exercise the source handover using synthetic Git responses and local temporary ZIPs."""
from contextlib import redirect_stdout
from hashlib import sha256
from io import BytesIO, StringIO
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from zipfile import ZipFile

from tools.handover import source


COMMIT = "1234567890abcdef" * 2 + "12345678"
FIXTURES = {
    **{name: b"synthetic" for name in source.REQUIRED},
    "ابدأ هنا.txt": "مثال".encode(),
    ".gitignore": b"node_modules/",
    ".github/workflows/ci.yml": b"name: CI\n",
    ".github/workflows/pages.yml": b"name: Pages\n",
    ".env.example": b"EXPO_PUBLIC_AWTAD_API=\n",
    "server/.env.example": b"PORT=\n",
    "assets/icon.png": b"\0\xff\nicon\r\n",
    "packages/quran/data/metadata.json": b"{}",
    "docs/source-handoff.md": b"example",
    "src/core/seed.ts": b"export {}",
    "tools/check.sh": b"#!/bin/sh\n",
    "tests/example.test.ts": b"test\n",
    "LICENSE": b"example",
    "THIRD_PARTY_NOTICES.txt": b"example",
    "licenses/OFL.txt": b"example",
}


def synthetic_git(files, modes=None):
    tree = bytearray()
    blobs = {}
    for key, (name, data) in enumerate(files.items()):
        oid = f"{key:040x}".encode()
        mode = (modes or {}).get(name, "100755" if name.endswith(".sh") else "100644")
        kind = "commit" if mode == "160000" else "blob"
        tree.extend(f"{mode} {kind} ".encode() + oid + b"\t" + name.encode() + b"\0")
        blobs[oid] = oid + b" blob %d\n" % len(data) + data + b"\n"

    def git(*args, stdin=b""):
        if args == ("rev-parse", "--verify", "--end-of-options", "HEAD^{commit}"):
            return (COMMIT + "\n").encode()
        if args == ("ls-tree", "-rz", "--full-tree", COMMIT):
            return bytes(tree)
        if args == ("cat-file", "--batch"):
            return b"".join(blobs[oid] for oid in stdin.splitlines())
        raise AssertionError(f"Unexpected Git operation: {args}")

    return patch.object(source, "git", git)


class SnapshotTests(unittest.TestCase):
    def test_archive_layout_and_reproducibility(self):
        with synthetic_git(FIXTURES):
            first = source.build(*source.snapshot("HEAD"))
        with synthetic_git(dict(reversed(list(FIXTURES.items())))):
            second = source.build(*source.snapshot("HEAD"))
        self.assertEqual(first, second)
        expected = {**FIXTURES, "SOURCE.txt": f"Awtad Academy\nGit commit {COMMIT}\n".encode()}
        manifest = "".join(f"{sha256(body).hexdigest()}  {path}\n" for path, body in sorted(expected.items()))
        expected["SHA256SUMS.txt"] = manifest.encode()
        with ZipFile(BytesIO(first)) as archive:
            self.assertEqual(archive.namelist(), ["Awtad/" + name for name in sorted(expected)])
            for name, body in expected.items():
                self.assertEqual(archive.read("Awtad/" + name), body)
            self.assertEqual(archive.getinfo("Awtad/tools/check.sh").external_attr >> 16, 0o100755)
            self.assertEqual(archive.getinfo("Awtad/index.ts").external_attr >> 16, 0o100644)

    def test_excludes_private_and_generated_files_even_when_tracked(self):
        omitted = {
            ".work/release/secret", ".ui-climb/sample.png", ".git/config", "artifacts/app.apk",
            "android/build.gradle", "ios/Pods/generated", "dist/bundle.js", "server/node_modules/pkg.js",
            "tools/__pycache__/run.pyc", ".expo/settings.json", "src/.cache/session.txt",
            "server/.env", "server/.env.production", ".env.example.bak", "server/.env.local",
            "server/school.sqlite3-wal", "server/backup.DB-shm", "server/backup.sqlite.bak",
            "server/private/rows.json", "tools/credentials.json", "assets/google-services.json",
            "server/service-account-123.json", "server/client_secret_A.json", "server/private.pem",
            "server/signing.p12", "tools/app.jks", "server/Keys/id_rsa", "tools/production.key",
            "src/GoogleService-Info.plist", "tools/academy.xlsx", "server/.npmrc", "server/keys.json",
            "server/signing.key.txt", "server/.secrets/stored.json", "tools/credentials.yaml",
            ".github/secrets.json", ".github/token.txt", ".github/workflows/.env",
        }
        with synthetic_git({**FIXTURES, **dict.fromkeys(omitted, b"exclude")}):
            _, files = source.snapshot("HEAD")
        self.assertEqual(set(files), set(FIXTURES))
        self.assertIn(".github/workflows/ci.yml", files)

    def test_rejects_unexpected_and_ambiguous_paths(self):
        for name in ("unreviewed.ts", "src/../run.ts", "src\\x", "src/extra:stream", "/abs",
                     "src/file. ", "src/con.txt", "tests/line\nbreak", "APP.tsx", "src/Core/Seed.ts",
                     "src/Core", "src/core/Seed.ts/unexpected"):
            with self.subTest(name=name), synthetic_git({**FIXTURES, name: b"bad"}):
                with self.assertRaises(ValueError):
                    source.snapshot("HEAD")

    def test_requires_both_locks(self):
        for missing in ("package-lock.json", "server/package-lock.json"):
            with self.subTest(missing=missing), synthetic_git({k: v for k, v in FIXTURES.items() if k != missing}):
                with self.assertRaisesRegex(ValueError, missing):
                    source.snapshot("HEAD")

    def test_rejects_symlinks_and_submodules(self):
        for mode in ("120000", "160000"):
            with self.subTest(mode=mode), synthetic_git(FIXTURES, {"index.ts": mode}):
                with self.assertRaisesRegex(ValueError, "symlink or submodule"):
                    source.snapshot("HEAD")

    def test_rejects_private_content_and_missing_assets(self):
        for data in (b"SQLite format 3\0", b"-----BEGIN PRIVATE KEY-----\n" + b"x" * 64,
                     b"-----BEGIN RSA PRIVATE KEY-----\\n" + b"y" * 64,
                     b"version https://git-lfs.github.com/spec/v1\n"):
            with self.subTest(data=data), synthetic_git({**FIXTURES, "assets/renamed.png": data}):
                with self.assertRaisesRegex(ValueError, "renamed.png"):
                    source.snapshot("HEAD")


class DeliveryTests(unittest.TestCase):
    def setUp(self):
        work = source.ROOT / ".work/v2/source-handoff"
        work.mkdir(parents=True, exist_ok=True)
        folder = TemporaryDirectory(dir=work)
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.enterContext(patch.object(source, "ROOT", self.root))
        self.enterContext(synthetic_git(FIXTURES))

    def cli(self, *args):
        with patch.object(sys, "argv", ["source.py", *map(str, args)]), redirect_stdout(StringIO()) as log:
            source.main()
        return log.getvalue()

    def test_cli_creates_and_verifies_both_files(self):
        log = self.cli()
        default = self.root / "artifacts/handover" / COMMIT[:12] / "Awtad-source.zip"
        checksum = sha256(default.read_bytes()).hexdigest()
        self.assertIn(checksum, log)
        self.assertIn(COMMIT, log)
        self.assertEqual(default.with_suffix(".zip.sha256").read_bytes(),
                         f"{checksum}  Awtad-source.zip\n".encode())
        self.assertEqual(self.cli("--verify", default), log)
        self.assertEqual(self.cli(), log)
        self.cli("--output", "other.zip")
        self.assertEqual((self.root / "other.zip").read_bytes(), default.read_bytes())

    def test_verification_does_not_create_or_repair_anything(self):
        with self.assertRaises(FileNotFoundError):
            self.cli("--verify", "absent.zip")
        self.assertFalse((self.root / "absent.zip").exists())
        for i, suffix in enumerate((".zip", ".zip.sha256")):
            target = self.root / f"copy{i}.zip"
            self.cli("--output", target)
            changed = target.with_suffix(suffix)
            changed.write_bytes(b"changed")
            for action in ("--output", "--verify"):
                with self.assertRaisesRegex(ValueError, "differs"):
                    self.cli(action, target)
                self.assertEqual(changed.read_bytes(), b"changed")

    def test_restricts_output_paths(self):
        for output in ("../outside.zip", ".git/copy.zip", "other.txt", "app.zip:stream.zip"):
            with self.subTest(output=output), self.assertRaises((ValueError, OSError)):
                self.cli("--output", output)
        self.assertEqual(list(self.root.iterdir()), [])


if __name__ == "__main__":
    unittest.main()
