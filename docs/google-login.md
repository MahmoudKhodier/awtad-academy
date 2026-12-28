# Optional Google guardian sign-in

Google sign-in is off by default. It is available on the connected school's **web** login page only. The demo and native app never load Google Identity Services. Native users can open the connected site in a browser or use a password or enabled [email code](server.md#mail) in the app. A browser sign-in stays in that browser. The flow has no client secret, native callback or WebView. It requests no Gmail permission. [Sending academy mail](google-setup.ar.md) is an independent server option with a separate client.

## School setup

1. Follow [the service setup](server.md) to provision a guardian and verify each linked child. Independently confirm guardian identity and mailbox control. Use the same local `email PARENT_ID` administration command as email OTP. It takes the verified address via the hidden prompt or protected stdin. The mail gateway can remain off.
2. Use a school-controlled Google OAuth client of type **Web application**. Register each exact school frontend origin as an authorized JavaScript origin. Use HTTPS in production. Only enable this integration after approving Google's sign-in script and the disclosure of the chosen Google identity to the school.
3. Configure the server settings below and restart the service. The public client ID is returned for each attempt. The sign-in client secret is unused. Keep it out of both the app and the service. The app's existing `EXPO_PUBLIC_AWTAD_API` must point to the school service.
4. Check that `GET /api/health` includes `googleLogin: true`. This flag reflects local configuration only. Health does not contact Google. To disable sign-in, unset the flag and restart. Existing school sessions follow normal expiry and revocation rules.

| Server setting | Value |
| --- | --- |
| `AWTAD_GOOGLE_LOGIN` | Only `1` opts in. |
| `AWTAD_GOOGLE_CLIENT_ID` | One web client ID ending in `.apps.googleusercontent.com`. A missing ID leaves Google disabled. A malformed ID with the flag on prevents startup. |
| `AWTAD_ORIGINS` | The existing comma-separated list of exact allowed browser origins. An empty list leaves Google disabled. Forward the browser's Origin header through the trusted proxy. |

The guardian must choose the Gmail or Google Workspace address currently verified for the family account. Google may have verified a third-party mailbox only when the Google account was created. Those guardians can use the school's password or email OTP flow. Recheck eligibility when an organization reassigns an address. A [verified email change](guardians.md) replaces the login address after checking both mailboxes. The local `remove-email PARENT_ID` command withdraws the address for both methods. Both operations revoke school sessions.

## Browser and API

The guardian enters one linked **student** code and explicitly loads Google sign-in. The app loads the official button from `https://accounts.google.com/gsi/client` after the school returns a challenge. It uses a popup with automatic sign-in disabled. Only the public client ID and random nonce go into the Google sign-in configuration. The student code and independent challenge handle stay between the app and school. Changing the form or leaving the page discards the pending callback.

| JSON POST | Input | Success |
| --- | --- | --- |
| `/api/google/challenge` | `{code}` | `{clientId, nonce, challenge}` for every valid code format, with no account lookup |
| `/api/google/verify` | `{challenge, credential}` where credential is the Google ID token | The usual `{token, actor, data}` school login response |

Both requests require the same allowed web origin. Each attempt expires after five minutes or a service restart. The service consumes the handle before asynchronous verification, including failed attempts. It allows 30 starts and 30 verifications per IP in five minutes, 12 verified attempts per address in ten minutes and up to 2,048 pending attempts per process.

The server uses `jose` to verify RS256 signatures against Google's rotating keys at `https://www.googleapis.com/oauth2/v3/certs`. It accepts only Google's issuers, the exact single school client ID as audience and matching authorized party when present. It checks the subject, issuance time, expiry, nonce, verified email and Gmail or signed hosted-domain claim. In a transaction it matches the address against the current guardian mapping, the enabled parent account and a currently linked student's school-wide unique code. A guardian mapping change during the attempt requires a new challenge. Success grants the account's normal existing scope. Registration, student profile email and the guardian password-login code cannot grant access. No account or relationship is created.

Allow the browser's [Google Identity Services resources and popup](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid) in the school's security policy. The server needs outbound HTTPS to the fixed public key endpoint for real sign-in. Keep request and response bodies, credentials and authorization headers out of proxy, analytics and application logs. The school does not persist the Google sign-in ID token. Audit entries record only the school account ID on success and generic event information. Sign-out ends the school session. It leaves the Google account signed in to the browser.

## Offline checks

For setup, a separately authorized live check and handoff, see the [Arabic Google guide](google-setup.ar.md) and [developer checklist](connections.ar.md).

These tests use an in-memory school, loopback HTTP, an ephemeral signing key and an injected local public key set. The client test uses a synthetic button. No browser, live identity, Google request or real credential is needed.

```bat
cd /d "C:\path\to\awtad-academy"
node --import tsx --test --test-concurrency=1 server/google.test.ts server/google-client.test.ts
```
