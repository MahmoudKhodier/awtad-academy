import test from 'node:test'
import assert from 'node:assert/strict'
import {applyBatch} from '../core/records'
import {createDemo,demoActor} from '../core/seed'
import type {Actor} from '../core/types'
import {askQuestion,canAsk,canRead,closeQuestion,openQuestion,pendingZoomCount,replyToQuestion,
  validClarification} from './clarifications'

const now=new Date('2026-07-22T10:00:00Z')
const fixture=()=>{
  const data=createDemo(now)
  const manager=demoActor('manager',data),teacher=demoActor('teacher',data)
  const lesson=data.lessons.find(l=>l.status==='complete' && l.teacherId===teacher.id)!
  const student=lesson.studentIds[0]
  const ask=askQuestion(data,manager,lesson.id,student,'  What happened?  ',undefined,now)
  return {data,manager,teacher,lesson,student,ask}
}

test('demo questions survive account changes, follow-ups archive prior replies atomically',()=>{
  const {data,manager,teacher,lesson,student,ask}=fixture()
  assert.equal(ask.length,1)
  const first=applyBatch(data,ask)
  const question=openQuestion(first,lesson.id,student)!
  assert.equal(question.fields.question,'What happened?')
  assert.equal(pendingZoomCount(first,teacher),1)
  assert.equal(pendingZoomCount(first,manager),0)
  const other:Actor={...teacher,id:'t2'}
  for (const who of [other,demoActor('coordinator',first),demoActor('parent',first),demoActor('visitor',first)]) {
    assert.equal(pendingZoomCount(first,who),0)
    assert.equal(canRead(who,question,first),false)
    assert.deepEqual(replyToQuestion(first,who,question.id,'irrelevant'),[])
    assert.deepEqual(closeQuestion(who,question),[])
    assert.deepEqual(askQuestion(data,who,lesson.id,student,'query',undefined,now),[])
  }
  assert.deepEqual(askQuestion(first,manager,lesson.id,student,'duplicate',undefined,now),[])
  assert.deepEqual(replyToQuestion(first,teacher,question.id,' '),[])
  assert.deepEqual(replyToQuestion(first,manager,question.id,'no'),[])
  const replyAt=new Date(now.getTime()+60000)
  const answered=applyBatch(first,replyToQuestion(first,teacher,question.id,' Attended. ',replyAt))
  const response=openQuestion(answered,lesson.id,student)!
  assert.equal(response.fields.reply,'Attended.')
  assert.equal(pendingZoomCount(answered,teacher),0)
  assert.equal(pendingZoomCount(answered,manager),1)
  assert.deepEqual(replyToQuestion(answered,teacher,question.id,'replace'),[])
  const again=askQuestion(answered,manager,lesson.id,student,'When?',response,new Date(now.getTime()+120000))
  assert.equal(again.length,2)
  const next=applyBatch(answered,again)
  const active=openQuestion(next,lesson.id,student)!
  assert.notEqual(active.id,question.id)
  assert.equal(active.fields.question,'When?')
  assert.equal(pendingZoomCount(next,teacher),1)
  const archived=next.entries.find(e=>e.id===question.id)!
  assert.equal(archived.fields.answeredAt,replyAt.toISOString())
  assert.equal(archived.fields.reply,'Attended.')
  assert.equal(canRead(teacher,archived,next),false)
  assert.equal(canRead(manager,archived,next),true)
  assert.deepEqual(closeQuestion(manager,archived),[])
  assert.deepEqual(askQuestion(next,manager,lesson.id,student,'Stale',response,now),[])
  const withdrawn=applyBatch(next,closeQuestion(manager,active))
  assert.equal(openQuestion(withdrawn,lesson.id,student),undefined)
  assert.equal(pendingZoomCount(withdrawn,teacher),0)
  for (const key of ['evaluations','lessons','students','subscriptions','notices'] as const)
    assert.deepEqual(withdrawn[key],data[key])
  assert.deepEqual(withdrawn.entries.filter(e=>e.kind!=='zoomClarification'),data.entries)
})

test('Cairo lesson end, valid plain text and the complete assigned group are required',()=>{
  const {data,lesson,teacher,student,ask}=fixture()
  assert.equal(validClarification('توضيح كافٍ\nسطر آخر'),true)
  for (const text of [' ','\u202ecode','<a>link</a>','a'.repeat(1001),'file:x']) assert.equal(validClarification(text),false)
  assert.equal(validClarification('x'.repeat(1000)),true)
  assert.equal(canAsk(data,{...lesson,date:'2026-07-22',time:'12:31'},student,now.getTime()),false)
  assert.equal(canAsk(data,{...lesson,date:'2026-07-22',time:'12:30'},student,now.getTime()),true)
  assert.equal(canAsk(data,{...lesson,status:'cancelled'},student,now.getTime()),false)
  assert.equal(canAsk(data,{...lesson,activity:'onsite'},student,now.getTime()),false)
  const next=applyBatch(data,ask)
  const id=openQuestion(next,lesson.id,student)!.id
  lesson.studentIds.push('s6')
  assert.equal(pendingZoomCount(next,teacher),1)
  assert.equal(pendingZoomCount(next,{...teacher,studentIds:[student]}),0)
  next.students.find(s=>s.id==='s6')!.teacherId='t2'
  assert.equal(pendingZoomCount(next,teacher),0)
  assert.deepEqual(replyToQuestion(next,teacher,id,'old draft'),[])
})
