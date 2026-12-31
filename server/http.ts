import { createHash, randomUUID } from 'node:crypto'
import { createServer, type IncomingMessage } from 'node:http'
import { isIP } from 'node:net'
import { accountsRoute, activate, checkActivation } from './accounts.ts'
import { authenticate, login, throttle } from './auth.ts'
import { coordinatorBranch, type BranchScopes } from './branches.ts'
import { ApiError, allow, authenticated, check } from './errors.ts'
import { canonicalBranch } from '../src/core/branch.ts'
import { EmailLogin, type Mailer } from './email.ts'
import { GoogleLogin, type GoogleProvider } from './google.ts'
import { publicOpenings } from './publicOpenings.ts'
import { readInsights } from './insights.ts'
import { GuardianService } from './guardians.ts'
import { integrationRoute, type IntegrationProviders } from './integrations.ts'
import { pushRoute, startPush, type PushProviders } from './push.ts'
import { startMaintenance, tick } from './maintenance.ts'
import { save, sessionState } from './policy.ts'
import { readLibrary } from './libraryFiles.ts'
import { policiesReady } from './specialist.ts'
import type { Store } from './store.ts'
import { object, registration } from './validation.ts'

type Config = { origins?: string[], trustProxy?: boolean, mailer?: Mailer, google?: GoogleProvider, branches?: BranchScopes, appUrl?: string,
  push?: PushProviders, integrations?: IntegrationProviders }

function register(store: Store, input: unknown) {
  const submission = registration(input)
  // Only uid('application') identifies an attempt. Legacy callers may reuse
  // generic IDs. Include the original timestamp and all fields, even extra,
  // and ignore JSON key order so re-serialization preserves the attempt.
  const attempt = /^application-[a-z0-9]{8,10}-[a-z0-9]{1,4}-[a-z0-9]{1,9}$/.test(submission.id)
  const digest = attempt && createHash('sha256').update(JSON.stringify(submission, (_, value) =>
    object(value) ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]])) : value)).digest()
  return store.transaction(() => {
    const now = Date.now()
    if (digest) {
      store.expireRegistrationRetries(now)
      const prior = store.db.prepare('SELECT receipt FROM registration_retries WHERE digest=?').get(digest)
      if (prior) return {id: prior.receipt}
    }
    const record = {...submission, branch: canonicalBranch(submission.branch), id: randomUUID(), createdAt: new Date(now).toISOString()}
    store.write({collection: 'registrations', record})
    store.bump()
    store.audit(null, 'register', 'registrations', record.id)
    if (digest) store.db.prepare('INSERT INTO registration_retries (digest,receipt,expires) VALUES (?,?,?)')
      .run(digest, record.id, now + 24 * 60 * 60 * 1000)
    return {id: record.id}
  })
}

async function json(req: IncomingMessage, max: number) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json')
    throw new ApiError(415, 'CONTENT_TYPE', 'Expected application/json.')
  const tooLarge = new ApiError(413, 'TOO_LARGE', 'Request too large.')
  if (Number(req.headers['content-length']) > max) throw tooLarge
  const chunks: Buffer[] = []
  let length = 0
  for await (const chunk of req) {
    length += chunk.length
    if (length > max) throw tooLarge
    chunks.push(chunk)
  }
  try {
    return JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(Buffer.concat(chunks))) as unknown
  } catch {
    throw new ApiError(400, 'INVALID', 'Malformed JSON.')
  }
}

async function dispatch(store: Store, req: IncomingMessage, client: string, branches: BranchScopes | undefined,
  guardians: GuardianService, email?: EmailLogin, google?: GoogleLogin, push?: PushProviders, integrations?: IntegrationProviders, appUrl?: string) {
  await policiesReady
  const auth = req.headers.authorization
  function authorizedSession(authorization = auth) {
    const session = authenticate(store, authorization)
    if (branches && session.actor.role === 'coordinator' && !branches.has(session.actor.id))
      throw new ApiError(403, 'ACCESS_REVOKED', 'This account no longer has access.')
    return session
  }
  // Commit clock transitions before validating an edit. A stale edit must
  // never undo a released seat or a transfer that has already taken effect.
  function currentSession(authorization = auth) {
    const session = authorizedSession(authorization)
    return tick(store, branches, session.academy) ? authorizedSession(authorization) : session
  }
  function signedIn({token}: {token: string}) {
    return store.transaction(() => ({token, ...sessionState(currentSession('Bearer ' + token), branches)}))
  }
  switch (req.method + ' ' + req.url) {
    case 'GET /api/insights':
      return store.transaction(() => readInsights(store, sessionState(currentSession(), branches)))
    case 'POST /api/guardians':
      return guardians.handle(auth, client, await json(req, 4096))
    case 'POST /api/push':
      return pushRoute(store, auth, client, await json(req, 8192), push, branches)
    case 'POST /api/integrations':
      return integrationRoute(store, auth, client, await json(req, 8192), integrations, branches)
    case 'GET /api/health':
      store.revision()
      return {ok: true, emailLogin: !!email, ...(google && {googleLogin: true})}
    case 'POST /api/google/challenge': {
      authenticated(google)
      allow(req.headers.origin)
      return google.challenge(await json(req, 4096), client, req.headers.origin)
    }
    case 'POST /api/google/verify': {
      authenticated(google)
      allow(req.headers.origin)
      const session = await google.verify(await json(req, 12288), client, req.headers.origin)
      return signedIn(session)
    }
    case 'POST /api/email/request': {
      const request = await json(req,4096)
      email?.request(request, client)
      return {ok: true}
    }
    case 'POST /api/email/verify': {
      const request = await json(req,4096)
      authenticated(email)
      const session = email.verify(request, client)
      return signedIn(session)
    }
    case 'GET /api/openings': return publicOpenings(store, client)
    case 'POST /api/register': {
      throttle(store, 'register/' + client, 10, 10)
      const request = await json(req, 65536)
      check(object(request))
      return register(store, request.registration)
    }
    case 'POST /api/login': {
      const session = await login(store, await json(req, 4096), client, actor => {coordinatorBranch(actor, branches)})
      return signedIn(session)
    }
    case 'POST /api/activate/check':
      return checkActivation(store, await json(req, 8192), client)
    case 'POST /api/activate':
      return signedIn(await activate(store, await json(req, 8192), client, actor => {coordinatorBranch(actor, branches)}))
    case 'POST /api/accounts': {
      // Refuse everyone else before reading a spreadsheet-sized body.
      const {id} = store.transaction(() => {
        const {actor} = authorizedSession()
        allow(actor.role === 'manager')
        return actor
      }, false)
      throttle(store, 'accounts/' + id, 240, 10)
      const request = await json(req, 4 * 1024 * 1024)
      store.transaction(() => currentSession())
      return store.transaction(() => {
        const {actor, academy} = authorizedSession()
        return accountsRoute(store, actor, academy, request, () => sessionState(authenticate(store, auth), branches), appUrl)
      })
    }
    case 'GET /api/state':
      return store.transaction(() => sessionState(currentSession(), branches))
    case 'POST /api/library/read': {
      const request=await json(req,2048)
      return store.transaction(()=>{
        const visible=sessionState(currentSession(),branches)
        return readLibrary(store,visible.data,request)
      })
    }
    case 'POST /api/library/save': {
      // Check the uploader before accepting a large body and again at commit.
      const actor=store.transaction(()=>authorizedSession().actor,false)
      allow(actor.role==='teacher' || actor.role==='manager' || actor.role==='coordinator' && !branches)
      throttle(store,'library/'+actor.id,30,10)
      const payload=await json(req,28*1024*1024)
      check(object(payload) && typeof payload.attachment==='string' && object(payload.request))
      const {attachment,request}=payload
      store.transaction(() => currentSession())
      return store.transaction(()=>{
        const session=authorizedSession()
        save(store,session.actor,session.academy,request,branches,attachment)
        return sessionState(authenticate(store,auth),branches)
      })
    }
    case 'POST /api/save': {
      const request = await json(req, 6 * 1024 * 1024)
      store.transaction(() => currentSession())
      return store.transaction(() => {
        const session = authorizedSession()
        save(store, session.actor, session.academy, request, branches)
        return sessionState(authenticate(store, auth), branches)
      })
    }
    case 'POST /api/logout':
      return store.transaction(() => {
        const {actor, hash} = authenticate(store, auth)
        store.db.prepare('DELETE FROM sessions WHERE digest=?').run(hash)
        store.audit(actor.id, 'logout')
        return {ok: true}
      })
    default:
      throw new ApiError(404, 'NOT_FOUND', 'No such endpoint.')
  }
}

export function createApi(store: Store, {origins = [], trustProxy = false, mailer, google: provider, branches, push, integrations, appUrl}: Config = {}) {
  const google = provider && origins.length ? new GoogleLogin(store, provider) : undefined
  const email = mailer && new EmailLogin(store, mailer)
  const guardians = new GuardianService(store, mailer)
  for (const origin of origins) {
    const url = URL.parse(origin)
    check(url && origin === url.origin && (url.protocol === 'https:' ||
      (url.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname))), 'Invalid allowed web origin.')
  }
  if (appUrl !== undefined) {
    const url = URL.parse(appUrl)
    check(url && !url.username && !url.password && !url.search && !url.hash && (url.protocol === 'https:' ||
      url.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname)), 'Invalid AWTAD_APP_URL.')
  }
  const server = createServer({requestTimeout: 120000, headersTimeout: 10000, maxHeaderSize: 16384}, async (req, res) => {
    res.setHeader('Vary', 'Origin')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    try {
      const origin = req.headers.origin
      if (origin !== undefined) {
        allow(origins.includes(origin))
        res.setHeader('Access-Control-Allow-Origin', origin)
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
      }
      if (req.method === 'OPTIONS') {
        res.writeHead(204).end()
        return
      }
      const ip = trustProxy ? req.headers['x-real-ip'] : req.socket.remoteAddress
      check(typeof ip === 'string' && isIP(ip))
      res.end(JSON.stringify(await dispatch(store, req, ip, branches, guardians, email, google, push, integrations, appUrl)))
    } catch (error) {
      const failure = error instanceof ApiError ? error : new ApiError(500, 'INTERNAL', 'Service unavailable.')
      if (failure.status === 500) console.error('API failure', new Date().toISOString(), (error as NodeJS.ErrnoException)?.code ?? 'unknown')
      res.statusCode = failure.status
      if (!req.complete) res.setHeader('Connection', 'close')
      res.end(JSON.stringify({error: failure.message, code: failure.code}))
    }
  })
  server.on('listening', () => {
    const stopClock = startMaintenance(store, branches)
    const stopPush = startPush(store, push, branches)
    server.once('close', stopClock)
    server.once('close', stopPush)
  })
  return server
}
