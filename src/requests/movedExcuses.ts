import type { Academy, Mutation } from '../core/types'
import { makeupExists } from '../postponements/roster.ts'
import { clockAt, fullDate, timeLabel, uid } from '../core/time.ts'

/** An excuse is for one appointment. When the office or the teacher moves the lesson,
 * release the excuse and tell the family, so nobody misses the new time by accident.
 * Keep it when a make-up already replaces that lesson. A request still waiting is
 * released too, because its answer would apply to an appointment nobody asked about. */
export function movedExcuses(before:Academy, changes:readonly Mutation[], actorId:string, now:Date):Mutation[] {
  const result:Mutation[] = []
  const saved = new Set(changes.flatMap(m => m.collection==='tickets' ? [m.record.id] : []))
  for (const change of changes) {
    if (change.collection!=='lessons') continue
    const lesson = change.record, old = before.lessons.find(l => l.id===lesson.id)
    if (!old || old.date===lesson.date && old.time===lesson.time) continue
    for (const ticket of before.tickets) {
      if (ticket.kind!=='excuse' || (ticket.status!=='approved' && ticket.status!=='pending') || ticket.lessonId!==lesson.id || saved.has(ticket.id) ||
        !lesson.studentIds.includes(ticket.studentId) || makeupExists(before,lesson.id,[ticket.studentId]) ||
        before.tickets.some(r => r.kind==='makeup' && r.lessonId===lesson.id && r.studentId===ticket.studentId && r.status==='approved')) continue
      result.push({collection:'tickets',record:{...ticket,status:'cancelled',handledAt:now.toISOString(),handledBy:actorId,
        response:'تغيّر موعد الحصة بعد الاعتذار، فلم يعد الاعتذار ساريًا. لو الموعد الجديد غير مناسب، قدّم اعتذارًا جديدًا.'}})
      if (lesson.status==='scheduled') result.push({collection:'notices',record:{id:uid('notice'),studentId:ticket.studentId,date:clockAt(now).date,read:false,route:{name:'request',id:ticket.id},
        title:'موعد جديد لحصة سبق الاعتذار عنها',titleEn:'New time for an excused lesson',
        body:fullDate(lesson.date,'ar')+' · '+timeLabel(lesson.time,'ar')+' بتوقيت القاهرة. الاعتذار السابق كان للموعد القديم فقط. لو الموعد الجديد غير مناسب، قدّم اعتذارًا جديدًا.',
        bodyEn:fullDate(lesson.date,'en')+' · '+timeLabel(lesson.time,'en')+' Cairo time. The earlier excuse was for the old time only. Send a new one if this time does not suit you.'}})
    }
  }
  return result
}

export const withMovedExcuses = (before:Academy, changes:Mutation[], actorId:string, now:Date) =>
  [...changes,...movedExcuses(before,changes,actorId,now)]
