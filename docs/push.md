# إشعارات أوتاد | Academy notifications

## للمطوّر

الإرسال متوقف افتراضيًا. لا تطلب النسخة التجريبية إذن الإشعارات ولا تتصل بمزوّد إرسال. عند الربط بالخادم، يفعّل وليّ الأمر أو المعلم الإشعارات من الإعدادات لكل جهاز على حدة. ينتهي الاشتراك عند الخروج أو انتهاء جلسة الدخول. على شاشة القفل يظهر اسم أوتاد وتنبيه عام فقط. لا تُعرض أسماء الطلاب أو الرسائل أو الدرجات.

لا تُرسل مسودات الحضور أو التقارير. يُبلّغ ولي الأمر عند النشر، ومنها الغياب المنشور، وعند تغيير الموعد أو إلغاء الحصة أو وصول رسالة. يتلقى المعلم المكلّف تنبيهًا عامًا عند الاعتذار أو طلب تعديل الموعد. لا يكشف التنبيه سبب الاعتذار أو بيانات الأسرة.

تذكير البريد اختيار مستقل للمعلم ويستمر بعد الخروج. يُرسل مرة واحدة في اليوم عند وجود حصص لم تُستكمل تقاريرها. الوقت الافتراضي 23:45 بتوقيت القاهرة. أكّد البريد خارج التطبيق أولًا ثم ضع عنوانه في ملف خاص بالخادم. لا تُفعّل عناوين ملفات الطلاب أو اختيارات التذكير القديمة أي إرسال.

## Enable only the required services

Run the existing API on Node 26 with the upgraded store, the real HTTPS app origin and a configured API build. Keep every private file outside app assets, reports, source control, public environment variables and the served directory. Restrict file permissions to the service identity. Deploy the server lockfile and install its dependencies separately.

```cmd
cd /d "C:\path\to\awtad-academy\server"
npm ci --ignore-scripts
```

No provider needs to be enabled to run tests or use the demo. Each service below requires the exact value `1` for its own switch. Misconfigured enabled providers fail startup. Restart the API after changing its environment or files.

### Browser

1. Set `AWTAD_VAPID_PRIVATE_KEY_FILE` to an absolute path for a new private file. To generate a key once on the private server, use the command below. It creates a file exclusively, never prints the private key and refuses to overwrite one. Back it up securely and retain it between deployments.

   ```cmd
   cd /d "C:\path\to\awtad-academy\server"
   node --input-type=module -e "import {generateVAPIDKeys} from 'web-push'; import {writeFileSync} from 'node:fs'; import {isAbsolute} from 'node:path'; const path=process.env.AWTAD_VAPID_PRIVATE_KEY_FILE; if(!isAbsolute(path))throw Error('Absolute path required'); writeFileSync(path,generateVAPIDKeys().privateKey,{flag:'wx',mode:0o600})"
   ```

2. Set `AWTAD_WEB_PUSH=1` and `AWTAD_VAPID_SUBJECT` to the operator's valid `mailto:` contact or public HTTPS contact URL. The server derives and returns only the public application key. After intentional key rotation, switch notifications off and on again.
3. Use the packaged HTTPS web app with the current `awtad-sw.js` active at its own folder scope. On iPhone or iPad use a supported Home Screen web app. A portable file, an unrelated scope or a device without Web Push support cannot subscribe. The settings button is the only permission prompt.
4. Allow outbound HTTPS to the supported browser push providers. The API accepts the FCM, Mozilla, Apple Web Push and Windows notification service endpoints checked in `server/pushProviders.ts`. Redirects are rejected. The worker accepts only a language selector and opens or focuses the app root. It never follows a link from a payload.

### Android and iOS

Use the release setup in [the updates guide](updates.ar.md). Set the EAS project ID on the build, supply the matching Google services file for Android, and configure the EAS project's FCM v1 or APNs delivery credentials. Enable Expo Push Security for the project. Set `AWTAD_EXPO_PUSH=1` and `AWTAD_EXPO_ACCESS_TOKEN_FILE` to a private absolute path containing the Expo access token as plain text on the API host. No server token belongs in Expo configuration.

Use an installed build on a supported device. Expo Go and unconfigured local Android builds cannot register. The remote Android channel is `awtad-updates`, independent of the existing on-device lesson and report reminders. Only the generic title, generic body, transport metadata and the constant `awtadUpdate` marker go to Expo. Device notifications have a 60-second provider TTL. Expo tickets are checked after 15 minutes if the subscription is still valid. A delayed receipt never submits another notification.

### Teacher email

* Set `AWTAD_REMINDER_EMAIL=1`. Set `AWTAD_REMINDER_EMAILS_FILE` to a private absolute path containing a JSON array of verified teacher and address pairs, for example `[["synthetic-teacher","teacher@example.test"]]`. Use distinct IDs and addresses. The setting shows only the teacher's own masked address. Removing or changing the mapping invalidates the previous consent when checked. Legacy preferences and arbitrary client-supplied addresses never authorize a send.
* Use the [Gmail adapter](google-setup.ar.md) through `configuredPush(process.env, mail.reminder)`, or provide `AWTAD_REMINDER_URL` and `AWTAD_REMINDER_KEY_FILE` for a private HTTPS gateway. The gateway accepts a Bearer-authenticated JSON POST containing `to`, `subject`, `text` and `idempotencyKey`. Deduplicate its `Idempotency-Key` header and return 2xx on acceptance. The email login switch is independent.
* Optionally set `AWTAD_REMINDER_TIME` as 24-hour `HH:mm` in Africa/Cairo. From the configured time until Cairo midnight, the worker checks today's assigned, non-cancelled lessons against the teacher work queue. An incomplete class or unpublished report qualifies. The worker rechecks the address, consent, active role and outstanding work before every attempt. Successful submissions keep one opaque deduplication key per teacher and Cairo date, including the repeated autumn hour. The email contains no names, counts, links or class details.

## Delivery and privacy

* `POST /api/push` uses the bearer session for `status`, `subscribe`, `unsubscribe` and `reminder`. A device stores only an anonymous random revocation capability for this feature. Its hash is the subscription ID. The `release` operation accepts that proof without a bearer and can only remove that subscription. It discloses no account information.
* A new login clears the previous device registration. Logout, expiry and account revocation remove session-bound subscriptions and their jobs. On a network failure, local unregistration is best effort and the anonymous proof permits another cleanup attempt at the next login. A push already accepted by a provider can still arrive. The device cannot recall an email. The separate teacher email setting persists across sign-outs until disabled.
* A save and its jobs share a SQLite transaction. Only the linked family or assigned teacher can qualify. The server checks current relationships and branch visibility again before each attempt. A batch yields at most one generic update per device. Opt-out deletes pending work. Restore copies must clear sessions, push reminders and pending jobs. Treat the database and backups as private, including endpoints, encryption material and device tokens.
* Delivery runs every 15 seconds while the API is listening. Jobs use a two-minute lease, at most five attempts and delays of 1, 2, 4 and 8 minutes. Expired endpoints are removed. Unavailable or revoked recipients are skipped. No provider response body or raw exception is logged. An interrupted connection after a provider has accepted a request can still produce a duplicate. Provider acceptance does not confirm a person read an alert.

## Offline QA

```cmd
cd /d "C:\path\to\awtad-academy"
node --import tsx --test --test-concurrency=1 server/push.test.ts server/pushProviders.test.ts tests/push.test.cjs
```

The tests use isolated SQLite data, local encryption, simulated provider responses and synthetic browser and native APIs. They cover permission denial, a stale permission dialog, ownership and transfer checks, duplicate saves, delivery retry, restart, receipt polling, email consent, device cleanup and both demo languages. No provider credentials or live sends are used.
