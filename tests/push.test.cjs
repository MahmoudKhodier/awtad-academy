const assert = require('node:assert/strict')
const test = require('node:test')
const {readFileSync} = require('node:fs')
const {runInNewContext} = require('node:vm')
const {join} = require('node:path')
const {pushFor, subscribe, unsubscribe, clearPushDevice} = require('../src/push/client.ts')
const device = require('../src/push/device.ts')

const scope = 'https://app.example.test/academy/'
const proof = 'x'.repeat(43)
const status = {enabled:false,proof,webKey:Buffer.alloc(65,4).toString('base64url')}

function fixture(t) {
  const events = [], storage = new Map()
  const localStorage = {getItem:key=>storage.get(key)??null, setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}
  const notification = {permission:'default',async requestPermission(){
    events.push('permission')
    return this.permission='granted'
  }}
  const manager = {
    async getSubscription(){ return this.subscription },
    async subscribe(options) {
      assert.equal(options.userVisibleOnly,true)
      assert.equal(options.applicationServerKey.length,65)
      events.push('subscribe')
      return this.subscription={
        endpoint:'https://fcm.googleapis.com/fcm/send/private', options,
        toJSON:()=>({keys:{p256dh:'public',auth:'private'}}),
        async unsubscribe(){events.push('unsubscribe'); manager.subscription=null;return true},
      }
    },
  }
  const worker = {scope,active:{scriptURL:scope+'awtad-sw.js'},pushManager:manager,
    getNotifications:async()=>[{tag:'awtad-update',close:()=>events.push('dismiss')}]}
  const globals = {
    location:{href:scope+'index.html'},Notification:notification,window:{isSecureContext:true,localStorage,
      Notification:notification,PushManager:manager},
    navigator:{serviceWorker:{getRegistration:async url=>{assert.equal(url,scope);return worker}}},
  }
  for (const [name,value] of Object.entries(globals)) {
    const prior = Object.getOwnPropertyDescriptor(globalThis,name)
    Object.defineProperty(globalThis,name,{value,configurable:true})
    t.after(()=>{ if(prior) Object.defineProperty(globalThis,name,prior);else delete globalThis[name] })
  }
  const calls = []
  const api = pushFor(async (path,input,token)=>{
    assert.equal(path,'push')
    calls.push({input,token})
    return {enabled:input.action==='subscribe'}
  })
  return {events,storage,calls,api,worker,notification,request:input=>api('session',input)}
}

test('only a button starts enrolment and a browser stores one opaque revocation proof',async t=>{
  const {request,calls,storage,events,worker} = fixture(t)
  assert.equal(await device.available(),true)
  assert.deepEqual(events,[])
  const operation = subscribe(request,status,'en')
  assert.deepEqual(events,['permission'])
  assert.equal((await operation).enabled,true)
  assert.deepEqual([...storage.values()],[proof])
  assert.equal(calls[0].token,'session')
  assert.equal(calls[0].input.destination.channel,'web')
  assert.equal(await device.enabled(),true)
  await assert.rejects(unsubscribe(async()=>{throw Error('offline')}))
  assert.equal(await device.readProof(),proof)
  await unsubscribe(request)
  assert.equal(storage.size,0)
  assert.deepEqual(events,['permission','subscribe','dismiss','unsubscribe'])
  worker.active.scriptURL=scope+'another-app.js'
  assert.equal(await device.available(),false)
  await device.disableDevice()
  assert.equal(events.length,4)
})

test('fresh login and logout release stale browser bindings, without storing sign-in or account data',async t=>{
  const {api,request,calls,storage,events} = fixture(t)
  await clearPushDevice(api)
  assert.equal(calls.length,0)
  await subscribe(request,status,'ar')
  await clearPushDevice(async()=>{throw Error('offline')})
  assert.equal(storage.size,1)
  assert.equal(events.at(-1),'unsubscribe')
  await clearPushDevice(api)
  assert.deepEqual(calls.at(-1),{token:undefined,input:{action:'release',proof}})
  assert.equal(storage.size,0)
})

test('denial or sign-out while the permission dialog is open cannot opt a new account in',async t=>{
  const {notification,request,api,calls,storage,events} = fixture(t)
  notification.requestPermission=async()=>'denied'
  await assert.rejects(subscribe(request,status,'en'),/DENIED/)
  const wait = Promise.withResolvers()
  notification.requestPermission=()=>wait.promise
  const pending = subscribe(request,status,'en')
  await clearPushDevice(api)
  wait.resolve('granted')
  await assert.rejects(pending,/STALE/)
  assert.equal(calls.length,0)
  assert.equal(storage.size,0)
  assert.equal(events.includes('subscribe'),false)
})

test('worker ignores untrusted content, arbitrary click URLs and windows outside the application',async()=>{
  const handlers={},shown=[],opened=[]
  const registration={scope,async showNotification(title,options){shown.push({title,...options})}}
  const clients={async matchAll(){return [{url:'https://app.example.test/elsewhere/',focus:()=>assert.fail()}]},
    async openWindow(url){opened.push(url)}}
  const self={registration,clients,addEventListener:(name,fn)=>{handlers[name]=fn}}
  runInNewContext(readFileSync(join(__dirname,'../tools/web/push-worker.js'),'utf8'),{self,URL})
  assert.deepEqual(Object.keys(handlers),['push','notificationclick'])
  async function fire(name,event){
    let work
    handlers[name]({...event,waitUntil:promise=>{work=promise}})
    await work
  }
  await fire('push',{data:{json:()=>({lang:'en',title:'SECRET',body:'SECRET',url:'https://example.invalid'})}})
  await fire('push',{data:{json:()=>{throw Error('bad')}}})
  assert.equal(shown[0].title,'Awtad')
  assert.equal(shown[1].title,'أوتاد')
  assert.doesNotMatch(JSON.stringify(shown),/SECRET|example.invalid/)
  let closed=0
  const notification = {...shown[0],close(){closed++},data:{url:'https://example.invalid'}}
  await fire('notificationclick',{notification})
  assert.deepEqual(opened,[scope])
  let focused=false
  clients.matchAll=async()=>[{url:scope+'index.html',focus(){focused=true}}]
  await fire('notificationclick',{notification})
  assert.equal(focused,true)
  assert.equal(closed,2)
  assert.deepEqual(opened,[scope])
})

test('demo renders bilingual safe status for families and teachers only',t=>{
  function mock(name,exports){
    const path = require.resolve(name)
    const prior = require.cache[path]
    require.cache[path] = {id:path,filename:path,loaded:true,exports}
    t.after(()=>{ if(prior) require.cache[path]=prior;else delete require.cache[path] })
  }
  mock('react-native',require('react-native-web'))
  mock('lucide-react-native',new Proxy({},{get:()=>()=>null}))
  const React=require('react')
  const {renderToStaticMarkup}=require('react-dom/server')
  const {PushSettings}=require('../src/push/index.tsx')
  function render(role,lang){
    return renderToStaticMarkup(React.createElement(PushSettings,{actor:{role},demo:true,lang,
      t:(ar,en)=>lang==='ar'?ar:en,push:()=>assert.fail()}))
  }
  assert.match(render('teacher','en'),/demo sends none/)
  assert.match(render('parent','ar'),/النسخة التجريبية/)
  for(const role of ['coordinator','manager','visitor'])assert.equal(render(role,'en'),'')
})

test('native Expo adapter requires release configuration and permission, and leaves local alarms intact',async t=>{
  function substitute(name,exports){
    const path=require.resolve(name),prior=require.cache[path]
    require.cache[path]={id:path,filename:path,loaded:true,exports}
    t.after(()=>{if(prior)require.cache[path]=prior;else delete require.cache[path]})
  }
  let granted=false,allow=false
  const calls=[],stored=new Map()
  const config={expoConfig:{extra:{eas:{projectId:'fake-project'},awtadAndroidPush:false}}}
  substitute('expo-constants',config)
  substitute('expo-secure-store',{
    WHEN_UNLOCKED_THIS_DEVICE_ONLY:42,
    async getItemAsync(key){return stored.get(key)},
    async setItemAsync(key,value,options){assert.equal(options.keychainAccessible,42);stored.set(key,value)},
    async deleteItemAsync(key){stored.delete(key)},
  })
  substitute('react-native',{Platform:{OS:'android',Version:35}})
  substitute('expo-notifications',{
    AndroidImportance:{DEFAULT:3,NONE:0},AndroidNotificationVisibility:{PRIVATE:0},
    async setNotificationChannelAsync(id,channel){
      assert.equal(id,'awtad-updates')
      assert.equal(channel.lockscreenVisibility,0)
      calls.push('channel')
    },
    async getNotificationChannelAsync(){return {importance:3}},
    async getPermissionsAsync(){return {granted,canAskAgain:true}},
    async requestPermissionsAsync(){calls.push('ask');granted=allow},
    async getExpoPushTokenAsync({projectId}){
      assert.equal(projectId,'fake-project')
      calls.push('token')
      return {data:'ExpoPushToken[synthetic]'}
    },
    async setAutoServerRegistrationEnabledAsync(on){assert.equal(on,false);calls.push('stop')},
    async unregisterForNotificationsAsync(){calls.push('unregister')},
    async getPresentedNotificationsAsync(){
      return [{request:{identifier:'local',content:{data:{}}}},
        {request:{identifier:'remote',content:{data:{awtadUpdate:1}}}}]
    },
    async dismissNotificationAsync(id){calls.push('dismiss-'+id)},
  })
  const native=require('../src/push/device.native.ts')
  const enable=()=>native.requestDevice({expo:true},'en',()=>true)
  await assert.rejects(enable(),/UNSUPPORTED/)
  assert.deepEqual(calls,[])
  config.expoConfig.extra.awtadAndroidPush=true
  await assert.rejects(enable(),/DENIED/)
  assert.deepEqual(calls.splice(0),['channel','ask'])
  allow=true
  assert.deepEqual(await enable(),{channel:'expo',token:'ExpoPushToken[synthetic]'})
  assert.deepEqual(calls.splice(0),['channel','ask','token'])
  await native.saveProof(proof)
  assert.equal(await native.readProof(),proof)
  await native.disableDevice()
  await native.saveProof()
  assert.equal(stored.size,0)
  assert.deepEqual(calls,['stop','unregister','dismiss-remote'])
})
