import test from 'node:test'
import assert from 'node:assert/strict'
import {createDemo,demoActor} from '../core/seed'
import {lessonClock,lessonStart} from '../core/lessonTime'
import {studentInfo,type FamilyProps} from './model'
import {lessonActions} from './lessonActions'

function fixture(){
  const data=createDemo(new Date('2026-12-10T10:00:00Z'))
  const p:FamilyProps={data,student:data.students[0],actor:demoActor('parent',data),lang:'en',t:(_,b)=>b,
    busy:false,demo:true,route:{name:'lesson'},save:async()=>false,go(){},back(){},toast(){},selectStudent(){}}
  const lesson=data.lessons.find(l=>l.studentIds.includes(p.student.id)&&l.status==='scheduled')!
  const at=(minutes:number)=>{
    const now=lessonClock(new Date(lessonStart(lesson)-minutes*60000))
    return lessonActions(p,studentInfo(p,now),lesson,now)
  }
  return {p,data,lesson,at}
}
test('the selected lesson can be excused up to the start, another lesson never replaces it',()=>{
  const {lesson,at}=fixture()
  assert.equal(at(360).canChange,true)
  assert.equal(at(359).canChange,false)
  assert.equal(at(1).canExcuse,true)
  assert.ok(at(1).alternative && at(1).alternative!.id!==lesson.id)
  assert.equal(at(0).canExcuse,false)
  assert.equal(at(0).alternative,undefined)
})
test('a pending excuse routes to its own status and removes the duplicate action',()=>{
  const {data,p,lesson,at}=fixture()
  data.tickets.push({id:'waiting',kind:'excuse',studentId:p.student.id,lessonId:lesson.id,submittedBy:p.actor.id,
    status:'pending',createdAt:'2026-12-10T10:00:00Z',message:'Unable to attend'})
  assert.equal(at(60).existing?.id,'waiting')
  assert.equal(at(60).canExcuse,false)
  assert.equal(at(480).canChange,false)
  data.tickets.at(-1)!.status='approved'
  assert.equal(at(60).canExcuse,false)
  assert.equal(at(60).alternative,undefined)
})
test('recorded attendance, inactive teachers and unlinked children do not offer an excuse',()=>{
  const {data,p,lesson,at}=fixture()
  const teacher=data.people.find(s=>s.id===lesson.teacherId)!
  teacher.active=false
  assert.equal(at(5).canExcuse,false)
  teacher.active=true
  data.evaluations.push({...data.evaluations[0],lessonId:lesson.id,studentId:p.student.id})
  assert.equal(at(5).canExcuse,false)
  data.evaluations.pop()
  p.actor.studentIds=[]
  assert.equal(at(5).canExcuse,false)
})
