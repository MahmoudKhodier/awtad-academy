import type {Lesson,ScreenProps} from '../core/types'
import {clockAt,fullDate,timeLabel} from '../core/time'

export function person(p:ScreenProps,id:string) {
  const match=p.data.people.find(r=>r.id===id)??p.data.students.find(r=>r.id===id)
  return match ? (p.lang==='en' && match.nameEn || match.name) : id
}
export function lessonLabel(p:ScreenProps,l:Pick<Lesson,'date'|'time'|'teacherId'|'title'|'titleEn'>) {
  return [fullDate(l.date,p.lang),timeLabel(l.time,p.lang),person(p,l.teacherId),p.lang==='en' && l.titleEn || l.title].join(' · ')
}
export function stamp(p:ScreenProps,iso:string) {
  const local=clockAt(new Date(iso))
  return fullDate(local.date,p.lang)+' · '+timeLabel(local.time,p.lang)
}
