import assert from 'node:assert/strict'
import test from 'node:test'
import {dues, otherTuition, paymentHold, refundEstimate, suggestedPayment, tuitionEntry} from '../src/billing/model.ts'
import {emptyAcademy} from '../src/core/seed.ts'
import type {Actor, Entry, Student, Subscription, Ticket} from '../src/core/types.ts'
import {financeRows} from '../src/finance/model.ts'
import {sessionState, snapshot} from './policy.ts'
import {policiesReady} from './specialist.ts'

const now=new Date('2026-06-18T09:00:00Z')
const day='2026-06-18', stamp=now.toISOString()
const primary:Actor={role:'parent',id:'primary',name:'Family',studentIds:['a']}
const second:Actor={...primary,id:'other-guardian'}
const office:Actor={...primary,id:'office',role:'coordinator',studentIds:['a','b']}
const scoped=new Map([[office.id,'North']])
function proof(id:string,amount:string,fields:Entry['fields']={},authorId=second.id,studentId='a'):Entry {
  return {id,studentId,kind:'receipt',authorId,createdAt:stamp,fields:{month:'2026-06',currency:'EGP',
    purpose:'subscription',status:'approved',amount,...fields}}
}
function school(){
  const data=emptyAcademy()
  const child:Student={id:'a',code:'student-a',name:'One',nameEn:'One',branch:'North',activity:'online',level:'',email:'',teacherId:'t'}
  data.students.push(child,{...child,id:'b',branch:'South'})
  for(const [start,end] of [['01','14'],['15','30']]){
    const term:Subscription={id:'june-'+start,studentId:'a',activity:'online',start:'2026-06-'+start,end:'2026-06-'+end,
      sessions:4,status:'active'}
    data.subscriptions.push(term)
    data.entries.push(tuitionEntry(term,{mode:'current',cadence:'half',amount:'5000',currency:'EGP'},'office',stamp))
  }
  data.entries.push(proof('mine','800',{},primary.id),proof('other-proof','4200',{period:'full',support:'900',
    attachment:'private-attachment',supportAttachment:'private-donation',payer:'private-payer',walletLast4:'7172',
    response:'private-answer'}),proof('also-other','1600'),proof('other-pending','700',{status:'pending'}),
    proof('other-foreign','9000',{currency:'USD'}),proof('other-trial','8000',{period:'trial'}),
    proof('other-rejected','8200',{status:'rejected'}),proof('other-change','4000',{purpose:'change',changeId:'private-request'}),
    proof('other-support','9700',{purpose:'sponsorship'}),proof('other-month','8900',{month:'2026-05'}),
    proof('other-child','2000',{},second.id,'b'))
  return data
}

test('guardians see their own evidence only and share the same priced balance, pending amount and refund',async()=>{
  await policiesReady
  const academy=school(), original=structuredClone(academy)
  const data=snapshot(primary,academy,undefined,now)
  assert.deepEqual(data.entries.filter(e=>e.kind==='receipt').map(e=>e.id),['mine'])
  assert.deepEqual(data.sharedTuition,[
    {studentId:'a',month:'2026-06',currency:'EGP',status:'approved',amount:'5800'},
    {studentId:'a',month:'2026-06',currency:'EGP',status:'pending',amount:'700'},
  ])
  assert.doesNotMatch(JSON.stringify(data),/private-|other-|7172/)
  assert.deepEqual(dues(data,'a',day,now).map(d=>[d.paid,d.remaining,d.pending]),[[5000n,0n,0n],[1600n,3400n,700n]])
  const local={...academy,entries:financeRows({actor:primary,data:academy}),sharedTuition:otherTuition(primary,academy)}
  for(const scopedData of [data,local,snapshot(second,academy,undefined,now)]){
    assert.deepEqual(dues(scopedData,'a',day,now),dues(academy,'a',day,now))
    assert.deepEqual(suggestedPayment(scopedData,'a',day,now),{amount:'2700',currency:'EGP',month:'2026-06',period:'half'})
    assert.deepEqual(refundEstimate(scopedData,'a','june-15',{date:day,time:'12:00'}),
      refundEstimate(academy,'a','june-15',{date:day,time:'12:00'}))
  }
  assert.equal(otherTuition(primary,data).length,0)
  assert.deepEqual(academy,original)
})

test('no secondary balance leaks to staff, unlinked, absent or unrelated students and no extra collection on pending proof',async()=>{
  await policiesReady
  const academy=school()
  for(const actor of [office,{...office,role:'manager' as const},{...office,role:'teacher' as const},
      {...primary,studentIds:[]},{...primary,studentIds:['ghost']}]){
    assert.equal(snapshot(actor,academy).sharedTuition,undefined)
  }
  const {data}=sessionState({actor:office,academy},scoped)
  assert.ok(data.entries.some(e=>e.fields.attachment==='private-attachment'))
  assert.ok(!data.entries.some(e=>e.studentId==='b'))
  academy.entries.push(proof('pending-top-up','2700',{status:'pending'}))
  assert.equal(suggestedPayment(snapshot(primary,academy),'a',day,now),undefined)
  assert.equal(dues(snapshot(primary,academy),'a',day,now)[1].remaining,3400n)
  for(const d of ['15','16']){
    const id='lesson-'+d
    academy.lessons.push({id,studentIds:['a'],teacherId:'t',date:'2026-06-'+d,time:'09:00',duration:30,
      status:'complete',activity:'online',title:id,titleEn:id})
    academy.evaluations.push({id:'ev-'+id,lessonId:id,studentId:'a',teacherId:'t',attendance:'present',published:true,
      revision:8,memorization:8,behavior:8,tajweed:8,notes:'',createdAt:stamp})
  }
  assert.equal(paymentHold(snapshot(primary,academy),'a',day,now),true)
  for(const e of academy.entries) if(e.fields.status==='pending') e.fields.status='approved'
  assert.equal(paymentHold(snapshot(primary,academy),'a',day,now),false)
})

test('aggregates keep independent currencies and can exceed a single receipt limit without rounding',async()=>{
  await policiesReady
  const academy=school()
  const price=academy.entries.find(e=>e.fields.termId==='june-15')!
  price.fields.currency='USD'
  price.fields.amount='999999999999999999'
  academy.entries.push(proof('other-large','999999999999999999',{currency:'USD'}))
  const data=snapshot(primary,academy)
  assert.equal(data.sharedTuition?.find(r=>r.currency==='USD')?.amount,'1000000000000008999')
  assert.deepEqual(dues(data,'a',day,now),dues(academy,'a',day,now))
  assert.equal(dues(data,'a',day,now)[1].remaining,0n)
})

test('branch visibility covers all booked and applied dates and parent notices follow private requests',async()=>{
  await policiesReady
  const academy=school()
  const source={id:'local',date:'2026-06-22',time:'09:00',duration:30}
  const local={...source,studentIds:['a'],teacherId:'t',activity:'online' as const,status:'scheduled' as const,title:'Local',titleEn:'Local'}
  academy.lessons.push(local,{...local,id:'mixed',studentIds:['a','b']})
  const base:Ticket={kind:'change',id:'local-move',lessonId:'local',studentId:'a',message:'Move',submittedBy:second.id,
    status:'pending',createdAt:stamp,changeType:'permanent'}
  const booking={kind:'paid' as const,teacherId:'t',sourceDate:source.date,sourceTime:source.time,minutes:30}
  const rows:Ticket[]=[base,
    {...base,id:'other-source',booking:{...booking,sources:[source,{...source,id:'mixed'}]}},
    {...base,id:'other-occurrence',booking:{...booking,occurrences:[source,{...source,id:'mixed'}]}},
    {...base,id:'other-applied',appliedLessonIds:['local','mixed'],status:'approved'}]
  academy.tickets.push(...rows)
  for(const {id} of rows){
    academy.entries.push(proof('proof-'+id,'600',{purpose:'change',changeId:id}))
    academy.notices.push({id:'notice-'+id,studentId:'a',date:day,read:false,title:id,body:id,route:{name:'request',id}})
  }
  const visible=sessionState({actor:office,academy},scoped)
  assert.deepEqual(visible.data.tickets.map(t=>t.id),['local-move'])
  assert.deepEqual(visible.data.entries.filter(e=>e.fields.changeId).map(e=>e.id),['proof-local-move'])
  assert.deepEqual(visible.data.notices.map(n=>n.id),['notice-local-move'])
  assert.doesNotMatch(JSON.stringify(visible),/mixed|other-source|other-applied|other-occurrence/)
  assert.deepEqual(snapshot(primary,academy).notices,[])
  assert.equal(snapshot(second,academy).notices.length,4)
  assert.equal(snapshot({...office,role:'manager'},academy).tickets.length,4)
})
