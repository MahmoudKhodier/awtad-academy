import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test, type TestContext } from 'node:test'
import { apiFor } from '../src/core/client.ts'
import type { Mutation, Registration, Student } from '../src/core/types.ts'
import { handover } from '../src/office/handover.ts'
import { provision, type AccountInput } from './auth.ts'
import { createApi } from './http.ts'
import { Store } from './store.ts'
import { secret } from './testing.ts'

const application: Registration = {
  id: 'temporary', name: 'Test Applicant', guardian: 'Test Family', age: 9, phone: '000000000',
  email: 'test@example.invalid', branch: 'North', activity: 'online', level: '1', notes: '',
  preferredDays: [], preferredTime: '', createdAt: '2026-12-26T10:00:00Z', status: 'pending',
}
const pupil: Student = {
  id: 'new-student-private', code: 'NEW', teacherId: 't1', name: application.name, nameEn: '',
  age: application.age, email: application.email, phone: application.phone, branch: application.branch,
  level: application.level, activity: application.activity,
}
const existing = {...pupil, id: 'prior', code: 'PRIOR'}
const other = {...pupil, id: 'second', code: 'SECOND'}
const profile = (record: Student): Mutation => ({collection: 'students', record})
const review = (record: Registration): Mutation => ({collection: 'registrations', record})
const accept = (r: Registration): Registration =>
  ({...r, status: 'accepted', assignedTeacher: pupil.teacherId, acceptedStudentId: pupil.id})

async function school(t: TestContext) {
  const store = new Store(':memory:')
  const branches = new Map([['office', 'North'], ['elsewhere', 'South']])
  const server = createApi(store, {branches})
  t.after(async () => {
    if (server.listening) await new Promise<void>(resolve => server.close(() => resolve()))
    store.close()
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const api = apiFor('http://127.0.0.1:' + address.port)
  store.write(profile(existing))
  store.write({collection: 'people', record: {id: 't2', role: 'teacher', name: 'Other', nameEn: '', active: true}})
  async function account(id: string, role: AccountInput['role'], studentIds: string[] = []) {
    const password = secret()
    await provision(store, {id, role, code: id, name: id, studentIds}, password)
    return (await api.login({role, code: id, password})).token
  }
  const office = await account('office', 'coordinator')
  const manager = await account('manager', 'manager')
  const teacher = await account('t1', 'teacher')
  const parent = await account('family', 'parent', [existing.id])
  const auditCount = () => store.db.prepare('SELECT count(*) AS n FROM audit').get()!.n
  async function rejected(token: string, changes: Mutation[], reason = /INVALID/) {
    const before = store.read(), count = auditCount()
    await assert.rejects(api.save(token, before.revision, changes), reason)
    assert.deepEqual(store.read(), before)
    assert.equal(auditCount(), count)
  }
  return {api, account, store, office, manager, teacher, parent, rejected}
}

test('only a new, exact, same-batch student can be linked once by authorized office staff', async t => {
  const {api, store, office, manager, teacher, parent, rejected} = await school(t)
  const before = store.read()
  for (const acceptedStudentId of [pupil.id, existing.id, '', 'bad id'])
    await assert.rejects(api.register({...application, acceptedStudentId}), /INVALID/)
  assert.deepEqual(store.read(), before)
  await api.register(application)
  await api.register(application)
  const [first, second] = (await api.state(office)).data.registrations
  const accepted = accept(first)
  const pair = [review(accepted), profile(pupil)]
  for (const token of [teacher, parent]) await rejected(token, pair, /FORBIDDEN/)
  for (const status of ['pending', 'contacted', 'declined'] as const)
    await rejected(office, [review({...accepted, status, response: 'Reviewed'}), profile(pupil)])
  await rejected(office, [review({...accepted, name: 'Edited'}), profile(pupil)], /FORBIDDEN/)
  await rejected(office, [review(accepted)])
  await rejected(office, [review(accepted), profile({...pupil, code: existing.code})])
  for (const acceptedStudentId of ['', 'bad id', 'GUESS', existing.id, pupil.id.toUpperCase()])
    await rejected(office, [review({...accepted, acceptedStudentId}), profile(pupil)])
  await rejected(office, [profile(existing), review({...accepted, acceptedStudentId: existing.id})])
  await rejected(office, [profile(pupil), review(accepted), review(accept(second))])
  await rejected(office, [profile(pupil), review(accepted), review({...accept(second), acceptedStudentId: undefined})])
  // An unrelated matching addition must never rescue a mismatched target.
  for (const patch of [{name: pupil.name + ' '}, {email: pupil.email.toUpperCase()}, {teacherId: 't2'},
    {branch: 'north'}, {branch: 'North '}, {activity: 'onsite' as const}, {age: 10}, {phone: '111111111'},
    {age: undefined}, {phone: undefined}, {level: '2'}])
    await rejected(manager, [profile(other), review(accepted), profile({...pupil, ...patch})])
  await rejected(office, [review(accepted), profile({...pupil, branch: 'South'})], /FORBIDDEN/)
  await rejected(manager, [review({...accepted, acceptedStudentId: undefined}), profile({...pupil, branch: 'South'})])

  // Legacy acceptance still works, but never derives or retrofits a link from a lookalike.
  const {acceptedStudentId, ...legacy} = accepted
  await rejected(office, [review(legacy), profile(pupil), review({...second, status: 'accepted', assignedTeacher: pupil.teacherId})])
  const saved = await api.save(manager, store.revision(), [review(legacy), profile(pupil)])
  assert.deepEqual(saved.data.registrations[0], legacy)
  assert.deepEqual(handover({...saved, route: {name: 'enrollments', id: first.id}}), {state: 'unlinked'})
  await rejected(manager, [review(accepted)], /FORBIDDEN/)
  await rejected(manager, [profile(other), review({...accepted, acceptedStudentId: other.id})], /FORBIDDEN/)
  await rejected(manager, [review(accept(second)), profile(other)])
  const linked = {...accept(second), acceptedStudentId: other.id}
  const next = await api.save(manager, saved.data.revision, [review(linked), profile(other)])
  assert.deepEqual(next.data.registrations, [legacy, linked])
  const result = handover({...next, route: {name: 'enrollments', id: second.id}})
  assert.ok(result?.state === 'linked')
  assert.deepEqual(result.student, other)
})

test('legacy acceptances leave explicit links available even when those links appear last', async t => {
  const {api, store, office} = await school(t)
  await api.register(application)
  await api.register(application)
  await api.register(application)
  const [first, second, third] = (await api.state(office)).data.registrations
  const reviews = [first, second].map(r =>
    review({...r, status: 'accepted', assignedTeacher: pupil.teacherId}))
  const saved = await api.save(office, store.revision(), [
    profile(pupil), ...reviews, profile(other), profile({...pupil, id: 'third', code: 'THIRD'}), review(accept(third)),
  ])
  assert.deepEqual(saved.data.registrations.map(r => [r.id, r.status, r.acceptedStudentId]), [
    [first.id, 'accepted', undefined], [second.id, 'accepted', undefined], [third.id, 'accepted', pupil.id],
  ])
})

test('a transfer leaves an immutable archive at the original branch and removes the student ID from its responses', async t => {
  const {api, account, store, office, manager, teacher, parent, rejected} = await school(t)
  const elsewhere = await account('elsewhere', 'coordinator')
  const receipt = await api.register(application)
  assert.deepEqual(Object.keys(receipt), ['id'])
  const route = {name: 'enrollments' as const, id: receipt.id}
  const [request] = (await api.state(office)).data.registrations
  const accepted = accept(request)
  const batch = [profile(pupil), review(accepted)]
  await rejected(elsewhere, batch, /FORBIDDEN/)
  const saved = await api.save(office, store.revision(), batch, 'North')
  assert.deepEqual(saved.data.registrations, [accepted])
  for (const token of [office, manager]) {
    const result = handover({...await api.state(token), route})
    assert.ok(result?.state === 'linked')
    assert.deepEqual(result.student, pupil)
  }
  assert.deepEqual((await api.state(teacher)).data.registrations, [])
  const family = await api.state(parent)
  assert.deepEqual(family.data.registrations, [])
  assert.deepEqual(family.actor.studentIds, [existing.id])
  assert.equal(store.isLinked('family', pupil.id), false)
  await rejected(manager, [profile(other), review({...accepted, acceptedStudentId: other.id})], /FORBIDDEN/)
  await rejected(office, [review({...accepted, acceptedStudentId: undefined})], /FORBIDDEN/)

  const moved = await api.save(manager, saved.data.revision, [profile({...pupil, branch: 'South'})])
  assert.deepEqual(moved.data.registrations, [accepted])
  assert.deepEqual(handover({...moved, route}), {state: 'unavailable'})
  const {acceptedStudentId, ...archive} = accepted
  const local = await api.state(office)
  assert.deepEqual(local.data.registrations, [archive])
  assert.ok(!JSON.stringify(local).includes(pupil.id))
  assert.deepEqual(handover({...local, route}), {state: 'unlinked'})
  const destination = await api.state(elsewhere)
  assert.deepEqual(destination.actor.studentIds, [pupil.id])
  assert.deepEqual(destination.data.registrations, [])
  await rejected(office, [review(archive)], /FORBIDDEN/)
  await rejected(office, [review({...archive, status: 'contacted', response: 'Reopen'})], /FORBIDDEN/)
  await rejected(office, [review(accepted)], /FORBIDDEN/)
  const edited = await api.save(office, local.data.revision, [profile({...existing, level: '2'})], 'North')
  assert.deepEqual(edited.data.registrations, [archive])
  assert.ok(!JSON.stringify(edited).includes(pupil.id))
  assert.deepEqual(store.read().registrations, [accepted])
  await api.save(manager, edited.data.revision, [profile(pupil)])
  assert.deepEqual((await api.state(office)).data.registrations, [accepted])
})
