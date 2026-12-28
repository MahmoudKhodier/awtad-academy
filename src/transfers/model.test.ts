import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Academy, Entry, Lesson, Mutation } from '../core/types'
import { applyBatch } from '../core/records'
import { createSeed, demoActor } from '../core/seed'
import { clockAt, weekday } from '../core/time'
import { appoint, approve, assignments, cancel, canRead, checkedChanges, maintenance, schedule, splitAmount } from './model'
import { search } from './planner'

const now=new Date('2026-12-10T08:00:00Z')
const due=new Date('2026-12-10T22:01:00Z')
const date=clockAt(due).date
function slot(staffId:string,time:string,duration=120):Entry {
  return {id:'slot-'+staffId,authorId:staffId,staffId,kind:'slot',createdAt:now.toISOString(),
    fields:{time,day:String(weekday(date)),active:'1',duration:String(duration)}}
}
function fixture() {
  const data=createSeed(now)
  const student=data.students[0]
  const lesson:Lesson={...data.lessons[0],id:'move',date,time:'16:17',meetingId:'old',meetingUrl:'https://meet.google.com/old',
    browserUrl:'https://meet.google.com/prior'}
  data.lessons=[lesson,{...lesson,id:'yesterday',date:'2026-12-10'},{...lesson,id:'done',date:'2026-12-09',status:'complete'},
    {...lesson,id:'cancelled',date:'2026-12-14',status:'cancelled'}]
  data.evaluations=[]
  data.people.push({...data.people[1],id:'t3'})
  data.entries=[slot('t2','16:00'),slot('t3','15:00',90)]
  const manager=demoActor('manager',data)
  const coordinator=demoActor('coordinator',data)
  const choice=search(data,student,date,now).choices[0]
  const [plan,split]=schedule(manager,student,date,choice,now,splitAmount('١٢٣٫٤٥','٨٠٫٠٤','USD'))
  return {data,student,lesson,manager,coordinator,choice,plan,split}
}
const entries=(...rows:Entry[]):Mutation[]=>rows.map(record=>({collection:'entries',record}))
const state=(data:Academy,plan:Entry)=>data.entries.find(e=>e.id===plan.id)!.fields.status

test('exact or nearest minute on every date, including clipped windows and overnight collisions',()=>{
  const {data,student,lesson}=fixture()
  const options=()=>search(data,student,date,now).choices.map(c=>[c.id,c.moves[0].time,c.minutes])
  assert.deepEqual(options(),[['t2','16:17',0],['t3','16:00',17]])
  data.lessons.push({...lesson,id:'taken',teacherId:'t2',studentIds:['s2'],time:'16:35',duration:60})
  assert.deepEqual(options(),[['t2','16:05',12],['t3','16:00',17]])
  data.lessons.push({...lesson,id:'uncovered',date:'2026-12-12'})
  assert.deepEqual(options(),[])
  data.lessons.pop()
  data.entries=[slot('t2','00:00',60)]
  data.lessons.push({...lesson,id:'overnight',date:'2026-12-10',time:'23:55',duration:45,teacherId:'t2',studentIds:['s2']})
  assert.deepEqual(options(),[])
})

test('two lessons same day get a joint nearest fit instead of stranding the second',()=>{
  const {data,student,lesson}=fixture()
  data.entries=[slot('t2','16:00',60)]
  data.lessons.push({...lesson,id:'second',time:'17:00'})
  assert.deepEqual(search(data,student,date,now).choices[0].moves.map(m=>m.time),['16:00','16:30'])
})

test('future Cairo date required, refuse groups, assessments and pending holds',()=>{
  const {data,student,lesson}=fixture()
  for (const day of ['','2026-12-10','2026-12-32']) assert.equal(search(data,student,day,now).issue,'future')
  lesson.studentIds.push('s2')
  assert.equal(search(data,student,date,now).issue,'group')
  lesson.studentIds.pop()
  data.evaluations.push({...createSeed(now).evaluations[0],lessonId:lesson.id})
  assert.equal(search(data,student,date,now).issue,'review')
  data.evaluations=[]
  data.tickets.push({id:'hold',studentId:'s2',kind:'change',status:'pending',message:'test',submittedBy:'p1',
    duration:120,createdAt:now.toISOString(),booking:{kind:'hold',teacherId:'t2',minutes:30,sourceDate:date,
      sourceTime:'12:00',occurrences:[{date,time:'16:00'}]}})
  assert.deepEqual(search(data,student,date,now).choices.map(c=>c.id),['t3'])
})

test('exact EGP and USD, bounded positive shares only, manager approval precedes execution',()=>{
  assert.deepEqual(splitAmount('٩٩٩٩٩٩٩٩٩٩٩٩٩٩٩٩٫٩٩','٠٫٠١','EGP'),
    {total:'999999999999999999',previous:'1',next:'999999999999999998',currency:'EGP'})
  for (const amount of ['','0','1.111','-1','1e3','10.00','11']) assert.equal(splitAmount('10',amount,'USD'),undefined)
  const {data,manager,coordinator,plan,split}=fixture()
  assert.equal(split.fields.next,'4341')
  const changes=checkedChanges(manager,data,[plan,split],now)!
  assert.ok(changes)
  const proposed=applyBatch(data,changes)
  assert.equal(checkedChanges(coordinator,proposed,[approve(split,coordinator,now)],now),undefined)
  assert.equal(checkedChanges(manager,proposed,[{...split,fields:{...split.fields,status:'approved'}}],now),undefined)
  assert.equal(checkedChanges(manager,data,[plan,{...split,fields:{...split.fields,total:'12344'}}],now),undefined)
  const blocked=applyBatch(proposed,maintenance(proposed,due))
  assert.equal(state(blocked,plan),'blocked')
  assert.deepEqual(blocked.lessons,data.lessons)
  const confirmed=applyBatch(proposed,checkedChanges(manager,proposed,[approve(split,manager,now)],now)!)
  assert.deepEqual(maintenance(confirmed,new Date('2026-12-10T21:59:59Z')),[])
  const outcome=maintenance(confirmed,due)
  const moved=applyBatch(confirmed,outcome)
  assert.equal(state(moved,plan),'executed')
  assert.equal(moved.students[0].teacherId,'t2')
  assert.equal(moved.lessons[0].teacherId,'t2')
  assert.deepEqual(moved.lessons.slice(1),data.lessons.slice(1))
  assert.deepEqual(moved.entries.filter(e=>e.id!==plan.id),confirmed.entries.filter(e=>e.id!==plan.id))
  for (const field of ['meetingUrl','browserUrl','meetingId']) assert.ok(!(field in moved.lessons[0]))
  assert.deepEqual(maintenance(moved,due),[])
  assert.deepEqual(outcome,maintenance(confirmed,due))
})

test('no client execution, duplicate, forged lesson, extra field, replay or partial cancellation',()=>{
  const {data,manager,plan,split,coordinator}=fixture()
  const patches:Entry['fields'][]=[{status:'executed'},{lessons0:'[]'},{previous:'1000'},{branch:'other'},{effective:'2026-12-10'}]
  for (const patch of patches)
    assert.equal(checkedChanges(manager,data,[{...plan,fields:{...plan.fields,...patch}}],now),undefined)
  assert.equal(checkedChanges(manager,data,[plan,{...plan,id:'copy'}],now),undefined)
  const proposed=applyBatch(data,entries(plan,split))
  assert.equal(checkedChanges(coordinator,proposed,[cancel(plan,coordinator,now)],now),undefined)
  const cancelled=applyBatch(proposed,checkedChanges(manager,proposed,[cancel(plan,manager,now)],now)!)
  assert.deepEqual(maintenance(cancelled,due),[])
  assert.equal(checkedChanges(manager,cancelled,[plan],now),undefined)
  assert.equal(checkedChanges(manager,cancelled,[approve(split,manager,now)],now),undefined)
})

test('a new collision, changed roster, late clock or closed opening blocks the entire transfer',()=>{
  for (const change of ['busy','inactive','late','edited','new','slot','branch','pastTarget']) {
    const {data,manager,plan,lesson}=fixture()
    const scheduled=applyBatch(data,checkedChanges(manager,data,[plan],now)!)
    if (change==='busy') scheduled.lessons.push({...lesson,id:'other',studentIds:['s2'],teacherId:'t2'})
    if (change==='inactive') scheduled.people[1].active=false
    if (change==='edited') scheduled.lessons[0].time='16:18'
    if (change==='new') scheduled.lessons.push({...lesson,id:'new',time:'17:00'})
    if (change==='slot') scheduled.entries[0].fields.active='0'
    if (change==='branch') scheduled.students[0].branch='other'
    if (change==='pastTarget') scheduled.lessons[0].status='complete'
    const mutations=maintenance(scheduled,change==='late'?new Date('2026-12-11T14:17:01Z'):due)
    assert.equal(mutations.length,1,change)
    assert.equal(state(applyBatch(scheduled,mutations),plan),'blocked',change)
  }
})

test('branch-scoped assignments and transfer history never reveal manager-only splits',()=>{
  const {data,manager,coordinator,student,plan,split,choice}=fixture()
  const local={...coordinator,branchScope:student.branch}
  const remote={...local,branchScope:'other'}
  const record=appoint(manager,'t1',coordinator.id,now)
  const assigned=applyBatch(data,checkedChanges(manager,data,[record],now)!)
  assert.equal(checkedChanges(manager,assigned,[appoint(manager,'t1',coordinator.id,now)],now),undefined)
  assert.equal(checkedChanges(coordinator,data,[{...record,authorId:coordinator.id}],now),undefined)
  assert.equal(checkedChanges(manager,data,[appoint(manager,'t1','t2',now)],now),undefined)
  assert.deepEqual(assignments(assigned,local,local.id)[0].students.map(s=>s.id),['s1','s6'])
  const cleared=applyBatch(assigned,checkedChanges(manager,assigned,[appoint(manager,'t1','',now,record)],now)!)
  assert.deepEqual(assignments(cleared,local,local.id),[])
  assert.equal(canRead(local,plan,data),true)
  assert.equal(canRead(remote,plan,data),false)
  for (const actor of [local,remote,coordinator,demoActor('teacher',data),demoActor('parent',data)])
    assert.equal(canRead(actor,split,data),false)
  const move=schedule(local,student,date,choice,now)
  assert.ok(checkedChanges(local,data,move,now))
  assert.equal(checkedChanges(remote,data,move,now),undefined)
  assert.equal(checkedChanges(local,data,[...move,{...split,authorId:local.id,fields:{...split.fields,transferId:move[0].id}}],now),undefined)
})

test('two plans cannot claim one opening, and simultaneous imported plans serialize without double-booking',()=>{
  const {data,student,lesson,manager}=fixture()
  const other=data.students.find(s=>s.id==='s6')!
  data.lessons.push({...lesson,id:'other',studentIds:[other.id],time:'17:30'})
  data.entries=[slot('t2','16:00',30)]
  const [first,second]=[student,other].map(s=>schedule(manager,s,date,search(data,s,date,now).choices[0],now)[0])
  assert.equal(checkedChanges(manager,data,[first,second],now),undefined)
  assert.equal(search(applyBatch(data,entries(first)),other,date,now).choices.length,0)
  const pending=applyBatch(data,entries(first,second))
  const moved=applyBatch(pending,maintenance(pending,due))
  assert.deepEqual([state(moved,first),state(moved,second)].sort(),['blocked','executed'])
  assert.equal(moved.lessons.filter(l=>l.teacherId==='t2' && l.date===date).length,1)
})

test('a newly freed closer opening never changes the confirmed preview',()=>{
  const {data,student,lesson,manager}=fixture()
  data.lessons.push({...lesson,id:'busy',teacherId:'t2',studentIds:['s2'],time:'16:35'})
  const choice=search(data,student,date,now).choices[0]
  const [plan]=schedule(manager,student,date,choice,now)
  const queued=applyBatch(data,checkedChanges(manager,data,[plan],now)!)
  queued.lessons.find(l=>l.id==='busy')!.status='cancelled'
  const outcome=applyBatch(queued,maintenance(queued,due))
  assert.equal(state(outcome,plan),'executed')
  assert.equal(outcome.lessons[0].time,'16:05')
})
