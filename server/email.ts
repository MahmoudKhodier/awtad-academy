import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { canonical, issueSession, throttle } from './auth.ts'
import { ApiError, authenticated, check } from './errors.ts'
import type { Store } from './store.ts'
import { email, loginCode, object } from './validation.ts'

const lifetime = 300
type Delivery = {to: string, otp: string, expiresInSeconds: number}
export type Mailer = (delivery: Delivery) => Promise<void>

export function configuredMailer(config: NodeJS.ProcessEnv): Mailer | undefined {
  if (config.AWTAD_EMAIL_LOGIN !== '1') return
  const url = URL.parse(config.AWTAD_EMAIL_URL ?? '')
  const path = config.AWTAD_EMAIL_KEY_FILE
  check(url && url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash &&
    path && isAbsolute(path), 'Configure a private HTTPS mail endpoint and an absolute mail key file.')
  const key = readFileSync(path,'utf8').trim()
  check(/^[\x21-\x7e]{16,4096}$/.test(key), 'Invalid mail key file.')
  return async delivery => {
    const response = await fetch(url, {
      method:'POST', redirect:'error', signal:AbortSignal.timeout(5000),
      headers:{'Content-Type':'application/json', Authorization:'Bearer ' + key},
      body:JSON.stringify(delivery),
    })
    await response.body?.cancel()
    if (!response.ok) throw new Error('Delivery declined.')
  }
}

export function guardianAddress(value: unknown) {
  if (typeof value !== 'string' || value.length > 254) return
  const normalized = value.trim().toLowerCase()
  if (email(normalized) && !/[(),:;<>"\\\[\]]/.test(normalized)) return normalized
}

// This separate association can only be set by the local administrator after verification.
export function setGuardianEmail(store: Store, account: string, submitted?: string) {
  const verified = guardianAddress(submitted)
  check(submitted === undefined || verified, 'Invalid guardian email.')
  store.transaction(() => {
    check(store.db.prepare("SELECT 1 FROM accounts WHERE id=? AND role='parent'").get(account), 'Unknown guardian.')
    store.revoke(account)
    store.db.prepare('DELETE FROM guardian_emails WHERE account_id=?').run(account)
    if (verified) {
      check(!store.db.prepare('SELECT 1 FROM guardian_emails WHERE address=?').get(verified), 'Address already associated.')
      store.db.prepare('INSERT INTO guardian_emails VALUES (?,?)').run(account, verified)
    }
    store.audit(null, verified ? 'admin.email' : 'admin.email.remove', 'accounts', account)
  })
}

// Both sign-in methods require the same current, administrator-verified association.
export function matchGuardian(store: Store, to: string, code: string) {
  const rows = store.db.prepare(
    "SELECT g.account_id, g.student_id, json_extract(r.value, '$.code') AS code " +
    "FROM guardian_emails m JOIN accounts a ON a.id=m.account_id " +
    "JOIN guardians g ON g.account_id=m.account_id JOIN records r ON r.collection='students' AND r.id=g.student_id " +
    "WHERE m.address=? AND a.role='parent' AND a.enabled=1"
  ).all(to)
  const key = canonical(code)
  const row = rows.find(r => canonical(String(r.code)) === key)
  if (!row) return
  // Only check school-wide uniqueness once the family has a linked match.
  // Stream codes alone instead of loading every student's complete record.
  const others = store.db.prepare(`SELECT json_extract(value, '$.code') AS code FROM records
    WHERE collection='students' AND id<>?`).iterate(row.student_id)
  for (const other of others) if (canonical(String(other.code)) === key) return
  return {account: String(row.account_id), student: String(row.student_id)}
}

function identity(request: unknown) {
  if (!object(request) || !loginCode(request.code)) return
  const to = guardianAddress(request.email)
  if (to) return {to, code: canonical(request.code)}
}

export class EmailLogin {
  // A restart invalidates outstanding codes. A database snapshot contains no reusable code.
  private readonly key = randomBytes(32)
  private readonly store: Store
  private readonly send: Mailer
  private readonly now: () => number

  constructor(store: Store, send: Mailer, now = Date.now) {
    this.store = store
    this.send = send
    this.now = now
  }

  private proof(nonce: string, otp: string) {
    return createHmac('sha256', this.key).update(nonce).update(otp).digest()
  }

  // No email lookup or delivery on the HTTP response path. Unknown and throttled requests look identical.
  request(input: unknown, client: string) {
    const target = identity(input)
    if (!target) return
    try {
      throttle(this.store, 'email-ip/' + client, 20, 5)
      throttle(this.store, 'email-delay/' + target.to, 1, 1)
      throttle(this.store, 'email-send/' + target.to, 4, 10)
    } catch (error) {
      if (error instanceof ApiError && error.status === 429) return
      throw error
    }
    setImmediate(() => {
      if (this.store.db.isOpen) void this.deliver(target).catch(() => console.error('Email login delivery unavailable.'))
    })
  }

  private async deliver({to,code}: {to:string, code:string}) {
    const {store} = this
    const otp = randomInt(1000000).toString().padStart(6,'0')
    const nonce = randomBytes(16).toString('hex')
    const account = store.transaction(() => {
      const target = matchGuardian(store, to, code)
      if (!target) return
      store.db.prepare('DELETE FROM email_challenges WHERE expires<=?').run(this.now())
      store.db.prepare('INSERT OR REPLACE INTO email_challenges(account_id,student_id,nonce,digest,expires,remaining) VALUES(?,?,?,?,?,5)')
        .run(target.account, target.student, nonce, this.proof(nonce, otp), this.now() + lifetime * 1000)
      return target.account
    })
    if (!account) return
    let accepted = false
    try {
      await this.send({to,otp,expiresInSeconds:lifetime})
      accepted = true
    } catch {
      // Provider errors can contain credentials and message bodies. Never persist or print them.
    }
    if (!store.db.isOpen) return
    store.transaction(() => {
      const statement = accepted ? 'UPDATE email_challenges SET delivered=1' : 'DELETE FROM email_challenges'
      store.db.prepare(statement + ' WHERE account_id=? AND nonce=?').run(account, nonce)
      store.audit(account, accepted ? 'email.sent' : 'email.failed')
    })
  }

  verify(input: unknown, client: string) {
    const {store} = this
    throttle(store, 'verify-ip/' + client, 30, 5)
    const target = identity(input)
    authenticated(target && object(input) && typeof input.otp === 'string' && /^\d{6}$/.test(input.otp))
    const otp = input.otp
    throttle(store, 'verify-address/' + target.to, 12, 10)
    const session = store.transaction(() => {
      const match = matchGuardian(store, target.to, target.code)
      const row = match && store.db.prepare('SELECT * FROM email_challenges WHERE account_id=? AND student_id=? AND delivered=1')
        .get(match.account, match.student)
      if (row && match) {
        const valid = timingSafeEqual(this.proof(String(row.nonce), otp), row.digest as Uint8Array)
        const expired = Number(row.expires) <= this.now()
        if (expired || valid || Number(row.remaining) <= 1) {
          store.db.prepare('DELETE FROM email_challenges WHERE account_id=?').run(match.account)
        } else {
          store.db.prepare('UPDATE email_challenges SET remaining=remaining-1 WHERE account_id=?').run(match.account)
        }
        if (!expired && valid) return issueSession(store, match.account, 'email.login')
      }
      store.audit(null, 'email.invalid')
    })
    // Fail after commit so remaining attempts and single-use consumption cannot roll back.
    authenticated(session)
    return session
  }
}
