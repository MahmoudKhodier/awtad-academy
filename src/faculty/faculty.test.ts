import test from 'node:test'
import assert from 'node:assert/strict'
import type { Academy, Actor, Entry, Evaluation, Lesson, Student } from '../core/types'
import { digits } from '../core/time'
import { calendar, conflict, fitsWindow, validSlot, weekday } from './calendar'
import { makeEntry, monthlySummary, observationBatch, outstanding, pickerSearch, pointSummary, pointValue, pupilAverages, scope, shiftMonth, validDate, validScore } from './model'

const now = '2026-01-01T18:30:30.000Z'
const date = '2026-01-04'
const student: Student = { id: 's1', teacherId: 't1', name: 'Test', nameEn: 'Test', code: 'A1', email: '',
  activity: 'online', branch: '', level: '' }
const parent: Actor = { role: 'parent', id: 'p1', name: 'P', studentIds: ['s1', 's2'] }
const teacher: Actor = { role: 'teacher', id: 't1', name: 'T', studentIds: ['s1', 's3'] }
const manager: Actor = { role: 'manager', id: 'm', name: 'M', studentIds: [] }
const lesson: Lesson = { id: 'l1', date, time: '08:00', duration: 30, studentIds: ['s1'], teacherId: 't1',
  title: 'Study', titleEn: 'Study', activity: 'online', status: 'complete' }
const assessment: Evaluation = { id: 'eval', lessonId: 'l1', studentId: 's1', teacherId: 't1', attendance: 'present',
  memorization: 8, revision: 9, tajweed: 7, behavior: 10, notes: '', createdAt: now, published: true }

function school(overrides: Partial<Academy> = {}): Academy {
  return { revision: 0, people: [
    { id: 't1', role: 'teacher', name: 'T1', nameEn: 'T1', active: true },
    { id: 't2', role: 'teacher', name: 'T2', nameEn: 'T2', active: true },
    { id: 'm', role: 'manager', name: 'M', nameEn: 'M', active: true },
  ], students: [student, { ...student, id: 's2', teacherId: 't2' }, { ...student, id: 's3' }],
  entries: [], lessons: [lesson], evaluations: [assessment], plan: [], tickets: [], registrations: [], notices: [],
  work: [], progress: [], subscriptions: [], ...overrides }
}
const slotFields = { day: '0', time: '08:00', duration: '30', active: '1' }
const slot = makeEntry('t1', 't1', 'slot', slotFields, 'sun', now)
const monthly = makeEntry('t1', 't1', 'monthly', { month: '2026-01', published: '1' }, 'published', now, 's1')
const rating = makeEntry('p1', 't1', 'rating', { score: '9' }, 'myRating', now, 's1')
const privateRows = [
  makeEntry('t1', 't1', 'faculty', { name: 'T' }, 'profile', now),
  makeEntry('t1', 't1', 'reminder', { enabled: '1' }, 'email', now),
  makeEntry('t1', 't1', 'nomination', { month: '2026-01' }, 'nomination', now, 's1'),
  makeEntry('m', 't1', 'quality', { date }, 'observation', now),
  makeEntry('m', 't1', 'points', { date, points: '5' }, 'points', now),
]
const rows: Entry[] = [slot, monthly, rating, ...privateRows,
  { ...slot, id: 'paused', fields: { ...slotFields, active: '0' } }, { ...slot, id: 'otherSlot', staffId: 't2' },
  { ...rating, id: 'anotherGuardian', authorId: 'p2' }, { ...monthly, id: 'sibling', staffId: 't2', studentId: 's2' },
  { ...monthly, id: 'classmate', studentId: 's3' }, { ...monthly, id: 'draft', fields: { published: '0' } },
  { ...monthly, id: 'oldTeacher', staffId: 't2' }, { ...monthly, id: 'salary', kind: 'salary' }]

test('monthly report search keeps duplicate names and codes explicit, and ranks a unique exact code first', () => {
  const first = { ...student, code: '0-A12' }
  const second = { ...student, id: 's2', code: '0-A1' }
  const items = [first, second]
  assert.equal(pickerSearch([first], ' ').target, undefined)
  assert.equal(pickerSearch(items, 'Test').target, undefined)
  assert.equal(pickerSearch(items, '0-a').target, undefined)
  assert.equal(pickerSearch(items, '٠-a١').target, second)
  assert.deepEqual(pickerSearch(items, '۰-A1').found, [second, first])
  assert.equal(pickerSearch([...items, { ...second, id: 's3', code: '۰-a١' }], '0-A1').target, undefined)
  assert.equal(pickerSearch(school().people, 'T').target, undefined)
  assert.equal(pickerSearch(school().people, 'T2').target?.id, 't2')
})

test('a selected child can see only published reports, their teacher’s active slots and this guardian’s rating', () => {
  const data = school({ entries: rows })
  const family = scope(data, parent, student)
  assert.deepEqual(family.entries.map(e => e.id).sort(), ['myRating', 'oldTeacher', 'published', 'sun'])
  assert.deepEqual(family.students, [student])
  assert.equal(family.teachers.length, 1)
  assert.equal(scope(data, parent, data.students[2]).entries.length, 0)
  assert.equal(scope(data, parent).entries.length, 0)
  assert.equal(scope(data, { ...parent, role: 'visitor' }, student).entries.length, 0)
})

test('teacher and active office roles see their own permitted records even with a mixed demo snapshot', () => {
  const data = school({ entries: rows })
  const own = scope(data, teacher)
  assert.deepEqual(own.students.map(s => s.id), ['s1', 's3'])
  assert.ok(own.entries.every(e => e.staffId === 't1' && e.kind !== 'salary'))
  for (const row of privateRows) assert.ok(own.entries.includes(row))
  assert.equal(scope(data, manager).teachers.length, 2)
  assert.equal(scope(data, { ...manager, role: 'coordinator' }).entries.length, 0)
  const inactive = { ...data, people: data.people.map(p => ({ ...p, active: p.id !== 'm' })) }
  assert.equal(scope(inactive, manager).entries.length, 0)
  const reduced = scope(data, { ...teacher, studentIds: [] })
  assert.equal(reduced.lessons.length, 0)
  assert.ok(reduced.entries.every(e => !e.studentId))
})

test('full upserts preserve immutable author and address, and do not overwrite other fields', () => {
  const changed = makeEntry('m', 't1', 'monthly', { published: '0' }, 'unused', '2026-02-01T09:00:00Z', 's1', monthly)
  assert.deepEqual(changed, { ...monthly, updatedAt: '2026-02-01T09:00:00Z', fields: { month: '2026-01', published: '0' } })
  assert.equal(monthly.fields.published, '1')
  assert.throws(() => makeEntry('m', 't1', 'monthly', {}, 'x', now, 's2', monthly))
  assert.throws(() => makeEntry('m', 't2', 'monthly', {}, 'x', now, 's1', monthly))
  assert.throws(() => makeEntry('p2', 't1', 'rating', {}, 'x', now, 's1', rating))
  assert.throws(() => makeEntry('m', 't1', 'nomination', {}, 'x', now, 's1', monthly))
})

test('monthly marks use the lesson month, attended published observations and the assigned teacher only', () => {
  const changes: Partial<Evaluation>[] = [{}, { attendance: 'late', memorization: 9 }, { attendance: 'absent', memorization: 0 },
    { attendance: 'excused' }, { published: false }, { studentId: 's3' }, { teacherId: 't2' }, {}, {}]
  const evaluations = changes.map((v, i) => ({ ...assessment, id: 'r' + i, lessonId: 'l' + i, ...v }))
  const lessons = evaluations.map((e, i): Lesson => ({ ...lesson, id: e.lessonId, date: i === 7 ? '2026-02-01' : date,
    status: i === 8 ? 'cancelled' : 'complete' }))
  const data = school({ lessons, evaluations })
  assert.deepEqual(monthlySummary(data, 't1', 's1', '2026-01'), {
    attended: 2, recorded: 4, absent: 1, excused: 1, memorization: 8.5, revision: 9, tajweed: 7, behavior: 10,
  })
  assert.equal(monthlySummary(data, 't1', 's1', '2025-12').memorization, undefined)
  assert.deepEqual([...pupilAverages(data, 't1', '2026-01')], [['s1', 8.6]])
  assert.equal(pupilAverages(data, 't2', '2026-01').size, 0)
})

test('a group remains outstanding until every evaluation is published and the lesson is complete', () => {
  const group = { ...lesson, studentIds: ['s1', 's3'] }
  const second = { ...assessment, id: 'eval2', studentId: 's3', published: false }
  assert.deepEqual(outstanding(school({ evaluations: [assessment, second] }), [group], date), [group])
  const data = school({ evaluations: [assessment, { ...second, published: true }] })
  assert.deepEqual(outstanding(data, [group, { ...lesson, status: 'cancelled' }], date), [])
  const pending = { ...group, status: 'scheduled' as const }
  assert.deepEqual(outstanding(data, [pending], date), [pending])
  assert.deepEqual(outstanding(data, [pending], '2026-01-05'), [])
})

test('Cairo calendar inputs accept Arabic digits, real leap days and valid weekly times only', () => {
  assert.equal(weekday(date), '0')
  assert.ok(validDate(digits('٢٠٢٤-٠٢-٢٩')))
  assert.equal(validDate('2026-02-29'), false)
  assert.equal(shiftMonth('2026-01', -1), '2025-12')
  assert.equal(shiftMonth('2025-12', 1), '2026-01')
  assert.ok(validSlot({ ...slotFields, time: digits('۲۳:۳۰') }))
  for (const patch of [{ time: '8:00' }, { time: '23:31' }, { time: '12:60' }, { day: '7' },
    { duration: '0' }, { duration: '721' }, { duration: '4.5' }, { duration: '1e2' }]) {
    assert.equal(validSlot({ ...slotFields, ...patch }), false)
  }
})

test('recurring overlaps exclude paused slots, the current record, adjacent times and other teachers', () => {
  const at = (time: string) => ({ ...slotFields, time })
  assert.equal(conflict([slot], 't1', at('08:29')), slot)
  assert.equal(conflict([slot], 't1', at('07:31')), slot)
  assert.equal(conflict([slot], 't1', at('08:30')), undefined)
  assert.equal(conflict([slot], 't1', at('07:30')), undefined)
  assert.equal(conflict([slot], 't1', at('08:00'), slot.id), undefined)
  assert.equal(conflict([{ ...slot, fields: { ...slot.fields, active: '0' } }], 't1', slotFields), undefined)
  assert.equal(conflict([slot], 't2', slotFields), undefined)
  assert.equal(conflict([slot], 't1', { ...slotFields, day: '6' }), undefined)
  assert.ok(fitsWindow(slotFields, '08:00', '08:30', '30'))
  assert.equal(fitsWindow(slotFields, '07:59', '08:29', ''), false)
  assert.equal(fitsWindow(slotFields, '', '', '60'), false)
})

test('calendar subtracts non-cancelled bookings on actual dates, carries midnight and rejects elapsed starts', () => {
  const slots = [{ ...slot, id: 'midnight', fields: { ...slotFields, time: '00:00' } }, slot,
    { ...slot, id: 'malformed', fields: { ...slotFields, time: '25:00' } }]
  const dates = [date, '2026-01-05', '2026-01-11']
  const later = { ...lesson, date: '2026-01-11' }
  const result = calendar(slots, [lesson, { ...later, status: 'cancelled' }, { ...later, teacherId: 't2' },
    { ...later, time: '08:30' }, { ...lesson, date: '2026-01-03', time: '23:50' }], dates, '2026-01-03', '15:00')
  assert.deepEqual(result.map(d => d.items.map(o => o.state)), [['booked', 'booked'], [], ['open', 'open']])
  assert.equal(calendar([slot], [], [date], date, '08:00')[0].items[0].state, 'past')
  assert.equal(calendar([slot], [], [date], date, '07:59')[0].items[0].state, 'open')
})

test('an optional five-point deduction is attached to exactly one new staff observation in the same batch', () => {
  const feedback = makeEntry('m', 't1', 'quality', { date, pupil: 's1', lessonId: 'l1' }, 'review', now)
  assert.deepEqual(observationBatch(feedback, undefined, 'p'), [feedback])
  const batch = observationBatch(feedback, '  Late  ', 'p')
  assert.equal(batch.length, 2)
  assert.deepEqual(batch[1], makeEntry('m', 't1', 'points',
    { date, points: '-5', count: '1', observation: feedback.id, reason: 'Late' }, 'p', now))
  assert.ok(batch.every(e => !e.studentId))
  assert.throws(() => observationBatch(feedback, ' ', 'p'))
  assert.equal(observationBatch({ ...feedback, updatedAt: now }, 'edit', 'p').length, 1)
})

test('points sum signed amounts per teacher, day and month with no malformed values', () => {
  const point = (staffId: string, points: string, count: string, day = date) =>
    makeEntry('m', staffId, 'points', { points, count, date: day }, 'pt', now)
  const totals = pointSummary([point('t1', '3', '2'), point('t1', '-5', '1'), point('t1', '2', '3', '2026-01-02'),
    point('t1', '7', '4', '2025-12-30'), point('t2', '5', '4'), point('t1', '3', '0'), point('t1', '9', '2', '2026-01-32')], date)
  assert.deepEqual(totals.get('t1'), { day: 1, month: 7 })
  assert.deepEqual(totals.get('t2'), { day: 20, month: 20 })
  assert.equal(pointValue({ points: '-4' }), -4)
  for (const value of ['1.5', ' 2', '0', '1e3', '0x40', '-0', '', '9999999']) {
    assert.equal(pointValue({ points: value }), undefined)
  }
  assert.ok(validScore('10') && validScore('0'))
  assert.ok(!validScore('-1') && !validScore('11') && !validScore(''))
})
