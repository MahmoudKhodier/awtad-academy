import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { mkdtempSync, closeSync, openSync, rmSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { apiFor } from '../src/core/client.ts'
import { Store } from './store.ts'

test('service entry point starts on loopback with email disabled on a private disposable database', async () => {
  const probe = createServer()
  probe.listen(0,'127.0.0.1')
  await once(probe,'listening')
  const address = probe.address()
  assert.ok(address && typeof address === 'object')
  await new Promise<void>(done => probe.close(() => done()))
  const dir = mkdtempSync(resolve('server','runtime-test-'))
  const db = resolve(dir,'empty.sqlite')
  new Store(db, {create:true}).close()
  const log = openSync(resolve(dir,'run.log'),'wx')
  // Never pass through operator config (including branch scoping or credentials).
  const baseEnv = Object.fromEntries(Object.entries(process.env).filter(([key])=>!key.toUpperCase().startsWith('AWTAD_')))
  const service = spawn(process.execPath, ['--import','tsx','server/index.ts'], {
    env: {...baseEnv, AWTAD_DB: db, AWTAD_PORT:String(address.port), AWTAD_TRUST_PROXY:'0',
      AWTAD_EMAIL_LOGIN:'0', AWTAD_GOOGLE_LOGIN:'0', AWTAD_ORIGINS:'https://school.example'},
    windowsHide:true,stdio:['ignore',log,log],
  })
  const exit = once(service,'exit')
  try {
    const api = apiFor('http://127.0.0.1:' + address.port)
    let health
    for (let i=0; i<100 && service.exitCode === null; i++) {
      try {
        health = await api.health()
        break
      } catch { await delay(100) }
    }
    assert.deepEqual(health,{ok:true,emailLogin:false})
  } finally {
    if (service.exitCode === null) service.kill()
    await exit
    closeSync(log)
    assert.equal(dirname(dir),resolve('server'))
    rmSync(dir,{recursive:true,force:true,maxRetries:3})
  }
})
