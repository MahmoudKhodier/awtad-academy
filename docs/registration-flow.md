# Connected registration and family reports

[The registration test](../server/registration-flow.test.ts) follows one Arabic application through a group lesson. Two unrelated families share the same teacher and lesson. The test checks each family's raw API response before calculating the report summary, so a display filter cannot hide a server-side disclosure.

## Run locally

Use Node 26 and the project's installed dependencies. Run these commands in Windows Command Prompt.

```bat
cd /d "C:\path\to\awtad-academy"
node --import tsx --test server/registration-flow.test.ts
cd /d "C:\path\to\awtad-academy"
node node_modules/typescript/bin/tsc -p server/tsconfig.json
```

Expect one passing test with no skips and a zero exit code from both commands. The repository's [test runner](../tools/test.mjs) also discovers this file.

## What a pass verifies

1. The public form submits an online group application. The visitor receives only a server-generated reference. The coordinator sees the pending record and its preferred time. The student roster is unchanged. The teacher and the existing family receive no applications.
2. The coordinator records contact. The API rejects acceptance without the new student and leaves the office snapshot and revision unchanged. Saving the complete intake batch creates the profile with the selected teacher. Lessons and subscriptions are still empty, and the existing family's links are unchanged.
3. After assumed independent verification of guardianship, the local administrator calls the same [provisioning function](../server/auth.ts) used by the [admin CLI](../server/admin.ts). The new parent signs in with a separate account code and sees only the accepted student.
4. The coordinator refreshes, records an active subscription and schedules one group lesson at the requested time. Each family sees only its own participant ID. Only the new family sees the subscription.
5. The teacher refreshes the roster, records one present student and one absence, saves a graded draft, then publishes each report separately and finishes the lesson. Attendance drafts are private. The new family sees its report as soon as it is published, including the four grades, note, homework and word mark. Its summary shows 90%. The other family receives only its child's absence report.

## Isolation and limits

Each run starts a fresh [sandbox](../server/testing.ts) with synthetic staff, two existing children, temporary credentials and in-memory SQLite. The clock starts on Sunday 27 December 2026 at 15:00 Cairo time and advances to 18:00 for attendance. The [connected client](../src/core/client.ts) calls the real HTTP service on an ephemeral IPv4 loopback port. The test uses normal session handling, revision checks and [access policies](../server/policy.ts). Cleanup closes the listener and database even if an assertion fails.

The test needs no school database, external service, real account, browser or device. It assumes the operator is authorized to provision the family. It does not verify identity documents, OS permissions, CLI prompts, email or Google sign-in, screen navigation, device storage, payments, other scheduling cases or deployed infrastructure. See the [service contract](server.md) and [separate browser test](connected-qa.md) for related coverage.
