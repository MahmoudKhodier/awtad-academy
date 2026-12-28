import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import {applyBatch} from '../core/records'
import {emptyAcademy} from '../core/seed'
import type {Academy, Lang, Lesson, Student, Subscription} from '../core/types'
import {lessonAgenda, studentInfo, type FamilyProps} from '../family/model'
import {upcoming} from '../reminders/model'
import {createScheduler, scopeOf} from '../reminders/scheduler'
import {lessonTermHoldFor} from './access'
import {maintenance, plans, renewalChange, tuitionEntry} from './model'

const now=new Date('2026-06-27T09:00:00Z')
const june:Subscription={id:'june',studentId:'one',activity:'online',start:'2026-06-01',end:'2026-06-30',status:'active',sessions:4}
const last:Lesson={id:'last',activity:'online',studentIds:['one'],date:june.end,time:'14:00',duration:30,status:'scheduled',
  teacherId:'teacher',title:'حلقة',titleEn:'Lesson',meetingId:'ROOM-1',meetingUrl:'https://zoom.us/j/1'}
const july:Lesson={...last,id:'july',date:'2026-07-02',studentIds:['one','two'],meetingId:'ROOM-2',
  meetingUrl:'https://zoom.us/j/2',browserUrl:'https://meet.google.com/second'}

function family():FamilyProps {
  const data=emptyAcademy()
  data.students=['one','two'].map((id):Student=>({id,name:id,nameEn:id,code:id,email:'',activity:'online',
    teacherId:'teacher',level:'',branch:''}))
  data.subscriptions=[{...june}]
  data.entries=[tuitionEntry(june,{mode:'current',amount:'12500',currency:'EGP',cadence:'month'},'office',now.toISOString())]
  data.lessons=structuredClone([last,july])
  return {data,student:data.students[0],actor:{id:'guardian',studentIds:['one','two'],name:'',role:'parent'},
    lang:'en',t:(_,en)=>en,route:{name:'lesson',id:july.id},demo:false,busy:false,
    save:async()=>false,toast(){},back(){},go(){},selectStudent(){}}
}

function toggle(p:FamilyProps):Academy {
  const change=renewalChange(p.data,p.actor,plans(p.data,'one')[0],now)
  assert.ok(change)
  return applyBatch(p.data,[change])
}

test('stopping and undoing renewal respect the last day of a term, including half months',()=>{
  const p=family()
  for (const half of [false,true]) {
    const term={...june,end:half?'2026-06-14':june.end}
    const row=tuitionEntry(term,{mode:'current',amount:'12500',currency:'EGP',cadence:half?'half':'month'},'office',now.toISOString())
    const data={...p.data,subscriptions:[term],entries:[row]}
    const boundary={...last,date:term.end},next={...last,date:half?'2026-06-15':'2026-07-01'}
    assert.equal(lessonTermHoldFor(data,'one')(next),undefined)
    row.fields.renew='0'
    const hold=lessonTermHoldFor(data,'one')
    assert.equal(hold(boundary),undefined)
    assert.equal(hold(next),'stopped')
    assert.equal(hold({...next,activity:'football'}),undefined)
    assert.equal(lessonTermHoldFor(data,'two')(next),undefined)
  }
  const stopped=toggle(p)
  assert.equal(lessonTermHoldFor(stopped,'one')(july),'stopped')
  const resumed=toggle({...p,data:stopped})
  assert.equal(lessonTermHoldFor(resumed,'one')(july),undefined)
  const midnight=new Date('2026-06-30T21:00:00Z')
  const roll=(data:Academy)=>applyBatch(data,maintenance(data,midnight))
  assert.equal(lessonTermHoldFor(roll(stopped),'one')(july),'expired')
  assert.equal(lessonTermHoldFor(roll(resumed),'one')(july),undefined)
})

test('a manual successor supersedes automatic catch-up and grants only its active dates',()=>{
  const {data}=family()
  const august={...july,date:'2026-08-01'}
  assert.equal(lessonTermHoldFor(data,'one')(august),undefined)
  const manual:Subscription={...june,id:'manual',start:'2026-07-02',end:'2026-07-20'}
  data.subscriptions.push(manual)
  const hold=lessonTermHoldFor(data,'one')
  assert.equal(hold(last),undefined)
  assert.equal(hold({...july,date:'2026-07-01'}),'expired')
  assert.equal(hold(july),undefined)
  assert.equal(hold({...july,date:manual.end}),undefined)
  assert.equal(hold({...july,date:'2026-07-21'}),'expired')
  assert.equal(hold(august),'expired')
  manual.status='paused'
  assert.equal(lessonTermHoldFor(data,'one')(july),'paused')
  manual.status='expired'
  assert.equal(lessonTermHoldFor(data,'one')(july),'expired')
  data.subscriptions.pop()
  const migration={...june,end:'2026-06-24'}
  const price=tuitionEntry(migration,{mode:'next',cadence:'month',amount:'1000',currency:'EGP'},'m1',now.toISOString())
  const imported=lessonTermHoldFor({...data,subscriptions:[migration],entries:[price]},'one')
  assert.equal(imported({...last,date:migration.end}),undefined)
  assert.equal(imported(last),'expired')
  assert.equal(imported(july),undefined)
  assert.equal(imported(august),undefined)
})

test('old unpriced rosters and possible trials stay available, including before the first price',()=>{
  const {data}=family()
  const early={...last,date:'2026-05-31'}
  data.subscriptions[0].status='paused'
  assert.equal(lessonTermHoldFor(data,'one')(early),undefined)
  const [price]=data.entries
  for (const entries of [[],[price,{...price,id:'conflict'}],[{...price,fields:{...price.fields,amount:'bad'}}]]) {
    const hold=lessonTermHoldFor({...data,entries},'one')
    assert.equal(hold(last),undefined)
    assert.equal(hold(july),undefined)
  }
  const migrated={...june,start:'2026-06-03'}
  const next=tuitionEntry(migrated,{mode:'next',amount:'10000',currency:'EGP',cadence:'month'},'office',now.toISOString())
  const legacy={...data,subscriptions:[migrated],entries:[next]}
  assert.equal(lessonTermHoldFor(legacy,'one')(july),undefined)
  next.fields.renew='0'
  assert.equal(lessonTermHoldFor(legacy,'one')(last),undefined)
  assert.equal(lessonTermHoldFor(legacy,'one')(july),'stopped')
})

test('pause and withdrawal block the term itself, resumption and a covering successor restore access',()=>{
  const {data}=family()
  const term=data.subscriptions[0]
  term.status='paused'
  assert.equal(lessonTermHoldFor(data,'one')(last),'paused')
  assert.equal(lessonTermHoldFor(data,'one')(july),'paused')
  term.status='active'
  assert.equal(lessonTermHoldFor(data,'one')(last),undefined)
  term.status='expired'
  assert.equal(lessonTermHoldFor(data,'one')(last),'expired')
  const expired=applyBatch(data,maintenance(data,now))
  assert.equal(plans(expired,'one')[0].cancelled,true)
  assert.equal(lessonTermHoldFor(expired,'one')(last),'expired')
  const successor={...june,id:'replacement',start:'2026-07-02',end:'2026-07-20'}
  expired.subscriptions.push(successor)
  const hold=lessonTermHoldFor(expired,'one')
  assert.equal(hold({...july,date:'2026-07-01'}),'expired')
  assert.equal(hold(july),undefined)
  assert.equal(hold({...july,date:'2026-07-21'}),'expired')
  successor.status='paused'
  assert.equal(lessonTermHoldFor(expired,'one')(july),'expired')
  const replacement={...june,id:'same-month-replacement'}
  expired.subscriptions.push(replacement)
  assert.equal(lessonTermHoldFor(expired,'one')(last),undefined)
  expired.subscriptions=expired.subscriptions.filter(s=>s.id!==successor.id)
  expired.entries.push(tuitionEntry(replacement,{mode:'current',amount:'12500',currency:'EGP',cadence:'month'},
    'office',now.toISOString()))
  for (const entries of [expired.entries,expired.entries.slice().reverse()]) {
    const restored=lessonTermHoldFor({...expired,entries},'one')
    assert.equal(restored(last),undefined)
    assert.equal(restored(july),undefined)
  }
})

test('a stopped student cannot use a sibling’s shared room or calendar export, even by direct ID',()=>{
  const p=family()
  p.data=toggle(p)
  p.data.lessons.push({...july,id:'pitch',activity:'football',time:'18:00'})
  const before=structuredClone(p.data)
  const clock={date:'2026-06-27',time:'12:00'}
  const info=studentInfo(p,clock)
  assert.deepEqual(info.scheduled.map(l=>l.id),['last','july','pitch'])
  assert.deepEqual(info.upcoming.map(l=>l.id),['last','pitch'])
  const row=lessonAgenda(p,july.id,clock)!.lesson
  for (const key of ['meetingId','browserUrl','meetingUrl']) assert.ok(!(key in row))
  const sibling={...p,student:p.data.students[1]}
  assert.equal(lessonAgenda(sibling,july.id,clock)!.lesson.meetingId,july.meetingId)
  assert.equal(lessonAgenda(sibling,last.id,clock),undefined)
  assert.deepEqual(upcoming(p,'one',+now).map(s=>s.lessonId),['last','pitch'])
  assert.deepEqual(upcoming(p,'one',+now,july.id),[])
  assert.equal(upcoming(p,'two',+now,july.id).length,1)
  const stale={...sibling,actor:{...sibling.actor,studentIds:['one']}}
  assert.equal(lessonAgenda(stale,july.id,clock),undefined)
  assert.deepEqual(studentInfo(stale,clock).scheduled,[])
  assert.deepEqual(p.data,before)
})

test('a resumed student still has independent fee and absence holds at the exact lesson end',()=>{
  for (const attendance of ['present','absent'] as const) {
    const p=family()
    p.data=toggle({...p,data:toggle(p)})
    for(const date of ['2026-06-26','2026-06-27']) {
      p.data.lessons.push({...last,id:date,date,time:'11:45',status:'complete'})
      p.data.evaluations.push({id:'mark-'+date,studentId:'one',lessonId:date,teacherId:'teacher',
        attendance,published:true,createdAt:now.toISOString(),memorization:0,revision:0,tajweed:0,behavior:0,notes:''})
    }
    const end=Date.parse('2026-06-27T09:15:00Z')
    const at=(stamp:number)=>studentInfo(p,{date:'2026-06-27',time:stamp===end?'12:15':'12:14',stamp})
    const before=at(end-1),after=at(end)
    assert.equal(before.lessonById.get(july.id)?.meetingId,july.meetingId)
    assert.equal(after.lessonById.get(july.id)?.meetingId,undefined)
    assert.equal(after.termHold(july),undefined)
    assert.equal(after.feeHold,attendance==='present')
    assert.equal(!!after.hold,attendance==='absent')
    assert.equal(upcoming(p,'one',end-1,july.id).length,1)
    assert.deepEqual(upcoming(p,'one',end,july.id),[])
    assert.equal(upcoming(p,'two',end,july.id).length,1)
  }
})

test('device refresh removes stopped alarms, keeps opted-in siblings and restores only eligible seats',async()=>{
  const p=family()
  const pending=new Set<string>()
  let choices:string|null=null
  const manager=createScheduler({
    read:async()=>choices,write:async(_,value)=>{choices=value},allowed:async()=>true,
    pending:async()=>[...pending],cancel:async id=>{pending.delete(id)},schedule:async id=>{pending.add(id)}
  },()=>+now)
  const choose=async(studentId:string,enable:boolean)=>manager.reconcile({scope:scopeOf(p),studentId,enable})
  await manager.refresh(p)
  await choose('one',true)
  assert.equal(pending.size,2)
  p.data=toggle(p)
  await manager.refresh({...p})
  assert.equal(pending.size,1)
  await choose('two',true)
  assert.equal(pending.size,2)
  p.data.subscriptions[0].status='paused'
  await manager.refresh({...p})
  assert.equal(pending.size,1)
  await choose('two',false)
  assert.equal(pending.size,0)
  assert.deepEqual(manager.getSnapshot()?.enabled,['one'])
  p.data.subscriptions[0].status='active'
  p.data=toggle(p)
  await manager.refresh({...p})
  assert.equal(pending.size,2)
  p.actor.onlineHolds=[{studentId:'one',lessonId:'absence',pending:false}]
  await manager.refresh({...p})
  assert.equal(pending.size,0)
  assert.equal(upcoming(p,'two',+now,july.id).length,1)
})

test('schedule explains paused or stopped lessons in both languages without joining or exporting',context=>{
  context.mock.timers.enable({apis:['Date'],now})
  const {renderToStaticMarkup}=require('react-dom/server') as {renderToStaticMarkup(node:React.ReactNode):string}
  function mock(name:string,exports:unknown) {
    const id=require.resolve(name),previous=require.cache[id]
    require.cache[id]={id,filename:id,loaded:true,exports} as NodeModule
    context.after(()=>{if(previous)require.cache[id]=previous;else delete require.cache[id]})
  }
  mock('react-native',{...require('react-native-web'),useWindowDimensions:()=>({width:320,height:700,scale:1,fontScale:1})})
  mock('lucide-react-native',new Proxy({},{get:()=>()=>null}))
  for(const dep of ['react-native-svg','expo-clipboard'])mock(dep,{})
  mock('../reminders',{LessonCalendar:()=> 'CALENDAR-EXPORT'})
  const {Language}=require('../ui') as typeof import('../ui')
  const {Schedule,LessonDetail}=require('../family/Schedule') as typeof import('../family/Schedule')
  const p=family()
  p.data=toggle(p)
  function render(lang:Lang,schedule=false) {
    const props:FamilyProps={...p,lang,t:(ar,en)=>lang==='ar'?ar:en}
    return renderToStaticMarkup(React.createElement(Language.Provider,{value:lang},
      React.createElement(schedule?Schedule:LessonDetail,props)))
  }
  for(const lang of ['ar','en'] as const) {
    const status=lang==='ar'?/التجديد متوقف/:/Renewal stopped/
    assert.match(render(lang,true),status)
    const html=render(lang)
    assert.match(html,status)
    assert.match(html,lang==='ar'?/إدارة الاشتراك/:/Manage subscription/)
    assert.doesNotMatch(html,/ROOM-2|CALENDAR-EXPORT|Join lesson|الانضمام للحلقة|Change time|تغيير الموعد/)
  }
  p.demo=true
  assert.doesNotMatch(render('en'),/Enter practice lesson/)
  p.demo=false
  p.student=p.data.students[1]
  const sibling=render('en')
  for (const allowed of ['ROOM-2','Join lesson','CALENDAR-EXPORT']) assert.ok(sibling.includes(allowed))
  p.student=p.data.students[0]
  p.data.subscriptions[0].status='paused'
  p.route.id=last.id
  assert.match(render('ar'),/الاشتراك موقوف مؤقتًا/)
  assert.doesNotMatch(render('en'),/ROOM-1|CALENDAR-EXPORT|Join lesson/)
  p.data.subscriptions[0].status='active'
  assert.match(render('en'),/ROOM-1/)
  p.data.subscriptions[0].status='expired'
  assert.match(render('en'),/Subscription ended/)
  assert.doesNotMatch(render('ar'),/ROOM-1|CALENDAR-EXPORT|الانضمام للحلقة/)
})
