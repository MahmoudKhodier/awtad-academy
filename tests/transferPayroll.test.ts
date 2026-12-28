import assert from 'node:assert/strict'
import {test} from 'node:test'
import {applyBatch} from '../src/core/records'
import {createSeed,demoActor,emptyAcademy} from '../src/core/seed'
import type {Academy,Entry,Evaluation,Lesson,Mutation} from '../src/core/types'
import {create,decide,financeRows,monthTotals,prepare} from '../src/finance/model'
import {approvalBatch} from '../src/payops/batch'
import {calculate,calculationFields} from '../src/payops/salary'
import {forSalary,reviewFields,transferShares} from '../src/payops/splitReview'
import {authorizeEntry,canReadEntry,prepareEntry} from '../server/entries'
import {isRecord} from '../server/validation'

const seed=createSeed(), manager=demoActor('manager',seed)
const month='2024-02', currency='EGP', target={studentId:'s1',staffId:'t2'}
const transfer=create('move',manager,'studentTransfer',{status:'executed',effective:month+'-01',from:'t1'},target)
const split=create('split',manager,'transferSplit',{status:'approved',approvedBy:manager.id,transferId:'move',
  currency,previous:'9007199254740993',next:'8',total:'9007199254741001'},target)
const salary=create('salary',manager,'salary',{month,currency,amount:'8231',status:'pending',ack:'confirmed'},{staffId:'t1'})
const school=(...entries:Entry[]):Academy=>({...emptyAcademy(),people:seed.people,students:seed.students,entries})
const patch=(e:Entry,fields:Entry['fields'])=>({...e,fields:{...e.fields,...fields}})
const variants=(...items:Entry['fields'][])=>items
const put=(...rows:Entry[]):Mutation[]=>rows.map(record=>({collection:'entries',record}))

test('only approved, executed transfers with exact conserved minor units yield two sides in the effective month',()=>{
  const data=school(split,transfer,salary)
  const rows=transferShares(manager,data)
  assert.deepEqual(rows.map(s=>[s.teacherId,s.side,s.month,s.amount,s.salary?.id,s.outcome]),[
    ['t1','previous',month,'9007199254740993','salary',undefined],['t2','next',month,'8',undefined,undefined]])
  assert.equal(forSalary(rows,'t1','2024-01').length,0)
  assert.equal(forSalary(rows,'t3',month).length,0)
  for (const records of [[salary],[split],[transfer],[transfer,split,{...split,id:'duplicate'}],
    [transfer,{...split,staffId:'t1'}],[transfer,{...split,studentId:'s2'}],
    ...['scheduled','blocked','cancelled'].map(status=>[patch(transfer,{status}),split]),
    [patch(transfer,{effective:'2024-02-30'}),split],[patch(transfer,{from:'t2'}),split],
    ...variants({status:'pending'},{approvedBy:''},{currency:'EUR'},{next:'abc'},{next:'08'},{previous:'9007199254740992'})
      .map(fields=>[transfer,patch(split,fields)])]) {
    assert.deepEqual(transferShares(manager,school(...records)),[])
  }
})

test('manager attestations are private and append-only, with stale, invalid and concurrent saves rejected',()=>{
  const data=school(split,transfer,salary)
  const [row]=transferShares(manager,data)
  const entry=create('review',manager,'splitReview',reviewFields(row,'included','Verified agreement')!)
  const after=applyBatch(data,put(entry))
  assert.ok(isRecord('entries',entry))
  const old=prepareEntry(manager,entry,data,after)
  authorizeEntry(manager,entry,old,data,after)
  assert.equal(canReadEntry(manager,entry,after),true)
  assert.equal(transferShares(manager,after)[0].outcome,'included')
  for (const role of ['parent','teacher','coordinator'] as const) {
    const actor=demoActor(role,seed)
    assert.equal(canReadEntry(actor,entry,after),false)
    assert.equal(canReadEntry(actor,split,after),false)
    assert.deepEqual(transferShares(actor,after),[])
    assert.ok(!financeRows({actor,data:after}).some(e=>e.kind==='splitReview'))
    assert.throws(()=>authorizeEntry(actor,{...entry,authorId:actor.id},undefined,data,after))
  }
  assert.ok(prepare(manager,after,patch(entry,{outcome:'paid'}),entry).issue)
  for (const fields of variants({salaryId:'other'},{version:'2'},{teacherId:'t2'},{splitId:'unknown'},{side:'next'},
      {amount:'123'},{currency:'USD'},{month:'2024-03'},{reason:' '},{extra:'1'},{outcome:'paid'})) {
    const edit=patch(entry,fields)
    assert.throws(()=>authorizeEntry(manager,edit,undefined,data,applyBatch(data,put(edit))))
  }
  const duplicate={...entry,id:'dup'}
  assert.throws(()=>authorizeEntry(manager,entry,undefined,data,applyBatch(data,put(entry,duplicate))))
  assert.ok(prepare(manager,after,duplicate).issue)
  const correction=create('correct',manager,'splitReview',reviewFields(transferShares(manager,after)[0],'paid','Manual proof')!)
  assert.equal(correction.fields.priorId,entry.id)
  const updated=applyBatch(after,prepare(manager,after,correction).changes!)
  const [one,two]=transferShares(manager,updated)
  assert.deepEqual(one.history.map(e=>e.id),['correct','review'])
  assert.equal(one.outcome,'paid')
  assert.equal(two.outcome,undefined)
  assert.deepEqual(monthTotals(updated.entries,month,currency),monthTotals(data.entries,month,currency))
  const reopen=create('reopen',manager,'splitReview',reviewFields(one,'separate','Recheck proof')!)
  assert.equal(transferShares(manager,applyBatch(updated,prepare(manager,updated,reopen).changes!))[0].outcome,'separate')
})

test('a voided salary breaks the review link, approved legacy amounts prove neither settlement nor payment',()=>{
  const data=school(split,transfer,salary)
  const review=create('review',manager,'splitReview',reviewFields(transferShares(manager,data)[0],'included','Checked')!)
  const cancelled=decide(salary,manager,'cancelled','Reissue')
  assert.throws(()=>authorizeEntry(manager,review,undefined,data,applyBatch(data,put(review,cancelled))))
  const replacement={...salary,id:'replacement'}
  const after=applyBatch(data,put(review,cancelled,replacement))
  assert.equal(transferShares(manager,after)[0].outcome,undefined)
  const approved=decide(salary,manager,'approved','')
  const legacy=school(split,transfer,approved)
  const before=structuredClone(approved)
  const [item]=transferShares(manager,legacy)
  assert.equal(item.outcome,undefined)
  const paid=create('paid',manager,'splitReview',reviewFields(item,'paid','Verified separately')!)
  const final=applyBatch(legacy,prepare(manager,legacy,paid).changes!)
  assert.deepEqual(final.entries.find(e=>e.id===approved.id),before)
  assert.equal(monthTotals(final.entries,month,currency).salaries,8231n)
  assert.equal(approvalBatch(manager,final,[approved]),undefined)
  assert.ok(prepare(manager,final,patch(approved,{amount:'10'}),approved).issue)
})

test('cross-currency shares warn without salary links or conversions, earned lessons and corrections count once',()=>{
  const usd=patch(split,{currency:'USD'})
  const data=school(transfer,usd,salary)
  const [row]=forSalary(transferShares(manager,data),'t1',month)
  assert.equal(row.currency,'USD')
  assert.equal(row.salary,undefined)
  assert.equal(reviewFields(row,'included','Wrong currency'),undefined)
  const rate=create('rate',manager,'payRate',{month,currency,basis:'session',amount:'500',version:'1'},{staffId:'t1'})
  const lesson:Lesson={id:'lesson',teacherId:'t1',studentIds:['s1'],activity:'online',date:month+'-01',time:'09:00',
    title:'Synthetic',titleEn:'Synthetic',duration:30,status:'complete'}
  const mark:Evaluation={id:'mark',studentId:'s1',teacherId:'t1',lessonId:lesson.id,attendance:'present',published:true,
    memorization:1,revision:1,behavior:1,tajweed:1,notes:'',createdAt:lesson.date+'T10:00:00Z'}
  const moved={...school(transfer,split,rate),lessons:[lesson],evaluations:[mark],students:seed.students.map(s=>({...s,teacherId:'t2'}))}
  const pay=calculate(moved,'t1',month,currency,[{type:'credit',amount:'8',reason:'Manual correction'}])!
  assert.equal(pay.amount,'508')
  assert.deepEqual(pay.detail.lessons.map(l=>l[0]),['lesson'])
  const pending=patch(salary,{...calculationFields(pay.detail),amount:pay.amount})
  const withPay=applyBatch(moved,put(pending))
  const approved=approvalBatch(manager,withPay,[pending])!
  assert.equal(approved.length,1)
  const final=applyBatch(withPay,approved)
  assert.equal(monthTotals(final.entries,month,currency).salaries,508n)
  assert.equal(monthTotals(final.entries,month,'USD').salaries,0n)
  assert.equal(transferShares(manager,final)[0].outcome,undefined)
  assert.equal(approvalBatch(manager,final,[pending]),undefined)
})
