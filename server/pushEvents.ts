import { createHash } from 'node:crypto'
import { lessonTermHoldFor } from '../src/billing/access.ts'
import type { Academy, Actor, Lesson, Mutation } from '../src/core/types.ts'
import { resolveActor } from './auth.ts'
import type { BranchScopes } from './branches.ts'
import { canReadEntry } from './entries.ts'
import { canReadNotice } from './family.ts'
import type { Store } from './store.ts'

export const digest = (text:string) => createHash('sha256').update(text).digest('hex')
type Event = {
  kind:'report'|'absence'|'schedule'|'excuse'|'change'|'message'|'monthly'|'notice'
  id:string
}

function changed(before:Academy, changes:Mutation[]): Event[] {
  const events:Event[] = []
  for (const {collection,record} of changes) {
    const {id} = record
    switch (collection) {
      case 'evaluations': {
        const prior = before.evaluations.find(r => r.id === id)
        // Bulk attendance drafts are private. A published correction to absent
        // is a new event even when the original report was already published.
        if (record.published && (!prior?.published || record.attendance === 'absent' && prior.attendance !== 'absent'))
          events.push({kind:record.attendance === 'absent' ? 'absence' : 'report',id})
        break
      }
      case 'lessons': {
        const prior = before.lessons.find(l => l.id === id)
        if (prior && (prior.time !== record.time || prior.date !== record.date || prior.duration !== record.duration ||
          (prior.status === 'cancelled') !== (record.status === 'cancelled'))) events.push({kind:'schedule',id})
        break
      }
      case 'tickets': {
        const prior = before.tickets.find(t => t.id === id)
        if (record.kind !== 'change' && record.kind !== 'excuse' && record.kind !== 'makeup') break
        if (prior?.status !== record.status && (record.status === 'approved' || record.status === 'pending' ||
          (record.kind === 'excuse' && prior?.status === 'approved' && record.status === 'cancelled')))
          events.push({kind:record.kind === 'excuse' ? 'excuse' : 'change',id})
        break
      }
      case 'entries': {
        const prior = before.entries.find(e => e.id === id)
        if (record.kind === 'message' && !prior) events.push({kind:'message',id})
        if (record.kind === 'monthly' && record.fields.published === '1' && prior?.fields.published !== '1')
          events.push({kind:'monthly',id})
        break
      }
      case 'notices':
        if (!record.read && !before.notices.some(n => n.id === id)) events.push({kind:'notice',id})
    }
  }
  return events
}

// Resolve the source again immediately before each attempt. A queued event
// grants no ongoing access after an unlink, transfer, correction or withdrawal.
// Only parents and teachers can receive push. Office scope never implies an
// audience. Never select part of a mixed class for a teacher.
export function eventStamp(actor:Actor, data:Academy, event:Event, scopes?:BranchScopes) {
  const family = actor.role === 'parent'
  if (!family && actor.role !== 'teacher') return
  function ownsLesson(lesson:Lesson) {
    return lesson.teacherId === actor.id && !!lesson.studentIds.length &&
      lesson.studentIds.every(id => actor.studentIds.includes(id))
  }
  function stamp(ids:string[], ...version:unknown[]) {
    const students = ids.map(id => data.students.find(s => s.id === id))
    if (!ids.length || students.some(s => !s || !actor.studentIds.includes(s.id))) return
    return digest(JSON.stringify([actor.role,students.map(s => [s!.id,s!.branch,s!.teacherId]),version]))
  }
  const {kind,id} = event
  switch (kind) {
    case 'report': case 'absence': {
      const row = data.evaluations.find(e => e.id === id)
      if (!family || !row?.published || (kind === 'absence') !== (row.attendance === 'absent')) return
      return stamp([row.studentId],row.lessonId)
    }
    case 'schedule': {
      const lesson = data.lessons.find(l => l.id === id)
      if (!lesson || !family && !ownsLesson(lesson)) return
      return stamp(lesson.studentIds.filter(s => actor.studentIds.includes(s) &&
        (!family || !lessonTermHoldFor(data,s)(lesson))),
        lesson.date,lesson.time,lesson.duration,lesson.status)
    }
    case 'excuse': case 'change': {
      const ticket = data.tickets.find(t => t.id === id)
      if (!ticket || !ticket.lessonId) return
      const lesson = data.lessons.find(l => l.id === ticket.lessonId)
      if (!lesson?.studentIds.includes(ticket.studentId)) return
      if (family) {
        if (ticket.status !== 'approved' || ticket.submittedBy !== actor.id && !ticket.officeContact) return
      } else if (!ownsLesson(lesson)) return
      // No ticket detail, reason or sender is exposed to a teacher.
      return stamp([ticket.studentId],ticket.lessonId,ticket.status)
    }
    case 'message': case 'monthly': {
      const entry = data.entries.find(e => e.id === id && e.kind === kind)
      if (!entry || entry.authorId === actor.id || !canReadEntry(actor,entry,data)) return
      if (kind === 'monthly' && (!family || entry.fields.published !== '1')) return
      const sender = data.people.find(p => p.id === entry.authorId)
      if (family && !sender) return
      if (sender?.role === 'coordinator' && scopes) {
        const branch = scopes.get(sender.id)
        if (!branch || !data.students.some(s => s.id === entry.studentId && s.branch === branch)) return
      }
      if (entry.studentId) return stamp([entry.studentId],entry.staffId)
      if (!family && entry.staffId === actor.id) return digest(actor.id)
      return
    }
    case 'notice': {
      const notice = data.notices.find(n => n.id === id)
      if (notice && !notice.read && canReadNotice(actor,notice,key=>data.tickets.find(t=>t.id===key)))
        return stamp([notice.studentId])
    }
  }
}

export type QueuedEvent = Event & {stamp:string}
export function enqueuePush(store:Store, before:Academy, after:Academy, changes:Mutation[],
  scopes?:BranchScopes, now = Date.now()) {
  const devices = store.db.prepare(`SELECT d.id,s.account_id,s.expires FROM push_devices d
    JOIN sessions s ON d.session=s.digest WHERE s.expires>?`).all(now)
  if (!devices.length) return
  const events = changed(before,changes)
  if (!events.length) return
  const insert = store.db.prepare(`INSERT OR IGNORE INTO push_jobs(id,device,event,due,expires) VALUES(?,?,?,?,?)`)
  const byAccount = new Map<string,QueuedEvent[]>()
  for (const device of devices) {
    const account = String(device.account_id)
    let eligible = byAccount.get(account)
    if (!eligible) {
      const actor = resolveActor(store,account,after)
      if (!actor) continue
      eligible = events.flatMap(event => {
        const stamp = eventStamp(actor,after,event,scopes)
        return stamp ? [{...event,stamp}] : []
      })
      byAccount.set(account,eligible)
    }
    // One generic alert per transaction/device, including a notice accompanying
    // a cancellation, a reassignment batch, or a report recording absence.
    if (eligible.length) insert.run(digest(JSON.stringify([device.id,before.revision])),
      device.id,JSON.stringify(eligible),now,device.expires)
  }
}
