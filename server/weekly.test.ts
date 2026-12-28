import assert from 'node:assert/strict'
import test from 'node:test'
import { apiFor } from '../src/core/client.ts'
import { createSeed, demoActor } from '../src/core/seed.ts'
import { clockAt } from '../src/core/time.ts'
import type { Academy, Mutation, ScreenProps, Ticket } from '../src/core/types.ts'
import { decideTicket } from '../src/office/rules.ts'
import { appointments, type Appointment } from '../src/requests/calendar.ts'
import { clearRequestDrafts, draftFor, draftKey, remember, send } from '../src/requests/drafts.ts'
import { initialDraft, review, submission, switchMode, type Draft } from '../src/requests/model.ts'
import { cancelTicket, familyScope, type Family } from '../src/requests/scope.ts'
import { receiptFollowUps } from '../src/requests/followUp.ts'
import { companionRequests } from '../src/requests/weekly.ts'
import { startSandbox } from './testing.ts'

const date=new Date('2026-12-10T08:00:00Z')
const now=clockAt(date)
const first='ls-s1-2026-12-10', second='ls-s1-2026-12-13'
const time=(day:string, hour:string, dayOfWeek:number):Appointment=>({slotId:'slot-t1-'+dayOfWeek,date:'2026-12-'+day,time:hour})
function family(data:Academy=createSeed(date)):Family {
  const screen:ScreenProps={ actor:demoActor('parent',data), data, student:data.students[0], lang:'en', demo:true, busy:false,
    route:{name:'change',id:first}, t:(_,en)=>en, save:async()=>true, selectStudent(){}, go(){}, toast(){}, back(){} }
  return {...screen,...familyScope(screen)!}
}
function pair(p:Family):Draft {
  return {...initialDraft(p,'permanent',now), reason:'school', appointment:time('11','14:00',5),
    more:[{lessonId:second,appointment:time('12','20:30',6)}]}
}
function extras(p:Family):Draft {
  const lesson=p.lessons.find(l=>l.id===first)!
  const options=appointments(p,{lesson,move:'extra',duration:45,starts:'2026-12-15'},'2026-12-15',7,now)
  const distinct=options.filter((x,i)=>!options.slice(0,i).some(o=>o.date===x.date))
  assert.ok(distinct.length>=5)
  return {...initialDraft(p,'duration',now),duration:'45',
    more:distinct.slice(0,5).map(appointment=>({lessonId:first,appointment}))}
}
function ready(p:Family,form:Draft) {
  const result=review(p,form,now)
  assert.ok('requests' in result,JSON.stringify(result))
  return result
}

test('two weekly changes have separate targets, preserve their reason and cannot collide or repeat a series',()=>{
  const p=family(), form=pair(p)
  const {requests}=ready(p,form)
  assert.deepEqual(requests.map(r=>[r.lessonId,r.scheduleReason]),[[first,'school'],[second,'school']])
  const back=switchMode(p,switchMode(p,form,'temporary',now),'permanent',now)
  assert.deepEqual(back.more,form.more)
  assert.equal(back.reason,'school')
  assert.deepEqual(ready(p,back).requests,requests)
  for (const more of [
    [{lessonId:second,appointment:form.appointment}],
    [{lessonId:'ls-s1-2026-12-17',appointment:time('19','20:30',6)}],
    [{lessonId:'ls-s2-2026-12-11',appointment:time('12','20:30',6)}],
    [{lessonId:second}],
  ]) assert.ok('issue' in review(p,{...form,more},now))
  const source={...form,action:'excuse' as const,more:undefined,sender:'Guardian',appointment:undefined}
  assert.match(ready(p,source).requests[0].message,/Guardian/)
  assert.ok('issue' in review(p,{...source,sender:'Bad\nName'},now))
})

test('duration plus five extras rechecks all six requests and preserves their identities on retry',async t=>{
  clearRequestDrafts()
  t.after(clearRequestDrafts)
  const p=family(),form=extras(p),preview=ready(p,form)
  assert.equal(preview.requests.length,6)
  assert.ok(preview.requests.slice(1).every(r=>r.changeType==='extra' && r.requestedWeeks!>0))
  assert.ok('issue' in review(p,{...form,more:[...form.more!,form.more![0]]},now))
  assert.ok('issue' in review(p,{...form,more:[form.more![0],form.more![0]]},now))
  remember(p,form)
  const ids=draftFor(draftKey(p))!.ids
  assert.equal(ids.length,6)
  let tries=0
  p.save=async changes=>{
    assert.deepEqual(changes.map(m=>m.record.id),ids)
    assert.ok(changes.every(m=>m.collection==='tickets' && m.record.batchId===ids[0]))
    return ++tries===2
  }
  assert.equal(await send(p,form,preview,date),undefined)
  assert.deepEqual(await send(p,form,preview,date),ids)
  // A delayed input event on the confirmation cannot create a second draft.
  remember(p,form)
  assert.equal(draftFor(draftKey(p)),undefined)
  assert.equal(await send(p,form,preview,date),undefined)
  assert.equal(tries,2)
  // A new visit to the same form must still check every weekly opening.
  p.route={...p.route}
  remember(p,form)
  p.data.entries.find(e=>e.id===form.more![3].appointment!.slotId)!.fields.active='0'
  assert.equal(await send(p,form,preview,date),undefined)
  assert.equal(tries,2)
  assert.equal(draftFor(draftKey(p))?.changed,true)
})

test('a connected office receives a complete group, can approve one weekly move and leave the other cancellable',async t=>{
  t.mock.timers.enable({apis:['Date'],now:date})
  const p=family()
  const app=await startSandbox(p.data)
  t.after(()=>app.close())
  const api=apiFor(app.url)
  const guardian=await api.login({...app.credentials.get('p1')!,role:'parent'})
  const office=await api.login({...app.credentials.get('a1')!,role:'coordinator'})
  const save=(changes:Mutation[])=>api.save(guardian.token,guardian.data.revision,changes)
  const rows=submission(p,ready(p,pair(p)).requests,['batch','related'],date.toISOString())
  await assert.rejects(save(rows.slice(0,1)),/INVALID/)
  await assert.rejects(save(rows.map(m=>({...m,record:{...m.record,receiptRequested:true as const}}))))
  const altered=(fields:Partial<Ticket>)=>[rows[0],{...rows[1],record:{...rows[1].record,...fields}}]
  await assert.rejects(save(altered({requestedTime:'02:15'})),/INVALID/)
  await assert.rejects(save(altered({requestedDate:'2026-12-11',requestedTime:'14:00'})),/INVALID/)
  await assert.rejects(save(altered({scheduleReason:'prayer'})),/INVALID/)
  const posted=await save([...rows].reverse())
  assert.equal(posted.data.tickets.filter(r=>r.batchId==='batch').length,2)
  const state=await api.state(office.token)
  const decision=decideTicket({...state,t:p.t},'batch',{status:'approved',receiptRequested:true,response:'Confirmed.',date:'2026-12-11',time:'14:00',
    occurrenceIds:[first,'ls-s1-2026-12-17','ls-s1-2026-12-24']},now.date,()=> 'unneeded')
  assert.ok(Array.isArray(decision))
  const decisionRow=decision.find(m=>m.collection==='tickets')!
  if (decisionRow.collection==='tickets') {
    decisionRow.record.handledAt='2000-01-01T00:00:00Z'
    await assert.rejects(api.save(office.token,state.data.revision,[{...decisionRow,record:{...decisionRow.record,status:'rejected'}}]))
  }
  await api.save(office.token,state.data.revision,decision)
  const next=await api.state(guardian.token)
  const accepted=next.data.tickets.find(r=>r.id==='batch')!
  assert.equal(accepted.status,'approved')
  assert.equal(accepted.receiptRequested,true)
  assert.equal(accepted.handledAt,date.toISOString())
  assert.deepEqual([...receiptFollowUps(next.data.tickets,next.data.entries)],[
    ['batch',{due:'2026-12-11T08:00:00.000Z',state:'waiting',reminderOnly:true}],
  ])
  assert.equal(companionRequests(accepted,next.data.tickets)[0].status,'pending')
  assert.equal(next.data.lessons.find(l=>l.id===first)?.date,'2026-12-11')
  assert.equal(next.data.lessons.find(l=>l.id===second)?.date,'2026-12-13')
  const cancel=cancelTicket({...p,data:next.data},'related')!
  const cancelled=await api.save(guardian.token,next.data.revision,[cancel])
  assert.equal(companionRequests(accepted,cancelled.data.tickets)[0].status,'cancelled')
})

test('connected extra slots are submitted once and checked against the complete calendar',async t=>{
  t.mock.timers.enable({apis:['Date'],now:date})
  const p=family(), proposals=ready(p,extras(p)).requests
  const rows=submission(p,proposals,['duration','e1','e2','e3','e4','e5'],date.toISOString())
  const app=await startSandbox(p.data)
  t.after(()=>app.close())
  const api=apiFor(app.url)
  const parent=await api.login({...app.credentials.get('p1')!,role:'parent'})
  const save=(changes:Mutation[])=>api.save(parent.token,parent.data.revision,changes)
  await assert.rejects(save([...rows.slice(0,5),{...rows[1],record:{...rows[1].record,id:'e5'}}]),/INVALID/)
  await assert.rejects(save([{...rows[0],record:{...rows[0].record,requestedWeeks:4}},...rows.slice(1)]),/INVALID/)
  const posted=await save(rows)
  assert.equal(posted.data.tickets.filter(r=>r.batchId==='duration').length,6)
  assert.equal(posted.data.lessons.find(l=>l.id===first)?.duration,30)
  await assert.rejects(api.save(parent.token,posted.data.revision,rows.map(m=>({...m,record:{...m.record,id:'again-'+m.record.id}}))),/INVALID/)
})
