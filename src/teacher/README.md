# Teacher workspace

Export `TeacherScreen` from this directory and pass the shared `ScreenProps`. The shell supplies the language provider, heading, back navigation, scroll container, save errors and feedback. No sidebar or nested page scroll is required.

| Route | Parameters and purpose |
| --- | --- |
| `today` | Unfinished lessons, oldest first. Take attendance, assess each student, then finish the lesson. Tomorrow’s scheduled lessons without attendance have a direct advance postponement action. |
| `schedule` | Search and filter upcoming, weekly, previous or cancelled lessons. An ongoing lesson remains upcoming until its Cairo end time, including overnight lessons. |
| `lesson`, `attendance` | `id` is the lesson ID. |
| `createSession` | No ID creates a lesson. Pass a lesson ID to edit it. Use `sub=extra` or `sub=student:<studentId>` for a new class or a preselected student. |
| `createSession` with `sub=postpone` or `sub=makeup` | Pass the original lesson ID or choose a lesson on screen. Postponing moves the scheduled lesson before attendance. A makeup creates a separate lesson for selected original participants. A private postponement entry records the two times, participants, reason, emergency flag and office follow-up. The lesson note remains public. Extra and makeup classes have editable bilingual titles. See [postponements](../../docs/postponements.md). |
| `roster`, `student` | Student detail uses `id=studentId`. Optional `sub=plan`, `lessons` or `notice` opens that panel. Progress opens by default. Roster Enter opens a unique exact student code or a single result for a nonblank query. |
| `evaluate` | `id=lessonId`, `sub=studentId`. The student must be on the lesson roster. |
| `reports`, `report` | Report detail uses `id=evaluationId`. On the list, `sub=recent` shows records created in the last 24 hours. `sub=daily` opens the daily archive. |
| `report` with `sub=plan-assignment` or `sub=plan-review` | Prefill an editable task from a published Quran passage for the same assigned student. Cancel returns to the report. Save creates a separate family-visible task. The editor flags duplicate tasks and blocks saving if the student, lesson or passage changes. |
| `learning` | Outgoing link only. The shell opens the student’s Mushaf and activities using `id=studentId`. |

## Persistence and visibility

- Use a teacher actor whose `studentIds` contains the assigned roster. The workspace intersects it with each student’s teacher, verifies lesson membership and filters assessments by teacher, lesson and student. The connected service remains authoritative.
- A scheduled lesson can show “Excuse under review” on Today, in the schedule and beside the student in the roster, attendance and assessment. The next teacher snapshot removes a withdrawn or rejected request. The teacher sees no family message, contact details or office reply. See [the visibility rules and QA steps](../../docs/teacher-excuses.md).
- Attendance saves a batch of private evaluation drafts. A pending request leaves a new mark blank and requires an individual choice. “Mark remaining present” skips those students. An approved excuse prefills “Excused” only when there is no existing mark. A published report can be edited and republished. Published attendance is protected from bulk changes.
- Online access holds require an individual attendance choice unless there is already a saved mark or approved excuse. During a roster search the bulk attendance action applies only to matching, eligible students.
- A changed attendance record, excuse or hold blocks the batch. If the lesson and roster are unchanged, the teacher can reload affected students and retain the other marks. A changed lesson requires reviewing the roll call again. Reloading never saves a mark.
- Legacy Quran drafts store blanks as zeros in the four original score fields. Detailed Quran and football scores preserve explicitly entered zeros. Published zeros for attended lessons remain valid. Correcting an absence starts with empty scores. Changing to an absence or switching scoring formats requires confirmation before discarding scores or classwork.
- Assignment and revision passages belong to reports. Dated study-plan tasks are separate records, visible to families on save. Verse and optional word marks use the shared Quran package. Word numbers start at one, excluding standalone pause signs.
- Family notices are in-app records created only after preview and explicit posting. Teachers do not receive a history of family notices. Daily summary snapshots use the teacher’s own completed work records with IDs starting with `teacher-day-`. Updating the same date reuses its record.
- Failed saves stay on the form. Switching between local student panels or new and extra lesson forms retains input. Leaving the route unmounts the form. Save an evaluation draft before navigating elsewhere.
- On a conflict, review the shell update first. Attendance, evaluation and report-based task forms ask before replacing unsaved edits. When a passage disappears from an otherwise accessible published report, the teacher can copy local notes and return to the report. The task cannot be saved from that removed passage.
- `useTeacherSave` prevents a second write before the shell busy flag arrives. A response after leaving the form cannot redirect the new screen. A failed attempt leaves a bilingual retry message beside the action.

## ملاحظات للمطوّر

- تحسب `FamilyExcuses` اعتذارات الطلاب الظاهرين في الحصة مرة واحدة لكل طالب. إذا كان للطالب طلب معتمد وآخر معلّق، يظهر المعتمد وحده. راجع ملخّص الاعتذارات قبل زر الحضور الجماعي، بما في ذلك حالة عدم وجود طلبات.
- يميّز `assessmentStarted` مسودّة التقييم عن سجلّ الحضور وحده. لاختبار الاستكمال، سجّل حضور طالبين ثم احفظ درجة صفر في التقييم التفصيلي للطالب الثاني وحده. عند العودة إلى «اليوم» يجب أن يحمل زر المتابعة اسمه ويفتح تقييمه.
- اختبر قائمة الطلاب عند بداية الحصة ونهايتها بتوقيت القاهرة. تظهر الحصة الجارية حتى موعد انتهائها ثم ينتقل العرض إلى الحصة المقبلة إن وُجدت.
- لاختبار تعارض الحضور، سجّل تأخّر طالب، ثم غيّر حالة اعتذار طالب آخر في بيانات الاختبار. افتح آخر نسخة واختر «استبدال الحالات المتغيّرة فقط». تأكّد من بقاء تأخّر الطالب الأول ومن عدم الحفظ قبل الضغط على «حفظ الحضور».

## Checks

Run the logic, bilingual React Native Web rendering and isolated SQLite integration tests with Node 26 from Windows Command Prompt.

```cmd
cd /d "C:\path\to\awtad-academy"
node --import tsx --test src/teacher/workspace.test.ts src/teacher/render.test.cjs src/teacher/workflow.test.cjs src/teacher/football.test.ts src/teacher/persistence.test.cjs src/teacher/excuses.test.cjs server/teacherExcuses.test.ts
```

```cmd
cd /d "C:\path\to\awtad-academy"
node node_modules/typescript/bin/tsc --noEmit
```

The rendering tests use the project’s installed React Native Web and SVG implementations in a test process. The mounted controls in `workflow.test.cjs` exercise Enter, filtering, draft recovery, recipient review and plan saves at a simulated width of 320 pixels. Device layout and native keyboard behavior still need shell-level checks.
