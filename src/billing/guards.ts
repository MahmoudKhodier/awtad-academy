import {clockAt} from '../core/time.ts'
import type {Academy, Mutation, Student, Subscription, T} from '../core/types.ts'
import {plans, readPlan, renewalWindow, successor} from './terms.ts'

// Check both directions. An older snapshot may already have an instruction
// stranded on a non-online profile. Returning must not restart it implicitly.
export function activityPlan(before:Academy, row:Student) {
  const old=before.students.find(s=>s.id===row.id)
  if (!old || (old.activity==='online')===(row.activity==='online')) return
  return plans(before,row.id).find(p=>p.term.status==='active' && !successor(before,p.term))
}

export function activityBlocked(row:Student,before:Academy,after:Academy) {
  const open=activityPlan(before,row)
  if (!open) return false
  const term=after.subscriptions.find(s=>s.id===open.term.id)
  return !term || term.status==='active'
}

export const activityWarning=(t:T)=>t(
  'أوقف اشتراك الأونلاين مؤقتًا قبل تغيير البرنامج، أو أنهِه من «الاشتراكات».',
  'Pause the online term before changing programs, or end it in Subscriptions.')

// A stopped renewal is still reversible until the next Cairo boundary.
// Check that window before any proposed manual successor could hide it.
export function renewalIssue(before:Academy,row:Subscription,day:string,t:T,after=before) {
  if (row.activity!=='online') return
  for (const entry of after.entries) {
    if (entry.kind!=='tuition' || entry.studentId!==row.studentId || entry.fields.termId===row.id) continue
    const term=after.subscriptions.find(s=>s.id===entry.fields.termId)
    const plan=term && readPlan(term,entry)
    if (!term || !plan) continue
    if (term.end<row.start) {
      if (term.status==='active' && (plan.renew || renewalWindow(before,plan,day)))
        return t('قرار التجديد التلقائي ما زال متاحًا للأسرة. اترك الطلب قيد المراجعة وراجع الاشتراك الحالي.',
          'The family renewal decision is still open. Leave the request pending and review the current subscription.')
    } else if (row.status!=='expired' && row.end>=term.start && !plan.cancelled)
      return t('يوجد اشتراك مسعّر في هذه التواريخ. راجع المدة الحالية.','A priced term already covers these dates. Review the current term.')
  }
}

export function subscriptionIssue(before:Academy,row:Subscription,day:string,t:T,after=before) {
  const old=before.subscriptions.find(s=>s.id===row.id)
  if (old && before.entries.some(e=>e.kind==='tuition' && e.fields.termId===old.id)) {
    if (old.start!==row.start || old.end!==row.end || old.studentId!==row.studentId ||
        old.activity!==row.activity || old.sessions!==row.sessions)
      return t('بعد تسجيل الرسوم يمكن تغيير الحالة فقط.','Only the status of a priced term can change.')
    if (old.status!==row.status) {
      const student=after.students.find(s=>s.id===row.studentId)
      // Even after its last day an old instruction can be safely put on
      // hold during a program change. It can never be resumed after expiry.
      const pauseOnMove=row.status==='paused' && student && activityPlan(before,student)?.term.id===old.id
      if (old.status==='expired' || old.end<day && !pauseOnMove ||
          row.status==='active' && (student?.activity!=='online' || successor(after,row)))
        return t('راجع البرنامج وتواريخ الاشتراك قبل تغيير الحالة.','Check the program and term dates before changing status.')
    }
  }
  return renewalIssue(before,row,day,t,after)
}

export const english:T=(_,en)=>en

/** Validate the whole local edit before maintenance or persistence. */
export function assertDemoBilling(before:Academy,after:Academy,changes:Mutation[],now:Date) {
  const day=clockAt(now).date
  for (const {collection,record} of changes) {
    if (collection==='students' && activityBlocked(record,before,after) ||
        collection==='subscriptions' && subscriptionIssue(before,record,day,english,after) ||
        collection==='tickets' && record.kind==='renew' && record.status==='approved' &&
          !after.subscriptions.some(s=>s.studentId===record.studentId && s.status==='active' &&
            !before.subscriptions.some(old=>old.id===s.id))) throw new Error('INVALID')
  }
}
