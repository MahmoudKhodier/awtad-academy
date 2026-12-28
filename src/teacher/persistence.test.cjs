// Integration with the shared server policy. No HTTP, accounts, disk database or real people.
const test = require('node:test')
const assert = require('node:assert/strict')
const { Store } = require('../../server/store.ts')
const { save, snapshot } = require('../../server/policy.ts')
const { teacherScope, attendanceChanges, dailyTotals } = require('./workspace.ts')
const { evaluationInput, evaluationRecord, lessonRecord } = require('./validation.ts')

test('teacher mutations round-trip through the service and expose only published reports to the family', () => {
  const store = new Store(':memory:')
  const date = '2026-05-12', now = date + 'T12:30:00.000Z'
  const teacher = { id: 'teacher', role: 'teacher', studentIds: ['a', 'b'], name: 'Demo teacher' }
  const family = { id: 'family', role: 'parent', studentIds: ['a'], name: 'Demo family' }
  function commit(changes) {
    store.transaction(() => {
      const data = store.read()
      save(store, teacher, data, { revision: data.revision, changes: JSON.parse(JSON.stringify(changes)) })
    })
  }
  const scope = () => teacherScope(snapshot(teacher, store.read()), teacher)
  const visible = () => snapshot(family, store.read())
  try {
    store.write({ collection: 'people', record: { id: teacher.id, role: 'teacher', active: true, name: teacher.name, nameEn: '' } })
    for (const id of teacher.studentIds) {
      store.write({ collection: 'students', record: { id, name: id, nameEn: '', code: id, teacherId: teacher.id,
        activity: 'online', branch: '', email: '', level: '' } })
    }
    const lesson = lessonRecord({ date, time: '١٣:٠٠', title: 'اختبار', titleEn: 'Demo', note: '', duration: '30',
      status: 'scheduled', activity: 'online', studentIds: teacher.studentIds, meetingUrl: '',
      browserUrl: '', meetingId: '', location: '' }, teacher.id, 'lesson')
    commit([{ collection: 'lessons', record: lesson }])
    let serial = 0
    const marks = attendanceChanges(scope(), lesson, new Map([['a', 'present'], ['b', 'late']]), () => 'r' + ++serial, now)
    commit(marks.map(record => ({ collection: 'evaluations', record })))
    assert.equal(visible().evaluations.length, 0)
    const draft = scope().report(lesson.id, 'a')
    const form = evaluationInput(draft)
    form.scores = { memorization: '10', revision: '9', tajweed: '9.5', behavior: '10' }
    form.assignment = { surah: 2, from: '1', to: '5' }
    form.marks = [{ surah: 2, ayah: 2, word: 7, status: 'practice' }, { surah: 1, ayah: 2, status: 'mastered' }]
    const published = evaluationRecord(form, lesson, 'a', true, draft.id, draft.createdAt)
    commit([{ collection: 'evaluations', record: published }])
    assert.equal(visible().evaluations.length, 1)
    assert.deepEqual(visible().evaluations[0].marks, form.marks)
    assert.equal(scope().evaluations.length, 2)
    assert.equal(dailyTotals(scope(), date).published, 1)
    commit([
      { collection: 'plan', record: { id: 'plan', date, studentId: 'a', kind: 'memorize', passage: published.assignment, done: false } },
      { collection: 'notices', record: { id: 'notice', date, studentId: 'a', title: 'Demo', body: 'Demo notice', read: false } },
      { collection: 'work', record: { id: 'teacher-day-example', date, title: 'Daily report', body: '1', completed: true, staffId: teacher.id, createdAt: now } },
    ])
    assert.equal(visible().plan.length, 1)
    assert.equal(visible().notices.length, 1)
    assert.equal(scope().daily.length, 1)
    assert.equal(visible().work.length, 0)
    commit([{ collection: 'evaluations', record: { ...published, notes: 'Edited' } }])
    assert.equal(visible().evaluations[0].notes, 'Edited')
    assert.throws(() => commit([{ collection: 'evaluations', record: { ...published, published: false } }]))
    assert.equal(visible().evaluations.length, 1)
    const other = scope().report(lesson.id, 'b')
    commit([{ collection: 'evaluations', record: { ...other, revision: 8 } }])
    const absent = attendanceChanges(scope(), lesson, new Map([['b', 'absent']]), () => 'x', now)
    commit(absent.map(record => ({ collection: 'evaluations', record })))
    assert.equal(scope().report(lesson.id, 'b').revision, 0)
    assert.equal(scope().report(lesson.id, 'b').attendance, 'absent')
    assert.equal(scope().report(lesson.id, 'a').id, draft.id)
  } finally {
    store.close()
  }
})
