import assert from 'node:assert/strict'
import test from 'node:test'
import { apiFor } from '../core/client'
import { applyBatch } from '../core/records'
import { createSeed, demoActor, emptyAcademy } from '../core/seed'
import { lessonClock, lessonStart } from '../core/lessonTime'
import { maintainSchool } from '../core/maintenance'
import type { Academy, Entry, Lesson, Mutation, Role, Subscription, Ticket } from '../core/types'
import { nextTerm, plans, renewalChange, termEnd, tuitionEntry, type Cadence } from '../billing/terms'
import { decide, monthTotals, prepare } from '../finance/model'
import { eligibleChange } from '../finance/policy'
import { decideTicket } from '../office/rules'
import { bookingIssue, deadline, feeFor, reserved, validBooking } from './booking'
import { extraDates, plannedLessons } from './calendar'
import { feeRows, feeTarget, nextFeeWindow } from './feeWindows'
import { receiptFollowUps } from './followUp'
import { demoBookings } from './reservations'
import { familyScope } from './scope'
import { changeTerms } from './terms'

const today=new Date('2026-06-27T17:00:00Z')
const rollover=new Date('2026-06-30T21:00:00Z')
const stamp=today.toISOString()
const source:Lesson={id:'source',date:'2026-06-29',time:'10:00',teacherId:'t1',studentIds:['s1'],
  title:'Reading',titleEn:'Reading',duration:30,activity:'online',status:'scheduled'}
const extra:Ticket={id:'extra',kind:'change',lessonId:'source',studentId:'s1',submittedBy:'p1',
  changeType:'extra',duration:30,requestedWeeks:5,starts:'2026-07-01',requestedDate:'2026-07-01',
  requestedTime:'09:00',status:'pending',message:'Weekly lesson',createdAt:stamp}
const longer:Ticket={...extra,id:'longer',changeType:'duration',duration:45,requestedDate:'2026-07-06',
  requestedTime:'10:00',requestedWeeks:undefined}
const record=(entry:Entry):Mutation=>({collection:'entries',record:entry})
const request=(ticket:Ticket):Mutation=>({collection:'tickets',record:ticket})
function fixture(cadence:Cadence='month',firstHalf=false) {
  const {people,students}=createSeed(today)
  const start=cadence==='month'||firstHalf?'2026-06-01':'2026-06-15'
  const term:Subscription={id:'june',studentId:'s1',activity:'online',sessions:8,start,
    end:termEnd(start,cadence),status:'active'}
  const instruction=tuitionEntry(term,{amount:'10005',currency:'EGP',cadence,mode:'current'},'m1','2026-06-01T01:00:00Z')
  const current:Entry={id:'current',kind:'bookingFees',studentId:'s1',authorId:'m1',createdAt:stamp,
    fields:{termId:term.id,activity:'online',start,end:term.end,sessions:'8',currency:'EGP',minute:'1'}}
  const slot=(day:string,time:string):Entry=>({id:'slot'+day,kind:'slot',authorId:'t1',staffId:'t1',createdAt:stamp,
    fields:{day,time,duration:'60',active:'1'}})
  const data:Academy={...emptyAcademy(),people,students,subscriptions:[term],entries:[
    current,instruction,slot('3','09:00'),slot('1','10:30')],
    lessons:[source,...['06','13','20','27'].map(d=>({...source,id:'week'+d,date:'2026-07-'+d}))]}
  const next=nextTerm(plans(data,'s1')[0])!
  const price:Entry={...current,id:'future',fields:{...current.fields,renewal:instruction.id,
    start:next.start,end:next.end,currency:'USD',minute:'123'}}
  return {data,term,price,instruction}
}
function priceRequest(data:Academy,t:Ticket=extra,at=today) {
  const booking=changeTerms(data,'s1',t,lessonClock(at),true)
  assert.ok(booking && booking!=='invalid')
  return {...t,booking}
}
function proof(ticket:Ticket):Entry {
  return {id:'proof',kind:'receipt',studentId:'s1',authorId:'p1',createdAt:stamp,fields:{status:'pending',
    purpose:'change',month:'2026-06',amount:ticket.booking?.amount??'1',currency:'USD',changeId:ticket.id,
    attachment:'data:application/pdf;base64,JVBERi0='}}
}
function save(data:Academy,role:Role,changes:Mutation[],at=today) {
  return applyBatch(data,demoBookings(data,changes,demoActor(role,data),at))
}
function toggle(data:Academy) {
  const change=renewalChange(data,demoActor('parent',data),plans(data,'s1')[0],today)
  assert.ok(change)
  return applyBatch(data,[change])
}

test('cancelled tuition releases only the dates of a verified replacement, before and after renewal',()=>{
  const day='2026-06-10', next='2026-06-15'
  for (const reverse of [false,true]) {
    const {data,term,price}=fixture('half',true)
    const original:Subscription={...term,id:'cancelled',status:'expired',end:'2026-06-30'}
    const closed=tuitionEntry(original,{mode:'current',amount:'20000',currency:'EGP',cadence:'month'},'m1',stamp)
    closed.fields.renew='0'
    closed.fields.cancelledPaid='0'
    data.subscriptions.push(original)
    data.entries.push(closed,price)
    if (reverse) {data.subscriptions.reverse();data.entries.reverse()}
    assert.equal(nextFeeWindow(data,term,day)?.term.start,next)
    assert.equal(feeFor(data,'s1',source,next,day)?.fees.minute,'123')
    const issued=maintainSchool(data,new Date('2026-06-14T21:00:00Z')).data
    const active=issued.subscriptions.filter(s=>s.status==='active')
    assert.equal(active.length,1)
    assert.equal(active[0].start,next)
    assert.equal(feeTarget(issued,price,next)?.term.id,active[0].id)
    assert.equal(feeFor(issued,'s1',source,next,next)?.fees.minute,'123')
    for (const snapshot of [data,issued]) {
      const at=snapshot===data?day:next
      for (const entries of [
        snapshot.entries.filter(e=>e.id!==closed.id),
        [...snapshot.entries,{...closed,id:'another'}],
        snapshot.entries.map(e=>e.id===closed.id?{...closed,fields:{...closed.fields,cancelledPaid:'-1'}}:e),
      ]) assert.equal(feeTarget({...snapshot,entries},price,at),undefined)
      const later={...original,id:'withdrawn',start:'2026-06-12'}
      assert.equal(feeTarget({...snapshot,subscriptions:[...snapshot.subscriptions,later]},price,at),undefined)
    }
  }
})

test('future rate is separate, manager-authorized, exact and available for one renewal only',tc=>{
  tc.mock.timers.enable({apis:['Date'],now:today})
  const {data,term,price}=fixture()
  const target=nextFeeWindow(data,term,'2026-06-27')!
  assert.equal(target.term.start,'2026-07-01')
  assert.equal(target.tuition?.amount,'11006')
  assert.equal(feeFor(data,'s1',source,'2026-07-01'),undefined)
  assert.equal(feeFor(data,'s1',source,'2026-06-29')?.fees.minute,'1')
  for (const role of ['parent','teacher','coordinator'] as const) assert.throws(()=>save(data,role,[record(price)]))
  for (const fields of [{renewal:'wrong'},{termId:'wrong'},{start:'2026-07-15'},{end:'2026-07-14'},
      {sessions:'9'},{permanent:'100'},{original:'11006'},{minute:'123.00'},{minute:'0'},{currency:'GBP'}] as Entry['fields'][])
    assert.throws(()=>save(data,'manager',[record({...price,fields:{...price.fields,...fields}})]))
  assert.throws(()=>save(data,'manager',[record({...price,studentId:'s2'})]))
  const published=save(data,'manager',[record(price)])
  assert.throws(()=>save(published,'manager',[record({...price,id:'duplicate'})]))
  assert.throws(()=>save(published,'manager',[record({...price,id:'current'})]))
  assert.deepEqual(published.subscriptions,[term])
  assert.equal(feeFor(published,'s1',source,'2026-06-29')?.fees.minute,'1')
  assert.equal(feeFor(published,'s1',source,'2026-07-01')?.fees.minute,'123')
  assert.equal(feeFor(published,'s1',source,'2026-08-01'),undefined)
  assert.equal(feeFor(published,'s2',source,'2026-07-01'),undefined)
  assert.equal(priceRequest(published).booking.amount,'18450')
  assert.equal(priceRequest(published,longer).booking.amount,'7380')
  const july=maintainSchool(published,rollover).data
  const actual=july.subscriptions.find(s=>s.status==='active')!
  assert.equal(feeTarget(july,price,'2026-07-01')?.term.id,actual.id)
  assert.deepEqual(feeRows(july,{term:actual},'2026-07-01'),[price])
  assert.throws(()=>save(july,'manager',[record({...price,id:'under-new-term',fields:{
    ...data.entries[0].fields,termId:actual.id,start:actual.start,end:actual.end}})],rollover))
  const edited=save(july,'manager',[record({...price,fields:{...price.fields,minute:'222',permanent:'2000'}})],rollover)
  assert.equal(feeFor(edited,'s1',source,'2026-07-18','2026-07-01')?.fees.minute,'222')
  assert.equal(feeFor(edited,'s1',source,'2026-08-01','2026-07-01'),undefined)
})

test('no price or opt-out gives review only, never a request to pay or implied consent after publication',tc=>{
  tc.mock.timers.enable({apis:['Date'],now:today})
  const {data,price}=fixture()
  const parent=demoActor('parent',data)
  const manual=priceRequest(data)
  assert.equal(manual.booking.kind,'review')
  assert.equal(manual.booking.amount,undefined)
  assert.equal(validBooking({...manual.booking,amount:'1'}),false)
  assert.equal(deadline(manual),undefined)
  assert.throws(()=>save(data,'parent',[request(extra)]))
  const pending=save(data,'parent',[request(manual)])
  assert.deepEqual(reserved(pending),[])
  const changed=save(pending,'manager',[record(price)])
  for (const snapshot of [pending,changed,maintainSchool(changed,rollover).data]) {
    assert.equal(eligibleChange(manual,'p1','s1',snapshot,parent),false)
    assert.equal(prepare(parent,snapshot,proof(manual)).issue,'change')
    assert.throws(()=>save(snapshot,'parent',[record(proof(manual))]))
    assert.equal(receiptFollowUps(snapshot.tickets,snapshot.entries,Date.now(),snapshot).size,0)
  }
  assert.equal(bookingIssue(pending,manual),'term')
  assert.equal(priceRequest(toggle(changed)).booking.kind,'review')
  assert.equal(priceRequest(changed).booking.kind,'hold')
  assert.throws(()=>save({...changed,tickets:[]},'parent',[request(manual)]))
  const legacy={...data,entries:data.entries.filter(e=>e.kind!=='tuition')}
  assert.equal(changeTerms(legacy,'s1',extra,lessonClock(today),true),undefined)
  assert.equal(eligibleChange(extra,'p1','s1',legacy,parent),true)
})

test('first and second halves bill only exact weekly dates and protect the whole proof period',()=>{
  const {data,price}=fixture('half')
  const priced=save(data,'manager',[record(price)])
  const extraHalf={...extra,requestedWeeks:2}
  assert.deepEqual(extraDates(priced,'s1',source,extra.requestedDate!,'2026-06-27'),['2026-07-01','2026-07-08'])
  const first=priceRequest(priced,extraHalf)
  assert.equal(first.booking.amount,'7380')
  assert.equal(first.booking.end,'2026-07-14')
  const change=priceRequest(priced,longer)
  assert.equal(change.booking.amount,'3690')
  assert.deepEqual(change.booking.occurrences?.map(o=>o.id),['week06','week13'])
  const calendar={...familyScope({actor:demoActor('parent',priced),student:priced.students[0],data:priced})!,data:priced}
  assert.equal(plannedLessons(calendar,{move:'duration',lesson:source,starts:longer.starts!,duration:45},
    longer.starts!,'10:00',lessonClock(today)).length,2)
  assert.equal(changeTerms(priced,'s1',extra,lessonClock(today),true),'invalid')
  assert.equal(priceRequest(priced,{...extra,starts:'2026-07-15',requestedDate:'2026-07-15',requestedWeeks:3}).booking.kind,'review')
  const dayBefore=new Date('2026-06-30T06:00Z')
  const julySource={...source,date:'2026-07-06'}
  const late={...priced,lessons:[julySource]}
  assert.equal(changeTerms(late,'s1',extraHalf,lessonClock(dayBefore),true),'invalid')
  const delayed=priceRequest(late,{...extraHalf,requestedWeeks:1,requestedDate:'2026-07-08'},dayBefore)
  assert.equal(delayed.booking.amount,'3690')
  const midnight=applyBatch(priced,[record({...data.entries[2],fields:{...data.entries[2].fields,time:'00:00'}})])
  assert.equal(changeTerms(midnight,'s1',{...extraHalf,requestedTime:'00:00'},lessonClock(today),true),'invalid')
  const mid=fixture('half',true),day=new Date('2026-06-10T09:00Z')
  const second=save(mid.data,'manager',[record(mid.price)],day)
  const extraJune=priceRequest(second,{...extra,starts:'2026-06-15',requestedDate:'2026-06-17',requestedWeeks:2},day)
  assert.equal(extraJune.booking.start,'2026-06-15')
  assert.equal(extraJune.booking.original,'10005')
  assert.deepEqual(extraJune.booking.occurrences?.map(o=>o.date),['2026-06-17','2026-06-24'])
})

test('conditional reservations freeze the accepted amount and reject opt-outs, pauses, overlaps and manual substitutes',tc=>{
  tc.mock.timers.enable({apis:['Date'],now:today})
  const {data,term,price}=fixture()
  const published=save(data,'manager',[record(price)])
  const ticket=priceRequest(published)
  const held=save(published,'parent',[request(ticket)])
  const updated=save(held,'manager',[record({...price,fields:{...price.fields,minute:'333'}})])
  assert.equal(updated.tickets[0].booking?.amount,'18450')
  assert.equal(bookingIssue(updated,ticket),undefined)
  assert.equal(bookingIssue(toggle(updated),ticket),'renewalUnavailable')
  assert.throws(()=>save(toggle(updated),'parent',[record(proof(ticket))]))
  assert.equal(bookingIssue(toggle(toggle(updated)),ticket),undefined)
  const cancelled=maintainSchool(toggle(updated),new Date(Date.parse(deadline(ticket)!))).data
  assert.equal(cancelled.tickets[0].status,'cancelled')
  assert.deepEqual(reserved(cancelled),[])
  const receipt=proof(ticket)
  const pending=save(updated,'parent',[record(receipt)])
  const office=demoActor('manager',data)
  const decision=decide(receipt,office,'approved','')
  assert.equal(prepare(office,pending,decision,receipt).issue,'change')
  assert.throws(()=>save(pending,'manager',[record(decision)]))
  const follow=(d:Academy)=>receiptFollowUps(d.tickets,d.entries,Date.now(),d).get(ticket.id)
  assert.equal(follow(pending)?.waitingForRenewal,true)
  assert.equal(follow(toggle(pending))?.issue,'renewalUnavailable')
  for (const terms of [[{...term,status:'paused' as const}],[{...term,status:'expired' as const}],
    [term,{...term,id:'manual',start:'2026-07-01',end:'2026-07-31'}],
    [term,{...term,id:'overlap',start:'2026-05-15',end:'2026-07-01'}]])
    assert.equal(bookingIssue({...pending,subscriptions:terms},ticket),'renewalUnavailable')
  tc.mock.timers.setTime(rollover.getTime())
  const stopped=maintainSchool(toggle(pending),rollover).data
  assert.equal(stopped.subscriptions.length,1)
  assert.equal(stopped.entries.find(e=>e.id===receipt.id)?.fields.status,'pending')
  assert.equal(stopped.tickets[0].status,'pending')
  assert.equal(follow(stopped)?.issue,'renewalUnavailable')
  assert.equal(prepare(office,stopped,decision,receipt).issue,'change')
  assert.equal(monthTotals(stopped.entries,'2026-06','USD').changes,BigInt(0))
  const active=maintainSchool(pending,rollover).data
  assert.equal(bookingIssue(active,ticket),undefined)
  assert.ok(prepare(office,active,decision,receipt).changes)
  const renewal=plans(active,'s1').at(-1)!
  const manual=applyBatch(active,[record({...renewal.entry,authorId:'m1'})])
  assert.equal(bookingIssue(manual,ticket),'renewalUnavailable')
  const different=applyBatch(active,[record({...renewal.entry,fields:{...renewal.entry.fields,amount:'1'}})])
  assert.equal(bookingIssue(different,ticket),'renewalUnavailable')
  const stopAugust=renewalChange(active,demoActor('parent',active),renewal,rollover)!
  assert.equal(bookingIssue(applyBatch(active,[stopAugust]),ticket),undefined)
  assert.equal(bookingIssue(active,ticket,lessonStart(ticket.booking.occurrences![0])),'time')
})

test('a half-month extension filed across Cairo midnight keeps its original deadline and exact two dates',tc=>{
  const night=new Date('2026-06-30T20:55:00Z')
  tc.mock.timers.enable({apis:['Date'],now:night})
  const {data,price}=fixture('half')
  // Select July's first original lesson. The June lesson is already over.
  const published=save(data,'manager',[record(price)],night)
  const quote=priceRequest(published,{...longer,lessonId:'week06'},night)
  const held=save(published,'parent',[request(quote)],night)
  const ticket=held.tickets[0]
  assert.equal(ticket.booking?.amount,'3690')
  assert.equal(deadline(ticket),'2026-07-01T20:55:00.000Z')
  tc.mock.timers.setTime(rollover.getTime())
  assert.equal(bookingIssue(held,ticket),'renewalUnavailable')
  const july=maintainSchool(held,rollover).data
  assert.equal(bookingIssue(july,ticket),undefined)
  const receipt=proof(ticket)
  receipt.fields.month='2026-07'
  const submitted=save(july,'parent',[record(receipt)],rollover)
  const filed=submitted.entries.find(e=>e.id===receipt.id)!
  assert.equal(filed.createdAt,rollover.toISOString())
  const later=new Date('2026-07-02T08:00Z')
  tc.mock.timers.setTime(later.getTime())
  const office=demoActor('manager',submitted)
  const approved=save(submitted,'manager',[record(decide(filed,office,'approved',''))],later)
  const edits=decideTicket({actor:office,data:approved,t:(_,en)=>en},ticket.id,
    {status:'approved',response:'Confirmed',occurrenceIds:['week06','week13']},'2026-07-02',()=> 'new')
  assert.ok(Array.isArray(edits),String(edits))
  assert.throws(()=>save(approved,'manager',edits.slice(0,-1),later))
  const final=save(approved,'manager',edits,later)
  assert.deepEqual(final.lessons.filter(l=>l.duration===45).map(l=>l.id),['week06','week13'])
  assert.equal(monthTotals(final.entries,'2026-07','USD').changes,BigInt(3690))
})

test('loopback publishes the exact scoped fee, accepts timely proof and waits for the real successor before recording income',async tc=>{
  tc.mock.timers.enable({apis:['Date'],now:today})
  const {data,term,price}=fixture()
  // Force a rollover ID collision outside the family projection.
  data.subscriptions.push({...term,id:'auto:2026-07-01:s1',studentId:'s5'})
  const modulePath='../../server/testing.ts'
  const {startSandbox}=await import(modulePath) as {
    startSandbox(data:Academy):Promise<{url:string;store:{revision():number};
      credentials:Map<string,{role:Role;code:string;password:string}>;close():Promise<void>}>
  }
  const app=await startSandbox(data)
  tc.after(()=>app.close())
  const api=apiFor(app.url)
  const login=(id:string)=>api.login(app.credentials.get(id)!)
  const parent=await login('p1')
  let manager=await login('m1')
  const office=(...changes:Mutation[])=>api.save(manager.token,app.store.revision(),changes)
  const family=(...changes:Mutation[])=>api.save(parent.token,app.store.revision(),changes)
  await assert.rejects(family(record({...price,authorId:'p1'})),/FORBIDDEN|INVALID/)
  await office(record(price))
  const projected=await api.state(parent.token)
  assert.equal(projected.data.entries.find(e=>e.id===price.id)?.fields.minute,'123')
  const stale=priceRequest(projected.data)
  const edited={...price,fields:{...price.fields,minute:'200'}}
  await office(record(edited))
  await assert.rejects(family(request(stale)),/INVALID/)
  const ticket=priceRequest((await api.state(parent.token)).data)
  await assert.rejects(family(request({...ticket,booking:{...ticket.booking,renewal:'wrong'}})),/INVALID/)
  await assert.rejects(family(request({...ticket,booking:undefined})),/INVALID/)
  const accepted=await family(request(ticket))
  assert.equal(accepted.data.tickets[0].booking?.amount,'30000')
  assert.equal(accepted.data.tickets[0].booking?.original,'11006')
  assert.equal(accepted.data.tickets[0].booking?.originalCurrency,'EGP')
  assert.deepEqual(accepted.actor.bookingView?.deliverable,[ticket.id])
  assert.equal(deadline(accepted.data.tickets[0]),'2026-06-28T17:00:00.000Z')
  await office(record(price))
  const stop=renewalChange(accepted.data,parent.actor,plans(accepted.data,'s1')[0],today)!
  const stopped=await family(stop)
  assert.equal(bookingIssue(stopped.data,ticket,Date.now(),stopped.actor),'renewalUnavailable')
  await assert.rejects(family(record(proof(ticket))),/INVALID/)
  const undo=renewalChange(stopped.data,parent.actor,plans(stopped.data,'s1')[0],today)!
  await family(undo)
  const filed=await family(record(proof(ticket)))
  const submitted=filed.data.entries.find(e=>e.id==='proof')!
  const approve=record(decide(submitted,manager.actor,'approved',''))
  await assert.rejects(office(approve),/INVALID/)
  tc.mock.timers.setTime(rollover.getTime())
  manager=await login('m1')
  const renewed=plans(manager.data,'s1').at(-1)!
  assert.notEqual(renewed.term.id,'auto:2026-07-01:s1')
  assert.equal(renewed.amount,'11006')
  assert.equal(manager.data.tickets[0].booking?.amount,'30000')
  const approved=await office(approve)
  assert.equal(monthTotals(approved.data.entries,'2026-06','USD').changes,BigInt(30000))
  let index=0
  const edits=decideTicket({actor:manager.actor,data:approved.data,t:(_,en)=>en},ticket.id,
    {status:'approved',response:'Confirmed',date:ticket.requestedDate,time:ticket.requestedTime,extraCount:5},
    '2026-07-01',()=> 'created'+(++index))
  assert.ok(Array.isArray(edits),String(edits))
  await assert.rejects(office(...edits.slice(0,-1)),/INVALID/)
  const applied=await office(...edits)
  assert.equal(applied.data.tickets[0].status,'approved')
  assert.equal(applied.data.lessons.filter(l=>l.id.startsWith('created')).length,5)
})
