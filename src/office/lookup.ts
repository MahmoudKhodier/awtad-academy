import { branchFor } from '../catalog/application'
import { canonicalCode } from '../core/codes'
import { digits, normalize } from '../core/time'
import type { Academy, Actor, Registration, ScreenProps, Student, Ticket } from '../core/types'

// The server already projects the branch. Check both current constraints
// before offering a profile or a link from a refreshed list.
export function officeStudents(data:Academy,actor:Actor) {
  if (actor.branchScope===undefined) return data.students
  const assigned = new Set(actor.studentIds)
  return data.students.filter(s => s.branch===actor.branchScope && assigned.has(s.id))
}

// Display only whole groups. Conflict checks still use the original calendar.
function wholeGroups(data:Academy,students:Pick<Set<string>,'has'>) {
  return data.lessons.filter(l=>l.studentIds.length && l.studentIds.every(id=>students.has(id)))
}

export function officeLessons(data:Academy,actor:Actor) {
  if (actor.branchScope===undefined) return data.lessons
  return wholeGroups(data,new Set(officeStudents(data,actor).map(s=>s.id)))
}

// Home, the request list and Next request must agree with the detail view.
export function requestLookup(data:Academy,actor:Actor) {
  const students = new Map(officeStudents(data,actor).map(s=>[s.id,s]))
  const groups = actor.branchScope===undefined ? undefined : new Map(wholeGroups(data,students).map(l=>[l.id,l.studentIds]))
  const visible = (ticket:Ticket) => students.has(ticket.studentId) &&
    (!groups || ticket.lessonId===undefined || !!groups.get(ticket.lessonId)?.includes(ticket.studentId))
  return {students,visible}
}

// Search the two spellings used by the application form. Never use aliases
// to decide branch membership or change the spelling stored on a record.
const branchAliases = new Map<string,string>()
for (const [activity,branch] of [['online','first'],['onsite','first'],['onsite','fifth']] as const) {
  const ar = branchFor(a=>a,activity,branch)
  const en = branchFor((_,e)=>e,activity,branch)
  branchAliases.set(ar,en)
  branchAliases.set(en,ar)
}
export const branchAlias = (branch:string) => branchAliases.get(branch)

export function matches(query:string,...fields:(string|undefined)[]) {
  const all = normalize(fields.join(' '))
  return normalize(query).split(' ').every(word => all.includes(word))
}

// Phone formatting belongs to the phone field only. In particular, a student
// code can contain meaningful leading zeroes, dashes and other punctuation.
function phoneDigits(value='') {
  const number = digits(value.normalize('NFKC')).trim()
  return /^\+?[\d ()-]+$/.test(number) ? number.replace(/\D/g,'') : ''
}

export function contactMatches(query:string,phone:string|undefined,...fields:(string|undefined)[]) {
  const number = phoneDigits(phone)
  const search = phoneDigits(query)
  if (search && number.includes(search)) return true
  return matches(query,phone,number,...fields)
}

export function studentMatches(student:Student,query:string,...fields:(string|undefined)[]) {
  if (!query.trim()) return true
  return contactMatches(query,student.phone,student.name,student.nameEn,student.code,
    student.email,student.branch,branchAlias(student.branch),student.level,...fields)
}

// An applicant's guardian is useful for a search, but never establishes
// current authority. Follow only the explicit, visible acceptance link.
export function guardianNames({actor,data}:Pick<ScreenProps,'actor'|'data'>) {
  const names = new Map<string,string>()
  if (actor.role !== 'manager' && actor.role !== 'coordinator') return names
  const visible = new Set(actor.studentIds)
  const students = new Map(data.students.map(s => [s.id,s]))
  for (const item of data.registrations) {
    if (item.status !== 'accepted' || !item.guardian || !item.acceptedStudentId ||
        !visible.has(item.acceptedStudentId) || (actor.branchScope !== undefined && item.branch !== actor.branchScope)) continue
    const student = students.get(item.acceptedStudentId)
    if (student && item.activity === student.activity && item.branch === student.branch)
      names.set(student.id,item.guardian)
  }
  return names
}

// A teacher or status filter can hide the owner of the exact code, leaving
// just one partial match or legacy duplicate. Keep that row for manual choice.
export function studentLookup(items:Student[],query:string,roster=items) {
  const key = canonicalCode(query)
  const exact = key ? items.filter(s => canonicalCode(s.code) === key) : []
  const candidate = exact.length === 1 ? exact[0] : items.length === 1 ? items[0] : undefined
  const conflict = !!candidate && !!key && roster.some(s=>s.id!==candidate.id && canonicalCode(s.code)===key)
  const target = !conflict && normalize(query) ? candidate : undefined
  const first = new Set(exact)
  return {items:exact.length ? [...exact,...items.filter(s => !first.has(s))] : items,target,conflict}
}

export function possibleDuplicates(students:Student[],item:Registration) {
  const name = normalize(item.name)
  const phone = phoneDigits(item.phone)
  const email = item.email.trim().toLowerCase()
  return students.filter(s =>
    (normalize(s.name) === name || (!!s.nameEn && normalize(s.nameEn) === name)) &&
    ((phone && phone === phoneDigits(s.phone)) || (email && email === s.email.trim().toLowerCase())))
}
