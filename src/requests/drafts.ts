import { clockAt } from '../core/time'
import type { Route } from '../core/types'
import { newIds, review, submission, type Draft, type Review } from './model'
import type { Family } from './scope'

type Saved = {
  form:Draft; route:Route; ids:string[]; source:string
  pending?:boolean; failed?:boolean; changed?:boolean
}

// Keep drafts in memory only. Returning from another screen, changing language
// and switching students must never send, clear, or show someone else's work.
const cache = new Map<string,Saved>()
const listeners = new Set<()=>void>()
let revision = 0
export const draftRevision = ()=>revision
const owner = (p:Family) => JSON.stringify([p.demo,p.actor.id,p.child.id])
export const draftKey = (p:Family) => owner(p)+'/'+JSON.stringify([p.route.name,p.route.id,p.route.sub])
export const draftFor = (key:string) => cache.get(key)
export const draftsFor = (p:Family) => [...cache].filter(([key])=>key.startsWith(owner(p)+'/')).map(([,v])=>v)

// Back reuses the same route object. A fresh visit, even to the same tab,
// gets a new one. Keep searches out of the URL and out of other students' lists.
type HistoryPosition = {filter:string;query:string;limit:number}
let visits = new WeakMap<Route,{owner:string;position?:HistoryPosition;submitted?:string[]}>()
function visit(p:Family) {
  const state=visits.get(p.route)
  return state?.owner===owner(p) ? state : undefined
}
export function historyFor(p:Family) {
  return visit(p)?.position ?? {filter:p.route.sub || 'all',query:'',limit:10}
}
export function rememberHistory(p:Family,position:HistoryPosition) {
  visits.set(p.route,{owner:owner(p),position})
}
export function recordedFor(p:Family) {
  const ids=visit(p)?.submitted
  return ids?.filter(id=>p.tickets.some(r=>r.id===id))
}

export function subscribe(listener:()=>void) {
  listeners.add(listener)
  return ()=>{listeners.delete(listener)}
}

function warn(event:BeforeUnloadEvent) {
  event.preventDefault()
  event.returnValue = true
}
function notify() {
  revision++
  if (typeof window!=='undefined' && window.addEventListener) {
    if (cache.size) window.addEventListener('beforeunload',warn)
    else window.removeEventListener('beforeunload',warn)
  }
  listeners.forEach(listener=>listener())
}
export function clearRequestDrafts() {
  cache.clear()
  visits = new WeakMap()
  notify()
}

export function sourceOf(p:Family,d:Draft) {
  const l = p.lessons.find(l=>l.id===d.lessonId)
  const s = p.terms.find(s=>s.id===d.termId)
  const slot = p.data.entries.find(e=>e.kind==='slot' && e.staffId===p.teacher?.id && e.id===d.appointment?.slotId)
  return JSON.stringify([
    d.action==='email' && p.child.email,
    l && ['extra','duration','permanent'].includes(d.action) && [
      p.data.entries.filter(e=>e.kind==='bookingFees' && e.studentId===p.child.id).map(e=>e.fields),
      p.terms.map(s=>[s.id,s.activity,s.status,s.start,s.end,s.sessions]),
      p.actor.bookingView?.counters.find(c=>c.studentId===p.child.id),
    ],
    l && [l.title,l.titleEn,l.date,l.time,l.teacherId,l.duration,l.status,l.studentIds.length,p.teacher?.id],
    s && [s.activity,s.status,s.start,s.end,s.sessions],
    slot && [slot.fields.active,slot.fields.time,slot.fields.day,slot.fields.duration],
    d.more?.map(part=>{
      const lesson=p.lessons.find(row=>row.id===part.lessonId)
      const opening=p.data.entries.find(row=>row.kind==='slot' && row.staffId===p.teacher?.id && row.id===part.appointment?.slotId)
      return [lesson && [lesson.id,lesson.date,lesson.time,lesson.duration,lesson.teacherId,lesson.status,lesson.studentIds.length],
        opening && [opening.id,opening.fields.active,opening.fields.time,opening.fields.day,opening.fields.duration]]
    }),
  ])
}

export function remember(p:Family,form:Draft,reviewed=false) {
  const key = draftKey(p), previous = cache.get(key)
  if (previous?.pending || visit(p)?.submitted) return
  const same = previous && previous.form.action===form.action &&
    previous.form.lessonId===form.lessonId && previous.form.termId===form.termId &&
    previous.form.appointment?.slotId===form.appointment?.slotId &&
    JSON.stringify(previous.form.more)===JSON.stringify(form.more)
  cache.set(key,{form,route:p.route,ids:newIds(Math.max(2,1+(form.more?.length??0)),previous?.ids),
    source:same && !reviewed ? previous.source : sourceOf(p,form)})
  notify()
}

export function discard(key:string) {
  if (cache.get(key)?.pending) return
  cache.delete(key)
  notify()
}

// IDs survive ambiguous network failures. Recheck cutoffs and availability at
// the actual press, even when a native app was suspended on the review screen.
export async function send(p:Family,form:Draft,preview:Review,now=new Date()) {
  const key = draftKey(p), previous = cache.get(key)
  if (p.busy || visit(p)?.submitted || previous?.pending || (previous && previous.form!==form) || 'issue' in preview) return
  const draft = previous ?? {form,route:p.route,ids:newIds(preview.requests.length),source:sourceOf(p,form)}
  const fresh = review(p,form,{...clockAt(now),stamp:now.getTime()})
  if ('issue' in fresh || JSON.stringify(preview)!==JSON.stringify(fresh) || draft.source!==sourceOf(p,form)) {
    cache.set(key,{...draft,changed:true})
    notify()
    return
  }
  const ids = draft.ids.slice(0,fresh.requests.length)
  const changes = submission(p,fresh.requests,ids,now.toISOString())
  if (!changes.length) return
  const pending = {...draft,pending:true,failed:false,changed:false}
  cache.set(key,pending)
  notify()
  let ok = false
  try { ok = await p.save(changes) } catch { /* Keep the complete draft for retry. */ }
  if (cache.get(key)!==pending) return
  if (ok) {
    cache.delete(key)
    // Keep only the IDs for this visit. Back from details or receipt upload
    // should show the result, never an apparently unsent duplicate form.
    visits.set(p.route,{owner:owner(p),submitted:ids})
  }
  else cache.set(key,{...draft,failed:true})
  notify()
  if (ok) return ids
}
