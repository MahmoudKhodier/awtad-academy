import assert from 'node:assert/strict'
import { test } from 'node:test'
import React from 'react'
import { lessonReport } from '../core/assessment'
import { emptyAcademy } from '../core/seed'
import type { Evaluation, Lang, Lesson, PlanItem, Route, Student } from '../core/types'
import { studentInfo, type FamilyProps } from './model'
import { reportGroups, reportSummary } from './studyData'

const now = new Date('2026-12-10T09:00:00Z')
const student: Student = { id: 'child', name: 'نور', nameEn: 'Nour', activity: 'football', teacherId: 'staff',
  level: '', branch: '', code: 'A', email: '' }
const training: Lesson = { id: 'training', activity: 'football', studentIds: [student.id], teacherId: 'staff',
  title: 'تمرير الكرة', titleEn: 'Passing', location: 'Pitch 2', date: '2026-12-11', time: '17:00',
  duration: 60, status: 'scheduled' }
const task: PlanItem = { id: 'reading', studentId: student.id, date: '2026-12-10', kind: 'memorize',
  passage: { surah: 1, from: 1, to: 3 }, done: false }
const legacy: Evaluation = { id: 'old', studentId: student.id, teacherId: 'staff', lessonId: 'old-training',
  attendance: 'present', published: true, notes: 'A useful tip', createdAt: now.toISOString(),
  memorization: 10, revision: 10, tajweed: 10, behavior: 10, assignment: task.passage, review: task.passage,
  marks: [{ surah: 1, ayah: 1, status: 'practice' }, { surah: 1, ayah: 2, word: 2, status: 'mastered' }] }
const zero: Evaluation = { ...legacy, id: 'zero', lessonId: 'zero-training', attendance: 'late',
  football: { skill: 0, fitness: 0, teamwork: 0, conduct: 0 } }
const lesson: Lesson = { ...training, id: 'reading-lesson', activity: 'online', title: 'حلقة', titleEn: 'Reading',
  date: '2026-12-09', status: 'complete' }
const reading: Evaluation = { ...legacy, id: 'reading-report', lessonId: lesson.id, notes: 'Read slowly.' }

function family(): FamilyProps {
  const data = { ...emptyAcademy(), students: [student],
    people: [{ id: 'staff', role: 'teacher' as const, name: 'آدم', nameEn: 'Adam', active: true }],
    lessons: [training, { ...training, id: legacy.lessonId, date: '2026-12-07', status: 'complete' as const },
      { ...training, id: zero.lessonId, date: '2026-12-08', status: 'complete' as const }],
    evaluations: [legacy, zero], plan: [{ ...task, studentId: 'sibling' }] }
  return { data, student, actor: { role: 'parent', id: 'family', name: 'Family', studentIds: [student.id, 'sibling'] },
    route: { name: 'today' }, lang: 'en', t: (_, en) => en, busy: false, demo: true,
    toast() {}, back() {}, go() {}, selectStudent() {}, save: async () => false }
}

test('a training comparison requires two published grades in the same rubric, including zero', () => {
  const rows = studentInfo(family()).reports
  const [graded, old] = rows
  const missing = { ...graded, football: { skill: 9 } }
  const hidden = { ...graded, published: false }
  const absent = { ...graded, attendance: 'absent' as const }
  assert.deepEqual(reportSummary([missing, old, hidden, absent]), {
    count: 3, attended: 2, absent: 1, excused: 0, average: undefined, first: undefined, latest: undefined,
  })
  assert.deepEqual(reportSummary(rows), {
    count: 2, attended: 2, absent: 0, excused: 0, average: 0, first: undefined, latest: undefined,
  })
  const high = { ...graded, football: { skill: 10, fitness: 10, teamwork: 4, conduct: 8 } }
  const mixed = [old, high, lessonReport(reading, lesson), graded, missing]
  const groups = reportGroups(mixed)
  assert.equal(reportSummary(mixed).average, undefined)
  assert.equal(reportSummary(mixed).first, undefined)
  assert.deepEqual(reportSummary(groups.get('football')!), {
    count: 4, attended: 4, absent: 0, excused: 0, average: 40, first: 0, latest: 80,
  })
  assert.equal(reportSummary(groups.get('lessons')!).average, 100)
  assert.equal(reportSummary([graded, high]).latest, 0)
})

test('family training and reading screens', async context => {
  context.mock.timers.enable({ apis: ['Date'], now })
  const { renderToStaticMarkup } = require('react-dom/server') as { renderToStaticMarkup(node: React.ReactNode): string }
  function mock(name: string, exports: unknown) {
    const id = require.resolve(name), previous = require.cache[id]
    require.cache[id] = { id, filename: id, loaded: true, exports } as NodeModule
    context.after(() => { if (previous) require.cache[id] = previous; else delete require.cache[id] })
  }
  let width = 320
  mock('react-native', { ...require('react-native-web'), useWindowDimensions: () => ({ width, height: 700, scale: 1, fontScale: 1 }) })
  mock('lucide-react-native', new Proxy({}, { get: () => () => null }))
  for (const dep of ['react-native-svg', 'expo-clipboard', '../community/files', '../community/voicePlatform']) mock(dep, {})
  mock('../reminders', { LessonCalendar: () => null })
  mock('../catalog/Illustration', { Illustration: ({ activity }: { activity: string }) => activity + '-art' })
  mock('../ui/Art', { LessonArt: () => 'normal-art', Lantern: () => null })
  const ui = require('../ui') as typeof import('../ui')
  const actions = new Map<string, () => void>()
  mock('../ui', { ...ui, Button: (props: React.ComponentProps<typeof ui.Button>) => {
    if (!props.disabled) actions.set(props.label, props.onPress)
    return React.createElement(ui.Button, props)
  } })
  const { Today } = require('./Today') as typeof import('./Today')
  const { Schedule, LessonDetail } = require('./Schedule') as typeof import('./Schedule')
  const { Study } = require('./Study') as typeof import('./Study')
  const visits: Route[] = []
  function render(p: FamilyProps, route: Route, lang: Lang = 'en') {
    actions.clear()
    const props: FamilyProps = { ...p, lang, t: (ar, en) => lang === 'ar' ? ar : en,
      route, go: (name, params) => visits.push({ name, ...params }) }
    const Screen = route.name === 'today' ? Today : route.name === 'schedule' ? Schedule :
      route.name === 'lesson' ? LessonDetail : Study
    const html = renderToStaticMarkup(React.createElement(ui.Language.Provider, { value: lang }, React.createElement(Screen, props)))
    assert.doesNotMatch(html, /undefined|NaN/)
    return html
  }

  await context.test('football uses the pitch, coach and reports without borrowed tasks or legacy marks', () => {
    const p = family()
    for (width of [320, 1366]) for (const lang of ['ar', 'en'] as const) {
      const home = render(p, { name: 'today' }, lang)
      assert.match(home, /football-art/)
      assert.match(home, /Pitch 2/)
      actions.get(lang === 'ar' ? 'اسأل المدرب' : 'Ask coach')!()
      assert.deepEqual(visits.pop(), { name: 'messages', sub: 'compose', id: student.id })
      actions.get(lang === 'ar' ? 'عرض التقارير' : 'View reports')!()
      assert.deepEqual(visits.pop(), { name: 'reports' })
      const reports = render(p, { name: 'reports' }, lang)
      assert.match(reports, />0%</)
      assert.doesNotMatch(reports, /First score|Latest score|أول تقييم|آخر تقييم/)
      const old = render(p, { name: 'report', id: legacy.id }, lang)
      assert.ok(old.includes(legacy.notes))
      assert.doesNotMatch(old, />100%<|0 \/ 10/)
      for (const html of [home, old, reports, render(p, { name: 'schedule' }, lang), render(p, { name: 'plan' }, lang),
        render(p, { name: 'lesson', id: training.id }, lang), render(p, { name: 'lesson', id: legacy.lessonId }, lang)]) {
        assert.match(html, /coach|المدرب/i)
        assert.doesNotMatch(html, /normal-art|daily-reading|Quran|reading|teacher|Practise|tanzil.net|المصحف|المعلّم|الحفظ|الحلقة|التلاوة|ورد اليوم/i)
      }
    }
    const noNext = { ...p, data: { ...p.data, lessons: [] } }
    assert.match(render(noNext, { name: 'today' }), /No upcoming training/)
    assert.match(render(noNext, { name: 'reports' }), /No training reports published yet/)
  })

  await context.test('ungraded attendance stays visible and another coach never opens the wrong conversation', () => {
    const p = family()
    p.data.evaluations = [legacy, { ...zero, football: undefined }]
    p.data.lessons = p.data.lessons.map(l => ({ ...l, teacherId: 'other' }))
    p.data.people.push({ id: 'other', name: 'طارق', nameEn: 'Tarek', role: 'teacher', active: true })
    const reports = render(p, { name: 'reports' })
    assert.match(reports, /No training scores for this period/)
    assert.match(reports, /Ask the office/)
    assert.match(reports, />2<.*>Attended</)
    assert.doesNotMatch(reports, /First score|Latest score|>\d+%</)
    const home = render(p, { name: 'today' })
    assert.match(home, /Coach Tarek/)
    assert.ok(!actions.has('Ask coach'))
    actions.get('Ask the office')!()
    assert.deepEqual(visits.pop(), { name: 'request', sub: 'support', id: training.id })
    assert.doesNotMatch(render(p, { name: 'lesson', id: training.id }), /Ask coach/)
    assert.doesNotMatch(render(p, { name: 'report', id: legacy.id }), /Ask coach/)
    assert.match(render(p, { name: 'report', id: legacy.id }), /Ask the office/)
  })

  await context.test('mixed history keeps each report, upcoming session and real plan with its own activity', () => {
    width = 390
    const p = family()
    p.data.plan.push(task)
    p.data.lessons.push(lesson)
    p.data.evaluations.push(reading)
    const home = render(p, { name: 'today' })
    assert.match(home, /football-art/)
    assert.match(home, /daily-reading/)
    actions.get('Read Quran')!()
    assert.deepEqual(visits.pop(), { name: 'learning', id: task.id })
    assert.match(render(p, { name: 'plan' }), /weekly-plan/)
    const mixed = render(p, { name: 'reports' })
    assert.match(mixed, /Average grade for lessons attended/)
    assert.match(mixed, /Average score for training sessions attended/)
    assert.doesNotMatch(mixed, />50%<|Latest grade|Latest score|First grade|First score/)
    assert.match(render(p, { name: 'reports' }, 'ar'), /متوسط تقييم الحلقات التي حضرتها/)
    assert.match(render(p, { name: 'lesson', id: lesson.id }), /View lesson report/)
    const next = { ...lesson, date: '2026-12-10', id: 'next-reading', status: 'scheduled' as const }
    p.data.lessons.push(next)
    assert.match(render(p, { name: 'today' }), /normal-art/)
    assert.match(render(p, { name: 'lesson', id: next.id }), /Open reading/)
    p.student = { ...student, activity: 'online' }
    assert.match(render(p, { name: 'report', id: zero.id }), /Training score/)
    assert.doesNotMatch(render(p, { name: 'lesson', id: training.id }), /Open reading/)
  })

  await context.test('normal family journeys retain exact lesson, report and comparison labels', () => {
    const p = family()
    p.student = { ...student, activity: 'online' }
    p.data.lessons = [lesson, { ...lesson, id: 'earlier', date: '2026-12-07' },
      { ...lesson, id: 'next', status: 'scheduled', date: '2026-12-11' }]
    p.data.evaluations = [reading, { ...reading, id: 'earlier-report', lessonId: 'earlier', behavior: 4 }]
    assert.match(render(p, { name: 'today' }), /Open lesson details/)
    assert.match(render(p, { name: 'schedule' }), /Friday 11 December · 5:00 PM · Scheduled/)
    const html = render(p, { name: 'reports' })
    assert.match(html, />100%<.*>Latest grade</)
    assert.match(html, /View report · 9 Dec 2026 · 5:00 PM · Present · 100%/)
    assert.match(render(p, { name: 'lesson', id: lesson.id }, 'ar'), /عرض تقرير الحلقة/)
  })

  await context.test('on phones teacher-marked words follow notes and precede both exact assignment actions', () => {
    const p = family()
    p.data.lessons.push(lesson)
    p.data.evaluations.push(reading)
    for (width of [320, 390]) for (const lang of ['ar', 'en'] as const) {
      const html = render(p, { name: 'report', id: reading.id }, lang)
      const assign = lang === 'ar' ? 'افتح آيات الحفظ' : 'Open assignment'
      const review = lang === 'ar' ? 'افتح آيات المراجعة' : 'Open review'
      const highlight = html.search(/background-color:rgba?\(223,243,232[,)]/)
      assert.ok(html.includes(reading.notes) && highlight > html.indexOf(reading.notes))
      assert.ok(html.indexOf(assign) > highlight && html.indexOf(review) > highlight)
      assert.ok(actions.has(lang === 'ar' ? 'عرض المزيد من الآيات' : 'Show more verses'))
      assert.ok(html.includes(lang === 'ar' ? 'السلوك' : 'Behaviour'))
      actions.get(assign)!()
      actions.get(review)!()
      assert.deepEqual(visits.splice(0), ['assignment', 'review'].map(sub => ({ name: 'learning', id: reading.id, sub })))
    }
  })
})
