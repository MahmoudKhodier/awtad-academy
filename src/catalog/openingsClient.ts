import { lessonStart } from '../core/lessonTime.ts'
import { clockAt, minuteOfDay, plusDays, weekday } from '../core/time.ts'
import { validTime } from '../faculty/calendar.ts'

export const openingLimit = 6
export const openingDays = 7
export const openingMinutes = 30

export type PublicOpening = { weekday:number; date:string; time:string; duration:number }
export type OpeningsRequest = () => Promise<PublicOpening[]>
type Request = <T>(path:string, body?:unknown, token?:string) => Promise<T>

export function demoOpenings(now = new Date()): PublicOpening[] {
  const first = clockAt(now).date
  return ['17:30','18:00','17:30'].map((time, index) => {
    const date = plusDays(first, 1 + index * 2)
    return {weekday:weekday(date), date, time, duration:openingMinutes}
  })
}

// Never turn arbitrary response text, unexpected private fields or an invalid
// Cairo minute into an option. The form can always be completed by hand.
export function readOpenings(value:unknown, now = new Date()): PublicOpening[] {
  if (!value || typeof value !== 'object' || !('openings' in value) || Object.keys(value).length !== 1 ||
    !Array.isArray(value.openings) || value.openings.length > openingLimit) return []
  const today = clockAt(now).date, until = plusDays(today, openingDays)
  const unique = new Map<string, PublicOpening>()
  for (const row of value.openings) {
    if (!row || typeof row !== 'object' || Object.keys(row).length !== 4) return []
    const {date, time, duration, weekday:day} = row
    if (typeof date !== 'string' || typeof time !== 'string' || !validTime(time) ||
      duration !== openingMinutes || minuteOfDay(time) + duration > 1440 ||
      weekday(date) !== day || day < 0 || date >= until) return []
    const start = lessonStart({date, time})
    if (!Number.isFinite(start)) return []
    if (start > now.getTime()) unique.set(date + time, {weekday:day, date, time, duration})
  }
  return [...unique.values()]
}

export function openingsFor(request:Request): OpeningsRequest {
  return async () => readOpenings(await request<unknown>('openings'))
}
