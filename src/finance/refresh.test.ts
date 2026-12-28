import assert from 'node:assert/strict'
import {test} from 'node:test'
import React from 'react'
import type {Academy, Entry, Mutation, Role, Route, ScreenProps} from '../core/types'
import {createSeed, demoActor} from '../core/seed'
import {applyBatch, StaleData} from '../core/records'
import {acknowledge, create, currentMonth, decide, edit} from './model'

// Keep the actual components and React hooks mounted as the shell replaces snapshots.
// Controls register their currently committed props. The host emits no DOM or native views.
test('finance workflows across refresh, conflict and sign-out',async suite=>{
  const {createRoot} = require('react-dom/client') as {
    createRoot:(container:unknown)=>{render:(node:React.ReactNode)=>void;unmount:()=>void}
  }
  const globals = globalThis as Record<string,unknown>
  const restore:Array<()=>void> = []
  for (const [name,value] of Object.entries({window:{HTMLIFrameElement:class {}},IS_REACT_ACT_ENVIRONMENT:true})) {
    const old = Object.getOwnPropertyDescriptor(globals,name)
    Object.defineProperty(globals,name,{configurable:true,value})
    restore.push(()=>{if (old) Object.defineProperty(globals,name,old); else delete globals[name]})
  }
  function substitute(name:string,exports:unknown) {
    const id = require.resolve(name), prior = require.cache[id]
    require.cache[id] = {id,filename:id,loaded:true,exports} as NodeModule
    suite.after(()=>{if (prior) require.cache[id]=prior; else delete require.cache[id]})
  }
  type Control = {
    label?:string; text?:string; value?:string; disabled?:boolean; editable?:boolean
    onPress?:()=>unknown; onChangeText?:(value:string)=>void
  }
  const controls = new Set<Control>()
  function Control(props:Control) {
    React.useLayoutEffect(()=>{
      controls.add(props)
      return ()=>{controls.delete(props)}
    },[props])
    return null
  }
  const Group = ({children}:React.PropsWithChildren)=>children
  const Txt = ({children}:React.PropsWithChildren)=>React.createElement(Control,{text:React.Children.toArray(children).join('')})
  let exports = 0
  substitute('../ui',{
    Button:Control,Choice:Control,Field:Control,NoticeBox:Control,Tag:Control,Txt,
    Tile:({title,onPress}:{title:string;onPress:()=>void})=>React.createElement(Control,{label:title,onPress}),
    accents:require('../ui/palette').accents,
    Card:Group,Row:Group,Split:Group,Stack:Group,Section:()=>null,Line:()=>null,Empty:()=>null,c:{},
  })
  substitute('react-native',{Platform:{OS:'web'},Image:()=>React.createElement(Control,{text:'Proof open'})})
  substitute('lucide-react-native',{})
  substitute('expo-clipboard',{setStringAsync:async()=>{exports++;return true}})
  substitute('../community/files',{exportFile:async()=>{exports++}})
  substitute('./print',{printSummary:async()=>{exports++}})
  const {FinanceScreen} = require('./index') as typeof import('./index')
  const root = createRoot({nodeType:1,tagName:'DIV',addEventListener(){},ownerDocument:{nodeType:9,addEventListener(){}}})
  suite.after(async()=>{
    try {await React.act(async()=>root.unmount())} finally {restore.forEach(fn=>fn())}
  })
  const seed = createSeed()
  const manager = demoActor('manager',seed), parent = demoActor('parent',seed)
  const month = currentMonth()
  const amount = {amount:'10000',month,currency:'EGP'}
  const proof = create('a',parent,'receipt',{...amount,status:'pending',purpose:'subscription',
    attachment:'data:image/jpeg;base64,/9j/'},{studentId:'s1'})
  const split = edit(proof,{...proof.fields,support:'2000',supportAttachment:'data:image/png;base64,iVBORw0KGgo='})
  const unsplit = {...proof,id:'competing',fields:{...proof.fields,amount:'12000'}}
  const saves:Mutation[][] = []
  let success = true
  const snapshot = (...entries:Entry[]):Academy=>({...seed,entries})
  const update = (data:Academy,...entries:Entry[])=>applyBatch(data,entries.map(record=>({collection:'entries',record})))
  async function render(role:Role,route:Route,data:Academy,lang:ScreenProps['lang']='en') {
    const props:ScreenProps = {
      data,actor:demoActor(role,data),route,student:role==='parent'?data.students[0]:undefined,
      demo:true,busy:false,lang,t:(ar,en)=>lang==='ar'?ar:en,toast(){},selectStudent(){},go(){},back(){},
      save:async changes=>{saves.push(changes);return success},
    }
    await React.act(async()=>root.render(React.createElement(FinanceScreen,props)))
  }
  const text = ()=>[...controls].map(c=>c.text).filter(Boolean).join('\n')
  const has = (label:string)=>[...controls].some(c=>c.label===label && c.onPress && !c.disabled)
  function button(label:string) {
    const control = [...controls].find(c=>c.label===label && c.onPress && !c.disabled)
    assert.ok(control?.onPress,'Expected an enabled button for '+label)
    return control.onPress
  }
  async function press(label:string) {await React.act(async()=>{await button(label)()})}
  function field(label:string) {
    const control = [...controls].find(c=>c.label===label && c.onChangeText)
    assert.ok(control?.onChangeText,'Expected field '+label)
    return control
  }
  async function type(label:string,value:string) {
    const input = field(label)
    assert.notEqual(input.editable,false)
    await React.act(async()=>input.onChangeText!(value))
  }
  async function reset() {
    await React.act(async()=>root.render(null))
    controls.clear()
    saves.length=0
    success=true
  }
  for (const role of ['coordinator','manager'] as const) for (const approve of [true,false]) {
    await suite.test(role+' retires '+(approve?'approval':'rejection')+' on Back before React commits',async()=>{
      await reset()
      await render(role,{name:'payments'},snapshot(proof))
      await press('Review receipt')
      const reply = 'Reply to family (required for rejection)'
      await type(reply,'Please confirm the reference')
      const choose = button(approve?'Approve receipt':'Reject receipt')
      const staleEdit = field(reply).onChangeText!
      await React.act(async()=>{choose()})
      const back = button('Back')
      const confirm = button(approve?'Confirm approval':'Confirm rejection')
      await React.act(async()=>{back();await Promise.resolve();await confirm()})
      assert.equal(saves.length,0)
      await press(approve?'Reject receipt':'Approve receipt')
      const next = approve?'Confirm rejection':'Confirm approval'
      await React.act(async()=>{choose();back();staleEdit('wrong reply');await confirm()})
      assert.ok(has(next))
      assert.equal(field(reply).value,'Please confirm the reference')
      assert.equal(saves.length,0)
      await press(next)
      assert.equal(saves.length,1)
      assert.equal((saves[0][0].record as Entry).fields.status,approve?'rejected':'approved')
    })
  }
  for (const destination of ['Approved','New salary','USD','Payment methods','Record expense']) {
    await suite.test('queued confirmation expires on switching to '+destination+' before React commits',async()=>{
      await reset()
      let action = 'Confirm approval'
      if (destination==='Approved') {
        await render('manager',{name:'payments'},snapshot(proof))
        await press('Review receipt')
        await press('Approve receipt')
      } else if (destination==='New salary') {
        const salary = create('salary',manager,'salary',{...amount,status:'pending'},{staffId:'t1'})
        await render('manager',{name:'payroll'},snapshot(salary))
        await press('Review salary')
        await press('Approve salary')
      } else {
        const expense = create('expense',manager,'expense',{...amount,date:month+'-01',direction:'expense',category:'Books',status:'posted'})
        await render('manager',{name:'finance'},snapshot(expense))
        await press('Void entry')
        await type('Reason to void','Duplicate entry')
        action = 'Confirm void'
      }
      const leave = button(destination), confirm = button(action)
      await React.act(async()=>{leave();await Promise.resolve();await confirm()})
      assert.equal(saves.length,0)
      await React.act(async()=>{await confirm()})
      assert.equal(saves.length,0)
    })
  }
  await suite.test('opening a split receipt warns about the same proof on an approved full payment',async()=>{
    await reset()
    await render('coordinator',{name:'payments'},snapshot(split,decide(unsplit,manager,'approved','')))
    await press('Review receipt')
    assert.match(text(),/100\.00 EGP/)
    assert.match(text(),/\b20\.00 EGP/)
    assert.match(text(),/120\.00 EGP/)
    assert.match(text(),/same main receipt file.*separate installment/)
    await press('Approve receipt')
    assert.match(text(),/same main receipt file.*separate installment/)
    assert.equal(saves.length,0)
    await press('Confirm approval')
    assert.equal(saves.length,1)
    assert.equal(saves[0][0].record.id,split.id)
  })
  await suite.test('the notice identifies a sponsorship file used as main proof in both languages',async()=>{
    const other = edit(unsplit,{...unsplit.fields,attachment:split.fields.supportAttachment})
    for (const lang of ['ar','en'] as const) {
      await reset()
      await render('manager',{name:'payments'},snapshot(split,decide(other,manager,'approved','')),lang)
      await press(lang==='ar'?'مراجعة الإيصال':'Review receipt')
      assert.match(text(),lang==='ar'?/ملف إيصال الدعم.*دفعة منفصلة/:/same sponsorship file.*separate installment/)
      assert.equal(saves.length,0)
    }
  })
  await suite.test('similar amounts without proof files still warn and allow separate installments',async()=>{
    await reset()
    const entry = create('first',parent,'receipt',{...amount,status:'pending',purpose:'subscription'},{studentId:'s1'})
    await render('manager',{name:'payments'},snapshot(entry,{...entry,id:'second'}))
    await press('Review receipt')
    assert.match(text(),/same amount, purpose and month/)
    assert.doesNotMatch(text(),/same (main receipt|sponsorship) file/)
    await press('Approve receipt')
    await press('Confirm approval')
    assert.equal(saves.length,1)
  })
  for (const match of ['approved','pending','rejected','unrelated'] as const) {
    await suite.test('reviewing a receipt requires fresh confirmation after '+match+' activity',async()=>{
      await reset()
      const before = snapshot(proof)
      const view = (data:Academy)=>render('coordinator',{name:'payments'},data)
      const other = {...proof,id:'b'}
      const after = match==='unrelated' ? {...before,revision:before.revision+1} :
        update(before,match==='pending'?other:decide(other,manager,match,'Checked'))
      await view(before)
      await press('Review receipt')
      const reply = 'Reply to family (required for rejection)'
      await type(reply,'Checked the proof')
      await press('Approve receipt')
      assert.doesNotMatch(text(),/Another receipt/)
      const oldConfirm = button('Confirm approval')
      // A network failure with the same snapshot preserves the actual draft and stage.
      success=false
      await press('Confirm approval')
      assert.ok(has('Confirm approval'))
      assert.equal(saves.length,1)
      success=true
      await view(after)
      assert.ok(!has('Confirm approval'))
      assert.ok(has('Approve receipt'))
      assert.equal(field(reply).value,'Checked the proof')
      assert.match(text(),/Records changed/)
      assert.equal(text().includes('Another receipt'),match==='pending' || match==='approved')
      await React.act(async()=>{await oldConfirm()})
      assert.equal(saves.length,1)
      await press('Approve receipt')
      await press('Confirm approval')
      assert.equal(saves.length,2)
      const saved = saves[1][0].record as Entry
      assert.equal(saved.id,'a')
      assert.equal(saved.fields.status,'approved')
      assert.equal(saved.fields.response,'Checked the proof')
    })
  }
  await suite.test('editing or removing method instructions invalidates selection and receipt preview',async()=>{
    await reset()
    const method = create('cash',manager,'paymentMethod',{name:'Office desk',active:'1',instructions:'Original instructions'})
    const view = (data:Academy)=>render('parent',{name:'payments',sub:'new'},data)
    let data = snapshot(method)
    await view(data)
    await type('Amount for Subscription · EGP','125.10')
    await press('Office desk')
    assert.match(text(),/Original instructions/)
    const corrected = edit(method,{...method.fields,instructions:'Use the new desk'})
    data=update(data,corrected)
    await view(data)
    assert.doesNotMatch(text(),/Original instructions/)
    assert.match(text(),/Use the new desk/)
    assert.ok(!has('Review receipt'))
    await press('Office desk')
    await press('Review receipt')
    assert.match(text(),/Use the new desk/)
    const oldSubmit = button('Submit for review')
    const removed = edit(corrected,{name:'Office desk',active:'1'})
    data=update(data,removed)
    await view(data)
    assert.doesNotMatch(text(),/Original instructions|Use the new desk/)
    assert.equal(field('Amount for Subscription · EGP').value,'125.10')
    assert.ok(!has('Submit for review') && !has('Review receipt'))
    await React.act(async()=>{await oldSubmit()})
    assert.equal(saves.length,0)
    await press('Office desk')
    await press('Review receipt')
    data=update(data,edit(removed,{...removed.fields,instructions:'Third instruction'}))
    await view(data)
    assert.match(text(),/Third instruction/)
    assert.ok(!has('Submit for review') && !has('Review receipt'))
    await press('Office desk')
    await press('Review receipt')
    await press('Submit for review')
    const saved = saves[0][0].record as Entry
    assert.equal(saved.fields.methodName,'Office desk')
    assert.equal(saved.fields.amount,'12510')
    assert.equal(saved.fields.instructions,undefined)
  })
  await suite.test('an untyped change can be rejected, but never linked or approved',async()=>{
    await reset()
    const request = {...seed.tickets[0],studentId:'s1',submittedBy:parent.id,changeType:undefined}
    const linked = edit(proof,{...proof.fields,purpose:'change',changeId:request.id})
    const data = {...snapshot(linked),tickets:[request]}
    await render('parent',{name:'payments',sub:'change',id:request.id},data)
    assert.match(text(),/unavailable for this student/)
    assert.ok(!has('Review receipt'))
    await render('coordinator',{name:'payments'},data)
    await press('Review receipt')
    assert.match(text(),/ineligible for approval/)
    assert.ok(!has('Approve receipt'))
    await type('Reply to family (required for rejection)','Check the request type')
    await press('Reject receipt')
    await press('Confirm rejection')
    assert.equal((saves[0][0].record as Entry).fields.status,'rejected')
  })
  await suite.test('a queued edit cannot change the staff, currency or category of a reviewed record',async()=>{
    await reset()
    await render('manager',{name:'payroll',sub:'new'},snapshot())
    await press('Ahmed El Khatib · Teacher · t1')
    await type('Amount · EGP','100.72')
    const staff = button('Mariam Hamdi · Teacher · t2')
    const currency = button('USD')
    const next = button('Review salary')
    await React.act(async()=>{next();await Promise.resolve();staff();currency()})
    assert.match(text(),/Ahmed El Khatib · t1/)
    assert.match(text(),/100\.72 EGP/)
    await press('Save for review')
    const salary = saves[0][0].record as Entry
    assert.equal(salary.staffId,'t1')
    assert.equal(salary.fields.currency,'EGP')
    await reset()
    await render('manager',{name:'finance'},snapshot())
    await press('Record expense')
    await type('Category','Books')
    await type('Amount · EGP','100.72')
    const change = field('Category').onChangeText!
    const review = button('Review entry')
    await React.act(async()=>{review();change('Other')})
    assert.match(text(),/Books/)
    await press('Save entry')
    assert.equal((saves[0][0].record as Entry).fields.category,'Books')
    await reset()
    await render('parent',{name:'payments',sub:'new'},snapshot())
    await type('Amount for Subscription · EGP','100.72')
    const changeCurrency = button('USD')
    await press('Review receipt')
    await React.act(async()=>{changeCurrency()})
    assert.doesNotMatch(text(),/USD/)
    await press('Submit for review')
    assert.equal((saves[0][0].record as Entry).fields.currency,'EGP')
  })
  await suite.test('editing and discarding retire queued financial actions in the same batch',async()=>{
    async function dismiss(back:string,save:string) {
      const leave = button(back), commit = button(save)
      await React.act(async()=>{leave();await commit()})
      assert.equal(saves.length,0,save)
      assert.ok(!has(save))
    }
    await reset()
    await render('parent',{name:'payments',sub:'new'},snapshot())
    await type('Amount for Subscription · EGP','150')
    await press('Review receipt')
    await dismiss('Edit receipt','Submit for review')
    assert.equal(field('Amount for Subscription · EGP').value,'150')
    await reset()
    await render('manager',{name:'finance'},snapshot())
    await press('Record expense')
    await type('Amount · EGP','45')
    await type('Category','Books')
    await press('Review entry')
    await dismiss('Edit','Save entry')
    await reset()
    const entry = create('expense',manager,'expense',{...amount,date:month+'-01',direction:'expense',category:'Books',status:'posted'})
    await render('manager',{name:'finance'},snapshot(entry))
    await press('Void entry')
    await type('Reason to void','Duplicate entry')
    await dismiss('Back','Confirm void')
    await reset()
    await render('manager',{name:'payroll',sub:'new'},snapshot())
    await press('Ahmed El Khatib · Teacher · t1')
    await type('Amount · EGP','250')
    await press('Review salary')
    await dismiss('Edit','Save for review')
    await reset()
    const salary = create('salary',manager,'salary',{...amount,status:'pending'},{staffId:'t1'})
    await render('manager',{name:'payroll'},snapshot(salary))
    await press('Review salary')
    await press('Approve salary')
    await dismiss('Back','Confirm approval')
    await type('Reply (required to void)','Duplicate entry')
    await press('Void salary')
    await dismiss('Back','Confirm void')
    await reset()
    await render('manager',{name:'finance',sub:'methods'},snapshot())
    await press('New payment method')
    await type('Method name','Office')
    await press('Cancel')
    await dismiss('Discard changes','Save method')
  })
  await suite.test('expense preview and void confirmation reset without losing input',async()=>{
    await reset()
    const view = (data:Academy)=>render('manager',{name:'finance'},data)
    const before = snapshot()
    await view(before)
    await press('Record expense')
    await type('Category','Books')
    await type('Amount · EGP','120.50')
    await press('Review entry')
    const stale = button('Save entry')
    await view({...before,revision:before.revision+1})
    assert.equal(field('Category').value,'Books')
    assert.equal(field('Amount · EGP').value,'120.50')
    assert.ok(!has('Save entry'))
    await React.act(async()=>{await stale()})
    await reset()
    const entry = create('expense',manager,'expense',{...amount,date:month+'-01',direction:'expense',category:'Books',status:'posted'})
    const selected = snapshot(entry)
    await view(selected)
    await press('Void entry')
    await type('Reason to void','Correction')
    const staleVoid = button('Confirm void')
    await view({...selected,revision:selected.revision+1})
    assert.ok(!has('Confirm void'))
    await React.act(async()=>{await staleVoid()})
    await press('Void entry')
    assert.equal(field('Reason to void').value,'Correction')
    assert.equal(saves.length,0)
  })
  await suite.test('new and edited budgets reveal the winning value without resubmission',async()=>{
    for (const editing of [false,true]) {
      await reset()
      const old = create('budget',manager,'budget',amount)
      const before = editing ? snapshot(old) : snapshot()
      const winner = edit(old,{...old.fields,amount:'20000'})
      const view = (data:Academy)=>render('manager',{name:'finance'},data)
      await view(before)
      await press(editing?'Edit budget':'Set budget')
      await type('Amount · EGP','300')
      await press('Review budget')
      const stale = button('Save budget')
      await view(update(before,winner))
      assert.ok(!has('Save budget') && !has('Review budget'))
      assert.equal(field('Amount · EGP').value,'300')
      assert.match(text(),/200\.00 EGP/)
      await React.act(async()=>{await stale()})
      await press('Discard draft and view current budget')
      assert.match(text(),/200\.00 EGP/)
      await press('Edit budget')
      assert.equal(field('Amount · EGP').value,'200.00')
      assert.equal(saves.length,0)
    }
  })
  await suite.test('salary collision and pending approval show fresh salary and staff comment',async()=>{
    await reset()
    const before = snapshot()
    const winner = create('payroll',manager,'salary',{...amount,status:'pending'},{staffId:'t1'})
    const after = update(before,winner)
    const view = (data:Academy)=>render('manager',{name:'payroll',sub:'new'},data)
    await view(before)
    await press('Ahmed El Khatib · Teacher · t1')
    await type('Amount · EGP','222')
    await press('Review salary')
    const oldSave = button('Save for review')
    await view(after)
    assert.ok(!has('Save for review') && !has('Review salary'))
    assert.equal(field('Amount · EGP').value,'222')
    assert.match(text(),/100\.00 EGP/)
    await React.act(async()=>{await oldSave()})
    await press('Discard draft and view saved salary')
    await press('Review salary')
    await type('Reply (required to void)','Initial reply')
    await press('Approve salary')
    const stale = button('Confirm approval')
    await view(update(after,acknowledge(winner,'Please check this amount')))
    assert.ok(!has('Confirm approval'))
    assert.match(text(),/Please check this amount/)
    assert.equal(field('Respond to the staff comment').value,'Initial reply')
    await React.act(async()=>{await stale()})
    assert.equal(saves.length,0)
  })
  await suite.test('loss of access unmounts an open proof and blocks stale copy, print and export actions',async()=>{
    await reset()
    const data = snapshot(proof)
    await render('manager',{name:'payments'},data)
    await press('Review receipt')
    await press('View image')
    assert.match(text(),/Proof open/)
    const download = button('Download copy')
    await render('visitor',{name:'payments'},data)
    assert.doesNotMatch(text(),/Proof open/)
    assert.ok(!has('Download copy'))
    await React.act(async()=>{await download()})
    await render('manager',{name:'payments'},data)
    assert.doesNotMatch(text(),/Proof open/)
    await render('manager',{name:'finance'},data)
    const copy = button('Copy summary'), print = button('Print summary')
    await render('visitor',{name:'finance'},data)
    assert.ok(!has('Copy summary') && !has('Print summary'))
    await React.act(async()=>{await copy();await print()})
    assert.equal(exports,0)
    assert.equal(saves.length,0)
  })

  // Drive the real session hook as well as the screens. Both storage adapters below
  // are in memory. The HTTP and SQLite contract is exercised in server/finance.test.ts.
  let session!:import('../core/session').Session
  let demo = false, school = snapshot(), role:Role = 'manager'
  let expired:'refresh'|'save'|'reload'|undefined
  let writes = 0, attempts = 0, cleared = false
  function store(next:Academy,revision:number) {
    attempts++
    if (school.revision!==revision) throw new StaleData()
    writes++
    school=next
  }
  const state = ()=>({actor:demoActor(role,school),data:school})
  substitute('@react-native-async-storage/async-storage',{
    getItem:async(key:string)=>key.includes('role')?role:key.includes('lang')?'en':null,
  })
  substitute('../core/local',{
    loadLocal:async()=>school,storeLocal:async(next:Academy,revision:number)=>store(next,revision),
    restoreToken:async()=>'synthetic-session',saveToken:async(value?:string)=>{cleared=value===undefined},
  })
  substitute('../core/client',{get demo(){return demo},api:{
    health:async()=>({emailLogin:false}),
    state:async()=>{
      if (expired==='refresh' || expired==='reload') throw new Error('UNAUTHORIZED')
      return state()
    },
    save:async(_:string,revision:number,changes:Mutation[])=>{
      if (expired==='save') throw new Error('UNAUTHORIZED')
      store(applyBatch(school,changes),revision)
      return state()
    },
  }})
  const {useSession} = require('../core/session') as typeof import('../core/session')
  function SessionScreen({route}:{route:Route}) {
    session=useSession()
    if (!session.ready) return null
    return React.createElement(FinanceScreen,{...session,route,go(){},back(){}})
  }
  async function mount(local:boolean,actor:Role,route:Route,...entries:Entry[]) {
    await reset()
    demo=local
    role=actor
    expired=undefined
    school=snapshot(...entries)
    writes=attempts=0
    cleared=false
    await React.act(async()=>root.render(React.createElement(SessionScreen,{route})))
    assert.equal(session.ready,true)
    assert.equal(session.actor.role,actor)
    assert.equal(session.demo,local)
  }
  for (const local of [false,true]) {
    const mode = local?'demo':'connected'
    for (const [description,entry,matching] of [
      ['identical amounts',proof,{...proof,id:'competing'}],
      ['a changed sponsorship split',split,unsplit],
    ] as const) {
      await suite.test(mode+' session warns after a competing approval with '+description+' without replaying it',async()=>{
        await mount(local,'coordinator',{name:'payments'},entry)
        await press('Review receipt')
        await press('Approve receipt')
        assert.doesNotMatch(text(),/Another receipt/)
        school=update(school,matching)
        school=update(school,decide(matching,manager,'approved',''))
        await press('Confirm approval')
        assert.equal(attempts,1)
        assert.equal(writes,0)
        assert.equal(session.collision?.fresh.data.revision,school.revision)
        await React.act(async()=>session.loadFresh())
        assert.match(text(),/same main receipt file.*separate installment/)
        assert.ok(!has('Confirm approval'))
        assert.equal(writes,0)
        await press('Approve receipt')
        assert.match(text(),/same main receipt file.*separate installment/)
        await press('Confirm approval')
        assert.equal(writes,1)
      })
    }
    for (const kind of ['budget','salary'] as const) {
      await suite.test(mode+' session keeps one '+kind+' and displays the winning amount after a conflict',async()=>{
        const budget = kind==='budget'
        await mount(local,'manager',budget?{name:'finance'}:{name:'payroll',sub:'new'})
        await press(budget?'Set budget':'Ahmed El Khatib · Teacher · t1')
        await type('Amount · EGP','333')
        await press(budget?'Review budget':'Review salary')
        const winner = budget ? create('winner',manager,kind,amount) :
          create('winner',manager,kind,{...amount,status:'pending'},{staffId:'t1'})
        school=update(school,winner)
        await press(budget?'Save budget':'Save for review')
        assert.equal(attempts,1)
        assert.equal(writes,0)
        assert.ok(session.collision)
        assert.notEqual(session.collision.changes[0].record.id,winner.id)
        await React.act(async()=>session.loadFresh())
        assert.equal(session.collision,undefined)
        assert.equal(field('Amount · EGP').value,'333')
        assert.match(text(),/100\.00 EGP/)
        await press(budget?'Discard draft and view current budget':'Discard draft and view saved salary')
        assert.match(text(),/100\.00 EGP/)
        assert.deepEqual(session.data.entries,[winner])
        assert.equal(attempts,1)
      })
    }
  }
  for (const step of ['refresh','save','reload'] as const) {
    await suite.test('authenticated 401 on '+step+' removes financial UI, session, proof and conflict',async()=>{
      await mount(false,'manager',{name:'payments'},proof)
      await press('Review receipt')
      await press('View image')
      await press('Approve receipt')
      const download = button('Download copy')
      assert.match(text(),/Proof open/)
      expired=step
      if (step==='reload') school=update(school,{...proof,id:'competing'})
      if (step==='refresh') await React.act(async()=>{await session.refresh()})
      else await press('Confirm approval')
      assert.equal(session.actor.role,'visitor')
      assert.deepEqual(session.data.entries,[])
      assert.equal(session.student,undefined)
      assert.equal(session.collision,undefined)
      assert.equal(cleared,true)
      assert.equal(writes,0)
      await React.act(async()=>{session.loadFresh();await download()})
      assert.equal(exports,0)
      assert.doesNotMatch(text(),/Proof open/)
      assert.ok(!has('Confirm approval') && !has('Download copy'))
    })
  }
})
