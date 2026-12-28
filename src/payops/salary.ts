import type {Academy, Entry, T} from '../core/types'
import {lessonEnded, lessonStamp, type LessonClock} from '../core/lessonTime'
import {attended} from '../core/assessment'
import {isAmount, isCurrency} from '../finance/money'
import {validMonth, validText} from '../finance/validation'

export const bases = ['hour','session','month'] as const
export type Basis = typeof bases[number]
export type Adjustment = {type:'credit'|'deduction'|'zoom'; amount:string; reason:string}
type Session = [id:string,date:string,time:string,duration:number]
type Fields = Entry['fields']
export type Calculation = {
  version:1; rateId:string; basis:Basis|'manual'; rate:string; gross:string; minutes:number
  adjustments:Adjustment[]; lessons:Session[]
}

export function basisName(basis:string,t:T) {
  return basis==='hour' ? t('بالساعة','Per hour') : basis==='session' ? t('بالحصة','Per session') :
    basis==='month' ? t('شهري ثابت','Fixed monthly') : t('مبلغ متفق عليه','Agreed amount')
}
export function adjustmentName(type:Adjustment['type'],t:T) {
  return type==='credit' ? t('إضافة تصحيحية','Credit') : type==='zoom' ? t('خصم زووم','Zoom deduction') : t('خصم يدوي','Manual deduction')
}

export function effectiveRate(rows:Entry[],staffId:string,month:string,currency:string):Entry|undefined {
  return rows.filter(r=>r.kind==='payRate' && r.staffId===staffId && r.fields.currency===currency && r.fields.month<=month)
    .sort((a,b)=>b.fields.month.localeCompare(a.fields.month) || Number(b.fields.version)-Number(a.fields.version))[0]
}

/** Evidence follows the teacher who delivered the lesson, even after a student moves. */
export function delivered(data:Academy,month:string,staffId?:string,now:LessonClock=Date.now()) {
  const stamp = lessonStamp(now)
  const students = new Set(data.students.map(s=>s.id))
  const teachers = new Set(data.people.filter(p=>p.role==='teacher').map(p=>p.id))
  const attendance = new Map<string,Set<string>>()
  for (const r of data.evaluations) {
    if (!r.published || !attended(r.attendance) || !students.has(r.studentId)) continue
    const key = JSON.stringify([r.lessonId,r.teacherId])
    const set = attendance.get(key) ?? new Set<string>()
    set.add(r.studentId)
    attendance.set(key,set)
  }
  const seen = new Set<string>()
  return data.lessons.flatMap(l=>{
    if ((staffId!==undefined && staffId!==l.teacherId) || !teachers.has(l.teacherId) || l.status!=='complete' ||
        l.date.slice(0,7)!==month || seen.has(l.id) || !lessonEnded(l,stamp)) return []
    const marked = attendance.get(JSON.stringify([l.id,l.teacherId]))
    const attendees = l.studentIds.filter(id=>marked?.has(id))
    if (!attendees.length) return []
    seen.add(l.id)
    return [{id:l.id,teacherId:l.teacherId,date:l.date,time:l.time,duration:l.duration,attendees}]
  }).sort((a,b)=>{
    const x = a.date+a.time+a.id, y = b.date+b.time+b.id
    return x<y ? -1 : x>y ? 1 : 0
  })
}

function adjustmentsList(input:Adjustment[]) {
  if (!Array.isArray(input) || input.length>12) return
  const list:Adjustment[] = []
  for (const item of input) {
    if (!item || !['credit','zoom','deduction'].includes(item.type) || !isAmount(item.amount) ||
        !validText(item.reason,200) || item.reason!==item.reason.trim()) return
    list.push({type:item.type,amount:item.amount,reason:item.reason})
  }
  return list
}

/** Calculate gross once from the full number of minutes. Round half up in minor currency units. */
export function calculate(data:Academy,staffId:string,month:string,currency:string,adjustments:Adjustment[],
                          manual?:string,now:LessonClock=Date.now()) {
  if (!staffId || !validMonth(month) || !isCurrency(currency)) return
  const list = adjustmentsList(adjustments)
  if (!list) return
  const source = manual===undefined ? effectiveRate(data.entries,staffId,month,currency) : undefined
  const rate = manual ?? source?.fields.amount
  const basis = manual===undefined ? source?.fields.basis as Basis : 'manual'
  if (!rate || !isAmount(rate) || (basis!=='manual' && !bases.includes(basis))) return
  const byLesson = basis==='hour' || basis==='session'
  const lessons:Session[] = byLesson ? delivered(data,month,staffId,now).map(l=>[l.id,l.date,l.time,l.duration]) : []
  const minutes = lessons.reduce((sum,l)=>sum+l[3],0)
  const gross = basis==='hour' ? (BigInt(rate)*BigInt(minutes)+30n)/60n :
    basis==='session' ? BigInt(rate)*BigInt(lessons.length) : BigInt(rate)
  const net = list.reduce((n,a)=>a.type==='credit' ? n+BigInt(a.amount) : n-BigInt(a.amount),gross)
  const detail:Calculation = {
    version:1,rateId:source?.id ?? '',basis,rate,gross:String(gross),minutes,adjustments:list,lessons,
  }
  return {detail,amount:String(net),valid:(!byLesson || !!lessons.length) && isAmount(String(net))}
}

// Keep each string within the common Entry limit. The first field also holds the immutable inputs.
export function calculationFields({lessons,...summary}:Calculation):Fields|undefined {
  const f:Fields = {calculation:JSON.stringify(summary)}
  let chunk = 1
  let buffer = ''
  for (const row of lessons) {
    const text = JSON.stringify(row)
    if (buffer.length+text.length+3>8000) {
      f['calc'+chunk++] = '['+buffer+']'
      buffer = ''
    }
    buffer += (buffer ? ',' : '')+text
  }
  if (chunk>12 || f.calculation.length>8000) return
  if (buffer) f['calc'+chunk] = '['+buffer+']'
  return f
}

export function readCalculation(f:Fields):Calculation|undefined {
  if (!f.calculation) return
  try {
    const v = JSON.parse(f.calculation)
    if (v?.version!==1 || !isAmount(v.rate) || !Array.isArray(v.adjustments)) return
    const lessons:Session[] = []
    for (let i=1;i<=12;i++) {
      const part = f['calc'+i]
      if (part===undefined) break
      const rows = JSON.parse(part)
      if (!Array.isArray(rows) || !rows.every(row=>Array.isArray(row) && row.length===4)) return
      lessons.push(...rows)
    }
    return {...v,lessons}
  } catch {return}
}

export function calculationMatches(e:Entry,data:Academy,now:LessonClock=Date.now()) {
  const f = e.fields, saved = readCalculation(f)
  if (!saved || !e.staffId || !data.people.some(p=>p.active && p.id===e.staffId)) return false
  const pay = calculate(data,e.staffId,f.month,f.currency,saved.adjustments,saved.basis==='manual' ? saved.rate : undefined,now)
  if (!pay?.valid || pay.amount!==f.amount) return false
  const expected = calculationFields(pay.detail)
  if (!expected || expected.calculation!==f.calculation) return false
  for (let i=1;i<=12;i++) if (expected['calc'+i]!==f['calc'+i]) return false
  if (!saved.lessons.length) return true
  const ids = new Set(saved.lessons.map(l=>l[0]))
  // A later transfer, currency switch or date correction cannot pay the same lesson twice.
  return !data.entries.some(r=>r.kind==='salary' && r.id!==e.id && r.fields.status!=='cancelled' &&
    readCalculation(r.fields)?.lessons.some(l=>ids.has(l[0])))
}