import type { Academy, Actor, Lang, Lesson, Mutation, Notice, T } from '../core/types'
import { clockAt, fullDate, minutesUntil, timeLabel, uid } from '../core/time'
import { activeOffice, byTime, overlap, validDay } from './rules'

export type Season=NonNullable<Lesson['season']>
export type SeasonMode=Season|'restore'
export type SeasonQuery={mode:SeasonMode;from:string;to:string;teacher:string}

export const seasonLabel=(kind:SeasonMode,t:T)=>({
  ramadan:t('رمضان','Ramadan'),fitr:t('عيد الفطر','Eid al-Fitr'),adha:t('عيد الأضحى','Eid al-Adha'),
  restore:t('إعادة المواعيد الأصلية','Restore original lessons')
})[kind]

export function seasonDescription(lesson:Lesson,t:T){
  if(!lesson.season)return ''
  return lesson.season==='ramadan'?t('مدة رمضان · ','Ramadan length · ')+lesson.duration+t(' دقيقة',' min'):
    t('إجازة ','Holiday · ')+seasonLabel(lesson.season,t)
}

export function seasonContext(data:Academy) {
  const roster=new Map<string,number>()
  for(const student of data.students)if(student.activity==='online')
    roster.set(student.teacherId,(roster.get(student.teacherId)??0)+1)
  const teachers=new Set(data.people.filter(p=>p.active && p.role==='teacher').map(p=>p.id))
  const started=new Set(data.evaluations.map(e=>e.lessonId))
  const pending=new Set(data.tickets.filter(r=>r.lessonId && r.status==='pending' &&
    (r.kind==='change'||r.kind==='makeup'||r.kind==='excuse')).map(r=>r.lessonId))
  const assigned=new Map(data.students.map(s=>[s.id,s.teacherId]))
  return {roster,teachers,started,pending,assigned}
}

export type Skip='past'|'attendance'|'requests'|'teacher'|'roster'|'rosterChanged'|'duration'|'changed'|'conflict'
export type SeasonEdit={before:Lesson;after:Lesson}
export type SeasonList={edits:SeasonEdit[];ignored:{lesson:Lesson;reason:Skip}[]}
const shortened=(minutes:number)=>minutes===30?25:minutes===60?50:undefined
const normal=(minutes:number)=>minutes===25?30:minutes===50?60:undefined

function proposal(data:Academy,l:Lesson,mode:SeasonMode,ctx:ReturnType<typeof seasonContext>,now:ReturnType<typeof clockAt>):Lesson|Skip {
  if(l.activity!=='online' || (mode==='restore' ? !l.season : l.season))return 'changed'
  if(minutesUntil(l.date,l.time,now)<=0)return 'past'
  if(ctx.started.has(l.id) || l.status==='complete')return 'attendance'
  if(ctx.pending.has(l.id))return 'requests'
  if(!ctx.teachers.has(l.teacherId))return 'teacher'
  if(l.studentIds.some(id=>ctx.assigned.get(id)!==l.teacherId))return 'rosterChanged'
  if(mode==='restore'){
    const {season,...rest}=l
    if (season==='ramadan' ? l.status!=='scheduled'||!normal(l.duration) : l.status!=='cancelled')return 'changed'
    const restored:Lesson={...rest,status:'scheduled',duration:season==='ramadan'?normal(l.duration)!:l.duration}
    if(data.lessons.some(other=>other.id!==l.id && overlap(restored,other)))return 'conflict'
    return restored
  }
  if(l.status!=='scheduled')return 'changed'
  if(mode==='ramadan'){
    if((ctx.roster.get(l.teacherId)??0)<=30)return 'roster'
    const duration=shortened(l.duration)
    return duration?{...l,duration,season:mode}:'duration'
  }
  return {...l,status:'cancelled',season:mode}
}

export function seasonList(data:Academy,q:SeasonQuery,now=clockAt()):SeasonList {
  const list:SeasonList={edits:[],ignored:[]}
  if(!validDay(q.from)||!validDay(q.to)||q.to<q.from)return list
  const ctx=seasonContext(data)
  const rows=data.lessons.filter(l=>l.activity==='online' && l.date>=q.from && l.date<=q.to &&
    (!q.teacher||l.teacherId===q.teacher) && (q.mode==='restore'?!!l.season:l.status==='scheduled')).sort(byTime)
  for(const before of rows){
    const after=proposal(data,before,q.mode,ctx,now)
    if(typeof after==='string')list.ignored.push({lesson:before,reason:after})
    else list.edits.push({before,after})
  }
  return list
}

function updateText({before,after}:SeasonEdit,lang:Lang){
  const t:T=(ar,en)=>lang==='ar'?ar:en
  const when=fullDate(after.date,lang)+' · '+timeLabel(after.time,lang)+t(' بتوقيت القاهرة',' Cairo time')
  const duration=after.duration+t(' دقيقة',' min')
  return {
    title:after.season==='ramadan'?t('تعديل مدة حلقة رمضان','Ramadan lesson length updated'):
      after.season?t('إجازة ','Holiday · ')+seasonLabel(after.season,t):t('عادت الحلقة لموعدها الأصلي','Original lesson restored'),
    body:when+' · '+(after.status==='cancelled'?t('لا توجد حلقة في هذا الموعد.','No lesson at this time.'):
      before.duration!==after.duration ? t('المدة الآن ','New length · ')+duration+t(' بدلًا من ',' instead of ')+before.duration+t(' دقيقة',' min'):
      t('الحلقة مجدولة · ','Lesson scheduled · ')+duration)
  }
}

// One notice per participant and affected lesson. The review count includes
// notices to ensure the whole set fits in one transaction.
export function seasonBatch(data:Academy,actor:Actor,mode:SeasonMode,ids:string[],t:T,now=new Date(),newId=()=>uid('season')):Mutation[]|string {
  if(actor.role!=='manager'||!activeOffice(data,actor))return t('هذه الخدمة للمدير فقط.','Manager access required.')
  if(!ids.length||new Set(ids).size!==ids.length)return t('اختر الحصص أولًا.','Choose lessons first.')
  const byId=new Map(data.lessons.map(l=>[l.id,l]))
  const ctx=seasonContext(data),clock=clockAt(now)
  const changes:Mutation[]=[]
  const scheduled:Lesson[]=[]
  for(const id of ids){
    const before=byId.get(id)
    const after=before && proposal(data,before,mode,ctx,clock)
    if(!before || !after || typeof after==='string')return t('تغيّرت حصة أو بدأ موعدها. راجع القائمة من جديد.',
      'A lesson changed or started. Review the list again.')
    if(after.status==='scheduled' && scheduled.some(l=>overlap(l,after)))return t('هناك تعارض بين المواعيد المختارة.',
      'The selected lessons overlap.')
    if(after.status==='scheduled')scheduled.push(after)
    if(changes.length+1+before.studentIds.length>500)return t('قلّل عدد الحصص في هذه الدفعة.','Select fewer lessons for this update.')
    changes.push({collection:'lessons',record:after})
    const ar=updateText({before,after},'ar'),en=updateText({before,after},'en')
    for(const studentId of before.studentIds){
      const notice:Notice={id:newId(),studentId,title:ar.title,titleEn:en.title,body:ar.body,bodyEn:en.body,
        date:clock.date,read:false,route:{name:'lesson',id}}
      changes.push({collection:'notices',record:notice})
    }
  }
  return changes
}
