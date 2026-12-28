import { clockAt } from '../src/core/time.ts'
import type { Academy, Actor, Lang } from '../src/core/types.ts'
import { queue, teacherScope } from '../src/teacher/workspace.ts'
import { resolveActor } from './auth.ts'
import type { BranchScopes } from './branches.ts'
import { digest, eventStamp, type QueuedEvent } from './pushEvents.ts'
import { destination, type Delivery, type PushProviders } from './pushProviders.ts'
import type { Store } from './store.ts'

const minute = 60_000
const maxAttempts = 5
type Reminder = NonNullable<PushProviders['reminder']>

function unfinished(actor:Actor, academy:Academy, date:string, now:number) {
  const scope = teacherScope(academy,actor)
  return scope && queue(scope,date,now).todo.some(lesson => lesson.date === date)
}

function schedule(store:Store, reminder:Reminder, now:number) {
  const {date,time} = clockAt(new Date(now))
  if (time < reminder.time) return
  const existing = store.db.prepare('SELECT 1 FROM push_jobs WHERE id=?')
  const rows = store.db.prepare('SELECT account_id,address_hash FROM push_reminders').all()
    .map(row => ({row,key:digest(JSON.stringify(['reminder',row.account_id,date]))}))
    .filter(row => !existing.get(row.key))
  if (!rows.length) return
  const data = store.read()
  for (const {row,key} of rows) {
    const account = String(row.account_id)
    const actor = resolveActor(store,account,data)
    const address = reminder.addresses.get(account)
    if (actor?.role !== 'teacher' || !address || digest(address) !== row.address_hash) {
      store.db.prepare('DELETE FROM push_reminders WHERE account_id=?').run(account)
      continue
    }
    if (!unfinished(actor,data,date,now)) continue
    // Use the Cairo calendar date, including on the night when 23:45 repeats.
    store.db.prepare(`INSERT OR IGNORE INTO push_jobs(id,teacher,event,due,expires)
      VALUES(?,?,?,?,?)`).run(key,account,JSON.stringify({date}),now,now+26*60*minute)
  }
}

function emailAttempt(store:Store, reminder:Reminder|undefined, account:string, key:string, date:string, now:number) {
  const current = clockAt(new Date(now))
  if (!reminder || current.date !== date || current.time < reminder.time) return
  const pref = store.db.prepare('SELECT * FROM push_reminders WHERE account_id=?').get(account)
  const to = reminder.addresses.get(account)
  if (!pref || !to || digest(to) !== pref.address_hash) return
  const data = store.read()
  const actor = resolveActor(store,account,data)
  if (!actor || !unfinished(actor,data,date,now)) return
  return async ():Promise<Delivery> => {
    const en = pref.lang === 'en'
    await reminder.send({to,idempotencyKey:key,subject:en ? 'Awtad' : 'أوتاد',
      text:en ? 'Open Awtad and check today’s unfinished lesson reports.' : 'افتح تطبيق أوتاد وراجع تقارير حصص اليوم غير المكتملة.'})
    return 'accepted'
  }
}

function deviceAttempt(store:Store, providers:PushProviders, device:string, key:string, events:QueuedEvent[],
  receipt:string|null, now:number, scopes?:BranchScopes) {
  const row = store.db.prepare(`SELECT d.*,s.account_id FROM push_devices d JOIN sessions s
    ON s.digest=d.session WHERE d.id=? AND s.expires>?`).get(device,now)
  if (!row) return
  const data = store.read()
  const actor = resolveActor(store,String(row.account_id),data)
  if (!actor || !events.some(e => e.stamp && eventStamp(actor,data,e,scopes) === e.stamp)) return
  const target = destination(JSON.parse(String(row.destination)))
  const lang = row.lang as Lang
  if (target.channel === 'expo') {
    const provider = providers.expo
    if (provider) return () => receipt ? provider.receipt(receipt) : provider.send(target.token,lang)
  } else {
    const provider = providers.web
    if (provider) return () => provider.send(target,lang,key)
  }
}

// The next due time also leases the job. No transaction spans a provider call.
// If the process exits before settlement another worker can recover the lease.
// A receipt retry only checks the ticket. It never resubmits an accepted push.
function claim(store:Store, providers:PushProviders, now:number, scopes?:BranchScopes) {
  const row = store.db.prepare(`SELECT * FROM push_jobs WHERE state='pending' AND due<=? AND expires>?
    ORDER BY due,rowid LIMIT 1`).get(now,now)
  if (!row) return
  const id = String(row.id), device = row.device as string|null
  const attempts = Number(row.attempts)+1
  const event = JSON.parse(String(row.event))
  const send = attempts > maxAttempts ? undefined : device ?
    deviceAttempt(store,providers,device,id,event,row.receipt as string|null,now,scopes) :
    emailAttempt(store,providers.reminder,String(row.teacher),id,event.date,now)
  store.db.prepare('UPDATE push_jobs SET due=?,attempts=? WHERE id=?').run(now+2*minute,attempts,id)
  return {id,device,attempts,send}
}

export async function deliverPush(store:Store, providers:PushProviders, scopes?:BranchScopes,
  time = Date.now, active = () => true) {
  if (!active() || !store.db.isOpen) return
  const now = time()
  store.transaction(() => {
    store.db.prepare('DELETE FROM push_devices WHERE session IN (SELECT digest FROM sessions WHERE expires<=?)').run(now)
    store.db.prepare('DELETE FROM push_jobs WHERE expires<=?').run(now)
    if (providers.reminder) schedule(store,providers.reminder,now)
  })
  for (let n=0; n<50 && active() && store.db.isOpen; n++) {
    const job = store.transaction(() => claim(store,providers,time(),scopes))
    if (!job) return
    const {id,device,attempts,send} = job
    let result:Delivery = 'drop'
    // Never persist provider exception messages, destinations or credentials.
    try { if (send) result = await send() } catch { result = 'retry' }
    if (!store.db.isOpen) return
    store.transaction(() => {
      if (!store.db.prepare("SELECT 1 FROM push_jobs WHERE id=? AND attempts=? AND state='pending'").get(id,attempts)) return
      if (result === 'expired' && device) {
        store.db.prepare('DELETE FROM push_devices WHERE id=?').run(device)
      } else if (typeof result === 'object') {
        store.db.prepare('UPDATE push_jobs SET receipt=?,due=?,attempts=0 WHERE id=?')
          .run(result.ticket,time()+15*minute,id)
      } else if (result === 'retry' && attempts < maxAttempts) {
        store.db.prepare('UPDATE push_jobs SET due=? WHERE id=?').run(time()+minute*2**(attempts-1),id)
      } else {
        // Keep only a short-lived, opaque deduplication key for successful mail.
        // Disabling and re-enabling today must not trigger another reminder.
        store.db.prepare(`UPDATE push_jobs SET state=$state,receipt=NULL,event='{}',
          teacher=CASE WHEN $state='done' THEN NULL ELSE teacher END WHERE id=$id`)
          .run({state:result === 'accepted' ? 'done' : 'dropped',id})
      }
    })
  }
}

export function startPush(store:Store, providers?:PushProviders, scopes?:BranchScopes) {
  if (!providers?.web && !providers?.expo && !providers?.reminder) return () => {}
  let stopped = false, running = false
  async function tick() {
    if (running || stopped) return
    running = true
    try { await deliverPush(store,providers!,scopes,Date.now,() => !stopped) }
    catch { console.error('Notification queue unavailable.') }
    finally { running = false }
  }
  const timer = setInterval(tick,15_000)
  timer.unref()
  void tick()
  return () => { stopped=true; clearInterval(timer) }
}
