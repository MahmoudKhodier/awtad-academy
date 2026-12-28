import assert from 'node:assert/strict'
import test from 'node:test'
import {applyBatch} from '../core/records'
import {lessonClock} from '../core/lessonTime'
import type {Academy, Attendance, Entry, Subscription} from '../core/types'
import {lessonTermHoldFor} from './access'
import {balances, dues, maintenance, nextStart, nextTerm, paymentHold, plans, readPlan, refundEstimate, refundReviewNeeded,
  renewalWindow, suggestedPayment, termEnd, tuitionEntry, uplift, type Cadence} from './model'

const stamp='2024-06-05T10:00:00.000Z'
function sample(start='2024-06-01', cadence:Cadence='month') {
  const data:Academy={revision:0,students:[],people:[],lessons:[],evaluations:[],plan:[],tickets:[],registrations:[],
    notices:[],work:[],progress:[],subscriptions:[],entries:[]}
  data.students.push({id:'one',activity:'online',name:'اختبار',nameEn:'Test',email:'',teacherId:'t',branch:'A',code:'1',level:''})
  const term:Subscription={id:'original',activity:'online',studentId:'one',sessions:4,status:'active',
    start,end:termEnd(start,cadence)}
  data.subscriptions.push(term)
  data.entries.push(tuitionEntry(term,{amount:'10005',currency:'EGP',cadence,mode:'current'},'office',stamp))
  return data
}
function run(data:Academy, instant:string) {
  const changes=maintenance(data,new Date(instant))
  const next=applyBatch(data,changes)
  assert.deepEqual(maintenance(next,new Date(instant)),[])
  return next
}
function payment(data:Academy,amount:string,options:Record<string,string>={},studentId='one') {
  const row:Entry={kind:'receipt',authorId:'guardian',id:'r'+data.entries.length,createdAt:stamp,studentId,
    fields:{amount,status:'approved',month:'2024-06',currency:'EGP',purpose:'subscription',...options}}
  data.entries.push(row)
  return row
}
function lesson(data:Academy,date:string,attendance:Attendance) {
  const id='l'+data.lessons.length
  data.lessons.push({id,date,time:'12:00',teacherId:'t',studentIds:['one'],activity:'online',title:'',titleEn:'',
    duration:30,status:'complete'})
  data.evaluations.push({id:'e'+id,lessonId:id,studentId:'one',teacherId:'t',published:true,createdAt:stamp,
    attendance,memorization:0,revision:0,tajweed:0,behavior:0,notes:''})
  return data.lessons.at(-1)!
}

test('Cairo midnight triggers exactly one July uplift even for two half-month renewals',()=>{
  const base=sample('2024-06-15','half')
  const original=structuredClone(base)
  assert.deepEqual(maintenance(base,new Date('2024-06-30T20:59:59.999Z')),[])
  const july=run(base,'2024-06-30T21:00:00Z')
  assert.deepEqual(base,original)
  assert.equal(july.subscriptions[0].status,'expired')
  assert.deepEqual(july.subscriptions.map(s=>[s.start,s.end]),[
    ['2024-06-15','2024-06-30'],['2024-07-01','2024-07-14']])
  assert.equal(july.entries[1].fields.amount,'11006')
  assert.deepEqual(maintenance(july,new Date('2024-07-14T20:59:59Z')),[])
  const second=run(july,'2024-07-14T21:00:00Z')
  assert.equal(second.entries[2].fields.amount,'11006')
  assert.equal(second.subscriptions[2].end,'2024-07-31')
  assert.equal(uplift('9007199254740995','2023-11-01','2024-07-01'),'9907919180215095')
  assert.equal(uplift('999999999999999999','2024-06-30','2024-07-01'),undefined)
})

test('missed months compound once a year, including leap February and winter Cairo midnight',()=>{
  const base=sample('2023-12-01')
  assert.deepEqual(maintenance(base,new Date('2023-12-31T21:59:59Z')),[])
  const next=run(base,'2025-06-30T21:00:00Z')
  assert.equal(next.subscriptions.length,20)
  assert.equal(next.subscriptions[2].end,'2024-02-29')
  assert.equal(next.subscriptions[14].end,'2025-02-28')
  assert.equal(next.entries.at(-1)!.fields.amount,'12107')
  assert.equal(next.subscriptions.filter(s=>s.status==='active').length,1)
  assert.equal(new Set(next.entries.map(e=>e.id)).size,20)
  assert.equal(dues(next,'one','2025-07-01').length,20)
  const monthly=run(run(base,'2024-07-08T04:00:00Z'),'2025-06-30T21:00:00Z')
  assert.deepEqual(dues(next,'one','2025-07-01'),dues(monthly,'one','2025-07-01'))
})

test('legacy terms, paused or withdrawn terms and later manual subscriptions never infer a charge',()=>{
  const now=new Date('2024-08-20T09:00:00Z')
  for (const variant of ['opaque','paused','expired','manual','malformed','duplicate','transfer','overlap']) {
    const data=sample()
    if (variant==='opaque') data.entries=[]
    if (variant==='paused' || variant==='expired') data.subscriptions[0].status=variant
    if (variant==='manual') data.subscriptions.push({...data.subscriptions[0],id:'office',start:'2024-07-12',end:'2024-08-08'})
    if (variant==='malformed') data.entries[0].fields.amount='10.05'
    if (variant==='duplicate') data.entries.push({...data.entries[0],id:'conflict'})
    if (variant==='transfer') data.students[0].activity='onsite'
    if (variant==='overlap') data.subscriptions.push({...data.subscriptions[0],id:'old',start:'2024-04-01',end:'2024-07-02'})
    assert.deepEqual(maintenance(data,now),[],variant)
    if (variant==='opaque' || variant==='malformed' || variant==='duplicate') assert.deepEqual(dues(data,'one','2024-06-20'),[])
  }
  assert.equal(nextStart('2024-06-02','half'),'2024-06-15')
  assert.equal(nextStart('2024-06-15','half'),'2024-07-01')
  const anchor=sample()
  anchor.subscriptions[0].end='2024-06-22'
  anchor.entries[0]=tuitionEntry(anchor.subscriptions[0],{cadence:'month',mode:'next',currency:'USD',amount:'725',sessions:7},'m',stamp)
  assert.deepEqual(dues(anchor,'one','2024-06-30'),[])
  const next=run(anchor,'2024-07-01T11:00:00Z')
  assert.equal(next.subscriptions[1].sessions,7)
  assert.equal(next.subscriptions[1].start,'2024-07-01')
  assert.equal(dues(next,'one','2024-07-01')[0].amount,BigInt(798))
})

function replacement(cadence:Cadence='month',start='2027-01-01',end=termEnd(start,cadence)) {
  const data=sample('2027-01-01')
  payment(data,'3000',{month:'2027-01'})
  data.subscriptions[0].status='expired'
  const closed=run(data,'2027-01-02T09:00:00Z')
  assert.equal(closed.entries[0].fields.cancelledPaid,'3000')
  const term:Subscription={...closed.subscriptions[0],id:'manual',status:'active',start,end}
  closed.subscriptions.push(term)
  closed.entries.push(tuitionEntry(term,{mode:'next',cadence,currency:'EGP',amount:'10000'},'office','2027-01-03T09:00:00Z'))
  return closed
}

test('a same-date manual replacement renews once at the quoted rate in either record order',()=>{
  for (const reverseTerms of [false,true]) for (const reversePrices of [false,true]) {
    const data=replacement()
    if (reverseTerms) data.subscriptions.reverse()
    if (reversePrices) data.entries.reverse()
    const latest=plans(data,'one').at(-1)!
    assert.equal(renewalWindow(data,latest,'2027-01-31')?.start,'2027-02-01')
    assert.deepEqual(dues(data,'one','2027-01-31'),[])
    assert.deepEqual(maintenance(data,new Date('2027-01-31T21:59:59Z')),[])
    const feb=run(data,'2027-01-31T22:00:00Z')
    assert.deepEqual(dues(feb,'one','2027-02-01').map(d=>[d.start,d.amount,d.currency]),[['2027-02-01',10000n,'EGP']])
    const march='2027-03-03T09:00:00Z'
    const catchup=run(data,march)
    assert.deepEqual(dues(catchup,'one','2027-03-03'),dues(run(feb,march),'one','2027-03-03'))
    assert.deepEqual(dues(catchup,'one','2027-03-03').map(d=>[d.start,d.amount]),[
      ['2027-02-01',10000n],['2027-03-01',10000n]])
    assert.equal(catchup.subscriptions.filter(s=>s.status==='active').length,1)
    lesson(catchup,'2027-02-01','present')
    lesson(catchup,'2027-02-03','late')
    assert.equal(paymentHold(catchup,'one','2027-03-03',new Date(march)),true)
  }
})

test('a shorter replacement renews inside the cancelled span without reusing reserved payments',()=>{
  for (const reverse of [false,true]) {
    const data=replacement('half')
    if (reverse) {data.subscriptions.reverse();data.entries.reverse()}
    const seat={activity:'online' as const,date:'2027-01-15'}
    assert.equal(lessonTermHoldFor(data,'one')(seat),undefined)
    const renewed=run(data,'2027-01-14T22:00:00Z')
    assert.deepEqual(dues(renewed,'one',seat.date).map(d=>[d.start,d.end,d.remaining]),[['2027-01-15','2027-01-31',10000n]])
    assert.equal(lessonTermHoldFor(renewed,'one')(seat),undefined)
    const term=data.subscriptions.find(s=>s.id==='manual')!
    term.status='paused'
    assert.deepEqual(maintenance(data,new Date('2027-01-15T09:00:00Z')),[])
    assert.equal(lessonTermHoldFor(data,'one')(seat),'paused')
    term.status='active'
    data.entries.find(e=>e.fields.termId===term.id)!.fields.renew='0'
    assert.equal(lessonTermHoldFor(data,'one')(seat),'stopped')
    const stopped=run(data,'2027-01-14T22:00:00Z')
    assert.equal(lessonTermHoldFor(stopped,'one')(seat),'expired')
    assert.deepEqual(dues(stopped,'one',seat.date),[])
  }
})

test('a later replacement leaves gaps closed and a later cancellation never revives an older chain',()=>{
  const data=replacement('half','2027-01-05','2027-01-10')
  const hold=lessonTermHoldFor(data,'one')
  assert.equal(hold({activity:'online',date:'2027-01-04'}),'expired')
  assert.equal(hold({activity:'online',date:'2027-01-05'}),undefined)
  assert.equal(hold({activity:'online',date:'2027-01-11'}),'expired')
  assert.equal(hold({activity:'online',date:'2027-01-15'}),undefined)
  assert.equal(dues(run(data,'2027-01-15T09:00:00Z'),'one','2027-01-15').length,1)

  const earlier=replacement('month','2026-12-01')
  assert.deepEqual(maintenance(earlier,new Date('2027-02-01T09:00:00Z')),[])
  assert.equal(lessonTermHoldFor(earlier,'one')({activity:'online',date:'2027-02-01'}),'expired')
})

test('a conflicting placement or an unverified cancellation cannot authorize a replacement renewal',()=>{
  for (const variant of ['active','paused','later','overlap','started','review','malformed','duplicate']) {
    const data=replacement('half')
    const [original,manual]=data.subscriptions
    const [price]=data.entries
    if (variant==='active' || variant==='paused') data.subscriptions.push({...manual,id:'conflict',status:variant})
    if (variant==='later') data.subscriptions.push({...manual,id:'later',start:'2027-01-05',status:'expired'})
    if (variant==='overlap') data.subscriptions.push({...manual,id:'older',start:'2026-12-01',end:'2027-01-15',status:'paused'})
    if (variant==='started' || variant==='review') {
      delete price.fields.cancelledPaid
      price.fields[variant+'Paid']='0'
    }
    if (variant==='malformed') price.fields.cancelledPaid='-1'
    if (variant==='duplicate') data.entries.push({...price,id:'duplicate'})
    for (const reverse of [false,true]) {
      if (reverse) {data.subscriptions.reverse();data.entries.reverse()}
      const current=plans(data,'one').find(p=>p.term.id===manual.id)!
      assert.equal(renewalWindow(data,current,'2027-01-12'),undefined,variant)
      current.entry.fields.renew='0'
      const stopped=plans(data,'one').find(p=>p.term.id===manual.id)!
      assert.equal(renewalWindow(data,stopped,'2027-01-12'),undefined,variant+' resume')
      current.entry.fields.renew='1'
      assert.deepEqual(maintenance(data,new Date('2027-02-01T09:00:00Z')),[],variant)
      assert.ok(lessonTermHoldFor(data,'one')({activity:original.activity,date:'2027-02-01'}),variant)
    }
  }
})

test('a family stop preserves the current term, undo closes exactly at renewal',()=>{
  const data=sample()
  const plan=plans(data,'one')[0]
  assert.equal(renewalWindow(data,plan,'2024-06-30')?.amount,'11006')
  assert.equal(renewalWindow(data,plan,'2024-07-01'),undefined)
  plan.entry.fields.renew='0'
  assert.deepEqual(maintenance(data,new Date('2024-06-30T20:59:00Z')),[])
  const stopped=run(data,'2024-08-15T10:00:00Z')
  assert.equal(stopped.subscriptions.length,1)
  assert.equal(stopped.subscriptions[0].status,'expired')
  assert.equal(dues(stopped,'one','2024-08-15').length,1)
  plan.entry.fields.renew='1'
  assert.equal(run(data,'2024-07-01T09:00:00Z').subscriptions.length,2)
  assert.equal(nextTerm(plan)?.amount,'11006')
})

test('allocate only matching approved principal, oldest half first, and keep pending separate',()=>{
  const data=run(sample('2024-06-01','half'),'2024-07-01T09:00:00Z')
  data.entries[2].fields.currency='USD'
  payment(data,'6000',{support:'50000'})
  payment(data,'5000',{period:'full'})
  payment(data,'10',{period:'half'})
  payment(data,'1000',{status:'pending'})
  payment(data,'9000',{month:'2024-07',currency:'USD'})
  payment(data,'9999',{month:'2024-07'})
  payment(data,'9999',{currency:'USD'})
  const excluded:Entry['fields'][]=[{status:'rejected'},{purpose:'sponsorship'},{purpose:'change'},{period:'trial'},{month:'2024-05'}]
  for (const extra of excluded)
    payment(data,'50000',extra)
  payment(data,'99999',{},'two')
  const day='2024-07-05'
  const lines=dues(data,'one',day)
  assert.deepEqual(lines.map(d=>[d.paid,d.pending,d.remaining].map(String)),
    [['10005','0','0'],['1005','1000','9000'],['9000','0','2006']])
  assert.deepEqual(balances(data,'one',day).map(b=>[b.currency,String(b.remaining)]),[['EGP','9000'],['USD','2006']])
  assert.deepEqual(suggestedPayment(data,'one',day),{currency:'EGP',amount:'8000',month:'2024-06',period:'half'})
  payment(data,'50000',{status:'pending'})
  assert.equal(suggestedPayment(data,'one',day)?.currency,'USD')
  assert.equal(balances(data,'one',day)[0].remaining,BigInt(9000))
})

test('only published online consumption counts, including arrears, with immediate release on settlement',()=>{
  const data=run(sample('2024-06-01','half'),'2024-06-22T10:00:00Z')
  lesson(data,'2024-06-03','present')
  lesson(data,'2024-06-05','absent')
  lesson(data,'2024-06-08','excused')
  lesson(data,'2024-06-09','late').activity='onsite'
  lesson(data,'2024-06-10','present').status='cancelled'
  lesson(data,'2024-06-11','present').status='scheduled'
  lesson(data,'2024-06-26','present')
  lesson(data,'2024-06-15','late')
  const day='2024-06-22'
  data.evaluations.at(-1)!.published=false
  assert.equal(paymentHold(data,'one',day),false)
  data.evaluations.at(-1)!.published=true
  assert.equal(paymentHold(data,'one',day),true)
  assert.equal(paymentHold(data,'two',day),false)
  assert.equal(balances(data,'one',day)[0].amount,BigInt(20010))
  lesson(data,'2024-06-19','present')
  payment(data,'20009')
  const last=payment(data,'1',{status:'pending'})
  assert.equal(paymentHold(data,'one',day),true)
  last.fields.status='approved'
  assert.equal(paymentHold(data,'one',day),false)
  assert.equal(suggestedPayment(data,'one',day),undefined)
})

test('refund quotes use only approved money before first class and never issue a transfer',()=>{
  const data=sample()
  payment(data,'8005',{support:'999'})
  payment(data,'2000',{status:'pending'})
  lesson(data,'2024-06-01','absent').status='cancelled'
  lesson(data,'2024-06-03','present').status='scheduled'
  const unchanged=structuredClone(data)
  assert.deepEqual(refundEstimate(data,'one','original',{date:'2024-06-03',time:'11:59'}),
    {started:false,currency:'EGP',paid:BigInt(8005),deduction:BigInt(801),estimate:BigInt(7204)})
  assert.equal(refundEstimate(data,'one','original',{date:'2024-06-03',time:'12:00'})?.estimate,BigInt(0))
  assert.deepEqual(data,unchanged)
  data.subscriptions[0].status='expired'
  const withdrawn=run(data,'2024-06-02T12:00:00Z')
  assert.deepEqual(dues(withdrawn,'one','2024-07-20'),[])
  assert.equal(withdrawn.entries.filter(e=>e.kind==='receipt').length,2)
})

test('a cancellation leaves the approved principal for manual settlement, never shared with another half',()=>{
  const data=sample('2024-06-01','half')
  const second=sample('2024-06-15','half').subscriptions[0]
  second.id='second'
  data.subscriptions.push(second)
  data.entries.push(tuitionEntry(second,{mode:'current',cadence:'half',currency:'EGP',amount:'10005'},'m',stamp))
  payment(data,'5000')
  data.subscriptions[0].status='expired'
  const closed=run(data,stamp)
  payment(closed,'2000')
  assert.equal(dues(closed,'one','2024-06-17')[0].remaining,BigInt(8005))
  assert.equal(refundEstimate(closed,'one','original',{date:'2024-06-16',time:'12:00'})?.estimate,BigInt(4500))
})

test('uncertain Cairo starts stay in review after schedule edits, time passing and later payments',()=>{
  for (const [date,time,before,after] of [
    ['2026-04-24','00:30','2026-04-23T21:59:59Z','2026-04-24T11:00:00Z'],
    ['2026-10-29','23:30','2026-10-29T19:59:59Z','2026-10-30T11:00:00Z'],
  ]) {
    const month=date.slice(0,7)
    const data=sample(month+'-01')
    lesson(data,date,'late').time=time
    const plan=plans(data,'one')[0]
    for (const instant of [before,after]) {
      const clock=lessonClock(new Date(instant))
      assert.equal(refundReviewNeeded(data,plan,clock),true)
      assert.equal(refundEstimate(data,'one','original',clock),undefined)
      assert.deepEqual(maintenance(data,new Date(instant)),[])
    }
    data.subscriptions[0].status='expired'
    const closed=run(data,after)
    const entry=closed.entries[0]
    assert.equal(entry.fields.reviewPaid,'0')
    const invalid:Record<string,string>[]=[{startedPaid:'0'},{cancelledPaid:'0'},{reviewPaid:'-1'},{reviewPaid:'10006'},
      {renew:'1'},{mode:'next'}]
    for (const patch of invalid)
      assert.equal(readPlan(closed.subscriptions[0],{...entry,fields:{...entry.fields,...patch}}),undefined)
    assert.equal(readPlan({...closed.subscriptions[0],status:'active'},entry),undefined)
    closed.lessons=[]
    payment(closed,'2000',{month})
    const future=new Date('2027-01-01T12:00:00Z')
    assert.deepEqual(maintenance(closed,future),[])
    assert.equal(dues(closed,'one','2027-01-01',future)[0].remaining,8005n)
    assert.equal(refundEstimate(closed,'one','original',lessonClock(future)),undefined)
  }
})

test('an unresolved minute cannot hide a real start, count as an extra lesson or affect other terms',()=>{
  const data=sample('2026-10-01')
  const at=lessonClock(new Date('2026-10-30T10:00Z'))
  payment(data,'3000',{month:'2026-10'})
  const uncertain=lesson(data,'2026-10-29','present')
  uncertain.time='23:30'
  const quote=()=>refundEstimate(data,'one','original',at)
  for (const patch of [{activity:'onsite' as const},{status:'cancelled' as const},{studentIds:['two']},{date:'2025-10-30'}]) {
    data.lessons=[{...uncertain,...patch}]
    assert.equal(quote()?.estimate,2700n)
  }
  data.lessons=[uncertain]
  lesson(data,'2026-10-29','present').time='22:30'
  for (const reverse of [false,true]) {
    if (reverse) data.lessons.reverse()
    assert.equal(quote()?.started,true)
    assert.equal(quote()?.estimate,0n)
    assert.equal(dues(data,'one',at.date,at)[0].consumed,1)
    assert.equal(paymentHold(data,'one',at.date,at),false)
  }
  data.subscriptions[0].status='expired'
  const closed=run(data,new Date(at.stamp).toISOString())
  assert.equal(closed.entries[0].fields.startedPaid,'3000')
  assert.equal(closed.entries[0].fields.reviewPaid,undefined)
})

test('a repeated current minute needs its instant, while a recorded cutoff remains authoritative',()=>{
  const data=sample('2026-10-01')
  const noInstant={date:'2026-10-29',time:'23:15'}
  assert.equal(refundEstimate(data,'one','original',noInstant),undefined)
  for (const stamp of ['2026-10-29T20:15Z','2026-10-29T21:15Z']) {
    assert.equal(refundEstimate(data,'one','original',lessonClock(new Date(stamp)))?.started,false)
  }
  data.subscriptions[0].status='expired'
  payment(data,'3000',{month:'2026-10'})
  const closed=run(data,'2026-10-29T21:15Z')
  lesson(closed,'2026-10-29','present').time='23:15'
  assert.equal(refundEstimate(closed,'one','original',noInstant)?.estimate,2700n)
  assert.equal(refundReviewNeeded(closed,plans(closed,'one')[0],noInstant),false)
})
