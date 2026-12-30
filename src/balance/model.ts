import type {Academy, Actor, Entry} from '../core/types'
import {parseDate, today} from '../core/time.ts'
import {isAmount, isCurrency, type Currency} from '../finance/money.ts'

/** What a family owed, or had paid ahead, when the academy moved to the app.
 * The opening amount never changes. Each later payment is its own entry, and a
 * mistake is voided with a reason, so the office can always explain the total. */
export type Side = 'due'|'credit'
export type Opening = {entry:Entry; side:Side; amount:bigint; settled:bigint; remaining:bigint; currency:Currency; moves:Entry[]}
const zero = BigInt(0)
const text = (value:string|undefined,required=false) => value===undefined ? !required :
  !!value.trim() && value.length<=300 && !/[\x00-\x1f\x7f\u202a-\u202e<>]/.test(value)
const only = (fields:Entry['fields'],...keys:string[]) => Object.keys(fields).every(k => keys.includes(k))

export function canReadBalance(actor:Actor,entry:Entry,data:Academy) {
  const child = entry.kind==='balance' && !entry.staffId && !entry.recipientId && data.students.find(s => s.id===entry.studentId)
  if (!child || !actor.id) return false
  switch (actor.role) {
    case 'manager': return true
    case 'coordinator': return actor.branchScope===undefined || child.branch===actor.branchScope && actor.studentIds.includes(child.id)
    case 'parent': return actor.studentIds.includes(child.id) && entry.fields.status==='posted'
    default: return false
  }
}

export function openings(data:Academy,studentId:string):Opening[] {
  const rows = data.entries.filter(e => e.kind==='balance' && e.studentId===studentId && e.fields.status==='posted')
  return rows.filter(e => e.fields.type==='opening').flatMap(entry => {
    const {side,amount:raw,currency} = entry.fields
    if (side!=='due' && side!=='credit' || !isAmount(raw) || !isCurrency(currency)) return []
    const moves = rows.filter(e => e.fields.type==='settlement' && e.fields.openingId===entry.id && isAmount(e.fields.amount))
      .sort((a,b) => a.createdAt.localeCompare(b.createdAt))
    const amount = BigInt(raw), settled = moves.reduce((sum,e) => sum+BigInt(e.fields.amount),zero)
    return [{entry,side,amount,settled,remaining:amount-settled,currency,moves}]
  })
}

export function openingFields(side:Side,amount:string,currency:Currency,date:string,note?:string):Entry['fields'] {
  return {type:'opening',status:'posted',side,amount,currency,date,...(note?.trim() && {note:note.trim()})}
}

/** Runs on the complete proposed school, in the app for clear feedback and on the server as the rule. */
export function balanceIssue(actor:Actor,entry:Entry,old:Entry|undefined,before:Academy,after:Academy):'denied'|'invalid'|'duplicate'|'amount'|'reason'|undefined {
  const office = actor.role==='manager' || actor.role==='coordinator'
  if (!office || !canReadBalance(actor,entry,before) || !canReadBalance(actor,entry,after)) return 'denied'
  const f = entry.fields
  if (old) {
    // Only a manager can cancel an entry. Nothing else about it can change.
    if (actor.role!=='manager' || old.fields.status!=='posted' || f.status!=='void' || f.reviewerId!==actor.id ||
      Object.keys({...old.fields,...f}).some(k => !['status','response','reviewerId'].includes(k) && old.fields[k]!==f[k])) return 'denied'
    if (!text(f.response,true)) return 'reason'
    if (f.type==='opening' && after.entries.some(e => e.kind==='balance' && e.fields.openingId===entry.id && e.fields.status==='posted')) return 'amount'
    return
  }
  if (f.status!=='posted' || !isAmount(f.amount) || !isCurrency(f.currency) || !parseDate(f.date ?? '') || f.date>today() || !text(f.note)) return 'invalid'
  if (f.type==='opening') {
    if (actor.role!=='manager') return 'denied'
    if (!only(f,'type','status','side','amount','currency','date','note') || !['due','credit'].includes(f.side)) return 'invalid'
    return after.entries.some(e => e.kind==='balance' && e.id!==entry.id && e.studentId===entry.studentId &&
      e.fields.type==='opening' && e.fields.status==='posted' && e.fields.currency===f.currency) ? 'duplicate' : undefined
  }
  if (f.type!=='settlement' || !only(f,'type','status','openingId','amount','currency','date','note')) return 'invalid'
  const target = openings(after,entry.studentId!).find(o => o.entry.id===f.openingId)
  if (!target || target.currency!==f.currency) return 'invalid'
  return target.remaining<zero ? 'amount' : undefined
}
