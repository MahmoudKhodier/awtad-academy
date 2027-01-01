import { AttendanceAlert } from './Access'
import {BillingSummary} from '../billing/Summary'
import type {LessonTermHold} from '../billing/access'
import React from 'react'
import {Platform,View} from 'react-native'
import {ArrowLeft,ArrowRight,BookOpen,CalendarClock,CalendarDays,Camera,Check,ChevronLeft,ChevronRight,ChevronDown,Clock3,Files,FileText,Gamepad2,Headphones,MapPin,MessageCircle,NotebookPen,Video} from 'lucide-react-native'
import {Button,Card,Empty,Line,Row,Section,Split,Stack,Tag,Tile,Touch,Txt,c,useLayout} from '../ui'
import {pick,accents} from '../ui/palette'
import {FamilyShortcuts} from './FamilyShortcuts'
import {LessonArt,Lantern} from '../ui/Art'
import {Illustration} from '../catalog/Illustration'
import {clockAt,dayLabel,fullDate,timeLabel,today} from '../core/time'
import {lessonStarted} from '../core/lessonTime'
import {canView} from '../reminders/model'
import {useClock} from '../requests/shared'
import type {Lesson,PlanItem} from '../core/types'
import {attendance,display,lessonName,passageTitle,planLabel,score,studentInfo,validClassLink,verseRange,type FamilyProps} from './model'
import {Avatar} from './Avatar'
import {canAskInstructor,familyDay,instructor,lessonReading,readingWeeks,reportHomework,scheduleKind} from './studyData'
import {familyMembers} from './profile'

export function StudentWelcome({p,date=today()}:{p:FamilyProps;date?:string}){
 const {t,lang,student,go,demo}=p
 const {compact,width,dir,fontScale}=useLayout()
 const siblings=familyMembers(p).students.filter(s=>s.id!==student.id)
 const full=display(student,lang).trim()
 const first=full.split(/\s+/)[0]
 const sameName=siblings.some(s=>display(s,lang).trim().split(/\s+/)[0].toLowerCase()===first.toLowerCase())
 const name=sameName?full:first
 const action=siblings.length?t('تبديل الطالب','Switch student'):t('حساب الأسرة','Family')
 const stack=width/Math.max(1,fontScale)<300||sameName&&compact
 return <Row gap={stack?5:10} style={stack?{flexDirection:'column',alignItems:'stretch'}:{justifyContent:'space-between'}}>
   <Stack gap={0} style={stack?undefined:{flex:1}}>
    <Txt heading size={width<355?22:compact?25:32} color={c.forest} weight="bold">{t('أهلًا يا '+name,'Hello, '+name)}</Txt>
    <Txt size={width<355?13:compact?14:16} color={c.muted}>{dayLabel(date,lang)}</Txt>
   </Stack>
   <Touch onPress={()=>go('family')} accessibilityLabel={action+t('، ',', ')+name}
    style={{backgroundColor:c.white,borderRadius:50,borderColor:c.line,borderWidth:1,padding:width<355?4:5,minHeight:44,alignItems:'center',justifyContent:'center',flexDirection:dir,gap:width<355?4:6,maxWidth:stack?'100%':'49%'}} hoverStyle={{borderColor:c.primary}}>
    <Avatar student={student} demo={demo} size={width<355?28:compact?36:44}/>
    <Txt size={compact?13:15} color={c.forest} weight="medium">{action}</Txt>
    <ChevronDown size={width<355?15:18} color={c.muted} style={{marginHorizontal:width<355?0:4}}/>
   </Touch>
 </Row>
}

function SubscriptionNotice({p,lesson,reason}:{p:FamilyProps;lesson:Lesson;reason:LessonTermHold}){
 const {t,lang,go}=p
 const status=reason==='paused'?t('الاشتراك موقوف مؤقتًا','Subscription paused'):
  reason==='stopped'?t('التجديد متوقف','Renewal stopped'):t('انتهى الاشتراك','Subscription ended')
 return <Row wrap gap={8} testID="lesson-term-hold" style={{backgroundColor:c.cream,padding:12,borderRadius:16}}>
  <Stack gap={2} style={{flexGrow:1,flexBasis:210}}>
   <Txt weight="bold" color={c.amber}>{t('الرابط موقوف','Link paused')+' · '+status}</Txt>
   <Txt size={14}>{dayLabel(lesson.date,lang)+' · '+timeLabel(lesson.time,lang)+t(' بتوقيت القاهرة',' Cairo time')}</Txt>
  </Stack>
  <Button compact accent="money" label={t('إدارة الاشتراك','Manage subscription')} onPress={()=>go('subscriptions')}/>
 </Row>
}

export function LessonHero({p,lesson,info=studentInfo(p)}:{p:FamilyProps;lesson:Lesson;info?:ReturnType<typeof studentInfo>}){
 const {t,lang,go,data}=p
 const {ar,wide,dir,width,fontScale}=useLayout()
 const tiny=width<355
 const scaled=fontScale>1.12
 const football=lesson.activity==='football'
 const teacher=instructor(lesson,display(data.people.find(x=>x.id===lesson.teacherId),lang),t)
 const online=lesson.activity==='online'
 const termHold=info.termHold(lesson)
 const held=online&&!!(info.hold||info.feeHold||termHold)
 const active=!held&&lessonStarted(lesson,info.stamp)
 const join=active&&online&&(p.demo||validClassLink(lesson.meetingUrl)||validClassLink(lesson.browserUrl))
 const heading=football
  ?active?t('تمرينك الآن','Training now'):t('التمرين القادم','Next training')
  :active?t('حلقتك الآن','In progress'):t('الحلقة القادمة','Next lesson')
 const Mark=lesson.activity==='online'?Video:MapPin
 const arrow=ar?ArrowLeft:ArrowRight
 const action=football?t('تفاصيل التمرين','Training details'):join?t('دخول الحلقة','Join lesson'):t('تفاصيل الحلقة','Lesson details')
 const details=football?t('فتح تفاصيل التمرين','Open training details'):t('فتح تفاصيل الحلقة','Open lesson details')
 const today=clockAt(new Date(info.stamp)).date
 const mainTime=familyDay(lesson.date,lang,today,true)
 const todayLabel=tiny&&!active&&!held&&lesson.date===today
 const time=timeLabel(lesson.time,lang).replace(' ','\u00a0')
 const duration=lesson.duration+t(' دقيقة',' min')
 const minHeight=wide?218:tiny?157:181
 const content=<>
  {football?<View pointerEvents="none" style={{position:'absolute',[ar?'left':'right']:0,width:scaled?'40%':'44%',top:0,bottom:0,alignItems:'center',justifyContent:'center'}}>
   <View style={{transform:[{scale:width<500?Math.min(1.6,width/280):wide?1.25:1}]}}>
    <Illustration activity="football" small={width<500}/>
   </View>
  </View>:<LessonArt/>}
  <Stack gap={wide?8:tiny?4:5} style={{paddingVertical:wide?17:tiny?6:11,[ar?'paddingRight':'paddingLeft']:wide?32:tiny?14:18,width:wide?'55%':scaled?'60%':tiny?'57%':'55%',alignSelf:ar?'flex-end':'flex-start'}}>
   <Row gap={6} wrap>
    <Row gap={6}><View style={{backgroundColor:active?'#72E4A7':c.gold,width:7,height:7,borderRadius:10}}/>
     <Txt size={wide?16:tiny?13:14} color="#FFD992" weight="medium">{held?t('الرابط موقوف','Link paused'):todayLabel?football?t('تمرين اليوم','Training today'):t('حلقة اليوم','Today’s lesson'):heading}</Txt>
    </Row>
    {!wide&&<Txt color="#DBE8FF" size={tiny?12:13}>{'·  '+duration}</Txt>}
   </Row>
   <Stack gap={tiny?0:1}>
    <Row wrap gap={wide?12:6} style={{columnGap:wide?12:6,rowGap:0}}>
     {!todayLabel&&<Txt color={c.onNav} weight="bold" size={wide?32:tiny?19:ar?24:21} heading>{mainTime}</Txt>}
     <Txt color={c.onNav} weight="bold" size={wide?32:tiny?19:ar?24:21} heading>{time}</Txt>
     <Txt color="#DBE8FF" size={wide?15:tiny?12:13}>{t('بتوقيت القاهرة','Cairo time')}</Txt>
    </Row>
    <View style={wide?{flexDirection:dir,flexWrap:'wrap',alignItems:'center',columnGap:9}:{gap:1}}>
     <Txt size={wide?17:15} color="#F3F6FF" weight="medium">{lessonName(lesson,lang)}</Txt>
     <Txt size={wide?16:14} color="#D7E6FF">{t('مع ','With ')+teacher}</Txt>
    </View>
   </Stack>
   <Row style={{flexDirection:dir}}>
    <Touch accessibilityLabel={join?action:details} accessibilityHint={join?details:undefined} onPress={()=>go('lesson',{id:lesson.id})}
     style={{backgroundColor:held?c.onNav:'#FFD16F',minHeight:tiny?44:46,flexDirection:dir,borderRadius:14,paddingHorizontal:wide?21:tiny?10:12,paddingVertical:8,alignItems:'center',justifyContent:'center',gap:7,flexShrink:1}} hoverStyle={{backgroundColor:'#FFD180'}}>
     <Mark color={c.nav} size={tiny?17:19}/><Txt weight="bold" color={c.nav} align="center" size={wide?16:14}>{action}</Txt>
     {wide&&React.createElement(arrow,{size:19,color:c.nav})}
    </Touch>
    {wide&&<Row gap={5}><Clock3 color="#DBE6FC" size={16}/><Txt color="#DBE6FC" size={14}>{duration}</Txt></Row>}
   </Row>
  </Stack>
 </>
 return <View style={{backgroundColor:c.nav,borderRadius:wide?26:22,overflow:'hidden',justifyContent:'center',minHeight}} testID="next-lesson">
  {held?<View style={{minHeight,justifyContent:'center'}}>{content}</View>:content}
  {online&&info.feeHold&&<Row wrap gap={8} testID="lesson-payment-hold"
   style={{backgroundColor:c.cream,paddingHorizontal:wide?24:12,paddingVertical:8,justifyContent:'space-between'}}>
   <Txt size={wide?16:14} weight="bold" color={c.amber}>{t('رسوم غير مسدّدة','Unpaid fees')}</Txt>
   <Button compact accent="money" label={t('تفاصيل الدفع','Payment details')} onPress={()=>go('payments')}/>
  </Row>}
  {online&&info.hold&&<AttendanceAlert p={p}/>}
  {termHold&&<SubscriptionNotice p={p} lesson={lesson} reason={termHold}/>}
 </View>
}

export function TrainingInfo({p,lesson}:{p:FamilyProps;lesson?:Lesson}){
 const {t,student,go}=p
 return <Card gap={12}>
  {lesson?<Stack gap={4}>
   <Section title={t('مكان التمرين','Training location')}/>
   <Row><MapPin color={c.primary} size={20}/><Txt natural selectable>{lesson.location||t('لم يُحدّد المكان بعد','Location to be confirmed')}</Txt></Row>
  </Stack>:<Section title={t('متابعة التمارين','Training updates')}/>}
  <Row wrap gap={8}>
   {canAskInstructor(p,lesson)?<Button accent="messages" style={{flexGrow:1}} icon={MessageCircle} label={t('اسأل المدرب','Ask coach')} onPress={()=>go('messages',{sub:'compose',id:student.id})}/>:
    <Button accent="messages" style={{flexGrow:1}} icon={MessageCircle} label={t('اسأل الإدارة','Ask the office')} onPress={()=>go('request',{sub:'support',id:lesson?.id})}/>}
   <Button accent="reports" style={{flexGrow:1}} variant="soft" icon={FileText} label={t('عرض التقارير','View reports')} onPress={()=>go('reports')}/>
   <Button style={{flexGrow:1}} variant="outline" icon={Camera} label={t('صور التمارين','Training photos')} onPress={()=>go('reports',{sub:'photos'})}/>
  </Row>
 </Card>
}

export function WeekProgress({p,rows}:{p:FamilyProps;rows:PlanItem[]}){
 const {t}=p
 const {dir,width}=useLayout()
 const done=rows.filter(x=>x.done).length
 if(!rows.length)return null
 return <Stack gap={width<355?4:7}>
  <Row wrap gap={4} style={{justifyContent:'space-between'}}>
   <Txt color={c.muted} size={14} weight="medium">{t('تقدّم الأسبوع','Week progress')}</Txt>
   <Txt color={accents.plan.ink} size={14} weight="bold">{t('أنجزت '+done+' من '+rows.length,done+' of '+rows.length+' complete')}</Txt>
  </Row>
  <View style={{flexDirection:dir,gap:5}} accessibilityRole="progressbar" accessibilityLabel={t('أوراد مكتملة','Completed tasks')} accessibilityValue={{min:0,max:rows.length,now:done}}>
   {rows.length>14?<View style={{flex:1,flexDirection:dir,backgroundColor:pick('#DFE5EA','#34465A'),borderRadius:7}}>
    <View style={{height:7,borderRadius:7,width:`${done*100/rows.length}%`,backgroundColor:accents.plan.solid}}/>
   </View>:rows.map((row,n)=><View key={row.id} style={{height:7,borderRadius:7,flex:1,backgroundColor:n<done?accents.plan.solid:pick('#DFE5EA','#34465A')}}/>)}
  </View>
 </Stack>
}

export function Today(p:FamilyProps){
 const {t,lang,go,data,student}=p
 const {ar,wide,compact,width,fontScale}=useLayout()
 const now=useClock()
 if(!canView(p,student.id))return <Empty title={t('حساب الطالب غير متاح','Student unavailable')}/>
 const info=studentInfo(p,now)
 const {upcoming,scheduled,reports,task,plan,teacherName,lessonById,lessons}=info
 const next=upcoming[0],latest=reports[0],grade=latest&&score(latest)
 // Keep the upcoming order and identify any earlier date outside the term separately.
 const termHold=scheduled[0]&&info.termHold(scheduled[0])
 const football=(next?.activity??student.activity)==='football'
 const homework=football?undefined:reportHomework(info)
 const reading=task??homework
 const finishedToday=!!task&&info.current.length>0&&info.current.every(item=>item.done)
 const kind=scheduleKind(lessons,student.activity)
 const trainingReport=latest?.lessonActivity==='football'
 const latestLesson=latest&&lessonById.get(latest.lessonId)!
 const latestWhen=latestLesson&&fullDate(latestLesson.date,lang)+' · '+timeLabel(latestLesson.time,lang)
 const viewReport=trainingReport?t('اقرأ تقرير التمرين','View training report'):t('اقرأ تقرير الحلقة','View report')
 const scheduleTitle=kind==='mixed'?t('كل المواعيد','All sessions'):kind==='football'?t('مواعيد التمارين','Training schedule'):t('مواعيد الحلقات','Lesson schedule')
 const actionArrow=ar?ChevronLeft:ChevronRight
 const {weeks,initial,weekOf}=readingWeeks(plan,now.date)
 const week=weeks.get(task?weekOf(task.date):initial??'')??[]
 const short=width/Math.max(1,fontScale)<355
 const message=data.entries.filter(x=>x.kind==='message'&&x.studentId===student.id&&x.authorId!==p.actor.id).sort((a,b)=>b.createdAt.localeCompare(a.createdAt))[0]
 const subject=message?.fields.title?.trim()||message?.fields.body?.trim()||message?.fields.message?.trim()||message?.fields.text?.trim()
 const preview=subject&&subject.length>80?subject.slice(0,79)+'…':subject
 const messageAction=message?t('آخر رسالة','Latest message'):football?t('رسائل المدرب والإدارة','Messages'):t('رسائل المعلّم والإدارة','Messages')
 const pending=data.tickets.filter(x=>x.studentId===student.id&&x.submittedBy===p.actor.id&&x.status==='pending').length
 const gap=short?7:compact?10:18
 return <Stack gap={gap}>
   <StudentWelcome p={p} date={now.date}/>
   {next?.activity!=='online'&&<AttendanceAlert p={p}/>}
   {next?<LessonHero p={p} lesson={next} info={info}/>:!termHold&&<Card><Empty title={football?t('لا يوجد تمرين قادم','No upcoming training'):t('لا توجد حلقة قادمة','No upcoming lessons')} action={<Button label={t('عرض المواعيد المتاحة','View available times')} onPress={()=>go('availability')}/>}/></Card>}
   {termHold&&<SubscriptionNotice p={p} lesson={scheduled[0]} reason={termHold}/>}
   <Split at={800} gap={gap} ratio={1.18}>
    <Stack gap={gap}>
     {football&&<TrainingInfo p={p} lesson={next}/>}
     {(!football||plan.length>0)&&<Card gap={short?4:compact?7:12} testID="daily-reading" style={compact?{paddingHorizontal:short?12:16,paddingTop:short?2:4,paddingBottom:short?9:12}:{paddingTop:13,paddingBottom:18}}>
      <Row wrap gap={4} style={{justifyContent:'space-between'}}>
       <Txt heading weight="bold" size={short?18:20}>{homework?t('ورد المعلّم','Homework'):task?.date===now.date?t('ورد اليوم','Today’s reading'):task&&task.date<now.date?t('ورد لم يكتمل','Catch up'):t('ورد الحفظ والمراجعة','Study plan')}</Txt>
       <Button compact variant="text" accent="plan" label={t('الخطة كاملة','Full plan')} trailing={actionArrow} onPress={()=>go('plan',task?{id:task.id}:undefined)}/>
      </Row>
      {finishedToday&&<Row gap={5}><Check size={17} color={c.success}/>
       <Txt size={14} weight="medium" color={c.success}>{t('أتممت ورد اليوم. أحسنت!','Today’s reading is complete. Well done!')}</Txt>
      </Row>}
      {reading?<Row gap={compact?11:16} style={compact?{paddingBottom:short?0:2}:{backgroundColor:pick('#F0F9F6','#16302E'),paddingVertical:11,paddingHorizontal:16,borderRadius:17}}>
       <Lantern size={short?47:compact?54:72}/>
       <Stack gap={1} style={{flex:1}}>
        <Row gap={7} wrap>
         <Txt color={c.forest} size={wide?24:short?19:21} weight="bold">{passageTitle(reading.passage,lang)}</Txt>
         <Tag label={planLabel(reading.kind,t)}/>
        </Row>
        <Txt size={15} color={c.muted}>{verseRange(reading.passage,t)+(task&&task.date!==now.date?' · '+familyDay(task.date,lang,now.date,true):'')}</Txt>
        {homework&&<Txt size={14} color={c.muted}>{t('من تقرير ','From report · ')+fullDate(homework.lesson.date,lang)}</Txt>}
       </Stack>
      </Row>:<Row>{!!plan.length&&<Check color={c.primary}/>}<Txt>{plan.length?t('أتممت كل أورادك. أحسنت!','You finished your plan. Well done!'):t('سيظهر وردك عندما يحدده المعلم.','Your teacher will add study tasks here.')}</Txt></Row>}
      {!!task?.note?.trim()&&<Txt natural size={15} lines={2}>{task.note.trim()}</Txt>}
      <Row gap={short?6:9} wrap>
       {task?.kind==='listen'&&<Button compact={compact} testID="listen-today" accent="listen" icon={Headphones} label={t('استمع','Listen')}
        onPress={()=>go('learning',{id:task.id,sub:'listen'})} style={{flexGrow:1,paddingHorizontal:compact?8:15,flexBasis:width/Math.max(1,fontScale)<375?'100%':undefined}}/>}
       <Button compact={short||task?.kind==='listen'&&compact} accent="quran" icon={BookOpen} variant={task?.kind==='listen'?'soft':'primary'}
        label={t('افتح المصحف','Read Quran')} onPress={()=>go('learning',homework?lessonReading(info,homework.lesson):{id:task?.id})} style={{flexGrow:1,paddingHorizontal:short?9:15}}/>
       <Button compact={short||task?.kind==='listen'&&compact} accent="games" icon={Gamepad2} label={t('العب','Play')} onPress={()=>go('learning',{id:task?.id,sub:'games'})} style={{flexGrow:1,paddingHorizontal:short?9:15}}/>
      </Row>
      <WeekProgress p={p} rows={week}/>
     </Card>}
     {width<800&&<FamilyShortcuts p={p} grade={grade} hasReport={!!latest}/>}
     {latest&&<Card gap={5} testID="latest-assessment" style={{paddingTop:compact?7:12}}>
       <Touch testID="open-latest-assessment"
        accessibilityLabel={Platform.OS==='web'?undefined:viewReport+' · '+latestWhen+(grade!==undefined?' · '+grade+'%':'')}
        onPress={()=>go('report',{id:latest.id})} style={{minHeight:44,justifyContent:'center',borderRadius:10,gap:4}} hoverStyle={{backgroundColor:c.pale}}>
        <Row wrap gap={6} style={{justifyContent:'space-between'}}>
         <Txt heading weight="bold" color={accents.reports.ink} size={compact?18:20}>{trainingReport?t('آخر تقرير تمرين','Latest training report'):t('آخر تقييم','Latest assessment')}</Txt>
         <Row gap={3} style={{maxWidth:'100%'}}>
          <Txt size={14} color={accents.reports.solid} weight="bold">{viewReport}</Txt>
          {React.createElement(actionArrow,{size:18,color:accents.reports.solid})}
         </Row>
        </Row>
        <Row wrap gap={7}>
          <Txt size={13} color={c.muted}>{latestWhen}</Txt>
          {latest.attendance!=='present'&&<Tag label={attendance(latest,t)} tone={latest.attendance==='absent'?'red':'amber'}/>}
          {grade!==undefined&&width>=800&&<Tag label={grade+'%'}/>}
        </Row>
        {!!latest.notes.trim()&&<Txt natural lines={compact?3:undefined}>{latest.notes}</Txt>}
       </Touch>
     </Card>}
    </Stack>
    <Stack gap={gap}>
     {(!football||p.data.subscriptions.some(s=>s.studentId===student.id&&s.activity==='online'))&&<BillingSummary p={p} compact/>}
     <Card gap={7}>
      <Section title={t('متابعة الأسرة','Family updates')}/>
      <Tile accent="lessons" icon={CalendarClock} title={scheduleTitle} detail={t('اعتذار أو تغيير الموعد','Excuse or reschedule')} onPress={()=>go('schedule')}/>
      <Line/>
      <Tile icon={MessageCircle} accent="messages" title={messageAction}
       detail={message?preview||t('افتح الرسالة','Open message'):football?t('اسأل عن التمرين','Ask about training'):t('اسأل عن الورد أو الحلقة','Ask about your lesson')}
       onPress={()=>go('messages',message?{id:message.id}:undefined)}/>
      <Line/>
      <Tile icon={Files} accent="lessons" title={t('طلباتي','My requests')} detail={pending?t(pending+' بانتظار الرد',pending+' awaiting review'):t('الطلبات والردود السابقة','Requests and replies')} onPress={()=>go('request')}/>
      {(!football||data.entries.some(e=>e.kind==='shared'&&e.studentId===student.id))&&<>
       <Line/>
       <Tile icon={NotebookPen} accent="quran" title={t('المهام والكتب','Tasks and books')} onPress={()=>go('messages',{sub:'assignments',id:student.id})}/>
      </>}
     </Card>
     {upcoming.length>1&&<Card gap={8}>
      <Section title={football?t('بعد التمرين القادم','Coming up'):t('بعد الحلقة القادمة','Coming up')}/>
      {upcoming.slice(1,3).map(l=><Tile key={l.id} accent="lessons" icon={CalendarDays} title={familyDay(l.date,lang,now.date)} detail={timeLabel(l.time,lang)+' · '+(kind==='mixed'?lessonName(l,lang)+' · ':'')+instructor(l,teacherName(l),t)} onPress={()=>go('lesson',{id:l.id})}/>)}
     </Card>}
    </Stack>
   </Split>
 </Stack>
}
