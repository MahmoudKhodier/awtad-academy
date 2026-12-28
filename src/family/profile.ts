import {attachmentInfo} from '../community/attachment'
import {owns} from '../requests/scope'
import {digits} from '../core/time'
import type {Mutation, Notice, Route, RouteName, ScreenProps} from '../core/types'

type Scope = Pick<ScreenProps, 'actor' | 'data' | 'student'>

// The demo snapshot can include other families. Resolve the selection anew after a refresh.
export function familyMembers({actor, data, student}: Scope) {
  const students = actor.role === 'parent' && actor.id
    ? data.students.filter(s => !!s.id && actor.studentIds.includes(s.id)) : []
  return {students, selected: students.find(s => s.id === student?.id)}
}

export function switchStudent(p: Scope & Pick<ScreenProps, 'selectStudent' | 'go' | 'busy'>, id: string) {
  const {students, selected} = familyMembers(p)
  if (p.busy || !selected || id === selected.id || !students.some(s => s.id === id)) return
  p.selectStudent(id)
  p.go('today')
}

export function maskedPhone(value?: string) {
  const number = digits(value ?? '').replace(/\D/g, '')
  return number.length >= 7 ? '•••• ' + number.slice(-4) : '—'
}

export function studentNotices(p: Scope) {
  const {selected} = familyMembers(p)
  return selected ? p.data.notices.filter(n => n.studentId === selected.id)
    .sort((a, b) => b.date.localeCompare(a.date)) : []
}

// Limit each save even with long bilingual messages. The API accepts 500 rows and 6 MiB.
export function readBatch(p: Scope, ids: ReadonlySet<string>) {
  return studentNotices(p).filter(n => !n.read && ids.has(n.id)).slice(0, 100)
    .map(n => ({collection: 'notices' as const, record: {...n, read: true}}))
}

const pages: RouteName[] = [
  'today', 'schedule', 'plan', 'reports', 'family', 'profile', 'learning', 'subscriptions',
  'request', 'help', 'contact', 'change', 'excuse', 'link', 'email', 'payments',
  'messages', 'library', 'availability', 'quality', 'rules',
]

// Only reconstruct recognized parameters. Never forward a notice's raw route to go().
export function noticeTarget(p: Scope, notice: Notice): Route | undefined {
  const {selected} = familyMembers(p)
  const r = notice.route
  if (!selected || selected.id !== notice.studentId || !r ||
      (r.role !== undefined && r.role !== 'parent') || r.activity !== undefined || r.sub !== undefined) return
  const {name, id} = r
  const lesson = (key: string) => p.data.lessons.some(l => l.id === key && l.studentIds.includes(selected.id))
  if (name === 'lesson' || name === 'report') {
    if (!id) return
    if (name === 'lesson' ? lesson(id) : p.data.evaluations.some(e =>
      e.id === id && e.studentId === selected.id && e.published && lesson(e.lessonId))) return {name, id}
    return
  }
  if (!pages.includes(name)) return
  if (id === undefined || id === selected.id) return {name}
  if (!id) return
  if ((name === 'excuse' || name === 'change') && lesson(id)) return {name, id}
  if ((name === 'learning' || name === 'plan') &&
      p.data.plan.some(item => item.id === id && item.studentId === selected.id)) return {name, id}
  if (name === 'request' && p.data.tickets.some(t =>
    t.id === id && owns(p.actor,selected,t))) return {name, id}
  if (name === 'subscriptions' &&
      p.data.subscriptions.some(s => s.id === id && s.studentId === selected.id)) return {name, id}
}

export function portraitCrop(width: number, height: number) {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) ||
      width <= 0 || height <= 0 || width * height > 32_000_000) return
  const side = Math.min(width, height)
  return {originX: Math.floor((width - side) / 2), originY: Math.floor((height - side) / 2),
    width: side, height: side}
}

const jpeg = 'data:image/jpeg;base64,'
const maxEncoded = 300 * 1024 * 4 / 3
export function portraitUri(base64?: string) {
  if (!base64 || base64.length <= 4 || base64.length > maxEncoded) return
  const uri = jpeg + base64
  if (attachmentInfo(uri)?.ext === 'jpg') return uri
}

export type PhotoChange = {
  actorId: string
  studentId: string
  before: string
  after: string
  kind: 'choose' | 'remove' | 'undo'
}

export function photoMutation(p: Scope, change: PhotoChange): Mutation | undefined {
  const {selected} = familyMembers(p)
  if (!selected || selected.id !== change.studentId || p.actor.id !== change.actorId ||
      (selected.avatar ?? '') !== change.before) return
  const {kind, after} = change
  if (kind === 'remove' && after !== '') return
  if (kind === 'choose' && portraitUri(after.slice(jpeg.length)) !== after) return
  // Undo can restore a pre-existing PNG or WebP accepted by the school.
  if (kind === 'undo' && after) {
    const body = after.slice(after.indexOf(',') + 1)
    if (body.length > maxEncoded || body.length % 4 !== 0) return
    const webp = after.startsWith('data:image/webp;base64,') && /^UklGR[A-Za-z0-9+/]{6}XRUJQ[A-Za-z0-9+/]+={0,2}$/.test(body)
    if (!webp && !(after.startsWith('data:image/') && attachmentInfo(after))) return
  }
  return {collection: 'students', record: {...selected, avatar: after}}
}
