import {BillingSummary} from '../billing/Summary'
import {lessonActions} from './lessonActions'
import {advance} from '../requests/calendar'
import {ChangeDeadline} from '../requests/ChangeDeadline'
import {useClock} from '../requests/shared'
import { AttendanceAlert, MissingFamilyItem } from './Access'
import React,{useState} from 'react'
import {Linking} from 'react-native'
import {seasonDescription} from '../office/season'
import * as Clipboard from 'expo-clipboard'
import {BookOpen,CalendarClock,CalendarDays,CalendarOff,ChevronLeft,ChevronRight,ClipboardCopy,Clock3,ExternalLink,FileText,MapPin,MessageCircle,Presentation,Video} from 'lucide-react-native'
import {Button,Card,Choice,Empty,Line,NoticeBox,Row,Section,Split,Stack,Tag,Tile,Touch,Txt,c,useLayout} from '../ui'
import {pick} from '../ui/palette'
import {lessonEnd,lessonEnded,lessonStarted} from '../core/lessonTime'
import {fullDate,plusDays,timeLabel,weekday} from '../core/time'
import type {Lesson,T} from '../core/types'
import {LessonCalendar} from '../reminders'
import {canView} from '../reminders/model'
import {attendance,display,lessonAgenda,lessonName,studentInfo,validClassLink,type FamilyProps} from './model'
import {canAskInstructor,familyDay,instructor,lessonReading,scheduleKind} from './studyData'
import {useFamilyView} from './useFamilyView'

function sessionState(l:Lesson,info:ReturnType<typeof studentInfo>,t:T,detail=false){
 const training=l.activity==='football'
 const scheduled=l.status==='scheduled'&&!info.approved.has(l.id)
 const active=scheduled&&lessonEnd(l)>info.stamp
 const before=active&&!lessonStarted(l,info.stamp)
 const termHold=active?info.termHold(l):undefined
 const held=active&&l.activity==='online'&&!!(termHold||info.hold||info.feeHold)
 let label=info.lessonState(l)
 if(termHold==='paused')label=t('الاشتراك موقوف مؤقتًا','Subscription paused')
 else if(termHold==='stopped')label=t('التجديد متوقف','Renewal stopped')
 else if(termHold==='expired')label=t('انتهى الاشتراك','Subscription ended')
 else if(held)label=t('الرابط موقوف','Link paused')
 else if(active&&!before)label=t(training?'جارٍ الآن':'جارية الآن',detail?'Live':'In progress')
 else if(scheduled&&!active)label=t('مرّ الموعد','Past')
 else if(training&&l.status==='cancelled')label=t('أُلغي','Cancelled')
 else if(training&&scheduled)label=t('مجدول','Scheduled')
 else if(training&&l.status==='complete'&&!info.approved.has(l.id))label=t('انتهى','Completed')
 return {label,active,before,termHold,held}
}

const scheduleWeek=(date:string)=>plusDays(date,-((weekday(date)+1)%7))

export function Schedule(p:FamilyProps){
 const {t,lang,go}=p
 const {compact,ar,dir,width,fontScale}=useLayout()
 const now=useClock()
 const [{view,week,limit},change]=useFamilyView(p,'schedule',{view:'upcoming',limit:12})
 if(!canView(p,p.student.id))return <Empty title={t('حساب الطالب غير متاح','Student unavailable')}/>
 const info=studentInfo(p,now),{lessons,reports,approved,scheduled}=info
 const assessments=new Map(reports.map(r=>[r.lessonId,r]))
 const kind=scheduleKind(lessons,p.student.activity)
 const training=kind==='football',mixed=kind==='mixed'
 const current=scheduleWeek(now.date)
 const first=week??current,last=plusDays(first,6)
 const selectWeek=(week?:string)=>change({week,limit:12})
 const past=lessons.filter(l=>l.status==='complete'||(l.status==='scheduled'&&lessonEnded(l,info.stamp))).reverse()
 const rows=view==='week'?lessons.filter(l=>l.date>=first&&l.date<=last):view==='past'?past:view==='changes'?lessons.filter(l=>{
   const attendance=assessments.get(l.id)?.attendance
   return l.status==='cancelled'||approved.has(l.id)||attendance==='absent'||attendance==='excused'
 }).reverse():scheduled
 const missed=reports.some(r=>r.attendance==='absent')
 const other=view==='week'&&!rows.length?(lessons.find(l=>l.date>last)??lessons.at(-1)):undefined
 const jump=other&&scheduleWeek(other.date)
 const offerTimes=!lessons.length||view==='upcoming'&&!rows.length
 const available=training?t('مواعيد المدرب المتاحة','Coach availability'):mixed?t('المواعيد المتاحة','Available times'):t('مواعيد المعلّم المتاحة','Teacher availability')
 const choices=[['upcoming',t('القادمة','Upcoming')],['week',t('الأسبوع','Week')],['past',t('السابقة','Past')],['changes',t('الغياب والإلغاء',missed?'Missed or cancelled':'Excused or cancelled')]] as const
 const Prev=ar?ChevronRight:ChevronLeft,Next=ar?ChevronLeft:ChevronRight
 const small=width/Math.max(1,fontScale)<370
 return <Split at={900} ratio={1.75}><Stack>
  <Card>
   <Section title={training?t('جدول التمارين','Training calendar'):mixed?t('جدول المواعيد','Session calendar'):t('جدول الحلقات','Lesson calendar')} subtitle={display(p.student,lang)+' · '+t('كل المواعيد بتوقيت القاهرة','All times are in Cairo time')}/>
   <Row wrap gap={8} style={{alignItems:'stretch'}}>{choices.map(([k,l])=><Choice key={k} label={l} selected={view===k}
    style={width<620?{flexBasis:'46%',flexGrow:1,paddingHorizontal:6}:undefined} onPress={()=>change({view:k,limit:12})}/>)}</Row>
   {view==='week'&&<Stack gap={4}>
     <Txt align="center" weight="bold">{fullDate(first,lang)+'  –  '+fullDate(last,lang)}</Txt>
     <Row wrap style={{justifyContent:'space-between'}} gap={4}>
      <Button compact label={t('السابق','Previous')} variant="text" icon={Prev} onPress={()=>selectWeek(plusDays(first,-7))}/>
      {!small&&<Button compact label={t('الحالي','This week')} variant="soft" disabled={first===current} onPress={()=>selectWeek()}/>}
      <Button compact label={t('التالي','Next')} variant="text" trailing={Next} onPress={()=>selectWeek(plusDays(first,7))}/>
     </Row>
     {small&&first!==current&&<Button compact label={t('الأسبوع الحالي','This week')} variant="soft" onPress={()=>selectWeek()}/>}
   </Stack>}
   <Stack gap={4}>{rows.slice(0,limit).map((l,i)=>{
    const assessment=assessments.get(l.id)
    const state=sessionState(l,info,t)
    const label=assessment&&!state.held&&l.status!=='cancelled'?attendance(assessment,t):state.label
    const isToday=now.date===l.date
    const day=familyDay(l.date,lang,now.date)
    const dateLabel=(isToday?t('اليوم · ','Today · '):'')+day
    return <React.Fragment key={l.id}>{i>0&&<Line/>}
     <Touch accessibilityLabel={(l.activity==='football'?t('تمرين · ','Training · '):'')+dateLabel+' · '+timeLabel(l.time,lang)+' · '+label} onPress={()=>go('lesson',{id:l.id})}
      accessibilityHint={l.activity==='football'?t('فتح تفاصيل التمرين','Open training details'):t('فتح تفاصيل الحلقة','Open lesson details')}
      style={{flexDirection:dir,gap:compact?10:14,alignItems:'center',minHeight:90,paddingVertical:12,borderRadius:12}} hoverStyle={{backgroundColor:c.pale}}>
      <Stack gap={1} style={{alignItems:'center',backgroundColor:isToday?pick('#E1EDFF','#1D3555'):c.pale,
       [ar?'borderRightWidth':'borderLeftWidth']:isToday?3:0,borderColor:c.primary,minWidth:compact?75:94,maxWidth:'43%',paddingHorizontal:compact?6:13,paddingVertical:9,borderRadius:14}}>
       <Txt color={c.forest} weight="bold" size={compact?16:18} align="center">{timeLabel(l.time,lang)}</Txt>
       <Txt size={13} color={c.muted} align="center">{l.duration+t(' دقيقة',' min')}</Txt>
       <Row gap={2} style={{maxWidth:'100%'}}><Txt size={14} weight="bold" color={c.primary}>{t('التفاصيل','Details')}</Txt>
        <Next color={c.primary} size={15}/></Row>
      </Stack>
      <Stack gap={3} style={{flex:1}}>
       <Txt size={17} weight="bold" color={isToday?c.primary:c.ink}>{width<380?
        (isToday?t('اليوم','Today'):day.split(/[ ،]/)[0])+'\n'+fullDate(l.date,lang):dateLabel}</Txt>
       <Txt size={14} color={c.muted}>{lessonName(l,lang)+(compact?'\n':' · ')+instructor(l,info.teacherName(l),t)}</Txt>
       <Row wrap gap={5}><Txt size={14} weight="medium" color={state.held?c.muted:l.status==='cancelled'||assessment?.attendance==='absent'?c.danger:c.blue}>{label}</Txt>
        {assessment&&<Txt size={13} color={c.muted}>{t('· تقرير متاح','· Report ready')}</Txt>}</Row>
      </Stack>
     </Touch>
    </React.Fragment>
   })}</Stack>
   {!rows.length&&<Empty title={view==='changes'?t('لا يوجد غياب أو اعتذار أو إلغاء','No absences, excuses or cancellations'):
     view==='upcoming'?(training?t('لا يوجد تمرين قادم','No upcoming training'):mixed?t('لا توجد مواعيد قادمة','No upcoming sessions'):t('لا توجد حلقة قادمة','No upcoming lessons')):
     view==='week'?t('لا توجد مواعيد هذا الأسبوع','No sessions this week'):t('لا توجد مواعيد سابقة','No past sessions')}
     action={offerTimes?<Button icon={CalendarDays} label={available} onPress={()=>go('availability')}/>:
       jump&&jump!==current?<Button compact variant="soft" label={t('عرض أسبوع ','View week of ')+fullDate(jump,lang)} onPress={()=>selectWeek(jump)}/>:undefined}/>}
   {rows.length>limit&&<Button variant="outline" label={t('عرض المزيد','Show more')} onPress={()=>change({limit:limit+12})}/>}
  </Card>
 </Stack><Stack>
  <Card gap={5}>
   <Section title={kind==='lessons'?t('إدارة المواعيد','Manage lessons'):t('إدارة المواعيد','Manage sessions')}/>
   <Tile icon={CalendarClock} title={t('تغيير الموعد','Reschedule')} onPress={()=>go('change')}/>
   <Line/><Tile icon={CalendarOff} title={training?t('اعتذار عن تمرين','Excuse an absence'):mixed?t('اعتذار عن موعد','Excuse an absence'):t('اعتذار عن حلقة','Excuse an absence')} onPress={()=>go('excuse')}/>
   {!offerTimes&&<><Line/><Tile icon={CalendarDays} title={available} onPress={()=>go('availability')}/></>}
   <Line/><Tile icon={FileText} title={t('متابعة طلباتي','Track my requests')} onPress={()=>go('request',{sub:'schedule'})}/>
  </Card>
  <Button variant="text" label={training?t('نظام التمارين والتأجيل','Training and rescheduling rules'):mixed?t('نظام المواعيد والتأجيل','Scheduling rules'):t('نظام الحلقات والتأجيل','Lesson and rescheduling rules')} onPress={()=>go('rules')}/>
 </Stack></Split>
}

function Meeting({p,l}:{p:FamilyProps;l:Lesson}){
 const {t,demo,go,toast}=p
 const [selected,setTarget]=useState(''),[error,setError]=useState('')
 const links=Array.from(new Set([l.meetingUrl,l.browserUrl].filter((v):v is string=>!!v&&validClassLink(v))))
 // A teacher can replace the link while the family is reviewing it.
 const target=links.includes(selected)?selected:''
 const open=async()=>{
  if(!links.includes(target)||demo)return
  setError('')
  try{await Linking.openURL(target);setTarget('')}
  catch{setError(t('لم نتمكن من فتح الرابط. جرّب المتصفح أو تواصل مع المعلّم.','Unable to open the meeting. Try the browser or contact the teacher.'))}
 }
 const copy=async()=>{
   try{
    if(!l.meetingId||!await Clipboard.setStringAsync(l.meetingId))throw new Error()
    setError('');toast(t('تم نسخ رقم الاجتماع','Meeting ID copied'))
   }catch{setError(t('حدّد رقم الاجتماع وانسخه يدويًا.','Select the meeting ID and copy it manually.'))}
 }
 if(l.activity!=='online')return <Row><MapPin color={c.primary}/><Txt weight="bold">{l.location||t('اسأل الإدارة عن المقر','Ask the office about the location')}</Txt></Row>
 if(demo)return <Stack gap={12}>
  <NoticeBox text={t('هذه حلقة تجريبية على جهازك. تقدر تستخدم المصحف والسبورة من غير اتصال بمعلّم.','Practice on this device with the Quran and whiteboard. No teacher will be called.')}/>
  <Button label={t('ادخل الحلقة التجريبية','Enter practice lesson')} icon={Presentation} onPress={()=>go('learning',{sub:'board'})}/>
 </Stack>
 return <Stack gap={12}>
  {links.length===0?<NoticeBox text={l.meetingId?
    t('لم يُضف رابط الحلقة بعد. استخدم رقم الاجتماع أدناه أو اسأل الإدارة.','No link yet. Use the meeting ID below or ask the office.'):
    t('لم يُضف رابط الحلقة بعد. اسأل الإدارة عن الرابط.','No meeting link yet. Ask the office for the link.')}/>:
   !target?links.map((url,i)=><Button key={url} icon={i?ExternalLink:Video} variant={i?'outline':'primary'} label={i?t('فتح من المتصفح','Use browser'):t('الانضمام للحلقة','Join lesson')} onPress={()=>setTarget(url)}/>):
   <Stack gap={10}>
    <Txt weight="medium">{t('هتفتح رابط الاجتماع الخارجي','You’re opening an external meeting')}</Txt>
    <Txt size={14} selectable style={{writingDirection:'ltr',textAlign:'left'}}>{target}</Txt>
    <Row wrap><Button label={t('فتح الاجتماع','Open meeting')} icon={Video} onPress={open}/><Button variant="text" label={t('إلغاء','Cancel')} onPress={()=>setTarget('')}/></Row>
   </Stack>}
  {!!l.meetingId&&<Row wrap><Txt selectable>{t('رقم الاجتماع ','Meeting ID ')+l.meetingId}</Txt>
   <Button label={t('نسخ الرقم','Copy ID')} compact variant="soft" icon={ClipboardCopy} onPress={copy}/></Row>}
  {!!error&&<NoticeBox tone="error" text={error}/>}
 </Stack>
}

export function LessonDetail(p:FamilyProps){
 const {t,lang,route,go}=p
 const now=useClock()
 const ctx=lessonAgenda(p,route.id,now)
 if(!ctx)return <MissingFamilyItem p={p} page="schedule" title={p.student.activity==='football'?t('التمرين غير متاح لهذا الطالب','Training unavailable for this student'):t('الحلقة غير متاحة لهذا الطالب','Lesson unavailable for this student')}/>
 const {lesson:l,info,r,open,excused}=ctx
 const football=l.activity==='football'
 const {label,active,before,termHold,held}=sessionState(l,info,t,true)
 const closed=advance(l,now).closed
 const {canExcuse,canChange,existing,alternative,makeup,canMakeup}=lessonActions(p,info,l,now)
 const contact=canAskInstructor(p,l)
 const reading=lessonReading(info,l)
 return <Split at={820} ratio={1.4}>
  <Stack>
   <Card>
    <Section title={lessonName(l,lang)} subtitle={display(p.student,lang)+' · '+instructor(l,info.teacherName(l),t)} action={<Tag tone={active&&!held?'green':'gray'} label={label}/>}/>
    <Stack gap={6} style={{backgroundColor:c.pale,borderRadius:16,padding:16}}>
     <Row><CalendarDays color={c.primary} size={22}/><Txt weight="bold" size={19}>{familyDay(l.date,lang,now.date)}</Txt></Row>
     <Row><Clock3 color={c.primary} size={22}/><Txt weight="medium">{timeLabel(l.time,lang)+' · '+l.duration+t(' دقيقة بتوقيت القاهرة',' min · Cairo time')}</Txt></Row>
    </Stack>
    {l.season && <NoticeBox text={seasonDescription(l,t)}/>}
    {!!l.note&&<Txt>{l.note}</Txt>}
    {termHold&&<Stack gap={8}>
     <NoticeBox text={termHold==='stopped'?
      t('هذه الحلقة بعد نهاية الاشتراك الحالي. راجع التجديد للدخول.','This lesson falls after your current term. Review renewal to join.'):
      t('دخول هذه الحلقة يحتاج إلى اشتراك نشط في يومها. تواصل مع الإدارة للمساعدة.','You need an active subscription on the lesson date. Contact the office for help.')}/>
     {!info.feeHold&&<Button label={t('إدارة الاشتراك','Manage subscription')} variant="outline" onPress={()=>go('subscriptions')}/>}
    </Stack>}
    {held&&info.hold&&<AttendanceAlert p={p}/>}
    {held&&info.feeHold&&<BillingSummary p={p} compact/>}
    {active&&!held&&<Meeting key={l.id} p={p} l={l}/>}
    {before&&!termHold&&(canExcuse||existing)&&<Stack gap={8}>
     {l.activity==='online'&&(closed||canChange)&&<ChangeDeadline lesson={l} closed={closed} excuseOnly={canExcuse}/>}
     {existing?<Button label={t('متابعة الاعتذار المرسل','Track submitted excuse')} variant="soft" icon={Clock3} onPress={()=>go('request',{id:existing.id})}/>:<>
      {canChange&&<Button testID="change-current" label={t('تغيير الموعد','Change time')} variant="soft" icon={CalendarClock} onPress={()=>go('change',{id:l.id})}/>}
      <Button testID="excuse-current" label={football?t('اعتذار عن هذا التمرين','Excuse this absence'):t('اعتذار عن هذه الحلقة','Excuse this absence')} variant={closed?'soft':'outline'} icon={CalendarOff} onPress={()=>go('excuse',{id:l.id})}/>
     </>}
    </Stack>}
    {r?<Stack gap={8}>
      <Row wrap gap={8} style={{justifyContent:'space-between'}}>
       <Txt weight="medium">{t('سجل الحضور','Attendance')}</Txt>
       <Tag label={attendance(r,t)} tone={r.attendance==='absent'?'red':r.attendance==='present'?'green':'amber'}/>
      </Row>
      <Button accent="reports" label={football?t('عرض تقرير التمرين','View training report'):t('عرض تقرير الحلقة','View lesson report')} icon={FileText} onPress={()=>go('report',{id:r.id})}/>
    </Stack>:!active&&!excused&&l.status!=='cancelled'&&<Txt color={c.muted}>{football?t('سيظهر التقرير بعد نشره من المدرب.','The report will appear when your coach publishes it.'):t('سيظهر التقرير بعد نشره من المعلّم.','The report will appear when your teacher publishes it.')}</Txt>}
    {football&&r&&l.status!=='cancelled'&&(r.attendance==='present'||r.attendance==='late')&&
     <Button variant="soft" label={t('صور التمرين','Training photos')} onPress={()=>go('reports',{sub:'photos',id:r.id})}/>}
    {(!football||contact)&&<Row wrap>
     {!football&&<Button accent="quran" style={{flexGrow:1}} variant="outline" icon={BookOpen}
      label={reading?reading.sub==='listen'?t('استمع للورد','Listen to reading'):t('افتح الورد','Open reading'):t('افتح المصحف','Read Quran')}
      onPress={()=>go('learning',reading)}/>}
     {contact&&<Button accent="messages" style={{flexGrow:1}} variant={football&&!r?'primary':'outline'} icon={MessageCircle} label={football?t('اسأل المدرب','Ask coach'):t('اسأل المعلّم','Ask teacher')} onPress={()=>go('messages',{sub:'compose',id:p.student.id})}/>}
    </Row>}
   </Card>
   {before&&!held&&<LessonCalendar {...p} lesson={l}/>}
  </Stack>
  <Stack>
   <Card gap={8}>
    <Section title={football?t('طلبات التمرين','Training requests'):t('طلبات الحلقة','Lesson requests')}/>
    {open.filter(row=>!(before&&!termHold&&row.id===existing?.id)).map(row=><Tile key={row.id} icon={Clock3} title={t('طلب بانتظار الرد','Awaiting a reply')} detail={row.message.slice(0,75)} onPress={()=>go('request',{id:row.id})}/>)}
    {makeup?.status==='approved'&&<Tile title={t('عرض التعويض المقبول','View approved makeup')} icon={CalendarDays} onPress={()=>go('request',{id:makeup.id})}/>}
    {canMakeup&&<Tile title={t('طلب تعويض','Ask for a makeup')} icon={CalendarDays} onPress={()=>go('change',{id:l.id,sub:'makeup'})}/>}
    <Tile accent="messages" icon={MessageCircle} title={t('اسأل الإدارة','Ask the office')} onPress={()=>go('request',{sub:'support',id:l.id})}/>
   </Card>
   {alternative&&<Card gap={8}>
    <Section title={t('حلقات أخرى','Other lessons')}/>
    <Tile title={t('تغيير حلقة أخرى','Change another lesson')} detail={t('أول حلقة متاحة للتغيير','First lesson you can change')+' · '+familyDay(alternative.date,lang,now.date)+' · '+timeLabel(alternative.time,lang)} icon={CalendarClock} onPress={()=>go('change',{id:alternative.id})}/>
   </Card>}
   <Button variant="text" label={football?t('الرجوع لكل المواعيد','All scheduled sessions'):t('الرجوع لكل المواعيد','All scheduled lessons')} onPress={()=>go('schedule')}/>
  </Stack>
 </Split>
}
