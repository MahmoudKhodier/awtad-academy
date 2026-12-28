import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import { createSeed, demoActor } from '../core/seed'
import { applyBatch } from '../core/records'
import { dayLabel, timeLabel } from '../core/time'
import type { Lang, Mutation, Route, ScreenProps, Ticket } from '../core/types'
import { clearRequestDrafts } from './drafts'

// Exercise the mounted pickers, history visits and in-flight saves in memory.
test('guardian requests keep the selected child, lesson, times and return visit',async suite=>{
  const at=new Date('2026-12-10T08:00:00Z')
  suite.mock.timers.enable({apis:['Date'],now:at})
  const {createRoot}=require('react-dom/client') as {
    createRoot:(host:unknown)=>{render:(element:React.ReactNode)=>void;unmount:()=>void}}
  const restore:(()=>void)[]=[]
  for (const [name,value] of Object.entries({window:{HTMLIFrameElement:class {}},IS_REACT_ACT_ENVIRONMENT:true})) {
    const old=Object.getOwnPropertyDescriptor(globalThis,name)
    Object.defineProperty(globalThis,name,{configurable:true,value})
    restore.push(()=>{if (old) Object.defineProperty(globalThis,name,old);else Reflect.deleteProperty(globalThis,name)})
  }
  function mock(name:string,exports:unknown) {
    const id=require.resolve(name),old=require.cache[id]
    require.cache[id]={id,filename:id,loaded:true,exports} as NodeModule
    restore.push(()=>{if (old) require.cache[id]=old;else delete require.cache[id]})
  }
  type Props={selected?:boolean;accessibilityLabel?:string;detail?:string;label?:string;disabled?:boolean;text?:string;onPress?:()=>unknown;value?:string;onChangeText?:(s:string)=>void}
  const controls=new Set<Props>()
  function Control(p:Props) {
    React.useLayoutEffect(()=>{controls.add(p);return ()=>{controls.delete(p)}},[p])
    return null
  }
  const group=({children}:React.PropsWithChildren)=>children
  const txt=({children}:React.PropsWithChildren)=>React.createElement(Control,{text:React.Children.toArray(children).join('')})
  const action=({action}:{action?:React.ReactNode})=>action
  let lang:Lang='en'
  const t=(ar:string,en:string)=>lang==='ar'?ar:en
  mock('react-native',{View:group,Platform:{OS:'web'}})
  mock('lucide-react-native',new Proxy({}, {get:()=>()=>null}))
  mock('../ui',{Button:Control,Choice:Control,Field:Control,NoticeBox:Control,Txt:txt,Tag:Control,Tile:Control,Touch:Control,
    Stack:group,Row:group,Card:group,Split:group,Empty:action,Section:action,Line:()=>null,c:{},
    useLayout:()=>({t,lang,width:320,fontScale:1})})
  const root=createRoot({nodeType:1,tagName:'DIV',addEventListener(){},ownerDocument:{nodeType:9,addEventListener(){}}})
  suite.after(async()=>{
    try {await React.act(async()=>root.unmount())}
    finally {clearRequestDrafts();restore.reverse().forEach(f=>f())}
  })
  const {FamilyRequests}=require('./index') as typeof import('./index')
  const first='ls-s1-2026-12-10', second='ls-s1-2026-12-13'
  const visits:Route[]=[],saved:Mutation[][]=[]
  let data=createSeed(at)
  const save:ScreenProps['save']=async rows=>{saved.push(rows);data=applyBatch(data,rows);return true}
  async function show(route:Route,language:Lang='en',student='s1',override:Partial<ScreenProps>={}) {
    lang=language
    const p:ScreenProps={lang,route,actor:demoActor('parent',data),data,student:data.students.find(s=>s.id===student),
      busy:false,demo:true,t,toast(){},back(){},selectStudent(){},go:(name,params)=>visits.push({name,...params}),save,...override}
    await React.act(async()=>root.render(React.createElement(FamilyRequests,p)))
  }
  const text=()=>[...controls].map(c=>c.text||c.detail).filter(Boolean).join(' ')
  const matching=(label:string)=>[...controls].filter(c=>c.label===label || c.accessibilityLabel===label)
  const enabled=(label:string)=>matching(label).find(c=>!c.disabled)
  const time=(date:string,hour:string)=>dayLabel(date,lang)+' · '+timeLabel(hour,lang)
  async function press(label:string,index=0) {
    const click=matching(label).filter(c=>!c.disabled)[index]?.onPress
    assert.ok(click,'Missing '+label+' in '+[...controls].map(c=>c.label||c.accessibilityLabel).filter(Boolean).join(' / '))
    await React.act(async()=>{await click()})
  }
  async function type(label:string,s:string) {
    const change=enabled(label)?.onChangeText
    assert.ok(change,label)
    await React.act(async()=>change(s))
  }
  suite.beforeEach(async()=>{
    await React.act(async()=>root.render(null))
    clearRequestDrafts()
    data=createSeed(at)
    saved.length=visits.length=0
  })

  await suite.test('switching to make-up keeps the upcoming lesson and offers a paired excuse',async()=>{
    const route:Route={name:'change',id:first}
    await show(route)
    await press('Make-up lesson')
    assert.match(text(),/Send an excuse with the make-up request/)
    assert.ok(!enabled('Send request to office'))
    await show(route,'ar')
    await press('الاعتذار مع طلب تعويض')
    const paired=visits.pop()!
    assert.deepEqual(paired,{name:'excuse',id:first,sub:'makeup'})
    await show(paired,'ar')
    await press(time('2026-12-11','14:00'))
    await press('إرسال الاعتذار وطلب التعويض')
    assert.equal(saved.length,1)
    assert.deepEqual(saved[0].map(m=>m.collection==='tickets' && [m.record.kind,m.record.studentId,m.record.lessonId]),
      [['excuse','s1',first],['makeup','s1',first]])
    await show(visits.pop()!)
    await press('View lesson')
    assert.deepEqual(visits.pop(),{name:'lesson',id:first})
    await show(paired)
    assert.match(text(),/Request recorded/)
    assert.ok(enabled('Track request · Absence excuse · 1'))
    assert.ok(enabled('Track request · Make-up lesson · 2'))
    assert.ok(!enabled('Send excuse and make-up request'))
    await press('New request')
    assert.deepEqual(visits.pop(),{name:'request',sub:'new'})
    await show({name:'request',sub:'new'})
    await show({...paired})
    assert.doesNotMatch(text(),/Request recorded/)
    assert.ok(enabled('Track make-up request'))
    assert.equal(saved.length,1)
  })

  await suite.test('an approved excuse leads to a make-up for the same lesson, without an empty calendar',async()=>{
    data.tickets.push({id:'excused',studentId:'s1',submittedBy:'p1',lessonId:first,kind:'excuse',
      message:'Excused',status:'approved',createdAt:at.toISOString()})
    await show({name:'change',id:first})
    assert.match(text(),/already excused/)
    assert.doesNotMatch(text(),/No matching time|Choose a time from/)
    assert.ok(!enabled('Later dates'))
    await press('Request a make-up')
    const route=visits.pop()!
    assert.deepEqual(route,{name:'change',id:first,sub:'makeup'})
    await show(route)
    await press(time('2026-12-11','14:00'))
    await press('Send request to office')
    assert.equal(saved[0].length,1)
    const [m]=saved[0]
    assert.ok(m.collection==='tickets' && m.record.kind==='makeup' && m.record.lessonId===first)
  })

  await suite.test('an outdated calendar explains how to refresh while an excuse alone is still available',async()=>{
    const actor={...demoActor('parent',data),bookingView:{busy:[],manual:[],groups:[],counters:[],deliveryRevision:data.revision+1}}
    await show({name:'change',id:first},'en','s1',{actor})
    assert.match(text(),/schedule changed.*Refresh records/)
    assert.doesNotMatch(text(),/No matching time|No published opening/)
    await press('Open settings to refresh records')
    assert.deepEqual(visits.pop(),{name:'settings'})
    await show({name:'excuse',id:first},'ar','s1',{actor})
    assert.ok(enabled('إرسال الاعتذار'))
    await press('مع طلب تعويض')
    assert.match(text(),/تغيّر الجدول/)
    assert.ok(!enabled('إرسال الاعتذار وطلب التعويض'))
    await press('اعتذار فقط')
    assert.ok(enabled('إرسال الاعتذار'))
    assert.equal(saved.length,0)
  })

  await suite.test('a new weekly row starts blank and only its own time is submitted',async()=>{
    await show({name:'change',id:first})
    await type('Reason for the change (optional)','Later this week')
    await press('Permanent change')
    assert.doesNotMatch(text(),/Details changed while you were editing/)
    const friday=time('2026-12-11','14:00')
    await press(friday)
    await press('Change another weekly time')
    await press('13 Dec 2026 · 5:00 PM · Quran circle')
    assert.equal(matching(friday).length,2)
    assert.equal(matching(friday).filter(c=>c.selected).length,1)
    assert.ok(!enabled('Send requests together'))
    await press(time('2026-12-12','20:30'),1)
    await press('Send requests together')
    assert.equal(saved.length,1)
    assert.deepEqual(saved[0].map(m=>m.collection==='tickets' && [m.record.lessonId,m.record.requestedDate,m.record.requestedTime]),
      [[first,'2026-12-11','14:00'],[second,'2026-12-12','20:30']])
    await show(visits.pop()!)
    await press('Permanent change · 12 Dec 2026 · 8:30 PM · Pending review')
    assert.deepEqual(visits.pop(),{name:'request',id:saved[0][1].record.id})
  })

  await suite.test('reselecting a length or date keeps both extras and paging exposes a hidden choice',async()=>{
    await show({name:'change',id:first,sub:'extra'})
    await press('2')
    await press(time('2026-12-15','14:00'))
    await press(time('2026-12-15','14:30'))
    await press('30 min')
    await press('Mid-month · 15 Dec 2026')
    assert.ok(enabled('Send requests together'))
    await press('1')
    await press('Later dates')
    assert.match(text(),/Selected time · 15 Dec 2026 · 2:00 PM/)
    await press('Clear selection')
    assert.ok(!enabled('Send request to office'))
    assert.doesNotMatch(text(),/Selected time ·/)
    assert.equal(saved.length,0)
  })

  await suite.test('an expired selection can be corrected even when just one term remains',async()=>{
    const term=data.subscriptions[0]
    data.subscriptions.push({...term,id:'old',status:'expired',start:'2026-10-01',end:'2026-10-31'})
    await show({name:'request',id:'old',sub:'pause'})
    assert.ok(!enabled('Send request to office'))
    await press('Online Quran · 26 Nov 2026 — 25 Dec 2026')
    await press('Mid-month · 15 Dec 2026')
    await press('Send request to office')
    const ticket=data.tickets.at(-1)!
    assert.equal(ticket.stopTerm?.id,term.id)
    await show(visits.pop()!)
    await press('View subscription')
    assert.deepEqual(visits.pop(),{name:'subscriptions',id:term.id})
    await show({name:'subscriptions',id:'old'})
    assert.ok(![...controls].some(c=>c.label?.includes('Pending review')))
    await press('All subscriptions')
    assert.deepEqual(visits.pop(),{name:'subscriptions'})
    await show({name:'subscriptions',id:term.id},'ar','s2')
    await press('عرض الاشتراكات')
    assert.deepEqual(visits.pop(),{name:'subscriptions'})
  })

  await suite.test('Back restores the search, filter and expanded rows only for that visit and student',async()=>{
    const history:Route={name:'request'}
    const base:Ticket={id:'original',status:'pending',kind:'change',changeType:'extra',submittedBy:'p1',
      lessonId:first,studentId:'s1',message:'Same message',createdAt:at.toISOString(),requestedDate:'2026-12-15'}
    for(let i=0;i<12;i++) data.tickets.push({...base,id:'row'+i,requestedTime:'14:'+String(i).padStart(2,'0')})
    await show(history)
    const search='Search requests and replies'
    await press('Schedule')
    await type(search,'same message')
    await press('Show more')
    const rows=()=>[...controls].filter(c=>c.accessibilityLabel?.startsWith('Details · Extra weekly lesson'))
    assert.equal(rows().length,12)
    assert.equal(new Set(rows().map(c=>c.accessibilityLabel)).size,12)
    await press(rows()[0].accessibilityLabel!)
    const details=visits.pop()!
    await show(details)
    await show(history)
    assert.equal(enabled(search)?.value,'same message')
    assert.ok(enabled('Schedule')?.selected)
    assert.equal(rows().length,12)
    await type(search,'2:11 PM')
    assert.equal(rows().length,1)
    await show(history,'en','s2')
    assert.equal(enabled(search),undefined)
    await show(details)
    await show({...history})
    assert.equal(enabled(search)?.value,'')
    assert.equal(rows().length,10)
  })

  await suite.test('a failed save updates the drafts list even if its size stays the same',async()=>{
    let finish!:(ok:boolean)=>void
    const route:Route={name:'request',sub:'support',id:first}
    await show(route,'en','s1',{save:()=>new Promise(resolve=>{finish=resolve})})
    await type('Your question for the office','Could the lesson start later?')
    let saving:unknown
    await React.act(async()=>{saving=enabled('Send question to office')!.onPress!()})
    assert.ok(!enabled('Saving…'))
    await show({name:'request'})
    assert.match(text(),/10 Dec 2026 · 5:00 PM · Saving…/)
    await React.act(async()=>{finish(false);await saving})
    assert.match(text(),/Save unconfirmed · Review request/)
    assert.doesNotMatch(text(),/Saving…/)
    await show(route)
    assert.equal(enabled('Your question for the office')?.value,'Could the lesson start later?')
    assert.equal(visits.length,0)
  })
})
