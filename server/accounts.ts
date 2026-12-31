import { createHash, randomInt, randomUUID } from 'node:crypto'
import { accountCodeSpelling, canonicalCode } from '../src/core/codes.ts'
import type { Academy, Actor, Mutation } from '../src/core/types.ts'
import { alphabet, codeLength, passwordIssue, readCode } from '../src/onboarding/activation.ts'
import type { Activation, AccountState, AccountsInput, AccountsResult, Invite } from '../src/onboarding/client.ts'
import { nameKey, phoneKey, whatsappNumber, studentFields, teamFields } from '../src/onboarding/columns.ts'
import { maxStudents, maxTeam, planImport, reportOf, type AccountInfo, type ImportInput, type NewAccount, type PastLink } from '../src/onboarding/plan.ts'
import { encode, issueSession, linkGuardian, matchingAccounts, resolveActor, setAccess, throttle, unlinkGuardian } from './auth.ts'
import { ApiError, allow, check } from './errors.ts'
import type { Store } from './store.ts'
import { id, isRecord, loginCode, loginRole, object, personName } from './validation.ts'

// A new account has no password until its owner chooses one. This marker can
// never match a login, because only scrypt-v1 hashes are compared.
const pending = 'pending'
const inviteDays = 14
const digest = (code: string) => createHash('sha256').update('awtad-activation/' + code).digest()
const refused = () => new ApiError(400, 'ACTIVATION', 'This activation code is incorrect, used or expired.')

// Staff can be renamed in the team list. The name on the account is only the first one.
const shownName = "COALESCE(json_extract(p.value,'$.name'),a.name)"
const profile = " LEFT JOIN records p ON a.role<>'parent' AND p.collection='people' AND p.id=a.id"

export function listAccounts(store: Store): AccountInfo[] {
  const children = new Map<string, string[]>()
  for (const row of store.db.prepare('SELECT account_id,student_id FROM guardians ORDER BY rowid').iterate()) {
    const key = String(row.account_id)
    const list = children.get(key)
    if (list) list.push(String(row.student_id))
    else children.set(key, [String(row.student_id)])
  }
  return store.db.prepare('SELECT a.id,a.role,a.code,' + shownName + ' AS name,a.name AS first_name,a.enabled,a.password_hash<>? AS active FROM accounts a' + profile + ' ORDER BY a.rowid').all(pending)
    .map(row => ({
      id: String(row.id), role: row.role as AccountInfo['role'], code: String(row.code), name: String(row.name),
      enabled: row.enabled === 1, active: row.active === 1, studentIds: children.get(String(row.id)) ?? [],
      ...(row.first_name !== row.name && {oldName: String(row.first_name)}),
    }))
}

/** Numbers that no longer open a student's file. An old spreadsheet can still have them. */
function pastLinks(store: Store): PastLink[] {
  const known: PastLink[] = store.db.prepare('SELECT account_id,student_id,code FROM former_guardians ORDER BY rowid').all()
    .map(row => ({account: String(row.account_id), student: String(row.student_id), code: String(row.code)}))
  // Version 1.1.0 recorded that a student was unlinked, but not from whom. Ask about those.
  const older = store.db.prepare(`SELECT target,MAX(seq) FROM audit WHERE collection='students' AND action IN ('accounts.unlink','admin.unlink')
    AND target NOT IN (SELECT student_id FROM former_guardians) AND target NOT IN (SELECT student_id FROM guardians) GROUP BY target`).all()
  return [...known, ...older.map(row => ({student: String(row.target)}))]
}

// The functions below run inside the caller's write transaction.

// Two rows in order: the student, then the family account. The sign-in report joins them.
function auditLink(store: Store, actor: string | null, account: string, student: string) {
  store.audit(actor, 'accounts.link', 'students', student)
  store.audit(actor, 'accounts.link', 'accounts', account)
}

export function createAccount(store: Store, account: NewAccount, actor: string | null) {
  const { role, name, studentIds } = account
  const code = accountCodeSpelling(account.code)
  check(loginRole(role) && id(account.id) && loginCode(code) && personName(name), 'Check account role, ID, code and name.')
  check(role === 'parent' ? studentIds.length > 0 : !studentIds.length, 'Choose at least one student for a family account.')
  if (store.db.prepare('SELECT 1 FROM accounts WHERE id=?').get(account.id) || matchingAccounts(store, role, code).length)
    throw new ApiError(400, 'LOGIN_USED', 'That sign-in code already belongs to another account.')
  store.db.prepare('INSERT INTO accounts(id,role,code,name,password_hash) VALUES (?,?,?,?,?)').run(account.id, role, code, name, pending)
  store.audit(actor, 'accounts.create', 'accounts', account.id)
  for (const student of studentIds) {
    store.link(account.id, student)
    auditLink(store, actor, account.id, student)
  }
}

/** Return the usable code once. Only its digest is stored. A later code replaces it. */
export function issueInvite(store: Store, accountId: string, academy: Academy, actor: string | null, now = Date.now()): Invite {
  const row = store.db.prepare('SELECT a.role,a.code,' + shownName + ' AS name FROM accounts a' + profile + ' WHERE a.id=? AND a.enabled=1').get(accountId)
  // An inactive employee or a family without a student could not sign in with it.
  check(row && loginRole(row.role) && resolveActor(store, accountId, academy), 'Choose an account that can sign in.')
  const secret = Array.from({length: codeLength}, () => alphabet[randomInt(alphabet.length)]).join('')
  const expires = now + inviteDays * 24 * 60 * 60 * 1000
  store.db.prepare(`INSERT INTO account_activations(account_id,digest,expires) VALUES (?,?,?)
    ON CONFLICT(account_id) DO UPDATE SET digest=excluded.digest,expires=excluded.expires`).run(accountId, digest(secret), expires)
  store.audit(actor, 'accounts.invite', 'accounts', accountId)
  const ids = new Set(store.db.prepare('SELECT student_id FROM guardians WHERE account_id=?').all(accountId).map(r => String(r.student_id)))
  const children = academy.students.filter(s => ids.has(s.id))
  const login = String(row.code)
  // Without a phone login, use the child's contact number unless it signs in another guardian.
  // Never a number that was changed or unlinked: the message lets its reader in.
  const retired = new Set(store.db.prepare(`SELECT code FROM former_guardians WHERE account_id=? OR student_id IN
    (SELECT student_id FROM guardians WHERE account_id=?)`).all(accountId, accountId).map(r => canonicalCode(String(r.code))))
  const phone = [login, ...children.map(s => s.phone ?? '')].map(value => phoneKey(value)).find(value => value && whatsappNumber(value) &&
    (value === phoneKey(login) || !retired.has(canonicalCode(value))) &&
    matchingAccounts(store, 'parent', value).every(other => other === accountId || row.role !== 'parent'))
  return {accountId, role: row.role, name: String(row.name), login, secret, expires: new Date(expires).toISOString(),
    students: children.map(s => s.name), ...(phone && {phone})}
}

/** Add the first manager to a new or restored school. Used by the server tools only. */
export function startManager(store: Store, name: string, login: string) {
  return store.transaction(() => {
    const account = {id: 'manager-' + randomUUID(), role: 'manager' as const, code: login, name, studentIds: []}
    store.write({collection: 'people', record: {id: account.id, role: account.role, name, nameEn: '', active: true}})
    createAccount(store, account, null)
    store.bump()
    return issueInvite(store, account.id, store.read(), null)
  })
}

function rows<K extends string>(value: unknown, fields: readonly K[], max: number) {
  check(Array.isArray(value) && value.length <= max, 'Upload up to ' + max + ' rows at a time.')
  let last = 0
  for (const row of value as unknown[]) {
    check(object(row) && Number.isSafeInteger(row.row) && Number(row.row) > last, 'Check the spreadsheet rows.')
    last = Number(row.row)
    check(Object.entries(row).every(([key, field]) => key === 'row' ||
      (fields as readonly string[]).includes(key) && typeof field === 'string' && field.length <= 400), 'Check the spreadsheet columns.')
  }
  return value
}
function importInput(value: unknown): ImportInput {
  check(object(value) && Object.keys(value).every(k => ['students','team','defaults','answers'].includes(k)))
  const {defaults = {}, answers = []} = value
  check(object(defaults) && Object.keys(defaults).every(k => ['activity','teacherId'].includes(k)) &&
    (defaults.teacherId === undefined || id(defaults.teacherId)) &&
    (defaults.activity === undefined || ['online','onsite','football','camp','course','nursery'].includes(String(defaults.activity))))
  check(Array.isArray(answers) && answers.length <= maxStudents * 2 && answers.every(a => object(a) && Object.keys(a).length === 4 &&
    typeof a.about === 'string' && a.about.length <= 700 && Number.isSafeInteger(a.row) && ['sameStudent','oldNumber','otherNumber','removed'].includes(String(a.code)) && id(a.choice)), 'Check the answers.')
  return {answers, students: rows(value.students, studentFields, maxStudents), team: rows(value.team, teamFields, maxTeam),
    defaults} as ImportInput
}

/** Manager only. Runs in one write transaction, so an import is saved completely or not at all. */
export function accountsRoute(store: Store, actor: Actor, academy: Academy, body: unknown,
  view: () => {data: Academy, actor: Actor}, appUrl?: string): AccountsResult {
  allow(actor.role === 'manager')
  check(object(body))
  const input = body as AccountsInput
  const common = () => ({accounts: listAccounts(store), self: actor.id, ...(appUrl && {appUrl})})
  const changed = (invites: Invite[] = []): AccountsResult => ({kind: 'changed', ...view(), ...common(), invites})
  const target = (value: unknown) => {
    check(id(value))
    const account = store.db.prepare('SELECT id,role,code FROM accounts WHERE id=?').get(value)
    check(account, 'Unknown account.')
    return account
  }
  // The manager decided from what the screen showed. Another manager may have changed it since.
  const unchanged = (was: AccountState | undefined) => {
    check(object(was) && Array.isArray(was.studentIds))
    const now = listAccounts(store).find(a => a.id === (input as {id?: unknown}).id)
    const key = (a?: AccountState) => a && JSON.stringify([a.code, a.name, a.enabled, [...a.studentIds].sort()])
    if (key(now) !== key(was)) throw new ApiError(409, 'CONFLICT', 'This account changed. Refresh and retry.')
  }
  const current = (revision: unknown) => {
    if (revision !== academy.revision) throw new ApiError(409, 'CONFLICT', 'Data changed. Refresh and retry.')
  }
  switch (input.action) {
    case 'list': return {kind: 'list', ...common()}
    case 'check': case 'import': {
      current(input.revision)
      const now = new Date().toISOString()
      const plan = planImport(importInput(input.input), academy, listAccounts(store),
        {id: prefix => prefix + '-' + randomUUID(), author: actor.id, now}, pastLinks(store))
      const report = reportOf(plan)
      if (input.action === 'check') return {kind: 'report', revision: academy.revision, report}
      const changes: Mutation[] = [
        ...plan.people.map(record => ({collection: 'people' as const, record})),
        ...plan.students.map(record => ({collection: 'students' as const, record})),
        ...plan.filled.map(record => ({collection: 'students' as const, record})),
        ...plan.subscriptions.map(record => ({collection: 'subscriptions' as const, record})),
        ...plan.balances.map(record => ({collection: 'entries' as const, record})),
      ]
      check(changes.length || plan.accounts.length || plan.links.length, 'There is nothing new to add.')
      for (const change of changes) {
        // The planner already explained every mistake. This is the same closed
        // schema as ordinary saves, in case the two ever disagree.
        check(isRecord(change.collection, change.record), 'Check the spreadsheet values.')
        store.write(change)
        store.audit(actor.id, 'accounts.import', change.collection, change.record.id)
      }
      for (const account of plan.accounts) createAccount(store, account, actor.id)
      for (const {account, student} of plan.links) {
        linkGuardian(store, account, student)
        auditLink(store, actor.id, account, student)
      }
      store.bump()
      const after = store.read()
      const result = changed(plan.accounts.map(a => issueInvite(store, a.id, after, actor.id)))
      return {...result, report} as AccountsResult
    }
    case 'create': {
      current(input.revision)
      check(typeof input.name === 'string' && typeof input.login === 'string' && Array.isArray(input.studentIds) &&
        input.studentIds.length <= 30 && new Set(input.studentIds).size === input.studentIds.length && input.studentIds.every(id) && loginRole(input.role))
      const name = input.name.trim(), code = phoneKey(input.login) ?? input.login.trim()
      let account = randomUUID() as string
      if (input.role !== 'parent') {
        const person = input.personId === undefined ? undefined : academy.people.find(p => p.id === input.personId)
        check(input.personId === undefined || person?.active && person.role === input.role, 'Choose an active staff member.')
        account = person?.id ?? 'staff-' + account
        if (!person) {
          if (academy.people.some(p => p.active && p.role === input.role && nameKey(p.name) === nameKey(name)))
            throw new ApiError(400, 'STAFF_EXISTS', 'This person is already on the team.')
          const record = {id: account, role: input.role, name, nameEn: '', active: true}
          check(isRecord('people', record), 'Check the name.')
          store.write({collection: 'people', record})
          store.audit(actor.id, 'accounts.create', 'people', account)
        }
      } else account = 'family-' + account
      createAccount(store, {id: account, role: input.role, code, name, studentIds: input.studentIds}, actor.id)
      store.bump()
      return changed([issueInvite(store, account, store.read(), actor.id)])
    }
    case 'invite': {
      check(Array.isArray(input.ids) && input.ids.length >= 1 && input.ids.length <= maxStudents && new Set(input.ids).size === input.ids.length)
      return changed(input.ids.map(key => issueInvite(store, String(target(key).id), academy, actor.id)))
    }
    case 'invite-pending':
      return changed(listAccounts(store).filter(a => a.enabled && !a.active && resolveActor(store, a.id, academy)).map(a => issueInvite(store, a.id, academy, actor.id)))
    case 'update': {
      const account = target(input.id)
      unchanged(input.was)
      check(typeof input.name === 'string' && typeof input.login === 'string' && loginRole(account.role))
      const name = input.name.trim(), code = accountCodeSpelling(phoneKey(input.login) ?? input.login)
      check(personName(name) && loginCode(code), 'Check the name and sign-in code.')
      if (matchingAccounts(store, account.role, code).some(other => other !== account.id))
        throw new ApiError(400, 'LOGIN_USED', 'That sign-in code already belongs to another account.')
      // Staff names belong to the staff profile.
      if (account.role === 'parent') store.db.prepare('UPDATE accounts SET name=? WHERE id=?').run(name, account.id)
      if (code !== account.code) {
        store.db.prepare('UPDATE accounts SET code=? WHERE id=?').run(code, account.id)
        // A corrected number may mean an earlier message reached a stranger.
        store.revoke(String(account.id))
        // The contact number on each child is a copy. Move it with the account,
        // unless the office recorded a different one.
        const was = canonicalCode(phoneKey(String(account.code)) ?? String(account.code)), phone = phoneKey(code)
        if (account.role === 'parent' && phone) for (const student of academy.students) {
          if (!student.phone || canonicalCode(phoneKey(student.phone) ?? student.phone) !== was || !store.isLinked(String(account.id), student.id)) continue
          store.write({collection: 'students', record: {...student, phone}})
          store.audit(actor.id, 'accounts.update', 'students', student.id)
        }
      }
      // An import reviewed before this change must be reviewed again.
      store.bump()
      store.audit(actor.id, 'accounts.update', 'accounts', String(account.id))
      return changed()
    }
    case 'enable': case 'disable': {
      const account = String(target(input.id).id)
      check(account !== actor.id, 'You cannot disable your own account.')
      unchanged(input.was)
      setAccess(store, account, input.action === 'enable', actor.id)
      return changed()
    }
    case 'link': case 'unlink': {
      const account = target(input.id)
      check(account.role === 'parent' && id(input.studentId), 'Choose a family account and a student.')
      unchanged(input.was)
      if (input.action === 'link') linkGuardian(store, String(account.id), input.studentId)
      else unlinkGuardian(store, String(account.id), input.studentId)
      store.bump()
      if (input.action === 'link') auditLink(store, actor.id, String(account.id), input.studentId)
      else store.audit(actor.id, 'accounts.unlink', 'students', input.studentId)
      return changed()
    }
    default: throw new ApiError(400, 'INVALID', 'Unknown account action.')
  }
}

function invited(store: Store, input: unknown) {
  check(object(input) && typeof input.code === 'string' && input.code.length <= 2000)
  const code = readCode(input.code)
  const row = code && store.db.prepare(`SELECT a.id,a.role,a.code,${shownName} AS name,a.password_hash<>? AS active FROM account_activations v
    JOIN accounts a ON a.id=v.account_id${profile} WHERE v.digest=? AND v.expires>? AND a.enabled=1`).get(pending, digest(code), Date.now())
  if (!row || !loginRole(row.role)) throw refused()
  return {id: String(row.id), role: row.role, code: String(row.code), name: String(row.name), active: row.active === 1}
}

export function checkActivation(store: Store, input: unknown, client: string): Activation {
  throttle(store, 'activate-ip/' + client, 40, 10)
  const {name, role, code, active} = invited(store, input)
  return {name, role, login: code, reset: active}
}

/** The holder of an unused code chooses a password and is signed in. */
export async function activate(store: Store, input: unknown, client: string, checkAccess: (actor: Actor) => void) {
  throttle(store, 'activate-ip/' + client, 40, 10)
  const account = invited(store, input)
  const {password} = input as {password?: unknown}
  if (typeof password !== 'string' || passwordIssue(password, account.role, [account.code]))
    throw new ApiError(400, 'PASSWORD', 'Choose a longer password that is harder to guess.')
  const hash = await encode(password, 8)
  return store.transaction(() => {
    // The code may have been used, replaced or revoked during the hash.
    if (invited(store, input).id !== account.id) throw refused()
    store.db.prepare('UPDATE accounts SET password_hash=? WHERE id=?').run(hash, account.id)
    store.revoke(account.id)
    const session = issueSession(store, account.id, 'activate')
    if (!session) throw refused()
    checkAccess(session.actor)
    return session
  })
}
