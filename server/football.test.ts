import assert from 'node:assert/strict'
import test from 'node:test'
import { footballKeys, quranKeys } from '../src/core/assessment.ts'
import { apiFor } from '../src/core/client.ts'
import { emptyAcademy } from '../src/core/seed.ts'
import type { Evaluation, Lesson, Mutation, Student } from '../src/core/types.ts'
import { monthlySummary } from '../src/faculty/model.ts'
import { score } from '../src/family/model.ts'
import { evaluationInput, evaluationRecord } from '../src/teacher/validation.ts'
import { attendanceChanges, teacherScope } from '../src/teacher/workspace.ts'
import { startSandbox } from './testing.ts'

test('football scores respect the lesson activity, private drafts and publication over loopback', async t => {
  const player = (id: string, activity: Student['activity']): Student => ({
    id, activity, teacherId: 't1', name: id, nameEn: id, code: id, level: '', branch: '', email: '',
  })
  const lesson: Lesson = { id: 'training', teacherId: 't1', activity: 'football', title: 'تدريب', titleEn: 'Training',
    date: '2026-12-05', time: '15:00', duration: 60, status: 'complete', studentIds: ['s1', 's3'] }
  const online: Lesson = { ...lesson, id: 'online', activity: 'online', time: '16:30', studentIds: ['s2'] }
  const app = await startSandbox({
    ...emptyAcademy(), people: [{ id: 't1', name: 'Coach', nameEn: 'Coach', active: true, role: 'teacher' }],
    // Deliberately mismatch the profiles. The lesson determines the rubric.
    students: [player('s1', 'online'), player('s2', 'football'), player('s3', 'football')], lessons: [lesson, online],
  })
  t.after(() => app.close())
  const api = apiFor(app.url)
  const coach = await api.login({ ...app.credentials.get('t1')!, role: 'teacher' })
  const parent = await api.login({ ...app.credentials.get('p1')!, role: 'parent' })
  const scope = teacherScope(coach.data, coach.actor)!
  const now = '2026-12-05T16:00:00.000Z'
  let serial = 0
  const attendance = attendanceChanges(scope, lesson, new Map([['s1', 'present'], ['s3', 'excused']]),
    () => 'eval' + ++serial, now)
  function evaluation(record: Evaluation): Mutation { return { collection: 'evaluations', record } }
  const marked = await api.save(coach.token, coach.data.revision, attendance.map(evaluation))
  const first = marked.data.evaluations.find(e => e.studentId === 's1')!
  const other = marked.data.evaluations.find(e => e.studentId === 's3')!
  assert.equal(first.football, undefined)
  const input = evaluationInput(first, lesson.activity)
  input.scores = { skill: '٠', fitness: '١٠' }
  input.notes = 'Good passing'
  const partial = evaluationRecord(input, lesson, 's1', false, first.id, first.createdAt)
  const saved = await api.save(coach.token, marked.data.revision, [evaluation(partial)])
  assert.deepEqual(saved.data.evaluations.find(e => e.id === first.id), partial)
  assert.deepEqual((await api.state(parent.token)).data.evaluations, [])

  const publish = { ...partial, published: true, football: { skill: 0, fitness: 10, teamwork: 9, conduct: 7 } }
  const save = (record: Evaluation) => api.save(coach.token, saved.data.revision, [evaluation(record)])
  const reject = (patch: Partial<Evaluation>) => assert.rejects(save({ ...publish, ...patch }), /INVALID/)
  await reject({ football: undefined })
  await reject({ football: partial.football })
  for (const key of footballKeys) {
    for (const bad of [-1, 11, 5.5, '4', null]) {
      await reject({ published: false, football: { ...publish.football, [key]: bad } })
    }
    await reject({ football: { ...publish.football, [key]: undefined } })
  }
  await reject({ football: { ...publish.football, extra: 1 } as Evaluation['football'] })
  for (const key of quranKeys) await reject({ [key]: 1 })
  const passage = { surah: 1, from: 1, to: 2 }
  await reject({ assignment: passage })
  await reject({ review: passage })
  await reject({ marks: [{ surah: 1, ayah: 2, status: 'practice' }] })
  for (const attendance of ['absent', 'excused'] as const) await reject({ attendance })
  await reject({ id: 'wrong-activity', lessonId: online.id, studentId: 's2' })
  // The evaluation comes first, but the lesson in the same batch is authoritative.
  await assert.rejects(api.save(coach.token, saved.data.revision, [
    evaluation({ ...publish, id: 'new-report', lessonId: 'new-lesson' }),
    { collection: 'lessons', record: { ...lesson, id: 'new-lesson', activity: 'online', time: '19:00' } },
  ]), /INVALID/)
  await assert.rejects(api.save(coach.token, saved.data.revision,
    [{ collection: 'lessons', record: { ...lesson, activity: 'online' } }]), /INVALID/)
  assert.deepEqual(await api.state(coach.token), saved)

  const published = await api.save(coach.token, saved.data.revision,
    [evaluation(publish), evaluation({ ...other, published: true, notes: 'Unrelated player' })])
  const visible = await api.state(parent.token)
  assert.deepEqual(visible.data.evaluations, [publish])
  assert.equal(score(visible.data.evaluations[0]), 65)
  assert.deepEqual(monthlySummary(visible.data, 't1', 's1', '2026-12').football, publish.football)
  await assert.rejects(api.save(coach.token, published.data.revision, [evaluation(partial)]), /INVALID/)
  const absent = evaluationRecord({ ...evaluationInput(publish, lesson.activity), attendance: 'absent' },
    lesson, 's1', true, publish.id, publish.createdAt)
  await api.save(coach.token, published.data.revision, [evaluation(absent)])
  assert.deepEqual((await api.state(parent.token)).data.evaluations, [absent])
  assert.equal(absent.football, undefined)
  assert.equal(score(absent), undefined)
})
