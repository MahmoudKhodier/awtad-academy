import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdirSync, mkdtempDisposableSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { buildRegistration, emptyForm } from '../src/catalog/application.ts'
import { apiFor } from '../src/core/client.ts'
import { uid } from '../src/core/time.ts'
import { backupSchool, inspectBackup } from './backup.ts'
import { createApi } from './http.ts'
import { Store } from './store.ts'

function application() {
  const record = buildRegistration({...emptyForm(), name:'Test Child', guardian:'Test Guardian',
    phone:'+12025550123', age:'10', previous:'no', schedule:'ask', agreed:true}, 'onsite', 'join', (_, en) => en)
  assert.ok(record)
  return record
}

async function open(path = ':memory:') {
  const store = new Store(path)
  const server = createApi(store)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  return {
    store, ...apiFor('http://127.0.0.1:' + address.port),
    async [Symbol.asyncDispose]() {
      await new Promise<void>(resolve => server.close(() => resolve()))
      store.close()
    },
  }
}

test('concurrent and persisted retries return only the same server receipt, including after an office update', async t => {
  t.mock.timers.enable({apis:['Date'], now:new Date('2027-01-05T12:00:00Z')})
  const record = application()
  t.mock.timers.tick(1234)
  const received = new Date().toISOString()
  const root = join(import.meta.dirname, '..', '.work', 'v2')
  mkdirSync(root, {recursive:true})
  using dir = mkdtempDisposableSync(join(root, 'retry-'))
  const file = join(dir.path, 'school.sqlite'), backup = join(dir.path, 'backup.sqlite')
  const legacy = new Store(file, {create:true})
  try { legacy.db.exec('DROP TABLE registration_retries') }
  finally { legacy.close() }
  assert.equal(inspectBackup(file).version, 4)
  let receipt: {id:string}
  {
    await using api = await open(file)
    const {store} = api
    const [first, retry] = await Promise.all([api.register(record), api.register(record)])
    assert.deepEqual(Object.keys(first), ['id'])
    assert.notEqual(first.id, record.id)
    assert.deepEqual(retry, first)
    receipt = first
    const saved = {...record, id:first.id, createdAt:received}
    assert.deepEqual(store.read().registrations, [saved])
    assert.equal(store.revision(), 1)
    store.write({collection:'registrations', record:{...saved, status:'contacted', response:'Private note'}})
    store.bump()
    await backupSchool(store, backup)
  }
  const day = 24 * 60 * 60 * 1000
  t.mock.timers.tick(day - 1)
  for (const path of [file, backup]) {
    await using api = await open(path)
    const {store} = api
    const before = store.read()
    assert.equal(before.registrations[0].response, 'Private note')
    const {extra, ...fields} = record
    const reordered = {extra:Object.fromEntries(Object.entries(extra!).reverse()), ...fields}
    assert.deepEqual(await api.register(reordered), receipt)
    assert.deepEqual(store.read(), before)
    assert.equal(store.db.prepare("SELECT count(*) AS n FROM audit WHERE action='register'").get()?.n, 1)
  }
  t.mock.timers.tick(1)
  await using expired = await open(file)
  assert.equal(expired.store.db.prepare('SELECT 1 FROM registration_retries').get(), undefined)
  assert.notEqual((await expired.register(record)).id, receipt.id)
  assert.equal(expired.store.read().registrations.length, 2)
  assert.equal(expired.store.db.prepare('SELECT count(*) AS n FROM registration_retries').get()?.n, 1)
})

test('validation precedes retry matching and distinct submissions remain independent', async () => {
  await using api = await open()
  const record = application()
  const first = await api.register(record)
  for (const change of [{status:'contacted' as const}, {createdAt:'invalid'}, {age:0}])
    await assert.rejects(api.register({...record, ...change}), /INVALID/)
  assert.equal(api.store.revision(), 1)
  const legacy = {...record, id:'temporary'}
  const ids = new Set([first.id])
  for (const input of [
    {...record, id:uid('application')},
    {...record, createdAt:new Date(Date.parse(record.createdAt) + 1).toISOString()},
    {...record, extra:{...record.extra, Request:'Other'}},
    {...record, notes:'Changed'},
    legacy, legacy,
  ]) ids.add((await api.register(input)).id)
  assert.equal(ids.size, 7)
  await assert.rejects(api.register(record), /RATE_LIMIT/)
  assert.equal(api.store.revision(), 7)
  assert.equal(api.store.db.prepare('SELECT count(*) AS n FROM registration_retries').get()?.n, 5)
})

test('a failed receipt write rolls the record, revision and audit back together', async t => {
  await using api = await open()
  const {store} = api
  const record = application()
  store.db.exec(`CREATE TEMP TRIGGER reject_retry BEFORE INSERT ON registration_retries
    BEGIN SELECT RAISE(ABORT, 'simulated failure'); END`)
  t.mock.method(console, 'error', () => {})
  await assert.rejects(api.register(record), /INTERNAL/)
  assert.deepEqual(store.read().registrations, [])
  assert.equal(store.revision(), 0)
  assert.equal(store.db.prepare('SELECT 1 FROM audit').get(), undefined)
  store.db.exec('DROP TRIGGER reject_retry')
  const first = await api.register(record)
  assert.deepEqual(await api.register(record), first)
  assert.equal(store.revision(), 1)
})
