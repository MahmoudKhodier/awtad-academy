import assert from 'node:assert/strict'
import { test } from 'node:test'
import React from 'react'
import { createSeed, demoActor } from '../core/seed'
import type { Entry, ScreenProps } from '../core/types'
import type { MediaDraft } from './model'

test('a family reviews the chosen child separately from the account and sends to that child’s teacher', async context => {
  // Keep Compose, Review and the real message batch mounted. Only the native controls are simulated.
  const { createRoot } = require('react-dom/client') as {
    createRoot: (host: unknown) => { render: (element: React.ReactNode) => void; unmount: () => void }
  }
  const restore: (() => void)[] = []
  for (const [name, value] of Object.entries({ window: { HTMLIFrameElement: class {} }, IS_REACT_ACT_ENVIRONMENT: true })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { configurable: true, value })
    restore.push(() => { if (old) Object.defineProperty(globalThis, name, old); else Reflect.deleteProperty(globalThis, name) })
  }
  function mock(name: string, exports: unknown) {
    const id = require.resolve(name), old = require.cache[id]
    require.cache[id] = { id, filename: id, loaded: true, exports } as NodeModule
    restore.push(() => { if (old) require.cache[id] = old; else delete require.cache[id] })
  }
  type Props = { text?: string; label?: string; accessibilityLabel?: string; disabled?: boolean; value?: string; error?: string
    onPress?: () => unknown; onChangeText?: (value: string) => void }
  const controls = new Set<Props>()
  function Control(p: Props) {
    React.useLayoutEffect(() => { controls.add(p); return () => { controls.delete(p) } }, [p])
    return null
  }
  const group = ({ children }: React.PropsWithChildren) => children
  const txt = ({ children }: React.PropsWithChildren) => React.createElement(Control, { text: React.Children.toArray(children).join('') })
  mock('react-native', { View: group, ScrollView: group, Modal: group, Image: Control, Platform: { OS: 'web' } })
  mock('lucide-react-native', new Proxy({}, { get: () => () => null }))
  mock('../ui', { Button: Control, Choice: Control, Touch: Control, Field: Control, NoticeBox: Control,
    Stack: group, Row: group, Card: group, Txt: txt, Section: Control, Tag: Control, Empty: Control, c: {}, useLayout: () => ({wide: false}) })
  mock('./files', {})
  mock('./voicePlatform', {})
  const media = require('./Media') as typeof import('./Media')
  const image = { attachment: 'data:image/png;base64,iVBORw0KGgo=', fileName: 'sample.png' }
  mock('./Media', { ...media, MediaEditor: (p: {media: MediaDraft; change: (value: MediaDraft) => void}) =>
    React.createElement(Control, {label: p.media.image ? 'Remove image' : 'Attach image',
      onPress: () => p.change(p.media.image ? {} : {image})}) })
  const root = createRoot({ nodeType: 1, tagName: 'DIV', addEventListener() {}, ownerDocument: { nodeType: 9, addEventListener() {} } })
  context.after(async () => { try { await React.act(async () => root.unmount()) } finally { restore.reverse().forEach(f => f()) } })
  const { CommunityScreen } = require('./index') as typeof import('./index')
  const data = createSeed(new Date('2026-12-12T08:30:00Z'))
  const actor = demoActor('parent', data)
  const saved: Entry[] = []
  const control = (label: string) => [...controls].find(c => !c.disabled && (c.accessibilityLabel || c.label) === label)
  const count = (text: string) => [...controls].filter(c => c.text === text).length
  async function press(label: string) {
    const click = control(label)?.onPress
    assert.ok(click, label)
    await React.act(async () => { await click() })
  }
  for (const lang of ['ar', 'en'] as const) {
    const t = (ar: string, en: string) => lang === 'ar' ? ar : en
    const family = t('من حساب الأسرة', 'From family account') + ' · ' + actor.name
    const aboutLeila = t('بخصوص ليلى طارق', 'About Leila Tarek')
    const aboutYounes = t('بخصوص يونس طارق', 'About Younes Tarek')
    const leila = t('مريم حمدي · معلم ليلى طارق · 810202', 'Mariam Hamdi · Teacher of Leila Tarek · 810202')
    const younes = t('أحمد الخطيب · معلم يونس طارق · 810201', 'Ahmed El Khatib · Teacher of Younes Tarek · 810201')
    for (const reply of [false, true]) {
      const props: ScreenProps = {
        data, actor, lang, t, student: data.students[1], demo: true, busy: false,
        route: reply ? { name: 'messages', sub: 'reply', id: 'msg1' } : { name: 'messages', sub: 'compose' },
        back() {}, toast() {}, go: () => assert.fail(), selectStudent: () => assert.fail(),
        async save(rows) { assert.equal(rows.length, 1); saved.push(rows[0].record as Entry); return true },
      }
      await React.act(async () => root.render(React.createElement(CommunityScreen, props)))
      assert.equal(count(family), 1)
      if (!reply) {
        assert.equal(count(aboutLeila), 1)
        await press(younes)
        assert.equal(count(aboutLeila), 0)
        assert.equal(count(aboutYounes), 1)
        await press(leila)
      }
      const edit = control(t('تعليقك أو سؤالك للمعلم', 'Your question or comment'))?.onChangeText
      assert.ok(edit)
      await React.act(async () => edit('Question'))
      await press(t('٣. مراجعة الرسالة', '3. Review message'))
      assert.equal(saved.length, 0)
      // Both the draft and the modal must name the same child, even when replying from the sibling’s home.
      assert.equal(count(family), 2)
      assert.equal(count(reply ? aboutYounes : aboutLeila), 2)
      assert.equal(count(reply ? aboutLeila : aboutYounes), 0)
      assert.equal(count(reply ? younes : leila), reply ? 2 : 1)
      await press(t('حفظ في التجربة', 'Save in demo'))
      const sent = saved.pop()!
      assert.deepEqual([sent.authorId, sent.fields.senderName, sent.studentId, sent.staffId, sent.fields.body],
        [actor.id, actor.name, reply ? 's1' : 's2', reply ? 't1' : 't2', 'Question'])
    }
  }

  const events: string[] = []
  const base: ScreenProps = {
    actor, data, lang: 'en', t: (_, en) => en, student: data.students[0], demo: true, busy: false,
    route: { name: 'messages', sub: 'compose' },
    go: name => events.push(name), selectStudent: id => events.push(id),
    back: () => events.push('back'), toast: () => events.push('toast'),
    async save(rows) { saved.push(rows[0].record as Entry); return true },
  }
  const render = async (props: Partial<ScreenProps> = {}) => {
    await React.act(async () => root.render(React.createElement(CommunityScreen, { ...base, ...props })))
  }
  async function type(label: string, text: string) {
    const change = control(label)?.onChangeText
    assert.ok(change, label)
    await React.act(async () => change(text))
  }
  const question = 'Your question or comment', subject = 'Subject (optional)'
  const leila = 'Mariam Hamdi · Teacher of Leila Tarek · 810202'
  const younes = 'Ahmed El Khatib · Teacher of Younes Tarek · 810201'
  await context.test('draft text and attachments follow their own teacher and child, including after switching and returning', async () => {
    await render()
    await type(subject, '<b>Invalid</b>')
    assert.match(control(subject)?.error ?? '', /160/)
    assert.equal(control(question)?.error, undefined)
    await type(subject, 'For Younes')
    await type(question, 'First child')
    await press('Attach image')
    await press(leila)
    assert.equal(control(subject)?.value, '')
    assert.equal(control(question)?.value, '')
    assert.ok(control('Attach image'))
    await type(question, 'Second child')
    await press(younes + ' · Unsent draft')
    assert.equal(control(subject)?.value, 'For Younes')
    assert.equal(control('Image caption (optional)')?.value, 'First child')
    await render({ student: data.students[1] })
    assert.equal(control(question)?.value, 'Second child')
    await render({ route: { name: 'messages', sub: 'reply', id: 'msg1' } })
    assert.equal(control(question)?.value, '')
    await render({ actor: { ...actor, id: 'other-account' } })
    assert.equal(control(question)?.value, '')
    await render({ actor: { ...actor } }) // A new login with the same ID.
    assert.equal(control(question)?.value, '')
    await render({ student: data.students[1] })
    assert.equal(control(question)?.value, 'Second child')
    await render()
    assert.ok(control('Remove image'))
    await press('3. Review message')
    await press('Save in demo')
    const result = saved.pop()!
    assert.deepEqual([result.studentId, result.staffId, result.fields.body, result.fields.attachment],
      ['s1', 't1', 'First child', image.attachment])
    assert.deepEqual(events.splice(0), ['toast', 'back'])
    await render({ student: data.students[1] })
    await render()
    assert.equal(control(question)?.value, '')
    assert.ok(control('Attach image'))
  })
  await context.test('a changed or dismissed review cannot send and a rejected save leaves the editable draft in place', async () => {
    await type(question, 'Initial')
    await press('3. Review message')
    const oldSend = control('Save in demo')!.onPress!
    await type(question, 'Edited while open')
    assert.equal(control('Save in demo'), undefined)
    await React.act(async () => { await oldSend() })
    assert.equal(saved.length, 0)
    await press('Edit')
    await press('3. Review message')
    const dismissed = control('Save in demo')!.onPress!
    await press('Edit')
    await React.act(async () => { await dismissed() })
    assert.equal(saved.length, 0)
    await render({ save: async () => { throw new Error('offline') } })
    await press('3. Review message')
    await press('Save in demo')
    assert.equal(count('Could not save. Check the details and try again.'), 1)
    await press('Edit')
    assert.equal(control(question)?.value, 'Edited while open')
    await press('3. Review message')
    await render({ data: { ...data, revision: data.revision + 1 } })
    assert.equal(control('Save in demo'), undefined)
    assert.deepEqual(events, [])
  })
  await context.test('switching screens during a save cannot navigate back or send twice', async () => {
    let resolve!: (ok: boolean) => void
    const pending = new Promise<boolean>(finish => { resolve = finish })
    await press('Edit')
    await render({ save: rows => { saved.push(rows[0].record as Entry); return pending } })
    await press('3. Review message')
    const send = control('Save in demo')!.onPress!
    let late: unknown
    await React.act(async () => { late = send(); void send() })
    assert.equal(saved.splice(0).length, 1)
    await render({ student: data.students[1] })
    await React.act(async () => { resolve(true); await late; await send() })
    assert.equal(control(question)?.value, 'Second child')
    assert.deepEqual(events, [])
    assert.deepEqual(saved, [])
    await render()
    assert.equal(control(question)?.value, '')
    await render({ student: data.students[1] })
  })
  await context.test('the library and reschedule actions open the selected child', async () => {
    await press('Request a new time')
    assert.deepEqual(events.splice(0), ['change'])
    await render({ route: { name: 'library' } })
    await press('Leila Tarek')
    await press('Student Quran')
    assert.deepEqual(events.splice(0), ['s2', 'learning'])
    await press('Messages')
    assert.deepEqual(events.splice(0), ['s2', 'messages'])
    await render({ route: { name: 'messages', sub: 'compose' } })
    await press(leila + ' · Unsent draft')
    await press('Request a new time')
    assert.deepEqual(events.splice(0), ['s2', 'change'])
  })
  await context.test('a teacher can move between students without sending another family’s note', async () => {
    const teacher = demoActor('teacher', data)
    const props = { actor: teacher, student: undefined, route: { name: 'library' as const, sub: 'assignStudent', id: 's1' } }
    await render(props)
    const note = 'Note for the family (optional)'
    const choose = (prefix: string) => [...controls].find(c => c.accessibilityLabel?.startsWith(prefix))!.accessibilityLabel!
    await type(note, 'Private note for Younes')
    await press(choose('Selim Tarek ·'))
    assert.equal(control(note)?.value, '')
    await type(note, 'Private note for Selim')
    await press(choose('Younes Tarek ·'))
    assert.equal(control(note)?.value, 'Private note for Younes')
    const resource = data.entries.find(e => e.kind === 'resource' && e.fields.approved === '1' && !e.staffId)!
    await press(choose(resource.fields.title))
    await press('3. Review assignment')
    const send = control('Save in demo')!.onPress!
    await press(choose('Selim Tarek ·'))
    assert.equal(control('Save in demo'), undefined)
    await React.act(async () => { await send() })
    assert.equal(saved.length, 0)
    await press('Edit')
    await press('3. Review assignment')
    await press('Save in demo')
    const row = saved.pop()!
    assert.deepEqual([row.studentId, row.staffId, row.fields.note], ['s3', teacher.id, 'Private note for Selim'])
  })
})
