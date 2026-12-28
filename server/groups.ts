import type { Academy, Actor, Entry } from '../src/core/types.ts'
import { fieldIssue, isOffice, localPupil, visibleTo } from '../src/groups/model.ts'
import { allow, check } from './errors.ts'

export const canRead = visibleTo

// prepareEntry owns authorship, identifiers and timestamps. A profile reference
// is editable office metadata, never an address for a notification or a lesson.
export function authorize(actor:Actor, entry:Entry, old:Entry|undefined, before:Academy, after:Academy) {
  allow(isOffice(actor,before) && isOffice(actor,after))
  allow(entry.kind === 'groupApplicant' && entry.studentId === undefined &&
    entry.staffId === undefined && entry.recipientId === undefined)
  if (old) {
    allow(canRead(actor,old,before) && old.fields.branch === entry.fields.branch)
  } else {
    allow(entry.authorId === actor.id)
    check(entry.fields.status === 'open', 'New group applications must be open.')
  }
  const problem = fieldIssue(entry.fields,(_,en) => en)
  check(!problem,problem)
  const {branch,pupilId} = entry.fields
  allow(actor.branchScope === undefined || branch === actor.branchScope)
  if (pupilId !== undefined) {
    allow(localPupil(actor,before,branch,pupilId) && localPupil(actor,after,branch,pupilId))
  }
}
