import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createSeed, demoActor} from '../core/seed'
import {applyBatch} from '../core/records'
import type {Entry, T} from '../core/types'
import {decimal, minorUnits, money} from './money'
import {acknowledge, create, decide, edit, makeReceipt, monthTotals, pendingFirst, prepare,
  receiptAmount, receiptMatch, selectedMethod, shiftMonth, statement, type ReceiptDraft} from './model'
import {attachmentInfo, maxBytes} from '../community/materials'
import {validMonth} from './policy'

const data = createSeed()
const parent = demoActor('parent',data)
const manager = demoActor('manager',data)
const coordinator = demoActor('coordinator',data)
const teacher = demoActor('teacher',data)
const month = '2026-05'
const draft:ReceiptDraft = {
  studentId:'s1', month, purpose:'subscription', currency:'EGP', amount:'١٢٫٢١', support:'2.79',
  payer:' Payer ', walletLast4:'٠١٢٣', attachment:'data:application/pdf;base64,JVBERi0=',
  supportAttachment:'data:image/png;base64,iVBORw0KGgo=', changeId:'',
}
const receipt = makeReceipt('receipt',parent,draft)
const reason = 'Not legible'
const approved = decide(receipt,manager,'approved','')
const salary = create('salary',manager,'salary',{month,currency:'EGP',amount:'3000',status:'pending'},{staffId:teacher.id})
const en:T = (_,text)=>text
const ar:T = text=>text

test('minor units are exact, localized input is normalized and ambiguous input is rejected',()=>{
  for (const [input,units] of [
    ['0.01','1'], ['١٢٫٢١','1221'], ['۹۰.۱','9010'], ['  00100 ','10000'], ['1.00','100'],
    ['90071992547409.93','9007199254740993'], ['9999999999999999.99','999999999999999999'],
  ]) {
    assert.equal(minorUnits(input),units)
    assert.equal(minorUnits(decimal(units)),units)
  }
  for (const input of ['','0','0.00','.01','1.','0.005','1e3','Infinity','NaN','-0.20','+3','1,000','1 000',
    '1,30','1٬25','1.٠٪','0x11','E£ 15','1.2.3','12\n3','1.00 USD','10000000000000000.00']) {
    assert.equal(minorUnits(input),undefined,input)
  }
  assert.equal(money(BigInt('-1'),'USD'),'-0.01 USD')
  assert.equal(money('9007199254740993','EGP'),'90,071,992,547,409.93 EGP')
  assert.equal(shiftMonth('2026-01',-1),'2025-12')
  assert.equal(shiftMonth('2026-12',1),'2027-01')
  assert.equal(validMonth('26-5'),false)
  assert.equal(validMonth('2026-00'),false)
})

test('offline receipt builder, full-record immutable edits and stale decisions',()=>{
  assert.deepEqual(receipt.fields,{
    amount:'1221',support:'279',month,currency:'EGP',attachment:draft.attachment,
    supportAttachment:draft.supportAttachment,payer:'Payer',purpose:'subscription',status:'pending',walletLast4:'0123',
  })
  assert.equal(receiptAmount(receipt.fields),BigInt(1500))
  const proposed = prepare(parent,data,receipt)
  assert.ok(proposed.changes)
  const next = applyBatch(data,proposed.changes)
  assert.equal(data.entries.some(e=>e.id===receipt.id),false)
  assert.equal(prepare(parent,next,approved,receipt).issue,'denied')
  const accepted = prepare(manager,next,approved,receipt)
  assert.ok(accepted.changes)
  const after = applyBatch(next,accepted.changes)
  assert.equal(prepare(coordinator,after,decide(receipt,coordinator,'rejected',reason),receipt).issue,'stale')
  assert.equal(prepare(parent,after,receipt).issue,'stale')
  assert.equal(receipt.fields.status,'pending')
  assert.equal(prepare(parent,data,makeReceipt('r',parent,{...draft,studentId:'s3'})).issue,'denied')
  assert.equal(prepare(parent,data,makeReceipt('r',parent,{...draft,support:''})).issue,'invalid')
  assert.equal(prepare(parent,data,makeReceipt('r',parent,{...draft,support:'1.005'})).issue,'invalid')
  assert.equal(prepare(parent,data,makeReceipt('r',parent,{...draft,attachment:'data:image/png;base64,JVBERi0='})).issue,'invalid')
  assert.equal(prepare(parent,data,makeReceipt('r',parent,{...draft,walletLast4:'0123456789'})).issue,'invalid')
  const direct = makeReceipt('sponsor',parent,{...draft,purpose:'sponsorship',attachment:''})
  assert.equal(direct.fields.support,undefined)
  assert.equal(direct.fields.supportAttachment,undefined)
  assert.ok(prepare(parent,data,direct).changes)
})

test('receipt review compares both proof fields across splits, currencies, purposes and months',()=>{
  const other = (changes:Partial<ReceiptDraft>)=>makeReceipt('other',parent,{
    ...draft,amount:'90',month:'2025-10',currency:'USD',purpose:'change',attachment:'',supportAttachment:'',...changes,
  })
  for (const field of ['attachment','supportAttachment'] as const) {
    const main = other({[field]:draft.attachment})
    const support = other({[field]:draft.supportAttachment})
    assert.equal(receiptMatch(receipt,[main]),'main')
    assert.equal(receiptMatch(receipt,[decide(support,manager,'approved','')]),'sponsorship')
    assert.equal(receiptMatch(receipt,[main,{...support,id:'third'}]),'both')
  }
  const sameSplit = makeReceipt('same',parent,draft)
  assert.equal(receiptMatch(receipt,[sameSplit]),'both')
  const similar = makeReceipt('similar',parent,{...draft,attachment:'',supportAttachment:''})
  assert.equal(receiptMatch(receipt,[similar]),'amount')
  assert.equal(receiptMatch(receipt,[similar,other({attachment:draft.supportAttachment})]),'sponsorship')
})

test('receipt review ignores the current ID, other students, rejected proofs and empty files',()=>{
  const other = {...receipt,id:'other'}
  assert.equal(receiptMatch(receipt,[approved,{...other,studentId:'s2'},{...other,kind:'expense'},
    decide(other,manager,'rejected',reason)]),undefined)
  const blank = {...draft,attachment:'',supportAttachment:''}
  const first = makeReceipt('first',parent,blank)
  const second = makeReceipt('second',parent,blank)
  assert.equal(receiptMatch(first,[second]),'amount')
  for (const change of [{amount:'1'},{currency:'USD' as const},{month:'2026-01'},{purpose:'change' as const}]) {
    const different = makeReceipt('other',parent,{...blank,...change})
    assert.equal(receiptMatch(first,[different]),undefined)
    const empty = (e:Entry)=>edit(e,{...e.fields,attachment:'',supportAttachment:''})
    assert.equal(receiptMatch(empty(first),[empty(different)]),undefined)
  }
})

test('attachments validate signature, canonical encoding and the exact decoded limit',()=>{
  const bytes = Buffer.alloc(maxBytes+1)
  bytes.write('%PDF-')
  const prefix = 'data:application/pdf;base64,'
  assert.equal(attachmentInfo(prefix+bytes.subarray(0,maxBytes).toString('base64'))?.bytes,maxBytes)
  assert.equal(attachmentInfo(prefix+bytes.toString('base64')),undefined)
  assert.equal(attachmentInfo('data:image/jpeg;base64,JVBERi0='),undefined)
  assert.equal(attachmentInfo('data:application/pdf;base64,JVBERi1='),undefined)
})

test('change costs reference only a current, non-temporary request owned by this family',()=>{
  const change = {...data.tickets[0],studentId:'s1',submittedBy:parent.id,changeType:'duration' as const}
  const row = makeReceipt('change',parent,{...draft,purpose:'change',changeId:change.id})
  for (const changeType of ['duration','permanent','extra'] as const)
    assert.ok(prepare(parent,{...data,tickets:[{...change,changeType}]},row).changes)
  assert.ok(prepare(parent,data,makeReceipt('standalone',parent,{...draft,purpose:'change'})).changes)
  for (const correction of [{studentId:'s2'},{submittedBy:'other'},{kind:'pause' as const},
    {changeType:undefined},{changeType:'temporary' as const},{status:'cancelled' as const},{status:'rejected' as const}]) {
    const invalid = {...data,tickets:[{...change,...correction}],entries:[row]}
    assert.equal(prepare(parent,{...invalid,entries:[]},row).issue,'change')
    assert.equal(prepare(manager,invalid,decide(row,manager,'approved',''),row).issue,'change')
    assert.ok(prepare(coordinator,invalid,decide(row,coordinator,'rejected',reason),row).changes)
  }
})

test('method freshness includes instructions and never changes historical receipt labels',()=>{
  const method = create('method',manager,'paymentMethod',{name:'Front desk',active:'1',instructions:'Old directions'})
  const original = makeReceipt('history',parent,{...draft,method})
  const next = edit(method,{...method.fields,instructions:'New directions'})
  const cleared = edit(method,{name:'Front desk',active:'1'})
  const disabled = edit(method,{...method.fields,active:'0'})
  assert.deepEqual(selectedMethod([method],method),{current:method,changed:false})
  assert.deepEqual(selectedMethod([next],method),{current:next,changed:true})
  assert.deepEqual(selectedMethod([cleared],next),{current:cleared,changed:true})
  assert.deepEqual(selectedMethod([disabled],method),{current:undefined,changed:true})
  const latest = {...data,entries:[original,edit(method,{...method.fields,name:'New desk'})]}
  const approved = decide(original,coordinator,'approved','')
  assert.ok(prepare(coordinator,latest,approved,original).changes)
  assert.equal(approved.fields.methodName,'Front desk')
  assert.equal(approved.fields.instructions,undefined)
})

test('monthly summary counts primary and separate support exactly once, per currency and month',()=>{
  const cost = create('cost',manager,'expense',{amount:'400',currency:'EGP',month,status:'posted',direction:'expense'})
  const income = create('fee',manager,'expense',{...cost.fields,amount:'250',direction:'income'})
  const rows = [
    approved,makeReceipt('pending',parent,draft),decide(receipt,manager,'rejected',reason),
    decide(makeReceipt('sponsor',parent,{...draft,purpose:'sponsorship'}),coordinator,'approved',''),
    decide(makeReceipt('change',parent,{...draft,purpose:'change',amount:'5',support:'',supportAttachment:''}),manager,'approved',''),
    decide(makeReceipt('foreign',parent,{...draft,currency:'USD'}),coordinator,'approved',''),
    decide(makeReceipt('past',parent,{...draft,month:'2026-04'}),coordinator,'approved',''),
    salary,decide(salary,manager,'approved',''),decide(salary,manager,'cancelled',reason),
    cost,income,decide(cost,manager,'void',reason),decide(income,manager,'void',reason),
    create('b',manager,'budget',{amount:'2000',month,currency:'EGP'}),
  ]
  const totals = monthTotals(rows,month,'EGP')
  assert.deepEqual(totals,{
    currency:'EGP',subscriptions:1221n,changes:500n,support:1500n,otherIncome:250n,income:3471n,receiptCount:3,salaryCount:1,
    expenses:400n,salaries:3000n,spending:3400n,net:71n,budget:2000n,remaining:-1400n,
  })
  const dollars = monthTotals(rows,month,'USD')
  assert.equal(dollars.income,1500n)
  assert.equal(dollars.remaining,undefined)
  assert.equal(monthTotals(rows,'2026-04','EGP').income,1500n)
  const high:Entry[] = Array.from({length:100},(_,i)=>({...income,id:String(i),fields:{...income.fields,amount:'999999999999999999'}}))
  assert.equal(monthTotals(high,month,'EGP').income,99999999999999999900n)
  assert.match(statement(totals,month,en),/Net +0\.71 EGP/)
  assert.match(statement(totals,month,ar),/المتبقي من الميزانية +-14\.00 EGP/)
  assert.doesNotMatch(statement(totals,month,en),/Payer|USD|0123|base64|s1|t1/)
  assert.match(statement(dollars,month,en),/Not set/)
})

test('salary responses preserve the ledger and pending rows appear oldest first',()=>{
  const ack = acknowledge(salary,' Confirm period ')
  assert.equal(ack.fields.ack,'question')
  assert.equal(ack.fields.comment,'Confirm period')
  const existing = {...data,entries:[salary]}
  assert.ok(prepare(teacher,existing,ack,salary).changes)
  assert.equal(prepare(coordinator,existing,ack,salary).issue,'denied')
  assert.equal(prepare(teacher,existing,edit(ack,{...ack.fields,amount:'1'}),salary).issue,'denied')
  const older = {...salary,createdAt:'2020-01-01T00:00:00Z'}
  assert.deepEqual([approved,salary,older].sort(pendingFirst),[older,salary,approved])
})
