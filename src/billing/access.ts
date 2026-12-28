import type {Academy, Lesson} from '../core/types.ts'
import {plans, renewalSource} from './terms.ts'

export type LessonTermHold = 'paused'|'stopped'|'expired'

// Check a student's seat against the lesson's Cairo date. A room may be
// shared with an eligible sibling, so the presence of a link proves nothing.
// Build once per student and snapshot, including after a pause or an undo.
export function lessonTermHoldFor(data:Academy,studentId:string) {
  // A replacement can start on the same day as a cancelled term. Prefer
  // the active instruction independently of imported entry ordering.
  const priced=plans(data,studentId).sort((a,b)=>b.term.start.localeCompare(a.term.start) ||
    Number(b.term.status==='active')-Number(a.term.status==='active') || Number(a.cancelled)-Number(b.cancelled))
  const terms=data.subscriptions.filter(s=>s.studentId===studentId && s.activity==='online')
  const online=data.students.some(s=>s.id===studentId && s.activity==='online')
  const automatic=online ? renewalSource(terms,new Map(priced.map(p=>[p.term.id,p.entry]))) : undefined
  return ({activity,date}:Pick<Lesson,'activity'|'date'>):LessonTermHold|undefined=>{
    if (activity!=='online') return
    const plan=priced.find(p=>p.term.start<=date)
    // No price history for this date, e.g. a trial or an imported roster.
    if (!plan) return
    const {term,renew}=plan
    // A manual placement can restore access, including after cancellation
    // before the first lesson. It must cover this date and this student.
    const covering=terms.filter(s=>s.start>=term.start && s.start<=date && date<=s.end)
    if (covering.some(s=>s.status==='active')) return
    if (term.status==='paused') return 'paused'
    if (term.status==='expired') return 'expired'
    if (!renew) return 'stopped'
    if (covering.some(s=>s.status==='paused')) return 'paused'
    if (automatic?.plan.term.id!==term.id || date<automatic.next.start) return 'expired'
  }
}
