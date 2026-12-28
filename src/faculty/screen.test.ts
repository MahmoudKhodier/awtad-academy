import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import type { Entry, Lang, Mutation, Role, Route, ScreenProps } from '../core/types'
import { createSeed, demoActor } from '../core/seed'
import { today } from '../core/time'
import { cairoInstant } from '../reminders/model'
import type { P } from './shared'
import { scope } from './model'

// Exercise the real shared UI and the React Native Web renderer without a browser or device services.
test('Arabic and English routes enforce role visibility, save weekly slots and hand requests to the shell', async t => {
  const { renderToStaticMarkup } = require('react-dom/server') as { renderToStaticMarkup: (node: React.ReactNode) => string }
  const actions = new Map<string, () => void>()
  const substitute = (name: string, exports: unknown) => {
    const id = require.resolve(name)
    const previous = require.cache[id]
    require.cache[id] = { id, filename: id, loaded: true, exports } as NodeModule
    t.after(() => { if (previous) require.cache[id] = previous; else delete require.cache[id] })
  }
  substitute('react-native', require('react-native-web'))
  substitute('../reminders/device', require('../reminders/device.web'))
  for (const lib of ['expo-clipboard', 'expo-image-manipulator', 'expo-image-picker']) substitute(lib, {})
  substitute('lucide-react-native', new Proxy({}, { get: () => () => null }))
  const ui = require('../ui') as typeof import('../ui')
  substitute('../ui', { ...ui, Button: (props: React.ComponentProps<typeof ui.Button>) => {
    if (!props.disabled) actions.set(props.label, props.onPress)
    return React.createElement(ui.Button, props)
  } })
  const { FacultyScreen } = require('./index') as typeof import('./index')
  const data = createSeed()
  const student = data.students[0]
  const teacher = demoActor('teacher', data)
  const staffId = teacher.id
  const date = today()
  const month = date.slice(0, 7)
  const base = { staffId, authorId: staffId, createdAt: new Date().toISOString() }
  const extra: Entry[] = [
    { ...base, id: 'profile', kind: 'faculty', fields: { name: 'PRIVATE-PROFILE' } },
    { ...base, id: 'nom', kind: 'nomination', studentId: student.id, fields: { month, active: '1', message: 'PRIVATE-NOM' } },
    { ...base, id: 'q', kind: 'quality', fields: { date, positive: 'PRIVATE-QUALITY', level: 'good' } },
    { ...base, id: 'pt', kind: 'points', fields: { date, points: '3', reason: 'PRIVATE-POINTS' } },
    { ...base, id: 'report', kind: 'monthly', studentId: student.id, fields: { month, report: 'PUBLISHED', published: '1' } },
    { ...base, id: 'draft', kind: 'monthly', studentId: student.id, fields: { month: '2022-06', report: 'PRIVATE-DRAFT', published: '0' } },
  ]
  data.entries.push(...extra)
  const routes: Route[] = [
    ...['profile', 'reminders', 'nomination', 'monthly'].map(sub => ({ name: 'faculty' as const, sub })),
    ...['quality', 'points', 'rating', 'monthly'].map(sub => ({ name: 'quality' as const, sub })),
    { name: 'availability' },
  ]
  const changes: Mutation[][] = []
  const navigations: Route[] = []
  function render(lang: Lang, role: Role, route: Route) {
    actions.clear()
    const props: ScreenProps = {
      route, actor: demoActor(role, data), data, student, lang, busy: false, demo: true,
      t: (ar, en) => lang === 'ar' ? ar : en, toast() {}, back() {}, selectStudent() {},
      save: async batch => { changes.push(batch); return true },
      go: (name, params) => navigations.push({ name, ...params }),
    }
    return renderToStaticMarkup(React.createElement(ui.Language.Provider, { value: lang }, React.createElement(FacultyScreen, props)))
  }
  for (const lang of ['ar', 'en'] as const) {
    for (const role of ['teacher', 'coordinator', 'manager', 'parent', 'visitor'] as const) {
      for (const route of routes) {
        const html = render(lang, role, route)
        if (role === 'parent' || role === 'visitor') assert.doesNotMatch(html, /PRIVATE-/)
        if (role === 'parent' && route.name === 'quality' && route.sub === 'monthly') assert.match(html, /PUBLISHED/)
        if (role === 'teacher' && route.sub === 'points') assert.match(html, /PRIVATE-POINTS/)
        if (role === 'teacher' && route.sub === 'quality') assert.match(html, /PRIVATE-QUALITY/)
        if (role === 'manager' && route.sub === 'profile') assert.match(html, /PRIVATE-PROFILE/)
      }
    }
  }
  assert.equal(changes.length, 0)
  assert.equal(navigations.length, 0)
  await t.test('web highlights only the signed-in teacher’s unfinished work at Cairo 23:45 and opens the lesson', child => {
    const route: Route = { name: 'faculty', sub: 'reminders' }
    const at = cairoInstant(date, '23:45')!
    const time = child.mock.method(Date, 'now', () => at - 1)
    assert.doesNotMatch(render('en', 'teacher', route), /Time to review/)
    time.mock.mockImplementation(() => at)
    const html = render('en', 'teacher', route)
    assert.match(html, /Time to review today/)
    assert.match(html, /This site does not send notifications/)
    assert.match(html, /No email is sent/)
    assert.doesNotMatch(html, /Turn on reminders|Open settings/)
    actions.get('Open lesson')!()
    const detail = navigations.at(-1)!
    assert.equal(detail.name, 'lesson')
    assert.ok(data.lessons.some(l => l.id === detail.id && l.date === date && l.teacherId === teacher.id))
    actions.get('View today’s work and overdue lessons')!()
    assert.equal(navigations.at(-1)?.name, 'today')
    assert.match(render('ar', 'teacher', route), /حان وقت مراجعة تقارير اليوم/)
    assert.doesNotMatch(render('en', 'manager', route), /Time to review|Lesson report reminder|Open lesson/)
    time.mock.mockImplementation(() => at + 2 * 3600_000)
    assert.doesNotMatch(render('en', 'teacher', route), /Time to review/)
    assert.equal(changes.length, 0)
  })
  for (const role of ['parent', 'coordinator'] as const) {
    render('en', role, { name: 'availability' })
    assert.ok(actions.has('Request temporary change'))
    actions.get('Request temporary change')!()
    const next = navigations.at(-1)
    assert.equal(next?.name, 'change')
    const slot = data.entries.find(e => e.kind === 'slot' && e.id === next?.sub)
    assert.ok(slot)
    if (role === 'parent') assert.equal(slot.staffId, student.teacherId)
  }
  render('en', 'teacher', { name: 'availability' })
  assert.ok(actions.has('Save weekly times'))
  await actions.get('Save weekly times')!()
  assert.equal(changes.length, 1)
  const change = changes[0][0]
  assert.equal(change.collection, 'entries')
  assert.equal(change.record.kind, 'slot')
  assert.equal(change.record.staffId, teacher.id)
  assert.equal(change.record.authorId, teacher.id)
  assert.equal(change.record.fields.active, '1')

  await t.test('saving failures preserve a draft, and concurrent edits require explicit review', async () => {
    const { Drafts, useEditor } = require('./shared') as typeof import('./shared')
    const cache = new Map()
    const scoped = scope(data, teacher)
    let saved = false
    let attempts = 0
    const p: P = {
      actor: teacher, data, teacher: scoped.teachers[0], scope: scoped, pupils: scoped.students, rows: scoped.entries,
      lessons: scoped.lessons, route: { name: 'faculty' }, lang: 'en', student: undefined, demo: true, busy: false,
      t: (_, en) => en, toast() {}, back() {}, selectStudent() {}, go() {}, save: async () => false,
      commit: async () => { attempts++; return saved },
    }
    const initial = extra[0]
    function form(previous: Entry) {
      let editor!: ReturnType<typeof useEditor>
      function Probe() {
        editor = useEditor(p, 'profile', {}, previous)
        return null
      }
      renderToStaticMarkup(React.createElement(Drafts.Provider, { value: cache }, React.createElement(Probe)))
      return editor
    }
    form(initial).set({ name: 'Draft name' })
    let editor = form(initial)
    assert.equal(await editor.save([initial], 'ok'), false)
    assert.equal(form(initial).values.name, 'Draft name')
    const latest = { ...initial, fields: { name: 'New staff edit', languages: 'English' } }
    editor = form(latest)
    assert.equal(editor.stale, true)
    assert.equal(editor.values.name, 'Draft name')
    assert.equal(editor.values.languages, 'English')
    assert.equal(await editor.save([latest], 'ok'), false)
    assert.equal(attempts, 1)
    editor.reset()
    assert.equal(form(latest).values.name, 'New staff edit')
    form(latest).set({ name: 'Reviewed' })
    saved = true
    assert.equal(await form(latest).save([latest], 'ok'), true)
    assert.equal(form(latest).dirty, false)
  })
})
