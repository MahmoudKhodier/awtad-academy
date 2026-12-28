import type { Academy, Actor, Entry, Mutation, Person, Student } from '../core/types'

import { attachmentInfo } from './attachment.ts'
import { recordingSeconds, voiceInfo, type Clip } from './voiceFormat.ts'

type Address = Pick<Entry, 'staffId' | 'studentId'>
type CreateId = (prefix: string) => string
type Group = Person['role'] | 'parent'
export type Contact = Address & { key: string; group: Group; student?: Student; person?: Person }
export type CommunityData = Pick<Academy, 'students' | 'people' | 'entries'>
const newest = (a: Entry, b: Entry) => b.createdAt.localeCompare(a.createdAt)

function isOffice(actor: Actor) {
  return actor.role === 'coordinator' || actor.role === 'manager'
}

function addressedTo(actor: Actor, message: Entry) {
  return message.authorId !== actor.id && (actor.role === 'parent'
    ? !!message.studentId && actor.studentIds.includes(message.studentId)
    : actor.role !== 'visitor' && message.staffId === actor.id &&
      (!message.studentId || actor.studentIds.includes(message.studentId)))
}

/** All linked children, regardless of the active child in the shell. */
export function pendingAcknowledgements(data: Pick<Academy, 'entries'>, actor: Actor) {
  const seen = new Set(data.entries.filter(e => e.kind === 'ack' && e.authorId === actor.id)
    .map(e => e.fields.messageId))
  return data.entries.filter(e => e.kind === 'message' && e.fields.required === '1' &&
    addressedTo(actor, e) && !seen.has(e.id)).sort(newest).reverse()
}

export function acknowledge(data: Pick<Academy, 'entries'>, actor: Actor, messageId: string, uid: CreateId) {
  // The recipient's account plus the referenced message defines the acknowledgement.
  // Avoid copying addresses that could become inactive after the message was sent.
  if (!pendingAcknowledgements(data, actor).some(e => e.id === messageId)) return []
  return [create(actor, uid, 'ack', {}, { messageId })]
}

function directory(students: Student[], people: Person[], actor: Actor) {
  const contacts: Contact[] = []
  if (isOffice(actor)) {
    for (const person of people) {
      if (person.active && person.id !== actor.id)
        contacts.push({ key: 'p/' + person.id, group: person.role, staffId: person.id, person })
    }
  }
  const teachers = new Map(people.filter(p => p.active && p.role === 'teacher').map(p => [p.id, p]))
  for (const student of students) {
    const studentId = student.id
    if (isOffice(actor)) {
      contacts.push({ key: 's/' + studentId, group: 'parent', student, studentId })
    } else {
      const person = teachers.get(student.teacherId)
      if (!person) continue
      contacts.push({
        key: 's/' + studentId + '/' + person.id, group: actor.role === 'teacher' ? 'parent' : 'teacher',
        studentId, staffId: person.id, student, person,
      })
    }
  }
  return contacts
}

/** Apply the same scope to local demo data, searches, route IDs and editors. */
export function workspace(data: CommunityData, actor: Actor) {
  const office = isOffice(actor)
  const teacher = actor.role === 'teacher'
  const parent = actor.role === 'parent'
  const linked = new Set(actor.studentIds)
  const students = data.students.filter(s => office || (parent && linked.has(s.id)) ||
    (teacher && s.teacherId === actor.id && linked.has(s.id)))
  const ids = new Set(students.map(s => s.id))
  const messages: Entry[] = []
  const templates: Entry[] = []
  const resources: Entry[] = []
  const shared: Entry[] = []
  const completions: Entry[] = []
  const confirmed = new Set<string>()
  for (const e of data.entries) {
    if (e.kind === 'message' || e.kind === 'shared' || e.kind === 'completion') {
      if (!office && !(parent && e.studentId && ids.has(e.studentId)) &&
          !(teacher && e.staffId === actor.id && (!e.studentId || ids.has(e.studentId)))) continue
      if (e.kind === 'message') messages.push(e)
      else if (e.kind === 'completion') completions.push(e)
      else if (e.studentId) shared.push(e)
    }
    if (office || (teacher && (!e.staffId || e.staffId === actor.id))) {
      if (e.kind === 'resource') resources.push(e)
      if (e.kind === 'template') templates.push(e)
    }
    if (e.kind === 'ack' && (office || e.authorId === actor.id)) confirmed.add(e.fields.messageId)
  }
  const contacts = directory(students, data.people, actor)
  const pending = pendingAcknowledgements(data, actor)
  return { actor, office, teacher, parent, students, contacts, messages: messages.sort(newest),
    completions, shared: shared.sort(newest), templates: templates.sort(newest), resources: resources.sort(newest),
    confirmed, pending }
}
export type Workspace = ReturnType<typeof workspace>

export function sameConversation(a: Entry, b: Entry) {
  return a.id === b.id || (!!a.staffId && !!a.studentId && a.staffId === b.staffId && a.studentId === b.studentId)
}

export function conversations(messages: Entry[]) {
  const threads = new Map<string, Entry[]>()
  for (const message of messages) {
    const key = message.studentId && message.staffId ? message.staffId + '/' + message.studentId : message.id
    const thread = threads.get(key)
    if (thread) thread.push(message)
    else threads.set(key, [message])
  }
  return [...threads.values()]
}

export function validText(value: string, max = 4000) {
  return value.length <= max && !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e]|<\/?[a-z][^>]*>|^\s*(?:data|javascript|vbscript|file|blob):/i.test(value)
}

export function schedulingQuestion(input: string) {
  const text = input.toLowerCase().replace(/[\u064b-\u065f\u0670ـ]/g, '').replace(/[أإآ]/g, 'ا')
  return /\breschedul\w*\b/.test(text) ||
    (/\b(?:postpone\w*|mov(?:e|ing)\w*|switch\w*|chang(?:e|ing)\w*)\b/.test(text) &&
      /\b(?:class(?:es)?|lessons?|sessions?|times?|slots?|schedule|appointments?)\b/.test(text)) ||
    (/(?:غير|تغيير|تعديل|اجل|تاجيل|نقل|بدل|تبديل|اخر|تقديم)/.test(text) &&
      /(?:ميعاد|موعد|مواعيد|وقت|حلقه|حلقة|حصه|حصة)/.test(text))
}

type Kind = 'message' | 'ack' | 'template' | 'resource' | 'shared' | 'completion'
export function create(actor: Actor, uid: CreateId, kind: Kind, address: Address, fields: Entry['fields']): Mutation {
  const { staffId, studentId } = address
  return { collection: 'entries', record: {
    id: uid(kind), kind, authorId: actor.id, createdAt: new Date().toISOString(),
    ...(studentId && { studentId }), ...(staffId && { staffId }), fields,
  } }
}

export const categories = ['comment', 'answer', 'request'] as const
export type Category = typeof categories[number]
export type ImageNote = { attachment: string; fileName: string }
export type MediaDraft = { clip?: Clip; image?: ImageNote }

export function boardDraft(w: Workspace, studentId?: string, image?: string) {
  if ((!w.teacher && !w.parent) || !studentId || !image) return
  const contact = w.contacts.find(c => c.studentId === studentId && c.staffId)
  const info = attachmentInfo(image)
  if (!contact || !info || !info.mime.startsWith('image/')) return
  return { key: contact.key, image: { attachment: image, fileName: 'whiteboard.' + info.ext } }
}

export function categoryOf(entry: Entry): Category {
  const value = entry.fields.category as Category
  return categories.includes(value) ? value : 'comment'
}

export function mediumOf(entry: Entry) {
  if (entry.fields.voice) return 'voice'
  if (entry.fields.attachment?.startsWith('data:application/pdf;')) return 'file'
  return entry.fields.attachment ? 'image' : 'text'
}

export function archived(w: Workspace, direction: string, medium: string, category: string) {
  return w.messages.filter(e => {
    const sent = e.authorId === w.actor.id
    const received = !sent && (w.parent ? !e.staffId || e.authorId === e.staffId : e.staffId === w.actor.id)
    return (direction === 'sent' ? sent : received) && (medium === 'all' || mediumOf(e) === medium) &&
      (category === 'all' || categoryOf(e) === category)
  })
}

export function readings(w: Workspace, studentId?: string) {
  if (!w.parent || (studentId !== undefined && !w.students.some(s => s.id === studentId))) return []
  return w.shared.filter(item => studentId === undefined || item.studentId === studentId)
}

/** Resolve the original conversation again on navigation, including after a roster change. */
export function threadAssignments(w: Workspace, messageId?: string) {
  if (!w.parent || !messageId) return
  const message = w.messages.find(e => e.id === messageId)
  if (!message?.studentId || !message.staffId) return
  const contact = w.contacts.find(c => c.studentId === message.studentId && c.staffId === message.staffId)
  if (!contact?.student) return
  const items = w.shared.filter(e => e.studentId === message.studentId && e.staffId === message.staffId)
  if (items.length) return { student: contact.student, items }
}

export function assignmentState(w: Workspace, item: Entry) {
  const matches = (e: Entry) => item.kind === 'shared' && e.fields.assignmentId === item.id &&
    e.studentId === item.studentId && e.staffId === item.staffId
  const completed = w.completions.filter(matches)
  const own = completed.find(e => e.authorId === w.actor.id)
  const done = completed.some(e => e.fields.done === '1')
  const answers = w.messages.filter(matches)
  const editable = w.parent && w.contacts.some(c => c.studentId === item.studentId && c.staffId === item.staffId) &&
    (!done || own?.fields.done === '1')
  return { done, own, answers, editable }
}

// A completion is an independent statement by the family. Answering or
// opening a file alone never marks the assignment as completed.
export function toggleAssignment(w: Workspace, id: string, uid: CreateId): Mutation[] {
  const item = w.shared.find(e => e.id === id)
  if (!item) return []
  const { own, editable } = assignmentState(w, item)
  if (!editable) return []
  const fields = { assignmentId: id, done: own?.fields.done === '1' ? '0' : '1' }
  return own ? [{ collection: 'entries', record: { ...own, updatedAt: new Date().toISOString(), fields } }] :
    [create(w.actor, uid, 'completion', { studentId: item.studentId, staffId: item.staffId }, fields)]
}

export function messageBatch(w: Workspace, keys: string[], title: string, body: string, required: boolean,
  uid: CreateId, category: Category = 'comment', { clip, image }: MediaDraft = {}, assignmentId?: string) {
  if (!keys.length || keys.length > 500 || new Set(keys).size !== keys.length ||
      (!w.office && (required || keys.length > 1)) || (!body.trim() && ((!clip && !image) || required)) ||
      !validText(body) || !validText(title, 160) || !categories.includes(category)) return []
  if (clip && (image || !voiceInfo(clip.voice) || !/^[1-9]\d?$/.test(clip.voiceSeconds) ||
      Number(clip.voiceSeconds) > recordingSeconds)) return []
  if (image && (!attachmentInfo(image.attachment)?.mime.startsWith('image/') || !validText(image.fileName, 240))) return []
  const recipients = w.contacts.filter(c => keys.includes(c.key))
  if (keys.length !== recipients.length) return []
  if (assignmentId !== undefined && !(w.parent && category === 'answer' && recipients.length === 1 &&
    w.shared.some(e => e.id === assignmentId && e.studentId === recipients[0].studentId && e.staffId === recipients[0].staffId))) return []
  const fields = {
    ...(assignmentId && { assignmentId }),
    title: title.trim(), body: body.trim(), required: required ? '1' : '0', category, senderName: w.actor.name,
    ...(clip && { voice: clip.voice, voiceSeconds: clip.voiceSeconds }),
    ...(image && { attachment: image.attachment, fileName: image.fileName }),
  }
  return recipients.map(contact => create(w.actor, uid, 'message', contact, fields))
}

// Count the entire atomic request, including UTF-8 text and repeated attachments.
export function fitsBatch(changes: Mutation[], revision: number) {
  const limit = 6 * 1024 * 1024
  // Fail early without allocating hundreds of copies of a large attachment.
  let minimum = 0
  for (const change of changes) {
    if (change.collection !== 'entries') continue
    minimum += change.record.fields.attachment?.length || 0
    minimum += change.record.fields.voice?.length || 0
    if (minimum > limit) return false
  }
  const json = JSON.stringify({ revision, changes })
  if (json.length > limit) return false
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(json).length <= limit
  // Some native runtimes lack a global TextEncoder.
  let size = 0
  for (const char of json) {
    const point = char.codePointAt(0)!
    size += point < 128 ? 1 : point < 2048 ? 2 : point < 65536 ? 3 : 4
    if (size > limit) return false
  }
  return true
}

export function canEdit(w: Workspace, entry: Entry) {
  return (entry.kind === 'template' || entry.kind === 'resource') && (w.office ||
    (w.teacher && entry.staffId === w.actor.id && entry.authorId === w.actor.id))
}

export function saveItem(w: Workspace, kind: 'template' | 'resource', fields: Entry['fields'], uid: CreateId, old?: Entry): Mutation[] {
  if (!w.office && !w.teacher) return []
  if (w.teacher && kind === 'resource') fields = { ...fields, approved: '0' }
  if (old) {
    if (old.kind !== kind || !canEdit(w, old)) return []
    return [{ collection: 'entries', record: { ...old, updatedAt: new Date().toISOString(), fields } }]
  }
  return [create(w.actor, uid, kind, w.teacher ? { staffId: w.actor.id } : {}, fields)]
}
