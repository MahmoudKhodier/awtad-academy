import {lessonTermHoldFor} from '../billing/access'
import {paymentHold} from '../billing/model'
import {onlineHold} from '../core/attendance'
import {getSurah} from '../../packages/quran'
import {lessonClock,lessonStamp} from '../core/lessonTime'
import {isoOrder,nextClasses,today} from '../core/time'
import {canView} from '../reminders/model'
import {owns} from '../requests/scope'
import {attended,reportGrade,scorePrecision,lessonReport,type LessonReport} from '../core/assessment'
import type {Evaluation,Lang,Lesson,Passage,PlanItem,ScreenProps,Student,T} from '../core/types'
export type FamilyProps=ScreenProps&{student:Student}
export const display=(st:{name:string;nameEn?:string}|undefined,lang:Lang) => (lang==='en'&&st?.nameEn?st.nameEn:st?.name)??'—'
export const lessonName=(l:Lesson,lang:Lang)=>lang==='en'&&l.titleEn?l.titleEn:l.title
export const passageTitle=(p:Passage,lang:Lang)=>{
 const s=getSurah(p.surah)
 return s?lang==='ar'?'سورة '+s.nameAr:'Surah '+s.nameEn:'—'
}
export function verseRange(p:Passage,t:T){
 return p.from===p.to?t('الآية '+p.from,'Verse '+p.from):t('من الآية '+p.from+' إلى '+p.to,'Verses '+p.from+'–'+p.to)
}
export function planLabel(kind:PlanItem['kind'],t:T){
 return kind==='memorize'?t('حفظ','Memorize'):kind==='revise'?t('مراجعة','Review'):t('استماع','Listen')
}
type FamilyClock=Pick<Lesson,'date'|'time'>&{stamp?:number}
export function studentInfo(p:FamilyProps,now:FamilyClock=lessonClock()){
 const {student,data,lang,t}=p
 const stamp=lessonStamp(now)
 const hold=onlineHold(data,student.id,p.actor,stamp),feeHold=paymentHold(data,student.id,now.date,stamp)
 const termHold=lessonTermHoldFor(data,student.id)
 const approved=new Set(data.tickets.filter(x=>x.studentId===student.id&&x.kind==='excuse'&&x.status==='approved').map(x=>x.lessonId))
 // The family snapshot can still carry a shared room for an eligible sibling.
 // Project each student's lessons separately without changing that snapshot.
 const visible=p.actor.role!=='parent'||canView(p,student.id)
 const roster=visible?data.lessons:[]
 const lessons=roster.filter(l=>l.studentIds.includes(student.id)).map((l):Lesson=>{
  if(l.status==='scheduled'&&!approved.has(l.id)&&!(l.activity==='online'&&(hold||feeHold||termHold(l))))return l
  const {meetingUrl,browserUrl,meetingId,...details}=l
  return details
 }).sort(isoOrder)
 const lessonById=new Map(lessons.map(l=>[l.id,l]))
 const reports=data.evaluations.filter(r=>r.studentId===student.id&&r.published&&!['cancelled',undefined].includes(lessonById.get(r.lessonId)?.status))
  .map(r=>lessonReport(r,lessonById.get(r.lessonId)!))
  .sort((a,b)=>isoOrder(lessonById.get(b.lessonId)!,lessonById.get(a.lessonId)!))
 const plan=visible?data.plan.filter(x=>x.studentId===student.id).sort((a,b)=>a.date.localeCompare(b.date)):[]
 const queue=plan.filter(x=>!x.done)
 // Today's reading comes first. Catch up on unfinished readings before starting future work.
 const task=queue.find(x=>x.date===now.date)??queue[0]
 const scheduled=nextClasses(lessons,student.id,stamp).filter(l=>!approved.has(l.id))
 const upcoming=scheduled.filter(l=>!termHold(l))
 const teacher=data.people.find(x=>x.id===student.teacherId)
 return {stamp,feeHold,hold,termHold,lessons,lessonById,reports,plan,queue,task,scheduled,upcoming,teacher:display(teacher,lang),approved,
  current:plan.filter(x=>x.date===now.date),teacherName:(lesson:Lesson)=>display(data.people.find(x=>x.id===lesson.teacherId),lang),
  lessonState:(l:Lesson)=>l.status==='cancelled'?t('أُلغيت','Cancelled'):approved.has(l.id)?t('اعتذار مقبول','Excused'):l.status==='complete'?t('انتهت','Completed'):t('مجدولة','Scheduled')}
}
export function score(r:LessonReport){
 const total=reportGrade(r)
 return total===undefined?undefined:scorePrecision(total,!!r.quran || r.schoolPercent!==undefined)
}
export function monthly(reports:LessonReport[]){
 const rows=reports.filter(r=>r.published)
 const detailed=rows.some(r=>!!r.quran||r.schoolPercent!==undefined)
 const graded=rows.map(detailed?reportGrade:score).filter((x):x is number=>x!==undefined)
 return {count:rows.length,attended:rows.filter(x=>attended(x.attendance)).length,absent:rows.filter(x=>x.attendance==='absent').length,excused:rows.filter(x=>x.attendance==='excused').length,average:graded.length?scorePrecision(graded.reduce((sum,num)=>sum+num,0)/graded.length,detailed):undefined}
}
export const attendance=(r:Evaluation,t:T)=>r.attendance==='present'?t('حاضر','Present'):r.attendance==='absent'?t('غائب','Absent'):r.attendance==='late'?t('تأخّر','Late'):t('بعذر','Excused')
export function validClassLink(raw?:string){
 if(!raw||raw.length>2048||!/^https:\/\//i.test(raw)||/[\\\s]/.test(raw))return false
 try{
  const u=new URL(raw)
  return !u.username&&!u.password&&!u.port&&/^(?:(?:[a-z0-9-]+\.)*zoom\.(us|com)|meet\.google\.com|teams\.microsoft\.com|teams\.live\.com)$/i.test(u.hostname)
 }catch{return false}
}
export function lessonAgenda(p:FamilyProps,id?:string,now?:FamilyClock){
 const info=studentInfo(p,now),lesson=info.lessonById.get(id??'')
 if(!lesson)return undefined
 const r=info.reports.find(e=>e.lessonId===lesson.id)
 const open=p.data.tickets.filter(x=>x.lessonId===lesson.id&&x.status==='pending'&&owns(p.actor,p.student,x))
 return {lesson,info,r,open,excused:info.approved.has(lesson.id)}
}
export const currentMonth=()=>today().slice(0,7)
