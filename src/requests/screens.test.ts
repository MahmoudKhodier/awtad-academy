import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import React from 'react'
import { createSeed, demoActor } from '../core/seed'
import { applyBatch } from '../core/records'
import type { Lang, Mutation, Role, Route, ScreenProps, Ticket } from '../core/types'
import { clearRequestDrafts } from './drafts'

test('Expo transforms every production request module for Hermes and web',()=>{
  const babel = require('@babel/core') as {transformFileSync:(file:string,options:object)=>{code?:string}}
  const files = readdirSync(__dirname).filter(f=>/\.tsx?$/.test(f) && !f.endsWith('.test.ts'))
  assert.ok(files.includes('index.tsx'))
  for (const platform of ['android','ios','web']) {
    for (const file of files) {
      const {code} = babel.transformFileSync(join(__dirname,file),{
        configFile:false,babelrc:false,presets:['babel-preset-expo'],
        caller:{name:'metro',platform,...(platform==='web' ? {} : {engine:'hermes'})},
      })
      assert.ok(code,platform+' '+file)
      assert.doesNotMatch(code,/node:sqlite|server\/testing/)
    }
  }
})

// Server rendering exercises the actual shared controls and responsive branches.
// No device, browser, filesystem-backed database, external app or network is used.
test('Arabic and English family screens render scoped content and perform only explicit actions',async t=>{
  const at = new Date('2026-12-10T08:00:00Z')
  t.mock.timers.enable({apis:['Date'],now:at})
  t.after(clearRequestDrafts)
  const {renderToStaticMarkup} = require('react-dom/server') as {renderToStaticMarkup:(node:React.ReactNode)=>string}
  function mock(name:string,exports:unknown) {
    const id = require.resolve(name)
    const old = require.cache[id]
    require.cache[id] = {id,filename:id,loaded:true,exports} as NodeModule
    t.after(()=>{if (old) require.cache[id]=old;else delete require.cache[id]})
  }
  let width=320
  mock('react-native',{...require('react-native-web'),useWindowDimensions:()=>({width,height:650,scale:1,fontScale:1})})
  mock('lucide-react-native',new Proxy({}, {get:()=>()=>null}))
  const ui = require('../ui') as typeof import('../ui')
  const actions = new Map<string,()=>unknown>(), fields = new Map<string,(value:string)=>void>()
  mock('../ui',{...ui,Button:(props:React.ComponentProps<typeof ui.Button>)=>{
    if (!props.disabled) actions.set(props.label,props.onPress)
    return React.createElement(ui.Button,props)
  },Choice:(props:React.ComponentProps<typeof ui.Choice>)=>{
    if (!props.disabled) actions.set(props.label,props.onPress)
    return React.createElement(ui.Choice,props)
  },Field:(props:React.ComponentProps<typeof ui.Field>)=>{
    if (props.editable!==false && props.onChangeText) fields.set(props.accessibilityLabel??props.label,props.onChangeText)
    return React.createElement(ui.Field,props)
  }})
  const {FamilyRequests} = require('./index') as typeof import('./index')
  const {Requests} = require('../office/requests') as typeof import('../office/requests')
  let data = createSeed(at)
  const first = 'ls-s1-2026-12-10'
  const record:Ticket = {id:'my-ticket',studentId:'s1',submittedBy:'p1',status:'pending',kind:'change',lessonId:first,
    message:'My own request',changeType:'permanent',requestedDate:'2026-12-11',requestedTime:'14:00',createdAt:at.toISOString()}
  data.tickets.push(record,{...record,id:'sibling-ticket',studentId:'s2',message:'PRIVATE-SIBLING'},
    {...record,id:'other-ticket',submittedBy:'another-parent',message:'PRIVATE-OTHER'},
    {...record,id:'old-ticket',status:'approved',response:'Office reply here',handledAt:at.toISOString()})
  const navigations:Route[] = [], changes:Mutation[][]=[]
  function render(route:Route,lang:Lang='en',role:Role='parent',child='s1') {
    actions.clear()
    fields.clear()
    const props:ScreenProps = {
      data,route,lang,actor:demoActor(role,data),student:data.students.find(s=>s.id===child),
      busy:false,demo:true,t:(ar,en)=>lang==='ar'?ar:en,toast(){},back(){},selectStudent(){},
      save:async batch=>{changes.push(batch);data=applyBatch(data,batch);return true},
      go:(name,params)=>{navigations.push({name,...params})},
    }
    const Screen = route.name==='requests' ? Requests : FamilyRequests
    return renderToStaticMarkup(React.createElement(ui.Language.Provider,{value:lang},React.createElement(Screen,props)))
  }
  const forms:Route[] = [
    {name:'request'},{name:'request',id:record.id},{name:'request',id:'old-ticket'},{name:'request',sub:'support'},
    {name:'request',sub:'schedule'},{name:'request',sub:'subscriptions'},
    {name:'excuse'},{name:'excuse',id:first},{name:'change'},{name:'change',id:first,sub:'slot-t1-5'},
    {name:'change',id:first,sub:'permanent'},{name:'change',id:first,sub:'duration'},
    {name:'change',id:first,sub:'extra'},{name:'change',sub:'makeup'},{name:'link'},{name:'email'},
    {name:'subscriptions'},...['renew','pause','withdraw'].map(sub=>({name:'request' as const,sub,id:'sub-s1'})),
  ]
  for (width of [320,768,1280]) for (const lang of ['ar','en'] as const) {
    for (const route of forms) {
      const html=render(route,lang)
      assert.ok(html.includes(lang==='ar'?'يونس طارق':'Younes Tarek'),JSON.stringify(route))
      assert.doesNotMatch(html,/PRIVATE-|NaN|undefined|Invalid Date|family@example\.invalid/)
      assert.ok(!html.includes('min-width:320px'))
    }
    for (const role of ['visitor','teacher','coordinator','manager'] as const) {
      for (const route of forms) {
        assert.doesNotMatch(render(route,lang,role),/يونس طارق|Younes Tarek|My own request|PRIVATE-/)
        assert.equal(actions.size,0)
        assert.equal(fields.size,0)
      }
    }
  }
  assert.equal(changes.length,0)
  assert.equal(navigations.length,0)
  for (const route of [
    {name:'request',id:'sibling-ticket'},{name:'request',id:'other-ticket'},
    {name:'request',id:'sub-s2',sub:'pause'},{name:'subscriptions',id:'sub-s2'},
    {name:'change',id:'ls-s2-2026-12-11'},{name:'excuse',id:'ls-s2-2026-12-11'},
  ] as Route[]) {
    assert.match(render(route),/unavailable for the selected student/)
    assert.equal(fields.size,0)
  }
  assert.match(render({name:'request'},'en','parent','s3'),/Select a linked student/)
  assert.match(render({name:'change',id:first,sub:'slot-t2-5'}),/unavailable with this teacher/)
  assert.match(render({name:'change',id:first,sub:'permanent'}),/Approved permanent changes in your history · 1/)
  render({name:'request',id:record.id})
  assert.ok(actions.has('Cancel request'))
  actions.get('Add receipt for this request')!()
  assert.deepEqual(navigations.pop(),{name:'payments',id:record.id,sub:'change'})
  render({name:'request',id:'old-ticket'})
  assert.equal(actions.has('Cancel request'),false)
  render({name:'subscriptions'})
  actions.get('Request pause')!()
  assert.deepEqual(navigations.pop(),{name:'request',id:'sub-s1',sub:'pause'})
  actions.get('Payments and receipts')!()
  assert.deepEqual(navigations.pop(),{name:'payments'})

  width=320
  const support:Route = {name:'request',sub:'support'}
  render(support)
  assert.ok(!actions.has('Send question to office'))
  fields.get('Your question for the office')!('Could we meet? <draft>')
  assert.match(render({name:'request'}),/Unsent drafts/)
  assert.doesNotMatch(render(support,'en','parent','s2'),/Could we meet/)
  assert.match(render(support,'ar'),/Could we meet\? &lt;draft&gt;/)
  render(support)
  await actions.get('Send question to office')!()
  assert.equal(changes.length,1)
  assert.equal(changes[0][0].collection,'tickets')
  assert.equal(navigations.pop()?.id,changes[0][0].record.id)
  assert.doesNotMatch(render(support),/Could we meet/)

  const excuse:Route={name:'excuse',id:first}
  assert.match(render(excuse),/Please give 6 hours’ notice when possible/)
  actions.get('Add make-up')!()
  render(excuse)
  const opening = [...actions.keys()].find(label=>label.includes('11 December'))
  assert.ok(opening)
  actions.get(opening)!()
  assert.match(render(excuse),/Two requests will be recorded together/)
  await actions.get('Send excuse and make-up request')!()
  assert.deepEqual(changes[1].map(c=>c.collection==='tickets' && c.record.kind),['excuse','makeup'])
  assert.match(render(navigations.pop()!),/Track · Make-up lesson/)

  for (const sub of ['pause','withdraw']) {
    const stop:Route = {name:'request',sub,id:'sub-s1'}
    const before = render(stop)
    assert.match(before,/This date falls after the selected term ends/)
    assert.ok(actions.has('Send for review only'))
    assert.ok(actions.has('Start of month · 1 Jan 2027'))
    assert.ok(actions.has('Mid-month · 15 Dec 2026'))
    const ar = render(stop,'ar')
    assert.match(ar,/لن ينتقل الطلب إلى اشتراك آخر/)
    assert.match(ar,/أول الشهر/)
    const middle = [...actions.keys()].find(label=>label.startsWith('منتصف الشهر'))
    assert.ok(middle)
    actions.get(middle)!()
    const after = render(stop)
    assert.match(after,/Preferred stop date · 15 Dec 2026/)
    assert.match(after,/approve on or after the requested date in Cairo/)
    assert.match(after,/The change takes effect on approval. Lessons stay scheduled/)
    assert.doesNotMatch(after,/This date falls after the selected term ends|Starting from/)
    assert.match(render(stop,'ar'),/لا يتوقف الاشتراك تلقائيًا/)
    render(stop)
    if (sub==='withdraw') {
      actions.get('Start of month · 1 Jan 2027')!()
      assert.match(render(stop),/Preferred stop date · 1 Jan 2027/)
    }
    await actions.get(sub==='pause'?'Send request to office':'Send for review only')!()
    const ticket = data.tickets.at(-1)!
    assert.equal(ticket.kind,sub)
    assert.equal(ticket.starts,sub==='pause'?'2026-12-15':'2027-01-01')
    assert.match(ticket.message,/Online Quran · 2026-11-26 – 2026-12-25/)
    const detail = render(navigations.pop()!)
    assert.match(detail,/Preferred stop date/)
    assert.match(detail,sub==='pause' ? /There is no automatic stop/ : /outside the original term/)
    assert.doesNotMatch(detail,/Starting from/)
    assert.ok(actions.has('Cancel request'))
    const staffRoute:Route = {name:'requests',id:ticket.id}
    const office = render(staffRoute,'en','coordinator')
    assert.match(office,/Preferred stop date · Cairo/)
    assert.match(office,sub==='pause' ? /You can approve from 15 Dec 2026/ : /outside the original term/)
    assert.ok(actions.has('Decline'))
    assert.ok(actions.has('Leave pending'))
    assert.ok(!actions.has('Approve'))
    assert.ok(!fields.has('Reply visible to the family'))
    assert.ok(!actions.has(sub==='pause'?'Pause subscription':'End subscription'))
    assert.match(render(staffRoute,'ar','manager'),sub==='pause' ? /لن يتغيّر الاشتراك تلقائيًا/ : /خارج مدة الاشتراك الأصلي/)
  }
  assert.doesNotMatch(render({name:'request',sub:'renew',id:'sub-s1'}),/Mid-month|Start of month|Preferred stop date/)
  const queue:Route = {name:'requests'}
  assert.match(render(queue,'en','coordinator'),/Awaiting date/)
  assert.match(render(queue,'ar','manager'),/راجع الاشتراك/)
  const pause = data.tickets.find(item=>item.kind==='pause')!
  const staffRoute:Route = {name:'requests',id:pause.id}
  const familyRoute:Route = {name:'request',id:pause.id}
  t.mock.timers.setTime(Date.parse('2026-12-14T22:00:00Z'))
  const due = render(queue,'en','coordinator')
  assert.match(due,/Due today/)
  assert.ok(due.indexOf('Due today')<due.indexOf('My own request'))
  assert.match(render(familyRoute),/still needs office approval/)
  const dueReview=render(staffRoute,'en','coordinator')
  assert.match(dueReview,/Approval takes effect today, 15 Dec 2026/)
  assert.match(dueReview,/Reply visible to the family\s+·\s+Required/)
  assert.ok(actions.has('Approve'))
  assert.ok(fields.has('Reply visible to the family'))
  assert.ok(actions.has('Pause subscription'))
  t.mock.timers.setTime(Date.parse('2026-12-15T22:00:00Z'))
  assert.match(render(queue,'ar','manager'),/تجاوز الموعد/)
  assert.match(render(staffRoute,'ar','manager'),/لا أثر رجعي/)
  pause.status='approved'
  pause.handledAt=new Date().toISOString()
  for (const page of [render(staffRoute,'en','manager'),render(familyRoute)]) {
    assert.match(page,/Effective date · Cairo/)
    assert.match(page,/16 Dec 2026/)
    assert.match(page,/15 Dec 2026/)
  }
})
