import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test, type TestContext } from 'node:test'
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWTPayload } from 'jose'
import { apiFor } from '../src/core/client.ts'
import { setEnabled, unlink } from './auth.ts'
import { setGuardianEmail } from './email.ts'
import { configuredGoogle, GoogleLogin, type GoogleProvider } from './google.ts'
import { createApi } from './http.ts'
import { Store } from './store.ts'

const origin = 'https://school.example'
const otherOrigin = 'https://second.example'
const clientId = '123-offline.apps.googleusercontent.com'
const email = 'guardian@example.test'
const code = 'student-1'
const unauthorized = {code:'UNAUTHORIZED'}

// Ephemeral testing provider. The actual jose verifier only knows its public key.
async function syntheticProvider() {
  const {privateKey, publicKey} = await generateKeyPair('RS256')
  const keys = createLocalJWKSet({keys:[{...await exportJWK(publicKey), kid:'test'}]})
  const sign = (nonce: string, override: JWTPayload = {}) => {
    const now = Math.floor(Date.now() / 1000)
    return new SignJWT({
      iss:'https://accounts.google.com', sub:'synthetic', aud:clientId, azp:clientId,
      iat:now, exp:now + 3600, nonce, email, email_verified:true, hd:'example.test', ...override,
    }).setProtectedHeader({alg:'RS256', kid:'test'}).sign(privateKey)
  }
  return {google:{clientId, keys}, sign}
}

function fixture(t: TestContext) {
  const store = new Store(':memory:')
  t.after(() => store.close())
  // No passwords or expensive password provisioning needed for these isolated rows.
  store.db.exec("INSERT INTO accounts VALUES ('p1','parent','guardian','Parent','unused',1)")
  for (const id of ['1','2','3']) {
    store.write({collection:'students', record:{
      id, teacherId:'t1', name:'Student', nameEn:'Student', code:'STUDENT-' + id,
      email, activity:'online', level:'1', branch:'',
    }})
    if (id !== '3') store.link('p1',id)
  }
  return store
}

async function listen(t: TestContext, store: Store, origins: string[], google?: GoogleProvider) {
  const server = createApi(store, {origins, google})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())))
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  return 'http://127.0.0.1:' + address.port
}

test('opt-in requires the flag, one client ID and an allowed web origin', async t => {
  assert.equal(configuredGoogle({}),undefined)
  assert.equal(configuredGoogle({AWTAD_GOOGLE_CLIENT_ID:clientId}),undefined)
  assert.equal(configuredGoogle({AWTAD_GOOGLE_LOGIN:'1'}),undefined)
  const config = {AWTAD_GOOGLE_LOGIN:'1', AWTAD_GOOGLE_CLIENT_ID:clientId}
  assert.throws(() => configuredGoogle({...config, AWTAD_GOOGLE_CLIENT_ID:clientId + ',other'}),{code:'INVALID'})
  assert.equal(configuredGoogle(config)?.clientId,clientId) // constructing the resolver performs no I/O
  const store = fixture(t)
  const off = apiFor(await listen(t, store, [origin]))
  const noOrigins = apiFor(await listen(t, store, [], {clientId,keys:async () => assert.fail()}))
  for (const api of [off,noOrigins]) {
    assert.deepEqual(await api.health(),{ok:true,emailLogin:false})
    await assert.rejects(api.googleChallenge(code), /UNAUTHORIZED/)
    await assert.rejects(api.googleVerify('unused','unused'), /UNAUTHORIZED/)
  }
})

test('Google web client and API issue a scoped session only for an enabled linked guardian', async t => {
  const store = fixture(t)
  const {google, sign} = await syntheticProvider()
  const url = await listen(t, store, [origin,otherOrigin], google)
  // Node fetch supplies no Origin. Model the web client's header without a browser.
  const request = globalThis.fetch
  let webOrigin = ''
  t.mock.method(globalThis,'fetch',(input: string, init: RequestInit) => {
    assert.equal(new URL(input).origin,url)
    const headers = new Headers(init.headers)
    if (webOrigin) headers.set('Origin',webOrigin)
    return request(input,{...init,headers})
  })
  const api = apiFor(url)
  assert.deepEqual(await api.health(),{ok:true,emailLogin:false,googleLogin:true})
  await assert.rejects(api.googleChallenge(code), /FORBIDDEN/)
  webOrigin = 'https://unknown.example'
  await assert.rejects(api.googleChallenge(code), /FORBIDDEN/)
  webOrigin = origin
  await assert.rejects(api.googleChallenge(''), /INVALID/)
  const prepare = async (student = code, claims?: JWTPayload) => {
    const response = await api.googleChallenge(student)
    assert.equal(response.clientId,clientId)
    assert.deepEqual(Object.keys(response).sort(),['challenge','clientId','nonce'])
    assert.ok(response.nonce !== response.challenge)
    const credential = await sign(response.nonce, claims)
    return {credential, submit:() => api.googleVerify(response.challenge,credential)}
  }
  const reject = async (student = code, claims?: JWTPayload) => {
    const pending = await prepare(student,claims)
    await assert.rejects(pending.submit(), /UNAUTHORIZED/)
  }
  await reject() // only student records contain the address
  setGuardianEmail(store,'p1',email)
  await reject('guardian')
  await reject('student-3')
  await reject(code,{email:'other@example.test'})
  const success = await prepare('  STUDENT-1  ',{email:email.toUpperCase()})
  webOrigin = otherOrigin
  await assert.rejects(success.submit(),/UNAUTHORIZED/)
  webOrigin = origin
  const session = await success.submit()
  assert.equal(session.actor.id,'p1')
  assert.equal(session.actor.role,'parent')
  assert.deepEqual(session.actor.studentIds,['1','2'])
  assert.deepEqual(session.data.students.map(row => row.id),['1','2'])
  assert.ok(!JSON.stringify(session).includes(success.credential))
  assert.equal((await api.state(session.token)).actor.id,'p1')
  await assert.rejects(success.submit(), /UNAUTHORIZED/)
  const fresh = await api.googleChallenge(code)
  await assert.rejects(api.googleVerify(fresh.challenge,success.credential), /UNAUTHORIZED/)
  await assert.rejects(api.googleVerify(fresh.challenge,await sign(fresh.nonce)), /UNAUTHORIZED/)
  const pending = await prepare()
  setEnabled(store,'p1',false)
  await assert.rejects(pending.submit(), /UNAUTHORIZED/)
  await assert.rejects(api.state(session.token), /UNAUTHORIZED/)
  setEnabled(store,'p1',true)
  const revoked = await prepare()
  setGuardianEmail(store,'p1')
  await assert.rejects(revoked.submit(), /UNAUTHORIZED/)
  setGuardianEmail(store,'p1',email)
  const unlinked = await prepare()
  unlink(store,'p1','1')
  await assert.rejects(unlinked.submit(), /UNAUTHORIZED/)
  const sibling = await prepare('student-2')
  const result = await sibling.submit()
  assert.deepEqual(result.actor.studentIds,['2'])
  const audit = JSON.stringify(store.db.prepare('SELECT * FROM audit').all())
  assert.ok(audit.includes('google.invalid') && audit.includes('google.login'))
  const stored = audit + JSON.stringify(store.db.prepare('SELECT * FROM sessions').all()) +
    JSON.stringify(store.db.prepare('SELECT * FROM limits').all())
  assert.ok(![email, success.credential, session.token, sibling.credential, result.token].some(value => stored.includes(value)))
  await api.logout(result.token)
  await assert.rejects(api.state(result.token), /UNAUTHORIZED/)
})

test('Google guardian sign-in matches mixed student digits and rejects a legacy duplicate', async t => {
  const store = fixture(t)
  const {google,sign} = await syntheticProvider()
  const service = new GoogleLogin(store,google)
  setGuardianEmail(store,'p1',email)
  const first = store.read().students.find(s => s.id === '1')!
  store.write({collection:'students',record:{...first,code:'STUDENT-٠۰١'}})
  async function enter(code: string) {
    const {challenge,nonce} = service.challenge({code},'synthetic',origin)
    return service.verify({challenge,credential:await sign(nonce)},'synthetic',origin)
  }
  assert.equal((await enter('student-001')).actor.id,'p1')
  store.write({collection:'students',record:{...first,id:'another',code:'student-001'}})
  await assert.rejects(enter('STUDENT-٠۰١'),unauthorized)
})

test('the signed identity must be fresh, authoritative, correctly issued and bound to this one audience and nonce', async t => {
  const store = fixture(t)
  setGuardianEmail(store,'p1',email)
  const {google,sign} = await syntheticProvider()
  const login = new GoogleLogin(store,google)
  const client = 'synthetic'
  const begin = () => login.challenge({code},client,origin)
  const now = Math.floor(Date.now() / 1000)
  const wrong = [
    {iss:'https://other.example'}, {aud:'other'}, {aud:[clientId,'other']}, {azp:'other'},
    {sub:''}, {email:undefined}, {email_verified:false}, {email_verified:'true'}, {email_verified:undefined},
    {hd:undefined}, {nonce:undefined}, {nonce:'different'}, {exp:now - 1}, {exp:undefined},
    {iat:now - 3600}, {iat:now + 1800}, {iat:undefined}, {nbf:now + 1800},
  ]
  for (const override of wrong) {
    const {nonce, challenge} = begin()
    const credential = await sign(nonce, override)
    await assert.rejects(login.verify({challenge,credential},client,origin),unauthorized)
  }
  const unrelated = await syntheticProvider()
  const foreign = begin()
  await assert.rejects(login.verify({challenge:foreign.challenge,credential:await unrelated.sign(foreign.nonce)},client,origin),unauthorized)
  const invalid = begin()
  await assert.rejects(login.verify({challenge:invalid.challenge,credential:'invalid'},client,origin),unauthorized)
  assert.equal(store.db.prepare('SELECT count(*) AS n FROM sessions').get()!.n,0)

  const gmail = 'synthetic-guardian-only@gmail.com'
  setGuardianEmail(store,'p1',gmail)
  const {nonce,challenge} = begin()
  const credential = await sign(nonce,{iss:'accounts.google.com',email:gmail,hd:undefined,azp:undefined})
  const session = await login.verify({challenge,credential},client,origin)
  assert.equal(session.actor.id,'p1')
})

test('consume before verification, recheck links and expiry afterwards, and limit attempts', async t => {
  const store = fixture(t)
  setGuardianEmail(store,'p1',email)
  const {google, sign} = await syntheticProvider()
  const client = 'synthetic'
  let clock = Date.now()
  let release = Promise.withResolvers<void>()
  const login = new GoogleLogin(store, {clientId,keys:async (...args) => {
    await release.promise
    return google.keys(...args)
  }}, () => clock)
  const begin = () => login.challenge({code},client,origin)
  const first = begin()
  const input = {challenge:first.challenge, credential:await sign(first.nonce)}
  const pending = login.verify(input,client,origin)
  await assert.rejects(login.verify(input,client,origin),unauthorized)
  unlink(store,'p1','1')
  release.resolve()
  await assert.rejects(pending,unauthorized)
  store.link('p1','1')

  release = Promise.withResolvers<void>()
  const second = begin()
  const expired = begin()
  const slow = login.verify({challenge:second.challenge,credential:await sign(second.nonce)},client,origin)
  clock += 300_000
  release.resolve()
  await assert.rejects(slow,unauthorized)
  await assert.rejects(login.verify({challenge:expired.challenge,credential:await sign(expired.nonce)},client,origin),unauthorized)
  for (let i=3; i<30; i++) begin()
  assert.throws(begin,{code:'RATE_LIMIT'})
  assert.equal(store.db.prepare('SELECT count(*) AS n FROM sessions').get()!.n,0)
})
