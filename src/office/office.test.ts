import test from 'node:test'
import assert from 'node:assert/strict'
import type { Academy, Actor, Evaluation, Lesson, Mutation, Person, Registration, Student, Subscription, Ticket, WorkEntry } from '../core/types'
import { plusDays } from '../core/time'
import { applyBatch } from '../core/records'
import { createSeed, demoActor } from '../core/seed'
import { openings } from './availability'
import { pendingJobs, pendingReceipts, requestOrder } from './queue'
import { dailyStats, dayReport, focusTask, lateReport, reportHours, staffStats, taskFor, workFor } from './reports'
import { contactMatches, guardianNames, possibleDuplicates, studentLookup, studentMatches } from './lookup'
import { decideTicket, digits, overlap, processIntake, savePerson, saveStudent, saveSubscription, saveWork, scheduleChanges,
  seriesChoices, siblingMatch, validDay, validMeeting, validTime, weeklyLessons, type Context, type Decision, type Result } from './rules'

const day = '2027-01-02'
const now = day+'T12:00:00.000Z'
const actor:Actor = {id:'office',role:'coordinator',name:'Coordinator',studentIds:[]}
const manager:Actor = {...actor,id:'mgr',role:'manager'}
const person:Person = {id:'teacher',role:'teacher',name:'Teacher',nameEn:'Teacher',active:true}
const pupil:Student = {id:'s1',name:'A',nameEn:'A',code:'STA',email:'a@example.invalid',teacherId:'teacher',branch:'',level:'',activity:'online'}
const lesson:Lesson = {id:'l1',date:day,time:'10:00',title:'Reading',titleEn:'Reading',activity:'online',duration:30,teacherId:'teacher',studentIds:['s1'],status:'scheduled'}
const request:Ticket = {id:'ticket',studentId:'s1',kind:'change',lessonId:'l1',message:'Move',status:'pending',submittedBy:'parent',createdAt:now}
const approve:Decision = {status:'approved',response:'Reviewed',date:day,time:'11:00'}
const term:Subscription = {id:'sub',studentId:'s1',activity:'online',start:day,end:'2027-01-31',status:'active',sessions:8}
const task:WorkEntry = {id:'task',date:day,staffId:'office',title:'Review',body:'',completed:false,createdAt:now}
const evaluation:Evaluation = {id:'eval',lessonId:'l1',studentId:'s1',teacherId:'teacher',attendance:'present',published:false,
  notes:'',createdAt:now,memorization:0,revision:0,tajweed:0,behavior:0}
const registration:Registration = {id:'intake',activity:'online',name:'B',age:9,guardian:'G',phone:'0000000000',email:'',
  branch:'',level:'',notes:'',preferredDays:[],preferredTime:'',createdAt:now,status:'pending'}

function ctx(patch:Partial<Academy>={},as=actor):Context {
  const data:Academy = {revision:0,people:[person,{...person,id:'other'},{...person,id:'office',role:'coordinator'},{...person,id:'mgr',role:'manager'}],
    students:[pupil,{...pupil,id:'s2',code:'STB',name:'B'}],lessons:[lesson],evaluations:[],work:[],tickets:[request],subscriptions:[],
    plan:[],registrations:[],entries:[],progress:[],notices:[],...patch}
  return {actor:as,data,t:(_,en) => en}
}
function ok(result:Result):Mutation[] {
  assert.ok(Array.isArray(result),String(result))
  return result
}
function fail(result:Result) {
  assert.equal(typeof result,'string')
}
function decision(c:Context,action:Decision=approve) {
  let i = 0
  return decideTicket(c,'ticket',action,day,() => 'new-'+(++i))
}
function lessons(result:Result) {
  return ok(result).flatMap(x => x.collection === 'lessons' ? [x.record] : [])
}
function ticketOf(result:Result) {
  const item = ok(result).find(x => x.collection === 'tickets')
  assert.ok(item)
  return item.record
}

test('calendar, 24-hour times and both Arabic numeral sets',() => {
  assert.equal(digits('٢٠٢٨-۰۲-۲۹'),'2028-02-29')
  assert.ok(validDay('2028-02-29'))
  assert.ok(!validDay('2027-02-29') && !validDay('2027-1-02'))
  assert.ok(validTime('23:59') && !validTime('24:00') && !validTime('9:00'))
})

test('office lookup respects code spelling, shared contact details and ambiguous older codes',() => {
  const child = {...pupil,code:'B-007',name:'آيَة عَلي',phone:'+20 (10) 234-56789'}
  const sister = {...child,id:'second',name:'أمل',code:'B007',nameEn:'B-007'}
  assert.ok(studentMatches(child,'ايه على'))
  assert.ok(studentMatches(child,'٢٠١٠٢٣٤٥٦۷۸۹'))
  assert.ok(contactMatches('+20 10 (234) 56789','201023456789'))
  assert.equal(contactMatches('+20 11 (234) 56789','201023456789'),false)
  const results = [sister,child]
  const found = studentLookup(results,'b-٠٠۷')
  assert.deepEqual(found.items,[child,sister])
  assert.equal(found.target,child)
  assert.equal(studentLookup(results,'B007').target,sister)
  assert.equal(studentLookup(results,'201023456789').target,undefined)
  assert.equal(studentLookup([...results,{...child,id:'legacy',code:'Ｂ-٠٠٧'}],'b-007').target,undefined)
  assert.deepEqual(results,[sister,child])
  assert.deepEqual(possibleDuplicates(results,{...registration,name:'ايه علي',phone:'٢٠١٠٢٣٤٥٦٧٨٩'}),[child])
  assert.deepEqual(possibleDuplicates(results,{...registration,name:'آية على',email:child.email.toUpperCase()}),[child])
  assert.deepEqual(possibleDuplicates(results,{...registration,name:'آية على'}),[])
})

test('guardian search follows only a visible, matched acceptance, independent of phone or surname',()=>{
  const approved:Registration = {...registration,status:'accepted',acceptedStudentId:pupil.id}
  const office = {...actor,studentIds:[pupil.id]}
  const search = (patch:Partial<Registration>={},who:Actor=office) =>
    guardianNames(ctx({registrations:[{...approved,...patch}]},who)).get(pupil.id)
  assert.equal(search(),registration.guardian)
  for (const patch of [{branch:'elsewhere'},{activity:'camp' as const},{status:'pending' as const},{acceptedStudentId:undefined}])
    assert.equal(search(patch),undefined)
  for (const who of [actor,{...office,branchScope:'elsewhere'},{...office,role:'parent' as const}])
    assert.equal(search({},who),undefined)
})

test('the chosen task leads its own day, past the initial page, until done',()=>{
  const tasks = Array.from({length:18},(_,i)=>({...task,id:'work-'+i}))
  const report = {...task,id:'daily-test'}
  const {data} = ctx({work:[...tasks,report]})
  const chosen = tasks[16]
  assert.equal(taskFor(data,actor.id,chosen.id),chosen)
  assert.equal(taskFor(data,manager.id,chosen.id),undefined)
  assert.equal(taskFor(data,actor.id,report.id),undefined)
  const ordered = focusTask(tasks,chosen.id)
  assert.equal(ordered[0],chosen)
  assert.deepEqual(ordered.slice(1),tasks.filter(item=>item!==chosen))
  assert.equal(tasks[16],chosen)
  chosen.completed=true
  assert.equal(focusTask(tasks,chosen.id)[0],tasks[0])
})

test('request list, next request and home give the same precedence to a lesson due today',()=>{
  const earlier:Ticket = {...request,id:'earlier',kind:'support',createdAt:'2027-01-01T01:00:00Z'}
  const future:Ticket = {...request,id:'future',kind:'withdraw',starts:'2027-01-09'}
  const {data} = ctx({tickets:[earlier,future,request]})
  const ids = [...data.tickets].sort(requestOrder(data,day).compare).map(t=>t.id)
  assert.deepEqual(ids,[request.id,earlier.id,future.id])
  assert.deepEqual(pendingJobs(data,actor,day).map(j=>j.id),ids.map(id=>'t-'+id))
  // After the lesson date passes the stop due today takes precedence.
  assert.equal([...data.tickets].sort(requestOrder(data,future.starts!).compare)[0],future)
  assert.equal(pendingJobs(data,actor,future.starts!)[0].id,'t-'+future.id)
})

test('meeting links must use a recognized HTTPS authority',() => {
  for (const value of ['','https://us01.zoom.us/j/000','https://meet.google.com/abc','https://teams.live.com/meet','https://teams.microsoft.com/']) assert.ok(validMeeting(value))
  for (const value of ['http://zoom.us','https://zoom.us.invalid','https://zoom.us@other.invalid','https://zoom.us:1234','https://evil.invalid@zoom.us','https://zoom.us\\@evil.invalid','mailto:invalid']) assert.ok(!validMeeting(value))
})

test('boundary-touching intervals are allowed, overnight overlaps count and cancellation frees time',() => {
  const late = {...lesson,time:'23:40'}
  const next = {...lesson,id:'two',date:plusDays(day,1),time:'00:05',studentIds:['s2']}
  assert.ok(overlap(late,next))
  assert.ok(!overlap(late,{...next,time:'00:10'}))
  assert.ok(!overlap(late,{...next,status:'cancelled'}))
  assert.ok(!overlap(late,{...next,teacherId:'other'}))
  assert.ok(overlap(late,{...next,teacherId:'other',studentIds:['s1']}))
})

test('weekly group scheduling is atomic, including conflicts in later weeks',() => {
  let serial = 0
  const id = () => 'week-'+(++serial)
  const group = {...lesson,studentIds:['s1','s2']}
  const input = ctx({lessons:[]})
  const rows = lessons(weeklyLessons(input,group,3,id))
  assert.deepEqual(rows.map(l => l.date),[day,'2027-01-09','2027-01-16'])
  assert.equal(new Set(rows.map(l => l.id)).size,3)
  assert.notEqual(rows[0].studentIds,rows[1].studentIds)
  fail(weeklyLessons(ctx({lessons:[rows[2]]}),group,3,id))
  fail(weeklyLessons(input,group,0,id))
  fail(weeklyLessons(input,group,53,id))
  fail(weeklyLessons(input,group,2,() => 'same'))
  assert.equal(input.data.lessons.length,0)
})

test('lesson edits honor rosters, teacher assignments, history, existing requests and cancellation reasons',() => {
  fail(scheduleChanges(ctx(),[{...lesson,teacherId:'other'}]))
  fail(scheduleChanges(ctx(),[{...lesson,studentIds:['s1','s1']}]))
  fail(scheduleChanges(ctx(),[{...lesson,studentIds:['s2']}]))
  fail(scheduleChanges(ctx(),[{...lesson,status:'cancelled'}]))
  ok(scheduleChanges(ctx(),[{...lesson,status:'cancelled',note:'Closed'}]))
  fail(scheduleChanges(ctx({evaluations:[evaluation]}),[{...lesson,time:'09:30'}]))
  fail(scheduleChanges(ctx({lessons:[{...lesson,status:'complete'}]}),[lesson]))
  fail(scheduleChanges(ctx(),[{...lesson,id:'second'}]))
  ok(scheduleChanges(ctx(),[{...lesson,time:'10:15'}]))
})

test('free-time search subtracts scheduled intervals, clips to requested window and filters inactive slots',() => {
  const slot = {id:'slot',kind:'slot' as const,staffId:'teacher',authorId:'teacher',createdAt:now,fields:{day:'6',time:'09:00',duration:'180',active:'1'}}
  const {data} = ctx({entries:[slot,{...slot,id:'copy'},{...slot,id:'off',staffId:'other',fields:{...slot.fields,active:'0'}}]})
  assert.deepEqual(openings(data,day,30,undefined,'09:30','11:10').map(s => s.time),['09:30','10:30'])
  assert.deepEqual(openings(data,day,60).map(s => s.time),['09:00','10:30'])
  assert.deepEqual(openings(data,plusDays(day,1),30),[])
  assert.deepEqual(openings(data,day,0),[])
  assert.deepEqual(openings(data,day,30,'teacher','10:00','10:30','l1').map(s => s.time),['10:00'])
})

test('only authorized staff may approve a pending request and a reply is mandatory',() => {
  for (const role of ['visitor','teacher','parent'] as const) fail(decision(ctx({},{...actor,role})))
  for (const status of ['cancelled','approved','rejected'] as const) fail(decision(ctx({tickets:[{...request,status}]})))
  fail(decision(ctx(),{...approve,response:'  '}))
  const result = decision(ctx({tickets:[{...request,kind:'support'}]}))
  assert.equal(ok(result).length,1)
  assert.equal(ticketOf(result).handledBy,'office')
  assert.equal(ticketOf(result).response,'Reviewed')
})

test('sibling access requires manual verification, a unique code and matching selected student',() => {
  const ticket:Ticket = {...request,kind:'link',siblingCode:'ｓｔｂ'}
  const c = ctx({tickets:[ticket]})
  assert.equal(siblingMatch(c.data,ticket)?.id,'s2')
  fail(decision(c,{...approve,siblingId:'s2'}))
  fail(decision(c,{...approve,verified:true,siblingId:'s1'}))
  const result = decision(c,{...approve,verified:true,siblingId:'s2'})
  assert.equal(ticketOf(result).linkedStudentId,'s2')
  assert.equal(ok(result).length,1)
  assert.equal(siblingMatch(c.data,{...ticket,siblingCode:'STA'}),undefined)
  c.data.students.push({...pupil,id:'s3',code:'stB'})
  fail(decision(c,{...approve,verified:true,siblingId:'s2'}))
  const rejection = decision(c,{...approve,status:'rejected'})
  assert.equal(ticketOf(rejection).linkedStudentId,undefined)
})

test('verified email approvals atomically include the exact email, leaving the input immutable',() => {
  const email = 'new@example.invalid'
  const c = ctx({tickets:[{...request,kind:'email',requestedEmail:email}]})
  fail(decision(c))
  fail(saveStudent(c,{...pupil,email}))
  const result = ok(decision(c,{...approve,verified:true}))
  assert.deepEqual(result[1],{collection:'students',record:{...pupil,email}})
  assert.equal(c.data.students[0].email,'a@example.invalid')
  assert.equal(ok(decision(c,{...approve,status:'rejected'})).length,1)
  fail(decision(ctx({tickets:[{...request,kind:'email',requestedEmail:'bad'}]}),{...approve,verified:true}))
})

test('a temporary group change moves only the requester, preserves other weeks and keeps request associations',() => {
  const first = {...lesson,studentIds:['s1','s2']}
  const next = {...first,id:'next',date:plusDays(day,7)}
  const c = ctx({lessons:[first,next]})
  const before = structuredClone(c.data)
  const changed = lessons(decision(c))
  assert.deepEqual(changed.find(l => l.id === 'l1'),{...lesson,time:'11:00'})
  assert.deepEqual(changed.find(l => l.id !== 'l1'),{...lesson,id:'new-1',studentIds:['s2']})
  assert.deepEqual(c.data,before)
  c.data.tickets.push({...request,id:'other',studentId:'s2'})
  fail(decision(c))
})

test('requested date and time are binding, make-up lessons never move the original class',() => {
  const ticket = {...request,requestedDate:day,requestedTime:'11:30'}
  fail(decision(ctx({tickets:[ticket]})))
  fail(decision(ctx({tickets:[ticket]}),{...approve,date:plusDays(day,1),time:'11:30'}))
  const c = ctx({tickets:[{...ticket,kind:'makeup'}],lessons:[{...lesson,status:'complete',studentIds:['s1','s2']}]})
  const result = lessons(decision(c,{...approve,time:'11:30'}))
  assert.equal(result.length,1)
  assert.notEqual(result[0].id,'l1')
  assert.deepEqual(result[0].studentIds,['s1'])
  assert.equal(result[0].status,'scheduled')
  assert.equal(result[0].time,'11:30')
})

test('recurring changes require explicit selections and keep intervals across skipped weeks',() => {
  const series = [0,7,14,21].map((n,i) => ({...lesson,id:'l'+(i+1),date:plusDays(day,n)}))
  const ticket:Ticket = {...request,changeType:'permanent',starts:series[1].date}
  const c = ctx({tickets:[ticket],lessons:[...series,{...series[2],id:'different',time:'16:00'}]})
  assert.deepEqual(seriesChoices(c.data,ticket,day).map(l => l.id),['l2','l3','l4'])
  fail(decision(c,{...approve,date:series[1].date}))
  fail(decision(c,{...approve,date:series[1].date,occurrenceIds:['l1','l2']}))
  const moved = lessons(decision(c,{...approve,date:'2027-01-10',occurrenceIds:['l2','l4']}))
  assert.deepEqual(moved.map(l => [l.id,l.date,l.time]),[['l2','2027-01-10','11:00'],['l4','2027-01-24','11:00']])
})

test('duration-only edits preserve time, extra lessons get new IDs and group duration is protected',() => {
  const ticket:Ticket = {...request,changeType:'duration',duration:45}
  const input = {...approve,occurrenceIds:['l1']}
  assert.deepEqual(lessons(decision(ctx({tickets:[ticket]}),input)),[{...lesson,duration:45}])
  fail(decision(ctx({tickets:[ticket],lessons:[{...lesson,studentIds:['s1','s2']}]}),input))
  const extra = lessons(decision(ctx({tickets:[{...ticket,changeType:'extra'}]}),{...approve,extraCount:3}))
  assert.equal(extra.length,3)
  assert.ok(extra.every(l => l.id !== 'l1' && l.duration === 45))
})

test('excuses do not fabricate attendance and cannot overwrite an existing presence',() => {
  const ticket:Ticket = {...request,kind:'excuse'}
  assert.equal(ok(decision(ctx({tickets:[ticket]}))).length,1)
  fail(decision(ctx({tickets:[ticket],evaluations:[evaluation]})))
  fail(decision(ctx({tickets:[ticket],lessons:[{...lesson,status:'cancelled'}]})))
})

test('renew, pause and withdrawal require a matching student and term',() => {
  const change = (kind:Ticket['kind']) => ctx({subscriptions:[term],tickets:[{...request,kind}]})
  const pause = ok(decision(change('pause'),{...approve,subscription:term}))
  assert.deepEqual(pause[1],{collection:'subscriptions',record:{...term,status:'paused'}})
  const withdraw = ok(decision(change('withdraw'),{...approve,subscription:term}))
  assert.deepEqual(withdraw[1],{collection:'subscriptions',record:{...term,status:'expired'}})
  fail(decision(change('pause'),{...approve,subscription:{...term,studentId:'s2'}}))
  fail(decision(change('renew'),{...approve,subscription:term}))
  const renewal = {...term,id:'future',start:'2027-02-01',end:'2027-02-28'}
  ok(decision(change('renew'),{...approve,subscription:renewal}))
  fail(saveSubscription(change('renew'),{...renewal,start:term.end}))
  fail(saveSubscription(change('renew'),{...renewal,sessions:NaN}))
  fail(saveSubscription(change('renew'),{...renewal,start:'2027-03-01'}))
})

test('dated stops wait for the Cairo day and affect only the original term while it is still eligible',() => {
  const starts = '2027-01-15'
  const stopTerm = {id:term.id,activity:term.activity,start:term.start,end:term.end}
  const other:Subscription = {...term,id:'other',activity:'onsite'}
  for (const kind of ['pause','withdraw'] as const) {
    const ticket:Ticket = {...request,kind,starts,stopTerm}
    const office = ctx({tickets:[ticket],subscriptions:[term,other]})
    const apply = (date:string,subscription=term) => decideTicket(office,ticket.id,{...approve,subscription},date,()=>assert.fail())
    assert.match(String(apply('2027-01-14')),/Approval is available from 2027-01-15/)
    assert.deepEqual(ok(decision(office,{status:'rejected',response:'Please contact us.'})).map(m=>m.collection),['tickets'])
    fail(apply(starts,other))
    for (const date of [starts,'2027-01-16',term.end]) {
      const result = ok(apply(date))
      assert.deepEqual(result.map(m=>m.collection),['tickets','subscriptions'])
      assert.deepEqual(result[1].record,{...term,status:kind==='pause'?'paused':'expired'})
      assert.equal(ticketOf(result).starts,starts)
    }
    fail(apply('2027-02-01'))
    for (const change of [{id:'replacement'},{end:'2027-02-28'},{start:'2027-01-03'},
      {activity:'camp' as const},{status:'expired' as const}]) {
      office.data.subscriptions = [{...term,...change}]
      fail(apply(starts,office.data.subscriptions[0]))
    }
  }
})

test('an old dated request keeps its original period and never silently chooses a renewal or ambiguous term',() => {
  const next:Subscription = {...term,id:'renewal',start:'2027-02-01',end:'2027-02-28'}
  const ticket:Ticket = {...request,kind:'withdraw',starts:next.start,
    message:'الانسحاب · القرآن عن بُعد · '+term.start+' – '+term.end+'\nNote · '+next.start+' – '+next.end}
  const office = ctx({tickets:[ticket],subscriptions:[term,next]})
  const apply = (date:string,subscription:Subscription) => decideTicket(office,ticket.id,{...approve,subscription},date,()=>assert.fail())
  assert.match(String(apply(day,term)),/outside the original term/)
  assert.match(String(apply(next.start,next)),/original term has ended/)
  ticket.starts = '2027-01-15'
  fail(apply(day,term))
  ok(apply(ticket.starts,term))
  ticket.message = 'Please check the program'
  office.data.subscriptions.push({...term,id:'second',activity:'onsite'})
  assert.match(String(apply(ticket.starts,term)),/could not be identified/)
  assert.equal(ticketOf(decision(office,{status:'rejected',response:'Please confirm the program.'})).status,'rejected')
})

test('a teacher transfer reassigns scheduled private lessons only, checking conflicts and retaining history',() => {
  const prior = {...lesson,id:'old',status:'complete' as const,date:plusDays(day,-7)}
  const next = {...pupil,teacherId:'other'}
  const c = ctx({lessons:[lesson,prior]})
  const result = saveStudent(c,next)
  assert.deepEqual(lessons(result),[{...lesson,teacherId:'other'}])
  assert.equal(ok(result).length,2)
  c.data.lessons.push({...lesson,id:'otherLesson',teacherId:'other',studentIds:['s3']})
  fail(saveStudent(c,next))
  fail(saveStudent(ctx({lessons:[{...lesson,studentIds:['s1','s2']}]}),next))
  fail(saveStudent(ctx({evaluations:[evaluation]}),next))
})

test('registration contact and acceptance preserve intake and create exactly one new student',() => {
  const c = ctx({registrations:[registration]})
  const student:Student = {...pupil,id:'s3',name:'B',code:'STC',email:''}
  fail(processIntake(c,'intake','contacted',''))
  ok(processIntake(c,'intake','contacted','Reached'))
  fail(processIntake(c,'intake','accepted','',{...student,code:'sta'}))
  fail(processIntake(c,'intake','accepted','',{...student,id:'s2'}))
  const result = ok(processIntake(c,'intake','accepted','Reached',student))
  assert.deepEqual(result[0],{collection:'registrations',record:{...registration,status:'accepted',response:'Reached',assignedTeacher:'teacher'}})
  assert.deepEqual(result[1],{collection:'students',record:student})
  c.data.registrations = [{...registration,status:'accepted'}]
  fail(processIntake(c,'intake','accepted','Reached',student))
})

test('managers alone maintain active staff and assign tasks to coordinators',() => {
  fail(savePerson(ctx(),person))
  fail(savePerson(ctx({},manager),{...person,active:false}))
  fail(savePerson(ctx({},manager),{...person,id:'mgr',role:'manager',active:false}))
  ok(savePerson(ctx({},manager),{...person,id:'new'}))
  fail(saveWork(ctx(),{...task,staffId:'mgr'}))
  fail(saveWork(ctx({work:[{...task,staffId:'mgr'}]}),task))
  ok(saveWork(ctx({},manager),task))
  ok(saveWork(ctx({work:[task]}),{...task,completed:true}))
})

test('timed reports use Cairo dates, support late submissions and are excluded from task counts',() => {
  const c = ctx({work:[task]})
  const midnight = new Date('2027-01-02T22:05:00Z')
  const submit = (date:string,start='09:00',end='16:30') => dayReport(c,date,start,end,'Completed','daily-test',midnight)
  fail(submit('2027-01-04'))
  fail(submit(day,'15:00','14:30'))
  const m = ok(submit(day))[0]
  assert.ok(m.collection === 'work')
  assert.ok(lateReport(m.record))
  assert.equal(reportHours(m.record)?.minutes,450)
  c.data.work.push(m.record)
  fail(submit(day))
  assert.equal(workFor(c.data,'office',day).tasks.length,1)
  assert.equal(dailyStats(c.data,day).reports,1)
  assert.equal(staffStats(c.data,c.data.people[2],day).remaining,1)
})

test('job queue puts time-sensitive requests first and exposes other staff follow-up only to managers',() => {
  const c = ctx({work:[{...task,date:plusDays(day,-1)}],registrations:[registration],
    lessons:[lesson,{...lesson,id:'yesterday',date:plusDays(day,-1)}]})
  const jobs = pendingJobs(c.data,actor,day)
  assert.equal(jobs[0].kind,'request')
  assert.ok(jobs.some(x => x.kind === 'task') && jobs.some(x => x.kind === 'report'))
  assert.ok(!jobs.some(x => x.kind === 'review'))
  assert.ok(pendingJobs(c.data,manager,day).some(x => x.kind === 'review'))
  assert.deepEqual(pendingJobs(c.data,{...actor,role:'teacher'},day),[])
})

test('manager follow-up counts each unpublished place in yesterday’s classes and each uncovered work day once',()=>{
  const yesterday=plusDays(day,-1), earlier=plusDays(day,-2)
  const group={...lesson,date:yesterday,studentIds:['s1','s2']}
  const second={...group,id:'second'}
  const work=[{...task,date:yesterday},{...task,date:yesterday,id:'another'},
    {...task,date:earlier,id:'done',completed:true},{...task,date:earlier,id:'daily-report',completed:true}]
  const c=ctx({tickets:[],work,lessons:[group,second,{...group,id:'cancel',status:'cancelled'},
    {...group,id:'other-class',teacherId:'other'},{...group,id:'today',date:day}],
    evaluations:[{...evaluation,published:true},{...evaluation,id:'duplicate',published:true},
      {...evaluation,id:'draft',studentId:'s2'},{...evaluation,id:'other-report',lessonId:'other-class',studentId:'s2',published:true}]})
  const before=structuredClone(c.data)
  const jobs=pendingJobs(c.data,manager,day)
  assert.deepEqual(jobs.flatMap(j=>j.kind==='review'?[[j.person.id,j.missing]]:[]),[['other',1],['teacher',3]])
  assert.deepEqual(jobs.filter(j=>j.kind==='report').map(j=>j.date),[yesterday])
  assert.equal(jobs.filter(j=>j.kind==='overdue').length,2)
  assert.equal(pendingJobs(c.data,actor,day).some(j=>j.kind==='review' || j.kind==='overdue'),false)
  assert.deepEqual(c.data,before)
})

test('both office roles see due stops before intake and future stops after actionable work',() => {
  const pending:Ticket = {...request,kind:'pause',lessonId:undefined,starts:'2027-01-01'}
  const c = ctx({work:[task],registrations:[registration],tickets:[
    {...pending,id:'future',starts:'2027-01-15'},pending,{...request,id:'sameDay'},
  ]})
  for (const who of [actor,manager]) {
    const jobs = pendingJobs(c.data,who,day)
    assert.deepEqual(jobs.map(job=>job.id),['t-sameDay','t-ticket','r-intake',...(who===actor ? ['w-task'] : []),'t-future'])
    assert.equal(jobs.at(-1)?.date,'2027-01-15')
    assert.equal(pendingJobs(c.data,who,'2027-01-15').find(j=>j.id==='t-future')?.order[0],'1')
  }
})

test('receipt shortcut counts pending receipts across all visible months only',() => {
  const c = ctx()
  assert.equal(pendingReceipts(c.data,c.actor),0)
  const base = {authorId:'parent',studentId:'s1',kind:'receipt' as const,createdAt:now}
  c.data.entries = [
    {...base,id:'jan',fields:{month:'2027-01',status:'pending'}},
    {...base,id:'dec',studentId:'s2',fields:{month:'2026-12',status:'pending'}},
    {...base,id:'old',fields:{month:'2026-12',status:'approved'}},
    {...base,id:'other',kind:'message',fields:{status:'pending'}},
  ]
  assert.equal(pendingReceipts(c.data,manager),2)
  assert.equal(pendingReceipts(c.data,c.actor),2)
  const restricted = {...c.actor,branchScope:'',studentIds:['s1']}
  assert.equal(pendingReceipts(c.data,restricted),1)
  assert.equal(pendingReceipts(c.data,{...restricted,branchScope:'other'}),0)
  assert.equal(pendingReceipts(c.data,{...restricted,role:'teacher'}),0)
})

test('a transferred student cannot retain the previous teacher’s meeting details',() => {
  const c = ctx({lessons:[{...lesson,meetingId:'old-room',meetingUrl:'https://zoom.us/j/123',browserUrl:'https://zoom.us/wc/123'}]})
  const next = {...pupil,teacherId:'other'}
  const [moved] = lessons(saveStudent(c,next,'https://meet.google.com/new-room'))
  assert.equal(moved.meetingUrl,'https://meet.google.com/new-room')
  assert.equal(moved.browserUrl,undefined)
  assert.equal(moved.meetingId,undefined)
  fail(saveStudent(c,next,'http://zoom.us/j/456'))
})

test('older overdue tasks stay visible to managers without inventing shifts on days off',() => {
  const date = plusDays(day,-12)
  const c = ctx({work:[{...task,date}]})
  const managerQueue = pendingJobs(c.data,manager,day)
  assert.deepEqual(managerQueue.filter(j => j.kind === 'overdue').map(j => j.date),[date])
  assert.deepEqual(managerQueue.filter(j => j.kind === 'report').map(j => j.date),[date])
  assert.ok(!pendingJobs(c.data,actor,day).some(j => j.kind === 'overdue'))
  c.data.work.push({...task,id:'daily-record',date,completed:true})
  assert.ok(!pendingJobs(c.data,manager,day).some(j => j.kind === 'report'))
})

test('staff identity must still be active when approving sensitive tickets',() => {
  const c = ctx({tickets:[{...request,kind:'email',requestedEmail:'guardian@example.invalid'}]})
  c.data.people = c.data.people.map(p => p.id === actor.id ? {...p,active:false} : p)
  fail(decision(c,{...approve,verified:true}))
})

test('individually adjusted durations survive a recurring time change',() => {
  const ticket:Ticket = {...request,changeType:'permanent'}
  const c = ctx({tickets:[ticket],lessons:[lesson,{...lesson,id:'long',duration:60,date:plusDays(day,7)}]})
  const result = lessons(decision(c,{...approve,occurrenceIds:['l1','long']}))
  assert.deepEqual(result.map(row => row.duration),[30,60])
  assert.deepEqual(result.map(row => row.time),['11:00','11:00'])
})


test('the demo request can be approved using the same immutable batch as connected mode',() => {
  const data = createSeed(new Date(now))
  const actor = demoActor('coordinator',data)
  const ticket = data.tickets.find(x => x.kind === 'change' && x.status === 'pending')
  assert.ok(ticket)
  const changes = decideTicket({...ctx(),actor,data},ticket.id,{...approve,date:ticket.requestedDate,time:ticket.requestedTime},day,() => 'new-demo-lesson')
  const next = applyBatch(data,ok(changes))
  const revised = next.lessons.find(l => l.id === ticket.lessonId)
  assert.equal(revised?.date,ticket.requestedDate)
  assert.equal(revised?.time,ticket.requestedTime)
  assert.equal(next.tickets.find(x => x.id === ticket.id)?.handledBy,actor.id)
  assert.equal(ticket.status,'pending')
  assert.equal(next.revision,data.revision+1)
  assert.ok(!pendingJobs(next,actor,day).some(item => item.kind === 'request' && item.ticket.id === ticket.id))
})
