import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import type { Student } from '../src/core/types.ts'
import { guardianFor } from '../src/guardians/client.ts'
import { nextRequest } from '../src/guardians/flow.ts'
import { authenticate, issueSession, setEnabled, unlink } from './auth.ts'
import { matchGuardian, setGuardianEmail, type Mailer } from './email.ts'
import { GuardianService } from './guardians.ts'
import { cancelInvite, inviteSibling } from './guardiansInvites.ts'
import { guardianSchema, guardianStamp, guardianUnchanged } from './guardiansSchema.ts'
import { pushSchema } from './pushSchema.ts'
import { Store } from './store.ts'

const current = 'trusted@example.test'
const replacement = 'updated@example.test'
const office = {code: 'GUARDIAN_OFFICE'}
const expired = {code: 'GUARDIAN_EXPIRED'}
const invalid = {code: 'GUARDIAN_CODE'}
const sentLink = {action: 'request-link', code: 'CHILD-B'}
const sentChange = {action: 'request-email', email: replacement}
const bad = (otp: string) => String((Number(otp) + 1) % 1000000).padStart(6, '0')

function fixture(t: TestContext) {
  const store = new Store(':memory:')
  t.after(() => store.close())
  const {db} = store
  db.exec(guardianSchema)
  db.exec(pushSchema)
  db.exec(`INSERT INTO accounts VALUES
    ('p','parent','parent','Parent','unused',1),
    ('q','parent','another','Other','unused',1),
    ('m','manager','office','Manager','unused',1)`)
  store.write({collection: 'people', record: {id: 'm', name: 'Manager', nameEn: 'Manager', role: 'manager', active: true}})
  function child(id: string): Student {
    return {id, teacherId: 'test', name: 'Synthetic', nameEn: 'Synthetic', activity: 'online',
      branch: 'test', level: '1', code: 'child-' + id, email: current}
  }
  for (const id of ['a','b','c']) store.write({collection: 'students', record: child(id)})
  store.link('p', 'a')
  store.link('q', 'c')
  setGuardianEmail(store, 'p', current)
  setGuardianEmail(store, 'q', 'other@example.test')
  const login = (id = 'p') => store.transaction(() => 'Bearer ' + issueSession(store, id, 'login')!.token)
  const auth = login()
  let clock = Date.now()
  const now = () => clock
  const mail: (Parameters<Mailer>[0] & {purpose?: string})[] = []
  const service = new GuardianService(store, async message => { mail.push(message) }, now)
  const handle = (body: unknown, key = auth) => service.handle(key, 'synthetic', body)
  const clear = () => db.exec('DELETE FROM limits')
  const invite = () => inviteSibling(store, 'p', 'a', 'b', now())
  async function proof(body: unknown) {
    const result = await handle(body)
    assert.equal(result.kind, 'sent')
    const otp = mail.at(-1)!.otp
    assert.match(otp, /^\d{6}$/)
    assert.equal(result.purpose, mail.at(-1)!.purpose)
    assert.ok(!('otp' in result))
    return {challenge: result.challenge, otp}
  }
  const change = async () => {
    const old = await proof(sentChange)
    return proof({action: 'verify-current', email: replacement, ...old})
  }
  return {store, db, child, auth, login, now, advance: (ms: number) => {clock += ms}, mail,
    service, handle, clear, invite, proof, change}
}

test('only signed-in guardians with a real existing link, verified address and scoped office invitation can start', async t => {
  const f = fixture(t)
  const {store, handle, mail, auth, login, invite} = f
  const disabled = new GuardianService(store)
  const status = {action: 'status'}
  assert.deepEqual(await disabled.handle(auth, 'local', status),
    {kind: 'status', enabled: false, invited: false, address: 't•••@example.test'})
  await assert.rejects(disabled.handle(auth, 'local', sentChange), office)
  await assert.rejects(f.service.handle(undefined, 'local', status), {code: 'UNAUTHORIZED'})
  await assert.rejects(handle(status, login('m')), {code: 'FORBIDDEN'})
  await assert.rejects(handle(sentLink), office) // the exact same contact address on both children does nothing
  assert.throws(() => inviteSibling(store, 'p', 'c', 'b'))
  assert.throws(() => inviteSibling(store, 'q', 'c', 'c'))
  assert.throws(() => inviteSibling(store, 'm', 'c', 'b'))
  invite()
  await assert.rejects(handle(sentLink, login('q')), office)
  await assert.rejects(handle({...sentLink, email: replacement}), {code: 'INVALID'})
  await assert.rejects(handle({...sentLink, account: 'q'}), {code: 'INVALID'})
  await assert.rejects(handle({...sentLink, code: 'child-c'}), office)
  await assert.rejects(handle({...sentLink, code: 'not-found'}), office)
  assert.equal(mail.length, 0)
  setGuardianEmail(store, 'p')
  assert.throws(invite)
  await assert.rejects(handle(sentLink, login()), office)
  await assert.rejects(handle(sentChange, login()), office)
  assert.equal(mail.length, 0)
  assert.equal(store.isLinked('p', 'b'), false)
})

test('link consumes only this household invitation and proof, narrows stale sessions and exposes no pre-link records', async t => {
  const f = fixture(t)
  const {store, auth, mail, handle, login, proof} = f
  const other = login()
  const stamp = guardianStamp(store)
  const revision = store.revision()
  assert.equal(f.invite(), f.now() + 86400000)
  assert.deepEqual(await handle({action: 'status'}),
    {kind: 'status', enabled: true, invited: true, address: 't•••@example.test'})
  const first = await proof({...sentLink, code: '  Child-B  '})
  assert.deepEqual([mail[0].to, mail[0].purpose, mail[0].expiresInSeconds], [current, 'sibling', 300])
  assert.deepEqual(authenticate(store, auth).actor.studentIds, ['a'])
  const confirm = {action: 'confirm-link', code: 'CHILD-B', ...first}
  await assert.rejects(handle(confirm, other), expired)
  await assert.rejects(handle({...confirm, otp: bad(first.otp)}), invalid)
  await assert.rejects(handle({...confirm, action: 'confirm-email', code: undefined, email: replacement}), {code: 'INVALID'})
  await assert.rejects(handle({action: 'confirm-email', ...first, email: replacement}), invalid)
  assert.equal(store.isLinked('p', 'b'), false)
  assert.deepEqual(await handle(confirm), {kind: 'linked', studentId: 'b'})
  assert.equal(guardianUnchanged(store, 'p', stamp), false)
  assert.equal(guardianUnchanged(store, 'q', stamp), true)
  assert.equal(store.revision(), revision + 1)
  assert.deepEqual(authenticate(store, auth).actor.studentIds, ['a', 'b'])
  assert.throws(() => authenticate(store, other), {code: 'UNAUTHORIZED'})
  assert.deepEqual(matchGuardian(store, current, 'child-b'), {account: 'p', student: 'b'})
  assert.equal(store.db.prepare('SELECT 1 FROM guardian_invites').get(), undefined)
  await assert.rejects(handle(confirm), office)
  assert.equal(store.db.prepare('SELECT 1 FROM guardian_proofs').get(), undefined)
  assert.throws(f.invite)
})

test('no use of stale, reissued, misdirected, cancelled, ambiguous or expired office authority', async t => {
  const f = fixture(t)
  const {store, handle, invite, proof} = f
  const request = async () => {
    f.clear()
    invite()
    return {action: 'confirm-link', code: 'child-b', ...await proof(sentLink)}
  }
  let confirm = await request()
  cancelInvite(store, 'p', 'b')
  await assert.rejects(handle(confirm), office)
  confirm = await request()
  invite()
  await assert.rejects(handle(confirm), expired)
  confirm = await request()
  store.write({collection: 'students', record: {...f.child('b'), code: 'different'}})
  store.write({collection: 'students', record: f.child('b')})
  await assert.rejects(handle(confirm), office)
  confirm = await request()
  store.write({collection: 'students', record: {...f.child('c'), code: 'CHILD-B'}})
  assert.throws(invite)
  await assert.rejects(handle(confirm), office)
  store.write({collection: 'students', record: f.child('c')})
  f.advance(86400000)
  await assert.rejects(handle(sentLink), office)
  // The service clock is injected, shared auth throttles use the wall clock.
  f.clear()
  invite()
  f.advance(86400000 - 30000)
  confirm = {action: 'confirm-link', code: 'child-b', ...await proof(sentLink)}
  assert.equal(f.mail.at(-1)?.expiresInSeconds, 30)
  f.advance(30000)
  await assert.rejects(handle(confirm), office)
  confirm = await request()
  setGuardianEmail(store, 'p', current)
  await assert.rejects(handle(confirm, f.login()), office)
  f.clear()
  invite()
  const fresh = f.login()
  const result = await handle(sentLink, fresh)
  assert.equal(result.kind, 'sent')
  confirm = {action: 'confirm-link', code: 'child-b', challenge: result.challenge, otp: f.mail.at(-1)!.otp}
  unlink(store, 'p', 'a')
  await assert.rejects(handle(confirm, fresh), {code: 'UNAUTHORIZED'})
  assert.equal(store.isLinked('p', 'b'), false)
  assert.equal(f.db.prepare('SELECT 1 FROM guardian_invites').get(), undefined)
})

test('current email proof is mandatory and bound to this session and exact new destination before any new mail', async t => {
  const f = fixture(t)
  const {handle, mail, proof, store} = f
  for (const email of ['a,b@example.test', 'a@example.test\r\nBcc:bad', 'bad@address', 'a@-domain.test']) {
    await assert.rejects(handle({...sentChange, email}), {code: 'INVALID'})
  }
  await assert.rejects(handle({...sentChange, email: current.toUpperCase()}), {code: 'GUARDIAN_SAME'})
  const old = await proof({...sentChange, email: replacement.toUpperCase()})
  const verify = {action: 'verify-current', email: replacement, ...old}
  assert.deepEqual(mail.map(m => [m.to, m.purpose]), [[current, 'change-current']])
  await assert.rejects(handle({...verify, action: 'confirm-email'}), invalid)
  await assert.rejects(handle(verify, f.login()), expired)
  await assert.rejects(handle({...verify, email: 'stranger@example.test'}), invalid)
  assert.equal(mail.length, 1)
  const next = await proof(verify)
  assert.notEqual(old.otp, next.otp)
  await assert.rejects(handle(verify), expired)
  assert.deepEqual(mail.map(m => [m.to, m.purpose]), [[current, 'change-current'], [replacement, 'change-new']])
  const confirm = {action: 'confirm-email', email: replacement, ...next}
  await assert.rejects(handle({...confirm, otp: old.otp}), invalid)
  await assert.rejects(handle({...confirm, email: 'elsewhere@example.test'}), invalid)
  const stored = JSON.stringify(f.db.prepare('SELECT * FROM guardian_proofs').all())
  assert.ok(!stored.includes(replacement) && !stored.includes('"' + next.otp + '"'))
  assert.equal(matchGuardian(store, current, 'child-a')?.account, 'p')
  assert.equal(matchGuardian(store, replacement, 'child-a'), undefined)
  await handle({action: 'cancel', challenge: next.challenge})
  await assert.rejects(handle(confirm), expired)
})

test('both proofs replace login email only, revoke all sessions, invitations, challenges and notification consent atomically', async t => {
  const f = fixture(t)
  const {store, db, auth, handle, login} = f
  const old = login()
  const otherFamily = login('q')
  f.invite()
  const hash = authenticate(store, old).hash
  db.prepare("INSERT INTO push_devices VALUES ('d',?,'hash','web','{}','ar')").run(hash)
  db.exec(`INSERT INTO push_reminders VALUES ('p','hash','en');
    INSERT INTO push_jobs(id,device,event,due,expires) VALUES ('a','d','{}',0,1);
    INSERT INTO push_jobs(id,teacher,event,due,expires) VALUES ('b','p','{}',0,1);
    INSERT INTO email_challenges VALUES ('p','a','dummy',x'00',1,1,1);`)
  const stamp = guardianStamp(store)
  const revision = store.revision()
  const confirm = {action: 'confirm-email', email: replacement, ...await f.change()}
  assert.deepEqual(await handle(confirm), {kind: 'changed'})
  await assert.rejects(handle(confirm), {code: 'UNAUTHORIZED'})
  assert.throws(() => authenticate(store, old), {code: 'UNAUTHORIZED'})
  assert.throws(() => authenticate(store, auth), {code: 'UNAUTHORIZED'})
  assert.equal(authenticate(store, otherFamily).actor.id, 'q')
  assert.equal(guardianUnchanged(store, 'p', stamp), false)
  assert.equal(guardianUnchanged(store, 'q', stamp), true)
  assert.equal(matchGuardian(store, current, 'child-a'), undefined)
  assert.equal(matchGuardian(store, replacement, 'child-a')?.account, 'p')
  assert.equal(store.read().students.find(s => s.id === 'a')!.email, current)
  assert.equal(store.revision(), revision + 1)
  for (const table of ['guardian_invites','guardian_proofs','email_challenges','push_devices','push_jobs','push_reminders']) {
    assert.equal(db.prepare('SELECT 1 FROM ' + table).get(), undefined, table)
  }
  const audit = JSON.stringify(db.prepare('SELECT * FROM audit').all())
  assert.ok(audit.includes('guardian.email.changed'))
  assert.ok(![current, replacement, auth, confirm.challenge, ...f.mail.map(m => '"' + m.otp + '"')].some(secret => audit.includes(secret)))
})

test('a newly claimed address cannot override another household even between steps', async t => {
  const f = fixture(t)
  const next = await f.change()
  setGuardianEmail(f.store, 'q', replacement)
  const confirm = {action: 'confirm-email', email: replacement, ...next}
  await assert.rejects(f.handle(confirm), office)
  await assert.rejects(f.handle(confirm), expired)
  assert.equal(matchGuardian(f.store, current, 'child-a')?.account, 'p')
  assert.equal(matchGuardian(f.store, replacement, 'child-c')?.account, 'q')
  assert.equal(authenticate(f.store, f.auth).actor.id, 'p')
})

test('one active proof, five attempts, short expiry, throttling and revocation', async t => {
  const f = fixture(t)
  const {handle, mail, proof} = f
  const start = async () => {
    f.clear()
    return {action: 'verify-current', email: replacement, ...await proof(sentChange)}
  }
  const first = await start()
  await assert.rejects(handle(sentChange), {code: 'RATE_LIMIT'})
  assert.equal(mail.length, 1)
  const next = await start()
  await assert.rejects(handle(first), expired)
  for (let i = 0; i < 5; i++) await assert.rejects(handle({...next, otp: bad(next.otp)}), i === 4 ? expired : invalid)
  await assert.rejects(handle(next), expired)
  const old = await start()
  f.advance(300000)
  await assert.rejects(handle(old), expired)
  const third = await start()
  const final = await proof(third)
  f.advance(300000)
  await assert.rejects(handle({action: 'confirm-email', email: replacement, ...final}), expired)
  const last = await start()
  setEnabled(f.store, 'p', false)
  await assert.rejects(handle(last), {code: 'UNAUTHORIZED'})
  assert.equal(f.db.prepare('SELECT 1 FROM guardian_proofs').get(), undefined)
})

test('a provider failure or a delivery returning after logout leaves no reusable proof', async t => {
  const f = fixture(t)
  const broken = new GuardianService(f.store, async () => { throw new Error('synthetic private failure') })
  await assert.rejects(broken.handle(f.auth, 'test', sentChange), {code: 'GUARDIAN_DELIVERY'})
  assert.equal(f.db.prepare('SELECT 1 FROM guardian_proofs').get(), undefined)
  f.clear()
  const gate = Promise.withResolvers<void>()
  const delayed = new GuardianService(f.store, () => gate.promise)
  const pending = delayed.handle(f.auth, 'test', sentChange)
  assert.equal(f.db.prepare('SELECT delivered FROM guardian_proofs').get()?.delivered, 0)
  const hash = authenticate(f.store, f.auth).hash
  f.db.prepare('DELETE FROM sessions WHERE digest=?').run(hash)
  gate.resolve()
  await assert.rejects(pending, {code: 'GUARDIAN_DELIVERY'})
  assert.equal(f.db.prepare('SELECT 1 FROM guardian_proofs').get(), undefined)
})

test('a stale guardian relationship cannot retain a removed pupil in a session', t => {
  const {store, db, auth} = fixture(t)
  store.link('p', 'b')
  assert.deepEqual(authenticate(store, auth).actor.studentIds, ['a', 'b'])
  const remove = db.prepare("DELETE FROM records WHERE collection='students' AND id=?")
  remove.run('a')
  assert.deepEqual(authenticate(store, auth).actor.studentIds, ['b'])
  remove.run('b')
  assert.throws(() => authenticate(store, auth), {code: 'UNAUTHORIZED'})
  assert.equal(store.transaction(() => issueSession(store, 'p', 'login')), undefined)
})

test('a session expiring during delivery discards its proof even before session cleanup', async t => {
  const f = fixture(t)
  const gate = Promise.withResolvers<void>()
  const delayed = new GuardianService(f.store, () => gate.promise)
  const pending = delayed.handle(f.auth, 'test', sentChange)
  const hash = authenticate(f.store, f.auth).hash
  assert.equal(f.db.prepare('UPDATE sessions SET expires=0 WHERE digest=?').run(hash).changes, 1)
  gate.resolve()
  await assert.rejects(pending, {code: 'GUARDIAN_DELIVERY'})
  assert.equal(f.db.prepare('SELECT 1 FROM guardian_proofs').get(), undefined)
})

test('service restart, disabling and re-enabling an account do not restore the old proof or invitation', async t => {
  const f = fixture(t)
  f.invite()
  const old = await f.proof(sentLink)
  const stamp = guardianStamp(f.store)
  const restarted = new GuardianService(f.store, async () => assert.fail('No delivery expected'))
  await assert.rejects(restarted.handle(f.auth, 'local', {action: 'confirm-link', code: 'child-b', ...old}), invalid)
  setEnabled(f.store, 'p', false)
  setEnabled(f.store, 'p', true)
  assert.equal(guardianUnchanged(f.store, 'p', stamp), false)
  await assert.rejects(f.handle(sentLink, f.login()), office)
  assert.equal(f.store.isLinked('p', 'b'), false)
})

test('out-of-order delivery cannot restore an earlier challenge or mark a replacement as delivered', async t => {
  const f = fixture(t)
  const first = Promise.withResolvers<void>()
  const second = Promise.withResolvers<void>()
  let deliveries = 0
  const service = new GuardianService(f.store, () => (++deliveries === 1 ? first : second).promise)
  const initial = service.handle(f.auth, 'local', sentChange)
  f.clear()
  const replacement = service.handle(f.auth, 'local', sentChange)
  first.resolve()
  await assert.rejects(initial, {code: 'GUARDIAN_DELIVERY'})
  assert.equal(f.db.prepare('SELECT delivered FROM guardian_proofs').get()?.delivered, 0)
  second.resolve()
  assert.equal((await replacement).kind, 'sent')
  assert.equal(f.db.prepare('SELECT delivered FROM guardian_proofs').get()?.delivered, 1)
})

test('the typed client completes both Arabic-digit flows using the service and injected mailer', async t => {
  const f = fixture(t)
  const token = f.auth.slice(7)
  const client = guardianFor(async <T>(path: string, input?: unknown, key?: string) => {
    assert.equal(path, 'guardians')
    return await f.service.handle('Bearer ' + key, 'synthetic', input) as T
  })
  const received = () => f.mail.at(-1)!.otp.replace(/\d/g, n => '٠١٢٣٤٥٦٧٨٩'[Number(n)])
  f.invite()
  const code = 'child-b'
  const invitation = await client(token, nextRequest('link', code)!)
  assert.equal(invitation.kind, 'sent')
  assert.deepEqual(await client(token, nextRequest('link', code, invitation, received())!), {kind: 'linked', studentId: 'b'})
  f.clear()
  const current = await client(token, nextRequest('email', replacement)!)
  assert.equal(current.kind, 'sent')
  const next = await client(token, nextRequest('email', replacement, current, received())!)
  assert.equal(next.kind, 'sent')
  assert.deepEqual(await client(token, nextRequest('email', replacement, next, received())!), {kind: 'changed'})
  await assert.rejects(client(token, {action: 'status'}), {code: 'UNAUTHORIZED'})
  assert.equal(matchGuardian(f.store, replacement, code)?.account, 'p')
})
