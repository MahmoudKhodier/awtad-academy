import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import { maskedEmail } from '../src/core/time.ts'
import { mailbox, type GuardianInput, type GuardianResult, type Purpose } from '../src/guardians/client.ts'
import { authenticate, canonical, linkGuardian, throttle } from './auth.ts'
import { guardianAddress, type Mailer } from './email.ts'
import { ApiError, allow, check } from './errors.ts'
import { invitation, trustedAddress } from './guardiansInvites.ts'
import type { Store } from './store.ts'
import { loginCode, object } from './validation.ts'

const lifetime = 300
const expired = 'GUARDIAN_EXPIRED'
const office = 'GUARDIAN_OFFICE'
const failed = (code: string) => ({kind: 'error' as const, code})
type Pending = {
  kind: 'deliver', account: string, nonce: string, expires: number,
  mail: {to: string, otp: string, purpose: Purpose, expiresInSeconds: number}
}
type Context = {account: string, hash: string, address: string}
type Target = {purpose: Purpose, value: string, invite?: {id: string, expires: number}}

function parse(input: unknown): GuardianInput {
  check(object(input))
  const {action, challenge, otp} = input
  const only = (...keys: string[]) => check(Object.keys(input).every(key => key === 'action' || keys.includes(key)))
  if (action === 'status') {
    only()
    return {action}
  }
  const code = typeof input.code === 'string' && input.code.length <= 96 && canonical(input.code)
  const email = mailbox(input.email)
  if (action === 'request-link') {
    only('code')
    check(loginCode(code))
    return {action, code}
  }
  if (action === 'request-email') {
    only('email')
    check(email && guardianAddress(email) === email)
    return {action, email}
  }
  check(typeof challenge === 'string' && /^[\w-]{32}$/.test(challenge))
  if (action === 'cancel') {
    only('challenge')
    return {action, challenge}
  }
  check(typeof otp === 'string' && /^\d{6}$/.test(otp))
  if (action === 'confirm-link') {
    only('challenge', 'otp', 'code')
    check(loginCode(code))
    return {action, challenge, otp, code}
  }
  only('challenge', 'otp', 'email')
  check((action === 'verify-current' || action === 'confirm-email') && email && guardianAddress(email) === email)
  return {action, challenge, otp, email}
}

export class GuardianService {
  // Like EmailLogin, restart discards the key. SQLite never stores a usable OTP
  // or the proposed new mailbox. Re-supply that mailbox at both proof steps.
  private readonly key = randomBytes(32)
  private readonly store: Store
  private readonly send?: Mailer
  private readonly now: () => number

  constructor(store: Store, send?: Mailer, now = Date.now) {
    this.store = store
    this.send = send
    this.now = now
  }

  async handle(auth: string | undefined, client: string, body: unknown): Promise<GuardianResult> {
    throttle(this.store, 'guardian-ip/' + client, 90, 5)
    const input = parse(body)
    const result = this.store.transaction(() => {
      try { return this.process(auth, input) }
      catch (error) {
        // Even when a second send is limited, the first proof stays single-use.
        if (error instanceof ApiError && error.status === 429) return failed(error.code)
        throw error
      }
    })
    // Commit consumed codes, failed attempts and rate limits before returning an error.
    if (result.kind === 'error') {
      throw new ApiError(result.code === 'RATE_LIMIT' ? 429 : 400, result.code, 'Could not verify this family request.')
    }
    if (result.kind === 'deliver') return this.deliver(result)
    return result
  }

  private process(auth: string | undefined, input: GuardianInput): GuardianResult | Pending {
    const {store} = this
    const {actor, academy, hash} = authenticate(store, auth)
    allow(actor.role === 'parent' && academy.students.some(s => actor.studentIds.includes(s.id)))
    const account = actor.id
    const address = trustedAddress(store, account)
    if (input.action === 'status') {
      return {kind: 'status', enabled: !!this.send, ...(address && {address: maskedEmail(address)}),
        invited: !!this.send && !!address && !!invitation(store, academy, account, this.now())}
    }
    if (input.action === 'cancel') {
      store.db.prepare('DELETE FROM guardian_proofs WHERE account_id=? AND session=? AND nonce=?')
        .run(account, hash, input.challenge)
      return {kind: 'cancelled'}
    }
    if (!this.send || !address) return failed(office)
    const context = {account, hash, address}
    throttle(store, 'guardian-account/' + account, 30, 10)
    if ('code' in input) {
      const invite = invitation(store, academy, account, this.now(), input.code)
      if (!invite) return failed(office)
      const target: Target = {purpose: 'sibling', value: input.code, invite}
      if (input.action === 'request-link') return this.prepare(context, target)
      const error = this.consume(context, target, input)
      if (error) return error
      // Still in the same write transaction as authentication and invite validation.
      // Do not extend another device's authority to the new sibling.
      store.db.prepare('DELETE FROM sessions WHERE account_id=? AND digest<>?').run(account, hash)
      linkGuardian(store, account, invite.student)
      store.db.prepare('DELETE FROM guardian_invites WHERE id=?').run(invite.id)
      store.bump()
      store.audit(account, 'guardian.link.verified', 'students', invite.student)
      return {kind: 'linked', studentId: invite.student}
    }
    if (input.email === address) return failed('GUARDIAN_SAME')
    const target: Target = {purpose: input.action === 'confirm-email' ? 'change-new' : 'change-current', value: input.email}
    if (input.action === 'request-email') return this.prepare(context, target)
    const error = this.consume(context, target, input)
    if (error) return error
    if (input.action === 'verify-current') {
      // Only a current-mailbox proof bound to this exact destination permits a send.
      return this.prepare(context, {...target, purpose: 'change-new'}, input.otp)
    }
    // Never disclose address availability until both inboxes have been verified.
    if (store.db.prepare('SELECT 1 FROM guardian_emails WHERE address=?').get(input.email)) return failed(office)
    store.revoke(account)
    // Deletion cascades pending invitations and old proofs even if the same
    // mailbox is reinstated later. Google uses only the live association.
    store.db.prepare('DELETE FROM guardian_emails WHERE account_id=?').run(account)
    store.db.prepare('INSERT INTO guardian_emails (account_id,address) VALUES (?,?)').run(account, input.email)
    if (store.db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='push_reminders'").get()) {
      store.db.prepare('DELETE FROM push_reminders WHERE account_id=?').run(account)
    }
    store.bump()
    store.audit(account, 'guardian.email.changed', 'accounts', account)
    return {kind: 'changed'}
  }

  private digest(context: Context, target: Target, nonce: string, otp: string) {
    return createHmac('sha256', this.key).update(JSON.stringify([
      context.account, context.hash, context.address, target.purpose, target.value, target.invite?.id, nonce, otp,
    ])).digest()
  }

  private prepare(context: Context, target: Target, previous?: string): Pending {
    const {store} = this
    const {account, hash, address} = context
    const to = target.purpose === 'change-new' ? target.value : address
    throttle(store, 'guardian-delay/' + to, 1, 1)
    throttle(store, 'guardian-send/' + to, 4, 10)
    throttle(store, 'guardian-total/' + account, 8, 30)
    let otp: string
    do { otp = randomInt(1000000).toString().padStart(6, '0') } while (otp === previous)
    const nonce = randomBytes(24).toString('base64url')
    const now = this.now()
    const expires = Math.min(now + lifetime * 1000, target.invite?.expires ?? Infinity)
    const expiresInSeconds = Math.floor((expires - now) / 1000)
    if (expiresInSeconds < 1) throw new ApiError(400, office, 'Invitation expired.')
    store.db.prepare('DELETE FROM guardian_proofs WHERE expires<=?').run(now)
    store.db.prepare(`INSERT OR REPLACE INTO guardian_proofs
      (account_id,session,invite_id,purpose,nonce,digest,expires,remaining) VALUES (?,?,?,?,?,?,?,5)`)
      .run(account, hash, target.invite?.id ?? null, target.purpose, nonce, this.digest(context, target, nonce, otp), expires)
    return {kind: 'deliver', account, nonce, expires, mail: {to, otp, expiresInSeconds, purpose: target.purpose}}
  }

  private async deliver(pending: Pending): Promise<GuardianResult> {
    const {account, nonce, expires, mail} = pending
    const {store} = this
    let accepted = false
    try {
      await this.send!(mail)
      accepted = true
    } catch {
      // Provider errors can include credentials, OTPs and addresses.
    }
    if (!store.db.isOpen) throw new ApiError(503, 'GUARDIAN_DELIVERY', 'Delivery interrupted.')
    const ready = store.transaction(() => {
      // The initiating session may have expired while the provider was busy,
      // even if no login has removed its row yet. Leave any newer proof alone.
      // Sessions use the same wall clock as authenticate(), independently of
      // the service clock used for invitation and code lifetimes.
      const delivered = accepted && expires > this.now() && !!store.db.prepare(`UPDATE guardian_proofs SET delivered=1
        WHERE account_id=? AND nonce=? AND EXISTS (
          SELECT 1 FROM sessions WHERE digest=guardian_proofs.session
            AND account_id=guardian_proofs.account_id AND expires>?
        )`).run(account, nonce, Date.now()).changes
      if (!delivered) store.db.prepare('DELETE FROM guardian_proofs WHERE account_id=? AND nonce=?').run(account, nonce)
      store.audit(account, 'guardian.' + mail.purpose + (delivered ? '.sent' : '.failed'))
      return delivered
    })
    if (!ready) throw new ApiError(503, 'GUARDIAN_DELIVERY', 'Could not deliver a valid verification code.')
    return {kind: 'sent', challenge: nonce, purpose: mail.purpose, expiresInSeconds: mail.expiresInSeconds}
  }

  private consume(context: Context, target: Target, proof: {challenge: string, otp: string}) {
    const {store} = this
    const {account, hash} = context
    const row = store.db.prepare(`SELECT * FROM guardian_proofs
      WHERE account_id=? AND session=? AND nonce=? AND delivered=1`).get(account, hash, proof.challenge)
    if (!row) return failed(expired)
    const valid = timingSafeEqual(this.digest(context, target, proof.challenge, proof.otp), row.digest as Uint8Array)
    const late = Number(row.expires) <= this.now()
    const clear = valid || late || Number(row.remaining) <= 1
    if (clear) store.db.prepare('DELETE FROM guardian_proofs WHERE account_id=?').run(account)
    else store.db.prepare('UPDATE guardian_proofs SET remaining=remaining-1 WHERE account_id=?').run(account)
    if (valid && !late) return
    store.audit(account, 'guardian.proof.invalid')
    return failed(clear ? expired : 'GUARDIAN_CODE')
  }
}
