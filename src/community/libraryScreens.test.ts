import assert from 'node:assert/strict'
import { test } from 'node:test'
import React from 'react'
import { createSeed, demoActor } from '../core/seed'
import type { Actor, Entry, Route, ScreenProps } from '../core/types'
import { pcmWave } from './voiceFormat'
import { fileDetails, matchesFile } from './libraryFile'
import { sampleWorksheet } from './librarySample'
import { workspace } from './model'

test('library controls are explicit in both languages, including demo, playback, role changes and delayed reads', async t => {
  const { createRoot } = require('react-dom/client') as {
    createRoot:(host: unknown) => {render:(element:React.ReactNode)=>void; unmount:()=>void}
  }
  const restore:(()=>void)[] = []
  let focused = '', width = 320
  const fakeDocument = {nodeType:9, addEventListener(){}, removeEventListener(){},
    getElementById(id:string) { return {focus() { focused = id }} }}
  for (const [name, value] of Object.entries({window:{HTMLIFrameElement:class {}}, document:fakeDocument, IS_REACT_ACT_ENVIRONMENT:true})) {
    const old = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, {configurable:true, value})
    restore.push(() => { if (old) Object.defineProperty(globalThis,name,old); else Reflect.deleteProperty(globalThis,name) })
  }
  function mock(name:string, exports:unknown) {
    const id = require.resolve(name), old = require.cache[id]
    require.cache[id] = {id, filename:id, loaded:true, exports} as NodeModule
    restore.push(()=>{if (old) require.cache[id]=old; else delete require.cache[id]})
  }
  type ControlProps = {label?:string; accessibilityLabel?:string; disabled?:boolean; text?:string; onPress?:()=>unknown; title?:string; value?:string
    selected?:boolean; subtitle?:string; nativeID?:string; 'aria-expanded'?:boolean; accessibilityState?:{expanded?:boolean}
    compact?:boolean; style?:{alignSelf?:string; minHeight?:number}
    onChangeText?:(value:string)=>void; onKeyDown?:(event:{key:string;preventDefault:()=>void})=>void}
  const controls = new Set<ControlProps>()
  function control(p:ControlProps) {
    React.useLayoutEffect(()=>{controls.add(p); return ()=>{controls.delete(p)}},[p])
    return null
  }
  const container = ({children}:React.PropsWithChildren)=>children
  const txt = ({children}:React.PropsWithChildren)=>React.createElement(control,{text:React.Children.toArray(children).join('')})
  const view = ({children,...props}:React.PropsWithChildren<ControlProps>) =>
    React.createElement(React.Fragment,null,React.createElement(control,props),children)
  mock('react-native', {Platform:{OS:'web'},View:view})
  mock('lucide-react-native', new Proxy({}, {get:()=>()=>null}))
  mock('../ui/modalInsets', {})
  mock('../ui', {Button:control,Choice:control,Field:control,NoticeBox:control,Tag:control,Touch:control,Section:control,
    Stack:container,Row:container,Card:container,Txt:txt,Empty:control,c:{},useLayout:()=>({wide:width>=700})})
  const events:string[] = []
  const wave = 'data:audio/wav;base64,' + Buffer.from(pcmWave(new Float32Array(16000))).toString('base64')
  const audio = { data:wave, fields:fileDetails(wave,'book-audio-item','practice.wav') }
  let chooseError = ''
  mock('./files',{
    async pickLibraryFile(audioOnly:boolean) {
      if (chooseError) throw new Error(chooseError)
      assert.ok(audioOnly)
      return audio
    },
    async exportFile(data:string) { assert.ok(data === wave || data === word.data); events.push('export') },
    playLibraryAudio(data:string) {
      assert.equal(data,wave); events.push('listen')
      return { pause:()=>events.push('pause'), resume:()=>events.push('resume'), close:()=>events.push('stop') }
    },
  })
  const root = createRoot({nodeType:1, tagName:'DIV',addEventListener(){},ownerDocument:fakeDocument})
  t.after(async()=>{try {await React.act(async()=>root.unmount())} finally {restore.reverse().forEach(f=>f())}})
  const {Community} = require('./common') as typeof import('./common')
  const {Library} = require('./library') as typeof import('./library')
  const data = createSeed(new Date('2026-12-12T08:30:00Z'))
  const word = sampleWorksheet((_ar,en)=>en)
  const parent = demoActor('parent',data), manager = demoActor('manager',data)
  const branch = {...demoActor('coordinator',data), branchScope:data.students[0].branch}
  const item = (id:string, source:typeof word, studentId:string):Entry => ({id,kind:'shared',studentId,staffId:'t1',authorId:'m1',
    createdAt:'2026-12-12T08:30:00Z', fields:{title:id,type:source === audio ? 'recording' : 'file',...source.fields}})
  data.entries = [item('worksheet',word,'s1'),item('recording',audio,'s1'),item('outside',word,'s3'),
    {...item('private',word,'s3'),kind:'resource',studentId:undefined}]
  const saved:{record:Entry; attachment?:string}[] = []
  let pending:Promise<string> | undefined
  async function render(actor:Actor, route:Omit<Route,'name'>, lang:'ar'|'en'='en', demo=false, student=data.students[0]) {
    const props:ScreenProps = {actor, student, route:{name:'library',...route}, data, lang, demo, busy:false, t:(ar,en)=>lang==='en'?en:ar,
      go(name,params){events.push(name + '/' + params?.id)},toast(){},back(){},selectStudent(id){events.push(id)},
      async save(rows,attachment){saved.push({record:rows[0].record as Entry,attachment});return true},
      async readLibraryFile(id,key) {
        events.push('read:' + id)
        assert.equal(data.entries.find(e=>e.id===id)?.fields.fileKey,key)
        return pending ?? (id === 'recording' ? wave : word.data)
      },
    }
    const value = {...props,scope:workspace(data,actor)}
    await React.act(async()=>root.render(React.createElement(Community.Provider,
      {value,key:JSON.stringify([actor.id,route,lang,demo,student.id])},React.createElement(Library))))
  }
  const shown = ()=>[...controls].flatMap(p=>[p.label,p.accessibilityLabel,p.title,p.text,p.value]).filter(Boolean).join('\n')
  const find = (label:string)=>[...controls].find(p=>(p.accessibilityLabel ?? p.label)===label && !p.disabled && (p.onPress || p.onChangeText))
  async function click(label:string) {
    const onPress=find(label)?.onPress
    assert.ok(onPress,label)
    await React.act(async()=>{ await onPress() })
  }
  await render(manager,{sub:'edit'},'en',true)
  await click('Try a sample Word worksheet')
  assert.match(shown(),/Lesson review\.docx/)
  assert.match(shown(),/Word \(DOCX\).*PowerPoint \(PPTX\)/)
  assert.match(shown(),/20 MiB/)
  assert.doesNotMatch(shown(),/View image|Listen/)
  assert.equal(saved.length,0)
  assert.deepEqual(events,[])
  await click('Save material')
  assert.equal(saved[0].attachment,word.data)
  assert.ok(matchesFile(saved[0].record.fields,word.data))
  assert.equal(saved[0].record.fields.attachment,undefined)
  await render(manager,{sub:'edit'})
  assert.doesNotMatch(shown(),/sample Word/)
  await click('Recording')
  assert.match(shown(),/MP3.*WAV.*M4A.*OGG/)
  assert.doesNotMatch(shown(),/Word \(DOCX\)/)
  chooseError = 'size'
  await click('Choose file')
  assert.match(shown(),/The limit is 20 MiB/)
  assert.equal(find('Save material'),undefined)
  chooseError = ''
  await click('Choose file')
  assert.deepEqual(events,[])
  await click('Save material')
  assert.equal(saved[1].record.fields.type,'recording')
  assert.equal(saved[1].attachment,wave)
  await render(parent,{id:'worksheet'},'ar')
  assert.match(shown(),/تنزيل الملف/)
  assert.doesNotMatch(shown(),/عرض الصورة|استماع/)
  assert.deepEqual(events,[])
  await click('تنزيل الملف')
  assert.deepEqual(events.splice(0),['read:worksheet','export'])
  await render(parent,{id:'recording'})
  assert.doesNotMatch(shown(),/View image/)
  await click('Listen')
  await click('Pause')
  await click('Resume')
  await render(parent,{id:'worksheet'})
  assert.deepEqual(events.splice(0),['read:recording','listen','pause','resume','stop'])
  let finish!:(file:string)=>void
  pending = new Promise(resolve=>{finish=resolve})
  let late:unknown
  await React.act(async()=>{late=find('Download file')!.onPress!()})
  await render(parent,{id:'worksheet'},'en',false,data.students[1])
  await React.act(async()=>{finish(word.data); await late})
  assert.deepEqual(events.splice(0),['read:worksheet'])
  assert.doesNotMatch(shown(),/Download file|Lesson review/)
  await render(branch,{})
  assert.match(shown(),/Branch assignments/)
  assert.match(shown(),/worksheet/)
  assert.doesNotMatch(shown(),/outside|private|Add material|Assign materials/)
  for (const route of [{sub:'edit'},{sub:'assign'},{id:'private'},{id:'outside'}]) {
    await render(branch,route)
    assert.match(shown(),/unavailable for this account/)
    assert.doesNotMatch(shown(),/Download file|Lesson review/)
  }
  data.entries.push(item('sibling',word,'s2'), {...item('done',word,'s1'),kind:'completion',authorId:parent.id,
    fields:{assignmentId:'worksheet',done:'1'}})
  for (const lang of ['ar','en'] as const) await t.test('parent library filters at 320px in ' + lang, async () => {
    const text = (ar:string,en:string)=>lang==='ar'?ar:en
    const status = text('الحالة · ','Status · '), any = text('كل الحالات','Any status')
    const done = text('مكتمل','Completed'), todo = text('قيد العمل','To do')
    const clear = text('مسح تصفية الحالة','Clear status filter'), search = text('بحث في المكتبة','Search library')
    const open = text('عرض ','View '), child = text('يونس طارق','Younes Tarek')
    const type = text('النوع · ','Type · '), file = text('ملف','File')
    width = 320
    await render(parent,{},lang)
    assert.equal(find(child)?.selected,true)
    assert.equal(find(text('مصحف الطالب','Student Quran'))?.compact,true)
    assert.equal(find(open+'worksheet')?.style?.alignSelf,'flex-start')
    assert.ok(find(open+'worksheet') && find(open+'recording'))
    assert.ok(!find(open+'sibling') && !find(open+'outside'))
    const trigger = find(status+any)!
    assert.equal(trigger['aria-expanded'],false)
    assert.ok((trigger.style?.minHeight ?? 0)>=44)
    assert.equal(trigger.accessibilityState?.expanded,false)
    assert.ok(!find(any) && !find(clear))
    await click(status+any)
    assert.equal(find(status+any)?.['aria-expanded'],true)
    assert.equal(find(any)?.selected,true)
    assert.equal(find(done)?.selected,false)
    await click(done)
    assert.equal(find(status+done)?.['aria-expanded'],false)
    assert.equal(focused,trigger.nativeID)
    assert.ok(find(open+'worksheet') && !find(open+'recording'))
    width = 700
    await render(parent,{},lang)
    assert.equal(find(done)?.selected,true)
    assert.ok(!find(status+done) && !find(open+'recording'))
    width = 320
    await render(parent,{},lang)
    await click(status+done)
    await click(status+done)
    assert.equal(find(status+done)?.['aria-expanded'],false)
    await click(status+done)
    assert.equal(find(done)?.selected,true)
    await click(todo)
    assert.ok(!find(open+'worksheet') && find(open+'recording'))
    await click(type+text('الكل','All'))
    await click(file)
    assert.ok(!find(open+'recording') && !find(open+'worksheet'))
    assert.ok(shown().includes(text('لا توجد نتائج مطابقة','No matches')))
    await React.act(async()=>find(search)!.onChangeText!('work'))
    await click(status+todo)
    await click(clear)
    assert.equal(find(status+any)?.['aria-expanded'],false)
    assert.ok(!find(clear) && !find(any))
    assert.equal(find(search)?.value,'work')
    assert.equal(find(child)?.selected,true)
    assert.ok(find(type+file) && find(open+'worksheet'))
    await click(text('مسح تصفية النوع','Clear type filter'))
    await React.act(async()=>find(search)!.onChangeText!(''))
    await click(status+any)
    let prevented = false
    await React.act(async()=>[...controls].find(p=>p.onKeyDown)!.onKeyDown!({key:'Escape',preventDefault(){prevented=true}}))
    assert.ok(prevented && !find(any))
    await click(text('كل الأبناء','All children'))
    assert.ok(find(open+'sibling') && !find(open+'outside'))
    await click(open+'sibling')
    assert.deepEqual(events.splice(0),['s2','library/sibling'])
    await render({...parent,studentIds:['s1']},{},lang,true)
    assert.ok([...controls].some(p=>p.subtitle===child))
    assert.ok(!find(text('كل الأبناء','All children')))
    for (width of [700,1280]) {
      await render(parent,{},lang)
      assert.ok(!find(status+any))
      assert.equal(find(open+'worksheet')?.style,undefined)
      assert.equal(find(any)?.selected,true)
      assert.ok(find(todo) && find(done) && find(file))
    }
  })
})
