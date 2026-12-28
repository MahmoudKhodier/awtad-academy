# Finding an application and scheduling lessons

The office workspace is available to active coordinators and managers. It uses the records already visible to that account. The labels in the original online workflow describe a second day and a week map. The behavior below describes this implementation. The original rules for matching teachers and making appointments remain unverified.

## Application reference

In **Applications** (`enrollments`), paste the reference shown after registration. The search also accepts part of the reference, names, phone numbers and programs. Partial searches respect the selected status. A full match outside that status appears separately, including when the application has already been archived. Opening the record shows its original reference as selectable text in both languages.

The reference is for staff follow-up. It grants no account access. Accepting a registration creates a student profile with the chosen teacher. Staff still arrange lessons separately.

Select **Review admission and times** and choose a teacher to check the next occurrence of each preferred day in Cairo. A pending family request can overlap the requested time or a suggested alternative without reserving it. Use **Review request** before promising that time. Opening the request discards unsaved application edits after confirmation. Lessons and active holds still block suggestions. A branch view cannot confirm availability across branches.

## Find openings

Open **Schedule → Find openings** (`go('schedule', {sub:'open'})`). A date in `schedule.sub` still opens the day schedule. Use Cairo dates, 24-hour start and end times, and a duration in minutes.

- **One day** searches within one time window.
- **Same teacher on two days** uses two distinct calendar dates and independent windows. Each result has at least one suitable time on each date. The start times can differ.
- **Week map** shows seven days starting on the chosen date. Each count is the number of distinct teachers available that day. Select dates to see only teachers free on every selected date. With no dates selected, every teacher with an opening that week appears.

The name search covers both staff names. The optional gender filter uses the newest visible faculty profile. **Any** includes teachers without a declaration or visible profile.

Published weekly hours and visible bookings produce suggestions. The existing opening calculation fits whole lessons inside a single active slot, starting at the window boundary, the slot start or the end of a booking and advancing by the lesson duration. Cancelled lessons release time. A lesson running past midnight can block a start the next day. Past starts and the current minute are omitted.

**Check full schedule** shows all visible lessons on the displayed dates, including other teachers and times outside the search window. The booking review offers the same check for the actual proposed dates. A branch-scoped account may see only some bookings and no faculty profiles. Confirm with the teacher and consult a manager if needed. A connected save can still encounter a conflict outside this view.

## Review and save

1. Pick a time on one or more dates for a single teacher, then choose **Review lesson** or **Review lessons**. A suggestion reserves nothing.
2. Enter the title and select students already assigned to that teacher. Multiple selected dates share the students, duration and lesson details. Each selected date creates one independent lesson. A single date retains the weekly repeat option. A manually edited time or teacher needs direct confirmation with the teacher.
3. Check the dates, students and existing timetable. Mark **I checked students and dates** and press **Save**. Editing the draft clears confirmation. The office checks the original proposals against the latest available snapshot and validates the entire batch for assignments and teacher or student conflicts before requesting one atomic save. An error leaves the form open. No student is transferred and no subscription changes.

The faculty hand-off uses `go('createSession', {id: slot.id, sub: date})` with a concrete `YYYY-MM-DD` date. It checks that specific active weekly entry and its weekday, time, duration and bookings. A student ID still opens the existing student lesson form.

## Synthetic coverage

[Placement tests](../src/office/placement.test.ts) exercise search, authorization, midnight boundaries, faculty links, confirmation and atomic conflict checks alongside [office rules](../src/office/office.test.ts). Static React Native Web rendering uses both languages and simulated widths of 320, 390 and 1366 pixels. It checks rendered content and controls. Browser layout, touch behavior and live scheduling require separate verification.
