import assert from 'node:assert/strict'
import { test } from 'node:test'
import React from 'react'
import { createSeed, demoActor } from '../src/core/seed.ts'
import { applyBatch } from '../src/core/records.ts'
import type { Actor, Lang, Mutation, ScreenProps } from '../src/core/types.ts'

// Exercise the mounted editor and shared controls. Native primitives are inert.
// No browser, real user storage, navigation, network or device integration.
test('group intake office workflow in English and Arabic',async t => {
  const {createRoot} = require('react-dom/client') as {
    createRoot:(host:unknown)=>{render:(element:React.ReactNode)=>void;unmount:()=>void}
  }
  const globals = globalThis as Record<string,unknown>
  const undo:Array<()=>void> = []
  for (const [name,value] of Object.entries({IS_REACT_ACT_ENVIRONMENT:true,window:{HTMLIFrameElement:class {}}})) {
    const prior = Object.getOwnPropertyDescriptor(globals,name)
    Object.defineProperty(globals,name,{configurable:true,value})
    undo.push(() => {if(prior) Object.defineProperty(globals,name,prior); else delete globals[name]})
  }
  function replace(name:string,exports:unknown) {
    const id = require.resolve(name), previous = require.cache[id]
    require.cache[id] = {id,filename:id,loaded:true,exports} as NodeModule
    undo.push(() => {if(previous) require.cache[id] = previous; else delete require.cache[id]})
  }
  type Props = {testID?:string;accessibilityLabel?:string;onPress?:()=>unknown;disabled?:boolean;value?:string;
    onChangeText?:(s:string)=>void;onSubmitEditing?:()=>void;children?:React.ReactNode;text?:string}
  const controls = new Set<Props>()
  function Primitive(props:Props) {
    React.useLayoutEffect(() => {controls.add(props);return () => {controls.delete(props)}},[props])
    return props.children ?? null
  }
  const Text = ({children}:Props) => React.createElement(Primitive,{text:React.Children.toArray(children).join('')})
  const Container = ({children}:Props) => children
  replace('react-native',{Text,TextInput:Primitive,Pressable:Primitive,View:Primitive,KeyboardAvoidingView:Container,
    ScrollView:Container,Modal:Container,Platform:{OS:'web'},useWindowDimensions:() => ({width:320,height:690,fontScale:1})})
  replace('lucide-react-native',new Proxy({},{get:() => () => null}))
  const {GroupCircles} = require('../src/groups') as typeof import('../src/groups')
  const {Language} = require('../src/ui') as typeof import('../src/ui')
  const root = createRoot({nodeType:1,tagName:'DIV',addEventListener(){},ownerDocument:{nodeType:9,addEventListener(){}}})
  t.after(async () => {
    try {await React.act(async () => root.unmount())} finally {undo.reverse().forEach(f => f())}
  })
  let data = createSeed()
  const actor = {...demoActor('coordinator',data),branchScope:'أونلاين'}
  const saves:Mutation[][] = []
  const routes:string[] = []
  let fail = false
  const show = async (who:Actor=actor, lang:Lang='en') => {
    const props:ScreenProps = {lang,t:(ar,en) => lang === 'ar' ? ar : en,actor:who,data,student:undefined,
      route:{name:'enrollments',sub:'groups'},busy:false,demo:true,
      save:async changes => {
        if (fail) return false
        saves.push(changes)
        data = applyBatch(data,changes)
        return true
      },
      selectStudent(){},go(name,params){routes.push(name+'/'+params?.id)},back(){},toast(){}}
    await React.act(async () => root.render(React.createElement(Language.Provider,{value:lang},React.createElement(GroupCircles,props))))
  }
  const text = () => [...controls].map(c => c.text).filter(Boolean).join(' ')
  const field = (id:string) => [...controls].find(c => c.testID === id)
  async function type(id:string,value:string) {
    const f = field(id)?.onChangeText
    assert.ok(f,id)
    await React.act(async () => f(value))
  }
  async function press(id:string) {
    const action = [...controls].find(c => (c.testID === id || c.accessibilityLabel === id) && !c.disabled && c.onPress)?.onPress
    assert.ok(action,id+' unavailable · '+text())
    await React.act(async () => {await action()})
  }

  await show()
  await press('group-add')
  assert.equal(field('group-branch'),undefined)
  await press('group-save')
  assert.match(text(),/name on one line/)
  await press('group-picker')
  await type('group-student-search','810201')
  await press('group-link')
  assert.equal(field('group-name')?.value,data.students[0].name)
  await type('group-phone','٠٠٠٠٠٠٠٠٩٣١')
  await type('group-age','١٣')
  await type('group-point','النبأ')
  await press('Yes')
  await type('group-note','Synthetic private note')
  await press('Close')
  await press('Keep editing')
  fail = true
  await press('group-save')
  assert.equal(field('group-note')?.value,'Synthetic private note')
  assert.equal(saves.length,0)
  fail = false
  await press('group-save')
  await show()
  const row = data.entries.find(e => e.kind === 'groupApplicant')!
  assert.equal(row.fields.pupilId,'s1')
  assert.equal(row.fields.phone,'00000000931')
  assert.equal(row.fields.age,'13')
  assert.equal(row.fields.reading,'yes')
  assert.doesNotMatch(text(),/Synthetic private note|00000000931/)
  await type('group-query','٠٩٣١')
  await press('group-edit')
  await type('group-point','المرسلات')
  await type('group-note','First edit')
  const newer = {...row,fields:{...row.fields,age:'14',note:'Other edit',point:'الناس'}}
  data = applyBatch(data,[{collection:'entries',record:newer}])
  await show()
  assert.equal(field('group-save'),undefined)
  await press('Review edits')
  assert.equal(field('group-save'),undefined)
  assert.match(text(),/الناس/)
  await press('Keep my edit')
  assert.match(text(),/Other edit/)
  await press('Use latest')
  assert.equal(field('group-note')?.value,'Other edit')
  assert.equal(field('group-point')?.value,'المرسلات')
  assert.equal(field('group-age')?.value,'14')
  await press('group-status')
  await show(actor,'ar')
  assert.match(text(),/الأرشيف/)
  assert.equal(data.entries.find(e => e.id === row.id)?.fields.status,'archived')
  await press('group-edit')
  await press('group-unlink')
  await press('group-status')
  await show(actor,'ar')
  assert.equal(data.entries.find(e => e.id === row.id)?.fields.status,'open')
  assert.equal(data.entries.find(e => e.id === row.id)?.fields.pupilId,undefined)
  assert.equal(saves.length,3)
  assert.equal(saves.every(changes => changes.length === 1 && changes[0].collection === 'entries'),true)
  for (const role of ['teacher','parent'] as const) {
    await show(demoActor(role,data))
    assert.equal(field('group-circles'),undefined)
    assert.doesNotMatch(text(),/المرسلات|Synthetic private note/)
  }
  await show(demoActor('manager',data))
  await press('Active groups (1)')
  await press('group-lesson')
  assert.match(routes[0],/^lesson\/onsite-/)
})
