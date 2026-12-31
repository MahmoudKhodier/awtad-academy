import type { Academy, Entry, Lesson, Ticket } from '../core/types'

export function participants(entry: Entry): string[] {
  try {
    const ids: string[] = []
    for (const key of ['students', 'students1', 'students2', 'students3', 'students4']) {
      if (!entry.fields[key]) break
      const part: unknown = JSON.parse(entry.fields[key])
      if (!Array.isArray(part) || !part.length || !part.every(s => typeof s === 'string' && s)) return []
      ids.push(...part)
    }
    return ids
  } catch { return [] }
}

export function makeupExists(data: Academy, sourceId: string, studentIds: string[], except?: string) {
  return data.entries.some(e => e.kind === 'postponement' && e.id !== except &&
    e.fields.action === 'makeup' && e.fields.sourceId === sourceId &&
    participants(e).some(id => studentIds.includes(id)) &&
    data.lessons.some(l => l.id === e.fields.lessonId && l.status !== 'cancelled'))
}

/** One missed lesson earns one make-up per student, whoever asked for it. */
export function duplicateMakeup(data:Academy, ticket:Ticket) {
  return !!ticket.lessonId && (makeupExists(data, ticket.lessonId, [ticket.studentId]) || data.tickets.some(r => r.id!==ticket.id &&
    r.kind==='makeup' && r.lessonId===ticket.lessonId && r.studentId===ticket.studentId &&
    (r.status==='approved' || ticket.status==='pending' && r.status==='pending')))
}

export function linkedMakeup(data:Academy, lessonId:string) {
  return data.entries.some(e => e.kind==='postponement' && e.fields.action==='makeup' && e.fields.lessonId===lessonId) ||
    data.tickets.some(r => r.kind==='makeup' && r.status==='approved' && r.appliedLessonIds?.includes(lessonId))
}

/** A make-up is owed to the students it was booked for. Another roster would
 * leave one student without it and give someone else two. */
export function makeupRosterChanged(data:Academy, lesson:Lesson) {
  const old = data.lessons.find(l => l.id===lesson.id)
  if (!old || old.studentIds.length===lesson.studentIds.length && old.studentIds.every(id => lesson.studentIds.includes(id))) return false
  return linkedMakeup(data, lesson.id)
}
