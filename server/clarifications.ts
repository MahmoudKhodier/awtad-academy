import {isDeepStrictEqual} from 'node:util'
import type {Academy,Actor,Entry} from '../src/core/types.ts'
import {canAsk,canRead,closedFields,openQuestion,questionFields,questionLesson,validClarification} from '../src/integrations/clarifications.ts'
import {allow,check} from './errors.ts'

export {canRead}

// prepareEntry has already bound author, addressee and timestamps. Questions
// are staff correspondence, never proof of who joined a Zoom meeting.
export function authorize(actor:Actor,e:Entry,old:Entry|undefined,before:Academy,after:Academy) {
  allow(e.kind==='zoomClarification' && !e.recipientId && e.studentId && e.staffId)
  const {fields}=e
  if (!old) {
    allow(actor.role==='manager' && actor.id===e.authorId)
    const lesson=questionLesson(before,e)
    const now=Date.parse(e.createdAt)
    allow(lesson && canAsk(before,lesson,e.studentId,now) && canAsk(after,lesson,e.studentId,now) &&
      isDeepStrictEqual(lesson,questionLesson(after,e)))
    check(validClarification(fields.question) && isDeepStrictEqual(fields,questionFields(lesson,fields.question)),
      'Check the question and lesson details.')
    const active=openQuestion(before,lesson.id,e.studentId)
    check(!active || (active.fields.state==='answered' && questionLesson(before,active)===lesson),
      'This lesson already has a pending question.')
    check(!after.entries.some(r=>r.id!==e.id && r.kind===e.kind && r.studentId===e.studentId &&
      r.fields.lessonId===lesson.id && r.fields.state!=='closed'),'Review the existing question first.')
    return
  }
  if (actor.role==='teacher') {
    allow(canRead(actor,old,before) && canRead(actor,old,after))
    check(validClarification(fields.reply) && isDeepStrictEqual(fields,{...old.fields,state:'answered',reply:fields.reply}),
      'Enter a reply without changing the question.')
    return
  }
  // Managers may also withdraw a question that could no longer reach the
  // teacher after a transfer. Both withdrawal and closure are final.
  allow(actor.role==='manager' && (old.fields.state==='pending' || old.fields.state==='answered') &&
    isDeepStrictEqual(fields,closedFields(old,actor)))
}
