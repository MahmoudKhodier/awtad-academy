import {test} from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import type {Academy,Entry,Mutation,Role,ScreenProps} from '../src/core/types'
import {createSeed,demoActor} from '../src/core/seed'
import {applyBatch} from '../src/core/records'
import {create,currentMonth} from '../src/finance/model'

// The real context, hooks and screens, with inert native controls and no device APIs.
test('manager split review and approval safeguards',async suite=>{
  const {createRoot}=require('react-dom/client') as {
    createRoot:(host:unknown)=>{render:(element:React.ReactNode)=>void;unmount:()=>void}
  }
  const globals=globalThis as Record<string,unknown>
  const restore:Array<()=>void>=[]
  for (const [key,value] of Object.entries({window:{HTMLIFrameElement:class {}},IS_REACT_ACT_ENVIRONMENT:true})) {
    const old=Object.getOwnPropertyDescriptor(globals,key)
    Object.defineProperty(globals,key,{configurable:true,value})
    restore.push(()=>{if (old) Object.defineProperty(globals,key,old); else delete globals[key]})
  }
  function mock(name:string,exports:unknown) {
    const id=require.resolve(name),old=require.cache[id]
    require.cache[id]={id,filename:id,loaded:true,exports} as NodeModule
    suite.after(()=>{if (old) require.cache[id]=old;else delete require.cache[id]})
  }
  type Props={label?:string;text?:string;disabled?:boolean;onPress?:()=>unknown;onChangeText?:(v:string)=>void}
  const controls=new Set<Props>()
  function Control(props:Props) {
    React.useLayoutEffect(()=>{controls.add(props);return ()=>{controls.delete(props)}},[props])
    return null
  }
  const Group=({children}:React.PropsWithChildren)=>children
  const Txt=({children}:React.PropsWithChildren)=>React.createElement(Control,{text:React.Children.toArray(children).join('')})
  mock('../src/ui',{Button:Control,Choice:Control,Field:Control,NoticeBox:Control,Tag:Control,Txt,
    Card:Group,Row:Group,Split:Group,Stack:Group,Section:()=>null,Line:()=>null,Empty:()=>null,c:{}})
  for (const name of ['react-native','expo-clipboard','lucide-react-native','../src/community/files','../src/finance/print'])
    mock(name,{Platform:{OS:'web'}})
  const {FinanceScreen}=require('../src/finance') as typeof import('../src/finance')
  const root=createRoot({nodeType:1,tagName:'DIV',addEventListener(){},ownerDocument:{nodeType:9,addEventListener(){}}})
  suite.after(async()=>{try {await React.act(async()=>root.unmount())} finally {restore.forEach(fn=>fn())}})
  const seed=createSeed(),manager=demoActor('manager',seed),month=currentMonth()
  const target={studentId:'s1',staffId:'t2'}
  const move=create('move-private',manager,'studentTransfer',{status:'executed',effective:month+'-01',from:'t1'},target)
  const split=create('split-private',manager,'transferSplit',{transferId:move.id,status:'approved',approvedBy:manager.id,
    previous:'1123',next:'401',total:'1524',currency:'USD'},target)
  const salary=create('salary',manager,'salary',{month,amount:'12001',currency:'EGP',status:'pending',ack:'confirmed'},{staffId:'t1'})
  const initial={...seed,entries:[move,split,salary]}
  let data:Academy=initial
  const saves:Mutation[][]=[]
  const text=()=>[...controls].map(c=>c.text || c.label).join('\n')
  const action=(label:string)=>[...controls].find(c=>c.label===label && c.onPress && !c.disabled)?.onPress
  const check='I checked transfer shares for omissions and double payment'
  async function press(label:string) {
    const f=action(label)
    assert.ok(f,label+' missing · '+text())
    await React.act(async()=>{await f()})
  }
  async function render(role:Role,sub?:string,lang:ScreenProps['lang']='en') {
    const props:ScreenProps={actor:demoActor(role,data),data,route:{name:'payroll',sub},student:undefined,lang,
      demo:true,busy:false,selectStudent(){},go(){},back(){},toast(){},t:(ar,en)=>lang==='ar'?ar:en,
      save:async changes=>{saves.push(changes);data=applyBatch(data,changes);return true}}
    await React.act(async()=>root.render(React.createElement(FinanceScreen,props)))
  }
  await suite.test('single review warns for a different currency and refresh retires confirmation',async()=>{
    await render('manager')
    assert.match(text(),/Previous teacher/)
    assert.match(text(),/11\.23 USD/)
    assert.match(text(),/another currency/)
    assert.doesNotMatch(text(),/4\.01 USD/)
    await press('Review salary')
    assert.equal(action('Approve salary'),undefined)
    await press(check)
    await press('Approve salary')
    const stale=action('Confirm approval')!
    data={...initial,revision:initial.revision+1}
    await render('manager')
    await React.act(async()=>{await stale()})
    assert.equal(action('Approve salary'),undefined)
    assert.equal(saves.length,0)
    await press(check)
    await press('Approve salary')
    await press('Confirm approval')
    assert.equal(saves.length,1)
    assert.deepEqual(data.entries[2].fields,{...salary.fields,status:'approved',reviewerId:manager.id})
    assert.doesNotMatch(JSON.stringify(saves),/private|USD/)
  })
  await suite.test('batch selection totals only salary, requires a new check after Back',async()=>{
    const second:Entry={...salary,id:'second',staffId:'t2'}
    data={...initial,entries:[move,split,salary,second]}
    await render('manager','batch')
    await press('Select eligible')
    await press('Review selection')
    assert.match(text(),/4\.01 USD/)
    assert.match(text(),/11\.23 USD/)
    assert.match(text(),/240\.02 EGP/)
    assert.equal(action('Confirm selected approvals'),undefined)
    await press(check)
    assert.ok(action('Confirm selected approvals'))
    await press('Back')
    await press('Review selection')
    assert.equal(action('Confirm selected approvals'),undefined)
    await press(check)
    await press('Confirm selected approvals')
    assert.equal(saves[1].length,2)
    assert.doesNotMatch(JSON.stringify(saves[1]),/private|USD/)
  })
  await suite.test('Arabic and English queue records separate payment only on explicit save, private on shared snapshots',async()=>{
    await render('manager','splits','ar')
    assert.match(text(),/المعلّم السابق/)
    assert.match(text(),/المعلّم الجديد/)
    assert.match(text(),/الدفع غير مؤكّد/)
    await render('manager','splits')
    await press('Review share')
    assert.equal(action('Included in this salary'),undefined)
    await press('I verified separate payment')
    const input=[...controls].find(c=>c.label==='Reason or reference for managers only')!.onChangeText!
    await React.act(async()=>input('manager-only evidence'))
    await press('Review result')
    assert.equal(saves.length,2)
    await press('Save review')
    assert.equal(saves.length,3)
    assert.equal(saves[2].length,1)
    assert.equal(data.entries.at(-1)?.kind,'splitReview')
    await render('manager','splits')
    assert.match(text(),/Manager confirmed separate payment/)
    assert.match(text(),/Open items · 1/)
    for (const role of ['teacher','coordinator','parent'] as const) for (const sub of ['splits','batch',undefined]) {
      await render(role,sub)
      assert.doesNotMatch(text(),/private|manager-only evidence|11\.23 USD|4\.01 USD|Review splits|Review share|separate payment/)
    }
  })
  await suite.test('old salary without a transfer retains its regular approval flow',async()=>{
    data={...seed,entries:[salary]}
    await render('manager')
    assert.equal(action('Review splits'),undefined)
    await press('Review salary')
    assert.ok(action('Approve salary'))
    assert.equal(action(check),undefined)
  })
  await suite.test('review works without salaries, linking becomes available only after a matching salary arrives',async()=>{
    data={...seed,entries:[split,move]}
    await render('manager')
    assert.match(text(),/Open transfer shares in Review splits · 2/)
    await press('Review splits')
    await press('Review share')
    assert.equal(action('Included in this salary'),undefined)
    await press('Needs separate follow-up')
    const input=[...controls].find(c=>c.label==='Reason or reference for managers only')!.onChangeText!
    await React.act(async()=>input('Checked agreement'))
    await press('Review result')
    const stale=action('Save review')!
    const usd={...salary,fields:{...salary.fields,currency:'USD'}}
    data={...data,entries:[split,move,usd]}
    await render('manager')
    await React.act(async()=>{await stale()})
    assert.equal(saves.length,3)
    assert.equal(action('Save review'),undefined)
    await press('Included in this salary')
    await press('Review result')
    await press('Save review')
    assert.equal(data.entries.at(-1)?.fields.salaryId,usd.id)
    await render('manager')
    await press('Back')
    assert.match(text(),/Linked salary · USD · salary/)
    assert.match(text(),/Payment unconfirmed/)
    assert.doesNotMatch(text(),/Checked agreement/)
  })
})
