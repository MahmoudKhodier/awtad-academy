import type { Academy, Actor, Mutation, Notice, Ticket } from '../src/core/types.ts'
import { officeExcuseRecord } from '../src/requests/scope.ts'
import { resolveActor } from './auth.ts'
import { allow } from './errors.ts'
import type { Store } from './store.ts'

// Resolve all sensitive decisions before applying any links. An approval
// earlier in the batch cannot supply the anchor for another decision.
export function checkGuardianApprovals(store: Store, before: Academy, changes: Mutation[]) {
  for (const {collection, record} of changes) {
    if (collection !== 'tickets' || record.status !== 'approved' ||
      (record.kind !== 'link' && record.kind !== 'email')) continue
    const guardian = resolveActor(store, record.submittedBy, before)
    allow(guardian?.role === 'parent' && guardian.studentIds.includes(record.studentId))
  }
}

function addressedTo(actor: Actor, ticket: Ticket) {
  return ticket.submittedBy === actor.id || officeExcuseRecord(ticket)
}

export function familyTickets(actor: Actor, tickets: Ticket[], scope: ReadonlySet<string>) {
  if (actor.role !== 'parent' || !actor.id) return []
  const linked = new Set(actor.studentIds.filter(id => scope.has(id)))
  return tickets.filter(t => linked.has(t.studentId) && addressedTo(actor, t)).map(t => {
    // The guardian keeps their own request history after an unlink. Only the
    // office archive retains a reference to a profile outside the household.
    if (!t.linkedStudentId || linked.has(t.linkedStudentId)) return t
    const {linkedStudentId, ...archive} = t
    return archive
  })
}

// Use the same audience for the inbox, mark-as-read and push delivery.
export function canReadNotice(actor: Actor, notice: Notice, lookup: (id: string) => Ticket | undefined) {
  if (actor.role !== 'parent' || !actor.id || !actor.studentIds.includes(notice.studentId)) return false
  const route = notice.route
  if (route?.name !== 'request' || !route.id) return true
  const ticket = lookup(route.id)
  return !!ticket && ticket.studentId === notice.studentId && addressedTo(actor, ticket)
}
