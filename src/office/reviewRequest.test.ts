import assert from 'node:assert/strict'
import test from 'node:test'
import { applyBatch } from '../core/records.ts'
import { createSeed, demoActor } from '../core/seed.ts'
import type { Ticket } from '../core/types'
import { isReschedule, moveAction, reviewTimes } from './reviewRequest.ts'
import { decideTicket, type Context } from './rules.ts'

const before={date:'2026-12-15',time:'18:00',duration:30}
const after={date:'2026-12-16',time:'20:30'}
const archived:Ticket={id:'a',kind:'change',studentId:'p',lessonId:'l',submittedBy:'family',
  message:'Move',createdAt:'2026-12-12T08:00:00Z',status:'approved',changeType:'temporary',
  requestedDate:after.date,requestedTime:after.time}

test('coordinator must reply and sees both times after the demo move replaces the live lesson',()=>{
  const data=createSeed(new Date('2026-12-12T08:00:00Z'))
  const ctx:Context={data,actor:demoActor('coordinator',data),t:(_,en)=>en}
  const ticket=data.tickets.find(r=>r.kind==='change' && r.status==='pending')!
  const lesson=data.lessons.find(l=>l.id===ticket.lessonId)!
  const apply=(response:string)=>decideTicket(ctx,ticket.id,{status:'approved',response,...after},'2026-12-12',()=>'new-demo-lesson')
  assert.equal(apply('  '),'Write a reply to the family.')
  assert.deepEqual(reviewTimes(ticket,lesson).after,after)
  const updates=apply('Confirmed')
  assert.ok(Array.isArray(updates))
  const next=applyBatch(data,updates)
  const approved=next.tickets.find(r=>r.id===ticket.id)!
  const current=next.lessons.find(l=>l.id===lesson.id)!
  assert.equal(approved.status,'approved')
  assert.equal(current.time,after.time)
  assert.equal(lesson.time,before.time)
  const snapshot={id:ticket.id,before:{date:lesson.date,time:lesson.time,duration:lesson.duration},after}
  assert.deepEqual(reviewTimes(approved,current,snapshot),{before,after})
})

test('archive uses booking evidence, never the live lesson or another decision',()=>{
  const live={date:'2026-12-23',time:'19:00',duration:60}
  const unrelated={id:'other',before,after}
  assert.equal(reviewTimes(archived,live,unrelated).before,undefined)
  const booking={kind:'free' as const,teacherId:'t',sourceDate:before.date,sourceTime:before.time,minutes:30}
  assert.deepEqual(reviewTimes({...archived,booking},live),{before,after})
  assert.deepEqual(reviewTimes({...archived,booking},undefined),{before,after})
  assert.equal(reviewTimes({...archived,status:'rejected'},live,{id:archived.id,before,after}).before,undefined)
})

test('approval identifies the selected Cairo slot in both languages and tolerates partial input',()=>{
  assert.equal(moveAction('اعتماد التغيير',after.date,after.time,'ar'),'اعتماد التغيير · الأربعاء، 16 ديسمبر · 8:30 م')
  assert.equal(moveAction('Apply change',after.date,after.time,'en'),'Apply change · Wednesday 16 December · 8:30 PM')
  assert.equal(moveAction('Apply change','2026-02-30',after.time,'en'),'Apply change')
  assert.equal(moveAction('Apply change',after.date,'20:','en'),'Apply change')
  assert.equal(isReschedule(archived),true)
  assert.equal(isReschedule({...archived,changeType:'permanent'}),true)
  assert.equal(isReschedule({...archived,changeType:'duration'}),false)
  assert.equal(isReschedule({...archived,changeType:'extra'}),false)
  assert.equal(isReschedule({...archived,kind:'makeup'}),false)
})
