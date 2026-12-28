import assert from 'node:assert/strict'
import { createECDH, randomBytes } from 'node:crypto'
import { mkdtempDisposableSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { configuredPush, destination } from './pushProviders.ts'

function web() {
  const key = createECDH('prime256v1')
  key.generateKeys()
  return {channel:'web' as const,endpoint:'https://fcm.googleapis.com/fcm/send/synthetic',
    keys:{p256dh:key.getPublicKey().toString('base64url'),auth:randomBytes(16).toString('base64url')}}
}

test('all providers default off, reject incomplete config and validate browser push destinations',() => {
  assert.equal(configuredPush({AWTAD_VAPID_PRIVATE_KEY_FILE:'x',AWTAD_EXPO_ACCESS_TOKEN_FILE:'x'}),undefined)
  for (const flag of ['AWTAD_WEB_PUSH','AWTAD_EXPO_PUSH','AWTAD_REMINDER_EMAIL'])
    assert.throws(() => configuredPush({[flag]:'1'}),/provider settings/)
  const valid = web()
  assert.deepEqual(destination(valid),valid)
  for (const endpoint of ['http://fcm.googleapis.com/fcm/send/abc','https://localhost/push',
    'https://fcm.googleapis.com:8888/fcm/send/test','https://fcm.googleapis.com@foo.example/test',
    'https://fcm.googleapis.com.example/fcm/send/test','https://fcm.googleapis.com/send',
    'https://updates.push.services.mozilla.com/wpush/test#fragment']) {
    assert.throws(() => destination({...valid,endpoint}))
  }
  assert.throws(() => destination({...valid,keys:{...valid.keys,auth:'bad'}}))
  assert.throws(() => destination({...valid,keys:{...valid.keys,p256dh:Buffer.alloc(65).toString('base64url')}}))
  assert.throws(() => destination({channel:'expo',token:'mailto:someone@example.test'}))
})

test('real Web Push encryption and VAPID request generation with a synthetic HTTPS responder',async t => {
  const dir = mkdtempDisposableSync(join(tmpdir(),'push-web-'))
  t.after(() => dir.remove())
  const key = createECDH('prime256v1')
  key.generateKeys()
  const path = join(dir.path,'vapid')
  writeFileSync(path,Buffer.from(key.getPrivateKey('hex').padStart(64,'0'),'hex').toString('base64url'),{flag:'wx'})
  const config = configuredPush({AWTAD_WEB_PUSH:'1',AWTAD_VAPID_SUBJECT:'mailto:operator@example.test',
    AWTAD_VAPID_PRIVATE_KEY_FILE:path})!
  assert.equal(config.web?.publicKey,key.getPublicKey().toString('base64url'))
  const target = web()
  let status = 201
  t.mock.method(globalThis,'fetch',async (url:string, options:RequestInit) => {
    assert.equal(url,target.endpoint)
    assert.equal(options.redirect,'error')
    const headers = new Headers(options.headers)
    assert.match(headers.get('authorization')!,/^vapid /)
    assert.equal(headers.get('content-encoding'),'aes128gcm')
    assert.equal(headers.get('ttl'),'60')
    const wire = Buffer.from(options.body as Uint8Array)
    assert.ok(wire.length>100 && !wire.includes('{"lang"'))
    return new Response(null,{status})
  })
  const send = () => config.web!.send(target,'en','synthetic')
  assert.equal(await send(),'accepted')
  status = 410
  assert.equal(await send(),'expired')
  status = 429
  assert.equal(await send(),'retry')
  status = 403
  assert.equal(await send(),'drop')
})

test('Expo request, ticket and permanent receipt errors, with no lesson or account data',async t => {
  const dir = mkdtempDisposableSync(join(tmpdir(),'push-expo-'))
  t.after(() => dir.remove())
  const path = join(dir.path,'key')
  writeFileSync(path,'synthetic-access-token',{flag:'wx'})
  const expo = configuredPush({AWTAD_EXPO_PUSH:'1',AWTAD_EXPO_ACCESS_TOKEN_FILE:path})!.expo!
  const token = 'ExpoPushToken[synthetic-device]'
  let receipt:unknown = {}
  t.mock.method(globalThis,'fetch',async (url:string, options:RequestInit) => {
    assert.equal(options.redirect,'error')
    const body = JSON.parse(String(options.body))
    if (url.endsWith('getReceipts')) {
      assert.deepEqual(body,{ids:['synthetic-ticket']})
      return Response.json({data:receipt})
    }
    assert.equal(url,'https://exp.host/--/api/v2/push/send')
    assert.deepEqual(body,{to:token,ttl:60,channelId:'awtad-updates',data:{awtadUpdate:1},
      title:'أوتاد',body:'افتح التطبيق للاطّلاع على الجديد.'})
    return Response.json({data:{status:'ok',id:'synthetic-ticket'}})
  })
  assert.deepEqual(await expo.send(token,'ar'),{ticket:'synthetic-ticket'})
  assert.equal(await expo.receipt('synthetic-ticket'),'retry')
  receipt = {'synthetic-ticket':{status:'error',details:{error:'DeviceNotRegistered'}}}
  assert.equal(await expo.receipt('synthetic-ticket'),'expired')
})

test('reminders require distinct verified addresses and explicit configuration',async t => {
  const dir = mkdtempDisposableSync(join(tmpdir(),'push-reminder-'))
  t.after(() => dir.remove())
  const path = join(dir.path,'verified')
  const env = {AWTAD_REMINDER_EMAIL:'1',AWTAD_REMINDER_EMAILS_FILE:path}
  const send = async () => {}
  writeFileSync(path,JSON.stringify([['t1','qa@example.test'],['t2','QA@example.test']]),{flag:'wx'})
  assert.throws(() => configuredPush(env,send))
  writeFileSync(path,JSON.stringify([['t1','qa@example.test']]))
  assert.throws(() => configuredPush(env))
  assert.throws(() => configuredPush({...env,AWTAD_REMINDER_TIME:'24:01'},send))
  const config = configuredPush(env,send)!.reminder!
  assert.equal(config.addresses.get('t1'),'qa@example.test')
  assert.equal(config.time,'23:45')
})
