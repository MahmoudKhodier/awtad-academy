"""Exercise Android provenance with synthetic files and no Android SDK or device."""
from contextlib import redirect_stderr
import hashlib
from io import BytesIO, StringIO
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from zipfile import ZipFile

from tools.android import build, provenance as proof


class AndroidProvenanceTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(TemporaryDirectory()))
        self.apk = self.root / proof.DEMO
        self.record = proof.sidecar(self.apk)
        self.inputs = ("App.tsx", "index.ts", "app.json", "app.config.js", "metro.config.js",
                       "package.json", "package-lock.json", "tsconfig.json", "src/core/client.ts",
                       "src/view.native.tsx", "assets/icon.png", "packages/quran/data/uthmani.json",
                       "tools/android/withExplicitDirection.cjs", "tools/android/AwtadInkPackage.kt",
                       *proof.BUILD_TOOLS)
        for name in self.inputs:
            path = self.root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(name.encode())
        self.enterContext(patch.object(build, "ROOT", self.root))
        self.enterContext(patch.object(build, "WORK", self.root / ".work"))
        self.enterContext(patch.object(build, "ENV", {}))
        self.enterContext(patch.object(build, "note"))

    def package(self, *, connected=False, payload=b"test", marker=True):
        stream = BytesIO()
        with ZipFile(stream, "w") as archive:
            archive.writestr("assets/index.android.bundle", payload)
            if marker:
                archive.writestr(proof.MARKER, proof.encode(proof.marker(self.root, connected=connected)))
        return stream.getvalue()

    def test_cli_reserves_demo_name_before_touching_sdk(self):
        args = ["build.py", "--api-origin", "https://school.invalid", "--output", "examples/AWTAD-DEMO.APK"]
        with patch.object(sys, "argv", args), patch.object(build, "setup") as setup, redirect_stderr(StringIO()) as err:
            with self.assertRaises(SystemExit):
                build.main()
        setup.assert_not_called()
        self.assertIn("reserved for a disconnected build", err.getvalue())

    def test_stage_binds_mode_and_copied_sources_before_prebuild(self):
        def simulate(label, command, project):
            if "prebuild" in command:
                (project / "package.json").write_bytes(b"modified by prebuild")

        with patch.object(build, "run", side_effect=simulate), patch.object(build, "executable", return_value="test"):
            for connected in (False, True):
                if connected:
                    build.ENV["EXPO_PUBLIC_AWTAD_API"] = "https://school.invalid"
                android = build.stage(offline=True)
                data = (android / "app/src/main" / proof.MARKER).read_bytes()
                self.assertEqual(json.loads(data), proof.marker(self.root, connected=connected))
                self.assertNotIn(b"school.invalid", data)

    def test_local_build_and_recheck_use_the_record_without_repairing_it(self):
        apk = self.package()
        built = self.root / "signed-fixture.zip"
        built.write_bytes(apk)
        self.enterContext(patch.object(build, "ARTIFACT", self.apk))
        self.enterContext(patch.object(build, "LOG", self.root / "build.log"))
        self.enterContext(patch.object(build, "setup"))
        self.enterContext(patch.object(build, "stage"))
        self.enterContext(patch.object(build, "assemble", return_value=built))
        self.enterContext(patch.object(build, "verify", return_value={"sha256": hashlib.sha256(apk).hexdigest()}))
        build.ENV["EXPO_PUBLIC_AWTAD_API"] = "https://school.invalid"
        with patch.object(sys, "argv", ["build.py"]):
            build.main()
        self.assertNotIn("EXPO_PUBLIC_AWTAD_API", build.ENV)
        self.assertEqual(self.record.read_bytes(), proof.verified_record(self.root, apk, connected=False))
        with patch.object(sys, "argv", ["build.py", "--verify", str(self.apk)]):
            build.main()
            self.record.write_bytes(b"wrong")
            with self.assertRaisesRegex(ValueError, "Invalid"):
                build.main()
            self.assertEqual(self.record.read_bytes(), b"wrong")

    def test_all_app_inputs_are_bound_and_unrelated_work_is_ignored(self):
        apk = self.package()
        self.record.write_bytes(proof.verified_record(self.root, apk, connected=False))
        self.assertEqual(json.loads(self.record.read_bytes())["apkSha256"], hashlib.sha256(apk).hexdigest())
        for name in ("README.md", "src/core/client.test.ts", "src/core/client.web.ts", "src/office/README.md",
                     "docs/native-build.md", "tools/guide/build.mjs", "tools/android/test_provenance.py",
                     "server/index.ts", "packages/quran/tests/a.ts", "src/.env.local"):
            path = self.root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(b"unrelated")
        proof.verify_demo_apk(self.root, self.apk, apk)
        for name in self.inputs:
            with self.subTest(path=name):
                path = self.root / name
                path.write_bytes(b"edited")
                with self.assertRaisesRegex(ValueError, "stale"):
                    proof.verify_demo_apk(self.root, self.apk, apk)
                path.write_bytes(name.encode())
        (self.root / "src/new.ts").write_bytes(b"new")
        with self.assertRaisesRegex(ValueError, "stale"):
            proof.verify_demo_apk(self.root, self.apk, apk)

    def test_reject_connected_even_with_relabelled_sidecar_and_correct_hash(self):
        apk = self.package(connected=True)
        record = json.loads(proof.verified_record(self.root, apk, connected=True))
        self.assertEqual(record["mode"], "connected")
        self.record.write_bytes(proof.encode({**record, "mode": "demo"}))
        with self.assertRaisesRegex(ValueError, "wrong API mode"):
            proof.verify_demo_apk(self.root, self.apk, apk)

    def test_missing_marker_or_record_changed_apk_or_invalid_record(self):
        apk = self.package()
        with self.assertRaisesRegex(ValueError, "marker"):
            proof.verify_demo_apk(self.root, self.apk, self.package(marker=False))
        with self.assertRaisesRegex(ValueError, "Missing"):
            proof.verify_demo_apk(self.root, self.apk, apk)
        self.record.write_bytes(b"{}")
        with self.assertRaisesRegex(ValueError, "Invalid"):
            proof.verify_demo_apk(self.root, self.apk, apk)
        self.record.write_bytes(proof.verified_record(self.root, apk, connected=False))
        with self.assertRaisesRegex(ValueError, "Invalid"):
            proof.verify_demo_apk(self.root, self.apk, self.package(payload=b"other build"))


if __name__ == "__main__":
    unittest.main()
