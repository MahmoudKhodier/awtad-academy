import { heldLesson, lessonClock } from '../core/lessonTime'
import { clockAt, isoOrder, plusDays, shiftMonth, today } from '../core/time'
import type { Academy, Actor, Entry, Lesson, Student, Subscription, Ticket } from '../core/types'
import { activeOffice } from '../office/rules'
import { loggedTime, visibleLog } from './minutes'
import { stopReason } from './stops'
export { annualStops, stopReason } from './stops'

// Repeat the visible branch boundary locally. Demo roles share one data set,
// and a mixed-branch group must never turn into a smaller class in a report.
export function reportData(data:Academy, actor:Actor):Academy|undefined {
  if (!activeOffice(data,actor)) return
  if (actor.role === 'manager') return data
  const assigned = new Set(actor.studentIds)
  const students = data.students.filter(s => assigned.has(s.id) &&
    (actor.branchScope === undefined || s.branch === actor.branchScope))
  const ids = new Set(students.map(s => s.id))
  const lessons = data.lessons.filter(l => l.studentIds.length && l.studentIds.every(id => ids.has(id)))
  const lessonIds = new Set(lessons.map(l => l.id))
  return {...data,students,lessons,
    evaluations:data.evaluations.filter(e => ids.has(e.studentId) && lessonIds.has(e.lessonId)),
    tickets:data.tickets.filter(t => ids.has(t.studentId) && (!t.lessonId || lessonIds.has(t.lessonId)) &&
      (t.kind === 'pause' || t.kind === 'withdraw')),
    subscriptions:data.subscriptions.filter(s => ids.has(s.studentId)),
    entries:data.entries.filter(e => visibleLog(actor,e) ||
      (e.kind === 'tuition' && e.staffId === undefined && e.recipientId === undefined && !!e.studentId && ids.has(e.studentId)) ||
      (e.kind === 'nomination' && !e.recipientId && !!e.studentId && ids.has(e.studentId))),
    work:data.work.filter(w => w.staffId === actor.id),progress:[],plan:[],notices:[],registrations:[]
  }
}

export function approvedStops(data:Academy, start:string, end:string) {
  return data.tickets.flatMap(ticket => {
    if ((ticket.kind !== 'pause' && ticket.kind !== 'withdraw') || ticket.status !== 'approved' ||
        !ticket.handledAt || !Number.isFinite(Date.parse(ticket.handledAt))) return []
    const date = clockAt(new Date(ticket.handledAt)).date
    if (date < start || date > end) return []
    return [{id:ticket.id,date,ticket,reason:stopReason(ticket)}]
  }).sort((a,b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id))
}

type Movement = {id:string;date:string;studentId:string} & (
  | {kind:'first'|'later';term:Subscription}
  | {kind:'pause'|'withdraw';ticket:Ticket}
)

// An imported history can begin partway through a student's time at the academy.
// "First recorded" therefore means earliest visible term for this student/program.
export function monthlyMovements(data:Academy, month:string, day=today()) {
  const start = month+'-01'
  const monthEnd = plusDays(shiftMonth(month,1)+'-01',-1)
  const end = monthEnd < day ? monthEnd : day
  const key = (s:Subscription) => JSON.stringify([s.studentId,s.activity])
  const first = new Map<string,Subscription>()
  for (const term of data.subscriptions) {
    const prior = first.get(key(term))
    if (!prior || term.start < prior.start || (prior.start === term.start && term.id < prior.id))
      first.set(key(term),term)
  }
  const rows:Movement[] = []
  let newTerms = 0, later = 0, pauses = 0, withdrawals = 0
  for (const term of data.subscriptions) {
    if (term.start < start || term.start > end) continue
    const initial = first.get(key(term)) === term
    if (initial) newTerms++
    else later++
    rows.push({id:'term-'+term.id,date:term.start,studentId:term.studentId,kind:initial ? 'first' : 'later',term})
  }
  for (const {ticket,date} of approvedStops(data,start,end)) {
    const kind = ticket.kind === 'pause' ? 'pause' : 'withdraw'
    if (kind === 'pause') pauses++
    else withdrawals++
    rows.push({id:'ticket-'+ticket.id,date,studentId:ticket.studentId,kind,ticket})
  }
  rows.sort((a,b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id))
  return {rows,newTerms,later,pauses,withdrawals,start,end}
}

export function teachingTime(data:Academy, month:string) {
  const teachers = new Map<string,{id:string; minutes:number; count:number}>()
  let total = 0, count = 0
  for (const l of data.lessons) {
    if (l.status !== 'complete' || l.date.slice(0,7) !== month) continue
    const row = teachers.get(l.teacherId) ?? {id:l.teacherId,minutes:0,count:0}
    row.minutes += l.duration
    row.count++
    teachers.set(row.id,row)
    total += l.duration
    count++
  }
  return {total,count,rows:[...teachers.values()].sort((a,b) => b.minutes-a.minutes || a.id.localeCompare(b.id))}
}

// A live review of dates 1–27. The records can be corrected later, so it is
// neither a historical snapshot nor an operation that closes an accounting period.
export function closingReview(data:Academy, actor:Actor, month:string, now:{date:string;time:string;stamp?:number}=lessonClock()) {
  const start = month+'-01', cutoff = month+'-27', end = cutoff < now.date ? cutoff : now.date
  const inPeriod = (date:string) => start <= date && date <= end
  const lessons = data.lessons.filter(l => l.status !== 'cancelled' && inPeriod(l.date) &&
    heldLesson(l,now))
  const byId = new Map(lessons.map(l => [l.id,l]))
  const published = new Map<string,Set<string>>()
  for (const e of data.evaluations) {
    const lesson = byId.get(e.lessonId)
    if (!lesson || !e.published || lesson.teacherId !== e.teacherId || !lesson.studentIds.includes(e.studentId)) continue
    const list = published.get(e.lessonId) ?? new Set<string>()
    list.add(e.studentId)
    published.set(e.lessonId,list)
  }
  const followUp:{id:string;lesson:Lesson;missing:number}[] = []
  let complete = 0, expected = 0, reports = 0, minutes = 0
  for (const lesson of lessons) {
    const n = published.get(lesson.id)?.size ?? 0
    expected += lesson.studentIds.length
    reports += n
    if (lesson.status === 'complete') {
      complete++
      minutes += lesson.duration
    }
    const missing = lesson.studentIds.length-n
    if (missing || lesson.status !== 'complete') followUp.push({id:lesson.id,lesson,missing})
  }
  followUp.sort((a,b) => isoOrder(a.lesson,b.lesson))
  const starts = data.subscriptions.filter(s => inPeriod(s.start)).length
  const stops = approvedStops(data,start,end).length
  const work = loggedTime(data,actor,start,end)
  return {start,end,cutoff,partial:end<cutoff,lessons:lessons.length,complete,expected,reports,minutes,followUp,starts,stops,work}
}

export function recognition(data:Academy, month:string) {
  const pupils = new Map(data.students.map(s => [s.id,s]))
  const teachers = new Set(data.people.filter(p => p.role === 'teacher').map(p => p.id))
  const newest = new Map<string,Entry>()
  for (const e of data.entries) {
    if (e.kind !== 'nomination' || e.fields.month !== month || !e.studentId || !e.staffId ||
        !teachers.has(e.staffId) || e.recipientId) continue
    const key = JSON.stringify([e.studentId,e.staffId])
    const old = newest.get(key)
    if (!old || (e.updatedAt ?? e.createdAt) >= (old.updatedAt ?? old.createdAt)) newest.set(key,e)
  }
  const list = new Map<string,{id:string;student:Student;teachers:string[]}>()
  for (const e of newest.values()) {
    const student = pupils.get(e.studentId!)
    if (!student || !['online','onsite'].includes(student.activity) ||
        (e.fields.active !== '1' && e.fields.active !== undefined)) continue
    const item = list.get(student.id) ?? {id:student.id,student,teachers:[]}
    item.teachers.push(e.staffId!)
    list.set(student.id,item)
  }
  return [...list.values()]
}

// Paste safely into a worksheet. User-entered names, reasons or notes must
// never introduce another row, column or spreadsheet formula.
export function tableText(rows:(string|number)[][]) {
  const cell = (value:string|number) => {
    const text = String(value).replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g,' ').trim()
    return /^[\s\u061c\u200b-\u200f\u202a-\u202e\u2060-\u206f]*[=+\-@＝＋－＠]/.test(text) ? "'"+text : text
  }
  return rows.map(row => row.map(cell).join('\t')).join('\n')
}
