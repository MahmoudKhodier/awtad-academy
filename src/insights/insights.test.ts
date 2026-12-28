import assert from 'node:assert/strict'
import test from 'node:test'
import { createSeed, demoActor } from '../core/seed'
import { fullDate } from '../core/time'
import type { Entry, Lesson, T, Ticket } from '../core/types'
import { demoUsage, insightsFor, recent, welcomeText } from './client'
import { loggedTime, minutesProblem, newLog } from './minutes'
import { annualStops, closingReview, monthlyMovements, recognition, reportData, stopReason, tableText, teachingTime } from './model'

const now = new Date('2026-12-29T12:00:00Z')
const stamp = now.toISOString()
const t:T = (_,en) => en

test('Day 27 counts a group once, checks each published report once, excludes cancelled and not-yet-due lessons', () => {
  const data = createSeed(now)
  const actor = demoActor('manager',data)
  const lesson:Lesson = {...data.lessons[0],id:'group',studentIds:['s1','s2'],teacherId:'t1',
    date:'2026-12-27',time:'16:00',status:'complete',duration:45}
  data.lessons = [lesson,{...lesson,id:'later',date:'2026-12-28'},
    {...lesson,id:'cancelled',status:'cancelled'},{...lesson,id:'today',time:'18:00',status:'scheduled'},
    {...lesson,id:'late',date:'2026-12-01',status:'scheduled'},{...lesson,id:'previous',date:'2026-11-30'}]
  const e = {...data.evaluations[0],id:'report',lessonId:'group',teacherId:'t1',studentId:'s1',published:true}
  data.evaluations = [e,{...e,id:'duplicate'},{...e,id:'draft',studentId:'s2',published:false},
    {...e,id:'wrong',studentId:'s2',teacherId:'t2'},{...e,id:'other',studentId:'s3'}]
  const check = (date:string) => closingReview(data,actor,'2026-12',{date,time:'17:00'})
  assert.equal(check('2026-12-20').partial,true)
  assert.equal(check('2026-12-20').lessons,1)
  assert.equal(check('2026-12-27').lessons,2)
  const review = check('2026-12-29')
  assert.equal(review.partial,false)
  assert.equal(review.end,'2026-12-27')
  assert.equal(review.lessons,3)
  assert.equal(review.complete,1)
  assert.equal(review.expected,6)
  assert.equal(review.reports,1)
  assert.equal(review.minutes,45)
  assert.deepEqual(review.followUp.map(x => [x.id,x.missing]),[['late',2],['group',1],['today',2]])
  assert.deepEqual(teachingTime(data,'2026-12'),{total:90,count:2,rows:[{id:'t1',count:2,minutes:90}]})
})

test('approved pauses and withdrawals grouped by family reason on the Cairo approval date only', () => {
  const data = createSeed(now)
  const base:Ticket = {id:'a',kind:'pause',status:'approved',submittedBy:'parent',studentId:'s1',
    createdAt:'2025-12-01T00:00:00Z',handledAt:'2025-12-31T22:00:00Z',response:'Private office reply',
    starts:'2025-12-15',message:'إيقاف مؤقت · القرآن عن بُعد · 2025-12-01 – 2026-01-30\nتاريخ التوقف المطلوب · '+
      fullDate('2025-12-15','ar')+'\nدِراسة'}
  const second = {...base,id:'b',kind:'withdraw' as const,studentId:'s2',message:'Withdraw · Online Quran · 2025-12-01 – 2026-01-30\nPreferred stop date · '+
    fullDate('2025-12-15','en')+'\nدراسه'}
  const empty = {...base,id:'c',message:'إيقاف مؤقت · القرآن بالفرع · 2026-01-01 – 2026-02-01'}
  data.tickets = [base,second,empty,{...base,id:'d',message:'Travel\nfor work'},
    {...base,id:'pending',status:'pending'},{...base,id:'cancelled',status:'cancelled'},
    {...base,id:'rejected',status:'rejected'},{...base,id:'renew',kind:'renew'},
    {...base,id:'missing',handledAt:undefined},{...base,id:'other',handledAt:'2025-12-31T21:59:59Z'}]
  assert.equal(stopReason(base),'دِراسة')
  assert.equal(stopReason(second),'دراسه')
  assert.equal(stopReason(empty),'')
  assert.equal(stopReason(data.tickets[3]),'Travel\nfor work')
  const annual = annualStops(data,'2026')
  assert.deepEqual([annual.pauses,annual.withdrawals,annual.students],[3,1,2])
  assert.equal(annual.rows[0].date,'2026-01-01')
  assert.equal(annual.groups.length,3)
  assert.equal(annual.groups[0].items.length,2)
  assert.equal(annualStops(data,'2025').rows.length,1)
})

test('teacher nominations stay internal, deduplicate, exclude withdrawn and non-Quran students', () => {
  const data = createSeed(now)
  data.students[1].activity = 'football'
  const a:Entry = {id:'a',kind:'nomination',staffId:'t1',authorId:'t1',studentId:'s1',createdAt:stamp,
    fields:{month:'2026-12',active:'1',message:'Private rationale'}}
  data.entries = [a,{...a,id:'b',staffId:'t2'},{...a,id:'c',studentId:'s2'},
    {...a,id:'d',studentId:'s3',fields:{...a.fields,active:'0'}},
    {...a,id:'e',studentId:'s4',fields:{...a.fields,month:'2026-11'}}]
  const list = recognition(data,'2026-12')
  assert.equal(list.length,1)
  assert.deepEqual(list[0].teachers,['t1','t2'])
  assert.doesNotMatch(JSON.stringify(list),/rationale/)
  data.entries.push({...a,id:'later',updatedAt:'2026-12-31T12:00:00Z',fields:{...a.fields,active:'0'}})
  assert.deepEqual(recognition(data,'2026-12')[0].teachers,['t2'])
})

test('monthly starts distinguish the first known term per program and include later approvals beyond the 27th', () => {
  const data = createSeed(now)
  const term = data.subscriptions[0]
  data.subscriptions = [
    {...term,id:'later',start:'2026-12-01',end:'2026-12-31'},
    {...term,id:'earlier',start:'2026-11-01',end:'2026-11-30',status:'expired'},
    {...term,id:'new',start:'2026-12-01',end:'2026-12-31',activity:'onsite'},
    {...term,id:'scheduled',studentId:'s2',start:'2026-12-31',end:'2027-01-15'}
  ]
  data.tickets = [{...data.tickets[0],kind:'withdraw',status:'approved',handledAt:'2026-12-28T22:30:00Z'}]
  const report = monthlyMovements(data,'2026-12','2026-12-29')
  assert.deepEqual([report.newTerms,report.later,report.pauses,report.withdrawals],[1,1,0,1])
  assert.equal(report.rows[0].date,'2026-12-29')
  assert.equal(monthlyMovements(data,'2026-12','2027-01-01').newTerms,2)
  assert.equal(monthlyMovements(data,'2024-02','2027-01-01').end,'2024-02-29')
})

test('office view, branch boundaries and write permissions also apply to the shared local demo', () => {
  const data = createSeed(now)
  const branch = data.students[0].branch
  const actor = {...demoActor('coordinator',data),branchScope:branch}
  const ctx = {t,actor,data}
  const entry = {date:'2026-12-29',minutes:'٠٤٥',overtime:'١٥',summary:' Schedule ',branch}
  const change = newLog(ctx,actor.id,entry,undefined,now)
  assert.ok(Array.isArray(change))
  const mutation = change[0]
  assert.ok(mutation.collection === 'entries')
  const saved = mutation.record
  data.entries.push(saved,{...saved,id:'other',staffId:'m1'},{...saved,id:'previous',fields:{...saved.fields,branch:'Other'}})
  data.lessons.push({...data.lessons[0],id:'mixed',studentIds:['s1','s3']})
  const view = reportData(data,actor)!
  assert.ok(view.students.every(s => s.branch === branch))
  assert.ok(view.lessons.every(l => l.id !== 'mixed'))
  assert.deepEqual(view.entries.filter(e => e.kind === 'workMinutes'),[saved])
  assert.equal(reportData(data,demoActor('teacher',data)),undefined)
  assert.equal(reportData(data,demoActor('parent',data)),undefined)
  assert.deepEqual(saved.fields,{date:'2026-12-29',minutes:'45',overtime:'15',summary:'Schedule',branch})
  assert.deepEqual(loggedTime(data,actor,'2026-12-01','2026-12-31'),{rows:[saved],regular:45,overtime:15,total:60})
  assert.equal(typeof newLog(ctx,'m1',entry,undefined,now),'string')
  assert.equal(typeof newLog(ctx,actor.id,entry,undefined,now),'string')
  assert.equal(typeof newLog(ctx,actor.id,{...entry,branch:undefined},saved,now),'string')
  assert.equal(typeof newLog(ctx,actor.id,{...entry,date:'2026-12-30'},saved,now),'string')
  assert.ok(Array.isArray(newLog(ctx,actor.id,{...entry,minutes:'0'},saved,now)))
  assert.equal(typeof newLog(ctx,actor.id,entry,{...saved,createdAt:'other'},now),'string')
})

test('Cairo day length on both clock changes, explicit overtime and spreadsheet-safe cells', () => {
  const issue = (date:string,minutes:string) => minutesProblem({date,minutes,summary:'Review',overtime:'0'},'2026-12-31')
  assert.equal(issue('2026-04-24','1380'),undefined)
  assert.equal(issue('2026-04-24','1381'),'duration')
  assert.equal(issue('2026-10-29','1500'),undefined)
  assert.equal(issue('2026-10-30','1441'),'duration')
  assert.equal(issue('2026-11-01','1441'),'duration')
  assert.equal(issue('2026-11-01','0'),'minutes')
  assert.equal(tableText([['  =sum(A1)','+name','@draft','-negative'],['two\nlines','tab\tdelimited',17]]),
    "'=sum(A1)\t'+name\t'@draft\t'-negative\ntwo lines\ttab delimited\t17")
})

test('usage validation and five-day window are exact. A draft contains no access or contact fields', async () => {
  const data = createSeed(now)
  const snapshot = demoUsage(data,'2026-12-29')
  const api = insightsFor(async <T>(name:string,body?:unknown) => {
    assert.equal(name,'insights')
    assert.equal(body,undefined)
    return snapshot as T
  })
  assert.deepEqual(await api(''),snapshot)
  assert.equal(recent('2026-12-25',snapshot.asOf),true)
  assert.equal(recent('2026-12-24',snapshot.asOf),false)
  assert.equal(recent('2026-12-30',snapshot.asOf),false)
  assert.equal(recent(undefined,snapshot.asOf),false)
  snapshot.students.push(snapshot.students[0])
  await assert.rejects(api(''),/NETWORK/)
  snapshot.students.pop()
  snapshot.students[0].activatedOn = '2026-12-31'
  await assert.rejects(api(''),/NETWORK/)
  const child = {...data.students[0],phone:'000000000'}
  for (const translate of [t,((ar:string) => ar)]) {
    const text = welcomeText(child,translate)
    for (const value of [child.phone,child.code,child.email,'http','@']) assert.ok(!text.includes(value))
  }
})
