import type { Academy, Actor, Entry, Student, T } from '../core/types.ts'
import { digits, normalize, uid } from '../core/time.ts'

export type Reading = 'yes' | 'no' | 'unknown'
export type Status = 'open' | 'archived'
export type Draft = {
  name:string; phone:string; age:string; branch:string; reading:Reading
  point:string; note:string; pupilId:string
}
export type Applicant = Entry & {kind:'groupApplicant'; fields:Entry['fields'] & {status:Status; reading:Reading}}
const keys = ['name','phone','age','branch','reading','point','note','pupilId','status']

function plain(text:string, max:number, multi=false) {
  return typeof text === 'string' && text.length > 0 && text.length <= max && text === text.trim() &&
    !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(text) &&
    (multi || !/[\r\n\t\u2028\u2029]/.test(text)) &&
    !/<\/?[a-z][^>]*>|^(?:data|javascript|vbscript|file|blob):/i.test(text)
}
export const validBranch = (branch:string) => plain(branch,160) && !/[*\p{Cc}\p{Cf}]/u.test(branch)
const phoneDigits = (phone:string) => digits(phone).replace(/[+ ()-]/g,'')
export const maskedPhone = (phone:string) => '•••• ' + phoneDigits(phone).slice(-4)

// The editor and server use the same canonical fields. No contact data goes into error messages.
export function fieldIssue(f:Entry['fields'], t:T) {
  if (Object.keys(f).some(k => !keys.includes(k)) || !['open','archived'].includes(f.status))
    return t('راجع حالة الطلب وحقوله.', 'Check the application status and fields.')
  if (!validBranch(f.branch)) return t('اختر الفرع أو اكتب اسمه.', 'Choose a branch or enter its name.')
  if (!plain(f.name,160)) return t('اكتب اسم الطالب في سطر واحد.', 'Enter the student’s name on one line.')
  if (!plain(f.phone,32) || !/^\+?[0-9 ()-]+$/.test(digits(f.phone)) || !/^[0-9]{7,16}$/.test(phoneDigits(f.phone)))
    return t('اكتب رقم هاتف من 7 إلى 16 رقمًا.', 'Enter a phone number with 7 to 16 digits.')
  if (typeof f.age !== 'string' || !/^[1-9]\d{0,2}$/.test(f.age) || Number(f.age) > 120)
    return t('اكتب السن بالسنوات من 1 إلى 120.', 'Enter an age in years from 1 to 120.')
  if (!plain(f.point,240)) return t('اكتب موضع الحفظ أو «لم يبدأ بعد».', 'Enter a memorization point or “Not started”.')
  if (!['yes','no','unknown'].includes(f.reading))
    return t('حدّد إجادة القراءة من المصحف.', 'Choose a reading level.')
  if (f.note !== undefined && !plain(f.note,1000,true))
    return t('اكتب ملاحظات نصية حتى 1000 حرف.', 'Use up to 1,000 characters of plain text for notes.')
  if (f.pupilId !== undefined && (!plain(f.pupilId,120) || !/^[a-zA-Z0-9][\w.:-]*$/.test(f.pupilId)))
    return t('اختر ملف طالب من الفرع نفسه.', 'Select a student profile from the same branch.')
}

export function isOffice(actor:Actor, data:Academy) {
  return (actor.role === 'manager' || actor.role === 'coordinator') &&
    data.people.some(p => p.id === actor.id && p.role === actor.role && p.active)
}

export function localPupil(actor:Actor, data:Academy, branch:string, id:string) {
  return (actor.branchScope === undefined || actor.branchScope === branch) &&
    actor.studentIds.includes(id) && data.students.some(s => s.id === id && s.branch === branch)
}

export function visibleTo(actor:Actor, entry:Entry, data:Academy):entry is Applicant {
  if (entry.kind !== 'groupApplicant' || entry.studentId !== undefined || entry.staffId !== undefined ||
      entry.recipientId !== undefined || !isOffice(actor,data) || fieldIssue(entry.fields,(_,en)=>en)) return false
  // Keep the source branch fixed. A transferred student's old application is
  // hidden from both branch offices until a school-wide user removes the link.
  const {branch,pupilId} = entry.fields
  return actor.branchScope === undefined ||
    (branch === actor.branchScope && (!pupilId || localPupil(actor,data,branch,pupilId)))
}

export function availableStudents(actor:Actor, data:Academy) {
  if (!isOffice(actor,data)) return []
  const ids = new Set(actor.studentIds)
  return data.students.filter(s => ids.has(s.id) && (actor.branchScope === undefined || actor.branchScope === s.branch))
}

export function branches(actor:Actor, data:Academy, applicants:Applicant[]) {
  if (!isOffice(actor,data)) return []
  if (actor.branchScope !== undefined) return [actor.branchScope]
  return [...new Set([...availableStudents(actor,data).map(s => s.branch),
    ...data.registrations.map(r => r.branch), ...applicants.map(e => e.fields.branch)].filter(validBranch))].sort()
}

export function draft(branch:string, item?:Applicant):Draft {
  const f = item?.fields
  return {branch:f?.branch ?? branch, name:f?.name ?? '', phone:f?.phone ?? '', age:f?.age ?? '',
    point:f?.point ?? '', reading:f?.reading ?? 'unknown', note:f?.note ?? '', pupilId:f?.pupilId ?? ''}
}

export function applicantFields(d:Draft, status:Status) {
  return {name:d.name.trim(), phone:digits(d.phone.trim()), age:digits(d.age.trim()),
    branch:d.branch.trim(), point:d.point.trim(), reading:d.reading, status,
    ...(d.note.trim() ? {note:d.note.trim()} : {}), ...(d.pupilId ? {pupilId:d.pupilId} : {})}
}

export function applicant(actor:Actor, d:Draft, status:Status, old?:Applicant, now=new Date()):Applicant {
  const timestamp = now.toISOString()
  const record = old ? {...old,updatedAt:timestamp} :
    {id:uid('group'),authorId:actor.id,createdAt:timestamp}
  return {...record,kind:'groupApplicant',fields:applicantFields(d,status)}
}

export function matchesQuery(query:string, phone:string|undefined, ...fields:string[]) {
  const words = normalize(query)
  if (!words) return true
  const text = normalize(fields.join(' '))
  const number = phoneDigits(phone ?? '')
  const digitsOnly = phoneDigits(words)
  if (/^\d+$/.test(digitsOnly) && number.includes(digitsOnly)) return true
  return words.split(' ').every(word => text.includes(word) || (!!phoneDigits(word) && number.includes(phoneDigits(word))))
}

export function findApplicants(items:Applicant[], status:Status, query:string, students:Student[]) {
  const profiles = new Map(students.map(s => [s.id,s]))
  return items.filter(({fields:f}) => {
    if (f.status !== status) return false
    const student = profiles.get(f.pupilId)
    const names = student?.branch === f.branch ? [student.name,student.nameEn,student.code] : []
    return matchesQuery(query, f.phone, f.name, f.branch, f.point, ...names)
  }).sort((a,b) => status === 'open' ? a.createdAt.localeCompare(b.createdAt) :
    (b.updatedAt ?? b.createdAt).localeCompare(a.updatedAt ?? a.createdAt))
}
