import type { Lang, Lesson, Ticket } from '../core/types'
import { dayLabel, parseDate, timeLabel } from '../core/time.ts'

type Slot = Pick<Lesson,'date'|'time'>
type Source = Slot & Pick<Lesson,'duration'>
export type AppliedMove = {id:string; before:Source; after:Slot}

export function isReschedule(ticket:Ticket) {
  return ticket.kind==='change' && ticket.changeType!=='duration' && ticket.changeType!=='extra'
}

export function moveAction(label:string,date:string,time:string,lang:Lang) {
  if (!parseDate(date) || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) return label
  return [label,dayLabel(date,lang),timeLabel(time,lang)].join(' · ')
}

// The live lesson changes in place. Keep only the successful decision's times
// for this screen. A later visit can rely on the booking snapshot, if present.
export function reviewTimes(ticket:Ticket,lesson?:Source,applied?:AppliedMove) {
  const saved = ticket.status==='approved' && applied?.id===ticket.id ? applied : undefined
  const b=ticket.booking
  const recorded=b && {date:b.sourceDate,time:b.sourceTime,duration:b.minutes}
  const before=ticket.status==='pending' ? lesson : saved?.before ?? recorded
  const after=saved?.after ?? {date:ticket.requestedDate,time:ticket.requestedTime}
  return {before,after}
}
