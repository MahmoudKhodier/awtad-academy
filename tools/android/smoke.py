"""Cold-launch the demo on a project-private, headless Android virtual device."""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import re
import socket
import subprocess
import sys
import time
from xml.etree import ElementTree as ET


ROOT = Path(__file__).resolve().parents[2]
WORK = ROOT / ".work" / "android-build" / "smoke"
AVD_NAME = "AwtadSmoke"
AVD_RAM_MIB = 1536
EXE = ".exe" if os.name == "nt" else ""
HIDDEN = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0


def free_port(first: int, last: int, pair: bool = False) -> int:
    """Reserve only ports outside ADB's automatic emulator scan range."""
    for port in range(first, last, 2):
        try:
            with socket.socket() as one, socket.socket() as two:
                one.bind(("127.0.0.1", port))
                if pair:
                    two.bind(("127.0.0.1", port + 1))
                return port
        except OSError:
            pass
    raise RuntimeError("No free localhost port for the private emulator.")


class Device:
    def __init__(self, sdk: Path, image: Path, output: Path):
        self.output = output
        self.sdk = sdk
        self.adb = sdk / "platform-tools" / f"adb{EXE}"
        self.emulator = sdk / "emulator" / f"emulator{EXE}"
        if not all(p.is_file() for p in [self.adb, self.emulator, image / "system.img"]):
            raise RuntimeError("Missing Android Emulator, platform-tools or x86_64 image.")
        self.port = free_port(5720, 5820, pair=True)
        self.server = free_port(15860, 15960)
        self.serial = f"emulator-{self.port}"
        self.process = None
        self.server_process = None
        home = WORK / "home"
        android = home / ".android"
        avd_home = android / "avd"
        self.avd = avd_home / f"{AVD_NAME}.avd"
        self.avd.mkdir(parents=True, exist_ok=True)
        self.env = os.environ.copy()
        for k in ("ANDROID_SERIAL", "ADB_SERVER_SOCKET", "ADB_VENDOR_KEYS", "ANDROID_ADB_SERVER_ADDRESS"):
            self.env.pop(k, None)
        self.env.update({
            "ANDROID_HOME": str(sdk), "ANDROID_SDK_ROOT": str(sdk),
            "ANDROID_EMULATOR_HOME": str(android), "ANDROID_SDK_HOME": str(home),
            "ANDROID_USER_HOME": str(android), "ANDROID_AVD_HOME": str(avd_home),
            "HOME": str(home), "USERPROFILE": str(home),
            "ANDROID_ADB_SERVER_PORT": str(self.server), "ADB_LOCAL_TRANSPORT_MAX_PORT": "5553",
            "ADB_MDNS_AUTO_CONNECT": "none", "PATH": str(self.adb.parent) + os.pathsep + self.env["PATH"],
        })
        target = image.parent.parent.name
        (avd_home / f"{AVD_NAME}.ini").write_text(
            f"avd.ini.encoding=UTF-8\npath={self.avd}\ntarget={target}\n", encoding="utf-8"
        )
        options = {
            "AvdId": AVD_NAME, "avd.ini.displayname": AVD_NAME, "avd.ini.encoding": "UTF-8",
            "abi.type": "x86_64", "hw.cpu.arch": "x86_64", "hw.cpu.ncore": "2",
            "hw.gpu.enabled": "yes", "hw.gpu.mode": "software", "hw.ramSize": str(AVD_RAM_MIB),
            "hw.lcd.width": "720", "hw.lcd.height": "1440", "hw.lcd.density": "320",
            "hw.keyboard": "no", "hw.mainKeys": "no", "hw.sdCard": "no",
            "hw.camera.back": "none", "hw.camera.front": "none", "hw.audioInput": "no",
            "hw.audioOutput": "no", "hw.gps": "no", "hw.initialOrientation": "Portrait",
            "hw.device.name": "pixel_5", "hw.device.manufacturer": "Google",
            "disk.dataPartition.size": "3G", "vm.heapSize": "256",
            "skin.dynamic": "yes", "skin.name": "720x1440", "skin.path": "_no_skin",
            "tag.id": image.parent.name,
            "PlayStore.enabled": str("playstore" in image.parent.name).lower(),
            "image.sysdir.1": image.relative_to(sdk).as_posix() + "/",
        }
        (self.avd / "config.ini").write_text(
            "".join(f"{k}={v}\n" for k, v in options.items()), encoding="utf-8"
        )
        self.log = (output / "commands.log").open("ab")

    def command(self, *args, local=False, check=True, timeout=25) -> str | bytes:
        cmd = [self.adb, "-P", self.server]
        if not local:
            cmd += ["-s", self.serial]
        cmd.extend(args)
        proc = subprocess.run(
            [str(x) for x in cmd], env=self.env, cwd=WORK, stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE, stderr=self.log, creationflags=HIDDEN,
            timeout=timeout, check=False,
        )
        if args[0] == "exec-out" and args[1] == "screencap":
            if not proc.stdout.startswith(b"\x89PNG\r\n\x1a\n"):
                raise RuntimeError("Could not capture Android screen.")
            return proc.stdout
        self.log.write(proc.stdout)
        self.log.flush()
        if check and proc.returncode:
            raise RuntimeError(f"Virtual device command failed: {args[0]} ({proc.returncode})")
        return proc.stdout.decode("utf-8", errors="replace").strip()

    def start(self, locale: str) -> None:
        self.server_process = subprocess.Popen(
            [self.adb, "-P", str(self.server), "--one-device", "AwtadNoUsb", "server", "nodaemon"],
            env=self.env, cwd=WORK, stdin=subprocess.DEVNULL,
            stdout=self.log, stderr=subprocess.STDOUT, creationflags=HIDDEN,
        )
        time.sleep(1)
        if self.server_process.poll() is not None:
            raise RuntimeError("Private ADB server could not start.")
        with (self.output / "emulator.log").open("wb") as emulator_log:
            self.process = subprocess.Popen([
                self.emulator, "-avd", AVD_NAME, "-ports", f"{self.port},{self.port + 1}",
                "-no-window", "-no-snapshot", "-no-boot-anim", "-no-audio", "-no-metrics",
                *(["-read-only"] if (self.avd / "userdata-qemu.img").exists() else []),
                "-no-location-ui", "-camera-back", "none", "-camera-front", "none",
                "-gpu", "software", "-cores", "2", "-memory", str(AVD_RAM_MIB), "-vsync-rate", "30",
                "-dns-server", "127.0.0.1", "-timezone", "Africa/Cairo",
            ], env=self.env, cwd=WORK, stdin=subprocess.DEVNULL,
                stdout=emulator_log, stderr=subprocess.STDOUT, creationflags=HIDDEN)
        start = time.monotonic()
        while time.monotonic() - start < 210:
            if self.process.poll() is not None:
                raise RuntimeError(f"Emulator exited. See {self.output / 'emulator.log'}")
            if self.server_process.poll() is not None:
                raise RuntimeError("Lost the private ADB server.")
            state = self.command("get-state", check=False)
            if state == "device" and self.command("shell", "getprop", "sys.boot_completed", check=False) == "1":
                break
            time.sleep(2)
        else:
            raise RuntimeError(f"Android boot timed out. See {self.output}")
        if (self.command("shell", "getprop", "ro.kernel.qemu") != "1"
                or self.command("shell", "getprop", "ro.boot.qemu.avd_name") != AVD_NAME):
            raise RuntimeError("Expected Awtad's private Android emulator.")
        self.command("shell", "cmd", "connectivity", "airplane-mode", "enable")
        self.command("shell", "svc", "wifi", "disable")
        for setting, state in [("airplane_mode_on", "1"), ("wifi_on", "0")]:
            if self.command("shell", "settings", "get", "global", setting) != state:
                raise RuntimeError("Could not establish an offline test environment.")
        self.command("shell", "input", "keyevent", "KEYCODE_WAKEUP")
        self.command("shell", "wm", "dismiss-keyguard", check=False)
        if locale:
            self.command("shell", "cmd", "locale", "set-device-locale", locale)
            time.sleep(2)
            observed = self.command("shell", "cmd", "locale", "get-device-locale")
            if locale not in observed:
                raise RuntimeError(f"Could not set requested emulator locale. Got {observed}")
        print(f"Private Android device booted after {time.monotonic() - start:.0f}s.", flush=True)

    def screenshot(self, name: str, package: str, expect: str = "") -> ET.Element:
        # On a cold Android 16 boot UiAutomation may briefly return a null root
        # while the app is already visible. Retry without reissuing any action.
        ui = None
        ready = False
        for attempt in range(8):
            if attempt:
                time.sleep(1)
            tree = self.command("exec-out", "uiautomator", "dump", "/dev/tty", check=False)
            if "<hierarchy" not in tree or "</hierarchy>" not in tree:
                continue
            xml = "<hierarchy" + tree.partition("<hierarchy")[2].partition("</hierarchy>")[0] + "</hierarchy>"
            ui = ET.fromstring(xml)
            (self.output / f"{name}.xml").write_text(xml, encoding="utf-8")
            nodes = [n for n in ui.iter("node") if n.get("package") == package]
            if nodes:
                labels = [n.get(key, "") for n in nodes for key in ("text", "content-desc")]
                if expect:
                    ready = any(expect in label for label in labels) or any(
                        n.get("resource-id") == expect for n in nodes
                    )
                else:
                    busy = any(n.get("class") == "android.widget.ProgressBar" for n in nodes)
                    ready = any(label.strip() for label in labels) and (
                        not busy or any(n.get("clickable") == "true" for n in nodes)
                    )
                if ready:
                    break
                continue
            # A heavily loaded host can delay Android's System UI during initial
            # locale setup. Wait once for that component only. App ANRs must fail.
            if attempt == 0 and any(
                n.get("package") == "android" and n.get("resource-id") == "android:id/alertTitle"
                and n.get("text", "").startswith(("System UI ", "واجهة مستخدم النظام "))
                for n in ui.iter("node")
            ) and any(n.get("resource-id") == "android:id/aerr_wait" for n in ui.iter("node")):
                (self.output / f"{name}-system-ui.xml").write_text(xml, encoding="utf-8")
                self.activate(ui, "android", "android:id/aerr_wait")
        image = self.command("exec-out", "screencap", "-p")
        (self.output / f"{name}.png").write_bytes(image)
        if ui is None:
            raise RuntimeError(f"Could not read Android UI in {name}. Inspect {name}.png and commands.log.")
        if not any(n.get("package") == package for n in ui.iter("node")):
            raise RuntimeError(f"Awtad not foregrounded. Inspect {name}.png.")
        if not ready:
            target = repr(expect) if expect else "accessible app content"
            raise RuntimeError(f"Timed out waiting for {target}. Inspect {name}.png.")
        return ui

    def activate(self, tree: ET.Element, package: str, label: str) -> None:
        """Tap the center of one unambiguous, visible and enabled app control."""
        parents = {child: parent for parent in tree.iter() for child in parent}
        candidates = set()
        for node in tree.iter("node"):
            if node.get("package") != package or not any(
                node.get(key) == label for key in ("text", "content-desc", "resource-id")
            ):
                continue
            while node in parents and node.get("clickable") != "true":
                node = parents[node]
            if node.get("enabled") == "true" and node.get("clickable") == "true":
                candidates.add(node)
        if len(candidates) != 1:
            raise RuntimeError(f"Expected one visible action for {label!r}. Found {len(candidates)}.")
        button = next(iter(candidates))
        bounds = re.fullmatch(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", button.get("bounds", ""))
        if not bounds:
            raise RuntimeError(f"Missing bounds for {label!r}.")
        left, top, right, bottom = map(int, bounds.groups())
        if left >= right or top >= bottom:
            raise RuntimeError(f"Button is not visible: {label!r}")
        self.command("shell", "input", "tap", (left + right) // 2, (top + bottom) // 2)

    def close(self) -> None:
        try:
            if self.process and self.process.poll() is None:
                try:
                    self.command("emu", "kill", check=False, timeout=5)
                    self.process.wait(timeout=25)
                except (OSError, subprocess.TimeoutExpired):
                    # emulator.exe has its own child process on Windows. Only terminate
                    # the tree we started and still own if the emulator console hung.
                    if os.name == "nt" and self.process.poll() is None:
                        subprocess.run(
                            ["taskkill.exe", "/PID", str(self.process.pid), "/T", "/F"],
                            env=self.env, cwd=WORK, stdin=subprocess.DEVNULL,
                            stdout=self.log, stderr=subprocess.STDOUT,
                            creationflags=HIDDEN, check=False, timeout=12,
                        )
                    elif self.process.poll() is None:
                        self.process.terminate()
                    self.process.wait(timeout=15)
        finally:
            try:
                if self.server_process and self.server_process.poll() is None:
                    try:
                        self.command("kill-server", local=True, check=False, timeout=6)
                        self.server_process.wait(timeout=8)
                    except (OSError, subprocess.TimeoutExpired):
                        self.server_process.terminate()
                        self.server_process.wait(timeout=8)
            finally:
                self.log.close()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apk", type=Path, default=ROOT / "artifacts/Awtad-demo.apk")
    parser.add_argument("--sdk", type=Path, default=Path(os.getenv("ANDROID_HOME") or
                        os.getenv("ANDROID_SDK_ROOT") or (Path.home() / "AppData/Local/Android/Sdk")))
    parser.add_argument("--image", default="system-images/android-36.1/google_apis_playstore/x86_64")
    parser.add_argument("--locale", choices=("ar-EG", "en-US"), default="")
    parser.add_argument("--expect", default="", help="Text or accessibility label to check on startup.")
    parser.add_argument("--visit", action="append", default=[],
                        help="Open a visible demo action by exact accessibility label. Repeat for each step.")
    parser.add_argument("--tablet", action="store_true", help="Repeat screenshot at 800 dp width.")
    args = parser.parse_args()
    apk = args.apk.resolve()
    if not apk.is_file():
        parser.error("Build the demo APK first.")
    sdk = args.sdk.resolve()
    image = (sdk / args.image).resolve()
    package = json.loads((ROOT / "app.json").read_text(encoding="utf-8-sig"))["expo"]["android"]["package"]
    if not re.fullmatch(r"[a-zA-Z0-9_.]+", package):
        parser.error("Invalid Android package name.")
    output = WORK / time.strftime("%Y%m%d-%H%M%S")
    output.mkdir(parents=True, exist_ok=False)
    print(f"Android smoke logs and captures: {output}", flush=True)
    device = Device(sdk, image, output)
    try:
        device.start(args.locale)
        if "Success" not in device.command("install", "-r", apk, timeout=120):
            raise RuntimeError("APK installation on the private AVD failed.")
        device.command("shell", "am", "force-stop", package)
        device.command("shell", "am", "start", "-W", "-n", package + "/.MainActivity", timeout=50)
        time.sleep(6)
        if not device.command("shell", "pidof", package, check=False):
            raise RuntimeError("App stopped after launch.")
        tree = device.screenshot("phone", package, args.expect or (args.visit[0] if args.visit else ""))
        installed = device.command("shell", "dumpsys", "package", package)
        runtime = ["RECORD_AUDIO"]
        if int(device.command("shell", "getprop", "ro.build.version.sdk")) >= 33:
            runtime.append("POST_NOTIFICATIONS")
        for permission in runtime:
            if not re.search(rf"android\.permission\.{permission}:\s*granted=false\b", installed):
                raise RuntimeError(f"Expected {permission} to remain ungranted after cold launch.")
        for step, label in enumerate(args.visit, 1):
            device.activate(tree, package, label)
            time.sleep(1.5)
            expected = args.visit[step] if step < len(args.visit) else ""
            tree = device.screenshot(f"step-{step:02}", package, expected)
        if args.tablet:
            device.command("shell", "wm", "density", "240")
            device.command("shell", "wm", "size", "1200x1680")
            try:
                time.sleep(3)
                device.screenshot("tablet", package)
            finally:
                device.command("shell", "wm", "size", "reset", check=False)
                device.command("shell", "wm", "density", "reset", check=False)
        print(f"PASS: cold start, accessible content and ungranted {', '.join(runtime)}.", flush=True)
    finally:
        try:
            if device.process and device.process.poll() is None and device.command("get-state", check=False) == "device":
                log = device.command("logcat", "-d", "-t", "600", "ReactNativeJS:W", "AndroidRuntime:E", "*:S", check=False)
                (output / "runtime.log").write_text(log, encoding="utf-8")
        finally:
            device.close()


if __name__ == "__main__":
    try:
        main()
    except (RuntimeError, OSError, ET.ParseError, subprocess.TimeoutExpired) as error:
        print(error, file=sys.stderr)
        sys.exit(1)
