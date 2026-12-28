# Lesson reminders

## Teacher reports

Open **Teacher profile → Reminders**. **Unfinished lessons today** lists the current Cairo day's work. Use **Open lesson** to take attendance, publish the remaining evaluations or finish a lesson. **View today’s work and overdue lessons** also includes previous days.

In the Android or iOS app, choose **Turn on reminders** and grant notification access. The choice belongs to this teacher on this device. **Turn off reminders** removes it. A blocked permission or channel pauses scheduling. Use **Open settings** to restore access. If permission was denied during the initial request, turn reminders on again after granting it.

* An active teacher gets at most one local reminder per eligible day at **23:45 Cairo time**. The device uses the first 23:45 when the hour repeats in autumn. There is no catch-up alert after that time.
* The lesson must belong to that teacher, have students on their assigned roster and be unfinished. A group remains unfinished until the lesson is marked complete and every student has a published evaluation. Cancelled lessons, other teachers and empty days are skipped.
* A reminder says **Check for unfinished lesson reports.** It contains no names, counts, account or lesson identifiers, email addresses or links. The nearest 48 eligible dates can be scheduled. Reopen the app to refill them.
* The OS uses the last schedule loaded on this device. Saving or refreshing lessons and evaluations updates pending reminders. If work was completed elsewhere, refresh on this device. A closed app cannot recheck a report at delivery time. The phone may delay or suppress an alert. Local reminders run without a background server check or delivery confirmation.
* On the web, keep **Reminders** open to see a prompt beside unfinished work from 23:45 until Cairo midnight. The page checks the time again when it becomes active. A suspended tab can update late. No browser permission or background service is used.

The **Email preference** in Teacher profile only records a preference. For actual [email reminders](push.md), the school configures a verified teacher address and delivery provider. The connected teacher opts in under **Settings → Email reminder**. The server checks for unfinished work from the configured Cairo time (default 23:45) until midnight. This choice persists after sign-out. It is independent of reminders scheduled on the phone.

## Family lessons

On the family Notifications page, select a student and open **Lesson reminders**. In the Android or iOS app, **Turn on reminders** opts that student in on this device. Alerts are scheduled 15 minutes before class. **Turn off reminders** removes that choice. If access is blocked, **Open settings** leads to the app's notification settings.

On the web, choose **Preview calendar** and then **Download calendar**. Open the downloaded `awtad.ics` file in a calendar app. On a phone, **Share calendar file** opens the system chooser. **Add to calendar** on a lesson opens the same preview for that lesson alone. The preview lists each Cairo date, start time and duration. Calendar reminders default to **None**. Selecting **15 min before** adds a display alarm only when the alert time is still ahead.

Calendar apps decide whether to import alarms. The file is a snapshot. Later schedule edits, signing out and switching off local reminders cannot change an imported calendar. Importing copies can duplicate events. Enabling both kinds of reminder can give two alerts. [Web Push](push.md) is a separate opt-in for connected accounts on supported installations. It can announce schedule changes or cancellations. The 15-minute web reminder comes from the imported calendar.

## Shell integration

Use the named exports from `src/reminders/index.tsx`.

* Render `<Reminders {...props} />` under family notifications and `<LessonCalendar {...props} lesson={lesson} />` on the detail page. Both accept `ScreenProps` and require an authorized parent and selected student.
* Call `useLessonReminders({ready, actor, data, lang, demo})` unconditionally in the shell. Passing the session object directly also works. Set `ready` to false during restoration, or omit the actor until ready. Immutable session updates after saves and refreshes trigger reconciliation. Returning to the foreground checks the latest loaded schedule. Remote changes take effect when the app receives fresh data.
* The teacher’s faculty reminders tab renders `<ReportReminders {...props} />` and uses `useReportDay()` for its in-app list. The same shell hook handles both roles without additional props.
* Await `cancelLessonReminders()` on sign-out. If the OS rejects cancellation, report the failure and still finish signing out. The hook retries cancellation on a visitor or office session. Sign-out removes pending family and teacher alerts. Previously saved choices apply again when the same account signs back in.

Native builds need the Expo 54 version of `expo-notifications` and its config plugin, plus the project's existing AsyncStorage, Expo FileSystem and Expo Sharing dependencies. Rebuild after adding native modules. The native adapter uses separate Android channels for families and teachers, one-shot date triggers and a foreground notification handler. Only the enable action can request permission. No push token, calendar access or exact-alarm permission is requested by this module. Device settings and battery restrictions can delay delivery.

## Family scheduling and privacy

* A lesson must be scheduled, in the future and assigned to the student. Approved excuses exclude it. Cairo civil times use the same `Africa/Cairo` rules as the rest of the app. A nonexistent spring time is skipped. A repeated autumn time uses its first occurrence. End times use elapsed duration. Calendar timestamps are UTC.
* Device-local preferences keep student IDs under a key scoped to demo mode and account ID. Removing a student from the account removes that choice. No preference enters the academy records. The scheduler serializes changes, checks the OS queue and replaces only its own alerts. Siblings with the same start time share a single generic alert. The nearest 48 family alerts are scheduled to leave space below the iOS limit. Reopen the app to refill them.
* Alerts show a generic title and Cairo start time. Calendar files contain generic event titles, generated UIDs, timestamps, private classification and optional display alarms. Names, lesson IDs, notes, meeting details, URLs and locations stay out. Native export uses a temporary cache file. Opening the chooser does not confirm a successful import.

## Synthetic checks

The tests use synthetic schedules, fake OS modules and React Native Web server rendering. They do not open a browser, request real permissions or schedule real alerts.

```bat
cd /d "C:\path\to\awtad-academy"
node --import tsx --test --test-concurrency=1 src/reminders/reminders.test.ts src/faculty/faculty.test.ts src/faculty/screen.test.ts src/teacher/workspace.test.ts
```
