import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import { averages, footballKeys, lessonReport, noQuranScores, scoreNames } from '../core/assessment'
import { emptyAcademy } from '../core/seed'
import type { Actor, Evaluation, Lesson, Student, T } from '../core/types'
import { monthlySummary, pupilAverages } from '../faculty/model'
import { score, studentInfo, type FamilyProps } from '../family/model'
import { reportSummary } from '../family/studyData'
import { evaluationError, evaluationInput, evaluationRecord } from './validation'
import { attendanceChanges, teacherScope } from './workspace'

const en: T = (_, value) => value
const teacher: Actor = { id: 't1', name: 'Coach', role: 'teacher', studentIds: ['s1'] }
const student: Student = { id: 's1', teacherId: 't1', name: 'لاعب', nameEn: 'Player', activity: 'football',
  code: 'S1', email: '', level: '', branch: '' }
const lesson: Lesson = { id: 'l1', teacherId: 't1', activity: 'football', date: '2026-12-05', time: '17:00',
  status: 'complete', duration: 60, studentIds: ['s1'], title: 'تدريب', titleEn: 'Training' }
const now = '2026-12-05T17:00:00.000Z'
const football = { skill: 10, fitness: 8, teamwork: 7, conduct: 7 }
const report: Evaluation = { id: 'r1', studentId: 's1', teacherId: 't1', lessonId: 'l1', attendance: 'late',
  ...noQuranScores, football, notes: 'Try a shorter pass.', published: true, createdAt: now }
const legacy: Evaluation = { ...report, football: undefined, memorization: 9, revision: 10, tajweed: 9, behavior: 10,
  assignment: { surah: 1, from: 1, to: 7 }, review: { surah: 1, from: 3, to: 4 },
  marks: [{ surah: 1, ayah: 2, status: 'practice' }] }

function family(records: Evaluation[]): FamilyProps {
  const data = { ...emptyAcademy(), students: [student],
    people: [{ id: 't1', role: 'teacher' as const, name: 'مدرب', nameEn: 'Coach', active: true }],
    lessons: records.map((_, i) => ({ ...lesson, id: 'l' + (i + 1), date: '2026-12-0' + (i + 1) })),
    evaluations: records.map((r, i) => ({ ...r, id: 'r' + (i + 1), lessonId: 'l' + (i + 1) })) }
  return { data, actor: { id: 'p1', name: 'Family', role: 'parent', studentIds: [student.id] }, student, lang: 'en',
    t: en, route: { name: 'report', id: 'r1' }, busy: false, demo: true, toast() {}, back() {}, go() {},
    selectStudent() {}, save: async () => false }
}

test('football starts blank on legacy records, saves partial drafts with explicit zero and validates each integer', () => {
  const input = evaluationInput(legacy, lesson.activity)
  assert.deepEqual(input.scores, { skill: '', fitness: '', teamwork: '', conduct: '' })
  assert.deepEqual(input.marks, [])
  assert.equal(input.assignment, undefined)
  assert.equal(input.review, undefined)
  assert.equal(evaluationError(input, false, en), undefined)
  assert.ok(evaluationError(input, true, en))
  input.scores = { skill: '٠', fitness: '۱۰' }
  const draft = evaluationRecord(input, lesson, 's1', false, 'r1', now)
  assert.deepEqual(draft, { ...report, football: { skill: 0, fitness: 10 }, published: false })
  const reopened = evaluationInput(draft, lesson.activity)
  assert.equal(reopened.scores.skill, '0')
  assert.ok(evaluationError(reopened, true, en))
  reopened.scores = { ...reopened.scores, teamwork: '٨', conduct: '9' }
  for (const key of footballKeys) {
    for (const bad of ['-1', '11', '9.5', '٨٫٥', '1e0', 'x']) {
      const invalid = { ...reopened, scores: { ...reopened.scores, [key]: bad } }
      assert.ok(evaluationError(invalid, false, en))
      assert.ok(evaluationError(invalid, true, en))
    }
    assert.ok(evaluationError({ ...reopened, scores: { ...reopened.scores, [key]: '' } }, true, en))
  }
  assert.equal(evaluationError(reopened, true, en), undefined)
  const saved = evaluationRecord(reopened, lesson, 's1', true, draft.id, draft.createdAt)
  assert.deepEqual(saved, { ...report, football: { skill: 0, fitness: 10, teamwork: 8, conduct: 9 } })
  assert.equal(score(saved), 68)
})

test('attendance preserves private football work on arrival, clears it for both kinds of absence and protects published reports', () => {
  const draft = { ...report, published: false, football: { skill: 0, teamwork: 7 } }
  const scope = teacherScope(family([draft]).data, teacher)!
  const change = (value: Evaluation['attendance']) => attendanceChanges(scope, lesson, new Map([['s1', value]]), () => 'new', now)
  assert.deepEqual(change('present'), [{ ...draft, attendance: 'present' }])
  for (const attendance of ['absent', 'excused'] as const) {
    const [cleared] = change(attendance)
    assert.equal(cleared.football, undefined)
    assert.equal(cleared.notes, draft.notes)
    const input = { ...evaluationInput(report, lesson.activity), attendance }
    assert.equal(evaluationError(input, true, en), undefined)
    const saved = evaluationRecord(input, lesson, 's1', true, draft.id, now)
    assert.equal(saved.football, undefined)
    assert.equal(score(saved), undefined)
  }
  const published = teacherScope(family([report]).data, teacher)!
  assert.deepEqual(attendanceChanges(published, lesson, new Map([['s1', 'absent']]), () => 'new', now), [])
})

test('legacy training counts towards attendance only and mixed histories keep category averages separate', () => {
  const zero = { ...report, football: { skill: 0, fitness: 0, teamwork: 0, conduct: 0 } }
  const p = family([zero, legacy, report, { ...report, attendance: 'absent' }, { ...report, attendance: 'excused' },
    { ...report, published: false }])
  const { reports } = studentInfo(p)
  assert.deepEqual(reportSummary(reports), { count: 5, attended: 3, absent: 1, excused: 1, first: 0, latest: 80, average: 40 })
  const old = reports.find(r => r.id === 'r2')!
  assert.equal(score(old), undefined)
  assert.equal(evaluationInput(old).scores.skill, '')
  assert.deepEqual([old.assignment, old.review, old.marks], [undefined, undefined, undefined])
  assert.deepEqual(p.data.evaluations[1].marks, legacy.marks)
  assert.equal(averages(reports).avg('fitness'), 4)
  assert.equal(averages(reports).avg('memorization'), undefined)
  const stats = monthlySummary(p.data, 't1', 's1', '2026-12')
  assert.deepEqual(stats.football, { skill: 5, fitness: 4, teamwork: 3.5, conduct: 3.5 })
  assert.equal(stats.attended, 3)
  assert.equal(stats.memorization, undefined)
  assert.equal(pupilAverages(p.data, 't1', '2026-12').get('s1'), 4)
  p.data.lessons[1].activity = 'online'
  const mixed = monthlySummary(p.data, 't1', 's1', '2026-12')
  assert.deepEqual(mixed.football, stats.football)
  assert.equal(mixed.memorization, 9)
  assert.equal(score(lessonReport(legacy, p.data.lessons[1])), 95)
  assert.equal(score(lessonReport(legacy, lesson)), undefined)
})

test('Arabic and English football forms, reports and monthly marks exclude Quran controls and legacy labels', context => {
  const { renderToStaticMarkup } = require('react-dom/server') as { renderToStaticMarkup(node: React.ReactNode): string }
  function mock(name: string, exports: unknown) {
    const id = require.resolve(name), previous = require.cache[id]
    require.cache[id] = { id, filename: id, loaded: true, exports } as NodeModule
    context.after(() => { if (previous) require.cache[id] = previous; else delete require.cache[id] })
  }
  mock('react-native', { ...require('react-native-web'), useWindowDimensions: () => ({ width: 320, height: 700, scale: 1, fontScale: 1 }) })
  mock('lucide-react-native', new Proxy({}, { get: () => () => null }))
  for (const dep of ['react-native-svg', 'expo-clipboard', '../community/files', '../community/voicePlatform']) mock(dep, {})
  const { Language } = require('../ui') as typeof import('../ui')
  const { TeacherScreen } = require('./index') as typeof import('./index')
  const { Study } = require('../family/Study') as typeof import('../family/Study')
  const { FamilyReports } = require('../faculty/Reports') as typeof import('../faculty/Reports')
  const { scope } = require('../faculty/model') as typeof import('../faculty/model')
  for (const lang of ['ar', 'en'] as const) {
    const t: T = (ar, en) => lang === 'ar' ? ar : en
    const p = { ...family([{ ...legacy, football }, legacy]), lang, t }
    p.data.entries.push({ id: 'monthly', kind: 'monthly', staffId: 't1', authorId: 't1', studentId: 's1', createdAt: now,
      fields: { month: '2026-12', report: 'Working well', published: '1' } })
    const scoped = scope(p.data, p.actor, student)
    const render = (node: React.ReactNode) => {
      const html = renderToStaticMarkup(React.createElement(Language.Provider, { value: lang }, node))
      assert.doesNotMatch(html, /undefined|NaN|Tajweed|Memorization|Revision|Recitation|assignment|Mushaf|tanzil.net|الحفظ|المراجعة|التجويد|التلاوة|المصحف|الواجب|الآية/i)
      return html
    }
    const coach = (route: FamilyProps['route']) => render(React.createElement(TeacherScreen, { ...p, actor: teacher, route }))
    const form = coach({ name: 'evaluate', id: 'l1', sub: 's1' })
    const detail = render(React.createElement(Study, p))
    const monthly = render(React.createElement(FamilyReports, { p: { ...p, scope: scoped, teacher: scoped.teachers[0],
      pupils: scoped.students, lessons: scoped.lessons, rows: scoped.entries, commit: async () => false } }))
    assert.match(detail, /80%/)
    assert.ok(detail.includes(report.notes))
    assert.ok(form.includes(t('نشر التعديلات', 'Publish changes')))
    for (const html of [form, detail, monthly, coach(p.route), coach({ name: 'student', id: 's1' })]) {
      for (const key of footballKeys) assert.ok(html.includes(scoreNames(t)[key]), lang + ' ' + key)
    }
    const old = render(React.createElement(Study, { ...p, route: { name: 'report', id: 'r2' } }))
    assert.ok(old.includes(t('لا توجد درجات لهذا التمرين.', 'No scores for this training session.')))
    assert.doesNotMatch(old, /95%|0 \/ 10/)
    assert.doesNotMatch(coach({ name: 'report', id: 'r2' }), /9 \/ 10/)
    assert.doesNotMatch(coach({ name: 'evaluate', id: 'l2', sub: 's1' }), /value="9"/)
    const draft = family([{ ...legacy, published: false, attendance: 'excused' }])
    const absence = render(React.createElement(TeacherScreen, { ...draft, lang, t, actor: teacher,
      route: { name: 'evaluate', id: 'l1', sub: 's1' } }))
    assert.ok(absence.includes(t('حفظ مسودة', 'Save draft')))
    assert.ok(absence.includes(t('نشر التقرير', 'Publish report')))
    assert.ok(!absence.includes(scoreNames(t).skill))
  }
})
