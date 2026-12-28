import type {Academy, Actor, Entry, Mutation, SharedTuition, T} from '../core/types.ts'
import {today} from '../core/time.ts'
import {lessonClock, lessonEnded, lessonStamp, type LessonClock} from '../core/lessonTime.ts'
import {isAmount, isCurrency, type Currency} from '../finance/money.ts'
import {validMonth} from '../finance/validation.ts'
import {lessonsStarted, plans, readPlan, rollover, type Cadence, type Plan} from './terms.ts'
import {approvedApplication, refundDeduction} from './withdrawal.ts'

export {canReadTuition, nextStart, nextTerm, plans, readPlan, renewalChange, renewalWindow,
  successor, termEnd, termStart, tuitionEntry, uplift, type Cadence, type Plan, type Price, type Renewal} from './terms.ts'

const zero=BigInt(0)
export type Balance = {currency:Currency; amount:bigint; paid:bigint; remaining:bigint}
export type Due = Balance & {
  termId:string; start:string; end:string; month:string; cadence:Cadence; consumed:number; pending:bigint
}

function tuitionReceipt(e:Entry, studentId:string) {
  const f=e.fields
  return e.kind==='receipt' && e.studentId===studentId && !e.staffId && !e.recipientId &&
    f.purpose==='subscription' && !f.changeId && validMonth(f.month) && (f.period===undefined || f.period==='half' || f.period==='full') &&
    (f.status==='approved' || f.status==='pending') && isCurrency(f.currency) && isAmount(f.amount)
}

/** Call on the full school before hiding the other guardians' receipts.
 * Only tuition principal for a priced month can reduce this child's balance.
 * Never expose a proof, account, request, time, receipt count or support amount.
 */
export function otherTuition(actor:Actor, data:Academy):SharedTuition[] {
  if (actor.role!=='parent' || !actor.id) return []
  const assigned=new Set(actor.studentIds)
  const children=new Set(data.students.filter(s=>assigned.has(s.id)).map(s=>s.id))
  const priced=new Set(data.entries.filter(e=>e.kind==='tuition' && e.studentId && children.has(e.studentId) &&
    e.fields.mode==='current').map(e=>JSON.stringify([e.studentId,e.fields.start?.slice(0,7),e.fields.currency])))
  const grouped=new Map<string,SharedTuition>()
  for (const row of data.entries) {
    const {studentId,fields:f}=row
    if (!studentId || row.authorId===actor.id || !children.has(studentId) || !tuitionReceipt(row,studentId) ||
        !priced.has(JSON.stringify([studentId,f.month,f.currency]))) continue
    const {month,currency,status,amount}=f
    if (!isCurrency(currency) || (status!=='approved' && status!=='pending')) continue
    const key=JSON.stringify([studentId,month,currency,status])
    const existing=grouped.get(key)
    if (existing) existing.amount=String(BigInt(existing.amount)+BigInt(amount))
    else grouped.set(key,{studentId,month,currency,status,amount})
  }
  return Array.from(grouped.values())
}

function credit(data:Academy, studentId:string) {
  const amounts=new Map<string,bigint>()
  for (const row of data.entries) {
    if (!tuitionReceipt(row,studentId)) continue
    const f=row.fields
    const key=f.month+':'+f.currency+':'+f.status
    // support is separate sponsorship even on a subscription receipt.
    amounts.set(key,(amounts.get(key)??zero)+BigInt(f.amount))
  }
  // A sum of valid individual payments can be larger than a single receipt.
  for (const part of data.sharedTuition??[]) {
    if (part?.studentId!==studentId || !validMonth(part.month) || !isCurrency(part.currency) ||
        !['approved','pending'].includes(part.status) || typeof part.amount!=='string' || !/^[1-9]\d*$/.test(part.amount)) continue
    const key=part.month+':'+part.currency+':'+part.status
    amounts.set(key,(amounts.get(key)??zero)+BigInt(part.amount))
  }
  return (key:string,max:bigint)=>{
    const available=amounts.get(key)??zero
    const used=available>max?max:available
    amounts.set(key,available-used)
    return used
  }
}

function consumption(data:Academy, studentId:string, day:string, now:LessonClock) {
  const stamp=lessonStamp(now)
  const attended=new Set(data.evaluations.filter(e=>e.studentId===studentId && e.published &&
    (e.attendance==='present' || e.attendance==='late')).map(e=>e.lessonId))
  return data.lessons.filter(l=>l.activity==='online' && l.status==='complete' && l.date<=day &&
    l.studentIds.includes(studentId) && attended.has(l.id) && lessonEnded(l,stamp))
}

// One price for a calendar term. A missed lesson is never a separate
// charge. Apply each receipt at most once, first to the earlier half.
function statement(data:Academy, studentId:string, day:string, future=false, now:LessonClock=Date.now()) {
  const items=plans(data,studentId).filter(p=>p.mode==='current' && (future || p.term.start<=day))
  if (!items.length) return []
  const lessons=consumption(data,studentId,day,now)
  const allocate=credit(data,studentId)
  const rows:Due[]=[]
  for (const {term,currency,cadence,amount:raw,cancelled,entry} of items) {
    const {start,end}=term
    const month=start.slice(0,7), amount=BigInt(raw)
    if (cancelled) {
      // The office settles refunds. Money reserved for a pre-start
      // cancellation must not also pay for another half of this month.
      allocate(month+':'+currency+':approved',BigInt(entry.fields.cancelledPaid))
      continue
    }
    const paid=allocate(month+':'+currency+':approved',amount)
    const remaining=amount-paid
    const pending=allocate(month+':'+currency+':pending',remaining)
    const consumed=lessons.filter(l=>start<=l.date && l.date<=end).length
    rows.push({termId:term.id,start,end,month,cadence,currency,amount,paid,remaining,pending,consumed})
  }
  return rows
}

export function dues(data:Academy,studentId:string,day:string,now:LessonClock=Date.now()):Due[] {
  return statement(data,studentId,day,false,now)
}

export function totals(items:Due[]):Balance[] {
  const rows=new Map<Currency,Balance>()
  for (const item of items) {
    const {currency}=item
    const balance=rows.get(currency)??{currency,amount:zero,paid:zero,remaining:zero}
    balance.amount+=item.amount
    balance.paid+=item.paid
    balance.remaining+=item.remaining
    rows.set(currency,balance)
  }
  return Array.from(rows.values())
}

export function balances(data:Academy,studentId:string,day:string,now:LessonClock=Date.now()):Balance[] {
  return totals(dues(data,studentId,day,now))
}

export function unpaidLessons(items:Due[]) {
  return items.reduce((n,d)=>n+(d.remaining>zero?d.consumed:0),0)
}

export function paymentHold(data:Academy,studentId:string,day:string,now:LessonClock=Date.now()):boolean {
  return unpaidLessons(dues(data,studentId,day,now))>=2
}

export function suggestedPayment(data:Academy,studentId:string,day:string=today(),now:LessonClock=Date.now()) {
  const item=dues(data,studentId,day,now).find(d=>d.remaining>d.pending)
  if (!item) return
  const period:'full'|'half'=item.cadence==='half'?'half':'full'
  return {amount:String(item.remaining-item.pending),currency:item.currency,month:item.month,period}
}

type RefundClock={date:string;time:string;stamp?:number}

function refundCutoff(data:Academy,plan:Plan,now:RefundClock) {
  const {term,entry}=plan
  if (entry.fields.reviewPaid!==undefined) return
  if (plan.cancelled) return false
  if (entry.fields.startedPaid!==undefined) return true
  return lessonsStarted(data,term.studentId,term.start,term.end,now)
}

export function refundReviewNeeded(data:Academy,plan:Plan,now:RefundClock=lessonClock()) {
  return plan.mode==='current' && refundCutoff(data,plan,now)===undefined
}

export const refundReviewMessage=(t:T)=>t(
  'تعذّر تحديد موعد الحلقة بدقة بتوقيت القاهرة. يلزم مراجعة الإدارة لسجل الحضور والمدفوعات قبل تقدير أي استرداد.',
  'A Cairo lesson time is unclear. The office needs to review attendance and payments manually before estimating any refund.')

// An expired term still inside its calendar span is an office withdrawal.
// Freeze the decision and approved principal once, including zero. Natural
// expiries and previously settled pre-start decisions need no migration.
export function maintenance(data:Academy, now:Date):Mutation[] {
  if (!data.entries.some(e=>e.kind==='tuition')) return []
  const changes=rollover(data,now)
  const clock=lessonClock(now)
  const ended=new Map(data.subscriptions.filter(s=>s.activity==='online' && s.status==='expired' &&
    s.end>=clock.date).map(s=>[s.id,s]))
  if (!ended.size) return changes
  for (const entry of data.entries) {
    if (entry.kind!=='tuition' || entry.fields.mode!=='current' ||
        entry.fields.cancelledPaid!==undefined || entry.fields.startedPaid!==undefined || entry.fields.reviewPaid!==undefined) continue
    const term=ended.get(entry.fields.termId)
    const plan=term && readPlan(term,entry)
    if (!term || !plan) continue
    const line=statement(data,term.studentId,clock.date,true,clock).find(line=>line.termId===term.id)
    if (!line) continue // Conflicting imported prices have no authoritative principal.
    const application=approvedApplication(data,plan,now)
    // Only a confirmed pre-start withdrawal removes the balance. Freeze
    // inconclusive cases too, so later calendar edits cannot settle them.
    const started=application?false:refundCutoff(data,plan,clock)
    const field=started===undefined?'reviewPaid':started?'startedPaid':'cancelledPaid'
    changes.push({collection:'entries',record:{...entry,updatedAt:now.toISOString(),
      fields:{...entry.fields,renew:'0',[field]:application?.paid??String(line.paid)}}})
  }
  return changes
}

// An estimate only. No changes to the income ledger, transfer or refund.
export function refundEstimate(data:Academy,studentId:string,termId:string,now:RefundClock=lessonClock()) {
  const plan=plans(data,studentId).find(p=>p.term.id===termId)
  if (!plan || plan.mode!=='current') return
  const started=refundCutoff(data,plan,now)
  if (started===undefined) return
  const {cancelledPaid,startedPaid}=plan.entry.fields
  const frozen=cancelledPaid??startedPaid
  const paid=frozen!==undefined?BigInt(frozen):
    statement(data,studentId,now.date,true,now).find(d=>d.termId===termId)?.paid??zero
  const deduction=started?zero:refundDeduction(paid)
  return {started,paid,currency:plan.currency,deduction,estimate:started?zero:paid-deduction}
}
