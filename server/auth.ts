import { guardianStamp, guardianUnchanged } from './guardiansSchema.ts'
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { accountCodeSpelling, canonicalCode as canonical } from '../src/core/codes.ts'
import type { Academy, Actor, Lesson } from '../src/core/types.ts'
import { authenticated, check, retryLater } from './errors.ts'
import type { Store } from './store.ts'
import { phoneKey } from '../src/onboarding/columns.ts'
import { id, loginCode, loginRole, object, personName } from './validation.ts'

const sessionMs = 12 * 60 * 60 * 1000
const digest = (text: string) => createHash('sha256').update(text).digest('hex')
export { canonical }
const dummySalt = randomBytes(16)
let inFlight = 0

// v1 scrypt parameters cost ~128 MiB per verification. Limit concurrent work per process.
function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 32, { N: 131072, r: 8, p: 1, maxmem: 160 * 1024 * 1024 },
      (error, hash) => error ? reject(error) : resolve(hash))
  })
}

export async function encode(password: string, minimum = 14) {
  check(password.length >= minimum && password.length <= 256 && !!password.trim() && !/[\0\r\n]/.test(password),
    'Use a password of ' + minimum + ' to 256 characters.')
  const salt = randomBytes(16)
  const hash = await derive(password, salt)
  return ['scrypt-v1', salt.toString('hex'), hash.toString('hex')].join('$')
}

async function verify(password: string, encoded?: string) {
  if (inFlight >= 2) retryLater()
  inFlight++
  try {
    const [version, salt, hash] = encoded?.split('$') ?? []
    const derived = await derive(password, salt ? Buffer.from(salt, 'hex') : dummySalt)
    return version === 'scrypt-v1' && timingSafeEqual(derived, Buffer.from(hash, 'hex'))
  } finally {
    inFlight--
  }
}

export type AccountInput = {
  id: string
  role: Exclude<Actor['role'], 'visitor'>
  code: string
  name: string
  studentIds: string[]
}

// UNIQUE(role,code) covers the original stored spelling. Older accounts can
// also have Arabic-Indic or Persian digits, including mixed digit sets. Count
// disabled accounts too so changing their status never decides a collision.
export function matchingAccounts(store: Store, role: AccountInput['role'], code: string) {
  const key = canonical(code)
  const ids: string[] = []
  const rows = store.db.prepare(`SELECT id,code FROM accounts WHERE role=?
    AND (code=? OR code GLOB '*[٠-٩۰-۹]*')`).iterate(role, key)
  for (const row of rows) {
    if (canonical(String(row.code)) !== key) continue
    ids.push(String(row.id))
    if (ids.length === 2) break
  }
  return ids
}

export async function provision(store: Store, account: AccountInput, password: string) {
  const { role, name, studentIds } = account
  const code = accountCodeSpelling(account.code)
  check(loginRole(role) && id(account.id) && loginCode(code) && personName(name), 'Check account role, ID, code and name.')
  check(studentIds.every(id) && (role === 'parent' ? studentIds.length > 0 : studentIds.length === 0),
    'Supply existing student IDs only for parents. Include at least one for each parent.')
  const hash = await encode(password)
  store.transaction(() => {
    check(!store.db.prepare('SELECT 1 FROM accounts WHERE id=?').get(account.id) && !matchingAccounts(store, role, code).length,
      'Account ID or login code already in use.')
    const person = store.read().people.find(p => p.id === account.id)
    check(!person || (role === person.role && person.active), 'Staff ID belongs to another role or is inactive.')
    store.db.prepare('INSERT INTO accounts(id,role,code,name,password_hash) VALUES (?,?,?,?,?)')
      .run(account.id, role, code, name, hash)
    store.bump()
    store.audit(null, 'admin.create', 'accounts', account.id)
    if (role !== 'parent' && !person) {
      store.write({collection: 'people', record: {id: account.id, role, name, nameEn: name, active: true}})
      store.audit(null, 'admin.create', 'people', account.id)
    }
    for (const student of studentIds) {
      store.link(account.id, student)
      store.audit(account.id, 'admin.link', 'students', student)
    }
  })
}

export async function resetPassword(store: Store, accountId: string, password: string) {
  const hash = await encode(password)
  store.transaction(() => {
    check(store.db.prepare('UPDATE accounts SET password_hash=? WHERE id=?').run(hash, accountId).changes,
      'Unknown account.')
    store.revoke(accountId)
    store.audit(null, 'admin.password', 'accounts', accountId)
  })
}

export function setEnabled(store: Store, accountId: string, enabled: boolean) {
  store.transaction(() => setAccess(store, accountId, enabled, null))
}

// Inside the caller's write transaction.
export function setAccess(store: Store, accountId: string, enabled: boolean, actor: string | null) {
  check(store.db.prepare('UPDATE accounts SET enabled=? WHERE id=?').run(Number(enabled), accountId).changes,
    'Unknown account.')
  store.revoke(accountId)
  // An import reviewed before this change must be reviewed again.
  store.bump()
  store.audit(actor, (actor ? 'accounts.' : 'admin.') + (enabled ? 'enable' : 'disable'), 'accounts', accountId)
}

// Inside the caller's write transaction. Proofs started for a smaller
// household must not finish after access expands, even on a different device.
export function linkGuardian(store: Store, accountId: string, student: string) {
  store.link(accountId, student)
  store.db.prepare('DELETE FROM email_challenges WHERE account_id=?').run(accountId)
  store.db.prepare('DELETE FROM guardian_proofs WHERE account_id=?').run(accountId)
}

export function unlink(store: Store, accountId: string, student: string) {
  store.transaction(() => {
    unlinkGuardian(store, accountId, student)
    store.bump()
    store.audit(accountId, 'admin.unlink', 'students', student)
  })
}

// Inside the caller's write transaction.
export function unlinkGuardian(store: Store, accountId: string, student: string) {
  check(store.db.prepare('DELETE FROM guardians WHERE account_id=? AND student_id=?').run(accountId, student).changes,
    'No such relationship.')
  store.revoke(accountId)
}

export function resolveActor(store: Store, accountId: string, academy: Academy): Actor | undefined {
  const row = store.db.prepare('SELECT role,name FROM accounts WHERE id=? AND enabled=1').get(accountId)
  if (!row || !loginRole(row.role)) return
  const { role } = row
  if (role === 'parent') {
    const ids = store.db.prepare('SELECT student_id FROM guardians WHERE account_id=? ORDER BY rowid').all(accountId)
    // Guardian links have no foreign key into the shared records table.
    // Preserve the household's ordering but exclude missing student profiles.
    const current = new Set(academy.students.map(s => s.id))
    const studentIds = ids.map(r => String(r.student_id)).filter(id => current.has(id))
    if (!studentIds.length) return
    return {id: accountId, role, name: String(row.name), studentIds}
  }
  const person = academy.people.find(p => p.id === accountId && p.role === role && p.active)
  if (!person) return
  const studentIds = academy.students.filter(s => role !== 'teacher' || s.teacherId === accountId).map(s => s.id)
  return {id: accountId, role, name: person.name, studentIds}
}

// A teacher's access to a class requires every participant to remain assigned.
// Projections can reuse the roster index when checking many lessons.
export function assignedLesson(actor: Actor, lesson: Lesson, roster?: ReadonlySet<string>) {
  return actor.role === 'teacher' && lesson.teacherId === actor.id && lesson.studentIds.length > 0 &&
    lesson.studentIds.every(id => roster ? roster.has(id) : actor.studentIds.includes(id))
}

// Reserve an attempt before asynchronous verification. Counters also survive service restarts.
export function throttle(store: Store, key: string, max: number, minutes: number) {
  const now = Date.now()
  store.db.prepare('DELETE FROM limits WHERE expires<=?').run(now)
  const row = store.db.prepare(`INSERT INTO limits VALUES (?,1,?)
    ON CONFLICT(bucket) DO UPDATE SET hits=hits+1 RETURNING hits`)
    .get(digest(key), now + minutes * 60000)
  if (Number(row!.hits) > max) retryLater()
}

// Call only inside a transaction after a completed sign-in proof.
export function issueSession(store: Store, accountId: string, action: 'login' | 'email.login' | 'google.login' | 'activate') {
  const academy = store.read()
  const actor = resolveActor(store, accountId, academy)
  if (!actor) return
  const token = randomBytes(32).toString('base64url')
  const now = Date.now()
  store.db.prepare('DELETE FROM sessions WHERE expires<=?').run(now)
  store.db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(digest(token), actor.id, now + sessionMs)
  store.audit(actor.id, action)
  return { actor, token, academy }
}

export async function login(store: Store, request: unknown, client: string, checkAccess?: (actor: Actor) => void) {
  throttle(store, 'login-ip/' + client, 60, 5)
  check(object(request) && loginRole(request.role) && typeof request.code === 'string' &&
    request.code.length <= 96 && typeof request.password === 'string' && request.password.length <= 256)
  const {role, password} = request
  // Phone sign-in codes are saved in one spelling. Accept +20, spaces and a
  // missing first zero, unless an account already uses exactly what was typed.
  const typed = canonical(request.code), phone = phoneKey(request.code)
  const code = phone && !(loginCode(typed) && matchingAccounts(store, role, typed).length) ? canonical(phone) : typed
  check(loginCode(code))
  const bucket = 'login-code/' + role + '/' + code
  throttle(store, bucket, 6, 10)
  const stamp = guardianStamp(store)
  const matches = matchingAccounts(store, role, code)
  const row = matches.length === 1
    ? store.db.prepare('SELECT id,password_hash FROM accounts WHERE role=? AND id=? AND enabled=1').get(role, matches[0])
    : undefined
  const ok = await verify(password, row && String(row.password_hash))
  const session = store.transaction(() => {
    // Password reset, disabling and staff reassignment may race the asynchronous hash.
    if (ok && row && guardianUnchanged(store,String(row.id),stamp) && store.db.prepare('SELECT 1 FROM accounts WHERE id=? AND password_hash=?').get(row.id, row.password_hash)) {
      const current = matchingAccounts(store, role, code)
      if (current.length !== 1 || current[0] !== row.id) {
        store.audit(null, 'login.failed')
        return
      }
      const session = issueSession(store, String(row.id), 'login')
      if (session) {
        // A denied sign-in rolls back the session digest and the success audit.
        checkAccess?.(session.actor)
        store.db.prepare('DELETE FROM limits WHERE bucket=?').run(digest(bucket))
        return session
      }
    }
    store.audit(null, 'login.failed')
  })
  authenticated(session)
  return session
}

export function authenticate(store: Store, authorization: string | undefined) {
  const token = /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(authorization ?? '')?.[1]
  authenticated(token)
  const hash = digest(token)
  const row = store.db.prepare('SELECT account_id FROM sessions WHERE digest=? AND expires>?').get(hash, Date.now())
  authenticated(row)
  const academy = store.read()
  const actor = resolveActor(store, String(row.account_id), academy)
  authenticated(actor)
  return {actor, academy, hash}
}
