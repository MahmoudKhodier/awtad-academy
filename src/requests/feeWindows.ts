import type { Academy, Entry, Lesson, Subscription } from '../core/types.ts'
import { today } from '../core/time.ts'
import { nextTerm, plans, renewalWindow, type Plan, type Renewal } from '../billing/terms.ts'
import { isAmount, isCurrency } from '../finance/money.ts'

// The ID in a projected window belongs to the prior term. Its tuition entry
// identifies the exact instruction, independently of rollover ID collisions.
// Projected dates are for quotations only. Never save them as a subscription.
export type FeeWindow = {term:Subscription; renewal?:string; tuition?:Pick<Renewal,'amount'|'currency'>}

export function currentTuition(data:Academy,term:Subscription) {
  return plans(data,term.studentId).find(p=>p.mode==='current' && !p.cancelled && p.term.id===term.id)
}

function upcoming(data:Academy,plan:Plan,day:string,records:Plan[]):FeeWindow|undefined {
  const term=plan.term
  if (!plan.renew || term.start>day) return
  const next=renewalWindow(data,plan,day,records)
  if (!next) return
  return {term:{...term,start:next.start,end:next.end,sessions:next.sessions},renewal:plan.entry.id,tuition:next}
}

export function nextFeeWindow(data:Academy,term:Subscription,day:string) {
  const records=plans(data,term.studentId)
  const plan=records.find(p=>p.term.id===term.id)
  return plan && upcoming(data,plan,day,records)
}

// Accepted holds stay tied to the same instruction even if the office edits
// or withdraws the minute price. A manual term with the same dates cannot
// stand in for an automatic renewal. A later opt-out on the *new* term is
// independent of its active dates.
export function renewalTarget(data:Academy,studentId:string,termId:string,renewal:string,day:string):FeeWindow|undefined {
  const records=plans(data,studentId)
  const prior=records.find(p=>p.term.id===termId && p.entry.id===renewal)
  if (!prior?.renew) return
  if (prior.term.status==='active') return upcoming(data,prior,day,records)
  if (prior.term.status!=='expired' || !data.students.some(s=>s.id===studentId && s.activity==='online')) return
  const next=nextTerm(prior)
  if (!next || day<next.start || day>next.end) return
  // Ignore only verified pre-start cancellations that could have been
  // superseded by the prior placement. Later withdrawals are still barriers.
  const replaced=new Set(records.filter(p=>p.cancelled && p.term.start<=prior.term.start).map(p=>p.term.id))
  const matches=data.subscriptions.filter(s=>s.studentId===studentId && s.activity==='online' &&
    s.start<=next.end && s.end>=next.start && !replaced.has(s.id))
  if (matches.length!==1) return
  const term=matches[0]
  const actual=records.find(p=>p.term.id===term.id)
  if (term.status!=='active' || term.start!==next.start || term.end!==next.end || term.sessions!==next.sessions ||
      !actual || actual.entry.authorId!=='system:tuition' || actual.mode!=='current' || actual.cadence!==prior.cadence ||
      actual.amount!==next.amount || actual.currency!==next.currency) return
  return {term,tuition:actual}
}

export function validFees(entry:Entry,term:Subscription) {
  const f=entry.fields
  return entry.kind==='bookingFees' && entry.studentId===term.studentId && !entry.staffId && !entry.recipientId &&
    term.status==='active' && term.activity==='online' && term.sessions>0 && f.termId===term.id && f.activity===term.activity &&
    f.start===term.start && f.end===term.end && f.sessions===String(term.sessions) && isCurrency(f.currency) &&
    Object.keys(f).every(k=>['termId','activity','start','end','sessions','currency','minute','permanent','original'].includes(k)) &&
    [f.minute,f.permanent,f.original].every(v=>v===undefined || isAmount(v))
}

// Resolve the row independently from the requested date. A future price
// cannot authorize a permanent move or invent a second original tuition.
export function feeTarget(data:Academy,row:Entry,day:string):FeeWindow|undefined {
  const {renewal,...fields}=row.fields
  if (renewal===undefined) {
    const term=data.subscriptions.find(s=>s.id===fields.termId)
    return term && validFees(row,term) ? {term} : undefined
  }
  if (!renewal || !row.studentId || fields.original!==undefined) return
  const target=renewalTarget(data,row.studentId,fields.termId,renewal,day)
  if (!target || target.renewal && fields.permanent!==undefined) return
  if (validFees({...row,fields:{...fields,termId:target.term.id}},target.term)) return target
}

export function feeRows(data:Academy,target:FeeWindow,day:string) {
  const {term,renewal}=target
  return data.entries.filter(e=>{
    if (e.kind!=='bookingFees' || e.studentId!==term.studentId) return false
    if (renewal) return e.fields.renewal===renewal
    if (e.fields.renewal===undefined) return e.fields.termId===term.id
    // A pre-published rate remains editable once that precise term exists.
    if (e.fields.start!==term.start || e.fields.end!==term.end) return false
    const match=feeTarget(data,e,day)
    return match && !match.renewal && match.term.id===term.id
  })
}

export function validFeeEdit(before:Academy,after:Academy,row:Entry,old:Entry|undefined,day:string) {
  if (old && (old.kind!=='bookingFees' || old.studentId!==row.studentId ||
      old.fields.termId!==row.fields.termId || old.fields.renewal!==row.fields.renewal)) return false
  const target=feeTarget(after,row,day)
  if (!target || !feeTarget(before,row,day)) return false
  if (!old && row.fields.renewal && (!target.renewal || !row.fields.minute)) return false
  return !feeRows(after,target,day).some(e=>e.id!==row.id)
}

export function feeFor(data:Academy,studentId:string,lesson:Lesson,date:string,day=today()) {
  if (lesson.activity!=='online') return
  const terms=data.subscriptions.filter(s=>s.studentId===studentId && s.activity==='online' &&
    s.status!=='expired' && s.start<=date && date<=s.end)
  let target:FeeWindow|undefined
  if (terms.length===1) target={term:terms[0]}
  else if (!terms.length) {
    const records=plans(data,studentId)
    const plan=records.at(-1)
    target=plan && upcoming(data,plan,day,records)
    if (!target || date<target.term.start || date>target.term.end) return
  }
  if (!target) return
  const rows=feeRows(data,target,day)
  if (rows.length!==1 || !feeTarget(data,rows[0],day)) return
  return {...target,fees:rows[0].fields}
}
