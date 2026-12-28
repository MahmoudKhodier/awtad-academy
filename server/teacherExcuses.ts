import type { Academy, Actor, Ticket } from '../src/core/types.ts'
import { teacherRoster, visibleExcuse } from '../src/teacher/workspace.ts'

/** The teacher receives only the marker, never the family message or office reply. */
export function teacherExcuses(actor: Actor, data: Academy): Ticket[] {
  const roster = teacherRoster(data, actor)
  if (!roster) return []
  const markers: Ticket[] = []
  for (const ticket of data.tickets) {
    if (!visibleExcuse(ticket, roster.lessonById)) continue
    const { id, studentId, kind, lessonId, status, createdAt } = ticket
    markers.push({ id, studentId, kind, lessonId, status, createdAt, submittedBy: '', message: '' })
  }
  return markers
}
