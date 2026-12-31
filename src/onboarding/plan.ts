import type {Academy, Activity, Entry, Person, Student, Subscription} from '../core/types'
import {canonicalCode} from '../core/codes.ts'
import {canonicalBranch} from '../core/branch.ts'
import {digits, today} from '../core/time.ts'
import {openingFields, openings} from '../balance/model.ts'
import {decimal, isCurrency, minorUnits, type Currency} from '../finance/money.ts'
import {subscriptionIssue} from '../billing/guards.ts'
import {eitherOrder, nameKey, phoneKey, readActivity, readDay, readRole, studentFields, type StudentField, type StudentRow, type TeamField, type TeamRow} from './columns.ts'

export const maxStudents = 2000, maxTeam = 300
export type ImportInput = {students:StudentRow[]; team:TeamRow[]; defaults?:{activity?:Activity; teacherId?:string}; answers?:Answer[]}
export type LoginRole = 'parent'|Person['role']
/** What the server knows about sign-in accounts. Never a password or an activation code. */
export type AccountInfo = {id:string; role:LoginRole; code:string; name:string; enabled:boolean; active:boolean; studentIds:string[]
  /** The name before a team member was renamed. An old spreadsheet still has it. */
  oldName?:string}
/** A number that used to open a student's file: the account changed its number, or was unlinked.
 * Without `account` and `code`, something was unlinked before those details were kept. */
export type PastLink = {student:string; account?:string; code?:string}

export type Problem = 'student'|'long'|'teacher'|'teacherTwice'|'activity'|'age'|'phone'|'codeUsed'|'codeFormat'|'email'|'dates'|'sessions'|
  'amount'|'bothSides'|'currency'|'repeated'|'accountOff'|'name'|'role'|'phoneUsed'|'studentTwice'|'staffOff'|'teacherRow'|'codePhone'|'formula'
export type Concern = 'newTeacher'|'twoNames'|'noPhone'|'sameName'|'manager'|'noStaffPhone'|'balanceKept'|'codeKept'|'byName'|'alike'|'joins'|'staffNumber'|'kept'|'termKept'|'termBilling'|'balanceVoid'|'dayFirst'|'renamed'
export type Note<K extends string> = {sheet:'students'|'team'; row:number; code:K; field?:StudentField|TeamField; value?:string; other?:string}
/** Something only the manager can know. `sameStudent` and `oldNumber` hold the row back until
 * they are answered. `otherNumber` and `removed` keep the current access unless the manager adds to it.
 * `choice` is an option ID, or `new`, `keep` or `add`. `about` names the student and number that were
 * asked about, so an answer can never pass to another one that later lands on the same row. */
export type QuestionCode = 'sameStudent'|'oldNumber'|'otherNumber'|'removed'
export type Question = {row:number; code:QuestionCode; name:string; phone:string; about:string; choice?:string
  options:{id:string; name:string; detail:string; off?:boolean}[]}
export type Answer = {row:number; code:QuestionCode; about:string; choice:string}
export type RowState = 'new'|'update'|'existing'|'error'|'ask'
export type PreviewRow = {sheet:'students'|'team'; row:number; name:string; detail:string; state:RowState}
export type Counts = {students:number; guardians:number; staff:number; staffAccounts:number; subscriptions:number; balances:number; links:number}

export type NewAccount = {id:string; role:LoginRole; code:string; name:string; studentIds:string[]}
export type Plan = {
  people:Person[]; students:Student[]; filled:Student[]; subscriptions:Subscription[]; balances:Entry[]
  accounts:NewAccount[]; links:{account:string; student:string}[]
  problems:Note<Problem>[]; concerns:Note<Concern>[]; questions:Question[]; rows:PreviewRow[]; counts:Counts
}

const dangerous = /[\x00-\x1f\x7f\u202a-\u202e]/
const clean = (value?:string) => (value ?? '').replace(/\s+/g,' ').trim()
const validName = (value:string) => !!value && value.length<=160 && /\p{L}/u.test(value) && !dangerous.test(value)
const validEmail = (value:string) => value.length<=254 && /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/u.test(value)
const egp = /جنيه(?: مصري)?(?:ا|ًا)?|ج\s?\.?\s?م\.?|ج\.?|egp|l\.?e\.?/, usd = /دولار(?: امريكي| أمريكي)?|usd|us\$|\$/
const marked = (word:RegExp) => new RegExp('^(?:'+word.source+')|(?:'+word.source+')$','i')
/** The number and the currency written beside it. A misplaced separator is refused:
 * removing it would turn 12,50 into 1250. */
function readAmount(value:string|undefined):{units?:string; currency?:Currency; bad?:true} {
  let text = digits(value ?? '').trim(), currency:Currency|undefined
  for (const [code,word] of [['USD',marked(usd)],['EGP',marked(egp)]] as const) if (!currency && word.test(text)) {
    text = text.replace(word,'').trim(); currency = code
  }
  text = text.replace(/٫/g,'.')
  // Accounting sheets often type 0 or a dash where nothing is owed.
  if (/^(?:0+(?:\.0+)?|-+)?$/.test(text)) return {}
  if (/^\d{1,3}(?:([,٬ \u00a0\u202f])\d{3})(?:\1\d{3})*(?:\.\d+)?$/.test(text)) text = text.replace(/[,٬\s]/g,'')
  const units = minorUnits(text)
  return units ? {units,currency} : {bad:true}
}
/** Two spellings of one person, such as "أحمد علي" and "أحمد علي حسن". */
function samePerson(a:string,b:string) {
  const one = nameKey(a), two = nameKey(b)
  return one===two || one.startsWith(two+' ') || two.startsWith(one+' ')
}
/** Two guardians called "أحمد" are not one person because one row also has a family name. */
const sameGuardian = (a:string,b:string) => nameKey(a)===nameKey(b) || samePerson(a,b) && /\s/.test(nameKey(a)) && /\s/.test(nameKey(b))

/** The name a family calls a child by. "عبد الله" is one name. */
function firstName(value:string) {
  return /^(?:عبد |ابو )?\S+/.exec(nameKey(value))?.[0].replace(' ','') ?? ''
}
/** At most one letter added, dropped, replaced or swapped with its neighbour. */
function oneTypo(a:string,b:string) {
  if (a===b) return true
  if (Math.abs(a.length-b.length)>1 || Math.min(a.length,b.length)<3) return false
  let start = 0
  while (start<a.length && a[start]===b[start]) start++
  const x = a.slice(start), y = b.slice(start)
  return x.slice(1)===y.slice(1) || x===y.slice(1) || x.slice(1)===y || x[0]===y[1] && x[1]===y[0] && x.slice(2)===y.slice(2)
}

/** Turn the academy's spreadsheet into new records. It only adds: a row that is
 * already in the school is skipped, so the same file can be uploaded again after
 * fixing a few rows. A row with a problem never blocks the others.
 *
 * The app can have changed since the file was written. A row never opens a second
 * way into a student's file, or a second file for one student, without an answer
 * from the manager. */
export function planImport(input:ImportInput,data:Academy,current:AccountInfo[],make:{id:(prefix:string)=>string; author:string; now:string},past:PastLink[]=[]):Plan {
  const accounts = current.map(a => ({...a})) // links below stay out of the caller's list
  const plan:Plan = {people:[],students:[],filled:[],subscriptions:[],balances:[],accounts:[],links:[],problems:[],concerns:[],questions:[],rows:[],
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
  const left = new Set(data.people.filter(p => !p.active).map(p => p.role+'/'+nameKey(p.name)))
  // Someone renamed in the app is still under the first name in an old file.
  const oldNames = new Map<string,Person>()
  for (const a of accounts) if (a.oldName && a.role!=='parent') {
    const person = data.people.find(p => p.id===a.id && p.active), key = a.role+'/'+nameKey(a.oldName)
    if (person && !staff.has(key)) oldNames.set(key,person)
  }
  const seenStaff = new Set<string>(), unclear = new Set<string>() // teachers whose own row needs fixing
  for (const row of input.team) {
    const name = clean(row.name), role = readRole(row.role ?? ''), phone = row.phone ? phoneKey(row.phone) : undefined
    const issues:Note<Problem>[] = []
    const problem = (code:Problem,field:TeamField,other?:string) => issues.push({sheet:'team',row:row.row,code,field,value:clean(row[field]),other})
    for (const field of ['name','role','phone'] as const) if (row[field]?.startsWith('=')) problem('formula',field)
    if (!validName(name)) problem('name','name')
    if (!role) problem('role','role')
    if (row.phone && !phone) problem('phone','phone')
    const key = role+'/'+nameKey(name)
    if (role && seenStaff.has(key)) problem('repeated','name')
    const matches = staff.get(key) ?? []
    if (matches.length>1) problem('teacherTwice','name')
    const same = !matches.length && role && phone ? byLogin.get(role+'/'+canonicalCode(phone)) : undefined
    const renamed = same && data.people.find(p => p.id===same.id && p.active && samePerson(p.name,name))
    const existing = matches[0] ?? renamed ?? (matches.length ? undefined : oldNames.get(key)), account = existing && byId.get(existing.id)
    if (role && !existing && left.has(key)) problem('staffOff','name')
    const holder = role && phone ? byLogin.get(role+'/'+canonicalCode(phone)) : undefined
    if (holder && holder.id!==existing?.id && !issues.length) problem('phoneUsed','phone',holder.name)
    let state:RowState = 'error'
    if (issues.length || !role) {plan.problems.push(...issues); if (role==='teacher' && (!existing || issues.some(n => n.code==='repeated' || n.code==='teacherTwice'))) unclear.add(nameKey(name))}
    else {
      seenStaff.add(key)
      if (existing && !matches.length) staff.set(key,[existing])
      const person = existing ?? {id:make.id('staff'),name,nameEn:'',role,active:true}
      if (!existing) {plan.people.push(person); addStaff(person)}
      if (!account && phone) {
        const created:NewAccount = {id:person.id,role,code:phone,name:person.name,studentIds:[]}
        plan.accounts.push(created); byLogin.set(role+'/'+canonicalCode(phone),created)
        plan.counts.staffAccounts++
        if (role==='manager') concern({sheet:'team',row:row.row,code:'manager',value:name})
      } else if (!account) concern({sheet:'team',row:row.row,code:'noStaffPhone',value:name})
      else if (phone && canonicalCode(phone)!==canonicalCode(account.code)) concern({sheet:'team',row:row.row,code:'staffNumber',value:name,other:account.code})
      state = !existing ? 'new' : !account && phone ? 'update' : 'existing'
    }
    plan.rows.push({sheet:'team',row:row.row,name:name || '—',detail:[clean(row.role),account?.code ?? phone].filter(Boolean).join(' · '),state})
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
  // Older schools can hold two spellings of one code. Never pick between them.
  const sharedCode = new Set(data.students.filter(s => byCode.get(canonicalCode(s.code))!==s).map(s => canonicalCode(s.code)))
  const families = new Map<string,Set<string>>() // student ID to guardian sign-in codes
  const guardians = new Map<string,AccountInfo[]>()
  for (const a of accounts) if (a.role==='parent') for (const id of a.studentIds) {
    families.set(id,(families.get(id) ?? new Set()).add(canonicalCode(a.code)))
    guardians.set(id,[...(guardians.get(id) ?? []),a])
  }
  const formerly = new Map<string,Set<string>>() // student ID to numbers that no longer open the file
  const moved = new Map<string,Set<string>>() // number to the family accounts that used it before
  const add = (map:Map<string,Set<string>>,key:string,value:string) => map.set(key,(map.get(key) ?? new Set()).add(value))
  const removedFrom = new Set<string>(), unsure = new Set<string>()
  for (const {account,student,code} of past) {
    if (!account || !code) {unsure.add(student); continue}
    const key = canonicalCode(code), now = byId.get(account)
    if (now && !now.studentIds.includes(student)) removedFrom.add(student+'/'+account)
    add(formerly,student,key)
    if (now && canonicalCode(now.code)!==key) add(moved,key,account)
  }
  // Schools that changed a number before it was remembered still have the old one on the student.
  for (const s of data.students) {
    const key = phoneKey(s.phone ?? '')
    if (key && !families.get(s.id)?.has(canonicalCode(key))) guardians.get(s.id)?.forEach(a => add(moved,canonicalCode(key),a.id))
  }
  const answers = new Map(input.answers?.map(a => [JSON.stringify([a.row,a.code,a.about]),a.choice]))
  const answerTo = (row:number,code:QuestionCode,about:string) => answers.get(JSON.stringify([row,code,about]))
  const atNumber = new Map<string,Set<Student>>() // every number that reaches, or used to reach, a student
  const reach = (s:Student,number:string|undefined) => {if (number) {
    const key = canonicalCode(number)
    atNumber.set(key,(atNumber.get(key) ?? new Set()).add(s))
  }}
  for (const s of data.students) {
    reach(s,phoneKey(s.phone ?? ''))
    families.get(s.id)?.forEach(code => reach(s,code))
    formerly.get(s.id)?.forEach(code => reach(s,code))
  }
  const reaches = (s:Student,phone:string|undefined) => !!phone && !!atNumber.get(canonicalCode(phone))?.has(s)
  const numberOf = (row:StudentRow) => row.phone ? phoneKey(row.phone) : undefined
  // Students that some row names exactly. Another row is then somebody else.
  const claimed = new Set<string>(), claimedByCode = new Set<string>()
  for (const row of input.students) {
    const coded = row.code ? byCode.get(canonicalCode(row.code)) : undefined
    // A row whose name does not fit its code will be refused, so it claims nobody.
    const exact = coded && samePerson(coded.name,clean(row.student)) ? coded : undefined
    if (exact) claimedByCode.add(exact.id)
    const found = exact ? [exact] : coded ? [] : (byName.get(nameKey(clean(row.student))) ?? []).filter(s => reaches(s,numberOf(row)))
    if (found.length===1) claimed.add(found[0].id)
  }
  const personById = new Map(data.people.map(p => [p.id,p.name])), teacherOf = (s:Student) => personById.get(s.teacherId) ?? ''
  const ownTerms = new Map<string,Subscription[]>()
  for (const s of data.subscriptions) ownTerms.set(s.studentId,[...(ownTerms.get(s.studentId) ?? []),s])
  const balances = {...data,entries:data.entries.filter(e => e.kind==='balance')}
  const kept = {rows:0,first:0,fields:new Set<StudentField>()}
  const inFile = new Set<string>(), created = new Set<string>()
  const teacherRole = 'teacher/'

  for (const row of input.students) {
    const issues:Note<Problem>[] = []
    const problem = (code:Problem,field:StudentField,other?:string) =>
      issues.push({sheet:'students',row:row.row,code,field,value:clean(row[field]),other})
    const name = clean(row.student), guardian = clean(row.guardian), code = clean(row.code)
    // Excel saves the result of a formula. One without a result was never calculated.
    for (const field of studentFields) if (row[field]?.startsWith('=')) problem('formula',field)
    if (!validName(name)) problem('student','student')
    if (guardian && !validName(guardian)) problem('name','guardian')
    const phone = row.phone ? phoneKey(row.phone) : undefined
    if (row.phone && !phone) problem('phone','phone')

    // Match by code when the academy has one, otherwise by name and guardian phone.
    if (code && (/\s/.test(code) || code.length>96 || dangerous.test(code))) problem('codeFormat','code')
    const namesakes = byName.get(nameKey(name)) ?? []
    const uncontacted = (s:Student) => !s.phone && !families.has(s.id)
    const olderBy = (s:Student,years:number) => s.age!==undefined && !!row.age && Math.abs(s.age-Number(/^\d+/.exec(digits(row.age))?.[0]))>years
    // A shared name with another teacher, branch or age is probably another child.
    const agrees = (s:Student) => (!clean(row.teacher) || nameKey(teacherOf(s))===nameKey(clean(row.teacher))) &&
      (!clean(row.branch) || !s.branch || nameKey(s.branch)===nameKey(canonicalBranch(clean(row.branch)))) &&
      !olderBy(s,1)
    let known = code ? byCode.get(canonicalCode(code)) : undefined, asked = false
    // A mistyped code must not move a debt to another child whose name merely starts the same way.
    if (known && (!samePerson(known.name,name) || sharedCode.has(canonicalCode(code)) || nameKey(known.name)!==nameKey(name) && namesakes.length)) problem('codeUsed','code',known.name)
    else if (known && phone && !reaches(known,phone) && namesakes.some(s => s!==known && reaches(s,phone))) problem('codePhone','phone')
    const ask = (options:Student[]) => {
      const about = nameKey(name)+'/'+(phone ?? '')+'/'+canonicalCode(code ?? ''), choice = answerTo(row.row,'sameStudent',about)
      const picked = options.find(s => s.id===choice), answered = !!picked || choice==='new'
      plan.questions.push({row:row.row,code:'sameStudent',about,name,phone:phone ?? '',...(answered && {choice}),
        options:options.map(s => ({id:s.id,name:s.name,detail:[s.code,s.phone,teacherOf(s)].filter(Boolean).join(' · ')}))})
      asked = !answered
      return picked
    }
    // The code fits, but the name is shorter or longer and nothing else confirms it.
    if (known && !issues.length && nameKey(known.name)!==nameKey(name) && !reaches(known,phone) && !agrees(known)) {
      const [whose] = [known.name]
      known = ask([known])
      if (!known && !asked) problem('codeUsed','code',whose)
    } else
    if (!known) {
      const found = namesakes.filter(s => reaches(s,phone) && !(code && claimedByCode.has(s.id)))
      if (found.length>1) problem('studentTwice','student')
      known = found.length===1 && !created.has(found[0].id) && olderBy(found[0],2) && !issues.length ? ask(found) : found[0]
      if (!known && !found.length && !(code && namesakes.some(s => reaches(s,phone)))) {
        const others = namesakes.filter(s => !claimed.has(s.id) && !created.has(s.id) && !(code && claimedByCode.has(s.id)))
        const [only] = others
        // A child added earlier without a phone, or a file without phones.
        if (others.length===1 && !code && agrees(only) && (uncontacted(only) || !phone)) {
          known = only
          if (!uncontacted(only)) concern({sheet:'students',row:row.row,code:'byName',value:name,other:only.code})
        } else {
          const renamed = phone ? [...(atNumber.get(canonicalCode(phone)) ?? [])].filter(s => !created.has(s.id) && !claimed.has(s.id) && !others.includes(s) &&
            nameKey(s.name)!==nameKey(name) && oneTypo(firstName(s.name),firstName(name))) : []
          const options = [...others,...renamed]
          if (options.length && !issues.length) known = ask(options.slice(0,12))
        }
      }
    }
    if (asked) {
      plan.rows.push({sheet:'students',row:row.row,name,detail:[guardian,phone,clean(row.teacher)].filter(Boolean).join(' · '),state:'ask'})
      continue
    }
    if (known && code && canonicalCode(known.code)!==canonicalCode(code)) concern({sheet:'students',row:row.row,code:'codeKept',value:name,other:known.code})
    const identity = [known?.id ?? nameKey(name),known ? '' : code ? canonicalCode(code) : phone ?? ''].join('/')
    const codeKey = code && 'code/'+canonicalCode(code)
    // A match with someone added a few rows above is the same row typed twice.
    if (known && created.has(known.id) || inFile.has(identity) || codeKey && inFile.has(codeKey)) problem('repeated','student')

    let teacher:Person|undefined, newTeacher = false
    const teacherName = clean(row.teacher)
    if (!known) {
      if (teacherName) {
        const matches = staff.get(teacherRole+nameKey(teacherName)) ?? [], before = oldNames.get(teacherRole+nameKey(teacherName))
        if (unclear.has(nameKey(teacherName))) problem('teacherRow','teacher')
        else if (matches.length>1) problem('teacherTwice','teacher')
        else if (matches.length) teacher = matches[0]
        else if (!validName(teacherName)) problem('name','teacher')
        else if (before) {
          teacher = before
          concern({sheet:'students',row:row.row,code:'renamed',value:teacherName,other:before.name},'renamed/'+before.id)
        } else if (left.has(teacherRole+nameKey(teacherName))) problem('staffOff','teacher')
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
    if (term && known) {
      // The app is right about a term it already has. Say what differs and go on with the row.
      const planned = term, own = ownTerms.get(known.id) ?? []
      const same = own.find(s => (s.activity===planned.activity || !row.activity || planned.activity!==known!.activity) && s.start===planned.start && s.end===planned.end)
      const clash = same ?? (planned.status==='expired' ? undefined : own.find(s => s.status!=='expired' && s.activity===planned.activity && s.start<=planned.end && s.end>=planned.start))
      if (clash && (!same || same.sessions!==planned.sessions)) concern({sheet:'students',row:row.row,code:'termKept',value:known.name,other:[clash.start,clash.end,clash.sessions].join(' · ')})
      if (clash) term = undefined
      // The same rule as saving a term by hand: never hide a renewal the family can still decide.
      else if (subscriptionIssue(data,{id:'import',studentId:known.id,...planned},day,(_,en) => en)) {
        concern({sheet:'students',row:row.row,code:'termBilling',value:known.name}); term = undefined
      }
    }
    for (const field of ['start','end'] as const) if (term && eitherOrder(row[field] ?? ''))
      concern({sheet:'students',row:row.row,code:'dayFirst',value:clean(row[field]),other:term[field]},'dayFirst')

    const owed = readAmount(row.owes), paid = readAmount(row.credit), owes = owed.units, credit = paid.units
    if (owed.bad) problem('amount','owes')
    if (paid.bad) problem('amount','credit')
    if (owes && credit) problem('bothSides','credit')
    const beside = owed.currency ?? paid.currency
    const currencyText = clean(row.currency).toUpperCase()
    const column:Currency|undefined = !currencyText ? beside ?? 'EGP' : /^(?:EGP|LE|L\.E\.?|ج|ج\.?\s?م\.?|جنيه(?:ا|ًا)?(?: مصري)?)$/.test(currencyText) ? 'EGP' :
      /^(?:USD|US\$|\$|دولار(?: [اأ]مريكي)?)$/.test(currencyText) ? 'USD' : isCurrency(currencyText) ? currencyText : undefined
    const currency = beside && column!==beside ? undefined : column
    if (!currency) problem('currency','currency')

    const login = phone && canonicalCode(phone)
    let family = login ? byLogin.get('parent/'+login) : undefined
    // Never open the file to one more number on the strength of an old spreadsheet.
    let connect = !!login, held = false
    const current = known && guardians.get(known.id) || []
    if (login && phone && !issues.length && !(known && families.get(known.id)?.has(login))) {
      // An account opened by an earlier row of this file says nothing about this one.
      const settled = !!family && byId.has(family.id)
      const former = !!known && (!!formerly.get(known.id)?.has(login) || unsure.has(known.id) || !!family && removedFrom.has(known.id+'/'+family.id))
      const before = settled ? [] : [...(moved.get(login) ?? [])].map(id => byId.get(id)!)
      const about = (known?.id ?? nameKey(name)+'/'+canonicalCode(code))+'/'+login
      const kind:QuestionCode|undefined = current.length ? 'otherNumber' : former ? 'removed' : before.length ? 'oldNumber' : undefined
      const choice = kind && answerTo(row.row,kind,about)
      if (kind==='oldNumber') {
        const target = before.find(a => a.id===choice)
        if (target) family = target
        held = !target && choice!=='add'
      } else if (kind) connect = choice==='add'
      if (kind) plan.questions.push({row:row.row,code:kind,about,name:known?.name ?? name,phone,
        ...(kind!=='oldNumber' ? {choice:connect ? 'add' : 'keep'} : !held && {choice}),
        options:(kind==='oldNumber' ? before : current).map(a => ({id:a.id,name:a.name,detail:a.code,...(!a.enabled && {off:true})}))})
      if (known && !kind && family) concern({sheet:'students',row:row.row,code:'joins',value:known.name,other:[family.name,family.code].filter(Boolean).join(' · ')})
    }
    if (connect && family && 'enabled' in family && !family.enabled && !(known && family.studentIds.includes(known.id))) problem('accountOff','phone',family.name)

    // Show what will be saved, not only what was typed.
    const sum = owes ?? credit
    const detailWith = (number:string|undefined,balance:boolean) => [guardian,number,known ? teacherOf(known) : teacherName || teacher?.name,
      term && [term.start,term.end,term.sessions].join(' ← '),balance && sum && (owes ? 'عليه ' : 'له ')+decimal(sum)+' '+(currency ?? '')].filter(Boolean).join(' · ')
    const detail = detailWith(phone,true)
    if (issues.length) {
      // A formula without a result explains every other problem in its cell.
      plan.problems.push(...issues.filter(n => n.code==='formula' || !issues.some(f => f.code==='formula' && f.field===n.field)))
      plan.rows.push({sheet:'students',row:row.row,name:name || '—',detail,state:'error'})
      continue
    }
    if (held) {
      plan.rows.push({sheet:'students',row:row.row,name,detail,state:'ask'})
      continue
    }

    inFile.add(identity)
    if (codeKey) inFile.add(codeKey)
    if (newTeacher && teacher) {
      plan.people.push(teacher); addStaff(teacher)
      concern({sheet:'students',row:row.row,code:'newTeacher',value:teacher.name},'teacher/'+teacher.id)
    }
    let changed = false
    // A child added to a family that changed its number gets the number in use now.
    const contact = family && phone && canonicalCode(family.code)!==login ? phoneKey(family.code) : phone
    const student:Student = known ?? {
      id:make.id('student'),name,nameEn:'',code:code || nextCode(),teacherId:teacher!.id,activity:activity!,
      branch:canonicalBranch(clean(row.branch)),level:clean(row.level),email,...(contact && {phone:contact}),...(age!==undefined && {age}),
    }
    if (!known) {
      if (family && byId.has(family.id) && (!guardian || !family.studentIds.length))
        concern({sheet:'students',row:row.row,code:'joins',value:name,other:[family.name,family.code].filter(Boolean).join(' · ')})
      const alike = !namesakes.length && phone && [...(atNumber.get(canonicalCode(phone)) ?? [])].find(s => created.has(s.id) && samePerson(s.name,name))
      if (alike) concern({sheet:'students',row:row.row,code:'alike',value:name,other:alike.name})
      if (namesakes.length) concern({sheet:'students',row:row.row,code:'sameName',value:name,other:namesakes[0].code})
      plan.students.push(student); created.add(student.id); addName(student); reach(student,phone); reach(student,contact); byCode.set(canonicalCode(student.code),student)
    }
    if (known && phone && connect && !known.phone) {plan.filled.push({...known,phone}); changed = true}
    if (known) {
      const differs = ([['teacher',teacherOf(known)],['branch',known.branch],['level',known.level],['email',known.email],['age',String(known.age ?? '')]] as const)
        .filter(([field,value]) => row[field] && (field==='age' ? String(age) : nameKey(field==='branch' ? canonicalBranch(clean(row[field])) : clean(row[field])))!==(field==='age' ? value : nameKey(value)))
      if (differs.length) {kept.rows++; kept.first ||= row.row; differs.forEach(([field]) => kept.fields.add(field))}
    }
    if (login && phone && connect) {
      if (guardian && family?.name && !sameGuardian(family.name,guardian))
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
      families.set(student.id,(families.get(student.id) ?? new Set()).add(family ? canonicalCode(family.code) : login))
    } else if (login) {
      // The manager kept the current account, or none.
    } else if (!known || !families.has(student.id)) concern({sheet:'students',row:row.row,code:'noPhone',value:name})
    if (term) {
      plan.subscriptions.push({id:make.id('sub'),studentId:student.id,...term})
      changed = true
    }
    const amount = owes ?? credit
    let recordedNow = false
    if (amount && currency) {
      // One row holds one balance, so another currency is a correction and not a second debt.
      const recorded = known ? openings(balances,known.id) : [], side = owes ? 'due' : 'credit'
      const cancelled = known && balances.entries.some(e => e.studentId===known!.id && e.fields.type==='opening' && e.fields.status==='void' &&
        e.fields.side===side && e.fields.amount===amount && e.fields.currency===currency)
      if (recorded.length) {
        if (!recorded.some(o => o.side===side && String(o.amount)===amount && o.currency===currency))
          concern({sheet:'students',row:row.row,code:'balanceKept',value:name})
      } else if (cancelled) concern({sheet:'students',row:row.row,code:'balanceVoid',value:name})
      else {
        plan.balances.push({id:make.id('balance'),kind:'balance',authorId:make.author,studentId:student.id,createdAt:make.now,
          fields:openingFields(owes?'due':'credit',amount,currency,day)})
        changed = recordedNow = true
      }
    }
    plan.rows.push({sheet:'students',row:row.row,name:student.name,
      detail:detailWith(connect ? contact : current.map(a => a.code).join('، '),recordedNow),state:!known ? 'new' : changed ? 'update' : 'existing'})
  }
  if (kept.rows) plan.concerns.push({sheet:'students',row:kept.first,code:'kept',value:String(kept.rows),other:[...kept.fields].join(',')})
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
export type Report = Pick<Plan,'problems'|'concerns'|'questions'|'rows'|'counts'>
export const reportOf = ({problems,concerns,questions,rows,counts}:Plan):Report => ({problems,concerns,questions,rows,counts})
export const hasWork = ({counts,rows}:Report) => Object.values(counts).some(n => n>0) || rows.some(r => r.state==='update')
