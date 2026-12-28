# Connected web integration test

Use Node 26, the installed project dependencies and a locally installed Playwright Chromium headless shell. The shared web harness looks in the Playwright cache on Windows. `AWTAD_CHROMIUM_PATH` can point to a local headless shell executable. No browser installation, account setup or school configuration is needed during the run.

Run from Windows Command Prompt. Allow enough memory for Metro, Chromium and the server's password checks. The export and packaging finish before the test starts the API or browser.

```bat
cd /d "C:\path\to\awtad-academy"
node tools/web/connected.mjs
```

The script uses one Metro worker, disables Expo networking, telemetry and dotenv loading, and sets `EXPO_PUBLIC_AWTAD_API=https://school-api.invalid` for the export. It packages the result with `tools/web/package.mjs` in `.work/web-release/connected-qa/dist`. Build logs are in `.work/connected-qa/export.log` and `.work/connected-qa/package.log`. The normal release directory stays untouched. Keep this test export private and local.

Metro can reuse a cached client module from a demo export and omit the connected API origin. The script gives Metro a separate cache under `.work/connected-qa/tmp` and checks the packaged entry script for the synthetic API origin before starting the browser.

To rerun the UI checks against that same packaged bundle after editing the test, use the following command. Run the full command above after changes to the app or its packaging.

```bat
cd /d "C:\path\to\awtad-academy"
node tools/web/connected.mjs --reuse
```

## What a pass covers

1. The connected visitor sees the sign-in form. A wrong password returns HTTP 401, shows an error and creates no session. A valid family login sees only the linked students.
2. In a second browser context, an assigned teacher publishes a reading to the selected child's empty plan. The family uses **Refresh records**, sees the teacher's note and marks the same task done. SQLite and the teacher's refreshed progress both show completion.
3. The family submits a support question. The teacher cannot see it. After teacher sign-out, a coordinator uses the same staff browser context to review and answer the question. The family refreshes again, opens the reply and sees that cancellation is unavailable.
4. Each role has its own services. Every sign-out removes that account's server session. Browser Back and reload show the visitor page without private records. The test checks browser storage while signed in and after sign-out.

The command exits nonzero on a failed check. A passing run ends with `Connected QA passed with no unexpected requests`.

## Isolation

The test uses only the synthetic students and staff from `createSeed()`. The remaining collections start empty. `server/testing.ts` provisions temporary credentials, opens an in-memory SQLite database and binds the real API to an ephemeral port on IPv4 loopback. No school database, email gateway or Google sign-in provider is configured.

Headless Chromium uses fresh contexts with service workers blocked. Playwright intercepts requests before navigation. It serves the synthetic app origin from the packaged files and forwards only the expected API paths to the sandbox, with redirects disabled. Other requests and WebSockets fail the test. The browser and sandbox close on success or failure.

The test verifies the server's allowed-origin and no-store headers on API responses. Chromium interception can answer CORS preflights itself. Deployed TLS, proxy and preflight behavior, native secure storage and offline worker behavior are outside this test.
