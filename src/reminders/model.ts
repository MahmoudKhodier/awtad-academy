import {lessonTermHoldFor} from '../billing/access'
import {paymentHold} from '../billing/model'
import { onlineHold } from '../core/attendance'
import {clockAt,parseDate,uid} from '../core/time'
import type {Actor,Academy,Lang} from '../core/types'
import {lessonWork,teacherScope} from '../teacher/workspace'

export type ReminderSession = {actor:Actor; data:Academy; lang:Lang; demo:boolean}
export type FamilySession = ReminderSession
export type Slot = {lessonId:string; start:number; end:number}
export const leadMinutes=15
export const leadTime=leadMinutes*60_000
export const reportTime='23:45'
export const eventTitle=(lang:Lang)=>lang==='ar'?'حصة أوتاد':'Awtad lesson'

export function canView({actor,data}:ReminderSession,studentId:string){
  return actor.role==='parent' && !!actor.id && !!studentId &&
    actor.studentIds.includes(studentId) && data.students.some(s=>s.id===studentId)
}

// Resolve a wall time against Africa/Cairo, independent of the device zone. Probe
// both sides of a clock change. Round-tripping rejects times in the spring gap
// and taking the earlier offset sample picks the first occurrence in autumn.
export function cairoInstant(date:string,time:string){
  if(!parseDate(date)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))return
  const wall=Date.parse(date+'T'+time+':00Z')
  for(const sample of [wall-43_200_000,wall+43_200_000]){
    const local=clockAt(new Date(sample))
    const offset=Date.parse(local.date+'T'+local.time+':00Z')-sample
    const instant=wall-offset
    const check=clockAt(new Date(instant))
    if(check.date===date&&check.time===time)return instant
  }
}

export function activeTeacher({actor,data}:ReminderSession){
  return actor.role==='teacher'&&!!actor.id&&data.people.some(p=>p.id===actor.id&&p.active&&p.role==='teacher')
}

// Match the teacher's work queue. An unpublished evaluation keeps even a
// completed group lesson open. Never use a staff-selected profile or email.
export function reportTimes(session:ReminderSession,now:number){
  const times:number[]=[]
  if(!activeTeacher(session))return times
  const scope=teacherScope(session.data,session.actor)
  if(!scope)return times
  const today=clockAt(new Date(now)).date
  const days=new Set<string>()
  for(const lesson of scope.lessons){
    if(lesson.date<today||days.has(lesson.date)||lesson.status==='cancelled'||!lesson.studentIds.length)continue
    if(lesson.status==='complete'&&!lessonWork(scope,lesson).pending.length)continue
    days.add(lesson.date)
    const at=cairoInstant(lesson.date,reportTime)
    if(at!==undefined&&at>now)times.push(at)
  }
  return times
}

export function upcoming(session:ReminderSession,studentId:string,now:number,lessonId?:string){
  const slots:Slot[]=[]
  if(!canView(session,studentId))return slots
  const {lessons,tickets}=session.data
  const termHold=lessonTermHoldFor(session.data,studentId)
  const suspended=onlineHold(session.data,studentId,session.actor,now) ||
    paymentHold(session.data,studentId,clockAt(new Date(now)).date,now)
  const excused=new Set(tickets.filter(t=>t.studentId===studentId&&t.kind==='excuse'&&t.status==='approved').map(t=>t.lessonId))
  const seen=new Set<string>()
  for(const l of lessons){
    if(lessonId!==undefined&&l.id!==lessonId)continue
    if(l.status!=='scheduled'||!l.studentIds.includes(studentId)||excused.has(l.id)||seen.has(l.id))continue
    if(l.activity==='online'&&(suspended||termHold(l)))continue
    if(!Number.isInteger(l.duration)||l.duration<=0)continue
    const start=cairoInstant(l.date,l.time)
    if(start===undefined||start<=now)continue
    const end=start+l.duration*60_000
    if(!Number.isFinite(new Date(end).getTime()))continue
    slots.push({lessonId:l.id,start,end})
    seen.add(l.id)
  }
  return slots.sort((a,b)=>a.start-b.start)
}

const stamp=(ms:number)=>new Date(ms).toISOString().slice(0,19).replace(/[-:]/g,'')+'Z'

// Only generated tokens, UTC dates and short, fixed translations cross this
// boundary. No free text or identifiers from the academy go into the file.
export function calendarText(slots:Slot[],lang:Lang,alarm:boolean,now:number){
  if(!slots.length||slots.some(s=>s.start<=now))throw new Error('EXPIRED')
  const title=eventTitle(lang)
  const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Awtad//Lessons//EN','CALSCALE:GREGORIAN']
  for(const {start,end} of slots){
    lines.push('BEGIN:VEVENT','UID:'+uid('lesson')+'@awtad.invalid','DTSTAMP:'+stamp(now),
      'DTSTART:'+stamp(start),'DTEND:'+stamp(end),'SUMMARY:'+title,'CLASS:PRIVATE')
    if(alarm&&start-leadTime>now){
      lines.push('BEGIN:VALARM','ACTION:DISPLAY','DESCRIPTION:'+title,'TRIGGER:-PT'+leadMinutes+'M','END:VALARM')
    }
    lines.push('END:VEVENT')
  }
  return [...lines,'END:VCALENDAR',''].join('\r\n')
}
