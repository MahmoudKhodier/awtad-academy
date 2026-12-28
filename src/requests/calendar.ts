import type { Academy, Lesson, Ticket } from '../core/types'
import { clockAt, minuteOfDay, minutesUntil, parseDate, plusDays, weekday } from '../core/time'
import { lessonStamp, lessonStart } from '../core/lessonTime.ts'
import { validSlot } from '../faculty/calendar'
import { openings } from '../office/availability'
import { destinationCheck, lessonLocked, seriesChoices } from './series.ts'
import type { Scope } from './scope'
import { blockedTimes, feeFor, overlap, proofWindowMs } from './booking.ts'
import { cairoInstant, elapsedMinutes } from './cairo.ts'

export { published } from './booking.ts'

export type Now = ReturnType<typeof clockAt> & {stamp?:number}
export type Move = NonNullable<Ticket['changeType']> | 'makeup'
export type Appointment = {slotId:string; date:string; time:string}
export type Calendar = Scope & {data:Academy}
export type Plan = {lesson:Lesson; move:Move; duration:number; starts:string; slotId?:string; instant?:boolean}

export const outdatedCalendar=(p:Calendar)=>p.bookingView?.deliveryRevision!==undefined && p.bookingView.deliveryRevision!==p.data.revision

// Dates are local calendar dates. Never offer an already elapsed half-month.
export function startDates(day:string) {
  const month = day.slice(0,7)
  const first = plusDays(month+'-28',4).slice(0,7)+'-01'
  const middle = (day.slice(8) <= '15' ? month : first.slice(0,7))+'-15'
  return [middle,first].sort()
}

export function cutoff(lesson:Lesson, hours:6|12|24) {
  const atMs=cairoInstant(lesson.date,lesson.time)
  if (atMs!==undefined) return clockAt(new Date(atMs-hours*3600000))
  const minutes = minuteOfDay(lesson.time) - hours*60
  const at = (minutes+1440)%1440
  return {date:minutes < 0 ? plusDays(lesson.date,-1) : lesson.date,
    time:String(Math.floor(at/60)).padStart(2,'0')+':'+lesson.time.slice(3)}
}

export function advance(lesson:Lesson, now:Now) {
  const left = elapsedMinutes(lesson.date,lesson.time,now)
  const online = lesson.activity === 'online'
  return {future:left>0 && lesson.status==='scheduled', lateExcuse:online && left<360, closed:online && left<360}
}

export function eligibleLessons(p:Calendar, action:string, now:Now) {
  const roster = p.lessons.filter(l => l.teacherId === p.teacher?.id)
  if (action === 'makeup') {
    const excused = new Set([
      ...p.tickets.filter(r => r.kind === 'excuse' && (r.status === 'pending' || r.status === 'approved')).map(r=>r.lessonId),
      ...p.data.evaluations.filter(e=>e.studentId===p.child.id && e.published && e.attendance==='excused').map(e=>e.lessonId),
    ])
    return roster.filter(l=>!advance(l,now).future || excused.has(l.id))
      .reverse().sort((a,b) => Number(excused.has(b.id))-Number(excused.has(a.id)))
  }
  return roster.filter(l => advance(l,now).future && !lessonLocked(p.data,l))
}

export function availableSlots(p:Calendar, lesson:Lesson) {
  if (!p.teacher || p.teacher.id !== lesson.teacherId || !lesson.studentIds.includes(p.child.id)) return []
  return p.data.entries.filter(e => e.kind==='slot' && !e.studentId && !e.recipientId &&
    e.staffId===lesson.teacherId && e.fields.active==='1' && validSlot(e.fields))
}

export function firstDay(plan:Plan,now:Now) {
  if (plan.move === 'extra' || plan.move === 'duration') return plan.starts
  // Do not slide a recurring change over the previous week's original lesson.
  if (plan.move === 'permanent') return [now.date,plusDays(plan.lesson.date,-6)].sort()[1]
  return now.date
}

function unavailable(p:Calendar,plan:Plan,now:Now) {
  // Only the explicit instant form consumes anonymous blocks for one-offs.
  // A legacy, manually proposed time still goes to the office for review.
  const view=plan.move==='temporary' && !plan.instant ? undefined : p.bookingView
  return blockedTimes(p.data,p.child.id,lessonStamp(now),view)
}

const validDuration = (duration:number) => Number.isInteger(duration) && duration>0 && duration<=720
const dayOffset = (a:string,b:string) => (Date.parse(a)-Date.parse(b))/86400000
export const sameTime = (a:Pick<Lesson,'date'|'time'>, b:Pick<Lesson,'date'|'time'>) =>
  a.date===b.date && a.time===b.time

// A priced request may reserve only dates covered by the selected term.
// Without a paired fee keep the original month-end proposal.
export function extraDates(data:Academy,studentId:string,lesson:Lesson,first:string,day?:string) {
  const rate=feeFor(data,studentId,lesson,first,day)
  const end=rate?.fees.minute?rate.term.end:undefined
  const dates:string[]=[]
  for (let d=first;d.slice(0,7)===first.slice(0,7) && (!end || d<=end);d=plusDays(d,7)) dates.push(d)
  return dates
}

// Use elapsed time, including the seconds remaining in this Cairo minute.
// Never shorten the proof window to squeeze in an earlier occurrence.
export const afterProofWindow=(item:Pick<Lesson,'date'|'time'>,now:Now)=>
  lessonStart(item)>lessonStamp(now)+proofWindowMs

// A renewal cannot be approved before it exists. A first occurrence at
// precisely midnight would be impossible to confirm while still future.
export const afterRenewalStart=(item:Pick<Lesson,'date'|'time'>,start:string)=>
  lessonStart(item)>lessonStart({date:start,time:'00:00'})

// A priced extension can begin on the next eligible weekly lesson. Keep the
// original anchor and term, and quote only the dates the family can receive.
export function durationTargets(data:Academy,studentId:string,lesson:Lesson,choices:Lesson[],duration:number,now:Now) {
  if (!choices.length || duration<=lesson.duration) return choices
  const price=feeFor(data,studentId,lesson,choices[0].date,now.date)
  if (!price?.fees.minute) return choices
  const covered=choices.filter(l=>l.date<=price.term.end)
  if (covered.some(l=>!Number.isFinite(lessonStart(l)))) return []
  return covered.filter(l=>afterProofWindow(l,now) && (!price.renewal || afterRenewalStart(l,price.term.start)))
}

/** Mirror office recurrence rules. Only staff can decide the exact occurrences.
 * Extra weekly lessons are proposed through the end of the selected month. */
export function plannedLessons(p:Calendar, plan:Plan, date:string, time:string, now:Now, blocked=unavailable(p,plan,now),
    issue=destinationCheck(p.data,p.child.id,p.bookingView?.unavailable)) {
  const {lesson, move, duration} = plan
  if (outdatedCalendar(p)) return []
  if (!Number.isFinite(lessonStamp(now)) || !validDuration(duration) || !parseDate(date) || date < firstDay(plan,now) ||
    (move!=='duration' && minutesUntil(date,time,now)<=0)) return []
  const series = move==='duration' || move==='permanent'
  const starts = move==='permanent' && date<lesson.date ? date : plan.starts || lesson.date
  let targets = series ? seriesChoices(p.data, {
    changeType:move, lessonId:lesson.id, starts, studentId:p.child.id,
  }, now.date) : [lesson]
  if (move==='duration') targets=durationTargets(p.data,p.child.id,lesson,targets,duration,now)
  if (!targets.length || (move==='permanent' && targets[0].id!==lesson.id)) return []
  const offset = dayOffset(date,targets[0].date)
  const next:Lesson[] = []
  if (move==='extra') {
    const price=feeFor(p.data,p.child.id,lesson,date,now.date)
    for (const d of extraDates(p.data,p.child.id,lesson,date,now.date)) {
      if (!Number.isFinite(lessonStart({date:d,time}))) return []
      if (price?.fees.minute && (!afterProofWindow({date:d,time},now) ||
          price.renewal && !afterRenewalStart({date:d,time},price.term.start))) return []
      next.push({...lesson,studentIds:[p.child.id],date:d,time,duration,status:'scheduled'})
    }
  } else {
    for (const original of targets) {
      if (move==='duration' && (original.studentIds.length>1 || original.duration===duration)) return []
      const item:Lesson = {...original,studentIds:[p.child.id],status:'scheduled',
        date:move==='duration' ? original.date : plusDays(original.date,offset),
        time:move==='duration' ? original.time : time,
        duration:move==='permanent' ? original.duration : duration}
      if (!(lessonStart(item)>lessonStamp(now)) ||
        (move!=='duration' && sameTime(original,item)) ||
        (move==='permanent' && advance(original,now).closed)) return []
      next.push(item)
    }
  }
  // Other group members keep their original booking. Make-ups and extras
  // always leave the original intact, even if its time overlaps the request.
  const added=move==='extra' || move==='makeup'
  if (!added && targets.some(l=>p.bookingView?.protectedLessons?.includes(l.id) ||
    blocked.some(other=>other.id===l.id))) return []
  if (next.some(item=>issue(added?{activity:item.activity,date:item.date}:item))) return []
  const removed = new Set(added ? [] : targets.filter(l=>l.studentIds.length===1 &&
    !p.bookingView?.groups.includes(l.id)).map(l=>l.id))
  const occupied = [...p.data.lessons,...blocked].filter(l =>
    (l.teacherId===lesson.teacherId || l.studentIds.includes(p.child.id)))
  if (next.some(item=>occupied.some(l=>(item.id!==l.id || !removed.has(l.id)) && overlap(l,item)))) return []
  return next
}

export function appointments(p:Calendar, plan:Plan, start:string, days:number, now:Now):Appointment[] {
  const {lesson,move,duration} = plan
  if (move==='duration' || !parseDate(start) || !validDuration(duration)) return []
  const slots = availableSlots(p,lesson).filter(e=> (!plan.slotId || e.id===plan.slotId) &&
    Number(e.fields.duration)>=duration)
  if (!slots.length) return []
  const blocked=unavailable(p,plan,now)
  const issue=destinationCheck(p.data,p.child.id,p.bookingView?.unavailable)
  const source = {...p.data,entries:slots, lessons:[...p.data.lessons,...blocked]}
  const result:Appointment[] = []
  for (let i=0;i<days;i++) {
    const date = plusDays(start,i)
    if (date<firstDay(plan,now) || (move==='extra' && date.slice(0,7)!==plan.starts.slice(0,7))) continue
    for (const item of openings(source,date,duration,lesson.teacherId)) {
      if (!(lessonStart({date,time:item.time})>lessonStamp(now))) continue
      const planned = plannedLessons(p,plan,date,item.time,now,blocked,issue)
      if (!planned.length) continue
      const slot = slots.find(e=>Number(e.fields.day)===weekday(date) && e.fields.time<=item.time &&
        planned.every(l=>minuteOfDay(l.time)+l.duration<=minuteOfDay(e.fields.time)+Number(e.fields.duration)))
      if (slot) result.push({slotId:slot.id,date,time:item.time})
    }
  }
  return result
}
