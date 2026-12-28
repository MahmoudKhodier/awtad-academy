import type { Academy, Lesson, Ticket } from '../core/types'
import { isAmount, isCurrency } from '../finance/money.ts'
import { lessonStamp, lessonStart } from '../core/lessonTime.ts'
import { destinationCheck, lessonLocked, moveIssue, moveSources, seriesChoices, shiftedDate } from './series.ts'
import { blockedTimes, competing, countersFor, currentTuition, feeFor, requiresReview, type Booking, type BookingView } from './booking.ts'
import { advance, afterProofWindow, afterRenewalStart, durationTargets, extraDates, published, sameTime, startDates, type Now } from './calendar.ts'
import { cairoInstant } from './cairo.ts'

type Proposal=Pick<Ticket,'kind'|'lessonId'|'changeType'|'requestedDate'|'requestedTime'|'scheduleReason'|'duration'|'starts'|'requestedWeeks'> & {id?:string}

export function changeTerms(data:Academy,studentId:string,r:Proposal,now:Now,instant:boolean,view?:BookingView):Booking|'invalid'|undefined {
  if (r.kind!=='change') return
  const lesson=data.lessons.find(l=>l.id===r.lessonId && l.studentIds.includes(studentId))
  if (!lesson || lesson.activity!=='online') return
  const {requestedDate:date,requestedTime:time,changeType:move,duration,starts}=r
  const conflicts=(targets:Lesson[])=>{
    const stamp=lessonStamp(now)
    if (!Number.isFinite(stamp) || view?.deliveryRevision!==undefined && view.deliveryRevision!==data.revision) return true
    const blocks=blockedTimes(data,studentId,stamp,view,r.id)
    return targets.some(l=>view?.protectedLessons?.includes(l.id) || blocks.some(b=>competing(l,b)))
  }
  // Derive the entire series from the live calendar. A submitted booking
  // must never be allowed to select a cheaper or smaller set of dates.
  const series={changeType:move,lessonId:lesson.id,studentId,starts}
  const base={teacherId:lesson.teacherId,sourceDate:lesson.date,sourceTime:lesson.time,minutes:lesson.duration}
  if ((!move || move==='temporary' || move==='permanent') &&
      (duration!==undefined || moveIssue(data,studentId,lesson,{...series,requestedDate:date,requestedTime:time},now.date,view?.unavailable))) return 'invalid'
  if (move==='temporary') {
    if (!instant || !date || !time || requiresReview(data,lesson,studentId) || view?.manual.includes(lesson.id)) return
    const next={...lesson,date,time}
    if (!advance(lesson,now).future || advance(lesson,now).closed || !advance(next,now).future ||
        sameTime(lesson,next) || !published(data,next) || !cairoInstant(lesson.date,lesson.time) || !cairoInstant(date,time)) return 'invalid'
    return {...base,kind:'direct'}
  }
  if (move!=='extra' && move!=='duration' && move!=='permanent') return
  // Resolve the first effective occurrence independently of any supplied
  // quote. Reject a partial plan for a configured increase.
  const choices=move==='duration' ? seriesChoices(data,series,now.date) : []
  const anchor=move==='duration' ? choices[0]?.date : move==='permanent' ? lesson.date : date
  const rate=feeFor(data,studentId,lesson,anchor||starts||lesson.date,now.date)
  if (move==='permanent') {
    const reason=r.scheduleReason
    const waived=reason==='prayer' || (reason==='ramadan'||reason==='school'||reason==='holiday') &&
      !countersFor(data,studentId,now.date,view).used.includes(reason)
    if (waived && (instant || rate?.fees.permanent || reason==='prayer')) return {...base,kind:'free'}
  }
  // A family already on tuition needs a fresh, explicitly priced request
  // for collection. An unpriced review cannot acquire fees after submission.
  const increase=move==='extra' || move==='duration' && duration && duration>lesson.duration
  if (increase && !rate?.fees.minute && data.entries.some(e=>e.kind==='tuition' && e.studentId===studentId))
    return {...base,kind:'review'}
  if (!rate) return
  const {term,fees}=rate
  const {currency,minute,permanent,original}=fees
  if (!isCurrency(currency)) return
  const tuition=rate.tuition??currentTuition(data,term)
  const priced={...base,termId:term.id,start:term.start,end:term.end,sessions:term.sessions,currency,
    ...(rate.renewal?{renewal:rate.renewal}:{}),
    ...(tuition?{original:tuition.amount,originalCurrency:tuition.currency}:original?{original}:{})}
  if (move==='permanent') {
    if (!permanent) return
    const sources=moveSources(data,series,now.date)
    if (sources[0]?.id!==lesson.id || sources.length>498 || !date || !time || !Number.isFinite(lessonStart({date,time}))) return 'invalid'
    const targets=sources.map(s=>({...lesson,...s,date:shiftedDate(lesson.date,date,s.date),time,studentIds:[studentId]}))
    if (conflicts(targets)) return 'invalid'
    return {...priced,kind:'paid',amount:permanent,sources}
  }
  if (!minute || move==='duration' && duration && duration<=lesson.duration) return
  if (!date || !time || !duration || !starts || !startDates(now.date).includes(starts) || date<starts ||
      !advance(lesson,now).future || lessonLocked(data,lesson)) return 'invalid'
  const targets:Lesson[]=[]
  if (move==='extra') {
    if (date.slice(0,7)!==starts.slice(0,7)) return 'invalid'
    for (const d of extraDates(data,studentId,lesson,date,now.date)) {
      targets.push({...lesson,id:'',date:d,time,duration,studentIds:[studentId]})
    }
    if (targets.length!==r.requestedWeeks) return 'invalid'
  } else {
    for (const old of durationTargets(data,studentId,lesson,choices,duration,now)) {
      if (old.studentIds.length!==1 || view?.groups.includes(old.id) || old.duration!==lesson.duration) return 'invalid'
      targets.push({...old,duration})
    }
    if (!targets.length || targets.length>498 || !sameTime(targets[0],{date,time})) return 'invalid'
  }
  if (conflicts(targets)) return 'invalid'
  const previous=move==='duration' ? lesson.duration : 0
  const issue=destinationCheck(data,studentId,view?.unavailable)
  for (const item of targets) {
    if (issue(move==='extra'?{activity:item.activity,date:item.date}:item)) return 'invalid'
    const applicable=feeFor(data,studentId,lesson,item.date,now.date)
    if (applicable?.term.id!==term.id || applicable.renewal!==rate.renewal) return 'invalid'
    if (!afterProofWindow(item,now) || rate.renewal && !afterRenewalStart(item,term.start) ||
        !published(data,item,previous)) return 'invalid'
  }
  const amount=String(BigInt(minute)*BigInt(duration-previous)*BigInt(targets.length))
  if (!isAmount(amount)) return 'invalid'
  const occurrences=targets.map(({id,date,time})=>move==='duration'?{id,date,time}:{date,time})
  return {...priced,kind:'hold',amount,minute,occurrences}
}
