import type {Academy, Actor, Entry, Lang, Lesson, T, Ticket} from '../core/types.ts'
import {fullDate, parseDate} from '../core/time.ts'
import {isAmount, isCurrency} from '../finance/money.ts'
import {moveSources, shiftedDate} from '../requests/series.ts'
import {lessonTermHoldFor} from './access.ts'
import {canReadTuition, nextTerm, plans, renewalWindow, type Plan} from './terms.ts'

type Seat = {studentId:string; lessonId:string}

// The ledger is the source of payment status, including legacy moves that
// predate frozen prices. A fee quote or an office request for proof is not
// a payment. Never infer the payer or a date from free text.
function approvedMoves(data:Academy,students:Set<string>) {
  const receipts=new Map<string,Entry[]>()
  for (const e of data.entries) {
    const f=e.fields
    if (e.kind!=='receipt' || !e.studentId || !students.has(e.studentId) || e.recipientId || e.staffId ||
        f.status!=='approved' || f.purpose!=='change' || !f.changeId || !isAmount(f.amount) || !isCurrency(f.currency)) continue
    const rows=receipts.get(f.changeId)??[]
    rows.push(e)
    receipts.set(f.changeId,rows)
  }
  return data.tickets.filter(t=>t.kind==='change' && t.changeType==='permanent' &&
    (t.status==='approved' || t.status==='pending') && (!t.booking || t.booking.kind==='paid') &&
    students.has(t.studentId) && !!t.submittedBy && receipts.get(t.id)?.some(e=>e.studentId===t.studentId &&
      e.authorId===t.submittedBy && (!t.booking || t.booking.amount===e.fields.amount && t.booking.currency===e.fields.currency)))
}

// The office may choose a subset. Historical approvals only establish the
// anchor, never every similarly named lesson in the weekly calendar.
function appliedIds(ticket:Ticket) {
  return ticket.appliedLessonIds ?? (ticket.lessonId?[ticket.lessonId]:[])
}

function scheduledSeat(lesson:Lesson|undefined,studentId:string):lesson is Lesson {
  return !!lesson && lesson.activity==='online' && lesson.status==='scheduled' &&
    lesson.studentIds.includes(studentId) && !!parseDate(lesson.date)
}

// A linked guardian may see the child's scheduled dates, but another
// guardian's request, reason, response and receipt are never projected here.
export function paidMoveSeats(data:Academy,studentIds:readonly string[]):Seat[] {
  return appliedSeats(data,approvedMoves(data,new Set(studentIds)).filter(t=>t.status==='approved'))
}

function appliedSeats(data:Academy,moves:Ticket[]):Seat[] {
  if (!moves.length) return []
  const lessons=new Map(data.lessons.map(l=>[l.id,l]))
  const seats=new Map<string,Seat>()
  for (const ticket of moves) {
    const {studentId}=ticket
    for (const lessonId of appliedIds(ticket)) {
      if (scheduledSeat(lessons.get(lessonId),studentId))
        seats.set(JSON.stringify([studentId,lessonId]),{studentId,lessonId})
    }
  }
  return [...seats.values()]
}

type Move=Pick<Ticket,'lessonId'|'requestedDate'|'booking'>

// Only quotes and pending requests use proposed dates. After approval the
// current lesson record wins, even if the office moves it a second time.
function proposedDate(move:Move,id?:string) {
  const {requestedDate,booking}=move
  if (!requestedDate || !parseDate(requestedDate)) return
  if (!id || id===move.lessonId) return requestedDate
  const source=booking?.sources?.find(o=>o.id===id)
  if (booking && source && parseDate(source.date) && parseDate(booking.sourceDate))
    return shiftedDate(booking.sourceDate,requestedDate,source.date)
}

function proposedDates(move:Move) {
  const ids=move.booking?.sources?.map(s=>s.id)??[move.lessonId]
  return [...new Set(ids.map(id=>proposedDate(move,id)).filter((d):d is string=>!!d))].sort()
}

// Only a pending legacy move uses the live series, as the office does
// before deciding it. Never infer an already-applied subset this way.
function pendingDates(data:Academy,move:Ticket,day:string) {
  const dates=proposedDates(move)
  if (move.booking?.sources || !dates.length) return dates
  const anchor=data.lessons.find(l=>l.id===move.lessonId && l.studentIds.includes(move.studentId))
  if (!anchor || !parseDate(anchor.date)) return dates
  for (const source of moveSources(data,move,day)) if (source.id!==anchor.id && parseDate(source.date))
    dates.push(shiftedDate(anchor.date,dates[0],source.date))
  return dates
}

export function dateList(dates:string[],lang:Lang) {
  return dates.map(date=>fullDate(date,lang)).join(lang==='ar'?'، ':', ')
}

export function moveCoverageNote(move:Move,lang:Lang,t:T) {
  const b=move.booking
  if (b?.kind!=='paid' || !b.end || !parseDate(b.end)) return
  const end=b.end
  const dates=proposedDates(move).filter(date=>date>end)
  if (!dates.length) return
  return t('رسوم التغيير لا تمدّد الاشتراك. يلزم اشتراك سارٍ لدخول الحصص في ',
    'The change fee does not extend the term. You need an active subscription to join on ')+dateList(dates,lang)+
    t('. إذا أوقفت التجديد، راجع الإدارة قبل الدفع أو لتسوية ما دفعته.',
      '. If you stop renewal, contact the office before paying or to settle any payment.')
}

export type MoveImpact={dates:string[]; review:boolean; pendingChange?:boolean; undoBefore?:string; undoDates?:string[]}

function impact(data:Academy,actor:Actor,plan:Plan,day:string,moves:Ticket[],projected:Seat[],pendingChange=false):MoveImpact|undefined {
  if (!moves.length && !projected.length && !pendingChange) return
  const {term,entry,renew}=plan
  const {studentId}=term
  const next=nextTerm(plan)
  const window=renewalWindow(data,plan,day)
  if (!next || renew && !window || !canReadTuition(actor,entry,data)) return
  // Compare the very same access rule used for room links. A manual
  // replacement can cover only some of the paid dates. A later opt-out
  // owns the dates from its own renewal boundary onwards.
  const later=plans(data,studentId).find(p=>!p.renew && p.term.start>term.start)
  const laterBoundary=later && nextTerm(later)?.start
  const actual=lessonTermHoldFor(data,studentId)
  const stopped=renew && lessonTermHoldFor({...data,entries:data.entries.map(row=>row.id!==entry.id?row:
    {...row,fields:{...row.fields,renew:'0'}})},studentId)
  const affected=(date:string)=>{
    if (date<next.start || laterBoundary && date>=laterBoundary) return false
    const seat={activity:'online' as const,date}
    return stopped ? !actual(seat) && !!stopped(seat) : !!actual(seat)
  }
  const lessons=new Map(data.lessons.map(l=>[l.id,l]))
  const dates=new Set<string>()
  let review=false
  for (const move of moves) {
    if (move.status==='pending') {
      // In the unfiltered demo as well as a live snapshot, only the payer
      // and authorized staff may see a proposed date before it is scheduled.
      for (const date of pendingDates(data,move,day)) if (affected(date)) {
        if (actor.role==='parent' && actor.id!==move.submittedBy) pendingChange=true
        else dates.add(date)
      }
      continue
    }
    const ids=appliedIds(move)
    for (const id of ids.length?ids:[undefined]) {
      const row=id?lessons.get(id):undefined
      if (row?.status==='complete' || row?.status==='cancelled') continue
      if (scheduledSeat(row,studentId)) {
        if (affected(row.date)) dates.add(row.date)
      } else {
        // Never expose a hidden lesson or claim an unverified proposal
        // became a booking. Let the office check incomplete older records.
        const date=proposedDate(move,id)
        if (date?affected(date):move.booking?.termId===term.id) review=true
      }
    }
  }
  for (const {lessonId} of projected) {
    const lesson=lessons.get(lessonId)
    if (scheduledSeat(lesson,studentId) && affected(lesson.date)) dates.add(lesson.date)
  }
  if (!dates.size && !review && !pendingChange) return
  return {dates:[...dates].sort(),review,undoBefore:window?.start,...(pendingChange?{pendingChange:true}:{})}
}

// A pending proposal has no scheduled seat to share. Expose one flag per
// already-visible term, regardless of how many requests or dates it affects.
export function paidMoveProjection(data:Academy,actor:Actor,day:string) {
  if (actor.role!=='parent' || !actor.id) return {}
  const moves=approvedMoves(data,new Set(actor.studentIds))
  const paidMoves=appliedSeats(data,moves.filter(t=>t.status==='approved'))
  const pending=moves.filter(t=>t.status==='pending' && t.submittedBy!==actor.id)
  const pendingPaidMoveTerms:string[]=[]
  for (const id of new Set(pending.map(t=>t.studentId))) {
    const proposals=pending.filter(t=>t.studentId===id)
    for (const plan of plans(data,id)) {
      if (impact(data,actor,plan,day,proposals,[])?.pendingChange) pendingPaidMoveTerms.push(plan.term.id)
    }
  }
  return {...(paidMoves.length?{paidMoves}:{}),...(pendingPaidMoveTerms.length?{pendingPaidMoveTerms}:{})}
}

export function termMoveImpact(data:Academy,actor:Actor,plan:Plan,day:string) {
  const id=plan.term.studentId
  const moves=approvedMoves(data,new Set([id])).filter(t=>actor.role!=='parent' || t.submittedBy===actor.id || t.status==='pending')
  const view=actor.role==='parent' && actor.bookingView?.deliveryRevision===data.revision ? actor.bookingView : undefined
  const projected=Array.isArray(view?.paidMoves)?view.paidMoves.filter(row=>row?.studentId===id):[]
  const pending=Array.isArray(view?.pendingPaidMoveTerms) && view.pendingPaidMoveTerms.includes(plan.term.id)
  return impact(data,actor,plan,day,moves,projected,pending)
}

export function receiptMoveImpact(data:Academy,actor:Actor,receipt:Entry,day:string):MoveImpact|undefined {
  const id=receipt.studentId
  if (!id || actor.role==='parent' && actor.id!==receipt.authorId || receipt.fields.status!=='approved' ||
      receipt.fields.purpose!=='change' || !receipt.fields.changeId) return
  const moves=approvedMoves({...data,entries:[receipt]},new Set([id])).filter(t=>t.status==='approved')
  if (!moves.length) return
  const impacts=plans(data,id).flatMap(plan=>{
    const result=!plan.renew && impact(data,actor,plan,day,moves,[])
    return result?[result]:[]
  })
  if (impacts.length<=1) return impacts[0]
  // A single receipt can span an expired stop and a later reversible one.
  // Undo on the most recent term cannot restore the earlier dates.
  const reversible=impacts.find(row=>row.undoBefore)
  return {dates:[...new Set(impacts.flatMap(row=>row.dates))].sort(),review:impacts.some(row=>row.review),
    undoBefore:reversible?.undoBefore,undoDates:reversible?.dates}
}
