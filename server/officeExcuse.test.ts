import assert from 'node:assert/strict'
import test from 'node:test'
import { apiFor } from '../src/core/client.ts'
import { createSeed, demoActor } from '../src/core/seed.ts'
import { applyBatch } from '../src/core/records.ts'
import { noticeTarget } from '../src/family/profile.ts'
import { cancelTicket, familyScope } from '../src/requests/scope.ts'
import { officeExcuse, type ExcuseAction, type OfficeRecord } from '../src/office/officeExcuse.ts'
import { snapshot } from './policy.ts'
import { startSandbox } from './testing.ts'

const now=new Date('2026-12-12T07:00:00Z')
const en=(_ar:string,en:string)=>en
const action:ExcuseAction={id:'excuse-office',noticeId:'family-update',studentId:'s1',lessonId:'ls-s1-2026-12-12',contact:'phone',undo:false}
const undo={...action,noticeId:'correction',undo:true}
const prepared=(x:OfficeRecord|string)=>{assert.ok(typeof x!=='string',String(x));return x}

test('office records a guardian contact for one participant without changing attendance or the lesson',()=>{
  const data=createSeed(now)
  const office=demoActor('coordinator',data)
  const group={...action,lessonId:'onsite-0',studentId:'s3',contact:'inPerson' as const}
  const pair=prepared(officeExcuse(data,office,group,en,now))
  const saved=applyBatch(data,pair)
  assert.equal(saved.lessons,data.lessons)
  assert.equal(saved.evaluations,data.evaluations)
  assert.equal(pair[0].record.submittedBy,office.id)
  assert.equal(pair[1].record.studentId,'s3')
  assert.equal(pair[1].record.route?.id,action.id)
  const parent={...demoActor('parent',saved),studentIds:['s3'],id:'guardian-3'}
  const sibling={...parent,id:'guardian-4',studentIds:['s4']}
  assert.equal(snapshot(parent,saved).tickets.some(t=>t.id===action.id),true)
  assert.equal(snapshot(sibling,saved).tickets.some(t=>t.id===action.id),false)
  assert.equal(snapshot(sibling,saved).notices.some(n=>n.id===action.noticeId),false)
  assert.equal(typeof officeExcuse(data,office,{...group,studentId:'s1'},en,now),'string')
  assert.equal(typeof officeExcuse(data,office,group,en,new Date('2026-12-12T13:00:00Z')),'string')
  assert.equal(typeof officeExcuse(saved,office,{...group,id:'other',noticeId:'second'},en,now),'string')
  assert.equal(typeof officeExcuse(data,demoActor('teacher',data),group,en,now),'string')
  assert.equal(typeof officeExcuse(data,parent,group,en,now),'string')
  assert.equal(typeof officeExcuse(data,office,{...group,undo:true},en,now),'string')
})

test('use the existing excuse, protect attendance and review related bookings before undo',()=>{
  const data=createSeed(now),office=demoActor('manager',data)
  const pair=prepared(officeExcuse(data,office,action,en,now))
  const saved=applyBatch(data,pair)
  const pending={id:'parent-excuse',kind:'excuse' as const,lessonId:action.lessonId,studentId:'s1',
    submittedBy:'p1',message:'Please excuse',status:'pending' as const,createdAt:now.toISOString()}
  assert.equal(typeof officeExcuse({...data,tickets:[pending]},office,action,en,now),'string')
  assert.equal(typeof officeExcuse({...saved,tickets:[...saved.tickets,{...pending,kind:'makeup'}]},office,undo,en,now),'string')
  const evaluation={...data.evaluations[0],lessonId:action.lessonId,studentId:'s1'}
  assert.equal(typeof officeExcuse({...data,evaluations:[evaluation]},office,action,en,now),'string')
  assert.equal(typeof officeExcuse({...saved,evaluations:[evaluation]},office,undo,en,now),'string')
  const correction=prepared(officeExcuse(saved,office,undo,en,now))
  assert.equal(correction[0].record.status,'cancelled')
  assert.equal(correction[1].record.route?.id,action.id)
  assert.equal(correction[1].record.id,'correction')
})

test('server commits only the matched decision and notice and supports family and teacher review',async t=>{
  t.mock.timers.enable({apis:['Date'],now})
  const data=createSeed(now),app=await startSandbox(data)
  t.after(()=>app.close())
  const api=apiFor(app.url)
  const office=await api.login({...app.credentials.get('a1')!,role:'coordinator'})
  const parent=await api.login({...app.credentials.get('p1')!,role:'parent'})
  const teacher=await api.login({...app.credentials.get('t1')!,role:'teacher'})
  const changes=prepared(officeExcuse(data,office.actor,action,en,new Date('2026-12-11T00:00:00Z')))
  const rev=office.data.revision
  await assert.rejects(api.save(parent.token,rev,changes))
  await assert.rejects(api.save(teacher.token,rev,changes))
  await assert.rejects(api.save(office.token,rev,[changes[0]]))
  await assert.rejects(api.save(office.token,rev,[changes[0],{collection:'notices',record:{...changes[1].record,studentId:'s2'}}]))
  const updated=await api.save(office.token,rev,changes)
  const family=await api.state(parent.token),staff=await api.state(teacher.token)
  const ctx={...family,t:en,lang:'en' as const,student:family.data.students.find(s=>s.id==='s1')}
  const record=familyScope(ctx)!.tickets.find(r=>r.id===action.id)!
  assert.equal(record.createdAt,now.toISOString())
  assert.equal(record.handledBy,office.actor.id)
  assert.equal(cancelTicket(ctx,record.id),undefined)
  assert.equal(familyScope({...ctx,student:family.data.students.find(s=>s.id==='s2')})!.tickets.some(r=>r.id===action.id),false)
  assert.deepEqual(noticeTarget(ctx,family.data.notices.find(n=>n.id===action.noticeId)!),{name:'request',id:record.id})
  assert.equal(staff.data.tickets.some(r=>r.id===action.id),true)
  const duplicate={kind:'excuse' as const,status:'pending' as const,id:'again',studentId:'s1',submittedBy:'p1',
    lessonId:action.lessonId,message:'Repeat',createdAt:now.toISOString()}
  await assert.rejects(api.save(parent.token,updated.data.revision,[{collection:'tickets',record:duplicate}]))
  const correction=prepared(officeExcuse(updated.data,office.actor,undo,en,now))
  const fixed=await api.save(office.token,updated.data.revision,correction)
  assert.equal(fixed.data.tickets.find(r=>r.id===action.id)?.status,'cancelled')
  assert.equal((await api.state(teacher.token)).data.tickets.some(r=>r.id===action.id),false)
  assert.equal((await api.state(parent.token)).data.notices.some(n=>n.id===undo.noticeId),true)
})
