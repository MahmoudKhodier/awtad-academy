import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import {tuitionEntry} from '../billing/model.ts'
import {applyBatch} from '../core/records.ts'
import {createSeed, demoActor, emptyAcademy} from '../core/seed.ts'
import type {Academy, Lang, Route, ScreenProps, Subscription} from '../core/types.ts'
import {clearRequestDrafts} from './drafts.ts'
import {prepareWithdrawals} from './withdrawal.ts'

test('phone form selects immediate separately, tracks the original estimate and shows office exceptions in both languages',async t=>{
  const at=new Date('2026-06-20T12:15:00Z')
  t.mock.timers.enable({apis:['Date'],now:at})
  t.after(clearRequestDrafts)
  const {renderToStaticMarkup}=require('react-dom/server') as {renderToStaticMarkup:(node:React.ReactNode)=>string}
  function mock(name:string,exports:unknown) {
    const id=require.resolve(name), old=require.cache[id]
    require.cache[id]={id,filename:id,loaded:true,exports} as NodeModule
    t.after(()=>{if (old) require.cache[id]=old; else delete require.cache[id]})
  }
  mock('react-native',{...require('react-native-web'),useWindowDimensions:()=>({width:320,height:640,scale:1,fontScale:1})})
  mock('lucide-react-native',new Proxy({}, {get:()=>()=>null}))
  const ui=require('../ui') as typeof import('../ui')
  const actions=new Map<string,()=>unknown>()
  mock('../ui',{...ui,Button:(p:React.ComponentProps<typeof ui.Button>)=>{
    if (!p.disabled) actions.set(p.label,p.onPress)
    return React.createElement(ui.Button,p)
  },Choice:(p:React.ComponentProps<typeof ui.Choice>)=>{
    if (!p.disabled) actions.set(p.label,p.onPress)
    return React.createElement(ui.Choice,p)
  }})
  const {FamilyRequests}=require('./index') as typeof import('./index')
  const {Requests}=require('../office/requests') as typeof import('../office/requests')
  const {students,people}=createSeed(at)
  const term:Subscription={id:'jun',studentId:'s1',activity:'online',sessions:4,start:'2026-06-15',end:'2026-06-30',status:'active'}
  let data:Academy={...emptyAcademy(),students,people,subscriptions:[term],
    lessons:[{id:'lesson',studentIds:['s1'],teacherId:'t1',activity:'online',title:'test',titleEn:'test',date:'2026-06-21',
      status:'scheduled',time:'12:00',duration:30}],
    entries:[tuitionEntry(term,{mode:'current',cadence:'half',amount:'10000',currency:'EGP'},'m1',at.toISOString()),
      {id:'proof',studentId:'s1',kind:'receipt',authorId:'p1',createdAt:at.toISOString(),
        fields:{purpose:'subscription',month:'2026-06',amount:'4005',currency:'EGP',status:'approved'}}]}
  function render(route:Route,lang:Lang='en') {
    actions.clear()
    const office=route.name==='requests', actor=demoActor(office?'manager':'parent',data)
    const p:ScreenProps={actor,route,lang,data,student:students[0],busy:false,demo:true,
      t:(ar,en)=>lang==='ar'?ar:en,selectStudent(){},back(){},go(){},toast(){},
      save:async changes=>{
        assert.ok(prepareWithdrawals(data,changes,actor,new Date()))
        data=applyBatch(data,changes)
        return true
      }}
    return renderToStaticMarkup(React.createElement(ui.Language.Provider,{value:lang},
      React.createElement(office?Requests:FamilyRequests,p)))
  }
  const form:Route={name:'request',sub:'withdraw',id:term.id}
  assert.match(render(form,'ar'),/الآن قبل أول حلقة/)
  assert.match(render(form),/Send for review only/)
  assert.ok(actions.has('Now, before the first lesson'))
  actions.get('Now, before the first lesson')!()
  assert.match(render(form,'ar'),/إرسال طلب الانسحاب الآن/)
  assert.doesNotMatch(render(form),/falls after the selected term|Send for review only/)
  assert.ok(actions.has('Request withdrawal now'))
  await actions.get('Request withdrawal now')!()
  assert.equal(data.tickets.length,1)
  const {id}=data.tickets[0]
  t.mock.timers.setTime(Date.parse('2026-06-22T12:00:00Z'))
  for (const route of [{name:'request',id},{name:'subscriptions'},{name:'requests',id}] as const) {
    assert.match(render(route,'ar'),/36\.04 EGP/)
    const html=render(route)
    assert.match(html,/Approved at submission/)
    assert.match(html,/36\.04 EGP/)
    assert.doesNotMatch(html,/non-refundable|Awaiting date|Preferred stop date|Invalid Date|NaN/)
  }
  assert.doesNotMatch(render(form),/Now, before the first lesson/)
  data.lessons[0].status='complete'
  data.evaluations=[{id:'e',lessonId:'lesson',studentId:'s1',teacherId:'t1',attendance:'present',published:false,
    memorization:4,revision:4,tajweed:4,behavior:4,notes:'PRIVATE',createdAt:new Date().toISOString()}]
  assert.match(render({name:'requests',id}),/Review lessons used/)
  assert.match(render({name:'requests',id},'ar'),/الحلقات المستخدمة/)
  assert.doesNotMatch(render({name:'request',id}),/PRIVATE|Attendance or lateness/)
})
