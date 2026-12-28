import type { Academy, Actor, OnlineHold } from './types'
import { isoOrder } from './time'
import { lessonEnded, lessonStamp, type LessonClock } from './lessonTime'

/**
 * A hold starts on the second settled, unexcused online absence. Its identity is
 * the lesson that triggered it. An approval releases that episode only, without
 * rewriting attendance. A corrected or subsequently attended class breaks a run.
 */
export function attendanceHolds(data: Academy, studentIds: string[], now: LessonClock = Date.now()) {
  const stamp=lessonStamp(now)
  const visible = new Set(studentIds)
  const key = (student: string, lesson: string) => JSON.stringify([student, lesson])
  const attendance = new Map(data.evaluations.filter(e => e.published && visible.has(e.studentId))
    .map(e => [key(e.studentId, e.lessonId), e.attendance]))
  const excused = new Set<string>(), released = new Set<string>(), pending = new Set<string>()
  for (const t of data.tickets) {
    if (!t.lessonId || !visible.has(t.studentId)) continue
    const id = key(t.studentId, t.lessonId)
    if (t.kind === 'excuse' && t.status === 'approved') excused.add(id)
    if (t.kind === 'reactivate' && t.status === 'approved') released.add(id)
    if (t.kind === 'reactivate' && t.status === 'pending') pending.add(id)
  }
  const previous = new Set<string>()
  const holds = new Map<string, OnlineHold>()
  const lessons = data.lessons.filter(l => l.activity === 'online' && l.status === 'complete' &&
    lessonEnded(l,stamp) &&
    l.studentIds.some(id => visible.has(id))).sort(isoOrder)
  for (const lesson of lessons) for (const studentId of lesson.studentIds) {
    if (!visible.has(studentId)) continue
    const id = key(studentId, lesson.id)
    const mark = attendance.get(id)
    if (released.has(id) || mark === 'present' || mark === 'late') {
      previous.delete(studentId)
      holds.delete(studentId)
    } else if (excused.has(id) || mark !== 'absent') previous.delete(studentId)
    else if (previous.has(studentId)) {
      if (!holds.has(studentId)) holds.set(studentId, { studentId, lessonId: lesson.id, pending: pending.has(id) })
    } else previous.add(studentId)
  }
  return holds
}

// On connected clients another guardian's approval can affect availability.
// The server supplies only the outcome, never that guardian's request or reply.
export function onlineHold(data: Academy, studentId: string, actor?: Actor, now: LessonClock=Date.now()) {
  if (actor?.onlineHolds) return actor.onlineHolds.find(h => h.studentId === studentId)
  return attendanceHolds(data, [studentId], now).get(studentId)
}
