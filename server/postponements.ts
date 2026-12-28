import { isDeepStrictEqual } from 'node:util'
import type { Academy, Actor, Entry, Mutation } from '../src/core/types.ts'
import { clockAt } from '../src/core/time.ts'
import { dueDay, eventFields, followUp, makeupExists, replacementError, restoreError, reviewed,
  visibleTo } from '../src/postponements/model.ts'
import { allow, check } from './errors.ts'

export const canRead = visibleTo

// Run after prepareEntry. Only the office can follow up. The event and its
// original roster are evidence, never user-editable after the initial save.
export function authorize(actor: Actor, entry: Entry, old: Entry | undefined, before: Academy, after: Academy) {
  allow(canRead(actor, entry, after))
  const fields = entry.fields
  if (old) {
    allow((actor.role === 'manager' || actor.role === 'coordinator') && canRead(actor, old, before))
    const choice = fields.follow
    const now = new Date()
    check(choice === 'reviewed' || choice === 'tomorrow' || choice === 'reopen')
    check(reviewed(old) === (choice === 'reopen'))
    if (choice === 'tomorrow') check(dueDay(old) <= clockAt(now).date)
    check(isDeepStrictEqual(fields, followUp(old, choice, actor, now).fields), 'Check the follow-up details.')
    return
  }

  allow(actor.role === 'teacher' && actor.id === entry.staffId && entry.authorId === actor.id)
  const source = before.lessons.find(l => l.id === fields.sourceId)
  const next = after.lessons.find(l => l.id === fields.lessonId)
  allow(source && next && source.teacherId === actor.id && source.studentIds.every(id =>
    actor.studentIds.includes(id) && before.students.some(s => s.id === id && s.teacherId === actor.id)))
  const { action, reason, emergency } = fields
  check(action === 'postpone' || action === 'makeup')
  check(typeof reason === 'string' && (emergency === '0' || (action === 'postpone' && emergency === '1')))
  check(isDeepStrictEqual(fields, eventFields(action, source, next, reason, emergency === '1')),
    'Check the original lesson, new time and participants.')
  if (action === 'makeup') {
    check(!before.lessons.some(l => l.id === next.id) &&
      isDeepStrictEqual(source, after.lessons.find(l => l.id === source.id)), 'Add a new class and keep the original lesson.')
  }
  check(!after.evaluations.some(e => e.lessonId === next.id), 'Attendance has already been recorded.')
  check(!after.entries.some(e => e.kind === 'postponement' && e.id !== entry.id && e.fields.lessonId === next.id &&
    !before.entries.some(previous => previous.id === e.id)), 'Only one event per lesson change.')
  const error = replacementError(after, action, source, next, reason, (_, en) => en, Date.now(), entry.id)
  check(!error, error)
}

// Existing family requests have their own approval workflow. Do not turn them
// into a second teacher event, or let a later request duplicate a live makeup.
export function checkMakeupRequests(before: Academy, after: Academy, changes: Mutation[]) {
  for (const change of changes) {
    if (change.collection === 'lessons' && change.record.status !== 'cancelled' &&
        before.lessons.some(l => l.id === change.record.id && l.status === 'cancelled')) {
      const error = restoreError(after, change.record, (_, en) => en)
      check(!error, error)
    }
    if (change.collection !== 'tickets') continue
    const ticket = change.record
    if (ticket.kind !== 'makeup' || !ticket.lessonId ||
        (ticket.status !== 'approved' && ticket.status !== 'pending')) continue
    if (before.tickets.some(t => t.id === ticket.id && t.status === ticket.status)) continue
    check(!makeupExists(after, ticket.lessonId, [ticket.studentId]), 'A makeup is already scheduled for this student.')
  }
}
