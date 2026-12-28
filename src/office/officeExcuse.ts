import type { Academy, Actor, Lesson, Notice, T, Ticket } from '../core/types'
import { clockAt, fullDate, timeLabel } from '../core/time'
import { advance } from '../requests/calendar'
import { activeOffice, activeTeacher, lessonLocked } from './rules'

export type Contact = NonNullable<Ticket['officeContact']>
export type ExcuseAction = {id:string; noticeId:string; lessonId:string; studentId:string; contact:Contact; undo:boolean}
export type OfficeRecord = [{collection:'tickets'; record:Ticket},{collection:'notices'; record:Notice}]

export function currentExcuse(data:Academy,lessonId:string,studentId:string) {
  return data.tickets.find(r=>r.studentId===studentId && r.lessonId===lessonId && r.kind==='excuse' &&
    (r.status==='pending'||r.status==='approved'))
}

export function excuseAvailable(data:Academy,lesson:Lesson,now=clockAt()) {
  return advance(lesson,now).future && !lessonLocked(data,lesson) && activeTeacher(data,lesson.teacherId)
}

// An office record belongs to the lesson participant, not to a guessed guardian.
// Keep contact details and reasons out of the shared ticket, teacher and notice.
export function officeExcuse(data:Academy,actor:Actor,action:ExcuseAction,t:T,now=new Date()):OfficeRecord|string {
  const {lessonId,studentId,id,noticeId,contact,undo}=action
  const lesson=data.lessons.find(l=>l.id===lessonId)
  const stamp=now.toISOString()
  const clock=clockAt(now)
  if (!activeOffice(data,actor) || !lesson || !lesson.studentIds.includes(studentId) ||
      !data.students.some(s=>s.id===studentId && s.teacherId===lesson.teacherId))
    return t('تعذّر التحقق من الطالب أو الحصة. راجع الجدول.', 'Check the student and lesson before continuing.')
  if (!excuseAvailable(data,lesson,clock)) return t('يجب أن تكون الحصة مقبلة ولم يبدأ تسجيل الحضور.',
    'Choose an upcoming lesson before attendance begins.')
  const rows=data.tickets.filter(r=>r.studentId===studentId && r.lessonId===lessonId &&
    (r.status==='pending'||r.status==='approved'))
  const prior=rows.find(r=>r.id===id && r.kind==='excuse' && r.officeContact===contact && r.status==='approved')
  if (undo && !prior || !undo && data.tickets.some(r=>r.id===id) || data.notices.some(n=>n.id===noticeId))
    return t('تغيّر السجل. راجع أحدث البيانات.', 'The record changed. Review the latest details.')
  if (rows.some(r=>r.kind==='excuse' && r!==prior)) return t('يوجد اعتذار لهذه الحصة. راجع الطلب المسجل.',
    'An excuse already exists. Review the original request.')
  if (rows.some(r=>r.kind==='change' && r.status==='pending' || r.kind==='makeup' && (undo || r.status==='approved')))
    return t('راجع طلب تغيير الموعد أو التعويض أولًا.', 'Review the related schedule or make-up request first.')
  const ticket:Ticket=prior ? {...prior,status:'cancelled',handledAt:stamp,handledBy:actor.id,
    response:'تراجعت الإدارة عن تسجيل العذر. راجع موعد الحصة.'} : {
    id,kind:'excuse',studentId,lessonId,officeContact:contact,submittedBy:actor.id,handledBy:actor.id,
    requestedDate:lesson.date,requestedTime:lesson.time,
    message:'سجّلت الإدارة اعتذار الأسرة عن الحصة.',response:'اعتمدت الإدارة العذر. يمكن طلب تعويض منفصل.',
    status:'approved',createdAt:stamp,handledAt:stamp
  }
  const notice:Notice={id:noticeId,studentId,date:clock.date,read:false,route:{name:'request',id},
    title:undo?'تراجعت الإدارة عن تسجيل العذر':'سجّلت الإدارة اعتذارًا عن الحصة',
    titleEn:undo?'Office excuse withdrawn':'Absence excused by the office',
    body:fullDate(lesson.date,'ar')+' · '+timeLabel(lesson.time,'ar')+' بتوقيت القاهرة. '+
      (undo?'راجع موعد الحصة وتواصل مع الإدارة إذا كان هناك خطأ.':'يمكنك طلب حصة تعويضية من تفاصيل الاعتذار.'),
    bodyEn:fullDate(lesson.date,'en')+' · '+timeLabel(lesson.time,'en')+' Cairo time. '+
      (undo?'Check the lesson time and contact the office if needed.':'Request a make-up lesson from the excuse details.')}
  return [{collection:'tickets',record:ticket},{collection:'notices',record:notice}]
}
