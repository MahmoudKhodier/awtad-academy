import type {Academy, Actor, Entry} from '../core/types'
import {parseDate} from '../core/time'
import {isAmount, isCurrency, type Currency} from '../finance/money'
import {validText} from '../finance/validation'

type Side = 'previous'|'next'
export type Outcome = 'included'|'paid'|'separate'
export type Share = {
  splitId:string; transferId:string; studentId:string; effective:string; month:string
  teacherId:string; side:Side; currency:Currency; amount:string
  salary?:Entry; history:Entry[]; outcome?:Outcome
}

const pair = (id:string,side:string)=>JSON.stringify([id,side])
const payKey = (id:string,month:string,currency:string)=>JSON.stringify([id,month,currency])

function source(s:Share) {
  const {splitId,side,teacherId,month,currency,amount}=s
  return {splitId,side,teacherId,month,currency,amount}
}

export function reviewFields(s:Share,outcome:Outcome,reason:string):Entry['fields']|undefined {
  if (!['included','paid','separate'].includes(outcome) || !validText(reason,200) || reason!==reason.trim() ||
      (outcome==='included' && !s.salary)) return
  const fields:Entry['fields']={...source(s),outcome,reason,version:String(s.history.length+1)}
  if (outcome==='included') fields.salaryId=s.salary!.id
  if (s.history.length) fields.priorId=s.history[0].id
  return fields
}

// The effective day is already a Cairo calendar date. Never use a record timestamp,
// the student's current teacher, a coincidental amount or a free-text adjustment.
export function transferShares(actor:Actor,data:Academy):Share[] {
  if (actor.role!=='manager' || !actor.id) return []
  const plans=new Map<string,Entry>()
  const splits=new Map<string,Entry|null>()
  const salaries=new Map<string,Entry|null>()
  const reviews=new Map<string,Entry[]>()
  for (const e of data.entries) {
    const f=e.fields
    if (e.kind==='studentTransfer') plans.set(e.id,e)
    if (e.kind==='transferSplit') splits.set(f.transferId,splits.has(f.transferId) ? null : e)
    if (e.kind==='salary' && e.staffId && ['pending','approved'].includes(f.status)) {
      const key=payKey(e.staffId,f.month,f.currency)
      salaries.set(key,salaries.has(key) ? null : e)
    }
    if (e.kind==='splitReview') {
      const key=pair(f.splitId,f.side)
      const list=reviews.get(key) ?? []
      list.push(e)
      reviews.set(key,list)
    }
  }
  const rows:Share[]=[]
  for (const [transferId,split] of splits) {
    const plan=plans.get(transferId)
    if (!split || !plan || plan.fields.status!=='executed' || !plan.studentId || !plan.staffId ||
        !plan.fields.from || plan.fields.from===plan.staffId || !parseDate(plan.fields.effective) ||
        plan.studentId!==split.studentId || plan.staffId!==split.staffId) continue
    const f=split.fields
    if (f.status!=='approved' || !f.approvedBy || !isCurrency(f.currency) ||
        ![f.previous,f.next,f.total].every(isAmount) || BigInt(f.previous)+BigInt(f.next)!==BigInt(f.total)) continue
    const effective=plan.fields.effective, month=effective.slice(0,7)
    for (const side of ['previous','next'] as const) {
      const teacherId=side==='previous' ? plan.fields.from : plan.staffId
      const salary=salaries.get(payKey(teacherId,month,f.currency)) ?? undefined
      const history=(reviews.get(pair(split.id,side)) ?? []).sort((a,b)=>Number(b.fields.version)-Number(a.fields.version))
      const row:Share={splitId:split.id,transferId,studentId:plan.studentId,effective,month,teacherId,
        side,currency:f.currency,amount:f[side],salary,history}
      const last=history[0]?.fields
      // Voiding a salary reopens its share, even if a replacement has the same amount.
      if (last && last.version===String(history.length) && Object.entries(source(row)).every(([k,v])=>last[k]===v) &&
          (last.outcome==='paid' || last.outcome==='separate' ||
            (last.outcome==='included' && salary && last.salaryId===salary.id))) row.outcome=last.outcome
      rows.push(row)
    }
  }
  return rows
}

export function forSalary(rows:Share[],staffId:string|undefined,month:string) {
  // Also surface a different currency, clearly separated, so it cannot disappear
  // from review when the teacher has only one payroll currency.
  return rows.filter(s=>s.teacherId===staffId && s.month===month)
}

export function validReview(actor:Actor,e:Entry,before:Academy,after:Academy) {
  const f=e.fields
  const match=(row:Share)=>row.splitId===f.splitId && row.side===f.side
  const current=transferShares(actor,before).find(match)
  if (!current) return false
  const expected=reviewFields(current,f.outcome as Outcome,f.reason)
  if (!expected || Object.keys(f).length!==Object.keys(expected).length ||
      !Object.entries(expected).every(([k,v])=>f[k]===v)) return false
  const next=transferShares(actor,after).find(match)
  return !!next && next.history.length===current.history.length+1 && next.history[0].id===e.id &&
    next.outcome===f.outcome && next.salary?.id===current.salary?.id
}
