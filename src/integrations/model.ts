import type {Academy,Lesson} from '../core/types'
import {isoOrder} from '../core/time'
import {cairoInstant} from '../requests/cairo'
import type {FinanceLine, Finding, Reconciliation} from './client'

export const financeHeaders = ['date','reference','direction','currency','amountMinor','description']
export const scheduleHeaders = ['lessonId','date','time','duration','teacherId','studentIds','activity','title','titleEn']
export const meetingNumber = (value?:string)=>!!value && /^\d{9,11}$/.test(value)

export function zoomId(lesson:Lesson) {
  const url = lesson.meetingUrl || lesson.browserUrl
  if (!url) return
  const match = /^https:\/\/(?:[a-z0-9-]+\.)*zoom\.(?:us|com)\/(?:j|wc(?:\/join)?)\/(\d{9,11})(?:\/join)?\/?(?:[?#][^\s\\]*)?$/i.exec(url)
  if (!match || (lesson.meetingId && lesson.meetingId.replace(/\s/g,'')!==match[1])) return
  return match[1]
}

export function linkState(lesson:Lesson) {
  if (!lesson.meetingUrl && !lesson.browserUrl) return 'missing'
  if (zoomId(lesson)) return 'zoom'
  return 'other'
}

export function onlineLessons(data:Academy, month:string, upcoming:boolean, now=Date.now()) {
  return data.lessons.filter(l=>{
    if (l.activity!=='online' || l.status==='cancelled' || l.date.slice(0,7)!==month) return false
    const start = cairoInstant(l.date,l.time)
    return upcoming ? l.status==='scheduled' && start!==undefined && start>now :
      l.status==='complete' || (start!==undefined && start+l.duration*60000<=now)
  }).sort(isoOrder)
}

export function totals(rows:FinanceLine[]) {
  return (['EGP','USD'] as const).flatMap(currency=>{
    const lines = rows.filter(row=>row.currency===currency)
    if (!lines.length) return []
    let income=0n,expense=0n
    for (const line of lines) {
      if (line.direction==='income') income+=BigInt(line.amountMinor)
      else expense+=BigInt(line.amountMinor)
    }
    return [{currency,income,expense}]
  })
}

export type Evidence = {emails:string[]; unidentified:boolean} |
  Extract<Finding,'missingLink'|'unsupported'|'noReport'|'ambiguous'|'unavailable'>

// Participant names and shared family email addresses cannot identify a pupil.
// Missing evidence is never converted to a new attendance mark.
export function reconcile(data:Academy, lesson:Lesson, evidence:Evidence):Reconciliation[] {
  const address = (value:string)=>value.trim().toLowerCase()
  const counts=new Map<string,number>()
  for (const student of data.students) {
    const key=address(student.email)
    if (key) counts.set(key,(counts.get(key)??0)+1)
  }
  const matches=new Set(typeof evidence==='string' ? [] : evidence.emails.map(address))
  return lesson.studentIds.map(studentId=>{
    const lessonId=lesson.id
    const attendance=data.evaluations.find(e=>e.lessonId===lessonId && e.studentId===studentId)?.attendance
    const row={lessonId,studentId,attendance}
    if (typeof evidence==='string') return {...row,finding:evidence}
    const key=address(data.students.find(s=>s.id===studentId)?.email??'')
    if (!key || counts.get(key)!==1) return {...row,finding:'unverified'}
    const joined=matches.has(key)
    if (!joined && evidence.unidentified) return {...row,finding:'unverified'}
    const finding:Finding=!attendance ? 'missingRecord' :
      joined ? ['present','late'].includes(attendance) ? 'consistent':'conflict' :
      ['present','late'].includes(attendance) ? 'noMatch':'consistent'
    return {...row,finding,joined}
  })
}
