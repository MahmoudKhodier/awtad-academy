import type {Activity, Person} from '../core/types'
import {digits, normalize} from '../core/time.ts'
import type {NewSheet, Sheet} from './xlsx'

export const studentFields = ['student','guardian','phone','teacher','activity','branch','level','age','code','email',
  'start','end','sessions','owes','credit','currency'] as const
export const teamFields = ['name','role','phone'] as const
export type StudentField = typeof studentFields[number]
export type TeamField = typeof teamFields[number]
/** Raw text exactly as the academy typed it. `row` is the Excel row number for messages. */
export type StudentRow = {row:number} & Partial<Record<StudentField,string>>
export type TeamRow = {row:number} & Partial<Record<TeamField,string>>

export const fieldNames:Record<StudentField|TeamField,[string,string]> = {
  student:['اسم الطالب','Student name'], guardian:['اسم ولي الأمر','Guardian name'], phone:['موبايل ولي الأمر','Guardian mobile'],
  teacher:['المعلم','Teacher'], activity:['النشاط','Program'], branch:['الفرع','Branch'], level:['المستوى','Level'],
  age:['السن','Age'], code:['كود الطالب','Student code'], email:['البريد','Email'], start:['بداية الاشتراك','Term start'],
  end:['نهاية الاشتراك','Term end'], sessions:['عدد الحصص','Lessons'], owes:['عليه (متبقي)','Owes'], credit:['له (رصيد)','Credit'],
  currency:['العملة','Currency'], name:['الاسم','Name'], role:['الوظيفة','Role'],
}

// Headings vary between academies. Compare them after folding Arabic spelling,
// so "ولى الأمر" and "ولي الامر" are the same heading.
const aliases:Record<StudentField,string[]> = {
  student:['اسم الطالب','الطالب','اسم الطالبه','الطالبه','اسم اللاعب','اسم الطفل','student name','student','child','الاسم','name'],
  guardian:['اسم ولي الامر','ولي الامر','الاب','اسم الاب','الام','اسم الام','guardian name','parent name','guardian','parent'],
  phone:['موبايل ولي الامر','رقم ولي الامر','تليفون ولي الامر','هاتف ولي الامر','الموبايل','موبايل','رقم الموبايل','التليفون','تليفون','رقم التليفون',
    'الهاتف','رقم الهاتف','الجوال','رقم الجوال','واتساب','رقم الواتساب','واتس','رقم الواتس','guardian mobile','guardian phone','parent phone','parent mobile','phone','mobile','whatsapp'],
  teacher:['المعلم','اسم المعلم','المدرس','اسم المدرس','المحفظ','اسم المحفظ','المحفظه','المعلمه','الشيخ','المدرب','اسم المدرب','teacher','teacher name','coach'],
  activity:['النشاط','البرنامج','نوع النشاط','program','activity'],
  branch:['الفرع','المقر','المكان','branch','location'],
  level:['المستوي','الحلقه','المرحله','level','group'],
  age:['السن','العمر','age'],
  code:['كود الطالب','الكود','كود','رقم الطالب','رمز الطالب','code','student code','id'],
  email:['البريد','البريد الالكتروني','الايميل','ايميل','email','e-mail'],
  start:['بدايه الاشتراك','تاريخ البدايه','بدايه','من','start','start date','term start'],
  end:['نهايه الاشتراك','تاريخ النهايه','نهايه','الي','end','end date','term end'],
  sessions:['عدد الحصص','الحصص','عدد الحلقات','sessions','lessons'],
  owes:['عليه','عليه (متبقي)','المتبقي','المتبقي عليه','المديونيه','مديونيه','مستحق عليه','المستحق','owes','due','balance due','outstanding'],
  credit:['له','له (رصيد)','رصيد له','رصيد دائن','مدفوع مقدم','مدفوع مقدما','credit','prepaid'],
  currency:['العمله','currency'],
}
const teamAliases:Record<TeamField,string[]> = {
  name:['الاسم','اسم الموظف','الموظف','اسم المعلم','المعلم','name','staff name'],
  role:['الوظيفه','الدور','المسمي الوظيفي','role','job'],
  phone:aliases.phone,
}
// These can only be a guardian's number. A plain "الموبايل" may be the student's own.
const guardianPhones = new Set(['موبايل ولي الامر','رقم ولي الامر','تليفون ولي الامر','هاتف ولي الامر','guardian mobile','guardian phone','parent phone','parent mobile'])
aliases.phone.sort((a,b) => Number(guardianPhones.has(b))-Number(guardianPhones.has(a)))
const heading = (value:string) => normalize(value).replace(/[*:]/g,'').replace(/\s+/g,' ').trim()

export type Mapping<K extends string> = Partial<Record<K,number>>
/** `twice` lists fields whose heading is on more than one column, so a person must choose. */
export type Table<K extends string> = {sheet:string; header:string[]; at:number; map:Mapping<K>; twice?:K[]}

function match<K extends string>(row:string[],known:Record<K,string[]>):Mapping<K> {
  const names = row.map(heading)
  const map:Mapping<K> = {}
  for (const key of Object.keys(known) as K[]) {
    // Take the most specific alias first, never one column for two fields.
    for (const alias of known[key]) {
      const at = names.findIndex((name,i) => name===heading(alias) && !Object.values(map).includes(i))
      if (at>=0) {map[key] = at; break}
    }
  }
  return map
}
function table<K extends string>(sheet:Sheet,known:Record<K,string[]>,required:K):Table<K>|undefined {
  let best:Table<K>|undefined
  for (const [at,row] of sheet.rows.slice(0,15).entries()) {
    const map = match(row,known)
    if (map[required]===undefined || Object.keys(map).length<2) continue
    if (!best || Object.keys(map).length>Object.keys(best.map).length) best = {sheet:sheet.name,header:row,at,map}
  }
  if (best) {
    const names = best.header.map(heading), {map} = best
    const own = new Set((known as Record<string,string[]>).phone?.map(heading))
    const twice = (Object.keys(map) as K[]).filter(key => names.filter(name => name===names[map[key]!] ||
      key==='phone' && !guardianPhones.has(names[map[key]!]) && own.has(name)).length>1)
    if (twice.length) best.twice = twice
  }
  return best
}

export type Source = {sheets:Sheet[]; students?:Table<StudentField>; team?:Table<TeamField>}
export function detect(sheets:Sheet[]):Source {
  // A team list has names and roles. Settle it first so "المعلم" there is a person.
  const teams = sheets.flatMap(s => {
    const found = table<TeamField>(s,teamAliases,'role')
    if (found?.map.name===undefined) return []
    // "اسم الطالب" or "موبايل ولي الأمر" is a student sheet, even with a job column.
    const other = match(found.header,aliases), named = other.student!==undefined && !['الاسم','name'].includes(heading(found.header[other.student]))
    return other.guardian!==undefined || named || found.header.some(name => guardianPhones.has(heading(name))) ? [] : [found]
  })
  const team = teams[0]
  const students = sheets.filter(s => s.name!==team?.sheet || sheets.length===1 && !team).flatMap(s => table<StudentField>(s,aliases,'student') ?? [])
    .sort((a,b) => Object.keys(b.map).length-Object.keys(a.map).length)[0]
  return {sheets,students,team}
}

function rowsOf<K extends string>(sheets:Sheet[],source:Table<K>|undefined):({row:number}&Partial<Record<K,string>>)[] {
  const sheet = source && sheets.find(s => s.name===source.sheet)
  if (!source || !sheet) return []
  return sheet.rows.slice(source.at+1).flatMap((cells,i) => {
    const row:Record<string,string|number> = {row:source.at+i+2}
    for (const [key,at] of Object.entries<number|undefined>(source.map)) {
      const value = at===undefined ? undefined : cells[at]
      if (value) row[key] = value.slice(0,400)
    }
    return Object.keys(row).length>1 ? [row as {row:number}&Partial<Record<K,string>>] : []
  })
}
export const studentRows = (source:Source):StudentRow[] => rowsOf(source.sheets,source.students)
export const teamRows = (source:Source):TeamRow[] => rowsOf(source.sheets,source.team)

export const activityNames:Record<Activity,string> = {
  online:'أونلاين', onsite:'قرآن بالفرع', football:'كرة قدم', camp:'معسكر', course:'دورة', nursery:'حضانة',
}
const activityWords:[Activity,RegExp][] = [
  ['football',/كره|كوره|football|soccer/], ['camp',/معسكر|camp/], ['nursery',/حضانه|nursery/], ['course',/دوره|كورس|course/],
  ['online',/اونلاين|اون لاين|عن بعد|زوم|online|zoom/], ['onsite',/فرع|حضوري|onsite|on-site|in person/],
]
export const readActivity = (value:string) => activityWords.find(([,words]) => words.test(normalize(value)))?.[0]
const roleWords:[Person['role'],RegExp][] = [
  ['teacher',/معلم|مدرس|محفظ|شيخ|مدرب|teacher|coach/], ['coordinator',/اداري|منسق|سكرتير|سكرتاري|استقبال|coordinator|admin|office/],
  ['manager',/مدير|اداره|manager|owner/],
]
export const readRole = (value:string) => roleWords.find(([,words]) => words.test(normalize(value)))?.[0]

/** Compare people by name without titles. Never store this form. */
export function nameKey(value:string) {
  return normalize(value).replace(/[.\/،,_-]+/g,' ').trim()
    .replace(/^(?:(?:ا|د|م|الاستاذه?|استاذه?|الشيخه?|شيخه?|الدكتوره?|دكتوره?|كابتن|الكابتن|مستر|ميس|مس|mr|mrs|ms|dr)\s+)+/,'').replace(/\s+/g,' ')
}

/** One spelling per phone, which is also the family's sign-in code.
 * Excel drops the first zero of a number cell, so 1001234567 becomes 01001234567. */
export function phoneKey(value:string):string|undefined {
  const raw = digits(value.normalize('NFKC')).replace(/[\u200e\u200f\u202a-\u202e]/g,'').trim()
  if (!/^\+?[\d\s().\/-]+$/.test(raw)) return
  let number = raw.replace(/\D/g,'')
  const international = raw.startsWith('+') || number.startsWith('00')
  if (number.startsWith('00')) number = number.slice(2)
  const local = /^(?:20)?0?(1[0125]\d{8})$/.exec(number)
  if (local) return '0'+local[1]
  // Egyptian landlines: +20 2 27350000, 02 27350000, and 227350000 after Excel drops the zero.
  const landline = /^(?:20)?([2-9]\d{8})$/.exec(number)
  if (landline && (!international || number.startsWith('20') && number.length===11)) return '0'+landline[1]
  if (number.length<7 || number.length>15) return
  return international || number.length>=11 && !number.startsWith('0') ? '+'+number : number
}
/** The digits wa.me expects, or nothing for a landline without a country. */
export function whatsappNumber(phone:string|undefined) {
  if (!phone) return
  return /^01[0125]\d{8}$/.test(phone) ? '2'+phone : phone.startsWith('+') ? phone.slice(1) : undefined
}

/** 02/03/2027 can be 2 March or 3 February. We read the day first, as in Egypt, and say so. */
export function eitherOrder(value:string) {
  const parts = /^(\d{1,2})[-/.](\d{1,2})[-/.]\d{4}$/.exec(digits(value).trim())
  return !!parts && Number(parts[1])<=12 && Number(parts[2])<=12 && Number(parts[1])!==Number(parts[2])
}
export function readDay(value:string):string|undefined {
  const text = digits(value).trim()
  const iso = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T].*)?$/.exec(text)
  const local = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(text)
  const parts = iso ? [iso[1],iso[2],iso[3]] : local ? [local[3],local[2],local[1]] : undefined
  if (!parts) return
  const day = parts.map((p,i) => p.padStart(i?2:4,'0')).join('-')
  const parsed = new Date(day+'T00:00:00Z')
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0,10)===day ? day : undefined
}

export const studentSheet = 'الطلاب', teamSheet = 'الفريق'
export function templateSheets(example=false):NewSheet[] {
  const header = studentFields.map(key => fieldNames[key][0]+(key==='student'||key==='teacher'?' *':''))
  return [
    {name:studentSheet,header,widths:header.map((_,i) => i<2?28:i<4?22:17),
      lists:{[studentFields.indexOf('activity')]:Object.values(activityNames),[studentFields.indexOf('currency')]:['EGP','USD']},
      rows:example ? [
        ['يوسف أحمد (مثال)','أحمد علي (مثال)','01000000001','محمد سعيد (مثال)','أونلاين','','المستوى الأول','9','','','2027-01-01','2027-01-31','8','350','',''],
        ['مريم أحمد (مثال)','أحمد علي (مثال)','01000000001','محمد سعيد (مثال)','أونلاين','','المستوى الثاني','7','','','2027-01-01','2027-01-31','8','','100',''],
        ['عمر خالد (مثال)','خالد حسن (مثال)','01000000002','كريم فؤاد (مثال)','كرة قدم','التجمع الأول','','11','','','','','','','',''],
      ] : []},
    {name:teamSheet,header:['الاسم *','الوظيفة *','الموبايل'],widths:[28,20,22],lists:{1:['معلم','إداري','مدير']},
      rows:example ? [['محمد سعيد (مثال)','معلم','01000000003'],['كريم فؤاد (مثال)','معلم','01000000004'],['سارة محمود (مثال)','إداري','01000000005']] : []},
  ]
}
