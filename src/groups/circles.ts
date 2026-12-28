import type { Academy, Actor, Lesson, Student } from '../core/types.ts'
import { lessonEnd, lessonStamp, lessonStarted, type LessonClock } from '../core/lessonTime.ts'
import { isoOrder } from '../core/time.ts'
import { availableStudents } from './model.ts'

export type Circle = {
  id:string
  next:Lesson
  students:Student[]
  running:boolean
  count:number
}

// Lessons do not have a series ID. Coalesce only identical rosters, teacher,
// program and titles, and open the actual next occurrence. Never infer a seat.
export function activeCircles(actor:Actor, data:Academy, now:LessonClock=Date.now()) {
  const students = new Map(availableStudents(actor,data).map(s => [s.id,s]))
  const stamp = lessonStamp(now)
  const circles = new Map<string,Circle>()
  for (const lesson of data.lessons) {
    const {teacherId,activity,studentIds,title,titleEn} = lesson
    if ((activity !== 'online' && activity !== 'onsite') || lesson.status !== 'scheduled' ||
        studentIds.length < 2 || new Set(studentIds).size !== studentIds.length ||
        !studentIds.every(id => students.has(id)) || !(lessonEnd(lesson) > stamp)) continue
    const key = JSON.stringify([teacherId,activity,title,titleEn,[...studentIds].sort()])
    const previous = circles.get(key)
    if (previous && isoOrder(previous.next,lesson) <= 0) {
      previous.count++
      continue
    }
    circles.set(key,{id:lesson.id,next:lesson,students:studentIds.map(id => students.get(id)!),
      running:lessonStarted(lesson,stamp),count:(previous?.count ?? 0)+1})
  }
  return [...circles.values()].sort((a,b) => isoOrder(a.next,b.next))
}
