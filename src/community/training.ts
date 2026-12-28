import type { Academy, Actor, Entry, Evaluation, Route } from '../core/types'
import { fileDetails, validPhotoFile } from './libraryFile.ts'
import { uid } from '../core/time.ts'

export const albumRoute = (route:Route) => route.sub==='photos' && ['reports','report','student'].includes(route.name)

type Roster = Pick<Academy,'lessons'|'evaluations'>

// Use the actual session, including on mixed-program profiles. A correction to
// the attendance record takes effect on the next state request or file read.
export function attendedTraining(data:Roster, studentId:string|undefined, staffId:string|undefined, lessonId:string) {
  if (!studentId || !staffId) return false
  const lesson = data.lessons.find(l => l.id === lessonId)
  return !!lesson && lesson.activity === 'football' && lesson.status !== 'cancelled' && lesson.teacherId === staffId &&
    lesson.studentIds.includes(studentId) && data.evaluations.some(r => r.lessonId === lessonId &&
      r.studentId === studentId && r.teacherId === staffId && r.published &&
      (r.attendance === 'present' || r.attendance === 'late'))
}

export function photoAvailable(data:Roster, e:Entry) {
  return e.kind === 'trainingPhoto' && e.fields.consent === '1' && !e.fields.withdrawn && validPhotoFile(e.fields) &&
    attendedTraining(data,e.studentId,e.staffId,e.fields.lessonId)
}

export function canManagePhoto(actor:Actor, e:Entry) {
  return actor.role === 'manager' || (actor.role === 'teacher' && e.authorId === actor.id && e.staffId === actor.id &&
    !!e.studentId && actor.studentIds.includes(e.studentId))
}

export function visiblePhoto(data:Roster, actor:Actor, e:Entry) {
  if (e.kind !== 'trainingPhoto' || e.fields.withdrawn) return false
  // Retain the option to withdraw a hidden photo, without serving its bytes.
  return canManagePhoto(actor,e) || (actor.role === 'parent' && !!e.studentId && actor.studentIds.includes(e.studentId) &&
    photoAvailable(data,e))
}

export function trainingPhoto(report:Evaluation, attachment:string, caption:string):Entry {
  const file = fileDetails(attachment,uid('book'),'training.jpg')
  if (!validPhotoFile(file)) throw new Error('INVALID')
  return {id:uid('photo'),kind:'trainingPhoto',studentId:report.studentId,staffId:report.teacherId,
    authorId:report.teacherId,createdAt:new Date().toISOString(),
    fields:{...file,lessonId:report.lessonId,consent:'1',caption:caption.trim()}}
}

export function withdrawPhoto(e:Entry):Entry {
  return {...e,updatedAt:new Date().toISOString(),fields:{lessonId:e.fields.lessonId,withdrawn:'1'}}
}
