# Arabic guide journeys

Run the [Playwright check](../tools/web/guide-journeys.mjs) from Windows Command Prompt with Node 26, the installed project dependencies, a local Chromium headless shell and a finished demo export in `dist`.

```bat
cd /d "C:\path\to\awtad-academy"
node tools\web\guide-journeys.mjs
```

The run prints the bundle name and twelve passes, six each at 320 × 700 and 1366 × 900. It writes the latest result to `.work/guide-journeys/run.log` and exits nonzero on failure. Keep the export and the [guide template](../tools/guide/page.html) unchanged during the run.

The [web harness](../tools/web/harness.mjs) opens one headless Chromium instance. Each journey starts at `#login` in a fresh Arabic demo context. Playwright serves local files from disk, blocks service workers and intercepts external requests. The test uses an in-memory clipboard for the reference. It starts no server or build and uses no accounts or device clipboard.

## What the test checks

The test reads the four tour cards, report publishing instructions and sign-up instructions as inert HTML. It checks their account picker links and the order of key Arabic phrases. It then exercises the app with visible labels, accessible names, screen headings and route checks. The clock stays at 16:05 Cairo time on Saturday 12 December 2026, just after the two-pupil 15:00 class.

| Journey | Actions and stopping point |
| --- | --- |
| تبديل الحساب | Check the four roles and the password-free picker. Choose **الإدارة**, reload and verify the same account. Use **تجربة** on the phone or **حساب تجريبي · تبديل** on desktop. Choose **التصفّح كزائر** and return through **الدخول** or **اختيار الحساب**. |
| وِرد الطالب | Choose **الطالب ووليّ الأمر**. Open Al-Mulk 1–5 using **افتح المصحف**. Try **التفسير** and **إخفاء**, reveal the first word and close the dialog. Return to **اليوم**, open **الخطة كاملة** and use **تسجيل الإنجاز** for that assignment. Progress changes from 2/7 to 3/7. |
| حصّة المعلّم | Choose **المعلّم** and open **تسجيل الحضور**. **حفظ الحضور** stays disabled until both pupils have a status. Mark both **حاضر** so scores are available. Save attendance, open **تقييم الطلاب** and enter five scores, including zero for manners. Choose **حفظ مسودة لسليم طارق**. The other draft button ends in **ثم التالي** and advances to the next pupil. Reopen the draft to verify all five scores, then return to **تفاصيل الحلقة** with 0/2 published. |
| نشر تقرير للأسرة | From the teacher’s **جدول الحصص**, search for **يونس طارق** and open his first scheduled lesson. Save attendance, enter five grades, including 7.5 for manners and a note, publish, then choose **إنهاء الحصة** to return to the account switcher. Open **آخر تقييم** as the family and verify the pupil, note and 75% result. Reload to confirm persistence. The two pupils in the earlier draft journey belong to a different family. |
| طلبات الأسر | Choose **الإداري** and open **الطلبات** on the phone or **طلبات الأسر** in the sidebar. Find the pending time change under **قيد المراجعة**. Open **مراجعة الطلب** and check the original and requested times, reason, choices and empty reply. Use **رجوع** without making a decision. The pending list must stay identical after return and reload. |
| تسجيل طالب جديد | Choose **حلقات القرآن أونلاين**, **جرّب طلب الانضمام**, **املأ ببيانات تجريبية**, **اختيار تفاصيل الطلب** and **راجع الطلب**. Confirm that saving requires the review checkbox. Toggle it twice with the Space key, check it with a click, verify the announced state at every change and choose **احفظ على هذا الجهاز**. Use **نسخ المرجع** then **اختيار حساب تجريبي** to reopen the picker from the receipt. Choose **الإداري** and **طلبات الالتحاق**. Search by the copied reference, open **متابعة التسجيل** and verify the same reference and **جديد** status. Stop before accepting or contacting anyone. |

The phrase checks cover the main instructions, so review the full wording separately when editing the guide. This test does not render the illustrated guide, follow published links, install an APK or verify connected accounts. The draft and publication checks use separate fresh profiles. The [longer demo journeys](journeys.md) also verify that drafts stay private and that changing siblings does not disclose reports.
