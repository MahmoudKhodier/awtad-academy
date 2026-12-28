import type { Subscription, T, Ticket } from '../core/types'
import {clockAt} from '../core/lessonTime.ts'

export function stopDate(ticket:Ticket) {
  if (ticket.preStart) return
  return ticket.kind==='pause' || ticket.kind==='withdraw' ? ticket.starts : undefined
}

type StopReview = {
  date:string
  term?:Subscription
  issue?:'changed'|'unclear'|'ended'|'outside'|'paused'
}

/** Resolve a preference against the records as they stand before the decision.
 * A renewal must never replace the term identified by a dated request. */
export function reviewStop(ticket:Ticket, terms:Subscription[], day:string):StopReview|undefined {
  // An application can precede the start of a purchased future term.
  // It never carries a preferred date or borrows one from its message.
  if (ticket.preStart && !Number.isFinite(Date.parse(ticket.createdAt))) return {date:day,issue:'changed'}
  const date = ticket.preStart ? clockAt(new Date(ticket.createdAt)).date : stopDate(ticket)
  if (!date) return
  const original = ticket.stopTerm
  if (ticket.preStart && (ticket.kind!=='withdraw' || ticket.starts!==undefined || original?.activity!=='online'))
    return {date,issue:'changed'}
  let term:Subscription|undefined
  if (original) {
    term = terms.find(s=>s.studentId===ticket.studentId && s.id===original.id &&
      s.activity===original.activity && s.start===original.start && s.end===original.end)
    if (!term) return {date,issue:'changed'}
  } else {
    // Before stopTerm, the online form ended its first line with the exact
    // period in both languages. Never take a reference from the family's note.
    const period = / · (\d{4}-\d\d-\d\d) – (\d{4}-\d\d-\d\d)$/.exec(ticket.message.split('\n',1)[0])
    const matches = terms.filter(s=>s.studentId===ticket.studentId && (period
      ? s.activity==='online' && s.start===period[1] && s.end===period[2]
      : s.start<=date && date<=s.end))
    if (matches.length!==1) return {date,issue:'unclear'}
    term = matches[0]
  }
  if (term.status==='expired' || term.end<day) return {date,term,issue:'ended'}
  if ((!ticket.preStart && date<term.start) || date>term.end) return {date,term,issue:'outside'}
  if (ticket.kind==='pause' && term.status==='paused') return {date,term,issue:'paused'}
  return {date,term}
}

export function stopIssue(t:T, issue:NonNullable<StopReview['issue']>) {
  return {
    changed:t('تغيّرت بيانات الاشتراك الأصلي أو لم يعد متاحًا.','The original term changed or is no longer available.'),
    unclear:t('تعذّر تحديد الاشتراك الأصلي بدقة.','The original term could not be identified.'),
    ended:t('انتهى الاشتراك الأصلي.','The original term has ended.'),
    outside:t('التاريخ المطلوب خارج مدة الاشتراك الأصلي.','The requested date is outside the original term.'),
    paused:t('الاشتراك متوقف مؤقتًا بالفعل.','The subscription is already paused.'),
  }[issue]
}
