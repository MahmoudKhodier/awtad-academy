import {isDeepStrictEqual} from 'node:util'
import {canReadTuition, nextTerm, readPlan, renewalWindow, successor, termStart} from '../src/billing/terms.ts'
import {activityBlocked, activityWarning, english, subscriptionIssue} from '../src/billing/guards.ts'
import {today} from '../src/core/time.ts'
import type {Academy, Actor, Entry, Student, Subscription} from '../src/core/types.ts'
import {allow, check} from './errors.ts'

export function canRead(actor:Actor, entry:Entry, data:Academy):boolean {
  return canReadTuition(actor,entry,data)
}

function linked(data:Academy, termId:string) {
  return data.entries.filter(e=>e.kind==='tuition' && e.fields.termId===termId)
}

/** Called after prepareEntry. Clients never roll terms forward or edit a
 * billed amount. Guardians can only change the next renewal instruction. */
export function authorize(actor:Actor, entry:Entry, old:Entry|undefined, before:Academy, after:Academy):void {
  allow(canRead(actor,entry,before) && canRead(actor,entry,after))
  const day=today()
  const term=after.subscriptions.find(s=>s.id===entry.fields.termId)
  const previous=before.subscriptions.find(s=>s.id===entry.fields.termId)
  allow(term && term.studentId===entry.studentId && term.activity==='online')
  const plan=readPlan(term,entry)
  check(plan && !plan.cancelled && entry.fields.startedPaid===undefined && linked(after,term.id).length===1)
  if (old) {
    allow(actor.role==='parent' && previous && isDeepStrictEqual(previous,term) &&
      old.id===entry.id && old.authorId===entry.authorId && old.createdAt===entry.createdAt &&
      old.studentId===entry.studentId && canRead(actor,old,before) &&
      isDeepStrictEqual(entry.fields,{...old.fields,renew:old.fields.renew==='1'?'0':'1'}))
    const prior=readPlan(previous,old)
    check(prior && renewalWindow(before,prior,day) && renewalWindow(after,plan,day),
      'Review the current term before changing renewal.')
    return
  }
  allow((actor.role==='manager' || actor.role==='coordinator') && entry.authorId===actor.id)
  check(after.students.some(s=>s.id===entry.studentId && s.activity==='online'))
  check(plan.renew && term.status==='active' && term.end>=day && !successor(after,term) &&
    !linked(before,term.id).length && nextTerm(plan))
  if (previous) {
    // Opt-in applies only to the next calendar period of an unchanged term.
    check(plan.mode==='next' && isDeepStrictEqual(previous,term))
  } else {
    check(plan.mode==='current' && term.start>=termStart(day,plan.cadence))
    check(![before,after].some(data=>data.subscriptions.some(s=>s.id!==term.id &&
      s.studentId===term.studentId && s.activity==='online' && s.start<=term.end && s.end>=term.start)),
      'A previous online term already covers those dates.')
  }
}

export function checkStudentActivity(row:Student,before:Academy,after:Academy):void {
  check(!activityBlocked(row,before,after),activityWarning(english))
}

/** Ordinary office edits (including request approvals) may pause or end a
 * priced term. They must not rewrite history or revive a lapsed chain. */
export function checkSubscription(row:Subscription, before:Academy, after:Academy):void {
  const old=before.subscriptions.find(s=>s.id===row.id)
  if (old && linked(before,old.id).length) allow(isDeepStrictEqual(row,{...old,status:row.status}))
  const issue=subscriptionIssue(before,row,today(),english,after)
  check(!issue,issue)
}
