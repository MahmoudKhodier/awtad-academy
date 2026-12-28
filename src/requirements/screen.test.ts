import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import type { Actor, Entry, Lang, Mutation, Route, ScreenProps } from '../core/types'
import { emptyAcademy } from '../core/seed'
import { confirmReview, requestReview } from './model'

const teacher: Actor = { role: 'teacher', id: 't', name: 'Teacher', studentIds: [] }
const manager: Actor = { role: 'manager', id: 'm', name: 'Manager', studentIds: [] }
const data = { ...emptyAcademy(), people: [{ id: 't', role: 'teacher' as const, active: true, name: 'معلم', nameEn: 'Teacher' }] }
const availability = requestReview(manager, 'availability', 'Check weekly times')
const birth = requestReview(manager, 'birthDate', 'Check profile')
const base = { staffId: teacher.id, authorId: teacher.id, createdAt: '2020-06-10T23:45:00.000Z' }

test('bilingual gate shows saved data, recovery screens, existing messages and only the current teacher’s confirmation', t => {
  const { renderToStaticMarkup } = require('react-dom/server') as { renderToStaticMarkup(node: React.ReactNode): string }
  function substitute(name: string, exports: unknown) {
    const id = require.resolve(name), prior = require.cache[id]
    require.cache[id] = { id, filename: id, loaded: true, exports } as NodeModule
    t.after(() => { if (prior) require.cache[id] = prior; else delete require.cache[id] })
  }
  substitute('react-native', require('react-native-web'))
  substitute('lucide-react-native', new Proxy({}, { get: () => () => null }))
  const ui = require('../ui') as typeof import('../ui')
  const actions = new Map<string, () => void>()
  substitute('../ui', { ...ui, Button: (props: React.ComponentProps<typeof ui.Button>) => {
    if (!props.disabled) actions.set(props.label, props.onPress)
    return React.createElement(ui.Button, props)
  } })
  const { RequirementGate, RequirementsScreen } = require('./index') as typeof import('./index')
  const navigations: Route[] = []
  const saves: Mutation[][] = []
  function render(entries: Entry[], route: Route = { name: 'today' }, lang: Lang = 'en', actor = teacher, admin = false) {
    actions.clear()
    const p: ScreenProps = {
      actor, route, lang, data: { ...data, entries }, busy: false, demo: true, student: undefined,
      t: (ar, en) => lang === 'ar' ? ar : en, selectStudent() {}, toast() {}, back() {},
      go: (name, params) => navigations.push({ name, ...params }),
      save: async changes => { saves.push(changes); return true },
    }
    const child = admin ? React.createElement(RequirementsScreen, p) : React.createElement(RequirementGate, {
      p, refresh() {}, children: React.createElement(ui.Txt, null, 'PAGE-CONTENT'),
    })
    return renderToStaticMarkup(React.createElement(ui.Language.Provider, { value: lang }, child))
  }
  const profile: Entry = { ...base, kind: 'faculty', id: 'p', fields: { birthDate: '1992-02-29' } }
  const slot: Entry = { ...base, kind: 'slot', id: 's', fields: { active: '1', time: '14:30', day: '2', duration: '30' } }
  const ack: Entry = { ...base, id: 'notice', authorId: manager.id, kind: 'message', fields: { required: '1' } }
  const proof = confirmReview({ entries: [availability] }, teacher, availability)!
  assert.match(render([]), /PAGE-CONTENT/)
  assert.match(render([birth, ack], { name: 'messages', id: 'notice' }), /PAGE-CONTENT/)
  assert.match(render([birth], { name: 'today' }, 'en', manager), /PAGE-CONTENT/)
  for (const name of ['settings', 'faculty', 'availability'] as const) {
    const html = render([birth], { name })
    assert.match(html, /PAGE-CONTENT/)
    assert.match(html, /Back to review/)
  }
  for (const name of ['today', 'lesson', 'messages', 'attendance', 'evaluate', 'work', 'payroll', 'schedule'] as const) {
    assert.doesNotMatch(render([birth], { name }), /PAGE-CONTENT/)
  }
  assert.ok(!actions.has('Confirm my date of birth'))
  actions.get('Add date of birth')!()
  assert.deepEqual(navigations.pop(), { name: 'faculty', id: teacher.id, sub: 'profile' })
  assert.match(render([birth, profile]), /29 Feb 1992/)
  actions.get('Confirm my date of birth')!()
  assert.match(render([availability, slot]), /Tuesday · 2:30 PM · 30 min/)
  assert.ok(!actions.has('Confirm I have no openings right now'))
  actions.get('Edit or pause times')!()
  assert.deepEqual(navigations.pop(), { name: 'availability', id: teacher.id })
  assert.match(render([availability], { name: 'today' }, 'ar'), /أؤكد أنه لا توجد لدي مواعيد متاحة حاليًا/)
  actions.get('أؤكد أنه لا توجد لدي مواعيد متاحة حاليًا')!()
  assert.deepEqual(saves.map(([m]) => m.collection === 'entries' && m.record.fields.result), ['birthDate', 'none'])
  assert.match(render([availability, proof]), /PAGE-CONTENT/)
  assert.doesNotMatch(render([availability, { ...proof, staffId: 'other', authorId: 'other' }]), /PAGE-CONTENT/)
  assert.doesNotMatch(render([availability, proof], { name: 'staff' }, 'en', teacher, true), /Check weekly times/)
  const view = render([availability, proof], { name: 'staff' }, 'en', manager, true)
  assert.match(view, /Confirmed no openings/)
  assert.match(view, /Cancel requirement/)
  assert.match(render([], { name: 'staff' }, 'ar', manager, true), /معاينة الطلب/)
  assert.equal(saves.length, 2)
})
