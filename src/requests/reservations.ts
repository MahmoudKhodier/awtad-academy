import { duplicateMakeup, linkedMakeup } from '../postponements/roster.ts'
import type { Academy, Actor, Entry, Lesson, Mutation, Ticket } from '../core/types'
import { clockAt } from '../core/time.ts'
import { lessonEnded, lessonStart } from '../core/lessonTime.ts'
import { applyBatch } from '../core/records.ts'
import { lessonLocked, overlap } from '../office/rules.ts'
import { advance, appointments, sameTime } from './calendar.ts'
import { cairoInstant } from './cairo.ts'
import { familyScope } from './scope.ts'
import { changeTerms } from './terms.ts'
import { claimedBy, activeReviewTerm, awaitingRenewal, bookingIssue, bookingSource, bookingTerm, evidence, expired, heldLessons, matchesReceipt, proofWindowMs, reservation,
  recordId, validBooking, type Booking } from './booking.ts'
import { validFeeEdit } from './feeWindows.ts'
import { destinationCheck, moveSources } from './series.ts'

export { deadline, maintenance, validBooking, withBookingView, type Booking, type BookingView } from './booking.ts'

function requireBooking(value:unknown):asserts value {
  if (!value) throw new Error('INVALID')
}

// Only validated primitive fields and the ordered occurrence list participate.
// Comparing values avoids depending on JSON object key order.
function sameBooking(a?:Booking,b?:Booking) {
  if (!a || !b) return a===b
  if (!validBooking(a) || !validBooking(b)) return false
  const {occurrences:left,sources:from,...x}=a, {occurrences:right,sources:to,...y}=b
  return Object.keys(x).length===Object.keys(y).length && (Object.keys(x) as (keyof typeof x)[]).every(k=>x[k]===y[k]) &&
    from?.length===to?.length && (!from || from.every((o,i)=>o.id===to![i].id && sameTime(o,to![i]) && o.duration===to![i].duration)) &&
    left?.length===right?.length && (!left || left.every((o,i)=>o.id===right![i].id && sameTime(o,right![i])))
}

export function currentTerms(data:Academy,t:Ticket,now=Date.now(),actor?:Actor) {
  const b=t.booking
  return !bookingIssue(data,t,now,actor) && (!b || b.kind!=='free' && b.kind!=='direct' || !!bookingSource(data,t,now))
}

// Offline demo saves also have to deliver every agreed lesson in this batch.
// Comparing to the pre-save schedule prevents reusing an unrelated booking.
function fulfilled(before:Academy,after:Academy,t:Ticket,now:number) {
  const b=t.booking!
  if (!after.students.some(s=>s.id===t.studentId && s.activity==='online' && s.teacherId===b.teacherId) ||
      !after.people.some(p=>p.id===b.teacherId && p.role==='teacher' && p.active)) return false
  const targets=b.occurrences??[{date:t.requestedDate!,time:t.requestedTime!,id:t.lessonId}]
  return targets.every(o=>after.lessons.some(l=>sameTime(l,o) && l.status==='scheduled' && lessonStart(l)>now &&
    l.duration===(b.kind==='paid'?b.minutes:t.duration??b.minutes) && l.activity==='online' && l.teacherId===b.teacherId &&
    l.studentIds.length===1 && l.studentIds[0]===t.studentId &&
    (o.id?l.id===o.id:!before.lessons.some(old=>old.id===l.id))))
}

function direct(before:Academy,after:Academy,t:Ticket,actor:Actor,now:Date):Mutation[] {
  const source=before.lessons.find(l=>l.id===t.lessonId)
  const scope=familyScope({actor,student:before.students.find(s=>s.id===t.studentId),data:before})
  const {requestedDate:date,requestedTime:time}=t
  requireBooking(scope && source && date && time && !lessonLocked(before,source) && !t.batchId &&
    source.studentIds.every(id=>before.students.some(s=>s.id===id && s.teacherId===source.teacherId)))
  const original=cairoInstant(source.date,source.time), next=cairoInstant(date,time)
  // Splitting a group make-up would separate it from the students it is owed to.
  requireBooking(source.studentIds.length===1 || !linkedMakeup(before,source.id))
  requireBooking(original && original-now.getTime()>=21600000 && next && next>now.getTime())
  const calendar={...scope,data:before,bookingView:undefined}
  const offers=appointments(calendar,{move:'temporary',starts:'',duration:source.duration,lesson:source,instant:true},date,1,{...clockAt(now),stamp:now.getTime()})
  requireBooking(offers.some(o=>o.time===time) && !after.tickets.some(other=>other.id!==t.id &&
    other.lessonId===source.id && other.status==='pending'))
  const lesson={...source,studentIds:[t.studentId],date,time}
  const createdAt=now.toISOString()
  const from=source.date+' '+source.time, to=date+' '+time
  const body='تغيّر موعد الحلقة من '+from+' إلى '+to+' بتوقيت القاهرة.'
  const bodyEn='Lesson moved from '+from+' to '+to+' Cairo time.'
  const changes:Mutation[]=[
    {collection:'lessons',record:lesson},
    {collection:'tickets',record:{...t,status:'approved',handledAt:createdAt,handledBy:'booking-clock'}},
    {collection:'notices',record:{id:recordId('moved',t.id,after.notices),studentId:t.studentId,
      title:'تم تغيير موعد الحلقة',titleEn:'Lesson rescheduled',body,bodyEn,
      date:clockAt(now).date,read:false,route:{name:'lesson',id:source.id}}},
    {collection:'entries',record:{id:recordId('reschedule',t.id,after.entries),kind:'message',
      studentId:t.studentId,staffId:source.teacherId,authorId:'booking-clock',createdAt,
      fields:{title:'موعد جديد · Lesson rescheduled',body:body+'\n'+bodyEn,required:'0',senderName:'أوتاد · Awtad'}}},
  ]
  // The requester keeps the ID referenced by the ticket. Other participants
  // keep their original lesson and meeting. Never take the roster from the client.
  if (source.studentIds.length>1) changes.push({collection:'lessons',record:{...source,
    id:recordId('group',t.id,after.lessons),studentIds:source.studentIds.filter(id=>id!==t.studentId)}})
  return changes
}

function checkReceipt(entry:Entry,before:Academy,after:Academy,now:Date) {
  const t=after.tickets.find(t=>t.id===entry.fields.changeId)
  if (!t) return
  const old=before.entries.find(e=>e.id===entry.id)
  if (old && entry.fields.status==='rejected') return
  requireBooking(currentTerms(before,t,now.getTime()) && currentTerms(after,t,now.getTime()))
  if (!t.booking) return
  requireBooking(t.status==='pending' && matchesReceipt(t,entry) && Date.parse(entry.createdAt)<=now.getTime() &&
    (old ? entry.fields.status==='approved' && !awaitingRenewal(t,now.getTime()) : entry.fields.status==='pending') &&
    evidence(t,after.entries,now.getTime()).length===1 && !expired(t,before.entries,now.getTime()))
}

// Stamp the exact subset delivered, derived from the pre-edit calendar.
// A stored proposal alone cannot prove that a later week was moved.
function appliedMoves(before:Academy,after:Academy,pending:Ticket,day:string) {
  const targets=heldLessons(pending,moveSources(before,pending,day))
  const ids:string[]=[]
  for (const target of targets) {
    const old=before.lessons.find(l=>l.id===target.id)
    const next=after.lessons.find(l=>l.id===target.id)
    requireBooking(old && next)
    if (sameTime(old,next)) continue
    requireBooking(sameTime(next,target) && next.duration===target.duration && next.teacherId===target.teacherId &&
      next.status==='scheduled' && next.activity==='online' && next.studentIds.length===1 && next.studentIds[0]===pending.studentId)
    ids.push(target.id)
  }
  requireBooking(ids[0]===pending.lessonId)
  return ids
}

function checkHolds(before:Academy,after:Academy,changed:Set<string>,newIds:Set<string>,now:Date) {
  const stamp=now.getTime()
  for (const ticket of after.tickets) {
    // Resolve legacy move sources against the original calendar. A change
    // must not remove the very occurrence whose protection we are checking.
    const held=reservation({...before,entries:after.entries},ticket,stamp)
    const fresh=newIds.has(ticket.id)
    for (const l of held) {
      if (l.id && (fresh || changed.has(l.id))) {
        const original=after.lessons.find(old=>old.id===l.id)
        const completed=original?.status==='complete' && lessonEnded(original,now)
        const prior=before.lessons.find(old=>old.id===l.id)
        // A correction can restore an older mismatched source to the quote.
        // Older moves did not record the original dates of later lessons.
        const b=ticket.booking!
        const quoted=b.kind==='hold' ? {...l,duration:b.minutes} : b.sources?.find(s=>s.id===l.id) ??
          (l.id===ticket.lessonId ? {date:b.sourceDate,time:b.sourceTime,duration:b.minutes} : prior)
        requireBooking(original && prior && quoted && (original.status==='scheduled' || completed) && sameTime(quoted,original) &&
          original.duration===quoted.duration && original.teacherId===l.teacherId && original.title===prior.title &&
          original.activity===l.activity && original.studentIds.includes(ticket.studentId) && original.studentIds.length===prior.studentIds.length &&
          prior.studentIds.every(id=>original.studentIds.includes(id)))
      }
      // New requests already checked one another in the combined state.
      // A pre-existing conflict must not freeze unrelated calendar work.
      if (fresh && ticket.booking?.kind==='hold') requireBooking(lessonStart(l)>stamp+proofWindowMs)
      requireBooking(!after.lessons.some(other=>other.id!==l.id && (fresh || changed.has(other.id)) && overlap(other,l)))
    }
  }
}

export function bookingEffects(before:Academy,after:Academy,changes:Mutation[],actor:Actor,now:Date):Mutation[] {
  const tickets=changes.flatMap(m=>m.collection==='tickets'?[m.record]:[])
  const created=new Set<string>(), seasonal=new Map<string,string>()
  const effects:Mutation[]=[]
  const day={...clockAt(now),stamp:now.getTime()}
  for (const t of tickets) {
    const old=before.tickets.find(prev=>prev.id===t.id)
    requireBooking(t.appliedLessonIds===undefined)
    if (t.kind==='makeup' && (t.status==='pending' || t.status==='approved')) requireBooking(!duplicateMakeup(after,t))
    if (old) {
      requireBooking(sameBooking(old.booking,t.booking))
      if (t.status==='approved' && (t.kind==='change' || t.kind==='makeup')) {
        const issue=destinationCheck(after,t.studentId)
        for (const m of changes) if (m.collection==='lessons' && m.record.studentIds.includes(t.studentId))
          requireBooking(!issue(m.record))
      }
      if (t.kind==='makeup' && t.status==='approved') {
        // Remember which lesson pays this debt, so its student cannot be replaced later.
        const made=changes.flatMap(m=>m.collection==='lessons' && !before.lessons.some(l=>l.id===m.record.id) &&
          m.record.studentIds.length===1 && m.record.studentIds[0]===t.studentId ? [m.record.id] : [])
        if (made.length===1) effects.push({collection:'tickets',record:{...t,appliedLessonIds:made}})
      }
      if (!t.booking) continue
      const proof=evidence(t,after.entries,now.getTime())
      requireBooking(!t.receiptRequested && !proof.some(e=>e.fields.status==='pending'))
      if (t.status==='cancelled') requireBooking(!proof.length)
      if (t.status==='approved') {
        requireBooking(currentTerms(before,old,now.getTime()) && (!t.booking.amount ||
          proof.some(e=>e.fields.status==='approved') && fulfilled(before,after,t,now.getTime())))
        if (t.booking.termId) requireBooking(!awaitingRenewal(t,now.getTime()) && bookingTerm(after,t,now.getTime()))
        if (t.booking.kind==='paid') effects.push({collection:'tickets',record:{
          ...t,appliedLessonIds:appliedMoves(before,after,old,day.date)}})
        if (t.booking.kind==='review') {
          const edits=changes.flatMap(m=>m.collection==='lessons' && m.record.studentIds.includes(t.studentId)?[m.record]:[])
          requireBooking(edits.length && edits.every(l=>activeReviewTerm(after,t.studentId,l.date)))
        }
      }
      continue
    }
    if (t.kind!=='change') {
      requireBooking(!t.booking && (t.kind!=='makeup' || currentTerms(after,t,now.getTime())))
      continue
    }
    created.add(t.id)
    const expected=changeTerms(before,t.studentId,t,day,!!t.booking)
    requireBooking(expected!=='invalid' && sameBooking(expected,t.booking))
    if (expected?.kind!=='review') requireBooking(currentTerms(after,t,now.getTime()))
    if (!expected) continue
    requireBooking(t.status==='pending' && actor.role==='parent' && actor.id===t.submittedBy &&
      actor.studentIds.includes(t.studentId) && (expected.kind==='review' ? bookingSource(before,t,now.getTime()) :
        currentTerms(before,t,now.getTime())))
    if (expected.kind==='free' && t.scheduleReason!=='prayer') {
      const key=t.studentId+'/'+t.scheduleReason
      const group=t.batchId??t.id
      requireBooking(!seasonal.has(key) || seasonal.get(key)===group)
      seasonal.set(key,group)
    }
    if (expected.kind==='direct') {
      // One explicit one-off action per transaction. It cannot be combined
      // with an excuse, another move, or an unrelated effect.
      requireBooking(changes.length===1)
      effects.push(...direct(before,after,t,actor,now))
    }
    if (expected.kind==='paid' || expected.kind==='free') {
      const lesson=before.lessons.find(l=>l.id===t.lessonId)!
      const student=before.students.find(s=>s.id===t.studentId)
      const scope=familyScope({actor,student,data:before})
      requireBooking(scope && t.requestedDate && t.requestedTime && t.starts===(t.requestedDate<lesson.date?t.requestedDate:lesson.date) &&
        advance(lesson,day).future &&
        appointments({...scope,data:before,bookingView:undefined},{lesson,move:'permanent',starts:'',duration:lesson.duration},
          t.requestedDate,1,day).some(slot=>slot.time===t.requestedTime))
    }
  }
  for (const m of changes) {
    if (m.collection==='entries' && m.record.kind==='receipt' && m.record.fields.changeId)
      checkReceipt(m.record,before,after,now)
  }
  const final=effects.length?applyBatch(after,effects):after
  const edited=new Set([...changes,...effects].flatMap(m=>m.collection==='lessons'?[m.record.id]:[]))
  for (const m of effects) if (m.collection==='lessons')
    requireBooking(!final.lessons.some(l=>l.id!==m.record.id && overlap(l,m.record)) && !claimedBy(before,m.record))
  if (edited.size || created.size) checkHolds(before,final,edited,created,now)
  return effects
}

export function demoBookings(before:Academy,changes:Mutation[],actor:Actor,now:Date) {
  const stamped=changes.map((m):Mutation=>{
    if (m.collection==='tickets' && m.record.kind==='change' && !before.tickets.some(t=>t.id===m.record.id))
      return {...m,record:{...m.record,createdAt:now.toISOString()}}
    if (m.collection==='entries' && m.record.kind==='receipt' && m.record.fields.changeId &&
        !before.entries.some(e=>e.id===m.record.id))
      return {...m,record:{...m.record,createdAt:now.toISOString()}}
    return m
  })
  const after=applyBatch(before,stamped)
  for (const m of stamped) if (m.collection==='entries' && m.record.kind==='bookingFees') {
    const old=before.entries.find(e=>e.id===m.record.id)
    requireBooking(actor.role==='manager' && m.record.authorId===(old?.authorId??actor.id) &&
      validFeeEdit(before,after,m.record,old,clockAt(now).date))
  }
  const effects=bookingEffects(before,after,stamped,actor,now)
  return [...stamped.filter(m=>!effects.some(next=>next.collection===m.collection && next.record.id===m.record.id)),...effects]
}
