import type { Academy, Actor, Entry, Ticket } from '../core/types'
import { parseDate, today } from '../core/time'
import { attachmentInfo } from '../community/materials'
import { isAmount, isCurrency } from './money'
import { isPayOp, canReadPayOp, payOpIssue, payExtensionIssue } from '../payops/policy'
import { validPayer, validTransferSettings } from './transfer'
import { awaitingRenewal, bookingIssue, matchesReceipt } from '../requests/booking'
import {validText,validMonth} from './validation'
import {monthlyBudget} from './totals'

type Fields = Entry['fields']
type Issue = 'denied' | 'invalid' | 'duplicate' | 'method' | 'change' | 'reason' | 'staff'

export {monthlyBudget} from './totals'
export {validText,validMonth} from './validation'
const staff = (a: Actor) => a.role === 'teacher' || a.role === 'coordinator'
const office = (a: Actor) => a.role === 'manager' || a.role === 'coordinator'
const linked = (a: Actor, e: Entry) => a.role === 'parent' && !!e.studentId && a.studentIds.includes(e.studentId)

function addressed(e: Entry) {
  return e.recipientId === undefined &&
    (e.kind === 'salary' ? !!e.staffId : e.staffId === undefined) &&
    (e.kind === 'receipt' ? !!e.studentId : e.studentId === undefined)
}

/** Used for unfiltered local demo data as well as the connected snapshot. */
export function visibleFinance(a: Actor, e: Entry, data: Academy): boolean {
  if (isPayOp(e.kind)) return canReadPayOp(a,e,data)
  if (!addressed(e) || !a.id) return false
  switch (e.kind) {
    case 'receipt':
      if (a.role==='coordinator' && a.branchScope!==undefined)
        return a.studentIds.includes(e.studentId!) && data.students.some(s=>s.id===e.studentId && s.branch===a.branchScope)
      return office(a) || (e.authorId === a.id && linked(a, e) && data.students.some(s => s.id === e.studentId))
    case 'salary': return a.role === 'manager' || (staff(a) && a.id === e.staffId)
    case 'expense': case 'budget': return a.role === 'manager'
    case 'paymentMethod': return a.role === 'manager' || (e.fields.active === '1' && (a.role === 'parent' || staff(a)))
    default: return false
  }
}

// Route ownership is separate from permission to collect money. A blocked
// request must still be identifiable so we can explain how to resolve it.
export function linkedChange(ticket: Ticket, parentId: string, studentId: string) {
  const booking = ticket.booking
  if (booking && (booking.kind!=='hold' && booking.kind!=='paid' || ticket.status!=='pending' ||
      !booking.amount || !booking.currency || !isAmount(booking.amount) || !isCurrency(booking.currency))) return false
  return ticket.kind === 'change' && ticket.submittedBy === parentId && ticket.studentId === studentId &&
    (ticket.changeType === 'permanent' || ticket.changeType === 'duration' || ticket.changeType === 'extra') &&
    (ticket.status === 'pending' || ticket.status === 'approved')
}

export function eligibleChange(ticket:Ticket,parentId:string,studentId:string,data?:Academy,actor?:Actor,now=Date.now()) {
  return linkedChange(ticket,parentId,studentId) && (data ? !bookingIssue(data,ticket,now,actor) : !ticket.booking)
}

export function activeSalary(rows: Entry[], staffId: string, month: string, currency: string, except?: string) {
  return rows.find(r => r.kind === 'salary' && r.id !== except && r.staffId === staffId && r.fields.month === month &&
    r.fields.currency === currency && r.fields.status !== 'cancelled')
}

function only(fields: Fields, ...keys: string[]) {
  return Object.keys(fields).every(k => keys.includes(k) && typeof fields[k] === 'string' && !!fields[k].trim())
}

// Checking the union of keys also prevents removing optional fields on a full-record upsert.
function locked(old: Entry, next: Fields, ...editable: string[]) {
  return Object.keys({...old.fields, ...next}).every(k => editable.includes(k) || old.fields[k] === next[k])
}

function optional(value: string | undefined, max?: number) {
  return value === undefined || validText(value, max)
}

function receipt(a: Actor, e: Entry, old: Entry | undefined, before: Academy, after: Academy): Issue | undefined {
  const f = e.fields
  if (!old) {
    if (!linked(a, e) || !before.students.some(s => s.id === e.studentId) ||
        f.status !== 'pending' || f.reviewerId !== undefined || f.response !== undefined) return 'denied'
    if (f.methodId !== undefined) {
      const method = before.entries.find(m => m.id===f.methodId && m.kind==='paymentMethod')
      if (!method || method.fields.active!=='1' || method.fields.name!==f.methodName ||
          method.fields.network!==f.methodNetwork || !validTransferSettings(method.fields) ||
          (method.fields.network && (f.currency!=='EGP' || f.methodVersion!==(method.updatedAt || method.createdAt)))) return 'method'
    }
    if (f.payer!==undefined && !validPayer(f.payer)) return 'invalid'
  } else {
    if (!office(a) || !visibleFinance(a,old,before) || a.id === old.authorId || old.fields.status !== 'pending' ||
        !['approved','rejected'].includes(f.status) || f.reviewerId !== a.id ||
        !locked(old, f, 'status','response','reviewerId')) return 'denied'
    if (f.status === 'rejected' && !f.response?.trim()) return 'reason'
  }
  if (!only(f, 'status','month','currency','amount','purpose','support','attachment','supportAttachment',
      'period','methodId','methodName','methodNetwork','methodVersion','walletLast4','payer','changeId','response','reviewerId') ||
      !['subscription','change','sponsorship'].includes(f.purpose) ||
      (f.period !== undefined && (f.purpose!=='subscription' || !['full','half','trial'].includes(f.period))) ||
      (f.methodId === undefined) !== (f.methodName === undefined) ||
      (f.methodNetwork === undefined) !== (f.methodVersion === undefined) ||
      (f.methodNetwork !== undefined && f.methodId === undefined) ||
      (f.walletLast4 !== undefined && !/^\d{4}$/.test(f.walletLast4)) ||
      !optional(f.payer, 100) || !optional(f.response) ||
      (f.attachment !== undefined && !attachmentInfo(f.attachment)) ||
      (f.supportAttachment !== undefined && !attachmentInfo(f.supportAttachment)) ||
      (f.support !== undefined && (!isAmount(f.support) || f.purpose === 'sponsorship')) ||
      (f.supportAttachment !== undefined && (!f.support || f.supportAttachment === f.attachment)) ||
      (f.changeId !== undefined && f.purpose !== 'change')) return 'invalid'
  if (f.changeId && f.status !== 'rejected') {
    const ticket = after.tickets.find(t => t.id === f.changeId)
    const now=Date.now()
    // The availability projection belongs to the original snapshot. Check
    // the resulting state too, including stops or excuses in the same save.
    if (!ticket || !eligibleChange(ticket,e.authorId,e.studentId!,before,a,now) || bookingIssue(after,ticket,now,a,before))
      return 'change'
    if (ticket.booking) {
      if (f.status==='approved' && awaitingRenewal(ticket,now)) return 'change'
      if (Date.parse(e.createdAt)>now || !matchesReceipt(ticket,e)) return 'change'
      if (after.entries.some(r=>r.kind==='receipt' && r.id!==e.id && r.studentId===e.studentId &&
          r.authorId===e.authorId && r.fields.changeId===ticket.id &&
          (r.fields.status==='pending' || r.fields.status==='approved'))) return 'duplicate'
    }
  }
}

function salary(a: Actor, e: Entry, old: Entry | undefined, after: Academy): Issue | undefined {
  const f = e.fields
  if (a.role === 'manager') {
    if (!old) {
      if (f.status !== 'pending' || f.comment !== undefined || f.ack !== undefined ||
          f.reviewerId !== undefined || f.response !== undefined) return 'denied'
      if (!after.people.some(p => p.id === e.staffId && p.active && (p.role === 'teacher' || p.role === 'coordinator'))) return 'staff'
    } else {
      if (old.fields.status !== 'pending' || !['approved','cancelled'].includes(f.status) ||
          f.reviewerId !== a.id || !locked(old, f, 'status','response','reviewerId')) return 'denied'
      if ((f.status === 'cancelled' || f.ack === 'question') && !f.response?.trim()) return 'reason'
    }
  } else if (!staff(a) || a.id !== e.staffId || !old || !['pending','approved'].includes(old.fields.status) ||
      old.fields.ack !== undefined || !locked(old, f, 'comment','ack') ||
      !['confirmed','question'].includes(f.ack)) return 'denied'
  if (!only(f, 'month','currency','amount','status','note','comment','ack','response','reviewerId','calculation',
      ...Object.keys(f).filter(key=>/^calc([1-9]|1[0-2])$/.test(key))) ||
      !optional(f.note) || !optional(f.response) || !optional(f.comment) ||
      (f.ack === 'question') !== !!f.comment) return 'invalid'
  if (f.status !== 'cancelled' && activeSalary(after.entries,e.staffId!,f.month,f.currency,e.id)) return 'duplicate'
}

/** Inputs are full records. The server also checks generic shape, time stamps and file bytes. */
export function financeIssue(a: Actor, e: Entry, old: Entry | undefined, before: Academy, after: Academy): Issue | undefined {
  if (isPayOp(e.kind)) return payOpIssue(a,e,old,before,after)
  if (!addressed(e) || !a.id || (old ? old.id !== e.id || old.kind !== e.kind || old.authorId !== e.authorId ||
      old.createdAt !== e.createdAt || old.studentId !== e.studentId || old.staffId !== e.staffId || !addressed(old)
      : e.authorId !== a.id)) return 'denied'
  const f = e.fields
  if (e.kind !== 'salary' && e.kind !== 'receipt' && a.role !== 'manager') return 'denied'
  if (e.kind === 'paymentMethod') {
    if (!only(f, 'name','instructions','active','network','destination','dialFormat') || !validTransferSettings(f) || !validText(f.name, 60) || !optional(f.instructions, 300) ||
        !['1','0'].includes(f.active) || (!old && f.active !== '1')) return 'invalid'
    if (f.active === '1' && after.entries.some(r => r.id !== e.id && r.kind === 'paymentMethod' &&
        r.fields.active === '1' && (r.fields.name.trim().toLowerCase() === f.name.trim().toLowerCase() ||
          (f.network && r.fields.network===f.network && r.fields.destination?.toLowerCase()===f.destination.toLowerCase())))) return 'duplicate'
    return
  }
  // Reject unauthorized actions before giving any field-specific feedback.
  if (e.kind === 'receipt' && (old ? !office(a) : !linked(a,e))) return 'denied'
  if (e.kind === 'salary' && a.role !== 'manager' && (!old || !staff(a) || e.staffId !== a.id)) return 'denied'
  if (!isCurrency(f.currency) || !isAmount(f.amount) || !validMonth(f.month)) return 'invalid'
  if ((e.kind === 'salary' || e.kind === 'expense') && payExtensionIssue(a,e,old,before,after)) return 'invalid'
  switch (e.kind) {
    case 'receipt': return receipt(a, e, old, before, after)
    case 'salary': return salary(a, e, old, after)
    case 'budget':
      if (old && !locked(old, f, 'amount','note')) return 'denied'
      if (!only(f, 'month','amount','currency','note') || !optional(f.note)) return 'invalid'
      if (monthlyBudget(after.entries,f.month,f.currency,e.id)) return 'duplicate'
      return
    case 'expense':
      if (old) {
        if (old.fields.status !== 'posted' || f.status !== 'void' || f.reviewerId !== a.id ||
            !locked(old, f, 'status','response','reviewerId')) return 'denied'
        if (!f.response?.trim()) return 'reason'
      } else if (f.status !== 'posted' || f.response !== undefined || f.reviewerId !== undefined) return 'denied'
      if (!only(f, 'month','amount','currency','date','direction','category','note','method','status','response','reviewerId','templateId') ||
          !['income','expense'].includes(f.direction) || !validText(f.category, 100) || !optional(f.note) ||
          !optional(f.response) || !optional(f.method, 60) || !parseDate(f.date) || f.date.slice(0,7) !== f.month ||
          (!old && f.date > today())) return 'invalid'
      return
    default: return 'denied'
  }
}
