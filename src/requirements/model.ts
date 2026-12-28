import type { Academy, Actor, Entry, Mutation } from '../core/types'
import { pendingAcknowledgements } from '../community/model.ts'
import { today, uid } from '../core/time.ts'
import { validSlot } from '../faculty/calendar.ts'
import { newest, validDate } from '../faculty/model.ts'

export const topics = ['birthDate', 'availability'] as const
export type Topic = typeof topics[number]
export const maxMessage = 1000
type Data = Pick<Academy, 'entries'>

export function isOpen(e: Entry) {
  return e.kind === 'teacherRequirement' && e.fields.state === 'open' &&
    topics.some(topic => e.fields.topic === topic)
}

export function requestReview(actor: Actor, topic: Topic, message: string): Entry {
  return { id: uid('requirement'), kind: 'teacherRequirement', authorId: actor.id,
    createdAt: new Date().toISOString(), fields: { topic, message: message.trim(), state: 'open' } }
}

export function cancelReview(actor: Actor, request: Entry): Entry {
  return { ...request, updatedAt: new Date().toISOString(),
    fields: { ...request.fields, state: 'cancelled', cancelledBy: actor.id } }
}

export function pendingRequirements(data: Data, actor: Actor) {
  if (actor.role !== 'teacher') return []
  const reviewed = new Set(data.entries.filter(e => e.kind === 'teacherReview' &&
    e.staffId === actor.id && e.authorId === actor.id).map(e => e.fields.requirementId))
  return data.entries.filter(e => isOpen(e) && !reviewed.has(e.id))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
}

// Scope the gate to teacher work. A receipt is a separate act after any edits
// have been saved. Never let an unrelated write ride along with a confirmation.
export function allowsRequiredUpdates(actor: Actor, before: Data, changes: Mutation[]) {
  if (actor.role !== 'teacher') return true
  const awaitingMessage = pendingAcknowledgements(before, actor).length > 0
  const pending = pendingRequirements(before, actor)
  if (!awaitingMessage && !pending.length) return true
  return changes.every(m => {
    if (m.collection !== 'entries') return false
    const e = m.record
    if (e.kind === 'ack') return e.authorId === actor.id
    if (e.staffId !== actor.id || e.studentId || e.recipientId) return false
    if (e.kind === 'teacherReview') return !awaitingMessage && changes.length === 1 &&
      e.authorId === actor.id && pending.some(r => r.id === e.fields.requirementId)
    return e.kind === 'faculty' || e.kind === 'slot' || e.kind === 'reminder'
  })
}

export function birthDate(data: Data, staffId: string, day = today()) {
  const date = data.entries.filter(e => e.kind === 'faculty' && e.staffId === staffId &&
    !e.studentId).sort(newest)[0]?.fields.birthDate
  return date && validDate(date) && date < day ? date : undefined
}

export function openings(data: Data, staffId: string) {
  return data.entries.filter(e => e.kind === 'slot' && e.staffId === staffId &&
    !e.studentId && e.fields.active === '1' && validSlot(e.fields))
    .sort((a, b) => a.fields.day.localeCompare(b.fields.day) || a.fields.time.localeCompare(b.fields.time))
}

// Keep the proof even after a manager closes a request. Do not copy personal
// information out of the teacher profile, or infer a review from an old save.
export function reviewFields(data: Data, staffId: string, request: Entry): Entry['fields'] | undefined {
  if (!isOpen(request)) return
  const requirementId = request.id
  if (request.fields.topic === 'birthDate') {
    if (birthDate(data, staffId)) return { requirementId, result: 'birthDate' }
    return
  }
  const count = openings(data, staffId).length
  return { requirementId, result: count ? 'available' : 'none', count: String(count) }
}

export function confirmReview(data: Data, actor: Actor, request: Entry): Entry | undefined {
  if (!pendingRequirements(data, actor).some(e => e.id === request.id)) return
  const fields = reviewFields(data, actor.id, request)
  if (!fields) return
  return { id: uid('review'), kind: 'teacherReview', authorId: actor.id, staffId: actor.id,
    createdAt: new Date().toISOString(), fields }
}

export function progress(data: Academy, request: Entry) {
  const reviews = new Map(data.entries.filter(e => e.kind === 'teacherReview' &&
    e.fields.requirementId === request.id && e.staffId === e.authorId).map(e => [e.authorId, e]))
  const people = data.people.filter(p => p.role === 'teacher' && p.active)
  const waiting = people.filter(p => !reviews.has(p.id))
  return { waiting, people, reviews }
}
