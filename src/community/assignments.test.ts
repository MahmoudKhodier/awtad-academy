import assert from 'node:assert/strict'
import { test } from 'node:test'
import React from 'react'
import type { Academy, Actor, Entry, Lang, Route, ScreenProps } from '../core/types'
import { readings, threadAssignments, workspace } from './model'
import { pcmWave, sampleRate } from './voiceFormat'

const parent: Actor = { role: 'parent', id: 'family', name: 'Family', studentIds: ['a', 'b'] }
const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
const voice = 'data:audio/wav;base64,' + Buffer.from(pcmWave(new Float32Array(sampleRate))).toString('base64')
function entry(kind: 'message' | 'shared', id: string, studentId: string, staffId = 'teacher'): Entry {
  return { kind, id, studentId, staffId, authorId: staffId, createdAt: '2026-12-15T10:00:00Z',
    fields: kind === 'message' ? { body: id } : { type: 'book', title: id, url: 'https://example.invalid/book' } }
}
const data: Academy = {
  revision: 1, lessons: [], evaluations: [], plan: [], tickets: [], registrations: [], notices: [],
  work: [], progress: [], subscriptions: [],
  students: ['a', 'b', 'c'].map((id, index) => ({ id, code: String(321 + index), teacherId: 'teacher',
    name: 'الطالب ' + id, nameEn: 'Child ' + id, activity: 'online', email: '', branch: '', level: '' })),
  people: ['teacher', 'former'].map(id => ({ id, name: id, nameEn: id, active: true, role: 'teacher' })),
  entries: [
    { ...entry('message', 'photo', 'a'), fields: { body: 'Question', attachment: image, fileName: 'page.png' } },
    { ...entry('message', 'latest', 'a'), authorId: parent.id, createdAt: '2026-12-16T10:00:00Z',
      fields: { voice, voiceSeconds: '1' } },
    entry('message', 'sibling', 'b'), entry('message', 'private', 'c'), entry('message', 'old', 'a', 'former'),
    { ...entry('message', 'notice', 'a'), staffId: undefined, authorId: 'office' },
    entry('shared', 'book-a', 'a'), { ...entry('shared', 'file-a', 'a'), authorId: 'office' },
    entry('shared', 'book-b', 'b'), entry('shared', 'book-c', 'c'), entry('shared', 'book-old', 'a', 'former'),
  ],
}

test('a conversation resolves only its linked child and current teacher, even when siblings share a teacher', () => {
  const family = workspace(data, parent)
  for (const id of ['photo', 'latest']) {
    const result = threadAssignments(family, id)
    assert.equal(result?.student.id, 'a')
    assert.deepEqual(result?.items.map(e => e.id), ['book-a', 'file-a'])
  }
  assert.deepEqual(threadAssignments(family, 'sibling')?.items.map(e => e.id), ['book-b'])
  assert.deepEqual(readings(family).map(e => e.id), ['book-a', 'file-a', 'book-b', 'book-old'])
  assert.deepEqual(readings(family, ''), [])
  for (const id of [undefined, '', 'a', 'book-a', 'missing', 'private', 'old', 'notice'])
    assert.equal(threadAssignments(family, id), undefined)
  const unlinked = { ...parent, id: 'other-family', studentIds: ['b'] }
  assert.equal(threadAssignments(workspace(data, unlinked), 'photo'), undefined)
  for (const role of ['teacher', 'manager', 'coordinator', 'visitor'] as const)
    assert.equal(threadAssignments(workspace(data, { ...parent, role, id: 'teacher' }), 'photo'), undefined)
  for (const changed of [
    { ...data, students: data.students.slice(1) },
    { ...data, students: data.students.map(s => s.id === 'a' ? { ...s, teacherId: 'former' } : s) },
    { ...data, people: data.people.map(p => ({ ...p, active: false })) },
    { ...data, entries: data.entries.filter(e => e.kind !== 'shared' || e.studentId !== 'a' || e.staffId !== 'teacher') },
  ]) assert.equal(threadAssignments(workspace(changed, parent), 'photo'), undefined)
})

test('family thread actions, media and assignment routes stay scoped in Arabic and English', context => {
  const { renderToStaticMarkup } = require('react-dom/server') as { renderToStaticMarkup(n: React.ReactNode): string }
  function mock(name: string, exports: unknown) {
    const id = require.resolve(name), previous = require.cache[id]
    require.cache[id] = { id, filename: id, loaded: true, exports } as NodeModule
    context.after(() => { if (previous) require.cache[id] = previous; else delete require.cache[id] })
  }
  let width = 320
  mock('react-native', { ...require('react-native-web'), useWindowDimensions: () => ({ width, height: 700, scale: 1, fontScale: 1 }) })
  mock('lucide-react-native', new Proxy({}, { get: () => () => null }))
  mock('./files', {})
  mock('./voicePlatform', {})
  const ui = require('../ui') as typeof import('../ui')
  const actions = new Map<string, () => void>()
  mock('../ui', { ...ui, Touch: (props: React.ComponentProps<typeof ui.Touch>) => {
    if (!props.disabled && props.accessibilityLabel && props.onPress)
      actions.set(props.accessibilityLabel, () => props.onPress!({} as never))
    return React.createElement(ui.Touch, props)
  }, Button: (props: React.ComponentProps<typeof ui.Button>) => {
    if (!props.disabled) actions.set(props.accessibilityLabel ?? props.label, props.onPress)
    return React.createElement(ui.Button, props)
  } })
  const { CommunityScreen } = require('./index') as typeof import('./index')
  const visits: Route[] = [], selected: string[] = []
  const render = (route: Route, lang: Lang = 'en', actor = parent, snapshot = data, child = data.students[1]) => {
    actions.clear()
    const props: ScreenProps = {
      data: snapshot, actor, route, student: child, lang, t: (ar, en) => lang === 'ar' ? ar : en,
      busy: false, demo: true, back() {}, toast() {}, save: async () => assert.fail('Unexpected save'),
      selectStudent: id => selected.push(id), go: (name, params) => visits.push({ name, ...params }),
    }
    return renderToStaticMarkup(React.createElement(ui.Language.Provider, { value: lang },
      React.createElement(CommunityScreen, { ...props, boardImage: route.sub === 'board' ? image : undefined })))
  }
  const thread: Route = { name: 'messages', id: 'photo' }
  const target: Route = { ...thread, sub: 'threadAssignments' }
  for (width of [320, 390, 1280]) for (const lang of ['ar', 'en'] as const) {
    const ar = lang === 'ar'
    const inbox = render({ name: 'messages' }, lang).replace(/<[^>]*>/g, '')
    assert.ok(inbox.includes(ar ? 'صندوق الأسرة المشترك' : 'Shared family inbox'))
    assert.ok(inbox.includes(ar ? 'سؤال جديد بخصوص الطالب b' : 'New question about Child b'))
    assert.ok(inbox.includes(ar ? 'من حساب الأسرة · Family' : 'From family account · Family'))
    assert.ok(inbox.includes(ar ? 'teacher · بخصوص الطالب a' : 'teacher · About Child a'))
    assert.doesNotMatch(inbox, /private|Child c|الطالب c/)
    // A parent scans the subject first. The open action and full thread
    // still disambiguate children, including siblings with similar names.
    assert.ok(!inbox.includes(ar ? 'كود 321' : 'Code 321'))
    const preview = ar ? 'عرض teacher · بخصوص الطالب a · كود 321' : 'Open teacher · About Child a · Code 321'
    assert.ok(actions.has(preview))
    actions.get(preview)!()
    assert.deepEqual(visits.pop(), { name: 'messages', id: 'latest' })
    const html = render(thread, lang)
    assert.ok(html.includes(ar ? 'بخصوص الطالب a' : 'About Child a'))
    assert.doesNotMatch(html, /Child b|الطالب b|sibling/)
    assert.ok(html.includes('321'))
    assert.ok(html.includes(ar ? 'تكليفات الطالب · 2' : 'Assignments · 2'))
    assert.ok(actions.has(ar ? 'عرض الصورة' : 'View image'))
    assert.ok(actions.has(ar ? 'استماع' : 'Listen'))
    actions.get(ar ? 'كتابة رد' : 'Write a reply')!()
    actions.get(ar ? 'تكليفات الطالب a · 2' : 'Assignments for Child a · 2')!()
    assert.deepEqual(visits.splice(0), [{ name: 'messages', sub: 'reply', id: 'latest' }, target])
    const list = render(target, lang)
    assert.match(list, /book-a/)
    assert.match(list, /file-a/)
    assert.doesNotMatch(list, /book-b|book-c|book-old|All children|كل الأبناء|Child b|الطالب b/)
  }
  assert.deepEqual(selected, [])
  const single = render({ name: 'messages' }, 'en', { ...parent, studentIds: ['b'] })
  assert.doesNotMatch(single, /Shared family inbox|From family account|Child a|private/)
  assert.match(single, /Inbox · 1/)
  render(target)
  actions.get('View book-a')!()
  const resource: Route = { name: 'library', id: 'book-a' }
  assert.deepEqual(visits.splice(0), [resource])
  assert.deepEqual(selected.splice(0), ['a'])
  render(target)
  actions.get('Study plan')!()
  assert.deepEqual(visits.splice(0), [{ name: 'plan' }])
  assert.deepEqual(selected.splice(0), ['a'])

  // A restored link must not expose the resource or reply button under a sibling.
  const wrongChild = render(resource)
  assert.match(wrongChild, /Assignment for a different child/)
  assert.doesNotMatch(wrongChild, /book-a|Answer assignment/)
  const changeChild = [...actions.keys()].find(label => label.startsWith('Continue as Child a'))
  assert.ok(changeChild)
  actions.get(changeChild)!()
  assert.deepEqual(selected.splice(0), ['a'])
  render(resource, 'en', parent, data, data.students[0])
  actions.get('Answer assignment')!()
  const answer = visits.pop()!
  assert.deepEqual(answer, { name: 'messages', sub: 'answer', id: 'book-a' })
  const restoredAnswer = render(answer)
  assert.match(restoredAnswer, /Assignment for a different child/)
  assert.doesNotMatch(restoredAnswer, /book-a|Review message|Your question or comment/)
  actions.get(changeChild)!()
  assert.deepEqual(selected.splice(0), ['a'])
  const draft = render(answer, 'en', parent, data, data.students[0])
  assert.match(draft, /Child a/)
  assert.match(draft, /book-a/)
  assert.doesNotMatch(draft, /Child b|Assignments for/)
  render({ name: 'messages' })
  actions.get('Teacher assignments · 4')!()
  assert.deepEqual(visits.pop(), { name: 'messages', sub: 'assignments' })
  const all = render({ name: 'messages', sub: 'assignments' })
  assert.match(all, /All children/)
  assert.match(all, /book-b/)
  assert.match(all, /book-old/)
  assert.doesNotMatch(all, /book-c/)
  assert.doesNotMatch(render({ name: 'messages', sub: 'assignments', id: 'a' }), /book-b|book-c/)

  for (const id of [undefined, '', 'missing', 'private', 'old', 'notice', 'book-a'])
    assert.match(render({ ...target, id }), /unavailable for this account/)
  for (const id of ['', 'missing', 'c'])
    assert.match(render({ name: 'messages', sub: 'assignments', id }), /unavailable for this account/)
  assert.match(render(target, 'en', { ...parent, id: 'other', studentIds: ['b'] }), /unavailable for this account/)
  assert.match(render(target, 'en', parent, { ...data, people: [] }), /unavailable for this account/)
  const noAssignments = { ...data, entries: data.entries.filter(e => e.id !== 'book-a' && e.id !== 'file-a') }
  assert.doesNotMatch(render(thread, 'en', parent, noAssignments), /Assignments for/)
  assert.ok(actions.has('Write a reply'))
  assert.match(render(target, 'en', parent, noAssignments), /unavailable for this account/)
  for (const id of ['old', 'notice', 'private']) assert.doesNotMatch(render({ ...thread, id }), /Assignments for/)
  assert.doesNotMatch(render({ ...thread, sub: 'item' }), /Assignments for/)
  assert.ok(actions.has('Full conversation') && actions.has('View image'))
  assert.doesNotMatch(render({ ...thread, sub: 'reply' }), /Child b|Assignments for/)
  assert.ok(actions.has('Record voice') && actions.has('Attach image') && actions.has('View image'))
  render({ ...thread, sub: 'reply', id: 'latest' })
  assert.ok(actions.has('Listen'))
  assert.doesNotMatch(render({ name: 'messages', sub: 'board', id: 'b' }), /Assignments for/)
  assert.ok(actions.has('Remove image') && actions.has('3. Review message'))
  for (const id of ['', 'private', 'missing', 'c'])
    assert.match(render({ name: 'messages', sub: 'compose', id }), /unavailable for this account/)

  const teacher: Actor = { ...parent, id: 'teacher', role: 'teacher' }
  const assign: Route = { name: 'library', sub: 'assignStudent', id: 'a' }
  for (const lang of ['en', 'ar'] as const) {
    render(thread, lang, teacher)
    actions.get(lang === 'en' ? 'Assign materials' : 'إرسال منهج لطالب')!()
    assert.deepEqual(visits.pop(), assign)
    const form = render(assign, lang, teacher)
    assert.ok(form.includes(lang === 'en' ? 'Selected student · Child a · 321' : 'الطالب المحدد · الطالب a · 321'))
    assert.ok(actions.has(lang === 'en' ? 'Add material' : 'إضافة مادة'))
    assert.doesNotMatch(form, /Child c|الطالب c/)
  }
  assert.match(render(assign), /unavailable for this account/)
  assert.match(render(assign, 'en', {...teacher, studentIds: ['b']}), /unavailable for this account/)
  assert.match(render({...assign, id: 'c'}, 'en', teacher), /unavailable for this account/)
  const former = render({ name: 'library', id: 'book-old' }, 'en', parent, data, data.students[0])
  assert.match(former, /Ask the current teacher/)
  assert.doesNotMatch(former, /Answer assignment|Mark as complete|You can send an answer/)
  render({ name: 'messages', id: 'old' })
  assert.equal(actions.has('Write a reply'), false)
  actions.get('Ask the current teacher · teacher')!()
  assert.deepEqual(visits.pop(), { name: 'messages', sub: 'compose', id: 'a' })
  const noTeacher = render({ name: 'messages', sub: 'compose', id: 'a' }, 'en', parent, { ...data, people: [] })
  assert.match(noTeacher, /No teacher is currently available for Child a/)
  assert.doesNotMatch(noTeacher, /Child b|Review message/)
  actions.get('Ask the office for help')!()
  assert.deepEqual(selected.splice(0), ['a'])
  assert.deepEqual(visits.pop(), { name: 'request', sub: 'support' })

  const answered = { ...data, entries: data.entries.map(e => e.id === 'photo' ?
    { ...e, fields: { ...e.fields, assignmentId: 'book-a' } } : e) }
  render(thread, 'en', parent, answered)
  actions.get('Open assignment · book-a')!()
  assert.deepEqual(selected.splice(0), ['a'])
  assert.deepEqual(visits.pop(), resource)
  assert.deepEqual(visits, [])
})
