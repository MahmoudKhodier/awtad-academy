import type {Academy,Actor,Entry,Lesson,Mutation} from '../core/types.ts'
import {lessonEnded} from '../core/lessonTime.ts'
import {uid} from '../core/time.ts'

export const maxClarification=1000
export function validClarification(text:string) {
  return !!text?.trim() && text.length<=maxClarification && text===text.trim() &&
    !/[\p{Cc}\p{Cf}]/u.test(text.replace(/\r?\n/g,'')) &&
    !/<\/?[a-z][^>]*>|^(?:data|javascript|vbscript|file|blob):/i.test(text)
}

// A teacher must still have access to the entire lesson, including every
// student in a group. Do not transfer old questions to a replacement teacher.
export function canAsk(data:Academy,lesson:Lesson,studentId:string,now=Date.now()) {
  return lesson.activity==='online' && lesson.status!=='cancelled' && lessonEnded(lesson,now) &&
    lesson.studentIds.includes(studentId) && data.people.some(p=>p.id===lesson.teacherId && p.active && p.role==='teacher') &&
    lesson.studentIds.every(id=>data.students.some(s=>s.id===id && s.teacherId===lesson.teacherId))
}

export function questionLesson(data:Academy,e:Entry) {
  const {lessonId,date,time,duration}=e.fields
  return data.lessons.find(l=>l.id===lessonId && l.teacherId===e.staffId &&
    l.date===date && l.time===time && String(l.duration)===duration)
}

export function canRead(actor:Actor,e:Entry,data:Academy) {
  if (e.kind!=='zoomClarification') return false
  if (actor.role==='manager') return true
  if (actor.role!=='teacher' || e.staffId!==actor.id || e.fields.state!=='pending' || !e.studentId) return false
  const lesson=questionLesson(data,e)
  return !!lesson && lesson.studentIds.every(id=>actor.studentIds.includes(id)) &&
    canAsk(data,lesson,e.studentId,Date.parse(e.createdAt))
}

export function pendingZoomCount(data:Academy,actor:Actor) {
  return data.entries.filter(e=>canRead(actor,e,data) && e.fields.state===(actor.role==='manager'?'answered':'pending')).length
}

export function openQuestion(data:Academy,lessonId:string,studentId:string) {
  return data.entries.find(e=>e.kind==='zoomClarification' && e.fields.lessonId===lessonId &&
    e.studentId===studentId && e.fields.state!=='closed')
}

// Only the manager's own question and lesson reference are shared. The Zoom
// report, participant details, review token and private note stay separate.
export function questionFields(lesson:Lesson,question:string) {
  return {lessonId:lesson.id,date:lesson.date,time:lesson.time,duration:String(lesson.duration),
    question:question.trim(),state:'pending'}
}

export function closedFields(e:Entry,actor:Actor) {
  return {...e.fields,state:'closed',closedBy:actor.id,
    ...(e.fields.state==='answered' && {answeredAt:e.updatedAt!})}
}

function write(record:Entry):Mutation { return {collection:'entries',record} }

export function closeQuestion(actor:Actor,e:Entry,at=new Date()):Mutation[] {
  if (actor.role!=='manager' || e.kind!=='zoomClarification' || e.fields.state==='closed') return []
  return [write({...e,updatedAt:at.toISOString(),fields:closedFields(e,actor)})]
}

// Requesting another explanation archives the existing reply and starts a
// fresh round in the same revision. No existing question or reply is edited.
export function askQuestion(data:Academy,actor:Actor,lessonId:string,studentId:string,question:string,
  previous?:Entry,at=new Date()):Mutation[] {
  const lesson=data.lessons.find(l=>l.id===lessonId)
  if (actor.role!=='manager' || !lesson || !canAsk(data,lesson,studentId,at.getTime()) ||
    !validClarification(question.trim())) return []
  const active=openQuestion(data,lessonId,studentId)
  if (active?.id!==previous?.id || (active && (active.fields.state!=='answered' ||
    questionLesson(data,active)!==lesson))) return []
  return [...(active?closeQuestion(actor,active,at):[]),
    write({id:uid('zoom'),kind:'zoomClarification',authorId:actor.id,staffId:lesson.teacherId,studentId,
      createdAt:at.toISOString(),fields:questionFields(lesson,question)})]
}

export function replyToQuestion(data:Academy,actor:Actor,id:string,reply:string,at=new Date()):Mutation[] {
  const e=data.entries.find(record=>record.id===id)
  if (actor.role!=='teacher' || !e || !canRead(actor,e,data) || !validClarification(reply.trim())) return []
  return [write({...e,updatedAt:at.toISOString(),fields:{...e.fields,state:'answered',reply:reply.trim()}})]
}
