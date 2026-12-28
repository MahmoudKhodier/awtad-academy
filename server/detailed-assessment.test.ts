import assert from 'node:assert/strict'
import test from 'node:test'
import { averages, lessonReport, noQuranScores, reportGrade } from '../src/core/assessment.ts'
import { apiFor } from '../src/core/client.ts'
import { emptyAcademy } from '../src/core/seed.ts'
import type { Evaluation, Lesson, T } from '../src/core/types.ts'
import { monthlySummary, pupilAverages } from '../src/faculty/model.ts'
import { monthly, score } from '../src/family/model.ts'
import { evaluationError, evaluationInput, evaluationRecord } from '../src/teacher/validation.ts'
import { startSandbox } from './testing.ts'

const lesson: Lesson = { id: 'q1', studentIds: ['s1'], teacherId: 't1', activity: 'online',
  date: '2026-10-03', time: '14:00', duration: 30, title: 'ورد', titleEn: 'Reading', status: 'complete' }
const date = '2026-10-03T15:00:00.000Z'
const tr: T = (_, en) => en
function sample() {
  const form = evaluationInput()
  form.detailed = true
  form.scores = { memorization: '٩٫٥', tajweed: '٠', revision: ' ', manners: '٨' }
  form.work = { memorized: '  سورة الناس ', curriculum: 'الوقف', revised: ' ' }
  return form
}
test('unmarked is distinct from zero in drafts, percentages, rollups and corrections', () => {
  const input = sample()
  assert.equal(evaluationError(input, true, tr), undefined)
  const partial = evaluationRecord(input, lesson, 's1', false, 'r', date)
  assert.deepEqual(partial.quran, { memorization: 9.5, tajweed: 0, manners: 8 })
  assert.deepEqual(partial.work, { memorized: 'سورة الناس', curriculum: 'الوقف' })
  assert.equal(score(partial), undefined)
  const reopened = evaluationInput(partial)
  assert.equal(reopened.scores.tajweed, '0')
  assert.equal(reopened.scores.revision, '')
  const saved = evaluationRecord(reopened, lesson, 's1', true, partial.id, date)
  assert.equal(score(saved), 58.33)
  assert.equal(averages([saved]).avg('revision'), undefined)
  assert.equal(averages([saved]).avg('tajweed'), 0)
  assert.equal(averages([saved]).avg('behavior'), undefined)
  assert.equal(score(lessonReport(saved, { ...lesson, activity: 'football' })), undefined)
  assert.equal(score({ ...saved, quran: { commitment: 0 } }), 0)
  assert.equal(score({ ...saved, quran: {} }), undefined)
  assert.ok(evaluationError({ ...input, scores: {} }, true, tr))
  assert.ok(evaluationError({ ...input, scores: { commitment: '11' } }, false, tr))
  const imported = { ...saved, schoolPercent: 91.25 }
  assert.equal(score(imported), 91.25)
  const corrected = evaluationInput(imported)
  corrected.notes = 'Good progress'
  assert.equal(evaluationRecord(corrected, lesson, 's1', true, 'r', date).schoolPercent, 91.25)
  corrected.scores.commitment = '10'
  assert.equal(evaluationRecord(corrected, lesson, 's1', true, 'r', date).schoolPercent, undefined)
  corrected.attendance = 'excused'
  const excused = evaluationRecord(corrected, lesson, 's1', true, 'r', date)
  assert.equal(excused.quran, undefined)
  assert.equal(excused.work, undefined)
  assert.equal(reportGrade(excused), undefined)
  assert.equal(monthly([saved, excused, imported]).average, 74.79)
  assert.equal(score({ ...saved, ...noQuranScores, quran: undefined, behavior: 10 }), 25)
})

test('only published results reach the family and the server checks the rubric', async t => {
  const data = { ...emptyAcademy(), lessons: [lesson] }
  data.people.push({ id: 't1', role: 'teacher', active: true, name: 'Test', nameEn: 'Test' })
  data.students.push({ id: 's1', teacherId: 't1', name: 'Demo', nameEn: 'Demo', code: 'DEMO', activity: 'online', branch: '', level: '', email: '' })
  data.students.push({ ...data.students[0], id: 's2', code: 'SECOND' })
  const app = await startSandbox(data)
  t.after(() => app.close())
  const api = apiFor(app.url)
  const teacher = await api.login({ ...app.credentials.get('t1')!, role: 'teacher' })
  const family = await api.login({ ...app.credentials.get('p1')!, role: 'parent' })
  const draft = evaluationRecord(sample(), lesson, 's1', false, 'r', date)
  const store = (record: Evaluation, revision: number) => api.save(teacher.token, revision, [{ collection: 'evaluations', record }])
  const snapshot = await store(draft, teacher.data.revision)
  assert.deepEqual((await api.state(family.token)).data.evaluations, [])
  const published = { ...draft, published: true }
  const reject = (patch: Partial<Evaluation>) => assert.rejects(store({ ...published, ...patch }, snapshot.data.revision), /INVALID/)
  await reject({ quran: {} })
  await reject({ quran: { manners: 11 } })
  await reject({ work: { curriculum: 'A'.repeat(501) } })
  await reject({ attendance: 'absent' })
  await reject({ behavior: 10 })
  await reject({ schoolPercent: 99 })
  const result = await store(published, snapshot.data.revision)
  const visible = (await api.state(family.token)).data
  assert.equal(visible.evaluations[0].work?.curriculum, 'الوقف')
  assert.equal(score(visible.evaluations[0]), 58.33)
  assert.equal(pupilAverages(result.data, 't1', '2026-10').get('s1'), 5.8)
  const summary = monthlySummary(result.data, 't1', 's1', '2026-10')
  assert.equal(summary.manners, 8)
  assert.equal(summary.commitment, undefined)
  assert.equal(summary.behavior, undefined)
})
