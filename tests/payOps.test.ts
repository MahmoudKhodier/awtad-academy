import test from 'node:test'
import assert from 'node:assert/strict'
import type {Academy, Actor, Entry, Evaluation, Lesson, Mutation, T} from '../src/core/types'
import {applyBatch} from '../src/core/records'
import {createSeed, demoActor, emptyAcademy} from '../src/core/seed'
import {acknowledge, create, decide, edit, financeRows, monthTotals, prepare} from '../src/finance/model'
import {financeIssue} from '../src/finance/policy'
import {approvalBatch, destination, transferText} from '../src/payops/batch'
import {calculate, calculationFields, calculationMatches, delivered, effectiveRate, readCalculation,
  type Adjustment} from '../src/payops/salary'
import {dueDate, templateExpense} from '../src/payops/templates'
import {conversionFields, latestQuote, ownerFields, ownerText, rateText, rateUnits} from '../src/payops/statistics'
import {authorize, canRead} from '../server/payOps'

const en:T = (_,b)=>b, ar:T = (a)=>a
const month='2024-02', date=month+'-10', currency='EGP'
const seed = createSeed()
const manager = demoActor('manager',seed), teacher = demoActor('teacher',seed)
const other = {...teacher,id:'t2'}, coordinator = demoActor('coordinator',seed), parent = demoActor('parent',seed)
const personal = {staffId:teacher.id}
const session:Lesson = {id:'one',date,time:'10:00',duration:15,teacherId:teacher.id,studentIds:['s1','s2'],
  activity:'online',status:'complete',title:'Synthetic',titleEn:'Synthetic'}
const evaluation:Evaluation = {id:'mark',lessonId:'one',studentId:'s1',teacherId:teacher.id,published:true,
  attendance:'present',memorization:1,revision:1,tajweed:1,behavior:1,notes:'',createdAt:date+'T10:20:00.000Z'}

const initial:Academy = {...emptyAcademy(),people:seed.people,students:seed.students,lessons:[session],evaluations:[evaluation]}
const rate = create('rate',manager,'payRate',{amount:'10002',basis:'hour',currency,month,version:'1'},personal)
const wallet = create('wallet',teacher,'payWallet',{network:'instapay',version:'1',
  status:'pending',destination:'synthetic.demo@instapay'},personal)
const verified = edit(wallet,{...wallet.fields,status:'verified',reviewerId:manager.id})
const template = create('template',manager,'expenseTemplate',{amount:'3500',category:'Synthetic books',
  start:month,currency,active:'1',day:'31'})
const changes = (...rows:Entry[]):Mutation[]=>rows.map(record=>({collection:'entries',record}))
const school = (...entries:Entry[])=>({...initial,entries})
function save(data:Academy,actor:Actor,entry:Entry,old?:Entry) {
  const result = prepare(actor,data,entry,old)
  assert.ok(result.changes,entry.kind+' '+(result.issue ?? ''))
  return applyBatch(data,result.changes)
}
function variants(...items:Entry['fields'][]) {return items}
function updated(e:Entry,fields:Entry['fields']) {return {...e,fields:{...e.fields,...fields}}}
function makeSalary(data:Academy,adjustments:Adjustment[]=[]) {
  const pay = calculate(data,teacher.id,month,currency,adjustments)!
  assert.ok(pay.valid)
  return create('salary',manager,'salary',{...calculationFields(pay.detail),amount:pay.amount,month,currency,status:'pending'},personal)
}

test('staff rate is append-only, role scoped, effective by month and superseded explicitly',()=>{
  const base = save(initial,manager,rate)
  assert.equal(effectiveRate(base.entries,teacher.id,'2024-01',currency),undefined)
  assert.equal(effectiveRate(base.entries,teacher.id,month,'USD'),undefined)
  assert.equal(effectiveRate(base.entries,teacher.id,'2024-03',currency),rate)
  for (const actor of [teacher,other,coordinator,parent]) assert.equal(prepare(actor,initial,{...rate,authorId:actor.id}).issue,'denied')
  assert.equal(prepare(manager,base,updated(rate,{amount:'3'}),rate).issue,'denied')
  const future = updated({...rate,id:'feb'}, {month:'2024-05',amount:'100'})
  const next = updated({...rate,id:'rate2'},{version:'2',amount:'200'})
  const later = save(save(base,manager,future),manager,next)
  assert.equal(effectiveRate(later.entries,teacher.id,'2024-04',currency),next)
  assert.equal(effectiveRate(later.entries,teacher.id,'2024-06',currency),future)
  for (const fields of variants({amount:'0'},{basis:'guess'},{currency:'EUR'},{month:'2024-13'},{version:'2'},{name:'extra'}))
    assert.ok(prepare(manager,initial,updated(rate,fields)).issue)
  const dup = {...rate,id:'also'}
  assert.ok(financeIssue(manager,rate,undefined,initial,applyBatch(initial,changes(rate,dup))))
})

test('validated delivery excludes drafts, mismatches, absences, cancelled, in-progress and future sessions',()=>{
  const beforeEnd={date,time:'10:14'}, atEnd={date,time:'10:15'}
  assert.deepEqual(delivered(initial,month,teacher.id,beforeEnd),[])
  assert.equal(delivered(initial,month,teacher.id,atEnd).length,1)
  for (const patch of [{status:'cancelled'},{status:'scheduled'},{date:'2024-02-31'},{time:'33:33'},{duration:0},
    {duration:721},{duration:1.5},{teacherId:'t2'},{studentIds:['s2']},{date:month+'-11'}])
    assert.equal(delivered({...initial,lessons:[{...session,...patch} as Lesson]},month,teacher.id,atEnd).length,0)
  for (const patch of [{published:false},{attendance:'excused'},{attendance:'absent'},{lessonId:'other'},
    {teacherId:'t2'},{studentId:'s3'}])
    assert.equal(delivered({...initial,evaluations:[{...evaluation,...patch} as Evaluation]},month,teacher.id,atEnd).length,0)
  const group = {...initial,evaluations:[evaluation,{...evaluation,id:'two',studentId:'s2',attendance:'late' as const}]}
  assert.equal(delivered(group,month).length,1)
  assert.deepEqual(delivered(group,month)[0].attendees,['s1','s2'])
  assert.equal(delivered({...group,students:seed.students.map(s=>({...s,teacherId:'t2'}))},month,teacher.id).length,1)
  assert.equal(delivered(group,month,'t2').length,0)
  assert.equal(delivered(group,'2024-01').length,0)
  assert.equal(delivered({...initial,evaluations:[{...evaluation,attendance:'late'}]},month).length,1)
})

test('aggregate half-up rounding, exact corrections, fixed and session pay, disallowed zero net',()=>{
  const rows = school(rate)
  assert.equal(calculate(rows,teacher.id,month,currency,[])!.amount,'2501')
  const second = {...session,id:'two',time:'11:00'}
  const pair = {...rows,lessons:[second,session],evaluations:[evaluation,{...evaluation,id:'two',lessonId:'two'}]}
  const result = calculate(pair,teacher.id,month,currency,[{type:'credit',reason:'Correction',amount:'500'},
    {type:'zoom',reason:'Manual review',amount:'101'},{type:'deduction',reason:'Correction',amount:'50'}])!
  assert.equal(result.detail.gross,'5001')
  assert.equal(result.amount,'5350')
  assert.deepEqual(result.detail.lessons.map(l=>l[0]),['one','two'])
  assert.equal(calculate(rows,teacher.id,month,currency,[{type:'deduction',amount:'2501',reason:'Test'}])?.valid,false)
  for (const item of [{type:'bonus',amount:'1',reason:'Test'},{type:'credit',amount:'0',reason:'Test'},
    {type:'deduction',amount:'12',reason:''},{type:'zoom',amount:'1',reason:'http://unsafe.invalid'}])
    assert.equal(calculate(rows,teacher.id,month,currency,[item as Adjustment]),undefined)
  assert.equal(calculate(initial,teacher.id,month,currency,[]),undefined)
  assert.equal(calculate(rows,teacher.id,'2024-04',currency,[])?.valid,false)
  assert.equal(calculate(school(updated(rate,{basis:'month'})),teacher.id,'2024-04',currency,[])?.amount,'10002')
  assert.equal(calculate({...pair,entries:[updated(rate,{basis:'session'})]},teacher.id,month,currency,[])?.amount,'20004')
  assert.equal(calculate(initial,teacher.id,month,currency,[{type:'credit',amount:'1',reason:'Test'}],
    '900719925474099301')?.amount,'900719925474099302')
  assert.equal(calculate(initial,teacher.id,month,currency,[{type:'credit',amount:'1',reason:'Test'}],
    '999999999999999999')?.valid,false)
})

test('large months persist immutable lesson evidence in bounded fields without student details',()=>{
  const lessons = Array.from({length:380},(_,i)=>({...session,id:'lesson-'+i,time:String(6+i%12).padStart(2,'0')+':00'}))
  const data = {...school(rate),lessons,evaluations:lessons.map(l=>({...evaluation,id:'ev-'+l.id,lessonId:l.id}))}
  const entry = makeSalary(data)
  assert.ok(entry.fields.calc2)
  assert.ok(Object.values(entry.fields).every(s=>s.length<=8000))
  assert.equal(readCalculation(entry.fields)?.lessons.length,380)
  assert.doesNotMatch(JSON.stringify(entry.fields),/student|attendees|s1|s2/)
  save(data,manager,entry)
  assert.ok(prepare(manager,data,updated(entry,{calc2:'[]'})).issue)
  assert.ok(prepare(manager,data,updated(entry,{calc12:'[]'})).issue)
})

test('salary evidence is checked on creation and approval, only employee confirms, old amounts remain locked',()=>{
  const before = school(rate), salary = makeSalary(before,[{type:'zoom',amount:'200',reason:'Reviewed'}])
  for (const f of variants({amount:'900'},{calculation:'{}'},{calculation:'['},{calc1:'[]'},{calc2:'extra'}))
    assert.ok(prepare(manager,before,updated(salary,f)).issue)
  const pending = save(before,manager,salary)
  assert.ok(prepare(manager,pending,decide(salary,manager,'approved',''),salary).issue)
  const ack = acknowledge(salary,'')
  for (const actor of [other,parent,manager,coordinator]) assert.ok(prepare(actor,pending,ack,salary).issue)
  assert.ok(prepare(teacher,pending,updated(ack,{calculation:'{}'}),salary).issue)
  const confirmed = save(pending,teacher,ack,salary)
  const approved = decide(ack,manager,'approved','')
  assert.equal(monthTotals(confirmed.entries,month,currency).salaries,0n)
  const changed = {...confirmed,lessons:[{...session,duration:30}]}
  assert.ok(prepare(manager,changed,approved,ack).issue)
  const changedRate = save(confirmed,manager,updated({...rate,id:'correction'},{version:'2',amount:'1240'}))
  assert.ok(prepare(manager,changedRate,approved,ack).issue)
  save(changedRate,manager,decide(ack,manager,'cancelled','Reissue'),ack)
  const final = save(confirmed,manager,approved,ack)
  assert.equal(monthTotals(final.entries,month,currency).salaries,2301n)
  assert.ok(prepare(manager,final,decide(approved,manager,'cancelled','Try again'),approved).issue)
  const question = acknowledge(salary,'Please check')
  const questioned = save(pending,teacher,question,salary)
  assert.ok(prepare(manager,questioned,decide(question,manager,'approved','Reply'),question).issue)
  const replacement = save(questioned,manager,decide(question,manager,'cancelled','Reissue'),question)
  save(replacement,manager,{...salary,id:'new'})
  assert.equal(calculationMatches({...salary,id:'another'},final),false)
  const usdRate = updated({...rate,id:'usd'},{currency:'USD'})
  const duplicate = updated({...salary,id:'extra'},{currency:'USD',calculation:salary.fields.calculation.replace('"rate"','"usd"')})
  assert.ok(prepare(manager,school(rate,usdRate,approved),duplicate).issue)
})

test('approval batch is a single exact selection with no mixed months, currencies, duplicate or stale records',()=>{
  const first = acknowledge(makeSalary(school(rate)),'')
  const second = create('manual',manager,'salary',{amount:'101',status:'pending',month,currency,ack:'confirmed'},{staffId:'t2'})
  const rows = [first,second], data = school(rate,...rows)
  const batch = approvalBatch(manager,data,rows)!
  const legacy = {...second,fields:{amount:'101',month,currency,status:'pending'}}
  const before = school(rate,first,legacy)
  const next = decide(legacy,manager,'approved','')
  assert.equal(prepare(manager,before,next,legacy).issue,undefined)
  const mixed = applyBatch(before,changes(next,decide(first,manager,'approved','')))
  assert.ok(financeIssue(manager,next,legacy,before,mixed))
  assert.equal(batch.length,2)
  assert.equal(monthTotals(applyBatch(data,batch).entries,month,currency).salaries,2602n)
  for (const actor of [teacher,other,coordinator,parent]) assert.equal(approvalBatch(actor,data,rows),undefined)
  for (const bad of [[],[first,first],[updated(second,{amount:'150'})]]) assert.equal(approvalBatch(manager,data,bad),undefined)
  for (const fields of variants({currency:'USD'},{month:'2024-03'},{ack:'question'},{status:'approved'})) {
    const altered = updated(second,fields)
    assert.equal(approvalBatch(manager,school(rate,first,altered),[first,altered]),undefined)
  }
})

test('staff wallet is private and self-submitted, manager verifies exact version, supersession invalidates export',()=>{
  const data = save(initial,teacher,wallet)
  for (const actor of [coordinator,manager,other,parent]) assert.ok(prepare(actor,initial,{...wallet,authorId:actor.id}).issue)
  for (const actor of [coordinator,other,parent]) {
    assert.deepEqual(financeRows({actor,data:school(rate,wallet)}),[])
    assert.equal(canRead(actor,wallet,data),false)
  }
  for (const actor of [manager,teacher]) assert.deepEqual(financeRows({actor,data:school(rate,wallet)}),[rate,wallet])
  assert.equal(canRead(manager,{...wallet,studentId:'s1'},data),false)
  for (const f of variants({network:'unknown'},{destination:'*secret#'},{status:'verified'},{extra:'secret'}))
    assert.ok(prepare(teacher,initial,updated(wallet,f)).issue)
  assert.throws(()=>authorize(teacher,verified,wallet,data,school(verified)))
  assert.ok(prepare(manager,data,updated(verified,{destination:'alternate@instapay'}),wallet).issue)
  const checked = save(data,manager,verified,wallet)
  assert.ok(prepare(manager,checked,updated(verified,{status:'rejected'}),verified).issue)
  const item = create('item',manager,'salary',{amount:'500',currency,month,status:'approved',ack:'confirmed'},personal)
  const ready = school(verified,item)
  assert.equal(destination(school(wallet),item),undefined)
  for (const actor of [teacher,parent,coordinator]) assert.equal(transferText(actor,ready,[item],en),undefined)
  assert.match(transferText(manager,ready,[item],en)!,/synthetic.demo@instapay · 5.00 EGP/)
  assert.equal(transferText(manager,ready,[item,item],en),undefined)
  assert.equal(transferText(manager,ready,[updated(item,{amount:'123'})],en),undefined)
  for (const f of variants({status:'pending'},{status:'cancelled'},{currency:'USD'},{ack:'question'}))
    assert.equal(destination(ready,updated(item,f)),undefined)
  const next = updated({...wallet,id:'next'},{version:'2',destination:'synthetic.next@instapay'})
  assert.equal(transferText(manager,save(ready,teacher,next),[item],en),undefined)
  assert.ok(prepare(manager,school(wallet,next),verified,wallet).issue)
  assert.equal(transferText(manager,school(verified,item,updated(next,{status:'rejected'})),[item],en),undefined)
})

test('templates generate explicit month-end expenses once, with immutable terms, void and retire',()=>{
  const data = save(initial,manager,template)
  assert.equal(dueDate(template,'2024-01'),undefined)
  assert.equal(dueDate(template,month),'2024-02-29')
  assert.equal(dueDate(template,'2025-02'),'2025-02-28')
  assert.equal(dueDate(template,'2024-04'),'2024-04-30')
  assert.equal(monthTotals(data.entries,month,currency).spending,0n)
  const expense = create('expense',manager,'expense',templateExpense(template,month)!)
  const posted = save(data,manager,expense)
  assert.equal(monthTotals(posted.entries,month,currency).spending,3500n)
  assert.ok(prepare(manager,posted,{...expense,id:'duplicate'}).issue)
  for (const f of variants({amount:'200'},{date},{category:'Other'},{currency:'USD'},{direction:'income'}))
    assert.ok(prepare(manager,data,updated(expense,f)).issue)
  assert.ok(prepare(manager,data,updated(template,{amount:'500'}),template).issue)
  const voided = save(posted,manager,decide(expense,manager,'void','Incorrect'),expense)
  save(voided,manager,{...expense,id:'retry'})
  const stopped = save(voided,manager,edit(template,{...template.fields,active:'0'}),template)
  assert.ok(prepare(manager,stopped,{...expense,id:'after'}).issue)
  const simultaneous = applyBatch(data,changes(expense,{...expense,id:'duplicate'}))
  assert.ok(financeIssue(manager,expense,undefined,data,simultaneous))
})

test('USD equivalent includes support once, remains off EGP ledger and preserves prior quote on correction',()=>{
  const r = create('receipt',parent,'receipt',{amount:'100',currency:'USD',month,status:'approved',
    purpose:'subscription',support:'1'},{studentId:'s1'})
  const before = school(r)
  assert.equal(rateUnits('٥٠٫٥'), '50500000')
  assert.equal(rateText('50500000'),'50.50')
  for (const invalid of ['0','-1','1e2','1.1234567','1,234','']) assert.equal(rateUnits(invalid),undefined)
  assert.equal(conversionFields(updated(r,{amount:'900719925474099300'}),date,'1000000')!.egp,'900719925474099301')
  const fields = conversionFields(r,date,'50500000')!
  assert.equal(fields.egp,'5101')
  const quote = create('quote',manager,'usdQuote',fields)
  assert.equal(monthTotals(save(before,manager,quote).entries,month,'EGP').income,0n)
  assert.equal(monthTotals(save(before,manager,quote).entries,month,'USD').income,101n)
  assert.ok(prepare(manager,before,updated(quote,{egp:'123'})).issue)
  assert.ok(prepare(manager,school(updated(r,{status:'pending'})),quote).issue)
  assert.ok(prepare(manager,school(updated(r,{currency:'EGP'})),quote).issue)
  assert.ok(prepare(manager,before,updated(quote,{date:'9999-01-01'})).issue)
  const data = school(r,quote)
  assert.ok(prepare(manager,data,{...quote,id:'duplicate'}).issue)
  assert.ok(prepare(manager,data,updated(quote,{egp:'123'}),quote).issue)
  const corrected = create('corrected',manager,'usdQuote',conversionFields(r,date,'51000000',quote)!)
  const saved = save(data,manager,corrected)
  assert.equal(latestQuote(saved.entries,r.id),corrected)
  assert.equal(ownerFields(saved,month).equivalentIncome,'5151')
  assert.equal(ownerFields(saved,month).converted,'1')
})

test('monthly owner snapshot is reproducible, private, append-only and genuinely regenerated',()=>{
  const posted = create('expense',manager,'expense',{category:'Private',amount:'403',month,currency,date,direction:'expense',status:'posted'})
  const before = school(posted)
  const archive = create('archive',manager,'ownerSnapshot',ownerFields(before,month))
  const saved = save(before,manager,archive)
  assert.equal(archive.fields.lessons,'1')
  assert.match(ownerText(archive.fields,en),/4.03 EGP/)
  assert.match(ownerText(archive.fields,ar),/إحصائيات/)
  assert.doesNotMatch(ownerText(archive.fields,en),/Private/)
  assert.ok(prepare(manager,before,updated(archive,{minutes:'90'})).issue)
  assert.ok(prepare(manager,saved,archive,archive).issue)
  for (const actor of [teacher,parent,coordinator]) for (const row of [archive,template]) {
    assert.equal(canRead(actor,row,saved),false)
    assert.ok(prepare(actor,before,{...row,authorId:actor.id}).issue)
  }
  const afterVoid = save(saved,manager,decide(posted,manager,'void','Mistake'),posted)
  assert.ok(prepare(manager,afterVoid,{...archive,id:'stale'}).issue)
  const next = create('next',manager,'ownerSnapshot',ownerFields(afterVoid,month))
  const final = save(afterVoid,manager,next)
  assert.doesNotMatch(ownerText(next.fields,en),/4.03 EGP/)
  assert.equal(final.entries.filter(e=>e.kind==='ownerSnapshot').length,2)
  assert.match(ownerText(final.entries.find(e=>e.id===archive.id)!.fields,en),/4.03 EGP/)
})
