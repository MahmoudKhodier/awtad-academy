import assert from 'node:assert/strict'
import test from 'node:test'
import { apiFor } from '../src/core/client.ts'
import { lessonClock, lessonStart } from '../src/core/lessonTime.ts'
import { applyBatch } from '../src/core/records.ts'
import { createSeed, demoActor, emptyAcademy } from '../src/core/seed.ts'
import type { Academy, Entry, Lesson, Mutation, Ticket } from '../src/core/types.ts'
import { decide, monthTotals, prepare } from '../src/finance/model.ts'
import { eligibleChange } from '../src/finance/policy.ts'
import { decideTicket } from '../src/office/rules.ts'
import { bookingIssue, deadline, expired, maintenance, overlap, reserved } from '../src/requests/booking.ts'
import { afterProofWindow, appointments, durationTargets, plannedLessons } from '../src/requests/calendar.ts'
import { review, type Draft } from '../src/requests/model.ts'
import { followUpLabel, receiptFollowUps } from '../src/requests/followUp.ts'
import { demoBookings, currentTerms } from '../src/requests/reservations.ts'
import { familyScope } from '../src/requests/scope.ts'
import { changeTerms } from '../src/requests/terms.ts'
import { authorizeFinance } from './finance.ts'
import { sessionState } from './policy.ts'
import { reservationEffects } from './reservations.ts'
import { checkScheduleApprovals, checkScheduleRequest } from './scheduling.ts'
import { policiesReady } from './specialist.ts'
import { startSandbox } from './testing.ts'

const now=new Date('2026-06-14T17:00:00Z') // 20:00 Cairo
const stamp=now.toISOString()
const source:Lesson={id:'src',teacherId:'t1',studentIds:['s1'],activity:'online',status:'scheduled',
  date:'2026-06-16',time:'10:00',duration:30,title:'Example',titleEn:'Example'}
const proposal:Ticket={id:'change1',kind:'change',studentId:'s1',lessonId:source.id,submittedBy:'p1',
  message:'Extra',createdAt:stamp,status:'pending',changeType:'extra',duration:30,starts:'2026-06-15',
  requestedDate:'2026-06-15',requestedTime:'09:00',requestedWeeks:3}
const june={id:'june',studentId:'s1',activity:'online' as const,status:'active' as const,
  start:'2026-06-01',end:'2026-06-30',sessions:8}
const request=(record:Ticket):Mutation=>({collection:'tickets',record})
const entry=(record:Entry):Mutation=>({collection:'entries',record})
const proof=(ticket:Ticket,at=now):Entry=>({id:'proof',kind:'receipt',studentId:'s1',authorId:'p1',createdAt:at.toISOString(),
  fields:{month:'2026-06',currency:'EGP',purpose:'change',amount:ticket.booking!.amount!,status:'pending',
    changeId:ticket.id,attachment:'data:application/pdf;base64,JVBERi0='}})
function fixture():Academy {
  const {people,students}=createSeed(now)
  return {...emptyAcademy(),people,students,lessons:[{...source}],subscriptions:[{...june}],entries:[
    {id:'rate',kind:'bookingFees',studentId:'s1',authorId:'m1',createdAt:stamp,fields:{
      termId:'june',activity:'online',sessions:'8',currency:'EGP',minute:'100',permanent:'4000',start:june.start,end:june.end}},
    {id:'slot',kind:'slot',staffId:'t1',authorId:'t1',createdAt:stamp,fields:{day:'1',time:'09:00',duration:'60',active:'1'}},
  ]}
}
function priced(data:Academy,patch:Partial<Ticket>={},at=now):Ticket {
  const ticket={...proposal,requestedDate:'2026-06-22',requestedWeeks:2,...patch}
  const booking=changeTerms(data,'s1',ticket,lessonClock(at),true)
  assert.ok(booking && booking!=='invalid')
  return {...ticket,booking}
}
function scope(data:Academy) {
  const actor=demoActor('parent',data)
  const family=familyScope({actor,data,student:data.students[0]})!
  return {...family,data}
}
function status(data:Academy,ticket:Ticket) {
  return receiptFollowUps([ticket],data.entries,Date.now(),data).get(ticket.id)!
}

test('20:00 Cairo offers 22 June instead of next morning, reprices the real series and protects all 24 hours',()=>{
  const data=fixture(),p=scope(data),clock=lessonClock(now)
  const plan={lesson:source,move:'extra' as const,starts:proposal.starts!,duration:30}
  assert.equal(changeTerms(data,'s1',proposal,clock,true),'invalid')
  assert.deepEqual(plannedLessons(p,plan,'2026-06-15','09:00',clock),[])
  const offers=appointments(p,plan,'2026-06-15',14,clock)
  assert.equal(offers[0]?.date,'2026-06-22')
  assert.equal(offers[0]?.time,'09:00')
  assert.ok(offers.every(o=>afterProofWindow(o,clock)))
  const quote:Draft={action:'extra',appointment:offers[0],duration:'30',lessonId:source.id,starts:plan.starts,
    termId:'',note:'',code:'',email:'',makeup:false}
  const context={actor:demoActor('parent',data),data,student:data.students[0],lang:'en' as const,t:(_:string,en:string)=>en}
  const valid=review(context,quote,clock)
  assert.ok('requests' in valid && valid.requests[0].booking?.amount==='6000')
  const changed={...data,students:data.students.map(s=>s.id==='s1'?{...s,activity:'onsite' as const}:s)}
  assert.ok('issue' in review({...context,data:changed},quote,clock))
  const later=priced(data)
  assert.equal(later.booking?.amount,'6000')
  assert.deepEqual(later.booking?.occurrences?.map(o=>o.date),['2026-06-22','2026-06-29'])
  const parent=demoActor('parent',data)
  const accepted=applyBatch(data,demoBookings(data,[request(later)],parent,now))
  assert.equal(deadline(accepted.tickets[0]),'2026-06-15T17:00:00.000Z')
  // An old client cannot restore the earlier quote by forging the hold timestamp.
  const older=new Date(now.getTime()-86400000),early=priced(data,{...proposal,createdAt:older.toISOString()},older)
  assert.equal(early.booking?.amount,'9000')
  assert.throws(()=>checkScheduleRequest(data,applyBatch(data,[request(early)]),early,now),/24 hours/)
  assert.throws(()=>demoBookings(data,[request(early)],parent,now))
  assert.throws(()=>reservationEffects(data,applyBatch(data,[request(early)]),[request(early)],parent,now))
  const noRate={...data,entries:data.entries.slice(1)}
  assert.equal(appointments(scope(noRate),plan,'2026-06-15',1,clock)[0]?.time,'09:00')
})

test('duration increases begin on the next eligible weekly lesson without losing earlier original lessons',()=>{
  const data=fixture(),clock=lessonClock(now)
  data.lessons=['15','22','29'].map((day,i)=>({...source,id:i?'week'+day:source.id,date:'2026-06-'+day,time:'09:00'}))
  const plan={lesson:data.lessons[0],move:'duration' as const,duration:45,starts:'2026-06-15'}
  assert.deepEqual(plannedLessons(scope(data),plan,plan.starts,'09:00',clock).map(l=>l.id),['week22','week29'])
  const ticket=priced(data,{changeType:'duration',duration:45,requestedWeeks:undefined})
  assert.deepEqual(ticket.booking?.occurrences?.map(o=>o.id),['week22','week29'])
  assert.equal(ticket.booking?.amount,'3000')
  const parent=demoActor('parent',data)
  const held=applyBatch(data,demoBookings(data,[request(ticket)],parent,now))
  assert.deepEqual(held.lessons,data.lessons)
  assert.equal(bookingIssue(held,ticket,now.getTime()),undefined)
  assert.equal(bookingIssue({...held,lessons:held.lessons.slice(0,-1)},ticket,now.getTime()),'source')
  const locked={...held,evaluations:[{...createSeed(now).evaluations[0],lessonId:'week29',published:false}]}
  assert.equal(bookingIssue(locked,ticket,now.getTime()),'source')
  const group={...held,lessons:held.lessons.map(l=>l.id==='week29'?{...l,studentIds:['s1','s6']}:l)}
  assert.equal(bookingIssue(group,ticket,now.getTime()),'source')
  const onlyFirst={...data,lessons:data.lessons.slice(0,1)}
  assert.deepEqual(plannedLessons(scope(onlyFirst),plan,plan.starts,'09:00',clock),[])
  assert.equal(changeTerms(onlyFirst,'s1',ticket,clock,true),'invalid')
})

test('24 hours means elapsed time across both Cairo clock changes and every last millisecond',()=>{
  const spring=lessonClock(new Date('2026-04-23T16:12:30Z'))
  assert.equal(afterProofWindow({date:'2026-04-24',time:'19:12'},spring),false)
  assert.equal(afterProofWindow({date:'2026-04-24',time:'19:13'},spring),true)
  const autumn=lessonClock(new Date('2026-10-29T15:00Z'))
  assert.equal(afterProofWindow({date:'2026-10-30',time:'17:00'},autumn),false)
  assert.equal(afterProofWindow({date:'2026-10-30',time:'17:00'},{...autumn,stamp:autumn.stamp-1}),true)
  assert.equal(afterProofWindow({date:'2026-10-29',time:'23:20'},spring),false)
  const data=fixture(),start='2026-10-01',end='2026-10-31'
  data.subscriptions=[{...june,start,end}]
  data.entries[0].fields={...data.entries[0].fields,start,end}
  const ambiguous=['22','29'].map(day=>({...source,date:'2026-10-'+day,time:'23:20'}))
  assert.deepEqual(durationTargets(data,'s1',ambiguous[0],ambiguous,40,spring),[])
  const night={...source,date:'2026-04-23',time:'23:30',duration:90}
  assert.equal(overlap(night,{...source,date:'2026-04-24',time:'01:15'}),true)
  assert.equal(overlap(night,{...source,date:'2026-04-24',time:'02:00'}),false)
  assert.equal(overlap({...source,date:'2026-10-29',time:'23:30'},{...source,date:'2026-10-29',time:'23:45'}),true)
})

test('reviewer case 140 rejects legacy short holds once the first session starts, even before proof expiry',tc=>{
  const late=new Date('2026-06-15T08:00:00Z') // 11:00 Cairo
  tc.mock.timers.enable({apis:['Date'],now:late})
  const data=fixture(),parent=demoActor('parent',data),office=demoActor('manager',data)
  const ticket=priced(data,proposal,new Date(now.getTime()-86400000))
  data.tickets=[ticket]
  assert.equal(expired(ticket,data.entries,late.getTime()),false)
  assert.equal(bookingIssue(data,ticket),'time')
  assert.equal(currentTerms(data,ticket),false)
  assert.equal(eligibleChange(ticket,'p1','s1',data,parent),false)
  const receipt=proof(ticket,late)
  assert.equal(prepare(parent,data,receipt).issue,'change')
  assert.throws(()=>demoBookings(data,[entry(receipt)],parent,late))
  assert.throws(()=>authorizeFinance(parent,receipt,undefined,data,applyBatch(data,[entry(receipt)])))
  const earlier=proof(ticket)
  const pending=applyBatch(data,[entry(earlier)])
  const approved=decide(earlier,office,'approved','')
  assert.equal(prepare(office,pending,approved,earlier).issue,'change')
  assert.throws(()=>demoBookings(pending,[entry(approved)],office,late))
  assert.throws(()=>reservationEffects(pending,applyBatch(pending,[entry(approved)]),[entry(approved)],office,late))
  assert.equal(monthTotals(pending.entries,'2026-06','EGP').changes,0n)
  assert.ok(prepare(office,pending,decide(earlier,office,'rejected','Contacted family'),earlier).changes)
  const priorPayment=applyBatch(data,[entry(approved)])
  const follow=status(priorPayment,ticket)
  assert.equal(follow.state,'reviewed')
  assert.equal(follow.issue,'time')
  assert.match(followUpLabel((_,en)=>en,'en',follow),/Manual settlement.*no automatic refund/)
  assert.match(followUpLabel(ar=>ar,'ar',follow),/تسوية المبلغ يدويًا/)
  const afterDeadline=new Date(Date.parse(deadline(ticket)!)+1)
  assert.deepEqual(maintenance(priorPayment,afterDeadline),[])
  assert.equal(monthTotals(priorPayment.entries,'2026-06','EGP').changes,9000n)
  assert.equal(reserved(priorPayment,afterDeadline.getTime()).filter(l=>lessonStart(l)>afterDeadline.getTime()).length,2)
  const decision=decideTicket({actor:office,data:priorPayment,t:(_,en)=>en},ticket.id,
    {status:'approved',response:'ok',date:ticket.requestedDate,time:ticket.requestedTime,extraCount:3},
    lessonClock(late).date,()=> 'new')
  assert.equal(typeof decision,'string')
  const forged=request({...ticket,status:'approved'})
  assert.throws(()=>checkScheduleApprovals(priorPayment,[forged],late))
  assert.throws(()=>demoBookings(priorPayment,[forged],office,late))
})

test('reviewer case 123 blocks paused, modified and withdrawn terms for refreshed parent, office, demo and full policy',async tc=>{
  tc.mock.timers.enable({apis:['Date'],now})
  await policiesReady
  const data=fixture(),ticket=priced(data)
  data.tickets=[ticket]
  const receipt=proof(ticket),manager=demoActor('manager',data),guardian=demoActor('parent',data)
  assert.ok(prepare(guardian,data,receipt).changes)
  const good=sessionState({actor:guardian,academy:data},undefined)
  assert.ok(prepare(good.actor,good.data,receipt).changes)
  for (const changed of [
    {...data,subscriptions:[{...june,status:'paused' as const}]},
    {...data,subscriptions:[{...june,status:'expired' as const}]},
    {...data,subscriptions:[{...june,sessions:9}]},
    {...data,subscriptions:[{...june,id:'replacement'}]},
    {...data,subscriptions:[{...june,end:'2026-06-28'}]},
    {...data,lessons:[{...source,status:'cancelled' as const}]},
    {...data,lessons:[{...source,time:'12:00'}]},
    {...data,students:data.students.map(s=>s.id==='s1'?{...s,activity:'onsite' as const}:s)},
    {...data,people:data.people.map(p=>p.id==='t1'?{...p,active:false}:p)},
    {...data,entries:data.entries.filter(e=>e.kind!=='slot')},
  ]) {
    const {actor,data:family}=sessionState({actor:guardian,academy:changed},undefined)
    assert.deepEqual(actor.bookingView?.deliverable,[])
    assert.equal(eligibleChange(ticket,'p1','s1',family,actor),false)
    assert.equal(prepare(actor,family,receipt).issue,'change')
    assert.ok(status(changed,ticket).issue)
    assert.throws(()=>demoBookings(changed,[entry(receipt)],guardian,now))
    const pending=applyBatch(changed,[entry(receipt)])
    const approved=decide(receipt,manager,'approved','')
    assert.equal(prepare(manager,pending,approved,receipt).issue,'change')
    assert.throws(()=>authorizeFinance(manager,approved,receipt,pending,applyBatch(pending,[entry(approved)])))
  }
})

test('full projected availability catches a hidden final conflict without leaking another student or coordinator branch',async tc=>{
  tc.mock.timers.enable({apis:['Date'],now})
  await policiesReady
  const data=fixture(),ticket=priced(data),receipt=proof(ticket)
  data.tickets=[ticket]
  data.students[5].branch='private-school'
  const scopes=new Map([['a1',data.students[0].branch]])
  function projected(role:'parent'|'coordinator') {
    return sessionState({actor:demoActor(role,data),academy:data},scopes)
  }
  for (const role of ['parent','coordinator'] as const) {
    const good=projected(role)
    assert.deepEqual(good.actor.bookingView?.deliverable,[ticket.id])
    assert.equal(bookingIssue(good.data,ticket,Date.now(),good.actor),undefined)
    const stale={...good.data,revision:good.data.revision+1}
    assert.equal(bookingIssue(stale,ticket,Date.now(),good.actor),'schedule')
    if (role==='parent') {
      assert.ok(prepare(good.actor,good.data,receipt).changes)
      assert.equal(prepare(good.actor,stale,receipt).issue,'change')
    }
  }
  data.lessons.push({...source,id:'secret',date:'2026-06-29',time:'09:10',studentIds:['s6']})
  const other={...ticket,id:'private-ticket',studentId:'s6',submittedBy:'other',lessonId:'secret'}
  data.tickets.push(other)
  for (const role of ['parent','coordinator'] as const) {
    const view=projected(role)
    assert.deepEqual(view.data.lessons.map(l=>l.id),[source.id])
    assert.deepEqual(view.actor.bookingView?.deliverable,[])
    assert.doesNotMatch(JSON.stringify(view.actor.bookingView),/secret|private-ticket|s6|private-school/)
    assert.equal(bookingIssue(view.data,ticket,Date.now(),view.actor),'schedule')
    if (role==='parent') assert.equal(prepare(view.actor,view.data,receipt).issue,'change')
    else {
      const pending=applyBatch(view.data,[entry(receipt)])
      assert.equal(prepare(view.actor,pending,decide(receipt,view.actor,'approved',''),receipt).issue,'change')
    }
  }
})

test('paid permanent changes require both the original and proposed first lesson to remain future',()=>{
  const data=fixture()
  const ticket=priced(data,{changeType:'permanent',scheduleReason:'other',requestedWeeks:undefined,
    duration:undefined,starts:source.date})
  data.tickets=[ticket]
  assert.equal(ticket.booking?.kind,'paid')
  assert.equal(bookingIssue(data,ticket,lessonStart(source)-1),undefined)
  assert.equal(bookingIssue(data,ticket,lessonStart(source)),'time')
  const earlier={...ticket,requestedDate:'2026-06-15',starts:'2026-06-15'}
  const proposed=lessonStart({date:'2026-06-15',time:'09:00'})
  assert.equal(bookingIssue(data,earlier,proposed-1),undefined)
  assert.equal(bookingIssue(data,earlier,proposed),'time')
})

test('loopback rejects new short starts and stale submissions or approvals atomically, while keeping existing proof visible',async tc=>{
  tc.mock.timers.enable({apis:['Date'],now})
  const data=fixture(),ticket=priced(data)
  const app=await startSandbox(data)
  tc.after(()=>app.close())
  const api=apiFor(app.url)
  const parent=await api.login({...app.credentials.get('p1')!,role:'parent'})
  const manager=await api.login({...app.credentials.get('m1')!,role:'manager'})
  const family=(change:Mutation)=>api.save(parent.token,app.store.revision(),[change])
  const office=(change:Mutation)=>api.save(manager.token,app.store.revision(),[change])
  const short=priced(data,proposal,new Date(now.getTime()-86400000))
  await assert.rejects(family(request(short)),/INVALID/)
  await family(request(ticket))
  const pause:Mutation={collection:'subscriptions',record:{...june,status:'paused'}}
  await office(pause)
  const refreshed=await api.state(parent.token)
  assert.equal(bookingIssue(refreshed.data,ticket,Date.now(),refreshed.actor),'term')
  const receipt=proof(ticket)
  await assert.rejects(family(entry(receipt)),/INVALID/)
  await office({collection:'subscriptions',record:june})
  const accepted=await family(entry(receipt))
  const stored=accepted.data.entries.find(e=>e.id===receipt.id)!
  const approve=entry(decide(stored,manager.actor,'approved',''))
  await office(pause)
  await assert.rejects(office(approve),/INVALID/)
  await office({collection:'subscriptions',record:june})
  tc.mock.timers.setTime(lessonStart(ticket.booking!.occurrences![0]))
  // The login session may expire independently of the protected booking.
  const current=await api.login({...app.credentials.get('m1')!,role:'manager'})
  await assert.rejects(api.save(current.token,app.store.revision(),[approve]),/INVALID/)
  const final=(await api.state(current.token)).data
  assert.equal(final.tickets[0].status,'pending')
  assert.equal(final.entries.find(e=>e.id===receipt.id)?.fields.status,'pending')
  assert.equal(monthTotals(final.entries,'2026-06','EGP').changes,0n)
  assert.equal(status(final,ticket).issue,'time')
})
