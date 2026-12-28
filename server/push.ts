import { randomBytes } from 'node:crypto'
import { maskedEmail } from '../src/core/time.ts'
import type { PushStatus } from '../src/push/types.ts'
import { authenticate, throttle } from './auth.ts'
import type { BranchScopes } from './branches.ts'
import { allow, check } from './errors.ts'
import { digest } from './pushEvents.ts'
import { destination, type PushProviders } from './pushProviders.ts'
import type { Store } from './store.ts'
import { object } from './validation.ts'

export { enqueuePush } from './pushEvents.ts'
export { configuredPush, type PushProviders, type PushMailer } from './pushProviders.ts'
export { deliverPush, startPush } from './pushQueue.ts'

function proof(value:unknown) {
  check(typeof value === 'string' && /^[\w-]{43}$/.test(value))
  return digest(value)
}

export function pushRoute(store:Store,auth:string|undefined,client:string,input:unknown,
  providers?:PushProviders, _scopes?:BranchScopes):PushStatus {
  throttle(store,'push/ip/'+client,180,5)
  check(object(input))
  return store.transaction(() => {
    const db = store.db
    // This one-way capability can only revoke one installation, even if a web
    // reload has discarded the bearer token. It never returns account state.
    if (input.action === 'release') {
      db.prepare('DELETE FROM push_devices WHERE id=?').run(proof(input.proof))
      return {enabled:false}
    }
    const {actor,hash} = authenticate(store,auth)
    allow(actor.role === 'teacher' || actor.role === 'parent')
    throttle(store,'push/account/'+actor.id,60,5)
    const teacher = actor.role === 'teacher'
    const email = teacher ? providers?.reminder : undefined
    const address = email?.addresses.get(actor.id)
    const remove = () => db.prepare('DELETE FROM push_devices WHERE session=?').run(hash)
    const forget = () => db.prepare('DELETE FROM push_reminders WHERE account_id=?').run(actor.id)
    const previous = teacher && db.prepare('SELECT address_hash FROM push_reminders WHERE account_id=?').get(actor.id)
    if (previous && email && (!address || previous.address_hash !== digest(address))) forget()
    switch (input.action) {
      case 'status': break
      case 'subscribe': {
        const key = proof(input.proof)
        const dest = destination(input.destination)
        check(input.lang === 'ar' || input.lang === 'en')
        allow(providers?.[dest.channel])
        const fingerprint = digest(dest.channel === 'expo' ? dest.token : dest.endpoint)
        db.prepare('DELETE FROM push_devices WHERE session IN (SELECT digest FROM sessions WHERE expires<=?)').run(Date.now())
        // An opt-in cannot silently take a different live session's address.
        allow(!db.prepare('SELECT 1 FROM push_devices WHERE (endpoint_hash=? OR id=?) AND session<>?')
          .get(fingerprint,key,hash))
        const existing = db.prepare('SELECT id,endpoint_hash FROM push_devices WHERE session=?').get(hash)
        if (existing?.id === key && existing.endpoint_hash === fingerprint) break
        remove()
        db.prepare('INSERT INTO push_devices(id,session,endpoint_hash,channel,destination,lang) VALUES(?,?,?,?,?,?)')
          .run(key,hash,fingerprint,dest.channel,JSON.stringify(dest),input.lang)
        store.audit(actor.id,'push.subscribe')
        break
      }
      case 'unsubscribe':
        if (remove().changes) store.audit(actor.id,'push.unsubscribe')
        break
      case 'reminder':
        allow(teacher)
        check(typeof input.enabled === 'boolean' && (input.lang === 'ar' || input.lang === 'en'))
        if (input.enabled) {
          allow(address)
          db.prepare(`INSERT INTO push_reminders(account_id,address_hash,lang) VALUES(?,?,?)
            ON CONFLICT(account_id) DO UPDATE SET address_hash=excluded.address_hash,lang=excluded.lang`)
            .run(actor.id,digest(address),input.lang)
        } else forget()
        store.audit(actor.id,input.enabled ? 'reminder.enable' : 'reminder.disable')
        break
      default: check(false)
    }
    const enabled = !!db.prepare('SELECT 1 FROM push_devices WHERE session=?').get(hash)
    const optedIn = !!teacher && !!db.prepare('SELECT 1 FROM push_reminders WHERE account_id=?').get(actor.id)
    return {
      enabled,
      ...(providers?.web && {webKey:providers.web.publicKey}),
      ...(providers?.expo && {expo:true}),
      ...(!enabled && (providers?.web || providers?.expo) && {proof:randomBytes(32).toString('base64url')}),
      ...(teacher && (email || optedIn) && {reminder:{
        enabled:optedIn,time:email?.time ?? '23:45',...(address && {address:maskedEmail(address)}),
      }}),
    }
  })
}
