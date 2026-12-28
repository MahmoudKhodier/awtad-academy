# Staff workspace

Pass the shared `ScreenProps` to `OfficeScreen` from `src/office`. The shell supplies navigation, language, scrolling, persistence, revision handling and save feedback. Only an active coordinator or manager in the snapshot may open this workspace.

| Route | Parameters | Audience |
| --- | --- | --- |
| today | none | Coordinator and manager, with a different queue for each role |
| work | optional task `id` and `sub` date in YYYY-MM-DD, `report:YYYY-MM-DD` or `assign` for managers | Own work, daily reports and archive |
| requests | optional ticket `id` | Both |
| enrollments | optional registration `id`, `sub` of `list` or `today` identifies the return destination | Both |
| roster | none | Both |
| student | student `id`, optional `sub` of `subscription` | Both |
| schedule | optional `sub` date in YYYY-MM-DD | Both |
| createSession | optional student `id`, optional `sub` date | Both |
| lesson | lesson `id` | Both |
| oversight | none | Manager |
| staff | none | Manager |
| staffReport | staff `id`, optional `sub` date or `task:<task id>` | Manager |

Back restores searches, filters and expanded list sizes using the original route object in memory. A fresh visit starts with the default filters. A task opened from Today follows its current due date until staff choose another day. The application form’s Back button asks before discarding edits. Header, browser and Android Back can unmount the form. Reopening the same authorised application in this session restores its unsaved values. The draft remains in memory and is keyed to the exact registration object. A different account, branch, access version, replacement registration or page reload cannot inherit it. A saved or deliberately discarded draft is removed. Duplicate identity confirmation is never restored. If another reviewer closes the application, the form shows unsaved notes for copying while it stays open.

Enter opens a single matching record or a unique exact student code. If a filter hides the exact code or a legacy duplicate, student selection requires an explicit choice. Program, request type and catalog branch names are searchable in either language. Branch access still requires the stored spelling. Searches for a guardian use only visible, explicitly linked accepted applications. These names do not establish current authority.

The schedule reads active weekly slots from `Academy.entries` and subtracts bookings and active holds. The availability and faculty links route to the faculty module. Office staff can also enter a time agreed directly with the teacher. The schedule checks teacher assignment and conflicts before saving. Bookings from suggested openings recheck each selected date, including weekly repeats.

The current lesson contract has no series key. Weekly creation produces independent lessons. Permanent and duration requests show candidate dates with matching teacher, activity, title, weekday, time and student. Staff select the affected occurrences explicitly. Group rescheduling retains the original lesson ID for the requester and preserves everyone else's time. A request for another participant or recorded attendance blocks an unsafe split. Transferring a student moves only scheduled individual lessons and clears the old teacher’s meeting data. Staff must handle scheduled groups first.

Daily reports use `WorkEntry` IDs prefixed with `daily-` and end the title with `HH:mm – HH:mm` in Cairo time. The body contains the report text. A report covers a single day. Late submission uses the Cairo date of `createdAt`. Follow-up treats earlier dates with tasks as work days. The editor preserves report drafts by date while the work screen stays open.

Acceptance creates a student profile. Staff records and student profiles do not create sign-in accounts. Approving sibling or email changes requires an explicit identity and authority check by staff. The server controls guardian access. Subscription changes only update the subscription record. Excuse approvals leave actual attendance to the teacher.

The Node tests in `src/office` use the existing TypeScript loader and synthetic records. `workflows.test.ts` mounts the office screens and shared controls with inert native primitives.
