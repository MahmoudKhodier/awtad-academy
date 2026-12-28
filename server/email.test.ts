import { test } from 'node:test'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import { setImmediate as nextTurn } from 'node:timers/promises'
import { createSeed } from '../src/core/seed.ts'
import { apiFor } from '../src/core/client.ts'
import { configuredMailer, setGuardianEmail } from './email.ts'
import { startSandbox } from './testing.ts'
import { unlink } from './auth.ts'

test('mail delivery is off by default and invalid provider configuration cannot enable it', () => {
  assert.equal(configuredMailer({}), undefined)
  assert.equal(configuredMailer({AWTAD_EMAIL_LOGIN:'0'}), undefined)
  for (const endpoint of ['http://mail.example/', 'https://user:pass@mail.example/', 'https://mail.example/?debug=yes']) {
    assert.throws(() => configuredMailer({AWTAD_EMAIL_LOGIN:'1', AWTAD_EMAIL_URL:endpoint,
      AWTAD_EMAIL_KEY_FILE:resolve('server','missing-synthetic-key')}),{code:'INVALID'})
  }
})

test('opt-in email login through client, isolated mailer and verified relationship only', async () => {
  const delivery: {to: string, otp: string}[] = []
  let unavailable = false
  const seed = createSeed()
  const app = await startSandbox(seed, [], async ({to,otp,expiresInSeconds}) => {
    assert.equal(expiresInSeconds,300)
    delivery.push({to,otp})
    if (unavailable) throw new Error('Synthetic service outage')
  })
  const {store} = app
  const email = 'verified@example.test'
  const linked = seed.students.find(s => s.id === 's1')!
  const sibling = seed.students.find(s => s.id === 's2')!
  const other = seed.students.find(s => s.id === 's3')!
  const api = apiFor(app.url)
  const request = async (to = email, code = linked.code) => {
    assert.deepEqual(await api.requestEmail(to,code),{ok:true})
    await nextTurn()
  }
  const verify = (otp: string, code = linked.code) => api.login({role:'parent',code,email,otp,password:''})
  const fail = (otp: string, code?: string) => assert.rejects(verify(otp,code), /UNAUTHORIZED/)
  const another = async () => {
    // Isolate each scenario without waiting for real time. No production test routes.
    store.db.exec('DELETE FROM limits')
    const count = delivery.length
    await request()
    assert.equal(delivery.length,count + 1)
    return delivery.at(-1)!.otp
  }
  try {
    assert.deepEqual(await api.health(),{ok:true,emailLogin:true})
    await request(linked.email)
    assert.equal(delivery.length,0)
    assert.throws(() => setGuardianEmail(store,'t1',email))
    setGuardianEmail(store,'p1',email)
    await request('unknown@example.test')
    await request(email,other.code)
    assert.equal(delivery.length,0)
    const otp = await another()
    assert.ok(/^\d{6}$/.test(otp) && delivery[0].to === email)
    await request(email.toUpperCase(),sibling.code)
    assert.equal(delivery.length,1)
    assert.ok(!JSON.stringify(store.db.prepare('SELECT * FROM email_challenges').all()).includes('"' + otp + '"'))
    await fail(otp,sibling.code)
    const {actor,token} = await verify(otp)
    assert.equal(actor.role,'parent')
    assert.deepEqual(actor.studentIds,['s1','s2'])
    assert.equal((await api.state(token)).actor.id,'p1')
    await fail(otp)
    await api.logout(token)
    await assert.rejects(api.state(token),/UNAUTHORIZED/)

    const expired = await another()
    store.db.exec('UPDATE email_challenges SET expires=0')
    await fail(expired)
    const locked = await another()
    const incorrect = String((Number(locked) + 1) % 1000000).padStart(6,'0')
    for (let i=0; i<5; i++) await fail(incorrect)
    await fail(locked)
    unavailable = true
    const undelivered = await another()
    await fail(undelivered)
    unavailable = false
    const revoked = await another()
    setGuardianEmail(store,'p1')
    await fail(revoked)
    setGuardianEmail(store,'p1',email)
    const unlinked = await another()
    unlink(store,'p1','s1')
    await fail(unlinked)
    const audit = JSON.stringify(store.db.prepare('SELECT action,actor,collection,target FROM audit').all())
    assert.ok(audit.includes('email.failed') && !audit.includes(email) && !delivery.some(d => audit.includes(d.otp)))
    const result = await api.login({...app.credentials.get('p1')!,role:'parent'})
    assert.deepEqual(result.actor.studentIds,['s2'])
  } finally {
    await app.close()
  }
})
