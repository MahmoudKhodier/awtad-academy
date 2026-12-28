import type {Academy, Actor} from '../core/types.ts'
import {clockAt, lessonClock} from '../core/lessonTime.ts'
import {currencies, isAmount, isCurrency} from '../finance/money.ts'
import {canReadTuition, dues, plans, refundEstimate, totals, unpaidLessons, type Due, type Plan} from './model.ts'

// Only these display decisions cross the branch boundary. Null means the
// first lesson has started. "0" means pre-start without approved principal.
type ChildBilling = {
  studentId:string
  unpaid:0|1|2
  refunds:{termId:string; estimate:string|null}[]
}
export type BillingView = {revision:number; minute:number; children:ChildBilling[]}
const zero=BigInt(0)
const minute=(stamp:number)=>Math.floor(stamp/60000)
const limited=(actor:Actor)=>actor.role==='coordinator' && actor.branchScope!==undefined

// Group once rather than scanning the whole school's history for each child.
// Pricing and proofs always come from the authorized view. On the server only
// the attendance and lesson inputs come from the complete school.
function byStudent(visible:Academy, ids:Set<string>, school=visible) {
  const index=new Map<string,Academy>()
  for (const id of ids) index.set(id,{...visible,entries:[],subscriptions:[],lessons:[],evaluations:[]})
  for (const s of visible.subscriptions) index.get(s.studentId)?.subscriptions.push(s)
  for (const e of visible.entries) if (e.studentId && (e.kind==='tuition' || e.kind==='receipt'))
    index.get(e.studentId)?.entries.push(e)
  for (const e of school.evaluations) index.get(e.studentId)?.evaluations.push(e)
  for (const l of school.lessons) if (l.activity==='online')
    for (const id of new Set(l.studentIds)) index.get(id)?.lessons.push(l)
  return index
}

/** Call after the usual branch filters. This actor field is never a write authority. */
export function withBillingView(actor:Actor, academy:Academy, visible:Academy, now=new Date()):Actor {
  const {billingView:previous,...clean}=actor
  if (!actor.id || !limited(actor) || visible.revision!==academy.revision) return clean
  const assigned=new Set(actor.studentIds)
  const branch=new Set(academy.students.filter(s=>s.branch===actor.branchScope && assigned.has(s.id)).map(s=>s.id))
  const priced=new Set(visible.entries.filter(e=>e.kind==='tuition' && e.fields.mode==='current').map(e=>e.studentId))
  const ids=new Set(visible.students.filter(s=>branch.has(s.id) && s.branch===actor.branchScope && priced.has(s.id)).map(s=>s.id))
  if (!ids.size) return clean
  const clock=lessonClock(now)
  const children:ChildBilling[]=[]
  for (const [studentId,data] of byStudent(visible,ids,academy)) {
    const items=dues(data,studentId,clock.date,clock.stamp)
    const count=unpaidLessons(items)
    const refunds:ChildBilling['refunds']=[]
    for (const plan of plans(data,studentId)) {
      if (plan.mode!=='current' || plan.cancelled || plan.term.end<clock.date || plan.entry.fields.startedPaid!==undefined) continue
      const quote=refundEstimate(data,studentId,plan.term.id,clock)
      if (quote) refunds.push({termId:plan.term.id,estimate:quote.started?null:String(quote.estimate)})
    }
    if (refunds.length || items.some(d=>d.remaining>zero))
      children.push({studentId,unpaid:count>=2?2:count===1?1:0,refunds})
  }
  return children.length?{...clean,billingView:{revision:visible.revision,minute:minute(clock.stamp),children}}:clean
}

function projected(actor:Actor,data:Academy,id:string,stamp:number) {
  const view=actor.billingView
  if (!limited(actor) || !actor.id || !view || view.revision!==data.revision ||
      !Number.isSafeInteger(view.minute) || view.minute<0 || view.minute>minute(stamp) || !Array.isArray(view.children) ||
      !actor.studentIds.includes(id) || !data.students.some(s=>s.id===id && s.branch===actor.branchScope)) return
  const child=view.children.find(row=>row?.studentId===id)
  if (child && clockAt(new Date(view.minute*60000)).date===clockAt(new Date(stamp)).date)
    return {child,fresh:view.minute===minute(stamp)}
}

// A hold or a started lesson cannot reverse from the passage of time alone.
// Do not infer the converse from an old snapshot or a partial roster.
export function officeUnpaid(actor:Actor,data:Academy,id:string,items:Due[],stamp=Date.now()):number|null {
  if (!limited(actor)) return Math.min(2,unpaidLessons(items))
  if (!items.some(d=>d.remaining>zero)) return 0
  const state=projected(actor,data,id,stamp)
  const count=state?.child.unpaid
  return count===2 || (state?.fresh && (count===0 || count===1)) ? count : null
}

export function displayRefund(actor:Actor,data:Academy,plan:Plan,stamp=Date.now()) {
  if (plan.mode!=='current' || !canReadTuition(actor,plan.entry,data)) return
  const {studentId,id}=plan.term
  // Frozen withdrawal decisions are already part of this child's price record.
  if (!limited(actor) || plan.cancelled || plan.entry.fields.startedPaid!==undefined) {
    return refundEstimate(data,studentId,id,lessonClock(new Date(stamp)))
  }
  const state=projected(actor,data,studentId,stamp)
  if (!state || !Array.isArray(state.child.refunds)) return
  const estimate=state.child.refunds.find(r=>r?.termId===id)?.estimate
  if (estimate===null) return {started:true,estimate:zero,currency:plan.currency}
  if (state.fresh && estimate!==undefined && (estimate==='0' || isAmount(estimate)) && BigInt(estimate)<=BigInt(plan.amount))
    return {started:false,estimate:BigInt(estimate),currency:plan.currency}
}

function monthStatus(actor:Actor,data:Academy,id:string,month:string,day:string,stamp:number) {
  const items=dues(data,id,day,stamp)
  const older=items.filter(d=>d.month<month && d.remaining>zero)
  const selected=items.filter(d=>d.month===month)
  const terms=data.subscriptions.filter(s=>s.start.slice(0,7)<=month && month<=s.end.slice(0,7))
  const priced=plans(data,id).filter(p=>p.mode==='current' && p.term.start.slice(0,7)===month)
  const unpriced=terms.some(s=>!priced.some(p=>p.term.id===s.id))
  const receipts=data.entries.filter(e=>{
    const f=e.fields
    return e.kind==='receipt' && !e.staffId && !e.recipientId && f.month===month && f.purpose==='subscription' &&
      (f.period===undefined || f.period==='half' || f.period==='full') && isAmount(f.amount) && isCurrency(f.currency) &&
      (f.status==='approved' || f.status==='pending' || f.status==='rejected')
  })
  // A finished term may be the only outstanding balance for this student.
  if (!terms.length && !receipts.length && !(older.length && month===day.slice(0,7))) return
  const balances=totals(selected)
  const proofs=currencies.flatMap(currency=>{
    const rows=receipts.filter(e=>e.fields.currency===currency)
    if (!rows.length) return []
    const sum=(status:string)=>rows.reduce((n,e)=>e.fields.status===status?n+BigInt(e.fields.amount):n,zero)
    const approved=sum('approved'), pending=sum('pending'), rejected=sum('rejected')
    const prices=priced.filter(p=>p.currency===currency)
    // Reserve future halves and frozen cancellations before reporting excess.
    // No amount ever moves to another month or pays an unrelated currency.
    const reserved=prices.reduce((n,p)=>n+BigInt(p.cancelled?p.entry.fields.cancelledPaid:p.amount),zero)
    const credit=!unpriced && prices.length && approved>reserved ? approved-reserved : zero
    return [{currency,approved,pending,rejected,credit,unmatched:!prices.length}]
  })
  return {
    balances,proofs,unpriced,older:totals(older),oldest:older[0]?.start,
    olderPending:older.some(d=>d.pending>zero),
    future:priced.some(p=>!p.cancelled && p.term.start>day),
    cancelled:priced.some(p=>p.cancelled),
    unpaid:officeUnpaid(actor,data,id,items,stamp),
    outstanding:older.length>0 || selected.some(d=>d.remaining>zero),
  }
}

export function subscriptionChecks(actor:Actor,data:Academy,students:Set<string>,month:string,stamp=Date.now()) {
  if (!actor.id || (actor.role!=='coordinator' && actor.role!=='manager')) return []
  const day=clockAt(new Date(stamp)).date
  const assigned=new Set(actor.studentIds)
  const matches=data.students.filter(s=>students.has(s.id) && (!limited(actor) ||
    (s.branch===actor.branchScope && assigned.has(s.id))))
  const index=byStudent(data,new Set(matches.map(s=>s.id)))
  const rows=matches.flatMap(student=>{
    const status=monthStatus(actor,index.get(student.id)!,student.id,month,day,stamp)
    return status?[{student,...status}]:[]
  })
  return rows.sort((a,b)=>Number(b.unpaid===2)-Number(a.unpaid===2) ||
    (a.oldest??'9999-12-31').localeCompare(b.oldest??'9999-12-31') || Number(b.outstanding)-Number(a.outstanding))
}
