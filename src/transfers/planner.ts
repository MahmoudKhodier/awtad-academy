import type { Academy, Entry, Lesson, Student } from '../core/types'
import { clockAt, isoOrder, minuteOfDay, parseDate, plusDays, weekday } from '../core/time.ts'
import { validSlot, validTime } from '../faculty/calendar.ts'
import { heldLesson, lessonEnd } from '../core/lessonTime.ts'
import { overlap, reserved, requiresReview } from '../requests/booking.ts'
import { claims, readMoves } from './claims.ts'
export { readMoves } from './claims.ts'
import { cairoInstant } from '../requests/cairo.ts'

export type Move = { lesson:Lesson; time:string }
export type Choice = { id:string; moves:Move[]; minutes:number; shifted:number }
export type Reason = 'future'|'none'|'group'|'limit'|'review'|'unavailable'|'late'|'changed'|'approval'
export type Search = { choices:Choice[]; issue?:Reason }
const clock = (m:number) => [Math.floor(m/60),m%60].map(n=>String(n).padStart(2,'0')).join(':')
const minute = (l:Lesson) => Date.parse(l.date)/60000+minuteOfDay(l.time)
const byDate = (a:Lesson,b:Lesson) => isoOrder(a,b) || a.id.localeCompare(b.id)
type Path = {start:number; end:number; cost:number; prev?:Path}

// For several lessons on the same day, choosing the nearest opening for the
// first lesson can strand the second. Keep the cheapest compatible prefix
// for every possible start, in lesson order, without rounding wall times.
function fit(day:Lesson[], slots:Entry[], busy:Lesson[], pinned?:Map<string,string>) {
  const date=day[0].date
  const windows=slots.filter(e=>e.fields.day===String(weekday(date)))
  if (!windows.length) return
  const midnight=Date.parse(date)/60000
  const occupied=new Uint8Array(1440)
  for (const b of busy) {
    const start=minute(b)-midnight
    // Converting to Cairo time is slow. Only the day before and this day can matter.
    if (start>=1440 || start<=-1440) continue
    const end=lessonEnd(b)
    // When the clock changes, a class that runs past midnight ends at another wall time.
    const after=Number.isFinite(end) ? clockAt(new Date(end)) : undefined
    const stop=after ? Date.parse(after.date)/60000+minuteOfDay(after.time)-midnight : start+b.duration
    if (start<1440 && stop>0) occupied.fill(1,Math.max(0,start),Math.min(1440,stop))
  }
  const free=new Uint16Array(1441)
  for (let i=1439;i>=0;i--) if (!occupied[i]) free[i]=free[i+1]+1
  let paths:Path[]=[]
  for (const l of day) {
    const allowed=new Uint8Array(1440)
    for (const {fields:f} of windows) {
      const start=minuteOfDay(f.time)
      if (+f.duration>=l.duration) allowed.fill(1,start,start+Number(f.duration)-l.duration+1)
    }
    const original=minuteOfDay(l.time)
    const next:Path[]=[]
    let index=0, best:Path|undefined
    const target=pinned?.get(l.id)
    if (pinned && (!target || !validTime(target))) return
    for (let i=target ? minuteOfDay(target) : 0;i<1440;i++) {
      if (target && i!==minuteOfDay(target)) break
      if (!allowed[i] || free[i]<l.duration) continue
      while (index<paths.length && paths[index].end<=i) {
        const path=paths[index++]
        if (!best || path.cost<best.cost) best=path
      }
      if (paths.length && !best) continue
      next.push({start:i,end:i+l.duration,cost:(best?.cost??0)+Math.abs(i-original),prev:best})
    }
    if (!next.length) return
    paths=next
  }
  let path:Path|undefined=paths.reduce((a,b)=>a.cost<=b.cost?a:b)
  const moves:Move[]=[]
  while (path) {
    const lesson=day[day.length-moves.length-1]
    const time=clock(path.start)
    if (cairoInstant(date,time)===undefined) return
    moves.push({lesson,time})
    path=path.prev
  }
  return moves.reverse()
}

/** Group classes already held that the teacher still has to finish, for the other pupils.
 * A teacher loses the whole class once one pupil leaves, so that comes first. A class
 * the teacher has already lost cannot be finished by waiting. */
export function strandedClasses(data:Academy,student:Student,now:number=Date.now()) {
  const roster=new Set(data.students.filter(s=>s.teacherId===student.teacherId).map(s=>s.id))
  return data.lessons.filter(l=>l.teacherId===student.teacherId && l.studentIds.length>1 && l.studentIds.includes(student.id) &&
    heldLesson(l,now) && l.studentIds.every(id=>roster.has(id)) && (l.status==='scheduled' || l.studentIds.some(id=>id!==student.id &&
      !data.evaluations.some(e=>e.lessonId===l.id && e.studentId===id && e.published))))
}
export function search(data:Academy,student:Student,effective:string,now:Date,plan?:Entry):Search {
  const fail=(issue:Reason):Search=>({choices:[],issue})
  if (!parseDate(effective) || (!plan && effective<=clockAt(now).date)) return fail('future')
  const own=data.lessons.filter(l=>l.status==='scheduled' && l.studentIds.includes(student.id))
  const source=own.filter(l=>l.date>=effective).sort(byDate)
  if (!source.length) return fail('none')
  if (source.some(l=>l.studentIds.length!==1)) return fail('group')
  if (source.length>498) return fail('limit')
  if (source.some(l=>l.teacherId!==student.teacherId || requiresReview(data,l,student.id)) ||
    data.tickets.some(t=>t.studentId===student.id && t.status==='pending' &&
      ['change','makeup','pause','withdraw'].includes(t.kind))) return fail('review')
  if (source.some(l=>(cairoInstant(l.date,l.time)??0)<=now.getTime()) ||
    own.some(l=>l.date<effective && minute(l)+l.duration>Date.parse(effective)/60000)) return fail('late')
  const days=new Map<string,Lesson[]>()
  for (const l of source) {
    const list=days.get(l.date)??[]
    list.push(l)
    days.set(l.date,list)
  }
  const ids=new Set(source.map(l=>l.id))
  const others=data.lessons.filter(l=>l.status!=='cancelled' && !ids.has(l.id)).concat(reserved(data,now.getTime()))
  // Other scheduled transfers already claim their reviewed openings. They
  // are not lessons yet. At execution the earlier plan runs first and the
  // next one sees its actual lessons in the updated academy.
  if (!plan) others.push(...claims(data,student.id))
  const slots=data.entries.filter(e=>e.kind==='slot' && !e.studentId && !e.recipientId &&
    e.fields.active==='1' && validSlot(e.fields))
  const near=new Set([...days.keys()].flatMap(date=>[-1,0,1].map(n=>plusDays(date,n))))
  const choices:Choice[]=[]
  const pinned=plan ? new Map(readMoves(plan).map(m=>[m.id,m.time])) : undefined
  for (const person of data.people) {
    const id=person.id
    if (!person.active || person.role!=='teacher' || id===student.teacherId || (plan && plan.staffId!==id)) continue
    const published=slots.filter(e=>e.staffId===id)
    if (!published.length) continue
    const busy=others.filter(l=>near.has(l.date) && (l.teacherId===id || l.studentIds.includes(student.id)))
    const moves:Move[]=[]
    for (const day of days.values()) {
      const found=fit(day,published,busy,pinned)
      if (!found) break
      moves.push(...found)
    }
    if (moves.length!==source.length) continue
    // Compare real instants once more, including neighbouring days.
    if (moves.some(({lesson,time})=>busy.some(b=>Math.abs(Date.parse(b.date)-Date.parse(lesson.date))<=86400000 &&
      overlap({...lesson,time,teacherId:id},b)))) continue
    if (moves.some(({lesson,time})=>(cairoInstant(lesson.date,time)??0)<=now.getTime())) continue
    choices.push({id,moves,minutes:moves.reduce((n,m)=>n+Math.abs(minuteOfDay(m.time)-minuteOfDay(m.lesson.time)),0),
      shifted:moves.filter(m=>m.time!==m.lesson.time).length})
  }
  if (!choices.length) return fail('unavailable')
  return {choices:choices.sort((a,b)=>a.minutes-b.minutes || a.shifted-b.shifted || a.id.localeCompare(b.id))}
}

// Keep the approved preview, including source times and IDs. Never recalculate
// different target times at execution or copy old meeting credentials here.
export function planFields(student:Student,effective:string,choice:Choice) {
  const fields:Entry['fields']={from:student.teacherId,branch:student.branch,activity:student.activity,effective,status:'scheduled'}
  for (let i=0;i<choice.moves.length;i+=40)
    fields['lessons'+i/40]=JSON.stringify(choice.moves.slice(i,i+40).map(({lesson:l,time})=>
      [l.id,l.date,l.time,l.duration,l.activity,time]))
  return fields
}
