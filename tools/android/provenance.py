"""Bind an Android build to the staged app inputs and its local or connected mode."""
from __future__ import annotations

import hashlib
from io import BytesIO
import json
from pathlib import Path
import re
import stat
from zipfile import BadZipFile, ZipFile


MARKER = "assets/awtad-build.json"
DEMO = "Awtad-demo.apk"
BUILD_TOOLS = ("tools/android/build.py", "tools/android/provenance.py")


def stage_inputs(root: Path) -> list[Path]:
    inputs = [
        path for path in root.iterdir()
        if path.is_file() and not path.name.startswith(".") and (
            path.suffix in {".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"}
            or path.name in {"app.json", "package.json", "package-lock.json", "tsconfig.json"}
        )
    ]
    for folder in ("src", "packages", "assets", "plugins"):
        for path in (root / folder).rglob("*"):
            if path.is_file() and not any(
                part.startswith(".") or part in {"node_modules", "tests", "scripts", "__tests__"}
                for part in path.relative_to(root).parts
            ):
                inputs.append(path)
    inputs.append(root / "tools/android/withExplicitDirection.cjs")
    inputs.append(root / "tools/android/AwtadInkPackage.kt")
    return sorted(inputs)


def marker(root: Path, *, connected: bool, staged: Path | None = None,
           inputs: list[Path] | None = None) -> dict:
    # Use the same inventory for staging and verification. Hash the copied bytes
    # when building, so an edit during assembly cannot label an older APK as new.
    files = {}
    for path in (inputs if inputs is not None else stage_inputs(root)):
        name = path.relative_to(root).as_posix()
        if path.suffix == ".md" or re.search(r"\.(test|spec|web|ios)\.[cm]?[jt]sx?$", name):
            continue
        files[name] = (staged or root) / name
    files.update({name: root / name for name in BUILD_TOOLS})
    digest = hashlib.sha256()
    for name, path in sorted(files.items()):
        with path.open("rb") as stream:
            checksum = hashlib.file_digest(stream, "sha256").hexdigest()
        digest.update(f"{checksum}  {name}\n".encode())
    return {"schema": 1, "mode": "connected" if connected else "demo", "inputsSha256": digest.hexdigest()}


def encode(record: dict) -> bytes:
    return (json.dumps(record, sort_keys=True, indent=2) + "\n").encode()


def verified_record(root: Path, apk: bytes, *, connected: bool) -> bytes:
    expected = marker(root, connected=connected)
    data = encode(expected)
    try:
        with ZipFile(BytesIO(apk)) as archive:
            if (archive.namelist().count(MARKER) != 1 or archive.getinfo(MARKER).file_size != len(data)
                    or archive.read(MARKER) != data):
                raise ValueError("Missing or stale Android build marker or wrong API mode. Rebuild the APK.")
    except BadZipFile as error:
        raise ValueError("Invalid Android package") from error
    return encode({**expected, "apkSha256": hashlib.sha256(apk).hexdigest()})


def sidecar(path: Path) -> Path:
    return path.with_name(path.name + ".provenance.json")


def verify_demo_apk(root: Path, path: Path, apk: bytes) -> None:
    record = sidecar(path)
    expected = verified_record(root, apk, connected=False)
    try:
        info = record.lstat()
        if (not stat.S_ISREG(info.st_mode) or info.st_nlink != 1
                or getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT
                or info.st_size != len(expected) or record.read_bytes() != expected):
            raise ValueError("Invalid demo APK provenance. Rebuild the disconnected demo.")
    except OSError as error:
        raise ValueError("Missing or unreadable demo APK provenance. Rebuild the disconnected demo.") from error
