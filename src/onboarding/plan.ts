import type {Academy, Activity, Entry, Person, Student, Subscription} from '../core/types'
import {canonicalCode} from '../core/codes.ts'
import {digits, today} from '../core/time.ts'
import {openingFields, openings} from '../balance/model.ts'
import {isCurrency, minorUnits, type Currency} from '../finance/money.ts'
import {nameKey, phoneKey, readActivity, readDay, readRole, type StudentField, type StudentRow, type TeamField, type TeamRow} from './columns.ts'

export const maxStudents = 2000, maxTeam = 300
export type ImportInput = {students:StudentRow[]; team:TeamRow[]; defaults?:{activity?:Activity; teacherId?:string}}
export type LoginRole = 'parent'|Person['role']
/** What the server knows about sign-in accounts. Never a password or an activation code. */
export type AccountInfo = {id:string; role:LoginRole; code:string; name:string; enabled:boolean; active:boolean; studentIds:string[]}

export type Problem = 'student'|'long'|'teacher'|'teacherTwice'|'activity'|'age'|'phone'|'codeUsed'|'codeFormat'|'email'|'dates'|'sessions'|
  'overlap'|'amount'|'bothSides'|'currency'|'repeated'|'accountOff'|'name'|'role'|'phoneUsed'|'studentTwice'
export type Concern = 'newTeacher'|'twoNames'|'noPhone'|'sameName'|'manager'|'noStaffPhone'|'balanceKept'
export type Note<K extends string> = {sheet:'students'|'team'; row:number; code:K; field?:StudentField|TeamField; value?:string; other?:string}
export type RowState = 'new'|'update'|'existing'|'error'
export type PreviewRow = {sheet:'students'|'team'; row:number; name:string; detail:string; state:RowState}
export type Counts = {students:number; guardians:number; staff:number; staffAccounts:number; subscriptions:number; balances:number; links:number}

export type NewAccount = {id:string; role:LoginRole; code:string; name:string; studentIds:string[]}
export type Plan = {
  people:Person[]; students:Student[]; filled:Student[]; subscriptions:Subscription[]; balances:Entry[]
  accounts:NewAccount[]; links:{account:string; student:string}[]
  problems:Note<Problem>[]; concerns:Note<Concern>[]; rows:PreviewRow[]; counts:Counts
}

const dangerous = /[\x00-\x1f\x7f\u202a-\u202e]/
const clean = (value?:string) => (value ?? '').replace(/\s+/g,' ').trim()
const validName = (value:string) => !!value && value.length<=160 && /\p{L}/u.test(value) && !dangerous.test(value)
const validEmail = (value:string) => value.length<=254 && /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/u.test(value)
function readAmount(value:string|undefined) {
  if (!value) return
  const text = digits(value).replace(/[\s,٬]|جنيه(?:ا|ًا)?|ج\.?(?:م\.?)?|egp|usd|\$|le/gi,'').replace(/٫/g,'.')
  // Accounting sheets often type 0 or a dash where nothing is owed.
  if (/^(?:0+(?:\.0+)?|-+)?$/.test(text)) return
  return minorUnits(text) ?? 'invalid'
}
/** Two spellings of one person, such as "أحمد علي" and "أحمد علي حسن". */
function samePerson(a:string,b:string) {
  const one = nameKey(a), two = nameKey(b)
  return one===two || one.startsWith(two+' ') || two.startsWith(one+' ')
}

/** Turn the academy's spreadsheet into new records. It only adds: a row that is
 * already in the school is skipped, so the same file can be uploaded again after
 * fixing a few rows. A row with a problem never blocks the others. */
export function planImport(input:ImportInput,data:Academy,current:AccountInfo[],make:{id:(prefix:string)=>string; author:string; now:string}):Plan {
  const accounts = current.map(a => ({...a})) // links below stay out of the caller's list
  const plan:Plan = {people:[],students:[],filled:[],subscriptions:[],balances:[],accounts:[],links:[],problems:[],concerns:[],rows:[],
    counts:{students:0,guardians:0,staff:0,staffAccounts:0,subscriptions:0,balances:0,links:0}}
  const day = today()
  const byLogin = new Map<string,AccountInfo|NewAccount>(accounts.map(a => [a.role+'/'+canonicalCode(a.code),a]))
  const byId = new Map(accounts.map(a => [a.id,a]))
  const noted = new Set<string>()
  function concern(note:Note<Concern>,once?:string) {
    const key = once ?? JSON.stringify([note.sheet,note.row,note.code])
    if (!noted.has(key)) {noted.add(key); plan.concerns.push(note)}
  }

  const staff = new Map<string,Person[]>()
  const addStaff = (person:Person) => {
    const key = person.role+'/'+nameKey(person.name)
    staff.set(key,[...(staff.get(key) ?? []),person])
  }
  data.people.filter(p => p.active).forEach(addStaff)
  const seenStaff = new Set<string>()
  for (const row of input.team) {
    const name = clean(row.name), role = readRole(row.role ?? ''), phone = row.phone ? phoneKey(row.phone) : undefined
    const issues:Note<Problem>[] = []
    const problem = (code:Problem,field:TeamField,other?:string) => issues.push({sheet:'team',row:row.row,code,field,value:clean(row[field]),other})
    if (!validName(name)) problem('name','name')
    if (!role) problem('role','role')
    if (row.phone && !phone) problem('phone','phone')
    const key = role+'/'+nameKey(name)
    if (role && seenStaff.has(key)) problem('repeated','name')
    const matches = staff.get(key) ?? []
    if (matches.length>1) problem('teacherTwice','name')
    const existing = matches[0], account = existing && byId.get(existing.id)
    const holder = role && phone ? byLogin.get(role+'/'+canonicalCode(phone)) : undefined
    if (holder && holder.id!==existing?.id) problem('phoneUsed','phone',holder.name)
    let state:RowState = 'error'
    if (issues.length || !role) plan.problems.push(...issues)
    else {
      seenStaff.add(key)
      const person = existing ?? {id:make.id('staff'),name,nameEn:'',role,active:true}
      if (!existing) {plan.people.push(person); addStaff(person)}
      if (!account && phone) {
        const created:NewAccount = {id:person.id,role,code:phone,name:person.name,studentIds:[]}
        plan.accounts.push(created); byLogin.set(role+'/'+canonicalCode(phone),created)
        plan.counts.staffAccounts++
        if (role==='manager') concern({sheet:'team',row:row.row,code:'manager',value:name})
      } else if (!account) concern({sheet:'team',row:row.row,code:'noStaffPhone',value:name})
      state = !existing ? 'new' : !account && phone ? 'update' : 'existing'
    }
    plan.rows.push({sheet:'team',row:row.row,name:name || '—',detail:[clean(row.role),phone].filter(Boolean).join(' · '),state})
  }

  const codes = new Set(data.students.map(s => canonicalCode(s.code)))
  for (const row of input.students) if (row.code) codes.add(canonicalCode(row.code))
  let serial = Math.max(1000,...data.students.map(s => Number(/^s(\d{4,8})$/.exec(canonicalCode(s.code))?.[1] ?? 0)))
  const nextCode = () => {
    do serial++; while (codes.has('s'+serial))
    codes.add('s'+serial)
    return 'S'+serial
  }
  const byCode = new Map(data.students.map(s => [canonicalCode(s.code),s]))
  const byName = new Map<string,Student[]>()
  const addName = (s:Student) => byName.set(nameKey(s.name),[...(byName.get(nameKey(s.name)) ?? []),s])
  data.students.forEach(addName)
  const families = new Map<string,Set<string>>() // student ID to guardian sign-in codes
  for (const a of accounts) if (a.role==='parent') for (const id of a.studentIds)
    families.set(id,(families.get(id) ?? new Set()).add(canonicalCode(a.code)))
  const terms = new Map<string,Subscription[]>()
  for (const s of data.subscriptions) if (s.status!=='expired') terms.set(s.studentId,[...(terms.get(s.studentId) ?? []),s])
  const inFile = new Set<string>(), created = new Set<string>()
  const teacherRole = 'teacher/'

  for (const row of input.students) {
    const issues:Note<Problem>[] = []
    const problem = (code:Problem,field:StudentField,other?:string) =>
      issues.push({sheet:'students',row:row.row,code,field,value:clean(row[field]),other})
    const name = clean(row.student), guardian = clean(row.guardian), code = clean(row.code)
    if (!validName(name)) problem('student','student')
    if (guardian && !validName(guardian)) problem('name','guardian')
    const phone = row.phone ? phoneKey(row.phone) : undefined
    if (row.phone && !phone) problem('phone','phone')

    // Match by code when the academy has one, otherwise by name and guardian phone.
    if (code && (/\s/.test(code) || code.length>96 || dangerous.test(code))) problem('codeFormat','code')
    const namesakes = byName.get(nameKey(name)) ?? []
    const related = (s:Student) => !!phone && (phoneKey(s.phone ?? '')===phone || !!families.get(s.id)?.has(canonicalCode(phone)))
    const uncontacted = (s:Student) => !s.phone && !families.has(s.id)
    let known = code ? byCode.get(canonicalCode(code)) : undefined
    if (known && !samePerson(known.name,name)) problem('codeUsed','code',known.name)
    if (!code) {
      // A child added earlier without a phone is the same child once the phone is filled in.
      const found = namesakes.filter(related), matches = found.length ? found : namesakes.filter(uncontacted)
      if (matches.length>1) problem('studentTwice','student')
      known = matches[0]
    }
    const identity = [known?.id ?? nameKey(name),known ? '' : code ? canonicalCode(code) : phone ?? ''].join('/')
    const codeKey = code && 'code/'+canonicalCode(code)
    // A match with someone added a few rows above is the same row typed twice.
    if (known && created.has(known.id) || inFile.has(identity) || codeKey && inFile.has(codeKey)) problem('repeated','student')

    let teacher:Person|undefined, newTeacher = false
    const teacherName = clean(row.teacher)
    if (!known) {
      if (teacherName) {
        const matches = staff.get(teacherRole+nameKey(teacherName)) ?? []
        if (matches.length>1) problem('teacherTwice','teacher')
        else if (matches.length) teacher = matches[0]
        else if (!validName(teacherName)) problem('name','teacher')
        else {teacher = {id:make.id('staff'),name:teacherName,nameEn:'',role:'teacher',active:true}; newTeacher = true}
      } else {
        teacher = data.people.find(p => p.id===input.defaults?.teacherId && p.active && p.role==='teacher')
        if (!teacher) problem('teacher','teacher')
      }
    }
    const activity = row.activity ? readActivity(row.activity) : known?.activity ?? input.defaults?.activity
    if (!activity) problem('activity','activity')
    const age = row.age ? Number(/^\d+/.exec(digits(row.age).trim())?.[0] ?? NaN) : undefined
    if (age!==undefined && !(age>=1 && age<=120)) problem('age','age')
    const email = clean(row.email)
    if (email && !validEmail(email)) problem('email','email')
    for (const key of ['branch','level'] as const) if (clean(row[key]).length>160 || dangerous.test(clean(row[key]))) problem('long',key)

    let term:Omit<Subscription,'id'|'studentId'>|undefined
    if (row.start || row.end || row.sessions) {
      const start = readDay(row.start ?? ''), end = readDay(row.end ?? '')
      const sessions = row.sessions && /^\d{1,4}$/.test(digits(row.sessions).trim()) ? Number(digits(row.sessions).trim()) : undefined
      if (!start || !end || end<start) problem('dates',!start ? 'start' : 'end')
      else if (sessions===undefined) problem('sessions','sessions')
      else if (activity) term = {activity,start,end,sessions,status:end<day ? 'expired' : 'active'}
    }
    const clash = known && term && data.subscriptions.find(s => s.studentId===known.id && s.activity===term!.activity && s.start<=term!.end && s.end>=term!.start)
    if (clash) {
      // The same term from an earlier upload is fine. A different one needs a person.
      if (clash.start!==term!.start || clash.end!==term!.end) problem('overlap','start')
      term = undefined
    }

    const owes = readAmount(row.owes), credit = readAmount(row.credit)
    if (owes==='invalid') problem('amount','owes')
    if (credit==='invalid') problem('amount','credit')
    if (owes && credit) problem('bothSides','credit')
    const currencyText = clean(row.currency).toUpperCase()
    const currency:Currency|undefined = !currencyText || /^(?:EGP|LE|L\.E\.?|ج|ج\.?\s?م\.?|جنيه.*)$/.test(currencyText) ? 'EGP' :
      /^(?:USD|\$|دولار.*)$/.test(currencyText) ? 'USD' : isCurrency(currencyText) ? currencyText : undefined
    if (!currency) problem('currency','currency')

    const login = phone && canonicalCode(phone)
    const family = login ? byLogin.get('parent/'+login) : undefined
    if (family && 'enabled' in family && !family.enabled) problem('accountOff','phone',family.name)

    const detail = [guardian,phone,teacherName || teacher?.name].filter(Boolean).join(' · ')
    if (issues.length) {
      plan.problems.push(...issues)
      plan.rows.push({sheet:'students',row:row.row,name:name || '—',detail,state:'error'})
      continue
    }

    inFile.add(identity)
    if (codeKey) inFile.add(codeKey)
    if (newTeacher && teacher) {
      plan.people.push(teacher); addStaff(teacher)
      concern({sheet:'students',row:row.row,code:'newTeacher',value:teacher.name},'teacher/'+teacher.id)
    }
    let changed = false
    const student:Student = known ?? {
      id:make.id('student'),name,nameEn:'',code:code || nextCode(),teacherId:teacher!.id,activity:activity!,
      branch:clean(row.branch),level:clean(row.level),email,...(phone && {phone}),...(age!==undefined && {age}),
    }
    if (!known) {
      if (namesakes.length) concern({sheet:'students',row:row.row,code:'sameName',value:name,other:namesakes[0].code})
      plan.students.push(student); created.add(student.id); addName(student); byCode.set(canonicalCode(student.code),student)
    }
    if (known && phone && !known.phone) {plan.filled.push({...known,phone}); changed = true}
    if (login && phone) {
      if (guardian && family?.name && !samePerson(family.name,guardian))
        concern({sheet:'students',row:row.row,code:'twoNames',value:guardian,other:family.name})
      if (family) {
        if (!family.studentIds.includes(student.id)) {
          if (byId.has(family.id)) {plan.links.push({account:family.id,student:student.id}); plan.counts.links++}
          family.studentIds = [...family.studentIds,student.id]
          changed = true
        }
      } else {
        const opened:NewAccount = {id:make.id('family'),role:'parent',code:phone,name:guardian || (age!==undefined && age>=18 ? name : 'ولي أمر '+name.slice(0,140)),studentIds:[student.id]}
        plan.accounts.push(opened); byLogin.set('parent/'+login,opened)
        plan.counts.guardians++
        changed = true
      }
      families.set(student.id,(families.get(student.id) ?? new Set()).add(login))
    } else if (!known || !families.has(student.id)) concern({sheet:'students',row:row.row,code:'noPhone',value:name})
    if (term) {
      plan.subscriptions.push({id:make.id('sub'),studentId:student.id,...term})
      changed = true
    }
    const amount = owes ?? credit
    if (amount && currency) {
      const prior = known && openings(data,known.id).find(o => o.currency===currency)
      if (prior) {
        if (prior.side!==(owes?'due':'credit') || String(prior.amount)!==amount)
          concern({sheet:'students',row:row.row,code:'balanceKept',value:name})
      } else {
        plan.balances.push({id:make.id('balance'),kind:'balance',authorId:make.author,studentId:student.id,createdAt:make.now,
          fields:openingFields(owes?'due':'credit',amount,currency,day)})
        changed = true
      }
    }
    plan.rows.push({sheet:'students',row:row.row,name:student.name,detail,state:!known ? 'new' : changed ? 'update' : 'existing'})
  }
  Object.assign(plan.counts,{students:plan.students.length,staff:plan.people.length,subscriptions:plan.subscriptions.length,balances:plan.balances.length})
  return plan
}

/** The demo has no sign-in accounts. Treat people already on this device as having
 * one, so a second upload behaves as it does with a server. */
export function demoAccounts({students,people}:Academy):AccountInfo[] {
  const families = new Map<string,string[]>()
  for (const s of students) {
    const phone = phoneKey(s.phone ?? '')
    if (phone) families.set(phone,[...(families.get(phone) ?? []),s.id])
  }
  return [...Array.from(families,([code,studentIds]):AccountInfo => ({id:'demo-'+code,role:'parent',code,name:'',enabled:true,active:true,studentIds})),
    ...people.map((p):AccountInfo => ({id:p.id,role:p.role,code:'demo-'+p.id,name:p.name,enabled:true,active:true,studentIds:[]}))]
}

/** The part of a plan that is shown before saving. Record contents stay out of it. */
export type Report = Pick<Plan,'problems'|'concerns'|'rows'|'counts'>
export const reportOf = ({problems,concerns,rows,counts}:Plan):Report => ({problems,concerns,rows,counts})
export const hasWork = ({counts,rows}:Report) => Object.values(counts).some(n => n>0) || rows.some(r => r.state==='update')
