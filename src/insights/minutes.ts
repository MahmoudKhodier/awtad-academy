import { clockAt, digits, parseDate, today, uid } from '../core/time.ts'
import type { Academy, Actor, Entry, Mutation, ScreenProps } from '../core/types.ts'
import { activeOffice } from '../office/rules.ts'

export type MinutesDraft = { date:string; minutes:string; overtime:string; summary:string; branch?:string }
type Context = Pick<ScreenProps,'actor'|'data'|'t'>
const keys = ['date','minutes','overtime','summary','branch']

// A branch change must not bring descriptions of work for a previous branch with it.
export function visibleLog(actor:Actor, entry:Entry) {
  return entry.kind === 'workMinutes' && !!entry.staffId && entry.studentId === undefined &&
    entry.recipientId === undefined && (actor.role === 'manager' || (actor.role === 'coordinator' &&
      entry.staffId === actor.id && entry.fields.branch === actor.branchScope))
}

export function canEditLog(actor:Actor, entry:Entry) {
  return visibleLog(actor,entry) && (actor.role === 'manager' || entry.authorId === actor.id)
}

// This is a physical bound on time, not the academy's definition of overtime.
// Find the first minute of each Cairo date, including when midnight is
// skipped in spring or the preceding 23:00 hour is repeated in autumn.
const dayStarts = new Map<string,number>()
function startMinute(noon:number) {
  const day = new Date(noon).toISOString().slice(0,10)
  const cached = dayStarts.get(day)
  if (cached !== undefined) return cached
  let high = noon / 60000, low = high - 1440
  while (low < high) {
    const mid = Math.floor((high+low)/2)
    if (clockAt(new Date(mid*60000)).date < day) low = mid + 1
    else high = mid
  }
  if (dayStarts.size >= 256) dayStarts.clear()
  dayStarts.set(day,low)
  return low
}

function dayLength(date:Date) {
  return startMinute(date.getTime()+86400000) - startMinute(date.getTime())
}

function integer(value:string) { return /^(?:0|[1-9]\d{0,3})$/.test(value) }

export function minutesProblem(fields:Entry['fields'], day = today()) {
  const {date,minutes,overtime,summary,branch} = fields
  if (Object.keys(fields).some(k => !keys.includes(k)) ||
      (branch !== undefined && (!branch || branch.trim() !== branch || branch.length > 160 ||
        /[\u0000-\u001f\u007f]/.test(branch)))) return 'fields'
  const parsed = parseDate(date)
  if (!parsed || date > day) return 'date'
  if (!integer(minutes) || !integer(overtime) || Number(minutes) + Number(overtime) < 1) return 'minutes'
  if (Number(minutes) + Number(overtime) > dayLength(parsed)) return 'duration'
  if (!summary?.trim() || summary.length > 2000) return 'summary'
}

export function dailyProblem(data:Academy, entry:Entry) {
  const f = entry.fields
  const day = parseDate(f.date)
  if (!day) return 'date'
  let sum = Number(f.minutes) + Number(f.overtime)
  for (const other of data.entries) {
    if (other.kind !== 'workMinutes' || other.id === entry.id || other.staffId !== entry.staffId ||
        other.fields.date !== f.date) continue
    const row = other.fields
    if (row.branch === f.branch && row.minutes === f.minutes && row.overtime === f.overtime && row.summary?.trim() === f.summary.trim())
      return 'duplicate'
    sum += Number(row.minutes) + Number(row.overtime)
  }
  if (!Number.isFinite(sum) || sum > dayLength(day)) return 'duration'
}

export function newLog({actor,data,t}:Context, staffId:string, draft:MinutesDraft, old?:Entry, now=new Date()):Mutation[]|string {
  const denied = t('راجع الموظف وصلاحية تعديل هذا السجل.', 'Check the staff member and your access to this record.')
  if (!activeOffice(data,actor) || !data.people.some(s => s.id === staffId && s.active &&
      (s.role === 'coordinator' || s.role === 'manager'))) return denied
  if (old) {
    const current = data.entries.find(e => e.id === old.id)
    if (JSON.stringify(current) !== JSON.stringify(old))
      return t('تغيّر السجل. احتفظ بما كتبت وافتح آخر نسخة قبل التعديل.', 'The record changed. Keep your draft and reopen the latest version.')
    if (!canEditLog(actor,old) || old.staffId !== staffId || old.fields.branch !== draft.branch) return denied
  }
  const canonical = (value:string) => digits(value.trim()).replace(/^0+(?=\d)/,'')
  const fields:Entry['fields'] = {
    date:digits(draft.date.trim()),minutes:canonical(draft.minutes),overtime:canonical(draft.overtime),
    summary:draft.summary.trim(),...(draft.branch !== undefined && {branch:draft.branch})
  }
  const record:Entry = old ? {...old,fields,updatedAt:now.toISOString()} :
    {id:uid('minutes'),kind:'workMinutes',staffId,authorId:actor.id,createdAt:now.toISOString(),fields}
  if (!canEditLog(actor,record)) return denied
  switch (minutesProblem(fields,clockAt(now).date) || dailyProblem(data,record)) {
    case 'fields': return denied
    case 'date': return t('اختر اليوم أو يومًا سابقًا.', 'Choose today or an earlier date.')
    case 'minutes': return t('اكتب الدقائق بأعداد صحيحة، دقيقة واحدة على الأقل في المجموع.', 'Enter whole minutes, totalling at least one.')
    case 'duration': return t('المجموع يتجاوز طول اليوم. راجع بقية السجل.', 'Time exceeds the length of the day. Check the other entries.')
    case 'duplicate': return t('سُجّل هذا العمل من قبل. راجع السجل لتعديله.', 'This work was already logged. Edit the existing record.')
    case 'summary': return t('اكتب ما أنجزته في ٢٠٠٠ حرف على الأكثر.', 'Describe what was done in up to 2,000 characters.')
  }
  return [{collection:'entries',record}]
}

export function loggedTime(data:Academy, actor:Actor, start:string, end:string, staffId='') {
  const rows = data.entries.filter(e => visibleLog(actor,e) && (!staffId || e.staffId === staffId) &&
    e.fields.date >= start && e.fields.date <= end && !minutesProblem(e.fields,end))
    .sort((a,b) => b.fields.date.localeCompare(a.fields.date) || b.createdAt.localeCompare(a.createdAt))
  const regular = rows.reduce((n,e) => n + Number(e.fields.minutes),0)
  const overtime = rows.reduce((n,e) => n + Number(e.fields.overtime),0)
  return {rows,regular,overtime,total:regular+overtime}
}
