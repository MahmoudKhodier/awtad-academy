import assert from 'node:assert/strict'
import test from 'node:test'
import {dues, plans, tuitionEntry} from '../src/billing/model.ts'
import {displayRefund, officeUnpaid, subscriptionChecks, withBillingView} from '../src/billing/projection.ts'
import {emptyAcademy} from '../src/core/seed.ts'
import type {Actor, Student, Subscription} from '../src/core/types.ts'
import {sessionState} from './policy.ts'
import {policiesReady} from './specialist.ts'

const now=new Date('2026-06-10T09:00:00Z')
const day='2026-06-10'
const staff:Actor={role:'coordinator',id:'local',name:'Synthetic',studentIds:['a','outside']}
const scopes=new Map([[staff.id,'North']])
function school() {
  const data=emptyAcademy()
  const child:Student={id:'a',code:'a',name:'One',nameEn:'One',branch:'North',activity:'online',level:'',email:'',teacherId:'t'}
  data.students.push(child,{...child,id:'outside',branch:'South'},{...child,id:'unassigned'})
  for (const {id} of data.students) {
    const term:Subscription={id:'june-'+id,studentId:id,activity:'online',start:'2026-06-01',end:'2026-06-30',
      sessions:8,status:'active'}
    data.subscriptions.push(term)
    data.entries.push(tuitionEntry(term,{mode:'current',cadence:'month',amount:'10000',currency:'EGP'},'office',now.toISOString()),
      {id:'payment-'+id,studentId:id,kind:'receipt',createdAt:now.toISOString(),authorId:'parent',
        fields:{month:'2026-06',currency:'EGP',purpose:'subscription',status:'approved',amount:'3000'}})
  }
  for (const n of [1,2,3]) {
    const id='mixed-'+n
    data.lessons.push({id,studentIds:['a','outside'],activity:'online',date:'2026-06-0'+n,time:'09:00',duration:30,
      status:'complete',teacherId:'teacher-private',title:'Private lesson',titleEn:'Private lesson',meetingId:'Private room'})
    data.evaluations.push({id:'eval-'+id,lessonId:id,studentId:'a',teacherId:'teacher-private',attendance:n===1?'present':'late',
      published:true,createdAt:now.toISOString(),notes:'Private notes',revision:0,memorization:0,tajweed:0,behavior:0})
  }
  return data
}

test('session sends only capped billing decisions for assigned children in this branch',async t=>{
  await policiesReady
  t.mock.timers.enable({apis:['Date'],now})
  const academy=school()
  const original=structuredClone(academy)
  const {actor,data}=sessionState({actor:staff,academy},scopes)
  assert.deepEqual(academy,original)
  assert.deepEqual(data.lessons,[])
  assert.deepEqual(data.evaluations,[])
  assert.deepEqual(actor.billingView,{revision:0,minute:now.getTime()/60000,children:[
    {studentId:'a',unpaid:2,refunds:[{termId:'june-a',estimate:null}]},
  ]})
  assert.doesNotMatch(JSON.stringify({actor,data}),/outside|unassigned|private|mixed-|eval-/i)
  const items=dues(data,'a',day)
  assert.equal(items[0].remaining,BigInt(7000))
  assert.equal(officeUnpaid(actor,data,'a',items),2)
  const quote=displayRefund(actor,data,plans(data,'a')[0])
  assert.equal(quote?.started,true)
  assert.equal(quote?.estimate,BigInt(0))
  const nextMinute=now.getTime()+60000, midnight=Date.parse('2026-06-10T21:00:00Z')
  assert.equal(officeUnpaid(actor,data,'a',items,nextMinute),2)
  assert.equal(displayRefund(actor,data,plans(data,'a')[0],nextMinute)?.started,true)
  assert.equal(officeUnpaid(actor,data,'a',items,midnight),null)
  assert.equal(displayRefund(actor,data,plans(data,'a')[0],midnight),undefined)
  assert.equal(subscriptionChecks(actor,data,new Set(['a']),'2026-06')[0].unpaid,2)
  assert.equal(subscriptionChecks({...staff,role:'manager'},academy,new Set(['a']),'2026-06')[0].unpaid,2)
  for (const role of ['manager','parent','teacher','coordinator'] as const)
    assert.equal(sessionState({actor:{...staff,role},academy},undefined).actor.billingView,undefined)
  assert.equal(withBillingView({...actor,studentIds:[]},academy,data,now).billingView,undefined)
  assert.equal(withBillingView({...actor,branchScope:'South'},academy,data,now).billingView,undefined)
  assert.equal(withBillingView(actor,academy,{...data,revision:1},now).billingView,undefined)
})

test('one unpaid lesson, full settlement and pre-start refunds update on a new projection',async t=>{
  await policiesReady
  t.mock.timers.enable({apis:['Date'],now})
  const academy=school()
  const read=()=>sessionState({actor:staff,academy},scopes)
  academy.evaluations[0].published=false
  academy.evaluations[1].attendance='excused'
  assert.equal(read().actor.billingView?.children[0].unpaid,1)
  academy.entries[1].fields.amount='10000'
  assert.equal(read().actor.billingView?.children[0].unpaid,0)
  academy.entries[1].fields.amount='3000'
  for (const l of academy.lessons) l.status='cancelled'
  const {actor,data}=read()
  const plan=plans(data,'a')[0],items=dues(data,'a',day)
  assert.equal(displayRefund(actor,data,plan)?.estimate,BigInt(2700))
  assert.equal(officeUnpaid(actor,data,'a',items),0)
  const noView={...actor,billingView:undefined}
  for (const invalid of [noView,{...actor,studentIds:[]},{...actor,branchScope:'South'},
    {...actor,billingView:{...actor.billingView!,revision:1}}]) {
    assert.equal(displayRefund(invalid,data,plan),undefined)
    assert.equal(officeUnpaid(invalid,data,'a',items),null)
  }
  const later=now.getTime()+60000
  assert.equal(displayRefund(actor,data,plan,later),undefined)
  assert.equal(officeUnpaid(actor,data,'a',items,later),null)
})

test('withdrawal decisions already stored on the term do not require a calendar projection',async t=>{
  await policiesReady
  t.mock.timers.enable({apis:['Date'],now})
  for (const marker of ['cancelledPaid','startedPaid']) {
    const academy=school()
    academy.subscriptions[0].status='expired'
    Object.assign(academy.entries[0].fields,{renew:'0',[marker]:'3000'})
    const {actor,data}=sessionState({actor:staff,academy},scopes)
    assert.deepEqual(actor.billingView?.children[0].refunds??[],[])
    const quote=displayRefund({...actor,billingView:undefined},data,plans(data,'a')[0])
    assert.equal(quote?.started,marker==='startedPaid')
    assert.equal(quote?.estimate,marker==='startedPaid'?BigInt(0):BigInt(2700))
  }
})

test('a hidden first start closes the quote before either lesson counts toward a hold',async t=>{
  await policiesReady
  t.mock.timers.enable({apis:['Date'],now})
  const academy=school()
  academy.lessons=academy.lessons.slice(0,2).map(l=>({...l,date:day,time:'12:00'}))
  const {actor,data}=sessionState({actor:staff,academy},scopes)
  assert.equal(displayRefund(actor,data,plans(data,'a')[0])?.started,true)
  assert.equal(actor.billingView?.children[0].unpaid,0)
  const later=withBillingView(actor,academy,data,new Date(now.getTime()+30*60000))
  assert.equal(later.billingView?.children[0].unpaid,2)
})
