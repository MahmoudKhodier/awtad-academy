import type {Academy, Activity, Lesson} from '../src/core/types.ts'
import {parseDate} from '../src/core/time.ts'
import {isAmount,isCurrency} from '../src/finance/money.ts'
import {financeHeaders,scheduleHeaders} from '../src/integrations/model.ts'
import type {FinanceLine,ScheduleLine} from '../src/integrations/client.ts'
import {activeTeacher,lessonLocked,overlap,validTime} from '../src/office/rules.ts'
import {cairoInstant} from '../src/requests/cairo.ts'
import {check} from './errors.ts'
import {fileId} from './integrationsProviders.ts'
import {batch,id} from './validation.ts'

export function spreadsheetId(value:unknown) {
  check(typeof value==='string' && value.length<=1024)
  const file=/^https:\/\/docs\.google\.com\/spreadsheets\/d\/([a-zA-Z0-9_-]+)(?:\/edit)?\/?(?:[?#][^\s\\]*)?$/.exec(value)?.[1]??value
  check(fileId(file))
  return file
}

export class SheetIssue extends Error {
  readonly row:number
  constructor(code:string,row:number) {super(code); this.row=row}
}

function valid(ok:unknown,row:number,code='SHEET_ROW'):asserts ok {
  if (!ok) throw new SheetIssue(code,row)
}

function table(input:unknown[][],headers:string[],limit:number,integerColumn:number) {
  valid(Array.isArray(input) && Array.isArray(input[0]) && input[0].length===headers.length &&
    headers.every((header,index)=>input[0][index]===header),1,'SHEET_HEADER')
  valid(input.length>1 && input.length<=limit+1,1,'SHEET_SIZE')
  return input.slice(1).map((cells,index)=>{
    const row=index+2
    valid(Array.isArray(cells) && cells.length===headers.length,row)
    return Array.from(cells,(cell,i)=>{
      if (i===integerColumn && typeof cell==='number' && Number.isSafeInteger(cell) && cell>0 && cell<1e15) return String(cell)
      valid(typeof cell==='string' && cell.length>0 && cell.length<=2048,row)
      // Reject hidden prefixes, bidi controls, line breaks, full-width formula
      // openers and all Sheets formulas, including those in descriptive cells.
      valid(!/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(cell) &&
        !/^[=+\-@]/.test(cell.normalize('NFKC').trimStart()),row,'SHEET_FORMULA')
      valid(cell.trim()===cell,row)
      return cell
    })
  })
}

export function parseFinance(values:unknown[][],month:string):FinanceLine[] {
  const references=new Set<string>()
  return table(values,financeHeaders,2000,4).map(([date,reference,direction,currency,amountMinor,description],i)=>{
    const row=i+2
    valid(parseDate(date) && date.slice(0,7)===month && id(reference) && description.length<=300 &&
      (direction==='income' || direction==='expense') && isCurrency(currency) && isAmount(amountMinor),row)
    const key=reference.toLowerCase()
    valid(!references.has(key),row,'SHEET_DUPLICATE')
    references.add(key)
    return {date,reference,direction,currency,amountMinor,description}
  })
}

const activities:Activity[]=['online','onsite','football','camp','course','nursery']
function summary({date,time,duration,title,titleEn}:Lesson) {
  return {date,time,duration,title,titleEn}
}

export function parseSchedule(values:unknown[][],data:Academy,month:string,now=Date.now()) {
  const ids=new Set<string>(),editing=new Set<string>()
  const rows:ScheduleLine[]=[],lessons:Lesson[]=[]
  const numbers=new Map<string,number>()
  const source=table(values,scheduleHeaders,500,3)
  const students=new Map(data.students.map(student=>[student.id,student]))
  const prior=new Map(data.lessons.map(lesson=>[lesson.id,lesson]))
  for (const [index,fields] of source.entries()) {
    const row=index+2
    const [key,date,time,length,teacherId,roster,kind,title,titleEn]=fields
    const studentIds=roster.split(','), duration=Number(length)
    const activity=activities.find(value=>value===kind)
    valid(id(key) && id(teacherId) && activity && parseDate(date) && date.slice(0,7)===month &&
      validTime(time) && /^[1-9]\d{0,2}$/.test(length) && duration<=720 && title.length<=160 &&
      titleEn.length<=200 && studentIds.length<=300 && studentIds.every(id) &&
      new Set(studentIds).size===studentIds.length,row)
    valid(!ids.has(key),row,'SHEET_DUPLICATE')
    ids.add(key)
    valid(activeTeacher(data,teacherId) && studentIds.every(studentId=>{
      const student=students.get(studentId)
      return student && student.teacherId===teacherId && student.activity===activity
    }),row,'SHEET_ROSTER')
    const old=prior.get(key)
    const lesson:Lesson={...old,id:key,date,time,duration,teacherId,studentIds,activity,title,titleEn,status:'scheduled'}
    if (old) {
      valid(old.teacherId===teacherId && old.activity===activity && old.studentIds.length===studentIds.length &&
        studentIds.every(studentId=>old.studentIds.includes(studentId)) && old.date.slice(0,7)===month,row,'SHEET_ROSTER')
      valid(old.status==='scheduled',row,'SHEET_LOCKED')
      if (JSON.stringify(summary(old))===JSON.stringify(summary(lesson))) continue
      valid(!old.season && !lessonLocked(data,old) && (cairoInstant(old.date,old.time)??0)>now &&
        !data.tickets.some(t=>t.lessonId===key && t.status==='pending') &&
        !old.meetingId && !old.meetingUrl && !old.browserUrl,row,'SHEET_LOCKED')
    }
    valid((cairoInstant(date,time)??0)>now,row,'SHEET_TIME')
    editing.add(key)
    numbers.set(key,row)
    lessons.push(lesson)
    rows.push({lesson:{...summary(lesson),id:key,teacherId,studentIds,activity},...(old && {previous:summary(old)})})
  }
  // Check the resulting calendar, allowing a real swap of two future slots.
  const calendar=data.lessons.filter(l=>!editing.has(l.id))
  // Cairo jumps across the DST boundary. Preserve the application's wall-clock
  // rule and also reject actual elapsed-time collisions across midnight.
  const starts=new Map<string,number|undefined>()
  function instant(l:Lesson) {
    if (!starts.has(l.id)) starts.set(l.id,cairoInstant(l.date,l.time))
    return starts.get(l.id)
  }
  function intersects(a:Lesson,b:Lesson) {
    if (b.status==='cancelled') return false
    if (overlap(a,b)) return true
    if (a.teacherId!==b.teacherId && !a.studentIds.some(key=>b.studentIds.includes(key))) return false
    if (Math.abs(Date.parse(a.date)-Date.parse(b.date))>86400000) return false
    const left=instant(a),right=instant(b)
    return left===undefined || right===undefined ||
      (left<right+b.duration*60000 && right<left+a.duration*60000)
  }
  for (const lesson of lessons) {
    valid(!calendar.some(other=>intersects(lesson,other)),numbers.get(lesson.id)!,'SHEET_OVERLAP')
    calendar.push(lesson)
  }
  const changes=lessons.map(record=>({collection:'lessons' as const,record}))
  if (changes.length) batch({changes,revision:data.revision})
  return {changes,rows,unchanged:source.length-rows.length}
}
