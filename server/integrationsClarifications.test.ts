import test,{type TestContext} from 'node:test'
import assert from 'node:assert/strict'
import type {Actor,Entry,Mutation} from '../src/core/types.ts'
import {createSeed,demoActor} from '../src/core/seed.ts'
import {askQuestion,closeQuestion,openQuestion,pendingZoomCount,replyToQuestion} from '../src/integrations/clarifications.ts'
import {ApiError} from './errors.ts'
import {save,snapshot} from './policy.ts'
import {Store} from './store.ts'

const entry=(record:Entry):Mutation=>({collection:'entries',record})
function record(changes:Mutation[]) {
  assert.equal(changes.length,1)
  assert.ok(changes[0].collection==='entries')
  return changes[0].record
}
const oldStamp='2000-01-01T12:00:00.000Z'
function fixture(t:TestContext) {
  const store=new Store(':memory:')
  t.after(()=>store.close())
  const seed=createSeed()
  const manager=demoActor('manager',seed),teacher=demoActor('teacher',seed)
  const second:Actor={...manager,id:'m2'}
  const other:Actor={...teacher,id:'t2',studentIds:['s2','s5']}
  const coordinator=demoActor('coordinator',seed),parent=demoActor('parent',seed)
  const lesson={...seed.lessons.find(l=>l.teacherId===teacher.id && l.status==='complete')!,
    studentIds:['s1','s6'],meetingUrl:'https://zoom.us/j/99999999999?pwd=synthetic',meetingId:'99999999999'}
  for (const person of seed.people) store.write({collection:'people',record:person})
  store.write({collection:'people',record:{...seed.people.find(p=>p.role==='manager')!,id:second.id}})
  for (const student of seed.students) store.write({collection:'students',record:student})
  store.write({collection:'lessons',record:lesson})
  store.write({collection:'evaluations',record:seed.evaluations.find(e=>e.lessonId===lesson.id)!})
  const data=()=>store.read()
  const view=(actor:Actor)=>snapshot(actor,data())
  const post=(actor:Actor,changes:Mutation[],revision=data().revision)=>
    store.transaction(()=>save(store,actor,data(),{revision,changes:structuredClone(changes)}))
  const denied=(actor:Actor,...records:Entry[])=>assert.throws(()=>post(actor,records.map(entry)),ApiError)
  const ask=record(askQuestion(data(),manager,lesson.id,'s1','Did the student attend?'))
  const current=()=>openQuestion(data(),lesson.id,'s1')!
  return {store,manager,second,teacher,other,coordinator,parent,lesson,data,view,post,denied,ask,current}
}

test('manager asks, assigned teacher replies once, manager follows up and archives without provider or attendance changes',t=>{
  const {store,manager,second,teacher,other,coordinator,parent,lesson,data,view,post,ask,current}=fixture(t)
  const before=data()
  post(manager,[entry({...ask,createdAt:oldStamp})])
  const pending=current()
  assert.notEqual(pending.createdAt,oldStamp)
  assert.deepEqual(view(teacher).entries,[pending])
  assert.equal(pendingZoomCount(view(teacher),teacher),1)
  assert.doesNotMatch(JSON.stringify(pending),/synthetic|99999999999|@|https:|review|meeting/i)
  for (const actor of [other,coordinator,parent,{...teacher,studentIds:['s1']}]) assert.deepEqual(view(actor).entries,[])
  const reply=record(replyToQuestion(view(teacher),teacher,pending.id,'Joined late.',new Date(oldStamp)))
  post(teacher,[entry(reply)])
  const answered=current()
  assert.equal(answered.fields.reply,'Joined late.')
  assert.notEqual(answered.updatedAt,oldStamp)
  assert.equal(pendingZoomCount(view(manager),manager),1)
  for (const actor of [teacher,other,coordinator,parent]) assert.deepEqual(view(actor).entries,[])
  const again=askQuestion(view(second),second,lesson.id,'s1','How late?',answered)
  assert.equal(again.length,2)
  post(second,again.slice().reverse())
  const followup=current()
  assert.notEqual(followup.id,answered.id)
  assert.equal(followup.authorId,second.id)
  assert.deepEqual(view(teacher).entries,[followup])
  const archived=view(manager).entries.find(e=>e.id===pending.id)!
  assert.deepEqual(archived.fields,{...answered.fields,state:'closed',closedBy:second.id,answeredAt:answered.updatedAt})
  post(teacher,replyToQuestion(view(teacher),teacher,followup.id,'Five minutes.'))
  post(manager,closeQuestion(manager,current()))
  assert.equal(current(),undefined)
  assert.deepEqual(view(manager).entries.map(e=>e.fields.reply).sort(),['Five minutes.','Joined late.'])
  assert.ok(view(second).entries.every(e=>e.fields.state==='closed'))
  for (const actor of [teacher,other,coordinator,parent]) assert.deepEqual(view(actor).entries,[])
  const after=data()
  for (const key of ['students','lessons','evaluations','subscriptions','notices','tickets'] as const)
    assert.deepEqual(after[key],before[key])
  assert.equal(store.db.prepare('SELECT 1 FROM push_jobs').get(),undefined)
  assert.equal(store.db.prepare('SELECT 1 FROM integration_reviews').get(),undefined)
  assert.doesNotMatch(JSON.stringify(store.db.prepare('SELECT * FROM audit').all()),/Five minutes|Joined late|attend\?/)
})

test('questions require a manager, an eligible completed time and exact teacher, learner and lesson scope',t=>{
  const {store,manager,teacher,other,coordinator,parent,lesson,data,post,denied,ask}=fixture(t)
  for (const actor of [teacher,other,coordinator,parent]) denied(actor,{...ask,authorId:actor.id})
  denied(manager,{...ask,staffId:other.id})
  denied(manager,{...ask,staffId:undefined})
  denied(manager,{...ask,studentId:'s3'})
  denied(manager,{...ask,recipientId:'m2'})
  const invalidQuestions:Entry['fields'][]=[{date:'2000-01-01'},{state:'answered'},{reply:'fabricated'},{question:' '},
    {question:'X'.repeat(1001)},{question:'x\u2066'},{participant:'contact@example.invalid'},{lessonId:'different'}]
  for (const fields of invalidQuestions) {
    denied(manager,{...ask,fields:{...ask.fields,...fields}})
  }
  denied(manager,ask,{...ask,id:'another'})
  for (const changed of [{...lesson,status:'cancelled' as const},{...lesson,activity:'onsite' as const},
    {...lesson,date:'2099-01-01',status:'scheduled' as const}]) {
    store.write({collection:'lessons',record:changed})
    denied(manager,{...ask,fields:{...ask.fields,date:changed.date}})
  }
  store.write({collection:'lessons',record:lesson})
  const transfer:Mutation={collection:'students',record:{...data().students.find(s=>s.id==='s6')!,teacherId:other.id}}
  for (const changes of [[entry(ask),transfer],[transfer,entry(ask)]])
    assert.throws(()=>post(manager,changes),ApiError)
  assert.equal(data().revision,0)
  assert.deepEqual(data().entries,[])
  post(manager,[entry(ask)])
  denied(manager,{...ask,id:'duplicate'})
  const sibling=askQuestion(data(),manager,lesson.id,'s6','Also present?')
  post(manager,sibling)
  assert.equal(data().entries.length,2)
})

test('server rejects stale or altered replies and closures, including forged timestamps, routing and history',t=>{
  const {manager,second,teacher,other,coordinator,parent,current,data,view,post,denied,ask}=fixture(t)
  post(manager,[entry(ask)])
  const pending=current()
  const revision=data().revision
  const valid=record(replyToQuestion(view(teacher),teacher,pending.id,'Confirmed'))
  for (const actor of [manager,other,parent,coordinator,{...teacher,studentIds:['s1']}]) denied(actor,valid)
  denied(teacher,{...valid,studentId:'s6'})
  denied(teacher,{...valid,authorId:teacher.id})
  denied(teacher,{...valid,id:'new'})
  denied(teacher,record(closeQuestion(manager,pending)))
  const invalidReplies:Entry['fields'][]=[{question:'different'},{reply:''},{reply:' '},{reply:'x'.repeat(1001)},
    {answeredAt:oldStamp},{studentId:'s2'},{state:'closed'},{lessonId:'different'},{body:'extra'}]
  for (const fields of invalidReplies)
    denied(teacher,{...valid,fields:{...valid.fields,...fields}})
  post(teacher,[entry(valid)])
  assert.throws(()=>post(manager,closeQuestion(manager,pending),revision),{code:'CONFLICT'})
  denied(manager,record(closeQuestion(manager,pending)))
  denied(teacher,valid)
  denied(teacher,{...valid,fields:{...valid.fields,reply:'replace'}})
  const answer=current()
  const close=record(closeQuestion(manager,answer))
  denied(second,close)
  denied(coordinator,close)
  denied(manager,{...close,fields:{...close.fields,reply:'replaced'}})
  denied(manager,{...close,fields:{...close.fields,answeredAt:oldStamp}})
  denied(manager,{...ask,id:'repeat'})
  denied(manager,close,{...ask,id:'repeat',fields:{...ask.fields,question:''}})
  assert.deepEqual(current(),answer)
  post(manager,[entry(close)])
  denied(manager,close)
  denied(manager,pending)
  denied(teacher,valid)
  assert.equal(data().entries[0].fields.reply,'Confirmed')
})

test('a transfer revokes pending questions and drafts even with a stale actor, while the manager can withdraw',t=>{
  const {store,manager,teacher,other,coordinator,current,view,post,denied,ask,data}=fixture(t)
  post(manager,[entry(ask)])
  const pending=current()
  const oldReply=record(replyToQuestion(view(teacher),teacher,pending.id,'draft'))
  const changed={...data().students.find(s=>s.id==='s6')!,teacherId:other.id}
  store.write({collection:'students',record:changed})
  for (const actor of [teacher,{...other,studentIds:['s1','s6']},coordinator]) {
    assert.deepEqual(view(actor).entries,[])
    denied(actor,oldReply)
  }
  post(manager,closeQuestion(manager,pending))
  assert.equal(view(manager).entries[0].fields.state,'closed')
  assert.equal(view(manager).entries[0].fields.reply,undefined)
  denied(teacher,oldReply)
})
