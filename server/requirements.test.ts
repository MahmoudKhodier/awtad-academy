import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import type { Actor, Entry, Mutation } from '../src/core/types.ts'
import { today } from '../src/core/time.ts'
import { acknowledge } from '../src/community/model.ts'
import { cancelReview, confirmReview, pendingRequirements, progress, requestReview } from '../src/requirements/model.ts'
import { ApiError } from './errors.ts'
import { save, snapshot } from './policy.ts'
import { Store } from './store.ts'

const actor = (role: Actor['role'], id: string): Actor => ({ role, id, name: id, studentIds: [] })
const one = actor('teacher', 'one'), two = actor('teacher', 'two')
const manager = actor('manager', 'manager'), second = actor('manager', 'second')
const office = actor('coordinator', 'office')
const stamp = '2001-03-04T00:00:00.000Z'
const change = (record: Entry): Mutation => ({ collection: 'entries', record })
const work: Mutation = { collection: 'work', record: {
  id: 'task', staffId: one.id, title: 'Lesson prep', body: 'Review notes',
  date: today(), completed: true, createdAt: stamp,
} }
const profile: Entry = { kind: 'faculty', id: 'faculty', createdAt: stamp, authorId: manager.id,
  staffId: one.id, fields: { name: 'Teacher', birthDate: '1992-02-29' } }
const slot: Entry = { kind: 'slot', id: 'slot', createdAt: stamp, authorId: one.id,
  staffId: one.id, fields: { day: '4', time: '14:30', duration: '30', active: '1' } }

function school(t: TestContext) {
  const store = new Store(':memory:')
  t.after(() => store.close())
  for (const { id, role } of [one, two, manager, second, office]) {
    if (role === 'visitor' || role === 'parent') continue
    store.write({ collection: 'people', record: { id, name: id, nameEn: id, role, active: true } })
  }
  const data = () => store.read()
  const read = (user: Actor) => snapshot(user, data())
  const post = (user: Actor, changes: Mutation[], revision = data().revision) =>
    store.transaction(() => save(store, user, data(), { revision, changes: structuredClone(changes) }))
  const submit = (user: Actor, ...entries: Entry[]) => post(user, entries.map(change))
  const denied = (user: Actor, ...entries: Entry[]) => assert.throws(() => submit(user, ...entries), ApiError)
  const pending = (user: Actor) => pendingRequirements(read(user), user)
  const request = (topic: 'birthDate' | 'availability') => {
    const entry = requestReview(manager, topic, 'Please check')
    submit(manager, entry)
    return read(manager).entries.find(e => e.id === entry.id)!
  }
  return { data, read, post, submit, denied, pending, request }
}

test('existing profiles require individual confirmation, limited to the current teacher and request', t => {
  const { read, post, submit, denied, pending, request } = school(t)
  post(one, [work])
  submit(manager, profile)
  const birth = request('birthDate')
  const proof = confirmReview(read(one), one, birth)!
  assert.deepEqual(proof.fields, { requirementId: birth.id, result: 'birthDate' })
  assert.equal(confirmReview(read(two), two, birth), undefined)
  denied(two, { ...proof, staffId: two.id, authorId: two.id })
  denied(two, proof)
  denied(manager, { ...proof, authorId: manager.id })
  denied(one, { ...proof, staffId: two.id })
  denied(one, { ...proof, fields: { ...proof.fields, birthDate: '1992-02-29' } })
  assert.throws(() => post(one, [work]), { code: 'FORBIDDEN' })
  assert.throws(() => post(one, [change(proof), work]), { code: 'FORBIDDEN' })
  assert.equal(pending(one).length, 1)
  submit(one, { ...proof, createdAt: stamp })
  assert.equal(pending(one).length, 0)
  post(one, [work])
  const stored = read(one).entries.find(e => e.id === proof.id)!
  assert.notEqual(stored.createdAt, stamp)
  denied(one, stored)
  denied(one, { ...proof, id: 'duplicate' })
  assert.equal(pending(two).length, 1)
  assert.deepEqual(progress(read(manager), birth).waiting.map(p => p.id), [two.id])
  assert.equal(read(two).entries.some(e => e.id === proof.id), false)
  for (const viewer of [office, actor('parent', 'guardian')]) {
    assert.ok(read(viewer).entries.every(e => e.id !== proof.id && e.id !== birth.id))
  }
})

test('teachers can repair missing dates, pause times and explicitly confirm no openings', t => {
  const { read, post, submit, denied, pending, request } = school(t)
  const birth = request('birthDate'), times = request('availability')
  const update = { ...profile, authorId: one.id }
  denied(one, { ...update, fields: { name: 'Teacher', birthDate: today() } })
  denied(one, { ...update, fields: { name: 'Teacher', birthDate: '1995-02-29' } })
  submit(one, update, slot)
  assert.equal(pending(one).length, 2)
  const previous = read(one)
  const open = confirmReview(previous, one, times)!
  assert.deepEqual(open.fields, { requirementId: times.id, count: '1', result: 'available' })
  denied(one, { ...open, fields: { ...open.fields, count: '0', result: 'none' } })
  const saved = previous.entries.find(e => e.id === slot.id)!
  const paused = { ...saved, fields: { ...saved.fields, active: '0' } }
  denied(one, paused, open)
  submit(one, paused)
  assert.throws(() => post(one, [change(open)], previous.revision), { code: 'CONFLICT' })
  denied(one, open)
  const none = confirmReview(read(one), one, times)!
  assert.deepEqual(none.fields, { requirementId: times.id, count: '0', result: 'none' })
  submit(one, none)
  assert.deepEqual(pending(one).map(e => e.id), [birth.id])
  assert.throws(() => post(one, [work]), { code: 'FORBIDDEN' })
  submit(one, confirmReview(read(one), one, birth)!)
  post(one, [work])
  submit(two, { ...slot, id: 'slot2', authorId: two.id, staffId: two.id })
  submit(two, confirmReview(read(two), two, times)!)
  const { reviews } = progress(read(manager), times)
  assert.equal(reviews.get(one.id)?.fields.result, 'none')
  assert.equal(reviews.get(two.id)?.fields.result, 'available')
})

test('only managers can require or cancel, cancellation releases teachers and a fresh request restarts review', t => {
  const { read, post, submit, denied, pending, request } = school(t)
  for (const user of [office, one, actor('parent', 'guardian')]) {
    denied(user, requestReview(user, 'availability', 'Check'))
  }
  const valid = requestReview(manager, 'availability', 'Check')
  denied(manager, { ...valid, staffId: one.id })
  denied(manager, { ...valid, fields: { ...valid.fields, message: ' ' } })
  denied(manager, { ...valid, fields: { ...valid.fields, extra: 'surprise' } })
  denied(manager, { ...valid, fields: { ...valid.fields, topic: 'unknown' } })
  denied(manager, valid, { ...valid, id: 'duplicate' })
  const times = request('availability')
  denied(manager, valid)
  const late = confirmReview(read(one), one, times)!
  submit(two, confirmReview(read(two), two, times)!)
  denied(office, cancelReview(office, times))
  denied(manager, cancelReview(second, times))
  denied(manager, { ...times, fields: { ...times.fields, message: 'changed' } })
  submit(second, cancelReview(second, times))
  assert.equal(pending(one).length, 0)
  assert.equal(read(one).entries.some(e => e.id === times.id), false)
  post(one, [work])
  denied(one, late)
  denied(manager, times)
  const again = request('availability')
  assert.deepEqual(pending(two).map(e => e.id), [again.id])
  assert.equal(progress(read(manager), times).reviews.size, 1)
  assert.equal(progress(read(manager), again).reviews.size, 0)
})

test('existing mandatory acknowledgements take priority, recovery writes stay available', t => {
  const { read, post, submit, denied, request } = school(t)
  const times = request('availability')
  const message: Entry = { id: 'important', authorId: manager.id, kind: 'message', staffId: one.id,
    fields: { body: 'Please read', required: '1' }, createdAt: stamp }
  submit(manager, message)
  const proof = confirmReview(read(one), one, times)!
  const ack = acknowledge(read(one), one, message.id, () => 'ack')
  denied(one, proof)
  assert.throws(() => post(one, [...ack, change(proof)]), { code: 'FORBIDDEN' })
  submit(one, { ...profile, authorId: one.id }, { id: 'reminder', kind: 'reminder', authorId: one.id,
    createdAt: stamp, staffId: one.id, fields: { enabled: '0', time: '23:45' } })
  post(one, ack)
  assert.throws(() => post(one, [work]), { code: 'FORBIDDEN' })
  submit(one, proof)
  post(one, [work])
})
