import type { Academy, Lesson, Ticket } from '../core/types'
import { parseDate, plusDays } from '../core/time.ts'
import { lessonStart } from '../core/lessonTime.ts'
import { lessonTermHoldFor } from '../billing/access.ts'

export const byTime = (a:Lesson,b:Lesson) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time)
export function lessonLocked(data:Academy,lesson:Lesson) {
  return lesson.status !== 'scheduled' || data.evaluations.some(e => e.lessonId === lesson.id)
}

type Series = Pick<Ticket,'lessonId'|'changeType'|'studentId'|'starts'|'booking'>
export type MoveSource = Pick<Lesson,'id'|'date'|'time'|'duration'>
// The contract has no series ID. Offer plausible occurrences, then require staff to
// select the exact records. A matching title alone never authorizes a bulk edit.
export function seriesChoices(data:Academy,ticket:Series,day:string) {
  const first = data.lessons.find(l => l.id === ticket.lessonId)
  if (!first || !['permanent','duration'].includes(ticket.changeType || '')) return []
  const quoted=ticket.booking?.sources && new Set(ticket.booking.sources.map(s=>s.id))
  return data.lessons.filter(l => (!quoted || quoted.has(l.id)) && l.teacherId === first.teacherId && l.activity === first.activity &&
    l.studentIds.includes(ticket.studentId) && l.title === first.title && l.time === first.time &&
    l.date >= (ticket.starts || first.date) && l.date >= day && !lessonLocked(data,l) &&
    new Date(l.date).getUTCDay() === new Date(first.date).getUTCDay()).sort(byTime)
}

export type UnavailableSeat = {studentId:string; lessonId:string}
export type DestinationIssue = 'destination'|'excused'
type Destination = Pick<Lesson,'activity'|'date'> & {id?:string}

// A move or extension keeps the original lesson ID, including its approved
// excuse. An extra lesson or make-up gets a new seat, independent of its anchor.
export function destinationCheck(data:Academy,studentId:string,unavailable?:UnavailableSeat[]) {
  const termHold=lessonTermHoldFor(data,studentId)
  const excused=new Set(data.tickets.filter(t=>t.kind==='excuse' && t.status==='approved' &&
    t.studentId===studentId && t.lessonId).map(t=>t.lessonId))
  for (const seat of unavailable??[]) if (seat.studentId===studentId) excused.add(seat.lessonId)
  return (item:Destination):DestinationIssue|undefined=>{
    if (item.activity!=='online') return
    if (termHold(item)) return 'destination'
    if (item.id && excused.has(item.id)) return 'excused'
  }
}

export function moveSources(data:Academy,ticket:Series,day:string):MoveSource[] {
  return ticket.booking?.sources ?? seriesChoices(data,ticket,day).map(({id,date,time,duration})=>({id,date,time,duration}))
}

export function shiftedDate(sourceDate:string,requestedDate:string,originalDate:string) {
  return plusDays(originalDate,(Date.parse(requestedDate)-Date.parse(sourceDate))/86400000)
}

// Resolve every proposed start in Cairo. A later week can be skipped or
// repeated even when the first occurrence resolves to a single instant.
export function moveIssue(data:Academy,studentId:string,source:Lesson,
    request:Pick<Ticket,'requestedDate'|'requestedTime'|'changeType'|'starts'|'booking'>,day:string,unavailable?:UnavailableSeat[]) {
  const {requestedDate:date,requestedTime:time}=request
  if (source.activity!=='online' || !date || !parseDate(date)) return
  const check=destinationCheck(data,studentId,unavailable)
  const issue=(id:string,date:string)=>check({id,activity:'online',date}) ??
    (time && !Number.isFinite(lessonStart({date,time})) ? 'clock' as const : undefined)
  const first=issue(source.id,date)
  if (first || request.changeType!=='permanent') return first
  const series=moveSources(data,{...request,studentId,lessonId:source.id},day)
  for (const lesson of series) {
    if (lesson.id===source.id) continue
    const blocked=issue(lesson.id,shiftedDate(source.date,date,lesson.date))
    if (blocked) return blocked
  }
}
