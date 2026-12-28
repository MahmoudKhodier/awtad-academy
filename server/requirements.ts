import { isDeepStrictEqual } from 'node:util'
import type { Academy, Actor, Entry, FeatureKind, Mutation } from '../src/core/types.ts'
import { allowsRequiredUpdates, isOpen, maxMessage, pendingRequirements, reviewFields } from '../src/requirements/model.ts'
import { allow, check } from './errors.ts'

export function isRequirement(kind: FeatureKind) {
  return kind === 'teacherRequirement' || kind === 'teacherReview'
}

export function canRead(actor: Actor, entry: Entry, _data: Academy) {
  if (!isRequirement(entry.kind)) return false
  if (actor.role === 'manager') return true
  if (actor.role !== 'teacher') return false
  return entry.kind === 'teacherRequirement' ? isOpen(entry) :
    entry.staffId === actor.id && entry.authorId === actor.id
}

export function checkRequiredUpdates(actor: Actor, before: Academy, changes: Mutation[]) {
  allow(allowsRequiredUpdates(actor, before, changes))
}

// Called after prepareEntry has bound authors, addresses and server timestamps.
export function authorize(actor: Actor, entry: Entry, old: Entry | undefined, before: Academy, after: Academy) {
  allow(!entry.studentId && !entry.recipientId)
  const { fields } = entry
  if (entry.kind === 'teacherRequirement') {
    allow(actor.role === 'manager' && !entry.staffId)
    if (old) {
      allow(isOpen(old) && isDeepStrictEqual(fields, {
        ...old.fields, state: 'cancelled', cancelledBy: actor.id,
      }))
      return
    }
    allow(entry.authorId === actor.id)
    check(isOpen(entry) && !!fields.message?.trim() && fields.message.length <= maxMessage &&
      isDeepStrictEqual(fields, { topic: fields.topic, state: 'open', message: fields.message.trim() }),
      'Enter a short message and choose a review.')
    check(!after.entries.some(e => e.id !== entry.id && isOpen(e) && e.fields.topic === fields.topic),
      'This review is already open.')
    return
  }

  allow(entry.kind === 'teacherReview' && !old && actor.role === 'teacher' &&
    entry.staffId === actor.id && entry.authorId === actor.id)
  const request = pendingRequirements(before, actor).find(e => e.id === fields.requirementId)
  allow(request)
  const expected = reviewFields(before, actor.id, request)
  check(expected && isDeepStrictEqual(fields, expected), 'Check your saved profile or weekly times first.')
  check(!after.entries.some(e => e.id !== entry.id && e.kind === 'teacherReview' &&
    e.staffId === actor.id && e.fields.requirementId === request.id), 'This review is already complete.')
}
