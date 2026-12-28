import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import { applyBatch } from '../core/records'
import { createSeed, demoActor } from '../core/seed'
import type { Lang, Mutation, Role, Route, ScreenProps } from '../core/types'
import { demoUsage } from './client'

test('staff go from review to edit, retry and export, preview one draft and lose actions on access changes',async test => {
  const stamp = new Date('2026-12-29T07:00:00Z')
  test.mock.timers.enable({apis:['Date'],now:stamp})
  const {createRoot} = require('react-dom/client') as {createRoot:(host:unknown) => {
    render:(node:React.ReactNode)=>void;unmount:()=>void
  }}
  const restore:(()=>void)[] = []
  for (const [name,value] of Object.entries({window:{HTMLIFrameElement:class {}},IS_REACT_ACT_ENVIRONMENT:true})) {
    const old = Object.getOwnPropertyDescriptor(globalThis,name)
    Object.defineProperty(globalThis,name,{configurable:true,value})
    restore.push(() => {if (old) Object.defineProperty(globalThis,name,old); else Reflect.deleteProperty(globalThis,name)})
  }
  const root = createRoot({nodeType:1,tagName:'DIV',addEventListener(){},ownerDocument:{nodeType:9,addEventListener(){}}})
  test.after(async () => {
    try {await React.act(async () => root.unmount())} finally {for (const fn of restore) fn()}
  })
  function stub(name:string,exports:unknown) {
    const id = require.resolve(name),old = require.cache[id]
    require.cache[id] = {id,filename:id,loaded:true,exports} as NodeModule
    restore.push(() => {if (old) require.cache[id]=old;else delete require.cache[id]})
  }
  type Props = {label?:string;text?:string;value?:string;disabled?:boolean;onPress?:()=>unknown;onChangeText?:(value:string)=>void}
  const controls = new Set<Props>()
  function Control(props:Props) {
    React.useLayoutEffect(() => {controls.add(props);return () => {controls.delete(props)}},[props])
    return null
  }
  const Group = ({children}:React.PropsWithChildren) => children
  const Touch = ({accessibilityLabel,children,...props}:React.PropsWithChildren<Props & {accessibilityLabel?:string}>) =>
    React.createElement(React.Fragment,{},React.createElement(Control,{...props,label:accessibilityLabel}),children)
  const Txt = ({children}:React.PropsWithChildren) => React.createElement(Control,{text:React.Children.toArray(children).join('')})
  const copies:string[] = []
  stub('react-native',{View:Group})
  stub('lucide-react-native',{})
  stub('expo-clipboard',{setStringAsync:async (value:string) => {copies.push(value);return true}})
  stub('../ui',{Button:Control,Field:Control,Choice:Control,Touch,Tag:Control,NoticeBox:Control,Txt,Stack:Group,Row:Group,
    Card:Group,Empty:() => null,c:{},useLayout:() => ({width:320,fontScale:1})})
  const {StaffInsights} = require('./index') as typeof import('./index')
  let data = createSeed(stamp)
  data.entries = data.entries.filter(e => e.kind !== 'workMinutes' && e.kind !== 'nomination')
  data.entries.push({id:'nom',kind:'nomination',studentId:'s1',authorId:'t1',staffId:'t1',createdAt:stamp.toISOString(),
    fields:{month:'2026-12',active:'1',message:'Private nomination note'}})
  data.tickets = [{...data.tickets[0],id:'pause',kind:'pause',status:'approved',message:'Travel',handledAt:stamp.toISOString()}]
  const visits:Route[] = []
  const saves:Mutation[][] = []
  let success = false, reads = 0, stale = false
  async function render(role:Role='manager',lang:Lang='en',id='closing',demo=true) {
    const props:ScreenProps = {data,actor:demoActor(role,data),route:{name:'work',sub:'insights',id},
      lang,t:(ar,en) => lang === 'ar' ? ar : en,student:undefined,demo,busy:false,
      go:(name,params) => visits.push({name,...params}),back(){},toast(){},selectStudent(){},
      insights:async () => {
        reads++
        const snapshot = demoUsage(data,'2026-12-29')
        if (stale) snapshot.revision++
        return snapshot
      },save:async changes => {
        if (!success) return false
        saves.push(changes)
        data = applyBatch(data,changes)
        return true
      }}
    await React.act(async () => root.render(React.createElement(StaffInsights,props)))
  }
  const text = () => [...controls].map(c => c.text).filter(Boolean).join('\n')
  const find = (label:string) => [...controls].find(c => c.label === label && !c.disabled)
  async function tap(label:string) {
    const action = find(label)?.onPress
    assert.ok(action,'Missing '+label+' in '+text())
    await React.act(async () => {await action()})
  }
  async function type(label:string,value:string) {
    const change = find(label)?.onChangeText
    assert.ok(change,'Missing input '+label)
    await React.act(async () => change(value))
  }

  await render()
  await tap('Subscription activity')
  await tap('Stops')
  await tap('Open request')
  assert.deepEqual(visits.pop(),{name:'requests',id:'pause'})
  await tap('Stop reasons')
  await tap('View requests (1)')
  await tap('Open request')
  assert.deepEqual(visits.pop(),{name:'requests',id:'pause'})
  await tap('All reasons')
  await tap('Ahl al-Quran')
  await tap('Manage nominations')
  assert.deepEqual(visits.pop(),{name:'faculty',sub:'nomination'})
  assert.doesNotMatch(text(),/Private nomination note/)
  await tap('Minutes log')
  await tap('Teaching minutes')
  await tap('Copy report for spreadsheet')
  assert.match(copies[0],/Teaching minutes/)
  await tap('Monthly work log')
  await tap('Log work')
  await type('Regular minutes','٤٥')
  await type('Overtime minutes','١٢')
  await type('Work completed','Reviewed the schedule')
  await tap('Cancel')
  await tap('Keep editing')
  await tap('Save work log')
  assert.match(text(),/Changes were not saved/)
  assert.equal(find('Work completed')?.value,'Reviewed the schedule')
  success = true
  await tap('Save work log')
  await render()
  assert.match(text(),/Reviewed the schedule/)
  assert.equal(saves.length,1)
  await tap('Edit')
  await type('Overtime minutes','٣٠')
  await tap('Save work log')
  await render()
  assert.equal(saves[0][0].record.id,saves[1][0].record.id)
  await tap('Copy report for spreadsheet')
  assert.match(copies[1],/45\t30\t75\tReviewed the schedule/)

  await tap('Family sign-ins')
  assert.equal(reads,0)
  assert.equal(find('Copy draft'),undefined)
  await tap('Awaiting sign-in  ·  2')
  assert.match(text(),/Selim Tarek/)
  assert.doesNotMatch(text(),/Younes Tarek/)
  await tap('New access and WhatsApp')
  await tap('Preview WhatsApp')
  assert.equal(copies.length,2)
  await tap('Copy draft')
  assert.ok(text().includes(copies[2]))
  const oldCopy = find('Copy draft')!.onPress!
  await render('coordinator')
  await React.act(async () => {await oldCopy()})
  assert.equal(copies.length,3)
  assert.equal(find('Family sign-ins'),undefined)
  await render('manager','en','usage',false)
  assert.equal(reads,0)
  stale = true
  await tap('Load family sign-ins')
  assert.match(text(),/Student records changed/)
  assert.equal(find('Copy displayed list'),undefined)
  stale = false
  await tap('Load family sign-ins')
  assert.equal(reads,2)
  await tap('Copy displayed list')
  assert.doesNotMatch(copies[3],/example.invalid|810201|http|@/)
  await render('manager','ar','usage',false)
  await tap('معاينة واتساب')
  await tap('نسخ المسودة')
  assert.match(copies[4],/أهلًا بأسرة/)
  assert.ok(text().includes(copies[4]))
  const [first,second] = data.subscriptions
  data = {...data,subscriptions:[
    {...first,status:'expired',start:'2026-11-01',end:'2026-11-30'},
    {...second,status:'paused'}
  ]}
  await render('manager','en','stops')
  await tap('Copy annual summary')
  assert.match(copies[5],/Cases in selected year\t2/)
  assert.match(copies[5],/Gap inferred from terms\t1/)
  assert.doesNotMatch(copies[5],/Travel|PRIVATE|Leila|Younes/)
  await tap('View all cases for 2026')
  assert.match(text(),/Travel/)
  assert.match(text(),/Gap inferred from terms/)
  assert.doesNotMatch(text(),/Leila/)
  await type('Find student or branch','يونس')
  assert.match(text(),/Younes/)
  assert.doesNotMatch(text(),/Travel/)
  await tap('Review subscription')
  assert.deepEqual(visits.pop(),{name:'student',id:first.studentId,sub:'subscription'})
  await tap('All reasons')
  await tap('View nonrenewals (1)')
  assert.match(text(),/Term end/)
  assert.doesNotMatch(text(),/Travel/)
  await tap('All reasons')
  await render('manager','ar','stops')
  await tap('عرض الحالات بلا تاريخ (1)')
  assert.match(text(),/ليلى طارق/)
  assert.match(text(),/تاريخ القرار غير مسجّل/)
  assert.doesNotMatch(text(),/Travel|يونس طارق/)
  await tap('مراجعة الاشتراك')
  assert.deepEqual(visits.pop(),{name:'student',id:second.studentId,sub:'subscription'})
  await render('teacher')
  assert.match(text(),/unavailable/)
  assert.equal(saves.length,2)
})
