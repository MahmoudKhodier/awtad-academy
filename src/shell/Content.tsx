import React,{useState,useMemo} from 'react'
import {BookOpen,CalendarClock} from 'lucide-react-native'
import {Card,Empty,Button,Stack,Section,Tile,Line,Field,NoticeBox,useLayout} from '../ui'
import type {ScreenProps,Role,Route} from '../core/types'
import {normalize,clockAt,uid,plusDays,timeLabel,dayLabel} from '../core/time'
import {publicPages} from '../core/navigation'
import {baseUrl} from '../core/client'
import type {Session} from '../core/session'
import {Today} from '../family/Today'
import {Schedule,LessonDetail} from '../family/Schedule'
import {Account} from '../family/Account'
import {Study} from '../family/Study'
import {display,studentInfo} from '../family/model'
import {CatalogScreen} from '../catalog'
import {GuardianSettings} from '../guardians'
import {RequirementsScreen} from '../requirements'
import {IntegrationCentre,ZoomReview} from '../integrations'
import {Activate,Onboarding} from '../onboarding'
import {FamilyRequests} from '../requests'
import {TeacherScreen} from '../teacher'
import {OfficeScreen} from '../office'
import {facultyOpening} from '../office/placement'
import {readingTarget} from './readingTarget'
import {FacultyScreen} from '../faculty'
import {FinanceScreen} from '../finance'
import {TrainingAlbum} from '../community/TrainingAlbum'
import {albumRoute} from '../community/training'
import {CommunityScreen} from '../community'
import {LearningScreen,type LearningTab,type LearningProgress} from '../learning'
import {Welcome,Login} from './Welcome'
import {Services} from './Services'

interface Page extends ScreenProps{
 routeCurrent:()=>boolean
 session:Session;reset:(route:Route)=>void;signOut:()=>void;scrollTop:()=>void;
 onLearningTab?:(tab:LearningTab)=>void
 share:(image:string,id:string)=>void;boardImage?:string;onBoardConsumed:()=>void
}
function Learn(p:Page){
 const {actor,student,lang,go,data,t,route,back,save}=p
 const [query,setQuery]=useState('')
 const family=actor.role==='parent'
 const pupil=family?student:data.students.find(x=>x.id===route.id&&x.teacherId===actor.id&&actor.studentIds.includes(x.id))
 const visible=useMemo(()=>data.students.filter(x=>x.teacherId===actor.id&&actor.studentIds.includes(x.id)&&normalize(x.name+' '+x.nameEn+' '+x.code).includes(normalize(query))),[actor,data,query])
 const info=useMemo(()=>pupil?studentInfo({...p,student:pupil}):undefined,[pupil,data,lang])
 if(!pupil||!info){
  if(!family)return <Card><Section title={t('اختر طالبًا للمصحف','Choose a student')}/>
   <Field label={t('اسم الطالب أو الرمز','Student name or code')} value={query} onChangeText={setQuery}/>
   {visible.map(v=><Tile key={v.id} icon={BookOpen} title={display(v,lang)} detail={v.level} onPress={()=>go('learning',{id:v.id,sub:route.sub,game:route.game})}/>)}
   {!visible.length&&<Empty title={t('لا يوجد طلاب مطابقون','No matching students')}/>}
  </Card>
  return <Empty title={t('اختر طالبًا من الأسرة','Select a student in Family')} action={<Button label={t('حساب الأسرة','Family')} onPress={()=>go('family')}/>}/>
 }
 const {requested,assessment,missing}=readingTarget(route,family,pupil.id,info.plan,info.reports)
 if(missing)return <Card><Empty title={t('الورد ده مش متاح للطالب المختار','Reading unavailable for this student')}
    detail={t('راجع خطة الورد أو اختَر الطالب المرتبط بالحصة.','Check the study plan or choose the student for this lesson.')}
    action={<Stack gap={8}><Button label={t('خطة الورد','Study plan')} icon={BookOpen} onPress={()=>go('plan')}/>
      <Button label={t('تبديل الطالب','Switch student')} variant="outline" onPress={()=>go('family')}/></Stack>}/></Card>
 const homework=assessment??info.reports.find(r=>r.assignment||r.review)
 const assigned=assessment?(route.sub==='review'?assessment.review:assessment.assignment):requested?.passage??info.task?.passage??homework?.assignment??homework?.review
 const tab=route.sub&&['mushaf','link','games','board'].includes(route.sub)?route.sub as LearningTab:'mushaf'
 const markHistory=info.reports.slice().reverse().flatMap(x=>x.marks?.length&&info.lessonById.get(x.lessonId)?.status!=='cancelled'
   ?[{date:info.lessonById.get(x.lessonId)!.date,marks:x.marks}]:[])
 const marks=markHistory.flatMap(x=>x.marks)
 const log=async(event:LearningProgress)=>{
   if(!family||!actor.studentIds.includes(pupil.id))return
   const record={id:uid('study'),studentId:pupil.id,createdAt:new Date().toISOString(),type:event.type,label:event.label,
    ...(Number.isFinite(event.score)?{score:Math.min(100,Math.max(0,Math.round(event.score!)))}:{})}
   await save([{collection:'progress',record}])
 }
 return <LearningScreen lang={lang} initialGame={route.game} studentName={display(pupil,lang)} studentId={JSON.stringify([p.demo?'demo':baseUrl,actor.role,actor.id,pupil.id])}
   homework={homework ? {assignment:homework.assignment,review:homework.review} : undefined}
   assignment={assigned} openAssignment={!!(requested||assessment)} teacherMarks={marks} markHistory={markHistory} initialTab={tab} onBack={back}
   openListening={family&&!assessment&&requested?.kind==='listen'&&requested.studentId===pupil.id&&route.sub==='listen'}
   planTask={family&&requested&&!assessment&&!requested.done&&requested.studentId===pupil.id
     ?{kind:requested.kind,open:()=>go('plan',{id:requested.id})}:undefined}
   onScrollTop={p.scrollTop} onTabChange={p.onLearningTab} onProgress={family?log:undefined} onShareDraft={family?image=>p.share(image,pupil.id):undefined}/>
}

function Booking(p:Page){
 const {route,go,t,data,lang}=p
 const slot=data.entries.find(x=>x.kind==='slot'&&x.id===route.sub&&x.fields.active==='1')
 if(!slot||!slot.staffId)return <OfficeScreen {...p} route={{name:'schedule'}}/>
 const now=clockAt()
 const times=Array.from({length:35},(_,i)=>plusDays(now.date,i))
   .flatMap(day=>facultyOpening(p,slot.id,day,now)??[])
 return <Card>
  <Section title={t('اختيار تاريخ الحصة','Choose a lesson date')} subtitle={display(data.people.find(person=>person.id===slot.staffId),lang)}/>
  {times.length?times.map(item=><Tile key={item.date} title={dayLabel(item.date,lang)} icon={CalendarClock}
    detail={timeLabel(item.time,lang)+' · '+item.duration+t(' دقيقة',' minutes')} onPress={()=>go('createSession',{id:slot.id,sub:item.date})}/>):<Empty title={t('لا توجد مواعيد شاغرة خلال خمسة أسابيع','No openings in the next five weeks')} action={<Button label={t('عرض الجدول','View schedule')} onPress={()=>go('schedule')}/>}/>}
 </Card>
}

export function Content(p:Page){
 const {route,actor,student,session,t,go}=p
 const name=route.name
 if(actor.role==='teacher'&&name==='tools'&&route.sub==='zoomReview')return <ZoomReview {...p}/>
 if(actor.role==='manager'&&name==='tools'&&route.sub==='connections')return <IntegrationCentre {...p}/>
 if(actor.role==='manager'&&name==='staff'&&(route.sub==='accounts'||route.sub==='import'))return <Onboarding {...p}/>
 if(actor.role==='manager'&&name==='staff'&&route.sub==='requirements')return <RequirementsScreen {...p}/>
 if(albumRoute(route))return <TrainingAlbum {...p}/>
 switch(name){
  case 'home':case 'programs':return <Welcome {...p}/>
  case 'login':return <Login {...p}/>
  case 'activate':return <Activate {...p}/>
  case 'tools':case 'settings':case 'search':case 'help':return <Services {...p}/>
  case 'messages':case 'library':return <CommunityScreen {...p}/>
  case 'payments':case 'finance':case 'payroll':return <FinanceScreen {...p} viewCurrent={session.viewCurrent} receiptReply={session.receiptReply} replyOpened={session.replyOpened}/>
  case 'faculty':case 'quality':case 'availability':return <FacultyScreen {...p}/>
  case 'learning':return <Learn {...p}/>
 }
 if(publicPages.includes(name))return <CatalogScreen {...p} register={session.register}/>
 if(actor.role==='teacher')return <TeacherScreen {...p}/>
 if(actor.role==='coordinator'||actor.role==='manager'){
  if(name==='change')return <Booking {...p}/>
  return <OfficeScreen {...p}/>
 }
 if(actor.role==='parent'&&student){
  const family={...p,student}
  switch(name){
   case 'today':return <Today {...family}/>
   case 'schedule':return <Schedule {...family}/>
   case 'lesson':return <LessonDetail {...family}/>
   case 'plan':case 'reports':case 'report':return <Study {...family}/>
   case 'family':case 'profile':case 'notices':return <Account {...family}/>
   case 'email':case 'link':return <GuardianSettings p={family} mode={name}><FamilyRequests {...family}/></GuardianSettings>
   case 'excuse':case 'change':case 'request':case 'subscriptions':return <FamilyRequests {...family}/>
  }
 }
 return <Empty title={t('تعذّر فتح هذه الصفحة','Page unavailable')} detail={t('تأكّد من الحساب والطالب المختار.','Check the account and selected student.')} action={<Button label={t('اختيار الحساب','Choose an account')} onPress={()=>go('login')}/>}/>
}
