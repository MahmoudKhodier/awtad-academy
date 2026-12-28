import assert from 'node:assert/strict'
import { test } from 'node:test'
import { apiFor } from '../core/client'
import { createSeed } from '../core/seed'
import { clockAt, uid } from '../core/time'
import type { Academy, Mutation, Role, Route, ScreenProps, Subscription, Ticket } from '../core/types'
import { decideTicket, seriesChoices, type Decision } from '../office/rules'
import { appointments, firstDay } from './calendar'
import { clearRequestDrafts, remember, send } from './drafts'
import { formAction, initialDraft, planFor, review, type Draft } from './model'
import { cancelTicket, familyScope, type Family } from './scope'

async function sandbox(seed:Academy) {
  // The service has its own tsconfig and Node URL types. Keep those modules out
  // of Expo's compilation by loading the sandbox only in the Node test runtime.
  const modulePath = '../../server/testing.ts'
  const {startSandbox} = await import(modulePath) as {
    startSandbox(seed:Academy):Promise<{
      url:string; credentials:Map<string,{role:Role;code:string;password:string}>; close():Promise<void>
    }>
  }
  return startSandbox(seed)
}

test('loopback sandbox records guardian tickets, applies office decisions and refreshes the family snapshot',async t=>{
  const at = new Date('2026-12-10T08:00:00Z')
  t.mock.timers.enable({apis:['Date'],now:at})
  const data = createSeed(at)
  // A published weekly time may be booked by a student outside the family's
  // snapshot. Only the office can confirm it against the full calendar.
  data.lessons.push({...data.lessons[0],id:'private-booking',studentIds:['s5'],date:'2026-12-14',time:'20:30'})
  const app = await sandbox(data)
  t.after(async()=>{clearRequestDrafts();await app.close()})
  const api = apiFor(app.url)
  async function login(id:string) {
    const fields = app.credentials.get(id)!
    return api.login(fields)
  }
  let parent = await login('p1')
  let staff = await login('a1')
  const english = (_:string,en:string)=>en
  async function ctx(route:Route):Promise<Family> {
    const {actor,data} = await api.state(parent.token)
    const p:ScreenProps = {
      actor,data,route,lang:'en',t:english,busy:false,demo:false,student:data.students.find(s=>s.id==='s1'),
      go(){},back(){},selectStudent(){},toast(){},
      save:async changes=>{
        const result = await api.save(parent.token,data.revision,changes)
        assert.equal(result.data.revision,data.revision+1)
        return true
      },
    }
    const scope = familyScope(p)
    assert.ok(scope)
    return {...p,...scope}
  }
  async function submit(route:Route,patch:Partial<Draft>={},date?:string) {
    const p = await ctx(route)
    const now = clockAt()
    const d = {...initialDraft(p,formAction(route)!,now),...patch}
    const plan = planFor(d,p.lessons.find(l=>l.id===d.lessonId))
    if (plan && plan.move!=='duration') {
      d.appointment=appointments(p,plan,date||firstDay(plan,now),date?1:7,now)[0]
      assert.ok(d.appointment)
    }
    const preview = review(p,d,now)
    assert.ok('requests' in preview,JSON.stringify(preview))
    remember(p,d)
    const ids = await send(p,d,preview)
    assert.ok(ids)
    const fresh = await ctx({name:'request'})
    return ids.map(id=>{
      const ticket = fresh.tickets.find(r=>r.id===id)
      assert.ok(ticket)
      assert.equal(ticket.status,'pending')
      assert.equal(ticket.submittedBy,parent.actor.id)
      assert.equal(ticket.studentId,fresh.child.id)
      return ticket
    })
  }
  async function decide(ticket:Ticket,patch:Partial<Decision>={}) {
    const state = await api.state(staff.token)
    const {data,actor} = state
    const now = clockAt()
    const decision:Decision = {
      status:'approved',response:'Office decision for '+ticket.kind, date:ticket.requestedDate,time:ticket.requestedTime,
      occurrenceIds:seriesChoices(data,ticket,now.date).map(l=>l.id), ...patch,
    }
    const result = decideTicket({actor,data,t:english},ticket.id,decision,now.date,()=>uid('lesson'))
    assert.ok(typeof result!=='string',String(result))
    await api.save(staff.token,data.revision,result)
    const fresh = await ctx({name:'request',id:ticket.id})
    const final = fresh.tickets.find(r=>r.id===ticket.id)
    assert.equal(final?.status,decision.status)
    assert.equal(final.response,decision.response)
    assert.ok(final.handledAt)
    assert.equal(cancelTicket(fresh,ticket.id),undefined)
    return fresh
  }

  const [cancelled] = await submit({name:'request',sub:'support'},{note:'Which day?'})
  const mine = await ctx({name:'request',id:cancelled.id})
  const cancellation = cancelTicket(mine,cancelled.id)
  assert.ok(cancellation)
  await mine.save([cancellation])
  const closed = await ctx(mine.route)
  assert.equal(closed.tickets.find(r=>r.id===cancelled.id)?.status,'cancelled')
  assert.equal(cancelTicket(closed,cancelled.id),undefined)
  const [question] = await submit({name:'request',sub:'support'},{note:'Class materials?'})
  await decide(question)
  const first = 'ls-s1-2026-12-10'
  const [excuse,makeup] = await submit({name:'excuse',id:first},{makeup:true,note:'Family event.'},'2026-12-11')
  assert.equal(excuse.kind,'excuse')
  assert.equal(makeup.kind,'makeup')
  const accepted = await decide(excuse)
  assert.equal(accepted.lessons.find(l=>l.id===first)?.status,'scheduled')
  assert.equal(accepted.data.evaluations.some(e=>e.lessonId===first),false)
  const withMakeup = await decide(makeup)
  assert.equal(withMakeup.lessons.length,accepted.lessons.length+1)
  assert.ok(withMakeup.lessons.some(l=>l.date===makeup.requestedDate && l.time===makeup.requestedTime))
  assert.equal(withMakeup.data.lessons.some(l=>l.id==='private-booking'),false)
  const [conflict] = await submit({name:'change',id:'ls-s1-2026-12-13'},{},'2026-12-14')
  const full = await api.state(staff.token)
  const failed = decideTicket({...full,t:english},conflict.id,{
    status:'approved',response:'Reviewed',date:conflict.requestedDate,time:conflict.requestedTime,
  },clockAt().date,()=>uid('lesson'))
  assert.equal(typeof failed,'string')
  assert.match(String(failed),/already scheduled/)
  const declinedChange = await decide(conflict,{status:'rejected',response:'Please select a different time.'})
  assert.equal(declinedChange.lessons.find(l=>l.id===conflict.lessonId)?.date,'2026-12-13')
  const [one] = await submit({name:'change',id:'ls-s1-2026-12-13',sub:'slot-t1-6'},{},'2026-12-12')
  const moved = await decide(one)
  assert.equal(moved.lessons.find(l=>l.id===one.lessonId)?.date,'2026-12-12')
  const [series] = await submit({name:'change',id:'ls-s1-2026-12-17',sub:'permanent'},{},'2026-12-16')
  const weekly = await decide(series)
  assert.equal(weekly.lessons.find(l=>l.id==='ls-s1-2026-12-24')?.date,'2026-12-23')
  const [length] = await submit({name:'change',id:'ls-s1-2026-12-20',sub:'duration'},{duration:'45'})
  const longer = await decide(length)
  assert.equal(longer.lessons.find(l=>l.id==='ls-s1-2026-12-27')?.duration,45)
  const [extra] = await submit({name:'change',id:'ls-s1-2026-12-20',sub:'extra'},{duration:'30',starts:'2027-01-01'})
  const more = await decide(extra,{extraCount:5})
  assert.equal(more.lessons.length,longer.lessons.length+5)
  assert.equal(more.data.entries.some(e=>e.kind==='receipt'),false)

  const id='sub-s1'
  const [pause] = await submit({name:'request',sub:'pause',id},{starts:'2026-12-15'})
  const beforePause = await ctx({name:'subscriptions'})
  const term = beforePause.terms[0]
  assert.equal(pause.starts,'2026-12-15')
  assert.deepEqual(pause.stopTerm,{id,activity:term.activity,start:term.start,end:term.end})
  assert.ok(pause.message.includes(term.start+' – '+term.end))
  assert.equal(beforePause.terms[0].status,'active')
  // Renew the synthetic sessions after advancing five days. The server owns
  // the decision instant, even if a client sends tomorrow's handledAt.
  t.mock.timers.setTime(Date.parse('2026-12-14T21:59:59Z'))
  parent = await login('p1')
  staff = await login('a1')
  await assert.rejects(api.save(staff.token,staff.data.revision,[
    {collection:'subscriptions',record:{...term,status:'paused'}},
    {collection:'tickets',record:{...pause,status:'approved',handledAt:'2026-12-15T01:00:00Z',response:'Approved'}},
  ]),/INVALID/)
  assert.deepEqual((await api.state(parent.token)).data,beforePause.data)
  t.mock.timers.setTime(Date.parse('2026-12-14T22:00:00Z'))
  assert.deepEqual((await api.state(parent.token)).data,beforePause.data)
  const paused = await decide(pause,{subscription:term,response:'The office confirms 15 December.'})
  assert.deepEqual(paused.terms[0],{...term,status:'paused'})
  assert.equal(paused.tickets.find(r=>r.id===pause.id)?.starts,'2026-12-15')
  assert.equal(paused.tickets.find(r=>r.id===pause.id)?.handledAt,'2026-12-14T22:00:00.000Z')
  const [withdraw] = await submit({name:'request',sub:'withdraw',id},{starts:'2027-01-01'})
  assert.equal(withdraw.starts,'2027-01-01')
  assert.ok(withdraw.message.includes(term.start+' – '+term.end))
  assert.equal((await ctx({name:'subscriptions'})).terms[0].status,'paused')
  const clarified = await decide(withdraw,{status:'rejected',response:'This term ends before January. Please confirm the term.'})
  assert.deepEqual(clarified.terms,paused.terms)
  const [sameDay] = await submit({name:'request',sub:'withdraw',id},{starts:'2026-12-15'})
  const ended = await decide(sameDay,{subscription:paused.terms[0]})
  assert.deepEqual(ended.terms[0],{...term,status:'expired'})
  assert.deepEqual(ended.lessons,beforePause.lessons)
  assert.deepEqual(ended.data.entries,beforePause.data.entries)
  const [renew] = await submit({name:'request',sub:'renew',id})
  assert.equal(renew.starts,undefined)
  const renewed = await decide(renew,{subscription:{...ended.terms[0],id:'sub-new',status:'active',start:'2027-01-01',end:'2027-01-31'}})
  assert.equal(renewed.terms.find(s=>s.id==='sub-new')?.status,'active')

  const [declined] = await submit({name:'link'},{code:'NO-MATCH'})
  const unrevealed = await decide(declined,{status:'rejected',response:'Please check with the office.'})
  assert.deepEqual(unrevealed.actor.studentIds,['s1','s2'])
  const [link] = await submit({name:'link'},{code:'810203'})
  const beforeLink = await ctx({name:'family'})
  assert.equal(beforeLink.data.students.some(s=>s.id==='s3'),false)
  const linked = await decide(link,{verified:true,siblingId:'s3'})
  assert.ok(linked.actor.studentIds.includes('s3'))
  assert.equal(linked.child.id,'s1')
  const [email] = await submit({name:'email'},{email:'new-address@example.test'})
  const beforeEmail = await ctx({name:'email'})
  assert.equal(beforeEmail.child.email,'family@example.invalid')
  const changed = await decide(email,{verified:true})
  assert.equal(changed.child.email,'new-address@example.test')
  assert.equal(changed.data.students.find(s=>s.id==='s2')?.email,'family@example.invalid')
})

test('summer Cairo midnight unlocks only the requested term, without applying a stop to a renewal',async t=>{
  const at = new Date('2027-06-30T20:59:59Z')
  t.mock.timers.enable({apis:['Date'],now:at})
  const seed = createSeed(at)
  const [term,ending] = seed.subscriptions
  ending.end='2027-06-30'
  const renewal:Subscription = {...ending,id:'renewal',start:'2027-07-01',end:'2027-07-31'}
  const other:Subscription = {...term,id:'another-program',activity:'onsite'}
  seed.subscriptions.push(renewal,other)
  const pending = (sub:Subscription,id:string):Ticket => ({
    id,studentId:sub.studentId,kind:'withdraw',message:'Please end this term.',status:'pending',
    starts:'2027-07-01',createdAt:at.toISOString(),submittedBy:'p1',
    stopTerm:{id:sub.id,activity:sub.activity,start:sub.start,end:sub.end},
  })
  const request = pending(term,'stop')
  const outside = pending(ending,'after-end')
  const legacy:Ticket = {...pending(term,'old'),kind:'pause',stopTerm:undefined,starts:undefined}
  seed.tickets.push(legacy)
  const app = await sandbox(seed)
  t.after(()=>app.close())
  const api = apiFor(app.url)
  const parent = await api.login(app.credentials.get('p1')!)
  const office = await api.login(app.credentials.get('m1')!)
  const state = async ()=>(await api.state(parent.token)).data
  const ticket = (record:Ticket):Mutation=>({collection:'tickets',record})
  const approve = (record:Ticket)=>ticket({...record,status:'approved',response:'Confirmed',handledAt:'2027-07-04T00:00:00Z'})
  const end = (record:Subscription):Mutation=>({collection:'subscriptions',record:{...record,status:'expired'}})
  for (const patch of [
    {stopTerm:outside.stopTerm}, {stopTerm:{...request.stopTerm!,end:'2027-07-25'}},
    {starts:undefined}, {starts:'2027-06-15'}, {starts:'2027-07-02'}, {starts:undefined,kind:'renew'},
  ] satisfies Partial<Ticket>[]) {
    await assert.rejects(api.save(parent.token,parent.data.revision,[ticket({...request,...patch})]),/INVALID/)
  }
  const {data:before} = await api.save(parent.token,parent.data.revision,[ticket(request),ticket(outside)])
  const decide = (...changes:Mutation[])=>api.save(office.token,before.revision,changes)
  await assert.rejects(decide(approve(request),end(term)),/INVALID/)
  await assert.rejects(decide(approve({...request,starts:'2027-06-30'}),end(term)),/FORBIDDEN/)
  t.mock.timers.setTime(Date.parse('2027-06-30T21:00:00Z'))
  assert.equal(clockAt().date,'2027-07-01')
  await assert.rejects(decide(approve(outside),end(ending)),/INVALID/)
  await assert.rejects(decide(approve(outside),end(renewal)),/INVALID/)
  await assert.rejects(decide(approve(request),end(other)),/INVALID/)
  await assert.rejects(decide(approve(request),end({...term,sessions:0})),/FORBIDDEN/)
  await assert.rejects(decide(approve({...request,stopTerm:pending(other,'other').stopTerm}),end(other)),/FORBIDDEN/)
  assert.deepEqual(await state(),before)
  await decide(approve(request),end(term))
  const after = await state()
  assert.deepEqual(after.subscriptions,before.subscriptions.map(s=>s.id===term.id ? {...s,status:'expired'} : s))
  assert.equal(after.tickets.find(r=>r.id===request.id)?.handledAt,'2027-06-30T21:00:00.000Z')
  assert.deepEqual(after.lessons,before.lessons)
  assert.deepEqual(after.entries,before.entries)
  await api.save(office.token,after.revision,[
    ticket({...outside,status:'rejected',response:'The original term ended.'}),
    approve(legacy),{collection:'subscriptions',record:{...other,status:'paused'}},
  ])
  const final = await state()
  assert.equal(final.tickets.find(r=>r.id===outside.id)?.status,'rejected')
  assert.equal(final.subscriptions.find(s=>s.id===renewal.id)?.status,'active')
  assert.equal(final.subscriptions.find(s=>s.id===other.id)?.status,'paused')
})
