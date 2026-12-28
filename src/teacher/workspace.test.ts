import test from 'node:test'
import assert from 'node:assert/strict'
import type { Academy, Actor, Evaluation, Lesson, Student, T } from '../core/types'
import { attendanceChanges, averages, dailyTotals, lessonWork, nextStudent, queue,
  recentEvaluations, teacherScope } from './workspace'
import { assessmentLoss, conflict, evaluationError, evaluationInput, evaluationRecord, lessonError, lessonRecord,
  putMark, readRange, readScore, safeMeeting, validDate, validMark, validTime, type LessonInput } from './validation'

const t: T = (_, en) => en
const now = '2026-05-12T10:15:00.000Z'
const date = '2026-05-12'
const teacher: Actor = { role: 'teacher', name: 'Demo teacher', id: 'teacher', studentIds: ['a', 'b', 'c'] }
function student(id: string, teacherId = teacher.id): Student {
  return { id, teacherId, name: id, nameEn: id, activity: 'online', code: id, email: '', branch: '', level: '' }
}
function lesson(id: string, overrides: Partial<Lesson> = {}): Lesson {
  return { id, date, studentIds: ['a', 'b', 'c'], title: id, titleEn: id, time: '11:00',
    duration: 30, status: 'scheduled', activity: 'online', teacherId: teacher.id, ...overrides }
}
function evaluation(studentId: string, overrides: Partial<Evaluation> = {}): Evaluation {
  return { id: 'report-' + studentId, studentId, attendance: 'present', teacherId: teacher.id, lessonId: 'today',
    memorization: 9, revision: 7, tajweed: 8, behavior: 10, notes: 'demo', published: false, createdAt: now, ...overrides }
}
function data(overrides: Partial<Academy> = {}): Academy {
  return { revision: 1, entries: [], students: teacher.studentIds.map(id => student(id)), lessons: [lesson('today')],
    people: [], evaluations: [], plan: [], progress: [], registrations: [], notices: [], tickets: [], work: [],
    subscriptions: [], ...overrides }
}
const form: LessonInput = {
  title: ' درس ', titleEn: ' Demo ', date, time: '12:00', duration: '30', studentIds: ['a'], status: 'scheduled',
  activity: 'online', note: '', meetingUrl: '', browserUrl: '', meetingId: '', location: '',
}

test('teacher access checks role, staff activity, current assignment and actor roster', () => {
  assert.equal(teacherScope(data(), { ...teacher, role: 'manager' }), undefined)
  assert.equal(teacherScope(data({ people: [{ id: teacher.id, name: 'demo', nameEn: 'demo', role: 'teacher', active: false }] }), teacher), undefined)
  const dataset = data({
    students: [student('a'), student('b', 'another'), student('outside')],
    lessons: [lesson('wrong-roster'), lesson('today', { studentIds: ['a'] }), lesson('else', { teacherId: 'another', studentIds: ['a'] })],
    evaluations: [evaluation('b'), evaluation('a'), evaluation('a', { id: 'e2', teacherId: 'another' }),
      evaluation('a', { id: 'e3', lessonId: 'else' })],
    plan: [{ id: 'p1', studentId: 'b', kind: 'memorize', done: false, date, passage: { surah: 1, from: 1, to: 7 } }],
    progress: [{ id: 'g1', studentId: 'outside', label: 'sample', type: 'read', createdAt: now }],
    work: [{ id: 'teacher-day-hidden', staffId: 'another', completed: true, createdAt: now, title: 'Demo', body: '', date }],
  })
  const scope = teacherScope(dataset, teacher)!
  assert.deepEqual(scope.students.map(s => s.id), ['a'])
  assert.deepEqual(scope.lessons.map(l => l.id), ['today'])
  assert.deepEqual(scope.evaluations.map(e => e.id), ['report-a'])
  assert.deepEqual([scope.plan, scope.progress, scope.daily], [[], [], []])
})

test('queue starts with overdue work and keeps completed lessons with pending reports actionable', () => {
  const dataset = data({
    lessons: [lesson('today'), lesson('later', { date: '2026-05-13' }), lesson('cancelled', { status: 'cancelled' }),
      lesson('overdue', { date: '2026-05-11', status: 'complete' }), lesson('done', { status: 'complete', studentIds: ['b'] })],
    evaluations: [evaluation('b', { lessonId: 'done', published: true })],
  })
  const original = structuredClone(dataset)
  const work = queue(teacherScope(dataset, teacher)!, date)
  assert.deepEqual(work.todo.map(l => l.id), ['overdue', 'today'])
  assert.deepEqual(work.done.map(l => l.id), ['done'])
  assert.equal(work.upcoming?.id, 'later')
  assert.deepEqual(dataset, original)
})

test('attendance updates only changed drafts, keeps scores and marks and creates private records', () => {
  const draft = evaluation('a', { assignment: { surah: 2, from: 1, to: 3 },
    marks: [{ surah: 2, ayah: 3, word: 1, status: 'practice' }] })
  const dataset = data({ evaluations: [draft, evaluation('b', { published: true })] })
  const scope = teacherScope(dataset, teacher)!
  const changes = attendanceChanges(scope, scope.lessons[0],
    new Map([['a', 'late'], ['b', 'absent'], ['c', 'excused'], ['foreign', 'present']]), () => 'new', now)
  assert.equal(changes.length, 2)
  assert.deepEqual(changes[0], { ...draft, attendance: 'late' })
  assert.equal(changes[1].published, false)
  assert.equal(changes[1].studentId, 'c')
  assert.equal(changes[1].attendance, 'excused')
  assert.equal(changes[1].id, 'new')
  assert.equal(draft.attendance, 'present')
  assert.equal(evaluationInput(changes[1]).scores.memorization, '')
  assert.deepEqual(attendanceChanges(scope, lesson('today', { status: 'cancelled' }), new Map([['a', 'late']]), () => 'x', now), [])
})

test('approved excuse flags are scoped to the specific lesson and student', () => {
  const scope = teacherScope(data({ tickets: [{ id: 'ticket', kind: 'excuse', status: 'approved', studentId: 'a',
    lessonId: 'today', createdAt: now, submittedBy: '', message: '' }] }), teacher)!
  assert.equal(scope.hasExcuse('today', 'a'), true)
  assert.equal(scope.hasExcuse('today', 'b'), false)
  assert.equal(scope.hasExcuse('other', 'a'), false)
})

test('next wraps to unfinished students and never reopens an already published report', () => {
  const scope = teacherScope(data({ evaluations: [evaluation('a'), evaluation('b', { published: true })] }), teacher)!
  const current = scope.lessons[0]
  assert.equal(nextStudent(scope, current, student('c'))?.id, 'a')
  assert.equal(nextStudent(scope, current, student('a'))?.id, 'c')
  assert.equal(nextStudent(scope, current, student('outside')), undefined)
  const work = lessonWork(scope, current)
  assert.deepEqual(work.missing.map(s => s.id), ['c'])
  assert.deepEqual(work.pending.map(s => s.id), ['a', 'c'])
  assert.equal(work.published, 1)
  assert.equal(nextStudent(scope, lesson('today', { studentIds: ['a', 'b'] }), student('a')), undefined)
})

test('published averages exclude drafts and missed lessons, include late and explicit zero', () => {
  const summary = averages([evaluation('a', { published: true, revision: 0 }), evaluation('b'),
    evaluation('c', { published: true, attendance: 'absent' }), evaluation('d', { published: true, attendance: 'excused' }),
    evaluation('e', { published: true, attendance: 'late', revision: 9 })])
  assert.equal(summary.count, 2)
  assert.equal(summary.avg('revision'), 4.5)
  assert.equal(averages([]).avg('behavior'), undefined)
})

test('daily archive totals use lesson date, ignore cancellations and keep unmarked count', () => {
  const scope = teacherScope(data({
    lessons: [lesson('today'), lesson('cancelled', { status: 'cancelled' }), lesson('future', { date: '2026-05-14' })],
    evaluations: [evaluation('a', { attendance: 'late' }), evaluation('b', { attendance: 'excused', published: true }),
      evaluation('c', { lessonId: 'cancelled', published: true })],
  }), teacher)!
  assert.deepEqual(dailyTotals(scope, date), { lessons: [lesson('today')], completed: 0,
    present: 0, absent: 0, late: 1, excused: 1, unmarked: 1, drafts: 1, attendanceOnly: 0, published: 1 })
})

test('recent window uses timestamps rather than local calendar boundaries', () => {
  const results = recentEvaluations([evaluation('a', { createdAt: '2026-05-11T10:15:00Z' }),
    evaluation('b', { createdAt: '2026-05-11T10:14:59Z' }), evaluation('c'),
    evaluation('d', { createdAt: '2026-05-12T10:15:01Z' })], Date.parse(now))
  assert.deepEqual(results.map(e => e.studentId), ['c', 'a'])
})

test('Quran metadata bounds, reversed ranges and non-integer numbers', () => {
  assert.deepEqual(readRange({ surah: 2, from: '٢٥٥', to: '۲۸۶' }), { surah: 2, from: 255, to: 286 })
  assert.deepEqual(readRange({ surah: 114, from: '6', to: '6' }), { surah: 114, from: 6, to: 6 })
  for (const [surah, from, to] of [[2, 1, 287], [114, 1, 7], [0, 1, 1], [115, 1, 1], [1, 0, 3], [1, 5, 2], [1, 2.5, 4]]) {
    assert.equal(readRange({ surah, from: String(from), to: String(to) }), undefined)
  }
})

test('verse and 1-based word marks reject invalid positions and replace the same target', () => {
  const verse = { surah: 1, ayah: 1, status: 'practice' as const }
  assert.equal(validMark(verse), true)
  assert.equal(validMark({ ...verse, ayah: 8 }), false)
  for (const word of [-1, 0, 2.5, 300]) assert.equal(validMark({ ...verse, word }), false)
  // Al-Baqarah 2 contains two separate pause signs and seven spoken words.
  assert.equal(validMark({ ...verse, surah: 2, ayah: 2, word: 7 }), true)
  assert.equal(validMark({ ...verse, surah: 2, ayah: 2, word: 8 }), false)
  const first = { ...verse, word: 1 }
  assert.equal(validMark(first), true)
  const updated = { ...first, status: 'mastered' as const }
  assert.deepEqual(putMark([verse, first], updated), [verse, updated])
})

test('draft and publish validate scores, support Arabic decimals, preserve identity and clear removed ranges', () => {
  for (const v of [' ', 'NaN', '0x1', '1e0', '-1', '10.1', '٩٫']) assert.equal(readScore(v), undefined)
  assert.equal(readScore('٩٫٥'), 9.5)
  assert.equal(readScore('۰'), 0)
  assert.equal(readScore('10'), 10)
  const input = evaluationInput()
  assert.equal(evaluationError(input, false, t), undefined)
  assert.ok(evaluationError(input, true, t))
  input.scores = { memorization: '8', revision: '٠', tajweed: '9.5', behavior: '10' }
  input.assignment = { surah: 1, from: '5', to: '8' }
  assert.ok(evaluationError(input, false, t))
  input.assignment.to = '7'
  assert.equal(evaluationError(input, true, t), undefined)
  const published = evaluationRecord(input, lesson('today'), 'a', true, 'original', now)
  assert.equal(published.revision, 0)
  assert.deepEqual(published.assignment, { surah: 1, from: 5, to: 7 })
  const draft = evaluationInput({ ...published, published: false })
  assert.equal(draft.scores.revision, '')
  assert.equal(draft.scores.memorization, '8')
  assert.ok(evaluationError(draft, true, t))
  const update = evaluationInput(published)
  assert.equal(update.scores.revision, '0')
  update.assignment = undefined
  update.attendance = 'absent'
  const edited = evaluationRecord(update, lesson('today'), 'a', true, published.id, published.createdAt)
  assert.equal(edited.id, 'original')
  assert.equal(edited.assignment, undefined)
  assert.equal(edited.tajweed, 0)
  assert.equal(edited.createdAt, now)
})

test('published absence placeholders never become a zero grade after an attendance correction', () => {
  const zero = { memorization: 0, revision: 0, tajweed: 0, behavior: 0 }
  const assignment = { surah: 3, from: 5, to: 6 }
  for (const attendance of ['absent', 'excused'] as const) {
    const report = evaluation('a', { ...zero, attendance, published: true, assignment })
    const form = evaluationInput(report)
    assert.ok(Object.values(form.scores).every(score => score === ''))
    assert.equal(assessmentLoss(form, t), undefined)
    assert.equal(evaluationError(form, true, t), undefined)
    assert.deepEqual(evaluationRecord(form, lesson('today'), 'a', true, report.id, now).assignment, assignment)
    form.attendance = 'late'
    assert.ok(evaluationError(form, true, t))
    form.detailed = true
    assert.ok(evaluationError(form, true, t))
    form.scores.memorization = '٠'
    assert.equal(evaluationError(form, true, t), undefined)
    assert.deepEqual(evaluationRecord(form, lesson('today'), 'a', true, report.id, now).quran, { memorization: 0 })
  }
  const attended = evaluationInput(evaluation('a', { ...zero, published: true }))
  assert.ok(Object.values(attended.scores).every(score => score === '0'))
  assert.equal(evaluationError(attended, true, t), undefined)
})

test('loss warnings cover classwork alone, imported percentages and scores hidden by changing format', () => {
  const form = evaluationInput()
  form.attendance = 'absent'
  form.notes = 'Keep feedback'
  assert.equal(assessmentLoss(form, t), undefined)
  form.work = { memorized: 'Al-Fatiha' }
  assert.match(assessmentLoss(form, t)!, /classwork/)
  form.work = undefined
  form.imported = evaluation('a', { schoolPercent: 0, quran: {}, published: true })
  assert.ok(assessmentLoss(form, t))
  form.imported = undefined
  form.scores = { commitment: '0', manners: '8' }
  assert.ok(assessmentLoss(form, t))
  form.attendance = 'present'
  assert.match(assessmentLoss(form, t)!, /Commitment, Manners/)
  form.detailed = true
  assert.equal(assessmentLoss(form, t), undefined)
  form.scores.behavior = '٠'
  assert.match(assessmentLoss(form, t)!, /Behavior/)
})

test('calendar parsing and lesson record conversion accept local digits without invalid rollovers', () => {
  assert.equal(validDate('٢٠٢٤-٠٢-٢٩'), true)
  assert.equal(validDate('2026-02-29'), false)
  assert.equal(validDate('2026-04-31'), false)
  assert.equal(validTime('٢٣:٥٩'), true)
  assert.equal(validTime('24:00'), false)
  assert.equal(validTime('1:00'), false)
  const input = { ...form, duration: '٣٠', time: '٠٩:٣٠' }
  assert.equal(lessonError(input, new Set(['a']), [], t), undefined)
  const saved = lessonRecord(input, teacher.id, 'new')
  assert.equal(saved.title, 'درس')
  assert.equal(saved.time, '09:30')
  assert.equal(saved.duration, 30)
  assert.equal(saved.teacherId, teacher.id)
  assert.equal(lessonRecord({ ...input, title: '' }, teacher.id, 'new').title, 'Demo')
  assert.ok(lessonError(form, new Set(['b']), [], t))
  assert.ok(lessonError(form, new Set(['a']), ['b'], t))
  for (const duration of ['0', '721', '15.5']) assert.ok(lessonError({ ...form, duration }, new Set(['a']), [], t))
})

test('lesson collisions ignore adjacent endpoints, self, and cancellations but cover midnight', () => {
  const occupied = lesson('old', { time: '11:30', duration: 30 })
  assert.equal(conflict(form, [occupied]), undefined)
  assert.equal(conflict({ ...form, time: '11:59' }, [occupied]), occupied)
  assert.equal(conflict({ ...form, time: '11:59' }, [occupied], occupied.id), undefined)
  assert.equal(conflict({ ...form, time: '11:59', status: 'cancelled' }, [occupied]), undefined)
  const overnight = lesson('overnight', { time: '23:45', date: '2026-05-11' })
  assert.equal(conflict({ ...form, time: '00:01' }, [overnight]), overnight)
})

test('meeting links require exact permitted HTTPS hosts and no credentials or custom ports', () => {
  for (const url of ['https://meet.google.com/demo', 'https://teams.microsoft.com/l/demo', 'https://us02web.zoom.us/j/123']) {
    assert.equal(safeMeeting(url), true)
  }
  for (const url of ['http://meet.google.com/demo', 'https://zoom.us.example.org', 'https://zoom.us@invalid.example',
    'https://zoom.us:1234', 'https://foo@zoom.us', 'https://zoom.us\\@bad.example', 'javascript:alert(1)']) {
    assert.equal(safeMeeting(url), false)
  }
})
