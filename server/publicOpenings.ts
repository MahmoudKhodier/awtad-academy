import { openingDays, openingLimit, openingMinutes, type PublicOpening } from '../src/catalog/openingsClient.ts'
import { lessonEnd, lessonStart } from '../src/core/lessonTime.ts'
import { clockAt, isoOrder, minuteOfDay, plusDays, weekday } from '../src/core/time.ts'
import type { Entry, Lesson } from '../src/core/types.ts'
import { validSlot } from '../src/faculty/calendar.ts'
import { readMoves } from '../src/transfers/planner.ts'
import { throttle } from './auth.ts'
import type { Store } from './store.ts'
import { id } from './validation.ts'

const clock = (at:number) => String(Math.floor(at / 60)).padStart(2,'0') + ':' + String(at % 60).padStart(2,'0')
type Block = Pick<Lesson, 'date' | 'time' | 'duration'>
type ScheduledBlock = Block & Pick<Lesson, 'teacherId' | 'status' | 'season'>
type ProposedBlock = Block & {teacherId:string; sourceDate?:string; sourceTime?:string}
type Schedule = {teachers:Set<string>; entries:Entry[]; lessons:ScheduledBlock[]; proposals:ProposedBlock[]}

// Only read approved calendars. In particular, never materialise staff names,
// lesson rosters, meeting links or proof attachments for this public request.
function schedule(store:Store, today:string, approved:string[]): Schedule {
  const teachers = new Set(store.db.prepare(`SELECT id FROM records WHERE collection='people'
    AND id IN (SELECT value FROM json_each(?)) AND json_type(value,'$.active')='true'
    AND json_extract(value,'$.role')='teacher'`).all(JSON.stringify(approved)).map(row => String(row.id)))
  if (!teachers.size) return {teachers,entries:[],lessons:[],proposals:[]}
  const ids = JSON.stringify([...teachers])
  const rows = <T>(sql:string, ...params:string[]) => store.db.prepare(sql)
    .all(ids,...params).map(row => JSON.parse(String(row.value)) as T)
  return {
    teachers,
    entries: rows<Entry>(`SELECT value FROM records WHERE collection='entries'
      AND json_extract(value,'$.kind') IN ('slot','studentTransfer')
      AND json_extract(value,'$.staffId') IN (SELECT value FROM json_each(?))`),
    lessons: rows<ScheduledBlock>(`SELECT json_object('teacherId',value->>'teacherId','status',value->>'status',
      'season',value->>'season','date',value->>'date','time',value->>'time','duration',value->>'duration') AS value
      FROM records WHERE collection='lessons' AND json_extract(value,'$.teacherId') IN (SELECT value FROM json_each(?))
      AND json_extract(value,'$.date') BETWEEN ? AND ?`,
      plusDays(today,-1), plusDays(today,openingDays-1)),
    // Only a move's first proposed date can be in the seven-day public
    // window while both the original and the proposal are still future.
    // Keep ticket IDs, student IDs, messages, pricing and proof off this path.
    proposals: rows<ProposedBlock>(`SELECT json_object(
        'teacherId',r.value->>'$.booking.teacherId',
        'date',CASE WHEN r.value->>'$.booking.kind'='paid' THEN r.value->>'requestedDate' ELSE o.value->>'date' END,
        'time',CASE WHEN r.value->>'$.booking.kind'='paid' THEN r.value->>'requestedTime' ELSE o.value->>'time' END,
        'duration',coalesce(r.value->>'duration',r.value->>'$.booking.minutes'),
        'sourceDate',CASE WHEN r.value->>'$.booking.kind'='paid' THEN r.value->>'$.booking.sourceDate' END,
        'sourceTime',CASE WHEN r.value->>'$.booking.kind'='paid' THEN r.value->>'$.booking.sourceTime' END) AS value
      FROM records r LEFT JOIN json_each(r.value,'$.booking.occurrences') o
      WHERE r.collection='tickets' AND r.value->>'status'='pending' AND r.value->>'$.booking.kind' IN ('hold','paid')
      AND r.value->>'$.booking.teacherId' IN (SELECT value FROM json_each(?))`),
  }
}

function suggestions(data:Schedule, now:Date): PublicOpening[] {
  const {teachers} = data
  const busy = new Map<string, {start:number; end:number}[]>()
  const holidays = new Map<string, Set<string>>()
  const reserve = (teacher:string, block:Block) => {
    if (!teachers.has(teacher)) return
    const start = lessonStart(block), end = lessonEnd(block)
    // A legacy ambiguous time could also affect the following day. Omit this
    // teacher from the shortlist until the conflicting record is clarified.
    if (!Number.isFinite(end)) {
      teachers.delete(teacher)
      return
    }
    const items = busy.get(teacher) ?? []
    items.push({start,end})
    busy.set(teacher,items)
  }
  for (const lesson of data.lessons) {
    if (lesson.status !== 'cancelled') reserve(lesson.teacherId, lesson)
    else if (lesson.season === 'fitr' || lesson.season === 'adha') {
      const days = holidays.get(lesson.teacherId) ?? new Set<string>()
      days.add(lesson.date)
      holidays.set(lesson.teacherId,days)
    }
  }
  // Remain conservative until normal maintenance releases an expired hold.
  // A public read must never run maintenance, inspect proof or advance a ticket.
  for (const proposal of data.proposals) {
    if (proposal.sourceDate && proposal.sourceTime &&
        (!(lessonStart({date:proposal.sourceDate,time:proposal.sourceTime})>now.getTime()) ||
         !(lessonStart(proposal)>now.getTime()))) continue
    reserve(proposal.teacherId,proposal)
  }
  for (const e of data.entries) {
    if (e.kind !== 'studentTransfer' || !e.staffId || e.fields.status !== 'scheduled') continue
    const moves = readMoves(e)
    if (!moves.length) teachers.delete(e.staffId)
    for (const move of moves) reserve(e.staffId,move)
  }

  const today = clockAt(now).date
  const choices:PublicOpening[] = [], alternatives:PublicOpening[] = []
  for (let i=0; i<openingDays && choices.length<openingLimit; i++) {
    const date = plusDays(today,i), day = weekday(date)
    const times = new Set<string>()
    for (const {kind,staffId,studentId,recipientId,fields} of data.entries) {
      if (kind !== 'slot' || !staffId || !teachers.has(staffId) || studentId || recipientId ||
        fields.active !== '1' || fields.day !== String(day) || !validSlot(fields) || holidays.get(staffId)?.has(date)) continue
      const from = minuteOfDay(fields.time), until = from + Number(fields.duration)
      // Anchor to the published window so a private lesson's precise end
      // minute never determines the grid of suggested starts.
      for (let at=from; at+openingMinutes<=until; at+=openingMinutes) {
        const time = clock(at)
        if (times.has(time)) continue
        const start = lessonStart({date,time}), end = start + openingMinutes * 60000
        if (!(start > now.getTime()) || lessonStart({date,time:clock(at+openingMinutes-1)}) !== end-60000) continue
        if (!busy.get(staffId)?.some(b => start < b.end && b.start < end)) times.add(time)
      }
    }
    // Prefer different weekdays. Multiple teachers at one time yield one
    // identical row. Never return a roster, availability window or capacity.
    const sorted = [...times].sort()
    if (!sorted.length) continue
    // Offer pairs of early and late times when the same windows recur.
    if (choices.length % 4 >= 2) sorted.reverse()
    choices.push({weekday:day,date,time:sorted[0],duration:openingMinutes})
    if (sorted.length > 1) alternatives.push({weekday:day,date,time:sorted[sorted.length-1],duration:openingMinutes})
  }
  return [...choices,...alternatives].slice(0,openingLimit).sort(isoOrder)
}

export function publicOpenings(store:Store, client:string, now = new Date(),
  configured:string|undefined = process.env.AWTAD_PUBLIC_OPENINGS_TEACHERS): {openings:PublicOpening[]} {
  const teachers = configured?.split(',').map(s => s.trim())
  if (!teachers?.length || !teachers.every(id)) return {openings:[]}
  throttle(store, 'openings/' + client, 30, 5)
  return store.transaction(() => ({
    openings: suggestions(schedule(store,clockAt(now).date,teachers), now),
  }), false)
}
