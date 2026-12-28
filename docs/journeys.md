# Demo web journeys

Run the packaged Expo demo from Windows Command Prompt with Node 26, installed project dependencies and a local Playwright Chromium headless shell. Use the existing `dist` from a finished web release.

```bat
cd /d "C:\path\to\awtad-academy"
node tools/web/journeys.mjs
```

The command runs once, prints the bundle name and seven checkpoints, and exits nonzero on failure. The last line on success is `Demo journeys passed with no browser errors or unexpected requests`. The latest run is logged in `.work/journeys/run.log`. For a failed journey the log includes the accessible page tree and, when available, the path to a screenshot in the same directory.

To test a release while another export replaces `dist`, first copy the complete, finished directory to `.work/journeys/dist`. The following command reads that copy as-is. It never updates the snapshot.

```bat
cd /d "C:\path\to\awtad-academy"
node tools/web/journeys.mjs --snapshot
```

## Reproduce the checks

The harness starts a fresh English family demo at 09:00 Cairo time on Saturday 12 December 2026. Use **Switch demo account** between roles. Each step builds on records saved in the previous one.

1. **Confirm a free move.** As Younes Tarek's family, open **Schedule → Reschedule**. Choose Monday 14 December at 8:30 PM. Check that the schedule stays unchanged until confirmation. Go Back, confirm the free change and verify that it persists after reload without a receipt. Only the original Saturday lesson should have moved.
2. **Request another change.** Open the moved lesson and send a question to the office. While the question is pending, a further move needs office review. Choose Sunday 13 December at 2 PM, add a school rehearsal note and submit. The schedule should still show Monday until the coordinator approves. Browser Back returns to the pending request.
3. **Approve and verify.** As Coordinator, search **Family requests** for Younes Tarek. Check the reason and proposed time. **Apply change** requires a reply. Enter a reply and approve. As family, open **My requests → View reply**. Check the approval, reply and absence of a cancel button. Reload the calendar. The Monday slot should have moved to Sunday, leaving the other five appointments unchanged.
4. **Keep drafts private.** Advance the browser clock to 14:36 Cairo time on Sunday 13 December, just after the moved lesson. As Teacher, open the Sunday 2 PM Quran circle, mark Younes late and save attendance. Publishing without scores must fail. Enter 6, 7, 8, 9 and 7.5 for memorization, revision, tajweed, commitment and manners. Add Al-Faatiha verses 1–3 and a note, then save a draft. As family, check Today, Reports and the past lesson. The draft and its attendance must remain private.
5. **Publish the same lesson.** As Teacher, reopen the draft, check the saved values, publish and finish the lesson. As family, open Sunday's report. Check the student, teacher, time, Late status, each score, 75% total, note and assignment. Go Back, reload the report list and reopen the report.
6. **Switch siblings.** From that report, open **Family account** and switch to Leila. Go Back twice. The old report must be unavailable. Reload Leila's reports and check her empty request history and original Sunday 4 PM lesson. Return to Younes and open the published report from his past lessons.
7. **Confirm a required notice.** As Coordinator, create a notebook reminder for Younes's family alone. Require acknowledgement, review the recipient count and use **Save in demo**. The office should see one pending notice. Switch to the family, resize to 390 × 844, choose Arabic and reload. Navigation stays locked until **قرأت الرسالة**. Reload again and reopen the report through **الجدول → السابقة**. Back in the English coordinator inbox, the message must show **Acknowledged** and the pending list must be empty.

## Search, shortcuts and Back

Run the packaged [search checks](../tools/web/search.mjs) after changing a route, service directory, result label, or keyboard handler. These checks use a separate synthetic session for each role and language, covering a narrow Arabic phone and a wide English desktop.

```bat
cd /d "C:\path\to\awtad-academy"
node tools/web/search.mjs
```

* Open Search from the toolbar or with F2. Verify all four shortcuts for the current role. Clear restores the shortcuts and the search field gets focus.
* A family can find the reader, games, and schedule in either language. Enter opens a result, the arrow keys select another, and Back or Escape restores the query and focused result for that visit. Opening a new search starts empty.
* A teacher can find assigned students using Arabic, Persian, or Western digits. When two names match, Enter alone leaves the list open. The test also checks that an unassigned student is absent and a synthetic query stays out of the URL, browser history state and web storage.
* A visitor can find football in either language. The coordinator shortcut opens available times and the manager shortcut opens Finance.

## Results and scope

On 28 December 2026 in Cairo, all seven checkpoints and all ten search configurations passed on demo release `5f3a80d53b2f8413ec5a`. The [extended journeys](../tools/web/academy.mjs) also exercised reopening the same receipt after cancelling its form, without a duplicate history entry.

On 26 December 2026 all six checks passed on the original snapshot `73867becd3591a97508c` and rebuilt release `c572fb6faee7a656a4c4`. Neither run reported a browser error or unexpected request. No application defect was reproduced in these journeys.

The script uses one isolated headless browser and the shared [web harness](../tools/web/harness.mjs). It serves packaged files through Playwright interception, blocks service workers and starts no server or build. The app creates the fictional records. Role changes, student switches and edits use the visible UI. The fixed clock is local to the page. The phone check uses a narrow web viewport. Native touch behavior, offline caching and real account permissions are outside this test. See [connected QA](connected-qa.md) for the separate API, sign-in and session checks.
