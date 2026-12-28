import { getAyahByKey } from '../../packages/quran'
import { isFootballReport, type LessonReport } from '../core/assessment'
import { dayLabel, plusDays, relativeDay, weekday } from '../core/time'
import { canView } from '../reminders/model'
import type { Activity, Evaluation, Lang, Lesson, PlanItem, ProgressEntry, T } from '../core/types'
import { collectMarks, restoreMarks } from '../learning/marks'
import { monthly, score, type FamilyProps, type studentInfo } from './model'

type Info = ReturnType<typeof studentInfo>

// Keep weekdays for families who know their regular slot. Include the year
// outside the current Cairo year so an archived date cannot look upcoming.
export function familyDay(date: string, lang: Lang, today: string, relative = false) {
  const day = dayLabel(date, lang)
  const label = relative ? relativeDay(date, lang, today) : day
  return label === day && date.slice(0, 4) !== today.slice(0, 4) ? day + ' ' + date.slice(0, 4) : label
}

export function scheduleKind(lessons: Lesson[], fallback: Activity) {
  if (!lessons.length) return fallback === 'football' ? 'football' : 'lessons'
  if (!lessons.some(l => l.activity === 'football')) return 'lessons'
  return lessons.every(l => l.activity === 'football') ? 'football' : 'mixed'
}

export function instructor(lesson: Lesson, name: string, t: T) {
  return lesson.activity === 'football' ? t('المدرب ', 'Coach ') + name : name
}

// The family composer can only address the child's current, active staff member.
export function canAskInstructor(p: FamilyProps, lesson?: Lesson) {
  const { student, data } = p
  if (!canView(p, student.id)) return false
  const current = data.students.find(child => child.id === student.id)!
  return (!lesson || lesson.teacherId === current.teacherId) &&
    data.people.some(person => person.id === current.teacherId && person.role === 'teacher' && person.active)
}

// Plan items are dated, not attached to lesson IDs. Only a published report
// identifies a specific lesson's homework. Otherwise offer that day's task.
export function lessonReading(info: Info, lesson: Lesson) {
  if (lesson.activity === 'football' || lesson.status === 'cancelled') return
  const report = info.reports.find(r => r.lessonId === lesson.id)
  if (report?.assignment || report?.review) {
    return { id: report.id, sub: report.assignment ? 'assignment' : 'review' }
  }
  const items = info.plan.filter(item => item.date === lesson.date)
  const task = items.find(item => !item.done) ?? items[0]
  if (task) return { id: task.id, ...(task.kind === 'listen' && { sub: 'listen' }) }
}

// A teacher can publish homework in a report without creating a weekly plan.
// A newer report with no homework should not revive an old assignment.
export function reportHomework(info: Info) {
  if (info.plan.length) return
  const report = info.reports.find(r => r.lessonActivity !== 'football' && info.lessonById.get(r.lessonId)?.status !== 'cancelled')
  if (!report || (!report.assignment && !report.review)) return
  const lesson = info.lessonById.get(report.lessonId)!
  return { report, lesson, passage: report.assignment ?? report.review!, kind: report.assignment ? 'memorize' as const : 'revise' as const }
}

// Use the same rolling seven days as Today. Skip weeks without assignments.
export function readingWeeks(plan: PlanItem[], today: string) {
  const start = plusDays(today, -2)
  const firstDay = weekday(start)
  const weekOf = (date: string) => plusDays(date, -((weekday(date) - firstDay + 7) % 7))
  const weeks = new Map<string, PlanItem[]>()
  for (const item of plan) {
    const first = weekOf(item.date)
    const group = weeks.get(first) ?? []
    group.push(item)
    weeks.set(first, group)
  }
  const dates = [...weeks.keys()].sort()
  const initial = dates.find(date => date >= start) ?? dates.at(-1)
  return { weeks, dates, initial, weekOf }
}

// A plan is dated, not tied to a session. Offer each lesson on its date once,
// even when a child has several readings or two lessons that day.
export function planDayLinks(info: Info, rows: PlanItem[]) {
  const first = new Map<string, string>()
  for (const item of rows) if (!first.has(item.date)) first.set(item.date, item.id)
  const reports = new Map(info.reports.map(r => [r.lessonId, r.id]))
  const links = new Map<string, { lesson: Lesson; reportId?: string }[]>()
  for (const lesson of info.lessons) {
    const key = first.get(lesson.date)
    if (!key || lesson.activity === 'football' || lesson.status === 'cancelled') continue
    const reportId = reports.get(lesson.id)
    if (!reportId && info.approved.has(lesson.id)) continue
    const group = links.get(key) ?? []
    group.push({ lesson, reportId })
    links.set(key, group)
  }
  return links
}

export function recentActivity(entries: ProgressEntry[], studentId: string) {
  return entries.filter(e => e.studentId === studentId)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, 4)
}

export function reportMonths({ reports, lessonById }: Info) {
  const months = new Map<string, LessonReport[]>()
  for (const report of reports) {
    const lesson = lessonById.get(report.lessonId)
    if (!lesson) continue
    const month = lesson.date.slice(0, 7)
    const group = months.get(month) ?? []
    group.push(report)
    months.set(month, group)
  }
  return months
}

export { monthName } from '../core/time'

// Keep reports in lesson order (newest first) within each scoring rubric.
export function reportGroups(rows: LessonReport[]) {
  const groups = new Map<'football' | 'lessons', LessonReport[]>()
  for (const row of rows) {
    if (!row.published) continue
    const kind = isFootballReport(row) ? 'football' : 'lessons'
    const group = groups.get(kind) ?? []
    group.push(row)
    groups.set(kind, group)
  }
  return groups
}

export function reportSummary(rows: LessonReport[]) {
  const grades = rows.map(score).filter((n): n is number => n !== undefined)
  const published = rows.filter(row => row.published)
  const comparable = published.every(row => isFootballReport(row) === isFootballReport(published[0]))
  // Do not describe a change of assessment scale as a change in performance.
  const scales = new Set(published.filter(row=>score(row)!==undefined)
    .map(row=>isFootballReport(row)?'sport':row.schoolPercent!==undefined?'school':row.quran?'detailed':'basic'))
  const compare = comparable && grades.length > 1 && scales.size===1
  const stats = monthly(rows)
  return { ...stats, average: comparable ? stats.average : undefined,
    first: compare ? grades.at(-1) : undefined, latest: compare ? grades[0] : undefined }
}

export function markedVerses(report: Evaluation) {
  const valid = restoreMarks(report.marks)
  const groups = collectMarks({ difficult: [], mastered: [], words: [] }, valid)
  const verses = Array.from(groups, ([key, marks]) => ({ verse: getAyahByKey(key)!, marks }))
  return { verses, incomplete: valid.length !== (report.marks?.length ?? 0) }
}
