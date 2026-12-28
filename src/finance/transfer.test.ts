import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createSeed, demoActor} from '../core/seed'
import type {Entry, T, Ticket} from '../core/types'
import {authorizeFinance} from '../../server/finance.ts'
import {applyBatch} from '../core/records'
import {create, decide, makeReceipt, prepare, selectedMethod, type ReceiptDraft} from './model'
import {visibleFinance} from './policy'
import {dialData, maskedWallet, normalizeDestination, transferPreview, transferTotal, validTransferSettings, walletSuffix} from './transfer'

const seed = createSeed()
const manager = demoActor('manager',seed), parent = demoActor('parent',seed)
const en:T=(_,s)=>s, ar:T=s=>s
// Synthetic values only. No real operator or dial handler is contacted.
const mobile = '01'+'0'.repeat(9)
const method = create('method',manager,'paymentMethod',{network:'vodafone',destination:mobile,active:'1',
  dialFormat:'transfer',instructions:'Check the recipient',name:'Test desk'})
const data = {...seed,entries:[method]}
const draft:ReceiptDraft = {studentId:'s1',month:'2026-12',purpose:'subscription',currency:'EGP',amount:'99.99',
  support:'0.01',payer:'Test Payer',walletLast4:'٠١٢٣',method,attachment:'',supportAttachment:'',changeId:''}
const change = (e:Entry,fields:Entry['fields'])=>({...e,fields:{...e.fields,...fields}})

test('exact combined amount, safe wallet menu or whole EGP format and confirmed message only',()=>{
  const total=transferTotal('٩٩٫٩٩','0.01')
  assert.equal(total,'10000')
  assert.equal(transferTotal('01.01',''), '101')
  assert.equal(transferTotal('1.234',''),undefined)
  assert.equal(transferTotal('2','-1'),undefined)
  assert.equal(transferTotal('9999999999999999.99','1'),undefined)
  for (const t of [ar,en]) {
    const preview:NonNullable<ReturnType<typeof transferPreview>> = transferPreview(method,total,'EGP',t)!
    assert.equal(preview.code,'*9*7*'+mobile+'*100#')
    for (const part of [preview.code,mobile,'100.00 EGP','Check the recipient']) assert.ok(preview.message.includes(part))
    assert.doesNotMatch(preview.message,/Payer|0123|s1|base64|PIN|@/i)
    assert.equal(dialData(method,total!,'EGP',t,preview.message),'tel:*9*7*'+mobile+'*100%23')
    assert.equal(dialData(method,'20000','EGP',t,preview.message),undefined)
    assert.equal(dialData(change(method,{instructions:'changed'}),total!,'EGP',t,preview.message),undefined)
    assert.equal(dialData(method,total!,'EGP',t,''),undefined)
  }
  for (const amount of ['1','101','6000001','900000000000000000']) {
    const preview=transferPreview(method,amount,'EGP',en)!
    assert.equal(preview.code,undefined)
    assert.equal(dialData(method,amount,'EGP',en,preview.message),undefined)
  }
  for (const [network,code] of [['orange','*7115#'],['etisalat','*777#'],['vodafone','*9#']]) {
    const menu=change(method,{network,dialFormat:'menu'})
    const preview=transferPreview(menu,'101','EGP',en)!
    assert.equal(preview.code,code)
    assert.ok(preview.message.includes('Wallet menu\n'+code))
    assert.ok(preview.message.includes('1.01 EGP'))
    assert.ok(prepare(manager,seed,menu).changes)
  }
  const insta=create('ipa',manager,'paymentMethod',{network:'instapay',destination:'test.only@instapay',name:'Test',active:'1'})
  assert.ok(prepare(manager,seed,insta).changes)
  const preview=transferPreview(insta,total,'EGP',en)!
  assert.match(preview.message,/InstaPay.*\nDestination · test.only@instapay\nAmount · 100\.00 EGP/)
  assert.equal(preview.code,undefined)
  assert.equal(dialData(insta,total!,'EGP',en,preview.message),undefined)
  assert.equal(transferPreview(method,total,'USD',en),undefined)
  assert.equal(transferPreview(change(method,{active:'0'}),total,'EGP',en),undefined)
})

test('manager settings fail closed on unknown formats, destinations, secrets and duplicate methods',()=>{
  assert.equal(prepare(parent,seed,{...method,authorId:parent.id}).issue,'denied')
  assert.equal(visibleFinance(parent,change(method,{active:'0'}),data),false)
  assert.equal(normalizeDestination('+20 '+mobile.slice(1)),mobile)
  assert.equal(normalizeDestination('sample@InstaPay'),'sample@instapay')
  const invalid:Entry['fields'][]=[{destination:'*9#'},{destination:mobile+'#'},{destination:'tel:'+mobile},
    {destination:'sample@instapay'},{destination:mobile+';1'},{network:'orange'},{network:'instapay'},
    {dialFormat:'*999#'},{network:'unknown'},{name:'PAY '+mobile},{instructions:'pin 0000'},
    {instructions:'*7#'},{instructions:'other@instapay'},{instructions:'Sample\u202e'},{instructions:'https://example.invalid'}]
  for (const fields of invalid) {
    const bad=change(method,fields)
    assert.equal(validTransferSettings(bad.fields),false)
    assert.equal(transferPreview(bad,'1200','EGP',en),undefined)
    assert.equal(prepare(manager,seed,bad).issue,'invalid')
  }
  assert.equal(prepare(manager,data,change({...method,id:'copy'},{name:'Other desk'})).issue,'duplicate')
  assert.equal(prepare(manager,seed,change(method,{pin:'0000'})).issue,'invalid')
})

test('receipt variants, payer privacy, version check and immutable office review through server policy',()=>{
  assert.equal(walletSuffix('١٢٣٤'),'1234')
  assert.equal(walletSuffix(mobile),'0000')
  assert.equal(walletSuffix('123456'),undefined)
  assert.equal(maskedWallet(mobile),'')
  assert.equal(maskedWallet('0000'),'•••• 0000')
  for (const period of ['full','half','trial'] as const) {
    const receipt = makeReceipt('receipt',parent,{...draft,period})
    assert.equal(receipt.fields.period,period)
    assert.equal(receipt.fields.walletLast4,'0123')
    assert.equal(receipt.fields.payer,'Test Payer')
    assert.equal(receipt.fields.methodNetwork,'vodafone')
    assert.equal(receipt.fields.destination,undefined)
    assert.equal(receipt.fields.dialFormat,undefined)
    assert.equal(receipt.fields.instructions,undefined)
    const apply=(e:Entry)=>applyBatch(data,[{collection:'entries',record:e}])
    authorizeFinance(parent,receipt,undefined,data,apply(receipt))
    const outside={...demoActor('coordinator',seed),branchScope:'unrelated'}
    assert.equal(visibleFinance(outside,receipt,apply(receipt)),false)
    const outOfScope=decide(receipt,outside,'approved','')
    assert.throws(()=>authorizeFinance(outside,outOfScope,receipt,apply(receipt),apply(outOfScope)),{status:403})
    const approved=decide(receipt,manager,'approved','')
    authorizeFinance(manager,approved,receipt,apply(receipt),apply(approved))
    const tampered=change(approved,{period:'forged'})
    assert.throws(()=>authorizeFinance(manager,tampered,receipt,apply(receipt),apply(tampered)),{status:403})
    const bad:Entry['fields'][]=[{walletLast4:mobile},{walletLast4:'123'},{payer:mobile},{payer:'Test@invalid'},
      {period:'year'},{purpose:'change'},{methodNetwork:'orange'},{methodVersion:'wrong'},{currency:'USD'},
      {destination:mobile},{code:'*777#'}]
    for (const fields of bad) {
      const next=change(receipt,fields)
      assert.throws(()=>authorizeFinance(parent,next,undefined,data,apply(next)),{status:400})
    }
  }
  const changed=change({...method,updatedAt:'2026-12-31T23:59:59Z'},{dialFormat:'menu'})
  assert.equal(selectedMethod([changed],method).changed,true)
  assert.equal(prepare(parent,{...data,entries:[changed]},makeReceipt('r',parent,draft)).issue,'method')
  assert.equal(makeReceipt('r',parent,{...draft,walletLast4:mobile}).fields.walletLast4,'')
  assert.equal(makeReceipt('r',parent,{...draft,purpose:'sponsorship',period:'trial'}).fields.period,undefined)
})

test('paid pending changes require an exact linked amount, currency and main proof, once',tc=>{
  tc.mock.timers.enable({apis:['Date'],now:new Date('2026-12-14T08:00:00Z')})
  const ticket:Ticket = {id:'change',studentId:'s1',kind:'change',changeType:'permanent',submittedBy:parent.id,
    lessonId:'source',starts:'2026-12-16',requestedDate:'2026-12-29',requestedTime:'11:00',
    status:'pending',message:'Test',createdAt:new Date().toISOString(),booking:{kind:'paid',amount:'9999',currency:'EGP',
      teacherId:'t1',sourceDate:'2026-12-16',sourceTime:'10:00',minutes:30,termId:'term',sessions:4,start:'2026-12-01',end:'2026-12-31'}}
  const linked = makeReceipt('proof',parent,{...draft,method:undefined,purpose:'change',changeId:ticket.id,
    attachment:'data:application/pdf;base64,JVBERi0='})
  const slot=create('tuesday',manager,'slot',{active:'1',day:'2',time:'11:00',duration:'60'},{staffId:'t1'})
  const before={...data,tickets:[ticket],entries:[...data.entries,slot],evaluations:[],
    subscriptions:[{...seed.subscriptions[0],id:'term',start:'2026-12-01',end:'2026-12-31',sessions:4}],
    lessons:[{...seed.lessons[0],id:'source',date:'2026-12-16',time:'10:00'}]}
  assert.ok(prepare(parent,before,linked).changes)
  for (const variant of [change(linked,{amount:'1'}),change(linked,{currency:'USD'}),makeReceipt('missing',parent,{...draft,
    purpose:'change',changeId:ticket.id})]) assert.equal(prepare(parent,before,variant).issue,'change')
  assert.equal(prepare(parent,{...before,entries:[slot,linked]},{...linked,id:'copy'}).issue,'duplicate')
  const start=Date.parse(ticket.createdAt)
  const hold:Ticket={...ticket,changeType:'extra',starts:'2026-12-15',duration:33,requestedWeeks:1,
    booking:{...ticket.booking!,kind:'hold',minute:'303',occurrences:[{date:'2026-12-29',time:'11:00'}]}}
  const atDeadline={...linked,createdAt:new Date(start+86400000).toISOString()}
  assert.equal(prepare(parent,{...before,tickets:[hold]},atDeadline).issue,'change')
  const justInTime={...linked,createdAt:new Date(start+86399999).toISOString()}
  tc.mock.timers.setTime(start+86399999)
  assert.ok(prepare(parent,{...before,tickets:[hold]},justInTime).changes)
  tc.mock.timers.setTime(start+86400000)
  assert.equal(prepare(parent,{...before,tickets:[hold]},justInTime).issue,'change')
  for (const kind of ['free','direct'] as const) {
    const free={...ticket,booking:{...ticket.booking!,kind}}
    assert.equal(prepare(parent,{...before,tickets:[free]},linked).issue,'change')
  }
})
