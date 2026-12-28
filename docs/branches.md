# Optional coordinator branch access

The [connected service](server.md) defaults to school-wide coordinator access when `AWTAD_BRANCH_SCOPES_FILE` is **unset**. Setting it enables branch checks for **every** coordinator on that service. Managers retain school-wide access. Teacher assignments, guardian links, account controls and the public application endpoint keep their existing rules.

## Enable it for one school

1. Check the exact values of `Student.branch` and `Registration.branch` with an authorized manager. The current forms can store different labels by language. For example, `التجمع الأول` and `First Settlement` are distinct. Agree on the labels and review blank values and mixed classes before enabling access.
2. Use the existing coordinator **account IDs**. Provision accounts separately through the [local administrator](server.md#running-a-school). A person's name, login code or staff profile alone cannot assign a branch.
3. Save a private UTF-8 JSON file outside the source tree and web root. Give the service read permission and restrict editing to authorized operators. This example assigns two existing accounts, each to one branch.

   ```json
   [
     ["office01", "التجمع الأول"],
     ["office02", "التجمع الخامس"]
   ]
   ```

4. Set the server process environment variable `AWTAD_BRANCH_SCOPES_FILE` to the file's **absolute path**, for example `D:\SchoolPrivate\coordinator-branches.json`. Keep it out of the Expo client. Restart the service. The server reads and checks the file once before listening.
5. Verify the expected roster, intake and a mixed lesson with synthetic records on an isolated school first. Check each coordinator and the manager independently. Review assignments whenever a person changes responsibilities. Restart to apply edits. Removing the variable and restarting restores school-wide access to all coordinators.

## When the server refuses access

- The file must be a regular file of at most 65,536 bytes with a nonempty array of two-string pairs. Each existing coordinator account ID may appear once. Several coordinators can share a branch. Unknown accounts, other roles, repeated IDs, bad JSON or UTF-8, an empty setting, a relative path or an unreadable file stop startup. The service never retries with unrestricted access.
- The branch must be a nonempty, well-formed string of at most 160 UTF-16 code units. Leading or trailing whitespace, `*`, control or format characters and line or paragraph separators are rejected. Matching is exact, including case, spacing and Unicode spelling. A valid label with no matching records gives an empty roster. The service has no independent branch directory to detect spelling mistakes.
- An omitted coordinator receives HTTP 403 on a correctly authenticated login, state or save. The API returns no token or school data on that login. A password sign-in denied by branch policy rolls back its session digest and success audit. Logout remains available. Existing sessions are checked against the current assignments and current student branches on each request. An unassigned account gets ACCESS_REVOKED on a state read or save. On learning of that denial the client clears its snapshot, conflicts and stored access, including on restart. A denied individual edit does not sign out an authorized coordinator. Assignment changes do not erase data previously seen or exported by a user.

## What a scoped coordinator can do

| Area | Boundary in branch mode |
| --- | --- |
| Roster and admissions | The actor's student IDs and the student list include only the assigned branch. Applications use their own branch label. A coordinator can create a student in that branch and accept an application in the same save. A manager handles transfers between branches, unassigned records and mismatched labels. |
| Lessons and related records | Every participant must resolve to a visible student. A mixed or unresolved lesson is omitted in full. Evaluations and requests that refer to it are also hidden. Plans, progress and subscriptions follow the student. A notice with a record destination must resolve within the visible student's records. Routes with additional activity or subpage parameters are omitted. |
| Family requests | Ordinary requests can be handled under the existing rules, including an approved contact email change for an in-branch student. All sibling-link requests, sibling codes and linked student references stay with the manager, even while pending. |
| Student entries | Messages, shared copies, monthly reports, nominations, ratings and receipts require a visible student. Acknowledgements need a visible source message. A receipt tied to a change needs a visible change request for that student and submitting guardian. Existing permissions still govern each operation. |
| School and personal work | The basic staff directory, availability slots and payment methods remain readable under the usual rules. Own work and own salary keep their existing restrictions. Staff-only messages, templates, library sources, faculty profiles, reminders, observations, points and archives are hidden. Managers handle these office tasks and new library shares. Scoped coordinators can submit only student messages, monthly reports, nominations, receipt reviews and personal salary responses among entry kinds, subject to normal authorization. |

If a receipt review would miss an existing match for the same student due to branch filtering, the server reserves approval for a manager. It checks the stored receipt against restricted pending and approved records, using the same file and amount rules as the client. The coordinator receives only MANAGER_REVIEW. The approval and any other edits in the batch roll back together. The manager can check for a duplicate or a genuine separate installment with both records visible.

For every save, the server checks both the original records and the entire proposed batch before writing. Replacing a hidden ID with a local record, dropping outside participants or including a single unauthorized change rejects the whole batch. The existing role, finance, validation, scheduling and transaction rules still apply to the full school. Only the server-side mapping determines the coordinator's branch.

## Operational limits

- This is a single-school service. Staff can teach across branches, and a guardian may have children in multiple branches. Student history follows the current branch. A manager should review history and shared lessons before a transfer. The shared revision, duplicate-code checks and timetable conflicts can indicate activity elsewhere in the school.
- Branch labels on public applications come from the form. They route intake for review and provide no proof of identity. Free text, uploaded files and personal work can contain information about other people. Staff must keep that content appropriate for its audience.
- This option affects the connected API only. The local demo and existing menus are unchanged. Some actions remain visible in the client and a scoped save can return 403. Use a manager for those tasks. No migration, automatic label translation, credential change or session revocation occurs.
- The standard [service entry point](../server/index.ts) loads the file. A custom program using `createApi` must pass `{branches: configuredBranches(process.env, store)}` along with its other options. Omitting this option uses school-wide access, including in the isolated test sandbox.

### Transfers and stale screens

The signed-in coordinator receives the current `actor.branchScope`, if assigned. The app echoes that label as `expectedBranch` on saves or sends null for a school-wide view. The server compares the label with its own configuration before accepting changes. A mismatch triggers a fresh read even if the academy revision is unchanged. Omitting this precondition in an older client cannot expand the actual authorization.

If the returned view loses students or other records, the app immediately discards prior screens, unreviewed changes and stale export controls while keeping a valid session. An ordinary concurrent edit with the same visibility still requires review. If the app cannot recheck a coordinator’s access after a conflict, it hides private data until Retry fetches a current view. A fully removed account loses its saved token. A transfer is detected on the next server interaction. It cannot retract a file already saved to another device.

## Isolated checks

From Windows Command Prompt with Node 26 and the existing dependencies, run the server type check and the two serial suites. These tests use synthetic accounts, in-memory SQLite, loopback HTTP and a temporary configuration file.

```bat
cd /d "C:\path\to\awtad-academy"
node --max-old-space-size=384 node_modules/typescript/bin/tsc -p server/tsconfig.json
cd /d "C:\path\to\awtad-academy"
node --max-old-space-size=256 --test-concurrency=1 --import tsx --test server/branches.test.ts server/api.test.ts
```
