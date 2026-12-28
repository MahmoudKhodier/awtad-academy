import assert from 'node:assert/strict'
import test, {type TestContext} from 'node:test'
import {lessonTermHoldFor} from '../src/billing/access.ts'
import {termMoveImpact} from '../src/billing/settlement.ts'
import {plans, renewalChange, tuitionEntry} from '../src/billing/terms.ts'
import {lessonClock,lessonStart} from '../src/core/lessonTime.ts'
import {applyBatch} from '../src/core/records.ts'
import {createSeed, demoActor, emptyAcademy} from '../src/core/seed.ts'
import type {Academy, Actor, Entry, Lesson, Mutation, Subscription, Ticket} from '../src/core/types.ts'
import {decide, monthTotals, prepare} from '../src/finance/model.ts'
import {eligibleChange} from '../src/finance/policy.ts'
import {decideTicket} from '../src/office/rules.ts'
import {bookingIssue,deadline,maintenance,reserved} from '../src/requests/booking.ts'
import {bookingWarning} from '../src/requests/followUp.ts'
import {review, type Draft} from '../src/requests/model.ts'
import {demoBookings} from '../src/requests/reservations.ts'
import {changeTerms} from '../src/requests/terms.ts'
import {save, sessionState, snapshot} from './policy.ts'
import {checkScheduleApprovals, checkScheduleRequest} from './scheduling.ts'
import {policiesReady} from './specialist.ts'
import {Store} from './store.ts'

const at=new Date('2026-06-12T09:00Z')
const clock=lessonClock(at), stamp=at.toISOString()
const t=(_:string,en:string)=>en
const term:Subscription={id:'june',studentId:'s1',activity:'online',status:'active',sessions:8,
  start:'2026-06-01',end:'2026-06-30'}
const source:Lesson={id:'src',studentIds:['s1'],teacherId:'t1',activity:'online',status:'scheduled',
  date:term.end,time:'10:00',duration:30,title:'Reading',titleEn:'Reading',meetingId:'ROOM'}
const entry=(record:Entry):Mutation=>({collection:'entries',record})
const request=(record:Ticket):Mutation=>({collection:'tickets',record})
const edit=(record:Lesson):Mutation=>({collection:'lessons',record})
const move:Draft={action:'permanent',lessonId:source.id,duration:'30',reason:'other',termId:'',note:'',code:'',
  email:'',makeup:false,starts:'',instant:true,appointment:{date:'2026-07-01',time:'09:00',slotId:'wed'}}
const longer:Draft={...move,action:'duration',appointment:undefined,reason:undefined,duration:'45',starts:'2026-06-15'}
const sick:Ticket={id:'away',kind:'excuse',lessonId:source.id,studentId:'s1',submittedBy:'p1',
  message:'Away',status:'pending',createdAt:stamp}
function fixture():Academy {
  const {people,students}=createSeed(at)
  const price=tuitionEntry(term,{mode:'current',cadence:'month',amount:'10000',currency:'EGP'},'m1',stamp)
  const rate:Entry={id:'fees',kind:'bookingFees',studentId:'s1',authorId:'m1',createdAt:stamp,
    fields:{termId:term.id,activity:'online',sessions:'8',currency:'EGP',minute:'100',permanent:'4000',
      start:term.start,end:term.end}}
  const slot=(id:string,day:string,time:string):Entry=>({id,kind:'slot',staffId:'t1',authorId:'t1',createdAt:stamp,
    fields:{day,time,duration:'60',active:'1'}})
  return {...emptyAcademy(),people,students,subscriptions:[{...term}],lessons:[{...source}],
    entries:[price,rate,slot('wed','3','09:00'),slot('tue','2','10:30')]}
}
function reviewDraft(data:Academy,draft=move) {
  const view=sessionState({actor:demoActor('parent',data),academy:data},undefined)
  return review({...view,student:view.data.students[0],lang:'en',t},draft,clock)
}
function quote(data:Academy,draft=move):Ticket {
  const result=reviewDraft(data,draft)
  assert.ok('requests' in result,JSON.stringify(result))
  return {...result.requests[0],id:'change',studentId:'s1',submittedBy:'p1',status:'pending',createdAt:stamp}
}
function proof(ticket:Ticket):Entry {
  return {id:'proof',kind:'receipt',authorId:'p1',studentId:'s1',createdAt:stamp,fields:{purpose:'change',
    month:'2026-06',currency:'EGP',amount:ticket.booking!.amount!,status:'pending',changeId:ticket.id,
    attachment:'data:application/pdf;base64,JVBERi0='}}
}
function decision(data:Academy,ticket:Ticket,occurrenceIds=[source.id]) {
  return decideTicket({actor:demoActor('manager',data),data,t},ticket.id,{status:'approved',response:'OK',
    date:ticket.requestedDate,time:ticket.requestedTime,occurrenceIds},clock.date,()=> 'new')
}
function database(tc:TestContext,data:Academy) {
  const store=new Store(':memory:')
  tc.after(()=>store.close())
  store.transaction(()=>{
    for (const record of data.people) store.write({collection:'people',record})
    for (const record of data.students) store.write({collection:'students',record})
    for (const record of data.subscriptions) store.write({collection:'subscriptions',record})
    for (const row of [...data.lessons.map(edit),...data.entries.map(entry),...data.tickets.map(request)]) store.write(row)
  })
  const send=(actor:Actor,...changes:Mutation[])=>store.transaction(()=>{
    const before=store.read()
    save(store,actor,before,{revision:before.revision,changes:structuredClone(changes)})
    return store.read()
  })
  return {send,read:()=>store.read(),family:demoActor('parent',data),office:demoActor('manager',data)}
}

function proposalFor(data:Academy,actor:Actor,draft:Draft) {
  const view=sessionState({actor,academy:data},undefined)
  return review({...view,student:view.data.students[0],lang:'en',t},draft,lessonClock())
}

function approveProof(db:ReturnType<typeof database>,ticket:Ticket) {
  const proofEntry={...proof(ticket),id:'proof-'+ticket.id,authorId:ticket.submittedBy,studentId:ticket.studentId}
  const pending=db.send({...db.family,id:ticket.submittedBy,studentIds:[ticket.studentId]},entry(proofEntry))
  const filed=pending.entries.find(e=>e.id===proofEntry.id)!
  return db.send(db.office,entry(decide(filed,db.office,'approved','OK')))
}

test('paid move and extension protect the same original in either order and in one save',async tc=>{
  tc.mock.timers.enable({apis:['Date'],now:at})
  await policiesReady
  const data=fixture(), extension={...quote(data,longer),id:'extension'}, moved=quote(data)
  const pair=[request(extension),request(moved)]
  const {family,send,read}=database(tc,data)
  for (const changes of [pair,pair.slice().reverse()]) {
    assert.throws(()=>send(family,...changes))
    assert.throws(()=>demoBookings(data,changes,family,at))
    assert.deepEqual(read().tickets,[])
  }
  for (const first of [moved,extension]) {
    const db=database(tc,data), other=first===moved?extension:moved, draft=first===moved?longer:move
    const pending=db.send(family,request(first))
    assert.ok('issue' in reviewDraft(pending,draft))
    assert.equal(changeTerms(pending,'s1',other,clock,true),'invalid')
    assert.throws(()=>checkScheduleRequest(pending,applyBatch(pending,[request(other)]),other,at))
    assert.equal(bookingIssue(pending,other),'schedule')
    assert.throws(()=>db.send(family,request(other)))
    assert.throws(()=>demoBookings(pending,[request(other)],family,at))
    const paid=approveProof(db,first)
    assert.ok('issue' in reviewDraft(paid,draft))
    assert.throws(()=>db.send(family,request(other)))
    const edits=decision(paid,first)
    assert.ok(Array.isArray(edits),String(edits))
    const final=db.send(db.office,...edits)
    assert.equal(monthTotals(final.entries,'2026-06','EGP').changes,first===moved?4000n:1500n)
    assert.equal(final.lessons[0].duration,first===moved?30:45)
    assert.equal(final.lessons[0].date,first===moved?'2026-07-01':source.date)
  }
})

test('different guardians cannot collect twice or move the same original to a second destination',async tc=>{
  tc.mock.timers.enable({apis:['Date'],now:at})
  await policiesReady
  const data=fixture(),ticket={...quote(data),id:'private-ticket',message:'private note'}
  const db=database(tc,data)
  const second={...db.family,id:'another-guardian',studentIds:['s1']}
  const pending=db.send(db.family,request(ticket))
  const hidden=sessionState({actor:second,academy:pending},undefined)
  assert.deepEqual(hidden.data.tickets,[])
  assert.deepEqual(hidden.actor.bookingView?.protectedLessons,[source.id])
  assert.doesNotMatch(JSON.stringify(hidden.actor.bookingView),/private|p1|4000/)
  for (const draft of [move,{...move,appointment:{...move.appointment!,time:'09:30'}},longer]) {
    const stale={...quote(data,draft),id:'second',submittedBy:second.id}
    assert.ok('issue' in proposalFor(pending,second,draft))
    assert.equal(changeTerms(hidden.data,'s1',stale,clock,true,hidden.actor.bookingView),'invalid')
    assert.throws(()=>db.send(second,request(stale)))
    assert.throws(()=>demoBookings(pending,[request(stale)],second,at))
  }
  const paid=approveProof(db,ticket)
  assert.equal(monthTotals(paid.entries,'2026-06','EGP').changes,4000n)
  assert.throws(()=>db.send(db.family,request({...ticket,status:'cancelled'})))
  assert.throws(()=>db.send(second,request({...ticket,id:'second',submittedBy:second.id})))
  assert.equal(db.read().tickets.length,1)
})

function twoFamilies(teacherId='t1') {
  const data=fixture()
  data.students=data.students.map(s=>s.id==='s6'?{...s,teacherId,branch:'private-branch'}:s)
  data.lessons.push({...source,id:'other',teacherId,time:'11:30',studentIds:['s6']})
  data.subscriptions.push({...term,id:'other-term',studentId:'s6'})
  for (const e of data.entries.filter(e=>e.kind==='tuition'||e.kind==='bookingFees'))
    data.entries.push({...e,id:e.id+'6',studentId:'s6',fields:{...e.fields,termId:'other-term'}})
  const slot=data.entries.find(e=>e.id==='wed')!
  if (teacherId!=='t1') data.entries.push({...slot,id:'second-slot',staffId:teacherId,authorId:teacherId})
  const second={...demoActor('parent',data),id:'second-family',studentIds:['s6']}
  const draft={...move,lessonId:'other',appointment:{...move.appointment!,slotId:teacherId==='t1'?'wed':'second-slot'}}
  const result=proposalFor(data,second,draft)
  assert.ok('requests' in result,JSON.stringify(result))
  const ticket:Ticket={...result.requests[0],id:'second',studentId:'s6',submittedBy:second.id,status:'pending',createdAt:stamp}
  return {data,second,ticket,draft}
}

test('a second guardian can stop and undo a pending paid move with only a term warning until it is applied',async tc=>{
  tc.mock.timers.enable({apis:['Date'],now:at})
  await policiesReady
  const data=fixture(),ticket={...quote(data),id:'private-move',message:'private-reason'}
  const {send,family,office}=database(tc,data)
  const other={...family,id:'other-guardian',studentIds:['s1']}
  const view=(academy:Academy)=>{
    const {actor,data}=sessionState({actor:other,academy},undefined)
    assert.doesNotMatch(JSON.stringify({actor,data}),/private-move|private-reason|private-proof|private-response|JVBERi0/)
    const plan=plans(data,'s1')[0]
    return {projection:actor.bookingView,warning:termMoveImpact(data,actor,plan,clock.date),
      toggle:()=>send(other,renewalChange(data,actor,plan,at)!)}
  }
  send(family,request(ticket))
  const filed=send(family,entry({...proof(ticket),id:'private-proof'}))
  const initial=view(filed)
  assert.equal(initial.warning,undefined)
  const approved=send(office,entry(decide(filed.entries.find(e=>e.id==='private-proof')!,office,'approved','private-response')))
  const preview=view(approved),warning={dates:[],review:false,pendingChange:true,undoBefore:'2026-07-01'}
  assert.deepEqual(preview.warning,warning)
  // Anonymous availability is identical. Approval adds only the visible term's flag.
  assert.deepEqual(preview.projection,{...initial.projection,deliveryRevision:approved.revision,pendingPaidMoveTerms:[term.id]})
  const stopped=preview.toggle()
  assert.deepEqual(view(stopped).warning,warning)
  assert.equal(bookingIssue(stopped,ticket),'destination')
  assert.equal(typeof decision(stopped,ticket),'string')
  const rejected=database(tc,stopped).send(office,request({...ticket,status:'rejected',response:'Settle with family'}))
  assert.equal(view(rejected).warning,undefined)
  const restored=view(stopped).toggle()
  assert.equal(bookingIssue(restored,ticket),undefined)
  const edits=decision(restored,ticket)
  assert.ok(Array.isArray(edits),String(edits))
  const applied=send(office,...edits)
  assert.equal(view(applied).projection?.pendingPaidMoveTerms,undefined)
  assert.deepEqual(view(applied).warning,{dates:['2026-07-01'],review:false,undoBefore:'2026-07-01'})
  for (const result of [approved,stopped,rejected,restored,applied])
    assert.equal(monthTotals(result.entries,'2026-06','EGP').changes,4000n)
})

test('one teacher cannot sell an overlapping slot across families, while independent times and teachers remain available',async tc=>{
  tc.mock.timers.enable({apis:['Date'],now:at})
  await policiesReady
  for (const teacherId of ['t1','t2']) {
    const {data,second,ticket,draft}=twoFamilies(teacherId)
    const first={...quote(data),id:'private-ticket'},db=database(tc,data)
    const pending=db.send(db.family,request(first))
    const paid=approveProof(db,first)
    for (const academy of [pending,paid]) {
      const view=sessionState({actor:second,academy},undefined)
      assert.equal(view.data.tickets.length,0)
      assert.doesNotMatch(JSON.stringify(view.actor.bookingView),/private-ticket|src|s1|4000/)
      assert.equal('issue' in proposalFor(academy,second,draft),teacherId==='t1')
      assert.equal(bookingIssue(academy,ticket),teacherId==='t1'?'schedule':undefined)
      assert.ok('requests' in proposalFor(academy,second,{...draft,appointment:{...draft.appointment,time:'09:30'}}))
    }
    if (teacherId==='t1') {
      assert.throws(()=>db.send(second,request(ticket)))
      assert.throws(()=>demoBookings(paid,[request(ticket)],second,at))
      assert.equal(monthTotals(db.read().entries,'2026-06','EGP').changes,4000n)
    } else {
      db.send(second,request(ticket))
      assert.equal(monthTotals(approveProof(db,ticket).entries,'2026-06','EGP').changes,8000n)
    }
  }
})

test('declining one older conflicting request restores the other without a second ledger entry',async tc=>{
  tc.mock.timers.enable({apis:['Date'],now:at})
  await policiesReady
  const {data,second,ticket}=twoFamilies()
  const first={...quote(data),id:'private-ticket'}
  delete first.booking!.sources
  data.tickets=[first,ticket]
  const file={...proof(first),id:'first-file'}
  const other={...proof(ticket),studentId:ticket.studentId,authorId:second.id}
  const fresh=database(tc,data)
  assert.equal(prepare(fresh.family,data,file).issue,'change')
  assert.throws(()=>fresh.send(second,entry(other)))
  assert.throws(()=>demoBookings(data,[entry(file)],fresh.family,at))
  const pending=applyBatch(data,[entry(file),entry(other)])
  const db=database(tc,pending)
  const left=entry(decide(file,db.office,'approved','OK')),right=entry(decide(other,db.office,'approved','OK'))
  const view=sessionState({actor:second,academy:pending},undefined)
  assert.deepEqual(view.actor.bookingView?.deliverable,[])
  assert.equal(eligibleChange(ticket,second.id,ticket.studentId,view.data,view.actor),false)
  assert.equal(prepare(db.office,pending,decide(file,db.office,'approved','OK'),file).issue,'change')
  for (const changes of [[left],[right],[left,right],[right,left]]) {
    assert.throws(()=>db.send(db.office,...changes))
    assert.throws(()=>demoBookings(pending,changes,db.office,at))
  }
  assert.equal(monthTotals(db.read().entries,'2026-06','EGP').changes,0n)
  const returned=db.send(db.office,entry(decide(other,db.office,'rejected','Resolved with family')))
  assert.equal(bookingIssue(returned,first),'schedule')
  const closed=db.send(db.office,request({...ticket,status:'rejected',response:'Resolved with family'}))
  assert.equal(bookingIssue(closed,first),undefined)
  const paid=db.send(db.office,left)
  assert.equal(monthTotals(paid.entries,'2026-06','EGP').changes,4000n)
  assert.equal(paid.entries.find(e=>e.id===other.id)?.fields.status,'rejected')
})

test('older approved proofs stay posted when the office declines one conflicting request and delivers the other',async tc=>{
  tc.mock.timers.enable({apis:['Date'],now:at})
  await policiesReady
  const data=fixture(),first=quote(data),second={...quote(data,longer),id:'extension'}
  delete first.booking!.sources
  const office=demoActor('manager',data)
  const receipts=[first,second].map(r=>entry(decide({...proof(r),id:'file-'+r.id},office,'approved','OK')))
  const both=applyBatch(data,[request(first),request(second),...receipts])
  const db=database(tc,both)
  for (const ticket of [first,second]) {
    assert.equal(bookingIssue(both,ticket),'schedule')
    assert.equal(typeof decision(both,ticket),'string')
  }
  const decline=decideTicket({actor:office,data:both,t},second.id,{status:'rejected',response:'Arrange settlement with family'},clock.date,()=> 'new')
  assert.ok(Array.isArray(decline),String(decline))
  const restored=db.send(office,...decline)
  assert.equal(bookingIssue(restored,first),undefined)
  const edits=decision(restored,first)
  assert.ok(Array.isArray(edits),String(edits))
  const final=db.send(office,...edits)
  assert.equal(final.lessons[0].date,first.requestedDate)
  assert.equal(final.tickets.find(r=>r.id===second.id)?.status,'rejected')
  assert.equal(monthTotals(final.entries,'2026-06','EGP').changes,5500n)
  assert.deepEqual(final.entries.filter(e=>e.kind==='receipt').map(e=>e.fields.status),['approved','approved'])
})

test('a protected source can be restored to the quote but cannot be changed to another date or duration',async tc=>{
  tc.mock.timers.enable({apis:['Date'],now:at})
  await policiesReady
  for (const draft of [move,longer]) {
    const data=fixture(),ticket=quote(data,draft)
    const old=applyBatch(data,[request(ticket),entry(proof(ticket)),edit({...source,time:'10:05',duration:25})])
    const db=database(tc,old)
    assert.equal(bookingIssue(old,ticket),'source')
    assert.throws(()=>db.send(db.office,edit({...source,time:'10:10'})))
    assert.throws(()=>db.send(db.office,edit({...source,duration:40})))
    const restored=db.send(db.office,edit(source))
    assert.equal(bookingIssue(restored,ticket),undefined)
    assert.equal(restored.entries.find(e=>e.id==='proof')?.fields.status,'pending')
  }
})

test('an older linked proof competes for a specific time without turning a manual proposal into a hold',async tc=>{
  tc.mock.timers.enable({apis:['Date'],now:at})
  await policiesReady
  const {data,ticket,second,draft}=twoFamilies()
  const first=quote(data),legacy={...ticket,booking:undefined}
  const file={...proof(ticket),authorId:second.id,studentId:ticket.studentId}
  const unpriced=applyBatch(data,[request(legacy)])
  assert.equal(bookingIssue(unpriced,first),undefined)
  assert.ok(prepare(second,unpriced,file).changes)
  assert.equal(reserved(unpriced,Date.now(),true).length,0)
  const filed=applyBatch(unpriced,[entry(file)])
  assert.equal(reserved(filed,Date.now()).length,0)
  assert.equal(bookingIssue(filed,first),'schedule')
  assert.ok('issue' in reviewDraft(filed,move))
  const db=database(tc,filed)
  assert.throws(()=>db.send(db.family,request(first)))
  const blocked=applyBatch(unpriced,[request(first)])
  const view=sessionState({actor:second,academy:blocked},undefined)
  assert.deepEqual(view.data.tickets.map(r=>r.id),[legacy.id])
  assert.deepEqual(view.actor.bookingView?.deliverable,[])
  assert.equal(prepare(view.actor,view.data,file).issue,'change')
  assert.throws(()=>database(tc,blocked).send(second,entry(file)))
  const both=applyBatch(blocked,[entry(file)])
  assert.equal(prepare(db.office,both,decide(file,db.office,'approved','OK'),file).issue,'change')
  const unblocked=db.send(db.office,entry(decide(file,db.office,'rejected','Family contacted')))
  assert.ok('requests' in reviewDraft(unblocked,move))
  assert.ok('issue' in proposalFor(blocked,second,draft))
})

test('a stale family calendar cannot price a proposal after an unseen change',async tc=>{
  tc.mock.timers.enable({apis:['Date'],now:at})
  await policiesReady
  const {data,ticket,second,draft}=twoFamilies()
  const view=sessionState({actor:second,academy:data},undefined)
  const stale={...view.data,revision:view.data.revision+1}
  assert.equal(changeTerms(stale,'s6',ticket,clock,true,view.actor.bookingView),'invalid')
  assert.ok('issue' in review({actor:view.actor,data:stale,student:stale.students[0],t,lang:'en'},draft,clock))
  assert.ok('requests' in proposalFor(data,second,draft))
})

test('cancellation and exact proof expiry release the original and destination, without new permanent deadlines',async tc=>{
  tc.mock.timers.enable({apis:['Date'],now:at})
  await policiesReady
  const {data,second,ticket,draft}=twoFamilies()
  const first=quote(data),db=database(tc,data)
  const pending=db.send(db.family,request(first))
  assert.equal(deadline(first),undefined)
  assert.equal(reserved(pending).length,0)
  assert.equal(reserved(pending,Date.now(),true).length,1)
  assert.deepEqual(maintenance(pending,new Date(Date.now()+86400000)),[])
  assert.equal(reserved(pending,lessonStart(source),true).length,0)
  const stale=applyBatch(pending,[edit({...source,duration:45})])
  assert.ok('requests' in proposalFor(stale,second,draft))
  assert.equal(bookingIssue(stale,ticket),undefined)
  const cancelled=db.send(db.family,request({...first,status:'cancelled'}))
  assert.ok('requests' in proposalFor(cancelled,second,draft))
  db.send(second,request(ticket))
  const extend={...quote(data,longer),id:'longer'}
  const held=applyBatch(data,[request(extend)])
  const end=Date.parse(deadline(extend)!)
  assert.equal(bookingIssue(held,first,end-1),'schedule')
  assert.equal(bookingIssue(held,first,end),undefined)
  const filed=applyBatch(held,[entry(proof(extend))])
  assert.equal(bookingIssue(filed,first,end),'schedule')
  const returned=applyBatch(filed,[entry(decide(proof(extend),db.office,'rejected','Returned'))])
  assert.equal(bookingIssue(returned,first,end),undefined)
})

test('a separate extra can be delivered after its shared reference lesson moves or grows longer',async tc=>{
  tc.mock.timers.enable({apis:['Date'],now:at})
  await policiesReady
  const draft:Draft={...move,action:'extra',reason:undefined,starts:'2026-06-15',
    appointment:{...move.appointment!,date:'2026-06-17'}}
  for (const change of [move,longer]) {
    const data=fixture(),db=database(tc,data),first=quote(data,change)
    const other={...db.family,id:'another-guardian',studentIds:['s1']}
    const extra={...quote(data,draft),id:'extra',submittedBy:other.id}
    const pending=db.send(db.family,request(first))
    assert.ok('requests' in proposalFor(pending,other,draft))
    db.send(other,request(extra))
    const ready=approveProof(db,first)
    const edits=decision(ready,first)
    assert.ok(Array.isArray(edits),String(edits))
    const applied=db.send(db.office,...edits)
    assert.equal(bookingIssue(applied,extra),undefined)
    const view=sessionState({actor:other,academy:applied},undefined)
    assert.deepEqual(view.data.tickets.map(r=>r.id),[extra.id])
    assert.equal(bookingIssue(view.data,extra,Date.now(),view.actor),undefined)
    assert.ok(prepare(view.actor,view.data,{...proof(extra),authorId:other.id}).changes)
    const paid=approveProof(db,extra)
    let n=0
    const more=decideTicket({actor:db.office,data:paid,t},extra.id,{status:'approved',response:'OK',
      date:extra.requestedDate,time:extra.requestedTime,extraCount:2},clock.date,()=>'added-'+(++n))
    assert.ok(Array.isArray(more),String(more))
    const delivered=db.send(db.office,...more)
    assert.deepEqual(delivered.lessons.slice(1).map(l=>[l.date,l.duration]),[['2026-06-17',30],['2026-06-24',30]])
  }
})

test('only the affected student is unavailable when a protected slot belongs to a former teacher',async tc=>{
  tc.mock.timers.enable({apis:['Date'],now:at})
  await policiesReady
  const {data,second,ticket,draft}=twoFamilies('t2')
  data.tickets.push({...ticket,id:'private-past-teacher',lessonId:'private-lesson',submittedBy:'private-parent',
    changeType:'extra',requestedWeeks:1,duration:30,booking:{...ticket.booking!,kind:'hold',teacherId:'t1',
      sources:undefined,amount:'3000',minute:'100',occurrences:[{date:'2026-07-01',time:'09:00'}]}})
  assert.equal(bookingIssue(data,ticket),'schedule')
  const view=sessionState({actor:second,academy:data},undefined)
  assert.equal(view.data.tickets.length,0)
  assert.doesNotMatch(JSON.stringify(view.actor.bookingView),/private|t1/)
  assert.ok('issue' in proposalFor(data,second,draft))
  assert.ok('requests' in proposalFor(data,second,{...draft,appointment:{...draft.appointment,time:'09:30'}}))
  data.tickets[0].studentId='s2'
  assert.ok('requests' in proposalFor(data,second,draft))
})

test('every weekly source and destination is checked, while approvals record only delivered lessons',async tc=>{
  tc.mock.timers.enable({apis:['Date'],now:at})
  await policiesReady
  const {data,second,ticket,draft}=twoFamilies()
  data.lessons.unshift({...source,id:'first',date:'2026-06-23',duration:40})
  const pair={...move,lessonId:'first',appointment:{...move.appointment!,date:'2026-06-24'}}
  const quoted=quote(data,pair)
  assert.deepEqual(quoted.booking?.sources?.map(o=>[o.id,o.duration]),[['first',40],['src',30]])
  const db=database(tc,data)
  const trimmed={...quoted,booking:{...quoted.booking!,sources:quoted.booking!.sources!.slice(0,1)}}
  assert.throws(()=>db.send(db.family,request(trimmed)))
  assert.throws(()=>demoBookings(data,[request(trimmed)],db.family,at))
  const pending=db.send(db.family,request(quoted))
  assert.ok('issue' in proposalFor(pending,second,draft))
  assert.ok('issue' in reviewDraft(pending,move))
  assert.equal(bookingIssue(pending,ticket),'schedule')
  const extension={...quote(fixture(),longer),id:'extension'}
  assert.equal(bookingIssue(pending,extension),'schedule')
  const changed=applyBatch(pending,[edit({...source,time:'10:05'})])
  assert.equal(bookingIssue(changed,quoted),'source')
  assert.equal(prepare(db.family,changed,proof(quoted)).issue,'change')
  const hidden=edit({...source,id:'private-lesson',studentIds:['s6'],date:'2026-07-01',time:'09:25'})
  const blocked=applyBatch(pending,[hidden])
  const view=sessionState({actor:db.family,academy:blocked},undefined)
  assert.deepEqual(view.actor.bookingView?.deliverable,[])
  assert.doesNotMatch(JSON.stringify(view.actor.bookingView),/private-lesson|s6/)
  assert.equal(prepare(view.actor,view.data,proof(quoted)).issue,'change')
  const file=proof(quoted)
  const filed=db.send(db.family,entry(file))
  assert.throws(()=>db.send(db.office,hidden))
  assert.throws(()=>db.send(db.office,edit({...source,duration:60})))
  assert.throws(()=>db.send(db.office,edit({...source,status:'cancelled',note:'Change'})))
  const approved=entry(decide(file,db.office,'approved','OK'))
  assert.throws(()=>db.send(db.office,approved,hidden))
  assert.throws(()=>demoBookings(filed,[hidden,approved],db.office,at))
  const paid=db.send(db.office,approved)
  assert.throws(()=>db.send(db.office,hidden))
  const subset=decision(paid,quoted,['first'])
  assert.ok(Array.isArray(subset),String(subset))
  const demo=applyBatch(paid,demoBookings(paid,subset,db.office,at))
  const applied=db.send(db.office,...subset)
  for (const result of [demo,applied]) {
    assert.deepEqual(result.tickets[0].appliedLessonIds,['first'])
    assert.equal(result.lessons.find(l=>l.id==='first')?.date,'2026-06-24')
    assert.equal(result.lessons.find(l=>l.id===source.id)?.date,source.date)
    assert.equal(bookingIssue(result,ticket),undefined)
    const guardian={...db.family,id:'other-guardian'}
    const projected=sessionState({actor:guardian,academy:result},undefined)
    assert.deepEqual(projected.data.tickets,[])
    assert.equal(projected.actor.bookingView?.deliveryRevision,result.revision)
    assert.deepEqual(projected.actor.bookingView?.paidMoves,[{studentId:'s1',lessonId:'first'}])
  }
})

test('a skipped or repeated Cairo start on a later week is never quoted, collected or approved',async tc=>{
  tc.mock.timers.enable({apis:['Date'],now:at})
  await policiesReady
  for (const [month,sourceDate,lastDate,date,last,start,valid] of [
    ['10','21','28','22','29','23:30','22:30'],
    ['04','16','23','17','24','00:30','01:30'],
  ]) {
    const day=(d:string)=>'2026-'+month+'-'+d
    const now=new Date(day('12')+'T09:00Z')
    tc.mock.timers.setTime(now.getTime())
    const data=fixture(),dates={start:day('01'),end:day(month==='04'?'30':'31')}
    Object.assign(data.subscriptions[0],dates)
    for (const e of data.entries.filter(e=>e.studentId==='s1')) Object.assign(e.fields,dates)
    const slot=data.entries.find(e=>e.id==='wed')!
    slot.fields={active:'1',day:month==='04'?'5':'4',time:month==='04'?'00:00':'22:00',duration:'120'}
    data.lessons=[{...source,date:day(sourceDate)},{...source,date:day(lastDate),id:'later'}]
    const family=demoActor('parent',data)
    const draft={...move,appointment:{slotId:'wed',date:day(date),time:start}}
    assert.ok(Number.isFinite(lessonStart(draft.appointment)))
    assert.ok(Number.isNaN(lessonStart({date:day(last),time:start})))
    assert.ok('issue' in proposalFor(data,family,draft))
    const yes=proposalFor(data,family,{...draft,appointment:{...draft.appointment,time:valid}})
    assert.ok('requests' in yes,JSON.stringify(yes))
    const invalid:Ticket={...yes.requests[0],id:'bad-clock',submittedBy:family.id,studentId:'s1',
      status:'pending',createdAt:now.toISOString(),requestedTime:start}
    const legacy={...invalid,booking:{...invalid.booking!,sources:undefined}}
    for (const ticket of [invalid,legacy]) {
      const file={...proof(ticket),createdAt:now.toISOString()}
      file.fields.month=day('01').slice(0,7)
      assert.equal(changeTerms(data,'s1',ticket,lessonClock(now),true),'invalid')
      assert.equal(bookingIssue(data,ticket),'clock')
      assert.throws(()=>demoBookings(data,[request(ticket)],family,now))
      assert.throws(()=>database(tc,data).send(family,request(ticket)))
      const pending=applyBatch(data,[request(ticket)])
      assert.equal(prepare(family,pending,file).issue,'change')
      assert.throws(()=>database(tc,pending).send(family,entry(file)))
      const filed=applyBatch(pending,[entry(file)])
      const db=database(tc,filed)
      const approval=decide(file,db.office,'approved','OK')
      assert.equal(prepare(db.office,filed,approval,file).issue,'change')
      assert.throws(()=>db.send(db.office,entry(approval)))
      assert.throws(()=>demoBookings(filed,[entry(approval)],db.office,now))
      assert.equal(monthTotals(db.read().entries,file.fields.month,'EGP').changes,0n)
      const active=applyBatch(filed,[entry(approval)])
      assert.equal(typeof decision(active,ticket),'string')
    }
  }
  assert.match(bookingWarning(t,'clock'),/skipped or repeated/)
  assert.match(bookingWarning(ar=>ar,'clock'),/تغيّر الساعة/)
})

test('only a successful booking transaction can record the applied lesson subset',async tc=>{
  tc.mock.timers.enable({apis:['Date'],now:at})
  await policiesReady
  const data=fixture(),ticket=quote(data)
  const {send,read,family,office}=database(tc,data)
  assert.throws(()=>send(family,request({...ticket,appliedLessonIds:[source.id]})))
  assert.equal(read().tickets.length,0)
  const pending=send(family,request(ticket)).tickets.find(item=>item.id===ticket.id)!
  assert.equal(pending.appliedLessonIds,undefined)
  assert.throws(()=>send(office,request({...pending,status:'rejected',response:'Renew first',appliedLessonIds:[source.id]})))
  assert.throws(()=>send(family,request({...pending,status:'cancelled',appliedLessonIds:[source.id]})))
  assert.deepEqual(read().tickets,[pending])
})

test('stopped renewal excludes paid, free, direct and manual moves across the boundary, preserving the final day',async tc=>{
  tc.mock.timers.enable({apis:['Date'],now:at})
  await policiesReady
  const active=fixture(),data=fixture()
  data.entries[0].fields.renew='0'
  const {send,family,read}=database(tc,data)
  for (const draft of [move,{...move,reason:'prayer'},{...move,action:'temporary'},{...move,action:'temporary',instant:false}] satisfies Draft[]) {
    const old=quote(active,draft)
    assert.ok('issue' in reviewDraft(data,draft))
    assert.equal(changeTerms(data,'s1',old,clock,!!old.booking),'invalid')
    assert.equal(bookingIssue(data,old),'destination')
    assert.throws(()=>checkScheduleRequest(data,applyBatch(data,[request(old)]),old,at))
    assert.throws(()=>demoBookings(data,[request(old)],family,at))
    assert.throws(()=>send(family,request(old)))
  }
  assert.equal(read().tickets.length,0)
  assert.deepEqual(read().lessons,[source])
  const last=quote(data,{...move,appointment:{date:'2026-06-30',time:'10:30',slotId:'tue'}})
  assert.equal(last.booking?.amount,'4000')
  assert.equal(bookingIssue(data,last),undefined)
  const manual:Subscription={...term,id:'replacement',start:'2026-07-01',end:'2026-07-14'}
  for (const status of ['active','paused','expired'] as const) {
    const replaced={...data,subscriptions:[...data.subscriptions,{...manual,status}]}
    assert.equal('requests' in reviewDraft(replaced),status==='active')
    assert.equal(bookingIssue(replaced,quote(active)),status==='active'?undefined:'destination')
  }
  const legacy={...data,entries:data.entries.filter(e=>e.kind!=='tuition')}
  assert.equal(quote(legacy).booking?.amount,'4000')
})

test('stopping after a quote, proof or approval blocks the next step until undo, including a later weekly date',async tc=>{
  tc.mock.timers.enable({apis:['Date'],now:at})
  await policiesReady
  const data=fixture()
  data.lessons.unshift({...source,id:'first',date:'2026-06-23',duration:40})
  const draft={...move,lessonId:'first',appointment:{...move.appointment!,date:'2026-06-24'}}
  const ticket=quote(data,draft),file=proof(ticket)
  const {send,read,family,office}=database(tc,data)
  const toggle=()=>{
    const state=read()
    return renewalChange(state,family,plans(state,'s1')[0],at)!
  }
  const stop=toggle()
  assert.ok('issue' in reviewDraft(applyBatch(data,[stop]),draft))
  assert.throws(()=>send(family,request(ticket),stop))
  send(family,request(ticket))
  const stopped=send(family,toggle())
  assert.equal(lessonTermHoldFor(stopped,'s1')({...source,date:ticket.requestedDate!}),undefined)
  assert.equal(bookingIssue(stopped,ticket),'destination')
  assert.equal(eligibleChange(ticket,family.id,'s1',stopped,family),false)
  assert.equal(prepare(family,stopped,file).issue,'change')
  assert.throws(()=>send(family,entry(file)))
  send(family,toggle())
  assert.throws(()=>send(family,entry(file),toggle()))
  const filed=send(family,entry(file)).entries.find(e=>e.id===file.id)!
  const approve=decide(filed,office,'approved','')
  const paused=send(family,toggle())
  assert.equal(prepare(office,paused,approve,filed).issue,'change')
  assert.ok(prepare(office,paused,decide(filed,office,'rejected','Reviewed with family'),filed).changes)
  assert.throws(()=>send(office,entry(approve)))
  assert.equal(monthTotals(read().entries,'2026-06','EGP').changes,0n)
  send(family,toggle())
  const paid=send(office,entry(approve))
  const changes=decision(paid,ticket,['first',source.id])
  assert.ok(Array.isArray(changes),String(changes))
  const unavailable=send(family,toggle())
  assert.equal(typeof decision(unavailable,ticket,['first',source.id]),'string')
  assert.throws(()=>checkScheduleApprovals(unavailable,changes,at))
  assert.throws(()=>demoBookings(unavailable,changes,office,at))
  assert.throws(()=>send(office,...changes))
  assert.deepEqual(read().lessons,data.lessons)
  assert.equal(monthTotals(read().entries,'2026-06','EGP').changes,4000n)
  send(family,toggle())
  const applied=send(office,...changes)
  assert.deepEqual(applied.lessons.map(l=>[l.date,l.duration]),[['2026-06-24',40],['2026-07-01',30]])
  assert.equal(snapshot(family,applied).lessons[1].meetingId,'ROOM')
})

test('an approved excuse blocks a paid extension for that exact seat, without blocking an independent added lesson',async tc=>{
  tc.mock.timers.enable({apis:['Date'],now:at})
  await policiesReady
  const data=fixture(),ticket=quote(data,longer)
  assert.equal(ticket.booking?.amount,'1500')
  const {send,family,office}=database(tc,data)
  send(family,request(sick))
  const absent=send(office,request({...sick,status:'approved',response:'OK'}))
  assert.equal(snapshot(family,absent).lessons[0].meetingId,undefined)
  for (const draft of [longer,move,{...move,reason:'prayer'},{...move,action:'temporary'}] satisfies Draft[])
    assert.ok('issue' in reviewDraft(absent,draft))
  assert.equal(bookingIssue(absent,ticket),'excused')
  assert.equal(changeTerms(absent,'s1',ticket,clock,true),'invalid')
  assert.throws(()=>send(family,request(ticket)))
  const added={...move,appointment:{...move.appointment!,date:'2026-06-17'},reason:undefined,starts:'2026-06-15'}
  const extra=quote(absent,{...added,action:'extra'})
  assert.equal(extra.booking?.amount,'6000')
  assert.equal(bookingIssue(absent,extra),undefined)
  assert.ok('requests' in reviewDraft(absent,{...added,action:'makeup'}))
  const pending=send(family,request(extra))
  assert.equal(eligibleChange(extra,family.id,'s1',pending,family),true)
  assert.ok(prepare(family,pending,proof(extra)).changes)
  const unrelated=[{...absent.tickets[0],studentId:'s2'},{...absent.tickets[0],lessonId:'other'},
    {...absent.tickets[0],status:'cancelled' as const},sick]
  for (const row of unrelated) {
    const clear={...data,tickets:[row]}
    assert.equal(bookingIssue(clear,ticket),undefined)
    assert.equal(quote(clear,longer).booking?.amount,'1500')
  }
})

test('hidden excuses block quotes and proof for a later extension without exposing the other guardian',async tc=>{
  tc.mock.timers.enable({apis:['Date'],now:at})
  await policiesReady
  const data=fixture()
  data.lessons.unshift({...source,id:'first',date:'2026-06-23'})
  const draft={...longer,lessonId:'first'},ticket=quote(data,draft)
  assert.deepEqual(ticket.booking?.occurrences?.map(o=>o.id),['first',source.id])
  const other={...sick,status:'approved' as const,submittedBy:'private-guardian',message:'private explanation'}
  const absent={...data,tickets:[other]}
  assert.ok('issue' in reviewDraft(absent,draft))
  const family=demoActor('parent',data),held={...absent,tickets:[ticket,other]}
  const view=sessionState({actor:family,academy:held},undefined)
  assert.deepEqual(view.data.tickets.map(t=>t.id),[ticket.id])
  assert.deepEqual(view.actor.bookingView?.deliverable,[])
  assert.deepEqual(view.actor.bookingView?.unavailable,[{studentId:'s1',lessonId:'src'}])
  assert.doesNotMatch(JSON.stringify(view.actor.bookingView),/private|explanation|away/)
  assert.equal(bookingIssue(held,ticket),'excused')
  assert.equal(bookingIssue(view.data,ticket,Date.now(),view.actor),'excused')
  assert.equal(eligibleChange(ticket,family.id,'s1',view.data,view.actor),false)
  assert.equal(prepare(view.actor,view.data,proof(ticket)).issue,'change')
  assert.throws(()=>demoBookings(held,[entry(proof(ticket))],family,at))
  const {send}=database(tc,held)
  assert.throws(()=>send(family,entry(proof(ticket))))
})

test('an excuse approved after proof prevents income and a stale schedule approval, including in a shared save',async tc=>{
  tc.mock.timers.enable({apis:['Date'],now:at})
  await policiesReady
  const data=fixture(),ticket=quote(data,longer),file=proof(ticket)
  const excused=request({...sick,status:'approved',response:'OK'})
  for (const paid of [false,true]) {
    const {send,read,family,office}=database(tc,data)
    send(family,request(ticket))
    const filed=send(family,entry(file)).entries.find(e=>e.id===file.id)!
    const approve=entry(decide(filed,office,'approved',''))
    const pending=send(family,request(sick))
    if (paid) send(office,approve)
    const before=read()
    const schedule=decision(before,ticket)
    assert.ok(Array.isArray(schedule),String(schedule))
    const attempt=paid?schedule:[approve]
    assert.throws(()=>send(office,...attempt,excused))
    assert.throws(()=>demoBookings(before,[excused,...attempt],office,at))
    assert.deepEqual(read(),before)
    const blocked=send(office,excused)
    assert.equal(bookingIssue(blocked,ticket),'excused')
    assert.equal(typeof decision(blocked,ticket),'string')
    assert.throws(()=>send(office,...attempt))
    assert.throws(()=>checkScheduleApprovals(blocked,schedule,at))
    if (!paid) {
      assert.equal(prepare(office,blocked,decide(filed,office,'approved',''),filed).issue,'change')
      assert.ok(prepare(office,blocked,decide(filed,office,'rejected','Follow up'),filed).changes)
    }
    assert.equal(monthTotals(read().entries,'2026-06','EGP').changes,paid?1500n:0n)
    assert.deepEqual(read().lessons,pending.lessons)
    assert.equal(read().tickets.find(t=>t.id===ticket.id)?.status,'pending')
  }
})

test('a half-month boundary and late edits are checked for free and legacy office-selected series',async tc=>{
  tc.mock.timers.enable({apis:['Date'],now:at})
  await policiesReady
  const data=fixture(),half={...term,end:'2026-06-14'}
  data.subscriptions=[half]
  data.lessons[0]={...source,date:half.end}
  data.entries[0]=tuitionEntry(half,{mode:'current',cadence:'half',currency:'EGP',amount:'5000'},'m1',stamp)
  data.entries[1].fields.end=half.end
  data.entries[2].fields.day='1'
  data.entries[3].fields.day='0'
  const draft={...move,reason:'prayer' as const,appointment:{...move.appointment!,date:'2026-06-15'}}
  const free=quote(data,draft)
  assert.equal(free.booking?.kind,'free')
  const family=demoActor('parent',data),office=demoActor('manager',data)
  const stop=renewalChange(data,family,plans(data,'s1')[0],at)!
  const stopped=applyBatch(data,[stop])
  assert.ok('issue' in reviewDraft(stopped,draft))
  const finalDay=quote(stopped,{...move,appointment:{date:half.end,slotId:'tue',time:'10:30'}})
  assert.equal(finalDay.booking?.kind,'paid')
  for (const ticket of [free,{...free,booking:undefined}]) {
    const accepted=applyBatch(data,[request(ticket)])
    const edits=decision(accepted,ticket)
    assert.ok(Array.isArray(edits),String(edits))
    const afterStop=applyBatch(accepted,[stop])
    assert.equal(typeof decision(afterStop,ticket),'string')
    assert.throws(()=>checkScheduleApprovals(afterStop,edits,at))
    assert.throws(()=>checkScheduleApprovals(accepted,[...edits,stop],at))
    assert.throws(()=>demoBookings(accepted,[...edits,stop],office,at))
    assert.doesNotThrow(()=>checkScheduleApprovals(accepted,edits,at))
  }
})

test('an older unpriced weekly request cannot collect for a later date excluded by a mid-month stop',tc=>{
  tc.mock.timers.enable({apis:['Date'],now:at})
  const data=fixture(),half={...term,end:'2026-06-14'}
  data.subscriptions=[half]
  data.entries[0]=tuitionEntry(half,{mode:'current',cadence:'half',currency:'EGP',amount:'5000'},'m1',stamp)
  data.lessons=[{...source,date:half.end},{...source,date:'2026-06-21',id:'last'}]
  const family=demoActor('parent',data)
  const stop=renewalChange(data,family,plans(data,'s1')[0],at)!
  for (const changeType of ['extra','duration'] as const) {
    const ticket:Ticket={...sick,id:'legacy',kind:'change',changeType,requestedDate:half.end,requestedTime:'10:00',
      duration:45,starts:half.end,...(changeType==='extra'?{requestedWeeks:2}:{})}
    const before=applyBatch(data,[request(ticket)]),blocked=applyBatch(before,[stop])
    const file:Entry={id:'file',kind:'receipt',authorId:'p1',studentId:'s1',createdAt:stamp,
      fields:{purpose:'change',amount:'2000',currency:'EGP',month:'2026-06',changeId:ticket.id,status:'pending'}}
    assert.ok(prepare(family,before,file).changes)
    assert.equal(eligibleChange(ticket,family.id,'s1',blocked,family),false)
    assert.equal(prepare(family,blocked,file).issue,'change')
    assert.throws(()=>demoBookings(blocked,[entry(file)],family,at))
  }
})
