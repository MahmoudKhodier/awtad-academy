import type { Activity, Actor, Registration } from '../core/types'
import { normalize, today } from '../core/time'
import { cleanPhone, emptyForm, registrationFields, type Application, type Stage } from './application'
import { intents, type Branch, type Intent } from './content'

export type Register = (request: Registration) => Promise<string | undefined>
export type Draft = {form: Application; stage?: Stage; pending?: boolean; failed?: boolean; retry?: {form: Application; request: Registration}}

// Child details stay out of URLs, browser storage, and native device preferences.
const drafts = new Map<string, Draft>()
const selections = new Map<string, {intent:Intent; branch:Branch}>()
// Only the latest successful submission is available for optional handoff.
// Do not look up applications in the office list or store details in routes.
let receipt: {key: string; request: Registration} | undefined
const watchers = new Set<() => void>()
let version = 0
export const progressVersion = () => version
export function draftKey(actor: Actor, demo: boolean, activity: Activity, intent: Intent) {
  return JSON.stringify([actor.id, actor.role, demo, activity, intent])
}
export const currentDraft = (key: string) => drafts.get(key)
export function latestReference(key: string) {
  return receipt?.key === key ? receipt.request.id : undefined
}
export function receivedRequest(actor: Actor, demo: boolean, activity: Activity, reference?: string) {
  if (!receipt || receipt.request.activity !== activity || receipt.request.id !== reference) return
  const {key, request} = receipt
  if (intents[activity].some(intent => draftKey(actor, demo, activity, intent) === key)) return request
}
// The form allows a country code with or without the international prefix.
const phoneDigits = (phone: string) => cleanPhone(phone).replace(/^\+/, '')
export function matchingReference(key: string, form: Application) {
  if (receipt?.key === key && normalize(form.name) === normalize(receipt.request.name)
    && phoneDigits(form.phone) === phoneDigits(receipt.request.phone)) return receipt.request.id
}

// Navigation hints only. Neither a saved applicant nor an office record is a search result.
export function applicationProgress(actor: Actor, demo: boolean) {
  const open: {activity: Activity; intent: Intent; sub: string; pending: boolean}[] = []
  let last: {activity: Activity; id: string} | undefined
  for (const activity of Object.keys(intents) as Activity[]) {
    for (const intent of intents[activity]) {
      const key = draftKey(actor, demo, activity, intent)
      const draft = currentDraft(key)
      if (draft) open.push({activity, intent, sub: [intent, draft.stage ?? 'student', draft.form.branch].join(':'), pending: !!draft.pending})
      const id = latestReference(key)
      if (id) last = {activity, id}
    }
  }
  return {open, last}
}
// Remember the branch and request type on Back, including non-default enquiries.
export function programSelection(actor: Actor, demo: boolean, activity: Activity) {
  const key = JSON.stringify([actor.id, actor.role, demo, activity])
  return {
    read: () => selections.get(key),
    remember: (intent: Intent, branch: Branch) => selections.set(key, {intent, branch}),
  }
}
export function subscribe(listener: () => void) {
  watchers.add(listener)
  return () => { watchers.delete(listener) }
}
function protect(event: BeforeUnloadEvent) {
  event.preventDefault()
  event.returnValue = true
}
function notify() {
  version++
  if (typeof window !== 'undefined' && window.addEventListener) {
    if (drafts.size) window.addEventListener('beforeunload', protect)
    else window.removeEventListener('beforeunload', protect)
  }
  watchers.forEach(listener => listener())
}
export function saveDraft(key: string, form: Application) {
  const stored = drafts.get(key)
  if (stored?.pending) return
  drafts.set(key, {form, stage: stored?.stage, retry: stored?.retry})
  notify()
}
export function rememberStage(key: string, stage: Stage) {
  const stored = drafts.get(key)
  if (!stored || stored.pending || stored.stage === stage) return
  drafts.set(key, {...stored, stage})
  notify()
}
export function discardDraft(key: string) {
  if (drafts.get(key)?.pending) return
  drafts.delete(key)
  notify()
}
export function clearCatalogDrafts() {
  drafts.clear()
  selections.clear()
  receipt = undefined
  notify()
}

export function retryRequest(draft: Draft | undefined, intent: Intent) {
  if (!draft?.retry) return
  const {form, request} = draft.retry
  // Compare only what goes to the office, in one language. Reformatting the
  // time, reordering days or editing a now-hidden field isn't a new request.
  const fields = (value: Application) => ({
    ...registrationFields(value, request.activity, intent, (_, en) => en),
    phone: phoneDigits(value.phone),
  })
  if (JSON.stringify(fields(form)) === JSON.stringify(fields(draft.form))) return request
}

export async function submitDraft(key: string, request: Registration, register: Register, intent: Intent) {
  const stored = drafts.get(key)
  if (!stored || stored.pending || !stored.form.agreed) return
  // The server recognises only the exact original request, including ID and time.
  request = retryRequest(stored, intent) ?? request
  const form = {...stored.form, days:[...stored.form.days]}
  const sent = {...request, preferredDays:[...request.preferredDays], extra:{...request.extra}}
  const saving = {form: stored.form, stage: stored.stage, pending: true, retry: stored.retry}
  drafts.set(key, saving)
  notify()
  let id: string | undefined
  try { id = await register(request) } catch { /* Keep all fields editable for retry. */ }
  if (drafts.get(key) !== saving) return
  if (id) {
    receipt = {key, request:{...sent, id}}
    drafts.delete(key)
  } else drafts.set(key, {form: stored.form, stage: stored.stage, failed: true, retry: {form, request:sent}})
  notify()
  return id
}

export function example(activity: Activity, branch: Branch): Application {
  const age = activity === 'nursery' ? 4 : 10
  return {
    ...emptyForm(branch), name: 'Sam Example Demo', guardian: 'Guardian Example', age: String(age),
    birth: '01/01/' + (Number(today().slice(0,4)) - age), phone: '+12025550123', email: 'guardian@example.test',
    residence: 'Example City', teacher: 'female', previous: 'no',
    track: activity === 'camp' ? 'girls' : activity === 'course' ? 'sahab' : '',
    days: activity === 'football' ? [6] : [1, 4], time: '17:30',
  }
}
