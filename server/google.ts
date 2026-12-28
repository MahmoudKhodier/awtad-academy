import { guardianStamp, guardianUnchanged } from './guardiansSchema.ts'
import { randomBytes } from 'node:crypto'
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose'
import { canonical, issueSession, throttle } from './auth.ts'
import { guardianAddress, matchGuardian } from './email.ts'
import { authenticated, check, retryLater } from './errors.ts'
import type { Store } from './store.ts'
import { loginCode, object } from './validation.ts'

const lifetimeMs = 300_000
const issuers = ['https://accounts.google.com', 'accounts.google.com']
const random = () => randomBytes(32).toString('base64url')

// Tests inject a local public key set, never a bypass for signature or claim checks.
export type GoogleProvider = {clientId: string, keys: JWTVerifyGetKey}

export function configuredGoogle(config: NodeJS.ProcessEnv): GoogleProvider | undefined {
  const clientId = config.AWTAD_GOOGLE_CLIENT_ID?.trim()
  if (config.AWTAD_GOOGLE_LOGIN !== '1' || !clientId) return
  check(clientId.length <= 255 && /^\d+(?:-[a-zA-Z0-9_-]+)?\.apps\.googleusercontent\.com$/.test(clientId),
    'Configure one Google web client ID.')
  // Fixed HTTPS endpoint. jose caches and rotates keys and does not follow redirects.
  const keys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'), {timeoutDuration: 5000})
  return {clientId, keys}
}

type Attempt = {stamp: number, nonce: string, code: string, origin: string, expires: number, timer: NodeJS.Timeout}

export class GoogleLogin {
  private readonly pending = new Map<string, Attempt>()
  private readonly store: Store
  private readonly provider: GoogleProvider
  private readonly now: () => number

  constructor(store: Store, provider: GoogleProvider, now = Date.now) {
    this.store = store
    this.provider = provider
    this.now = now
  }

  challenge(input: unknown, client: string, origin: string) {
    throttle(this.store, 'google-start/' + client, 30, 5)
    check(object(input) && typeof input.code === 'string' && input.code.length <= 96)
    const code = canonical(input.code)
    check(loginCode(code))
    if (this.pending.size >= 2048) retryLater()
    // Do not look up the student until Google has verified an identity. Only the
    // nonce goes to Google. The independent challenge stays with the initiating page.
    const challenge = random()
    const nonce = random()
    const timer = setTimeout(() => this.pending.delete(challenge), lifetimeMs).unref()
    this.pending.set(challenge, {stamp: guardianStamp(this.store), code, nonce, origin, expires: this.now() + lifetimeMs, timer})
    return {clientId: this.provider.clientId, nonce, challenge}
  }

  private async verifiedAddress(credential: string, attempt: Attempt) {
    const {clientId, keys} = this.provider
    try {
      const {payload} = await jwtVerify(credential, keys, {
        algorithms: ['RS256'], issuer: issuers, audience: clientId,
        requiredClaims: ['sub','iat','exp','nonce','email','email_verified'],
        currentDate: new Date(this.now()),
      })
      const now = this.now()
      if (attempt.expires <= now || payload.nonce !== attempt.nonce ||
          payload.aud !== clientId || (payload.azp !== undefined && payload.azp !== clientId) ||
          typeof payload.sub !== 'string' || !payload.sub.trim() ||
          typeof payload.exp !== 'number' || payload.exp * 1000 <= now ||
          typeof payload.iat !== 'number' || payload.iat * 1000 > now + 60_000 ||
          payload.iat * 1000 < attempt.expires - lifetimeMs - 60_000 ||
          payload.email_verified !== true) return
      const address = guardianAddress(payload.email)
      // Google may have verified a third-party mailbox only when the account
      // was created. Require Google to be authoritative for this address today.
      if (address && (address.endsWith('@gmail.com') || (typeof payload.hd === 'string' && payload.hd.trim()))) {
        return address
      }
    } catch {
      // Never propagate JOSE errors, claims, credentials or provider responses.
      return
    }
  }

  async verify(input: unknown, client: string, origin: string) {
    const {store} = this
    throttle(store, 'google-verify/' + client, 30, 5)
    authenticated(object(input) && typeof input.challenge === 'string')
    const attempt = this.pending.get(input.challenge)
    authenticated(attempt && attempt.origin === origin)
    // Consume synchronously, before any await. Failure also requires a new nonce.
    this.pending.delete(input.challenge)
    clearTimeout(attempt.timer)
    authenticated(attempt.expires > this.now() && typeof input.credential === 'string' &&
      input.credential.length > 0 && input.credential.length <= 8192)
    const address = await this.verifiedAddress(input.credential, attempt)
    if (address) throttle(store, 'google-address/' + address, 12, 10)
    const session = store.transaction(() => {
      const match = address && matchGuardian(store, address, attempt.code)
      if (match && guardianUnchanged(store,match.account,attempt.stamp)) return issueSession(store, match.account, 'google.login')
      store.audit(null, 'google.invalid')
    })
    authenticated(session)
    return session
  }
}
