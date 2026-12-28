import type { Lang, Lesson } from './types'

import { clockAt, lessonEnd, lessonStamp, type LessonClock } from './lessonTime.ts'
export { clockAt, zone } from './lessonTime.ts'

export const today = () => clockAt().date
export function parseDate(date:string) {
  const parsed = new Date(date+'T12:00:00Z')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0,10)!==date) return undefined
  return parsed
}
export function plusDays(date:string,count:number) {
  const parsed=parseDate(date)
  if(!parsed||!Number.isInteger(count)) throw new Error('Invalid calendar input')
  parsed.setUTCDate(parsed.getUTCDate()+count)
  return parsed.toISOString().slice(0,10)
}
export const weekday = (date:string) => parseDate(date)?.getUTCDay() ?? -1
export const isoOrder = (a:Pick<Lesson,'date'|'time'>,b:Pick<Lesson,'date'|'time'>) => (a.date+' '+a.time).localeCompare(b.date+' '+b.time)
export const minuteOfDay = (time:string) => Number(time.slice(0,2))*60+Number(time.slice(3,5))
export function minutesUntil(date:string,time:string,now=clockAt()){
  return Math.round((Date.parse(date+'T00:00:00Z')-Date.parse(now.date+'T00:00:00Z'))/60000)+minuteOfDay(time)-minuteOfDay(now.time)
}
export function nextClasses(lessons:Lesson[],studentId:string,now:LessonClock=Date.now()){
  const stamp=lessonStamp(now)
  return lessons.filter(l=>l.studentIds.includes(studentId)&&l.status==='scheduled'&&lessonEnd(l)>stamp).sort(isoOrder)
}
export const locale = (lang:Lang) => lang==='ar'?'ar-EG-u-nu-latn':'en-GB'
const dayFormat = (lang:Lang) => new Intl.DateTimeFormat(locale(lang),{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'})
const numericFormat = (lang:Lang) => new Intl.DateTimeFormat(locale(lang),{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'})
const monthFormat=(lang:Lang)=>new Intl.DateTimeFormat(locale(lang),{month:'long',year:'numeric',timeZone:'UTC'})
const months={ar:monthFormat('ar'),en:monthFormat('en')}
export function monthName(key:string,lang:Lang){
  const d=parseDate(key+'-01')
  return d?months[lang].format(d):key
}
export function shiftMonth(key:string, amount:number){
  const d=parseDate(key+'-01')
  if(!d)return key
  d.setUTCMonth(d.getUTCMonth()+amount)
  return d.toISOString().slice(0,7)
}
const days={ar:dayFormat('ar'),en:dayFormat('en')}
const dates={ar:numericFormat('ar'),en:numericFormat('en')}
export function dayLabel(date:string,lang:Lang) {
  const d=parseDate(date)
  return d?days[lang].format(d):date
}
export function fullDate(date:string,lang:Lang){
  const d=parseDate(date)
  return d?dates[lang].format(d):date
}
export function relativeDay(date:string,lang:Lang,now=today()){
  if(date===now)return lang==='ar'?'اليوم':'Today'
  if(date===plusDays(now,1))return lang==='ar'?'غدًا':'Tomorrow'
  if(date===plusDays(now,-1))return lang==='ar'?'أمس':'Yesterday'
  return dayLabel(date,lang)
}
export function timeLabel(time:string,lang:Lang) {
  if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))return time
  const h=Number(time.slice(0,2))
  const suffix=lang==='ar'?(h<12?'ص':'م'):(h<12?'AM':'PM')
  return (h%12||12)+':'+time.slice(3,5)+' '+suffix
}
export const digits=(s:string)=>s.replace(/[٠-٩۰-۹]/g,d=>String(d.charCodeAt(0)-(d.charCodeAt(0)>1775?1776:1632)))
export function normalize(s:string) {
 return digits(s.normalize('NFKD').toLowerCase()).replace(/[\u0300-\u036f\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06edـ]/g,'').replace(/[أإآٱ]/g,'ا').replace(/[يىئ]/g,'ي').replace(/ة/g,'ه').replace(/ؤ/g,'و').replace(/\s+/g,' ').trim()
}
let serial = 0
// Local record identifiers are not authentication tokens.
export function uid(prefix:string){
  serial=(serial+1)%1679616
  return [prefix,Date.now().toString(36),serial.toString(36),Math.random().toString(36).slice(2,11)].join('-')
}
export function maskedEmail(email:string) {
  const i=email.indexOf('@')
  return i<1?'—':email[0]+'•••'+email.slice(i)
}
