import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import { demoActor, createSeed, emptyAcademy } from '../core/seed'
import { applyBatch } from '../core/records'
import { lessonClock } from '../core/lessonTime'
import type { Academy, Entry, Lang, Route, ScreenProps, Subscription } from '../core/types'
import { tuitionEntry } from '../billing/terms'
import { clearRequestDrafts } from './drafts'
import { demoBookings } from './reservations'
import { changeTerms } from './terms'

// In-memory controls keep the real form state and click handlers mounted.
test('the office publishes a blank, independent renewal price and families see the exact bilingual terms before saving',async tc=>{
  const at=new Date('2026-06-27T11:00Z')
  tc.mock.timers.enable({apis:['Date'],now:at})
  const {createRoot}=require('react-dom/client') as {
    createRoot:(host:unknown)=>{render:(element:React.ReactNode)=>void;unmount:()=>void}}
  const restore:(()=>void)[]=[]
  for (const [name,value] of Object.entries({window:{HTMLIFrameElement:class {}},IS_REACT_ACT_ENVIRONMENT:true})) {
    const old=Object.getOwnPropertyDescriptor(globalThis,name)
    Object.defineProperty(globalThis,name,{configurable:true,value})
    restore.push(()=>{if (old) Object.defineProperty(globalThis,name,old);else Reflect.deleteProperty(globalThis,name)})
  }
  function mock(name:string,exports:unknown) {
    const id=require.resolve(name),old=require.cache[id]
    require.cache[id]={id,filename:id,loaded:true,exports} as NodeModule
    restore.push(()=>{if (old) require.cache[id]=old;else delete require.cache[id]})
  }
  type Props={label?:string;disabled?:boolean;text?:string;onPress?:()=>unknown;value?:string;onChangeText?:(s:string)=>void}
  const controls=new Set<Props>()
  function Control(p:Props) {
    React.useLayoutEffect(()=>{controls.add(p);return ()=>{controls.delete(p)}},[p])
    return null
  }
  const group=({children}:React.PropsWithChildren)=>children
  const txt=({children}:React.PropsWithChildren)=>React.createElement(Control,{text:React.Children.toArray(children).join('')})
  let lang:Lang='en'
  const t=(ar:string,en:string)=>lang==='ar'?ar:en
  mock('react-native',{View:group,Platform:{OS:'web'}})
  mock('lucide-react-native',new Proxy({}, {get:()=>()=>null}))
  mock('../ui',{Button:Control,Choice:Control,Field:Control,NoticeBox:Control,Txt:txt,Tag:Control,
    Stack:group,Row:group,Card:group,Split:group,Empty:()=>null,Section:()=>null,Line:()=>null,c:{},
    useLayout:()=>({t,lang,width:320,fontScale:1})})
  mock('expo-clipboard',{})
  mock('expo-intent-launcher',{})
  mock('../community/files',{})
  const root=createRoot({nodeType:1,tagName:'DIV',addEventListener(){},ownerDocument:{nodeType:9,addEventListener(){}}})
  tc.after(async()=>{
    try {await React.act(async()=>root.unmount())}
    finally {clearRequestDrafts();restore.reverse().forEach(f=>f())}
  })
  const {FeeEditor}=require('./FeeEditor') as typeof import('./FeeEditor')
  const {FamilyRequests}=require('./index') as typeof import('./index')
  const {receiptBookingIssue}=require('../finance/receipt') as typeof import('../finance/receipt')
  const {FinanceContext}=require('../finance/common') as typeof import('../finance/common')
  const {Reviews,Parents}=require('../finance/payments') as typeof import('../finance/payments')
  const seed=createSeed(at)
  const term:Subscription={id:'june',activity:'online',studentId:'s1',start:'2026-06-01',end:'2026-06-30',sessions:8,status:'active'}
  const tuition=tuitionEntry(term,{mode:'current',cadence:'month',amount:'10000',currency:'EGP'},'m1',at.toISOString())
  const current:Entry={id:'fees',kind:'bookingFees',studentId:'s1',authorId:'m1',createdAt:at.toISOString(),
    fields:{termId:term.id,activity:'online',start:term.start,end:term.end,sessions:'8',currency:'EGP',minute:'10'}}
  let data:Academy={...emptyAcademy(),people:seed.people,students:seed.students,subscriptions:[term],
    lessons:[{...seed.lessons[0],id:'source',date:'2026-06-29',time:'10:00',duration:30}],
    entries:[tuition,current,{id:'slot',kind:'slot',staffId:'t1',authorId:'t1',createdAt:at.toISOString(),
      fields:{active:'1',day:'3',time:'09:00',duration:'60'}}]}
  const navigations:Route[]=[]
  const extra:Route={name:'change',sub:'extra',id:'source'}
  async function show(route:Route,language:Lang='en',familyPayments=false) {
    lang=language
    const actor=demoActor(route.name==='requests'||route.name==='payments' && !familyPayments?'manager':'parent',data)
    const p:ScreenProps={lang,route,actor,data,student:data.students[0],busy:false,demo:true,t,toast(){},back(){},
      selectStudent(){},go:(name,params)=>navigations.push({name,...params}),
      save:async rows=>{data=applyBatch(data,demoBookings(data,rows,actor,new Date()));return true}}
    await React.act(async()=>root.render(route.name==='requests'?React.createElement(FeeEditor,{p}):
      route.name==='payments'?React.createElement(FinanceContext.Provider,{value:p},React.createElement(familyPayments?Parents:Reviews)):
      React.createElement(FamilyRequests,p)))
  }
  const text=()=>[...controls].map(c=>c.text).join(' ')
  const control=(part:string)=>[...controls].find(c=>c.label?.includes(part) && !c.disabled)
  async function press(part:string) {
    const click=control(part)?.onPress
    assert.ok(click,'Missing '+part+' in '+[...controls].map(c=>c.label).filter(Boolean).join(' / '))
    await React.act(async()=>{await click()})
  }

  await show(extra)
  await press('1 July')
  assert.match(text(),/Review only.*No time is reserved.*Do not pay/)
  assert.ok(control('Send for review only'))
  assert.equal(control('Reserve times'),undefined)
  await React.act(async()=>clearRequestDrafts())
  await show({name:'requests'})
  await press('Next renewal')
  assert.equal(control('Price per additional minute')?.value,'')
  assert.equal(control('Permanent change fee'),undefined)
  assert.match(text(),/110\.00 EGP/)
  await press('USD')
  const edit=control('Price per additional minute · USD')?.onChangeText
  assert.ok(edit)
  await React.act(async()=>edit('١٫٢٣'))
  await press('Publish minute price')
  const fee=data.entries.find(e=>e.fields.renewal)!
  assert.equal(fee.fields.minute,'123')
  assert.equal(fee.fields.currency,'USD')
  assert.equal(fee.fields.renewal,tuition.id)
  assert.equal(fee.fields.start,'2026-07-01')
  assert.equal(data.subscriptions.length,1)
  assert.equal(data.entries[1].fields.minute,'10')

  await show(extra)
  await press('1 July')
  assert.match(text(),/110\.00 EGP/)
  assert.match(text(),/184\.50 USD/)
  assert.match(text(),/booking depends on renewal/)
  await show(extra,'ar')
  assert.match(text(),/يشترط الحجز بدء التجديد/)
  await press('الآن')
  assert.match(text(),/نسجّل الطلب أولًا/)
  await press('تسجيل الطلب وفتح الإيصال')
  const ticket=data.tickets[0]
  assert.deepEqual(navigations.pop(),{name:'payments',id:ticket.id,sub:'change'})
  assert.deepEqual(ticket.booking,changeTerms(data,'s1',ticket,lessonClock(at),true))
  await show({name:'subscriptions'})
  assert.match(text(),/Stopping renewal blocks the reserved increase/)
  const proof:Entry={id:'proof',kind:'receipt',authorId:'p1',createdAt:at.toISOString(),studentId:'s1',
    fields:{purpose:'change',changeId:ticket.id,amount:'18450',currency:'USD',month:'2026-06',status:'pending',
      attachment:'data:application/pdf;base64,JVBERi0='}}
  const parent=demoActor('parent',data)
  assert.equal(receiptBookingIssue(data,parent,proof),undefined)
  data=applyBatch(data,demoBookings(data,[{collection:'entries',record:proof}],parent,at))
  assert.equal(receiptBookingIssue(data,parent,proof),'renewal')
  await show({name:'payments'})
  await press('Review receipt')
  assert.equal(control('Approve receipt'),undefined)
  assert.ok(control('Reject receipt'))
  assert.match(text(),/once the renewal starts/)
  data=applyBatch(data,[{collection:'entries',record:{...tuition,fields:{...tuition.fields,renew:'0'}}}])
  await show({name:'payments'},'ar')
  assert.match(text(),/توقف التجديد.*لا تدفع مجددًا/)
  assert.equal(control('اعتماد الإيصال'),undefined)

  await tc.test('the family can pay for one extension and cannot also buy a move of the same lesson',async()=>{
    tc.mock.timers.setTime(Date.parse('2026-06-12T09:00Z'))
    await React.act(async()=>clearRequestDrafts())
    const slot=data.entries.find(e=>e.id==='slot')!
    data={...data,tickets:[],lessons:[{...data.lessons[0],date:'2026-06-30'}],
      entries:[tuition,{...current,fields:{...current.fields,minute:'100',permanent:'4000'}},slot,
        {...slot,id:'extension',fields:{...slot.fields,day:'2',time:'10:30'}}]}
    await show({name:'change',id:'source',sub:'duration'})
    await press('45 min')
    assert.match(text(),/15\.00 EGP/)
    await press('Reserve times for 24 hours')
    assert.equal(data.tickets.length,1)
    await show({name:'change',id:'source',sub:'permanent'})
    await press('Later dates')
    assert.equal(control('1 July'),undefined)
    assert.doesNotMatch(text(),/40\.00 EGP/)
    assert.equal(control('Send request to office'),undefined)
    await show({name:'payments'},'en',true)
    assert.equal([...controls].filter(c=>c.label==='Add receipt for this request' && !c.disabled).length,1)
    await show({name:'payments'},'ar',true)
    assert.equal([...controls].filter(c=>c.label==='رفع إيصال لهذا الطلب' && !c.disabled).length,1)
  })
})
