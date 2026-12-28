"""End-to-end developer bundle tests using a synthetic Metro export, APK and guide."""
from contextlib import redirect_stdout
from io import BytesIO, StringIO
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from zipfile import ZipFile

from tools.android import provenance
from tools.handover import bundle, source
from tools.handover.test_source import COMMIT, FIXTURES


PROJECT = source.ROOT
FOLDER = Path("artifacts/handover") / COMMIT[:12]
ZIP = FOLDER / "Awtad-handover.zip"
EXAMPLE = (PROJECT / "tools/onboarding/example.json").read_bytes()


def fixture(root, *, connected=False, extra_js="", line_end=b"\n"):
    def write(name, data):
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)

    for name, data in FIXTURES.items():
        write(name, data)
    write("package.json", b"{}")
    write("src/core/local.web.ts", b"export {};\r\n")
    write("tools/onboarding/example.json", EXAMPLE)
    # Use the real packagers in an isolated checkout with fake images and fonts.
    for name in ("app.json", "tools/web/build.mjs", "tools/web/inputs.json", "tools/web/icons.mjs",
                 "tools/web/icons.generated.js", "tools/web/package.mjs", "tools/web/installed.mjs",
                 "tools/web/portable.mjs", "tools/guide/page.html", "tools/guide/style.css",
                 "tools/guide/arch.svg", "tools/guide/crops.mjs"):
        write(name, (PROJECT / name).read_bytes())
    generator = (PROJECT / "tools/guide/build.mjs").read_bytes()
    for key in ("accounts", "office", "teacher", "reading"):
        data = ("placeholder " + key).encode()
        write("tools/guide/images/" + key + ".webp", data)
        generator = re.sub(key.encode() + b": '[a-f0-9]{64}'",
                           key.encode() + b": '" + source.sha256(data).encode() + b"'", generator)
    write("tools/guide/build.mjs", generator)
    for path in ("tools/web/worker.js", "tools/web/push-worker.js", "src/updates/startup.js"):
        write(path, b"// synthetic" + line_end + b"// next line")
    for icon in ("icon-192.png", "icon-512.png"):
        write("assets/" + icon, icon.encode())
    write("assets/icon.png", b"icon")
    write("dist/assets/assets/icon." + "a" * 32 + ".png", b"icon")
    write(bundle.FONT + "ibm-plex-sans-arabic/LICENSE_FONT", b"test license")
    code = [r'const base="".trim().replace(/\/+$/, ""); // google/challenge google/verify',
            '"/assets/assets/icon.' + 'a' * 32 + '.png";']
    if connected:
        code[0] = code[0].replace('""', '"https://school.invalid"')
    for face, folder in bundle.FACES.items():
        write(f"{bundle.FONT}{folder}/{face}.ttf", face.encode())
        name = f"assets/{bundle.FONT}{folder}/{face}." + "a" * 32 + ".ttf"
        write("dist/" + name, face.encode())
        code.append('"/' + name + '";')
    entry = "_expo/static/js/web/index-" + "a" * 32 + ".js"
    write("dist/" + entry, ("\n".join(code) + extra_js).encode())
    write("dist/favicon.ico", b"favicon")
    write("dist/metadata.json", b'{"version":0,"bundler":"metro","fileMetadata":{}}')
    html = ('<html><head><title>أكاديمية أوتاد</title></head><body><div id="root"></div>'
            '<script src="/' + entry + '"></script></body></html>')
    write("dist/index.html", html.encode())
    for name in (*provenance.BUILD_TOOLS, "tools/android/withExplicitDirection.cjs", "tools/android/AwtadInkPackage.kt"):
        write(name, b"test")
    marker = provenance.encode(provenance.marker(root, connected=False))
    apk = bundle.archive({"AndroidManifest.xml": b"test", "classes.dex": b"test",
                          "assets/index.android.bundle": b"test", provenance.MARKER: marker})
    write("artifacts/Awtad-demo.apk.provenance.json", provenance.verified_record(root, apk, connected=False))
    write("artifacts/Awtad-demo.apk", apk)
    write("artifacts/Awtad-demo.apk.sha256", (source.sha256(apk) + "  Awtad-demo.apk\n").encode())
    package = """
        import { writeFileSync } from 'node:fs';
        import { webInputs, webRecord } from './tools/web/build.mjs';
        import { packageWeb } from './tools/web/package.mjs';
        const record = webRecord('dist', packageWeb(), process.argv[1], webInputs());
        writeFileSync('artifacts/Awtad-web.provenance.json', record);
    """
    for args in (["--input-type=module", "-e", package, "connected" if connected else "demo"],
                 ["tools/guide/build.mjs", "--desktop", "--app", "../demo/index.html"]):
        run = subprocess.run(["node", *args], cwd=root, capture_output=True, creationflags=source.NO_WINDOW)
        if run.returncode:
            raise AssertionError(run.stderr.decode("utf8", "replace"))
        if connected:
            return
    snapshot = {p.relative_to(root).as_posix(): (0o100644, p.read_bytes())
                for p in root.rglob("*") if p.is_file() and source.included(p.relative_to(root).as_posix())}
    snapshot["src/core/local.web.ts"] = (0o100644, b"export {};\n")
    write_source(root, snapshot)
    return snapshot


def write_source(root, snapshot):
    (root / FOLDER).mkdir(parents=True, exist_ok=True)
    data = source.build(COMMIT, snapshot)
    (root / FOLDER / bundle.SOURCE).write_bytes(data)
    (root / FOLDER / (bundle.SOURCE + ".sha256")).write_bytes((source.sha256(data) + "  Awtad-source.zip\n").encode())


class BundleTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        work = PROJECT / ".work/v2"
        work.mkdir(parents=True, exist_ok=True)
        cls.base = Path(cls.enterClassContext(TemporaryDirectory(dir=work)))
        cls.snapshot = fixture(cls.base / "fixture")

    def setUp(self):
        self.root = Path(self.enterContext(TemporaryDirectory(dir=self.base)))
        shutil.copytree(self.base / "fixture", self.root, dirs_exist_ok=True)
        self.enterContext(patch.object(source, "ROOT", self.root))
        self.status = self.enterContext(patch.object(source, "git", return_value=b""))
        self.head = self.enterContext(patch.object(source, "snapshot", return_value=(COMMIT, self.snapshot)))

    def cli(self, *args):
        with redirect_stdout(StringIO()) as log, patch.object(sys, "argv", ["bundle.py", *args]):
            bundle.main()
        return log.getvalue()

    def test_windows_checkout_and_source_zip_publish_the_same_release(self):
        release, files = bundle.web(self.snapshot)
        source_inputs = bundle.web_inputs(self.snapshot)
        checkout = Path(self.enterContext(TemporaryDirectory(dir=self.base)))
        fixture(checkout, line_end=b"\r\n")
        with patch.object(source, "ROOT", checkout):
            self.assertNotEqual(bundle.web_inputs(self.snapshot), source_inputs)
            checkout_release, checkout_files = bundle.web(self.snapshot)
        self.assertEqual(release, checkout_release)
        self.assertEqual(files, checkout_files)

    def test_reproducible_release_and_manifest(self):
        (self.root / FOLDER / "Awtad-blank.xlsx").write_bytes(b"private")
        first = self.cli()
        self.head.assert_called_with("HEAD")
        data = (self.root / ZIP).read_bytes()
        self.assertIn(source.sha256(data), first)
        self.assertEqual(self.cli("--verify"), first)
        with ZipFile(BytesIO(data)) as package:
            items = {name.removeprefix("Awtad-handover/"): package.read(name) for name in package.namelist()}
            self.assertEqual(len(items), len(package.namelist()))
        expected = {bundle.SOURCE, bundle.SOURCE + ".sha256", "ابدأ هنا.txt", "SHA256SUMS.txt",
                    "onboarding/Awtad-blank.xlsx", "onboarding/Awtad-example.xlsx"}
        expected.update("guide/" + n for n in bundle.GUIDE)
        expected.update("dist/" + n for n in bundle.inventory("dist"))
        self.assertEqual(items.keys(), expected)
        self.assertIn(COMMIT, items["ابدأ هنا.txt"].decode())
        self.assertNotIn(b"private", items["onboarding/Awtad-blank.xlsx"])
        online = (self.root / "artifacts/guide/index.html").read_bytes()
        offline = items["guide/index.html"]
        self.assertIn(b"../demo/index.html#login", online)
        self.assertIn("دليل التجربة دون اتصال".encode(), offline)
        self.assertNotIn(b"../demo", offline)
        self.assertEqual(re.findall(rb'data:image/webp;base64,([^"]+)', online),
                         re.findall(rb'data:image/webp;base64,([^"]+)', offline))
        for name in bundle.GUIDE - {"index.html"}:
            self.assertEqual(items["guide/" + name], (self.root / "artifacts/guide" / name).read_bytes())
        with ZipFile(BytesIO(items["guide/Awtad-PC.zip"])) as demo:
            self.assertEqual(demo.namelist(), ["Awtad-demo.html"])
            self.assertIn(b"data:text/javascript", demo.read("Awtad-demo.html"))
        manifest = items.pop("SHA256SUMS.txt")
        self.assertEqual(manifest, "".join(f"{source.sha256(v)}  {k}\n" for k, v in sorted(items.items())).encode())
        (self.root / ZIP).write_bytes(b"tampered")
        with self.assertRaisesRegex(ValueError, "differs"):
            self.cli("--verify")
        self.assertEqual((self.root / ZIP).read_bytes(), b"tampered")

    def test_reject_changed_or_extra_inputs(self):
        for name in (FOLDER / bundle.SOURCE, FOLDER / (bundle.SOURCE + ".sha256"),
                     "artifacts/Awtad-demo.apk", "artifacts/Awtad-demo.apk.sha256",
                     "artifacts/Awtad-demo.apk.provenance.json", "tools/android/AwtadInkPackage.kt",
                     "artifacts/guide/Awtad-PC.zip", "artifacts/guide/index.html", "artifacts/guide/.env",
                     "dist/awtad-sw.js", "dist/index.html", "dist/metadata.json",
                     "dist/assets/capture.png", "dist/secret.key"):
            with self.subTest(name=name):
                path = self.root / name
                original = path.read_bytes() if path.exists() else None
                path.write_bytes(b"tampered")
                with self.assertRaises(ValueError):
                    self.cli()
                if original is None:
                    path.unlink()
                else:
                    path.write_bytes(original)
                self.assertFalse((self.root / ZIP).exists())

    def test_reject_online_edit_even_when_offline_page_would_be_unchanged(self):
        page = self.root / "artifacts/guide/index.html"
        page.write_bytes(page.read_bytes().replace(b"../demo/index.html#login", b"../wrong/index.html#login", 1))
        with self.assertRaisesRegex(ValueError, "Guide differs"):
            self.cli()

    def test_reject_redirects_unsafe_names_and_dirty_checkout(self):
        for name in ("../outside", "a/b:c", "C:/temp", "guide\\image", "CON.txt"):
            with self.subTest(name=name), self.assertRaises(ValueError):
                bundle.archive({name: b"data"})
        (self.root / "alias").hardlink_to(self.root / "dist/index.html")
        with self.assertRaisesRegex(ValueError, "redirected"):
            self.cli()
        self.status.return_value = b" M App.tsx"
        with self.assertRaisesRegex(ValueError, "commit changes"):
            self.cli()

    def test_connected_dist_rejected_even_with_matching_pwa_checksums(self):
        other = self.root / "connected"
        fixture(other, connected=True)
        (self.root / "dist").rename(self.root / "offline")
        (other / "dist").rename(self.root / "dist")
        # Even a locally relabelled record cannot bypass the independent API check.
        record = (other / bundle.WEB_RECORD).read_bytes()
        (self.root / bundle.WEB_RECORD).write_bytes(record.replace(b'"connected"', b'"demo"'))
        with self.assertRaisesRegex(ValueError, "connected or unrecognized client"):
            self.cli()

    def test_stale_pwa_rejected_for_new_reviewed_source_on_build_and_verify(self):
        self.cli()
        for name in ("src/core/local.web.ts", "src/core/seed.ts", "packages/quran/data/metadata.json",
                     "tools/web/icons.generated.js", "metro.config.js", "package-lock.json", "tools/web/package.mjs"):
            with self.subTest(name=name):
                path = self.root / name
                original = path.read_bytes()
                path.write_bytes(original + b" ")
                snapshot = {**self.snapshot, name: (0o100644, path.read_bytes())}
                self.head.return_value = (COMMIT, snapshot)
                write_source(self.root, snapshot)
                for args in ([], ["--verify"]):
                    with self.assertRaisesRegex(ValueError, "Stale web provenance"):
                        self.cli(*args)
                path.write_bytes(original)

    def test_non_web_inputs_do_not_invalidate_web_record(self):
        snapshot = self.snapshot.copy()
        for name in ("README.md", "packages/quran/README.md", "src/core/seed.test.ts",
                     "src/core/local.native.ts", "tools/web/build.test.mjs"):
            (self.root / name).write_bytes(b"unrelated")
            snapshot[name] = (0o100644, b"unrelated")
        bundle.web(snapshot)

    def test_missing_or_wrong_mode_record_rejected(self):
        path = self.root / bundle.WEB_RECORD
        record = json.loads(path.read_bytes())
        path.unlink()
        with self.assertRaisesRegex(ValueError, "Missing web provenance"):
            self.cli()
        record["mode"] = "connected"
        path.write_bytes((json.dumps(record, indent=2) + "\n").encode())
        with self.assertRaisesRegex(ValueError, "wrong API mode"):
            self.cli()

    def test_metadata_is_bound_byte_for_byte_outside_worker_inventory(self):
        path = self.root / "dist/metadata.json"
        path.write_bytes(path.read_bytes() + b"\n")
        with self.assertRaisesRegex(ValueError, "changed PWA"):
            self.cli()

    def test_source_zip_must_match_actual_checkout_used_for_build(self):
        snapshot = {**self.snapshot, "src/core/local.web.ts": (0o100644, b"export const stale = true;\n")}
        self.head.return_value = (COMMIT, snapshot)
        write_source(self.root, snapshot)
        with self.assertRaisesRegex(ValueError, "Web input differs from reviewed source"):
            self.cli()

    def test_replaced_demo_with_matching_worker_and_pc_zip_rejected(self):
        other = self.root / "other"
        fixture(other, extra_js="\nconst changed = true;")
        for folder in ("dist", "artifacts/guide"):
            (self.root / folder).rename(self.root / (Path(folder).name + "-original"))
            (other / folder).rename(self.root / folder)
        with self.assertRaisesRegex(ValueError, "changed PWA"):
            self.cli()

    def test_only_reviewed_android_library_metadata_survives_the_private_file_filter(self):
        cert = (PROJECT / "node_modules/expo-updates/android/src/main/certificates/expo-root.pem").read_bytes()
        self.assertTrue(cert.startswith(b"-----BEGIN CERTIFICATE-----"))
        self.assertEqual(cert.count(b"-----BEGIN "), 1)
        metadata = {"assets/expo-root.pem": cert,
                    "META-INF/androidx.sqlite_sqlite-framework.version": b"2.4.0\n",
                    "META-INF/androidx.sqlite_sqlite.version": b"2.4.0\n"}
        self.assertEqual(set(metadata), set(bundle.ANDROID_METADATA))
        for name, data in metadata.items():
            self.assertEqual(bundle.ANDROID_METADATA[name], (len(data), source.sha256(data)))

        with ZipFile(self.root / "artifacts/Awtad-demo.apk") as apk:
            files = {name: apk.read(name) for name in apk.namelist()}

        def replace(entries):
            value = bundle.archive({**files, **entries})
            (self.root / "artifacts/Awtad-demo.apk").write_bytes(value)
            (self.root / "artifacts/Awtad-demo.apk.sha256").write_bytes(
                (source.sha256(value) + "  Awtad-demo.apk\n").encode())
            (self.root / "artifacts/Awtad-demo.apk.provenance.json").write_bytes(
                provenance.verified_record(self.root, value, connected=False))

        replace(metadata)
        with patch.object(bundle, "offline_guide", return_value=b"sample"):
            bundle.demo(self.root, self.snapshot)
        for name, data in [("assets/expo-root.pem", cert[:-1] + b"x"),
                           ("assets/expo-root.pem", cert + b"unexpected"),
                           ("assets/other.pem", cert),
                           ("META-INF/androidx.sqlite_sqlite.version", b"SECRET"),
                           ("META-INF/androidx.sqlite_sqlite-framework.version", b"2.4.1\n")]:
            with self.subTest(name=name, size=len(data)):
                replace({name: data})
                with self.assertRaisesRegex(ValueError, "Unexpected demo APK member"):
                    self.cli()

    def test_reject_private_apk_even_with_updated_checksum(self):
        apk = bundle.archive({"AndroidManifest.xml": b"test", "classes.dex": b"test",
                              "assets/index.android.bundle": b"test", "assets/records.sqlite": b"data"})
        (self.root / "artifacts/Awtad-demo.apk").write_bytes(apk)
        (self.root / "artifacts/Awtad-demo.apk.sha256").write_bytes(
            (source.sha256(apk) + "  Awtad-demo.apk\n").encode())
        with self.assertRaisesRegex(ValueError, "Unexpected demo APK member"):
            self.cli()


if __name__ == "__main__":
    unittest.main()
