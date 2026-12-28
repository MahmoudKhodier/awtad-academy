"""Package Awtad as a locally signed, self-contained Android demo APK.

All generated native code and build inputs live in the ignored .work directory.
The source tree, installed SDK, existing Android projects and devices stay intact.
"""
from __future__ import annotations

import argparse
import filecmp
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import struct
import subprocess
import sys
import time
from urllib.parse import urlsplit
import zipfile

if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from tools.android import provenance


ROOT = Path(__file__).resolve().parents[2]
WORK = ROOT / ".work" / "android-build"
ARTIFACT = ROOT / "artifacts" / provenance.DEMO
DEFAULT_ABIS = ("arm64-v8a", "armeabi-v7a", "x86_64")
SDK_VERSION = "36.0.0"
NDK_VERSION = "27.1.12297006"
CMAKE_VERSION = "3.22.1"
WINDOWS = os.name == "nt"
NO_WINDOW = subprocess.CREATE_NO_WINDOW if WINDOWS else 0
EXE = ".exe" if WINDOWS else ""
ENV = os.environ.copy()
LOG = WORK / "logs" / time.strftime(f"build-%Y%m%d-%H%M%S-{os.getpid()}.log")


def note(message: str) -> None:
    print(message, flush=True)
    with LOG.open("a", encoding="utf-8") as log:
        log.write(message + "\n")


def run(label: str, cmd: list, cwd: Path = ROOT, *, capture: bool = False) -> str:
    note(f"[{time.strftime('%H:%M:%S')}] {label}")
    with LOG.open("ab") as log:
        proc = subprocess.run(
            [str(item) for item in cmd],
            cwd=cwd, env=ENV, stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE if capture else log, stderr=subprocess.STDOUT,
            creationflags=NO_WINDOW, check=False,
        )
        if capture:
            log.write(proc.stdout)
    if proc.returncode:
        raise RuntimeError(f"{label} failed ({proc.returncode}). Inspect {LOG}")
    return proc.stdout.decode("utf-8", errors="replace") if capture else ""


def sha256(path: Path) -> str:
    with path.open("rb") as data:
        return hashlib.file_digest(data, "sha256").hexdigest()


def executable(command: str) -> Path:
    path = shutil.which(command)
    if not path:
        raise RuntimeError(f"Required executable missing: {command}")
    return Path(path).resolve()


def setup(sdk: Path | None, *, verify_only: bool) -> Path:
    if not sdk:
        candidates = [
            WORK / "sdk",
            *(Path(ENV[k]) for k in ("ANDROID_HOME", "ANDROID_SDK_ROOT") if ENV.get(k)),
            Path.home() / "AppData" / "Local" / "Android" / "Sdk",
            Path.home() / "Library" / "Android" / "sdk",
            Path.home() / "Android" / "Sdk",
        ]
        sdk = next((p for p in candidates if (p / "build-tools" / SDK_VERSION).is_dir()), None)
    if not sdk:
        raise RuntimeError("No suitable Android SDK. See docs/native-build.md.")
    sdk = sdk.resolve()
    build_tools = sdk / "build-tools" / SDK_VERSION
    needed = [build_tools / f"aapt2{EXE}", build_tools / "lib/apksigner.jar", build_tools / f"zipalign{EXE}"]
    if not verify_only:
        needed += [
            sdk / "build-tools/35.0.0/source.properties",
            sdk / "platforms/android-36/android.jar",
            sdk / "ndk" / NDK_VERSION / "source.properties",
            sdk / "cmake" / CMAKE_VERSION / "bin" / f"cmake{EXE}",
            ROOT / "package-lock.json", ROOT / "app.json", ROOT / "app.config.js",
        ]
    missing = [str(path) for path in needed if not path.is_file()]
    if missing:
        raise RuntimeError("Missing Android build inputs: " + ", ".join(missing))
    java_home = Path(ENV["JAVA_HOME"]) if ENV.get("JAVA_HOME") else executable("javac").parent.parent
    local_android = WORK / "user"
    local_android.mkdir(exist_ok=True)
    ENV.update({
        "JAVA_HOME": str(java_home),
        "PATH": str(java_home / "bin") + os.pathsep + ENV["PATH"],
        "ANDROID_HOME": str(sdk), "ANDROID_SDK_ROOT": str(sdk),
        "ANDROID_USER_HOME": str(local_android), "CI": "1",
        "EXPO_NO_TELEMETRY": "1", "EXPO_NO_DOTENV": "1",
        "NODE_ENV": "production", "CMAKE_BUILD_PARALLEL_LEVEL": "2",
    })
    note(f"Android SDK: {sdk}\nJava: {java_home}")
    run("Checking Java", ["java", "-version"])
    return build_tools


def stage(offline: bool) -> Path:
    inputs = provenance.stage_inputs(ROOT)
    native = hashlib.sha256()
    sources = hashlib.sha256()
    public_inputs = {k: v for k, v in ENV.items() if k.startswith("EXPO_PUBLIC_")}
    sources.update(json.dumps(public_inputs, sort_keys=True).encode())
    for src in inputs:
        rel = src.relative_to(ROOT)
        record = f"{rel.as_posix()}={sha256(src)}\n".encode()
        sources.update(record)
        if (rel.name in {"package.json", "package-lock.json", "app.json", "icon.png",
                         "adaptive-icon.png", "splash.png"}
                or rel.name.startswith("app.config.") or rel.parts[0] in {"plugins", "tools"}):
            native.update(record)

    # A changed native config has its own Expo prebuild, so stale plugins cannot survive.
    base = WORK / ("p-" + native.hexdigest()[:10])
    project = base
    index = 1
    paths = {src.relative_to(ROOT).as_posix() for src in inputs}
    while (project / ".inputs.json").is_file():
        previous = set(json.loads((project / ".inputs.json").read_text(encoding="utf-8")))
        if previous.issubset(paths):
            break
        # Retain prior scratch builds when a source file has been removed or renamed.
        project = base.with_name(base.name + "-" + str(index))
        index += 1
    note(f"Build directory: {project}")
    project.mkdir(parents=True, exist_ok=True)
    for src in inputs:
        dest = project / src.relative_to(ROOT)
        dest.parent.mkdir(parents=True, exist_ok=True)
        if not dest.is_file() or not filecmp.cmp(src, dest, shallow=False):
            shutil.copy2(src, dest)
    (project / ".inputs.json").write_text(json.dumps(sorted(paths)), encoding="utf-8")
    # The RN Gradle plugin only tracks JS/TS, not JSON or images. Invalidate the bundle
    # on *any* app input change, including Quran data, fonts and illustrations.
    fingerprint = project / "awtad-build-inputs.js"
    signature = "// " + sources.hexdigest() + "\n"
    if not fingerprint.exists() or fingerprint.read_text() != signature:
        fingerprint.write_text(signature, encoding="ascii")

    # Fingerprint the exact staged sources before Expo can rewrite package.json.
    record = provenance.marker(ROOT, connected=bool(ENV.get("EXPO_PUBLIC_AWTAD_API")),
                               staged=project, inputs=inputs)
    cli = project / "node_modules/expo/bin/cli"
    if not cli.is_file() or not (project / ".dependencies-ready").exists():
        npm = executable("npm.cmd" if WINDOWS else "npm")
        run("Restoring locked JavaScript dependencies in the isolated build directory", [
            npm, "ci", "--offline" if offline else "--prefer-offline", "--include=dev",
            "--ignore-scripts", "--no-fund", "--no-audit",
        ], project)
        (project / ".dependencies-ready").touch()
    android = project / "android"
    if not (project / ".native-ready").exists():
        run("Generating native Android project", [
            executable("node"), cli, "prebuild", "--platform", "android", "--no-install",
            "--skip-dependency-update", "react,react-native",
        ], project)
        (project / ".native-ready").touch()
    asset = android / "app/src/main" / provenance.MARKER
    asset.parent.mkdir(parents=True, exist_ok=True)
    asset.write_bytes(provenance.encode(record))
    return android


def configure_release(android: Path) -> None:
    # Keep a per-project test certificate across builds, so the demo can be upgraded
    # without uninstalling. Neither the key nor its random password enters source control.
    signing = WORK / "signing"
    signing.mkdir(exist_ok=True)
    key = signing / "demo.p12"
    password = signing / ".password"
    if key.exists() and not password.exists():
        raise RuntimeError("Local test signing password is missing. Restore it before rebuilding.")
    if not password.exists():
        password.write_text(secrets.token_urlsafe(32), encoding="ascii")
        password.chmod(0o600)
    ENV["AWTAD_TEST_STORE"] = str(key)
    ENV["AWTAD_TEST_PASS"] = password.read_text(encoding="ascii")
    if not key.is_file():
        run("Generating local demo certificate", [
            "keytool", "-genkeypair", "-alias", "awtad-demo", "-keyalg", "RSA",
            "-keysize", "3072", "-validity", "3650", "-dname", "CN=Awtad Local Demo",
            "-storetype", "PKCS12", "-keystore", key, "-storepass:env", "AWTAD_TEST_PASS",
            "-noprompt",
        ])
    script = android / "app/build.gradle"
    content = script.read_text(encoding="utf-8")
    if "AWTAD_TEST_STORE" not in content:
        replacements = {
            "storeFile file('debug.keystore')": 'storeFile file(System.getenv("AWTAD_TEST_STORE"))',
            "storePassword 'android'": 'storePassword System.getenv("AWTAD_TEST_PASS")',
            "keyAlias 'androiddebugkey'": 'keyAlias "awtad-demo"',
            "keyPassword 'android'": 'keyPassword System.getenv("AWTAD_TEST_PASS")',
        }
        for original, replacement in replacements.items():
            if content.count(original) != 1:
                raise RuntimeError("Unexpected Expo signing template. Review before building.")
            content = content.replace(original, replacement)
    # In the legacy RN architecture, precompiled dependencies supply every ABI,
    # while Expo compiles native libraries only for the requested ones. Filter the
    # merged APK as well, so the installer never advertises an incomplete ABI.
    abi_config = 'abiFilters.addAll(project.property("reactNativeArchitectures").split(",").toList())'
    if abi_config not in content:
        marker = "    defaultConfig {"
        if content.count(marker) != 1:
            raise RuntimeError("Unexpected Expo ABI configuration template.")
        content = content.replace(marker, marker + "\n        ndk {\n            abiFilters.clear()\n"
                                  + "            " + abi_config + "\n        }")
    if "awtadMetroWorkers" not in content:
        marker = '    bundleCommand = "export:embed"'
        if content.count(marker) != 1:
            raise RuntimeError("Expected Expo's native bundle command.")
        content = content.replace(marker, marker + '\n    extraPackagerArgs = ["--max-workers", '
                                  + 'project.property("awtadMetroWorkers")]')
    if content != script.read_text(encoding="utf-8"):
        script.write_text(content, encoding="utf-8")


def assemble(android: Path, abis: tuple[str, ...], workers: int, offline: bool) -> Path:
    configure_release(android)
    wrapper = android / "gradle/wrapper/gradle-wrapper.jar"
    # Gradle's worker limit alone does not constrain CMake, JVM garbage
    # collection or the Android dexer's internal thread pools.
    ENV["CMAKE_BUILD_PARALLEL_LEVEL"] = str(min(workers, 2))
    jvm_args = ("-Xmx1792m -XX:MaxMetaspaceSize=768m -XX:ActiveProcessorCount=2 -XX:+UseSerialGC"
                if workers == 1 else "-Xmx3072m -XX:MaxMetaspaceSize=1024m")
    run("Building standalone release variant", [
        "java", "-classpath", wrapper, "org.gradle.wrapper.GradleWrapperMain",
        ":app:assembleRelease", "--no-daemon", "--console=plain", "--build-cache",
        f"--max-workers={workers}", "--stacktrace", *(["--offline"] if offline else []),
        "-Pandroid.builder.sdkDownload=false", "-Pkotlin.compiler.execution.strategy=in-process",
        f"-Dorg.gradle.jvmargs={jvm_args} -Dfile.encoding=UTF-8",
        f"-PawtadMetroWorkers={workers}",
        "-PreactNativeArchitectures=" + ",".join(abis),
    ], android)
    return android / "app/build/outputs/apk/release/app-release.apk"


def check_load_alignment(archive: zipfile.ZipFile, name: str) -> None:
    """Check ELF64 PT_LOAD segments as well as ZIP alignment for 16 KB devices."""
    with archive.open(name) as stream:
        header = stream.read(64)
        if len(header) != 64 or header[:6] != b"\x7fELF\x02\x01":
            raise RuntimeError(f"Unexpected native library format: {name}")
        table = struct.unpack_from("<Q", header, 32)[0]
        stride, count = struct.unpack_from("<HH", header, 54)
        if stride != 56 or not 0 < count < 1024 or table > archive.getinfo(name).file_size:
            raise RuntimeError(f"Invalid ELF64 program header: {name}")
        stream.seek(table)
        for _ in range(count):
            data = stream.read(stride)
            if len(data) != stride:
                raise RuntimeError(f"Truncated ELF64 program header: {name}")
            kind, _, offset, address, _, _, _, alignment = struct.unpack("<IIQQQQQQ", data)
            if kind == 1 and (alignment < 16384 or (address - offset) % 16384):
                raise RuntimeError(f"Incompatible 16 KB load alignment: {name}")


def local_reminders(config: dict) -> bool:
    return any((plugin[0] if isinstance(plugin, list) else plugin) == "expo-notifications"
               for plugin in config.get("plugins", ()))


def validate_permissions(config: dict, permissions: set[str]) -> None:
    """Review permission changes introduced by native dependencies at build time."""
    required = {"android.permission.INTERNET", "android.permission.RECORD_AUDIO"}
    if local_reminders(config):
        required.update({"android.permission.POST_NOTIFICATIONS", "android.permission.RECEIVE_BOOT_COMPLETED"})
    allowed = required | {
        "android.permission.ACCESS_NETWORK_STATE",
        "android.permission.FOREGROUND_SERVICE",
        "android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK",
        "android.permission.MODIFY_AUDIO_SETTINGS",
        "android.permission.VIBRATE",
        config["android"]["package"] + ".DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION",
    }
    blocked = set(config["android"].get("blockedPermissions", ()))
    forbidden = (permissions - allowed) | (permissions & blocked)
    if forbidden:
        raise RuntimeError(f"Unexpected or blocked Android permissions: {sorted(forbidden)}")
    if required - permissions:
        raise RuntimeError(f"Missing Android permissions: {sorted(required - permissions)}")


def validate_reminders(config: dict, manifest: str) -> None:
    for name in ("com.google.firebase.", "com.google.android.c2dm.", "ExpoFirebaseMessagingService"):
        if name in manifest:
            raise RuntimeError(f"Unexpected remote messaging entry in the local demo: {name}")
    if local_reminders(config):
        for name in ("expo.modules.notifications.service.NotificationsService",
                     "expo.modules.notifications.service.NotificationForwarderActivity",
                     "android.intent.action.BOOT_COMPLETED"):
            if name not in manifest:
                raise RuntimeError(f"Missing Android local reminder component or action: {name}")


def verify(apk: Path, tools: Path, expected: tuple[str, ...]) -> dict:
    if not apk.is_file():
        raise RuntimeError(f"APK not found: {apk}")
    config = json.loads((ROOT / "app.json").read_text(encoding="utf-8-sig"))["expo"]
    cert = run("Checking APK signature", ["java", "-jar", tools / "lib/apksigner.jar",
               "verify", "--verbose", "--print-certs", apk], capture=True)
    signer = re.search(r"Signer #1 certificate SHA-256 digest: ([a-fA-F0-9]{64})", cert)
    if not signer or "Signer #1 certificate DN: CN=Awtad Local Demo" not in cert:
        raise RuntimeError("Expected a signed Awtad demo.")
    run("Checking APK alignment", [tools / f"zipalign{EXE}", "-c", "-P", "16", "4", apk])
    info = run("Checking package, activity and permissions", [
        tools / f"aapt2{EXE}", "dump", "badging", apk,
    ], capture=True)
    package = config["android"]["package"]
    if (f"package: name='{package}'" not in info or f"versionName='{config['version']}'" not in info
            or f"launchable-activity: name='{package}.MainActivity'" not in info
            or "application-debuggable" in info):
        raise RuntimeError("Unexpected app identifier, version, launch activity or debug setting.")
    manifest = run("Checking Android backup, layout and local reminders", [
        tools / f"aapt2{EXE}", "dump", "xmltree", "--file", "AndroidManifest.xml", apk,
    ], capture=True)
    if config["android"].get("allowBackup") is False and not re.search(r":allowBackup\([^)]+\)=false", manifest):
        raise RuntimeError("Expected Android backup to be disabled.")
    if "./tools/android/withExplicitDirection.cjs" in config.get("plugins", ()) and not re.search(
        r":supportsRtl\([^)]+\)=false", manifest
    ):
        raise RuntimeError("Android automatic RTL mirroring must be disabled for explicit layout.")
    permissions = sorted(set(re.findall(r"uses-permission(?:-sdk-\d+)?: name='([^']+)'", info)))
    validate_permissions(config, set(permissions))
    validate_reminders(config, manifest)
    if "expo.modules.updates.EXPO_UPDATE_URL" in manifest:
        raise RuntimeError("Local test APK must not connect to an OTA channel.")
    if "uses-feature-not-required: name='android.hardware.microphone'" not in info:
        raise RuntimeError("The microphone must remain optional for devices without audio input.")
    with zipfile.ZipFile(apk) as archive:
        names = set(archive.namelist())
        if "classes.dex" not in names or "assets/index.android.bundle" not in names:
            raise RuntimeError("APK is missing a native entry point or embedded JS bundle.")
        with archive.open("assets/index.android.bundle") as bundle:
            if bundle.read(8) != bytes.fromhex("c61fbc03c103191f"):
                raise RuntimeError("Expected a standalone Hermes bytecode bundle.")
            if b"AwtadInkHost" not in bundle.read():
                raise RuntimeError("The embedded app does not include the Android handwriting view.")
        if not any(b"AwtadInkHost" in archive.read(name) for name in names
                   if re.fullmatch(r"classes\d*\.dex", name)):
            raise RuntimeError("Android handwriting support is missing from the compiled native code.")
        abis = sorted({path.split("/")[1] for path in names if path.startswith("lib/")})
        if not abis or (expected and set(expected) != set(abis)):
            raise RuntimeError(f"Unexpected native architectures. Found {abis}, expected {expected}")
        for abi in abis:
            for lib in ("libreactnative.so", "libhermes.so", "libexpo-modules-core.so"):
                if f"lib/{abi}/{lib}" not in names:
                    raise RuntimeError(f"Missing native library for {abi}: {lib}")
        for name in names:
            if name.startswith(("lib/arm64-v8a/", "lib/x86_64/")) and name.endswith(".so"):
                check_load_alignment(archive, name)
        bundle_size = archive.getinfo("assets/index.android.bundle").file_size
    return {
        "package": package, "version": config["version"], "sha256": sha256(apk),
        "certificateSha256": signer.group(1),
        "bytes": apk.stat().st_size, "hermesBundleBytes": bundle_size,
        "abis": abis, "permissions": permissions,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sdk", type=Path, help="Use this Android SDK instead of auto-detection")
    parser.add_argument("--verify", type=Path, help="Check an existing APK instead of building")
    parser.add_argument("--check", action="store_true", help="Check prerequisites only")
    parser.add_argument("--offline", action="store_true", help="Reuse previously cached dependencies")
    parser.add_argument("--abis", default=",".join(DEFAULT_ABIS), help="Comma-separated ABI list")
    parser.add_argument("--workers", type=int, choices=range(1, 9), default=3)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--api-origin", help="Explicit HTTPS origin for a connected test build")
    args = parser.parse_args()
    abis = tuple(args.abis.split(","))
    if set(abis) - set((*DEFAULT_ABIS, "x86")):
        parser.error("Unsupported Android ABI")
    # This tool signs only local embedded builds. EAS profiles are built separately.
    for key in ("AWTAD_EAS_PROJECT_ID", "AWTAD_OTA_CHANNEL", "AWTAD_GOOGLE_SERVICES_JSON",
                "EAS_BUILD_PROFILE", "EAS_BUILD", "AWTAD_WEB_RELEASE", "EXPO_NO_CLIENT_ENV_VARS",
                "EXPO_PUBLIC_AWTAD_API"):
        ENV.pop(key, None)
    if args.api_origin:
        try:
            addr = urlsplit(args.api_origin)
            if (addr.scheme != "https" or not addr.hostname or addr.username is not None
                    or addr.password is not None or addr.query or addr.fragment or addr.port == 0
                    or addr.path not in ("", "/") or re.search(r"[\s\\?#]", args.api_origin)):
                raise ValueError
        except ValueError:
            parser.error("--api-origin needs an HTTPS origin without credentials, query or path")
        ENV["EXPO_PUBLIC_AWTAD_API"] = args.api_origin.rstrip("/")
    if not args.output:
        args.output = ARTIFACT.with_name("Awtad-connected-test.apk") if args.api_origin else ARTIFACT
    if args.output.suffix.lower() != ".apk":
        parser.error("--output must be an APK file")
    output = args.output.resolve()
    if args.api_origin and any(path.name.casefold() == provenance.DEMO.casefold() for path in (args.output, output)):
        parser.error("Awtad-demo.apk is reserved for a disconnected build. Choose another --output.")
    LOG.parent.mkdir(parents=True, exist_ok=True)
    note(f"Log: {LOG}")
    build_tools = setup(args.sdk, verify_only=bool(args.verify))
    if args.check:
        run("Checking Node", [executable("node"), "--version"])
        executable("npm.cmd" if WINDOWS else "npm")
        return
    if args.offline:
        ENV["EXPO_OFFLINE"] = "1"
    if args.verify:
        result = verify(args.verify.resolve(), build_tools, ())
        if args.verify.name.casefold() == provenance.DEMO.casefold():
            provenance.verify_demo_apk(ROOT, args.verify, args.verify.read_bytes())
    else:
        android = stage(args.offline)
        apk = assemble(android, abis, args.workers, args.offline)
        result = verify(apk, build_tools, abis)
        output.parent.mkdir(parents=True, exist_ok=True)
        pending = output.with_suffix(".apk.pending")
        shutil.copyfile(apk, pending)
        if sha256(pending) != result["sha256"]:
            raise RuntimeError("APK copy failed verification.")
        record = provenance.verified_record(ROOT, pending.read_bytes(), connected=bool(args.api_origin))
        pending.replace(output)
        provenance.sidecar(output).write_bytes(record)
        output.with_suffix(".apk.sha256").write_text(
            f"{result['sha256']}  {output.name}\n", encoding="utf-8", newline="\n"
        )
        note(f"Verified {'connected test build' if args.api_origin else 'local demo'}: {output}")
    note(json.dumps(result, indent=2))


if __name__ == "__main__":
    try:
        main()
    except (ValueError, RuntimeError, OSError, zipfile.BadZipFile) as error:
        print(error, file=sys.stderr)
        sys.exit(1)
