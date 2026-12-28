# Installed web demo check

Use this after serving the packaged Expo **demo** with the [local preview steps](web.md#preview-on-this-computer). Keep the matching **dist** folder in the project. The check uses Node 26, the project dependencies and Playwright Chromium from the [web harness](../tools/web/harness.mjs). It starts no build or server.

In Windows Command Prompt, keep the preview server running in its own window and use the date of the folder you served.

~~~bat
cd /d "C:\path\to\awtad-academy"
node tools/web/installed.mjs "http://127.0.0.1:4700/2026-12-29-awtad/index.html"
~~~

Use HTTP on **127.0.0.1** or **localhost**, port **4700**, with the exact path `/YYYY-MM-DD-awtad/index.html` or `/YYYY-MM-DD-awtad-v2/index.html`. Use a real calendar date. Omit credentials, query strings and fragments. Other addresses are intentionally excluded.

## What the check verifies

1. The [script](../tools/web/installed.mjs) checks the packaged client for demo mode and reads the release and file hashes from the [generated worker](../tools/web/package.mjs). It launches one hidden Chromium browser with a fresh, temporary context. Online requests are limited to GETs for that directory's worker and listed files. Redirects are rejected. The test compares the actual HTTP response bytes to the release before using them.
2. Chromium registers and activates the worker at the dated directory. The test checks the controlling script, the single registration, and every cached URL and SHA-256 digest, including version parameters, icons and fonts.
3. The context goes offline and stays offline. The home page reloads under worker control. A second page opens directly in the Mushaf, loads all four Arabic font faces and checks Al-Mulk 67:1 and the Al-Muyassar explanations for 67:1 and 67:2. It bookmarks the second ayah, completes the five-ayah reading and reloads to check the saved position, mark and progress.
4. Both pages open Younes's weekly plan with the same reading activity and five pending tasks. The clock is fixed at 09:00 Cairo time on 12 December 2026. The first page completes the memorization task. The second attempts the listening task from its older view. It must show the conflict warning and **مراجعة التحديث**. The test checks that review and another offline reload show only the first edit, with no extra IndexedDB revision. It rechecks the complete cache after these edits.

## Results and limits

Success ends with **Installed demo checks passed**. A failure exits nonzero. Check **.work/installed/run.log** for timestamped checkpoints and errors. Each run uses a new browser context and discards its demo data on exit. The check does not use a personal browser profile, sign in, follow commentary links, stream audio, change the PC's connectivity or write to the served folder.

If the worker or a file differs from **dist**, check that the served copy came from the same [packaged demo release](web.md) and that the whole folder was copied. A current package uses relative HTML links without a leading `./` and lists its four fonts under `assets/pkg-…/` in the worker. If the worker still references `assets/node_modules/`, rebuild the demo and publish the complete folder again. Editing published links by hand invalidates the hashes.

A visible home page alone cannot confirm a working installation. This check covers the service worker and offline app in Chromium. Standalone installation from a phone's home screen needs a separate device check.

## Verify updates across releases

The published demo check above uses one release. To exercise the update path separately, run the [rollout fixture](../tools/web/ota-check.mjs) from Windows Command Prompt with the same Chromium setup.

```bat
cd /d "C:\path\to\awtad-academy"
npm run test:ota
```

The fixture uses synthetic files on a temporary loopback port in a fresh browser context. It checks that a fast update runs on the first opening without executing the old bundle, retains the nested installation path and fragment, and switches automatically at most once. A delayed update lets the previous release open after two seconds, preserves an edit and takes effect on the next offline opening. It also checks manual downloads, a second tab with a draft, rejection of corrupted files, recovery after a startup crash and a subsequent working release. It leaves the served copy and `dist` untouched.
