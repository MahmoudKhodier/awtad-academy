# Learning checks for the packaged web demo

Run from Windows Command Prompt with the project dependencies, Playwright Chromium headless shell and a finished synthetic demo in `dist`. Keep the export unchanged during the run.

```bat
cd /d "C:\path\to\awtad-academy"
node tools/web/learning.mjs
```

The [script](../tools/web/learning.mjs) uses the [shared harness](../tools/web/harness.mjs) with one hidden browser, a fresh profile and a 390 × 844 viewport. It opens local files through request interception, blocks service workers and starts no server or build. It uses the demo family at 09:00 Cairo time on 12 December 2026. The only message screen it opens is the local draft preview.

## Reproduce the checks

1. On Younes’s Arabic home screen, open **افتح المصحف**. Check Al-Mulk 1–5, the first verse’s Arabic text, the Al-Muyassar explanation and source for 67:1, and the changed explanation for 67:2. Mark the passage read and check the count rises from zero to five.
2. Use **تغيير الورد** to find الإخلاص. Verify that ٣ through ٢ is rejected. Open ١ through ٢, select ayah 2 and bookmark it. Switch to English and check the same verse remains selected and bookmarked.
3. In **Games → What comes next?**, answer with ayah 3, check the correction and score of 0/1, then retry with ayah 2 and check 1/1. The script identifies answers by verse text so option order can vary.
4. On **Board**, draw a black stroke on plain paper. Undo and redo it. Open **Draft for teacher** and check the teacher, student and ink in the decoded PNG. Review the same image without a caption, return to editing, remove it, and verify an empty draft cannot reach review. No message is sent.
5. Open **Today → Full plan** and reload. Verify the reading and both practice scores. Open **Quran** from navigation and check the resumed ayah, bookmark and restored stroke.
6. Switch to Leila. Check her own assigned passage, empty activity and bookmarks, then search for 112:2 and check that the board is blank. Switch back to Younes. **Read Quran** opens his assigned first ayah with five read. His bookmark still opens 112:2.

## Results

The run exits nonzero on a failed check, browser error or unexpected request. The release identifier and checkpoints are in `.work/web-learning/run.log`. On a journey failure the script also records the accessible page tree and attempts to save a screenshot in the same folder.

All six checks passed on 27 December 2026 on release `ff6f1fe78fe3d20872a6`. The separate [academy journeys](../tools/web/academy.mjs) cover Arabic Quran practice on a narrow screen. These runs exclude native gestures, live audio streaming, external links, real accounts and delivery to a real recipient.
