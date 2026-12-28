# Awtad web release

Use Node 26 and the project's installed dependencies. `npm run build:web` exports the Expo SDK 54 web app from `index.ts`, packages its relative assets and PWA, then verifies the API in the packaged client. Use the explicit mode in CI so a missing setting or a leftover school origin fails the build. Stop on any error.

### Local demo

Run in Windows Command Prompt. This clears the school origin for the current shell.

```bat
cd /d "C:\path\to\awtad-academy"
set "EXPO_PUBLIC_AWTAD_API=" && npm run build:web -- --demo
```

### Connected school

Replace the synthetic origin with the school [service](server.md) origin. Use HTTPS without credentials, an API path, a query or a fragment. The client adds `/api/`. HTTP is accepted only for local tests on `localhost`, `127.0.0.1` or `[::1]`. Configure the exact frontend origin in the service's `AWTAD_ORIGINS`.

```bat
cd /d "C:\path\to\awtad-academy"
set "EXPO_PUBLIC_AWTAD_API=https://school-api.invalid" && npm run build:web -- --connected
```

The origin is public and compiled into the app. Rebuild to switch schools or return to demo mode. [Optional Google sign-in](google-login.md) and [email codes](server.md#mail) are off by default. The connected login page reads the service's `GET /api/health` flags for the family role. The browser receives the public Google client ID only after the guardian opts in. [Gmail sending](google-setup.ar.md) is a separate server option. Keep school credentials and all mail settings out of the web build. See the [Arabic handoff checklist](connections.ar.md).

If the family sign-in page cannot load the available methods, restore connectivity and select **Check sign-in options again**. The open page also rechecks on the browser's online event. This refresh reads only the public health flags. It never resubmits a password, Google credential or email code request.

Without a mode flag, the command selects connected when `EXPO_PUBLIC_AWTAD_API` is set to a valid origin and demo when it is absent or empty. Release builds read the process environment only. If a production dotenv file, `.env.local` or `.env` exists and the origin is missing, choose `--demo` explicitly or supply the origin through the shell or deployment environment. Invalid values fail before Expo starts.

### Release output

Each export uses a fresh private Metro cache under `.work\web-release`. The command reports the mode and the Expo log path. It checks the inlined client value, including the empty demo value, before replacing `dist`. If the client initialization or Expo's output changes, review the check in `tools/web/build.mjs` and its tests. An old `dist` can remain after a failed build. Publish only after the command succeeds and reports the expected mode.

Publish the complete resulting `dist` folder together, including `_expo`, `assets`, `manifest.webmanifest`, the icons and `awtad-sw.js`. Keep `.work` private. To put the demo online, upload the contents of `dist` to any static HTTPS host.

### Preview on this computer

`localhost` counts as a secure address, so the installed app and offline use work there too. Any static file server that sends `.js` files as JavaScript will do. This example uses Python and keeps the dated folder name that the [installed demo check](installed.md) expects. Use the current date.

```bat
cd /d "C:\path\to\awtad-academy"
xcopy /E /I /Y dist ".work\site\2026-12-29-awtad"
cd /d "C:\path\to\awtad-academy"
python -m http.server 4700 --bind 127.0.0.1 --directory ".work\site"
```

On macOS or Linux, run `mkdir -p .work/site && cp -R dist .work/site/2026-12-29-awtad`, then the same Python command with `.work/site`. Copy into a new or empty folder so files from an earlier build are not mixed in.

Open `http://127.0.0.1:4700/2026-12-29-awtad/index.html`. Press Ctrl+C in that window to stop the server.

Open the index URL or a directory URL ending in `/`. Any number of parent directories is fine. Use a dedicated directory per installation. Reusing that URL updates the same installation. A different directory has its own install identity, worker and cache. Browser storage such as localStorage is still shared across the origin. Use demo data only on a shared host.

## Packaging and updates

- The release command runs the packager once on a fresh export. It checks the app title, Metro metadata, entry script and output location before writing. Generated files from an earlier run or a conflicting worker cause an error.
- HTML, Metro asset strings, split scripts and CSS font paths resolve under the published directory. The page uses Arabic language metadata and an unrestricted safe-area viewport. React Native Web controls UI direction. Manifest text direction applies only to install metadata.
- Some static hosts rewrite links that begin with `./` or skip `node_modules` directories. Before hashing the release, the packager emits those links in their final relative form and moves referenced dependency assets into `assets/pkg-<directory hash>/`. The four Arabic font files retain their original names and bytes. Use the [installed demo check](installed.md) with the local URL to verify the served copy.
- The browser derives the manifest ID from the resolved `./index.html` start URL. An explicit `id` of `./` resolves to the origin root in Chromium. The manifest links the 192 and 512 pixel PNGs from `assets`. Expo generates the favicon from the configured app asset.
- Installation and offline use require a secure context, normally HTTPS or localhost. Plain LAN HTTP can display the app online. The host must serve the worker as JavaScript and preserve static file bytes. No routing rewrites or custom server are required.
- Publish the complete release at the same URL. Let browsers revalidate `awtad-sw.js` and `index.html`. Do not edit packaged files or allow the host to rewrite them. The revision includes the file hashes, page, startup script and worker code. If the host sets a Content Security Policy, allow the packaged inline startup script by its exact hash for each build, along with the same-origin app script and worker. The startup script starts the Metro entry.
- On first use, load the page online and allow the worker to finish installation. The [worker](../tools/web/worker.js) downloads the entire static inventory in one batch with SHA-256 integrity checks. A missing or mismatched file leaves the previous worker in place. The [startup script](../src/updates/startup.js) respects an unrelated worker registration at the same scope.
- **A returning online page waits up to two seconds for an update before starting the app.** The worker serves the cached document. If a newer release finishes verification and takes control in time, the document reloads once and runs only the new entry. The guard uses session storage scoped to this tab and installation. If session storage is unavailable or the check takes longer, the saved release starts. An offline opening starts immediately. An older installation without this startup code may need one extra opening to pick it up.
- Use the exact directory or `index.html` URL. Fragments such as `index.html#today` and `#learning` survive a switch. Query strings on the page bypass the cached navigation and automatic switch. The worker tries the active release, a saved working release and then the network on a miss. Static assets require exact cache matches including version parameters.
- **Settings → App updates → Check for updates** starts a manual check. A late download, manual check or activation from another tab leaves the current app running. When the update is ready, save your work and reload or reopen the page.
- Activation keeps at most one earlier release in this scope whose React root mounted successfully. Each mounted cache has a local `.awtad-mounted` timestamp alongside its static files. If a new bundle fails before its first mount, the startup notice can offer **Open previous version** when that backup exists. A later in-app error does not trigger this recovery.
- The worker bypasses API calls, audio, range requests, authorization headers and writes. It never adds runtime network responses or school records to its cache. The demo can use locally stored sample data offline. Connected sign-in, reading or saving school records, external links and streaming need connectivity. No offline queue sends missed edits to the school.

See the [Arabic update guide](updates.ar.md) for web, native EAS and standalone file behavior.

## Isolated checks without a server

```bat
cd /d "C:\path\to\awtad-academy"
node tools/web/build.test.mjs
cd /d "C:\path\to\awtad-academy"
node tools/web/package.test.mjs
cd /d "C:\path\to\awtad-academy"
node --test src/updates/startup.test.mjs
```

The build tests substitute synthetic Metro output and run the real packager. They cover mode and school changes, stale transforms, process failures and Windows path handling. The packaging tests check local URLs, split bundles, CSS fonts, exclusions, versioning, the standalone HTML file and failure before writes. They print a packaged Arabic font fixture path. The startup tests control the clock and worker response to verify the two-second limit, loop prevention and immediate offline launch. The [installed demo guide](installed.md) also describes the local Chromium rollout check.

To exercise the current demo in a mobile-sized, headless Playwright Chromium session, run the isolated build below. `--dist` accepts a project-relative `dist` under `.work/web-release`. Use a separate subdirectory for each test that needs to keep its output. See [connected QA](connected-qa.md) for the synthetic school test.

```bat
cd /d "C:\path\to\awtad-academy"
set "EXPO_PUBLIC_AWTAD_API=" && npm run build:web -- --demo --dist .work/web-release/dist && node tools/web/smoke.mjs
```

The smoke script accepts the printed fixture directory as an optional argument. It uses the shared web harness, including automatic discovery of a cached Playwright headless shell on Windows. To choose a specific binary, set `AWTAD_CHROMIUM_PATH` to the full path of an installed Playwright headless shell executable. It routes requests to local files under a nested URL with Arabic characters and a space, blocks external requests, checks Chromium's parsed manifest, and exercises the generated worker handlers with native Cache Storage. The test simulates registration, lifecycle events and navigation connectivity.

## Published guide and demo

This check needs the app and the [illustrated guide](../tools/guide/README.md) side by side under the same date. Follow the guide's steps to copy it into `.work\site`, keep the local server above running, then use a second Command Prompt window with Node 26. Use the same date as the folders.

```bat
cd /d "C:\path\to\awtad-academy"
node tools/web/delivery.mjs "http://127.0.0.1:4700/2026-12-29-awtad/index.html"
```

The [delivery check](../tools/web/delivery.mjs) requires the matching local `dist`, `artifacts/guide` and original `artifacts/Awtad-demo.apk.sha256`. It accepts the same loopback addresses as the [installed demo check](installed.md). It compares the served files with the local release, checks the APK header and checksum, then runs Chromium against the verified bytes. At widths of 320, 390 and 1366 pixels, it checks the account tabs, the link to the teacher's report walkthrough, the download links and the route from the guide through the family account to the Quran reader and back. Only synthetic data in fresh browser contexts is used.

The script never installs the APK or accesses the system clipboard. It starts no server. Its `--design` option needs separate review files that are not part of this repository, so leave it out. Run the [service worker and offline checks](installed.md) separately.

## Final checks on the published site

1. Open the published URL at phone width. Check the Arabic title, layout, zoom, icons and fonts. Verify that the script, font and image requests stay under the published directory and return the expected content.
2. On HTTPS or `localhost`, check the manifest start URL, scope and icons. Confirm the active worker URL ends in `/awtad-sw.js` in that same directory. Check that the worker controls the page after reloading. Verify the static inventory and the local mount timestamp.
3. Once installation is complete, switch offline and reopen the exact index URL. Verify that the demo shell and fonts render. Restore connectivity. With a new release at the same URL, confirm the update becomes ready without interrupting the open page. Reload, compare the version in Settings and check that the previous working cache remains available.
4. On a phone with HTTPS, use the browser's install or Add to Home Screen action and confirm the standalone launch opens this app. A plain HTTP link from a phone cannot validate offline installation.
