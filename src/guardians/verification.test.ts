import assert from 'node:assert/strict'
import { test } from 'node:test'
import React from 'react'
import { createSeed, demoActor } from '../core/seed'
import type { ScreenProps } from '../core/types'
import type { GuardianInput, GuardianRequest } from './client'
import { nextRequest, codeError } from './flow'

test('verification rejects hidden controls in student codes and explains invalid pasted digits in both languages', () => {
  for (const code of ['A\u202eB', 'A\x00B', 'A\u00a0B', 'A\u007fB', 'A\tB'])
    assert.equal(nextRequest('link', code), undefined)
  for (const valid of ['', '٠١٢', '۰۱۲-٣٤٥']) assert.equal(codeError((_, en) => en, valid), undefined)
  for (const invalid of ['--', '12a345', '1234567']) {
    assert.match(codeError((_, en) => en, invalid) ?? '', /six digits/)
    assert.match(codeError(ar => ar, invalid) ?? '', /الأرقام الستة/)
  }
})

test('guardian verification advances only from the current form with explicit confirmation', async t => {
  const { createRoot } = require('react-dom/client') as {
    createRoot: (host: unknown) => {render: (element: React.ReactNode) => void; unmount: () => void}
  }
  const restore: (() => void)[] = []
  for (const [key, value] of Object.entries({window: {HTMLIFrameElement: class {}}, IS_REACT_ACT_ENVIRONMENT: true})) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, {configurable: true, value})
    restore.push(() => { if (old) Object.defineProperty(globalThis, key, old); else Reflect.deleteProperty(globalThis, key) })
  }
  function mock(name: string, exports: unknown) {
    const id = require.resolve(name), old = require.cache[id]
    require.cache[id] = {id, filename: id, loaded: true, exports} as NodeModule
    restore.push(() => { if (old) require.cache[id] = old; else delete require.cache[id] })
  }
  type Control = {testID?: string; label?: string; disabled?: boolean; value?: string; text?: string; error?: string
    onPress?: () => void; onChangeText?: (value: string) => void}
  const controls = new Set<Control>()
  function field(props: Control) {
    React.useLayoutEffect(() => { controls.add(props); return () => { controls.delete(props) } }, [props])
    return null
  }
  const group = ({children}: React.PropsWithChildren) => children
  mock('lucide-react-native', { Mail: group, UserPlus: group })
  mock('../ui', {Button: field, Card: group, Field: field, Line: field, NoticeBox: field, Section: field,
    Stack: group, Tile: field, Txt: () => null, c: {}})
  const { GuardianSettings } = require('./index') as typeof import('./index')
  const root = createRoot({nodeType: 1, tagName: 'DIV', addEventListener() {}, ownerDocument: {nodeType: 9, addEventListener() {}}})
  t.after(async () => {
    try { await React.act(async () => root.unmount()) } finally { restore.reverse().forEach(f => f()) }
  })
  const data = createSeed(new Date('2026-12-12T08:30:00Z')), actor = demoActor('parent', data)
  const calls: GuardianInput[] = [], navigation: string[] = []
  const guardian: GuardianRequest = async input => {
    calls.push(input)
    switch (input.action) {
      case 'status': return {kind: 'status', address: 'f•••@example.test', invited: true, enabled: true}
      case 'request-link': return {kind: 'sent', purpose: 'sibling', challenge: 'link', expiresInSeconds: 12}
      case 'confirm-link': return {kind: 'linked', studentId: 's3'}
      case 'request-email': return {kind: 'sent', purpose: 'change-current', challenge: 'old', expiresInSeconds: 300}
      case 'verify-current': return {kind: 'sent', purpose: 'change-new', challenge: 'new', expiresInSeconds: 300}
      case 'confirm-email': return {kind: 'changed'}
      case 'cancel': return {kind: 'cancelled'}
    }
  }
  async function render(mode: 'email' | 'link', overrides: Partial<ScreenProps> = {}) {
    const p: ScreenProps = {
      actor, data, lang: 'en', t: (_, en) => en, route: {name: mode}, student: data.students[0], busy: false,
      demo: false, guardian, save: async () => assert.fail(), back() {}, toast() {},
      selectStudent: id => navigation.push(id), go: name => navigation.push(name), ...overrides,
    }
    await React.act(async () => root.render(React.createElement(GuardianSettings, {p, mode})))
  }
  const get = (name: string) => [...controls].find(c => c.testID === name || c.label === name)
  const type = async (name: string, value: string) => React.act(async () => get(name)!.onChangeText!(value))
  const next = async () => {
    const button = get('guardian-next')!
    assert.equal(button.disabled, false)
    await React.act(async () => button.onPress!())
  }

  await render('link', {busy: true})
  assert.equal(calls.length, 0)
  await render('link')
  await type('guardian-target', '٨١٠٢٠١')
  assert.match(get('guardian-target')!.error ?? '', /already linked/)
  assert.ok(get('guardian-next')!.disabled)
  await type('guardian-target', '810204')
  const oldSend = get('guardian-next')!.onPress!
  await type('guardian-target', '810203')
  await React.act(async () => oldSend())
  assert.deepEqual(calls.splice(0), [{action: 'status'}])
  await next()
  assert.deepEqual(calls.splice(0), [{action: 'request-link', code: '810203'}])
  await type('guardian-otp', '12345x')
  assert.ok(get('guardian-next')!.disabled)
  assert.match(get('guardian-otp')!.error ?? '', /six digits/)
  await type('guardian-otp', '٠١٢ ٣٤٥')
  assert.equal(calls.length, 0)
  // Simulate resuming after a background interval before the timer can run.
  const now = Date.now()
  const clock = t.mock.method(Date, 'now', () => now + 13_000)
  await next()
  clock.mock.restore()
  assert.equal(get('guardian-otp'), undefined)
  assert.equal(get('guardian-target')!.value, '810203')
  assert.ok([...controls].some(c => c.text?.includes('expired')))
  assert.equal(calls.length, 0)
  await next()
  await type('guardian-otp', '٠١٢-٣٤٥')
  const confirm = get('guardian-next')!.onPress!
  await React.act(async () => { confirm(); confirm() })
  assert.deepEqual(calls.splice(0), [{action: 'request-link', code: '810203'},
    {action: 'confirm-link', code: '810203', challenge: 'link', otp: '012345'}])
  assert.equal(get('guardian-otp'), undefined)
  const open = 'Continue as Selim Tarek · 810203'
  assert.equal(get(open), undefined)
  await render('link', {actor: {...actor, studentIds: [...actor.studentIds, 's3']}})
  assert.deepEqual(navigation, [])
  await React.act(async () => get(open)!.onPress!())
  assert.deepEqual(navigation, ['s3', 'today'])

  await render('email')
  await type('guardian-target', ' New@Example.Test ')
  await next()
  await type('guardian-otp', '654321')
  const verify = get('guardian-next')!.onPress!
  await next()
  assert.equal(get('guardian-otp')!.value, '')
  await React.act(async () => verify())
  assert.ok(get('guardian-next')!.disabled)
  await type('guardian-otp', '۹۸۷۶۵۴')
  assert.equal(calls.length, 3)
  await next()
  assert.deepEqual(calls, [{action: 'status'}, {action: 'request-email', email: 'new@example.test'},
    {action: 'verify-current', email: 'new@example.test', otp: '654321', challenge: 'old'},
    {action: 'confirm-email', email: 'new@example.test', otp: '987654', challenge: 'new'}])
  assert.ok(get('Sign in'))
})
