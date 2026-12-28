import { dayNames } from '../catalog/application'
import { lessonEnd, lessonStart } from '../core/lessonTime'
import { clockAt, digits, normalize, plusDays, weekday } from '../core/time'
import type { Registration } from '../core/types'
import { validSlot, validTime } from '../faculty/calendar'
import { reserved } from '../requests/booking'
import { activeOffice, activeTeacher, type Context } from './rules'

const weekdays = new Map<string,number>()
for (const names of [dayNames(ar=>ar),dayNames((_,en)=>en)]) {
  names.forEach((name,i)=>weekdays.set(normalize(name),i))
}

type Check = {
  date:string
  state:'open'|'pending'|'busy'|'unpublished'|'outside'|'limited'|'unknown'
  minutes?:number
  alternative?:string
  pending?:{id:string;date:string;time:string}[]
}

// Only compare explicit proposals linked to a visible student and lesson.
// Holds and payment offers remain governed by reserved(), including expiry.
function familyProposals({data,actor}:Pick<Context,'data'|'actor'>,teacher:string,now:number) {
  if (actor.branchScope!==undefined) return []
  const visible = new Set(actor.studentIds)
  const assigned = new Set(data.students.filter(s=>s.teacherId===teacher && visible.has(s.id)).map(s=>s.id))
  const lessons = new Map(data.lessons.filter(l=>l.teacherId===teacher).map(l=>[l.id,l]))
  return data.tickets.flatMap(ticket=>{
    const {id,kind,studentId,lessonId,booking,requestedDate:date,requestedTime:time} = ticket
    if (ticket.status!=='pending' || (kind!=='change' && kind!=='makeup') || !date || !time ||
        !lessonId || !assigned.has(studentId) || (booking && (booking.teacherId!==teacher ||
          (booking.kind!=='free' && booking.kind!=='review')))) return []
    const source = lessons.get(lessonId)
    if (!source?.studentIds.includes(studentId)) return []
    const start = lessonStart({date,time})
    const end = lessonEnd({date,time,duration:ticket.duration??source.duration})
    return start>now && Number.isFinite(end) ? [{id,date,time,start,end}] : []
  }).sort((a,b)=>a.start-b.start)
}

// Intake records a preferred start, never a lesson duration. Check only the
// next occurrence of each requested day and show how much of its slot remains.
export function applicantAvailability({data,actor}:Pick<Context,'data'|'actor'>,
  item:Pick<Registration,'preferredDays'|'preferredTime'>, teacher:string, now=new Date()) {
  const parsed = item.preferredDays.map(name=>weekdays.get(normalize(name)))
  const days = [...new Set(parsed.filter((day):day is number=>day!==undefined))]
  const time = digits(item.preferredTime.trim())
  if (!validTime(time) || !days.length || parsed.includes(undefined)) return {state:'clarify' as const}
  if (!teacher) return {state:'choose' as const,time,days}
  if (!activeOffice(data,actor) || !activeTeacher(data,teacher)) return {state:'inactive' as const}
  const clock = clockAt(now)
  const slots = data.entries.filter(e=>e.kind==='slot' && !e.studentId && !e.recipientId &&
    e.staffId===teacher && e.fields.active==='1' && validSlot(e.fields))
  const bookings = [...data.lessons,...reserved(data,now.getTime(),true)]
    .filter(l=>l.teacherId===teacher && l.status!=='cancelled')
  const proposals = familyProposals({data,actor},teacher,now.getTime())
  function warnings(start:number,end:number) {
    const pending = proposals.filter(r=>r.start<end && r.end>start).map(({id,date,time})=>({id,date,time}))
    return pending.length ? {pending} : {}
  }
  const checks = days.map((day):Check=>{
    const offset = (day-weekday(clock.date)+7)%7
    const date = plusDays(clock.date,offset===0 && time<=clock.time ? 7 : offset)
    const at = lessonStart({date,time})
    if (!(at>now.getTime())) return {date,state:'unknown'}
    const previous = plusDays(date,-1)
    const blocks = bookings.filter(l=>l.date===date || l.date===previous)
      .map(l=>({start:lessonStart(l),end:lessonEnd(l)}))
    const busy = blocks.some(b=>b.start<=at && at<b.end)
    if (blocks.some(b=>!Number.isFinite(b.end))) return {date,state:busy?'busy':'unknown'}
    // Branch projections can omit lessons taking place at another branch.
    if (actor.branchScope!==undefined) return {date,state:busy?'busy':'limited'}
    const windows = slots.filter(e=>Number(e.fields.day)===day).map(({fields})=>{
      const start = lessonStart({date,time:fields.time})
      return {time:fields.time,start,end:start+Number(fields.duration)*60000}
    })
    const matched = windows.find(w=>w.start<=at && at<w.end)
    if (matched && !busy) {
      const end = blocks.reduce((until,b)=>b.start>at ? Math.min(until,b.start) : until,matched.end)
      const {pending} = warnings(at,end)
      if (pending) return {date,state:'pending',pending}
      return {date,state:'open',minutes:(end-at)/60000}
    }
    if (!busy && windows.some(w=>!Number.isFinite(w.start))) return {date,state:'unknown'}
    const alternative = windows.filter(w=>w.start>now.getTime() &&
      !blocks.some(b=>b.start<w.end && b.end>w.start))
      .sort((a,b)=>Math.abs(a.start-at)-Math.abs(b.start-at))[0]
    return {date,state:busy?'busy':windows.length?'outside':'unpublished',alternative:alternative?.time,
      ...alternative && warnings(alternative.start,alternative.end)}
  }).sort((a,b)=>a.date.localeCompare(b.date))
  return {state:'checked' as const,time,checks}
}
