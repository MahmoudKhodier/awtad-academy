import type { Academy, Actor, Entry, Lesson, Person, Student } from '../core/types'
import { canonicalCode } from '../core/codes'
import { normalize } from '../core/time'
import { attended, averages, reportGrade, isFootballReport, lessonReport } from '../core/assessment'

export type FacultyKind = 'faculty' | 'reminder' | 'monthly' | 'nomination' | 'slot' | 'quality' | 'points' | 'rating'
export type Fields = Entry['fields']

/** Preserve the report or nomination order within exact and partial matches. */
export function pickerSearch(items: (Person | Student)[], search: string) {
  const query = normalize(search)
  if (!query) return { found: items, target: undefined }
  const code = canonicalCode(search)
  const words = query.split(' ')
  const exact: Student[] = [], other: (Person | Student)[] = []
  for (const person of items) {
    if ('code' in person && canonicalCode(person.code) === code) exact.push(person)
    else {
      const text = normalize([person.name, person.nameEn, 'code' in person ? person.code : ''].join(' '))
      if (words.every(word => text.includes(word))) other.push(person)
    }
  }
  const found = [...exact, ...other]
  return { found, target: exact.length === 1 || found.length === 1 ? found[0] : undefined }
}

export function validDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
}

export { shiftMonth } from '../core/time'

export function newest(a: Entry, b: Entry) {
  return (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt) || b.id.localeCompare(a.id)
}

// Filter again for the local demo, which can hold several families in the same snapshot.
export function scope(data: Academy, actor: Actor, selected?: Student) {
  const member = data.people.find(s => s.id === actor.id && s.active && s.role === actor.role)
  const office = !!member && (actor.role === 'manager' || actor.role === 'coordinator')
  const parent = actor.role === 'parent'
  const linked = new Set(actor.studentIds)
  const child = parent && actor.id ? data.students.find(s => s.id === selected?.id && linked.has(s.id)) : undefined
  const teachers = data.people.filter(p => p.active && p.role === 'teacher' && !!actor.id &&
    (office || (parent && p.id === child?.teacherId) || (actor.role === 'teacher' && p.id === actor.id)))
  const ids = new Set(teachers.map(p => p.id))
  const students = data.students.filter(s => ids.has(s.teacherId) &&
    (office || (parent ? s.id === child?.id : linked.has(s.id))))
  const roster = new Set(students.map(s => s.id))
  const entries = data.entries.filter(e => {
    if (parent) {
      if (!child || !actor.id) return false
      if (e.kind === 'monthly') return e.studentId === child.id && e.fields.published === '1'
      if (e.staffId !== child.teacherId) return false
      if (e.kind === 'slot') return !e.studentId && e.fields.active === '1'
      return e.kind === 'rating' && e.studentId === child.id && e.authorId === actor.id
    }
    if (!e.staffId || !ids.has(e.staffId)) return false
    switch (e.kind) {
      case 'rating': case 'monthly': case 'nomination':
        return !!e.studentId && (office || roster.has(e.studentId))
      case 'faculty': case 'reminder': case 'quality': case 'points': case 'slot':
        return !e.studentId
      default: return false
    }
  }).sort(newest)
  const lessons = data.lessons.filter(l => l.status !== 'cancelled' && ids.has(l.teacherId) &&
    (office || (parent ? l.studentIds.some(id => linked.has(id)) : l.studentIds.every(id => roster.has(id)))))
    .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time))
  return { teachers, students, entries, lessons, office, parent, child }
}
export type Scope = ReturnType<typeof scope>

export function makeEntry(authorId: string, staffId: string, kind: FacultyKind, fields: Fields,
  id: string, now: string, studentId?: string, prior?: Entry): Entry {
  if (prior) {
    if (prior.staffId !== staffId || prior.kind !== kind || prior.studentId !== studentId ||
      (kind === 'rating' && prior.authorId !== authorId)) throw new Error('Invalid entry address')
    return { ...prior, updatedAt: now, fields: { ...prior.fields, ...fields } }
  }
  return { id, kind, authorId, staffId, ...(studentId ? { studentId } : {}), createdAt: now, fields }
}

// Publish a deduction only with the initial observation. Later corrections are made in the points ledger.
export function observationBatch(feedback: Entry, deduction: string | undefined, pointsId: string) {
  if (feedback.kind !== 'quality' || !feedback.staffId || !validDate(feedback.fields.date) || feedback.studentId) {
    throw new Error('Invalid lesson observation')
  }
  if (feedback.updatedAt || deduction === undefined) return [feedback]
  if (!deduction.trim()) throw new Error('Missing deduction reason')
  return [feedback, makeEntry(feedback.authorId, feedback.staffId, 'points', {
    date: feedback.fields.date, points: '-5', count: '1', reason: deduction.trim(), observation: feedback.id,
  }, pointsId, feedback.createdAt)]
}

function monthlyEvaluations(data: Academy, staffId: string, month: string) {
  const sessions = new Map(data.lessons.filter(l => l.teacherId === staffId && l.status !== 'cancelled' &&
    l.date.startsWith(month + '-')).map(l => [l.id, l]))
  return data.evaluations.filter(e => e.teacherId === staffId && e.published && sessions.get(e.lessonId)?.studentIds.includes(e.studentId))
    .map(e => lessonReport(e, sessions.get(e.lessonId)!))
}

// A browsing aid for nominations. A teacher still explicitly chooses each pupil.
export function pupilAverages(data: Academy, staffId: string, month: string) {
  const totals = new Map<string, { sum: number; count: number }>()
  for (const e of monthlyEvaluations(data, staffId, month)) {
    const total = reportGrade(e)
    if (total === undefined) continue
    const tally = totals.get(e.studentId) ?? { sum: 0, count: 0 }
    tally.sum += total / 10
    tally.count++
    totals.set(e.studentId, tally)
  }
  const scores = new Map<string, number>()
  for (const [id, tally] of totals) scores.set(id, Math.round(10 * tally.sum / tally.count) / 10)
  return scores
}

export function monthlySummary(data: Academy, staffId: string, studentId: string, month: string) {
  const published = monthlyEvaluations(data, staffId, month).filter(e => e.studentId === studentId)
  const { avg } = averages(published)
  return {
    attended: published.filter(e => attended(e.attendance)).length, recorded: published.length,
    absent: published.filter(e => e.attendance === 'absent').length,
    excused: published.filter(e => e.attendance === 'excused').length,
    memorization: avg('memorization'), revision: avg('revision'), tajweed: avg('tajweed'), behavior: avg('behavior'),
    ...(published.some(e => e.quran) && { commitment: avg('commitment'), manners: avg('manners') }),
    ...(published.some(isFootballReport) && { football: {
      skill: avg('skill'), fitness: avg('fitness'), teamwork: avg('teamwork'), conduct: avg('conduct'),
    } }),
  }
}

export function outstanding(data: Academy, lessons: Lesson[], date: string) {
  const published = new Set(data.evaluations.filter(e => e.published).map(e => [e.teacherId, e.lessonId, e.studentId].join('/')))
  return lessons.filter(l => l.status !== 'cancelled' && l.date === date &&
    (l.status !== 'complete' || l.studentIds.some(id => !published.has([l.teacherId, l.id, id].join('/')))))
}

export function pointValue(fields: Fields) {
  if (!/^-?[1-9]\d{0,5}$/.test(fields.points) || !/^[1-9]\d{0,3}$/.test(fields.count ?? '1')) return undefined
  return Number(fields.points) * Number(fields.count ?? '1')
}

export function pointSummary(entries: Entry[], date: string) {
  const totals = new Map<string, { day: number; month: number }>()
  const month = date.slice(0, 7)
  for (const e of entries) {
    if (e.kind !== 'points' || !e.staffId || !validDate(e.fields.date) || !e.fields.date.startsWith(month)) continue
    const amount = pointValue(e.fields)
    if (amount === undefined) continue
    const item = totals.get(e.staffId) ?? { day: 0, month: 0 }
    item.month += amount
    if (e.fields.date === date) item.day += amount
    totals.set(e.staffId, item)
  }
  return totals
}

export function validScore(score: string) {
  return /^(?:[0-9]|10)$/.test(score)
}
