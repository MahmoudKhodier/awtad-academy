import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { authenticate, login } from './auth.ts'
import { Store } from './store.ts'
import { secret } from './testing.ts'

test('provisioning CLI hides credentials, persists state and invalidates sessions after disable', async () => {
  // Path is always a fresh private directory within server/. Never consult the system database setting.
  const dir = mkdtempSync(resolve('server', 'cli-test-'))
  const path = join(dir,'synthetic.sqlite')
  const password = secret()
  const email = 'verified@example.test'
  const admin = (args: string[], input = '', status = 0) => {
    const p = spawnSync(process.execPath, ['--import','tsx','server/admin.ts',...args], {
      env: {...process.env, AWTAD_DB:path}, input, encoding:'utf8', windowsHide:true, timeout:30000,
    })
    assert.ok(!p.stdout.includes(password) && !p.stderr.includes(password))
    assert.ok(!p.stdout.includes(email) && !p.stderr.includes(email))
    assert.equal(p.status, status)
  }
  let store: Store | undefined
  try {
    const provision = ['provision','manager','m1','MANAGER-TEST','Test Manager']
    admin(provision,'short',1)
    admin(provision,password + '\n')
    admin(provision,secret(),1)
    store = new Store(path)
    assert.equal(store.read().students.length, 0)
    assert.equal(store.read().people.length, 1)
    const {token} = await login(store,{role:'manager',code:'manager-test',password},'127.0.0.1')
    const auth = 'Bearer ' + token
    store.close()
    store = new Store(path)
    assert.equal(authenticate(store,auth).actor.id,'m1')
    const backupPath = join(dir,'copy.sqlite')
    admin(['backup',backupPath])
    const copy = new Store(backupPath)
    try {
      assert.deepEqual(copy.read(), store.read())
      assert.throws(() => authenticate(copy,auth),{code:'UNAUTHORIZED'})
    } finally { copy.close() }
    admin(['backup',backupPath], '', 1)
    assert.equal(authenticate(store,auth).actor.id,'m1')
    admin(['disable','m1'])
    assert.throws(() => authenticate(store!,auth),{code:'UNAUTHORIZED'})
    admin(['enable','m1'])
    assert.throws(() => authenticate(store!,auth),{code:'UNAUTHORIZED'})
    const events = store.db.prepare('SELECT action FROM audit ORDER BY seq').all().map(r => r.action)
    assert.deepEqual(events,['admin.create','admin.create','login','admin.backup','admin.disable','admin.enable'])
    admin(['email','m1'],email,1)
    store.write({collection:'students', record:{id:'child',teacherId:'t1',name:'Student',nameEn:'',code:'TEST-CHILD',
      activity:'online',email:'',level:'',branch:''}})
    admin(['provision','parent','p1','guardian','Test','child'],secret())
    admin(['email','p1'],email)
    assert.equal(store.db.prepare('SELECT count(*) AS n FROM guardian_emails').get()!.n,1)
    admin(['remove-email','p1'])
    assert.equal(store.db.prepare('SELECT count(*) AS n FROM guardian_emails').get()!.n,0)
  } finally {
    store?.close()
    assert.equal(dirname(dir), resolve('server'))
    rmSync(dir,{recursive:true,force:true,maxRetries:3})
  }
})
