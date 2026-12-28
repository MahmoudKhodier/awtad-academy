import { lessonEnd, lessonEnded, lessonStamp, type LessonClock } from '../core/lessonTime'
import { attendanceHolds } from '../core/attendance'
import type { Academy, Activity, Actor, Attendance, Evaluation, Lesson, PlanItem, Student, Ticket } from '../core/types'
import { attended, detailedKeys, footballKeys, noQuranScores, quranKeys } from '../core/assessment'
export { attended, averages } from '../core/assessment'

export function byTime(a: Lesson, b: Lesson) {
  return a.date.localeCompare(b.date) || a.time.localeCompare(b.time)
}

/** Keep a running overnight lesson in view. A legacy ambiguous time can only be grouped by day. */
export function upcomingLesson(lesson: Lesson, date: string, stamp: number) {
  if (lesson.status !== 'scheduled') return false
  const end = lessonEnd(lesson)
  return Number.isFinite(end) ? end > stamp : lesson.date >= date
}

/** Shared by the connected projection and the full offline demo. */
export function teacherRoster(data: Academy, actor: Actor) {
  const staff = data.people.find(p => p.id === actor.id)
  if (actor.role !== 'teacher' || !actor.id || (staff && (!staff.active || staff.role !== 'teacher'))) return
  const allowed = new Set(actor.studentIds)
  const students = data.students.filter(s => s.teacherId === actor.id && allowed.has(s.id))
  const studentById = new Map(students.map(s => [s.id, s]))
  const lessons = data.lessons.filter(l => l.teacherId === actor.id && l.studentIds.every(id => studentById.has(id)))
  const lessonById = new Map(lessons.map(l => [l.id, l]))
  return { students, studentById, lessons, lessonById }
}

export function visibleExcuse(ticket: Ticket, lessonById: ReadonlyMap<string, Lesson>):
  ticket is Ticket & { kind: 'excuse'; lessonId: string; status: 'pending' | 'approved' } {
  if (ticket.kind !== 'excuse' || !ticket.lessonId) return false
  const lesson = lessonById.get(ticket.lessonId)
  if (!lesson?.studentIds.includes(ticket.studentId)) return false
  return ticket.status === 'approved' || (ticket.status === 'pending' && lesson.status === 'scheduled')
}

/** Resolve every detail route through this scope, even with a full demo snapshot. */
export function teacherScope(data: Academy, actor: Actor) {
  const roster = teacherRoster(data, actor)
  if (!roster) return
  const { students, studentById, lessons, lessonById } = roster
  lessons.sort(byTime)
  const excuses = new Map<string, Map<string, 'pending' | 'approved'>>()
  for (const ticket of data.tickets) {
    if (!visibleExcuse(ticket, lessonById)) continue
    const { lessonId, studentId, status } = ticket
    if (!excuses.has(lessonId)) excuses.set(lessonId, new Map())
    const byStudent = excuses.get(lessonId)!
    // A second guardian may have filed another request for the same seat.
    if (byStudent.get(studentId) !== 'approved') byStudent.set(studentId, status)
  }
  const excuseStatus = (lessonId: string, studentId: string) => excuses.get(lessonId)?.get(studentId)
  const evaluations = data.evaluations.filter(e =>
    e.teacherId === actor.id && studentById.has(e.studentId) &&
    lessonById.get(e.lessonId)?.studentIds.includes(e.studentId)
  ).sort((a, b) => byTime(lessonById.get(b.lessonId)!, lessonById.get(a.lessonId)!) ||
    b.createdAt.localeCompare(a.createdAt))
  const held = actor.onlineHolds ? new Set(actor.onlineHolds.map(h => h.studentId)) :
    new Set(attendanceHolds(data, Array.from(studentById.keys())).keys())
  const reports = new Map<string, Map<string, Evaluation>>()
  for (const report of evaluations) {
    if (!reports.has(report.lessonId)) reports.set(report.lessonId, new Map())
    reports.get(report.lessonId)!.set(report.studentId, report)
  }
  return {
    isHeld: (lesson: Lesson, id: string) => lesson.status === 'scheduled' && lesson.activity === 'online' && held.has(id),
    teacherId: actor.id, students, studentById, lessons, lessonById, evaluations,
    plan: data.plan.filter(x => studentById.has(x.studentId)),
    progress: data.progress.filter(x => studentById.has(x.studentId)),
    daily: data.work.filter(x => x.staffId === actor.id && x.id.startsWith('teacher-day-'))
      .sort((a, b) => b.date.localeCompare(a.date)),
    excuseStatus,
    hasExcuse: (lessonId: string, studentId: string) => excuseStatus(lessonId, studentId) === 'approved',
    report: (lessonId: string, studentId: string) => reports.get(lessonId)?.get(studentId),
    members: (lesson: Lesson) => lesson.studentIds.map(id => studentById.get(id))
      .filter((s): s is Student => !!s),
  }
}

export type Scope = NonNullable<ReturnType<typeof teacherScope>>

/** A plan is family-visible immediately. Check access even if a passage was just removed. */
export function reportPlanSource(scope: Scope, report: Evaluation) {
  const student = scope.studentById.get(report.studentId)
  const lesson = scope.lessonById.get(report.lessonId)
  const current = scope.report(report.lessonId, report.studentId)
  if (!current?.published || current.id !== report.id || !student || student.activity === 'football' ||
    !lesson || lesson.activity === 'football' || lesson.status === 'cancelled') return
  return { current, student, lesson }
}

export function reportTask(scope: Scope, report: Evaluation, key: 'assignment' | 'review') {
  const source = reportPlanSource(scope, report)
  if (!source) return
  const { current, student, lesson } = source
  const passage = current[key]
  if (!passage) return
  const kind: PlanItem['kind'] = key === 'assignment' ? 'memorize' : 'revise'
  return { student, kind, passage, reportId: current.id, lesson }
}

// Legacy Quran drafts use zero for blanks. A detailed or football zero is an entered score.
export function hasDraftScores(report: Evaluation, activity: Activity) {
  return activity === 'football' ? footballKeys.some(key => report.football?.[key] !== undefined) :
    report.quran ? detailedKeys.some(key => report.quran?.[key] !== undefined) : quranKeys.some(key => report[key] !== 0)
}

export function assessmentStarted(report: Evaluation | undefined, activity: Activity) {
  return !!report && !report.published && !!(report.notes.trim() || hasDraftScores(report, activity) ||
    (activity !== 'football' && (report.work || report.assignment || report.review || report.marks?.length)))
}

export function lessonWork(scope: Scope, lesson: Lesson) {
  const members = scope.members(lesson)
  const pending = members.filter(s => !scope.report(lesson.id, s.id)?.published)
  const missing = pending.filter(s => !scope.report(lesson.id, s.id))
  const drafts = pending.filter(s => assessmentStarted(scope.report(lesson.id, s.id), lesson.activity))
  return { members, pending, missing, drafts, published: members.length - pending.length }
}

export function nextStudent(scope: Scope, lesson: Lesson, current: Student) {
  const members = scope.members(lesson)
  const idx = members.findIndex(s => s.id === current.id)
  if (idx < 0 || lesson.status === 'cancelled') return
  return [...members.slice(idx + 1), ...members.slice(0, idx)]
    .find(s => !scope.report(lesson.id, s.id)?.published)
}

export function queue(scope: Scope, date: string, now: LessonClock = Date.now()) {
  const stamp = lessonStamp(now)
  const todo: Lesson[] = [], done: Lesson[] = []
  for (const lesson of scope.lessons) {
    if (lesson.status === 'cancelled' || lesson.date > date) continue
    const { members, pending } = lessonWork(scope, lesson)
    if (!members.length) continue
    if (lesson.status !== 'complete' || pending.length || !lessonEnded(lesson, stamp)) todo.push(lesson)
    else if (lesson.date === date) done.push(lesson)
  }
  const upcoming = scope.lessons.find(l => l.status === 'scheduled' && l.date > date)
  return { todo, done, upcoming }
}

export const attendanceOptions: Attendance[] = ['present', 'late', 'absent', 'excused']

/** Published attendance is corrected explicitly in the report editor. */
export function attendanceChanges(scope: Scope, lesson: Lesson, choices: ReadonlyMap<string, Attendance>,
  newId: () => string, now: string) {
  const changes: Evaluation[] = []
  if (lesson.teacherId !== scope.teacherId || lesson.status === 'cancelled') return changes
  for (const student of scope.members(lesson)) {
    const existing = scope.report(lesson.id, student.id)
    const attendance = choices.get(student.id)
    if (!attendance || existing?.published || existing?.attendance === attendance) continue
    if (existing && lesson.activity !== 'football') {
      const draft = { ...existing, ...(!attended(attendance) && noQuranScores), attendance }
      if (!attended(attendance)) {
        delete draft.quran
        delete draft.schoolPercent
        delete draft.work
      }
      changes.push(draft)
    } else {
      const draft: Evaluation = {
        id: existing?.id ?? newId(), teacherId: scope.teacherId, lessonId: lesson.id, studentId: student.id,
        attendance, ...noQuranScores, notes: existing?.notes ?? '', published: false, createdAt: existing?.createdAt ?? now,
      }
      if (attended(attendance) && existing?.football && attended(existing.attendance)) draft.football = existing.football
      changes.push(draft)
    }
  }
  return changes
}

export function recentEvaluations(evaluations: Evaluation[], now: number) {
  return evaluations.filter(e => {
    const age = now - Date.parse(e.createdAt)
    return age >= 0 && age <= 86400000
  }).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

export function reportCounts(scope: Scope, reports: readonly Evaluation[]) {
  let published = 0, drafts = 0
  for (const report of reports) {
    const lesson = scope.lessonById.get(report.lessonId)!
    if (report.published) published++
    else if (assessmentStarted(report, lesson.activity)) drafts++
  }
  return { published, drafts, attendanceOnly: reports.length - published - drafts }
}

export function dailyTotals(scope: Scope, date: string, now: LessonClock = Date.now()) {
  const stamp = lessonStamp(now)
  const lessons = scope.lessons.filter(l => l.date === date && l.status !== 'cancelled')
  const reports = scope.evaluations.filter(e => {
    const lesson = scope.lessonById.get(e.lessonId)!
    return lesson.date === date && lesson.status !== 'cancelled'
  })
  const count = (status: Attendance) => reports.filter(e => e.attendance === status).length
  const seats = lessons.reduce((n, l) => n + l.studentIds.length, 0)
  return {
    lessons, completed: lessons.filter(l => l.status === 'complete' && lessonEnded(l, stamp)).length,
    present: count('present'), absent: count('absent'), late: count('late'), excused: count('excused'),
    unmarked: seats - reports.length, ...reportCounts(scope, reports),
  }
}
