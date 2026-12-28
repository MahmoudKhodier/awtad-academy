import assert from 'node:assert/strict'
import test from 'node:test'
import { apiFor } from '../src/core/client.ts'
import { applyBatch } from '../src/core/records.ts'
import { createSeed, demoActor, emptyAcademy } from '../src/core/seed.ts'
import { clockAt, plusDays, weekday } from '../src/core/time.ts'
import type { Academy, Actor, Entry, Lesson, Mutation, Ticket } from '../src/core/types.ts'
import { tuitionEntry } from '../src/billing/terms.ts'
import { decideTicket } from '../src/office/rules.ts'
import { changeCounts, evidence, withBookingView } from '../src/requests/booking.ts'
import { cairoInstant } from '../src/requests/cairo.ts'
import { advance } from '../src/requests/calendar.ts'
import { receiptFollowUps } from '../src/requests/followUp.ts'
import { deadline, demoBookings, maintenance, validBooking } from '../src/requests/reservations.ts'
import { changeTerms } from '../src/requests/terms.ts'
import { authorize, canRead, reservationEffects } from './reservations.ts'
import { checkScheduleApprovals, checkScheduleRequest } from './scheduling.ts'
import { startSandbox } from './testing.ts'

const at=new Date('2027-07-01T18:30:00.000Z') // 21:30 Cairo, six hours before the first lesson.
const iso=at.toISOString()
const source:Lesson={id:'first',teacherId:'t1',studentIds:['s1'],date:'2027-07-02',time:'03:30',
  activity:'online',title:'Reading',titleEn:'Reading',duration:30,status:'scheduled'}
const config:Entry={id:'prices',kind:'bookingFees',studentId:'s1',authorId:'m1',createdAt:iso,
  fields:{termId:'term',activity:'online',start:'2027-07-01',end:'2027-07-31',sessions:'8',
    currency:'EGP',minute:'101',permanent:'4000',original:'40000'}}
const slot=(id:string,date:string,time:string,duration:string):Entry=>({id,kind:'slot',staffId:'t1',
  authorId:'t1',createdAt:iso,fields:{active:'1',time,duration,day:String(weekday(date))}})
function fixture():Academy {
  const seed=createSeed(at)
  return {...emptyAcademy(),people:seed.people,students:seed.students,
    lessons:[source,...[14,21,28].map(d=>({...source,date:plusDays(source.date,d),id:'next'+d}))],
    entries:[config,slot('extension','2027-07-16','04:00','30'),slot('next','2027-07-15','14:00','120')],
    subscriptions:[{id:'term',studentId:'s1',activity:'online',start:'2027-07-01',end:'2027-07-31',sessions:8,status:'active'}]}
}
const quote=(data:Academy,id:string,patch:Partial<Ticket>={}):Ticket=>{
  const t:Ticket={id,kind:'change',changeType:'extra',studentId:'s1',lessonId:'first',message:'Request',
    submittedBy:'p1',createdAt:iso,status:'pending',requestedDate:'2027-07-15',requestedTime:'14:00',
    requestedWeeks:3,duration:30,starts:'2027-07-15',...patch}
  const booking=changeTerms(data,t.studentId,t,clockAt(at),true)
  assert.notEqual(booking,'invalid')
  if (booking && booking!=='invalid') t.booking=booking
  return t
}
const one:Partial<Ticket>={changeType:'temporary',starts:undefined,requestedWeeks:undefined,duration:undefined}
const longer:Partial<Ticket>={changeType:'duration',duration:45,requestedDate:'2027-07-16',requestedTime:'03:30',requestedWeeks:undefined}
const permanent:Partial<Ticket>={...one,changeType:'permanent',requestedDate:'2027-07-08',starts:source.date}
const receipt=(ticket:Ticket,stamp=iso):Entry=>({id:'proof',kind:'receipt',authorId:'p1',studentId:'s1',createdAt:stamp,
  fields:{purpose:'change',month:'2027-07',status:'pending',currency:'EGP',amount:ticket.booking!.amount!,
    changeId:ticket.id,attachment:'data:application/pdf;base64,JVBERi0='}})
const request=(record:Ticket):Mutation=>({collection:'tickets',record})
const entry=(record:Entry):Mutation=>({collection:'entries',record})
const edit=(record:Lesson):Mutation=>({collection:'lessons',record})
function save(before:Academy,changes:Mutation[],actor:Actor=demoActor('parent',before),now=at) {
  const after=applyBatch(before,changes)
  for (const m of changes) if (m.collection==='tickets' && !before.tickets.some(t=>t.id===m.record.id))
    checkScheduleRequest(before,after,m.record,now)
  const extra=reservationEffects(before,after,changes,actor,now)
  return extra.length?applyBatch(after,extra):after
}

test('Cairo changes use actual elapsed time and a fixed 24-hour deadline across DST',()=>{
  assert.equal(cairoInstant('2026-04-24','00:30'),undefined)
  assert.equal(cairoInstant('2026-10-29','23:15'),undefined)
  const repeated=[new Date('2026-10-29T20:30:00Z'),new Date('2026-10-29T21:30:00Z')]
  assert.deepEqual(clockAt(repeated[0]),clockAt(repeated[1]))
  const morning={...source,date:'2026-10-30',time:'05:00'}
  assert.deepEqual(repeated.map(d=>advance(morning,{...clockAt(d),stamp:d.getTime()}).closed),[false,true])
  assert.equal(cairoInstant('2027-07-02','03:30'),at.getTime()+21600000)
  const data=fixture()
  const t=quote(data,'hold',{createdAt:'2026-04-23T16:12:30.321Z'})
  assert.equal(deadline(t),'2026-04-24T16:12:30.321Z')
  assert.equal(clockAt(new Date(deadline(t)!)).time,'19:12')
  const direct=quote(data,'one',one)
  assert.equal(direct.booking?.kind,'direct')
  assert.throws(()=>save(data,[request(direct)],undefined,new Date(at.getTime()+1)))
  const moved=save(data,[request(direct)])
  assert.equal(moved.tickets[0].status,'approved')
  assert.equal(moved.lessons[0].date,direct.requestedDate)
  assert.deepEqual(moved.lessons.slice(1),data.lessons.slice(1))
  assert.equal(moved.notices[0].route?.id,'first')
  assert.ok(moved.entries.some(e=>e.kind==='message' && e.staffId==='t1' && e.studentId==='s1'))
  assert.equal(applyBatch(data,demoBookings(data,[request(direct)],demoActor('parent',data),at)).tickets[0].status,'approved')
})

test('a direct group split preserves the other students without exposing their IDs',()=>{
  const data=fixture()
  data.lessons[0]={...source,studentIds:['s1','s6']}
  const proposed=quote(data,'split',one)
  const moved=save(data,[request(proposed)])
  assert.deepEqual(moved.lessons.at(-1)?.studentIds,['s6'])
  assert.deepEqual(moved.lessons[0].studentIds,['s1'])
  assert.equal(moved.lessons.at(-1)?.date,source.date)
  data.lessons.push({...source,id:'private',date:'2027-07-15',time:'14:11',studentIds:['s6']})
  const view=withBookingView(demoActor('parent',data),data,at).bookingView
  assert.ok(view?.busy.some(s=>s.time==='14:11'))
  assert.doesNotMatch(JSON.stringify(view),/private|s6|Reading/)
  assert.throws(()=>save(data,[request(proposed)]))
  data.lessons.pop()
  data.entries.find(e=>e.id==='next')!.fields.active='0'
  assert.throws(()=>save(data,[request(proposed)]))
})

test('three seasonal allowances and unlimited prayer changes are shared across guardians, never across children',()=>{
  const data=fixture()
  for (const reason of ['school','holiday','ramadan','prayer','prayer'] as const) {
    const free=quote(data,'free'+data.tickets.length,{...permanent,scheduleReason:reason})
    assert.equal(free.booking?.kind,'free')
    data.tickets.push({...free,status:'approved',submittedBy:'guardian2'})
    const next=quote(data,'repeat',{...permanent,scheduleReason:reason})
    assert.equal(next.booking?.kind,reason==='prayer'?'free':'paid')
  }
  const paid=quote(data,'paid',{...permanent,scheduleReason:'other'})
  assert.equal(paid.booking?.amount,'4000')
  assert.equal(deadline(paid),undefined)
  data.tickets.push({...paid,status:'approved'})
  assert.deepEqual(changeCounts(data,'s1','2027'),{studentId:'s1',year:'2027',free:3,prayer:2,paid:1,used:['school','holiday','ramadan']})
  assert.equal(changeCounts(data,'s2','2027').free,0)
  assert.equal(changeCounts(data,'s1','2028').free,0)
  const stale={...paid,booking:data.tickets[0].booking,scheduleReason:'school' as const}
  assert.throws(()=>save(data,[request(stale)]))
  assert.throws(()=>save(data,[request({...paid,booking:undefined})]))
  const clean=fixture()
  const seasonal=quote(clean,'a',{...permanent,scheduleReason:'school'})
  clean.tickets.push({...seasonal,status:'rejected'})
  assert.equal(quote(clean,'b',seasonal).booking?.kind,'free')
})

test('fees and individual occurrences are server-derived, signed-in managers alone can configure them',()=>{
  const data=fixture(), manager=demoActor('manager',data), guardian=demoActor('parent',data)
  const without={...data,entries:data.entries.slice(1)}
  assert.equal(quote(without,'no-price').booking,undefined)
  assert.equal(quote({...data,subscriptions:[...data.subscriptions,{...data.subscriptions[0],id:'other'}]},'ambiguous').booking,undefined)
  assert.ok(canRead(guardian,config,data))
  assert.equal(canRead(demoActor('teacher',data),config,data),false)
  authorize(manager,config,undefined,without,data)
  for (const role of ['parent','teacher','coordinator'] as const)
    assert.throws(()=>authorize(demoActor(role,data),config,undefined,without,data))
  for (const bad of [{minute:'0'},{minute:'1.5'},{currency:'GBP'},{sessions:'7'},{start:'2027-07-02'},{surprise:'1'}] as Entry['fields'][])
    assert.throws(()=>authorize(manager,{...config,fields:{...config.fields,...bad}},undefined,without,data))
  const t=quote(data,'duration',longer)
  assert.equal(t.booking?.amount,'4545')
  assert.equal(t.booking?.original,'40000')
  assert.deepEqual(t.booking?.occurrences?.map(o=>o.id),['next14','next21','next28'])
  assert.equal(validBooking({...t.booking,until:'2100-01-01'}),false)
  for (const booking of [undefined,{...t.booking!,amount:'1'},{...t.booking!,kind:'free' as const},
    {...t.booking!,teacherId:'t2'},{...t.booking!,occurrences:t.booking!.occurrences!.slice(1)}])
    assert.throws(()=>save(data,[request({...t,booking})]))
  assert.throws(()=>save(data,[request({...t,requestedTime:'03:35'})]))
  const held=save(data,[request(t)])
  assert.deepEqual(held.lessons,data.lessons)
  const late={...source,id:'conflict',date:'2027-07-30',time:'04:07',studentIds:['s6']}
  assert.throws(()=>save(held,[edit(late)],manager))
  assert.throws(()=>save(held,[edit({...late,teacherId:'t2',studentIds:['s2','s1']})],manager))
  assert.throws(()=>save(held,[edit({...data.lessons[1],status:'cancelled'})],manager))
  const occupied={...data,lessons:[...data.lessons,late]}
  assert.throws(()=>save(occupied,[request(t)]))
  assert.doesNotThrow(()=>save(held,[edit({...late,time:'04:15'})],manager))
})

test('current tuition can supply original cost in a different currency and later renewals never do',()=>{
  const data=fixture(),term=data.subscriptions[0]
  const price=tuitionEntry(term,{currency:'USD',amount:'575',cadence:'month',mode:'current'},'m1',iso)
  data.entries.push(price)
  const current=quote(data,'priced')
  assert.equal(current.booking?.original,'575')
  assert.equal(current.booking?.originalCurrency,'USD')
  assert.equal(current.booking?.currency,'EGP')
  assert.equal(current.booking?.amount,'9090')
  price.fields.mode='next'
  assert.equal(quote(data,'renewal').booking?.original,'40000')
  assert.throws(()=>save(data,[request(current)]))
  data.entries[0]={...config,fields:{...config.fields,minute:'333'}}
  assert.throws(()=>save(data,[request(quote(fixture(),'old-rate'))]))
})

test('review protects every future slot without stopping attendance on the original lessons',()=>{
  const data=fixture(),t=quote(data,'later',longer),teacher=demoActor('teacher',data)
  const held=save(data,[request(t)])
  const next=data.lessons[1]
  const afterLesson=new Date(at.getTime()+7*3600000)
  const finished=save(held,[edit({...source,status:'complete'})],teacher,afterLesson)
  const proof=receipt(t,afterLesson.toISOString())
  const reviewing=save(finished,[entry(proof)],undefined,afterLesson)
  assert.throws(()=>save(reviewing,[edit({...next,status:'complete'})],teacher,afterLesson))
  const later=new Date(cairoInstant(next.date,next.time)!+3600000)
  const completed=save(reviewing,[edit({...next,status:'complete'})],teacher,later)
  assert.equal(completed.tickets[0].status,'pending')
  assert.deepEqual(maintenance(completed,later),[])
  assert.throws(()=>save(completed,[edit({...source,id:'overlap',studentIds:['s6'],
    date:'2027-07-30',time:'04:00'})],teacher,later))
})

test('expiry is idempotent, respects a submitted receipt, and rejects backdating and unrelated proof',()=>{
  const data=fixture(), t=quote(data,'hold'), held=save(data,[request(t)])
  const end=Date.parse(deadline(t)!), before=new Date(end-1), after=new Date(end)
  assert.equal(t.booking?.amount,'9090')
  assert.deepEqual(maintenance(held,before),[])
  const released=applyBatch(held,maintenance(held,after))
  assert.deepEqual(maintenance(released,after),[])
  assert.equal(released.tickets[0].status,'cancelled')
  assert.deepEqual(released.lessons,data.lessons)
  const proof=receipt(t,before.toISOString())
  const reserved=save(held,[entry(proof)],undefined,before)
  assert.equal(receiptFollowUps(reserved.tickets,reserved.entries,end).get(t.id)?.state,'submitted')
  assert.deepEqual(maintenance(reserved,after),[])
  assert.throws(()=>save(reserved,[request({...t,status:'cancelled'})],undefined,after))
  assert.throws(()=>save(reserved,[entry({...proof,id:'second'})],undefined,after))
  assert.throws(()=>save(held,[entry(receipt(t,after.toISOString()))],undefined,after))
  const withStatus=(status:string):Entry=>({...proof,fields:{...proof.fields,status}})
  const denied=save(reserved,[entry(withStatus('rejected'))],demoActor('manager',data),after)
  assert.equal(maintenance(denied,after)[0].record.id,t.id)
  const approved=save(reserved,[entry(withStatus('approved'))],demoActor('manager',data),after)
  assert.deepEqual(maintenance(approved,after),[])
  for (const invalid of [{...proof,authorId:'other'},{...proof,studentId:'s2'},
    {...proof,createdAt:new Date(at.getTime()-1).toISOString()},{...proof,createdAt:after.toISOString()},
    ...([{purpose:'subscription'},{amount:'90'},{currency:'USD'},{changeId:'other'},{attachment:''}] as Entry['fields'][])
      .map(f=>({...proof,fields:{...proof.fields,...f}}))]) {
    assert.equal(evidence(t,[invalid],end).length,0)
    assert.equal(maintenance({...held,entries:[...held.entries,invalid]},after)[0].record.id,t.id)
  }
})

test('the office must deliver every reserved time, duration, participant and status',t=>{
  t.mock.timers.enable({apis:['Date'],now:at})
  for (const patch of [{},longer]) {
    const data=fixture(), ticket=quote(data,'change',patch)
    const held=save(data,[request(ticket)])
    const office=demoActor('coordinator',data)
    let id=0
    const decision=decideTicket({data:held,actor:office,t:(_,en)=>en},ticket.id,
      {status:'approved',response:'Done',date:ticket.requestedDate,time:ticket.requestedTime,
        extraCount:3,occurrenceIds:ticket.booking!.occurrences!.flatMap(o=>o.id?[o.id]:[])},
      clockAt(at).date,()=> 'extra'+(++id))
    assert.ok(Array.isArray(decision),String(decision))
    assert.equal(decision.length,4)
    assert.throws(()=>save(held,decision,office))
    const approved=receipt(ticket)
    approved.fields.status='approved'
    held.entries.push(approved)
    checkScheduleApprovals(held,decision)
    assert.doesNotThrow(()=>save(held,decision,office))
    assert.throws(()=>checkScheduleApprovals(held,decision.slice(0,-1)))
    const last=decision.at(-1)!
    assert.equal(last.collection,'lessons')
    for (const wrong of [{studentIds:['s1','s6']},{teacherId:'t2'},{time:'14:01'},{duration:60},{status:'cancelled' as const}])
      assert.throws(()=>checkScheduleApprovals(held,[...decision.slice(0,-1),edit({...last.record,...wrong})]))
  }
})


test('loopback accepts a confirmed direct move without a staff decision and rejects a hidden conflict',async t=>{
  t.mock.timers.enable({apis:['Date'],now:at})
  const data=fixture()
  const direct=quote(data,'instant',one)
  data.lessons.push({...source,id:'hidden',studentIds:['s6'],date:'2027-07-15',time:'14:15'})
  const app=await startSandbox(data)
  t.after(()=>app.close())
  const api=apiFor(app.url)
  const parent=await api.login({...app.credentials.get('p1')!,role:'parent'})
  const teacher=await api.login({...app.credentials.get('t1')!,role:'teacher'})
  assert.ok(parent.actor.bookingView?.busy.some(b=>b.date==='2027-07-15' && b.time==='14:15'))
  assert.ok(parent.data.lessons.every(l=>l.id!=='hidden'))
  const save=(r:Ticket)=>api.save(parent.token,parent.data.revision,[request(r)])
  await assert.rejects(save(direct),/INVALID/)
  await assert.rejects(save({...direct,requestedTime:'17:30'}),/INVALID/)
  await assert.rejects(save({...direct,status:'approved'}),/FORBIDDEN|INVALID/)
  const {data:moved}=await save({...direct,requestedTime:'15:15'})
  assert.equal(moved.tickets[0].status,'approved')
  assert.equal(moved.lessons.find(l=>l.id==='first')?.time,'15:15')
  assert.ok(moved.notices.some(n=>n.route?.id==='first'))
  assert.ok((await api.state(teacher.token)).data.entries.some(e=>e.kind==='message' && e.studentId==='s1'))
})

test('two concurrent requests cannot occupy the same slot, even after refresh, and a timely receipt survives review',async t=>{
  t.mock.timers.enable({apis:['Date'],now:at})
  const data=fixture()
  data.students[1]={...data.students[1],teacherId:'t1'}
  data.lessons.push({...source,id:'second',studentIds:['s2'],time:'06:00'})
  data.subscriptions.push({...data.subscriptions[0],id:'term2',studentId:'s2'})
  data.entries.push({...config,id:'prices2',studentId:'s2',fields:{...config.fields,termId:'term2'}})
  const app=await startSandbox(data)
  t.after(()=>app.close())
  const api=apiFor(app.url)
  const {token,data:snapshot}=await api.login({...app.credentials.get('p1')!,role:'parent'})
  const manager=await api.login({...app.credentials.get('m1')!,role:'manager'})
  const save=(...changes:Mutation[])=>api.save(token,app.store.revision(),changes)
  const a=quote(snapshot,'a',{createdAt:'2099-12-30T22:10:11Z'})
  const b=quote(snapshot,'b',{lessonId:'second',studentId:'s2'})
  await assert.rejects(save(request({...a,booking:undefined})),/INVALID/)
  await assert.rejects(save(request({...a,booking:{...a.booking!,currency:'USD'}})),/INVALID/)
  await assert.rejects(save(request({...a,booking:{...a.booking!,occurrences:a.booking!.occurrences!.slice(1)}})),/INVALID/)
  await assert.rejects(save(entry({...config,id:'spoof',authorId:'p1'})),/FORBIDDEN|INVALID/)
  const results=await Promise.allSettled([a,b].map(r=>api.save(token,snapshot.revision,[request(r)])))
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1)
  assert.equal(results.filter(r=>r.status==='rejected' && String(r.reason).includes('CONFLICT')).length,1)
  const winner=(await api.state(token)).data.tickets[0]
  assert.equal(winner.createdAt,iso)
  assert.equal(deadline(winner),'2027-07-02T18:30:00.000Z')
  await assert.rejects(save(request(winner.id==='a'?b:a)),/INVALID/)
  const proof={...receipt(winner,'1999-01-01T00:00:00.000Z'),studentId:winner.studentId}
  for (const bad of [{currency:'USD'},{amount:'9000'},{attachment:''},{changeId:'outside'}] as Entry['fields'][])
    await assert.rejects(save(entry({...proof,fields:{...proof.fields,...bad}})),/INVALID|FORBIDDEN/)
  const editOffice=(...changes:Mutation[])=>api.save(manager.token,app.store.revision(),changes)
  const lesson={...source,id:'late',studentIds:['s6'],date:'2027-07-29',time:'14:25'}
  await assert.rejects(editOffice(edit(lesson)),/INVALID/)
  const result=await save(entry(proof))
  const stored=result.data.entries.find(e=>e.id==='proof')!
  assert.equal(stored.createdAt,iso)
  await assert.rejects(save(request({...winner,status:'cancelled'})),/INVALID|FORBIDDEN/)
  t.mock.timers.setTime(Date.parse(deadline(winner)!))
  const current=await api.login({...app.credentials.get('m1')!,role:'manager'})
  assert.equal(current.data.tickets[0].status,'pending')
  await assert.rejects(api.save(current.token,current.data.revision,[edit(lesson)]),/INVALID/)
  const rejected=entry({...stored,fields:{...stored.fields,status:'rejected',reviewerId:'m1',response:'Unreadable'}})
  await api.save(current.token,app.store.revision(),[rejected])
  const released=await api.state(current.token)
  assert.equal(released.data.tickets[0].status,'cancelled')
  const guardian=await api.login({...app.credentials.get('p1')!,role:'parent'})
  await assert.rejects(api.save(guardian.token,guardian.data.revision,[entry({...proof,id:'late-proof'})]),/INVALID|FORBIDDEN/)
  await api.save(current.token,app.store.revision(),[edit(lesson)])
})

test('loopback freezes the accepted price, requires approval of proof, and commits exactly the paid dates',async t=>{
  t.mock.timers.enable({apis:['Date'],now:at})
  const data=fixture(),app=await startSandbox(data)
  t.after(()=>app.close())
  const api=apiFor(app.url)
  const parent=await api.login({...app.credentials.get('p1')!,role:'parent'})
  const manager=await api.login({...app.credentials.get('m1')!,role:'manager'})
  const office=(...changes:Mutation[])=>api.save(manager.token,app.store.revision(),changes)
  const guardian=(...changes:Mutation[])=>api.save(parent.token,app.store.revision(),changes)
  const stale=quote(parent.data,'increase',longer)
  const fees={...config,fields:{...config.fields,minute:'250'}}
  await office(entry(fees))
  await assert.rejects(guardian(request(stale)),/INVALID/)
  const fresh=quote((await api.state(parent.token)).data,'increase',longer)
  const created=await guardian(request(fresh))
  const accepted=created.data.tickets[0]
  assert.equal(accepted.booking?.amount,'11250')
  await office(entry(config))
  const proof=receipt(accepted)
  await guardian(entry(proof))
  const {data:current,actor}=await api.state(manager.token)
  const edits=decideTicket({data:current,actor,t:(_,en)=>en},accepted.id,
    {status:'approved',response:'Confirmed',occurrenceIds:accepted.booking!.occurrences!.map(o=>o.id!)},
    clockAt(at).date,()=> 'unexpected')
  assert.ok(Array.isArray(edits),String(edits))
  await assert.rejects(office(...edits),/INVALID/)
  const submitted=current.entries.find(e=>e.id===proof.id)!
  await office(entry({...submitted,fields:{...submitted.fields,status:'approved',reviewerId:manager.actor.id}}))
  await assert.rejects(office(...edits.slice(0,-1)),/INVALID/)
  const last=edits.at(-1)!
  assert.equal(last.collection,'lessons')
  await assert.rejects(office(...edits.slice(0,-1),edit({...last.record,studentIds:['s1','s6']})),/INVALID/)
  await office(...edits)
  const final=(await api.state(parent.token)).data
  assert.equal(final.tickets[0].status,'approved')
  assert.deepEqual(final.lessons.filter(l=>l.duration===45).map(l=>l.id).sort(),['next14','next21','next28'])
  assert.equal(final.lessons.find(l=>l.id===source.id)?.duration,30)
})

test('server clock releases unpaid reservations at the exact deadline without moving a lesson',async t=>{
  t.mock.timers.enable({apis:['Date'],now:at})
  const data=fixture()
  const app=await startSandbox(data)
  t.after(()=>app.close())
  const api=apiFor(app.url)
  const parent=await api.login({...app.credentials.get('p1')!,role:'parent'})
  const submitted=await api.save(parent.token,parent.data.revision,[request(quote(data,'expiry',longer))])
  const end=Date.parse(deadline(submitted.data.tickets[0])!)
  t.mock.timers.setTime(end-1)
  const before=await api.login({...app.credentials.get('p1')!,role:'parent'})
  assert.equal(before.data.tickets[0].status,'pending')
  t.mock.timers.setTime(end)
  const after=await api.state(before.token)
  assert.equal(after.data.tickets[0].status,'cancelled')
  assert.deepEqual(after.data.lessons,before.data.lessons)
  assert.equal((await api.state(before.token)).data.revision,after.data.revision)
})
