import {test} from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import type {Academy, Entry, Mutation, Role, Route, ScreenProps} from '../src/core/types'
import {createSeed,demoActor} from '../src/core/seed'
import {applyBatch} from '../src/core/records'
import {create,currentMonth} from '../src/finance/model'
import {today} from '../src/core/time'

// Run real form and context lifetimes with inert native controls. No clipboard or network.
test('pay operations review screens',async suite=>{
  const {createRoot} = require('react-dom/client') as {
    createRoot:(host:unknown)=>{render:(element:React.ReactNode)=>void; unmount:()=>void}
  }
  const restore:Array<()=>void> = []
  const globals = globalThis as Record<string,unknown>
  for (const [name,value] of Object.entries({window:{HTMLIFrameElement:class {}},IS_REACT_ACT_ENVIRONMENT:true})) {
    const old = Object.getOwnPropertyDescriptor(globals,name)
    Object.defineProperty(globals,name,{configurable:true,value})
    restore.push(()=>{if (old) Object.defineProperty(globals,name,old); else delete globals[name]})
  }
  function replace(name:string,exports:unknown) {
    const id = require.resolve(name), old = require.cache[id]
    require.cache[id] = {id,filename:id,loaded:true,exports} as NodeModule
    suite.after(()=>{if (old) require.cache[id]=old; else delete require.cache[id]})
  }
  type Props = {label?:string;disabled?:boolean;onPress?:()=>unknown;onChangeText?:(v:string)=>void;text?:string}
  const controls = new Set<Props>()
  function Control(props:Props) {
    React.useLayoutEffect(()=>{controls.add(props);return ()=>{controls.delete(props)}},[props])
    return null
  }
  const Container = ({children}:React.PropsWithChildren)=>children
  const Txt = ({children}:React.PropsWithChildren)=>React.createElement(Control,{text:React.Children.toArray(children).join('')})
  const copies:string[] = []
  replace('../src/ui',{Button:Control,Choice:Control,Field:Control,NoticeBox:Control,Tag:Control,Txt,
    Card:Container,Row:Container,Split:Container,Stack:Container,Section:()=>null,Line:()=>null,Empty:()=>null,c:{}})
  replace('react-native',{Platform:{OS:'web'}})
  replace('expo-clipboard',{setStringAsync:async(text:string)=>{copies.push(text);return true}})
  replace('lucide-react-native',{})
  replace('../src/community/files',{})
  replace('../src/finance/print',{})
  const {FinanceScreen} = require('../src/finance') as typeof import('../src/finance')
  const root = createRoot({nodeType:1,tagName:'DIV',addEventListener(){},ownerDocument:{nodeType:9,addEventListener(){}}})
  suite.after(async()=>{try {await React.act(async()=>root.unmount())} finally {restore.forEach(fn=>fn())}})
  const initial = {...createSeed(),entries:[] as Entry[]}
  let data:Academy = initial
  const saves:Mutation[][] = []
  const manager = demoActor('manager',initial), month = currentMonth()
  function action(label:string) {return [...controls].find(c=>c.label===label && c.onPress && !c.disabled)?.onPress}
  const text = ()=>[...controls].map(c=>c.text).filter(Boolean).join('\n')
  async function press(label:string) {
    const f = action(label)
    assert.ok(f,label+' unavailable · '+text())
    await React.act(async()=>{await f()})
  }
  async function type(label:string,value:string) {
    const f = [...controls].find(c=>c.label===label && c.onChangeText)?.onChangeText
    assert.ok(f,label)
    await React.act(async()=>f(value))
  }
  async function show(role:Role,name:Route['name'],sub?:string,lang:ScreenProps['lang']='en') {
    const props:ScreenProps = {actor:demoActor(role,data),data,route:{name,sub},student:undefined,lang,
      demo:true,busy:false,selectStudent(){},go(){},back(){},toast(){},t:(ar,en)=>lang==='ar'?ar:en,
      save:async changes=>{saves.push(changes);data=applyBatch(data,changes);return true}}
    await React.act(async()=>root.render(React.createElement(FinanceScreen,props)))
  }

  await suite.test('review rate, deduct with a reason, confirm as staff then approve only after a fresh batch preview',async()=>{
    await show('manager','payroll','rates')
    await press('Ahmed El Khatib · Teacher · t1')
    await press('Fixed monthly')
    await type('New rate · EGP','١٢٠')
    await press('Review rate')
    assert.equal(saves.length,0)
    await press('Save rate')
    await show('manager','payroll','new')
    await press('Ahmed El Khatib · Teacher · t1')
    await press('Zoom deduction')
    await type('Zoom deduction · EGP','5.01')
    await press('Review salary')
    assert.equal(action('Save for review'),undefined)
    await type('Reason for staff','Shared plan')
    await press('Review salary')
    assert.match(text(),/114.99 EGP/)
    assert.match(text(),/Shared plan/)
    await press('Save for review')
    await show('manager','payroll')
    await press('Review salary')
    assert.equal(action('Approve salary'),undefined)
    await show('teacher','payroll')
    assert.match(text(),/Shared plan/)
    await press('Confirm or comment')
    await press('Confirm salary details')
    await show('manager','payroll','batch')
    assert.equal(action('Confirm selected approvals'),undefined)
    await press('Select eligible')
    await press('Review selection')
    const stale = action('Confirm selected approvals')!
    data={...data,revision:data.revision+1}
    await show('manager','payroll','batch')
    await React.act(async()=>{await stale()})
    assert.equal(saves.length,3)
    assert.equal(action('Confirm selected approvals'),undefined)
    await press('Select eligible')
    await press('Review selection')
    await press('Confirm selected approvals')
    assert.equal(saves.length,4)
    assert.equal(data.entries.find(e=>e.kind==='salary')?.fields.status,'approved')
  })

  await suite.test('staff-only entry, manager reveal, explicit transfer preview and stale copy cancellation',async()=>{
    await show('teacher','payroll','wallets')
    await press('InstaPay')
    await type('Mobile or InstaPay address','synthetic.demo@instapay')
    await press('Review destination')
    await press('Save for manager review')
    await show('coordinator','payroll','wallets')
    assert.doesNotMatch(text(),/synthetic.demo/)
    assert.equal(action('Reveal for verification'),undefined)
    await show('manager','payroll','wallets')
    assert.doesNotMatch(text(),/synthetic.demo/)
    await press('Reveal for verification')
    assert.match(text(),/synthetic.demo/)
    await press('I verified ownership')
    await show('manager','payroll','transfers')
    assert.doesNotMatch(text(),/synthetic.demo/)
    await press('Select eligible')
    await press('Preview destinations and amounts')
    const copy = action('Copy transfer list')!
    assert.equal(copies.length,0)
    assert.match(text(),/synthetic.demo/)
    await React.act(async()=>{action('Back')!();await copy()})
    assert.equal(copies.length,0)
    await press('Preview destinations and amounts')
    const preview = text().split('\n').slice(-3).join('\n')
    await press('Copy transfer list')
    assert.equal(copies[0],preview)
    assert.doesNotMatch(text(),/synthetic.demo/)
    assert.equal(saves.length,6)
  })

  await suite.test('expense template posts once after review, quote is separate, report requires explicit archiving and copy',async()=>{
    await show('manager','finance','templates')
    await press('New template')
    await type('Category','Test rent')
    await type('Amount · EGP','25')
    await press('Review template')
    await press('Save template')
    await show('manager','finance','templates')
    assert.equal(data.entries.filter(e=>e.kind==='expense').length,0)
    await press('Review monthly expense')
    await press('Confirm expense')
    await show('manager','finance','templates')
    assert.equal(action('Review monthly expense'),undefined)
    const expense = create('usd',manager,'expense',{date:today(),month,currency:'USD',amount:'111',category:'Test',
      direction:'expense',status:'posted'})
    data=applyBatch(data,[{collection:'entries',record:expense}])
    await show('manager','finance','exchange')
    await press('Record rate')
    await type('EGP per USD','50.000001')
    await press('Review equivalent')
    assert.match(text(),/55.50 EGP/)
    await press('Save rate and equivalent')
    await show('manager','finance','statistics')
    await press('Generate statistics')
    assert.match(text(),/139.99 EGP/)
    assert.match(text(),/1.11 USD/)
    assert.match(text(),/55.50 EGP/)
    await press('Save to archive')
    await show('manager','finance','statistics')
    await press('Regenerate statistics')
    await press('Save to archive')
    assert.equal(data.entries.filter(e=>e.kind==='ownerSnapshot').length,2)
    await show('manager','finance','statistics','ar')
    await press('عرض النسخة')
    assert.equal(copies.length,1)
    await press('نسخ الإحصائيات')
    assert.match(copies[1],/إحصائيات الشهر/)
    assert.doesNotMatch(copies[1],/synthetic.demo|Shared plan/)
  })
})
