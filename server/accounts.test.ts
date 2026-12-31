import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { join, resolve } from 'node:path'
import { test, type TestContext } from 'node:test'
import { apiFor } from '../src/core/client.ts'
import { groupCode } from '../src/onboarding/activation.ts'
import type { AccountsInput, AccountsResult, Invite } from '../src/onboarding/client.ts'
import { listAccounts, startManager } from './accounts.ts'
import { provision, setEnabled } from './auth.ts'
import { backupSchool, inspectBackup } from './backup.ts'
import { createApi } from './http.ts'
import { Store } from './store.ts'
import { secret } from './testing.ts'

const parentPassword = 'blue river 7', officePassword = 'blue river seven 77'
type Changed = Extract<AccountsResult, {kind: 'changed'}>
const code = (expected: string) => (error: unknown) => error instanceof Error && error.message === expected

async function school(t: TestContext, options: Parameters<typeof createApi>[1] = {}) {
  const store = new Store(':memory:')
  const server = createApi(store, options)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    await new Promise<void>(done => server.close(() => done()))
    store.close()
  })
  const api = apiFor('http://127.0.0.1:' + (server.address() as AddressInfo).port)
  const invite = startManager(store, 'مدير الأكاديمية', '01000000009')
  const manager = await api.activate(invite.secret, officePassword)
  const revision = () => store.revision()
  const run = async (input: AccountsInput) => await api.accounts(manager.token, input) as Changed
  /** What the accounts screen shows at this moment. */
  const was = (id: string) => listAccounts(store).find(a => a.id === id)!
  return {store, api, manager, invite, run, revision, was}
}
const row = {row: 2, student: 'يوسف أحمد', guardian: 'أحمد علي', phone: '1000000001', teacher: 'محمد سعيد'}
const file = {
  students: [{...row, owes: '350'}, {...row, row: 3, student: 'مريم أحمد'}, {row: 4, student: 'عمر خالد', guardian: 'خالد', phone: '01000000002', teacher: 'كريم'},
    {row: 5, student: 'خطأ', teacher: 'كريم', phone: '1'}],
  team: [{row: 2, name: 'محمد سعيد', role: 'معلم', phone: '01000000003'}, {row: 3, name: 'سارة', role: 'إداري', phone: '01000000004'}],
  defaults: {activity: 'online' as const},
}

test('a manager starts with one code, uploads a file, and every family and teacher signs in with their own password', async t => {
  const {store, api, run, revision, invite} = await school(t)
  // The first code is spent.
  await assert.rejects(api.activate(invite.secret, officePassword), code('ACTIVATION'))
  const before = store.read()
  const check = await run({action: 'check', revision: revision(), input: file}) as unknown as Extract<AccountsResult, {kind: 'report'}>
  assert.deepEqual(check.report.counts, {students: 3, guardians: 2, staff: 3, staffAccounts: 2, subscriptions: 0, balances: 1, links: 0})
  assert.deepEqual(check.report.problems.map(n => n.code), ['phone'])
  assert.deepEqual(store.read(), before)

  const added = await run({action: 'import', revision: revision(), input: file})
  assert.equal(added.data.students.length, 3)
  assert.equal(added.invites.length, 4)
  assert.ok(added.accounts.filter(a => a.id !== added.self).every(a => a.enabled && !a.active))
  assert.ok(!JSON.stringify([added.data, added.accounts]).includes(added.invites[0].secret))
  const family = added.invites.find(i => i.login === '01000000001')!
  assert.deepEqual(family.students, ['يوسف أحمد', 'مريم أحمد'])
  // Nobody can sign in to an account before its owner chooses a password.
  await assert.rejects(api.login({role: 'parent', code: family.login, password: 'pending'}), code('UNAUTHORIZED'))

  assert.deepEqual(await api.checkActivation(groupCode(family.secret).toLowerCase()),
    {name: 'أحمد علي', role: 'parent', login: '01000000001', reset: false})
  await assert.rejects(api.activate(family.secret, '12345678'), code('PASSWORD'))
  await assert.rejects(api.activate(family.secret, 'my 01000000001'), code('PASSWORD'))
  const parent = await api.activate(family.secret, parentPassword)
  assert.equal(parent.actor.role, 'parent')
  assert.deepEqual(parent.data.students.map(s => s.name), ['يوسف أحمد', 'مريم أحمد'])
  assert.deepEqual(parent.data.entries.map(e => [e.kind, e.fields.amount]), [['balance', '35000']])
  assert.ok(parent.data.entries.every(e => e.fields.note === undefined))
  await assert.rejects(api.checkActivation(family.secret), code('ACTIVATION'))
  for (const typed of ['01000000001', '+20 100 000 0001', '1000000001', '٠١٠٠٠٠٠٠٠٠١'])
    assert.equal((await api.login({role: 'parent', code: typed, password: parentPassword})).actor.id, parent.actor.id)
  await assert.rejects(api.login({role: 'teacher', code: '01000000001', password: parentPassword}), code('UNAUTHORIZED'))

  const teacher = await api.activate(added.invites.find(i => i.role === 'teacher')!.secret, 'green hills 42')
  assert.deepEqual(teacher.data.students.map(s => s.phone), [undefined, undefined])
  assert.deepEqual(teacher.data.entries, []) // balances are not for teachers
  await assert.rejects(api.activate(added.invites.find(i => i.role === 'coordinator')!.secret, 'green hills'), code('PASSWORD'))

  // The same file again changes nothing and issues no codes.
  await assert.rejects(run({action: 'import', revision: revision(), input: file}), code('INVALID'))
  assert.equal(store.read().students.length, 3)
})

test('only a manager can reach accounts, and a stale review is never saved', async t => {
  const {store, api, run, revision} = await school(t)
  const {invites} = await run({action: 'import', revision: revision(), input: file})
  for (const role of ['parent', 'teacher', 'coordinator'] as const) {
    const {token} = await api.activate(invites.find(i => i.role === role)!.secret, officePassword)
    for (const input of [{action: 'list'}, {action: 'invite-pending'}, {action: 'import', revision: revision(), input: file}] as AccountsInput[])
      await assert.rejects(api.accounts(token, input), code('FORBIDDEN'))
  }
  await assert.rejects(api.accounts('x'.repeat(43), {action: 'list'}), code('UNAUTHORIZED'))
  const old = revision()
  await run({action: 'create', revision: old, role: 'coordinator', name: 'منى', login: '01000000007', studentIds: []})
  const count = store.read().students.length
  await assert.rejects(run({action: 'import', revision: old, input: {students: [{...row, student: 'جديد'}], team: []}}), code('CONFLICT'))
  assert.equal(store.read().students.length, count)
})

test('a failed import leaves no records, accounts or codes behind', async t => {
  const {store, run, revision} = await school(t)
  const rows = () => ['records', 'accounts', 'guardians', 'account_activations', 'audit'].map(name => store.db.prepare('SELECT count(*) AS n FROM ' + name).get()!.n)
  const before = rows()
  store.db.exec(`CREATE TRIGGER refuse BEFORE INSERT ON guardians WHEN (SELECT count(*) FROM guardians)=2 BEGIN SELECT RAISE(ABORT,'stop'); END`)
  await assert.rejects(run({action: 'import', revision: revision(), input: file}))
  assert.deepEqual(rows(), before)
  store.db.exec('DROP TRIGGER refuse')
  for (const bad of [{students: [{row: 2, extra: 'x'}], team: []}, {students: [{row: 2, student: 5}], team: []}, {students: [{row: 3}, {row: 2}], team: []},
    {students: [], team: [], accounts: []}, {students: Array.from({length: 2001}, (_, i) => ({row: i + 2, student: 'a'})), team: []}])
    await assert.rejects(run({action: 'check', revision: revision(), input: bad as never}), code('INVALID'))
  assert.deepEqual(rows(), before)
})

test('managing one account: new number, new link, off, on, children and duplicates', async t => {
  const {store, api, run, revision, manager, was} = await school(t)
  const first = await run({action: 'import', revision: revision(), input: file})
  const family = first.invites.find(i => i.login === '01000000001')!
  const other = first.invites.find(i => i.login === '01000000002')!
  const one = await api.activate(family.secret, parentPassword)
  await assert.rejects(run({action: 'create', revision: revision(), role: 'parent', name: 'x', login: '+201000000001', studentIds: [first.data.students[0].id]}), code('LOGIN_USED'))
  await assert.rejects(run({action: 'create', revision: revision(), role: 'parent', name: 'x', login: '01000000008', studentIds: []}), code('INVALID'))
  await assert.rejects(run({action: 'update', id: family.accountId, was: was(family.accountId), name: 'أحمد', login: '01000000002'}), code('LOGIN_USED'))

  // Correcting a number cancels the message already sent to the wrong one.
  await run({action: 'update', id: other.accountId, was: was(other.accountId), name: 'خالد حسن', login: '0100 000 0005'})
  await assert.rejects(api.checkActivation(other.secret), code('ACTIVATION'))
  const {invites: [again]} = await run({action: 'invite', ids: [other.accountId]})
  assert.deepEqual([again.login, again.name], ['01000000005', 'خالد حسن'])
  // Each new code replaces the last. The present password works until it is used.
  const {invites: [reset]} = await run({action: 'invite', ids: [family.accountId]})
  const {invites: [latest]} = await run({action: 'invite', ids: [family.accountId]})
  await assert.rejects(api.checkActivation(reset.secret), code('ACTIVATION'))
  await api.state(one.token)
  assert.equal((await api.checkActivation(latest.secret)).reset, true)
  await api.activate(latest.secret, 'another good one')
  await assert.rejects(api.state(one.token), code('UNAUTHORIZED'))
  await assert.rejects(api.login({role: 'parent', code: family.login, password: parentPassword}), code('UNAUTHORIZED'))

  const child = first.data.students.find(s => s.name === 'عمر خالد')!
  await run({action: 'link', id: family.accountId, was: was(family.accountId), studentId: child.id})
  const both = await api.login({role: 'parent', code: family.login, password: 'another good one'})
  assert.equal(both.actor.studentIds.length, 3)
  await run({action: 'unlink', id: family.accountId, was: was(family.accountId), studentId: child.id})
  await assert.rejects(api.state(both.token), code('UNAUTHORIZED'))

  const pending = await run({action: 'invite-pending'})
  assert.deepEqual(new Set(pending.invites.map(i => i.accountId)), new Set(pending.accounts.filter(a => !a.active).map(a => a.id)))
  await run({action: 'disable', id: other.accountId, was: was(other.accountId)})
  await assert.rejects(api.checkActivation(pending.invites.find(i => i.accountId === other.accountId)!.secret), code('ACTIVATION'))
  await assert.rejects(run({action: 'invite', ids: [other.accountId]}), code('INVALID'))
  await run({action: 'enable', id: other.accountId, was: was(other.accountId)})
  await assert.rejects(run({action: 'disable', id: manager.actor.id, was: was(manager.actor.id)}), code('INVALID'))
  const events = store.db.prepare("SELECT DISTINCT action FROM audit WHERE actor=? AND action LIKE 'accounts.%' ORDER BY action").all(manager.actor.id).map(r => r.action)
  assert.deepEqual(events, ['accounts.create','accounts.disable','accounts.enable','accounts.import','accounts.invite','accounts.link','accounts.unlink','accounts.update'])
})

test('codes expire, are limited by address, and never appear in the database, a backup or an error', async t => {
  const {store, api, run, revision} = await school(t)
  const {invites} = await run({action: 'import', revision: revision(), input: file})
  const dump = JSON.stringify(store.db.prepare('SELECT account_id,hex(digest) AS d,expires FROM account_activations').all()) +
    JSON.stringify(store.db.prepare('SELECT * FROM audit').all())
  for (const {secret} of invites) assert.ok(!dump.includes(secret))
  const dir = mkdtempSync(resolve('server', 'accounts-test-'))
  t.after(() => rmSync(dir, {recursive: true, force: true, maxRetries: 3}))
  await backupSchool(store, join(dir, 'copy.sqlite'))
  assert.equal(inspectBackup(join(dir, 'copy.sqlite')).students, 3)
  const copy = new Store(join(dir, 'copy.sqlite'))
  assert.equal(copy.db.prepare('SELECT count(*) AS n FROM account_activations').get()!.n, 0)
  copy.close()
  store.db.prepare('UPDATE account_activations SET expires=? WHERE account_id=?').run(Date.now(), invites[0].accountId)
  await assert.rejects(api.checkActivation(invites[0].secret), code('ACTIVATION'))
  let last = ''
  for (let i = 0; i < 45 && last !== 'RATE_LIMIT'; i++) last = await api.checkActivation('ABCD-EFGH-JKMN').then(() => '', e => e.message)
  assert.equal(last, 'RATE_LIMIT')
  await assert.rejects(api.checkActivation(invites[1].secret), code('RATE_LIMIT'))
})

test('existing codes that look like phones keep working, and older databases gain the table', async t => {
  const {store, api} = await school(t)
  store.write({collection: 'students', record: {id: 'c', name: 'c', nameEn: '', code: 'c', email: '', teacherId: 't', activity: 'online', branch: '', level: ''}})
  const password = secret()
  await provision(store, {id: 'old', role: 'parent', code: '201000000001', name: 'Old', studentIds: ['c']}, password)
  assert.equal((await api.login({role: 'parent', code: '201000000001', password})).actor.id, 'old')
  const dir = mkdtempSync(resolve('server', 'accounts-old-'))
  t.after(() => rmSync(dir, {recursive: true, force: true, maxRetries: 3}))
  const path = join(dir, 'school.sqlite')
  let old = new Store(path, {create: true})
  old.db.exec('DROP TABLE account_activations; DROP TABLE former_guardians; DROP TRIGGER former_guardian_number; DROP TRIGGER former_guardian_unlinked; DROP TRIGGER former_guardian_linked')
  old.close()
  old = new Store(path)
  assert.ok(startManager(old, 'Manager', 'boss').secret)
  old.close()
})

test('a public address is offered for links only when it is safe', async t => {
  const {run} = await school(t, {appUrl: 'https://academy.example/app/'})
  assert.equal((await run({action: 'list'})).appUrl, 'https://academy.example/app/')
  const store = new Store(':memory:')
  t.after(() => store.close())
  for (const appUrl of ['http://academy.example/', 'https://a:b@academy.example/', 'https://academy.example/#x', 'nonsense'])
    assert.throws(() => createApi(store, {appUrl}), {code: 'INVALID'})
})

test('the server tool creates a school with one command and no typed password', t => {
  const dir = mkdtempSync(resolve('server', 'accounts-cli-'))
  t.after(() => rmSync(dir, {recursive: true, force: true, maxRetries: 3}))
  const admin = (...args: string[]) => spawnSync(process.execPath, ['--import', 'tsx', 'server/admin.ts', ...args],
    {env: {...process.env, AWTAD_DB: join(dir, 'school.sqlite')}, input: '', encoding: 'utf8', windowsHide: true, timeout: 30000})
  const first = admin('start', 'مدير', '+20 100 000 0001')
  assert.equal(first.status, 0, first.stderr)
  assert.match(first.stdout, /Sign-in code: 01000000001\nActivation code: [2-9A-Z]{4}-[2-9A-Z]{4}-[2-9A-Z]{4}\n/)
  assert.equal(admin('start', 'مدير', '01000000001').status, 1)
  const store = new Store(join(dir, 'school.sqlite'))
  const id = store.read().people[0].id
  store.close()
  assert.equal(admin('invite', id).status, 0)
  assert.equal(admin('invite', 'nobody').status, 1)
})

test('the academy report: change a number, upload the old file, and no second account appears', async t => {
  const {store, run, revision, was} = await school(t)
  const first = await run({action: 'import', revision: revision(), input: file})
  const family = first.invites.find(i => i.login === '01000000001')!
  const old = revision()
  const moved = await run({action: 'update', id: family.accountId, was: was(family.accountId), name: family.name, login: '01000000008'})
  // The number on both children moves with the account, and an open review is out of date.
  assert.deepEqual(moved.data.students.map(s => s.phone), ['01000000008', '01000000008', '01000000002'])
  await assert.rejects(run({action: 'import', revision: old, input: file}), code('CONFLICT'))

  type Report = Extract<AccountsResult, {kind: 'report'}>
  const check = async (input: typeof file) => (await run({action: 'check', revision: revision(), input}) as unknown as Report).report
  const report = await check(file)
  assert.deepEqual(report.questions.map(q => [q.row, q.code, q.choice, q.options[0].detail]),
    [[2, 'otherNumber', 'keep', '01000000008'], [3, 'otherNumber', 'keep', '01000000008']])
  assert.equal(report.counts.guardians, 0)
  await assert.rejects(run({action: 'import', revision: revision(), input: file}), code('INVALID'))
  assert.equal((await run({action: 'list'})).accounts.filter(a => a.role === 'parent').length, 2)
  // The manager can still add it on purpose.
  const both = await run({action: 'import', revision: revision(), input: {...file, answers: [{row: 2, code: 'otherNumber', about: report.questions[0].about, choice: 'add'}]}})
  assert.deepEqual(both.invites.map(i => [i.login, i.students]), [['01000000001', ['يوسف أحمد']]])
  for (const answers of [[{row: 2, code: 'x', about: '', choice: 'add'}], [{row: 2, code: 'removed', choice: 'add'}], 'add'])
    await assert.rejects(run({action: 'check', revision: revision(), input: {...file, answers} as never}), code('INVALID'))

  // Unlinking is remembered too, survives a backup, and is forgotten when the manager links again.
  const child = both.data.students[0].id
  await run({action: 'unlink', id: family.accountId, was: was(family.accountId), studentId: child})
  await run({action: 'unlink', id: both.invites[0].accountId, was: was(both.invites[0].accountId), studentId: child})
  assert.deepEqual((await check(file)).questions.map(q => [q.row, q.code, q.choice]), [[2, 'removed', 'keep'], [3, 'otherNumber', 'keep']])
  const dir = mkdtempSync(resolve('server', 'accounts-past-'))
  t.after(() => rmSync(dir, {recursive: true, force: true, maxRetries: 3}))
  await backupSchool(store, join(dir, 'copy.sqlite'))
  const copy = new Store(join(dir, 'copy.sqlite'))
  assert.equal(copy.db.prepare('SELECT count(*) AS n FROM former_guardians').get()!.n, 3)
  copy.close()
  await run({action: 'link', id: both.invites[0].accountId, was: was(both.invites[0].accountId), studentId: child})
  assert.deepEqual((await check(file)).questions.map(q => q.row), [3])
})

test('two managers: an old screen never undoes a correction, and account changes make a review stale', async t => {
  const {store, run, revision, was} = await school(t)
  const first = await run({action: 'import', revision: revision(), input: file})
  const family = first.invites.find(i => i.login === '01000000001')!, other = first.invites.find(i => i.login === '01000000002')!
  const old = was(family.accountId), reviewed = revision()
  await run({action: 'update', id: family.accountId, was: old, name: old.name, login: '01000000008'})
  await assert.rejects(run({action: 'update', id: family.accountId, was: old, name: 'أحمد علي حسن', login: '01000000001'}), code('CONFLICT'))
  assert.deepEqual([was(family.accountId).code, was(family.accountId).name], ['01000000008', 'أحمد علي'])
  // The last-child warning depends on the other links.
  const two = was(family.accountId)
  await run({action: 'unlink', id: family.accountId, was: two, studentId: two.studentIds[0]})
  for (const input of [{action: 'unlink', studentId: two.studentIds[1]}, {action: 'link', studentId: two.studentIds[0]}, {action: 'disable'}, {action: 'enable'}])
    await assert.rejects(run({...input, id: family.accountId, was: two} as AccountsInput), code('CONFLICT'))
  await assert.rejects(run({action: 'disable', id: family.accountId} as never), code('INVALID'))
  assert.ok(revision() > reviewed)
  const before = revision()
  await run({action: 'disable', id: other.accountId, was: was(other.accountId)})
  assert.ok(revision() > before)

  // Invitations follow the team list and only go to people who can use them.
  const teacher = first.invites.find(i => i.role === 'teacher')!, office = first.invites.find(i => i.role === 'coordinator')!
  const people = store.read().people
  store.write({collection: 'people', record: {...people.find(p => p.id === teacher.accountId)!, name: 'محمد سعيد حسن'}})
  store.write({collection: 'people', record: {...people.find(p => p.id === office.accountId)!, active: false}})
  assert.equal((await run({action: 'invite', ids: [teacher.accountId]})).invites[0].name, 'محمد سعيد حسن')
  assert.equal(was(teacher.accountId).name, 'محمد سعيد حسن')
  await assert.rejects(run({action: 'invite', ids: [office.accountId]}), code('INVALID'))
  await run({action: 'unlink', id: family.accountId, was: was(family.accountId), studentId: two.studentIds[1]})
  assert.deepEqual((await run({action: 'invite-pending'})).invites.map(i => i.accountId), [teacher.accountId])
  await assert.rejects(run({action: 'create', revision: revision(), role: 'teacher', name: 'أ. محمد سعيد حسن', login: '01000000006', studentIds: []}), code('STAFF_EXISTS'))

  // A guardian who signs in with a code never gets an invitation on the other guardian's phone.
  const child = store.read().students.find(s => s.name === 'عمر خالد')!
  assert.equal(child.phone, '01000000002')
  const mother = await run({action: 'create', revision: revision(), role: 'parent', name: 'منى', login: 'mona-7', studentIds: [child.id]})
  assert.equal(mother.invites[0].phone, undefined)
})

test('a new invitation never goes to a retired number, and older unlinks are still respected', async t => {
  const {store, run, revision, was} = await school(t)
  const first = await run({action: 'import', revision: revision(), input: file})
  const family = first.invites.find(i => i.login === '01000000001')!
  // The family signs in with a word from now on. The child's old contact number is not a safe address.
  await run({action: 'update', id: family.accountId, was: was(family.accountId), name: family.name, login: 'family-alfa'})
  const again = (await run({action: 'invite', ids: [family.accountId]})).invites[0]
  assert.deepEqual([again.login, again.phone], ['family-alfa', undefined])

  // Unlink, then change the number away and back: the removal stays.
  const child = was(family.accountId).studentIds[0]
  await run({action: 'update', id: family.accountId, was: was(family.accountId), name: family.name, login: '01000000001'})
  await run({action: 'unlink', id: family.accountId, was: was(family.accountId), studentId: child})
  for (const login of ['01000000008', '01000000001']) await run({action: 'update', id: family.accountId, was: was(family.accountId), name: family.name, login})
  const questions = async () => (await run({action: 'check', revision: revision(), input: file}) as unknown as Extract<AccountsResult, {kind: 'report'}>).report.questions.map(q => [q.row, q.code, q.choice])
  assert.deepEqual(await questions(), [[2, 'removed', 'keep']])
  // The same after an upgrade from 1.1.0, which only kept the audit line.
  store.db.exec('DELETE FROM former_guardians')
  assert.deepEqual(await questions(), [[2, 'removed', 'keep']])

  // Access changed by the server tool also makes a review stale.
  const reviewed = revision()
  setEnabled(store, family.accountId, false)
  await assert.rejects(run({action: 'import', revision: reviewed, input: file}), code('CONFLICT'))

  // Losing only the history from a backup is noticed.
  const dir = mkdtempSync(resolve('server', 'accounts-partial-'))
  t.after(() => rmSync(dir, {recursive: true, force: true, maxRetries: 3}))
  const path = join(dir, 'copy.sqlite')
  await backupSchool(store, path)
  const copy = new Store(path)
  copy.db.exec('DROP TABLE former_guardians; PRAGMA journal_mode=DELETE')
  copy.close()
  assert.throws(() => inspectBackup(path), {code: 'INVALID'})
})
