import assert from 'node:assert/strict'
import test from 'node:test'
import {dues, maintenance, refundEstimate, tuitionEntry} from '../billing/model.ts'
import {lessonClock} from '../core/lessonTime.ts'
import {applyBatch} from '../core/records.ts'
import {createSeed, demoActor, emptyAcademy} from '../core/seed.ts'
import type {Academy, Evaluation, Mutation, Subscription, T, Ticket} from '../core/types.ts'
import {decideTicket} from '../office/rules.ts'
import {review, stopDates, submission, type Draft} from './model.ts'
import {reviewStop, stopDate} from './stops.ts'
import {applicationQuote, prepareWithdrawals, validWithdrawalQuote, withdrawalIssue, withdrawalSummary} from './withdrawal.ts'

const at=new Date('2026-06-21T21:07:48.456Z'), later=new Date('2026-06-26T11:30:00Z')
const day=lessonClock(at), english:T=(_,en)=>en
const term:Subscription={id:'jun',studentId:'s1',activity:'online',status:'active',sessions:4,start:'2026-06-15',end:'2026-06-30'}
const draft:Draft={action:'withdraw',termId:term.id,starts:'immediate',lessonId:'',note:'Test',email:'',duration:'',code:'',makeup:false}
function dataForTest():Academy {
  const {students,people}=createSeed(at)
  return {...emptyAcademy(),students,people,subscriptions:[{...term}],
    lessons:[{id:'class',title:'Test',titleEn:'Test',date:'2026-06-25',time:'15:00',duration:30,activity:'online',
      status:'scheduled',teacherId:'t1',studentIds:['s1','s2']}],
    entries:[tuitionEntry(term,{amount:'5000',mode:'current',cadence:'half',currency:'USD'},'m1',at.toISOString()),
      {kind:'receipt',id:'first',authorId:'p1',studentId:'s1',createdAt:at.toISOString(),
        fields:{purpose:'subscription',status:'approved',month:'2026-06',currency:'USD',amount:'3005',support:'600'}}]}
}
const family=(data:Academy)=>({actor:demoActor('parent',data),data,student:data.students[0],lang:'en' as const,t:english})
function newRequest(data:Academy) {
  const p=family(data)
  const result=review(p,draft,day)
  assert.ok('requests' in result)
  return submission(p,result.requests,['request'],'2025-02-01T03:00:00Z')[0]
}
function pending(data=dataForTest()) {
  const changes=[newRequest(data)]
  assert.ok(prepareWithdrawals(data,changes,family(data).actor,at))
  return applyBatch(data,changes)
}
const close:Mutation={collection:'subscriptions',record:{...term,status:'expired'}}
const approve=(ticket:Ticket):Mutation=>({collection:'tickets',record:{...ticket,status:'approved',response:'Reviewed'}})

test('immediate is explicit even when both scheduled options fall after the term, exact Cairo cutoff is enforced',()=>{
  const data=dataForTest(), p=family(data)
  for (const starts of stopDates(term,day.date)) {
    assert.ok(starts>term.end)
    const result=review(p,{...draft,starts},day)
    assert.ok('requests' in result && result.requests[0].starts===starts && !result.requests[0].preStart)
  }
  const request=newRequest(data)
  assert.equal(request.record.starts,undefined)
  assert.equal(request.record.withdrawalQuote,undefined)
  const boundary=Date.parse('2026-06-25T12:00:00Z')
  assert.ok('requests' in review(p,draft,lessonClock(new Date(boundary-1))))
  assert.ok('issue' in review(p,draft,lessonClock(new Date(boundary))))
  assert.equal(prepareWithdrawals(data,[request],p.actor,new Date(boundary)),false)
  data.lessons[0].status='cancelled'
  assert.ok(applicationQuote(data,term,lessonClock(later)))
  assert.equal(applicationQuote(data,term,lessonClock(new Date('2026-06-30T21:00:00Z'))),undefined)
  data.entries[0].fields.mode='next'
  assert.ok('issue' in review(p,draft,day))
  data.entries[0].fields.mode='current'
  data.entries.push({...data.entries[0],id:'conflict'})
  assert.equal(applicationQuote(data,term,day),undefined)
  data.entries=[]
  assert.ok('issue' in review(p,draft,day))
})

test('server time, oldest first, zero and accurate rounded estimates remain distinct from a payout',()=>{
  for (const [amount,expected] of [['3000','5'],['3005','0']] as const) {
    const data=dataForTest()
    const first={...term,id:'early',start:'2026-06-01',end:'2026-06-14',status:'expired' as const}
    data.subscriptions.push(first)
    data.entries.push(tuitionEntry(first,{amount,cadence:'half',currency:'USD',mode:'current'},'m1',at.toISOString()))
    const original=data.entries[1]
    const exceptions:Record<string,Record<string,string>>={trial:{period:'trial'},pending:{status:'pending'},different:{currency:'EGP'}}
    for (const [id,patch] of Object.entries(exceptions))
      data.entries.push({...original,id,fields:{...original.fields,...patch}})
    const result=pending(data)
    const t=result.tickets[0]
    assert.equal(t.createdAt,at.toISOString())
    assert.equal(t.withdrawalQuote?.paid,expected)
    assert.match(withdrawalSummary(t,english),expected==='5'?/0\.04 USD/:/0\.00 USD/)
    assert.match(withdrawalSummary(t,ar=>ar),/2026-06-22 00:07/)
    assert.equal(stopDate(t),undefined)
    assert.deepEqual(reviewStop(t,result.subscriptions,day.date),{date:'2026-06-22',term})
    assert.deepEqual(result.entries,data.entries)
    assert.deepEqual(result.subscriptions,data.subscriptions)
  }
})

test('delayed office approval preserves principal before the first lesson without recharging or transferring funds',t=>{
  t.mock.timers.enable({apis:['Date'],now:later})
  const data=pending(), actor=demoActor('manager',data)
  const changes=decideTicket({actor,data,t:english},'request',{status:'approved',response:'Reviewed',subscription:term},
    lessonClock(later).date,()=>'')
  assert.ok(Array.isArray(changes),String(changes))
  assert.ok(prepareWithdrawals(data,changes,actor,later))
  const next=applyBatch(data,changes)
  const updates=maintenance(next,later)
  assert.equal(updates.length,1)
  const closed=applyBatch(next,updates)
  assert.equal(closed.entries[0].fields.cancelledPaid,'3005')
  assert.equal(closed.entries[0].fields.startedPaid,undefined)
  assert.equal(closed.entries[0].fields.renew,'0')
  assert.deepEqual(closed.entries.slice(1),data.entries.slice(1))
  assert.deepEqual(closed.lessons,data.lessons)
  assert.deepEqual(dues(closed,'s1',lessonClock(later).date),[])
  closed.lessons[0].status='cancelled'
  closed.entries.push({...data.entries[1],id:'later-proof'})
  assert.deepEqual(maintenance(closed,later),[])
  assert.deepEqual(refundEstimate(closed,'s1',term.id,lessonClock(later)),
    {started:false,paid:3005n,currency:'USD',deduction:301n,estimate:2704n})
})

test('future priced terms are eligible before their start and cannot migrate to a successor',()=>{
  const data=dataForTest(), now=new Date('2026-06-03T12:00:00Z')
  const changes=[newRequest(data)]
  assert.ok(prepareWithdrawals(data,changes,family(data).actor,now))
  const record=changes[0].record
  assert.deepEqual(reviewStop(record,data.subscriptions,'2026-06-03'),{date:'2026-06-03',term})
  assert.equal(reviewStop(record,[{...term,id:'other'}],day.date)?.issue,'changed')
  assert.equal(reviewStop(record,data.subscriptions,'2026-07-01')?.issue,'ended')
  assert.equal(withdrawalIssue(data,record,english,now),undefined)
})

test('office must resolve changes or evidence of use manually, including unpublished attendance without exposing it',()=>{
  const data=pending(), original=data.tickets[0], actor=demoActor('manager',data)
  const evaluation:Evaluation={id:'one',lessonId:'class',teacherId:'t1',studentId:'s1',attendance:'present',
    notes:'PRIVATE',createdAt:later.toISOString(),published:false,behavior:1,tajweed:1,memorization:1,revision:1}
  data.lessons[0].status='complete'
  for (const attendance of ['present','late',undefined] as const) {
    data.evaluations=attendance?[{...evaluation,attendance}]:[]
    assert.match(withdrawalIssue(data,original,english,later)!,/manual review/)
    assert.equal(prepareWithdrawals(data,[approve(original),close],actor,later),false)
    assert.doesNotMatch(withdrawalSummary(original,english),/PRIVATE|lateness/)
  }
  data.evaluations=[{...evaluation,attendance:'absent'},{...evaluation,id:'second',studentId:'s2'}]
  assert.equal(withdrawalIssue(data,original,english,later),undefined)
  data.entries.push({...data.entries[1],id:'later'})
  assert.match(withdrawalIssue(data,original,english,later)!,/payments changed/)
  assert.equal(original.withdrawalQuote?.paid,'3005')
  assert.equal(prepareWithdrawals(data,[close,approve(original)],actor,later),false)
  assert.equal(prepareWithdrawals(data,[close],actor,later),false)
  assert.ok(prepareWithdrawals(data,[{collection:'tickets',record:{...original,status:'rejected',response:'Review'}}],actor,later))
})

test('a non-unique time requires manual review when applying or approving a pending withdrawal',()=>{
  const data=dataForTest()
  const october:Subscription={...term,start:'2026-10-15',end:'2026-10-31'}
  data.subscriptions=[october]
  data.entries[0]=tuitionEntry(october,{amount:'5000',mode:'current',cadence:'half',currency:'USD'},'m1',at.toISOString())
  data.entries[1].fields.month='2026-10'
  data.lessons[0].date='2026-10-29'
  const request=newRequest(data)
  const filed=pending(data)
  const p=family(data), now=new Date('2026-10-20T13:00Z'), clock=lessonClock(now)
  data.lessons[0].time='23:30'
  assert.equal(applicationQuote(data,october,clock),undefined)
  assert.equal(prepareWithdrawals(data,[request],p.actor,now),false)
  const result=review(p,draft,clock)
  assert.ok('issue' in result)
  assert.match(result.issue,/Cairo.*manually/)
  const arabic=review({...p,lang:'ar',t:ar=>ar},draft,clock)
  assert.ok('issue' in arabic)
  assert.match(arabic.issue,/القاهرة.*مراجعة الإدارة/)
  filed.lessons=[{...data.lessons[0]}]
  const original=filed.tickets[0]
  assert.match(withdrawalIssue(filed,original,english,now)!,/Cairo.*manual review/)
  const end:Mutation={collection:'subscriptions',record:{...october,status:'expired'}}
  assert.equal(prepareWithdrawals(filed,[approve(original),end],demoActor('manager',filed),now),false)
  assert.equal(original.status,'pending')
  assert.equal(original.withdrawalQuote?.paid,'3005')
})

test('invalid quotes, altered terms, duplicate applications and mixed approvals are rejected',()=>{
  const data=pending(), original=data.tickets[0], actor=demoActor('manager',data)
  const q=original.withdrawalQuote!
  for (const patch of [{paid:'-1'},{paid:'5001'},{paid:'00'},{currency:'EUR'},{extra:true},{paid:2}])
    assert.equal(validWithdrawalQuote({...q,...patch}),false)
  for (const patch of [{createdAt:later.toISOString()},{preStart:undefined},{starts:term.start},
    {withdrawalQuote:{...q,paid:'0'}},{stopTerm:{...original.stopTerm!,id:'next'}}])
    assert.equal(prepareWithdrawals(data,[approve({...original,...patch}),close],actor,later),false)
  const another={...original,id:'again',submittedBy:'another'}
  delete another.withdrawalQuote
  assert.equal(prepareWithdrawals(data,[{collection:'tickets',record:another}],{...family(data).actor,id:'another'},at),false)
  assert.equal(prepareWithdrawals(data,[approve(original)],actor,later),false)
  assert.equal(prepareWithdrawals(data,[approve(original),close,{collection:'lessons',record:data.lessons[0]}],actor,later),false)
  assert.equal(prepareWithdrawals(data,[approve(original),close],{...actor,role:'coordinator',branchScope:'other'},later),false)
  const cancel:Mutation={collection:'tickets',record:{...original,status:'cancelled'}}
  assert.equal(prepareWithdrawals(data,[cancel],{...family(data).actor,id:'another'},later),false)
  assert.ok(prepareWithdrawals(data,[cancel],family(data).actor,later))
  assert.deepEqual(maintenance(applyBatch(data,[cancel]),later),[])
})
