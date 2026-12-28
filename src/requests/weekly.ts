import type { Lesson, T, Ticket } from '../core/types'
import { weekday } from '../core/time.ts'
import { overlap } from '../office/rules.ts'
import { appointments, plannedLessons, sameTime, startDates, type Calendar, type Now, type Plan } from './calendar.ts'

export type Reason = NonNullable<Ticket['scheduleReason']>
export const reasons = (t:T):Record<Reason,string> => ({
  ramadan:t('رمضان','Ramadan'), school:t('بداية الدراسة','Start of school'),
  holiday:t('بداية الإجازة','Start of holidays'), prayer:t('مواعيد الصلاة','Prayer times'), other:t('سبب آخر','Other'),
})

export function sameSeries(a: Lesson, b: Lesson) {
  return a.teacherId===b.teacherId && a.activity===b.activity && a.title===b.title && a.time===b.time &&
    weekday(a.date)===weekday(b.date)
}

type Selection = Pick<Ticket,'kind'|'changeType'|'lessonId'|'duration'|'starts'|'requestedDate'|'requestedTime'|'requestedWeeks'>

// Each proposed time remains independently decidable. Reject plans that only
// fit if a different request is approved first, or reuse a weekly series.
export function compatibleSchedule(p:Calendar, items:Selection[], now:Now) {
  if (!items.length) return false
  const permanent = items[0].changeType==='permanent'
  const extras = items.filter(x=>x.changeType==='extra')
  const lengths = items.filter(x=>x.changeType==='duration')
  if (!permanent && (lengths.length>1 || extras.length>5 || lengths.length+extras.length!==items.length)) return false
  const proposed:Lesson[] = [], originals:Lesson[] = []
  for (const item of items) {
    const {changeType:move,requestedDate:date,requestedTime:time,starts} = item
    const lesson = p.lessons.find(l=>l.id===item.lessonId)
    if (!lesson || !date || !time || !starts || !move || item.kind!=='change' ||
        lesson.teacherId!==p.teacher?.id || !lesson.studentIds.includes(p.child.id)) return false
    if (permanent) {
      if (move!=='permanent' || originals.some(other=>sameSeries(lesson,other))) return false
      originals.push(lesson)
    } else if (items[0].lessonId!==lesson.id || item.duration!==items[0].duration ||
        item.starts!==items[0].starts || !startDates(now.date).includes(starts)) return false
    const plan:Plan = { lesson, move, duration: item.duration ?? lesson.duration, starts:permanent?'':starts }
    if (move!=='duration' && !appointments(p,plan,date,1,now).some(a=>sameTime(a,{date,time}))) return false
    const proposedSeries = plannedLessons(p,plan,date,time,now)
    if (!proposedSeries.length || !sameTime(proposedSeries[0],{date,time}) ||
        (move==='extra' && proposedSeries.length!==item.requestedWeeks) ||
        proposedSeries.some(l=>proposed.some(other=>overlap(other,l)))) return false
    proposed.push(...proposedSeries)
  }
  return true
}

export function companionRequests(ticket:Ticket, all: Ticket[]) {
  return ticket.batchId ? all.filter(other => other.id!==ticket.id && other.batchId===ticket.batchId &&
    other.studentId===ticket.studentId && other.submittedBy===ticket.submittedBy)
    .sort((a,b)=> (a.requestedDate || '').localeCompare(b.requestedDate || '') ||
      (a.requestedTime || '').localeCompare(b.requestedTime || '')) : []
}
