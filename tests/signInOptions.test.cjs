const {test} = require('node:test')
const assert = require('node:assert/strict')
const React = require('react')
const {createRoot} = require('react-dom/client')
const {emptyAcademy} = require('../src/core/seed.ts')

// Exercise the real session, login form and controls. Keep the service, device,
// browser events and Google button entirely in memory.
test('connected sign-in options', async suite => {
  function substitute(name, exports) {
    const id = require.resolve(name), previous = require.cache[id]
    require.cache[id] = {id, filename:id, loaded:true, exports}
    suite.after(() => { if (previous) require.cache[id] = previous; else delete require.cache[id] })
  }
  const controls = new Set()
  function Host(props) {
    React.useLayoutEffect(() => {
      controls.add(props)
      return () => { controls.delete(props) }
    }, [props])
    return null
  }
  const browser = Object.assign(new EventTarget(), {HTMLIFrameElement:class {}})
  const platform = {OS:'web'}
  let foreground
  for (const [name,value] of Object.entries({window:browser, IS_REACT_ACT_ENVIRONMENT:true})) {
    const old = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, {configurable:true, value})
    suite.after(() => { if (old) Object.defineProperty(globalThis,name,old); else delete globalThis[name] })
  }
  substitute('react-native', {
    Platform:platform, View:({children})=>children, Text:Host, TextInput:Host, Pressable:Host,
    AppState:{addEventListener(_,fn){foreground=fn;return {remove(){foreground=undefined}}}},
    useWindowDimensions:()=>({width:320,height:650,fontScale:1}),
  })
  substitute('lucide-react-native', new Proxy({}, {get:()=>()=>null}))
  substitute('../src/ui/Art', {LessonArt:()=>null})
  substitute('../src/catalog/Illustration', {Illustration:()=>null})
  substitute('../src/google', {GoogleGuardianLogin:props=>React.createElement(Host,{...props,testID:'google'})})
  let health, demo, lang, session
  const calls = []
  const both = {ok:true,emailLogin:true,googleLogin:true}
  const api = {
    async health(){ calls.push('health'); return health() },
    async login(fields){ calls.push(fields); throw new TypeError('offline') },
    async requestEmail(email,code){ calls.push({email,code}); return {ok:true} },
    async googleChallenge(){ calls.push('challenge'); throw new TypeError('offline') },
  }
  substitute('../src/core/client', {api, get demo(){return demo}})
  substitute('../src/core/local', {loadLocal:async()=>emptyAcademy(), restoreToken:async()=>undefined})
  substitute('@react-native-async-storage/async-storage', {
    getItem:async key=>key==='awtad.lang'?lang:key==='awtad.demo.role.v1'?'visitor':null,
  })
  const {Language} = require('../src/ui')
  const {Login} = require('../src/shell/Welcome')
  const {useSession} = require('../src/core/session')
  const root = createRoot({nodeType:1, tagName:'DIV', addEventListener(){}, ownerDocument:{nodeType:9,addEventListener(){}}})
  function Screen(){
    session=useSession()
    if(!session.ready)return null
    return React.createElement(Language.Provider,{value:lang},
      React.createElement(Login,{...session,route:{name:'login'},session,go(){},reset(){}}))
  }
  async function open(provider,os='web',language='en',local=false){
    await React.act(async()=>root.render(null))
    calls.length=0
    demo=local
    platform.OS=os
    lang=language
    health=provider
    await React.act(async()=>root.render(React.createElement(Screen)))
  }
  const button=label=>[...controls].find(c=>c.accessibilityRole==='button'&&c.accessibilityLabel===label)
  const field=label=>[...controls].find(c=>c.onChangeText&&c.accessibilityLabel===label)
  const google=()=>[...controls].find(c=>c.testID==='google')
  const text=()=>[...controls].map(c=>c.children).filter(c=>typeof c==='string').join('\n')
  async function press(label){
    const control=button(label)
    assert.ok(control&&!control.disabled,label)
    await React.act(async()=>{await control.onPress()})
  }
  const type=(label,value)=>React.act(async()=>field(label).onChangeText(value))
  const emit=name=>React.act(async()=>{browser.dispatchEvent(new Event(name))})
  try{
    await suite.test('a failed boot check can be retried without resetting a password form',async()=>{
      const initial=Promise.withResolvers()
      await open(()=>initial.promise)
      assert.match(text(),/Checking sign-in options/)
      await type('Mobile or account code','family-02')
      await type('Password','synthetic')
      await React.act(async()=>initial.reject(new TypeError('offline')))
      assert.equal(session.loginStatus,'unavailable')
      assert.ok(session.ready&&!session.blocked&&!session.busy)
      assert.ok(!button('Email code')&&!button('Google'))
      assert.equal(button('Sign in').disabled,false)
      health=()=>both
      await press('Check sign-in options again')
      assert.equal(session.loginStatus,'ready')
      assert.equal(field('Mobile or account code').value,'family-02')
      assert.equal(field('Password').value,'synthetic')
      assert.ok(button('Google')&&button('Email code'))
      assert.deepEqual(calls,['health','health'])
    })
    await suite.test('reconnection preserves email verification and never replays a send or a sign-in',async()=>{
      await open(()=>both)
      await type('Mobile or account code','account-001')
      await press('Email code')
      assert.equal(field('Student code').value,'')
      await type('Student code','٠٠١٧')
      await type('Verified guardian email','guardian@example.test')
      await press('Send code to this email')
      await type('Verification code','٠١٢٣٤٥')
      const beforeDisconnect=session
      await emit('offline')
      assert.ok(button('Check sign-in options again'))
      assert.ok(button('Sign in').disabled&&button('Google').disabled&&!button('Password').disabled)
      await React.act(async()=>{
        assert.equal(await beforeDisconnect.requestEmail('guardian@example.test','0017'),false)
        await assert.rejects(beforeDisconnect.beginGoogle('0017'),/FORBIDDEN/)
        assert.equal(await beforeDisconnect.signInGoogle('old','synthetic'),false)
      })
      await emit('online')
      assert.equal(field('Verification code').value,'٠١٢٣٤٥')
      assert.equal(field('Student code').value,'٠٠١٧')
      assert.equal(field('Verified guardian email').value,'guardian@example.test')
      await press('Sign in')
      assert.equal(session.loginStatus,'unavailable')
      await press('Check sign-in options again')
      assert.deepEqual(calls,['health',{email:'guardian@example.test',code:'0017'},'health',
        {role:'parent',code:'0017',email:'guardian@example.test',otp:'012345',password:''},'health'])
      assert.equal(field('Verification code').value,'٠١٢٣٤٥')
      await press('Google')
      assert.equal(google().code,'0017')
      assert.equal(google().enabled,true)
      await React.act(async()=>assert.rejects(google().begin('0017'),/offline/))
      assert.equal(session.loginStatus,'unavailable')
      assert.ok(google().busy)
      health=()=>({ok:true})
      await press('Check sign-in options again')
      assert.ok(!google()&&!button('Google')&&!button('Email code'))
      assert.match(text(),/no longer available/)
      assert.equal(field('Mobile or account code').value,'account-001')
    })
    await suite.test('ignore stale checks, coalesce duplicate retries and reject invalid service flags',async()=>{
      const pending=Promise.withResolvers()
      await open(()=>pending.promise)
      await emit('offline')
      health=()=>({ok:true,emailLogin:true})
      const retry=button('Check sign-in options again').onPress
      await React.act(async()=>Promise.all([retry(),retry()]))
      await React.act(async()=>pending.resolve({ok:true,googleLogin:true}))
      assert.deepEqual(calls,['health','health'])
      assert.ok(button('Email code')&&!button('Google'))
      for(const invalid of [{ok:false,googleLogin:true},{ok:true,googleLogin:'false'},null]){
        health=()=>invalid
        await emit('online')
        assert.equal(session.loginStatus,'unavailable')
        assert.ok(button('Email code')&&!button('Google'))
      }
      const teacher=[...controls].find(c=>c.testID==='login-role-teacher'&&c.accessibilityRole==='button')
      assert.ok(teacher&&!teacher.disabled)
      await React.act(async()=>teacher.onPress())
      assert.match(text(),/Sign in · Teacher/)
      assert.ok(!button('Email code')&&!button('Google')&&!button('Check sign-in options again'))
      assert.ok(field('Mobile or account code')&&field('Password'))
    })
    await suite.test('native Google-only configuration explains the web option without a one-choice selector',async()=>{
      await open(()=>({ok:true,googleLogin:true}),'android','ar')
      assert.match(text(),/موقع الأكاديمية في المتصفح/)
      assert.ok(!button('Google')&&!button('كلمة المرور')&&!google())
      assert.ok(field('كلمة المرور')&&field('رقم الموبايل أو رمز الحساب'))
      health=()=>{throw new TypeError('offline')}
      await React.act(async()=>foreground('active'))
      assert.ok(button('إعادة التحقق من طرق الدخول'))
      health=()=>both
      await press('إعادة التحقق من طرق الدخول')
      assert.ok(button('رمز بالبريد')&&!button('Google'))
      await press('رمز بالبريد')
      assert.ok(field('رمز الطالب')&&button('إرسال رمز لهذا البريد'))
      assert.deepEqual(calls,['health','health','health'])
    })
    await suite.test('legacy password service and local demo keep their own paths',async()=>{
      await open(()=>({ok:true}))
      assert.equal(foreground,undefined)
      assert.ok(!button('Password')&&!button('Google')&&!button('Email code'))
      assert.ok(field('Mobile or account code')&&field('Password')&&button('Sign in'))
      await open(()=>both,'web','en',true)
      await emit('online')
      assert.equal(session.loginStatus,'demo')
      assert.match(text(),/Try Awtad without a password/)
      assert.ok(!field('Password')&&!button('Google')&&!button('Email code'))
      assert.deepEqual(calls,[])
    })
  }finally{
    await React.act(async()=>root.unmount())
  }
})
