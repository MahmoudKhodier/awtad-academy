import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import type { Entry, ScreenProps } from '../core/types'
import { emptyAcademy } from '../core/seed'
import { confirmReview } from './model'

// Exercise real component state without starting a browser or sending messages.
test('manager previews and confirms requests, recovers from a failed save, cancels and reads the retained review', async t => {
  const { createRoot } = require('react-dom/client') as {
    createRoot(container: unknown): { render(node: React.ReactNode): void; unmount(): void }
  }
  for (const [name, value] of Object.entries({ window: { HTMLIFrameElement: class {} }, IS_REACT_ACT_ENVIRONMENT: true })) {
    const prior = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { configurable: true, value })
    t.after(() => {
      if (prior) Object.defineProperty(globalThis, name, prior)
      else Reflect.deleteProperty(globalThis, name)
    })
  }
  type Input = { label: string; value?: string; disabled?: boolean; onPress?(): unknown; onChangeText?(value: string): void }
  const controls = new Set<Input>()
  function Control(props: Input) {
    React.useLayoutEffect(() => {
      controls.add(props)
      return () => { controls.delete(props) }
    }, [props])
    return null
  }
  const group = ({ children }: React.PropsWithChildren) => children
  const text = ({ children }: React.PropsWithChildren) =>
    React.createElement(Control, { label: React.Children.toArray(children).join('') })
  const id = require.resolve('../ui'), previous = require.cache[id]
  require.cache[id] = { id, filename: id, loaded: true, exports: {
    Row: group, Stack: group, Card: group, Txt: text, Field: Control, Choice: Control, Button: Control,
    Section: () => null, NoticeBox: ({ text }: { text: string }) => React.createElement(Control, { label: text }), c: {},
  } } as NodeModule
  t.after(() => { if (previous) require.cache[id] = previous; else delete require.cache[id] })
  const { RequirementsScreen } = require('./index') as typeof import('./index')
  const root = createRoot({ nodeType: 1, tagName: 'DIV', addEventListener() {}, ownerDocument: { nodeType: 9, addEventListener() {} } })
  try {
    let success = false
    const attempts: Entry[] = []
    const teacher = { role: 'teacher' as const, id: 'teacher', name: 'Teacher', studentIds: [] }
    async function render(...entries: Entry[]) {
      const p: ScreenProps = {
        actor: { role: 'manager', id: 'manager', name: 'Manager', studentIds: [] }, lang: 'en', route: { name: 'staff' },
        data: { ...emptyAcademy(), entries, people: [{ ...teacher, nameEn: 'Teacher', active: true }] },
        student: undefined, demo: true, busy: false, t: (_ar, en) => en, go() {}, back() {}, toast() {}, selectStudent() {},
        save: async ([change]) => {
          assert.equal(change.collection, 'entries')
          attempts.push(change.record)
          return success
        },
      }
      await React.act(async () => root.render(React.createElement(RequirementsScreen, p)))
    }
    function find(label: string) {
      const item = [...controls].find(c => c.label === label)
      assert.ok(item, label)
      return item
    }
    async function press(label: string) {
      const button = find(label)
      assert.ok(button.onPress && !button.disabled)
      await React.act(async () => { await button.onPress!() })
    }
    await render()
    assert.ok(find('Preview request').disabled)
    await press('Weekly availability')
    await React.act(async () => find('Message to teachers').onChangeText!('Check your times'))
    await press('Preview request')
    find('Check your times')
    find('Teacher')
    assert.equal(attempts.length, 0)
    await press('Send and require review')
    find('Change not saved. Check for updates and try again.')
    await press('Back to edit')
    assert.equal(find('Message to teachers').value, 'Check your times')
    success = true
    await press('Preview request')
    await press('Send and require review')
    const request = attempts[1]
    assert.equal(request.fields.topic, 'availability')
    const receipt = confirmReview({ entries: [request] }, teacher, request)!
    await render(request, receipt)
    find('Confirmed no openings')
    await press('Cancel requirement')
    await press('Keep requirement')
    assert.equal(attempts.length, 2)
    await press('Cancel requirement')
    await press('End requirement')
    assert.equal(attempts[2].fields.state, 'cancelled')
    await render(attempts[2], receipt)
    await press('Confirmations (1)')
    find('Confirmed no openings')
  } finally {
    await React.act(async () => root.unmount())
  }
})
