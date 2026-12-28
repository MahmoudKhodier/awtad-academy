import { createECDH, ECDH } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { isAbsolute } from 'node:path'
import type { Lang } from '../src/core/types.ts'
import type { Destination } from '../src/push/types.ts'
import { guardianAddress } from './email.ts'
import { ApiError, check } from './errors.ts'
import { id, object } from './validation.ts'

export type PushMailer = (message: {to: string; subject: string; text: string; idempotencyKey: string}) => Promise<void>
export type Delivery = 'accepted' | 'retry' | 'drop' | 'expired' | {ticket: string}
type Web = Extract<Destination, {channel: 'web'}>
export type PushProviders = {
  web?: { publicKey: string; send: (destination: Web, lang: Lang, key: string) => Promise<Delivery> }
  expo?: { send: (token: string, lang: Lang) => Promise<Delivery>; receipt: (ticket: string) => Promise<Delivery> }
  reminder?: { addresses: ReadonlyMap<string, string>; time: string; send: PushMailer }
}

function base64Key(value: unknown, bytes: number): value is string {
  if (typeof value !== 'string' || value.length > 100) return false
  const buf = Buffer.from(value, 'base64url')
  return buf.length === bytes && buf.toString('base64url') === value
}

// Browser-provided endpoints are untrusted. Only known HTTPS push services,
// their push paths and their default ports are eligible. Never follow redirects.
function webEndpoint(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 3072 || !/^[!-~]+$/.test(value)) return false
  const url = URL.parse(value)
  if (!url || url.href !== value || url.protocol !== 'https:' || url.username || url.password ||
      url.port || url.hash || url.pathname.length < 2) return false
  switch (url.hostname) {
    case 'fcm.googleapis.com': return /^\/(fcm\/send|wp)\//.test(url.pathname)
    case 'updates.push.services.mozilla.com': return url.pathname.startsWith('/wpush/')
    case 'web.push.apple.com': return true
    default: return /^[-a-z0-9]+\.notify\.windows\.com$/.test(url.hostname) && url.pathname.startsWith('/w/')
  }
}

export function destination(value: unknown): Destination {
  check(object(value))
  if (value.channel === 'expo') {
    check(typeof value.token === 'string' && /^(?:Expo|Exponent)PushToken\[[\w-]{8,256}\]$/.test(value.token))
    return {channel: 'expo', token: value.token}
  }
  check(value.channel === 'web' && webEndpoint(value.endpoint) && object(value.keys))
  const {p256dh, auth} = value.keys
  check(base64Key(p256dh,65) && base64Key(auth,16))
  try {
    const key = Buffer.from(p256dh,'base64url')
    const converted = ECDH.convertKey(key,'prime256v1')
    check(key[0] === 4 && Buffer.isBuffer(converted) && converted.equals(key))
  } catch { throw new ApiError(400,'INVALID','Invalid notification key.') }
  return {channel: 'web', endpoint: value.endpoint, keys: {p256dh,auth}}
}

function privateText(path: string | undefined, max = 4096) {
  check(path && isAbsolute(path) && statSync(path).isFile() && statSync(path).size <= max)
  return readFileSync(path, 'utf8').trim()
}
function accessKey(path: string | undefined) {
  const key = privateText(path)
  check(/^[\x21-\x7e]{16,4096}$/.test(key))
  return key
}

function httpFailure(status: number): Delivery {
  return status === 408 || status === 429 || status >= 500 ? 'retry' : 'drop'
}

function configuredWeb(env: NodeJS.ProcessEnv): PushProviders['web'] {
  if (env.AWTAD_WEB_PUSH !== '1') return
  const privateKey = privateText(env.AWTAD_VAPID_PRIVATE_KEY_FILE)
  const subject = env.AWTAD_VAPID_SUBJECT
  check(subject && (subject.startsWith('mailto:') && guardianAddress(subject.slice(7)) ||
    URL.parse(subject)?.protocol === 'https:') && base64Key(privateKey,32))
  const pair = createECDH('prime256v1')
  pair.setPrivateKey(Buffer.from(privateKey,'base64url'))
  const publicKey = pair.getPublicKey().toString('base64url')
  // Load the server-only dependency at configuration time. Unconfigured
  // installations and the mobile/web bundles never import Web Push.
  const webPush = createRequire(import.meta.url)('web-push') as typeof import('web-push')
  return { publicKey, async send(subscription,lang,key) {
    const details = webPush.generateRequestDetails(subscription,JSON.stringify({lang}),{
      vapidDetails: {subject,publicKey,privateKey}, TTL: 60, topic: key.slice(0,32),
    })
    const res = await fetch(details.endpoint, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
      headers: details.headers, body: new Uint8Array(details.body!),
    })
    await res.body?.cancel()
    if (res.ok) return 'accepted'
    return res.status === 404 || res.status === 410 ? 'expired' : httpFailure(res.status)
  }}
}

function configuredExpo(env: NodeJS.ProcessEnv): PushProviders['expo'] {
  if (env.AWTAD_EXPO_PUSH !== '1') return
  const key = accessKey(env.AWTAD_EXPO_ACCESS_TOKEN_FILE)
  async function post(body: unknown, ticket?: string): Promise<Delivery> {
    const res = await fetch('https://exp.host/--/api/v2/push/' + (ticket ? 'getReceipts' : 'send'), {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
      headers: {'Content-Type':'application/json', Authorization:'Bearer ' + key}, body: JSON.stringify(body),
    })
    if (!res.ok) {
      await res.body?.cancel()
      return httpFailure(res.status)
    }
    const response: unknown = await res.json()
    if (!object(response)) return 'retry'
    const data = Array.isArray(response.data) && !ticket ? response.data[0] : response.data
    if (!object(data)) return 'retry'
    const result = ticket ? data[ticket] : data
    if (!object(result)) return 'retry'
    if (result.status === 'ok') {
      if (ticket) return 'accepted'
      return id(result.id) ? {ticket:result.id} : 'retry'
    }
    const error = object(result.details) && result.details.error
    if (error === 'DeviceNotRegistered') return 'expired'
    return error === 'MessageRateExceeded' ? 'retry' : 'drop'
  }
  return {
    send: (to, lang) => post({
      to, ttl: 60, channelId:'awtad-updates', data:{awtadUpdate:1},
      title: lang === 'en' ? 'Awtad' : 'أوتاد',
      body: lang === 'en' ? 'Open the app to see what’s new.' : 'افتح التطبيق للاطّلاع على الجديد.',
    }),
    receipt: ticket => post({ids:[ticket]}, ticket),
  }
}

function configuredReminder(env: NodeJS.ProcessEnv, mailer?: PushMailer): PushProviders['reminder'] {
  if (env.AWTAD_REMINDER_EMAIL !== '1') return
  const time = env.AWTAD_REMINDER_TIME ?? '23:45'
  check(/^([01]\d|2[0-3]):[0-5]\d$/.test(time))
  const pairs: unknown = JSON.parse(privateText(env.AWTAD_REMINDER_EMAILS_FILE,256*1024))
  check(Array.isArray(pairs) && pairs.length)
  const addresses = new Map<string,string>()
  const used = new Set<string>()
  for (const pair of pairs) {
    check(Array.isArray(pair) && pair.length === 2 && id(pair[0]) && !addresses.has(pair[0]))
    const address = guardianAddress(pair[1])
    check(address && !used.has(address))
    addresses.set(pair[0], address)
    used.add(address)
  }
  if (mailer) return {addresses,time,send:mailer}
  const url = URL.parse(env.AWTAD_REMINDER_URL ?? '')
  check(url && url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash)
  const key = accessKey(env.AWTAD_REMINDER_KEY_FILE)
  return {addresses,time,async send(message) {
    const res = await fetch(url, {
      method:'POST', redirect:'error', signal:AbortSignal.timeout(8000),
      headers:{'Content-Type':'application/json', Authorization:'Bearer ' + key, 'Idempotency-Key':message.idempotencyKey},
      body:JSON.stringify(message),
    })
    await res.body?.cancel()
    if (!res.ok) throw new Error('Delivery declined.')
  }}
}

export function configuredPush(env: NodeJS.ProcessEnv, mailer?: PushMailer): PushProviders | undefined {
  try {
    const web = configuredWeb(env), expo = configuredExpo(env), reminder = configuredReminder(env,mailer)
    if (web || expo || reminder) return {web,expo,reminder}
  } catch {
    throw new ApiError(400,'INVALID','Check notification provider settings and private key files.')
  }
}
