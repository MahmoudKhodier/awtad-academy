import assert from 'node:assert/strict'
import test from 'node:test'
import {applyBatch} from '../core/records'
import {emptyAcademy} from '../core/seed'
import type {Actor, Evaluation, Lesson, Notice, Route, Student} from '../core/types'
import {
  familyMembers, maskedPhone, noticeTarget, photoMutation, portraitCrop, portraitUri,
  readBatch, studentNotices, switchStudent, type PhotoChange,
} from './profile'

function fixture() {
  const actor: Actor = {role: 'parent', id: 'guardian', name: 'Test', studentIds: ['a', 'b', 'missing']}
  const students: Student[] = ['a', 'b', 'other'].map(id => ({
    id, name: id, nameEn: id, email: 'test@example.invalid', code: 'private', phone: '00000000000',
    teacherId: 'teacher', branch: '', level: '', activity: 'online',
  }))
  const notices: Notice[] = ['a', 'b', 'other', 'a'].map((studentId, i) => ({
    studentId, id: 'n' + i, date: '2026-01-0' + (i + 1), title: 'test', body: 'text', read: i === 3,
  }))
  const lessons: Lesson[] = students.map(s => ({
    id: 'l' + s.id, studentIds: [s.id], teacherId: s.teacherId, title: 'Lesson', titleEn: '',
    date: '2026-01-01', time: '14:00', duration: 30, activity: 'online', status: 'complete',
  }))
  const evaluations: Evaluation[] = lessons.map(l => ({
    id: 'e' + l.studentIds[0], studentId: l.studentIds[0], lessonId: l.id, teacherId: l.teacherId,
    attendance: 'present', memorization: 8, tajweed: 8, revision: 8, behavior: 8, notes: '',
    createdAt: '2026-01-01T12:30:00Z', published: true,
  }))
  const data = {...emptyAcademy(), students, notices, lessons, evaluations}
  return {actor, data, student: students[0]}
}

test('only linked children can be selected, before opening Today', () => {
  const calls: string[] = []
  const p = {...fixture(), busy: false, selectStudent: (id: string) => calls.push(id), go: (name: string) => calls.push(name)}
  assert.deepEqual(familyMembers(p).students.map(s => s.id), ['a', 'b'])
  for (const id of ['a', 'missing', 'other']) switchStudent(p, id)
  switchStudent({...p, busy: true}, 'b')
  switchStudent({...p, student: p.data.students[2]}, 'b')
  switchStudent(p, 'b')
  assert.deepEqual(calls, ['b', 'today'])
})

test('roles, missing links, and changed accounts cannot read or update the selected profile', () => {
  const p = fixture()
  const photo: PhotoChange = {kind: 'remove', actorId: p.actor.id, studentId: 'a', before: '', after: ''}
  for (const actor of [{...p.actor, role: 'teacher' as const}, {...p.actor, studentIds: ['b']}, {...p.actor, id: ''}]) {
    const denied = {...p, actor}
    assert.equal(familyMembers(denied).selected, undefined)
    assert.deepEqual(studentNotices(denied), [])
    assert.deepEqual(readBatch(denied, new Set(['n0'])), [])
    assert.equal(photoMutation(denied, photo), undefined)
  }
  assert.equal(photoMutation({...p, actor: {...p.actor, id: 'new'}}, photo), undefined)
  assert.equal(maskedPhone('٠١٢ ٣٤٥٦ ٧٨٩٠'), '•••• 7890')
  assert.equal(maskedPhone('1234'), '—')
})

test('read actions keep full notice fields and skip siblings, read rows and new arrivals', () => {
  const p = fixture()
  const n = p.data.notices[0]
  n.route = {name: 'report', id: 'ea'}
  assert.deepEqual(studentNotices(p).map(row => row.id), ['n3', 'n0'])
  const ids = new Set(p.data.notices.map(row => row.id))
  p.data.notices.push({...n, id: 'new'})
  const changes = readBatch(p, ids)
  assert.deepEqual(changes, [{collection: 'notices', record: {...n, read: true}}])
  assert.equal(n.read, false)
  assert.deepEqual(readBatch({...p, data: applyBatch(p.data, changes)}, ids), [])
  assert.deepEqual(readBatch(p, new Set(['n1'])), [])
})

test('large inboxes can resume with only unread rows after a failed batch', () => {
  const p = fixture()
  p.data.notices = Array.from({length: 501}, (_, i) => ({...p.data.notices[0], id: 'n' + i}))
  const ids = new Set(p.data.notices.map(n => n.id))
  let data = p.data
  for (let i = 0; i < 6; i++) {
    const changes = readBatch({...p, data}, ids)
    assert.ok(changes.length <= 100)
    assert.deepEqual(readBatch({...p, data}, ids), changes)
    data = applyBatch(data, changes)
  }
  assert.equal(data.notices.filter(n => n.read).length, 501)
})

test('links require a visible lesson or a published report tied to a visible lesson', () => {
  const p = fixture()
  const target = (route: Route) => noticeTarget(p, {...p.data.notices[0], route})
  assert.deepEqual(target({name: 'lesson', id: 'la'}), {name: 'lesson', id: 'la'})
  assert.deepEqual(target({name: 'report', id: 'ea'}), {name: 'report', id: 'ea'})
  for (const id of ['lb', 'eb', 'ea', 'missing', undefined]) assert.equal(target({name: 'lesson', id}), undefined)
  for (const id of ['eb', 'la', 'missing', undefined]) assert.equal(target({name: 'report', id}), undefined)
  p.data.evaluations[0].published = false
  assert.equal(target({name: 'report', id: 'ea'}), undefined)
  p.data.evaluations[0].published = true
  p.data.lessons.shift()
  assert.equal(target({name: 'report', id: 'ea'}), undefined)
})

test('only safe page destinations and the guardian’s own records are passed to navigation', () => {
  const p = fixture()
  const target = (route: Route) => noticeTarget(p, {...p.data.notices[0], route})
  assert.deepEqual(target({name: 'plan', role: 'parent'}), {name: 'plan'})
  assert.equal(noticeTarget(p, {...p.data.notices[1], route: {name: 'plan'}}), undefined)
  assert.equal(target({name: 'staff'}), undefined)
  assert.equal(target({name: 'messages', role: 'manager'}), undefined)
  assert.equal(target({name: 'profile', id: 'b'}), undefined)
  assert.equal(target({name: 'payments', sub: 'new'}), undefined)
  assert.equal(target({name: 'https://example.invalid' as Route['name']}), undefined)
  p.data.tickets.push({id: 'own', kind: 'support', studentId: 'a', message: 'Test',
    submittedBy: p.actor.id, createdAt: '2026-01-01T12:30:00Z', status: 'pending'})
  assert.deepEqual(target({name: 'request', id: 'own'}), {name: 'request', id: 'own'})
  p.data.tickets[0].submittedBy = 'another'
  assert.equal(target({name: 'request', id: 'own'}), undefined)
})

test('center crop rejects invalid dimensions and JPEG validation enforces the 300 KiB boundary', () => {
  assert.deepEqual(portraitCrop(801, 400), {originX: 200, originY: 0, width: 400, height: 400})
  assert.deepEqual(portraitCrop(320, 480), {originX: 0, originY: 80, width: 320, height: 320})
  for (const w of [0, -1, NaN, Infinity, 1.5, 40000]) assert.equal(portraitCrop(w, 900), undefined)
  const jpeg = '/9j/' + 'A'.repeat(409596)
  assert.equal(portraitUri(jpeg), 'data:image/jpeg;base64,' + jpeg)
  for (const bad of [undefined, '', jpeg + 'AAAA', 'YWJjZA==', '/9j/\nabc', '/9j/xxx', '/9j/ANl=']) {
    assert.equal(portraitUri(bad), undefined)
  }
})

test('photo updates use the latest full student and reject switched, stale or invalid previews', () => {
  const p = fixture()
  const after = portraitUri('/9j/ANk=')!
  const draft: PhotoChange = {kind: 'choose', actorId: p.actor.id, studentId: 'a', before: '', after}
  const latest = {...p.student, level: 'updated'}
  p.data.students[0] = latest
  const change = photoMutation(p, draft)
  assert.deepEqual(change, {collection: 'students', record: {...latest, avatar: after}})
  assert.equal(p.student.avatar, undefined)
  assert.equal(photoMutation({...p, student: p.data.students[1]}, draft), undefined)
  assert.equal(photoMutation(p, {...draft, after: 'https://example.invalid/photo.jpg'}), undefined)
  const saved = {...p, data: applyBatch(p.data, [change!])}
  assert.equal(photoMutation(saved, draft), undefined)
  for (const kind of ['remove', 'undo'] as const) {
    assert.deepEqual(photoMutation(saved, {...draft, kind, before: after, after: ''}),
      {collection: 'students', record: {...latest, avatar: ''}})
  }
})

test('a previous PNG or WebP can only be restored by undo, never picked as an unprocessed upload', () => {
  const p = fixture()
  const undo: PhotoChange = {actorId: p.actor.id, studentId: 'a', kind: 'undo', before: '', after: ''}
  for (const after of ['data:image/png;base64,iVBORw0KGgo=', 'data:image/webp;base64,UklGRiQAAABXRUJQVlA4IA==']) {
    assert.deepEqual(photoMutation(p, {...undo, after}), {collection: 'students', record: {...p.student, avatar: after}})
    assert.equal(photoMutation(p, {...undo, after, kind: 'choose'}), undefined)
  }
  for (const after of ['file:///private.jpg', 'data:image/webp;base64,YWJjZA==', 'data:application/pdf;base64,JVBERi0=']) {
    assert.equal(photoMutation(p, {...undo, after}), undefined)
  }
})
