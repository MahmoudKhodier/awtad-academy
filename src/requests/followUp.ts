import type { Academy, Actor, Entry, Lang, T, Ticket } from '../core/types'
import { locale, zone } from '../core/time'
import { awaitingRenewal, bookingIssue, deadline, matchesReceipt, type BookingIssue } from './booking.ts'

export function acceptsReceiptRequest(ticket:Ticket) {
  return !ticket.booking && ticket.kind==='change' &&
    (ticket.changeType==='permanent' || ticket.changeType==='duration' || ticket.changeType==='extra')
}

export type FollowUp = {
  due:string
  reminderOnly?:boolean
  state:'waiting'|'overdue'|'submitted'|'reviewed'|'returned'
  response?:string
  issue?:BookingIssue
  waitingForRenewal?:boolean
}

const rank=(e:Entry)=> e.fields.status==='approved'?3:e.fields.status==='pending'?2:e.fields.status==='rejected'?1:0

// Legacy requests start at approval. A priced hold starts when the server
// accepts the request. Maintenance owns release and never moves lessons.
export function receiptFollowUps(tickets:Ticket[], entries:Entry[], now=Date.now(), data?:Academy, actor?:Actor){
  const due=new Map<string,{ticket:Ticket;time:number;receipt?:Entry}>()
  for (const ticket of tickets) {
    if (ticket.status==='pending' && ticket.booking?.amount) {
      due.set(ticket.id,{ticket,time:Date.parse(deadline(ticket)??'')})
      continue
    }
    if (!ticket.receiptRequested || ticket.status!=='approved' || !ticket.handledAt || !acceptsReceiptRequest(ticket)) continue
    const time=Date.parse(ticket.handledAt)+24*3600000
    if (Number.isFinite(time)) due.set(ticket.id,{ticket,time})
  }
  const updates=new Map<string,FollowUp>()
  if (!due.size) return updates
  for (const e of entries) {
    if (e.kind!=='receipt' || e.fields.purpose!=='change' || !e.fields.changeId || !rank(e)) continue
    const match=due.get(e.fields.changeId)
    if (!match || e.authorId!==match.ticket.submittedBy || e.studentId!==match.ticket.studentId) continue
    if (match.ticket.booking && (!matchesReceipt(match.ticket,e) || Date.parse(e.createdAt)>now)) continue
    const old=match.receipt
    if (!old || rank(e)>rank(old) || rank(e)===rank(old) && (e.updatedAt||e.createdAt)>=(old.updatedAt||old.createdAt)) match.receipt=e
  }
  for(const [id,{time,receipt,ticket}] of due) {
    const state=!receipt ? now>=time?'overdue':'waiting' :
      receipt.fields.status==='approved'?'reviewed':receipt.fields.status==='pending'?'submitted':'returned'
    const issue=data && bookingIssue(data,ticket,now,actor)
    updates.set(id,{due:Number.isFinite(time)?new Date(time).toISOString():'',state,
      ...(!ticket.booking?{reminderOnly:true}:{}),...(issue?{issue}:{}),
      ...(!issue && state==='submitted' && awaitingRenewal(ticket,now)?{waitingForRenewal:true}:{}),
      ...(receipt?.fields.response?{response:receipt.fields.response}:{})})
  }
  return updates
}

export function deadlineLabel(iso:string,lang:Lang) {
  return new Intl.DateTimeFormat(locale(lang),{timeZone:zone,year:'numeric',month:'short',day:'numeric',
    hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(new Date(iso))+
    (lang==='ar'?' بتوقيت القاهرة':' Cairo time')
}

export function bookingWarning(t:T,issue:BookingIssue,state?:FollowUp['state']) {
  if (issue==='renewal') return t(
    'الإيصال مسجّل والمواعيد محفوظة. تنتظر الإدارة بدء الاشتراك الجديد قبل اعتماد الإيصال والجدول. لا تدفع مجددًا.',
    'Receipt on file and times reserved. The office can approve the receipt and schedule once the renewal starts. Do not pay again.')
  const reason={
    destination:t('لا يغطي الاشتراك أحد المواعيد المطلوبة. راجع التجديد أو اختر موعدًا آخر.',
      'A requested date is outside the active term. Check renewal or choose another time.'),
    excused:t('اعتُمد عذر للطالب في إحدى الحصص المطلوب تعديلها. اختر حصة أخرى أو راجع الإدارة.',
      'The student is excused from a lesson being changed. Choose another lesson or contact the office.'),
    term:t('تغيّر الاشتراك الأصلي أو لم يعد ساريًا.','The original term changed or is no longer active.'),
    renewalUnavailable:t('توقف التجديد أو تعذّر تأكيد الاشتراك القادم.','Renewal stopped or the expected term cannot be confirmed.'),
    source:t('تغيّرت الحصة الأصلية أو لم تعد قابلة للتعديل.','The original lesson changed or can no longer be edited.'),
    time:t('حان موعد إحدى الحصص أو انقضى.','A lesson has already started.'),
    clock:t('أحد المواعيد غير محدد بسبب تغيّر الساعة في القاهرة. اختر وقتًا آخر.',
      'A proposed time is skipped or repeated when Cairo clocks change. Choose another time.'),
    schedule:t('تعذّر تأكيد المواعيد المتفق عليها.','The agreed times cannot be confirmed.'),
    deadline:t('انتهت مهلة الإيصال.','The receipt window ended.'),
    closed:t('لم يعد طلب التغيير متاحًا.','The change request is unavailable.'),
  }[issue]
  const response=state==='reviewed' ? t(
    'الإيصال معتمد. يلزم تسوية المبلغ يدويًا مع الإدارة. لا تدفع مجددًا ولا يُردّ المبلغ تلقائيًا.',
    'Receipt approved. Manual settlement with the office is required. Do not pay again. There is no automatic refund.') :
    state==='submitted' ? t('الإيصال مسجّل. يلزم مراجعة المبلغ يدويًا مع الإدارة. لا تدفع مجددًا.',
      'Receipt on file. The office must review the payment manually. Do not pay again.') :
    t('لا تحوّل أي مبلغ. إن دفعت فتواصل مع الإدارة لمراجعة المبلغ.',
      'Do not transfer money. If you already paid, contact the office for a payment review.')
  return reason+' '+response
}

export function followUpLabel(t:T,lang:Lang,info:FollowUp){
  if (info.issue) return bookingWarning(t,info.issue,info.state)
  if (info.waitingForRenewal) return bookingWarning(t,'renewal')
  if (info.state==='submitted') return t('الإيصال قيد المراجعة','Receipt under review')
  if (info.state==='reviewed') return t('اعتمدت الإدارة الإيصال','Receipt approved')
  if (info.state==='returned') return t('الإيصال يحتاج تصحيحًا','Receipt needs correction')
  if (!info.due) return t('بانتظار إيصال رسوم التغيير','Waiting for the change fee receipt')
  if (info.reminderOnly && info.state==='overdue')
    return t('فات موعد التذكير. لو دفعت، تقدر ترفع الإيصال دلوقتي. لا تدفع مرة تانية.',
      'Past the reminder date. If you paid, you can still upload the receipt. Do not pay again.')+
      ' · '+deadlineLabel(info.due,lang)
  return (info.state==='overdue'?t('انتهت مهلة الإيصال','Receipt window ended'):t('موعد رفع الإيصال','Submit receipt by'))+
    ' · '+deadlineLabel(info.due,lang)
}
