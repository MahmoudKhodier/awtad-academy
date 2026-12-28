import assert from 'node:assert/strict'
import test from 'node:test'
import {maintenance, tuitionEntry} from '../src/billing/model.ts'
import {applyBatch} from '../src/core/records.ts'
import {emptyAcademy} from '../src/core/seed.ts'
import type {Actor, Lesson, Student, Subscription} from '../src/core/types.ts'
import {upcoming} from '../src/reminders/model.ts'
import {snapshot} from './policy.ts'
import {eventStamp} from './pushEvents.ts'

const now=new Date('2026-06-27T09:00:00Z')
const parent:Actor={id:'guardian',role:'parent',name:'',studentIds:['one']}
const both={...parent,studentIds:['one','two']}
const teacher:Actor={id:'staff',role:'teacher',name:'',studentIds:['one','two','outside']}
const event={kind:'schedule' as const,id:'group'}

function fixture() {
  const data=emptyAcademy()
  data.students=teacher.studentIds.map((id):Student=>({id,name:id,nameEn:id,branch:'A',code:id,level:'',
    activity:'online',teacherId:teacher.id,email:''}))
  data.subscriptions=data.students.map(({id}):Subscription=>({id:'sub-'+id,studentId:id,activity:'online',
    start:'2026-06-01',end:'2026-06-30',status:'active',sessions:8}))
  data.entries=data.subscriptions.map(term=>tuitionEntry(term,{amount:'15000',currency:'EGP',cadence:'month',
    mode:'current'},'office',now.toISOString()))
  const group:Lesson={id:event.id,teacherId:teacher.id,studentIds:teacher.studentIds,activity:'online',
    date:'2026-07-02',time:'17:00',duration:30,title:'',titleEn:'',status:'scheduled',meetingId:'SECRET',
    meetingUrl:'https://zoom.us/j/SECRET',browserUrl:'https://zoom.us/wc/SECRET'}
  data.lessons=[group]
  return data
}

test('family projection and schedule events use only the eligible seats in the visible group',context=>{
  context.mock.timers.enable({apis:['Date'],now})
  const data=fixture()
  const original=eventStamp(parent,data,event)
  assert.ok(original)
  assert.equal(snapshot(parent,data).lessons[0].meetingId,'SECRET')
  data.entries[0].fields.renew='0'
  const view=snapshot(parent,data)
  assert.deepEqual(view.lessons[0].studentIds,['one'])
  assert.doesNotMatch(JSON.stringify(view),/SECRET|outside|sub-two/)
  assert.equal(eventStamp(parent,data,event),undefined)
  const sibling=snapshot(both,data)
  assert.deepEqual(sibling.lessons[0].studentIds,['one','two'])
  assert.equal(sibling.lessons[0].meetingId,'SECRET')
  assert.ok(eventStamp(both,data,event))
  const session={actor:both,data:sibling,lang:'en' as const,demo:false}
  assert.equal(upcoming(session,'one',+now).length,0)
  assert.equal(upcoming(session,'two',+now).length,1)
  data.tickets.push({id:'excuse',kind:'excuse',studentId:'two',lessonId:event.id,
    status:'approved',message:'PRIVATE',submittedBy:'other-guardian',createdAt:now.toISOString()})
  assert.doesNotMatch(JSON.stringify(snapshot(both,data)),/SECRET|PRIVATE|other-guardian/)
  data.tickets[0].status='cancelled'
  assert.equal(snapshot(both,data).lessons[0].meetingId,'SECRET')
  data.subscriptions[1].status='paused'
  assert.doesNotMatch(JSON.stringify(snapshot(both,data)),/SECRET/)
  assert.equal(eventStamp(both,data,event),undefined)
  assert.equal(snapshot(teacher,data).lessons[0].meetingId,'SECRET')
  assert.ok(eventStamp(teacher,data,event))
  data.entries[0].fields.renew='1'
  assert.equal(eventStamp(parent,data,event),original)
  assert.equal(snapshot(parent,data).lessons[0].meetingId,'SECRET')
})

test('a stopped renewal stays blocked after rollover, a new term restores it, closed rooms remain private',context=>{
  const midnight=new Date('2026-06-30T21:00:00Z')
  context.mock.timers.enable({apis:['Date'],now:midnight})
  const data=fixture()
  data.entries[0].fields.renew='0'
  const rolled=applyBatch(data,maintenance(data,midnight))
  assert.equal(rolled.subscriptions[0].status,'expired')
  assert.doesNotMatch(JSON.stringify(snapshot(parent,rolled)),/SECRET/)
  rolled.subscriptions.push({...data.subscriptions[0],id:'new',start:'2026-07-01',end:'2026-07-31'})
  assert.equal(snapshot(parent,rolled).lessons[0].meetingId,'SECRET')
  for(const status of ['cancelled','complete'] as const) {
    rolled.lessons[0].status=status
    assert.doesNotMatch(JSON.stringify(snapshot(parent,rolled)),/SECRET/)
  }
})

test('a stopped sibling and a second sibling held for fees or absences cannot collectively unlock a room',context=>{
  context.mock.timers.enable({apis:['Date'],now})
  for(const attendance of ['present','absent'] as const) {
    const data=fixture()
    data.entries[0].fields.renew='0'
    for (const date of ['2026-06-20','2026-06-22']) {
      const lesson={...data.lessons[0],id:date,date,studentIds:['two'],status:'complete' as const}
      data.lessons.push(lesson)
      data.evaluations.push({id:'mark-'+date,studentId:'two',lessonId:date,teacherId:teacher.id,
        createdAt:now.toISOString(),published:true,attendance,memorization:0,revision:0,tajweed:0,behavior:0,notes:''})
    }
    const view=snapshot(both,data)
    assert.doesNotMatch(JSON.stringify(view),/SECRET/)
    const session={actor:both,data:view,lang:'en' as const,demo:false}
    assert.deepEqual(upcoming(session,'one',+now),[])
    assert.deepEqual(upcoming(session,'two',+now),[])
    data.evaluations[0].published=false
    assert.equal(snapshot(both,data).lessons[0].meetingId,'SECRET')
  }
})
