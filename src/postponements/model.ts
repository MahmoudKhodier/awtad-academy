import type { Academy, Actor, Entry, Lesson, Mutation, T } from '../core/types.ts'
import { clockAt, plusDays, uid } from '../core/time.ts'
import { lessonLocked, overlap } from '../office/rules.ts'
import { expired, reserved } from '../requests/booking.ts'
import { cairoInstant } from '../requests/cairo.ts'

export type Action = 'postpone' | 'makeup'
export type Follow = 'tomorrow' | 'reviewed' | 'reopen'

// A lesson can contain 300 IDs up to 120 characters each. Entry fields allow
// 8000 characters, so keep the frozen roster in at most five JSON arrays.
function rosterFields(ids: string[]) {
  const fields: Entry['fields'] = {}
  for (let i = 0; i < ids.length; i += 60)
    fields[i ? 'students' + i / 60 : 'students'] = JSON.stringify(ids.slice(i, i + 60))
  return fields
}

export function participants(entry: Entry): string[] {
  try {
    const ids: string[] = []
    for (const key of ['students', 'students1', 'students2', 'students3', 'students4']) {
      if (!entry.fields[key]) break
      const part: unknown = JSON.parse(entry.fields[key])
      if (!Array.isArray(part) || !part.length || !part.every(s => typeof s === 'string' && s)) return []
      ids.push(...part)
    }
    return ids
  } catch { return [] }
}

export function eventFields(action: Action, source: Lesson, lesson: Lesson, reason: string, emergency: boolean) {
  return {
    action, sourceId: source.id, lessonId: lesson.id, reason: reason.trim(), emergency: emergency ? '1' : '0',
    fromDate: source.date, fromTime: source.time, fromMinutes: String(source.duration),
    date: lesson.date, time: lesson.time, minutes: String(lesson.duration),
    ...rosterFields(lesson.studentIds),
  }
}

export function replacementChanges(action: Action, source: Lesson, lesson: Lesson, reason: string,
  emergency: boolean, now = new Date()): Mutation[] {
  const entry: Entry = {
    id: uid('postponement'), kind: 'postponement', authorId: source.teacherId, staffId: source.teacherId,
    createdAt: now.toISOString(), fields: eventFields(action, source, lesson, reason, emergency),
  }
  return [{ collection: 'lessons', record: lesson }, { collection: 'entries', record: entry }]
}

// Also apply scope to a full offline demo snapshot. Never trim a group to
// make it visible, including when someone has since moved to another branch.
export function visibleTo(actor: Actor, entry: Entry, data: Academy) {
  if (entry.kind !== 'postponement' || !entry.staffId || entry.authorId !== entry.staffId ||
      entry.recipientId !== undefined || entry.studentId !== undefined) return false
  const teacher = actor.role === 'teacher'
  if (teacher ? actor.id !== entry.staffId : actor.role !== 'manager' && actor.role !== 'coordinator') return false
  const ids = participants(entry)
  if (!ids.length) return false
  if (!teacher && actor.branchScope === undefined) return true
  const source = data.lessons.find(l => l.id === entry.fields.sourceId)
  const lesson = data.lessons.find(l => l.id === entry.fields.lessonId)
  if (!source || !lesson || (teacher && (source.teacherId !== actor.id || lesson.teacherId !== actor.id))) return false
  const allowed = new Set(actor.studentIds)
  const local = new Set(data.students.filter(s => allowed.has(s.id) &&
    (teacher ? s.teacherId === actor.id : s.branch === actor.branchScope)).map(s => s.id))
  return [...ids, ...source.studentIds, ...lesson.studentIds].every(id => local.has(id))
}

export function makeupExists(data: Academy, sourceId: string, studentIds: string[], except?: string) {
  return data.entries.some(e => e.kind === 'postponement' && e.id !== except &&
    e.fields.action === 'makeup' && e.fields.sourceId === sourceId &&
    participants(e).some(id => studentIds.includes(id)) &&
    data.lessons.some(l => l.id === e.fields.lessonId && l.status !== 'cancelled'))
}

function makeupConflict(data: Academy, sourceId: string, ids: string[], t: T, except?: string) {
  if (makeupExists(data, sourceId, ids, except) ||
      data.tickets.some(r => r.kind === 'makeup' && r.lessonId === sourceId && ids.includes(r.studentId) &&
        (r.status === 'pending' || r.status === 'approved')))
    return t('يوجد تعويض أو طلب تعويض لأحد الطلاب. راجع الإدارة أو عدّل الاختيار.',
      'A student already has a makeup or request. Check with the office or change the selection.')
}

// Restoring a cancellation must not revive a second booking after a replacement.
export function restoreError(data: Academy, lesson: Lesson, t: T) {
  if (lesson.status === 'cancelled') return
  const event = data.entries.find(e => e.kind === 'postponement' && e.fields.action === 'makeup' &&
    e.fields.lessonId === lesson.id)
  if (event) return makeupConflict(data, event.fields.sourceId, participants(event), t, event.id)
}

export function replacementError(data: Academy, action: Action, source: Lesson, lesson: Lesson,
  reason: string, t: T, now = Date.now(), except?: string) {
  if (!reason.trim() || reason.trim().length > 500) return t('اكتب السبب في ٥٠٠ حرف أو أقل.', 'Give a reason in up to 500 characters.')
  if (lesson.status !== 'scheduled' || lesson.teacherId !== source.teacherId || lesson.activity !== source.activity ||
      !lesson.studentIds.length || lesson.studentIds.some(id => !source.studentIds.includes(id)))
    return t('راجع المعلم والنشاط وطلاب الحصة الأصلية.', 'Check the original teacher, activity and students.')
  if (action === 'postpone' && (source.id !== lesson.id || lessonLocked(data, source) ||
      source.studentIds.some(id => !lesson.studentIds.includes(id))))
    return t('يمكن تأجيل الحصة المجدولة بكل طلابها قبل تسجيل الحضور فقط.', 'Postpone the full scheduled group before recording attendance.')
  if (lesson.date + lesson.time <= source.date + source.time || (cairoInstant(lesson.date, lesson.time) ?? 0) <= now)
    return t('اختر موعدًا قادمًا بعد الحصة الأصلية بتوقيت القاهرة.', 'Choose a future Cairo time after the original lesson.')
  if (action === 'makeup') {
    const conflict = makeupConflict(data, source.id, lesson.studentIds, t, except)
    if (conflict) return conflict
  }
  if (reserved(data, now).some(l => (action === 'postpone' && l.id === lesson.id) || overlap(l, lesson)) ||
      (action === 'postpone' && data.tickets.some(r => r.kind === 'change' && r.lessonId === source.id &&
        r.status === 'pending' && !expired(r, data.entries, now))))
    return t('الموعد محجوز أو له طلب تغيير. راجع الإدارة أو اختر موعدًا آخر.',
      'There is a reservation or pending change. Check with the office or choose another time.')
}

export function followUp(entry: Entry, choice: Follow, actor: Actor, now = new Date()): Entry {
  const day = clockAt(now).date
  return { ...entry, updatedAt: now.toISOString(), fields: { ...entry.fields,
    follow: choice, followBy: actor.id, followDate: day, due: choice === 'tomorrow' ? plusDays(day, 1) : day,
  } }
}

export const dueDay = (e: Entry) => e.fields.due || clockAt(new Date(e.createdAt)).date
export const reviewed = (e: Entry) => e.fields.follow === 'reviewed'
export function byPriority(a: Entry, b: Entry) {
  return Number(reviewed(a)) - Number(reviewed(b)) || dueDay(a).localeCompare(dueDay(b)) ||
    b.fields.emergency.localeCompare(a.fields.emergency) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)
}
export function changeLabel(e: Entry, t: T) {
  if (e.fields.action === 'makeup') return t('حصة تعويضية', 'Makeup class')
  return e.fields.emergency === '1' ? t('تأجيل اضطراري', 'Emergency postponement') : t('تأجيل', 'Postponement')
}
export function followLabel(e: Entry, day: string, t: T) {
  if (reviewed(e)) return t('تمت المراجعة', 'Reviewed')
  const due = dueDay(e)
  if (due < day) return t('متابعة متأخرة', 'Overdue follow-up')
  if (due === day) return t('للمتابعة اليوم', 'Due today')
  return due === plusDays(day, 1) ? t('للمتابعة غدًا', 'Due tomorrow') : t('للمتابعة لاحقًا', 'Follow up later')
}
