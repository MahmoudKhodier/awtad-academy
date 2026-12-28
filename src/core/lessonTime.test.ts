import test from 'node:test'
import assert from 'node:assert/strict'
import type { Academy, Entry, Lesson, Mutation } from './types'
import { demoActor, emptyAcademy } from './seed'
import { clockAt, nextClasses } from './time'
import { lessonClock, lessonEnd, lessonEnded, lessonStamp, lessonStart, lessonStarted, validLessonCompletions } from './lessonTime'
import { attendanceHolds } from './attendance'
import { dues, paymentHold, refundEstimate, tuitionEntry } from '../billing/model'
import { cairoInstant } from '../requests/cairo'
import { calculate, calculationFields, calculationMatches, delivered } from '../payops/salary'
import { dailyTotals, queue, teacherScope } from '../teacher/workspace'
import { conflict, lessonError, type LessonInput } from '../teacher/validation'

const spring: Lesson = { id: 'class', date: '2026-04-23', time: '23:30', duration: 90, status: 'complete',
  teacherId: 'teacher', studentIds: ['pupil'], title: 'Example', titleEn: '', activity: 'online' }
const end = Date.parse('2026-04-23T23:00:00Z')
const fall = { ...spring, date: '2026-10-29', time: '22:30' }

function school(lesson: Lesson): Academy {
  const createdAt = '2026-04-01T00:00:00Z'
  return { ...emptyAcademy(), lessons: [lesson],
    people: [{ id: 'teacher', name: 'Teacher', nameEn: '', role: 'teacher', active: true }],
    students: [{ id: 'pupil', name: 'Pupil', nameEn: '', teacherId: 'teacher', code: '', activity: 'online',
      branch: '', level: '', email: '' }],
    evaluations: [{ id: 'mark', lessonId: lesson.id, studentId: 'pupil', teacherId: 'teacher', published: true,
      attendance: 'present', memorization: 1, revision: 1, tajweed: 1, behavior: 1, notes: '', createdAt }],
    entries: [{ id: 'rate', kind: 'payRate', staffId: 'teacher', authorId: 'manager', createdAt,
      fields: { currency: 'EGP', month: '2026-04', amount: '10001', basis: 'hour', version: '1' } }] }
}

test('Cairo starts agree with booking around both transitions and across seasons', () => {
  for (const date of ['2024-02-29', '2026-01-05', '2026-04-23', '2026-04-24', '2026-07-01', '2026-10-29', '2026-10-30']) {
    for (const time of ['00:00', '00:59', '01:00', '12:30', '22:59', '23:00', '23:59']) {
      assert.equal(lessonStart({ date, time }), cairoInstant(date, time) ?? NaN, date + ' ' + time)
    }
  }
  for (const patch of [{ date: '2026-02-29' }, { time: '24:00' }, { date: '2026-04-24', time: '00:30' },
    { date: '2026-10-29', time: '23:15' }, { duration: 0 }, { duration: 721 }, { duration: 1.5 }]) {
    const lesson = { ...spring, ...patch }
    assert.equal(lessonEnded(lesson, new Date('2030-01-01Z')), false)
    assert.deepEqual(delivered(school(lesson), lesson.date.slice(0, 7), undefined, new Date('2030-01-01Z')), [])
  }
  assert.equal(lessonEnded(spring, Infinity), false)
})

test('the first start and elapsed end are separate inclusive boundaries, including the spring gap', () => {
  const start = Date.parse('2026-04-23T21:30:00Z')
  assert.equal(lessonStarted(spring, start - 1), false)
  assert.equal(lessonStarted(spring, start), true)
  assert.equal(lessonEnd(spring), end)
  const early = clockAt(new Date('2026-04-23T22:15:00Z'))
  assert.deepEqual(early, { date: '2026-04-24', time: '01:15' })
  assert.equal(lessonEnded(spring, early), false)
  assert.equal(lessonEnded(spring, end - 1), false)
  assert.equal(lessonEnded(spring, new Date(end)), true)
  const scheduled = { ...spring, status: 'scheduled' as const }
  assert.deepEqual(nextClasses([scheduled], 'pupil', early), [scheduled])
  assert.deepEqual(nextClasses([scheduled], 'pupil', end), [])
  const data = school(spring)
  const scope = teacherScope(data, demoActor('teacher', data))!
  assert.equal(dailyTotals(scope, spring.date, early).completed, 0)
  assert.equal(dailyTotals(scope, spring.date, end).completed, 1)
  const dayScope = teacherScope(school(fall), demoActor('teacher', data))!
  assert.deepEqual(queue(dayScope, fall.date, lessonEnd(fall) - 1).done, [])
  assert.deepEqual(queue(dayScope, fall.date, lessonEnd(fall)).done, [fall])
})

test('one repeated Cairo minute can precede or follow the same elapsed end', () => {
  const first = lessonClock(new Date('2026-10-29T20:15:00Z'))
  const second = lessonClock(new Date('2026-10-29T21:15:00Z'))
  assert.equal(first.time, '23:15')
  assert.equal(second.time, first.time)
  assert.equal(lessonEnd(fall), Date.parse('2026-10-29T21:00:00Z'))
  assert.equal(lessonEnded(fall, first), false)
  assert.equal(lessonEnded(fall, second), true)
  assert.ok(Number.isNaN(lessonStamp({ date: first.date, time: first.time })))
  assert.equal(delivered(school(fall), '2026-10', 'teacher', first).length, 0)
  assert.equal(delivered(school(fall), '2026-10', 'teacher', second).length, 1)
})

test('same-day future reports do not count toward holds or pay, and refunds close at the first start', () => {
  const data = school({ ...spring, date: '2026-06-10', time: '16:00', duration: 30 })
  data.lessons.push({ ...data.lessons[0], id: 'second', time: '18:00' })
  data.evaluations.push({ ...data.evaluations[0], id: 'mark2', lessonId: 'second' })
  const term = { id: 'term', studentId: 'pupil', activity: 'online' as const, status: 'active' as const,
    start: '2026-06-01', end: '2026-06-30', sessions: 4 }
  data.subscriptions.push(term)
  const createdAt = '2026-06-01T00:00:00Z'
  data.entries.push(tuitionEntry(term, { mode: 'current', cadence: 'month', amount: '10000', currency: 'EGP' },
    'manager', createdAt), { kind: 'receipt', id: 'receipt', authorId: 'parent', studentId: 'pupil', createdAt,
    fields: { amount: '3000', month: '2026-06', currency: 'EGP', status: 'approved', purpose: 'subscription' } })
  const at = (time: string) => lessonClock(new Date('2026-06-10T' + time + 'Z'))
  const noon = at('09:00')
  assert.equal(refundEstimate(data, 'pupil', term.id, noon)?.estimate, 2700n)
  assert.equal(refundEstimate(data, 'pupil', term.id, at('13:00'))?.estimate, 0n)
  for (const [now, count] of [[noon, 0], [at('13:00'), 0], [at('13:30'), 1], [at('15:29:59.999'), 1],
    [at('15:30'), 2]] as const) {
    assert.equal(dues(data, 'pupil', now.date, now)[0].consumed, count)
    assert.equal(delivered(data, '2026-06', 'teacher', now).length, count)
    assert.equal(paymentHold(data, 'pupil', now.date, now), count === 2)
  }
  for (const row of data.evaluations) row.attendance = 'absent'
  assert.equal(attendanceHolds(data, ['pupil'], at('15:29:59.999')).size, 0)
  assert.equal(attendanceHolds(data, ['pupil'], at('15:30')).get('pupil')?.lessonId, 'second')
})

test('a frozen instant controls pay evidence, total minutes and approval recalculation', t => {
  const data = school(spring)
  const before = new Date(end - 1)
  t.mock.method(Date, 'now', () => end + 60_000)
  assert.equal(delivered(data, '2026-04', 'teacher', clockAt(new Date('2026-04-23T22:15Z'))).length, 0)
  assert.equal(calculate(data, 'teacher', '2026-04', 'EGP', [], undefined, before)?.valid, false)
  const pay = calculate(data, 'teacher', '2026-04', 'EGP', [], undefined, end)!
  assert.equal(pay.detail.minutes, 90)
  assert.equal(pay.amount, '15002')
  const salary: Entry = { ...data.entries[0], kind: 'salary', id: 'pay', fields: {
    ...calculationFields(pay.detail), amount: pay.amount, currency: 'EGP', month: '2026-04' } }
  assert.equal(calculationMatches(salary, data, before), false)
  assert.equal(calculationMatches(salary, data, end), true)
})

test('server and demo guard both the original and submitted end, including mixed batches', () => {
  const prior = { ...spring, status: 'scheduled' as const }
  const data = school(prior)
  const edit = (record: Lesson): Mutation => ({ collection: 'lessons', record })
  assert.equal(validLessonCompletions(data, [edit(prior)], end - 1), true)
  assert.equal(validLessonCompletions(data, [edit(spring)], end - 1), false)
  assert.equal(validLessonCompletions(data, [edit({ ...spring, duration: 15 })], end - 1), false)
  assert.equal(validLessonCompletions(data, [edit({ ...spring, time: '13:00' })], end - 1), false)
  assert.equal(validLessonCompletions(data, [edit(spring), edit({ ...spring, id: 'later', duration: 91 })], end), false)
  assert.equal(validLessonCompletions(data, [edit({ ...spring, duration: 91 })], end), false)
  assert.equal(validLessonCompletions(data, [edit(spring)], end), true)
})

test('teacher scheduling checks real overlaps and explains non-unique times', () => {
  const form: LessonInput = { ...spring, date: '2026-04-24', time: '01:59', duration: '30',
    status: 'scheduled', meetingUrl: '', browserUrl: '', meetingId: '', note: '', location: '' }
  assert.equal(conflict(form, [spring]), spring)
  assert.equal(conflict({ ...form, time: '02:00' }, [spring]), undefined)
  const error = lessonError({ ...form, time: '٠٠:٣٠' }, new Set(['pupil']), [], (_, en) => en)
  assert.match(error!, /Cairo/)
})
