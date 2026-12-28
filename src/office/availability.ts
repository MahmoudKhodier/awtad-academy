import type { Academy, Lesson } from '../core/types'
import { activeTeacher, overlap, validDay, validTime } from './rules'

export const minutes = (time:string) => Number(time.slice(0,2))*60 + Number(time.slice(3))
const clock = (n:number) => [Math.floor(n/60),n%60].map(x => String(x).padStart(2,'0')).join(':')
export type Slot = { id:string; teacherId:string; date:string; time:string; duration:number }

// Read the published weekly slots and subtract bookings on this specific date.
// Slot boundaries, search boundaries and ends of bookings are all valid start times.
export function openings(data:Academy,day:string,duration:number,teacherId?:string,from='00:00',to='24:00',except?:string):Slot[] {
  if (!validDay(day) || !Number.isInteger(duration) || duration <= 0 || duration > 720 ||
    !validTime(from) || (to !== '24:00' && !validTime(to)) || minutes(from) >= minutes(to)) return []
  const dayOfWeek = String(new Date(day).getUTCDay())
  const seen = new Map<string,Slot>()
  for (const row of data.entries) {
    const id = row.staffId
    if (row.kind !== 'slot' || !id || (teacherId && teacherId !== id) || !activeTeacher(data,id) ||
      row.fields.active !== '1' || row.fields.day !== dayOfWeek || !validTime(row.fields.time)) continue
    const start = minutes(row.fields.time)
    const length = Number(row.fields.duration)
    if (!Number.isInteger(length) || length <= 0 || length > 720 || start + length > 1440) continue
    const end = Math.min(start+length,minutes(to))
    const booked = data.lessons.filter(l => l.id !== except && l.teacherId === id && l.status !== 'cancelled' &&
      Math.abs(Date.parse(l.date)-Date.parse(day)) <= 86400000)
    let at = Math.max(start,minutes(from))
    while (at+duration <= end) {
      const time = clock(at)
      const candidate:Lesson = {id:'',studentIds:[],teacherId:id,activity:'online',date:day,time,duration,title:'',titleEn:'',status:'scheduled'}
      const busy = booked.find(l => overlap(l,candidate))
      if (busy) {
        at = Math.max(at+1,(Date.parse(busy.date)-Date.parse(day))/60000 + minutes(busy.time) + busy.duration)
      } else {
        const key = id+'@'+time
        seen.set(key,{id:key,teacherId:id,date:day,time,duration})
        at += duration
      }
    }
  }
  return [...seen.values()].sort((a,b) => a.time.localeCompare(b.time) || a.teacherId.localeCompare(b.teacherId))
}
