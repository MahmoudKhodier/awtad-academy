import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { dataFolder, startSchool } from './start.mjs'

function web(directory) {
  const dist = join(directory, 'dist')
  mkdirSync(join(dist, '_expo'), { recursive: true })
  writeFileSync(join(dist, 'index.html'), '<title>Awtad</title>')
  writeFileSync(join(dist, '_expo', 'app.js'), 'run()')
  writeFileSync(join(dist, '.env'), 'private')
  writeFileSync(join(dist, 'notes.txt'), 'private')
  writeFileSync(join(directory, 'secret.json'), '{}')
  return () => dist
}

test('one command serves the app and API, and offers a manager link until it is used', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'awtad-school-'))
  t.after(() => rmSync(directory, { recursive: true, force: true, maxRetries: 3 }))
  const lines = []
  const start = () => startSchool({ data: join(directory, 'data'), port: '0', login: '1000000001', name: 'Manager' }, { web: web(directory), log: line => lines.push(line) })
  let school = await start()
  try {
    const url = 'http://127.0.0.1:' + school.server.address().port
    const get = async (path, options) => { const r = await fetch(url + path, options); return [r.status, await r.text(), r.headers] }
    const [status, page, headers] = await get('/')
    assert.deepEqual([status, page, headers.get('cache-control')], [200, '<title>Awtad</title>', 'no-cache'])
    assert.match((await get('/_expo/app.js?v=1'))[2].get('cache-control'), /immutable/)
    for (const path of ['/.env', '/notes.txt', '/%2e%2e/secret.json', '/..%5csecret.json', '/%', '/_expo', '/missing.js']) assert.equal((await get(path))[0], 404, path)
    assert.equal((await get('/', { method: 'POST' }))[0], 405)
    assert.equal(JSON.parse((await get('/api/health'))[1]).ok, true)
    assert.equal((await get('/api/state'))[0], 401)
    const first = school.invite
    assert.equal(first.login, '01000000001')
    assert.ok(lines.join('\n').includes('/#activate/' + first.secret.slice(0, 4)))
    await school.stop()
    school = await start()
    assert.notEqual(school.invite.secret, first.secret)
    assert.equal(school.store.read().people.length, 1)
    const send = (path, body) => fetch('http://127.0.0.1:' + school.server.address().port + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    assert.equal((await send('/api/activate', { code: first.secret, password: 'blue river seven 77' })).status, 400)
    assert.equal((await send('/api/activate', { code: school.invite.secret, password: 'blue river seven 77' })).status, 200)
    await school.stop()
    school = await start()
    assert.equal(school.invite, undefined)
  } finally { await school.stop() }
  await assert.rejects(startSchool({ data: 'relative' }, { web: web(directory) }), /npm run school/)
  assert.equal(dataFolder({ LOCALAPPDATA: 'C:\\Local' }, 'win32').replaceAll('\\', '/'), 'C:/Local/AwtadSchool')
})
