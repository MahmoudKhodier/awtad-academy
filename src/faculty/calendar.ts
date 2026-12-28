import type { Entry, Lesson } from '../core/types'
import type { Fields } from './model'

export const validTime = (time: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(time)
export const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
export const weekday = (date: string) => String(new Date(date).getUTCDay())

export function validSlot(f: Fields) {
  return /^[0-6]$/.test(f.day) && validTime(f.time) && /^[1-9]\d{0,2}$/.test(f.duration) &&
    Number(f.duration) <= 720 && minutes(f.time) + Number(f.duration) <= 1440
}

function overlaps(startA: number, durationA: number, startB: number, durationB: number) {
  return startA < startB + durationB && startB < startA + durationA
}

export function conflict(entries: Entry[], staffId: string, f: Fields, except?: string) {
  return entries.find(e => e.kind === 'slot' && e.staffId === staffId && e.id !== except &&
    e.fields.active === '1' && e.fields.day === f.day && validSlot(e.fields) &&
    overlaps(minutes(f.time), Number(f.duration), minutes(e.fields.time), Number(e.fields.duration)))
}

export function fitsWindow(f: Fields, from: string, to: string, duration: string) {
  return (!from || f.time >= from) && (!to || minutes(f.time) + Number(f.duration) <= minutes(to)) &&
    (!duration || Number(f.duration) === Number(duration))
}

export interface Occurrence {
  slot: Entry
  date: string
  state: 'open' | 'past' | 'booked'
}

// Match real dates, including a booking that runs past midnight the previous night.
// Use UTC only as a number line for Cairo wall-clock values.
export function calendar(slots: Entry[], lessons: Lesson[], dates: string[], today: string, clock: string) {
  const byTeacher = new Map<string, { start: number; duration: number }[]>()
  const byDay = new Map<string, Entry[]>()
  for (const l of lessons) {
    if (l.status === 'cancelled') continue
    const items = byTeacher.get(l.teacherId) ?? []
    items.push({ start: Date.parse(l.date) / 60000 + minutes(l.time), duration: l.duration })
    byTeacher.set(l.teacherId, items)
  }
  for (const e of slots) {
    if (e.kind !== 'slot' || !e.staffId || e.fields.active !== '1' || !validSlot(e.fields)) continue
    const items = byDay.get(e.fields.day) ?? []
    items.push(e)
    byDay.set(e.fields.day, items)
  }
  return dates.map(date => {
    const items: Occurrence[] = (byDay.get(weekday(date)) ?? []).map(slot => {
      const start = Date.parse(date) / 60000 + minutes(slot.fields.time)
      const past = date < today || (date === today && slot.fields.time <= clock)
      const booked = byTeacher.get(slot.staffId!)?.some(l => overlaps(start, Number(slot.fields.duration), l.start, l.duration))
      return { slot, date, state: past ? 'past' : booked ? 'booked' : 'open' }
    })
    items.sort((a, b) => a.slot.fields.time.localeCompare(b.slot.fields.time) ||
      a.slot.staffId!.localeCompare(b.slot.staffId!))
    return { date, items }
  })
}

