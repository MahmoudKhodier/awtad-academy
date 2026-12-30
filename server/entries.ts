import * as requirements from './requirements.ts'
import * as balances from './balances.ts'
import * as groups from './groups.ts'
import * as clarifications from './clarifications.ts'
import * as postponements from './postponements.ts'
import * as insights from './insights.ts'
import * as billing from './billing.ts'
import * as rates from './reservations.ts'
import * as pay from './payOps.ts'
import * as transfers from './transfers.ts'
import type { Academy, Actor, Entry, FeatureKind } from '../src/core/types.ts'
import { isDeepStrictEqual } from 'node:util'
import { assignable, content, validMaterial } from '../src/community/materials.ts'
import { pointValue, validDate, validScore } from '../src/faculty/model.ts'
import { today } from '../src/core/time.ts'
import { conflict, validSlot } from '../src/faculty/calendar.ts'
import { assignedLesson } from './auth.ts'
import { allow, check } from './errors.ts'
import { id } from './validation.ts'
import { canManagePhoto, photoAvailable, visiblePhoto } from '../src/community/training.ts'
import { voiceDuration } from './voice.ts'

export function isFinance(kind: FeatureKind) {
  return ['receipt','expense','salary','budget','paymentMethod'].includes(kind)
}

function office(actor: Actor) {
  return actor.role === 'manager' || actor.role === 'coordinator'
}

function addressed(actor: Actor, row: Entry) {
  if (actor.role === 'parent') return !!row.studentId && actor.studentIds.includes(row.studentId)
  return row.staffId === actor.id && (!row.studentId || actor.studentIds.includes(row.studentId))
}

// Classify privileged records before the general office rule on both read and write.
function handler(kind:FeatureKind) {
  if (requirements.isRequirement(kind)) return requirements
  if (kind === 'groupApplicant') return groups
  if (kind === 'balance') return balances
  if (kind === 'zoomClarification') return clarifications
  if (kind === 'postponement') return postponements
  if (kind === 'workMinutes') return insights
  if (kind === 'tuition') return billing
  if (kind === 'bookingFees') return rates
  if (pay.isPayOp(kind)) return pay
  if (transfers.isTransfer(kind)) return transfers
}

/** Call only after routing financial kinds to the dedicated policy. */
export function canReadEntry(actor: Actor, e: Entry, data: Academy): boolean {
  const policy = handler(e.kind)
  if (policy) return policy.canRead(actor, e, data)
  if (e.kind === 'trainingPhoto') return visiblePhoto(data,actor,e)
  if (office(actor)) return true
  const parent = actor.role === 'parent'
  const teacher = actor.role === 'teacher'
  if (!parent && !teacher) return false
  switch (e.kind) {
    case 'message': case 'shared': case 'completion':
      return addressed(actor, e)
    case 'ack': {
      const message = data.entries.find(m => m.kind === 'message' && m.id === e.fields.messageId)
      return !!message && addressed(actor, message) && (e.authorId === actor.id || message.authorId === actor.id)
    }
    case 'resource': case 'template':
      return teacher && (!e.staffId || e.staffId === actor.id)
    case 'slot':
      return parent ? e.fields.active === '1' && data.students.some(s => actor.studentIds.includes(s.id) &&
        s.teacherId === e.staffId) : e.staffId === actor.id
    case 'monthly':
      return addressed(actor, e) && (!parent || e.fields.published === '1')
    case 'rating':
      return addressed(actor, e) && (!parent || e.authorId === actor.id)
    case 'faculty': case 'reminder': case 'nomination': case 'points': case 'quality':
      return teacher && addressed(actor, e)
    default: return false
  }
}

/** Common invariants apply to every kind, including specialist modules. */
export function prepareEntry(actor: Actor, e: Entry, before: Academy, after: Academy, stamp = new Date()) {
  const old = before.entries.find(r => r.id === e.id)
  const now = stamp.toISOString()
  if (old) {
    allow(old.kind === e.kind && old.authorId === e.authorId && old.createdAt === e.createdAt &&
      old.studentId === e.studentId && old.staffId === e.staffId && old.recipientId === e.recipientId)
    e.updatedAt = now
  } else {
    allow(e.authorId === actor.id)
    e.createdAt = now
    delete e.updatedAt
  }
  if (e.studentId) check(after.students.some(s => s.id === e.studentId))
  if (e.staffId) check(after.people.some(p => p.id === e.staffId && (old || p.active)))
  return old
}

export function authorizeEntry(actor: Actor, e: Entry, old: Entry | undefined, before: Academy, after: Academy) {
  const policy = handler(e.kind)
  if (policy) return policy.authorize(actor, e, old, before, after)
  const parent = actor.role === 'parent'
  const teacher = actor.role === 'teacher'
  const admin = office(actor)
  const owns = !old || old.authorId === actor.id
  const student = before.students.find(s => s.id === e.studentId)
  const assigned = !!student && student.teacherId === e.staffId &&
    after.students.some(s => s.id === student.id && s.teacherId === e.staffId)
  const linked = !!student && actor.studentIds.includes(student.id)
  const staff = before.people.find(p => p.id === e.staffId)
  const fields = e.fields
  function assignedItem() {
    return before.entries.some(source => source.kind === 'shared' && source.id === fields.assignmentId &&
      source.studentId === e.studentId && source.staffId === e.staffId && canReadEntry(actor, source, before))
  }
  const keys = (...names: string[]) => check(Object.keys(fields).every(k => names.includes(k)), 'Unexpected entry fields.')
  allow(!e.recipientId)
  allow(fields.supportAttachment === undefined)
  if (fields.fileKey!==undefined || fields.fileMime!==undefined || fields.fileBytes!==undefined)
    allow(e.kind==='resource' || e.kind==='shared' || e.kind==='trainingPhoto')
  if (fields.attachment) allow(['message','resource','shared'].includes(e.kind))
  switch (e.kind) {
    case 'trainingPhoto': {
      if (old) {
        allow(canManagePhoto(actor,old) && !old.fields.withdrawn)
        keys('lessonId','withdrawn')
        check(fields.lessonId === old.fields.lessonId && fields.withdrawn === '1')
      } else {
        allow(teacher && e.staffId === actor.id && linked && assigned)
        keys('lessonId','fileKey','fileMime','fileName','fileBytes','consent','caption')
        check(id(fields.lessonId) && (fields.caption?.length ?? 0) <= 180 && photoAvailable(before,e),
          'Choose an attended training session, a photo and confirm consent.')
        allow(before.lessons.some(l => l.id === fields.lessonId && assignedLesson(actor, l)))
      }
      break
    }
    case 'message': {
      // Addresses refer to an individual staff member, a guardian audience, or their conversation.
      allow(!old && (e.studentId || e.staffId))
      allow(admin ? !(e.staffId && e.studentId) && actor.id !== e.staffId :
        (parent && linked && assigned) || (teacher && e.staffId === actor.id && linked && assigned))
      keys('title','body','required','attachment','fileName','voice','voiceSeconds','category','senderName','assignmentId')
      if (fields.assignmentId !== undefined)
        allow(parent && fields.category === 'answer' && assignedItem())
      check(fields.category === undefined || ['comment','answer','request'].includes(fields.category))
      check(fields.senderName === undefined || fields.senderName === actor.name)
      fields.senderName = actor.name
      if (fields.voice !== undefined) {
        check(fields.attachment === undefined && fields.fileName === undefined)
        const seconds = voiceDuration(fields.voice)
        check(seconds, 'Check the voice recording format or length.')
        fields.voiceSeconds = String(seconds)
      } else {
        check(fields.voiceSeconds === undefined)
        if (fields.fileName !== undefined) check(fields.attachment && fields.fileName.length <= 240)
      }
      check((fields.body?.trim() || ((fields.voice || fields.attachment?.startsWith('data:image/')) && fields.required !== '1')) &&
        (fields.body?.length ?? 0) <= 4000 && (fields.title?.length ?? 0) <= 160)
      check(fields.required === undefined || fields.required === '0' || fields.required === '1')
      allow(fields.required !== '1' || admin)
      break
    }
    case 'ack': {
      keys('messageId')
      check(id(fields.messageId))
      const message = before.entries.find(m => m.id === fields.messageId && m.kind === 'message')
      allow(owns && message && message.authorId !== actor.id && addressed(actor, message) && message.fields.required === '1')
      allow((!e.studentId || e.studentId === message.studentId) && (!e.staffId || e.staffId === message.staffId))
      check(!old || old.fields.messageId === message.id)
      check(!after.entries.some(r => r.kind === 'ack' && r.id !== e.id && r.authorId === actor.id && r.fields.messageId === message.id))
      break
    }
    case 'resource': case 'template':
      allow(!e.studentId && (admin || (teacher && owns && e.staffId === actor.id)))
      if (e.kind === 'resource') {
        keys('type','title','url','attachment','fileName','fileKey','fileBytes','fileMime','description','approved')
        check(validMaterial(fields))
        check(!fields.approved || fields.approved === '0' || fields.approved === '1')
        allow(admin || fields.approved !== '1')
        check(fields.approved !== '1' || assignable(e))
      } else {
        keys('title','body')
        check(fields.title?.trim() && fields.title.length <= 160 && fields.body?.trim() && fields.body.length <= 4000)
      }
      break
    case 'completion': {
      allow(parent && owns && linked && assigned && assignedItem())
      keys('assignmentId', 'done')
      check(fields.done === '1' || fields.done === '0')
      check(old ? old.fields.assignmentId === fields.assignmentId && old.fields.done !== fields.done : fields.done === '1')
      check(!after.entries.some(r => r.kind === 'completion' && r.id !== e.id &&
        r.authorId === actor.id && r.fields.assignmentId === fields.assignmentId), 'Update the existing completion.')
      break
    }
    case 'shared': {
      allow(!old && assigned && (admin || (teacher && linked && e.staffId === actor.id)))
      const {note, ...shared} = fields
      check(!note || note.length <= 4000)
      // The recipient sees a public copy, never the original ID or internal metadata.
      allow(before.entries.some(source => source.kind === 'resource' && canReadEntry(actor, source, before) &&
        assignable(source) && isDeepStrictEqual(content(source.fields), shared) &&
        after.entries.some(next => next.id === source.id && assignable(next) && isDeepStrictEqual(content(next.fields), shared))))
      break
    }
    case 'rating':
      allow(parent && owns && linked && assigned)
      keys('date','score','comment')
      check(validScore(fields.score) && validDate(fields.date))
      check(!after.entries.some(r => r.kind === e.kind && r.id !== e.id && r.authorId === actor.id &&
        r.staffId === e.staffId && r.studentId === e.studentId), 'Edit the existing rating.')
      break
    case 'quality': case 'points':
      allow(admin && staff?.role === 'teacher' && !e.studentId)
      check(validDate(fields.date) && fields.date <= today())
      if (e.kind === 'points') {
        check(pointValue(fields) !== undefined && fields.reason?.trim())
        if (fields.observation) check(after.entries.some(r => r.kind === 'quality' && r.id === fields.observation &&
          r.staffId === e.staffId && r.fields.date === fields.date))
      } else {
        check(['acceptable','good','excellent'].includes(fields.level) && (fields.positive?.trim() || fields.develop?.trim()))
        check(after.lessons.some(l => l.id === fields.lessonId && l.date === fields.date && l.teacherId === e.staffId &&
          l.studentIds.includes(fields.pupil) && l.status !== 'cancelled'))
      }
      break
    case 'archive':
      allow(admin)
      break
    case 'slot': case 'faculty': case 'reminder': case 'monthly': case 'nomination':
      allow(staff?.role === 'teacher' && (admin || (teacher && e.staffId === actor.id)))
      if (e.kind === 'monthly' || e.kind === 'nomination') allow(student)
      else allow(!e.studentId)
      if (e.studentId) allow(assigned && (admin || linked))
      if (e.kind === 'monthly' || e.kind === 'nomination') {
        check(/^\d{4}-(0[1-9]|1[0-2])$/.test(fields.month))
        if (e.kind === 'monthly') {
          keys('report','next','month','published')
          check((fields.published === '1' || fields.published === '0') && fields.report?.trim())
        } else {
          keys('month','message','active')
          check(fields.active === '1' || fields.active === '0')
        }
      }
      if (e.kind === 'faculty') {
        check(fields.name?.trim() && fields.name.length <= 160)
        if (fields.birthDate) check(validDate(fields.birthDate) && fields.birthDate < today())
        if (fields.portrait) check(/^\/9j\/[a-zA-Z0-9+/]+={0,2}$/.test(fields.portrait))
      }
      if (e.kind === 'reminder') {
        keys('enabled','time','email')
        check(fields.time === '23:45' && (fields.enabled === '0' ? !fields.email :
          fields.enabled === '1' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email)))
      }
      if (e.kind === 'slot') {
        keys('day','time','duration','active')
        check(validSlot(fields) && (fields.active === '1' || fields.active === '0'), 'Check availability day, time and duration.')
        check(fields.active !== '1' || !conflict(after.entries, staff.id, fields, e.id), 'Availability slots overlap.')
      } else {
        check(!after.entries.some(r => r.kind === e.kind && r.id !== e.id && r.studentId === e.studentId &&
          r.staffId === e.staffId && r.fields.month === fields.month), 'Edit the existing record.')
      }
      break
    default: allow(false)
  }
}
