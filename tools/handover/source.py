"""Export or verify the Awtad developer ZIP from one reviewed Git commit."""
from __future__ import annotations

import argparse
import hashlib
from io import BytesIO
import os
from pathlib import Path
import re
import subprocess
import sys
import unicodedata
from zipfile import ZipFile, ZipInfo, BadZipFile


ROOT = Path(__file__).resolve().parents[2]
NO_WINDOW = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
REQUIRED = {
    "App.tsx", "index.ts", "app.json", "app.config.js", "eas.json", "metro.config.js",
    "package.json", "package-lock.json", "tsconfig.json", "server/tsconfig.json",
    "server/index.ts", "server/package.json", "server/package-lock.json", "README.md",
    "docs/server.md", "docs/import.ar.md", "docs/content-sources.ar.md",
    "src/catalog/fontLicenses.json", "tools/test.mjs", "tools/web/build.mjs",
    "tools/android/build.py", "tools/android/provenance.py", "tools/android/withExplicitDirection.cjs",
    "tools/android/AwtadInkPackage.kt", "tools/onboarding/example.json",
}
SOURCE_DIRS = {
    ".github", "apps", "assets", "docs", "licenses", "licences", "notices", "packages",
    "server", "src", "tests", "tools",
}
SKIP = {
    ".work", ".git", ".ui-climb", ".expo", "_expo", "node_modules", "artifacts",
    "dist", "coverage", "test-results", "playwright-report", "__pycache__", ".cache",
    "cache", ".gradle", ".npm", ".npmrc", ".yarnrc", ".ssh", ".aws", ".venv",
    ".ds_store", "userdata", "private", "uploads", "backups", "secrets", "keys",
    ".private", ".credentials", ".secrets", ".keys", ".idea", ".vscode", ".pytest_cache",
    "credentials", "local.properties", "google-services.json", "googleservice-info.plist",
    "id_rsa", "id_ed25519", "id_ecdsa", "id_dsa",
}
PRIVATE_FILE = re.compile(
    r"\.(?:db\w*|sqlite\w*|sql)(?:[-.].*)?$|"
    r"\.(?:log|local|bak|pyc|tsbuildinfo|map|apk|aab|ipa|zip|xlsx|env|secret)$|"
    r"\.(?:pem|p12|p8|pfx|der|key|jks|keystore|jwk|mobileprovision|crt|cer)(?:\..*)?$|"
    r"(?:credential|client[-_]?secret|service[-_]?account|firebase-adminsdk|"
    r"private[-_]?key|token|secret|password|(?:^|[._-])keys?\b|^id_(?:rsa|dsa|ed25519|ecdsa))"
    r".*\.(?:json|txt|ya?ml|toml|ini)$"
)
NOTICE = re.compile(r"(?:licen[cs]es?|notices?|copying|copyright|third[-_ ]?party)(?:[._ -].*)?", re.I)
RESERVED = re.compile(r"(?:con|prn|aux|nul|lpt[1-9]|com[1-9])(?:\..*)?", re.I)


def git(*args: str, stdin: bytes = b"") -> bytes:
    result = subprocess.run(
        ["git", *args], cwd=ROOT, input=stdin, capture_output=True, creationflags=NO_WINDOW,
        env={**os.environ, "GIT_NO_REPLACE_OBJECTS": "1", "GIT_NO_LAZY_FETCH": "1",
             "GIT_TERMINAL_PROMPT": "0"},
    )
    if result.returncode:
        raise ValueError(result.stderr.decode("utf-8", "replace").strip())
    return result.stdout


def safe_parts(name: str) -> list[str]:
    parts = name.split("/")
    if any(not p or p.endswith((" ", ".")) or RESERVED.fullmatch(p)
           or re.search(r'[\\:*?"<>|\x00-\x1f]', p) for p in parts):
        raise ValueError(f"Unsafe path for Windows extraction: {name!r}")
    return parts


def included(name: str) -> bool:
    parts = safe_parts(name.casefold())
    leaf = parts[-1]
    if parts[0] in {"android", "ios"} or any(p in SKIP for p in parts):
        return False
    if leaf.startswith(".env"):
        if leaf != ".env.example":
            return False
    elif PRIVATE_FILE.search(leaf):
        return False
    if any(p.startswith(".env") for p in parts[:-1]):
        return False
    if len(parts) > 1 and parts[0] in SOURCE_DIRS:
        return True
    if name in REQUIRED or (len(parts) == 1 and (
        leaf in {".gitignore", ".gitattributes", ".easignore", ".editorconfig", ".env.example",
                 ".nvmrc", ".node-version", "ابدأ هنا.txt"}
        or leaf.endswith(".md") or NOTICE.fullmatch(leaf)
    )):
        return True
    raise ValueError(f"Review unexpected source location before exporting: {name}")


def snapshot(revision: str) -> tuple[str, dict[str, tuple[int, bytes]]]:
    commit = git("rev-parse", "--verify", "--end-of-options", revision + "^{commit}").decode().strip()
    entries = {}
    seen, directories = set(), set()
    # Read raw blobs, bypassing line-ending conversion, export filters and unstaged edits.
    for record in git("ls-tree", "-rz", "--full-tree", commit).split(b"\0"):
        if not record:
            continue
        attributes, path = record.split(b"\t", 1)
        mode, kind, oid = attributes.split()
        name = path.decode("utf-8")
        if not included(name):
            continue
        if kind != b"blob" or mode not in (b"100644", b"100755"):
            raise ValueError(f"Refusing a symlink or submodule in source: {name}")
        key = unicodedata.normalize("NFC", name.casefold())
        parts = key.split("/")
        parents = {"/".join(parts[:i]) for i in range(1, len(parts))}
        if key in seen or key in directories or parents & seen:
            raise ValueError(f"Conflicting archive paths: {name}")
        seen.add(key)
        directories.update(parents)
        entries[name] = (int(mode, 8), oid)
    missing = REQUIRED - entries.keys()
    if missing:
        raise ValueError("Commit lacks required source files: " + ", ".join(sorted(missing)))

    requests = b"".join(oid + b"\n" for _, oid in entries.values())
    stream = BytesIO(git("cat-file", "--batch", stdin=requests))
    files = {}
    for name, (mode, oid) in entries.items():
        header = stream.readline().split()
        if len(header) != 3 or header[:2] != [oid, b"blob"]:
            raise ValueError(f"Missing Git blob: {name}")
        size = int(header[2])
        data = stream.read(size)
        if len(data) != size or stream.read(1) != b"\n":
            raise ValueError(f"Incomplete Git blob: {name}")
        if data.startswith(b"SQLite format 3\0") or re.search(
            rb"-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----(?:\s|\\[rn])*[a-zA-Z0-9+/=]{24}", data
        ):
            raise ValueError(f"Review possible private data in source: {name}")
        if data.startswith(b"version https://git-lfs.github.com/spec/v1\n"):
            raise ValueError(f"Source needs an actual asset instead of an LFS pointer: {name}")
        files[name] = (mode, data)
    return commit, files


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def build(commit: str, files: dict[str, tuple[int, bytes]]) -> bytes:
    items = dict(files)
    items["SOURCE.txt"] = (0o100644, f"Awtad Academy\nGit commit {commit}\n".encode())
    checksums = "".join(f"{sha256(data)}  {name}\n" for name, (_, data) in sorted(items.items()))
    items["SHA256SUMS.txt"] = (0o100644, checksums.encode("utf-8"))
    buffer = BytesIO()
    with ZipFile(buffer, "w") as archive:
        for name, (mode, data) in sorted(items.items()):
            # ZipInfo defaults to 1980-01-01 and ZIP_STORED. No host clock or zlib dependency.
            info = ZipInfo("Awtad/" + name)
            info.create_system = 3
            info.external_attr = mode << 16
            archive.writestr(info, data)
    with ZipFile(buffer) as archive:
        if archive.namelist() != ["Awtad/" + name for name in sorted(items)]:
            raise ValueError("Unexpected archive contents")
        for name, (_, data) in items.items():
            if archive.read("Awtad/" + name) != data:
                raise ValueError(f"Source verification failed for {name}")
    return buffer.getvalue()


def deliver(output: Path, data: bytes, *, verify: bool) -> None:
    requested = ROOT / output
    if requested.is_symlink():
        raise ValueError("Choose a regular output file instead of a symlink")
    path = requested.resolve()
    if not path.is_relative_to(ROOT) or path.suffix.lower() != ".zip":
        raise ValueError("Choose a .zip path inside this project")
    if ".git" in safe_parts(path.relative_to(ROOT).as_posix().casefold()):
        raise ValueError("Keep handovers outside .git")
    digest = sha256(data)
    sidecar = path.with_name(path.name + ".sha256")
    outputs = [(path, data), (sidecar, f"{digest}  {path.name}\n".encode("utf-8"))]
    for target, expected in outputs:
        if target.is_symlink() or (target.exists() and target.read_bytes() != expected):
            raise ValueError(f"Existing file differs from this commit: {target}")
    if not verify:
        path.parent.mkdir(parents=True, exist_ok=True)
        for target, expected in outputs:
            if not target.exists():
                with target.open("xb") as stream:
                    stream.write(expected)
    for target, expected in outputs:
        if target.read_bytes() != expected:
            raise ValueError(f"Verification failed: {target}")
    print(f"Verified {path}\nSHA-256 {digest}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--commit", default="HEAD", help="Git revision to read (default: HEAD)")
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--output", type=Path, help="New ZIP inside the project")
    group.add_argument("--verify", type=Path, help="Compare an existing ZIP and .sha256 with the commit")
    args = parser.parse_args()
    commit, files = snapshot(args.commit)
    print(f"Git commit {commit} | {len(files)} committed files")
    path = args.verify or args.output or Path("artifacts/handover") / commit[:12] / "Awtad-source.zip"
    deliver(path, build(commit, files), verify=args.verify is not None)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, BadZipFile) as error:
        print(f"Source handover failed: {error}", file=sys.stderr)
        sys.exit(1)
