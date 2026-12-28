import type { Lesson } from '../core/types'
import { advance, eligibleLessons, type Now } from '../requests/calendar'
import { familyScope } from '../requests/scope'
import type { FamilyProps, studentInfo } from './model'

// Use the same teacher, clock, enrolment and attendance rules as the form.
// An alternative is a different request for a different lesson.
export function lessonActions(p:FamilyProps, info:ReturnType<typeof studentInfo>, lesson:Lesson, now:Now) {
  const family=familyScope(p)
  if(!family) return {canExcuse:false,canChange:false,canMakeup:false}
  const waiting=family.tickets.filter(ticket=>ticket.status==='pending')
  const existing=waiting.find(ticket=>ticket.lessonId===lesson.id && ticket.kind==='excuse')
  const makeup=family.tickets.find(ticket=>ticket.lessonId===lesson.id && ticket.kind==='makeup' &&
    (ticket.status==='pending'||ticket.status==='approved'))
  const attendance=info.reports.find(report=>report.lessonId===lesson.id)?.attendance
  const missed=info.approved.has(lesson.id)||attendance==='absent'||attendance==='excused'
  const canMakeup=missed && !makeup && eligibleLessons({...family,data:p.data},'makeup',now).some(l=>l.id===lesson.id)
  const choices=eligibleLessons({...family,data:p.data},'excuse',now)
    .filter(l=>!info.approved.has(l.id) && !info.termHold(l))
  const current=choices.some(l=>l.id===lesson.id)
  const pending=(id:string)=>waiting.some(t=>t.lessonId===id && (t.kind==='change'||t.kind==='excuse'))
  const closed=advance(lesson,now).closed
  const alternative=closed && current ? choices.find(l=>l.id!==lesson.id && l.activity===lesson.activity &&
    !advance(l,now).closed && !pending(l.id)) : undefined
  return {canExcuse:current && !existing,canChange:current && !closed && !pending(lesson.id),existing,alternative,makeup,canMakeup}
}
