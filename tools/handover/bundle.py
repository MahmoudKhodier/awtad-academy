"""Assemble or verify the Awtad developer release for the current reviewed HEAD."""
from __future__ import annotations

import argparse
from base64 import b64encode
import hashlib
from io import BytesIO
import json
from pathlib import Path
import re
import stat
import subprocess
import sys
from tempfile import TemporaryDirectory
from zipfile import BadZipFile, ZipFile, ZipInfo

if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from tools.android.provenance import verify_demo_apk
from tools.handover import source
from tools.onboarding import workbook


APK = "Awtad-demo.apk"
# These exact public dependency assets match the private-name filter. Review
# the bytes again after upgrades, never exempt an extension or a whole folder.
ANDROID_METADATA = {
    "assets/expo-root.pem": (1310, "901e7b0da287ca154fc09d982d37769b09ee291255b239265b5b0a8b75165baa"),
    "META-INF/androidx.sqlite_sqlite-framework.version": (6, source.sha256(b"2.4.0\n")),
    "META-INF/androidx.sqlite_sqlite.version": (6, source.sha256(b"2.4.0\n")),
}
WEB_RECORD = "artifacts/Awtad-web.provenance.json"
PC = "Awtad-PC.zip"
GUIDE = {APK, APK + ".sha256", PC, "index.html", "OFL.txt"}
SOURCE = "Awtad-source.zip"
FONT = "node_modules/@expo-google-fonts/"
FACES = {
    "IBMPlexSansArabic_400Regular": "ibm-plex-sans-arabic/400Regular",
    "IBMPlexSansArabic_500Medium": "ibm-plex-sans-arabic/500Medium",
    "IBMPlexSansArabic_700Bold": "ibm-plex-sans-arabic/700Bold",
    "NotoNaskhArabic_400Regular": "noto-naskh-arabic/400Regular",
}
STATIC = {"index.html", "manifest.webmanifest", "favicon.ico", "icon-192.png", "icon-512.png"}
ENTRY = re.compile(r"_expo/static/js/web/index-[a-f0-9]{32}\.js")
FACE = re.compile(r"assets/pkg-[a-f0-9]{20}/(\w+)\.[a-f0-9]{32}\.ttf")
ICON = re.compile(r"assets/assets/icon\.[a-f0-9]{32}\.png")


def regular(path: Path, *, directory=False) -> None:
    info = path.lstat()
    if (getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT
            or not (stat.S_ISDIR(info.st_mode) if directory else
                    stat.S_ISREG(info.st_mode) and info.st_nlink == 1)):
        raise ValueError(f"Refusing redirected or unexpected path: {path}")


def read(name: str) -> bytes:
    path = source.ROOT
    parts = source.safe_parts(name)
    for part in parts[:-1]:
        path /= part
        regular(path, directory=True)
    regular(path / parts[-1])
    return (path / parts[-1]).read_bytes()


def inventory(folder: str) -> set[str]:
    base = source.ROOT / folder
    files = set()

    def visit(path):
        regular(path, directory=True)
        for child in path.iterdir():
            if child.is_dir():
                visit(child)
            else:
                regular(child)
                files.add(child.relative_to(base).as_posix())

    visit(base)
    return files


def archive(items: dict[str, bytes]) -> bytes:
    result = BytesIO()
    with ZipFile(result, "w") as out:
        for name, data in sorted(items.items()):
            source.safe_parts(name)
            info = ZipInfo(name)
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            out.writestr(info, data)
    return result.getvalue()


def templates(temp: Path, example: bytes) -> dict[str, bytes]:
    # Always generate from scratch. A user-edited workbook could hide data anywhere.
    result = {}
    for name, sample in [("Awtad-blank.xlsx", False), ("Awtad-example.xlsx", True)]:
        path = temp / name
        workbook.template(path, sample)
        with ZipFile(path) as book:
            parts = {key: book.read(key) for key in book.namelist()}
        parts["docProps/core.xml"], count = re.subn(
            rb"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ", b"2000-01-01T00:00:00Z", parts["docProps/core.xml"])
        if count != 2:
            raise ValueError("Review changed workbook date format")
        data = archive(parts)
        path.write_bytes(data)
        payload, _ = workbook.payload(path)
        if payload != (json.loads(example) if sample else
                       {"format": workbook.VERSION, **{key: [] for key in workbook.TABLES}}):
            raise ValueError(f"Unexpected workbook data: {name}")
        result["onboarding/" + name] = data
    return result


def web_inputs(snapshot: dict[str, tuple[int, bytes]]) -> str:
    # Use the committed inventory, including web-only modules and bundled data.
    # Reject a missing input even if it was also missing when Expo ran.
    policy = json.loads(snapshot["tools/web/inputs.json"][1])
    names = set(policy["files"])
    for name in snapshot:
        parts = name.split("/")
        if (parts[0] in policy["trees"] and not re.search(policy["exclude"], parts[-1])
                and not any(p.startswith(".") or p in policy["skip"] for p in parts)):
            names.add(name)
    digest = hashlib.sha256()
    for name in sorted(names):
        data = read(name)
        # Git can check out LF text as CRLF. Bind the build to the exact bytes
        # on disk, while verifying their correspondence to the source ZIP.
        if (name not in snapshot or
                (data != snapshot[name][1] and (b"\0" in data or data.replace(b"\r\n", b"\n") != snapshot[name][1]))):
            raise ValueError(f"Web input differs from reviewed source: {name}")
        digest.update(f"{source.sha256(data)}  {name}\n".encode())
    return digest.hexdigest()


def verify_web(snapshot, release: str, files: dict[str, bytes]) -> None:
    expected = {
        "schema": 1, "mode": "demo", "inputsSha256": web_inputs(snapshot), "release": release,
        "files": {name: source.sha256(data) for name, data in sorted(files.items())},
    }
    try:
        record = read(WEB_RECORD)
    except OSError as error:
        raise ValueError("Missing web provenance. Rebuild the demo PWA.") from error
    if record != (json.dumps(expected, indent=2) + "\n").encode():
        raise ValueError("Stale web provenance, changed PWA or wrong API mode. Rebuild the demo PWA.")


def script_text(name: str) -> str:
    # Match the inline scripts in package.mjs while web_inputs still verifies the original bytes.
    return read(name).decode().replace("\r\n", "\n")


def web(snapshot) -> tuple[str, dict[str, bytes]]:
    # Reject unexpected disk entries BEFORE letting the portable builder read the worker.
    names = inventory("dist")
    entries = [n for n in names if ENTRY.fullmatch(n)]
    images = [n for n in names if ICON.fullmatch(n)]
    faces = {match[1]: n for n in names if (match := FACE.fullmatch(n))}
    allowed = STATIC | {"metadata.json", "awtad-sw.js", *entries, *images, *faces.values()}
    if names != allowed or len(entries) != 1 or len(images) != 1 or faces.keys() != FACES.keys():
        raise ValueError(f"Unexpected demo dist inventory: {sorted(names ^ allowed)}")
    files = {name: read("dist/" + name) for name in names}
    for face, folder in FACES.items():
        if files[faces[face]] != read(f"{FONT}{folder}/{face}.ttf"):
            raise ValueError(f"Unexpected demo font: {face}")
    for name, asset in [(images[0], "icon.png"), ("icon-192.png", "icon-192.png"), ("icon-512.png", "icon-512.png")]:
        if files[name] != read("assets/" + asset):
            raise ValueError(f"Unexpected demo icon: {name}")
    if json.loads(files["metadata.json"]) != {"version": 0, "bundler": "metro", "fileMetadata": {}}:
        raise ValueError("Unexpected Metro metadata")

    # Recreate the exact worker header from the packaged files, without executing it.
    worker = files["awtad-sw.js"].decode()
    match = re.match(r'^const RELEASE = "([a-f0-9]{20})";\nconst FILES = (\{.+?\n\});\n\n', worker, re.S)
    if not match:
        raise ValueError("Missing Awtad worker inventory")
    release = match[1]
    body = script_text("tools/web/worker.js") + "\n{\n" + script_text("tools/web/push-worker.js") + "\n}\n"
    keys = json.loads(match[2])
    urls = {}
    expected = {}
    for name in STATIC | {*entries, *images, *faces.values()}:
        versioned = name in (STATIC - {"index.html"}) or name in entries
        url = "./" + name + ("?v=" + source.sha256(files[name])[:20] if versioned else "")
        urls[name] = url
        expected[url] = "sha256-" + b64encode(hashlib.sha256(files[name]).digest()).decode()
    if (keys != expected or json.dumps(keys, indent=2) != match[2] or worker[match.end():] != body):
        raise ValueError("Demo files do not match the reviewed worker")
    html = files["index.html"].decode()
    refs = re.findall(r'\b(?:src|href)=["\x27]([^"\x27]+)', html)
    if ("<base" in html.lower() or sorted(refs) != sorted(urls[n][2:] for n in
            (entries[0], "manifest.webmanifest", "icon-192.png", "favicon.ico"))):
        raise ValueError("Unexpected PWA entry links")
    manifest = json.loads(files["manifest.webmanifest"])
    if (manifest.get("scope") != "./" or manifest.get("start_url") != "./index.html"
            or [i["src"] for i in manifest["icons"]] != [urls["icon-192.png"], urls["icon-512.png"]]):
        raise ValueError("Expected a relative manifest and icons")
    startup = script_text("src/updates/startup.js")
    boot = '  <script>((version) => {\n' + startup + '\n})("' + release + '");</script>\n</body>'
    keys.pop("./index.html")
    inputs = [keys, html.replace(boot, "</body>"), startup, body]
    digest = source.sha256(json.dumps(inputs, ensure_ascii=False, separators=(",", ":")).encode())
    if html.count(boot) != 1 or digest[:20] != release:
        raise ValueError("Demo release ID does not match its contents")
    verify_web(snapshot, release, files)
    return release, {"dist/" + n: data for n, data in files.items()}


def offline_guide(temp: Path, files: dict[str, bytes], guide: dict[str, bytes]) -> bytes:
    # Rebuild in isolation with the supplied report destinations. This also verifies the
    # disconnected API initializer, reviewed WebPs, offline page and every cached byte.
    html = guide["index.html"].decode()
    links = []
    for anchor in ("login", "calls-sec"):
        link = re.search(r'href=((?:\.\./|\./|/)?(?:[\w-]+/)+index\.html)#' + anchor + '>', html)
        if not link:
            raise ValueError("Missing guide destination: " + anchor)
        links.append(link[1])
    required = [
        "tools/guide/build.mjs", "tools/guide/crops.mjs", "tools/guide/page.html",
        "tools/guide/arch.svg", "tools/guide/style.css", "assets/icon-192.png",
        "tools/web/portable.mjs", "tools/web/installed.mjs",
        *[f"tools/guide/images/{key}.webp" for key in ("accounts", "reading", "teacher", "office")],
        FONT + "ibm-plex-sans-arabic/LICENSE_FONT",
        *[f"{FONT}{folder}/{face}.ttf" for face, folder in FACES.items()
          if face in {"IBMPlexSansArabic_400Regular", "IBMPlexSansArabic_700Bold"}],
    ]
    for name, data in {**files, **{n: read(n) for n in required}}.items():
        path = temp / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
    run = subprocess.run(
        ["node", "tools/guide/build.mjs", "--handover", "--app", links[0], "--design", links[1]],
        cwd=temp, capture_output=True, creationflags=source.NO_WINDOW,
    )
    if run.returncode:
        raise ValueError("Guide demo validation failed: " + run.stderr.decode("utf8", "replace")[-1500:])
    for name in GUIDE:
        if (temp / "artifacts/guide" / name).read_bytes() != guide[name]:
            raise ValueError(f"Guide differs from a clean desktop build: {name}")
    offline = run.stdout.decode()
    links = re.findall(r"""\b(?:src|href)=["']?([^'"\s>]+)""", offline)
    downloads = {link for link in links if not link.startswith(("#", "data:"))}
    if (not offline.startswith("<!doctype html>") or downloads != {APK, APK + ".sha256", PC}
            or any(f'id="{link[1:]}"' not in offline for link in links if link.startswith("#"))):
        raise ValueError("Offline guide must refer only to included downloads and sections")
    return run.stdout


def demo(temp: Path, snapshot) -> tuple[str, dict[str, bytes]]:
    release, files = web(snapshot)
    regular(source.ROOT / "artifacts", directory=True)
    if inventory("artifacts/guide") != GUIDE:
        raise ValueError("Expected exactly the five reviewed desktop guide files")
    guide = {name: read("artifacts/guide/" + name) for name in GUIDE}
    apk = read("artifacts/" + APK)
    checksum = read("artifacts/" + APK + ".sha256")
    if checksum != f"{source.sha256(apk)}  {APK}\n".encode():
        raise ValueError("Demo APK checksum mismatch")
    with ZipFile(BytesIO(apk)) as package:
        names = set(package.namelist())
        if len(names) != len(package.infolist()):
            raise ValueError("Duplicate entry in demo APK")
        for entry in package.infolist():
            leaf = source.safe_parts(entry.filename.removesuffix("/"))[-1].casefold()
            if stat.S_ISLNK(entry.external_attr >> 16) or leaf.startswith(".env"):
                raise ValueError("Unexpected demo APK member: " + entry.filename)
            if source.PRIVATE_FILE.search(leaf):
                reviewed = ANDROID_METADATA.get(entry.filename)
                if (not reviewed or entry.file_size != reviewed[0]
                        or source.sha256(package.read(entry)) != reviewed[1]):
                    raise ValueError("Unexpected demo APK member: " + entry.filename)
        if not {"AndroidManifest.xml", "classes.dex", "assets/index.android.bundle"} <= names:
            raise ValueError("Missing APK entry points")
    verify_demo_apk(source.ROOT, source.ROOT / "artifacts" / APK, apk)
    inputs = {**files, "artifacts/" + APK: apk, "artifacts/" + APK + ".sha256": checksum}
    guide["index.html"] = offline_guide(temp, inputs, guide)
    return release, {**files, **{"guide/" + k: v for k, v in guide.items()}}


def bundle() -> tuple[Path, bytes]:
    if source.git("status", "--porcelain"):
        raise ValueError("Review and commit changes before packaging a release")
    commit, snapshot = source.snapshot("HEAD")
    folder = "artifacts/handover/" + commit[:12]
    data = read(folder + "/" + SOURCE)
    if data != source.build(commit, snapshot):
        raise ValueError("Run source.py for this HEAD first")
    sidecar = read(folder + "/" + SOURCE + ".sha256")
    if sidecar != f"{source.sha256(data)}  {SOURCE}\n".encode():
        raise ValueError("Source checksum mismatch")

    scratch = source.ROOT / ".work/v2"
    for path in (scratch.parent, scratch):
        path.mkdir(exist_ok=True)
        regular(path, directory=True)
    with TemporaryDirectory(prefix="bundle-", dir=scratch) as name:
        temp = Path(name)
        release, items = demo(temp, snapshot)
        items.update(templates(temp, snapshot["tools/onboarding/example.json"][1]))
    items[SOURCE] = data
    items[SOURCE + ".sha256"] = sidecar
    items["ابدأ هنا.txt"] = f"""أكاديمية أوتاد | تسليم المطوّر
المراجعة في Git  {commit}
إصدار الويب التجريبي  {release}

فكّ الحزمة كاملة في مجلد جديد. يجمع SHA256SUMS.txt بصمات الملفات.
للتطوير فكّ Awtad-source.zip وابدأ من Awtad/README.md ثم Awtad/docs/source-handoff.md.
للتجربة دون اتصال افتح الدليل المصوّر guide/index.html واترك ملفات التنزيل بجانبه.
للكمبيوتر دون اتصال فكّ guide/Awtad-PC.zip وافتح Awtad-demo.html في Chrome أو Edge.
لأندرويد استخدم guide/Awtad-demo.apk بعد مطابقة بصمته. يتطلب تحديث النسختين استبدالهما يدويًا.
لتجربة الويب قدّم مجلد dist وحده عبر HTTPS أو localhost. لا تنشر مجلد التسليم.
استخدم بيانات وهمية فقط. يحتوي onboarding على قالب Excel فارغ ومثال. راجع Awtad/docs/import.ar.md قبل الاستيراد.
""".encode()
    items["SHA256SUMS.txt"] = "".join(f"{source.sha256(body)}  {name}\n"
                                     for name, body in sorted(items.items())).encode()
    return Path(folder) / "Awtad-handover.zip", archive({"Awtad-handover/" + k: v for k, v in items.items()})


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--verify", action="store_true", help="Compare only, never replace or repair the release")
    args = parser.parse_args()
    path, data = bundle()
    source.deliver(path, data, verify=args.verify)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, BadZipFile, KeyError, TypeError) as error:
        print(f"Developer handover failed: {error}", file=sys.stderr)
        sys.exit(1)
