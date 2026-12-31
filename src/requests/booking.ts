import { claims } from '../transfers/claims.ts'
import type { Academy, Actor, Entry, Lesson, Mutation, Ticket } from '../core/types'
import { clockAt, minuteOfDay, parseDate, plusDays, weekday } from '../core/time.ts'
import { isAmount, isCurrency, type Currency } from '../finance/money.ts'
import { attachmentInfo } from '../community/attachment.ts'
import { renewalTarget } from './feeWindows.ts'
import { destinationCheck, moveIssue, moveSources, seriesChoices, shiftedDate, type DestinationIssue, type MoveSource, type UnavailableSeat } from './series.ts'
import { paidMoveProjection } from '../billing/settlement.ts'
import { validSlot, validTime } from '../faculty/calendar.ts'
import { lessonEnd, lessonEnded, lessonStart } from '../core/lessonTime.ts'

export { currentTuition, feeFor, validFees } from './feeWindows.ts'

type Occurrence = {id?:string; date:string; time:string}
export type Booking = {
  kind:'direct'|'free'|'paid'|'hold'|'review'
  teacherId:string; sourceDate:string; sourceTime:string; minutes:number
  termId?:string; start?:string; end?:string; sessions?:number; original?:string; originalCurrency?:Currency
  amount?:string; currency?:Currency; minute?:string; renewal?:string
  occurrences?:Occurrence[]
  sources?:MoveSource[]
}
export type Busy = {teacherId:string; date:string; time:string; duration:number; studentId?:string}
export type BookingView = {
  busy:Busy[]; groups:string[]; manual:string[]; counters:ReturnType<typeof changeCounts>[]
  deliverable?:string[]; deliveryRevision?:number; unavailable?:UnavailableSeat[]
  protectedLessons?:string[]; paidMoves?:UnavailableSeat[]; pendingPaidMoveTerms?:string[]
}
type Reason = NonNullable<Ticket['scheduleReason']>
const fields = (x:object,names:string[])=>Object.keys(x).every(k=>names.includes(k))
const key = (x:unknown) => typeof x==='string' && /^[a-zA-Z0-9][\w.:-]{0,119}$/.test(x) && !Object.hasOwn(Object.prototype,x)
const day = (x:unknown)=>typeof x==='string' && !!parseDate(x)
const time = (x:unknown)=>typeof x==='string' && validTime(x)
const positive = (n:number,max:number)=>Number.isInteger(n) && n>0 && n<=max
export function validBooking(value:unknown):value is Booking {
  if (!value || typeof value!=='object' || Array.isArray(value)) return false
  const b=value as Booking
  const base=['kind','teacherId','sourceDate','sourceTime','minutes']
  if (!key(b.teacherId) || !day(b.sourceDate) || !time(b.sourceTime) || !positive(b.minutes,720)) return false
  if (b.kind==='direct' || b.kind==='free' || b.kind==='review') return fields(b,base)
  if (!key(b.termId) || !day(b.start) || !day(b.end) || !positive(b.sessions!,10000) ||
      !isAmount(b.amount!) || !isCurrency(b.currency!) || b.original!==undefined && !isAmount(b.original)) return false
  if (b.originalCurrency!==undefined && (!b.original || !isCurrency(b.originalCurrency))) return false
  const priced=[...base,'termId','start','end','sessions','amount','currency','original','originalCurrency']
  if (b.kind==='paid') return fields(b,[...priced,'sources']) && (b.sources===undefined ||
    Array.isArray(b.sources) && positive(b.sources.length,498) &&
    b.sources.every(s=>s && typeof s==='object' && fields(s,['id','date','time','duration']) &&
      key(s.id) && day(s.date) && time(s.time) && positive(s.duration,720)))
  if (b.renewal!==undefined && (!key(b.renewal) || !b.original || !b.originalCurrency)) return false
  return b.kind==='hold' && fields(b,[...priced,'minute','occurrences','renewal']) && isAmount(b.minute!) &&
    Array.isArray(b.occurrences) && positive(b.occurrences.length,498) &&
    b.occurrences.every(o=>o && typeof o==='object' && fields(o,['id','date','time']) &&
      (o.id===undefined || key(o.id)) && day(o.date) && time(o.time))
}

export function changeCounts(data:Academy,studentId:string,year:string) {
  let free=0, paid=0, prayer=0
  const used=new Set<Reason>()
  const counted=new Set<string>()
  const approvedSeasonal=new Set<Reason>()
  for (const t of data.tickets) {
    if (t.kind!=='change' || t.changeType!=='permanent' || t.studentId!==studentId ||
        !['pending','approved'].includes(t.status) || !Number.isFinite(Date.parse(t.createdAt)) ||
        !clockAt(new Date(t.createdAt)).date.startsWith(year+'-')) continue
    const reason=t.scheduleReason
    const seasonal=reason==='ramadan'||reason==='school'||reason==='holiday'
    // An older seasonal approval uses that allowance. Never infer a
    // payment from an unpriced legacy request or a free-text explanation.
    if (seasonal && (!t.booking || t.booking.kind==='free')) used.add(reason)
    if (t.status!=='approved') continue
    if (t.booking?.kind==='paid') {paid++; continue}
    const group=t.batchId||t.id
    if (counted.has(group)) continue
    if (reason==='prayer') prayer++
    else if (seasonal && !t.receiptRequested && !approvedSeasonal.has(reason)) {
      free++
      approvedSeasonal.add(reason)
    }
    else continue
    counted.add(group)
  }
  return {studentId,year,free,paid,prayer,used:[...used]}
}

export function countersFor(data:Academy,studentId:string,day:string,view?:BookingView) {
  const year=day.slice(0,4)
  return view?.counters.find(c=>c.studentId===studentId && c.year===year) ?? changeCounts(data,studentId,year)
}

export const proofWindowMs=24*60*60*1000

export function deadline(t:Ticket) {
  if (t.booking?.kind!=='hold') return
  const until=Date.parse(t.createdAt)+proofWindowMs
  if (Number.isFinite(until)) return new Date(until).toISOString()
}

export function matchesReceipt(t:Ticket,e:Entry) {
  const b=t.booking, f=e.fields, due=deadline(t)
  const submitted=Date.parse(e.createdAt)
  return !!b?.amount && e.kind==='receipt' && e.authorId===t.submittedBy && e.studentId===t.studentId &&
    !e.staffId && !e.recipientId && f.purpose==='change' && f.changeId===t.id &&
    f.amount===b.amount && f.currency===b.currency && submitted>=Date.parse(t.createdAt) &&
    (!due || submitted<Date.parse(due)) && !!attachmentInfo(f.attachment)
}

export function evidence(t:Ticket,entries:Entry[],now=Date.now()) {
  return entries.filter(e=>e.fields.changeId===t.id && (e.fields.status==='pending' || e.fields.status==='approved') &&
    matchesReceipt(t,e) && Date.parse(e.createdAt)<=now)
}

export function expired(t:Ticket,entries:Entry[],now:number) {
  const until=deadline(t)
  return t.status==='pending' && !!until && now>=Date.parse(until) && !evidence(t,entries,now).length
}

// A nonempty ID means the request edits that original lesson. Extra lessons
// are independent additions, even when they use the same reference lesson.
export function heldLessons(t:Ticket,sources=t.booking?.sources):Lesson[] {
  const b=t.booking
  if (t.status!=='pending' || !b) return []
  const {teacherId}=b
  if (b.kind==='paid' && t.requestedDate && day(t.requestedDate) && t.requestedTime && day(b.sourceDate)) {
    const date=t.requestedDate, time=t.requestedTime
    return (sources ?? [{id:t.lessonId??'',date:b.sourceDate,duration:b.minutes}]).map(o=>({
      id:o.id,teacherId,studentIds:[t.studentId],activity:'online',status:'scheduled',title:'',titleEn:'',
      date:shiftedDate(b.sourceDate,date,o.date),time,duration:o.duration}))
  }
  if (b.kind!=='hold' || !b.occurrences || !t.duration) return []
  return b.occurrences.map(o=>({id:o.id??'',teacherId,studentIds:[t.studentId],activity:'online',
    date:o.date,time:o.time,duration:t.duration!,status:'scheduled',title:'',titleEn:''}))
}

function legacyProposal(t:Ticket) {
  return !t.booking && t.kind==='change' && t.status==='pending' && day(t.requestedDate) && time(t.requestedTime) &&
    (t.changeType==='permanent' || t.changeType==='duration' || t.changeType==='extra')
}

// Older proposals can accept a linked receipt without a frozen fee. Compare
// only identifiable dates. Never infer a price or a deadline from that link.
function legacyLessons(data:Academy,t:Ticket,now:number) {
  const source=data.lessons.find(l=>l.id===t.lessonId && l.studentIds.includes(t.studentId))
  if (!source || source.activity!=='online') return []
  const date=t.requestedDate!, time=t.requestedTime!, studentIds=[t.studentId]
  if (t.changeType==='extra') {
    const count=t.requestedWeeks??1
    return positive(count,52) ? Array.from({length:count},(_,i)=>({...source,id:'',studentIds,
      status:'scheduled' as const,date:plusDays(date,i*7),time,duration:t.duration??source.duration})) : []
  }
  const series=seriesChoices(data,t,clockAt(new Date(now)).date)
  if (t.changeType==='duration') return series.filter(l=>l.date>=date).map(l=>({...l,studentIds,duration:t.duration??l.duration}))
  return series.map(l=>({...l,studentIds,date:shiftedDate(source.date,date,l.date),time}))
}

// Increases have a 24-hour hold. Permanent fees have no proof deadline.
// Before proof, a deliverable proposal excludes competing payment offers
// only. Staff can still edit the calendar. Stale proposals protect nothing.
export function reservation(data:Academy,t:Ticket,now:number,offers=false) {
  if (t.status!=='pending' || !Number.isFinite(now)) return []
  if (!t.booking) {
    if (!offers || !legacyProposal(t) || !data.entries.some(e=>e.kind==='receipt' && e.fields.purpose==='change' &&
        e.fields.changeId===t.id && e.studentId===t.studentId && e.authorId===t.submittedBy &&
        (e.fields.status==='pending' || e.fields.status==='approved'))) return []
    return legacyLessons(data,t,now).filter(l=>lessonStart(l)>now)
  }
  if (t.booking.kind==='hold') return expired(t,data.entries,now)?[]:heldLessons(t)
  if (t.booking.kind!=='paid' || !validBooking(t.booking)) return []
  if (!evidence(t,data.entries,now).length && (!offers || deliveryIssue(data,t,now,undefined,false))) return []
  return heldLessons(t,moveSources(data,t,clockAt(new Date(now)).date))
}

export function reserved(data:Academy,now=Date.now(),offers=false,except?:string) {
  return data.tickets.flatMap(t=>t.id===except?[]:reservation(data,t,now,offers))
}

/** Another student's scheduled transfer already has this teacher at this time. */
export function claimedBy(data:Academy,lesson:Lesson) {
  return claims(data).some(c=>c.id!==lesson.id && c.teacherId===lesson.teacherId && overlap(c,lesson))
}

export function competing(a:Lesson,b:Lesson) {
  return !!a.id && a.id===b.id || overlap(a,b)
}

export function blockedTimes(data:Academy,studentId:string,now:number,view?:BookingView,except?:string) {
  const blocks=[...reserved(data,now,true,except),...claims(data,studentId)]
  for (const b of view?.busy??[]) {
    if (b.studentId && b.studentId!==studentId) continue
    blocks.push({...b,id:'',studentIds:[],activity:'online',title:'',titleEn:'',status:'scheduled'})
  }
  return blocks
}

function minute(l:Lesson) { return Date.parse(l.date) / 60000 + Number(l.time.slice(0,2))*60 + Number(l.time.slice(3)) }
export function overlap(a:Lesson,b:Lesson) {
  if (a.status==='cancelled' || b.status==='cancelled' ||
      (a.teacherId!==b.teacherId && !a.studentIds.some(s=>b.studentIds.includes(s)))) return false
  const endA=lessonEnd(a), endB=lessonEnd(b)
  if (Number.isFinite(endA) && Number.isFinite(endB)) return lessonStart(a)<endB && lessonStart(b)<endA
  // Preserve the wall-clock conflict check for ambiguous legacy imports.
  const startA = minute(a), startB = minute(b)
  return startA < startB + b.duration && startB < startA + a.duration
}

export function published(data:Academy,lesson:Lesson,originalMinutes=0) {
  const start=minuteOfDay(lesson.time)
  return data.entries.some(e=>e.kind==='slot' && !e.studentId && !e.recipientId &&
    e.staffId===lesson.teacherId && e.fields.active==='1' && validSlot(e.fields) &&
    Number(e.fields.day)===weekday(lesson.date) && minuteOfDay(e.fields.time)<=start+originalMinutes &&
    start+lesson.duration<=minuteOfDay(e.fields.time)+Number(e.fields.duration))
}

// An extra keeps its own dates and price. Applying an independent request
// to its reference lesson must not strand the extra. Accept only the exact
// result of a recorded decision, never an arbitrary timetable edit.
function adjustedExtra(data:Academy,t:Ticket,source:Lesson) {
  const b=t.booking!
  let when=source.date===b.sourceDate && source.time===b.sourceTime
  let length=source.duration===b.minutes
  for (const r of data.tickets) {
    if (r.status!=='approved' || r.kind!=='change' || r.studentId!==t.studentId ||
        r.booking?.teacherId!==source.teacherId || !(Date.parse(r.handledAt??'')>=Date.parse(t.createdAt))) continue
    if (r.changeType==='duration' && r.booking.kind==='hold' && r.duration===source.duration &&
        r.booking.occurrences?.some(o=>o.id===source.id)) length=true
    if (r.changeType==='permanent' && r.booking.kind==='paid' && r.requestedDate && r.requestedTime===source.time &&
        r.appliedLessonIds?.includes(source.id)) {
      const original=r.booking.sources?.find(s=>s.id===source.id)?.date ?? (r.lessonId===source.id?r.booking.sourceDate:undefined)
      if (original && shiftedDate(r.booking.sourceDate,r.requestedDate,original)===source.date) when=true
    }
  }
  return when && length
}

// The anchor can finish while a family pays for later extras or extensions.
// A lesson being changed must itself still be editable.
export function bookingSource(data:Academy,t:Ticket,now:number,confirmed=false) {
  const b=t.booking, source=data.lessons.find(l=>l.id===t.lessonId)
  if (!b || !source || source.teacherId!==b.teacherId || source.activity!=='online' || !source.studentIds.includes(t.studentId) ||
      !data.people.some(p=>p.id===b.teacherId && p.active && p.role==='teacher') ||
      !data.students.some(s=>s.id===t.studentId && s.teacherId===b.teacherId)) return
  if ((source.date!==b.sourceDate || source.time!==b.sourceTime || source.duration!==b.minutes) &&
      !(t.changeType==='extra' && b.kind==='hold' && (confirmed || adjustedExtra(data,t,source)))) return
  const finishedAnchor=source.status==='complete' && (b.kind==='hold' || b.kind==='review') &&
    !b.occurrences?.some(o=>o.id===source.id) && lessonEnded(source,now)
  if (source.status==='scheduled' || finishedAnchor) return source
}

export type BookingIssue=DestinationIssue|'term'|'renewal'|'renewalUnavailable'|'source'|'time'|'clock'|'schedule'|'deadline'|'closed'

export function awaitingRenewal(t:Pick<Ticket,'booking'>,now=Date.now()) {
  const b=t.booking
  return !!b?.renewal && !!b.start && clockAt(new Date(now)).date<b.start
}

// Recheck the accepted tuition and term, never the mutable fee editor.
export function bookingTerm(data:Academy,t:Ticket,now:number) {
  const b=t.booking
  if (!b?.termId) return
  const day=clockAt(new Date(now)).date
  const next=b.renewal && renewalTarget(data,t.studentId,b.termId,b.renewal,day)
  if (b.renewal && (!next || next.tuition?.amount!==b.original || next.tuition?.currency!==b.originalCurrency)) return
  const term=next ? next.term : data.subscriptions.find(s=>s.id===b.termId)
  if (term && term.studentId===t.studentId && term.activity==='online' && term.status==='active' &&
      term.sessions===b.sessions && term.start===b.start && term.end===b.end && term.end>=day &&
      data.students.some(s=>s.id===t.studentId && s.activity==='online')) return term
}

export function activeReviewTerm(data:Academy,studentId:string,date:string) {
  const terms=data.subscriptions.filter(s=>s.studentId===studentId && s.activity==='online' &&
    s.status!=='expired' && s.start<=date && date<=s.end)
  if (terms.length===1 && terms[0].status==='active' &&
      data.students.some(s=>s.id===studentId && s.activity==='online')) return terms[0]
}

// This is a delivery check, independent of whether proof is already on file.
// Prices stay frozen at acceptance. Never try to re-quote against a new fee row.
export function bookingIssue(data:Academy,t:Ticket,now=Date.now(),actor?:Actor,snapshot=data):BookingIssue|undefined {
  return deliveryIssue(data,t,now,actor,true,snapshot)
}

// Test the timetable on its own when deciding whether an unpaid move is
// still a live proposal. Compare live proposals separately to avoid cycles.
function deliveryIssue(data:Academy,t:Ticket,now:number,actor:Actor|undefined,compare:boolean,snapshot=data):BookingIssue|undefined {
  const b=t.booking
  const view=actor?.bookingView, unavailable=view?.unavailable
  // A local receipt preview has a new revision but retains the same ticket
  // and lesson records. Never reuse a projection for a modified calendar.
  const confirmed=view?.deliveryRevision===snapshot.revision && view.deliverable?.includes(t.id) &&
    snapshot.lessons===data.lessons && snapshot.tickets===data.tickets
  if (!Number.isFinite(now)) return 'closed'
  if (!b || b.kind==='free' || b.kind==='direct') {
    if (t.kind!=='change' && t.kind!=='makeup' || !t.requestedDate) return
    const source=data.lessons.find(l=>l.id===t.lessonId && l.studentIds.includes(t.studentId))
    if (!source || source.activity!=='online') return
    const today=clockAt(new Date(now)).date
    // Older requests can ask for a receipt after the office has applied
    // the change. Do not reinterpret a delivered lesson as a future move.
    if (t.status==='approved' && t.requestedDate<today) return
    if (legacyProposal(t)) {
      if (view && !confirmed) return 'schedule'
      const other=reserved(data,now,true,t.id)
      if (other.length && legacyLessons(data,t,now).some(l=>other.some(r=>competing(l,r)))) return 'schedule'
    }
    if (t.kind==='change' && (!t.changeType || t.changeType==='temporary' || t.changeType==='permanent'))
      return moveIssue(data,t.studentId,source,t,today,unavailable)
    const issue=destinationCheck(data,t.studentId,unavailable)
    // Older unpriced requests lack frozen occurrences. Until the office
    // selects a subset, check all dates explicitly proposed for payment.
    if (t.status==='pending' && t.changeType==='extra' && t.requestedWeeks && day(t.requestedDate)) {
      if (!positive(t.requestedWeeks,52)) return 'schedule'
      for (let i=1;i<t.requestedWeeks;i++) {
        const blocked=issue({activity:'online',date:plusDays(t.requestedDate,7*i)})
        if (blocked) return blocked
      }
    }
    if (t.changeType==='duration') {
      for (const lesson of seriesChoices(data,t,today)) {
        if (lesson.date<t.requestedDate || t.status!=='pending' && lesson.date!==t.requestedDate) continue
        const blocked=issue(lesson)
        if (blocked) return blocked
      }
    }
    return issue({activity:source.activity,date:t.requestedDate})
  }
  if (b.kind==='review') {
    if (!bookingSource(data,t,now)) return 'source'
    if (!t.requestedDate || !activeReviewTerm(data,t.studentId,t.requestedDate)) return 'term'
    if (!t.requestedTime || !(lessonStart({date:t.requestedDate,time:t.requestedTime})>now)) return 'time'
    const target=t.changeType==='duration' && seriesChoices(data,t,clockAt(new Date(now)).date)
      .find(l=>l.date===t.requestedDate && l.time===t.requestedTime)
    return destinationCheck(data,t.studentId,unavailable)(target || {activity:'online',date:t.requestedDate})
  }
  if (t.status!=='pending' || t.kind!=='change' || !validBooking(b) ||
      !Number.isFinite(Date.parse(t.createdAt)) || Date.parse(t.createdAt)>now) return 'closed'
  if (expired(t,data.entries,now)) return 'deadline'
  const source=bookingSource(data,t,now,confirmed)
  if (!source) return 'source'
  const term=bookingTerm(data,t,now)
  if (!term) return b.renewal ? 'renewalUnavailable' : 'term'
  const {requestedDate:date,requestedTime:at,starts,duration}=t
  if (!date || !day(date) || !at || !time(at) || !starts || !day(starts) || date<starts) return 'schedule'
  const future=(l:Pick<Lesson,'date'|'time'>)=>lessonStart(l)>now
  const locked=(l:Lesson)=>l.status!=='scheduled' || data.evaluations.some(e=>e.lessonId===l.id)
  const candidates:Lesson[]=[]
  if (b.kind==='paid') {
    if (t.changeType!=='permanent' || starts!==(date<source.date?date:source.date) ||
        source.date<term.start || source.date>term.end || (source.date===date && source.time===at)) return 'schedule'
    const today=clockAt(new Date(now)).date
    if (!future(source) || !future({date,time:at})) return 'time'
    const issue=moveIssue(data,t.studentId,source,t,today,unavailable)
    if (issue) return issue
    const originals=seriesChoices(data,t,today), quoted=b.sources??originals
    if (originals[0]?.id!==source.id || originals.length!==quoted.length) return 'source'
    const moves=heldLessons(t,quoted)
    for (const [i,old] of originals.entries()) {
      const frozen=quoted[i], moved=moves[i]
      if (old.id!==frozen.id || old.date!==frozen.date || old.time!==frozen.time || old.duration!==frozen.duration ||
          data.tickets.some(r=>r.lessonId===old.id && r.studentId!==t.studentId)) return 'source'
      if (!future(old) || !future(moved)) return 'time'
      // Splitting a group leaves the other participants in the original room.
      if (old.studentIds.length!==1 && overlap(old,moved)) return 'schedule'
      candidates.push(moved)
    }
  } else {
    const occurrences=b.occurrences!
    const extend=t.changeType==='duration'
    const check=destinationCheck(data,t.studentId,unavailable)
    if (!duration || !positive(duration,720) || (extend ? duration<=b.minutes :
        t.changeType!=='extra' || t.requestedWeeks!==occurrences.length || date.slice(0,7)!==starts.slice(0,7)) ||
        occurrences[0].date!==date || occurrences[0].time!==at ||
        BigInt(b.minute!)*BigInt(duration-(extend?b.minutes:0))*BigInt(occurrences.length)!==BigInt(b.amount!)) return 'schedule'
    for (const [index,o] of occurrences.entries()) {
      if (!future(o)) return 'time'
      if (b.renewal && o.date===term.start && o.time==='00:00') return 'time'
      if (o.date<term.start || o.date>term.end) return 'term'
      const issue=check({activity:'online',date:o.date,id:extend?o.id:undefined})
      if (issue) return issue
      if (extend) {
        const old=data.lessons.find(l=>l.id===o.id)
        if (!old || locked(old) || old.date!==o.date || old.time!==o.time || old.duration!==b.minutes ||
            old.studentIds.length!==1 || old.studentIds[0]!==t.studentId || old.teacherId!==b.teacherId ||
            old.activity!=='online' || old.title!==source.title || old.time!==source.time ||
            weekday(old.date)!==weekday(source.date) || (index>0 && old.date<=occurrences[index-1].date)) return 'source'
        candidates.push({...old,duration})
      } else {
        if (o.id || o.date!==plusDays(date,index*7) || o.time!==at || o.date.slice(0,7)!==date.slice(0,7)) return 'schedule'
        candidates.push({...source,id:'',status:'scheduled',date:o.date,time:o.time,duration,studentIds:[t.studentId]})
      }
    }
  }
  // Family and branch snapshots omit private rosters, draft attendance and
  // other families' holds. Require a positive full-calendar result, then
  // independently recheck the visible facts and elapsed time on this device.
  if (view && !confirmed) return 'schedule'
  const otherHolds=compare ? reserved(data,now,true,t.id) : []
  for (const l of candidates) {
    if (!published(data,l,t.changeType==='duration'?b.minutes:0) ||
        data.lessons.some(other=>other.id!==l.id && overlap(other,l)) ||
        otherHolds.some(other=>competing(l,other))) return 'schedule'
  }
}

export function requiresReview(data:Academy,lesson:Lesson,studentId:string) {
  return !!lesson.season || data.evaluations.some(e=>e.lessonId===lesson.id) ||
    data.tickets.some(t=>t.lessonId===lesson.id && (t.studentId!==studentId ||
      t.status==='pending' || t.kind==='excuse' && t.status==='approved'))
}

// Only return occupied portions of published windows and IDs already visible
// to this account. Keep other families' calendars and reasons private.
export function withBookingView(actor:Actor,data:Academy,now=new Date(),scoped?:Academy):Actor {
  if (actor.bookingView) {
    actor={...actor}
    delete actor.bookingView
  }
  const branch=actor.role==='coordinator' && actor.branchScope!==undefined && !!scoped
  if (actor.role!=='parent' && !branch) return actor
  const linked=new Set(actor.studentIds)
  const payable=(branch?scoped!:data).tickets.filter(t=>t.status==='pending' && linked.has(t.studentId) &&
    (branch || t.submittedBy===actor.id) && (t.booking?.kind==='hold' || t.booking?.kind==='paid' || legacyProposal(t)))
  const delivery=payable.length ? {deliveryRevision:data.revision,
    deliverable:payable.filter(t=>!bookingIssue(data,t,now.getTime())).map(t=>t.id)} : undefined
  if (branch) return delivery ? {...actor,bookingView:{busy:[],groups:[],manual:[],counters:[],...delivery}} : actor
  const assigned=new Map(data.students.filter(s=>linked.has(s.id)).map(s=>[s.id,s.teacherId]))
  const teachers=new Set(assigned.values())
  const current=clockAt(now).date
  const previous=plusDays(current,-1)
  const slots=data.entries.filter(e=>e.kind==='slot' && e.staffId && teachers.has(e.staffId) &&
    !e.studentId && !e.recipientId && e.fields.active==='1' && validSlot(e.fields))
  const busy:Busy[]=[], groups:string[]=[], manual:string[]=[]
  const unavailable:UnavailableSeat[]=[]
  const excused=new Set(data.tickets.filter(t=>t.kind==='excuse' && t.status==='approved' &&
    linked.has(t.studentId)).map(t=>JSON.stringify([t.studentId,t.lessonId])))
  const holds=reserved(data,now.getTime(),true)
  const protectedIds=new Set(holds.map(l=>l.id).filter(Boolean)), protectedLessons:string[]=[]
  // Say only that the teacher is busy, never who is moving.
  const promised=claims(data).map((l):Lesson=>({...l,id:'',studentIds:[]}))
  const reservedRows=new Set([...holds,...promised])
  for (const l of [...data.lessons,...holds,...promised]) {
    if (l.status==='cancelled' || l.date<previous) continue
    const child=l.studentIds.find(id=>linked.has(id))
    if (!child && !teachers.has(l.teacherId)) continue
    if (child && !reservedRows.has(l)) {
      // Other guardians' requests are private. Project only the affected
      // visible seat, independently for siblings who share the same room.
      for (const studentId of l.studentIds) if (linked.has(studentId) && excused.has(JSON.stringify([studentId,l.id])))
        unavailable.push({studentId,lessonId:l.id})
      if (l.studentIds.length>1) groups.push(l.id)
      if (protectedIds.has(l.id)) protectedLessons.push(l.id)
      if (requiresReview(data,l,child)) manual.push(l.id)
      continue
    }
    for (const e of slots) {
      // A protected meeting with another teacher takes only the linked
      // student's time. Expose the block on the current teacher's calendar.
      const seat=e.staffId!==l.teacherId ? l.studentIds.find(id=>assigned.get(id)===e.staffId) : undefined
      if (!e.staffId || e.staffId!==l.teacherId && !seat) continue
      const start=minuteOfDay(e.fields.time), end=start+Number(e.fields.duration)
      const at=minuteOfDay(l.time)
      for (const offset of at+l.duration>1440 ? [0,1] : [0]) {
        const date=offset?plusDays(l.date,1):l.date
        if (date<current || weekday(date)!==Number(e.fields.day)) continue
        const from=Math.max(start,at-offset*1440), to=Math.min(end,at+l.duration-offset*1440)
        if (to<=from) continue
        const time=String(Math.floor(from/60)).padStart(2,'0')+':'+String(from%60).padStart(2,'0')
        busy.push({teacherId:e.staffId,date,time,duration:to-from,...(seat?{studentId:seat}:{})})
      }
    }
  }
  const counters=actor.studentIds.map(id=>countersFor(data,id,current))
  return {...actor,bookingView:{busy,groups,manual,counters,deliveryRevision:data.revision,...delivery,
    ...(unavailable.length?{unavailable}:{}),...(protectedLessons.length?{protectedLessons}:{}),...paidMoveProjection(data,actor,current)}}
}

export function recordId(prefix:string,id:string,rows:{id:string}[]) {
  const base=(prefix+'-'+id).slice(0,100)
  let result=base
  for (let i=1;rows.some(row=>row.id===result);i++) result=base+'-'+i
  return result
}

export function maintenance(data:Academy,now:Date):Mutation[] {
  const changes:Mutation[]=[], notices=[...data.notices]
  for (const ticket of data.tickets) {
    if (!expired(ticket,data.entries,now.getTime())) continue
    changes.push({collection:'tickets',record:{...ticket,status:'cancelled',handledBy:'booking-clock',
      handledAt:now.toISOString()}})
    const notice={id:recordId('release',ticket.id,notices),studentId:ticket.studentId,
      date:clockAt(now).date,read:false,route:{name:'request' as const,id:ticket.id},
      title:'انتهت مهلة الحجز',titleEn:'Booking window ended',
      body:'أُلغي طلب الزيادة لعدم وجود إيصال مطابق خلال 24 ساعة. لم تتغيّر حصصك الأصلية. إن دفعت فتواصل مع الإدارة ولا تدفع مجددًا.',
      bodyEn:'The request was cancelled without a matching receipt within 24 hours. Your original lessons are unchanged. If you paid, contact the office. Do not pay again.'}
    notices.push(notice)
    changes.push({collection:'notices',record:notice})
  }
  return changes
}
