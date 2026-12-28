# Awtad quickstart

The Arabic guide covers the four bilingual demo accounts, visitor access and the [update limits](../../docs/updates.ar.md) of each release. Run the generator from Windows Command Prompt with Node 26 and the project's installed dependencies. It reads the finished demo APK and its adjacent SHA-256 file. Building the app and serving the guide are separate steps.

```bat
cd /d "C:\path\to\awtad-academy"
node tools\guide\build.mjs
```

The generator checks the four masked v2 illustrations in `tools/guide/images` before embedding them. A fresh checkout needs no screenshot directory. The output goes to `artifacts/guide`. The app and design links default to sibling folders named `YYYY-MM-DD-awtad` and `YYYY-MM-DD-awtad-design`, using the build computer's local date. The design review is a separate page that is not part of this repository, so its links work only if you publish one there. Rebuild when the release or either path changes.

For a downloadable desktop copy, first build the packaged demo in `dist`. With Python 3 available, use the following command.

```bat
cd /d "C:\path\to\awtad-academy"
node tools\guide\build.mjs --desktop
```

This generates a one-file ZIP directly from the [offline demo generator](../web/portable.mjs). Future builds of the same guide directory refresh that ZIP. A connected client, changed offline asset or missing Python runtime stops the build before publishing. Only the standalone HTML file goes inside the ZIP. The school data templates and project source stay outside the guide.

The [developer release](../handover/README.md) uses the internal `--handover` flag in a temporary checkout. It rebuilds the online desktop guide for comparison and returns a second HTML page on stdout. The offline edition keeps the same four illustrations, replaces account links with the names of the controls, and points only to sections and files beside the page. The publishable guide directory keeps the online edition.

## Choosing the links and verifying the captures

Supply the app path, and the design path if you have one, when the folders have different dates or names. Replace the example paths with the actual folder names. Include `--shots` only when you have the reviewed set of synthetic Arabic captures, which is kept out of version control.

```bat
cd /d "C:\path\to\awtad-academy"
node tools\guide\build.mjs --desktop --shots "C:\path\to\captures" --app "../awtad/index.html" --design "../awtad-design/index.html" --apk "artifacts\Awtad-demo.apk"
```

- File paths may be absolute or project-relative. The APK must be named `Awtad-demo.apk`. The generator checks its bytes against `Awtad-demo.apk.sha256` from the Android build. Signing checks belong to the Android build.
- Both links accept sibling paths beginning with `../`, child paths, root-relative paths and full HTTP(S) URLs ending in `/index.html`. The generator drops the origin from a full URL so the guide works on both PC and phone. Use the same host for all the pages and omit query strings and fragments. The generator appends `#login` to the account picker links. When only `--app` is set, it adds `-design` to the app folder name to derive the design path.
- The optional capture directory must contain `public-login.png`, `learning-reader.png`, `staff-teacher.png` and `staff-requests.png`. A missing or changed frame stops the build. The generator also compares each newly masked crop with its reviewed WebP before writing any output.
- The crops exclude account codes. Opaque masks cover the reciter’s name, student names, request timestamp and free text before lossless WebP encoding. When a layout changes, inspect the synthetic source, update the digest and crop in [crops.mjs](crops.mjs) and adjust the masks relative to the crop’s top left. Use its `reviewedCrop` function to create a local preview. Inspect each preview for names, codes, private text and clipped controls. Replace only the approved masked WebP under `images` and update its `reviewed` digest in [build.mjs](build.mjs). Keep the full PNGs out of version control.
- The guide in `artifacts\guide` includes the HTML with embedded fonts and images, the font license, the APK and its checksum. A desktop build also includes `Awtad-PC.zip`. Unexpected entries stop generation so the publishing step cannot silently include private files.

## Testing and publishing

The guide tests use a synthetic APK and an isolated copy of the generator.

```bat
cd /d "C:\path\to\awtad-academy"
node --import tsx --test tools\guide\build.test.mjs
```

To read the guide on this computer, serve its folder and open <http://127.0.0.1:4700/>. Press Ctrl+C to stop the server.

```bat
cd /d "C:\path\to\awtad-academy"
python -m http.server 4700 --bind 127.0.0.1 --directory "artifacts\guide"
```

The links to the app need the demo beside the guide. Build the guide on the day you serve it, or pass the matching `--app` path. [Copy the demo](../../docs/web.md#preview-on-this-computer) first, then the guide under the same date, and serve both.

```bat
cd /d "C:\path\to\awtad-academy"
xcopy /E /I /Y artifacts\guide ".work\site\2026-12-29-awtad-guide"
cd /d "C:\path\to\awtad-academy"
python -m http.server 4700 --bind 127.0.0.1 --directory ".work\site"
```

Open `http://127.0.0.1:4700/2026-12-29-awtad-guide/index.html`. To publish, upload the same two folders side by side to any static HTTPS host. Then follow the [delivery checklist](../../docs/web.md#published-guide-and-demo). The automated check expects the app and guide folders to share a date.
