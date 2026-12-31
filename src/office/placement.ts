import type { Academy, Lesson } from '../core/types'
import { normalize, plusDays, weekday } from '../core/time'
import { lessonClock, lessonStamp, lessonStart } from '../core/lessonTime'
import { reserved } from '../requests/booking'
import { claims } from '../transfers/claims'
import { validSlot } from '../faculty/calendar'
import { scope } from '../faculty/model'
import { minutes, openings, type Slot } from './availability'
import { byTime, officeRole, scheduleChanges, validDay, validTime, weeklyLessons, type Context, type Result } from './rules'

export type TimeWindow = { date:string; from:string; to:string }
export type OpeningSearch = {
  mode:'one'|'two'|'week'
  first:TimeWindow
  second:TimeWindow
  duration:string
  query:string
  gender:''|'male'|'female'
  days:string[]
}
export type TeacherTimes = { id:string; days:{date:string; slots:Slot[]}[] }
export type Proposal = Slot & { entryId?:string }
type SearchResult = {teachers:TeacherTimes[]; days:{date:string; count:number}[]; error?:string}
type Now = {date:string;time:string;stamp?:number}

export function initialSearch(date:string):OpeningSearch {
  const first = {date,from:'08:00',to:'22:00'}
  return {mode:'one',first,second:{...first,date:plusDays(date,1)},duration:'30',query:'',gender:'',days:[]}
}

function office({data,actor}:Context) {
  return officeRole(actor) && data.people.some(p => p.id === actor.id && p.active && p.role === actor.role)
}

const future = (s:Slot,now:Now) => lessonStart(s)>lessonStamp(now)

// Suggestions must respect confirmed reservations even before an actual
// lesson appears. Keep the shared booking policy responsible for expiry.
export function officeCalendar(data:Academy,now=Date.now(),exceptTicket?:string) {
  const holds = [...reserved(data,now,false,exceptTicket),...claims(data)]
  const entries = data.entries.filter(e => e.kind==='slot' && !e.studentId && !e.recipientId && validSlot(e.fields))
  return {...data,entries,lessons:holds.length ? [...data.lessons,...holds] : data.lessons}
}

// Include previous-night lessons still in progress, even outside the opening search filters.
export function scheduleOn(lessons:Lesson[],dates:string[]) {
  const selected = new Set(dates.filter(validDay))
  return lessons.filter(l => selected.has(l.date) || (minutes(l.time)+l.duration > 1440 &&
    validDay(l.date) && selected.has(plusDays(l.date,1)))).sort(byTime)
}

// Keep times grouped by teacher and date. A pair of long windows never needs a cross product.
export function findPlacements(ctx:Context,search:OpeningSearch,now:Now=lessonClock()):SearchResult {
  const {data,t,actor} = ctx
  const {mode,first,second,gender,query} = search
  const fail = (error:string):SearchResult => ({teachers:[],days:[],error})
  if (!office(ctx)) return fail(t('لا يمكنك عرض هذا الجدول.','You cannot view this schedule.'))
  const duration = Number(search.duration)
  if (!/^\d{1,3}$/.test(search.duration) || duration < 1 || duration > 720)
    return fail(t('أدخل مدة من 1 إلى 720 دقيقة.','Enter a duration from 1 to 720 minutes.'))
  const windows = mode === 'two' ? [first,second] : [first]
  for (const w of windows) {
    if (!validDay(w.date)) return fail(t('اكتب التاريخ مثل 2027-01-31.','Enter a date such as 2027-01-31.'))
    if (!validTime(w.from) || (!validTime(w.to) && w.to !== '24:00') || w.from >= w.to)
      return fail(t('اكتب الوقت مثل 17:30 واختر نهاية بعد البداية.','Use times like 17:30 with the end after the start.'))
    if (minutes(w.to)-minutes(w.from) < duration)
      return fail(t('الفترة أقصر من مدة الحصة. وسّع الفترة أو قلّل المدة.','The lesson does not fit. Widen the time window or shorten the lesson.'))
  }
  if (mode === 'two' && first.date === second.date) return fail(t('اختر تاريخين مختلفين.','Choose two different dates.'))
  if (mode === 'week') for (let i=1;i<7;i++) windows.push({...first,date:plusDays(first.date,i)})

  const calendar = officeCalendar(data,lessonStamp(now))
  const visible = scope({...data,lessons:scheduleOn(calendar.lessons,windows.map(w => w.date))},actor)
  const words = normalize(query).split(' ')
  // Faculty displays the newest profile, including an explicit "unspecified" choice.
  const genders = new Map<string,string>()
  for (const e of visible.entries) {
    if (e.kind === 'faculty' && e.staffId && !genders.has(e.staffId)) genders.set(e.staffId,e.fields.gender || '')
  }
  const allowed = new Set(visible.teachers.filter(teacher => {
    const names = normalize(teacher.name+' '+teacher.nameEn)
    return words.every(word => names.includes(word)) && (!gender || genders.get(teacher.id) === gender)
  }).map(teacher => teacher.id))
  const entries = visible.entries.filter(e => e.kind === 'slot' && !e.recipientId && e.staffId && allowed.has(e.staffId) && validSlot(e.fields))
  const available = {...data,entries,lessons:visible.lessons}
  const rows = new Map<string,TeacherTimes>()
  const required = mode === 'week' ? search.days : windows.map(w => w.date)
  const days = windows.map(({date,from,to}) => {
    const byTeacher = new Map<string,Slot[]>()
    for (const slot of openings(available,date,duration,undefined,from,to)) {
      if (!future(slot,now)) continue
      const times = byTeacher.get(slot.teacherId) ?? []
      times.push(slot)
      byTeacher.set(slot.teacherId,times)
    }
    if (!required.length || required.includes(date)) {
      for (const [id,slots] of byTeacher) {
        const teacher:TeacherTimes = rows.get(id) ?? {id,days:[]}
        teacher.days.push({date,slots})
        rows.set(id,teacher)
      }
    }
    return {date,count:byTeacher.size}
  })
  const teachers = [...rows.values()].filter(row => !required.length || row.days.length === required.length)
  return {days,teachers}
}

// Start at the chosen minute, including a clipped search boundary inside a longer published slot.
function stillAvailable(data:Academy,s:Proposal,now:Now) {
  if (!s.teacherId || !future(s,now)) return false
  const entries = data.entries.filter(e => e.kind === 'slot' && !e.studentId && !e.recipientId && e.staffId === s.teacherId &&
    validSlot(e.fields) && (!s.entryId || (e.id === s.entryId && e.fields.time === s.time && Number(e.fields.duration) === s.duration)))
  return openings({...data,entries},s.date,s.duration,s.teacherId,s.time).some(o => o.time === s.time)
}

export function facultyOpening(ctx:Context,id:string,date:string,now:Now=lessonClock()):Proposal|undefined {
  if (!office(ctx) || !validDay(date)) return
  const entry = ctx.data.entries.find(e => e.kind === 'slot' && e.id === id)
  if (!entry?.staffId || entry.fields.day !== String(weekday(date))) return
  const {time,duration} = entry.fields
  const slot = {entryId:id,id:entry.staffId+'@'+time,teacherId:entry.staffId,date,time,duration:Number(duration)}
  return stillAvailable(officeCalendar(ctx.data,lessonStamp(now)),slot,now) ? slot : undefined
}

export const sameTime = (a:Slot,b:Lesson) => a.teacherId === b.teacherId && a.date === b.date && a.time === b.time && a.duration === b.duration

export function placementChanges(ctx:Context,model:Lesson,picks:Proposal[],count:number,confirmed:boolean,newId:()=>string,now:Now=lessonClock()):Result {
  const {data,t} = ctx
  if (!office(ctx) || !confirmed || !picks.length)
    return t('راجع الطلاب والمواعيد قبل الحفظ.','Review the students and times before saving.')
  const multiple = picks.length > 1
  if (multiple && (count !== 1 || !sameTime(picks[0],model) || new Set(picks.map(s => s.date)).size !== picks.length ||
    picks.some(s => s.teacherId !== model.teacherId || s.duration !== model.duration)))
    return t('راجع تواريخ الحصص والمعلم والمدة.','Check the dates, teacher and duration.')
  if (validDay(model.date) && validTime(model.time) && !future(model,now))
    return t('فات الموعد المقترح. اختر وقتًا لاحقًا.','This time has passed. Choose a later time.')
  // A manually edited single time stays on the ordinary agreed-time path.
  if (multiple || sameTime(picks[0],model)) {
    const calendar = officeCalendar(data,lessonStamp(now))
    const dates = !multiple && Number.isInteger(count) && count>1 && count<=52 && validDay(model.date)
      ? Array.from({length:count},(_,i)=>({...picks[0],date:plusDays(model.date,7*i)})) : picks
    const lost = dates.find(s => !stillAvailable(calendar,s,now))
    if (lost) return t('لم يعد الموعد متاحًا في '+lost.date+'. راجع الجدول واختر وقتًا آخر.',
      'The time on '+lost.date+' is no longer available. Check the schedule and choose another.')
  }
  if (!multiple) return weeklyLessons(ctx,model,count,newId)
  const batch = picks.map(s => ({...model,id:newId(),date:s.date,time:s.time,studentIds:[...model.studentIds]}))
  if (batch.some(l => data.lessons.some(other => other.id === l.id)))
    return t('تغيّر الجدول. راجعه قبل الحفظ.','The schedule changed. Review it before saving.')
  return scheduleChanges(ctx,batch)
}
