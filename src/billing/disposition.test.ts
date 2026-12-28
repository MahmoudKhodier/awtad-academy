import assert from 'node:assert/strict'
import test from 'node:test'
import {maintainSchool} from '../core/maintenance'
import {applyBatch} from '../core/records'
import {createSeed, demoActor, emptyAcademy} from '../core/seed'
import {clockAt} from '../core/time'
import type {Academy, Mutation, Subscription, T} from '../core/types'
import {decideTicket, saveStudent, saveSubscription} from '../office/rules'
import {demoBookings} from '../requests/reservations'
import {assertDemoBilling, english, renewalIssue} from './guards'
import {dues, plans, readPlan, refundEstimate, tuitionEntry} from './model'

const june=new Date('2026-06-25T12:00:00Z'), september=new Date('2026-09-05T12:00:00Z')
const day=clockAt(june).date
const term:Subscription={id:'june',studentId:'s1',activity:'online',start:'2026-06-01',end:'2026-06-30',sessions:8,status:'active'}
const july:Subscription={...term,id:'july',start:'2026-07-01',end:'2026-07-31'}
const arabic:T=ar=>ar

function school(mode:'current'|'next'='current') {
  const {students,people}=createSeed(june)
  const data:Academy={...emptyAcademy(),students,people,subscriptions:[{...term}],
    entries:[tuitionEntry(term,{mode,cadence:'month',currency:'EGP',amount:'10000'},'m1',june.toISOString()),
      {id:'receipt',kind:'receipt',authorId:'p1',studentId:'s1',createdAt:june.toISOString(),
        fields:{purpose:'subscription',month:'2026-06',status:'approved',currency:'EGP',amount:'3000'}}],
    tickets:[{id:'renew',kind:'renew',studentId:'s1',submittedBy:'p1',message:'Renew',status:'pending',createdAt:june.toISOString()}]}
  return data
}
const office=(data:Academy,t=english)=>({data,actor:demoActor('manager',data),t})
function demo(data:Academy,changes:Mutation[]|string,now=june) {
  assert.ok(Array.isArray(changes),String(changes))
  const applied=applyBatch(data,demoBookings(data,changes,office(data).actor,now))
  assertDemoBilling(data,applied,changes,now)
  return maintainSchool(applied,now).data
}

test('program changes need a reviewed pause, keep prior debt, and cannot revive skipped months',()=>{
  for (const mode of ['current','next'] as const) {
    const before=school(mode)
    const away={...before.students[0],activity:'onsite' as const}
    assert.match(String(saveStudent(office(before),away)),/Pause the online term/)
    assert.match(String(saveStudent(office(before,arabic),away)),/أوقف اشتراك/)
    assert.throws(()=>demo(before,[{collection:'students',record:away}]),/INVALID/)
    const consent={termId:term.id,revision:before.revision}
    for (const stale of [{...consent,termId:'old'},{...consent,revision:42}])
      assert.equal(typeof saveStudent(office(before),away,'',stale),'string')
    const paused=demo(before,saveStudent(office(before),away,'',consent))
    assert.equal(paused.subscriptions[0].status,'paused')
    assert.equal(typeof saveSubscription(office(paused),term,day),'string')
    assert.throws(()=>demo(paused,[{collection:'subscriptions',record:term}]),/INVALID/)
    const back=demo(paused,saveStudent(office(paused),before.students[0]),september)
    assert.equal(back.subscriptions.length,1)
    assert.equal(back.subscriptions[0].status,'paused')
    assert.deepEqual(dues(back,'s1','2026-09-05').map(d=>d.remaining),mode==='current'?[7000n]:[])
    assert.throws(()=>demo(back,[{collection:'subscriptions',record:term}],september),/INVALID/)
    assert.deepEqual(maintainSchool(back,september).changes,[])
    const continuous=maintainSchool(before,september).data
    assert.deepEqual(dues(continuous,'s1','2026-09-05').filter(d=>d.month>'2026-06').map(d=>d.amount),[11000n,11000n,11000n])
    assert.deepEqual(maintainSchool(continuous,september).changes,[])
  }
})

test('stranded old instructions require explicit suspension on return, ordinary edits and unpriced terms stay usable',()=>{
  const legacy=school()
  const online=legacy.students[0]
  legacy.students[0]={...online,activity:'camp'}
  assert.throws(()=>demo(legacy,[{collection:'students',record:online}],september),/INVALID/)
  const returned=demo(legacy,saveStudent(office(legacy),online,'',{termId:'june',revision:0}),september)
  assert.deepEqual(returned.subscriptions,[{...term,status:'paused'}])
  assert.equal(demo(legacy,saveStudent(office(legacy),{...legacy.students[0],level:'new'})).students[0].level,'new')
  legacy.entries=[]
  assert.equal(demo(legacy,saveStudent(office(legacy),online),september).subscriptions.length,1)
})

test('a manual successor respects both auto-renew and the family undo window in rules and raw demo batches',()=>{
  const approve={status:'approved' as const,response:'ok',subscription:july}
  for (const renew of ['0','1']) {
    const data=school()
    data.entries[0].fields.renew=renew
    const warning=renewalIssue(data,july,day,english)
    assert.match(String(warning),/family renewal decision/)
    assert.equal(saveSubscription(office(data),july,day),warning)
    assert.equal(decideTicket(office(data),'renew',approve,day,()=>''),warning)
    assert.match(String(decideTicket(office(data,arabic),'renew',approve,day,()=>'')),/قرار التجديد/)
    const ticket:Mutation={collection:'tickets',record:{...data.tickets[0],status:'approved'}}
    const row:Mutation={collection:'subscriptions',record:july}
    for (const changes of [[ticket],[row],[ticket,row],[row,ticket]]) assert.throws(()=>demo(data,changes),/INVALID/)
    assert.equal(data.tickets[0].status,'pending')
    assert.equal(demo(data,decideTicket(office(data),'renew',{...approve,status:'rejected'},day,()=>'')).tickets[0].status,'rejected')
    assert.equal(demo(data,saveSubscription(office(data),{...july,activity:'onsite'},day)).subscriptions.length,2)
    const boundary=new Date('2026-06-30T21:00:00Z')
    const next=maintainSchool(data,boundary).data
    const decision=decideTicket(office(next),'renew',approve,'2026-07-01',()=>'')
    if (renew==='0') assert.equal(demo(next,decision,boundary).tickets[0].status,'approved')
    else assert.match(String(decision),/priced term/)
  }
  const legacy=school()
  legacy.entries=[]
  assert.equal(demo(legacy,decideTicket(office(legacy),'renew',approve,day,()=>'')).subscriptions.length,2)
})

test('both withdrawal outcomes and quoted principal survive calendar edits, later payments and replay',()=>{
  for (const started of [true,false]) {
    const data=school()
    data.lessons.push({id:'lesson',title:'Test',titleEn:'Test',activity:'online',studentIds:['s1'],teacherId:'t1',
      date:day,time:started?'15:00':'15:01',duration:30,status:'scheduled'})
    const closed=demo(data,saveSubscription(office(data),{...term,status:'expired'},day))
    const entry=closed.entries[0]
    assert.equal(entry.fields.renew,'0')
    assert.equal(entry.fields[started?'startedPaid':'cancelledPaid'],'3000')
    assert.equal(entry.updatedAt,june.toISOString())
    const quote={started,paid:3000n,currency:'EGP',deduction:started?0n:300n,estimate:started?0n:2700n}
    closed.lessons[0].status=started?'cancelled':'complete'
    const tomorrow=new Date('2026-06-26T08:00:00Z')
    assert.deepEqual(maintainSchool(closed,tomorrow).changes,[])
    assert.deepEqual(dues(closed,'s1',day).map(d=>d.remaining),started?[7000n]:[])
    closed.entries.push({...closed.entries[1],id:'later'})
    assert.deepEqual(dues(closed,'s1',day).map(d=>d.remaining),started?[4000n]:[])
    for (const now of [tomorrow,september]) {
      assert.deepEqual(maintainSchool(closed,now).changes,[])
      assert.deepEqual(refundEstimate(closed,'s1',term.id,clockAt(now)),quote)
    }
    assert.equal(closed.entries.length,3)
  }
})

test('only one valid frozen outcome is accepted, with zero distinct from an unmarked historical expiry',()=>{
  const data=school()
  const expired:Subscription={...term,status:'expired'}
  data.subscriptions=[expired]
  data.entries=data.entries.slice(0,1)
  assert.deepEqual(maintainSchool(data,september).changes,[])
  const pre=maintainSchool(data,june).data
  assert.equal(pre.entries[0].fields.cancelledPaid,'0')
  const entry=data.entries[0]
  const zero={...entry,fields:{...entry.fields,renew:'0',startedPaid:'0'}}
  assert.ok(readPlan(expired,zero))
  assert.equal(readPlan(term,zero),undefined)
  const invalid:Record<string,string>[]=[{renew:'1'},{cancelledPaid:'0'},{mode:'next'},{startedPaid:'-1'},{startedPaid:'10001'}]
  for (const patch of invalid) assert.equal(readPlan(expired,{...zero,fields:{...zero.fields,...patch}}),undefined)
  data.entries.push({...entry,id:'duplicate'})
  assert.deepEqual(maintainSchool(data,june).changes,[])
})
