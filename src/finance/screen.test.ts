import {test} from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import type {Entry, Lang, Mutation, Role, Route, ScreenProps} from '../core/types'
import {createSeed, demoActor} from '../core/seed'
import {create, currentMonth, decide, monthTotals, statement} from './model'

// Render the real RN Web screens without a browser. Only device actions and icons are stand-ins.
test('finance routes and save actions on React Native Web', async context=>{
  const {renderToStaticMarkup} = require('react-dom/server') as {renderToStaticMarkup:(n:React.ReactNode)=>string}
  const substitute = (name:string, exports:unknown) => {
    const id = require.resolve(name), previous = require.cache[id]
    require.cache[id] = {id,filename:id,loaded:true,exports} as NodeModule
    context.after(()=>{if (previous) require.cache[id]=previous; else delete require.cache[id]})
  }
  const actions = new Map<string,()=>void>()
  const copied:string[] = [], printed:string[] = [], feedback:string[] = []
  const navigation:Route[] = [], saves:Mutation[][] = []
  let fileCalls = 0
  substitute('react-native',require('react-native-web'))
  substitute('lucide-react-native',new Proxy({},{get:()=>()=>null}))
  substitute('expo-clipboard',{setStringAsync:async(value:string)=>{copied.push(value);return true}})
  substitute('./print',{printSummary:async(value:string)=>{printed.push(value)}})
  substitute('../community/files',{pickFile:()=>{fileCalls++},exportFile:()=>{fileCalls++}})
  const ui = require('../ui') as typeof import('../ui')
  substitute('../ui',{...ui, Button:(props:React.ComponentProps<typeof ui.Button>)=>{
    if (!props.disabled) actions.set(props.label,props.onPress)
    return React.createElement(ui.Button,props)
  }})
  const {FinanceScreen} = require('./index') as typeof import('./index')
  const {FinanceContext,useRecord} = require('./common') as typeof import('./common')
  const data = createSeed()
  const manager = demoActor('manager',data), parent = demoActor('parent',data)
  const month = currentMonth()
  const salary = (id:string,staffId:string,note:string)=>create(id,manager,'salary',{
    status:'pending',amount:'3101',currency:'EGP',month,note,
  },{staffId})
  const receipt = (id:string,studentId:string,amount:string)=>create(id,parent,'receipt',{
    status:'pending',month,amount,currency:'EGP',purpose:'subscription',payer:'SENSITIVE-PAYER',
    attachment:'data:image/jpeg;base64,/9j/',
  },{studentId})
  const first = receipt('first','s1','2080')
  const records:Entry[] = [
    first, receipt('other','s3','8790'),receipt('sibling','s2','1919'),
    decide(receipt('public-total','s1','2010'),manager,'approved','Office response'),
    salary('teacher','t1','ONLY-TEACHER'),salary('other-teacher','t2','ONLY-SECOND'),
    salary('coordinator','a1','ONLY-COORDINATOR'),
    create('cost',manager,'expense',{direction:'expense',amount:'250',currency:'EGP',month,status:'posted',
      category:'MANAGER-EXPENSE',date:month+'-01'}),
    create('budget',manager,'budget',{amount:'300',currency:'EGP',month,note:'MANAGER-BUDGET'}),
    create('cash',manager,'paymentMethod',{active:'1',name:'ACTIVE-METHOD'}),
    create('hidden',manager,'paymentMethod',{active:'0',name:'INACTIVE-METHOD'}),
  ]
  data.entries.push(...records)
  function props(role:Role,route:Route,lang:Lang='en'):ScreenProps {
    return {
      data,actor:demoActor(role,data),student:role==='parent'?data.students[0]:undefined,lang,route,busy:false,demo:true,
      t:(a,b)=>lang==='en'?b:a,selectStudent(){},back(){},go:(name,params)=>navigation.push({name,...params}),
      toast:s=>feedback.push(s),save:async changes=>{saves.push(changes);return true},
    }
  }
  function render(role:Role,route:Route,lang:Lang='en') {
    actions.clear()
    return renderToStaticMarkup(React.createElement(ui.Language.Provider,{value:lang},
      React.createElement(FinanceScreen,props(role,route,lang))))
  }
  await context.test('a family sees only its own previous balance beside tuition',()=>{
    for (const [id,studentId,amount] of [['balance-own','s1','71700'],['balance-other','s3','81800']] as const)
      data.entries.push({id,kind:'balance',authorId:'m1',studentId,createdAt:new Date().toISOString(),
        fields:{type:'opening',status:'posted',side:'due',amount,currency:'EGP',date:'2026-01-01'}})
    const page=render('parent',{name:'payments'})
    assert.match(page,/Previously owed · 717\.00 EGP/)
    assert.doesNotMatch(page,/818\.00/)
    data.entries.splice(-2)
  })
  await context.test('access is scoped even with a complete, unfiltered local school snapshot',()=>{
    for (const lang of ['ar','en'] as const) {
      for (const name of ['payments','payroll','finance'] as const) {
        for (const role of ['visitor','teacher','parent','coordinator','manager'] as const) {
          const html = render(role,{name},lang)
          const denied = role==='visitor' || (name==='finance' && role!=='manager') ||
            (name==='payments' && role==='teacher') || (name==='payroll' && role==='parent')
          assert.equal(/غير متاحة لهذا الحساب|unavailable for this account/.test(html),denied)
          if (denied) assert.equal(actions.size,0)
          if (role!=='manager' || name!=='finance') assert.doesNotMatch(html,/MANAGER-BUDGET|MANAGER-EXPENSE/)
          if (role!=='manager') assert.doesNotMatch(html,/ONLY-SECOND|INACTIVE-METHOD/)
          if (role==='parent' || role==='teacher') assert.doesNotMatch(html,/ONLY-COORDINATOR|87\.90 EGP/)
          if (role==='parent' || role==='coordinator') assert.doesNotMatch(html,/ONLY-TEACHER/)
          if (role==='parent' && name==='payments') {
            assert.match(html,/20\.80 EGP/)
            assert.match(html,/Office response/)
            assert.doesNotMatch(html,/ACTIVE-METHOD/)
            assert.match(html,lang==='ar'?/لا توجد رسوم اشتراك مسجّلة هنا/:/No fee is on file/)
            assert.doesNotMatch(html,/19\.19 EGP/)
          }
          if (role==='coordinator' && name==='payments') assert.match(html,/87\.90 EGP/)
          if (name==='payroll' && role==='teacher') assert.match(html,/ONLY-TEACHER/)
          if (name==='payroll' && role==='coordinator') assert.match(html,/ONLY-COORDINATOR/)
          if (name==='payroll' && role==='manager') assert.match(html,/ONLY-SECOND/)
          if (name==='finance' && role==='manager') {
            assert.match(html,/MANAGER-EXPENSE/)
            assert.match(html,/MANAGER-BUDGET/)
            assert.match(html,/17\.60 EGP/)
          }
          assert.doesNotMatch(html,/base64|SENSITIVE-PAYER/)
        }
      }
    }
    assert.equal(fileCalls+saves.length+navigation.length+copied.length+printed.length,0)
  })
  await context.test('pending shortcut hides historical receipts without changing the full review route',()=>{
    for (const role of ['coordinator','manager'] as const) {
      const filtered = render(role,{name:'payments',sub:'pending'})
      assert.match(filtered,/20\.80 EGP/)
      assert.doesNotMatch(filtered,/20\.10 EGP/)
      assert.match(render(role,{name:'payments'}),/20\.10 EGP/)
    }
    const all = data.entries
    data.entries = all.filter(e=>e.kind!=='receipt' || e.fields.status!=='pending')
    try {
      assert.match(render('manager',{name:'payments',sub:'pending'}),/No receipts are awaiting review/)
      assert.match(render('coordinator',{name:'payments',sub:'pending'},'ar'),/لا توجد إيصالات قيد المراجعة/)
      assert.match(render('manager',{name:'payments'}),/20\.10 EGP/)
    } finally { data.entries = all }
    assert.equal(fileCalls+saves.length+navigation.length,0)
  })
  await context.test('receipt, change, salary and payment-method entry points have explicit actions',()=>{
    assert.match(render('parent',{name:'payments',sub:'new'}),/Separate sponsorship receipt/)
    assert.ok(actions.has('Review receipt') && !actions.has('Approve receipt'))
    assert.match(render('parent',{name:'payments',sub:'change'},'ar'),/تغيير الموعد أو المدة/)
    assert.ok(actions.has('مراجعة الإيصال'))
    assert.match(render('parent',{name:'payments',sub:'change',id:'req1'}),/unavailable for this student/)
    assert.ok(!actions.has('Review receipt'))
    assert.match(render('manager',{name:'payroll',sub:'new'}),/Find a teacher or coordinator/)
    assert.ok(actions.has('Review salary') && !actions.has('Approve salary'))
    const coordinator = render('coordinator',{name:'payroll',sub:'new'})
    assert.match(coordinator,/ACTIVE-METHOD/)
    assert.doesNotMatch(coordinator,/INACTIVE-METHOD/)
    assert.ok(actions.has('Confirm or comment') && !actions.has('New salary'))
    assert.match(render('manager',{name:'finance',sub:'methods'}),/INACTIVE-METHOD/)
    assert.ok(actions.has('New payment method'))
    assert.equal(fileCalls+saves.length+navigation.length,0)
  })
  await context.test('copy and print are explicit and use exactly the same scoped totals',async()=>{
    render('manager',{name:'finance'})
    await actions.get('Copy summary')!()
    await actions.get('Print summary')!()
    const text = statement(monthTotals(records,month,'EGP'),month,(_,s)=>s)
    assert.deepEqual(copied,[text])
    assert.deepEqual(printed,[text])
    assert.doesNotMatch(text,/SENSITIVE|base64|MANAGER-|ONLY-/)
    actions.get('Review receipts')!()
    actions.get('Salary records')!()
    assert.deepEqual(navigation,[{name:'payments'},{name:'payroll'}])
  })
  await context.test('submission hook rejects stale or unauthorized changes, guards double presses and permits retry after failure',async()=>{
    let form!:ReturnType<typeof useRecord>
    function Probe(){form=useRecord();return null}
    const actor = props('coordinator',{name:'payments'})
    let success = false
    actor.save = async changes=>{saves.push(changes);return success}
    renderToStaticMarkup(React.createElement(FinanceContext.Provider,{value:actor},React.createElement(Probe)))
    const record = decide(first,actor.actor,'approved','')
    const original = JSON.stringify(first)
    assert.equal(await form.submit(record,'saved',{...first,updatedAt:'2026-01-01T00:00:00Z'}),false)
    assert.equal(await form.submit(decide(first,manager,'approved',''),'saved',first),false)
    assert.equal(saves.length,0)
    const attempt = form.submit(record,'saved',first)
    assert.equal(await form.submit(record,'saved',first),false)
    assert.equal(await attempt,false)
    assert.equal(saves.length,1)
    assert.ok(!feedback.includes('saved'))
    success = true
    assert.equal(await form.submit(record,'saved',first),true)
    assert.deepEqual(saves[1],[{collection:'entries',record}])
    assert.equal(feedback.at(-1),'saved')
    assert.equal(JSON.stringify(first),original)
  })
})
