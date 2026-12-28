const { test } = require('node:test')
const assert = require('node:assert/strict')
const { Store } = require('../../server/store.ts')
const { save, snapshot, sessionState } = require('../../server/policy.ts')
const { checkMakeupRequests } = require('../../server/postponements.ts')
const { plusDays, today } = require('../core/time.ts')
const { byPriority, dueDay, followUp, followLabel, participants, replacementChanges, replacementError } = require('./model.ts')

const teacher = { id: 't', name: 'Teacher', role: 'teacher', studentIds: ['a', 'b', 'c'] }
const parent = { id: 'p', name: 'Parent', role: 'parent', studentIds: ['a'] }
const office = { id: 'o', name: 'Office', role: 'coordinator', studentIds: ['a', 'b', 'c'] }
const manager = { ...office, id: 'm', role: 'manager' }
const day = today()
const source = { id: 'original', teacherId: 't', studentIds: ['a', 'b'], date: plusDays(day, 1),
  time: '11:00', duration: 40, title: 'Example', titleEn: '', status: 'scheduled', activity: 'online', note: 'Public' }
const moved = { ...source, date: plusDays(day, 2) }
const makeup = { ...moved, id: 'make', studentIds: ['a'] }
const reason = 'Private detail'
const en = (_, text) => text
const move = () => replacementChanges('postpone', source, moved, reason, true)
const add = (lesson = makeup) => replacementChanges('makeup', source, lesson, reason, false)
const update = record => [{ collection: 'entries', record }]
const scopes = new Map([['o', 'north']])

function setup(t, mixed = false) {
  const store = new Store(':memory:')
  t.after(() => store.close())
  for (const { id, name, role } of [teacher, office, manager])
    store.write({ collection: 'people', record: { id, name, nameEn: '', role, active: true } })
  for (const id of teacher.studentIds) store.write({ collection: 'students',
    record: { id, name: id, nameEn: '', teacherId: 't', activity: 'online', code: id, level: '', email: '',
      branch: mixed && id === 'b' ? 'south' : 'north' } })
  store.write({ collection: 'lessons', record: source })
  const commit = (actor, changes, branches) => store.transaction(() => {
    const before = store.read()
    save(store, actor, before, { revision: before.revision, changes: structuredClone(changes) }, branches)
  })
  return { store, commit, read: () => store.read() }
}

test('atomic emergency move keeps the public note and private evidence separate', t => {
  const { commit, read } = setup(t)
  commit(teacher, move().reverse())
  const data = read()
  assert.deepEqual(data.lessons, [moved])
  assert.deepEqual(data.entries.map(e => e.kind), ['postponement'])
  const [entry] = data.entries
  assert.equal(entry.fields.reason, reason)
  assert.deepEqual(participants(entry), ['a', 'b'])
  assert.equal(entry.fields.fromDate, source.date)
  assert.equal(entry.fields.emergency, '1')
  assert.equal(snapshot(teacher, data).entries.length, 1)
  assert.equal(snapshot(manager, data).entries.length, 1)
  for (const actor of [parent, { ...teacher, studentIds: ['a'] }, { ...teacher, id: 'other' }])
    assert.ok(!JSON.stringify(snapshot(actor, data)).includes(reason))
  assert.equal(snapshot(parent, data).lessons[0].note, 'Public')
  assert.deepEqual(data.notices, [])
  assert.deepEqual(data.tickets, [])
})

test('office reviews and reopens real events within its branch, leaving the timetable alone', t => {
  const { commit, read } = setup(t)
  commit(teacher, move())
  const first = read().entries[0]
  const scoped = sessionState({ actor: office, academy: read() }, scopes)
  assert.equal(scoped.data.entries.length, 1)
  const later = followUp(first, 'tomorrow', office)
  assert.throws(() => commit(teacher, update(later)))
  assert.throws(() => commit(office, update({ ...later, fields: { ...later.fields, reason: 'changed' } }), scopes))
  assert.throws(() => commit(office, update({ ...later, fields: { ...later.fields, followBy: manager.id } }), scopes))
  commit(office, update(later), scopes)
  const waiting = read().entries[0]
  assert.equal(dueDay(waiting), plusDays(day, 1))
  assert.equal(followLabel(waiting, day, en), 'Due tomorrow')
  assert.equal(followLabel(waiting, plusDays(day, 1), en), 'Due today')
  assert.equal(followLabel(waiting, plusDays(day, 2), en), 'Overdue follow-up')
  assert.throws(() => commit(office, update(followUp(waiting, 'tomorrow', office)), scopes))
  commit(manager, update(followUp(waiting, 'reviewed', manager)))
  const reviewed = read().entries[0]
  assert.equal(reviewed.fields.followBy, manager.id)
  assert.throws(() => commit(office, update(followUp(reviewed, 'tomorrow', office)), scopes))
  commit(office, update(followUp(reviewed, 'reopen', office)), scopes)
  assert.equal(dueDay(read().entries[0]), day)
  assert.deepEqual(read().lessons, [moved])
})

test('mixed original group remains private even when a makeup has just one local student', t => {
  const { commit, read } = setup(t, true)
  commit(teacher, add())
  assert.equal(sessionState({ actor: office, academy: read() }, scopes).data.entries.length, 0)
  assert.throws(() => commit(office, update(followUp(read().entries[0], 'reviewed', office)), scopes))
  assert.equal(snapshot(manager, read()).entries.length, 1)
})

test('invented history, stale times, roster changes, forged authors, unknown fields and duplicated events roll back', t => {
  const { commit, read } = setup(t)
  const [lesson, event] = move()
  const withField = fields => [lesson, ...update({ ...event.record, fields: { ...event.record.fields, ...fields } })]
  for (const changes of [[event], withField({ fromTime: '10:00' }), withField({ follow: 'reviewed' }),
    withField({ reason: ' ' }), withField({ reason: 'a'.repeat(501) }), withField({ emergency: '2' }),
    withField({ students: '["b"]' }), withField({ extra: '1' }), withField({ sourceId: 'missing' }),
    [lesson, ...update({ ...event.record, authorId: 'o' })],
    [lesson, ...update({ ...event.record, studentId: 'a' })],
    [...move(), move()[1]], add({ ...makeup, studentIds: ['c'] }), add({ ...makeup, activity: 'football' }),
    replacementChanges('postpone', source, { ...moved, studentIds: ['a'] }, reason, false),
    replacementChanges('postpone', source, { ...moved, date: day }, reason, false)]) {
    assert.throws(() => commit(teacher, changes))
    assert.deepEqual(read().lessons, [source])
    assert.deepEqual(read().entries, [])
  }
  assert.throws(() => commit(office, move()))
  assert.throws(() => commit({ ...teacher, studentIds: ['a'] }, add()))
})

test('attendance locks the source, even when added in the same transaction', t => {
  const { store, commit } = setup(t)
  const attendance = { collection: 'evaluations', record: { id: 'draft', studentId: 'a', teacherId: 't',
    lessonId: source.id, attendance: 'absent', published: false, createdAt: new Date().toISOString(),
    memorization: 0, revision: 0, tajweed: 0, behavior: 0, notes: '' } }
  assert.throws(() => commit(teacher, [...move(), attendance]))
  store.write(attendance)
  assert.throws(() => commit(teacher, move()))
  commit(teacher, add())
})

test('a makeup is unique per original participant, including family tickets, but can replace a cancellation', t => {
  const { commit, read } = setup(t)
  commit(teacher, add())
  const again = { ...makeup, id: 'later', date: plusDays(day, 3) }
  assert.throws(() => commit(teacher, add(again)))
  commit(teacher, add({ ...again, studentIds: ['b'] }))
  assert.equal(read().lessons.length, 3)
  assert.deepEqual(read().lessons.find(l => l.id === source.id), source)
  const ticket = { id: 'request', kind: 'makeup', studentId: 'a', lessonId: source.id, status: 'pending' }
  for (const status of ['pending', 'approved'])
    assert.throws(() => checkMakeupRequests(read(), read(), [{ collection: 'tickets', record: { ...ticket, status } }]))
  commit(teacher, [{ collection: 'lessons', record: { ...makeup, status: 'cancelled' } }])
  commit(teacher, add({ ...again, id: 'replacement', date: plusDays(day, 4) }))
  assert.throws(() => commit(teacher, [{ collection: 'lessons', record: makeup }]))
  assert.equal(read().lessons.find(l => l.id === makeup.id).status, 'cancelled')
})

test('pending requests and active reservations block the corresponding schedule change', t => {
  const { store, commit, read } = setup(t)
  const ticket = { id: 'request', kind: 'makeup', studentId: 'a', lessonId: source.id, status: 'pending',
    message: '', submittedBy: parent.id, createdAt: new Date().toISOString() }
  store.write({ collection: 'tickets', record: ticket })
  assert.throws(() => commit(teacher, add()))
  store.write({ collection: 'tickets', record: { ...ticket, kind: 'change', duration: 40,
    booking: { teacherId: 't', kind: 'hold', sourceDate: source.date, sourceTime: source.time, minutes: 40,
      occurrences: [{ date: moved.date, time: '11:20' }] } } })
  assert.throws(() => commit(teacher, move()))
  assert.throws(() => commit(teacher, add()))
  const check = (data, time) => replacementError(data, 'makeup', source, { ...makeup, time }, reason, en)
  assert.match(check(read(), '11:00'), /reservation/)
  assert.equal(check(read(), '12:00'), undefined)
  const stale = read()
  stale.tickets[0].createdAt = new Date(Date.now() - 86400001).toISOString()
  assert.equal(check(stale, '11:00'), undefined)
})

test('large groups, Cairo midnight, and emergency priority within a given due day', () => {
  const ids = Array.from({ length: 300 }, (_, i) => String(i).padStart(120, 'a'))
  const initial = { ...source, studentIds: ids }
  const stamp = new Date('2026-12-30T22:30:00Z')
  const row = replacementChanges('postpone', initial, { ...moved, studentIds: ids }, reason, true, stamp)[1].record
  assert.deepEqual(participants(row), ids)
  assert.ok(Object.values(row.fields).every(x => x.length <= 8000))
  assert.equal(dueDay(row), '2026-12-31')
  const tomorrow = followUp(row, 'tomorrow', office, stamp)
  const routine = { ...row, fields: { ...row.fields, emergency: '0' } }
  assert.equal(dueDay(tomorrow), '2027-01-01')
  assert.deepEqual([tomorrow, routine, row].sort(byPriority), [row, routine, tomorrow])
})
