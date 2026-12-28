import assert from 'node:assert/strict'
import {test} from 'node:test'
import React from 'react'
import type {Academy, Entry, Lang, ScreenProps, Subscription, Ticket} from '../core/types'
import {createSeed, demoActor} from '../core/seed'
import {otherTuition, tuitionEntry} from '../billing/model'
import {create,decide} from './model'
import {lessonStart} from '../core/lessonTime'
import {deadline} from '../requests/booking'

test('payment controls require a fresh explicit action, with no real clipboard or device access',async suite=>{
  const {createRoot}=require('react-dom/client') as {
    createRoot:(host:unknown)=>{render:(element:React.ReactNode)=>void;unmount:()=>void}
  }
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
  type Props={label?:string;disabled?:boolean;text?:string;onPress?:()=>unknown;value?:string;onChangeText?:(s:string)=>void}
  const active=new Set<Props>()
  function Control(p:Props) {
    React.useLayoutEffect(()=>{active.add(p);return ()=>{active.delete(p)}},[p])
    return null
  }
  const group=({children}:React.PropsWithChildren)=>children
  const txt=({children}:React.PropsWithChildren)=>React.createElement(Control,{text:React.Children.toArray(children).join('')})
  const clipboard:string[]=[],dialed:unknown[]=[],saved:Entry[]=[]
  const navigation:ScreenProps['route'][]=[]
  const platform={OS:'android'}
  mock('../ui',{Button:Control,Choice:Control,Field:Control,NoticeBox:Control,Txt:txt,Tag:Control,
    Stack:group,Row:group,Card:group,Split:group,Empty:()=>null,Section:()=>null,Line:()=>null,c:{}})
  mock('react-native',{Platform:platform})
  mock('lucide-react-native',{})
  mock('expo-clipboard',{setStringAsync:async(s:string)=>{clipboard.push(s);return true}})
  mock('expo-intent-launcher',{startActivityAsync:async(...args:unknown[])=>{dialed.push(args)}})
  const pdf='data:application/pdf;base64,JVBERi0='
  const supportPdf='data:application/pdf;base64,JVBERi0x'
  const newPdf='data:application/pdf;base64,JVBERi0y'
  let nextFile:string|Promise<string>=pdf
  mock('../community/files',{pickFile:async()=>({attachment:await nextFile})})
  const root=createRoot({nodeType:1,tagName:'DIV',addEventListener(){},ownerDocument:{nodeType:9,addEventListener(){}}})
  suite.after(async()=>{try {await React.act(async()=>root.unmount())} finally {restore.reverse().forEach(f=>f())}})
  const {FinanceContext}=require('./common') as typeof import('./common')
  const {Parents,Reviews}=require('./payments') as typeof import('./payments')
  const {BillingSummary}=require('../billing/Summary') as typeof import('../billing/Summary')
  const {Methods}=require('./methods') as typeof import('./methods')
  const seed=createSeed(),parent=demoActor('parent',seed),manager=demoActor('manager',seed)
  const term:Subscription={id:'half',studentId:'s1',start:'2025-02-01',end:'2025-02-14',activity:'online',sessions:2,status:'expired'}
  const fee=tuitionEntry(term,{amount:'10050',currency:'EGP',cadence:'half',mode:'current'},manager.id,new Date().toISOString())
  const waiting=create('pending',parent,'receipt',{period:'half',purpose:'subscription',month:'2025-02',currency:'EGP',
    amount:'50',status:'pending'},{studentId:'s1'})
  const method=create('mobile',manager,'paymentMethod',{name:'Test wallet',active:'1',network:'vodafone',dialFormat:'transfer',
    destination:'01'+'0'.repeat(9),instructions:'Verify the payee'})
  const data={...seed,subscriptions:[term],entries:[fee,waiting,method]}
  async function show(source:Academy,screen:'family'|'office'|'methods'|'compact'='family',demo=false,ticket?:Ticket,overview=false,lang:Lang='en') {
    const props:ScreenProps={actor:screen==='family'||screen==='compact'?parent:manager,student:seed.students[0],data:source,lang,t:(ar,en)=>lang==='ar'?ar:en,
      route:{name:'payments',sub:overview?undefined:ticket?'change':'new',id:ticket?.id},demo,busy:false,toast(){},
      go(name,params){navigation.push({name,...params})},back(){},selectStudent(){},
      async save(rows){saved.push(rows[0].record as Entry);return true}}
    const page=screen==='compact'?React.createElement(BillingSummary,{p:props,compact:true}):
      screen==='family'?React.createElement(Parents):screen==='office'?React.createElement(Reviews):
      React.createElement(Methods,{close(){}})
    await React.act(async()=>root.render(React.createElement(FinanceContext.Provider,{value:props,key:screen+String(ticket?.id)+String(overview)},page)))
  }
  const shown=()=>[...active].map(p=>p.text).filter(Boolean).join('\n')
  const control=(label:string)=>[...active].find(p=>p.label===label && !p.disabled)
  const action=(label:string)=>{const fn=control(label)?.onPress;assert.ok(fn,label);return fn}
  async function press(label:string){await React.act(async()=>{await action(label)()})}
  async function attachBoth(){
    nextFile=pdf
    await press('Choose file')
    nextFile=supportPdf
    await press('Choose file')
    assert.equal(shown().match(/PDF · /g)?.length,2)
    nextFile=pdf
  }
  async function requireFreshProof(id:string){
    const before=saved.length
    assert.match(shown(),/Previous files were cleared/)
    await press('Review receipt')
    assert.ok(!control('Submit for review'))
    assert.equal(saved.length,before)
    assert.match(shown(),/Attach the main receipt for this paid request/)
    nextFile=newPdf
    await press('Choose file')
    nextFile=pdf
    assert.doesNotMatch(shown(),/Previous files were cleared/)
    await press('Review receipt')
    await press('Submit for review')
    assert.equal(saved.length,before+1)
    assert.equal(saved[before].fields.changeId,id)
    assert.equal(saved[before].fields.attachment,newPdf)
    assert.equal(saved[before].fields.supportAttachment,undefined)
  }
  async function type(label:string,s:string){
    const input=control(label)?.onChangeText
    assert.ok(input,label)
    await React.act(async()=>input(s))
  }

  const exampleFee={...fee,fields:{...fee.fields,amount:'10000'}}
  const otherApproved={...waiting,id:'approved',authorId:'second',fields:{...waiting.fields,status:'approved',amount:'3000'}}
  const otherPending={...waiting,id:'second-proof',authorId:'second',fields:{...waiting.fields,amount:'5500',
    support:'9900',payer:'PRIVATE-PAYER',walletLast4:'7884',response:'PRIVATE-REPLY'}}
  const fixture:Academy={...data,entries:[exampleFee,otherApproved,otherPending,method],notices:[]}
  const projected:Academy={...fixture,entries:[exampleFee,method],sharedTuition:otherTuition(parent,fixture)}

  await suite.test('the family sees only tuition coverage before instructions and the same amount on the transfer form',async()=>{
    for(const lang of ['ar','en'] as const)for(const demo of [false,true]){
      const ar=lang==='ar',source=demo?fixture:projected
      const facts=ar?
        /المتبقي · 70\.00 EGP.*الرسوم حتى اليوم · 100\.00 EGP.*المعتمد · 30\.00 EGP.*قيد المراجعة · 55\.00 EGP.*المطلوب سداده الآن · 15\.00 EGP.*لا تكرّر سداد/s:
        /Balance due · 70\.00 EGP.*Fees to date · 100\.00 EGP.*Approved · 30\.00 EGP.*Under review · 55\.00 EGP.*Still to cover · 15\.00 EGP.*Do not pay the amount under review again/s
      await show(source,'family',demo,undefined,true,lang)
      const summary=shown()
      assert.match(summary,facts)
      assert.equal(summary.match(/70\.00 EGP/g)?.length,1)
      assert.doesNotMatch(summary,/PRIVATE-|7884|99\.00 EGP|154\.00 EGP|second-proof/)
      assert.match(summary,ar?/للإيصال التالي · 15\.00 EGP.*Verify the payee/s:/Suggested next receipt · 15\.00 EGP.*Verify the payee/s)
      if (demo) assert.doesNotMatch(summary,/Pay outside the app|سدّد خارج التطبيق/)
      await press(ar?'تجهيز التحويل · Test wallet':'Prepare transfer · Test wallet')
      assert.equal(control(ar?'مبلغ الاشتراك · EGP':'Amount for Subscription · EGP')?.value,'15.00')
      await show(source,'compact',demo,undefined,true,lang)
      assert.match(shown(),facts)
    }
    assert.equal(clipboard.length+dialed.length+saved.length,0)
  })

  await suite.test('partial coverage spans two halves once, with a separate total for each currency',async()=>{
    const second={...term,id:'second',start:'2025-02-15',end:'2025-02-28'}
    const usd={...term,id:'dollars',start:'2025-03-01',end:'2025-03-14'}
    const price=(s:Subscription,currency:'EGP'|'USD',amount:string)=>
      tuitionEntry(s,{amount,currency,cadence:'half',mode:'current'},manager.id,fee.createdAt)
    const halves:Academy={...projected,subscriptions:[usd,second,term],
      entries:[price(second,'EGP','5000'),price(usd,'USD','1234'),price(term,'EGP','5000'),method],
      sharedTuition:[...projected.sharedTuition!,
        {studentId:'s1',month:'2025-03',currency:'USD',status:'approved',amount:'30'},
        {studentId:'s1',month:'2025-03',currency:'USD',status:'pending',amount:'304'},
        {studentId:'s2',month:'2025-02',currency:'EGP',status:'pending',amount:'2000'}]}
    for(const lang of ['ar','en'] as const){
      const ar=lang==='ar'
      await show(halves,'family',false,undefined,true,lang)
      assert.match(shown(),/70\.00 EGP.*55\.00 EGP.*15\.00 EGP.*12\.04 USD.*0\.30 USD.*3\.04 USD.*9\.00 USD/s)
      assert.equal(shown().match(/55\.00 EGP/g)?.length,1)
      const partial={...halves,sharedTuition:halves.sharedTuition!.map(c=>c.studentId==='s1'&&c.currency==='EGP'&&c.status==='pending'?
        {...c,amount:'500'}:c)}
      await show(partial,'family',false,undefined,true,lang)
      assert.match(shown(),ar?/المطلوب سداده الآن · 65\.00 EGP.*للإيصال التالي · 15\.00 EGP.*نصف شهر/s:
        /Still to cover · 65\.00 EGP.*Suggested next receipt · 15\.00 EGP.*Half month/s)
      await press(ar?'تجهيز التحويل · Test wallet':'Prepare transfer · Test wallet')
      assert.equal(control(ar?'مبلغ الاشتراك · EGP':'Amount for Subscription · EGP')?.value,'15.00')
      await show(halves,'compact',false,undefined,true,lang)
    }
    assert.equal(clipboard.length+dialed.length+saved.length,0)
  })

  await suite.test('pending coverage hides collection but keeps the balance and entry hold until approval',async()=>{
    const covered:Academy={...projected,
      lessons:['02','03'].map(day=>({...seed.lessons[0],id:day,date:'2025-02-'+day,status:'complete'})),
      evaluations:['02','03'].map(day=>({...seed.evaluations[0],id:day,studentId:'s1',lessonId:day,attendance:'present',published:true})),
      sharedTuition:[{studentId:'s1',month:'2025-02',currency:'EGP',amount:'10000',status:'pending'}]}
    for(const lang of ['ar','en'] as const){
      const ar=lang==='ar'
      await show(covered,'family',false,undefined,true,lang)
      assert.match(shown(),ar?/المعتمد · 0\.00 EGP.*قيد المراجعة · 100\.00 EGP.*لا يلزم سداد إضافي الآن · 0\.00 EGP.*توقّف دخول/s:
        /Approved · 0\.00 EGP.*Under review · 100\.00 EGP.*No further payment now · 0\.00 EGP.*Access paused/s)
      assert.doesNotMatch(shown(),/Paid in full|مسدّد بالكامل|Verify the payee|Pay outside|سدّد خارج التطبيق/)
      assert.equal(control(ar?'تجهيز التحويل · Test wallet':'Prepare transfer · Test wallet'),undefined)
      await show({...covered,sharedTuition:covered.sharedTuition!.map(c=>({...c,status:'approved'}))},'family',false,undefined,true,lang)
      assert.match(shown(),ar?/مسدّد بالكامل/:/Paid in full/)
      assert.doesNotMatch(shown(),/Access paused|توقّف دخول|Verify the payee|Under review|قيد المراجعة/)
      await show({...covered,sharedTuition:[]},'family',false,undefined,true,lang)
      assert.match(shown(),ar?/للإيصال التالي · 100\.00 EGP/:/Suggested next receipt · 100\.00 EGP/)
    }
    assert.equal(clipboard.length+dialed.length+saved.length,0)
  })

  await show({...data,entries:[method]},'family',true,undefined,true)
  assert.match(shown(),/Demo only\. Do not send money/)
  assert.match(shown(),/No fee is on file/)
  assert.ok(control('Submit a receipt'))
  assert.equal(control('Prepare transfer · Test wallet'),undefined)
  assert.doesNotMatch(shown(),/Verify the payee/)
  await show({...data,sharedTuition:[{studentId:'s1',month:'2025-02',currency:'EGP',amount:'10000',status:'pending'}]},
    'family',false,undefined,true)
  assert.match(shown(),/Under review · 100\.50 EGP.*No further payment now/s)
  assert.equal(control('Prepare transfer · Test wallet'),undefined)
  assert.doesNotMatch(shown(),/Verify the payee/)
  await show(data,'family',false,undefined,true)
  assert.ok(control('Prepare transfer · Test wallet'))
  assert.match(shown(),/Verify the payee/)
  await show(data)
  const amount='Amount for Subscription · EGP',open='Open dial screen',confirm='Confirm opening dial screen'
  assert.equal(control(amount)?.value,'100.00')
  assert.equal(control('Payment month')?.value,term.start.slice(0,7))
  await press('Trial lesson')
  assert.equal(control(amount)?.value,'')
  await press('Half month')
  await press('Test wallet')
  assert.match(shown(),/100\.00 EGP/)
  assert.equal(clipboard.length+dialed.length+saved.length,0)
  await press('Copy transfer message')
  assert.match(clipboard[0],/100\.00 EGP\nVerify the payee\nTransfer code\n\*9\*7\*/)
  await press(open)
  const old=action(confirm)
  await React.act(async()=>{control(amount)!.onChangeText!('101'); await old()})
  await React.act(async()=>{await old()})
  assert.equal(dialed.length,0)
  await press(open)
  const replaced=action(confirm)
  await show({...data,revision:data.revision+1})
  await React.act(async()=>{await replaced()})
  assert.equal(dialed.length,0)
  await press(open)
  const back=action('Back'),cancelled=action(confirm)
  await React.act(async()=>{back();await cancelled()})
  assert.equal(dialed.length,0)
  await press(open)
  const yes=action(confirm)
  await React.act(async()=>{await yes();await yes()})
  assert.deepEqual(dialed,[['android.intent.action.DIAL',{data:'tel:*9*7*'+method.fields.destination+'*101%23'}]])
  assert.equal(saved.length,0)
  await show(data,'family',true)
  assert.equal(control(open),undefined)
  platform.OS='web'
  await show(data)
  assert.equal(control(open),undefined)
  await type('Last four wallet digits (optional)','٠١٢٣')
  await type('Payer name (optional)','Test Payer')
  await press('Review receipt')
  assert.match(shown(),/•••• 0123/)
  assert.match(shown(),/Half month/)
  assert.match(shown(),/Only you and authorized office staff can see this receipt/)
  await press('Submit for review')
  await press('Prepare transfer · Test wallet')
  assert.ok(control('Copy transfer message'))
  assert.equal(saved[0].fields.period,'half')
  assert.equal(saved[0].fields.walletLast4,'0123')
  assert.equal(saved[0].fields.amount,'10100')
  assert.doesNotMatch(clipboard.join(''),/0123|Test Payer/)
  await show({...data,entries:[...data.entries,saved[0]]},'office')
  await type('Last four sender wallet digits','٠١٢٣')
  assert.match(shown(),/•••• 0123/)
  await press('Review receipt')
  assert.match(shown(),/Test Payer/)
  await show(data,'methods')
  await press('New payment method')
  await press('InstaPay')
  await type('InstaPay address or mobile number','test.only@instapay')
  await press('Save method')
  assert.equal(saved[1].fields.network,'instapay')
  assert.equal(saved[1].fields.destination,'test.only@instapay')

  const at=new Date('2027-07-14T17:00:00.125Z')
  suite.mock.timers.enable({apis:['Date'],now:at})
  const july:Subscription={...term,id:'july',start:'2027-07-01',end:'2027-07-31',status:'active'}
  const ticket:Ticket={id:'pending-change',kind:'change',changeType:'extra',status:'pending',createdAt:at.toISOString(),
    lessonId:'source',starts:'2027-07-15',duration:30,requestedDate:'2027-07-22',requestedTime:'09:00',requestedWeeks:2,
    submittedBy:parent.id,studentId:'s1',message:'Test',booking:{kind:'hold',amount:'1200',currency:'EGP',teacherId:'t1',
      sourceDate:'2027-07-16',sourceTime:'10:00',minutes:30,termId:july.id,start:july.start,end:july.end,sessions:2,
      minute:'20',occurrences:[{date:'2027-07-22',time:'09:00'},{date:'2027-07-29',time:'09:00'}]}}
  const slot=create('thursday',manager,'slot',{active:'1',day:'4',time:'09:00',duration:'60'},{staffId:'t1'})
  const activeTerm:Academy={...data,tickets:[ticket],subscriptions:[july],evaluations:[],entries:[method,slot],
    lessons:[{...seed.lessons[0],id:'source',date:'2027-07-16',time:'10:00'}]}
  const paused:Academy={...activeTerm,revision:1,subscriptions:[{...july,status:'paused'}]}
  await show(paused,'family',false,ticket)
  assert.match(shown(),/original term changed.*Do not transfer/)
  for (const label of ['Test wallet','Review receipt','Submit for review','Copy destination',open])
    assert.equal(control(label),undefined)
  await show({...activeTerm,revision:2},'family',false,ticket)
  assert.match(shown(),/12\.00 EGP/)
  assert.match(shown(),/Cairo time/)
  assert.equal(control('USD'),undefined)
  await press('Review receipt')
  assert.match(shown(),/Attach the main receipt/)
  await press('Choose file')
  platform.OS='android'
  await press('Test wallet')
  const copy=action('Copy destination')
  await press(open)
  const staleDial=action(confirm)
  await show({...paused,revision:3},'family',false,ticket)
  assert.doesNotMatch(shown(),/Destination ·|Transfer code|Verify the payee/)
  assert.equal(control(confirm),undefined)
  await React.act(async()=>{await copy();await staleDial()})
  assert.equal(clipboard.length,1)
  assert.equal(dialed.length,1)
  await show({...activeTerm,revision:4},'family',false,ticket)
  await press('Review receipt')
  const staleSubmit=action('Submit for review')
  await show({...paused,revision:5},'family',false,ticket)
  await React.act(async()=>{await staleSubmit()})
  assert.equal(saved.length,2)
  assert.equal(control('Submit for review'),undefined)
  await show({...activeTerm,revision:6},'family',false,ticket)
  await press('Review receipt')
  await press('Submit for review')
  assert.equal(saved[2].fields.changeId,ticket.id)
  assert.equal(saved[2].fields.amount,'1200')
  assert.equal(saved[2].fields.period,undefined)
  assert.equal(dialed.length,1)

  // Keep the old handlers alive across an exact deadline without refreshing.
  await show(activeTerm,'methods')
  await show(activeTerm,'family',false,ticket)
  await press('Test wallet')
  const lateCopy=action('Copy transfer message')
  await press(open)
  const lateDial=action(confirm)
  suite.mock.timers.setTime(Date.parse(deadline(ticket)!))
  await React.act(async()=>{await lateCopy();await lateDial()})
  assert.equal(clipboard.length,1)
  assert.equal(dialed.length,1)
  await show(activeTerm,'family',false,ticket)
  assert.match(shown(),/receipt window ended/i)
  assert.equal(control('Review receipt'),undefined)

  // A timely receipt survives its deadline, but approval at the actual
  // lesson start must fail even from a previously opened confirmation.
  const pending={...activeTerm,entries:[...activeTerm.entries,saved[2]]}
  await show(pending,'office')
  await press('Review receipt')
  await press('Approve receipt')
  const finalApproval=action('Confirm approval')
  suite.mock.timers.setTime(lessonStart(ticket.booking!.occurrences![0]))
  await React.act(async()=>{await finalApproval()})
  assert.equal(saved.length,3)
  assert.equal(control('Approve receipt'),undefined)
  assert.equal(control('Confirm approval'),undefined)
  assert.ok(control('Reject receipt'))
  assert.match(shown(),/already started.*review the payment manually/)
  const paid={...activeTerm,entries:[...activeTerm.entries,decide(saved[2],manager,'approved','')]}
  await show(paid,'office')
  assert.match(shown(),/Manual settlement.*no automatic refund/)
  assert.ok(control('Review payment resolution'))
  assert.equal(control('Review schedule before lessons start'),undefined)
  suite.mock.timers.setTime(lessonStart(ticket.booking!.occurrences![0])-1)
  await show(paid,'office')
  assert.ok(control('Review schedule before lessons start'))
  assert.equal(control('Review payment resolution'),undefined)
  assert.doesNotMatch(shown(),/After approving the receipt/)
  suite.mock.timers.setTime(lessonStart(ticket.booking!.occurrences![0]))
  await show(paid,'family',false,ticket)
  assert.match(shown(),/Manual settlement.*Do not pay again/)
  assert.ok(control('Contact the office'))
  assert.equal(control('Test wallet'),undefined)
  await show({...paid,revision:paid.revision+1,tickets:[{...ticket,status:'approved'}]},'family',false,ticket)
  assert.match(shown(),/Receipt approved and schedule updated/)
  assert.doesNotMatch(shown(),/Manual settlement/)
  assert.ok(control('View schedule'))
  assert.equal(control('Test wallet'),undefined)

  const refreshed={...projected,revision:projected.revision+1,
    sharedTuition:projected.sharedTuition!.filter(row=>row.status!=='pending')}
  await suite.test('a prepared or copied transfer stays fixed until the family chooses a new amount',async()=>{
    for (const shortcut of [true,false]) {
      await show(projected,'family',false,undefined,shortcut)
      await press(shortcut?'Prepare transfer · Test wallet':'Test wallet')
      const oldCopy=action('Copy transfer message')
      if (shortcut) {
        await press('Copy transfer message')
        assert.match(clipboard.at(-1)!,/Amount · 15\.00 EGP/)
      }
      const copies=clipboard.length
      await show(refreshed,'family',false,undefined,shortcut)
      assert.equal(control(amount)?.value,'15.00')
      assert.match(shown(),/suggested amount changed/i)
      assert.ok(!control('Review receipt') && !control('Copy transfer message') && !control(open))
      await React.act(async()=>{await oldCopy()})
      assert.equal(clipboard.length,copies)
      await press('Use suggested amount · 70.00 EGP')
      assert.equal(control(amount)?.value,'70.00')
      await press('Copy transfer message')
      assert.match(clipboard.at(-1)!,/Amount · 70\.00 EGP/)
      await show({...projected,revision:refreshed.revision+1},'family',false,undefined,shortcut)
      assert.equal(control(amount)?.value,'70.00')
      assert.ok(!control('Copy transfer message'))
    }
  })

  await suite.test('a PDF pins the original amount through refresh, review and submission',async()=>{
    await show(projected,'family',false,undefined,true)
    await press('Submit a receipt')
    await press('Choose file')
    const oldReview=action('Review receipt')
    await show(refreshed,'family',false,undefined,true,'ar')
    assert.equal(control('مبلغ الاشتراك · EGP')?.value,'15.00')
    assert.match(shown(),/تغيّر المبلغ المقترح/)
    assert.match(shown(),/PDF/)
    assert.ok(!control('مراجعة الإيصال'))
    await React.act(async()=>{await oldReview()})
    assert.ok(!control('حفظ الإيصال للمراجعة'))
    await press('الاحتفاظ بالمبلغ · 15.00 EGP')
    await press('مراجعة الإيصال')
    assert.match(shown(),/15\.00 EGP/)
    const oldSubmit=action('حفظ الإيصال للمراجعة')
    const count=saved.length
    await show({...refreshed,revision:refreshed.revision+1,sharedTuition:[
      {studentId:'s1',month:'2025-02',currency:'EGP',status:'pending',amount:'10000'},
    ]},'family',false,undefined,true)
    await React.act(async()=>{await oldSubmit()})
    assert.equal(saved.length,count)
    assert.match(shown(),/No payment is suggested now/)
    assert.equal(control(amount)?.value,'15.00')
    assert.ok(!control('Review receipt'))
    await press('Keep amount · 15.00 EGP')
    await press('Review receipt')
    await press('Submit for review')
    assert.equal(saved.length,count+1)
    assert.equal(saved[count].fields.amount,'1500')
    assert.equal(saved[count].fields.attachment,pdf)
  })

  await suite.test('USD tuition excludes EGP networks and changing currency requires fresh amounts',async()=>{
    const general=create('bank',manager,'paymentMethod',{name:'Bank',active:'1',instructions:'General instructions'})
    const usd={...data,tickets:[],entries:[method,general,
      tuitionEntry(term,{amount:'10000',currency:'USD',cadence:'half',mode:'current'},manager.id,fee.createdAt)]}
    await show(usd,'methods')
    await show(usd,'family',false,undefined,true)
    assert.match(shown(),/Suggested next receipt · 100\.00 USD.*General instructions/s)
    assert.doesNotMatch(shown(),/Test wallet|Verify the payee/)
    assert.ok(!control('Prepare transfer · Test wallet'))
    await press('Submit a receipt')
    assert.ok(control('Bank') && !control('Test wallet'))
    await type('Amount for Subscription · USD','99.99')
    await type('Additional sponsorship (optional) · USD','2.01')
    await press('USD')
    assert.equal(control('Amount for Subscription · USD')?.value,'99.99')
    await press('EGP')
    assert.equal(control(amount)?.value,'')
    assert.equal(control('Additional sponsorship (optional) · EGP')?.value,'')
    assert.match(shown(),/No conversion was made/)
    await press('Test wallet')
    assert.ok(!control('Copy transfer message') && !control(open))
    await press('Review receipt')
    assert.ok(!control('Submit for review'))
    await type(amount,'45')
    await press('Copy transfer message')
    assert.match(clipboard.at(-1)!,/Amount · 45\.00 EGP/)
    await press('USD')
    assert.equal(control('Amount for Subscription · USD')?.value,'')
    assert.ok(!control('Test wallet') && !control('Copy transfer message'))
    await press('Use suggested amount · 100.00 USD')
    await press('Review receipt')
    assert.match(shown(),/100\.00 USD/)
    assert.doesNotMatch(shown(),/Test wallet|EGP/)
  })

  await suite.test('the legacy reminder still allows a linked upload while a hold expires at the deadline',async()=>{
    const add='Add receipt for this request'
    suite.mock.timers.setTime(at.getTime())
    await show(activeTerm,'methods')
    await show(activeTerm,'family',false,undefined,true)
    const late=action(add),before=navigation.length
    suite.mock.timers.setTime(Date.parse(deadline(ticket)!))
    await React.act(async()=>{await late()})
    assert.equal(navigation.length,before)
    await show(activeTerm,'family',false,undefined,true)
    assert.ok(!control(add))
    assert.match(shown(),/receipt window ended/i)
    assert.doesNotMatch(shown(),/Verify the payee/)
    const legacy:Ticket={id:'legacy',kind:'change',changeType:'extra',status:'approved',receiptRequested:true,
      submittedBy:parent.id,studentId:'s1',message:'Test',createdAt:at.toISOString(),handledAt:at.toISOString()}
    const source={...activeTerm,tickets:[legacy]}
    suite.mock.timers.setTime(at.getTime()+25*3600000)
    await show(source,'family',false,undefined,true)
    assert.match(shown(),/still upload the receipt/)
    await press(add)
    assert.deepEqual(navigation.at(-1),{name:'payments',sub:'change',id:legacy.id})
    await show(source,'family',false,legacy)
    await type('Amount for Schedule change · EGP','12')
    await press('Choose file')
    await press('Review receipt')
    await press('Submit for review')
    const proof=saved.at(-1)!
    assert.equal(proof.fields.changeId,legacy.id)
    assert.equal(proof.fields.attachment,pdf)
    await show({...source,entries:[...source.entries,proof]},'family',false,undefined,true)
    assert.ok(!control(add))
    await show({...source,entries:[...source.entries,decide(proof,manager,'rejected','Please correct')]},'family',false,undefined,true)
    assert.ok(control(add))
  })

  await suite.test('a fixed USD request cannot inherit EGP files, sponsorship or wallet instructions',async()=>{
    suite.mock.timers.setTime(at.getTime())
    const dollars:Ticket={...ticket,booking:{...ticket.booking!,currency:'USD'}}
    const source={...activeTerm,tickets:[dollars]}
    await show(source,'family',false,undefined,true)
    assert.match(shown(),/12\.00 USD/)
    assert.doesNotMatch(shown(),/Test wallet|Verify the payee/)
    await press('Submit a receipt')
    await press('Schedule change')
    await type('Amount for Schedule change · EGP','20')
    await type('Additional sponsorship (optional) · EGP','5')
    await press('Test wallet')
    await press('Choose file')
    const staleCopy=action('Copy transfer message'),copies=clipboard.length
    const request=[...active].find(c=>c.label?.startsWith('Extra weekly lesson · '))?.label
    assert.ok(request)
    await press(request)
    await React.act(async()=>{await staleCopy()})
    assert.equal(clipboard.length,copies)
    assert.match(shown(),/Enter any extra sponsorship in the request currency/)
    assert.equal(control('Additional sponsorship (optional) · USD')?.value,'')
    assert.ok(!control('Test wallet') && !control('Copy transfer message'))
    await requireFreshProof(dollars.id)
    assert.equal(saved.at(-1)?.fields.currency,'USD')
    assert.equal(saved.at(-1)?.fields.amount,'1200')
    assert.equal(saved.at(-1)?.fields.support,undefined)
    assert.equal(saved.at(-1)?.fields.methodId,undefined)
  })

  await suite.test('switching between two fixed requests with the same fee retires both files',async()=>{
    suite.mock.timers.setTime(at.getTime())
    const later:Ticket={...ticket,id:'later',requestedTime:'09:30',booking:{...ticket.booking!,
      occurrences:ticket.booking!.occurrences!.map(o=>({...o,time:'09:30'}))}}
    await show({...activeTerm,tickets:[ticket,later]})
    await press('Schedule change')
    const requests=[...active].map(c=>c.label).filter((s):s is string=>!!s?.startsWith('Extra weekly lesson · '))
    assert.equal(requests.length,2)
    await press(requests[0])
    await type('Additional sponsorship (optional) · EGP','5')
    await attachBoth()
    await press('Review receipt')
    const oldSubmit=action('Submit for review'),before=saved.length
    await press('Edit receipt')
    await press(requests[1])
    await React.act(async()=>{await oldSubmit()})
    assert.equal(saved.length,before)
    await requireFreshProof(later.id)
    assert.equal(saved.at(-1)?.fields.support,'500')
  })

  await suite.test('changing purpose, currency or billing period never submits the previous optional files',async()=>{
    for (const destination of ['Schedule change','Sponsorship','USD','Half month','Next']) {
      await show(activeTerm,'methods')
      await show(activeTerm)
      await type(amount,'20')
      await type('Additional sponsorship (optional) · EGP','5')
      await attachBoth()
      await press('Subscription')
      await press('EGP')
      assert.equal(shown().match(/PDF · /g)?.length,2)
      await press(destination)
      assert.doesNotMatch(shown(),/PDF · /)
      if (destination==='USD') await type('Amount for Subscription · USD','13')
      if (destination==='Sponsorship') {
        await show(activeTerm,'family',false,undefined,false,'ar')
        assert.match(shown(),/أزلنا المرفقات السابقة/)
        await show(activeTerm)
        await press('Subscription')
      }
      const before=saved.length
      await press('Review receipt')
      await press('Submit for review')
      assert.equal(saved.length,before+1)
      const f=saved[before].fields
      assert.equal(f.attachment,undefined)
      assert.equal(f.supportAttachment,undefined)
      assert.equal(f.amount,destination==='USD'?'1300':'2000')
    }
  })

  await suite.test('a late main or sponsorship picker cannot supply proof after a request switch',async()=>{
    suite.mock.timers.setTime(at.getTime())
    for (const support of [false,true]) {
      await show(activeTerm,'methods')
      await show(activeTerm)
      await press('Schedule change')
      const request=[...active].find(c=>c.label?.startsWith('Extra weekly lesson · '))?.label
      assert.ok(request)
      if (support) {
        await press(request)
        await type('Additional sponsorship (optional) · EGP','5')
        await press('Choose file')
      }
      let complete!:(file:string)=>void
      nextFile=new Promise<string>(resolve=>{complete=resolve})
      let pending:unknown
      await React.act(async()=>{pending=action('Choose file')()})
      assert.ok(!control('Review receipt'))
      await press(request)
      if (support) await press(request) // Even returning to the original request needs a fresh choice.
      await React.act(async()=>{complete(support?supportPdf:pdf);await pending})
      await requireFreshProof(ticket.id)
    }
  })
})
