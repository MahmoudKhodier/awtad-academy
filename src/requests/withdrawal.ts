import {canReadTuition, plans, refundEstimate, refundReviewMessage, refundReviewNeeded} from '../billing/model.ts'
import {matchesApplication, refundDeduction, validWithdrawalQuote, type WithdrawalQuote} from '../billing/withdrawal.ts'
import {lessonClock, lessonStart, lessonStamp} from '../core/lessonTime.ts'
import type {Academy, Actor, Mutation, Subscription, T, Ticket} from '../core/types.ts'
import {money} from '../finance/money.ts'
import type {Now} from './calendar.ts'
import type {Review} from './model.ts'
import type {Context, Scope} from './scope.ts'
import {reviewStop, stopIssue} from './stops.ts'

export {validWithdrawalQuote, type WithdrawalQuote}

function termLessons(data:Academy,term:Subscription) {
  return data.lessons.filter(l=>l.activity==='online' && l.studentIds.includes(term.studentId) &&
    term.start<=l.date && l.date<=term.end && l.status!=='cancelled')
}

// Use the existing future-inclusive, oldest-first allocation. A quote for
// the next renewal alone never makes a legacy term refundable.
export function applicationQuote(data:Academy,term:Subscription,now:Now):WithdrawalQuote|undefined {
  if (term.activity!=='online' || term.status==='expired' || term.end<now.date || !Number.isFinite(lessonStamp(now))) return
  const plan=plans(data,term.studentId).find(p=>p.term.id===term.id)
  if (!plan || plan.mode!=='current' || plan.term.status!==term.status ||
      plan.term.start!==term.start || plan.term.end!==term.end) return
  const quote=refundEstimate(data,term.studentId,term.id,now)
  if (!quote || quote.started) return
  return {tuitionId:plan.entry.id,amount:plan.amount,paid:String(quote.paid),currency:quote.currency}
}

export function immediateRequest(p:Context & Scope,term:Subscription|undefined,note:string,now:Now):Review {
  const {t,child,actor,tickets,data}=p
  const linked=term && actor.role==='parent' && term.studentId===child.id && actor.studentIds.includes(child.id)
  if (!linked || !applicationQuote(data,term,now)) {
    const plan=linked && plans(data,child.id).find(p=>p.term.id===term.id)
    if (plan && refundReviewNeeded(data,plan,now)) return {issue:refundReviewMessage(t)}
    return {issue:t(
      'تعذّر طلب الانسحاب قبل البدء. راجع المدة وموعد أول حلقة أو اختر توقفًا لاحقًا.',
      'Pre-start withdrawal is unavailable. Check the term and first lesson or choose a scheduled stop.')}
  }
  const existing=tickets.find(r=>r.kind==='withdraw' && r.status==='pending' && r.stopTerm?.id===term.id &&
    r.studentId===term.studentId && r.submittedBy===actor.id)
  if (existing) return {existing,issue:t('لديك طلب انسحاب معلّق لهذه المدة. راجعه أولًا.',
    'You already have a pending withdrawal for this term. Review it first.')}
  const {id,activity,start,end}=term
  const subject=t('طلب انسحاب الآن قبل أول حلقة · القرآن عن بُعد','Withdraw now before the first lesson · Online Quran')
  const message=[subject+' · '+start+' – '+end,note.trim()].filter(Boolean).join('\n')
  return {requests:[{kind:'withdraw',preStart:true,stopTerm:{id,activity,start,end},message}]}
}

export function withdrawalSummary(ticket:Ticket,t:T) {
  const q=ticket.withdrawalQuote, ref=ticket.stopTerm
  if (!ref || !validWithdrawalQuote(q) || !Number.isFinite(Date.parse(ticket.createdAt)))
    return t('راجع الإدارة للتحقق من بيانات الانسحاب.','Ask the office to verify the withdrawal details.')
  const paid=BigInt(q.paid)
  const {date,time}=lessonClock(new Date(ticket.createdAt))
  const status=ticket.status==='pending' ? t(
    'الطلب قيد المراجعة ولا يوقف الاشتراك تلقائيًا. تتحقق الإدارة من الحضور خلال الانتظار.',
    'Pending review. Applying does not stop the term. The office checks attendance during the wait.') :
    ticket.status==='approved' ? t('اعتُمد الانسحاب. التسوية مع الإدارة.','Withdrawal approved. Contact the office for settlement.') :
    t('أُغلق الطلب دون تنفيذ الانسحاب.','Request closed without withdrawal.')
  return [t('مدة الأونلاين · ','Online term · ')+ref.start+' – '+ref.end,
    t('قُدّم قبل أول حلقة · ','Applied before the first lesson · ')+date+' '+time+t(' بتوقيت القاهرة',' Cairo'),
    t('المعتمد وقت التقديم · ','Approved at submission · ')+money(paid,q.currency),
    t('التقدير بعد خصم 10% · ','Estimate after a 10% deduction · ')+money(paid-refundDeduction(paid),q.currency),
    status+' '+t('لا يُرد مبلغ تلقائيًا.','No automatic refund.')].join('\n')
}

// Recorded use, missing attendance for a completed lesson and conflicting
// evidence need a person to resolve them. A scheduled start by itself is
// not evidence of attendance after a valid application.
export function withdrawalIssue(data:Academy,ticket:Ticket,t:T,now=new Date()):string|undefined {
  if (!ticket.preStart || ticket.status!=='pending') return
  const clock=lessonClock(now), applied=Date.parse(ticket.createdAt)
  const stop=reviewStop(ticket,data.subscriptions,clock.date)
  const term=stop?.term
  const plan=term && plans(data,ticket.studentId).find(p=>p.term.id===term.id)
  const manual=t('اترك الطلب للمراجعة اليدوية مع الأسرة.','Leave this request for manual review with the family.')
  if (stop?.issue) return stopIssue(t,stop.issue)+' '+manual
  if (!term || !plan || !matchesApplication(ticket,plan) || !(applied<=clock.stamp))
    return t('تحقق من المدة والسعر ووقت التقديم. ','Verify the term, price and application time. ')+manual
  const lessons=termLessons(data,term)
  if (lessons.some(l=>!Number.isFinite(lessonStart(l)))) return refundReviewMessage(t)+' '+manual
  const attendance=data.evaluations.filter(e=>e.studentId===ticket.studentId)
  const used=new Set(attendance.filter(e=>e.attendance==='present' || e.attendance==='late').map(e=>e.lessonId))
  const missed=new Set(attendance.filter(e=>e.attendance==='absent' || e.attendance==='excused').map(e=>e.lessonId))
  if (lessons.some(l=>used.has(l.id))) return t(
    'سُجّل حضور أو تأخّر لهذه المدة. راجع الحلقات المستخدمة والتسوية قبل إنهاء الاشتراك. ',
    'Attendance or lateness was recorded for this term. Review lessons used and settlement before ending the term. ')+manual
  if (lessons.some(l=>!(lessonStart(l)>applied) || l.status==='complete' && !missed.has(l.id)))
    return t('راجع مواعيد الحلقات وسجل الحضور غير المكتمل. ','Check the lesson times and incomplete attendance records. ')+manual
  const current=refundEstimate(data,ticket.studentId,term.id,clock)
  if (current?.paid.toString()!==ticket.withdrawalQuote?.paid) return t(
    'تغيّر المدفوع المعتمد منذ التقديم. راجع الإيصالات دون تغيير التقدير الأصلي. ',
    'Approved payments changed after submission. Reconcile the receipts against the original estimate. ')+manual
}

function sameApplication(old:Ticket,next:Ticket) {
  const a=old.stopTerm,b=next.stopTerm,q=old.withdrawalQuote,r=next.withdrawalQuote
  return old.preStart===true && next.preStart===true && old.kind==='withdraw' && next.kind===old.kind &&
    old.createdAt===next.createdAt && old.studentId===next.studentId && old.submittedBy===next.submittedBy &&
    old.message===next.message && old.starts===undefined && next.starts===undefined &&
    a && b && a.id===b.id && a.activity===b.activity && a.start===b.start && a.end===b.end &&
    validWithdrawalQuote(q) && validWithdrawalQuote(r) && q.tuitionId===r.tuitionId &&
    q.amount===r.amount && q.currency===r.currency && q.paid===r.paid
}

const newFields=new Set(['kind','preStart','stopTerm','id','message','studentId','submittedBy','createdAt','status'])

// Run on the complete school after branch scoping and before any writes.
// Only mutate the proposed ticket, never the original school or its ledger.
export function prepareWithdrawals(before:Academy,changes:Mutation[],actor:Actor,now:Date):boolean {
  for (const change of changes) {
    if (change.collection==='subscriptions' && change.record.status==='expired') {
      const term=change.record
      // An ordinary expiry edit must not silently settle a pending case
      // using the later office timestamp. Natural rollover is independent.
      const pending=before.tickets.find(r=>r.preStart && r.status==='pending' &&
        r.studentId===term.studentId && r.stopTerm?.id===term.id)
      if (pending && !changes.some(m=>m.collection==='tickets' && m.record.id===pending.id && m.record.status==='approved')) return false
    }
    if (change.collection!=='tickets') continue
    const ticket=change.record
    const old=before.tickets.find(r=>r.id===ticket.id)
    if (!ticket.preStart && !ticket.withdrawalQuote && !old?.preStart && !old?.withdrawalQuote) continue
    if (!actor.id || ticket.kind!=='withdraw' || !ticket.preStart || ticket.stopTerm?.activity!=='online' ||
        ticket.starts!==undefined || ticket.officeContact || ticket.booking || ticket.lessonId) return false
    const ref=ticket.stopTerm
    if (!old) {
      if (changes.length!==1 || actor.role!=='parent' || ticket.submittedBy!==actor.id ||
          !actor.studentIds.includes(ticket.studentId) || ticket.status!=='pending' ||
          Object.keys(ticket).some(k=>!newFields.has(k)) ||
          before.tickets.some(r=>r.kind==='withdraw' && r.status==='pending' && r.studentId===ticket.studentId &&
            r.stopTerm?.id===ref.id && (r.preStart || r.submittedBy===actor.id))) return false
      const plan=plans(before,ticket.studentId).find(p=>p.term.id===ref.id)
      if (!plan || !canReadTuition(actor,plan.entry,before) || plan.term.start!==ref.start || plan.term.end!==ref.end) return false
      const quote=applicationQuote(before,plan.term,lessonClock(now))
      if (!quote) return false
      ticket.createdAt=now.toISOString()
      ticket.withdrawalQuote=quote
      continue
    }
    if (old.status!=='pending' || !sameApplication(old,ticket)) return false
    if (actor.role==='parent') {
      if (changes.length!==1 || ticket.status!=='cancelled' || old.submittedBy!==actor.id ||
          !actor.studentIds.includes(old.studentId)) return false
    } else {
      if ((actor.role!=='manager' && actor.role!=='coordinator') ||
          actor.role==='coordinator' && actor.branchScope!==undefined && (!actor.studentIds.includes(old.studentId) ||
            !before.students.some(s=>s.id===old.studentId && s.branch===actor.branchScope))) return false
      if (ticket.status==='approved') {
        const other=changes.find(m=>m.collection==='subscriptions')
        if (changes.length!==2 || !other || other.record.id!==ref.id || other.record.studentId!==ticket.studentId ||
            other.record.activity!==ref.activity || other.record.start!==ref.start || other.record.end!==ref.end ||
            other.record.sessions!==before.subscriptions.find(s=>s.id===ref.id)?.sessions ||
            other.record.status!=='expired' || withdrawalIssue(before,old,(_,en)=>en,now)) return false
      } else if (changes.length!==1 || ticket.status!=='rejected') return false
      if (ticket.handledBy && ticket.handledBy!==actor.id || !ticket.response?.trim()) return false
      ticket.handledBy=actor.id
    }
    ticket.handledAt=now.toISOString()
  }
  return true
}
