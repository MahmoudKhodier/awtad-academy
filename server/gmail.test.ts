import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempDisposableSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { setImmediate as nextTurn } from 'node:timers/promises'
import { apiFor } from '../src/core/client.ts'
import { consentPort, listenForConsent, simulate, webClient } from '../tools/google/flow.ts'
import { setGuardianEmail } from './email.ts'
import { configuredMail } from './gmail.ts'
import { gmailScope, type GoogleFetch } from './gmailOAuth.ts'
import { createApi } from './http.ts'
import { configuredPush } from './pushProviders.ts'
import { Store } from './store.ts'

const client = {client_id:'123-offline.apps.googleusercontent.com', client_secret:'synthetic-client-secret'}
const sender = 'sender@example.test'
const to = 'guardian+qa@example.test'
const data = {...client, sender, refresh_token:'synthetic-refresh-token'}
const token = {token_type:'Bearer',access_token:'synthetic-access-token', expires_in:3600,scope:gmailScope}
const code = {to, otp:'000123',expiresInSeconds:300}
const tokenUrl = 'https://oauth2.googleapis.com/token'
const sendUrl = 'https://gmail.googleapis.com/gmail/v1/users/sender%40example.test/messages/send'

function fixtures(t: TestContext) {
  const dir = mkdtempDisposableSync(join(tmpdir(),'awtad-gmail-'))
  t.after(() => dir.remove())
  function file(name: string, content: string) {
    const path = join(dir.path,name)
    writeFileSync(path,content,{flag:'wx',mode:0o600})
    return path
  }
  const env = {AWTAD_MAIL_PROVIDER:'gmail',AWTAD_EMAIL_LOGIN:'1',
    AWTAD_GMAIL_CREDENTIALS_FILE:file('credentials.json',JSON.stringify(data))}
  return {env,file}
}

function decode(options: RequestInit) {
  const {raw} = JSON.parse(String(options.body))
  assert.match(raw,/^[\w-]+$/)
  const [headers,content] = Buffer.from(raw,'base64url').toString().split('\r\n\r\n')
  const words = headers.matchAll(/=\?UTF-8\?B\?([^?]+)\?=/g)
  const subject = Array.from(words,([,word]) => Buffer.from(word,'base64').toString()).join('')
  assert.ok(content.split('\r\n').every(line => line.length <= 76))
  return {headers,subject,text:Buffer.from(content,'base64').toString()}
}

test('disabled defaults, legacy provider and explicit Gmail selection cannot overlap', t => {
  const {env,file} = fixtures(t)
  assert.equal(configuredMail({}).mailer,undefined)
  assert.deepEqual(configuredMail({AWTAD_MAIL_PROVIDER:'gmail'}),{})
  const legacy = {AWTAD_EMAIL_LOGIN:'1', AWTAD_EMAIL_KEY_FILE:file('key','synthetic-gateway-key'),
    AWTAD_EMAIL_URL:'https://gateway.example.test'}
  assert.equal(typeof configuredMail(legacy).mailer,'function')
  for (const settings of [{...env,...legacy}, {...env,AWTAD_REMINDER_URL:'https://mail.example.test'},
    {...env,AWTAD_MAIL_PROVIDER:'generic'}, {...env,AWTAD_MAIL_PROVIDER:'unknown'},
    {...env,AWTAD_GOOGLE_CLIENT_ID:client.client_id}, {...env,AWTAD_GMAIL_CREDENTIALS_FILE:'relative'},
    {...env,AWTAD_GMAIL_CREDENTIALS_FILE:file('bad','{"sensitive":')},
    {...env,AWTAD_GMAIL_CREDENTIALS_FILE:file('invalid',JSON.stringify({...data,sender:'x\r\nBcc: a@b.test'}))}]) {
    assert.throws(() => configuredMail(settings),{code:'INVALID'})
  }
  assert.equal(configuredMail(env).reminder,undefined)
  assert.equal(configuredMail({...env,AWTAD_EMAIL_LOGIN:'0',AWTAD_REMINDER_EMAIL:'1'}).mailer,undefined)
})

test('shared refresh, fixed TLS requests, mailbox binding, bilingual codes and opt-in reminders', async t => {
  const {env,file} = fixtures(t)
  const settings = {...env, AWTAD_REMINDER_EMAIL:'1', AWTAD_REMINDER_EMAILS_FILE:file('teachers',JSON.stringify([['t1',to]]))}
  let now = 0, refreshes = 0
  const sent: ReturnType<typeof decode>[] = []
  const request: GoogleFetch = async (url,options) => {
    assert.equal(options.method,'POST')
    assert.equal(options.redirect,'error')
    assert.ok(options.signal)
    const headers = new Headers(options.headers)
    if (url === tokenUrl) {
      refreshes++
      assert.equal(headers.get('Content-Type'),'application/x-www-form-urlencoded')
      assert.deepEqual(Object.fromEntries(new URLSearchParams(String(options.body))),
        {...client,grant_type:'refresh_token',refresh_token:data.refresh_token})
      return Response.json(token)
    }
    assert.equal(url,sendUrl)
    assert.equal(headers.get('Authorization'),'Bearer ' + token.access_token)
    assert.deepEqual(Object.keys(JSON.parse(String(options.body))),['raw'])
    sent.push(decode(options))
    return Response.json({id:'accepted'})
  }
  const mail = configuredMail(settings,request,() => now)
  const reminder = configuredPush(settings,mail.reminder)!.reminder!
  const message = {to:reminder.addresses.get('t1')!,subject:'أوتاد',text:'راجع تقارير اليوم.',idempotencyKey:'job-one'}
  await Promise.all([mail.mailer!(code),reminder.send(message)])
  assert.equal(refreshes,1)
  for (const purpose of ['signup','sibling','change-current','change-new'] as const) {
    await mail.mailer!({...code,purpose})
  }
  assert.equal(refreshes,1)
  assert.equal(new Set(sent.map(m => m.subject)).size,6)
  for (const m of sent) {
    assert.ok(m.headers.includes('From: Awtad Academy <' + sender + '>\r\nTo: ' + to + '\r\n'))
    assert.ok(!m.subject.includes(code.otp) && !m.subject.includes('�'))
    if (m.subject !== message.subject) {
      assert.ok(m.text.includes('رمز التحقق') && m.text.includes(code.otp) && m.text.includes('300 seconds'))
    }
  }
  now = 3540000
  await reminder.send(message)
  assert.equal(refreshes,2)
  const repeats = sent.filter(m => m.text === message.text)
  assert.equal(repeats.length,2)
  assert.equal(repeats[0].headers.match(/Message-ID: .+/)?.[0],repeats[1].headers.match(/Message-ID: .+/)?.[0])
})

test('invalid headers, malformed codes and unrecognized purposes fail before any network access', async t => {
  const {env} = fixtures(t)
  let calls = 0
  const mail = configuredMail({...env,AWTAD_REMINDER_EMAIL:'1'},async () => { calls++; throw Error() })
  for (const address of [to + ',second@example.test', to + '\r\nBcc: second@example.test','<a@b.test>','a..b@example.test']) {
    await assert.rejects(mail.mailer!({...code,to:address}))
  }
  await assert.rejects(mail.reminder!({to,subject:'A\r\nTo: other',text:'test',idempotencyKey:'1'}))
  await assert.rejects(mail.mailer!({...code,otp:'123'}))
  await assert.rejects(mail.mailer!({...code,expiresInSeconds:0}))
  await assert.rejects(mail.mailer!({...code,purpose:'unknown' as never}))
  assert.equal(calls,0)
})

test('unexpected grants, denials and provider errors stay private with no implicit retry', async t => {
  const {env} = fixtures(t)
  let attempts = 0, sends = 0
  const responses = [
    () => Response.json({...token,scope:gmailScope + ' extra'}),
    () => Response.json({...token,expires_in:0}),
    () => Response.json({error:to},{status:400}),
    () => new Response(to,{status:302}),
    () => { throw Error(data.refresh_token) },
  ]
  const mail = configuredMail(env,async url => {
    if (url === tokenUrl) {
      attempts++
      return responses.shift()?.() ?? Response.json(token)
    }
    sends++
    if (sends === 1) return Response.json({error:to},{status:403})
    if (sends === 2) throw Error(token.access_token)
    if (sends === 3) return Response.json({})
    return Response.json({id:'ok'})
  })
  for (let i=0;i<5;i++) await assert.rejects(mail.mailer!(code),{message:'Google authorization unavailable.'})
  assert.equal(sends,0)
  for (let i=0;i<3;i++) await assert.rejects(mail.mailer!(code),{message:'Gmail delivery unavailable.'})
  assert.equal(sends,3)
  await mail.mailer!(code)
  assert.equal(attempts,9)
})

test('loopback consent uses one-time state, PKCE, exact redirect and minimal send-only scope', async t => {
  const uri = 'http://127.0.0.1:' + consentPort + '/oauth2callback'
  assert.deepEqual(webClient({web:{...client,redirect_uris:[uri]}}),client)
  assert.throws(() => webClient({web:{...client,redirect_uris:[uri + '/']}}))
  let calls = 0, challenge = '', redirect = ''
  const saved: unknown[] = []
  const session = await listenForConsent(client,sender,value => saved.push(value),async (url,options) => {
    calls++
    assert.equal(url,tokenUrl)
    const form = new URLSearchParams(String(options.body))
    assert.equal(form.get('grant_type'),'authorization_code')
    assert.equal(form.get('redirect_uri'),redirect)
    assert.equal(form.get('code'),'synthetic')
    assert.equal(createHash('sha256').update(form.get('code_verifier')!).digest('base64url'),challenge)
    return Response.json({...token,refresh_token:data.refresh_token})
  },0)
  t.after(session.cancel)
  const local = (input: string) => fetch(input,{redirect:'manual',signal:AbortSignal.timeout(3000)})
  const auth = new URL((await local(session.start)).headers.get('location')!)
  assert.equal(auth.origin + auth.pathname,'https://accounts.google.com/o/oauth2/v2/auth')
  assert.ok(!auth.href.includes(client.client_secret) && !auth.searchParams.has('login_hint'))
  assert.equal(auth.searchParams.get('scope'),gmailScope)
  assert.equal(auth.searchParams.get('access_type'),'offline')
  assert.equal(auth.searchParams.get('code_challenge_method'),'S256')
  challenge = auth.searchParams.get('code_challenge')!
  redirect = auth.searchParams.get('redirect_uri')!
  assert.equal(redirect,new URL('/oauth2callback',session.start).href)
  const query = '?code=synthetic&state=' + auth.searchParams.get('state')
  assert.equal((await local(redirect + '?state=wrong&code=synthetic')).status,400)
  assert.equal((await local(redirect + query + '&state=wrong')).status,400)
  assert.equal(calls,0)
  assert.equal((await local(redirect + query)).status,303)
  assert.equal((await local(redirect + query)).status,400)
  assert.equal(calls,1)
  assert.deepEqual(saved,[data])
  await local(new URL('/result',session.start).href)
  assert.equal(await session.finished,true)
})

test('consent cancellation or missing refresh token cannot produce credentials', async t => {
  await simulate()
  for (const field of ['error=access_denied','code=synthetic']) {
    let saved = false
    const session = await listenForConsent(client,sender,() => {saved = true},async () => Response.json(token),0)
    t.after(session.cancel)
    const response = await fetch(session.start,{redirect:'manual'})
    const params = new URL(response.headers.get('location')!).searchParams
    const url = new URL('/oauth2callback',session.start)
    url.search = field + '&state=' + params.get('state')
    await fetch(url,{redirect:'manual'})
    await fetch(new URL('/result',session.start),{redirect:'manual'})
    assert.equal(await session.finished,false)
    assert.equal(saved,false)
  }
})

test('synthetic API login reaches only a verified family and consumes its Gmail code once', async t => {
  const {env} = fixtures(t)
  const sent: string[] = []
  const {mailer} = configuredMail(env,async (url,options) => {
    if (url === tokenUrl) return Response.json(token)
    sent.push(decode(options).text)
    return Response.json({id:'accepted'})
  })
  const store = new Store(':memory:')
  store.db.exec("INSERT INTO accounts VALUES ('p1','parent','guardian','Parent','unused',1)")
  store.write({collection:'students',record:{id:'1',teacherId:'t1',name:'Student',nameEn:'Student',
    code:'STUDENT-1',email:to,activity:'online',level:'1',branch:''}})
  store.link('p1','1')
  const server = createApi(store,{mailer})
  t.after(async () => {
    await new Promise<void>(resolve => server.close(() => resolve()))
    store.close()
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const api = apiFor('http://127.0.0.1:' + address.port)
  assert.deepEqual(await api.health(),{ok:true,emailLogin:true})
  await api.requestEmail(to,'student-1')
  await nextTurn()
  assert.equal(sent.length,0)
  setGuardianEmail(store,'p1',to)
  store.db.exec('DELETE FROM limits')
  await api.requestEmail(to,'student-1')
  await nextTurn()
  assert.equal(sent.length,1)
  const otp = sent[0].match(/\r\n(\d{6})\r\n/)![1]
  const login = () => api.login({role:'parent',code:'student-1',email:to,otp,password:''})
  assert.equal((await login()).actor.id,'p1')
  await assert.rejects(login(),/UNAUTHORIZED/)
  const audit = JSON.stringify(store.db.prepare('SELECT action,actor,target FROM audit').all())
  assert.ok(![to,sender,otp,token.access_token,data.refresh_token].some(value => audit.includes(value)))
})
