import type { Academy, Actor, Entry, Mutation, ScreenProps, T } from '../core/types'
import { applyBatch } from '../core/records'
import { canReadTuition } from '../billing/model'
import { digits, today } from '../core/time'
import { minorUnits, type Currency } from './money'
import { financeIssue, visibleFinance } from './policy'

export const currentMonth = () => today().slice(0, 7)
export { shiftMonth } from '../core/time'

export const newest = (a: Entry, b: Entry) => b.createdAt.localeCompare(a.createdAt)
export function pendingFirst(a: Entry, b: Entry) {
  const p = a.fields.status === 'pending', q = b.fields.status === 'pending'
  return p === q ? (p ? newest(b,a) : newest(a,b)) : p ? -1 : 1
}

export function financeRows({actor, data}: Pick<ScreenProps, 'actor'|'data'>) {
  return data.entries.filter(e => visibleFinance(actor, e, data) || canReadTuition(actor,e,data))
}

export function create(id: string, actor: Actor, kind: Entry['kind'], fields: Entry['fields'],
                       target: Pick<Entry, 'staffId'|'studentId'> = {}): Entry {
  return {id, authorId: actor.id, createdAt: new Date().toISOString(), kind, ...target, fields}
}

export function edit(old: Entry, fields: Entry['fields']): Entry {
  return {...old, fields, updatedAt: new Date().toISOString()}
}

export function decide(old: Entry, actor: Actor, status: 'approved'|'rejected'|'void'|'cancelled', response: string) {
  return edit(old, {...old.fields, status, reviewerId: actor.id, ...optional('response', response)})
}

export function acknowledge(old: Entry, comment: string) {
  return edit(old, {...old.fields, ack: comment.trim() ? 'question' : 'confirmed', ...optional('comment', comment)})
}

export function optional(name: string, value: string | undefined): Record<string, string> {
  return value?.trim() ? {[name]: value.trim()} : {}
}

export type ReceiptPeriod = 'full'|'half'|'trial'
export type ReceiptDraft = {
  period?: ReceiptPeriod
  studentId: string; purpose: 'subscription'|'change'|'sponsorship'; month: string
  currency: Currency; amount: string; support: string; attachment: string; supportAttachment: string
  walletLast4: string; payer: string; method?: Entry; changeId: string
}

export function selectedMethod(methods: Entry[], selected?: Entry) {
  const current = selected && methods.find(m => m.kind==='paymentMethod' && m.fields.active==='1' && m.id===selected.id)
  const changed = !!selected && (!current || current.fields.name!==selected.fields.name ||
    current.fields.instructions!==selected.fields.instructions || current.fields.network!==selected.fields.network ||
    current.fields.destination!==selected.fields.destination || current.fields.dialFormat!==selected.fields.dialFormat ||
    current.updatedAt!==selected.updatedAt || current.createdAt!==selected.createdAt)
  return {current,changed}
}

/** 'amount' is the primary item, never inclusive of any additional sponsorship. */
export function makeReceipt(id: string, actor: Actor, draft: ReceiptDraft) {
  const d = draft
  const fields: Entry['fields'] = {
    status: 'pending', month: d.month, currency: d.currency, purpose: d.purpose,
    amount: minorUnits(d.amount) ?? '', ...optional('attachment', d.attachment),
    ...(d.walletLast4 && {walletLast4:/^\d{4}$/.test(digits(d.walletLast4)) ? digits(d.walletLast4) : ''}),
    ...optional('payer', d.payer),
    ...(d.purpose==='subscription' && d.period && {period:d.period}),
    ...(d.method && {methodId: d.method.id, methodName: d.method.fields.name}),
    ...(d.method?.fields.network && {methodNetwork:d.method.fields.network, methodVersion:d.method.updatedAt || d.method.createdAt}),
  }
  if (d.purpose === 'change' && d.changeId) fields.changeId = d.changeId
  if (d.purpose !== 'sponsorship') {
    if (d.support.trim()) fields.support = minorUnits(d.support) ?? ''
    if (d.supportAttachment) fields.supportAttachment = d.supportAttachment
  }
  return create(id, actor, 'receipt', fields, {studentId: d.studentId})
}

export {receiptAmount, monthTotals, summaryLines, statement, type Totals} from './totals'
export {receiptMatch} from './match'

// Check the exact draft and original record again at confirmation, including after a refresh.
export function sameEntry(a?: Entry, b?: Entry) {
  return a===b || JSON.stringify(a)===JSON.stringify(b)
}

export function prepare(actor: Actor, data: Academy, entry: Entry, old?: Entry) {
  const current = data.entries.find(e => e.id === entry.id)
  if (!sameEntry(current,old)) return {issue: 'stale' as const}
  const changes: Mutation[] = [{collection: 'entries', record: entry}]
  const issue = financeIssue(actor, entry, old, data, applyBatch(data, changes))
  return issue ? {issue} : {changes}
}

export function issueText(issue: string, t: T) {
  switch (issue) {
    case 'denied': case 'stale': return t('تعذّر حفظ هذا السجل. راجع أحدث بياناته وصلاحيات الحساب.', 'Check the latest record and your account permissions before saving.')
    case 'duplicate': return t('يوجد سجل مماثل. راجع السجلات السابقة.', 'A matching record already exists. Check previous entries.')
    case 'reason': return t('اكتب سبب القرار أولًا.', 'Give a reason for this decision.')
    case 'staff': return t('اختر معلّمًا أو إداريًا نشطًا.', 'Choose an active teacher or coordinator.')
    case 'method': return t('تغيّرت طريقة الدفع. اختر الطريقة من جديد.', 'The payment method changed. Select it again.')
    case 'change': return t('طلب التغيير غير متاح. راجع حالته أولًا.', 'This change request is unavailable. Check its status.')
    default: return t('راجع الحقول. تجنّب الروابط وأرقام الحسابات والبطاقات.', 'Check the fields. Leave out links, account numbers and card details.')
  }
}
