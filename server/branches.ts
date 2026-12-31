import * as groupPolicy from './groups.ts'
import * as postponements from './postponements.ts'
import { readFileSync, statSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import type { Academy, Actor, Entry, Mutation, Notice } from '../src/core/types.ts'
import { receiptMatch } from '../src/finance/match.ts'
import { allow, ApiError, check } from './errors.ts'
import type { Store } from './store.ts'
import { canonicalBranch } from '../src/core/branch.ts'
import { id } from './validation.ts'

// Version 1.1.0 and earlier stored the branch in the language of the form, so an
// English application was missing from its coordinator's list. Extra spaces did the same. Give each place one name.
export function repairBranches(store: Store) {
  store.transaction(() => {
    let changed = false
    const academy = store.read()
    const repair = (collection: 'students' | 'registrations' | 'entries', record: {id: string}, holder: {branch?: string}) => {
      if (typeof holder.branch !== 'string' || canonicalBranch(holder.branch) === holder.branch) return
      holder.branch = canonicalBranch(holder.branch)
      store.write({collection, record} as Mutation)
      store.audit(null, 'branch.name', collection, record.id)
      changed = true
    }
    for (const row of academy.students) repair('students', row, row)
    for (const row of academy.registrations) repair('registrations', row, row)
    for (const row of academy.entries) repair('entries', row, row.fields)
    if (changed) store.bump()
  })
}

export type BranchScopes = ReadonlyMap<string, string>

// Tuples keep duplicate coordinator IDs detectable even after JSON parsing.
export function configuredBranches(env: NodeJS.ProcessEnv, store: Store): BranchScopes | undefined {
  const path = env.AWTAD_BRANCH_SCOPES_FILE
  if (path === undefined) return
  try {
    check(isAbsolute(path))
    const file = statSync(path)
    check(file.isFile() && file.size <= 65536)
    const pairs: unknown = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(readFileSync(path)))
    check(Array.isArray(pairs) && pairs.length)
    const coordinator = store.db.prepare("SELECT 1 FROM accounts WHERE id=? AND role='coordinator'")
    const scopes = new Map<string, string>()
    for (const pair of pairs) {
      check(Array.isArray(pair) && pair.length === 2)
      const [account, branch] = pair
      check(id(account) && !scopes.has(account) && coordinator.get(account))
      check(typeof branch === 'string' && branch.length && branch.length <= 160 && branch === branch.trim() &&
        branch.isWellFormed() && !/[*\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(branch))
      scopes.set(account, canonicalBranch(branch))
    }
    return scopes
  } catch {
    throw new ApiError(400, 'INVALID', 'Check AWTAD_BRANCH_SCOPES_FILE and coordinator IDs.')
  }
}

export function coordinatorBranch(actor: Actor, scopes: BranchScopes | undefined) {
  if (actor.role !== 'coordinator' || scopes === undefined) return
  const branch = scopes.get(actor.id)
  allow(branch)
  return branch
}

export function branchActor(actor: Actor, data: Academy, branch: string): Actor {
  const ids = new Set(data.students.filter(s => s.branch === branch).map(s => s.id))
  return {...actor, branchScope: branch, studentIds: actor.studentIds.filter(id => ids.has(id))}
}

// Apply the same closed set of relationships to responses and both sides of a save.
// Never turn a mixed group into a smaller one.
export function branchData(actor: Actor, data: Academy, branch: string): Academy {
  const assigned = new Set(actor.studentIds)
  const students = data.students.filter(s => s.branch === branch && assigned.has(s.id))
  const ids = new Set(students.map(s => s.id))
  const local = (row: {studentId: string}) => ids.has(row.studentId)
  const lessons = data.lessons.filter(l => l.studentIds.length && l.studentIds.every(id => ids.has(id)))
  const groups = new Map(lessons.map(l => [l.id, l.studentIds]))
  const participant = (lessonId: string, studentId: string) => groups.get(lessonId)?.includes(studentId)
  const evaluations = data.evaluations.filter(e => local(e) && participant(e.lessonId, e.studentId))
  const plan = data.plan.filter(local)
  const subscriptions = data.subscriptions.filter(local)
  // Sibling codes can refer to a child outside the branch, even while a request is pending.
  const tickets = data.tickets.filter(t => local(t) && t.kind !== 'link' &&
    t.siblingCode === undefined && t.linkedStudentId === undefined &&
    (t.lessonId === undefined ? !['change','excuse','makeup'].includes(t.kind) : participant(t.lessonId, t.studentId)) &&
    (t.booking?.sources??[]).every(s => participant(s.id, t.studentId)) &&
    (t.booking?.occurrences??[]).every(o => o.id === undefined || participant(o.id, t.studentId)) &&
    (t.appliedLessonIds??[]).every(id => participant(id, t.studentId)))
  const requests = new Map(tickets.map(t => [t.id, t]))
  const reports = new Map(evaluations.filter(e => e.published).map(e => [e.id, e.studentId]))
  const plans = new Map(plan.map(p => [p.id, p.studentId]))
  const terms = new Map(subscriptions.map(s => [s.id, s.studentId]))
  function destination({studentId, route}: Notice) {
    if (!route) return true
    if (route.sub !== undefined || route.activity !== undefined) return false
    if (!route.id) return true
    switch (route.name) {
      case 'lesson': case 'change': case 'excuse': return participant(route.id, studentId)
      case 'report': return reports.get(route.id) === studentId
      case 'request': return requests.get(route.id)?.studentId === studentId
      case 'learning': case 'plan': return plans.get(route.id) === studentId
      case 'subscriptions': return terms.get(route.id) === studentId
      default: return route.id === studentId
    }
  }

  const messages = new Map(data.entries.filter(e => e.kind === 'message' && !e.recipientId &&
    e.studentId && ids.has(e.studentId)).map(e => [e.id, e]))
  function visibleEntry(e: Entry) {
    if (e.recipientId !== undefined || (e.studentId !== undefined && !ids.has(e.studentId))) return false
    switch (e.kind) {
      case 'message': case 'monthly': case 'nomination': case 'rating': case 'shared': case 'completion':
        return !!e.studentId
      case 'ack': {
        const message = messages.get(e.fields.messageId)
        return message && (!e.studentId || e.studentId === message.studentId) &&
          (!e.staffId || e.staffId === message.staffId)
      }
      case 'receipt': {
        if (!e.studentId) return false
        if (e.fields.changeId === undefined) return true
        const t = requests.get(e.fields.changeId)
        return t?.kind === 'change' && t.studentId === e.studentId && t.submittedBy === e.authorId
      }
      case 'studentTransfer': return !!e.studentId && e.fields.branch === branch
      case 'groupApplicant': return groupPolicy.canRead({...actor,branchScope:branch}, e, data)
      case 'postponement': return postponements.canRead({...actor,branchScope:branch}, e, data)
      case 'workMinutes': return !e.studentId && e.staffId === actor.id && e.fields.branch === branch
      case 'teacherCoordinator': return !e.studentId && e.fields.coordinatorId === actor.id
      case 'tuition': case 'bookingFees': case 'balance': return !!e.studentId
      case 'payRate': case 'payWallet': case 'salary': return !e.studentId && e.staffId === actor.id
      case 'paymentMethod': case 'slot': return !e.studentId
      default: return false
    }
  }
  return {
    revision: data.revision, students, lessons, evaluations, tickets, plan, subscriptions,
    people: data.people, work: data.work.filter(w => w.staffId === actor.id),
    entries: data.entries.filter(visibleEntry), progress: data.progress.filter(local),
    registrations: data.registrations.filter(r => r.branch === branch).map(r => {
      // The archive stays with the application branch even if the student transfers.
      if (r.acceptedStudentId === undefined || ids.has(r.acceptedStudentId)) return r
      const {acceptedStudentId, ...archived} = r
      return archived
    }),
    notices: data.notices.filter(n => local(n) && destination(n)),
  }
}

export function checkBranchChanges(actor: Actor, branch: string, before: Academy, after: Academy, changes: Mutation[]) {
  const prior = branchData(actor, before, branch)
  // Include same-batch enrolments only on the proposed side. Existing IDs must
  // independently pass the original scope below, including full replacements.
  const additions = changes.flatMap(m => m.collection === 'students' ? [m.record.id] : [])
  const next = branchData({...actor, studentIds: [...actor.studentIds, ...additions]}, after, branch)
  const visibleReceipts = new Map(prior.entries.filter(r => r.kind === 'receipt').map(r => [r.id,r]))
  let restricted: Entry[] | undefined
  for (const {collection, record} of changes) {
    const matches = (row: {id: string}) => row.id === record.id
    allow(!before[collection].some(matches) || prior[collection].some(matches))
    allow(next[collection].some(matches))
    // A shared copy would require looking up a school-wide library source.
    if (collection === 'entries') {
      allow(['message','monthly','nomination','receipt','salary','payWallet','studentTransfer','tuition','workMinutes','postponement','groupApplicant','balance'].includes(record.kind))
      if (record.kind === 'receipt' && record.fields.status === 'approved') {
        // Use only the stored pending receipt. A caller cannot submit guessed files
        // or amounts to compare against another branch's records.
        const original = visibleReceipts.get(record.id)
        allow(original?.fields.status === 'pending')
        restricted ??= before.entries.filter(r => r.kind === 'receipt' && !visibleReceipts.has(r.id))
        if (receiptMatch(original, restricted))
          throw new ApiError(403, 'MANAGER_REVIEW', 'A manager must review this receipt.')
      }
    }
  }
}
