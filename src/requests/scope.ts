import type { Actor, ScreenProps, Student, T, Ticket } from '../core/types'
import { isoOrder } from '../core/time'

export type Context = Pick<ScreenProps, 'data' | 'actor' | 'student' | 't' | 'lang'>

// The local demo can include several unrelated families. Never trust a route, or
// even a previously selected Student, to identify a linked child by itself.
export function familyScope({data, actor, student}: Pick<Context, 'data' | 'actor' | 'student'>) {
  const child = actor.role === 'parent' && actor.id &&
    data.students.find(s => s.id === student?.id && actor.studentIds.includes(s.id))
  if (!child) return
  const teacher = data.people.find(p => p.id === child.teacherId && p.active && p.role === 'teacher')
  const lessons = data.lessons.filter(l => l.studentIds.includes(child.id)).sort(isoOrder)
  const tickets = data.tickets.filter(r => owns(actor, child, r))
    .sort((a,b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
  const terms = data.subscriptions.filter(s => s.studentId === child.id)
    .sort((a,b) => b.start.localeCompare(a.start))
  return {child, teacher, lessons, tickets, terms, bookingView:actor.bookingView}
}

export type Scope = NonNullable<ReturnType<typeof familyScope>>
export type Family = ScreenProps & Scope
export function officeExcuseRecord(r:Ticket) {
  return !!r.officeContact && r.kind==='excuse' && !!r.lessonId && (r.status==='approved' || r.status==='cancelled')
}
export function contactMethod(value:NonNullable<Ticket['officeContact']>,t:T){
  return {phone:t('مكالمة هاتفية','Phone call'),message:t('رسالة','Message'),inPerson:t('في المقر','In person')}[value]
}
export function officeReply(r:Ticket,t:T){
  return r.status==='cancelled'?t('تراجعت الإدارة عن تسجيل العذر. راجع موعد الحصة.','The office withdrew this excuse. Check the lesson time.'):
    t('اعتمدت الإدارة العذر. يمكن طلب تعويض منفصل.','The office approved this excuse. You can request a separate make-up lesson.')
}
export function owns(actor: Actor, child: Student, r: Ticket) {
  return actor.role === 'parent' && !!actor.id && actor.studentIds.includes(child.id) &&
    (r.submittedBy === actor.id || officeExcuseRecord(r)) && r.studentId === child.id
}

export function cancelTicket(ctx: Context, id: string, stamp = new Date().toISOString()) {
  const ticket = familyScope(ctx)?.tickets.find(r => r.id === id && r.status === 'pending')
  if (!ticket) return
  return {collection:'tickets' as const, record:{...ticket, status:'cancelled' as const, handledAt:stamp}}
}
