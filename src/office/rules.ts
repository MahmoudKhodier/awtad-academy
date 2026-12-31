import { onlineHold } from '../core/attendance'
import { bookingIssue, claimedBy, overlap } from '../requests/booking.ts'
import { destinationCheck, lessonLocked, seriesChoices } from '../requests/series.ts'
export { byTime, lessonLocked, seriesChoices } from '../requests/series.ts'
import { lessonStart } from '../core/lessonTime.ts'
export { overlap }
import type { Academy, Actor, Lesson, Mutation, Person, Registration, Student, Subscription, T, Ticket, WorkEntry } from '../core/types'
import { canonicalBranch } from '../core/branch'
import { digits, plusDays, today } from '../core/time'
import { canonicalCode, uniqueStudentByCode } from '../core/codes.ts'
import { activityPlan, activityWarning, subscriptionIssue } from '../billing/guards'
import { acceptsReceiptRequest } from '../requests/followUp'
import { withdrawalIssue } from '../requests/withdrawal'
import { reviewStop, stopIssue } from '../requests/stops'
import { makeupRosterChanged } from '../postponements/roster'
export { digits } from '../core/time'

export type Result = Mutation[] | string
export type Context = { actor:Actor; data:Academy; t:T }
export const officeRole = ({role}:Actor) => role === 'manager' || role === 'coordinator'
export const activeOffice = (data:Academy,actor:Actor) => officeRole(actor) &&
  data.people.some(s => s.id === actor.id && s.role === actor.role && s.active)
const denied = (t:T) => t('هذه المهمة غير متاحة لحسابك.', 'Your account cannot perform this task.')
const changed = (t:T) => t('تغيّر السجل. راجع أحدث البيانات قبل الحفظ.', 'This record changed. Check the latest details before saving.')

export const validDay = (s:string) => /^\d{4}-\d\d-\d\d$/.test(s) && Number.isFinite(Date.parse(s)) &&
  new Date(s).toISOString().slice(0, 10) === s
export const validTime = (s:string) => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(s)
const validEmail = (s:string) => s.length <= 254 && /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/u.test(s)
const validPhone = (s:string) => s.length <= 32 && /^\+?[0-9 ()-]+$/.test(digits(s)) &&
  /^[0-9]{7,16}$/.test(digits(s).replace(/[+ ()-]/g, ''))
const integer = (n:number, min:number,max:number) => Number.isInteger(n) && n >= min && n <= max
export const activeTeacher = (data:Academy,id:string) => data.people.some(p => p.id === id && p.active && p.role === 'teacher')

export function validMeeting(value?:string) {
  if (!value) return true
  // Check the complete authority directly so native and web agree on credentials and ports.
  return value.length <= 2048 && !/[\\\s\x00-\x1f\x7f\u202a-\u202e]/.test(value) &&
    /^https:\/\/(?:meet\.google\.com|teams\.(?:microsoft|live)\.com|(?:[a-z0-9-]+\.)*zoom\.(?:us|com))(?::443)?(?:[/?#]|$)/i.test(value)
}

export function saveWork({actor,t,data}:Context, item:WorkEntry):Result {
  const original = data.work.find(w => w.id === item.id)
  if (!officeRole(actor) || (actor.role !== 'manager' && (item.staffId !== actor.id || (original && original.staffId !== actor.id)))) return denied(t)
  if (!data.people.some(p => p.id === item.staffId && p.active)) return t('اختر موظفًا نشطًا.', 'Choose an active staff member.')
  if (!item.title.trim()) return t('اكتب عنوان المهمة أو التقرير.', 'Enter a task or report title.')
  if (!validDay(item.date)) return t('اكتب تاريخًا صحيحًا مثل 2027-01-31.', 'Enter a valid date such as 2027-01-31.')
  return [{collection:'work',record:{...item,title:item.title.trim(),body:item.body.trim()}}]
}

export function savePerson({actor,data,t}:Context, person:Person):Result {
  if (actor.role !== 'manager') return denied(t)
  const original = data.people.find(p => p.id === person.id)
  if (original && original.role !== person.role) return t('لا يمكن تغيير وظيفة هذا السجل.', 'This staff record cannot change roles.')
  if (actor.id === person.id && !person.active) return t('لا يمكنك إيقاف حسابك.', 'You cannot deactivate yourself.')
  if (!person.name.trim()) return t('أدخل اسم الموظف.', 'Enter a staff name.')
  if (!person.active && original?.active) {
    if (data.students.some(s => s.teacherId === person.id) || data.lessons.some(l => l.teacherId === person.id && l.status === 'scheduled'))
      return t('انقل الطلاب والحصص المجدولة إلى معلم آخر أولاً.', 'Reassign this teacher’s students and scheduled lessons first.')
    if (data.work.some(w => w.staffId === person.id && !w.completed))
      return t('اطلب من الموظف إكمال المهام المفتوحة أولاً.', 'Ask this staff member to finish open tasks first.')
  }
  return [{collection:'people',record:{...person,name:person.name.trim(),nameEn:person.nameEn.trim()}}]
}

export type PauseOnMove = {termId:string; revision:number}
export function saveStudent({data,t,actor}:Context, draft:Student, transferLink='', pause?:PauseOnMove):Result {
  if (!officeRole(actor)) return denied(t)
  const original = data.students.find(s => s.id === draft.id)
  const student = {...draft,name:draft.name.trim(),nameEn:draft.nameEn.trim(),code:draft.code.trim(),email:draft.email.trim(),branch:canonicalBranch(draft.branch)}
  if (original && (original.email !== student.email || original.code !== student.code))
    return t('تغيير البريد يحتاج إلى طلب مُراجع. لا يمكن تعديل الرمز.', 'Email changes require a reviewed request. The code cannot change.')
  if (!student.name || student.name.length > 160) return t('أدخل اسم الطالب.', 'Enter a student name.')
  const key = canonicalCode(student.code)
  if (!student.code || /\s/.test(student.code) || student.code.length > 96 ||
    (!original && data.students.some(s => canonicalCode(s.code) === key)))
    return t('اختر رمز طالب فريدًا دون مسافات.', 'Choose a unique student code with no spaces.')
  if (student.email && !validEmail(student.email)) return t('أدخل بريدًا صحيحًا.', 'Enter a valid email address.')
  if (student.phone && !validPhone(student.phone)) return t('أدخل رقم هاتف من 7 إلى 16 رقمًا.', 'Enter a phone number with 7 to 16 digits.')
  if (student.age !== undefined && !integer(student.age,1,120)) return t('أدخل العمر من 1 إلى 120.', 'Enter an age from 1 to 120.')
  if (!activeTeacher(data,student.teacherId)) return t('اختر معلمًا نشطًا.', 'Choose an active teacher.')
  const changes:Mutation[] = [{collection:'students',record:student}]
  const open=activityPlan(data,student)
  if (pause && (pause.revision!==data.revision || pause.termId!==open?.term.id)) return changed(t)
  if (open) {
    if (!pause) return activityWarning(t)
    changes.push({collection:'subscriptions',record:{...open.term,status:'paused'}})
  }
  if (original && original.teacherId !== student.teacherId) {
    const lessons = data.lessons.filter(l => l.status === 'scheduled' && l.studentIds.includes(student.id))
    if (lessons.some(l => l.studentIds.length > 1))
      return t('افصل الطالب من المجموعات المجدولة قبل تغيير المعلم.', 'Remove the student from scheduled groups before reassigning them.')
    if (lessons.length+changes.length > 500) return t('عدد الحصص كبير. راجع الجدول أولاً.', 'Too many lessons to move. Review the schedule first.')
    if (lessons.length) {
      const updated = {...data,students:data.students.map(s => s.id === student.id ? student : s)}
      const result = scheduleChanges({actor,data:updated,t},lessons.map(l => {
        const {meetingUrl,browserUrl,meetingId,...rest} = l
        return {...rest,teacherId:student.teacherId,...(transferLink && l.activity === 'online' ? {meetingUrl:transferLink.trim()} : {})}
      }))
      if (typeof result === 'string') return result
      changes.push(...result)
    }
  }
  return changes
}

export function processIntake(ctx:Context, id:string, status:'contacted'|'declined'|'accepted', response:string, student?:Student):Result {
  const {actor,data,t} = ctx
  if (!activeOffice(data,actor)) return denied(t)
  const original = data.registrations.find(r => r.id === id)
  if (!original || original.acceptedStudentId !== undefined || !['pending','contacted'].includes(original.status)) return changed(t)
  if (actor.branchScope !== undefined && actor.branchScope !== original.branch) return denied(t)
  if (!response.trim() && status !== 'accepted') return t('دوّن نتيجة التواصل أو سبب الرفض.', 'Record the contact outcome or the reason for declining.')
  const record:Registration = {...original,status,response:response.trim()}
  const changes:Mutation[] = [{collection:'registrations',record}]
  if (status === 'accepted') {
    if (!student?.id || data.students.some(s => s.id === student.id) || student.activity !== original.activity ||
      student.branch !== original.branch || student.name !== original.name || student.email !== original.email ||
      student.level !== original.level || (student.phone !== undefined && student.phone !== original.phone) ||
      (student.age !== undefined && student.age !== original.age)) return changed(t)
    const add = saveStudent(ctx,student)
    if (typeof add === 'string') return add
    record.assignedTeacher = student.teacherId
    // The office form copies both fields. Older, partial profiles remain unlinked.
    if (student.phone !== undefined && student.age !== undefined) record.acceptedStudentId = student.id
    // Preserve the exact submitted spelling required by the registration association.
    changes.push({collection:'students',record:{...student,code:student.code.trim()}})
  }
  return changes
}

export function saveSubscription({actor,data,t}:Context, subscription:Subscription, day=today()):Result {
  if (!officeRole(actor)) return denied(t)
  const {studentId,activity,start,end,sessions,id,status} = subscription
  const previous = data.subscriptions.find(s => s.id === id)
  if (!data.students.some(s => s.id === studentId) || (previous && previous.studentId !== studentId)) return changed(t)
  if (!validDay(start) || !validDay(end) || start > end)
    return t('تحقق من تاريخي البداية والنهاية وترتيبهما.', 'Use valid dates with the end on or after the start.')
  if (!integer(sessions,0,10000)) return t('أدخل عدد حصص من 0 إلى 10000.', 'Enter a session count from 0 to 10000.')
  const issue=subscriptionIssue(data,subscription,day,t)
  if (issue) return issue
  if (status !== 'expired' && data.subscriptions.some(s => s.id !== id && s.studentId === studentId &&
    s.activity === activity && s.status !== 'expired' && start <= s.end && end >= s.start))
    return t('تتداخل المدة مع اشتراك آخر في البرنامج نفسه. راجع التواريخ.', 'This term overlaps another subscription for this program. Check the dates.')
  return [{collection:'subscriptions',record:subscription}]
}

// A batch may replace an existing group occurrence and schedule one student separately.
// Validate against the resulting timetable, including other entries in this batch.
export function retainSeason(existing:Lesson|undefined,lesson:Lesson):Lesson {
  if(existing?.season==='ramadan' && existing.date===lesson.date && existing.teacherId===lesson.teacherId &&
    lesson.activity==='online' && existing.duration===lesson.duration && lesson.status!=='cancelled')
    return {...lesson,season:existing.season}
  if(!lesson.season)return lesson
  const {season,...rest}=lesson
  return rest
}

export function scheduleChanges({data,t,actor}:Context, batch:Lesson[]):Result {
  if (!officeRole(actor)) return denied(t)
  const ids = new Set(batch.map(l => l.id))
  if (!batch.length || ids.size !== batch.length) return changed(t)
  const others = data.lessons.filter(l => !ids.has(l.id))
  for (const lesson of batch) {
    const existing = data.lessons.find(l => l.id === lesson.id)
    if (existing && lessonLocked(data,existing)) return t('بدأ تسجيل الحضور أو أُغلقت الحصة. لا يمكن تعديلها.', 'Attendance has started or the lesson is closed. You cannot edit it.')
    if (lesson.status === 'cancelled' && existing) {
      if (!lesson.note?.trim()) return t('اكتب سبب الإلغاء.', 'Enter a cancellation reason.')
      if (lesson.note.length > 4000) return t('اختصر سبب الإلغاء حتى يتسع مع ملاحظات الحصة.', 'Shorten the reason to fit alongside the existing notes.')
      continue
    }
    if (lesson.status !== 'scheduled') return changed(t)
    if (!lesson.title.trim()) return t('اكتب عنوان الحصة.', 'Enter a lesson title.')
    if (!activeTeacher(data,lesson.teacherId)) return t('اختر معلمًا نشطًا.', 'Choose an active teacher.')
    if (!integer(lesson.studentIds.length,1,300) || new Set(lesson.studentIds).size !== lesson.studentIds.length ||
        lesson.studentIds.some(id => !data.students.some(s => s.id === id)))
      return t('اختر من طالب واحد إلى 300 طالب دون تكرار.', 'Choose 1 to 300 students with no duplicates.')
    if (data.tickets.some(ticket => ticket.lessonId === lesson.id && !lesson.studentIds.includes(ticket.studentId)))
      return t('لا يمكن حذف طالب له طلب مرتبط بهذه الحصة.', 'A student with a request for this lesson must remain on its roster.')
    if (lesson.studentIds.some(id => !data.students.some(s => s.id === id && s.teacherId === lesson.teacherId)))
      return t('اختر طلابًا مسجلين مع هذا المعلم حتى تظهر الحصة لديه.', 'Select students assigned to this teacher so the lesson appears on their schedule.')
    if (!validDay(lesson.date) || !validTime(lesson.time) || !Number.isFinite(lessonStart(lesson)))
      return t('اكتب التاريخ مثل 2027-01-31 والوقت مثل 17:30.', 'Enter a date such as 2027-01-31 and a time such as 17:30.')
    if (!integer(lesson.duration,1,720)) return t('أدخل مدة من 1 إلى 720 دقيقة.', 'Enter a duration from 1 to 720 minutes.')
    if (!validMeeting(lesson.meetingUrl) || !validMeeting(lesson.browserUrl))
      return t('استخدم رابط HTTPS من Zoom أو Google Meet أو Microsoft Teams.', 'Use an HTTPS link from Zoom, Google Meet or Microsoft Teams.')
    if (makeupRosterChanged(data,lesson)) return t('هذه حصة تعويضية لطلاب محددين. ألغِها وأضف حصة جديدة لو تغيّر الطلاب.',
      'This make-up belongs to specific students. Cancel it and add a new lesson if the students change.')
    const retimed = !existing || existing.status !== 'scheduled' || existing.date !== lesson.date || existing.time !== lesson.time ||
      existing.duration !== lesson.duration || existing.teacherId !== lesson.teacherId
    if (retimed && claimedBy(data,lesson)) return t('هذا الموعد محجوز لنقل طالب مجدول. اختر وقتًا آخر أو راجع النقل أولًا.',
      'This time is reserved for a scheduled student transfer. Choose another time or review the transfer first.')
    const conflict = others.find(l => overlap(lesson,l))
    if (conflict) return t(
      'يتعارض موعد المعلم أو أحد الطلاب مع حصة «'+conflict.title+'» في '+conflict.date+'، '+conflict.time+'.',
      'Teacher or student already scheduled for “'+(conflict.titleEn || conflict.title)+'” on '+conflict.date+' at '+conflict.time+'.')
    others.push(lesson)
  }
  return batch.map(l => ({collection:'lessons',record:retainSeason(data.lessons.find(old=>old.id===l.id),l)}))
}

export function weeklyLessons(ctx:Context, model:Lesson, count:number, newId:()=>string):Result {
  if (!integer(count,1,52)) return ctx.t('اختر من حصة واحدة إلى 52 حصة.', 'Choose 1 to 52 lessons.')
  if (!validDay(model.date)) return ctx.t('أدخل تاريخًا صحيحًا لأول حصة.', 'Enter a valid first lesson date.')
  const occurrences = Array.from({length:count},(_,i) => ({
    ...model,id:newId(),date:plusDays(model.date,i*7),studentIds:[...model.studentIds],
  }))
  if (occurrences.some(l => ctx.data.lessons.some(other => other.id === l.id))) return changed(ctx.t)
  return scheduleChanges(ctx,occurrences)
}

export function siblingMatch(data:Academy,ticket:Ticket) {
  if (ticket.kind !== 'link' || !ticket.siblingCode) return undefined
  const match = uniqueStudentByCode(data.students, ticket.siblingCode)
  return match?.id !== ticket.studentId ? match : undefined
}

export type Decision = {
  status:'approved'|'rejected'
  response:string
  receiptRequested?:boolean
  verified?:boolean
  siblingId?:string
  date?:string
  time?:string
  subscription?:Subscription
  occurrenceIds?:string[]
  extraCount?:number
}

function booking(ctx:Context,ticket:Ticket,decision:Decision,newId:()=>string,day:string):Result {
  const {data,t} = ctx
  const original = data.lessons.find(l => l.id === ticket.lessonId && l.studentIds.includes(ticket.studentId))
  if (!original) return t('الطالب غير مُدرج في الحصة. راجع الطلب.', 'This student is not listed in the lesson. Review the request.')
  const extra = ticket.kind === 'change' && ticket.changeType === 'extra'
  const makeUp = ticket.kind === 'makeup'
  const durationOnly = ticket.kind === 'change' && ticket.changeType === 'duration'
  if (durationOnly && !ticket.duration) return t('لم تحدّد الأسرة المدة المطلوبة.', 'The family did not specify a duration.')
  const duration = ticket.duration ?? original.duration
  const date = decision.date || '', time = decision.time || ''
  if (!durationOnly && (!validDay(date) || !validTime(time) || date < day || date < (ticket.starts || '')))
    return t('اختر موعدًا صحيحًا يراعي تاريخ البدء ومن اليوم فصاعدًا.', 'Choose a valid date and time on or after today and the requested start.')
  if (!durationOnly && ((ticket.requestedDate && ticket.requestedDate !== date) || (ticket.requestedTime && ticket.requestedTime !== time)))
    return t('الموعد لا يطابق طلب الأسرة.', 'The time does not match the family’s request.')
  if (extra || makeUp) {
    const model:Lesson = {...original,date,time,duration,status:'scheduled',studentIds:[ticket.studentId],note:'',
      title:((extra ? 'إضافية · ' : 'تعويض · ')+original.title).slice(0,160),
      titleEn:((extra ? 'Extra · ' : 'Make-up · ')+(original.titleEn || original.title)).slice(0,200)}
    return weeklyLessons(ctx,model,extra ? (decision.extraCount ?? 1) : 1,newId)
  }
  const series = ticket.changeType === 'permanent' || durationOnly
  const choices = series ? seriesChoices(data,ticket,day) : [original]
  const ids = series ? (decision.occurrenceIds || []) : [original.id]
  const selected = choices.filter(l => ids.includes(l.id))
  if (!selected.length || selected.length !== ids.length) return t('حدّد الحصص المطلوب تعديلها.', 'Select the lessons to change.')
  const offset = durationOnly ? 0 : (Date.parse(date) - Date.parse(selected[0].date)) / 86400000
  const batch:Lesson[] = []
  for (const lesson of selected) {
    if (lessonLocked(data,lesson)) return t('انتهت الحصة أو بدأ تسجيل الحضور. لا يمكن نقلها.', 'The lesson is closed or attendance has started. It cannot be moved.')
    const next = {...lesson,date:plusDays(lesson.date,offset),time:durationOnly ? lesson.time : time,duration:ticket.duration ?? lesson.duration}
    if (next.date === lesson.date && next.time === lesson.time && (!durationOnly || lesson.duration === duration))
      return t('لم يتغير الموعد أو المدة. راجع بيانات الطلب.', 'The time or duration is unchanged. Review the request.')
    if (lesson.studentIds.length > 1) {
      if (durationOnly) return t('لا يمكن تغيير مدة طالب واحد داخل مجموعة. اتفق على موعد منفصل أولاً.', 'A single participant cannot change the group duration. Arrange a separate time first.')
      // Keep the original ID with the requester. Other participants keep their time.
      if (data.tickets.some(other => other.lessonId === lesson.id && other.studentId !== ticket.studentId))
        return t('توجد طلبات لطلاب آخرين في المجموعة. اعرض على الأسرة حصة تعويضية منفصلة.', 'Other students have requests for this lesson. Offer a separate make-up instead.')
      const id = newId()
      if (data.lessons.some(l => l.id === id)) return changed(t)
      batch.push({...lesson,id,studentIds:lesson.studentIds.filter(id => id !== ticket.studentId)})
      next.studentIds = [ticket.studentId]
    }
    batch.push(next)
  }
  if (batch.length >= 500) return t('حدّد عددًا أقل من الحصص.', 'Select fewer lessons.')
  return scheduleChanges(ctx,batch)
}

export function decideTicket(ctx:Context, id:string, decision:Decision, day:string, newId:()=>string):Result {
  const {actor,data,t} = ctx
  if (!officeRole(actor) || !data.people.some(s => s.id === actor.id && s.active && s.role === actor.role)) return denied(t)
  const ticket = data.tickets.find(ticket => ticket.id === id)
  if (!ticket || ticket.status !== 'pending') return changed(t)
  if (!decision.response.trim()) return t('اكتب ردًا واضحًا للأسرة.', 'Write a reply to the family.')
  const record:Ticket = {...ticket,status:decision.status,handledAt:new Date().toISOString(),handledBy:actor.id,response:decision.response.trim()}
  if (decision.receiptRequested) {
    if (decision.status!=='approved' || !acceptsReceiptRequest(ticket)) return changed(t)
    record.receiptRequested=true
  }
  const changes:Mutation[] = [{collection:'tickets',record}]
  if (decision.status === 'rejected') return changes
  if (ticket.booking && bookingIssue(data,ticket,Date.now(),actor))
    return t('تغيّرت صلاحية الحجز. راجع المواعيد والإيصالات قبل الموافقة.', 'The booking is no longer available. Check the dates and receipts before approval.')
  const student = data.students.find(s => s.id === ticket.studentId)
  if (!student) return changed(t)
  if ((ticket.kind === 'link' || ticket.kind === 'email' || ticket.siblingCode || ticket.requestedEmail) && !decision.verified)
    return t('تحقّق بنفسك من هوية ولي الأمر وصلاحيته قبل الموافقة.', 'Personally verify the guardian’s identity and authority before approving.')
  if ((ticket.siblingCode && ticket.kind !== 'link') || (ticket.requestedEmail && ticket.kind !== 'email')) return changed(t)
  switch (ticket.kind) {
    case 'link': {
      const sibling = siblingMatch(data,ticket)
      if (!sibling || sibling.id !== decision.siblingId) return t('لا يوجد تطابق مؤكد لرمز الأخ أو الأخت.', 'The sibling code has no confirmed match.')
      record.linkedStudentId = sibling.id
      break
    }
    case 'email':
      if (!ticket.requestedEmail || !validEmail(ticket.requestedEmail)) return t('البريد المطلوب غير صحيح.', 'The requested email is invalid.')
      changes.push({collection:'students',record:{...student,email:ticket.requestedEmail}})
      break
    case 'change':
    case 'makeup': {
      const lessons = booking(ctx,ticket,decision,newId,day)
      if (typeof lessons === 'string') return lessons
      const issue=destinationCheck(data,ticket.studentId)
      if (lessons.some(m=>m.collection==='lessons' && m.record.studentIds.includes(ticket.studentId) && issue(m.record)))
        return t('راجع الاشتراك والأعذار المقبولة لكل موعد جديد.', 'Check the subscription and approved excuses for every new lesson time.')
      changes.push(...lessons)
      break
    }
    case 'reactivate': {
      const hold = onlineHold(data, student.id)
      if (!hold || hold.lessonId !== ticket.lessonId)
        return t('تغيّر سجل الغياب. راجعه وأبلغ الأسرة بالوضع الحالي.', 'Attendance changed. Review it and update the family.')
      break
    }
    case 'excuse': {
      // The approved request is the excuse. Teachers retain ownership of actual attendance.
      const lesson = data.lessons.find(l => l.id === ticket.lessonId && l.studentIds.includes(student.id))
      if (!lesson || lesson.status === 'cancelled' || data.evaluations.some(e => e.studentId === student.id && e.lessonId === lesson.id && e.attendance !== 'excused'))
        return t('راجع الحصة والحضور المسجّل قبل قبول العذر.', 'Check the lesson and recorded attendance before approving the excuse.')
      break
    }
    case 'renew':
    case 'pause':
    case 'withdraw': {
      const problem=withdrawalIssue(data,ticket,t)
      if (problem) return problem
      const stop = reviewStop(ticket,data.subscriptions,day)
      if (stop?.issue) return stopIssue(t,stop.issue)
      if (stop && day < stop.date) return t('لا يمكن الموافقة قبل ','Approval is available from ')+stop.date+t(' بتوقيت القاهرة.',' (Cairo).')
      const sub = decision.subscription
      if (!sub || sub.studentId !== student.id) return t('حدّد اشتراك هذا الطالب.', 'Select this student’s subscription.')
      if (stop && stop.term?.id !== sub.id) return changed(t)
      const old = data.subscriptions.find(s => s.id === sub.id && s.studentId === student.id)
      if (ticket.kind === 'renew' && (old || sub.status !== 'active' || sub.end < day)) return changed(t)
      if (ticket.kind !== 'renew' && (!old || old.status === 'expired' || (ticket.kind === 'pause' && old.status !== 'active'))) return changed(t)
      const result = saveSubscription(ctx,ticket.kind === 'renew' ? sub : {...old!,status:ticket.kind === 'pause' ? 'paused' : 'expired'},day)
      if (typeof result === 'string') return result
      changes.push(...result)
      break
    }
    case 'support': break
    default: return changed(t)
  }
  return changes
}
