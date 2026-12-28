import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import {emptyAcademy} from '../core/seed'
import type {Academy, Actor, Entry, Lang, ScreenProps, Subscription} from '../core/types'
import {tuitionEntry} from './model'
import {subscriptionChecks, withBillingView} from './projection'

const stamp=Date.parse('2026-06-10T09:00:00Z')
const month='2026-06'
const manager:Actor={id:'manager',name:'Manager',role:'manager',studentIds:[]}
const coordinator:Actor={id:'staff',name:'Staff',role:'coordinator',branchScope:'A',studentIds:['a']}
const term:Subscription={id:'june',studentId:'a',activity:'online',status:'active',sessions:8,start:'2026-06-01',end:'2026-06-30'}
function fixture() {
  const data=emptyAcademy()
  data.students.push({id:'a',name:'اختبار',nameEn:'Sample',activity:'online',code:'C1',level:'',branch:'A',teacherId:'t',email:''})
  return data
}
function price(data:Academy,row=term,amount='10000',currency:'USD'|'EGP'='EGP') {
  data.subscriptions.push(row)
  const entry=tuitionEntry(row,{amount,currency,mode:'current',cadence:row.end.endsWith('14') || row.start.endsWith('15')?'half':'month'},
    manager.id,new Date(stamp).toISOString())
  data.entries.push(entry)
  return entry
}
function proof(data:Academy,amount:string,extra:Entry['fields']={}) {
  data.entries.push({id:'r'+data.entries.length,kind:'receipt',studentId:'a',authorId:'p',createdAt:new Date(stamp).toISOString(),
    fields:{purpose:'subscription',currency:'EGP',month,amount,status:'approved',...extra}})
}
const check=(data:Academy,at=stamp)=>subscriptionChecks(manager,data,new Set(['a']),month,at)[0]

test('month totals distinguish partial, review, rejection and other currencies without consuming support or trial money',()=>{
  const data=fixture()
  price(data)
  proof(data,'3000',{support:'20000'})
  proof(data,'7000',{status:'pending',period:'half'})
  proof(data,'500',{status:'rejected'})
  proof(data,'9000',{currency:'USD'})
  const excluded:Entry['fields'][]=[{purpose:'sponsorship'},{purpose:'change'},{period:'trial'},{month:'2026-05'}]
  for (const fields of excluded) proof(data,'99999',fields)
  const row=check(data)
  assert.equal(row.outstanding,true)
  assert.equal(row.balances[0].remaining,BigInt(7000))
  assert.deepEqual(row.proofs.map(p=>[p.currency,p.approved,p.pending,p.rejected,p.credit,p.unmatched].map(String)),[
    ['EGP','3000','7000','500','0','false'],['USD','9000','0','0','0','true'],
  ])
  data.entries[2].fields.status='approved'
  assert.equal(check(data).outstanding,false)
  proof(data,'9007199254740993')
  assert.equal(check(data).proofs[0].credit,BigInt('9007199254740993'))
})

test('prior debts survive expiry and a paid current term, including a child without a current subscription',()=>{
  const data=fixture()
  price(data,{...term,id:'may',start:'2026-05-01',end:'2026-05-31',status:'expired'},'10050','USD')
  proof(data,'50',{month:'2026-05',currency:'USD'})
  proof(data,'500',{month:'2026-05',currency:'USD',status:'pending'})
  assert.equal(check(data).older[0].remaining,BigInt(10000))
  price(data)
  proof(data,'12000')
  const row=check(data)
  assert.equal(row.oldest,'2026-05-01')
  assert.equal(row.olderPending,true)
  assert.equal(row.older[0].currency,'USD')
  assert.equal(row.outstanding,true)
  assert.equal(row.balances[0].remaining,BigInt(0))
  assert.equal(row.proofs[0].credit,BigInt(2000))
})

test('an upcoming half and a frozen cancellation never count as excess or retroactive debt',()=>{
  const data=fixture()
  const first=price(data,{...term,end:'2026-06-14',status:'expired'},'5000')
  first.fields.renew='0'
  first.fields.cancelledPaid='3000'
  price(data,{...term,start:'2026-06-15',id:'second'},'5000')
  proof(data,'5500')
  const june=check(data)
  assert.equal(june.future,true)
  assert.equal(june.cancelled,true)
  assert.equal(june.outstanding,false)
  assert.equal(june.proofs[0].credit,BigInt(0))
  const second=check(data,Date.parse('2026-06-14T21:00:00Z'))
  assert.equal(second.future,false)
  assert.equal(second.balances[0].remaining,BigInt(2500))
  proof(data,'2501')
  assert.equal(check(data).proofs[0].credit,BigInt(1))
})

test('no price, next-only pricing and conflicting prices remain unpriced regardless of approval',()=>{
  const data=fixture()
  const entry=price(data)
  proof(data,'14000')
  for (const fees of [[],[{...entry,fields:{...entry.fields,mode:'next'}}],[entry,{...entry,id:'duplicate'}]]) {
    const row=check({...data,entries:[data.entries[1],...fees]})
    assert.equal(row.unpriced,true)
    assert.equal(row.outstanding,false)
    assert.deepEqual(row.balances,[])
    assert.equal(row.proofs[0].credit,BigInt(0))
  }
  for (const actor of [{...coordinator,branchScope:'B'},{...coordinator,studentIds:[]},{...manager,role:'teacher' as const}])
    assert.deepEqual(subscriptionChecks(actor,data,new Set(['a']),month,stamp),[])
})

test('earlier debt comes before a current balance and an unpriced record in the monthly review',()=>{
  const data=fixture()
  data.students.push({...data.students[0],id:'b'},{...data.students[0],id:'c'})
  data.subscriptions.push(term)
  price(data,{...term,id:'june-b',studentId:'b'})
  price(data,{...term,id:'may-c',studentId:'c',start:'2026-05-01',end:'2026-05-31',status:'expired'})
  assert.deepEqual(subscriptionChecks(manager,data,new Set(['a','b','c']),month,stamp).map(r=>r.student.id),['c','b','a'])
  assert.deepEqual(subscriptionChecks(coordinator,data,new Set(['a','b','c']),month,stamp).map(r=>r.student.id),['a'])
})

test('office subscriptions and monthly review share scoped results and suppress incomplete estimates',async t=>{
  t.mock.timers.enable({apis:['Date'],now:stamp})
  const {createRoot}=require('react-dom/client') as {createRoot:(host:unknown)=>{
    render:(element:React.ReactNode)=>void;unmount:()=>void
  }}
  const restore:(()=>void)[]=[]
  for (const [name,value] of Object.entries({window:{HTMLIFrameElement:class {}},IS_REACT_ACT_ENVIRONMENT:true})) {
    const old=Object.getOwnPropertyDescriptor(globalThis,name)
    Object.defineProperty(globalThis,name,{configurable:true,value})
    restore.push(()=>{if (old) Object.defineProperty(globalThis,name,old); else Reflect.deleteProperty(globalThis,name)})
  }
  function mock(name:string,exports:unknown) {
    const id=require.resolve(name),old=require.cache[id]
    require.cache[id]={id,filename:id,loaded:true,exports} as NodeModule
    restore.push(()=>{if (old) require.cache[id]=old;else delete require.cache[id]})
  }
  type Props={label?:string;text?:string;onPress?:()=>void}
  const active=new Set<Props>()
  function Control(p:Props) {
    React.useLayoutEffect(()=>{active.add(p);return ()=>{active.delete(p)}},[p])
    return null
  }
  const group=({children}:React.PropsWithChildren)=>children
  const txt=({children}:React.PropsWithChildren)=>React.createElement(Control,{text:React.Children.toArray(children).join('')})
  mock('../ui',{Button:Control,Choice:Control,Field:Control,NoticeBox:Control,Txt:txt,Tag:Control,Stack:group,Row:group,
    Card:group,Empty:()=>null,Section:()=>null,Line:()=>null,c:{},useLayout:()=>({width:320,fontScale:1})})
  mock('react-native',{View:group,Platform:{OS:'web'}})
  mock('lucide-react-native',{})
  mock('expo-clipboard',{})
  mock('expo-intent-launcher',{})
  mock('../community/files',{})
  const root=createRoot({nodeType:1,tagName:'DIV',addEventListener(){},ownerDocument:{nodeType:9,addEventListener(){}}})
  t.after(async()=>{try {await React.act(async()=>root.unmount())} finally {restore.reverse().forEach(f=>f())}})
  const {Subscriptions}=require('../office/subscriptions') as typeof import('../office/subscriptions')
  const {FinanceContext}=require('../finance/common') as typeof import('../finance/common')
  const {Reviews}=require('../finance/payments') as typeof import('../finance/payments')
  const data=fixture()
  price(data)
  proof(data,'3000')
  proof(data,'7000',{status:'pending'})
  const full=structuredClone(data)
  for (const id of ['one','two']) {
    full.lessons.push({id,studentIds:['a','hidden'],teacherId:'t',title:'Hidden',titleEn:'Hidden',time:'10:00',duration:30,
      activity:'online',date:'2026-06-02',status:'complete'})
    full.evaluations.push({id:'e'+id,lessonId:id,studentId:'a',teacherId:'t',published:true,attendance:'present',createdAt:'',
      notes:'Private',memorization:0,revision:0,tajweed:0,behavior:0})
  }
  const projected=withBillingView(coordinator,full,data,new Date(stamp))
  const routes:unknown[]=[]
  async function show(actor:Actor,screen:'term'|'review',lang:Lang='en') {
    const student=data.students[0]
    const p:ScreenProps={data,actor,student,lang,t:(ar,en)=>lang==='en'?en:ar,route:{name:'payments'},busy:false,
      demo:false,go:(name,params)=>routes.push({name,...params}),toast(){},back(){},selectStudent(){},save:async()=>false}
    const page=screen==='term'?React.createElement(Subscriptions,{p,student}):
      React.createElement(FinanceContext.Provider,{value:p},React.createElement(Reviews))
    await React.act(async()=>root.render(page))
  }
  const shown=()=>[...active].map(p=>p.text).filter(Boolean).join('\n')
  async function press(label:string) {
    const button=[...active].find(p=>p.label===label)
    assert.ok(button?.onPress,label)
    await React.act(async()=>button.onPress!())
  }
  await show(projected,'term')
  assert.match(shown(),/Access paused for unpaid fees/)
  assert.match(shown(),/non-refundable/)
  assert.doesNotMatch(shown(),/27\.00|Private|Hidden/)
  await show(coordinator,'term')
  assert.match(shown(),/manager to check refund eligibility/)
  assert.match(shown(),/manager to check the fee hold/)
  assert.doesNotMatch(shown(),/27\.00|non-refundable/)
  await show(projected,'review')
  await press('Select a month')
  await press('Approved')
  assert.match(shown(),/Partially paid · Month balance 70\.00 EGP/)
  assert.match(shown(),/Access paused now/)
  assert.match(shown(),/Pending review · 70\.00 EGP/)
  await press('Review subscriptions')
  assert.deepEqual(routes,[{name:'student',id:'a',sub:'subscription'}])
  await show(projected,'review','ar')
  assert.match(shown(),/سداد جزئي/)
  assert.match(shown(),/الدخول موقوف الآن بسبب الرسوم/)
})
