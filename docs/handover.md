# From acceptance to the first lesson

After **Accept and create profile** in Applications, the coordinator or manager stays on the accepted request. **Use Back after each step** to return to the checklist. It reads the latest records available to that account.

1. **Open profile** to review the current teacher. The original application shows the teacher at acceptance separately.
2. **Review subscription** opens this student’s Subscriptions tab. Check the program and dates. The checklist uses the lesson date, or today in Cairo when no lesson is visible. It highlights a paused or missing term and a term starting after the lesson. Subscription status gives no information about payment.
3. **Open lesson** shows the earliest visible scheduled class for the student and program that has yet to end, including a class in progress. Times are in Cairo. If none appears, check with the teacher or a manager before booking. [Branch access](branches.md) can hide entire groups. **Schedule lesson** opens the existing form with the student selected. A future active term supplies its start date as an editable suggestion. Staff still review and save the booking.

## Reopen an accepted application

Open **Registration requests** and choose **Archive**, or search by the exact application reference. Select **View application**. After a reload, any active coordinator or manager with access to both records can continue the checklist. It uses the current teacher, subscription and lessons.

- **No verified profile link** means the application has no visible link. Older acceptances remain unlinked. After a transfer, the original branch keeps the archived application and the server omits the student's ID from that branch's copy. The destination branch receives no application from the original branch.
- **Profile unavailable** means the linked student is missing, outside the account's visible roster or no longer in the application's exact branch and program.

In either case, confirm the student code with a manager and use **Open student list**. The app never reconstructs a link from names, contact details, teacher assignments, route parameters or the public reference.

## What acceptance saves

The office form adds only `acceptedStudentId` to the usual acceptance details. The connected service checks that the ID identifies a new profile created in the same transaction, with the selected teacher and the exact name, email, phone, age, level, branch and program from the application. It rejects a second application claiming the same ID. The public form cannot set this field and the public response contains only the application reference.

Older clients can still accept without a link. No migration or backfill is needed. An accepted application cannot be edited to add, change or remove a link. Family accounts and guardian access require separate verification and setup.

## Family invitation

An optional draft appears for a future lesson with the current active teacher and an active term covering the lesson date. Check the guardian’s identity and authority separately. **Copy draft** copies exactly the displayed generic text in the current language. It includes no student, contact, schedule, meeting or sign-in details. The app selects no recipient and sends nothing.

[Office tests](../src/office/handover.test.ts) exercise the save outcome, reloading, identity and visibility checks, date selection, existing action destinations and a stubbed clipboard. Static React Native Web rendering covers Arabic and English at simulated widths of 320, 390 and 1366 pixels. [API tests](../server/handover.test.ts) and the [registration workflow](../server/registration-flow.test.ts) use synthetic records, loopback HTTP and in-memory SQLite to check persisted links, rejected batches, transfers and family isolation. Browser layout and device clipboard behavior require separate verification.
