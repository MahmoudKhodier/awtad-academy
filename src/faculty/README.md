# Faculty module

Import the named `FacultyScreen` from `src/faculty` and pass `ScreenProps`. The component uses the shell’s scrolling container, language context, role, selected family student, `save` and `toast`. Edits use full `entries` mutations in both local and connected sessions.

## Routes

| Route | Access and parameters |
| --- | --- |
| `faculty` | Teacher or office. Office can pass a teacher ID in `id`. The `sub` values are `profile` (default), `reminders`, `monthly` and `nomination`. |
| `availability` | Teachers start with their weekly editor. Office starts with all active teachers or a teacher specified by `id`. Select a teacher to see the editor. Parents use the currently selected linked pupil’s teacher. |
| `quality` | For teachers and office, `sub` accepts `quality` (default), `points`, `rating` or `monthly`. Office can pass a teacher ID in `id`. For parents, `monthly` is the default and `rating` opens their own rating for the selected pupil and teacher. |

The family and office calendar buttons both call `go('change', { sub: slot.id })`. The shell owns this route. The ID specifies a weekly opening. The change screen must choose a concrete lesson and date. Parent snapshots contain only family bookings, so the office must confirm availability against the full timetable. The API restricts family ticket submission to guardians. The office branch of the change screen needs to use its authorized scheduling or review workflow.

## Storage and behavior

Every entry has the teacher’s `staffId`. Only `monthly`, `rating` and `nomination` also have a `studentId`. Original authors and addresses survive updates.

| Kind | Stored fields and meaning |
| --- | --- |
| `faculty` | Staff-only name, English name, gender, birth date, languages, residence, education, age groups, experience, certificates, biography and optional square 88-pixel JPEG thumbnail in `portrait` (up to 8,000 base64 characters). The account and directory name stay unchanged. |
| `reminder` | `enabled`, `email` and Cairo `time` of 23:45. The screen shows incomplete lessons. It saves a preference only. No email or scheduled job runs. |
| `slot` | `day` from 0 (Sunday) to 6, `time` in HH:mm, integer minutes in `duration`, `active` as 0 or 1. Times repeat weekly. The calendar checks the whole slot against visible bookings and never moves a booked lesson. |
| `monthly` | `month` in YYYY-MM, `report`, `next`, `published` as 0 or 1. Only published reports are visible to the family. Current attendance and four subject means come from published evaluations for that teacher, student and lesson month. |
| `nomination` | One entry per pupil, teacher and month with `month`, `message` and `active`. The roster sorts by average published lesson grade for present or late pupils using the applicable rubric. Staff nominate or withdraw each pupil explicitly. An office action copies the visible monthly list to the clipboard. |
| `quality` | Office observations reference `lessonId`, `pupil`, `date`, optional checklist answers, `level`, `positive` and `develop`. Teacher feedback is read-only for the teacher. |
| `points` | Signed `points` per occurrence multiplied by `count`, with `date`, `reason` and optional `note`. An explicit five-point deduction saves in the same batch as a new observation, linked through `observation`. Office corrections are made in Points. |
| `rating` | One guardian-authored `score` from 0 to 10 with `comment` and `date` per student and teacher. |

In-progress edits are held in memory within the current screen. Failed saves keep the draft. A newer version of the same record triggers a review before saving. Leaving the route or switching accounts ends the editing session.

## Checks

- `faculty.test.ts` exercises role scoping, upsert invariants, monthly marks, unfinished evaluations, weekly calendar and booking boundaries, points and observations.
- `screen.test.ts` exercises 90 combinations of route, role and language with React Native Web’s server renderer, plus the calendar actions. Native device modules and icon components are stubbed. The test requires no browser or external service.

