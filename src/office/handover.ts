import { clockAt, nextClasses } from '../core/time'
import type { ScreenProps } from '../core/types'
import { activeOffice } from './rules'

export function handover({route,actor,data}:Pick<ScreenProps,'route'|'actor'|'data'>,now=clockAt()) {
  if (route.name !== 'enrollments' || !activeOffice(data,actor)) return
  const item = data.registrations.find(r => r.id === route.id)
  if (item?.status !== 'accepted') return
  if (actor.branchScope !== undefined && item.branch !== actor.branchScope) return
  if (!item.acceptedStudentId) return {state:'unlinked'} as const

  const student = data.students.find(s => s.id === item.acceptedStudentId)
  if (!student || !actor.studentIds.includes(student.id) || student.branch !== item.branch ||
      student.activity !== item.activity) return {state:'unavailable'} as const

  const teacher = data.people.find(s => s.id === student.teacherId && s.role === 'teacher' && s.active)
  const allowed = new Set(actor.studentIds)
  const visible = new Set(data.students.filter(s => allowed.has(s.id)).map(s => s.id))
  const lesson = nextClasses(data.lessons,student.id,now).find(l =>
    l.activity === student.activity && l.studentIds.every(id => visible.has(id)))
  const date = lesson?.date ?? now.date
  const terms = data.subscriptions.filter(s => s.studentId === student.id && s.activity === student.activity &&
    s.status !== 'expired' && s.end >= date).sort((a,b) => a.start.localeCompare(b.start))
  const term = terms.at(0)
  const covered = term?.status === 'active' && term.start <= date
  const reviewTerm = term?.status !== 'active' || (!!lesson && !covered)
  const next = !teacher ? 'profile' : reviewTerm ? 'subscription' : 'lesson'
  const canInvite = !!lesson && covered && lesson.teacherId === teacher?.id &&
    (lesson.date > now.date || (lesson.date === now.date && lesson.time > now.time))
  return {state:'linked',student,teacher,lesson,term,covered,next,canInvite} as const
}
