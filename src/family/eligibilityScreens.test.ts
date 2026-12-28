import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import {createDemo,demoActor} from '../core/seed'
import {dayLabel,fullDate,timeLabel} from '../core/time'
import type {Lang,Mutation,Route} from '../core/types'
import {clearRequestDrafts} from '../requests/drafts'
import type {FamilyProps} from './model'

test('family entry, change deadlines and confirmations use the selected child and lesson',async context=>{
  const at=new Date('2026-12-23T10:45:00Z')
  context.mock.timers.enable({apis:['Date'],now:at})
  context.after(clearRequestDrafts)
  const {renderToStaticMarkup}=require('react-dom/server') as {renderToStaticMarkup(node:React.ReactNode):string}
  function mock(name:string,exports:unknown) {
    const id=require.resolve(name),previous=require.cache[id]
    require.cache[id]={id,filename:id,loaded:true,exports} as NodeModule
    context.after(()=>{if(previous)require.cache[id]=previous;else delete require.cache[id]})
  }
  let width=320,fontScale=1
  const web=require('react-native-web')
  const platform={...web.Platform}
  mock('react-native',{...web,Platform:platform,useWindowDimensions:()=>({width,height:700,scale:1,fontScale})})
  mock('lucide-react-native',new Proxy({}, {get:()=>()=>null}))
  for(const dep of ['react-native-svg','expo-clipboard','../community/files','../community/voicePlatform','./profilePhoto'])mock(dep,{})
  mock('../reminders',{LessonCalendar:()=>null,Reminders:()=>null})
  mock('./Avatar',{Avatar:()=>null})
  mock('../catalog/Illustration',{Illustration:()=>null})
  mock('../ui/Art',{LessonArt:()=>null,Lantern:()=>null})
  const ui=require('../ui') as typeof import('../ui')
  const actions=new Map<string,()=>unknown>()
  mock('../ui',{...ui,Button:(props:React.ComponentProps<typeof ui.Button>)=>{
    if(!props.disabled)actions.set(props.label,props.onPress)
    return React.createElement(ui.Button,props)
  },Choice:(props:React.ComponentProps<typeof ui.Choice>)=>{
    if(!props.disabled)actions.set(props.label,props.onPress)
    return React.createElement(ui.Choice,props)
  },Tile:(props:React.ComponentProps<typeof ui.Tile>)=>{
    actions.set(props.title,props.onPress)
    return React.createElement(ui.Tile,props)
  },Touch:(props:React.ComponentProps<typeof ui.Touch>)=>{
    const key=props.accessibilityLabel??props.testID
    if(key&&!props.disabled&&props.onPress)actions.set(key,props.onPress as ()=>void)
    return React.createElement(ui.Touch,props)
  }})
  const {Study}=require('./Study') as typeof import('./Study')
  const {Account}=require('./Account') as typeof import('./Account')
  const {Today}=require('./Today') as typeof import('./Today')
  const {LessonDetail,Schedule}=require('./Schedule') as typeof import('./Schedule')
  const {FamilyRequests}=require('../requests') as typeof import('../requests')
  const data=createDemo(at)
  const actor=demoActor('parent',data)
  const visits:Route[]=[],saves:Mutation[][]=[]
  const first='ls-s1-2026-12-23',sibling='ls-s2-2026-12-24'
  const change:Route={name:'change'},today:Route={name:'today'}
  const details:Route={name:'lesson',id:first}
  function render(route:Route,child='s1',lang:Lang='en',demo=true){
    actions.clear()
    const p:FamilyProps={data,actor,student:data.students.find(s=>s.id===child)!,lang,route,
      busy:false,demo,t:(ar,en)=>lang==='ar'?ar:en,toast(){},back(){},selectStudent(){},
      go:(name,params)=>visits.push({name,...params}),save:async changes=>{saves.push(changes);return true}}
    const Screen=route.name==='today'?Today:route.name==='lesson'?LessonDetail:route.name==='schedule'?Schedule:
      route.name==='report'||route.name==='reports'||route.name==='plan'?Study:
      route.name==='family'||route.name==='notices'?Account:FamilyRequests
    const html=renderToStaticMarkup(React.createElement(ui.Language.Provider,{value:lang},React.createElement(Screen,p)))
    assert.doesNotMatch(html,/NaN|undefined|Invalid Date|OTHER_FAMILY/)
    return html.replace(/\u00a0/g,' ')
  }
  const hero=(html:string)=>html.split('data-testid="next-lesson"')[1]?.split('data-testid="daily-reading"')[0]??''
  function press(label:string){
    const action=actions.get(label)
    assert.ok(action,'Missing '+label+' among '+[...actions.keys()].join(' / '))
    return action()
  }

  await context.test('Tomorrow’s held lesson shows the reason and a payment link next to its time',()=>{
    for(width of [320,1280])for(const lang of ['ar','en'] as const){
      const ar=lang==='ar'
      const blocked=hero(render(today,'s2',lang))
      assert.match(blocked,ar?/الرابط موقوف.*غدًا.*4:00 م.*رسوم غير مسدّدة/s:/Link paused.*Tomorrow.*4:00 PM.*Unpaid fees/s)
      assert.doesNotMatch(blocked,/Join lesson|دخول الحلقة|DEMO-/)
      const label=ar?'تفاصيل الدفع':'Payment details'
      assert.ok(blocked.includes('aria-label="'+label+'"'))
      assert.match(blocked,/role="button"[^>]+tabindex="0"/)
      press(label)
      assert.deepEqual(visits.pop(),{name:'payments'})
      const eligible=hero(render(today,'s1',lang))
      if(width===320)assert.match(eligible,ar?/حلقة اليوم.*5:00 م.*بتوقيت القاهرة/s:/Today’s lesson.*5:00 PM.*Cairo time/s)
      else assert.match(eligible,ar?/الحلقة القادمة.*اليوم.*5:00 م.*بتوقيت القاهرة/s:/Next lesson.*Today.*5:00 PM.*Cairo time/s)
      assert.doesNotMatch(eligible,/lesson-payment-hold|Link paused|الرابط موقوف|Payment details|تفاصيل الدفع/)
    }
    width=320
    assert.equal(saves.length,0)
  })

  await context.test('attendance and term blocks have their own actions, even with a shared room',()=>{
    const lesson=data.lessons.find(l=>l.id===first)!
    lesson.studentIds.push('s2')
    actor.onlineHolds=[{studentId:'s1',lessonId:'ls-s1-2026-12-21',pending:false}]
    const held=hero(render(today))
    assert.match(held,/Link paused.*Two consecutive unexcused absences/s)
    press('Review attendance')
    assert.deepEqual(visits.pop(),{name:'reports',sub:'absent'})
    press('Request link reactivation')
    assert.deepEqual(visits.pop(),{name:'request',sub:'reactivate'})
    assert.doesNotMatch(held,/Payment details/)
    assert.doesNotMatch(hero(render(today,'s2')),/Request link reactivation/)
    actor.onlineHolds=[]
    const term=data.subscriptions.find(s=>s.studentId==='s2')!
    term.status='paused'
    const stopped=render(today,'s2')
    assert.match(stopped,/lesson-term-hold.*Subscription paused.*Wednesday 23 December.*5:00 PM/s)
    assert.doesNotMatch(stopped,/next-lesson|Join lesson|DEMO-/)
    press('Manage subscription')
    assert.deepEqual(visits.pop(),{name:'subscriptions'})
    assert.doesNotMatch(render(today),/lesson-term-hold|Link paused/)
    term.status='active'
    lesson.studentIds.pop()
    delete actor.onlineHolds
  })

  await context.test('six elapsed hours is inclusive and one millisecond later only the excuse remains',()=>{
    const deadline=Date.parse('2026-12-23T09:00:00Z')
    for(const lang of ['ar','en'] as const){
      const ar=lang==='ar'
      const exact=fullDate('2026-12-23',lang)+' · '+timeLabel('11:00',lang)+(ar?' بتوقيت القاهرة':' Cairo time')
      context.mock.timers.setTime(deadline)
      const before=render(details,'s1',lang)
      assert.ok(before.includes(exact))
      assert.ok(actions.has(ar?'تغيير الموعد':'Change time'))
      assert.doesNotMatch(render(change,'s1',lang),/Changes closed|انتهت مهلة التغيير/)
      context.mock.timers.setTime(deadline+1)
      const after=render(details,'s1',lang)
      assert.ok(after.includes(exact))
      assert.ok(!actions.has(ar?'تغيير الموعد':'Change time'))
      const form=render(change,'s1',lang)
      assert.ok(form.includes(exact))
      assert.match(form,ar?/اليوم · 5:00 م.*الاعتذار فقط.*أول حلقة متاحة للتغيير.*السبت،? 26 ديسمبر/s:
        /Today · 5:00 PM.*only send an excuse.*First lesson you can change.*Saturday 26 December/s)
      press(ar?'اعتذار عن هذه الحلقة':'Excuse this absence')
      assert.deepEqual(visits.pop(),{name:'excuse',id:first})
      assert.ok(render({name:'excuse',id:first},'s1',lang).includes(exact))
      const own=render({...change,id:first},'s1',lang)
      assert.ok(own.includes(exact))
      assert.doesNotMatch(own,/New time|الموعد الجديد|First lesson you can change/)
      assert.ok(!render(change,'s2',lang).includes(exact))
    }
    context.mock.timers.setTime(at.getTime())
    const waiting={id:'excuse',status:'pending' as const,lessonId:first,studentId:'s1',kind:'excuse' as const,
      submittedBy:actor.id,message:'Synthetic',createdAt:at.toISOString()}
    data.tickets.push(waiting)
    render(change)
    assert.ok(!actions.has('Excuse this absence'))
    press('Track submitted excuse')
    assert.deepEqual(visits.pop(),{name:'request',id:waiting.id})
    data.tickets.pop()
    assert.equal(saves.length,0)
  })

  await context.test('a slot is a preview, with stable direct or office wording until explicit confirmation',async()=>{
    for(const manual of [false,true]){
      actor.bookingView={manual:manual?[sibling]:[],groups:[],busy:[],counters:[]}
      const route={...change,id:sibling}
      const label=manual?'Send request to office':'Confirm free lesson change'
      const other=manual?'Confirm free lesson change':'Send request to office'
      const count=saves.length
      const ar=render(route,'s2','ar')
      assert.match(ar,manual?/حتى توافق الإدارة.*الموعد الجديد/s:/للمعاينة فقط.*يُبلّغ المعلّم.*الموعد الجديد/s)
      const initial=render(route,'s2')
      assert.match(initial,manual?/until the office approves.*New time/s:/time to preview.*notifies the teacher.*New time/s)
      assert.ok(initial.includes(label)&&!initial.includes(other))
      assert.equal(actions.has(label),false)
      press(dayLabel('2026-12-24','en')+' · 2:00 PM')
      const preview=render(route,'s2')
      assert.ok(preview.includes(label)&&!preview.includes(other))
      assert.match(preview,/4:00 PM.*2:00 PM/s)
      assert.equal(saves.length,count)
      assert.equal(visits.length,0)
      assert.doesNotMatch(render(route,'s1'),/Leila Tarek|2:00 PM/)
      render(route,'s2')
      await press(label)
      assert.equal(saves.length,count+1)
      const [saved]=saves[count]
      assert.ok(saved.collection==='tickets')
      assert.equal(saved.record.studentId,'s2')
      assert.equal(saved.record.lessonId,sibling)
      assert.equal(saved.record.booking?.kind,manual?undefined:'direct')
      assert.deepEqual(visits.pop(),{name:'request',id:saved.record.id})
    }
    delete actor.bookingView
  })

  await context.test('the selected lesson opens its report homework or its dated reading, never another assignment',()=>{
    const row=data.evaluations[0], route:Route={name:'lesson',id:row.lessonId}
    render(route)
    press('Open reading')
    assert.deepEqual(visits.pop(),{name:'learning',id:row.id,sub:'assignment'})
    const assignment=row.assignment
    delete row.assignment
    render(route)
    press('Open reading')
    assert.deepEqual(visits.pop(),{name:'learning',id:row.id,sub:'review'})
    row.assignment=assignment
    render(details)
    press('Open reading')
    assert.deepEqual(visits.pop(),{name:'learning',id:'plan-s1-2026-12-23'})
    render({name:'lesson',id:sibling},'s2')
    press('Listen to reading')
    assert.deepEqual(visits.pop(),{name:'learning',id:'plan-s2-2026-12-24',sub:'listen'})
  })

  await context.test('a former teacher cannot be contacted through the current teacher’s inbox',()=>{
    const row=data.evaluations[0]
    data.students[0].teacherId='t2'
    for(const route of [{name:'lesson',id:row.lessonId},{name:'report',id:row.id}] as const){
      render(route)
      assert.ok(!actions.has('Ask teacher')&&!actions.has('Rate teacher'))
      press('Ask the office')
      assert.deepEqual(visits.pop(),{name:'request',sub:'support',id:row.lessonId})
    }
    data.students[0].teacherId='t1'
  })

  await context.test('missed sessions include recorded absences and excuses with only the guardian’s own requests',()=>{
    const missed=data.evaluations[0]
    missed.attendance='absent'
    const schedule:Route={name:'schedule'}, route:Route={name:'lesson',id:missed.lessonId}
    render(schedule)
    press('Missed or cancelled')
    const list=render(schedule)
    assert.match(list,/Absent.*Excused/s)
    assert.doesNotMatch(list,/Present|Late/)
    const privateRequest={id:'other',kind:'makeup' as const,studentId:'s1',lessonId:missed.lessonId,
      submittedBy:'other',message:'OTHER_FAMILY',status:'pending' as const,createdAt:at.toISOString()}
    data.tickets.push(privateRequest)
    assert.match(render(route),/Younes Tarek.*Attendance.*Absent/s)
    press('Ask for a makeup')
    assert.deepEqual(visits.pop(),{name:'change',sub:'makeup',id:missed.lessonId})
    data.tickets.push({...privateRequest,id:'mine',message:'Approved',submittedBy:actor.id,status:'approved'})
    render(route)
    assert.ok(!actions.has('Ask for a makeup'))
    press('View approved makeup')
    assert.deepEqual(visits.pop(),{name:'request',id:'mine'})
    assert.match(render(schedule),/Absent.*Excused/s)
    const other=render(schedule,'s2')
    assert.match(other,/aria-label="Upcoming" aria-pressed="true"/)
    assert.doesNotMatch(other,/>(Absent|Excused)</)
    data.tickets.splice(-2)
    missed.attendance='present'
  })

  await context.test('without a weekly plan, only the latest lesson’s homework is suggested',()=>{
    const plan=data.plan
    data.plan=plan.filter(item=>item.studentId!=='s1')
    const row=data.evaluations[0],{assignment,review}=row
    for(const demo of [true,false])for(const lang of ['ar','en'] as const){
      const ar=lang==='ar'
      assert.match(render(today,'s1',lang,demo),ar?/ورد المعلّم/:/Homework/)
      press(ar?'افتح المصحف':'Read Quran')
      assert.deepEqual(visits.pop(),{name:'learning',id:row.id,sub:'assignment'})
      render({name:'plan'},'s1',lang,demo)
      press(ar?'افتح آيات المراجعة':'Open review')
      assert.deepEqual(visits.pop(),{name:'learning',id:row.id,sub:'review'})
      press(ar?'عرض تقرير الحلقة':'View lesson report')
      assert.deepEqual(visits.pop(),{name:'report',id:row.id})
      assert.ok(!actions.has('Mark done'))
    }
    delete row.assignment
    render(today)
    press('Read Quran')
    assert.deepEqual(visits.pop(),{name:'learning',id:row.id,sub:'review'})
    delete row.review
    assert.match(render({name:'plan'}),/No readings assigned yet/)
    assert.doesNotMatch(render(today),/Homework/)
    Object.assign(row,{assignment,review})
    data.plan=plan
  })

  await context.test('connected lessons without a safe link show a practical next step and never offer demo entry',()=>{
    const lesson=data.lessons.find(l=>l.id===first)!
    const before=lesson.meetingId
    lesson.meetingUrl='https://invalid.example.com/room'
    lesson.meetingId='123456'
    const byNumber=render(details,'s1','en',false)
    assert.match(byNumber,/Use the meeting ID below.*123456/s)
    assert.doesNotMatch(byNumber,/invalid.example.com|Enter practice lesson|Join lesson/)
    context.mock.timers.setTime(Date.parse('2026-12-23T15:01:00Z'))
    const active=hero(render(today,'s1','en',false))
    assert.match(active,/In progress.*Lesson details/s)
    assert.doesNotMatch(active,/Join lesson/)
    lesson.browserUrl='https://meet.google.com/abc-defg-hij'
    assert.match(hero(render(today,'s1','en',false)),/Join lesson/)
    press('Join lesson')
    assert.deepEqual(visits.pop(),details)
    delete lesson.browserUrl
    context.mock.timers.setTime(at.getTime())
    delete lesson.meetingId
    assert.match(render(details,'s1','en',false),/Ask the office for the link/)
    press('Ask the office')
    assert.deepEqual(visits.pop(),{name:'request',sub:'support',id:first})
    lesson.meetingId=before
    delete lesson.meetingUrl
  })

  await context.test('a chosen schedule week stays on its Cairo dates across Saturday and Back',()=>{
    width=320
    const schedule:Route={name:'schedule'}
    try {
      render(schedule)
      press('Week')
      render(schedule)
      press('Next')
      assert.match(render(schedule),/26 Dec 2026.*1 Jan 2027/s)
      context.mock.timers.setTime(Date.parse('2026-12-25T22:05:00Z'))
      const sameWeek=render(schedule)
      assert.match(sameWeek,/26 Dec 2026.*1 Jan 2027/s)
      assert.ok(!actions.has('This week'))
      press('Previous')
      assert.match(render(schedule),/19 Dec 2026.*25 Dec 2026/s)
      press('This week')
      assert.match(render(schedule),/26 Dec 2026.*1 Jan 2027/s)
    } finally { context.mock.timers.setTime(at.getTime()) }
  })

  await context.test('empty weeks can jump straight to a dated session, even across years',()=>{
    const original=data.lessons
    const next={...original.find(l=>l.id===first)!,date:'2027-01-06'}
    try {
      data.lessons=[next]
      for(const lang of ['ar','en'] as const){
        const ar=lang==='ar',schedule:Route={name:'schedule'}
        render(schedule,'s1',lang)
        press(ar?'الأسبوع':'Week')
        const empty=render(schedule,'s1',lang)
        assert.ok(empty.includes(ar?'لا توجد مواعيد هذا الأسبوع':'No sessions this week'))
        press((ar?'عرض أسبوع ':'View week of ')+fullDate('2027-01-02',lang))
        const populated=render(schedule,'s1',lang)
        assert.ok(populated.includes(dayLabel(next.date,lang)+' 2027'))
        assert.ok(populated.includes(ar?'>التفاصيل<':'>Details<'))
        assert.ok(render(details,'s1',lang).includes(dayLabel(next.date,lang)+' 2027'))
      }
      data.lessons=[]
      assert.match(render({name:'schedule'}),/No upcoming lessons/)
      press('Teacher availability')
      assert.deepEqual(visits.pop(),{name:'availability'})
    } finally { data.lessons=original }
  })

  await context.test('the web assessment button uses its visible text and the native control keeps a short label',()=>{
    try {
      for(width of [320,1280])for(const lang of ['ar','en'] as const){
        const ar=lang==='ar'
        const action=ar?'اقرأ تقرير الحلقة':'View report'
        const when=fullDate('2026-12-21',lang)+' · '+timeLabel('17:00',lang)
        const html=render(today,'s1',lang)
        const tag=html.match(/<[^>]*data-testid="open-latest-assessment"[^>]*>/)?.[0]
        assert.ok(tag&&tag.includes('role="button"'))
        assert.doesNotMatch(tag,/aria-label/)
        const content=html.split(tag)[1].split('role="button"')[0]
        assert.ok(content.includes(ar?'آخر تقييم':'Latest assessment'))
        assert.ok(content.includes(action)&&content.includes(when))
        assert.ok(content.includes(data.evaluations[0].notes))
        if(width>=800)assert.ok(content.includes('93%'))
        press('open-latest-assessment')
        assert.deepEqual(visits.pop(),{name:'report',id:'ev-s1-0'})
        platform.OS='android'
        render(today,'s1',lang)
        press(action+' · '+when+' · 93%')
        assert.deepEqual(visits.pop(),{name:'report',id:'ev-s1-0'})
        platform.OS='web'
      }
    } finally { width=320; platform.OS='web' }
  })

  await context.test('same first names and a nearly complete long week are clear on a phone',()=>{
    const original=data.plan
    const item=original.find(item=>item.id==='plan-s1-2026-12-23')!
    const second=data.students[1]
    data.students[1]={...second,name:'يونس عمر',nameEn:'Younes Omar'}
    data.plan=Array.from({length:30},(_,i)=>({...item,id:'item-'+i,done:i<29}))
    try {
      for(const lang of ['ar','en'] as const)for(fontScale of [1,1.5]){
        const ar=lang==='ar'
        const html=render(today,'s1',lang)
        assert.ok(html.includes(ar?'أهلًا يا يونس طارق':'Hello, Younes Tarek'))
        assert.ok(html.includes(ar?'>اقرأ تقرير الحلقة<':'>View report<'))
        assert.ok(html.includes(ar?'أنجزت 29 من 30':'29 of 30 complete'))
        assert.match(html,/width:96\.6\d+%/)
        press(ar?'الخطة كاملة':'Full plan')
        assert.deepEqual(visits.pop(),{name:'plan',id:'item-29'})
        press(ar?'تبديل الطالب، يونس طارق':'Switch student, Younes Tarek')
        assert.deepEqual(visits.pop(),{name:'family'})
      }
    } finally {
      fontScale=1
      data.students[1]=second
      data.plan=original
    }
  })

  await context.test('the plan links each lesson day once, using only this child’s published reports',()=>{
    const original=data.plan
    const current=original.find(item=>item.id==='plan-s1-2026-12-23')!
    const latest=data.evaluations[0]
    const route:Route={name:'plan'}
    data.plan=[...original,{...current,id:'another-reading'}]
    try {
      for(const lang of ['ar','en'] as const){
        const ar=lang==='ar'
        const view=(ar?'عرض الحلقة':'View lesson')+' · '+timeLabel('17:00',lang)
        const report=(ar?'عرض التقرير':'View report')+' · '+timeLabel('17:00',lang)
        const html=render(route,'s1',lang)
        assert.equal(html.split('aria-label="'+view+' · '+fullDate(current.date,lang)).length-1,1)
        assert.ok(!html.includes(timeLabel('16:00',lang)))
        press(report)
        assert.deepEqual(visits.pop(),{name:'report',id:latest.id})
        latest.published=false
        render(route,'s1',lang)
        assert.ok(!actions.has(report))
        latest.published=true
      }
      data.plan=[current]
      render(route)
      press('View lesson · 5:00 PM')
      assert.deepEqual(visits.pop(),details)
      const l=data.lessons.find(row=>row.id===first)!
      l.status='cancelled'
      render(route)
      assert.ok(!actions.has('View lesson · 5:00 PM'))
    } finally {
      data.lessons.find(row=>row.id===first)!.status='scheduled'
      latest.published=true
      data.plan=original
    }
  })

  await context.test('a stale plan, report or lesson identifies the selected sibling and offers a way back',()=>{
    for(const lang of ['ar','en'] as const){
      const ar=lang==='ar'
      for(const route of [details,{name:'report',id:'ev-s1-0'},{name:'plan',id:'plan-s1-2026-12-23'}] as const){
        const html=render(route,'s2',lang)
        assert.ok(html.includes(ar?'ليلى طارق':'Leila Tarek'))
        assert.doesNotMatch(html,/Younes|يونس|DEMO-|lesson-report|weekly-plan/)
        press(ar?'تبديل الطالب':'Switch student')
        assert.deepEqual(visits.pop(),{name:'family'})
      }
    }
  })

  await context.test('Today confirms completed work and previews only the next reading’s note',()=>{
    const original=data.plan
    const current=original.find(item=>item.id==='plan-s1-2026-12-23')!
    const next=original.find(item=>item.id==='plan-s1-2026-12-24')!
    data.plan=[{...current,done:true,note:'Finished task note'}, {...next,note:'Repeat each verse twice.'},
      {...next,studentId:'s2',id:'other-note',note:'OTHER_FAMILY'}]
    try {
      for(const lang of ['ar','en'] as const){
        const ar=lang==='ar'
        const html=render(today,'s1',lang)
        assert.ok(html.includes(ar?'أتممت ورد اليوم':'Today’s reading is complete'))
        assert.match(html,/Repeat each verse twice\./)
        assert.doesNotMatch(html,/Finished task note/)
        press(ar?'استمع':'Listen')
        assert.deepEqual(visits.pop(),{name:'learning',id:next.id,sub:'listen'})
      }
      data.plan[0].done=false
      const pending=render(today)
      assert.doesNotMatch(pending,/Today’s reading is complete|Repeat each verse twice/)
      assert.match(pending,/Finished task note/)
    } finally { data.plan=original }
  })

  await context.test('a sibling’s message and notification details remain separate on shared devices',()=>{
    data.entries.push({kind:'message',authorId:'t2',studentId:'s2',id:'newer',createdAt:at.toISOString(),
      fields:{title:'OTHER_FAMILY'}})
    render(today)
    press('Latest message')
    assert.deepEqual(visits.pop(),{name:'messages',id:'msg1'})
    const notices:Route={name:'notices'}
    render(notices)
    press('Unread')
    const list=render(notices)
    assert.match(list,/Your lesson report is ready/)
    assert.doesNotMatch(list,/This week’s plan|Your Ad-Duha plan/)
    assert.match(render({name:'family'}),/Leila Tarek.*Unread notifications · 1/s)
    actor.studentIds=['s1']
    assert.doesNotMatch(render(today),/Switch student/)
    actor.studentIds=['s2']
    for(const name of ['today','schedule','plan','reports'] as const){
      assert.match(render({name}),/Student unavailable/)
      assert.equal(actions.size,0)
    }
  })
})
