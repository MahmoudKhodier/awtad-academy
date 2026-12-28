import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createSeed, demoActor } from '../core/seed'
import { applyBatch } from '../core/records'
import type { Actor, Entry, Mutation, Person, Student } from '../core/types'
import { acknowledge, conversations, fitsBatch, messageBatch, pendingAcknowledgements, saveItem, schedulingQuestion, workspace } from './model'
import { assignable, assignmentBatch, attachmentInfo, checkedUrl, content, maxBytes, validMaterial } from './materials'

const teacher: Actor = { id: 't1', role: 'teacher', name: 'Teacher', studentIds: ['s1', 's2'] }
const guardian: Actor = { id: 'p', role: 'parent', name: 'Parent', studentIds: ['s1', 's3'] }
const office: Actor = { id: 'm', role: 'manager', name: 'Office', studentIds: [] }
const coordinator: Actor = { id: 'c', role: 'coordinator', name: 'Staff', studentIds: [] }
const visitor: Actor = { id: 'v', role: 'visitor', name: '', studentIds: [] }
function person(id: string, role: Person['role'], active = true): Person {
  return { id, name: id, nameEn: id, role, active }
}
const people = [person('t1', 'teacher'), person('t2', 'teacher'), person('m', 'manager'),
  person('c', 'coordinator'), person('inactive', 'teacher', false)]
const students: Student[] = ['s1', 's2', 's3'].map(id => ({
  id, name: id, nameEn: id, code: id, email: '', teacherId: id === 's3' ? 't2' : 't1',
  activity: 'online', branch: '', level: '',
}))
let counter = 0
const uid = (kind: string) => kind + ++counter
const timestamp = '2026-12-26T10:00:00.000Z'
function entry(id: string, kind: Entry['kind'], fields: Entry['fields'], other?: Partial<Entry>): Entry {
  return { id, kind, fields, authorId: 'm', createdAt: timestamp, ...other }
}
function data(...entries: Entry[]) {
  return { students, people, entries }
}
function records(changes: Mutation[]) {
  return changes.map(change => {
    assert.equal(change.collection, 'entries')
    return change.record
  })
}

test('guardians and teachers have the same conversation addresses and no cross-roster access', () => {
  const p = workspace(data(), guardian)
  const t = workspace(data(), teacher)
  assert.deepEqual(p.contacts.map(c => c.key), ['s/s1/t1', 's/s3/t2'])
  assert.deepEqual(t.contacts.map(c => c.key), ['s/s1/t1', 's/s2/t1'])
  const [question] = records(messageBatch(p, ['s/s1/t1'], '', '  سؤال عن الواجب  ', false, uid))
  const [answer] = records(messageBatch(t, ['s/s1/t1'], '', 'Page 2', false, uid))
  assert.equal(question.fields.body, 'سؤال عن الواجب')
  assert.equal(answer.authorId, 't1')
  assert.equal(question.studentId, answer.studentId)
  assert.equal(question.staffId, answer.staffId)
  const thread = conversations([question, answer])
  assert.equal(thread.length, 1)
  const batch = data(question, answer, entry('other', 'message', {}, { studentId: 's3', staffId: 't2' }))
  assert.equal(workspace(batch, teacher).messages.length, 2)
  assert.equal(workspace(batch, guardian).messages.length, 3)
  assert.equal(workspace(batch, visitor).messages.length, 0)
  for (const keys of [['s/s3/t2'], ['s/s1/t1', 's/s2/t1'], ['s/s1/t2']])
    assert.deepEqual(messageBatch(t, keys, '', 'Hi', false, uid), [])
  assert.deepEqual(messageBatch(p, ['s/s1/t1'], '', 'Hi', true, uid), [])
  const reassigned = { ...data(), students: [{ ...students[0], teacherId: 't2' }] }
  assert.deepEqual(messageBatch(workspace(reassigned, guardian), ['s/s1/t1'], '', 'Hi', false, uid), [])
})

test('office creates a separate, unambiguous address for every selected recipient', () => {
  for (const actor of [office, coordinator]) {
    const w = workspace(data(), actor)
    const keys = w.contacts.map(c => c.key)
    assert.equal(keys.includes('p/inactive'), false)
    assert.equal(keys.includes('p/' + actor.id), false)
    const changes = records(messageBatch(w, keys, 'Reminder', 'Full text', true, uid))
    assert.equal(changes.length, 6)
    assert.equal(new Set(changes.map(e => e.id)).size, changes.length)
    assert.ok(changes.every(e => !!e.staffId !== !!e.studentId && e.fields.required === '1'))
    assert.deepEqual(messageBatch(w, ['p/t1', 'p/t1'], '', 'Test', false, uid), [])
    assert.deepEqual(messageBatch(w, ['p/t1'], '', ' ', false, uid), [])
    assert.deepEqual(messageBatch(w, ['p/t1'], '', '<i>Hi</i>', false, uid), [])
    assert.deepEqual(messageBatch(w, ['p/t1'], '', 'a'.repeat(4001), false, uid), [])
    assert.deepEqual(messageBatch(w, ['p/t1', 'p/inactive'], '', 'Test', false, uid), [])
  }
})

test('mandatory queue is oldest first and acknowledgement is per recipient account', () => {
  const f = { body: 'Read this', required: '1' }
  const sample = data(
    entry('staff', 'message', f, { staffId: 'c' }),
    entry('new', 'message', f, { studentId: 's1' }),
    entry('old', 'message', f, { studentId: 's3', createdAt: '2026-12-25T00:10:00Z' }),
    entry('teacher', 'message', f, { staffId: 't1' }),
    entry('unlinked', 'message', f, { studentId: 's2' }),
    entry('optional', 'message', { required: '0' }, { studentId: 's1' }),
    entry('another', 'ack', { messageId: 'old' }, { authorId: 'otherGuardian' }),
  )
  const pending = (actor: Actor) => pendingAcknowledgements(sample, actor).map(e => e.id)
  assert.deepEqual(pending(guardian), ['old', 'new'])
  assert.deepEqual(pending(coordinator), ['staff'])
  assert.deepEqual(pending(teacher), ['teacher'])
  assert.deepEqual(pending(office), [])
  assert.deepEqual(pending(visitor), [])
  assert.deepEqual(acknowledge(sample, teacher, 'new', uid), [])
  assert.deepEqual(acknowledge(sample, office, 'staff', uid), [])
  assert.deepEqual(acknowledge(sample, guardian, 'optional', uid), [])
  const [ack] = records(acknowledge(sample, guardian, 'old', uid))
  assert.equal(ack.authorId, 'p')
  assert.deepEqual(ack.fields, { messageId: 'old' })
  sample.entries.push(ack)
  assert.deepEqual(pending(guardian), ['new'])
  assert.deepEqual(acknowledge(sample, guardian, 'old', uid), [])
})

test('the change-request prompt recognizes common Arabic and English requests', () => {
  for (const s of ['تغيير ميعاد الحلقة', 'ممكن نغيّر موعد الحصة؟', 'تأجيل الحصة', 'Please reschedule', 'Can we move the lesson?', 'Can this class be moved?', 'موعد الحلقة عايز أغيره'])
    assert.equal(schedulingQuestion(s), true, s)
  assert.equal(schedulingQuestion('هل أكرر الآية؟'), false)
  assert.equal(schedulingQuestion('How much should I revise?'), false)
})

const book = { type: 'book', title: 'Study', url: 'https://study.example/book', approved: '1' }
const pdf = 'data:application/pdf;base64,JVBERi0xLjcKJSVFT0Y='
test('teacher copies and edits lose approval, while the office can approve and the original stays usable', () => {
  const original = entry('academy', 'resource', book)
  const w = workspace(data(original), teacher)
  const [copy] = records(saveItem(w, 'resource', { ...content(book), approved: '1' }, uid))
  assert.equal(copy.staffId, teacher.id)
  assert.equal(copy.fields.approved, '0')
  assert.equal(assignable(copy), false)
  assert.equal(assignable(original), true)
  assert.deepEqual(saveItem(w, 'resource', book, uid, original), [])
  const [approved] = records(saveItem(workspace(data(copy), coordinator), 'resource', book, uid, copy))
  assert.equal(approved.authorId, teacher.id)
  assert.equal(assignable(approved), true)
  const [edited] = records(saveItem(workspace(data(approved), teacher), 'resource', { ...book, title: 'Edited' }, uid, approved))
  assert.equal(edited.fields.approved, '0')
  assert.equal(approved.fields.title, 'Study')
  assert.equal(records(assignmentBatch(w, 's1', ['academy'], '', uid)).length, 1)
})

test('staff collections and saved replies stay scoped in the unfiltered demo', () => {
  const sample = data(entry('t1', 'resource', book, { staffId: 't1' }), entry('t2', 'resource', book, { staffId: 't2' }),
    entry('r', 'resource', book), entry('a', 'template', {}), entry('b', 'template', {}, { staffId: 't2' }),
    entry('c', 'template', {}, { staffId: 't1' }))
  const w = workspace(sample, teacher)
  assert.deepEqual(w.resources.map(e => e.id), ['t1', 'r'])
  assert.deepEqual(w.templates.map(e => e.id), ['a', 'c'])
  assert.equal(workspace(sample, office).resources.length, 3)
  assert.equal(workspace(sample, guardian).resources.length, 0)
  assert.equal(workspace(sample, guardian).templates.length, 0)
  assert.deepEqual(saveItem(workspace(sample, guardian), 'template', { body: 'Hello' }, uid), [])
  assert.deepEqual(saveItem(w, 'template', { body: 'Hi' }, uid, w.templates[0]), [])
})

test('one to six approved items with exact public content, no source IDs or exams', () => {
  const items = Array.from({ length: 7 }, (_, i) => entry('b' + i, 'resource', { ...book, title: 'Book ' + i, internal: 'Private' }))
  const ids = items.map(e => e.id)
  const sample = data(...items, entry('exam', 'resource', { ...book, type: 'exam' }),
    entry('own', 'resource', { ...book, approved: '0' }, { staffId: 't1' }),
    entry('other', 'resource', book, { staffId: 't2' }),
    entry('file', 'resource', { type: 'file', title: 'File', attachment: pdf, approved: '1' }),
    entry('recording', 'resource', { ...book, type: 'recording' }))
  const w = workspace(sample, teacher)
  for (const selection of [[], ['exam'], ['own'], ['other'], ['b1', 'b1'], ids, ['missing'], ['file', 'own']])
    assert.deepEqual(assignmentBatch(w, 's1', selection, '', uid), [])
  assert.deepEqual(assignmentBatch(w, 's3', ['b1'], '', uid), [])
  assert.deepEqual(assignmentBatch(workspace(sample, guardian), 's1', ['b1'], '', uid), [])
  const changes = records(assignmentBatch(w, 's1', [...ids.slice(0, 4), 'file', 'recording'], ' Read ', uid))
  assert.equal(changes.length, 6)
  assert.deepEqual(changes[0].fields, { type: 'book', title: 'Book 0', description: '', url: book.url, note: 'Read' })
  assert.deepEqual(changes[4].fields, { type: 'file', title: 'File', description: '', attachment: pdf, fileName: '', note: 'Read' })
  assert.ok(changes.every(e => e.kind === 'shared' && e.studentId === 's1' && e.staffId === 't1' && e.authorId === 't1'))
  const updated = data(...changes, entry('hidden', 'shared', book, { studentId: 's2', staffId: 't1' }))
  assert.equal(workspace(updated, guardian).shared.length, 6)
  assert.equal(workspace(updated, visitor).shared.length, 0)
  const [officeCopy] = records(assignmentBatch(workspace(sample, office), 's3', ['b1'], '', uid))
  assert.equal(officeCopy.staffId, 't2')
})

test('only usable HTTPS links with no authority credentials are eligible', () => {
  for (const url of ['http://a.example', '//host', 'data:text/plain,abc', 'javascript:void(0)', 'https://',
    'https://u:p@a.example/', 'https://@host', 'https:///host', 'https://a.example\\x', 'https://a.example/\u202Etext',
    'https://a.example/with spaces', 'https://a.example/' + 'a'.repeat(2048)]) {
    assert.equal(checkedUrl(url), undefined, url)
    assert.equal(validMaterial({ ...book, url }), false)
  }
  assert.equal(checkedUrl('https://Study.Example/مراجعة')?.host, 'study.example')
  assert.equal(validMaterial({ ...book, attachment: pdf }), false)
  assert.equal(validMaterial({ type: 'file', title: 'File', attachment: pdf }), true)
})

test('file signatures, decoded sizes and the complete UTF-8 batch have independent limits', () => {
  assert.equal(attachmentInfo(pdf)?.ext, 'pdf')
  assert.equal(attachmentInfo('data:image/png;base64,iVBORw0KGgo=')?.ext, 'png')
  assert.equal(attachmentInfo('data:image/jpeg;base64,/9j/')?.ext, 'jpg')
  assert.equal(attachmentInfo('data:image/png;base64,JVBERi0xLjcKJSVFT0Y='), undefined)
  assert.equal(attachmentInfo('data:image/jpeg;base64,/9j/AAx='), undefined)
  assert.equal(attachmentInfo('data:text/html;base64,JVBERi0xLjcKJSVFT0Y='), undefined)
  const limit = 'data:application/pdf;base64,JVBERi0x' + 'A'.repeat(maxBytes * 4 / 3 - 8)
  assert.equal(attachmentInfo(limit)?.bytes, maxBytes)
  assert.equal(attachmentInfo(limit + 'AAAA'), undefined)
  const part: Mutation = { collection: 'entries', record: entry('x', 'shared', { attachment: limit }) }
  assert.equal(fitsBatch([part, part], 1), true)
  assert.equal(fitsBatch([part, part, part], 1), false)
  const arabic: Mutation = { collection: 'entries', record: entry('y', 'message', { body: 'م'.repeat(4_000) }) }
  assert.equal(fitsBatch(Array.from({ length: 800 }, () => arabic), 1), false)
})

test('demo batches round-trip a teacher copy through office approval, assignment and a family acknowledgement', () => {
  let academy = createSeed(new Date(timestamp))
  const actor = (role: Actor['role']) => demoActor(role, academy)
  const scope = (role: Actor['role']) => workspace(academy, actor(role))
  const apply = (changes: Mutation[]) => {
    assert.ok(changes.length)
    academy = applyBatch(academy, changes)
  }
  const original = scope('teacher').resources.find(r => !r.staffId && assignable(r))!
  const copy = saveItem(scope('teacher'), 'resource', { ...content(original.fields), approved: '0' }, uid)
  apply(copy)
  const saved = scope('coordinator').resources.find(e => e.id === copy[0].record.id)!
  assert.equal(assignable(saved), false)
  apply(saveItem(scope('coordinator'), 'resource', { ...saved.fields, approved: '1' }, uid, saved))
  const learner = scope('teacher').students.find(s => actor('parent').studentIds.includes(s.id))!
  apply(assignmentBatch(scope('teacher'), learner.id, [saved.id], 'Read chapter 1', uid))
  assert.ok(scope('parent').shared.some(e => e.fields.note === 'Read chapter 1' && e.studentId === learner.id))
  assert.deepEqual(scope('parent').resources, [])
  const target = scope('manager').contacts.find(c => c.studentId === learner.id)!
  apply(messageBatch(scope('manager'), [target.key], '', 'Study materials are ready.', true, uid))
  const notice = scope('parent').pending.find(e => e.fields.body === 'Study materials are ready.')!
  assert.ok(notice)
  apply(acknowledge(academy, actor('parent'), notice.id, uid))
  assert.equal(scope('manager').confirmed.has(notice.id), true)
  assert.equal(scope('parent').pending.some(e => e.id === notice.id), false)
  assert.equal(scope('teacher').messages.some(e => e.id === notice.id), false)
})
