import type { Academy, Lesson, Mutation } from './types.ts'

export const zone = 'Africa/Cairo'
const cairo = new Intl.DateTimeFormat('en-GB', {
  timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'
})
export function clockAt(date = new Date()){
  const bits=Object.fromEntries(cairo.formatToParts(date).map(p=>[p.type,p.value]))
  return {date:bits.year+'-'+bits.month+'-'+bits.day, time:bits.hour+':'+bits.minute}
}

type Appointment = Pick<Lesson, 'date' | 'time'>
type TimedLesson = Appointment & Pick<Lesson, 'duration'>
export type LessonClock = Date | number | (Appointment & { stamp?: number })

// Preserve which occurrence of a repeated Cairo minute the caller observed.
export function lessonClock(now = new Date()) {
  return { ...clockAt(now), stamp: now.getTime() }
}

export function lessonStamp(now: LessonClock): number {
  const stamp = typeof now === 'number' ? now : now instanceof Date ? now.getTime() : now.stamp ?? lessonStart(now)
  return Number.isFinite(stamp) ? stamp : NaN
}

const minute = 60_000
const day = 1440 * minute
type CairoDay = { midnight: number; before: number; after: number; starts?: Map<string, number> }
const dates = new Map<string, CairoDay>()

function offsetAt(stamp: number) {
  const local = clockAt(new Date(stamp))
  return Date.parse(local.date + 'T' + local.time + ':00Z') - stamp
}

// Cache the two offsets bracketing a Cairo day. Only a day near a clock
// change needs an Intl round trip per candidate instead of simple arithmetic.
function offsets(date: string): CairoDay | undefined {
  const cached = dates.get(date)
  if (cached) return cached
  if (!/^\d{4}-\d\d-\d\d$/.test(date)) return
  const midnight = Date.parse(date + 'T00:00:00Z')
  if (!Number.isFinite(midnight) || new Date(midnight).toISOString().slice(0, 10) !== date) return
  const value = { midnight, before: offsetAt(midnight - day / 2), after: offsetAt(midnight + day) }
  if (dates.size >= 2048) dates.delete(dates.keys().next().value!)
  dates.set(date, value)
  return value
}

// Same rule as booking: a skipped or repeated local start has no unique
// instant. Return NaN so neither an invalid start nor end can count as work.
export function lessonStart({ date, time }: Appointment): number {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return NaN
  const local = offsets(date)
  if (!local) return NaN
  const { midnight, before, after } = local
  const wall = midnight + (Number(time.slice(0, 2)) * 60 + Number(time.slice(3))) * minute
  if (before === after) return wall - before
  // Group lessons and repeated policy checks often inspect the same minute.
  const starts = local.starts ??= new Map<string, number>()
  const cached = starts.get(time)
  if (cached !== undefined) return cached
  const first = offsetAt(wall - before) === before
  const second = offsetAt(wall - after) === after
  const start = first === second ? NaN : wall - (first ? before : after)
  starts.set(time, start)
  return start
}

export function lessonEnd(lesson: TimedLesson): number {
  const { duration } = lesson
  if (!Number.isInteger(duration) || duration < 1 || duration > 720) return NaN
  return lessonStart(lesson) + duration * minute
}

export function lessonStarted(lesson: Appointment, now: LessonClock) {
  return lessonStart(lesson) <= lessonStamp(now)
}

export function lessonEnded(lesson: TimedLesson, now: LessonClock) {
  return lessonEnd(lesson) <= lessonStamp(now)
}

/** A class that took place, with or without its attendance recorded. */
export function heldLesson(lesson: TimedLesson & Pick<Lesson, 'status'>, now: LessonClock = Date.now()) {
  return lesson.status === 'complete' || lesson.status === 'scheduled' && lessonEnded(lesson, now)
}

// Editing the duration or backdating in the same save cannot bypass the original end.
export function completionTime(lesson: TimedLesson, old?: TimedLesson) {
  const end = lessonEnd(lesson)
  return old ? Math.max(end, lessonEnd(old)) : end
}

export function validLessonCompletions(before: Academy, changes: readonly Mutation[], now: LessonClock) {
  const stamp = lessonStamp(now)
  const completed = changes.flatMap(m => m.collection === 'lessons' && m.record.status === 'complete' ? [m.record] : [])
  if (!completed.length) return true
  const previous = new Map(before.lessons.map(l => [l.id, l]))
  return completed.every(l => completionTime(l, previous.get(l.id)) <= stamp)
}
