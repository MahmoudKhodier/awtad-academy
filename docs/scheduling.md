# Scheduling requests

Families and office staff use the [connected save API](server.md). Submit full records with the current revision. An invalid save rolls back the entire batch, including the decisions, timetable edits, audit rows and revision.

## Family submission

The service uses its own clock in Africa/Cairo, with the same calendar dates and minute precision as the family form. It ignores the submitted timestamp when calculating notice. A change or excuse requires a linked student, their assigned teacher and a future scheduled lesson with no attendance or assessment recorded.

| Request | Fields and behavior |
| --- | --- |
| One-off move | Use `kind: 'change'` and `changeType: 'temporary'`. An omitted change type also means one-off. Supply a different future `requestedDate` and `requestedTime`. |
| Recurring move | Use `changeType: 'permanent'`. The requested date and time describe the first new appointment. The form sets `starts` to the earlier of the original date and the proposed date. |
| Duration | Use `changeType: 'duration'` and a different integer `duration` of 1–720 minutes. The form sends the first proposed individual occurrence's unchanged date and time. The API also accepts a duration request without this pair. |
| Extra lessons | Use `changeType: 'extra'`. The form supplies the first requested date, time and duration. For existing date-only requests the office can supply the time. An omitted duration defaults to the original lesson length. |
| Excuse | Use `kind: 'excuse'` and the original `lessonId`. The family can submit until the start minute. Approval leaves attendance to the teacher. |
| Make-up | Use `kind: 'makeup'` and a future date and time. The original lesson can be past or closed. For an upcoming scheduled lesson, include a separate excuse in the same batch or use an existing pending or approved family excuse or published excused attendance. Each ticket can be decided or cancelled independently. |

For online moves, the family form checks both one-off and recurring changes against the original start. The service applies the same check at submission. Exactly six hours qualifies. With less notice the family can still send an excuse. The 12-hour and 24-hour guidance does not block a request. There is no six-hour cutoff for other activities, length changes, extra lessons or make-ups.

A proposed opening reserves no time. The family sees only its own calendar. The office can confirm the proposal against the whole school calendar without revealing another family's bookings. The service checks date and time format, future appointments and any supplied start date. The form offers the next available 15th and the first of next month for duration and extra requests. These choices impose no additional school-wide date restriction on the API.

## Weekly requests and reactivation

A family can review multiple recurring moves together, add a schedule reason or combine a length change with up to five extra weekly slots. The proposal checks the later weeks for overlaps too. A shared `batchId` groups the request history. Each item keeps its own reference, decision and cancellation. The office reviews the proposed `requestedWeeks` before booking. An excuse may include an optional signature.

Two consecutive unexcused absences in completed online lessons with published reports suspend that student's in-app meeting access and reminders. The family can request reactivation and the office can decide against the current pair of absences. The server reevaluates eligibility after attendance corrections. A sibling with an eligible seat can still join the same meeting. The service cannot revoke access through an external meeting provider.

## Office decision

Approve a pending request with a reply and its matching lesson changes in one save. The six-hour notice check applies when the family submits. Office staff can still approve later while the lessons being moved and their replacements remain in the future. Rejection requires a reply and no booking.

- A one-off move keeps the original ID for the requester. For a group, create a separate lesson for the other participants at their original time and length.
- Staff choose individual occurrences for recurring moves and duration changes. The service uses the office's series criteria of teacher, activity, title, student, weekday, start time and effective date. A move preserves the intervals between selected weeks and each lesson's length. A duration change preserves the day and time.
- An extra or make-up needs a new individual booking and keeps the original appointment intact. The office chooses how many extra weeks to create. The ticket carries the first appointment and can include a proposed week count. The service checks conflicts for every lesson in the batch.
- A single booking or edit cannot satisfy two decisions. Overlapping bookings for a teacher or student fail, including conflicts across midnight. Adjacent appointments are allowed.

When approving a permanent change, duration or extra lesson, the office can explicitly request proof within 24 hours. The connected service records the approval time. The family and office see the follow-up for this ticket and submitting account, including a returned receipt. Late proof stays possible. The follow-up neither cancels bookings nor calculates a balance.

## Recording an excuse received by the office

For an upcoming lesson, open its participants and select **Record family excuse** next to one student. Confirm the guardian and choose phone call, message or in person. The teacher sees an approved excuse and still records attendance. The family can request a make-up separately. Other participants keep their own status. Use an existing guardian request if one is pending.

An office record retains the staff ID and contact method. It contains no phone number, private reason or message transcript. The server validates the exact decision and its family notification together and sets the timestamp. All linked guardians for the affected child can see that office decision. Ordinary guardian tickets remain private to the submitting account. A withdrawal is recorded as an office correction, never attributed to a guardian. It is available before the lesson and before attendance begins. Resolve pending schedule changes or related make-up requests first. Both decisions appear in the archive.

## Ramadan and Eid

Managers can open **Ramadan and Eid** from the schedule. Choose the academy’s confirmed date range in Cairo time. For Eid al-Fitr start on the first day of Eid. For Eid al-Adha start on Arafah. Each holiday spans seven days including its start. The planner never guesses the dates. Only selected online lessons change. Ramadan shortens 30 minutes to 25 and 60 minutes to 50 when a teacher has more than 30 assigned online students. The roster must be up to date. Start times, all other durations, subscriptions and payroll stay unchanged.

Review the participating students, lesson count and in-app notice count before confirming. Each selected lesson and one notice per participant are written together, up to 500 records per batch. Reduce the selection or date range for larger groups. Holidays remain in the cancellation history without joining details in the family view. **Restore original lessons** reverses an eligible seasonal change. It skips a new conflict, an inactive or reassigned teacher, a lesson that has started, attendance entries, and pending timetable or excuse requests. The manager must resolve those cases separately.

## Local verification

The integration tests use synthetic records, a fixed clock, loopback HTTP and isolated in-memory SQLite databases. Run the following in Windows Command Prompt.

```bat
cd /d "C:\path\to\awtad-academy"
node --import tsx --test --test-concurrency=1 server/season.test.ts server/officeExcuse.test.ts server/weekly.test.ts server/scheduling.test.ts server/api.test.ts src/requests/server.test.ts src/requests/requests.test.ts src/office/office.test.ts
```
