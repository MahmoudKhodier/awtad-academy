import test from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import type { Entry, Lang, Role, Route, ScreenProps } from '../core/types'
import { lessonStart } from '../core/lessonTime'
import { createSeed, demoActor } from '../core/seed'
import { applyBatch } from '../core/records'
import { clearRequestDrafts } from './drafts'
import { demoBookings } from './reservations'

test('phone booking form shows exact prices, upload choices, fallback and automatic changes in both languages',async t=>{
  const at=new Date('2027-07-01T18:30:00Z')
  t.mock.timers.enable({apis:['Date'],now:at})
  t.after(clearRequestDrafts)
  const {renderToStaticMarkup}=require('react-dom/server') as {renderToStaticMarkup:(node:React.ReactNode)=>string}
  function mock(name:string,exports:unknown) {
    const id=require.resolve(name), prior=require.cache[id]
    require.cache[id]={id,filename:id,loaded:true,exports} as NodeModule
    t.after(()=>{if (prior) require.cache[id]=prior; else delete require.cache[id]})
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
  const data=createSeed(at)
  const term={...data.subscriptions[0],start:'2027-07-01',end:'2027-07-31'}
  data.subscriptions=[term]
  data.lessons=[{...data.lessons[0],id:'lesson',date:'2027-07-02',time:'03:30'}]
  data.entries=[
    {id:'first',kind:'slot',staffId:'t1',authorId:'t1',createdAt:at.toISOString(),
      fields:{day:'4',time:'14:00',duration:'60',active:'1'}},
    {id:'second',kind:'slot',staffId:'t1',authorId:'t1',createdAt:at.toISOString(),
      fields:{day:'5',time:'04:00',duration:'30',active:'1'}},
  ]
  data.tickets=[]
  let current=data
  const navigations:Route[]=[]
  function render(route:Route,lang:Lang='en',role:Role='parent') {
    actions.clear()
    const actor=demoActor(role,current)
    const p:ScreenProps={lang,route,data:current,actor,student:current.students[0],demo:true,busy:false,
      t:(ar,en)=>lang==='ar'?ar:en,back(){},selectStudent(){},toast(){},
      go:(name,params)=>{navigations.push({name,...params})},
      save:async changes=>{
        current=applyBatch(current,demoBookings(current,changes,actor,at))
        return true
      }}
    const Screen=route.name==='requests'?Requests:FamilyRequests
    return renderToStaticMarkup(React.createElement(ui.Language.Provider,{value:lang},React.createElement(Screen,p)))
  }
  const click=(part:string)=>{
    const action=[...actions.entries()].find(([key])=>key.includes(part))
    assert.ok(action,'Missing '+part+' in '+[...actions.keys()].join(', '))
    return action[1]()
  }
  const extra:Route={name:'change',id:'lesson',sub:'extra'}
  render(extra)
  click('15 July')
  assert.match(render(extra),/No time is reserved/)
  await click('Send request to office')
  const legacy=navigations.pop()!
  assert.match(render(legacy),/No fee on file for this request/)
  assert.match(render(legacy,'ar'),/حالة الدفع/)
  current=data
  clearRequestDrafts()
  data.entries.push({id:'fees',kind:'bookingFees',studentId:'s1',authorId:'m1',createdAt:at.toISOString(),
    fields:{termId:term.id,activity:'online',start:term.start,end:term.end,sessions:'8',currency:'EGP',
      original:'40000',minute:'101',permanent:'4000'}})
  assert.match(render({name:'requests'},'en','manager'),/Set schedule change fees/)
  assert.doesNotMatch(render({name:'requests'},'en','coordinator'),/Set schedule change fees/)
  assert.match(render({name:'requests',sub:'bookingFees'},'ar','manager'),/رسوم تغيير حلقات/)
  render(extra)
  click('15 July')
  const summary=render(extra)
  assert.match(summary,/90\.90 EGP/)
  assert.match(summary,/400\.00 EGP/)
  assert.match(summary,/Reserve times for 24 hours/)
  assert.match(render(extra,'ar'),/لاحقًا/)
  render(extra)
  click('Now')
  render(extra)
  await click('Save request and open receipt')
  const held=current.tickets[0]
  assert.deepEqual(navigations.pop(),{name:'payments',id:held.id,sub:'change'})
  const detail:Route={name:'request',id:held.id}
  assert.match(render(detail),/21:30:00 Cairo time/)
  assert.match(render(detail,'ar'),/آخر موعد للإيصال/)
  assert.match(render({name:'requests',id:held.id},'en','manager'),/Leave pending/)
  assert.ok(!actions.has('Apply change'))
  const active=current, office:Route={name:'requests',id:held.id}
  assert.match(render(detail),/Add receipt for this request/)
  current=applyBatch(active,[{collection:'subscriptions',record:{...term,status:'paused'}}])
  assert.match(render(detail),/The original term changed.*Do not transfer money/)
  assert.ok(!actions.has('Add receipt for this request'))
  assert.match(render(detail,'ar'),/لا تحوّل أي مبلغ/)
  assert.ok(!actions.has('رفع إيصال لهذا الطلب'))
  click('مراسلة الإدارة')
  assert.deepEqual(navigations.pop(),{name:'request',sub:'support'})
  assert.match(render(office,'en','manager'),/The original term changed/)
  assert.ok(!actions.has('Apply change'))
  const receipt:Entry={id:'proof',studentId:held.studentId,authorId:held.submittedBy,createdAt:at.toISOString(),kind:'receipt',
    fields:{purpose:'change',changeId:held.id,amount:held.booking!.amount!,currency:'EGP',month:'2027-07',status:'pending',
      attachment:'data:application/pdf;base64,JVBERi0='}}
  current=applyBatch(active,[{collection:'entries',record:receipt}])
  const start=lessonStart(held.booking!.occurrences![0])
  t.mock.timers.setTime(start-1)
  assert.match(render(detail),/Receipt under review/)
  t.mock.timers.setTime(start)
  assert.match(render(detail),/A lesson has already started.*review the payment manually/)
  assert.ok(!actions.has('Add receipt for this request'))
  assert.match(render(office,'ar','manager'),/يلزم مراجعة المبلغ يدويًا/)
  assert.ok(!actions.has('اعتماد التغيير'))
  current=applyBatch(current,[{collection:'entries',record:{...receipt,fields:{...receipt.fields,status:'approved',reviewerId:'m1'}}}])
  assert.match(render(detail,'ar'),/تسوية المبلغ يدويًا/)
  assert.match(render(office,'en','manager'),/Manual settlement.*no automatic refund/)
  assert.ok(!actions.has('Apply change'))
  assert.match(render({name:'requests'},'en','manager'),/Manual settlement/)
  t.mock.timers.setTime(at.getTime())
  current=data
  const direct:Route={name:'change',id:'lesson'}
  render(direct)
  click('2 July')
  assert.match(render(direct,'ar'),/تأكيد تغيير الحلقة مجانًا/)
  render(direct)
  await click('Confirm free lesson change')
  assert.equal(current.lessons[0].time,'04:00')
  assert.equal(current.tickets[0].status,'approved')
  const confirmation=render(navigations.pop()!)
  assert.match(confirmation,/Lesson moved and teacher notified/)
  assert.match(confirmation,/Free · No receipt needed/)
})
