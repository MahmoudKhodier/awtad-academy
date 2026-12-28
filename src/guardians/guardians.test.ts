import assert from 'node:assert/strict'
import { join } from 'node:path'
import { test } from 'node:test'
import React from 'react'
import type { Lang, ScreenProps, Student } from '../core/types'
import { guardianFor, mailbox, verificationDigits, type GuardianRequest } from './client'
import { explanation, nextRequest, type Sent } from './flow'

test('guardian client uses one authenticated POST payload and never places verification details in a URL', async () => {
  const calls: unknown[] = []
  const api = guardianFor(async <T>(path: string, body?: unknown, token?: string): Promise<T> => {
    calls.push({path, body, token})
    return {kind: 'changed'} as T
  })
  const body = {action: 'confirm-email' as const, challenge: 'synthetic', email: 'synthetic@example.test', otp: '012345'}
  assert.deepEqual(await api('session', body), {kind: 'changed'})
  assert.deepEqual(calls, [{path: 'guardians', body, token: 'session'}])
})

test('Arabic and Persian digits stay intact, including leading zeroes, and only a plain mailbox is accepted', () => {
  assert.equal(verificationDigits('٠١۲ ٣-۴۵'), '012345')
  assert.equal(mailbox(' Example+test@MAIL.example.test '), 'example+test@mail.example.test')
  for (const invalid of ['two@@mail.test', 'a..b@example.test', 'x@domain.', 'x@example.test\r\n', 'x,y@example.test',
    'اسم@example.test', 'a@b.c#', '<x@example.test>', 'x@example.test;another@example.test', 'a'.repeat(65) + '@b.test']) {
    assert.equal(mailbox(invalid), undefined)
  }
})

test('parent flow cannot mix sibling, old and new mailbox steps or include a destination in a link request', () => {
  const sent: Sent = {kind: 'sent', purpose: 'sibling', challenge: 'first', expiresInSeconds: 300}
  assert.deepEqual(nextRequest('link', '  TEST-A  '), {action: 'request-link', code: 'TEST-A'})
  assert.equal(nextRequest('link', 'student code'), undefined)
  assert.equal(nextRequest('link', 'ABC', sent, '12345'), undefined)
  assert.equal(nextRequest('link', 'ABC', sent, '1234567'), undefined)
  assert.deepEqual(nextRequest('link', 'ABC', sent, '٠١٢-٣٤٥'),
    {action: 'confirm-link', challenge: 'first', code: 'ABC', otp: '012345'})
  const email = 'new@example.test'
  assert.equal(nextRequest('email', email, sent, '123456'), undefined)
  assert.deepEqual(nextRequest('email', email), {action: 'request-email', email})
  const old: Sent = {...sent, purpose: 'change-current'}
  assert.equal(nextRequest('link', 'ABC', old, '012345'), undefined)
  assert.deepEqual(nextRequest('email', email, old, '012345'),
    {action: 'verify-current', email, challenge: 'first', otp: '012345'})
  assert.deepEqual(nextRequest('email', email, {...old, purpose: 'change-new', challenge: 'second'}, '۹۸۷۶۵۴'),
    {action: 'confirm-email', email, challenge: 'second', otp: '987654'})
  for (const code of ['GUARDIAN_CODE','GUARDIAN_EXPIRED','GUARDIAN_OFFICE','GUARDIAN_SAME','GUARDIAN_DELIVERY',
    'RATE_LIMIT','INVALID','UNAUTHORIZED','NOT_FOUND','UNCERTAIN','NETWORK']) {
    const ar = explanation(a => a, code)
    const en = explanation((_, b) => b, code)
    assert.match(ar, /[\u0600-\u06ff]/u)
    assert.match(en, /[A-Za-z]/)
    assert.ok(!ar.includes(code) && !en.includes(code))
  }
})

test('guardian controls render in both languages with office fallback and no action in demo or another role', t => {
  const {renderToStaticMarkup} = require('react-dom/server') as {renderToStaticMarkup: (element: React.ReactNode) => string}
  function mock(name: string, exports: unknown) {
    const id = require.resolve(name)
    const old = require.cache[id]
    require.cache[id] = {id, filename: id, loaded: true, exports} as NodeModule
    t.after(() => { if (old) require.cache[id] = old; else delete require.cache[id] })
  }
  let width = 320
  mock('react-native', {...require('react-native-web'), useWindowDimensions: () => ({width, height: 690, scale: 1, fontScale: 1})})
  mock('lucide-react-native', new Proxy({}, {get: () => () => null}))
  const {Language} = require('../ui') as typeof import('../ui')
  const {GuardianSettings} = require('./index') as typeof import('./index')
  const student: Student = {id: 's1', name: 'Synthetic', nameEn: 'Synthetic', branch: 'test', teacherId: 't1',
    email: 'private-contact@example.test', code: 'TEST-A', level: '1', activity: 'online'}
  let calls = 0
  const guardian: GuardianRequest = async () => { calls++; return undefined }
  const render = (lang: Lang, mode?: 'link' | 'email', overrides: Partial<ScreenProps> = {}) => {
    const p: ScreenProps & {guardian: GuardianRequest} = {
      actor: {role: 'parent', id: 'p', name: 'Family', studentIds: ['s1']}, route: {name: mode ?? 'family'},
      data: {students: [student], people: [], lessons: [], evaluations: [], plan: [], tickets: [], registrations: [],
        notices: [], work: [], progress: [], subscriptions: [], entries: [], revision: 1},
      student, lang, t: (ar, en) => lang === 'ar' ? ar : en, demo: true, busy: false,
      go() { calls++ }, toast() {}, back() {}, selectStudent() {}, save: async () => {calls++; return false},
      ...overrides, guardian,
    }
    return renderToStaticMarkup(React.createElement(Language.Provider, {value: lang},
      React.createElement(GuardianSettings, {p, mode}, React.createElement('div', null, 'OFFICE-REQUEST'))))
  }
  for (width of [320, 768, 1280]) for (const lang of ['en','ar'] as const) {
    const primary = render(lang)
    assert.match(primary, lang === 'ar' ? /تغيير بريد الدخول/ : /Change sign-in email/)
    assert.match(primary, lang === 'ar' ? /ربط أخ أو أخت/ : /Link a sibling/)
    for (const mode of ['email', 'link'] as const) {
      const demo = render(lang, mode)
      assert.match(demo, /OFFICE-REQUEST/)
      assert.match(demo, lang === 'ar' ? /لن نرسل رموزًا/ : /demo sends no codes/)
      assert.doesNotMatch(demo, /private-contact|guardian-otp|guardian-target|guardian-next/)
      const connected = render(lang, mode, {demo: false})
      assert.match(connected, /guardian-status/)
      assert.doesNotMatch(connected, /OFFICE-REQUEST|private-contact|guardian-otp/)
      const office = render(lang, mode, {demo: false, route: {name: mode, sub: 'office'}})
      assert.match(office, /OFFICE-REQUEST/)
      assert.equal(render(lang, mode, {actor: {role: 'teacher', id: 't1', name: 'Teacher', studentIds: ['s1']}}), '')
      assert.equal(render(lang, mode, {actor: {role: 'parent', id: 'p2', name: 'Other', studentIds: ['s2']}}), '')
    }
  }
  assert.equal(calls, 0)
})

test('guardian client files transform for native and web without bundling server code', () => {
  const babel = require('@babel/core') as {transformFileSync: (file: string, options: object) => {code?: string}}
  for (const platform of ['android', 'ios', 'web']) for (const file of ['client.ts', 'flow.ts', 'index.tsx']) {
    const {code} = babel.transformFileSync(join(__dirname, file), {
      configFile: false, babelrc: false, presets: ['babel-preset-expo'],
      caller: {name: 'metro', platform, ...(platform === 'web' ? {} : {engine: 'hermes'})},
    })
    assert.ok(code)
    assert.doesNotMatch(code, /node:crypto|node:sqlite|guardian_proofs|server\/guardians/)
  }
})
