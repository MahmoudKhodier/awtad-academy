import { clockAt, minuteOfDay } from '../core/time'
import type { Academy, Person, WorkEntry } from '../core/types'
import { byTime, saveWork, validDay, validTime, type Context, type Result } from './rules'

// WorkEntry is shared with the teacher workspace. Keep its title readable to other
// clients and distinguish daily reports by the generated ID prefix, not translated text.
export const isReport = (w:WorkEntry) => w.id.startsWith('daily-')
export function reportHours(w:WorkEntry) {
  const match = isReport(w) && w.title.match(/(\d\d:\d\d) – (\d\d:\d\d)$/)
  if (!match || !validTime(match[1]) || !validTime(match[2])) return
  return {start:match[1],end:match[2],minutes:minuteOfDay(match[2])-minuteOfDay(match[1])}
}
export const lateReport = (w:WorkEntry) => isReport(w) && clockAt(new Date(w.createdAt)).date > w.date
export function dayReport(ctx:Context,date:string,start:string,end:string,body:string,id:string,now:Date):Result {
  const {actor,t,data} = ctx
  if (!validDay(date) || date > clockAt(now).date) return t('اختر اليوم أو يومًا سابقًا.', 'Choose today or an earlier date.')
  if (!validTime(start) || !validTime(end) || end <= start) return t('أدخل وقت البداية ثم وقت نهاية لاحقًا في نفس اليوم.', 'Enter a start and a later end time on the same day.')
  if (!body.trim()) return t('اكتب ما أنجزته خلال اليوم.', 'Describe the work you completed.')
  if (data.work.some(w => w.staffId === actor.id && w.date === date && isReport(w))) return t('يوجد تقرير لهذا اليوم بالفعل.', 'A report is already on file for this day.')
  if (!id.startsWith('daily-') || data.work.some(w => w.id === id)) return t('تعذّر إنشاء التقرير. حاول مرة أخرى.', 'Could not create the report. Try again.')
  return saveWork(ctx,{id,staffId:actor.id,date,title:t('تقرير يومي','Daily report')+' · '+start+' – '+end,
    body,createdAt:now.toISOString(),completed:true})
}

export const orderWork = (a:WorkEntry,b:WorkEntry) =>
  Number(a.completed)-Number(b.completed) || a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt)

// A queue link may target a task past the first page. Once completed, let
// the next open task take its place. The caller supplies only this day's work.
export function focusTask(tasks:WorkEntry[],id?:string) {
  const selected = id && tasks.find(task => task.id===id && !task.completed)
  return selected ? [selected,...tasks.filter(task=>task!==selected)] : tasks
}

export function taskFor(data:Academy,staffId:string,id?:string) {
  return id ? data.work.find(w => w.id===id && w.staffId===staffId && !isReport(w)) : undefined
}

export function workFor(data:Academy,id:string,date:string) {
  const entries = data.work.filter(w => w.staffId === id && w.date === date)
  const tasks = entries.filter(w => !isReport(w)).sort(orderWork)
  const completed = tasks.filter(w => w.completed).length
  const report = entries.find(isReport)
  return {tasks,completed,remaining:tasks.length-completed,report}
}

export function staffStats(data:Academy,staff:Person,date:string) {
  const {tasks,completed,remaining,report} = workFor(data,staff.id,date)
  const lessons = data.lessons.filter(l => l.date === date && l.teacherId === staff.id && l.status !== 'cancelled').sort(byTime)
  const students = data.students.filter(s => s.teacherId === staff.id)
  const ids = new Set(lessons.map(l=>l.id))
  const published = data.evaluations.filter(e => e.teacherId === staff.id && e.published && ids.has(e.lessonId)).length
  const expected = lessons.reduce((sum,l) => sum+l.studentIds.length,0)
  const handled = data.tickets.filter(ticket => ticket.handledBy === staff.id && ticket.handledAt && clockAt(new Date(ticket.handledAt)).date === date)
  return {tasks,completed,remaining,report,lessons,students,published,expected,handled}
}

export function dailyStats(data:Academy,date:string) {
  const lessons = data.lessons.filter(l => l.date === date && l.status !== 'cancelled')
  const ids = new Set(lessons.map(l=>l.id))
  const evaluations = data.evaluations.filter(e => ids.has(e.lessonId))
  const coordinators = data.people.filter(s => s.active && s.role === 'coordinator')
  const work = data.work.filter(w=>w.date===date)
  const reported = new Set(work.filter(isReport).map(w=>w.staffId))
  const reports = coordinators.filter(s => reported.has(s.id))
  const tasks = work.filter(w => !isReport(w))
  return {
    lessons:lessons.length,complete:lessons.filter(l => l.status === 'complete').length,
    present:evaluations.filter(e => e.attendance === 'present' || e.attendance === 'late').length,
    absent:evaluations.filter(e => e.attendance === 'absent').length,
    excused:evaluations.filter(e => e.attendance === 'excused').length,
    total:lessons.reduce((sum,l) => sum+l.studentIds.length,0),published:evaluations.filter(e => e.published).length,
    reports:reports.length,coordinators:coordinators.length,tasks:tasks.length,completed:tasks.filter(w => w.completed).length,
  }
}
