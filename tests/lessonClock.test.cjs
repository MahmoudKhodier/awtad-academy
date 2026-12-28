const {test} = require('node:test')
const assert = require('node:assert/strict')
const {demoActor, emptyAcademy} = require('../src/core/seed.ts')
const {mount, demoStore} = require('./sessionHarness.cjs')

const end = Date.parse('2026-04-23T23:00Z')
const lesson = {id:'lesson', teacherId:'t1', studentIds:['s1'], activity:'online', date:'2026-04-23',
  time:'23:30', duration:90, status:'scheduled', title:'Example', titleEn:'Example'}
const school = {...emptyAcademy(), lessons:[lesson],
  people:[{id:'t1', name:'Teacher', nameEn:'', active:true, role:'teacher'}],
  students:[{id:'s1', teacherId:'t1', name:'Student', nameEn:'', code:'one', email:'', activity:'online', branch:'', level:''}]}
const teacher = demoActor('teacher', school)
const complete = [{collection:'lessons', record:{...lesson, status:'complete'}}]

test('the server and offline demo reject early completion and accept it exactly at the same Cairo end', async t => {
  const {Store} = require('../server/store.ts')
  const {save} = require('../server/policy.ts')
  t.mock.timers.enable({apis:['Date'], now:end - 1})
  const store = new Store(':memory:')
  t.after(() => store.close())
  for (const collection of ['people', 'students', 'lessons']) store.write({collection, record:school[collection][0]})
  const commit = () => store.transaction(() => {
    const before = store.read()
    save(store, teacher, before, {revision:before.revision, changes:complete})
  })
  const local = demoStore(school)
  const demo = await mount(t, {local, role:'teacher'})
  assert.throws(commit, {code:'INVALID'})
  assert.equal(store.read().lessons[0].status, 'scheduled')
  assert.equal(await demo.current.save(complete), false)
  assert.deepEqual(local.attempts, [])
  t.mock.timers.tick(1)
  commit()
  assert.equal(await demo.current.save(complete), true)
  assert.equal(store.read().lessons[0].status, 'complete')
  assert.equal(local.data.lessons[0].status, 'complete')
})

test('both teacher completion controls wake at the elapsed end and recheck edits before saving', async t => {
  const React = require('react')
  const {createRoot} = require('react-dom/client')
  const controls = new Set()
  function Control(props) {
    React.useLayoutEffect(() => { controls.add(props); return () => controls.delete(props) }, [props])
    return null
  }
  const Box = ({children}) => children
  function replace(name, exports) {
    const id = require.resolve(name), previous = require.cache[id]
    require.cache[id] = {id, filename:id, loaded:true, exports}
    t.after(() => { if (previous) require.cache[id]=previous; else delete require.cache[id] })
  }
  replace('react-native', { View:Box })
  replace('lucide-react-native', {})
  replace('../src/ui/Workday', { Workday:Box })
  replace('../src/ui', {Choice:Control, Button:Control, Field:Control, Section:Control, Tag:Control, NoticeBox:Control,
    Card:Box, Row:Box, Stack:Box, Split:Box, Txt:Control, c:{}})
  const {TeacherContext} = require('../src/teacher/shared.tsx')
  const {LessonDetails} = require('../src/teacher/lessons.tsx')
  const {LessonEditor} = require('../src/teacher/LessonEditor.tsx')
  const {teacherScope} = require('../src/teacher/workspace.ts')
  const data = {...school, evaluations:[{teacherId:'t1', lessonId:'lesson', studentId:'s1', attendance:'present', published:true}]}
  const saves = []
  const value = {actor:teacher, data, route:{name:'lesson', id:lesson.id}, scope:teacherScope(data, teacher),
    t:(_,en) => en, lang:'en', go(){}, toast(){}, busy:false, save:async batch => { saves.push(batch); return true }}
  const action = label => {
    const item = [...controls].find(c => c.label === label && (c.onPress || c.onChangeText))
    assert.ok(item, label)
    return item
  }
  t.mock.timers.enable({apis:['Date','setTimeout'], now:end - 1})
  global.window = {HTMLIFrameElement:class {}}
  global.IS_REACT_ACT_ENVIRONMENT = true
  const root = createRoot({nodeType:1, tagName:'DIV', addEventListener(){}, ownerDocument:{nodeType:9, addEventListener(){}}})
  t.after(async () => {
    await React.act(async () => root.unmount())
    delete global.window
    delete global.IS_REACT_ACT_ENVIRONMENT
  })
  await React.act(async () => root.render(React.createElement(TeacherContext.Provider, {value},
    React.createElement(LessonDetails, {lesson}), React.createElement(LessonEditor, {source:lesson}))))
  assert.equal(action('Finish lesson').disabled, true)
  assert.equal(action('Complete').disabled, true)
  assert.ok([...controls].some(c => String(c.children).includes('2:00 AM')))
  await React.act(async () => { await action('Finish lesson').onPress() })
  assert.deepEqual(saves, [])
  await React.act(async () => t.mock.timers.tick(1))
  assert.equal(action('Finish lesson').disabled, false)
  assert.equal(action('Complete').disabled, false)
  await React.act(async () => action('Complete').onPress())
  await React.act(async () => action('Minutes').onChangeText('91'))
  assert.equal(action('Save lesson').disabled, true)
  await React.act(async () => { await action('Save lesson').onPress() })
  assert.deepEqual(saves, [])
  await React.act(async () => t.mock.timers.tick(60_000))
  assert.equal(action('Save lesson').disabled, false)
  await React.act(async () => { await action('Finish lesson').onPress() })
  assert.deepEqual(saves, [complete])
})
