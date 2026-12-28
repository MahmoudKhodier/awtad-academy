import assert from 'node:assert/strict'
import test,{type TestContext} from 'node:test'
import {emptyAcademy} from '../core/seed'
import {plusDays} from '../core/time'
import type {Evaluation,Lesson,ScreenProps,Student,Ticket} from '../core/types'
import {cairoInstant,calendarText,reportTimes,upcoming,type ReminderSession} from './model'
import {createScheduler,maxAlerts,prefix,reportPrefix,scopeOf,type ReminderDevice} from './scheduler'

const now=Date.parse('2026-01-01T08:00:00Z')
const lesson:Lesson={
  id:'PRIVATE-lesson',studentIds:['child-A'],activity:'online',teacherId:'PRIVATE-teacher',
  title:'PRIVATE\r\nATTENDEE:PRIVATE',titleEn:'PRIVATE',note:'PRIVATE',location:'PRIVATE',
  meetingId:'PRIVATE',meetingUrl:'https://example.invalid/PRIVATE',browserUrl:'https://example.invalid/PRIVATE',
  date:'2026-01-01',time:'12:00',status:'scheduled',duration:30
}
const excuse:Ticket={id:'e',lessonId:lesson.id,studentId:'child-A',kind:'excuse',status:'approved',message:'',createdAt:'',submittedBy:'PRIVATE-adult'}
function family(lessons=[lesson]):ReminderSession{
  const students:Student[]=['child-A','child-B','child-C'].map(id=>({
    id,activity:'online',teacherId:'PRIVATE-teacher',name:'PRIVATE',nameEn:'PRIVATE',code:'PRIVATE',email:'',level:'',branch:''
  }))
  return {actor:{role:'parent',id:'PRIVATE-adult',name:'PRIVATE',studentIds:['child-A','child-B']},
    data:{...emptyAcademy(),lessons,students},demo:true,lang:'en'}
}

function teacher(lessons=[lesson]):ReminderSession{
  const {data}=family(lessons)
  const id=lesson.teacherId
  data.people=[{id,name:'PRIVATE',nameEn:'PRIVATE',role:'teacher',active:true}]
  data.entries=[{kind:'reminder',id:'entry',authorId:'office',staffId:id,createdAt:'',
    fields:{enabled:'1',time:'23:45',email:'PRIVATE@example.invalid'}}]
  return {actor:{id,role:'teacher',name:'PRIVATE',studentIds:['child-A','child-B']},data,demo:true,lang:'en'}
}

const published:Evaluation={id:'private',lessonId:lesson.id,teacherId:lesson.teacherId,studentId:'child-A',published:true,
  attendance:'present',memorization:9,revision:8,tajweed:7,behavior:6,notes:'PRIVATE',createdAt:''}

test('Cairo winter, summer, skipped spring hour, repeated autumn hour and invalid times',()=>{
  assert.equal(cairoInstant('2026-01-01','12:00'),Date.parse('2026-01-01T10:00Z'))
  assert.equal(cairoInstant('2026-06-01','12:00'),Date.parse('2026-06-01T09:00Z'))
  assert.equal(cairoInstant('2026-04-24','00:30'),undefined)
  assert.equal(cairoInstant('2026-04-24','01:00'),Date.parse('2026-04-23T22:00Z'))
  assert.equal(cairoInstant('2026-10-29','23:30'),Date.parse('2026-10-29T20:30Z'))
  assert.equal(cairoInstant('2026-10-30','00:05'),Date.parse('2026-10-29T22:05Z'))
  assert.equal(cairoInstant('2026-02-29','10:30'),undefined)
  assert.equal(cairoInstant('2026-02-12','24:00'),undefined)
})

test('only linked, upcoming, scheduled, unexcused lessons can be exported',()=>{
  const p=family([lesson,lesson,{...lesson,id:'cancelled',status:'cancelled'},{...lesson,id:'done',status:'complete'},
    {...lesson,id:'begun',time:'10:00'},{...lesson,id:'other',studentIds:['child-C']},
    {...lesson,id:'bad',duration:0},{...lesson,id:'first',time:'10:01'}])
  const slots=upcoming(p,'child-A',now)
  assert.deepEqual(slots.map(s=>s.lessonId),['first',lesson.id])
  assert.deepEqual(upcoming(p,'child-A',now,lesson.id),slots.slice(1))
  assert.deepEqual(upcoming(p,'child-A',now,'other'),[])
  assert.deepEqual(upcoming(p,'child-C',now),[])
  p.data.tickets=[{...excuse,studentId:'child-B'},{...excuse,status:'pending'}]
  assert.deepEqual(upcoming(p,'child-A',now),slots)
  p.data.tickets.push(excuse)
  assert.deepEqual(upcoming(p,'child-A',now),slots.slice(0,1))
  p.actor.role='teacher'
  assert.deepEqual(upcoming(p,'child-A',now),[])
})

test('RFC 5545 UTC times and private events, with a separate opt-in for future alarms',()=>{
  const p=family([lesson,{...lesson,id:'early',time:'10:12'},{...lesson,id:'summer',date:'2026-06-01'}])
  const slots=upcoming(p,'child-A',now)
  const plain=calendarText(slots,'en',false,now)
  assert.match(plain,/^BEGIN:VCALENDAR\r\nVERSION:2.0\r\n/)
  assert.match(plain,/\r\nEND:VCALENDAR\r\n$/)
  assert.match(plain,/DTSTAMP:20260101T080000Z\r\nDTSTART:20260101T100000Z\r\nDTEND:20260101T103000Z/)
  assert.match(plain,/DTSTART:20260601T090000Z/)
  assert.doesNotMatch(plain,/PRIVATE-|ATTENDEE|https:|child-|VALARM|TRIGGER|LOCATION|URL:|DESCRIPTION/)
  assert.equal((plain.match(/PRIVATE/g)??[]).length,3) // CLASS:PRIVATE only
  const ar=calendarText(slots,'ar',true,now)
  assert.match(ar,/SUMMARY:حصة أوتاد/)
  assert.equal((ar.match(/BEGIN:VALARM\r\nACTION:DISPLAY\r\nDESCRIPTION:حصة أوتاد\r\nTRIGGER:-PT15M\r\nEND:VALARM/g)??[]).length,2)
  assert.equal(new Set(ar.match(/^UID:.*$/gm)).size,3)
  assert.ok(ar.split('\r\n').every(line=>Buffer.byteLength(line)<=75&&!/[\r\n]/.test(line)))
  assert.throws(()=>calendarText([], 'ar',true,now))
  assert.throws(()=>calendarText(slots,'en',false,slots[0].start))
})

function setup(){
  const prefs=new Map<string,string>(),pending=new Set(['unrelated'])
  const prompts:boolean[]=[],added:string[]=[]
  const device:ReminderDevice={
    read:async key=>prefs.get(key)??null,
    write:async(key,value)=>{prefs.set(key,value)},
    allowed:async ask=>{prompts.push(ask);return true},
    pending:async()=>[...pending],
    cancel:async id=>{pending.delete(id)},
    schedule:async id=>{added.push(id);pending.add(id)}
  }
  const manager=createScheduler(device,()=>now)
  const toggle=(p:ReminderSession,studentId='child-A',enable=true)=>manager.reconcile({scope:scopeOf(p),studentId,enable})
  const reports=(p:ReminderSession,enable=true)=>manager.reconcile({scope:scopeOf(p),reports:true,enable})
  return {device,prefs,pending,prompts,added,manager,toggle,reports}
}

test('one 23:45 per assigned Cairo day, using the first autumn occurrence, never an elapsed or empty day',()=>{
  const p=teacher(['2026-10-30','2026-04-24','2026-01-01','2026-10-29','2026-04-23','2025-12-31','2026-02-29']
    .map(date=>({...lesson,id:date,date})))
  p.data.lessons.push({...lesson,id:'other',teacherId:'another',date:'2026-01-02'},
    {...lesson,id:'mix',studentIds:['child-A','child-C'],date:'2026-01-03'},
    {...lesson,id:'empty',studentIds:[],date:'2026-01-04'},
    {...lesson,id:'cancel',status:'cancelled',date:'2026-01-05'},
    {...lesson,id:'same-day',time:'19:00'})
  const expected=['2026-01-01T21:45Z','2026-04-23T21:45Z','2026-04-24T20:45Z',
    '2026-10-29T20:45Z','2026-10-30T21:45Z'].map(Date.parse)
  assert.deepEqual(reportTimes(p,now),expected)
  assert.deepEqual(reportTimes(p,expected[0]),expected.slice(1))
  assert.deepEqual(reportTimes(p,Date.parse('2026-10-29T21:15Z')),expected.slice(-1))
  assert.deepEqual(reportTimes(p,expected.at(-1)!),[])
  p.data.people[0].active=false
  assert.deepEqual(reportTimes(p,now),[])
  assert.deepEqual(reportTimes(family(),now),[])
})

test('saved email is not permission, grouped lessons need every publication and completion, and edits reconcile',async()=>{
  const {manager,prompts,pending,added,reports,toggle}=setup()
  const group:Lesson={...lesson,status:'complete',studentIds:['child-A','child-B']}
  const p=teacher([group,{...lesson,id:'second'}])
  p.data.evaluations=[published,{...published,id:'draft',studentId:'child-B',published:false},
    {...published,id:'unrelated',studentId:'child-B',teacherId:'other'}]
  await manager.refresh(p)
  await toggle(p)
  assert.deepEqual(prompts,[])
  assert.deepEqual([...pending],['unrelated'])
  await reports(p)
  await manager.refresh(p)
  await manager.reconcile()
  assert.deepEqual(added,[reportPrefix+'en.'+Date.parse('2026-01-01T21:45Z')])
  p.data.lessons=[group]
  await manager.refresh(p)
  assert.equal(pending.size,2)
  p.data.evaluations[1].published=true
  await manager.refresh(p)
  assert.deepEqual([...pending],['unrelated'])
  p.data.lessons=[{...group,status:'scheduled'}]
  await manager.refresh(p)
  assert.equal(pending.size,2)
  p.data.lessons=[{...lesson,date:'2026-06-27'}]
  await manager.refresh({...p,lang:'ar'})
  assert.deepEqual([...pending],['unrelated',reportPrefix+'ar.'+Date.parse('2026-06-27T20:45Z')])
  p.data.students[0].teacherId='reassigned'
  await manager.refresh(p)
  assert.deepEqual([...pending],['unrelated'])
  assert.equal(prompts.filter(Boolean).length,1)
})

test('teacher permission denial, restart, role switches, opt-out and logout never leak or duplicate alerts',async()=>{
  const {manager,device,prefs,pending,reports,toggle}=setup()
  const p=teacher(),parent=family()
  parent.actor.id=p.actor.id
  await manager.refresh(p)
  const grant=device.allowed
  device.allowed=async()=>false
  await reports(p)
  assert.equal(manager.getSnapshot()?.phase,'blocked')
  assert.equal(prefs.size,0)
  device.allowed=grant
  await reports(p)
  const alert=[...pending][1]
  assert.ok(alert.startsWith(reportPrefix))
  const second=teacher()
  second.actor.id='other-teacher'
  second.data.people[0].id=second.actor.id
  second.data.lessons=[{...lesson,teacherId:second.actor.id}]
  second.data.students[0].teacherId=second.actor.id
  await manager.refresh(second)
  await reports(p)
  assert.deepEqual([...pending],['unrelated'])
  await manager.refresh(parent)
  await reports(p)
  await reports(parent)
  assert.deepEqual([...pending],['unrelated'])
  await toggle(parent)
  assert.ok([...pending][1].startsWith(prefix))
  await manager.refresh({...p,demo:false})
  assert.deepEqual([...pending],['unrelated'])
  await manager.refresh(p)
  assert.deepEqual([...pending],['unrelated',alert])
  await manager.cancel()
  assert.deepEqual([...pending],['unrelated'])
  const restart=createScheduler(device,()=>now)
  await restart.refresh(p)
  assert.deepEqual([...pending],['unrelated',alert])
  device.allowed=async ask=>{assert.equal(ask,false);return false}
  await restart.reconcile()
  assert.equal(restart.getSnapshot()?.phase,'blocked')
  assert.deepEqual([...pending],['unrelated'])
  device.allowed=grant
  await restart.reconcile()
  assert.ok(pending.has(alert))
  await restart.reconcile({scope:scopeOf(p),reports:true,enable:false})
  await restart.refresh(p)
  assert.deepEqual([...pending],['unrelated'])
})

test('leaving the teacher account during a permission prompt cannot save a late choice',async()=>{
  const {manager,device,prefs,pending,reports}=setup()
  const p=teacher()
  await manager.refresh(p)
  let grant!:()=>void
  const shown=new Promise<void>(resolve=>{
    device.allowed=()=>new Promise<boolean>(answer=>{grant=()=>answer(true);resolve()})
  })
  const enabling=reports(p)
  await shown
  const leave=manager.refresh({...p,actor:{...p.actor,role:'manager'}})
  grant()
  await Promise.all([enabling,leave])
  assert.equal(prefs.size,0)
  assert.deepEqual([...pending],['unrelated'])
})

test('no unsolicited prompts, duplicate sibling alerts or stale schedules after saves',async()=>{
  const p=family([{...lesson,studentIds:['child-A','child-B']},{...lesson,id:'soon',time:'10:15'}])
  const {added,manager,prompts,pending,toggle}=setup()
  await manager.refresh(p)
  await toggle(p,'child-C')
  assert.deepEqual(prompts,[])
  assert.deepEqual([...pending],['unrelated'])
  await toggle(p)
  await toggle(p,'child-B')
  await manager.refresh(p)
  await manager.reconcile()
  assert.equal(added.length,1)
  assert.doesNotMatch(added[0],/PRIVATE|child-/)
  assert.equal(prompts.filter(Boolean).length,2)
  await toggle(p,'child-A',false)
  assert.deepEqual(manager.getSnapshot()?.enabled,['child-B'])
  assert.equal(pending.size,2)
  p.data.lessons=[{...p.data.lessons[0],time:'13:00'}]
  await manager.refresh(p)
  assert.equal(added.length,2)
  assert.ok(!pending.has(added[0]))
  p.data.tickets=[{...excuse,studentId:'child-B'}]
  await manager.refresh(p)
  assert.deepEqual([...pending],['unrelated'])
})

test('a denied prompt never saves consent and revoking permission cancels alerts',async()=>{
  const {manager,device,toggle,prefs,pending}=setup()
  const p=family()
  await manager.refresh(p)
  const yes=device.allowed
  device.allowed=async()=>false
  await toggle(p)
  assert.equal(prefs.size,0)
  assert.equal(manager.getSnapshot()?.phase,'blocked')
  await manager.reconcile()
  assert.equal(manager.getSnapshot()?.phase,'blocked')
  device.allowed=yes
  await toggle(p)
  assert.equal(pending.size,2)
  device.allowed=async ask=>{assert.equal(ask,false);return false}
  await manager.refresh(p)
  assert.deepEqual([...pending],['unrelated'])
  assert.equal(manager.getSnapshot()?.phase,'blocked')
  await toggle(p,'child-A',false)
  assert.deepEqual(manager.getSnapshot()?.enabled,[])
})

test('account, demo, sign-out, unlinking and restart isolate local preferences',async()=>{
  const {manager,toggle,device,pending,added}=setup()
  const p=family(),other=family()
  other.actor.id='second'
  await manager.refresh(p)
  await toggle(p)
  await manager.cancel()
  assert.deepEqual([...pending],['unrelated'])
  await manager.refresh(other)
  await toggle(p)
  assert.deepEqual([...pending],['unrelated'])
  await manager.refresh({...p,demo:false})
  assert.deepEqual([...pending],['unrelated'])
  const restarted=createScheduler(device,()=>now)
  await restarted.refresh(p)
  assert.equal(pending.size,2)
  assert.equal(added.length,2)
  await restarted.refresh({...p,actor:{...p.actor,studentIds:[]}})
  assert.deepEqual([...pending],['unrelated'])
  await restarted.refresh(p)
  assert.deepEqual(restarted.getSnapshot()?.enabled,[])
})

test('sign-out while the permission dialog is open cannot create a late alert',async()=>{
  const {manager,toggle,device,pending,prefs}=setup()
  const p=family()
  await manager.refresh(p)
  let grant!:()=>void,show!:()=>void
  const shown=new Promise<void>(resolve=>{show=resolve})
  device.allowed=()=>new Promise<boolean>(resolve=>{grant=()=>resolve(true);show()})
  const enabling=toggle(p)
  await shown
  const signingOut=manager.cancel()
  grant()
  await enabling
  await signingOut
  assert.deepEqual([...pending],['unrelated'])
  assert.equal(prefs.size,0)
})

test('the nearest alerts fit the device limit, recover after failures and refill on refresh',async()=>{
  const {manager,toggle,device,pending}=setup()
  const p=family(Array.from({length:maxAlerts+2},(_,i)=>({...lesson,id:'l'+i,date:plusDays(lesson.date,i)})))
  await manager.refresh(p)
  const schedule=device.schedule
  device.schedule=async()=>{throw new Error('unavailable')}
  await toggle(p)
  assert.equal(manager.getSnapshot()?.phase,'error')
  device.schedule=schedule
  await manager.reconcile()
  assert.equal(manager.getSnapshot()?.truncated,true)
  assert.equal(pending.size,maxAlerts+1)
  const first=prefix+'en.'+Date.parse('2026-01-01T10:00Z')
  assert.ok(pending.has(first))
  p.data.lessons=p.data.lessons.slice(2)
  await manager.refresh(p)
  assert.equal(manager.getSnapshot()?.truncated,false)
  assert.equal(pending.size,maxAlerts+1)
  assert.ok(!pending.has(first))
})

function substitute(t:TestContext){
  return (name:string,exports:unknown)=>{
    const path=require.resolve(name),previous=require.cache[path]
    require.cache[path]={id:path,filename:path,loaded:true,exports} as NodeModule
    t.after(()=>{if(previous)require.cache[path]=previous;else delete require.cache[path]})
  }
}

test('the native adapter requests access only on opt-in and sends Expo a private one-shot trigger',async t=>{
  const replace=substitute(t)
  const calls:string[]=[],prefs=new Map<string,string>()
  const requests:{identifier:string;trigger:{date:Date;channelId:string;type:string};content:{title:string;body:string}}[]=[]
  replace('react-native',{Platform:{OS:'android',Version:36}})
  replace('expo-file-system',{})
  replace('expo-sharing',{})
  replace('@react-native-async-storage/async-storage',{
    getItem:async(key:string)=>prefs.get(key)??null,
    setItem:async(key:string,value:string)=>{prefs.set(key,value)}
  })
  replace('expo-notifications',{
    AndroidImportance:{DEFAULT:5,NONE:2},AndroidNotificationVisibility:{PRIVATE:2},
    IosAuthorizationStatus:{PROVISIONAL:3},SchedulableTriggerInputTypes:{DATE:'date'},
    setNotificationHandler(){},
    getAllScheduledNotificationsAsync:async()=>requests,
    setNotificationChannelAsync:async()=>{calls.push('channel')},
    getNotificationChannelAsync:async()=>({importance:5}),
    getPermissionsAsync:async()=>({granted:false,canAskAgain:true}),
    requestPermissionsAsync:async()=>{calls.push('permission');return {granted:true}},
    scheduleNotificationAsync:async(request:typeof requests[number])=>{requests.push(request)},
    cancelScheduledNotificationAsync:async(id:string)=>{requests.splice(requests.findIndex(r=>r.identifier===id),1)}
  })
  const path=require.resolve('./device')
  t.after(()=>{delete require.cache[path]})
  const {scheduler}=require('./device') as typeof import('./device')
  const p=family([{...lesson,date:'2099-06-01'}])
  await scheduler.refresh(p)
  assert.deepEqual(calls,[])
  await scheduler.reconcile({scope:scopeOf(p),studentId:'child-A',enable:true})
  assert.deepEqual(calls,['channel','permission'])
  assert.equal(requests.length,1)
  const request=requests[0]
  assert.deepEqual(request.trigger,{type:'date',channelId:'awtad-lessons',date:new Date(cairoInstant('2099-06-01','12:00')!-15*60_000)})
  assert.equal(request.content.title,'Awtad lesson')
  assert.doesNotMatch(JSON.stringify(request),/PRIVATE|child-|https:|meeting|teacher/)
  const staff=teacher([{...lesson,date:'2099-06-01'}])
  await scheduler.refresh(staff)
  assert.equal(requests.length,0)
  assert.deepEqual(calls,['channel','permission'])
  await scheduler.reconcile({scope:scopeOf(staff),reports:true,enable:true})
  assert.deepEqual(calls,['channel','permission','channel','permission'])
  assert.equal(requests.length,1)
  assert.deepEqual(requests[0].trigger,{type:'date',channelId:'awtad-reports',date:new Date(cairoInstant('2099-06-01','23:45')!)})
  assert.deepEqual(requests[0].content,{title:'Awtad',body:'Check for unfinished lesson reports.',sound:'default'})
  assert.doesNotMatch(JSON.stringify(requests),/PRIVATE|child-|https:|meeting|teacher|@/)
  await scheduler.cancel()
  assert.deepEqual(requests,[])
})

test('web renders a preview action in both languages before it offers any download',t=>{
  const replace=substitute(t)
  const React=require('react') as typeof import('react')
  const {renderToStaticMarkup}=require('react-dom/server') as {renderToStaticMarkup:(element:React.ReactNode)=>string}
  replace('react-native',require('react-native-web'))
  replace('lucide-react-native',new Proxy({},{get:()=>()=>null}))
  replace('./device',require('./device.web'))
  const {Language}=require('../ui') as typeof import('../ui')
  const {Reminders,LessonCalendar}=require('./index') as typeof import('./index')
  const p=family([{...lesson,date:'2099-06-01'}])
  for(const lang of ['ar','en'] as const){
    const props:ScreenProps={...p,lang,t:(ar,en)=>lang==='ar'?ar:en,student:p.data.students[0],route:{name:'notices'},
      go(){},back(){},save:async()=>false,busy:false,selectStudent(){},toast(){}}
    const render=(element:React.ReactNode)=>renderToStaticMarkup(React.createElement(Language.Provider,{value:lang},element))
    const html=render(React.createElement(Reminders,props))
    assert.match(html,lang==='ar'?/معاينة التقويم/:/Preview calendar/)
    assert.doesNotMatch(html,/تنزيل ملف التقويم|Download calendar|Turn on reminders|تفعيل التذكير|PRIVATE-lesson/)
    const detail=render(React.createElement(LessonCalendar,{...props,lesson:p.data.lessons[0]}))
    assert.match(detail,lang==='ar'?/إضافة إلى التقويم/:/Add to calendar/)
    assert.equal(render(React.createElement(Reminders,{...props,student:p.data.students[2]})),'')
    assert.equal(render(React.createElement(LessonCalendar,{...props,student:p.data.students[1],lesson:p.data.lessons[0]})),'')
  }
})

test('the teacher device controls opt in, display the next Cairo time and let a blocked teacher opt out',async t=>{
  const replace=substitute(t)
  const React=require('react') as typeof import('react')
  const {renderToStaticMarkup}=require('react-dom/server') as {renderToStaticMarkup:(node:React.ReactNode)=>string}
  const {manager,device,pending,prompts}=setup()
  const p=teacher()
  t.mock.method(Date,'now',()=>now)
  await manager.refresh(p)
  replace('react-native',require('react-native-web'))
  replace('lucide-react-native',new Proxy({},{get:()=>()=>null}))
  replace('./device',{scheduler:manager})
  const ui=require('../ui') as typeof import('../ui')
  const actions=new Map<string,()=>void>()
  replace('../ui',{...ui,Button:(props:React.ComponentProps<typeof ui.Button>)=>{
    if(!props.disabled)actions.set(props.label,props.onPress)
    return React.createElement(ui.Button,props)
  }})
  const path=require.resolve('./index')
  const previous=require.cache[path]
  delete require.cache[path]
  t.after(()=>{if(previous)require.cache[path]=previous;else delete require.cache[path]})
  const {ReportReminders}=require('./index') as typeof import('./index')
  function render(lang:'ar'|'en'){
    actions.clear()
    const props:ScreenProps={...p,lang,t:(ar,en)=>lang==='ar'?ar:en,route:{name:'faculty',sub:'reminders'},
      student:undefined,go(){},back(){},save:async()=>false,busy:false,selectStudent(){},toast(){}}
    return renderToStaticMarkup(React.createElement(ui.Language.Provider,{value:lang},React.createElement(ReportReminders,props)))
  }
  assert.match(render('ar'),/تفعيل التذكير/)
  assert.deepEqual(prompts,[])
  await actions.get('تفعيل التذكير')!()
  assert.match(render('en'),/Next reminder in Cairo time.*11:45 PM/)
  assert.deepEqual(prompts,[true])
  assert.equal(pending.size,2)
  device.allowed=async()=>false
  await manager.reconcile()
  assert.match(render('en'),/Paused/)
  assert.ok(actions.has('Open settings'))
  await actions.get('Turn off reminders')!()
  assert.match(render('en'),/Turn on reminders/)
  assert.deepEqual([...pending],['unrelated'])
})
