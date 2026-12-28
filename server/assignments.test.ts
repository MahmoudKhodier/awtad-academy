import assert from 'node:assert/strict'
import test from 'node:test'
import { assignmentState, messageBatch, toggleAssignment, workspace } from '../src/community/model.ts'
import { apiFor } from '../src/core/client.ts'
import { createSeed, demoActor } from '../src/core/seed.ts'
import type { Entry, Mutation } from '../src/core/types.ts'
import { startSandbox } from './testing.ts'

test('the family can complete and undo one assignment without changing its answers or siblings', async t => {
  const data = createSeed()
  const app = await startSandbox(data)
  t.after(() => app.close())
  const api = apiFor(app.url)
  const parent = await api.login({ ...app.credentials.get('p1')!, role: 'parent' })
  const teacher = await api.login({ ...app.credentials.get('t1')!, role: 'teacher' })
  const other = await api.login({ ...app.credentials.get('t2')!, role: 'teacher' })
  const family = workspace(parent.data, parent.actor)
  const item = family.shared.find(x => x.id === 'shared1')!
  const stateFor = async (token: string) => {
    const { data, actor } = await api.state(token)
    return assignmentState(workspace(data, actor), item)
  }
  assert.equal(assignmentState(family, item).editable, true)
  assert.deepEqual(toggleAssignment(family, 'missing', () => 'new-id'), [])
  const reply = (key: string) => messageBatch(family, [key], '', 'My answer', false, () => 'response', 'answer', {}, item.id)
  assert.deepEqual(reply('s/s2/t2'), [])
  const answered = await api.save(parent.token, parent.data.revision, reply('s/s1/t1'))
  assert.equal((await stateFor(teacher.token)).done, false)
  assert.equal((await stateFor(teacher.token)).answers.length, 1)
  const change = toggleAssignment(family, item.id, () => 'marked')
  const record = change[0].record as Entry
  const send = (copy: Entry, revision = answered.data.revision) =>
    api.save(parent.token, revision, [{ collection: 'entries', record: copy }])
  for (const invalid of [
    { ...record, studentId: 's2', staffId: 't2' },
    { ...record, fields: { ...record.fields, assignmentId: 'nonexistent' } },
    { ...record, fields: { ...record.fields, done: '0' } },
    { ...record, fields: { ...record.fields, done: 'yes' } },
    { ...record, fields: { ...record.fields, extra: 'unexpected' } },
    { ...reply('s/s1/t1')[0].record as Entry, id: 'mismatched', studentId: 's2', staffId: 't2' },
  ]) await assert.rejects(send(invalid), /INVALID|FORBIDDEN/)
  await assert.rejects(api.save(teacher.token, answered.data.revision, [
    { collection: 'entries', record: { ...record, authorId: teacher.actor.id } },
  ]), /FORBIDDEN/)
  const marked = await api.save(parent.token, answered.data.revision, change)
  assert.equal((await stateFor(teacher.token)).done, true)
  assert.equal((await stateFor(teacher.token)).editable, false)
  assert.equal((await stateFor(other.token)).answers.length, 0)
  assert.equal((await stateFor(other.token)).done, false)
  await assert.rejects(send({ ...record, id: 'duplicate' }, marked.data.revision), /INVALID/)
  const undo: Mutation[] = toggleAssignment(workspace(marked.data, marked.actor), item.id, () => 'unused')
  assert.equal(undo[0].record.id, 'marked')
  await api.save(parent.token, marked.data.revision, undo)
  assert.equal((await stateFor(teacher.token)).done, false)
  assert.equal((await stateFor(teacher.token)).answers.length, 1)
})

test('a different linked guardian can read completion but cannot undo it', () => {
  const data = createSeed()
  const actor = demoActor('parent', data)
  const [change] = toggleAssignment(workspace(data, actor), 'shared1', () => 'mark')
  data.entries.push(change.record as Entry)
  const other = workspace(data, { ...actor, id: 'guardian2' })
  const state = assignmentState(other, other.shared.find(e => e.id === 'shared1')!)
  assert.equal(state.done, true)
  assert.equal(state.editable, false)
  assert.deepEqual(toggleAssignment(other, 'shared1', () => 'other'), [])
})
