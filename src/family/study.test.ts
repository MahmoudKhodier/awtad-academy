import assert from 'node:assert/strict'
import { test } from 'node:test'
import React from 'react'
import { getAyah, spokenWords } from '../../packages/quran'
import { applyBatch } from '../core/records'
import { createSeed, demoActor } from '../core/seed'
import type { Lang, Mutation, Route } from '../core/types'
import { studentInfo, type FamilyProps } from './model'
import { markedVerses, readingWeeks, reportMonths, reportSummary } from './studyData'

const now = new Date('2026-12-10T15:00:00Z')
function family(): FamilyProps {
  const data = createSeed(now)
  return {
    lang: 'en', t: (_, en) => en, data, actor: demoActor('parent', data), student: data.students[0],
    busy: false, demo: true, route: { name: 'plan' }, save: async () => false,
    toast() {}, back() {}, go() {}, selectStudent() {},
  }
}

test('weekly plan uses Today’s window with no lost readings or empty weeks', () => {
  const { plan } = studentInfo(family())
  const { dates, weeks, initial } = readingWeeks(plan, '2026-12-10')
  assert.deepEqual(dates, ['2026-12-08', '2026-12-15'])
  assert.equal(weeks.get(initial!)?.length, 7)
  assert.equal(weeks.get(initial!)?.filter(x => x.done).length, 2)
  assert.deepEqual([...weeks.values()].flat(), plan)
  const archived = readingWeeks(plan, '2027-01-15')
  assert.equal(archived.initial, archived.dates.at(-1))
  assert.equal(archived.weeks.get(archived.initial!)?.at(-1), plan.at(-1))
  assert.equal(readingWeeks([], '2026-12-10').initial, undefined)
})

test('month follows the lesson and the grade excludes absences but includes a true zero and late arrival', () => {
  const p = family()
  p.data.evaluations[0].createdAt = '2027-01-01T12:00:00Z'
  const months = reportMonths(studentInfo(p))
  assert.deepEqual([...months.keys()], ['2026-12', '2026-11'])
  const row = months.get('2026-12')![0]
  const zero = { ...row, memorization: 0, revision: 0, behavior: 0, tajweed: 0 }
  const absent = { ...zero, attendance: 'absent' as const }
  const excused = { ...zero, attendance: 'excused' as const }
  const late = { ...row, attendance: 'late' as const }
  assert.deepEqual(reportSummary([excused, late, zero, absent]), {
    count: 4, attended: 2, absent: 1, excused: 1, average: 47, first: 0, latest: 93,
  })
  assert.equal(reportSummary([absent, excused]).average, undefined)
  const imported={...row,schoolPercent:96.2}
  assert.equal(reportSummary([imported,row]).first,undefined)
  assert.equal(reportSummary([imported,row]).latest,undefined)
  assert.equal(reportSummary([imported,{...row,schoolPercent:91.8}]).first,91.8)
})

test('whole verses and one-based spoken words match the reader, including pauses', () => {
  const verse = getAyah(2, 255)!
  const tokens = spokenWords(verse)
  const pause = tokens.findIndex(w => w.number === undefined)
  assert.ok(pause > 0)
  const afterPause = tokens[pause + 1]
  assert.ok(afterPause.number)
  const { verses, incomplete } = markedVerses({ ...family().data.evaluations[0], marks: [
    { surah: 2, ayah: 255, status: 'mastered' },
    { surah: 2, ayah: 255, word: afterPause.number, status: 'practice' },
    { surah: 2, ayah: 255, word: 999, status: 'practice' },
  ] })
  assert.equal(verses.length, 1)
  assert.equal(verses[0].verse, verse)
  assert.equal(verses[0].marks.whole, 'mastered')
  assert.deepEqual([...verses[0].marks.words], [[afterPause.number, 'practice']])
  assert.ok(incomplete)
})

test('family routes render in both languages, guard private reports and open exact readings', async context => {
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
  for (const dep of ['react-native-svg', '../community/files', '../community/voicePlatform']) mock(dep, {})
  const ui = require('../ui') as typeof import('../ui')
  const actions = new Map<string, () => void>()
  mock('../ui', { ...ui, Button: (props: React.ComponentProps<typeof ui.Button>) => {
    if (!props.disabled && !actions.has(props.label)) actions.set(props.label, props.onPress)
    return React.createElement(ui.Button, props)
  }, Choice: (props: React.ComponentProps<typeof ui.Choice>) => {
    if (!props.disabled) actions.set(props.label, props.onPress)
    return React.createElement(ui.Choice, props)
  } })
  const { Study } = require('./Study') as typeof import('./Study')
  const p = family(), r = p.data.evaluations[0]
  const visits: Route[] = [], batches: Mutation[][] = [], messages: string[] = []
  p.go = (name, params) => visits.push({ name, ...params })
  p.toast = text => messages.push(text)
  p.data.evaluations.push({ ...r, id: 'draft', published: false, notes: 'PRIVATE' })
  p.data.progress.push({ id: 'q', studentId: 's1', type: 'quiz', label: 'Practice result', score: 0, createdAt: now.toISOString() },
    { id: 'r', studentId: 's2', type: 'read', label: 'PRIVATE', createdAt: now.toISOString() })
  const render = (route: Route, lang: Lang = 'en') => {
    actions.clear()
    const props: FamilyProps = { ...p, route, lang, t: (ar, en) => lang === 'ar' ? ar : en }
    return renderToStaticMarkup(React.createElement(ui.Language.Provider, { value: lang }, React.createElement(Study, props)))
  }
  const detail: Route = { name: 'report', id: r.id }
  for (width of [320, 390, 1366]) for (const lang of ['ar', 'en'] as const) {
    for (const route of [{ name: 'plan' }, { name: 'reports' }, detail] as Route[]) {
      const html = render(route, lang)
      assert.ok(html.includes(lang === 'ar' ? p.student.name : p.student.nameEn))
      assert.doesNotMatch(html, /NaN|undefined|PRIVATE|Invalid Date/)
      if (route.name === 'report') assert.ok(html.includes(r.notes) && html.includes('tanzil.net'))
      if (route.name === 'plan') assert.ok(html.includes('Practice result') && html.includes('مصحف المدينة المنورة'))
    }
  }
  assert.equal(visits.length, 0)
  await context.test('Back restores month, filter and week only on the original history entry for this child', () => {
    const reports: Route = { name: 'reports' }
    render(reports)
    actions.get('Older')!()
    assert.match(render(reports), /November 2026/)
    actions.get('Excused')!()
    render({ name: 'report', id: 'ev-s1-6' })
    const returned = render(reports)
    assert.match(returned, /November 2026/)
    assert.match(returned, /17 Nov 2026/)
    assert.doesNotMatch(returned, /14 Nov 2026/)
    assert.match(render({ ...reports }), /December 2026/)
    const plan: Route = { name: 'plan' }
    render(plan)
    actions.get('Next')!()
    render(plan)
    actions.get('Read Quran')!()
    assert.deepEqual(visits.pop(), { name: 'learning', id: 'plan-s1-2026-12-15' })
    p.student = p.data.students[1]
    assert.match(render(reports), /December 2026/)
    actions.get('All reports')!()
    assert.match(render(plan), /8 Dec 2026/)
    actions.get('Next')!()
    render(plan)
    actions.get('Previous')!()
    p.student = p.data.students[0]
    assert.match(render(reports), /November 2026.*17 Nov 2026/s)
    assert.doesNotMatch(render(reports), /14 Nov 2026/)
    assert.match(render(plan), /15 Dec 2026 – 21 Dec 2026/)
    assert.match(render({ name: 'plan', id: 'plan-s2-2026-12-10' }), /Reading unavailable for this student/)
    assert.ok(!actions.has('Mark done'))
  })
  await context.test('the first unpinned reading matches Today even with multiple tasks and completed work', () => {
    const original = p.data.plan
    const item = original.find(row => row.id === 'plan-s1-2026-12-10')!
    const earlier = { ...item, id: 'catch-up', date: '2026-12-09' }
    const second = { ...item, id: 'second', kind: 'listen' as const }
    p.data.plan = [earlier, { ...item, done: true }, second]
    try {
      for (const lang of ['ar', 'en'] as const) {
        const read = lang === 'ar' ? 'افتح المصحف' : 'Read Quran'
        const start = lang === 'ar' ? 'ابدأ هنا' : 'Start here'
        const html = render({ name: 'plan' }, lang)
        assert.ok(html.includes(start))
        actions.get(read)!()
        assert.deepEqual(visits.pop(), { name: 'learning', id: second.id })
        second.done = true
        render({ name: 'plan' }, lang)
        actions.get(read)!()
        assert.deepEqual(visits.pop(), { name: 'learning', id: earlier.id })
        render({ name: 'plan', id: item.id }, lang)
        actions.get(read)!()
        assert.deepEqual(visits.pop(), { name: 'learning', id: item.id })
        earlier.done = true
        const completed = render({ name: 'plan' }, lang)
        assert.ok(!completed.includes(start))
        assert.ok(completed.includes(lang === 'ar' ? 'أتممت كل أورادك' : 'You finished your plan'))
        earlier.done = second.done = false
      }
    } finally { p.data.plan = original }
  })
  await context.test('a chosen reading stays in view when the rolling dates shift at Cairo midnight', () => {
    const original = p.data.plan
    const item = original.find(row => row.id === 'plan-s1-2026-12-10')!
    const later = { ...item, id: 'later', date: '2026-12-24', done: true }
    p.data.plan = [item, later]
    const plan: Route = { name: 'plan' }
    try {
      render(plan)
      actions.get('Next')!()
      assert.match(render(plan), /22 Dec 2026 – 28 Dec 2026/)
      context.mock.timers.setTime(Date.parse('2026-12-10T22:01:00Z'))
      const returned = render(plan)
      assert.match(returned, /23 Dec 2026 – 29 Dec 2026/)
      assert.match(returned, /This week’s readings are complete/)
      actions.get('Go to next reading')!()
      render(plan)
      actions.get('Read Quran')!()
      assert.deepEqual(visits.pop(), { name: 'learning', id: item.id })
    } finally {
      context.mock.timers.setTime(now.getTime())
      p.data.plan = original
    }
  })
  await context.test('attendance review finds absences across months and opens the missed lesson', () => {
    const prior = p.data.evaluations
    p.data.evaluations = prior.map(row => row.id === 'ev-s1-0' || row.id === 'ev-s1-5'
      ? { ...row, attendance: 'absent' } : row)
    for (width of [320, 1366]) {
      const results = render({ name: 'reports', sub: 'absent' })
      assert.match(results, /8 Dec 2026.*21 Nov 2026/s)
      assert.doesNotMatch(results, /17 Nov 2026|5 Dec 2026/)
      render(detail)
      actions.get('Lesson details and requests')!()
      assert.deepEqual(visits.pop(), { name: 'lesson', id: r.lessonId })
    }
    p.data.evaluations = prior
  })
  const linked = p.actor
  p.actor = { ...linked, studentIds: ['s2'] }
  assert.match(render(detail), /Student unavailable/)
  assert.deepEqual(studentInfo(p).plan, [])
  assert.equal(actions.size, 0)
  p.actor = linked
  for (const id of ['draft', 'ev-s2-0', r.lessonId]) assert.match(render({ name: 'report', id }), /Report unavailable/)
  const missed = render({ name: 'report', id: 'ev-s1-6' })
  assert.match(missed, /No grade for this lesson/)
  assert.doesNotMatch(missed, /Memorization|0 \/ 10/)
  render(detail)
  actions.get('Open assignment')!()
  actions.get('Open review')!()
  assert.deepEqual(visits.splice(0), ['assignment', 'review'].map(sub => ({ name: 'learning', id: r.id, sub })))
  const notified = 'plan-s1-2026-12-16'
  render({ name: 'plan', id: notified })
  actions.get('Read Quran')!()
  assert.deepEqual(visits.pop(), { name: 'learning', id: notified })
  const item = p.data.plan.find(x => x.studentId === p.student.id && x.date === '2026-12-10')!
  render({ name: 'plan' })
  actions.get('Read Quran')!()
  actions.get('Play')!()
  assert.deepEqual(visits, [{ name: 'learning', id: item.id }, { name: 'learning', id: item.id, sub: 'games' }])
  await actions.get('Mark done')!()
  assert.equal(messages.length, 0)
  p.save = async changes => { batches.push(changes); p.data = applyBatch(p.data, changes); return true }
  render({ name: 'plan' })
  await Promise.all([actions.get('Mark done')!(), actions.get('Mark done')!()])
  render({ name: 'plan' })
  await actions.get('Undo')!()
  assert.deepEqual(batches, [true, false].map(done => [{ collection: 'plan', record: { ...item, done } }]))
  assert.equal(item.done, false)
  assert.equal(messages.length, 2)
  p.data = { ...p.data, plan: [{ ...item, kind: 'listen' }, { ...item, studentId: 's2', id: 'private-audio', kind: 'listen', note: 'PRIVATE' }] }
  for (const lang of ['ar', 'en'] as const) {
    const html = render({ name: 'plan', id: item.id }, lang)
    assert.ok(html.includes('listen-plan-' + item.id))
    assert.doesNotMatch(html, /PRIVATE|private-audio/)
    actions.get(lang === 'ar' ? 'استمع' : 'Listen')!()
    assert.deepEqual(visits.pop(), { name: 'learning', id: item.id, sub: 'listen' })
    actions.get(lang === 'ar' ? 'افتح المصحف' : 'Read Quran')!()
    assert.deepEqual(visits.pop(), { name: 'learning', id: item.id })
    assert.equal(batches.length, 2)
  }
  p.data = { ...p.data, plan: [], evaluations: [], progress: [] }
  assert.match(render({ name: 'plan' }), /No readings assigned yet/)
  assert.match(render({ name: 'reports' }), /No lesson reports published yet/)
  actions.get('View schedule')!()
  assert.deepEqual(visits.pop(), { name: 'schedule' })
})

test('today comes first, then unfinished earlier readings before future lessons', () => {
  const p = family()
  const yesterday = p.data.plan.find(row => row.id === 'plan-s1-2026-12-09')!
  const current = p.data.plan.find(row => row.id === 'plan-s1-2026-12-10')!
  const next = () => studentInfo(p, { date: '2026-12-10', time: '15:00' }).task
  yesterday.done = false
  assert.equal(next(), current)
  current.done = true
  assert.equal(next(), yesterday)
  yesterday.done = true
  assert.equal(next()?.id, 'plan-s1-2026-12-11')
})
