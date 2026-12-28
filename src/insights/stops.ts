import { readPlan } from '../billing/terms'
import { clockAt, fullDate, normalize, parseDate, plusDays, today } from '../core/time'
import type { Academy, Activity, Entry, Subscription, T, Ticket } from '../core/types'
import { actionName, activityName } from '../requests/model'

const activities:Activity[] = ['online','onsite','football','camp','course','nursery']
const ar:T = a => a
const en:T = (_,b) => b
type Form = {reason:string; activity?:Activity; start?:string; end?:string}

// Legacy forms carry the term only in the generated first line. Never
// interpret a date inside a family's note or the office reply as a reference.
function stopForm({kind,message,starts,preStart}:Ticket):Form {
  if (kind !== 'pause' && kind !== 'withdraw') return {reason:''}
  const [subject,...rest] = message.trim().split(/\r?\n/)
  const period = / · (\d{4}-\d\d-\d\d) – (\d{4}-\d\d-\d\d)$/.exec(subject)
  const heading = period ? subject.slice(0,period.index) : subject
  for (const t of [ar,en]) {
    const activity = preStart && kind === 'withdraw' &&
      heading === t('طلب انسحاب الآن قبل أول حلقة · القرآن عن بُعد','Withdraw now before the first lesson · Online Quran')
      ? 'online' : activities.find(a => heading === actionName(t,kind)+' · '+activityName(t,a))
    if (!activity) continue
    if (starts && rest[0] === t('تاريخ التوقف المطلوب · ','Preferred stop date · ')+fullDate(starts,t === ar ? 'ar' : 'en'))
      rest.shift()
    return {reason:rest.join('\n').trim(),activity,start:period?.[1],end:period?.[2]}
  }
  return {reason:message.trim()}
}

export function stopReason(ticket:Ticket) {
  return stopForm(ticket).reason
}

function approvalDay(stamp?:string) {
  if (stamp && /^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(stamp) &&
      parseDate(stamp.slice(0,10)) && Number.isFinite(Date.parse(stamp))) return clockAt(new Date(stamp)).date
}

type Case = {id:string; studentId:string; reason:string; activity?:Activity; start?:string; end?:string}
type Approval = Case & {kind:'pause'|'withdraw'; ticketId:string}
type Nonrenewal = Case & {kind:'nonrenewal'; date:string; renewalOff:boolean; nextStart?:string}
type DatedApproval = Approval & {date:string}
type Undated = (Approval | Case & {kind:'officePause'|'officeEnd'}) & {date?:undefined}
export type StopCase = DatedApproval | Nonrenewal | Undated

function linkedTerm(ticket:Ticket, form:Form, date:string|undefined, terms:Subscription[]) {
  const ref = ticket.stopTerm
  if (ref) return terms.find(s => s.id === ref.id && s.activity === ref.activity &&
    s.start === ref.start && s.end === ref.end)
  const day = ticket.starts ?? date
  const candidates = terms.filter(s => (!form.activity || form.activity === s.activity) &&
    (form.start ? s.start === form.start && s.end === form.end :
      day && s.start <= day && day <= s.end && s.status === (ticket.kind === 'pause' ? 'paused' : 'expired')))
  return candidates.length === 1 ? candidates[0] : undefined
}

function reasonGroups(approvals:DatedApproval[]) {
  const grouped = new Map<string,{id:string;reason:string;items:DatedApproval[]}>()
  for (const row of approvals) {
    const id = normalize(row.reason) || row.reason
    const group = grouped.get(id) ?? {id,reason:row.reason,items:[]}
    group.items.push(row)
    grouped.set(id,group)
  }
  return [...grouped.values()].sort((a,b) => b.items.length-a.items.length || a.reason.localeCompare(b.reason))
}

// A live view, not a historical snapshot. Use the inclusive term end as
// a period reference only after it passes. Undated changes have no year.
export function annualStops(data:Academy, year:string, day=today()) {
  const byStudent = new Map(data.students.map(s => [s.id,[] as Subscription[]]))
  for (const term of data.subscriptions) {
    if (term.start <= term.end && parseDate(term.start) && parseDate(term.end)) byStudent.get(term.studentId)?.push(term)
  }
  const approvals:DatedApproval[] = [], nonrenewals:Nonrenewal[] = [], undated:Undated[] = []
  const periodKey = (s:Subscription) => JSON.stringify([s.studentId,s.activity,s.start,s.end])
  const covered = new Set<string>()
  const seen = new Set<string>()
  for (const ticket of data.tickets) {
    const {studentId,kind,id} = ticket
    const terms = byStudent.get(studentId)
    if (!terms || (kind !== 'pause' && kind !== 'withdraw') || ticket.status !== 'approved' || seen.has(id)) continue
    seen.add(id)
    const date = approvalDay(ticket.handledAt)
    const form = stopForm(ticket)
    const term = linkedTerm(ticket,form,date,terms)
    // Resolve against every year before filtering. A December approval
    // can explain the state of a term whose scheduled end is in January.
    if (term) covered.add(periodKey(term))
    const ref = ticket.stopTerm ?? term ?? form
    const item:Approval = {id:'ticket-'+id,ticketId:id,studentId,kind,reason:form.reason,
      activity:ref.activity,start:ref.start,end:ref.end}
    if (!date) undated.push(item)
    else if (date.slice(0,4) === year && date <= day) approvals.push({...item,date})
  }

  // Conflicting plans are not evidence of a renewal decision. Never copy
  // amounts, account details or mutation timestamps into a stop record.
  const prices = new Map<string,Entry|undefined>()
  for (const e of data.entries) if (e.kind === 'tuition') {
    const id = e.fields.termId
    prices.set(id,prices.has(id) ? undefined : e)
  }
  for (const terms of byStudent.values()) {
    terms.sort((a,b) => a.activity.localeCompare(b.activity) || a.start.localeCompare(b.start) ||
      a.end.localeCompare(b.end) || a.id.localeCompare(b.id))
    const activeThrough = new Map<Activity,string>()
    for (const [i,term] of terms.entries()) {
      const {id,studentId,activity,start,end,status} = term
      if (status === 'active') {
        if ((activeThrough.get(activity) ?? '') < end) activeThrough.set(activity,end)
        continue
      }
      if (covered.has(periodKey(term)) || (activeThrough.get(activity) ?? '') >= end) continue
      const next = terms[i+1]?.activity === activity ? terms[i+1] : undefined
      // Overlapping replacements, including a new placement within the
      // original calendar span, must never generate a second stop.
      if (next && next.start <= end) continue
      const entry = prices.get(id)
      const plan = entry && readPlan(term,entry)
      const closed = plan && (plan.cancelled || plan.entry.fields.startedPaid !== undefined || plan.entry.fields.reviewPaid !== undefined)
      const item = {id:'term-'+id,studentId,activity,start,end,reason:''}
      if (status === 'paused' || end >= day || closed) {
        undated.push({...item,kind:status === 'paused' ? 'officePause' : 'officeEnd'})
      } else if (end.slice(0,4) === year && next?.start !== plusDays(end,1)) {
        nonrenewals.push({...item,kind:'nonrenewal',date:end,nextStart:next?.start,
          renewalOff:!next && plan?.renew === false})
      }
    }
  }
  const newest = (a:{date:string;id:string},b:{date:string;id:string}) =>
    b.date.localeCompare(a.date) || a.id.localeCompare(b.id)
  approvals.sort(newest)
  nonrenewals.sort(newest)
  const rows = [...approvals,...nonrenewals].sort(newest)
  const pauses = approvals.filter(item => item.kind === 'pause').length
  return {rows,groups:reasonGroups(approvals),pauses,withdrawals:approvals.length-pauses,
    students:new Set(rows.map(row => row.studentId)).size,nonrenewals,undated}
}
