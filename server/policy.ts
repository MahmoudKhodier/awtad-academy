import { isDeepStrictEqual } from 'node:util'
import type { Academy, Actor, Mutation, Ticket, Notice } from '../src/core/types.ts'
import { termMessage, validTermMessage } from '../src/core/termMessages.ts'
import { attended, sameRubric } from '../src/core/assessment.ts'
import { attendanceHolds, onlineHold } from '../src/core/attendance.ts'
import { clockAt } from '../src/core/time.ts'
import { canonicalCode, uniqueStudentByCode } from '../src/core/codes.ts'
import { isReport, reportHours } from '../src/office/reports.ts'
import { officeExcuse } from '../src/office/officeExcuse.ts'
import { officeExcuseRecord } from '../src/requests/scope.ts'
import { overlap } from '../src/office/rules.ts'
import { applicable, stopDates } from '../src/requests/model.ts'
import { acceptsReceiptRequest } from '../src/requests/followUp.ts'
import { prepareWithdrawals } from '../src/requests/withdrawal.ts'
import { reviewStop } from '../src/requests/stops.ts'
import { assignedLesson, linkGuardian } from './auth.ts'
import { makeupRosterChanged } from '../src/postponements/roster.ts'
import { movedExcuses } from '../src/requests/movedExcuses.ts'
import { claimedBy } from '../src/requests/booking.ts'
import { strandedClasses } from '../src/transfers/planner.ts'
import { canonicalBranch } from '../src/core/branch.ts'
import { branchActor, branchData, checkBranchChanges, coordinatorBranch, type BranchScopes } from './branches.ts'
import { authorizeEntry, canReadEntry, isFinance, prepareEntry } from './entries.ts'
import { allow, ApiError, check } from './errors.ts'
import { canReadNotice, checkGuardianApprovals, familyTickets } from './family.ts'
import { checkScheduleApprovals, checkScheduleRequest, checkScheduleGroups } from './scheduling.ts'
import type { Store } from './store.ts'
import { batch, checkRubric } from './validation.ts'
import { finance } from './specialist.ts'
import { checkSeason } from './season.ts'
import { otherTuition, paymentHold } from '../src/billing/model.ts'
import { withBookingView } from '../src/requests/booking.ts'
import { checkSubscription, checkStudentActivity } from './billing.ts'
import { withBillingView } from '../src/billing/projection.ts'
import { lessonTermHoldFor } from '../src/billing/access.ts'
import { lessonStart, lessonEnded, validLessonCompletions } from '../src/core/lessonTime.ts'
import { teacherExcuses } from './teacherExcuses.ts'
import { reservationEffects } from './reservations.ts'
import { checkMakeupRequests } from './postponements.ts'
import { checkRequiredUpdates } from './requirements.ts'
import { applyMaintenance, notifyChanges } from './maintenance.ts'
import { updateLibrary } from './libraryFiles.ts'

// Intersect the supplied IDs with the current roster. Never expand a narrower
// view or carry a previous response's holds and booking details into a new one.
function currentRoster(actor: Actor, academy: Academy): Actor {
  const {id, role, name} = actor
  allow(id && role !== 'visitor')
  if (role !== 'parent') {
    const staff = academy.people.find(person => person.id === id)
    if (staff) allow(staff.active && staff.role === role)
  }
  if (role !== 'teacher' && role !== 'parent') return actor
  const current = new Set(academy.students.filter(s => role === 'parent' || s.teacherId === id).map(s => s.id))
  return {id, role, name, studentIds: actor.studentIds.filter(key => current.has(key))}
}

export function sessionState({actor, academy}: {actor: Actor, academy: Academy}, scopes: BranchScopes | undefined) {
  const branch = coordinatorBranch(actor, scopes)
  if (actor.role === 'parent' || actor.role === 'teacher') {
    actor = currentRoster(actor, academy)
    const now = new Date()
    const holds = attendanceHolds(academy, actor.studentIds, now)
    const onlineHolds = Array.from(holds.values(), hold => actor.role === 'teacher'
      ? { ...hold, lessonId: '', pending: false } : hold)
    const data = project(actor, academy, holds, now)
    // Omit the optional projection for unaffected accounts. Send an explicit
    // empty list if filtered tickets would otherwise recreate an old hold.
    const override = onlineHolds.length > 0 || attendanceHolds(data, actor.studentIds, now).size > 0
    const projected = override ? { ...actor, onlineHolds } : actor
    return { actor: withBookingView(projected, academy, now), data }
  }
  if (branch === undefined) return {actor, data: snapshot(actor, academy)}
  const scoped = branchActor(actor, academy, branch)
  const data = snapshot(scoped, academy)
  const now = new Date()
  return {actor: withBillingView(withBookingView(scoped, academy, now, data), academy, data, now), data}
}

export function snapshot(actor: Actor, data: Academy, holds?: ReturnType<typeof attendanceHolds>, now = new Date()): Academy {
  return project(currentRoster(actor, data), data, holds, now)
}

function project(actor: Actor, data: Academy, holds?: ReturnType<typeof attendanceHolds>, now = new Date()): Academy {
  const entries = data.entries.filter(e => isFinance(e.kind) ?
    finance.canReadFinance(actor, e, data) : canReadEntry(actor, e, data))
    // Notes on a previous balance are for the office.
    .map(e => {
      if (actor.role !== 'parent' || e.kind !== 'balance') return e
      const {note: _, ...fields} = e.fields
      return {...e, fields}
    })
  if (actor.role === 'manager') return {...data, entries}
  const work = data.work.filter(w => w.staffId === actor.id)
  if (actor.role === 'coordinator') {
    const view = {...data, work, entries}
    return actor.branchScope === undefined ? view : branchData(actor, view, actor.branchScope)
  }
  const parent = actor.role === 'parent'
  allow(parent || actor.role === 'teacher')
  const scope = new Set(actor.studentIds)
  const visible = (row: {studentId: string}) => scope.has(row.studentId)
  const students = data.students.filter(s => scope.has(s.id)).map(s => {
    if (parent) return s
    const {phone, avatar, ...profile} = s
    return {...profile, email: ''}
  })
  const lessons = data.lessons.filter(l => parent ? l.studentIds.some(id => scope.has(id)) : assignedLesson(actor, l, scope))
    .map(l => ({...l, studentIds: l.studentIds.filter(id => scope.has(id))}))
  if (parent) {
    const suspended = holds ?? attendanceHolds(data, actor.studentIds, now)
    const day = clockAt(now).date
    const fees = new Set(actor.studentIds.filter(id => paymentHold(data, id, day, now)))
    const excused = new Set(data.tickets.filter(t => t.kind==='excuse' && t.status==='approved' && scope.has(t.studentId))
      .map(t => JSON.stringify([t.studentId,t.lessonId])))
    const inactive = new Map(actor.studentIds.map(id => [id, lessonTermHoldFor(data, id)] as const))
    for (const l of lessons) {
      // A shared meeting is still available via an eligible sibling's seat.
      if (l.status === 'scheduled' && (l.activity !== 'online' || !l.studentIds.every(id => suspended.has(id) || fees.has(id) || inactive.get(id)?.(l) || excused.has(JSON.stringify([id,l.id]))))) continue
      delete l.meetingUrl
      delete l.browserUrl
      delete l.meetingId
    }
  }
  const teachers = new Set([...students, ...lessons].map(row => row.teacherId))
  const lessonById = new Map(lessons.map(l => [l.id, l]))
  // Feedback still belongs to the teacher after a handoff. Omit the archived
  // classroom references without changing the office record or its feedback.
  if (!parent) for (const [index, entry] of entries.entries()) {
    if (entry.kind !== 'quality' || lessonById.get(entry.fields.lessonId)?.studentIds.includes(entry.fields.pupil)) continue
    const {lessonId, pupil, ...fields} = entry.fields
    entries[index] = {...entry, fields}
  }
  const tickets = parent ? familyTickets(actor, data.tickets, scope) : teacherExcuses(actor, data)
  const sharedTuition = otherTuition(actor, data)
  const requests = new Map(tickets.map(t => [t.id, t]))
  const lookup = (id: string) => requests.get(id)
  return {
    revision: data.revision, students, lessons, work, registrations: [], entries,
    ...(sharedTuition.length ? {sharedTuition} : {}),
    people: data.people.filter(p => parent ? teachers.has(p.id) : p.id === actor.id),
    tickets,
    evaluations: data.evaluations.filter(e => {
      const lesson = lessonById.get(e.lessonId)
      return lesson && lesson.teacherId === e.teacherId && lesson.studentIds.includes(e.studentId) && (!parent || e.published)
    }),
    plan: data.plan.filter(visible), progress: data.progress.filter(visible),
    notices: parent ? data.notices.filter(n => canReadNotice(actor, n, lookup)) : [],
    subscriptions: parent ? data.subscriptions.filter(visible) : [],
  }
}

// Compare the entire original record, including optional fields that the caller omitted.
function only<T extends object>(old: T, next: T, ...keys: (keyof T)[]) {
  const original = {...old}
  const proposed = {...next}
  for (const k of keys) {
    delete original[k]
    delete proposed[k]
  }
  allow(isDeepStrictEqual(original, proposed))
}

function validateNotice(n: Notice, after: Academy, actor: Actor) {
  const route = n.route
  if (!route) return
  allow(!route.role || route.role === 'parent')
  allow(['today','schedule','lesson','plan','reports','report','family','profile','learning','notices',
    'subscriptions','request','help','contact','student','change','excuse','link','email','payments',
    'messages','library','availability','quality','rules'].includes(route.name))
  const {name, id} = route
  const invalid = 'Invalid notice destination.'
  check(route.sub === undefined && route.activity === undefined, invalid)
  // Resolve against the proposed batch, so publishing a report and notifying
  // the family works in either order. IDs are only unique within a collection.
  const teacher = actor.role === 'teacher'
  const lesson = (key: string) => {
    const target = after.lessons.find(l => l.id === key && l.studentIds.includes(n.studentId))
    if (target && teacher) allow(assignedLesson(actor, target))
    return target
  }
  if (name === 'lesson') return check(id && lesson(id), invalid)
  if (name === 'report') return check(id && after.evaluations.some(e =>
    e.id === id && e.studentId === n.studentId && e.published && lesson(e.lessonId)?.teacherId === e.teacherId), invalid)
  if (id === undefined) return
  if (name === 'request') {
    check(after.tickets.some(t => t.id === id && t.studentId === n.studentId), invalid)
    allow(!teacher || teacherExcuses(actor, after).some(t => t.id === id))
    return
  }
  if (id === n.studentId) return
  check(((name === 'change' || name === 'excuse') && lesson(id)) ||
    ((name === 'learning' || name === 'plan') && after.plan.some(p => p.id === id && p.studentId === n.studentId)) ||
    (name === 'subscriptions' && after.subscriptions.some(s => s.id === id && s.studentId === n.studentId)), invalid)
  if (name === 'subscriptions') allow(!teacher)
}

// Office excuses are a closed pair, an attributed decision and one matching
// family notice. Derive both from the current schedule using the server clock.
function checkOfficeExcuse(before:Academy,actor:Actor,changes:Mutation[]) {
  const ticket=changes.find(m=>m.collection==='tickets' && m.record.officeContact)
  if (!ticket || ticket.collection!=='tickets') return
  allow(actor.role==='coordinator' || actor.role==='manager')
  const {record}=ticket, notice=changes.find(m=>m.collection==='notices')
  check(changes.length===2 && notice?.collection==='notices' && record.officeContact && record.lessonId)
  const pair=officeExcuse(before,actor,{
    id:record.id,studentId:record.studentId,lessonId:record.lessonId,contact:record.officeContact,
    noticeId:notice.record.id,undo:record.status==='cancelled'
  },(_ar,en)=>en)
  check(typeof pair!=='string','Check the student, lesson and existing requests.')
  const [decision,update]=pair
  only(decision.record,record,'createdAt','handledAt')
  only(update.record,notice.record,'date')
  Object.assign(record,decision.record)
  Object.assign(notice.record,update.record)
}

function handleTicket(store: Store, actor: Actor, before: Academy, after: Academy, t: Ticket, stamp: Date) {
  const old = before.tickets.find(r => r.id === t.id)
  const now = stamp.toISOString()
  if (actor.role === 'parent') {
    allow(t.submittedBy === actor.id && actor.studentIds.includes(t.studentId))
    if (old) {
      allow(old.status === 'pending' && t.status === 'cancelled')
      only(old, t, 'status', 'handledAt')
      t.handledAt = now
      return
    }
    allow(t.status === 'pending' && t.handledBy === undefined && t.handledAt === undefined &&
      t.response === undefined && t.linkedStudentId === undefined && t.receiptRequested === undefined)
    check((t.kind === 'link') === !!t.siblingCode && (t.kind === 'email') === !!t.requestedEmail)
    check(!['excuse','change','makeup'].includes(t.kind) || t.lessonId, 'Choose a lesson.')
    if (t.lessonId) {
      allow(before.lessons.some(l => l.id === t.lessonId && l.studentIds.includes(t.studentId)))
    }
    t.createdAt = now
    checkScheduleRequest(before, after, t, stamp)
    if (t.kind === 'reactivate') {
      const hold = onlineHold(before, t.studentId)
      check(hold && hold.lessonId === t.lessonId && !hold.pending, 'Check current attendance and pending requests.')
      check(!after.tickets.some(other => other.id !== t.id && other.kind === 'reactivate' &&
        other.studentId === t.studentId && other.lessonId === t.lessonId && other.status === 'pending'),
        'A reactivation request is already pending.')
    }
    if (t.stopTerm && !t.preStart) {
      check(t.kind === 'pause' || t.kind === 'withdraw')
      const day = clockAt(stamp).date
      const stop = reviewStop(t, before.subscriptions, day)
      check(stop?.term && applicable(stop.term, t.kind, day) && stopDates(stop.term, day).includes(stop.date),
        'Check the original subscription and preferred stop date.')
    }
    if (t.kind === 'email' || t.kind === 'link') {
      check(!after.tickets.some(other => other.id !== t.id && other.status === 'pending' && other.kind === t.kind &&
        other.submittedBy === actor.id && other.studentId === t.studentId &&
        canonicalCode(other.siblingCode ?? '') === canonicalCode(t.siblingCode ?? '')),
        'This request is already pending.')
    }
    return
  }
  allow(actor.role === 'coordinator' || actor.role === 'manager')
  allow(old && old.status === 'pending' && (t.status === 'approved' || t.status === 'rejected'))
  only(old, t, 'status', 'response', 'handledBy', 'handledAt', 'linkedStudentId', 'receiptRequested')
  check(!t.receiptRequested || t.status==='approved' && acceptsReceiptRequest(old), 'Only approved weekly changes can request a receipt.')
  allow(!t.handledBy || t.handledBy === actor.id)
  check(t.response?.trim(), 'Include a reply for the family.')
  t.handledAt = now
  t.handledBy = actor.id
  if (t.status !== 'approved' || t.kind !== 'link') allow(t.linkedStudentId === undefined)
  if (t.status !== 'approved') return
  if (t.kind === 'reactivate') {
    const hold = onlineHold(before, t.studentId)
    check(hold && hold.lessonId === t.lessonId, 'Attendance changed. Review this request again.')
  }
  if (t.kind === 'excuse') {
    check(after.lessons.some(l => l.id === t.lessonId && l.status !== 'cancelled' && l.studentIds.includes(t.studentId)))
    check(!after.evaluations.some(e => e.lessonId === t.lessonId && e.studentId === t.studentId && e.attendance !== 'excused'))
  }
  if (t.kind === 'renew' || t.kind === 'pause' || t.kind === 'withdraw') {
    const day = clockAt(stamp).date
    const stop = reviewStop(old, before.subscriptions, day)
    if (stop) {
      check(day >= stop.date, 'Wait for the preferred stop date in Cairo.')
      check(stop.term && !stop.issue, 'Check the original term with the family.')
    }
    check(after.subscriptions.some(sub => {
      if (sub.studentId !== t.studentId) return false
      const prior = before.subscriptions.find(old => old.id === sub.id)
      if (t.kind === 'renew') return !prior && sub.status === 'active'
      if (stop) {
        if (!prior || prior.id !== stop.term?.id) return false
        only(prior, sub, 'status')
      }
      return t.kind === 'pause' ? prior?.status === 'active' && sub.status === 'paused' :
        prior && prior.status !== 'expired' && sub.status === 'expired'
    }), 'Include the matching subscription change.')
  }
  if (t.kind !== 'link' && t.kind !== 'email') return
  if (t.kind === 'link') {
    const target = before.students.find(s => s.id === t.linkedStudentId)
    check(target && t.siblingCode && uniqueStudentByCode(after.students, t.siblingCode)?.id === target.id,
      'Check the student code and selected sibling.')
    linkGuardian(store, t.submittedBy, target.id)
    store.audit(actor.id, 'guardian.link', 'students', target.id)
  } else {
    const student = after.students.find(s => s.id === t.studentId)
    check(student && t.requestedEmail)
    store.write({collection: 'students', record: {...student, email: t.requestedEmail}})
    store.audit(actor.id, 'email.approved', 'students', student.id)
  }
}

function authorize(store: Store, actor: Actor, before: Academy, after: Academy, mutation: Mutation, seasonal:boolean,
  stamp:Date, acceptedProfiles: Set<string>) {
  const staff = actor.role === 'manager' || actor.role === 'coordinator'
  const teacher = actor.role === 'teacher'
  const parent = actor.role === 'parent'
  const mine = (id: string) => actor.studentIds.includes(id)
  const activeTeacher = (id: string) => after.people.some(p => p.role === 'teacher' && p.id === id && p.active)
  const { collection, record: row } = mutation
  if (collection !== 'entries' && 'studentId' in row) {
    allow(staff || mine(row.studentId))
    check(after.students.some(s => s.id === row.studentId))
    const old = before[collection].find(r => r.id === row.id)
    if (old && 'studentId' in old) allow(old.studentId === row.studentId)
  }
  switch (collection) {
    case 'entries': {
      const old = prepareEntry(actor, row, before, after, stamp)
      if (isFinance(row.kind)) finance.authorizeFinance(actor, row, old, before, after)
      else authorizeEntry(actor, row, old, before, after)
      break
    }
    case 'students': {
      checkStudentActivity(row, before, after)
      const old = before.students.find(s => s.id === row.id)
      if (parent) {
        allow(old && mine(row.id))
        only(old, row, 'avatar')
        break
      }
      allow(staff)
      if (old) {
        allow(old.code === row.code)
        if (old.email !== row.email) {
          allow(after.tickets.some(t => t.studentId === row.id && t.kind === 'email' &&
            t.requestedEmail === row.email && t.status === 'approved' &&
            before.tickets.some(previous => previous.id === t.id && previous.status === 'pending')))
        }
      }
      check(old?.teacherId === row.teacherId || activeTeacher(row.teacherId), 'Select an active teacher.')
      if (old?.teacherId !== row.teacherId) check(!after.lessons.some(l => l.status === 'scheduled' &&
        l.studentIds.includes(row.id) && l.teacherId !== row.teacherId), 'Reassign or cancel scheduled lessons first.')
      if (!old) check(uniqueStudentByCode(after.students, row.code)?.id === row.id, 'Duplicate student code.')
      row.branch = canonicalBranch(row.branch)
      // A branch coordinator cannot see a class shared with another branch, so cannot judge this alone.
      if (old && old.teacherId !== row.teacherId && actor.branchScope !== undefined &&
        strandedClasses(before, old, stamp.getTime()).some(l => !l.studentIds.every(mine)))
        throw new ApiError(403, 'TRANSFER_REVIEW', 'A manager needs to review this transfer.')
      break
    }
    case 'people': {
      allow(actor.role === 'manager')
      const old = before.people.find(p => p.id === row.id)
      allow(!old || old.role === row.role)
      allow(row.id !== actor.id || row.active)
      allow(!store.db.prepare('SELECT 1 FROM accounts WHERE id=? AND role<>?').get(row.id, row.role))
      if (!row.active) {
        check(!after.students.some(s => s.teacherId === row.id) &&
          !after.lessons.some(l => l.teacherId === row.id && l.status === 'scheduled') &&
          !after.work.some(w => w.staffId === row.id && !w.completed), 'Reassign students, scheduled lessons and open work first.')
        store.revoke(row.id)
      }
      break
    }
    case 'lessons': {
      const old = before.lessons.find(l => l.id === row.id)
      allow(staff || (teacher && assignedLesson(actor, row) && (!old || assignedLesson(actor, old))))
      if (teacher && old && row.status === 'scheduled' && (old.status !== 'scheduled' ||
        (old.date !== row.date || old.time !== row.time) && !lessonEnded(row, stamp)))
        check(!before.evaluations.some(e => e.lessonId === row.id && e.published), 'Attendance is published. Keep the original date.')
      check(!makeupRosterChanged(before, row), 'Keep the students of this make-up lesson.')
      if (row.status === 'scheduled' && (!old || old.status !== 'scheduled' || old.date !== row.date || old.time !== row.time || old.duration !== row.duration || old.teacherId !== row.teacherId))
        check(!claimedBy(before, row), 'This time is reserved for a scheduled transfer.')
      if (row.status !== 'cancelled' && (!old || old.status === 'cancelled' || old.time !== row.time || old.date !== row.date))
        check(Number.isFinite(lessonStart(row)), 'Choose an unambiguous Cairo time.')
      check(activeTeacher(row.teacherId) || (old?.teacherId === row.teacherId && row.status === 'cancelled'))
      check(row.studentIds.every(id => after.students.some(s => s.id === id &&
        (row.status === 'cancelled' || s.teacherId === row.teacherId))), 'Check lesson participants and their teacher.')
      if (staff && !seasonal) {
        check(!old || (old.status === 'scheduled' && !before.evaluations.some(e => e.lessonId === row.id)))
        check(row.status === 'scheduled' || (old && row.status === 'cancelled' && row.note?.trim()))
      }
      check(!after.lessons.some(l => l.id !== row.id && overlap(l, row)), 'Overlapping lesson.')
      check(!after.evaluations.some(e => e.lessonId === row.id &&
        (!row.studentIds.includes(e.studentId) || row.teacherId !== e.teacherId)), 'Lesson already has assessments.')
      if (old && (old.activity === 'football') !== (row.activity === 'football'))
        check(!before.evaluations.some(e => e.lessonId === row.id), 'Cannot change the rubric after attendance is recorded.')
      check(!after.tickets.some(t => t.lessonId === row.id && !row.studentIds.includes(t.studentId)),
        'A request references a participant in this lesson.')
      break
    }
    case 'evaluations': {
      const old = before.evaluations.find(e => e.id === row.id)
      allow(teacher && row.teacherId === actor.id && (!old ||
        (old.teacherId === actor.id && old.lessonId === row.lessonId && old.studentId === row.studentId)))
      check(!old?.published || row.published, 'Published assessments cannot become drafts.')
      const lesson = after.lessons.find(l => l.id === row.lessonId)
      allow(lesson && assignedLesson(actor, lesson) && lesson.studentIds.includes(row.studentId) && lesson.status !== 'cancelled')
      if (row.schoolPercent !== undefined)
        check(old && row.schoolPercent === old.schoolPercent && sameRubric(old, row), 'An imported percentage is read-only.')
      // Older editors may omit the school's percentage on a notes-only save.
      else if (old?.schoolPercent !== undefined && attended(row.attendance) && sameRubric(old, row))
        row.schoolPercent = old.schoolPercent
      checkRubric(row, lesson.activity)
      check(!after.evaluations.some(e => e.id !== row.id && e.lessonId === row.lessonId && e.studentId === row.studentId),
        'Only one assessment per lesson and student is allowed.')
      row.createdAt = old?.createdAt ?? stamp.toISOString()
      break
    }
    case 'plan': {
      if (parent) {
        const old = before.plan.find(p => p.id === row.id)
        allow(old)
        only(old, row, 'done')
      } else allow(teacher)
      break
    }
    case 'tickets':
      // Only the scheduling effect can record which paid occurrences were actually delivered.
      allow(row.appliedLessonIds === undefined)
      if (row.officeContact) allow(staff && officeExcuseRecord(row)) // validated as a pair in save()
      else handleTicket(store, actor, before, after, row, stamp)
      break
    case 'registrations': {
      allow(staff)
      const old = before.registrations.find(r => r.id === row.id)
      allow(old && old.acceptedStudentId === undefined && (old.status === 'pending' || old.status === 'contacted'))
      only(old, row, 'status', 'assignedTeacher', 'response', 'acceptedStudentId')
      check(!row.assignedTeacher || activeTeacher(row.assignedTeacher))
      check(row.status !== 'pending')
      if (row.status === 'accepted') {
        // Reserve explicit links first, regardless of batch order. Each legacy
        // acceptance also needs its own addition, but never persist an inferred ID.
        const target = row.acceptedStudentId
        const profile = after.students.find(s => !acceptedProfiles.has(s.id) &&
          (target === undefined || (s.id === target && s.phone === row.phone && s.age === row.age && s.level === row.level)) &&
          s.branch === row.branch && s.name === row.name && s.email === row.email && s.activity === row.activity &&
          s.teacherId === row.assignedTeacher && !before.students.some(prior => prior.id === s.id) &&
          !after.registrations.some(other => other.id !== row.id && other.acceptedStudentId === s.id))
        check(profile, 'Include the new student when accepting a registration.')
        acceptedProfiles.add(profile.id)
      } else check(row.acceptedStudentId === undefined && row.response?.trim())
      break
    }
    case 'notices': {
      const old = before.notices.find(n => n.id === row.id)
      if (parent) {
        allow(old && row.read && canReadNotice(actor, old, id => before.tickets.find(t => t.id === id)))
        only(old, row, 'read')
      } else {
        allow((teacher || staff) && !old && !row.read)
        if (row.termMessage || row.route?.name === 'payments') allow(staff)
        if (row.termMessage) {
          const term=after.subscriptions.find(s=>s.id===row.termMessage?.termId)
          check(term && validTermMessage(row,term),'Check the subscription, month and message.')
          // Keep the timestamp and heading consistent even when an office client clock is wrong.
          Object.assign(row,termMessage(term,row.termMessage.month,row.body,row.bodyEn,stamp,row.id))
        }
        validateNotice(row, after, actor)
      }
      break
    }
    case 'work': {
      const old = before.work.find(w => w.id === row.id)
      allow(actor.role === 'manager' || (!parent && row.staffId === actor.id && (!old || old.staffId === actor.id)))
      check(after.people.some(p => p.id === row.staffId && p.active))
      if (isReport(row)) {
        allow(!old && row.staffId === actor.id && staff)
        check(row.date <= clockAt(stamp).date && row.completed && row.body.trim() && (reportHours(row)?.minutes ?? 0) > 0)
        check(!after.work.some(w => w.id !== row.id && w.staffId === row.staffId && w.date === row.date && isReport(w)),
          'A daily report already exists.')
      }
      row.createdAt = old?.createdAt ?? stamp.toISOString()
      break
    }
    case 'progress':
      allow(parent && !before.progress.some(p => p.id === row.id))
      row.createdAt = stamp.toISOString()
      break
    case 'subscriptions':
      allow(staff)
      checkSubscription(row, before, after)
      check(row.end >= row.start, 'Check subscription dates.')
      check(row.status === 'expired' || !after.subscriptions.some(s => s.id !== row.id && s.studentId === row.studentId &&
        s.status !== 'expired' && s.activity === row.activity && row.start <= s.end && row.end >= s.start), 'Overlapping subscription.')
      break
  }
}

// Called within a write transaction. Validate against the pre-save scope, and check
// relationships against the complete proposed state regardless of mutation order.
export function save(store: Store, actor: Actor, before: Academy, input: unknown, scopes?: BranchScopes, libraryAttachment?: string) {
  const branch = coordinatorBranch(actor, scopes)
  // Configuration can change without advancing the academy revision. Compare
  // the caller's previous view, never use it to grant or select a branch.
  if (actor.role === 'coordinator' && ((actor.branchScope !== undefined && actor.branchScope !== branch) ||
      (input && typeof input === 'object' && 'expectedBranch' in input && input.expectedBranch !== (branch ?? null))))
    throw new ApiError(403, 'SCOPE_CHANGED', 'Refresh the current assignment before saving.')
  const { revision, changes } = batch(input)
  if (revision !== before.revision) throw new ApiError(409, 'CONFLICT', 'Data changed. Refresh and retry.')
  actor = currentRoster(actor, before)
  const now = new Date()
  checkRequiredUpdates(actor, before, changes)
  check(validLessonCompletions(before, changes, now), 'Wait until the scheduled lesson ends.')
  // Copy each changed collection once. Existing records (including large files) remain immutable.
  const after = {...before}
  const emailTargets = new Set<string>()
  for (const {collection, record} of changes) {
    if (after[collection] === before[collection]) Object.assign(after, {[collection]: [...before[collection]]})
    const rows: {id: string}[] = after[collection]
    const i = rows.findIndex(r => r.id === record.id)
    if (i < 0) rows.push(record)
    else rows[i] = record
    if (collection === 'tickets' && record.kind === 'email' && record.status === 'approved') {
      check(!emailTargets.has(record.studentId))
      allow(!changes.some(m => m.collection === 'students' && m.record.id === record.studentId &&
        m.record.email !== record.requestedEmail))
      emailTargets.add(record.studentId)
    }
  }
  if (branch !== undefined) {
    actor = branchActor(actor, before, branch)
    checkBranchChanges(actor, branch, before, after, changes)
  }
  if (actor.role === 'manager' || actor.role === 'coordinator') checkGuardianApprovals(store, before, changes)
  check(prepareWithdrawals(before,changes,actor,now),'Check the withdrawal, original term and lessons with the office.')
  checkOfficeExcuse(before,actor,changes)
  const seasonal=checkSeason(before,actor,changes)
  const acceptedProfiles = new Set<string>()
  store.bump()
  for (const mutation of changes) {
    authorize(store, actor, before, after, mutation, seasonal, now, acceptedProfiles)
    store.write(mutation)
    const action = mutation.collection === 'tickets' ? 'ticket.' + mutation.record.status : 'save'
    store.audit(actor.id, action, mutation.collection, mutation.record.id)
  }
  updateLibrary(store,actor,before,after,changes,libraryAttachment)
  checkScheduleGroups(before, changes, actor, now)
  checkScheduleApprovals(before, changes, now)
  checkMakeupRequests(before, after, changes)
  const effects = reservationEffects(before, after, changes, actor, now)
  for (const m of effects) {
    store.write(m)
    store.audit(actor.id, 'booking', m.collection, m.record.id)
  }
  for (const m of movedExcuses(before, [...changes, ...effects], actor.id, now)) {
    store.write(m)
    store.audit(actor.id, 'excuse.moved', m.collection, m.record.id)
    effects.push(m)
  }
  // Include side effects such as updated student contact details and the
  // confirmed booking. Receipt rejections can immediately release a seat.
  const result = applyMaintenance(store, store.read(), now, true)
  notifyChanges(store, before, result.data, [...changes, ...effects, ...result.changes], scopes)
}
