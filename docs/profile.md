# Family account

Render the named `Account` export from `src/family/Account.tsx` with `FamilyProps` on `family`, `profile` and `notices`. The shell owns the title, back action, scrolling and save errors. The component checks the parent’s linked students against the current data, including in demo mode. Choosing a sibling calls `selectStudent(id)` and then `go('today')`.

The family view links to the selected profile, notifications and the existing sibling and email request forms. The contact details belong to the selected student’s record. The screens mask email and phone and omit login codes. Changing a contact email requires office approval and leaves login credentials unchanged.

## Photos

The system library picker requests one image. The app limits inputs to 20 MiB when size is known and 32 megapixels, then center-crops and re-encodes locally as a square JPEG up to 384 pixels and 300 KiB. The user previews the result and confirms once. Only the resized data URI goes in the avatar field. No camera or broad gallery permission is requested.

Save sends the latest full student with only the avatar changed. A failed save keeps the draft available. If the saved avatar changes during preview, cancel and review the new image. Removal and one-step undo both require confirmation. Drafts and undo history stay in memory until leaving the profile or switching accounts or students.

## Notifications

The list, unread count and read actions apply to the selected child. Marking all as read uses batches of up to 100 records, limited to IDs present at the time of the tap. After a failed batch the remaining items stay unread. Opening a destination is separate from marking a notice read.

Notice links are internal. Lesson links require enrollment and reports require a published evaluation for that child and a visible lesson. Related request, subscription and plan IDs are checked against the current data. Other links use the approved family pages and the shell’s role check. Unsupported targets display an unavailable message. The reminders panel uses the same student and provides its own calendar preview.

Synthetic scope, mutation and validation tests live in `src/family/profile.test.ts`.
