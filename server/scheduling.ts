import type { Academy, Actor, Lesson, Mutation, Ticket } from '../src/core/types.ts'
import { clockAt, plusDays } from '../src/core/time.ts'
import { lessonStart } from '../src/core/lessonTime.ts'
import { applyBatch } from '../src/core/records.ts'
import { destinationCheck } from '../src/requests/series.ts'
import { awaitingRenewal, bookingIssue, proofWindowMs } from '../src/requests/booking.ts'
import { activeTeacher, lessonLocked, seriesChoices } from '../src/office/rules.ts'
import { advance, published, sameTime } from '../src/requests/calendar.ts'
import { familyScope } from '../src/requests/scope.ts'
import { compatibleSchedule } from '../src/requests/weekly.ts'
import { duplicateMakeup } from '../src/postponements/roster.ts'
import { check } from './errors.ts'

const action = (t: Ticket) => t.kind === 'change' ? t.changeType ?? 'temporary' : t.kind
const sameFamilyLesson = (a: Ticket, b: Ticket) => a.id !== b.id && (a.submittedBy === b.submittedBy || !!b.officeContact) &&
  a.studentId === b.studentId && a.lessonId === b.lessonId
const matches = (t: Ticket, l: Lesson) => (!t.requestedDate || l.date === t.requestedDate) &&
  (!t.requestedTime || l.time === t.requestedTime) && (!t.starts || l.date >= t.starts)

// Called only for a new guardian request, after validating ownership of the lesson.
// The proposed state includes the other half of an excuse + make-up in either order.
export function checkScheduleRequest(before: Academy, after: Academy, t: Ticket, stamp: Date) {
  const move = action(t)
  const booking = t.kind === 'change' || t.kind === 'makeup'
  check(t.kind === 'change' || !t.changeType)
  check(!t.scheduleReason || move === 'permanent')
  check(!t.requestedWeeks || move === 'extra')
  check(!t.batchId || t.kind === 'change' && ['extra','duration','permanent'].includes(move))
  check(!t.duration || move === 'duration' || move === 'extra')
  check(!t.starts || ['permanent','duration','extra','pause','withdraw'].includes(move))
  check(booking || (!t.requestedDate && !t.requestedTime))
  if (!booking && t.kind !== 'excuse') return

  const original = before.lessons.find(l => l.id === t.lessonId)
  check(original && activeTeacher(before,original.teacherId) &&
    before.students.some(s => s.id === t.studentId && s.teacherId === original.teacherId), 'Choose an available lesson.')
  const now = {...clockAt(stamp),stamp:stamp.getTime()}
  const notice = advance(original,now)
  const related = after.tickets.filter(other => sameFamilyLesson(t,other) &&
    (other.status === 'pending' || other.status === 'approved'))
  check(!related.some(other => action(other) === move &&
    !(move === 'extra' && t.batchId && t.batchId === other.batchId) && (other.status === 'pending' || t.kind !== 'change')),
    'There is already a request for this lesson.')
  if (move === 'makeup') {
    // One missed lesson earns one make-up, whichever guardian asks.
    check(!after.tickets.some(other=>
      other.id!==t.id && other.studentId===t.studentId && other.lessonId===t.lessonId && other.kind==='makeup' &&
      (other.status==='pending'||other.status==='approved')), 'Review the existing make-up request.')
    check(!notice.future || related.some(other => other.kind === 'excuse') ||
      before.evaluations.some(e => e.lessonId === original.id && e.studentId === t.studentId &&
        e.published && e.attendance === 'excused'), 'Choose a past or excused lesson.')
  } else {
    check(notice.future && !lessonLocked(before,original), 'Choose an upcoming lesson without recorded attendance.')
    if (move === 'excuse') return
    if (move === 'temporary' || move === 'permanent')
      check(!notice.closed && (original.activity!=='online' ||
        lessonStart(original)-stamp.getTime()>=6*3600000),
        'Give at least 6 hours of notice or submit an excuse.')
  }

  const {requestedDate:date, requestedTime:time, starts} = t
  check(!starts || (starts >= now.date && (!date || date >= starts)), 'Check the requested start date.')
  if (move==='permanent' || move==='temporary' || move==='makeup')
    check(!bookingIssue(before,t,stamp.getTime()) && !bookingIssue(after,t,stamp.getTime()),
      'Check access to every proposed lesson date.')
  if (t.booking?.kind==='hold') {
    const occurrences=t.booking.occurrences
    check(occurrences && occurrences.every(o=>lessonStart(o)>stamp.getTime()+proofWindowMs),
      'Choose a later start so the family has 24 hours to submit proof.')
    check(!bookingIssue(before,t,stamp.getTime()) && !bookingIssue(after,t,stamp.getTime()),
      'Check availability for every reserved lesson.')
    const issue=destinationCheck(after,t.studentId)
    check(occurrences.every(o=>!issue({...o,activity:original.activity})),
      'Check access to every reserved lesson.')
  }
  if (move === 'duration') {
    check(t.duration && t.duration !== original.duration, 'Choose a different duration.')
    check(!!date === !!time, 'Specify both the lesson date and time.')
    check(seriesChoices(before,t,now.date).some(l => matches(t,l) && advance(l,now).future &&
      l.studentIds.length === 1 && l.duration !== t.duration), 'Choose an individual lesson in the series.')
    return
  }
  // The office can supply a missing time for a date-only extra lesson. Its
  // duration defaults to the original length when the family omits it.
  check(date && date >= now.date && (time ? lessonStart({date,time})>stamp.getTime() : move === 'extra'),
    'Choose a future appointment.')
  check(date !== original.date || time !== original.time, 'Choose a different appointment.')
}

// A linked set is created together, never appended to an existing decision.
// Use the full calendar here. A guardian does not see other families' bookings.
export function checkScheduleGroups(before: Academy, changes: Mutation[], actor: Actor, stamp=new Date()) {
  if (actor.role!=='parent') return
  const grouped = new Map<string,Ticket[]>()
  for (const m of changes) {
    if (m.collection!=='tickets' || m.record.status!=='pending') continue
    const r=m.record
    if (!(r.batchId || r.requestedWeeks)) continue
    const key=r.batchId ?? r.id
    const rows=grouped.get(key) ?? []
    rows.push(r)
    grouped.set(key,rows)
  }
  const now={...clockAt(stamp),stamp:stamp.getTime()}
  for (const [key,rows] of grouped) {
    const first=rows[0]
    if (first.batchId || rows.length>1) {
      check(rows.length>1 && rows.every(x=>x.batchId===key && x.studentId===first.studentId &&
        x.submittedBy===actor.id && x.scheduleReason===first.scheduleReason) &&
        rows.some(x=>x.id===key) && !before.tickets.some(x=>x.batchId===key || x.id===key),
        'Submit the related changes together.')
    }
    const student=before.students.find(x=>x.id===first.studentId)
    const scope=familyScope({data:before,actor,student})
    check(scope && compatibleSchedule({...scope,data:before,bookingView:undefined},rows,now),
      'Check the selected series, duration and weekly openings.')
  }
}

const effect = 'Include the corresponding lesson change.'
const individual = (l: Lesson, studentId: string) => l.studentIds.length === 1 && l.studentIds[0] === studentId
const sameClass = (a: Lesson, b: Lesson) => a.teacherId === b.teacherId && a.activity === b.activity

// Check the complete authorized batch before the transaction commits. Each
// decision needs its own lesson effects, including the rest of a split group.
export function checkScheduleApprovals(before: Academy, changes: Mutation[], stamp=new Date()) {
  const tickets = changes.flatMap(m => m.collection === 'tickets' && m.record.status === 'approved' &&
    ['change','excuse','makeup'].includes(m.record.kind) ? [m.record] : [])
  if (!tickets.length) return
  const after=applyBatch(before,changes)
  const now={...clockAt(stamp),stamp:stamp.getTime()}
  const prior = new Map(before.lessons.map(l => [l.id,l]))
  const edits = new Map<string,Lesson>()
  const additions: Lesson[] = []
  for (const m of changes) if (m.collection === 'lessons') {
    if (prior.has(m.record.id)) edits.set(m.record.id,m.record)
    else additions.push(m.record)
  }
  const used = new Set<string>()
  function claim(l: Lesson) {
    check(!used.has(l.id), 'A lesson change cannot fulfill two requests.')
    used.add(l.id)
  }
  // Resolve specific one-off edits before series and exact bookings before
  // flexible, date-only extras, regardless of the order in the JSON batch.
  const priority = (t: Ticket) => action(t) === 'temporary' ? 2 : Number(!!t.requestedTime)
  tickets.sort((a,b) => priority(b) - priority(a))
  for (const t of tickets) {
    const issue=destinationCheck(after,t.studentId)
    if (t.booking) {
      const pending=before.tickets.find(r=>r.id===t.id)
      check(pending && !awaitingRenewal(pending,stamp.getTime()) && !bookingIssue(before,pending,stamp.getTime()),
        'The booking cannot be delivered as agreed. Review the payment with the family.')
    }
    const source = prior.get(t.lessonId!)
    check(source && source.studentIds.includes(t.studentId), effect)
    const move = action(t)
    if (move === 'makeup') check(!duplicateMakeup(after,t), 'This lesson already has a make-up.')
    if (move === 'makeup' || move === 'extra' || move === 'excuse') {
      const changed = edits.get(source.id)
      check(!changed || (sameClass(changed,source) && sameTime(changed,source) &&
        changed.status === source.status && changed.duration === source.duration &&
        changed.studentIds.length===source.studentIds.length && source.studentIds.every(id=>changed.studentIds.includes(id))), 'Keep the original appointment.')
      if (move === 'excuse') continue
      const occurrences=t.booking?.occurrences
      for (const booked of occurrences ?? [undefined]) {
        const added = additions.find(l => !used.has(l.id) && individual(l,t.studentId) && sameClass(l,source) &&
          l.duration === (t.duration ?? source.duration) && (booked ? sameTime(l,booked) : matches(t,l)) &&
          advance(l,now).future)
        check(added, 'Add each requested lesson as a new booking.')
        check(!issue(added), 'Check access to the additional lesson.')
        claim(added)
        if (t.booking?.kind==='review') {
          // Manual review can accept a shorter weekly proposal. Require
          // every additional edit in this decision to continue the series.
          for (let week=1;week<52;week++) {
            const extra=additions.find(l=>!used.has(l.id) && individual(l,t.studentId) && sameClass(l,source) &&
              l.date===plusDays(added.date,week*7) && l.time===added.time && l.duration===added.duration && advance(l,now).future)
            if (!extra) break
            check(!issue(extra), 'Check access to every additional lesson.')
            claim(extra)
          }
        }
      }
      continue
    }

    // The office chooses a subset of the weekly series. The earliest selected
    // occurrence anchors the proposed time, preserving gaps between selections.
    const duration = move === 'duration'
    const selected = duration || move === 'permanent'
      ? seriesChoices(before,t,now.date).filter(l => {
        const next = edits.get(l.id)
        return next && !used.has(l.id) && (duration ? next.duration !== l.duration : !sameTime(l,next))
      }) : [source]
    check(selected.length, effect)
    if (move==='permanent' && t.booking) {
      check(selected[0].id===source.id && selected.every(old=>published(before,edits.get(old.id)!)),
        'Keep the first calendar date and published teacher availability.')
    }
    if (duration && t.booking?.occurrences) {
      const occurrences=t.booking.occurrences
      check(selected.length===occurrences.length && selected.every((old,i)=>old.id===occurrences[i].id &&
        old.duration===t.booking!.minutes && sameTime(old,occurrences[i])),
        'The selected dates must match the reserved series.')
    }
    const first = edits.get(selected[0].id)
    check(first && (duration || matches(t,first)), effect)
    const offset = Date.parse(first.date) - Date.parse(selected[0].date)
    for (const old of selected) {
      const next = edits.get(old.id)
      check(next && sameClass(old,next) && individual(next,t.studentId) &&
        advance(old,now).future && advance(next,now).future, effect)
      check(!issue(next), 'Check access to every edited lesson.')
      claim(next)
      if (duration) {
        check(individual(old,t.studentId) && sameTime(old,next) && old.duration !== next.duration &&
          next.duration === t.duration, 'Change only the duration of an individual lesson.')
        continue
      }
      check(!sameTime(old,next) && next.duration === old.duration && next.time === first.time &&
        Date.parse(next.date) - Date.parse(old.date) === offset, effect)
      if (old.studentIds.length > 1) {
        const others = old.studentIds.filter(id => id !== t.studentId)
        const split = additions.find(l => !used.has(l.id) && sameClass(l,old) && sameTime(l,old) &&
          l.status==='scheduled' && l.duration === old.duration && l.studentIds.length === others.length && others.every(id => l.studentIds.includes(id)))
        check(split, 'Keep the original booking for the other participants.')
        claim(split)
      }
    }
  }
  if (tickets.some(t=>t.booking)) {
    check(used.size===edits.size+additions.length,'Only include lessons covered by this decision.')
  }
}
