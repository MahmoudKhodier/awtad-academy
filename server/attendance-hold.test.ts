import assert from 'node:assert/strict'
import test from 'node:test'
import { onlineHold } from '../src/core/attendance.ts'
import { apiFor } from '../src/core/client.ts'
import { createSeed } from '../src/core/seed.ts'
import { clockAt } from '../src/core/time.ts'
import type { Academy, T, Ticket } from '../src/core/types.ts'
import { decideTicket } from '../src/office/rules.ts'
import { upcoming } from '../src/reminders/model.ts'
import { review } from '../src/requests/model.ts'
import { sessionState } from './policy.ts'
import { startSandbox } from './testing.ts'

const timestamp = '2024-03-11T09:00:00Z'
const tr: T = (_, en) => en
function fixture() {
  const data = createSeed(new Date(timestamp))
  const last = data.evaluations.filter(e => e.studentId === 's1')
  for (const evaluation of last.slice(0, 2)) {
    Object.assign(evaluation, { attendance: 'absent', memorization: 0, revision: 0, tajweed: 0, behavior: 0 })
  }
  const next = data.lessons.find(l => l.status === 'scheduled' && l.studentIds.includes('s1'))!
  next.meetingUrl = 'https://meet.google.com/demo'
  next.browserUrl = 'https://zoom.us/j/demo'
  const ticket: Ticket = { id: 'react', kind: 'reactivate', createdAt: timestamp, studentId: 's1',
    lessonId: last[0].lessonId, submittedBy: 'p1', status: 'pending', message: 'Please restore access.' }
  return { data, last, next, ticket }
}

test('holds follow settled school attendance and never transfer across siblings or subjects', () => {
  for (const issue of ['excused','late','draft','cancelled','onsite','missing','approved excuse','future']) {
    const { data, last, ticket } = fixture()
    const lesson = data.lessons.find(l => l.id === last[1].lessonId)!
    assert.equal(onlineHold(data, 's1')?.lessonId, last[0].lessonId)
    assert.equal(onlineHold(data, 's2'), undefined)
    if (issue === 'draft') last[1].published = false
    if (issue === 'cancelled') lesson.status = 'cancelled'
    if (issue === 'onsite') lesson.activity = 'onsite'
    if (issue === 'future') lesson.date = '2099-01-01'
    if (issue === 'missing') data.evaluations = data.evaluations.filter(e => e.id !== last[1].id)
    if (issue === 'approved excuse') data.tickets.push({ ...ticket, status: 'approved', kind: 'excuse' })
    if (issue === 'late' || issue === 'excused') last[1].attendance = issue
    assert.equal(onlineHold(data, 's1'), undefined, issue)
  }
})

test('another guardian sees the hold state without private messages and a release is episode-specific', () => {
  const { data, ticket, next } = fixture()
  const guardian = { role: 'parent' as const, id: 'guardian2', studentIds: ['s1'], name: 'Guardian' }
  data.tickets.push(ticket)
  const view = () => sessionState({ actor: guardian, academy: data }, undefined)
  assert.equal(view().data.tickets.length, 0)
  assert.ok(view().actor.onlineHolds?.[0].pending)
  assert.equal(view().data.lessons.find(l => l.id === next.id)?.meetingId, undefined)
  ticket.status = 'approved'
  assert.deepEqual(view().actor.onlineHolds, [])
  assert.equal(view().data.lessons.find(l => l.id === next.id)?.meetingUrl, next.meetingUrl)
  const more = data.lessons.filter(l => l.status === 'scheduled' && l.studentIds.includes('s1')).slice(0, 2)
  for (const l of more) {
    l.status = 'complete'
    data.evaluations.push({ ...data.evaluations[0], id: 'report-' + l.id, lessonId: l.id, attendance: 'absent' })
  }
  assert.equal(onlineHold(data, 's1')?.lessonId, more[1].id)
})

test('only the current hold can be requested once and restored by the office', async t => {
  const { data, next, ticket } = fixture()
  const app = await startSandbox(data)
  t.after(() => app.close())
  const api = apiFor(app.url)
  const parent = await api.login({ ...app.credentials.get('p1')!, role: 'parent' })
  const office = await api.login({ ...app.credentials.get('a1')!, role: 'coordinator' })
  const lesson = (d: Academy) => d.lessons.find(l => l.id === next.id)!
  assert.equal(lesson(parent.data).meetingUrl, undefined)
  assert.equal(lesson(parent.data).browserUrl, undefined)
  assert.equal(lesson(parent.data).meetingId, undefined)
  assert.ok(parent.data.lessons.some(l => l.studentIds.includes('s2') && l.meetingId))
  assert.equal(lesson(office.data).meetingUrl, next.meetingUrl)
  const session = { ...parent, lang: 'en' as const, demo: false }
  assert.deepEqual(upcoming(session, 's1', Date.parse(timestamp), next.id), [])
  const proposed = review({ ...session, student: data.students[0], t: tr }, {
    action: 'reactivate', lessonId: ticket.lessonId!, starts: '', duration: '', termId: '', email: '', code: '', makeup: false, note: '',
  }, clockAt())
  assert.ok('requests' in proposed && proposed.requests[0].lessonId === ticket.lessonId)
  const send = (r: Ticket, revision: number) => api.save(parent.token, revision, [{ collection: 'tickets', record: r }])
  await assert.rejects(send({ ...ticket, lessonId: next.id }, parent.data.revision), /INVALID/)
  const submitted = await send(ticket, parent.data.revision)
  assert.equal(submitted.actor.onlineHolds?.[0].pending, true)
  await assert.rejects(send({ ...ticket, id: 'duplicate' }, submitted.data.revision), /INVALID/)
  const decide = async (id: string, status: 'approved'|'rejected') => {
    const context = await api.state(office.token)
    const changes = decideTicket({ ...context, t: tr }, id, { status, response: 'Reviewed.' }, clockAt().date, () => 'new')
    assert.ok(Array.isArray(changes))
    await api.save(office.token, context.data.revision, changes)
    return api.state(parent.token)
  }
  const rejected = await decide(ticket.id, 'rejected')
  assert.equal(lesson(rejected.data).meetingId, undefined)
  assert.equal(rejected.actor.onlineHolds?.[0].pending, false)
  await send({ ...ticket, id: 'new-request' }, rejected.data.revision)
  const reopened = await decide('new-request', 'approved')
  assert.equal(lesson(reopened.data).meetingUrl, next.meetingUrl)
  assert.equal(upcoming({ ...session, ...reopened }, 's1', Date.parse(timestamp), next.id).length, 1)
  assert.deepEqual(reopened.data.evaluations, parent.data.evaluations)
})
