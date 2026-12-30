import { validBooking } from '../src/requests/reservations.ts'
import { validWithdrawalQuote } from '../src/requests/withdrawal.ts'
import type { Academy, Actor, Collection, Evaluation, Mutation, Passage, Registration, Route, TermMessage, Ticket } from '../src/core/types.ts'
import metadata from '../packages/quran/data/metadata.json' with { type: 'json' }
import quran from '../packages/quran/data/uthmani.json' with { type: 'json' }
import { attended, completeFootball, detailedKeys, quranKeys } from '../src/core/assessment.ts'
import { spokenWordCount } from '../packages/quran/words.ts'
import { check } from './errors.ts'
import { voiceInfo } from '../src/community/voiceFormat.ts'

type Rule = (value: unknown) => boolean
type Schema<T> = { [K in keyof T]-?: Rule }

export function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function shape<T extends object>(schema: Schema<NoInfer<T>>): (value: unknown) => value is T {
  const rules = Object.entries(schema) as [string, Rule][]
  return (value): value is T => object(value) &&
    Object.keys(value).every(key => Object.hasOwn(schema, key)) &&
    rules.every(([key, rule]) => rule(value[key]))
}

const optional = (rule: Rule): Rule => value => value === undefined || rule(value)
const oneOf = (...choices: string[]): Rule => v => typeof v === 'string' && choices.includes(v)
const integer = (min: number, max: number): Rule => v =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= max
const bool: Rule = v => typeof v === 'boolean'
const text = (max: number, required = false) => (v: unknown): v is string =>
  typeof v === 'string' && v.length <= max && (!required || !!v.trim()) &&
  !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e]/u.test(v)
const label = text(160, true)
const body = text(4000)
const list = (rule: Rule, max: number, min = 0): Rule => v =>
  Array.isArray(v) && v.length >= min && v.length <= max && new Set(v).size === v.length && v.every(rule)

export const id = (v: unknown): v is string => typeof v === 'string' &&
  /^[a-zA-Z0-9][\w.:-]{0,119}$/.test(v) && !Object.hasOwn(Object.prototype, v)
export const loginCode = (v: unknown): v is string => text(96, true)(v) && !/\s/.test(v)
export const loginRole = (v: unknown): v is Exclude<Actor['role'], 'visitor'> =>
  oneOf('teacher', 'coordinator', 'manager', 'parent')(v)
export const personName = (v: unknown): v is string => label(v) && !/[\r\n]/.test(v)
export const email = (v: unknown): v is string => text(254, true)(v) && /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/u.test(v)
const phone: Rule = v => text(32)(v) && /^\+?[\p{Nd} ()-]+$/u.test(v) &&
  /^[\p{Nd}]{7,16}$/u.test(v.replace(/[+ ()-]/g, ''))
const day: Rule = v => typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) &&
  Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v
const time: Rule = v => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v)
const instant: Rule = v => typeof v === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,3})?Z$/.test(v) &&
  day(v.slice(0, 10)) && time(v.slice(11, 16)) && Number.isFinite(Date.parse(v))
const activity = oneOf('online', 'onsite', 'football', 'camp', 'course', 'nursery')
const score: Rule = v => typeof v === 'number' && v >= 0 && v <= 10
const footballScore = optional(integer(0, 10))
const football = shape<NonNullable<Evaluation['football']>>({
  skill: footballScore, fitness: footballScore, teamwork: footballScore, conduct: footballScore,
})
const range = shape<Passage>({ surah: integer(1, 114), from: integer(1, 286), to: integer(1, 286) })
const passage: Rule = v => range(v) && v.from <= v.to && v.to <= metadata.surahs[v.surah - 1].ayahCount
const mark = shape<NonNullable<Evaluation['marks']>[number]>({
  surah: integer(1,114), ayah: integer(1,286), word: optional(integer(1, 300)), status: oneOf('practice','mastered'),
})
const correction: Rule = v => {
  if (!mark(v)) return false
  const chapter = metadata.surahs[v.surah - 1]
  if (v.ayah > chapter.ayahCount) return false
  return v.word === undefined || v.word <= spokenWordCount(quran.verses[chapter.start + v.ayah - 2])
}
const meeting: Rule = v => {
  if (v === '') return true
  if (!text(2048, true)(v) || !/^https:\/\//i.test(v) || /[\\\s]/.test(v)) return false
  const url = URL.parse(v)
  return !!url && !url.username && !url.password && !url.port &&
    /^(?:meet\.google\.com|teams\.microsoft\.com|teams\.live\.com|(?:[a-z0-9-]+\.)*zoom\.(?:us|com))$/.test(url.hostname)
}
const route = shape<Route>({
  name: oneOf('home','programs','program','register','registered','login','activate','privacy','refund','contact','about','help','search',
    'today','schedule','lesson','excuse','change','plan','reports','report','family','profile','link','email','learning',
    'notices','subscriptions','request','attendance','roster','evaluate','work','requests','enrollments','oversight',
    'staff','settings','createSession','student','staffReport','payments','payroll','finance','messages','library',
    'faculty','availability','quality','tools','rules','archive'),
  game: optional(oneOf('match','missing','order','next','listen')),
  id: optional(id), sub: optional(text(120)), activity: optional(activity), role: optional(oneOf('visitor','parent','teacher','coordinator','manager')),
})
const extra: Rule = v => object(v) && Object.keys(v).length <= 32 &&
  Object.entries(v).every(([key, field]) => text(80, true)(key) && !Object.hasOwn(Object.prototype, key) && text(1000)(field))
function file(value: unknown, avatar: boolean) {
  if (value === '') return true
  const max = avatar ? 300 * 1024 : 1536 * 1024
  if (!text(max * 4 / 3 + 40)(value)) return false
  const match = /^data:(image\/(?:jpeg|png|webp)|application\/pdf);base64,([a-zA-Z0-9+/]+={0,2})$/.exec(value)
  if (!match || match[2].length > max * 4 / 3) return false
  const data = Buffer.from(match[2], 'base64')
  if (data.length > max || data.toString('base64') !== match[2]) return false
  if (match[1] === 'image/jpeg') return data.subarray(0, 3).toString('hex') === 'ffd8ff'
  if (match[1] === 'image/png') return data.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
  if (match[1] === 'application/pdf') return !avatar && data.subarray(0, 5).toString() === '%PDF-'
  return avatar && data.subarray(0, 4).toString() === 'RIFF' && data.subarray(8, 12).toString() === 'WEBP'
}

const fields: Rule = value => object(value) && Object.keys(value).length <= 64 &&
  Object.entries(value).every(([key, field]) => {
    if (!/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(key) || Object.hasOwn(Object.prototype, key)) return false
    if (key === 'attachment' || key === 'supportAttachment') return file(field, false)
    if (key === 'voice') return !!voiceInfo(field)
    if (!text(8000)(field) || /<\/?[a-z][^>]*>|^\s*(?:data|javascript|vbscript|file|blob):/i.test(field)) return false
    if (field && /(?:url|link|href)$/i.test(key)) {
      const url = URL.parse(field)
      return url?.protocol === 'https:' && !url.username && !url.password && /^https:\/\//i.test(field) && !/[\s\\]/.test(field)
    }
    return true
  })

const validators: { [K in Collection]: (v: unknown) => v is Academy[K][number] } = {
  students: shape({
    id, name: personName, nameEn: text(160), code: loginCode, email: v => v === '' || email(v),
    avatar: optional(v => file(v, true)),
    teacherId: id, activity, branch: text(160), level: text(160), phone: optional(v => v === '' || phone(v)), age: optional(integer(1, 120)),
  }),
  people: shape({ id, name: personName, nameEn: text(160), role: oneOf('teacher','coordinator','manager'), active: bool }),
  lessons: shape({
    season: optional(oneOf('ramadan','fitr','adha')),
    id, studentIds: list(id, 300, 1), teacherId: id, activity, title: label, titleEn: text(200), date: day, time,
    duration: integer(1, 720), status: oneOf('scheduled','complete','cancelled'),
    meetingUrl: optional(meeting), browserUrl: optional(meeting), meetingId: optional(text(100)),
    location: optional(text(500)), note: optional(body),
  }),
  evaluations: shape({
    football: optional(football),
    quran: optional(shape<NonNullable<Evaluation['quran']>>({
      memorization: optional(score), revision: optional(score), tajweed: optional(score),
      commitment: optional(score), manners: optional(score),
    })),
    work: optional(shape<NonNullable<Evaluation['work']>>({
      memorized: optional(text(500, true)), revised: optional(text(500, true)), curriculum: optional(text(500, true)),
    })),
    schoolPercent: optional(v => typeof v === 'number' && v >= 0 && v <= 100),
    marks: optional(list(correction, 1000)),
    id, lessonId: id, studentId: id, teacherId: id, attendance: oneOf('present','late','absent','excused'),
    memorization: score, revision: score, tajweed: score, behavior: score, notes: body,
    assignment: optional(passage), review: optional(passage), createdAt: instant, published: bool,
  }),
  plan: shape({ id, studentId: id, date: day, kind: oneOf('memorize','revise','listen'), passage, done: bool, note: optional(body) }),
  tickets: shape({
    booking: optional(validBooking),
    appliedLessonIds: optional(list(id, 498, 1)),
    officeContact: optional(oneOf('phone','message','inPerson')),
    receiptRequested: optional(v=>v===true),
    batchId: optional(id), requestedWeeks: optional(integer(1,5)),
    scheduleReason: optional(oneOf('ramadan','school','holiday','prayer','other')),
    changeType: optional(oneOf('temporary','permanent','duration','extra')), duration: optional(integer(1,720)), starts: optional(day),
    preStart:optional(v=>v===true), withdrawalQuote:optional(validWithdrawalQuote),
    stopTerm: optional(shape<NonNullable<Ticket['stopTerm']>>({id, activity, start: day, end: day})),
    id, kind: oneOf('reactivate','excuse','change','makeup','link','email','support','renew','pause','withdraw'),
    studentId: id, lessonId: optional(id), message: text(4000, true), requestedDate: optional(day), requestedTime: optional(time),
    status: oneOf('pending','approved','rejected','cancelled'), createdAt: instant, handledAt: optional(instant),
    handledBy: optional(id), response: optional(body), submittedBy: id,
    requestedEmail: optional(email), siblingCode: optional(loginCode), linkedStudentId: optional(id),
  }),
  registrations: shape({
    id, activity, name: personName, age: integer(1, 120), phone, email: v => v === '' || email(v), guardian: text(160),
    branch: text(160), level: text(160), notes: body, preferredDays: list(text(80, true), 7),
    preferredTime: text(100), createdAt: instant, status: oneOf('pending','contacted','accepted','declined'),
    assignedTeacher: optional(id), acceptedStudentId: optional(id), response: optional(body), extra: optional(extra),
  }),
  notices: shape({
    termMessage: optional(shape<TermMessage>({termId:id, month:text(7,true), issuedAt:instant, activity, start:day, end:day})),
    id, studentId: id, title: label, titleEn: optional(text(200)), body: text(4000, true), bodyEn: optional(body),
    date: day, read: bool, route: optional(route),
  }),
  work: shape({ id, staffId: id, date: day, title: label, body, completed: bool, createdAt: instant }),
  progress: shape({
    id, studentId: id, type: oneOf('read','quiz','review'), label: text(500, true),
    score: optional(v => typeof v === 'number' && v >= 0 && v <= 100), createdAt: instant,
  }),
  subscriptions: shape({ id, studentId: id, activity, start: day, end: day, sessions: integer(0, 10000), status: oneOf('active','paused','expired') }),
  entries: shape({
    id, authorId: id, recipientId: optional(id), studentId: optional(id), staffId: optional(id), createdAt: instant,
    updatedAt: optional(instant), fields,
    kind: oneOf('balance','teacherRequirement','teacherReview','groupApplicant','zoomClarification','workMinutes','postponement','tuition','bookingFees','payRate','payWallet','expenseTemplate','ownerSnapshot','usdQuote','studentTransfer','transferSplit','splitReview','teacherCoordinator',
      'receipt','expense','salary','budget','paymentMethod','message','ack','template','resource','trainingPhoto','shared','completion',
      'faculty','slot','quality','points','rating','reminder','monthly','nomination','archive'),
  }),
}

export function isRecord<K extends Collection>(collection: K, record: unknown): record is Academy[K][number] {
  return validators[collection](record)
}

export function checkRubric(row: Evaluation, activity: Academy['lessons'][number]['activity']) {
  const noQuranGrades = quranKeys.every(key => row[key] === 0)
  if (row.quran) {
    check(noQuranGrades, 'Choose one scoring format.')
    if (row.published && row.schoolPercent === undefined)
      check(detailedKeys.some(key => row.quran?.[key] !== undefined), 'Enter at least one score.')
  }
  if (!attended(row.attendance)) check(noQuranGrades && !row.football && !row.quran && !row.work && row.schoolPercent === undefined, 'Absences have no scores.')
  if (activity === 'football') {
    check(noQuranGrades && !row.quran && !row.work && row.schoolPercent === undefined && !row.marks && !row.assignment && !row.review, 'Football training cannot include Quran assessments.')
    if (row.published && attended(row.attendance))
      check(completeFootball(row.football), 'Enter all four football scores before publishing.')
  } else check(!row.football, 'Football scores require a football lesson.')
}

export function registration(value: unknown): Registration {
  check(validators.registrations(value), 'Invalid registration details.')
  check(value.status === 'pending' && value.assignedTeacher === undefined &&
    value.acceptedStudentId === undefined && value.response === undefined)
  check(/\p{L}/u.test(value.name) && (value.age >= 18 || /\p{L}/u.test(value.guardian)), 'Check student and guardian names.')
  if (value.activity === 'nursery') check(value.age >= 2 && value.age <= 5, 'Check nursery applicant age.')
  if (value.activity === 'camp') check(value.age >= 7 && value.age <= 12, 'Check camp applicant age.')
  check(value.preferredTime === '' || time(value.preferredTime), 'Check time preference.')
  return value
}

export function batch(value: unknown): {revision: number, changes: Mutation[]} {
  check(object(value) && integer(0, Number.MAX_SAFE_INTEGER)(value.revision))
  check(Array.isArray(value.changes) && value.changes.length >= 1 && value.changes.length <= 500)
  const seen = new Set<string>()
  for (const mutation of value.changes as unknown[]) {
    check(object(mutation) && typeof mutation.collection === 'string' && Object.hasOwn(validators, mutation.collection))
    const collection = mutation.collection as Collection
    const record = mutation.record
    check(validators[collection](record), 'Invalid record in ' + collection + '.')
    if (collection === 'entries' && 'fields' in record && record.fields.voice !== undefined)
      check(record.kind === 'message', 'Voice clips belong to messages only.')
    const key = collection + '/' + record.id
    check(!seen.has(key), 'Duplicate record in batch.')
    seen.add(key)
  }
  return { revision: value.revision as number, changes: value.changes as Mutation[] }
}
