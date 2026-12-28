import type { Academy, Actor, Registration, Ticket, WorkEntry, Person } from '../core/types'
import { clockAt, plusDays } from '../core/time'
import { isReport } from './reports'
import { requestLookup } from './lookup'
import { stopDate } from '../requests/stops'
import { visibleFinance } from '../finance/policy'

export function pendingReceipts(data:Academy,actor:Actor) {
  if (actor.role !== 'manager' && actor.role !== 'coordinator') return 0
  return data.entries.filter(e => e.kind === 'receipt' && e.fields.status === 'pending' && visibleFinance(actor,e,data)).length
}

type Job = {id:string;date:string;order:string} & (
  {kind:'request';ticket:Ticket} | {kind:'registration';registration:Registration} |
  {kind:'task';work:WorkEntry} | {kind:'report';person:Person} | {kind:'review';person:Person;missing:number} |
  {kind:'overdue';work:WorkEntry;person:Person}
)

// Use the same order at home, in the request list, and after a decision.
// An upcoming stop stays visible without displacing work staff can do now.
export function requestOrder(data:Academy,day:string) {
  const lessons = new Map(data.lessons.map(l => [l.id,l]))
  function key(ticket:Ticket) {
    const lesson = ticket.lessonId && lessons.get(ticket.lessonId)
    if (lesson && lesson.status==='scheduled' && lesson.date === day && ['change','excuse'].includes(ticket.kind))
      return '0'+lesson.date+lesson.time
    const stop = stopDate(ticket)
    return stop ? (stop <= day ? '1' : '4')+stop+ticket.createdAt : '2'+ticket.createdAt
  }
  return {key,compare:(a:Ticket,b:Ticket) => key(a).localeCompare(key(b)) || a.id.localeCompare(b.id)}
}

// A manager needs yesterday's publications only. Index those lessons once
// instead of searching the full report history for every participant.
function missingReports(data:Academy,date:string) {
  const missing = new Map<string,number>()
  const lessons = data.lessons.filter(l=>l.date===date && l.status!=='cancelled')
  if (!lessons.length) return missing
  const published = new Map(lessons.map(l=>[l.id,new Set<string>()]))
  for (const e of data.evaluations) if (e.published) published.get(e.lessonId)?.add(e.studentId)
  for (const lesson of lessons) {
    const done = published.get(lesson.id)!
    const count = lesson.studentIds.filter(id=>!done.has(id)).length
    if (count) missing.set(lesson.teacherId,(missing.get(lesson.teacherId)??0)+count)
  }
  return missing
}

export function pendingJobs(data:Academy,actor:Actor,day:string):Job[] {
  if (actor.role !== 'coordinator' && actor.role !== 'manager') return []
  const jobs:Job[] = []
  const priority = requestOrder(data,day)
  const {visible} = requestLookup(data,actor)
  for (const ticket of data.tickets) {
    if (ticket.status !== 'pending' || !visible(ticket)) continue
    const stop = stopDate(ticket)
    const date = stop || clockAt(new Date(ticket.createdAt)).date
    jobs.push({id:'t-'+ticket.id,kind:'request',ticket,date,order:priority.key(ticket)})
  }
  const previous = new Map<string,WorkEntry[]>()
  for (const work of data.work) {
    if (work.date<day && (actor.role==='manager' || work.staffId===actor.id)) {
      const entries = previous.get(work.staffId)
      if (entries) entries.push(work)
      else previous.set(work.staffId,[work])
    }
    if (work.staffId !== actor.id || work.completed || work.date > day || isReport(work)) continue
    jobs.push({id:'w-'+work.id,kind:'task',work,date:work.date,order:(work.date < day ? '1' : '3')+work.date+work.createdAt})
  }
  for (const registration of data.registrations) {
    if (actor.branchScope!==undefined && registration.branch!==actor.branchScope) continue
    if (registration.status !== 'pending' && registration.status !== 'contacted') continue
    jobs.push({id:'r-'+registration.id,kind:'registration',registration,
      date:clockAt(new Date(registration.createdAt)).date,order:'2'+registration.createdAt})
  }
  const yesterday = plusDays(day,-1)
  const reviews = actor.role==='manager' ? missingReports(data,yesterday) : undefined
  for (const person of data.people) {
    if (!person.active) continue
    if (person.role === 'coordinator' && (actor.role === 'manager' || actor.id === person.id)) {
      const past = previous.get(person.id) ?? []
      const submitted = new Set(past.filter(isReport).map(w => w.date))
      // A day with tasks is evidence of a work day. Do not assume a shift on days off.
      const missing = [...new Set(past.filter(w => !isReport(w) && !submitted.has(w.date)).map(w => w.date))]
      for (const date of missing) jobs.push({id:'d-'+person.id+'-'+date,kind:'report',date,person,order:'1'+date+person.id})
      if (actor.role === 'manager') for (const work of past.filter(w => !w.completed && !isReport(w))) {
        jobs.push({id:'o-'+work.id,kind:'overdue',work,person,date:work.date,order:'1'+work.date+work.createdAt})
      }
    }
    if (person.role === 'teacher' && reviews) {
      const missing = reviews.get(person.id)
      if (missing) jobs.push({id:'l-'+person.id,kind:'review',person,missing,date:yesterday,order:'1'+yesterday+person.id})
    }
  }
  return jobs.sort((a,b) => a.order.localeCompare(b.order) || a.id.localeCompare(b.id))
}
