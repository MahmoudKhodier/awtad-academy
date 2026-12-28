import assert from 'node:assert/strict'
import test from 'node:test'
import { apiFor } from '../src/core/client.ts'
import { emptyAcademy } from '../src/core/seed.ts'
import type { Academy, Actor, Lesson, Student, Ticket } from '../src/core/types.ts'
import { attendanceChanges, dailyTotals, teacherScope } from '../src/teacher/workspace.ts'
import { teacherExcuses } from './teacherExcuses.ts'
import { startSandbox } from './testing.ts'

const now = new Date('2026-12-01T08:00:00.000Z')
const actor: Actor = { id: 't1', role: 'teacher', studentIds: ['s1', 's2', 's3'], name: 'First' }
const lesson: Lesson = {
  id: 'group', teacherId: 't1', studentIds: ['s1', 's2'], activity: 'online', title: 'حلقة', titleEn: 'Class',
  date: '2026-12-02', time: '15:00', duration: 45, status: 'scheduled',
}
const ticket: Ticket = {
  id: 'request', kind: 'excuse', lessonId: 'group', studentId: 's1', status: 'pending', createdAt: now.toISOString(),
  submittedBy: 'p1', message: 'PRIVATE FAMILY MESSAGE',
}
const marker = { ...ticket, submittedBy: '', message: '' }
function fixture(): Academy {
  const student = (id: string, teacherId: string): Student => ({
    id, teacherId, name: id, nameEn: id, code: 'test-' + id, email: id + '@example.test',
    branch: '', level: '', activity: 'online',
  })
  return {
    ...emptyAcademy(),
    people: ['t1', 't2', 'a1'].map(id => ({ id, name: id, nameEn: id, active: true,
      role: id === 'a1' ? 'coordinator' : 'teacher' })),
    students: [student('s1', 't1'), student('s2', 't1'), student('s3', 't1'), student('s4', 't2')],
    lessons: [lesson],
  }
}

test('the projection and full demo both enforce the current lesson roster and status', () => {
  const data = fixture()
  data.lessons.push({ ...lesson, id: 'old', status: 'complete' }, { ...lesson, id: 'cancel', status: 'cancelled' },
    { ...lesson, id: 'mixed', studentIds: ['s1', 's4'] }, { ...lesson, id: 'other', teacherId: 't2' })
  data.tickets.push(
    { ...ticket, requestedEmail: 'PRIVATE', siblingCode: 'PRIVATE', batchId: 'PRIVATE', receiptRequested: true },
    { ...ticket, id: 'history', status: 'approved', lessonId: 'old', studentId: 's2',
      handledBy: 'PRIVATE', handledAt: now.toISOString(), response: 'PRIVATE', officeContact: 'phone' },
    { ...ticket, id: 'missing', lessonId: undefined },
    { ...ticket, id: 'rejected', status: 'rejected', studentId: 's2' },
    { ...ticket, id: 'cancelled', status: 'cancelled', studentId: 's2' },
    { ...ticket, id: 'outside', studentId: 's3' },
    { ...ticket, id: 'outside-approved', status: 'approved', studentId: 's3' },
    { ...ticket, id: 'makeup', kind: 'makeup', studentId: 's2' },
    ...['unknown', 'mixed', 'other', 'cancel', 'old'].map(lessonId => ({ ...ticket, lessonId, id: lessonId })),
  )
  const original = structuredClone(data)
  const projected = teacherExcuses(actor, data)
  assert.deepEqual(projected, [marker, { ...marker, id: 'history', studentId: 's2', lessonId: 'old', status: 'approved' }])
  for (const tickets of [data.tickets, projected]) {
    const scope = teacherScope({ ...data, tickets }, actor)!
    assert.equal(scope.excuseStatus('group', 's1'), 'pending')
    assert.equal(scope.hasExcuse('group', 's1'), false)
    assert.equal(scope.hasExcuse('old', 's2'), true)
    assert.equal(scope.excuseStatus('group', 's2'), undefined)
    assert.equal(scope.excuseStatus('group', 's3'), undefined)
    for (const id of ['unknown', 'mixed', 'other', 'cancel', 'old']) assert.equal(scope.excuseStatus(id, 's1'), undefined)
    assert.equal(dailyTotals(scope, lesson.date).excused, 0)
    assert.deepEqual(attendanceChanges(scope, lesson, new Map(), () => 'draft', now.toISOString()), [])
    const changes = attendanceChanges(scope, lesson, new Map([['s1', 'late']]), () => 'draft', now.toISOString())
    assert.equal(changes[0]?.attendance, 'late')
  }
  assert.deepEqual(data, original)
})

test('a transfer, unavailable roster member or inactive teacher removes visibility even with stale actor IDs', () => {
  const data = fixture()
  data.tickets.push(ticket)
  assert.deepEqual(teacherExcuses({ ...actor, role: 'parent' }, data), [])
  assert.deepEqual(teacherExcuses({ ...actor, studentIds: ['s1'] }, data), [])
  data.people[0].active = false
  assert.deepEqual(teacherExcuses(actor, data), [])
  data.people[0].active = true
  data.students[0].teacherId = 't2'
  assert.deepEqual(teacherExcuses(actor, data), [])
  assert.equal(teacherScope(data, actor)?.excuseStatus('group', 's1'), undefined)
  data.lessons = [{ ...lesson, teacherId: 't2', studentIds: ['s1'] }]
  assert.deepEqual(teacherExcuses(actor, data), [])
  assert.deepEqual(teacherExcuses({ ...actor, id: 't2', studentIds: ['s1'] }, data), [marker])
})

test('an approved excuse takes precedence when a second guardian also has a pending request', () => {
  const data = fixture()
  data.tickets.push(ticket, { ...ticket, id: 'second', submittedBy: 'p2', status: 'approved' })
  for (const tickets of [data.tickets, [...data.tickets].reverse()]) {
    assert.equal(teacherScope({ ...data, tickets }, actor)!.excuseStatus('group', 's1'), 'approved')
  }
})

test('family submission reaches only the assigned teacher, then follows withdrawal and office decisions', async t => {
  t.mock.timers.enable({ apis: ['Date'], now })
  const app = await startSandbox(fixture())
  t.after(() => app.close())
  const api = apiFor(app.url)
  const login = (id: string, role: Actor['role']) => api.login({ ...app.credentials.get(id)!, role })
  const parent = await login('p1', 'parent')
  const teacher = await login('t1', 'teacher')
  const other = await login('t2', 'teacher')
  const office = await login('a1', 'coordinator')
  for (const status of ['cancelled', 'rejected', 'approved'] as const) {
    const id = 'family-' + status
    const before = await api.state(parent.token)
    const submitted = await api.save(parent.token, before.data.revision, [
      { collection: 'tickets', record: { ...ticket, id } },
    ])
    const original = submitted.data.tickets.find(r => r.id === id)!
    assert.equal(original.message, ticket.message)
    const pending = (await api.state(teacher.token)).data
    assert.deepEqual(pending.tickets, [{ ...marker, id }])
    assert.deepEqual(pending.evaluations, [])
    assert.deepEqual((await api.state(other.token)).data.tickets, [])
    const cancel = status === 'cancelled'
    await api.save(cancel ? parent.token : office.token, submitted.data.revision, [
      { collection: 'tickets', record: { ...original, status, ...(!cancel && { response: 'PRIVATE OFFICE REPLY' }) } },
    ])
    const after = (await api.state(teacher.token)).data
    assert.deepEqual(after.tickets, status === 'approved' ? [{ ...marker, id, status }] : [])
    assert.deepEqual(after.evaluations, [])
  }
})
