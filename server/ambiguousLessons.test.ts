import assert from 'node:assert/strict'
import test from 'node:test'
import {dues, maintenance, paymentHold, plans, refundEstimate, refundReviewNeeded, tuitionEntry} from '../src/billing/model.ts'
import {displayRefund, withBillingView} from '../src/billing/projection.ts'
import {lessonClock} from '../src/core/lessonTime.ts'
import type {Actor, Entry, Lesson, Mutation, Subscription} from '../src/core/types.ts'
import {decide} from '../src/finance/model.ts'
import {applicationQuote} from '../src/requests/withdrawal.ts'
import {save, snapshot} from './policy.ts'
import {policiesReady} from './specialist.ts'
import {Store} from './store.ts'

const parent:Actor={id:'p',role:'parent',name:'Family',studentIds:['s']}
const office:Actor={id:'m',role:'manager',name:'Office',studentIds:['s']}
const branch:Actor={id:'b',role:'coordinator',name:'Branch',studentIds:['s'],branchScope:'A'}
const entry=(record:Entry):Mutation=>({collection:'entries',record})

test('legacy Cairo attendance survives office expiry without cancelling the balance or creating a refund',async t=>{
  await policiesReady
  const at=new Date('2026-10-30T10:00:00Z'), clock=lessonClock(at), createdAt=at.toISOString()
  t.mock.timers.enable({apis:['Date'],now:at})
  const store=new Store(':memory:')
  t.after(()=>store.close())
  const lesson:Lesson={id:'old',date:'2026-10-29',time:'23:30',activity:'online',studentIds:['s'],
    status:'complete',duration:30,teacherId:'t',title:'Example',titleEn:'Example'}
  // Simulate records already present before imported starts were validated.
  store.transaction(()=>{
    store.write({collection:'students',record:{id:'s',name:'Student',nameEn:'',branch:'A',teacherId:'t',
      activity:'online',code:'ST',email:'',level:''}})
    store.write({collection:'lessons',record:lesson})
    store.write({collection:'evaluations',record:{id:'mark',lessonId:lesson.id,studentId:'s',teacherId:'t',
      published:true,attendance:'present',schoolPercent:95,createdAt,notes:'',memorization:0,revision:0,tajweed:0,behavior:0}})
  })
  const send=(actor:Actor,...changes:Mutation[])=>store.transaction(()=>{
    const before=store.read()
    save(store,actor,before,{revision:before.revision,changes})
    return store.read()
  })
  const term:Subscription={id:'oct',studentId:'s',activity:'online',status:'active',sessions:8,
    start:'2026-10-01',end:'2026-10-31'}
  assert.deepEqual(dues(store.read(),'s',clock.date,clock),[])
  const price=tuitionEntry(term,{mode:'current',cadence:'month',amount:'10000',currency:'EGP'},office.id,createdAt)
  send(office,{collection:'subscriptions',record:term},entry(price))
  const proof:Entry={id:'partial',authorId:parent.id,studentId:'s',kind:'receipt',createdAt,
    fields:{purpose:'subscription',period:'full',month:'2026-10',amount:'3000',currency:'EGP',status:'pending'}}
  const pending=send(parent,entry(proof))
  const before=send(office,entry(decide(pending.entries.find(e=>e.id===proof.id)!,office,'approved','')))
  assert.equal(applicationQuote(before,term,clock),undefined)
  const expired:Mutation={collection:'subscriptions',record:{...term,status:'expired'}}
  const forged={...price,fields:{...price.fields,renew:'0',reviewPaid:'3000'}}
  assert.throws(()=>send(office,expired,entry(forged)))
  assert.throws(()=>send(parent,entry(forged)))
  assert.deepEqual(store.read(),before)
  const closed=send(office,expired)
  for (const data of [before,closed]) {
    const [plan]=plans(data,'s')
    assert.ok(refundReviewNeeded(data,plan,clock))
    assert.equal(refundEstimate(data,'s',term.id,clock),undefined)
    const [line]=dues(data,'s',clock.date,clock)
    assert.deepEqual([line.amount,line.paid,line.remaining,line.consumed],[10000n,3000n,7000n,0])
    assert.equal(paymentHold(data,'s',clock.date,clock),false)
    const family=snapshot(parent,data)
    assert.equal(family.lessons[0].time,'23:30')
    assert.equal(family.evaluations[0].schoolPercent,95)
    assert.equal(displayRefund(parent,family,plans(family,'s')[0],clock.stamp),undefined)
    // The complete school decides even when a coordinator lacks the lesson.
    const limited={...data,lessons:[],evaluations:[]}
    const scoped=withBillingView(branch,data,limited,at)
    assert.deepEqual(scoped.billingView?.children[0].refunds,[])
    assert.equal(displayRefund(scoped,limited,plans(limited,'s')[0],clock.stamp),undefined)
  }
  const [frozen]=plans(closed,'s')
  assert.equal(frozen.renew,false)
  assert.equal(frozen.cancelled,false)
  assert.equal(frozen.entry.fields.reviewPaid,'3000')
  assert.equal(frozen.entry.fields.startedPaid,undefined)
  assert.equal(frozen.entry.fields.cancelledPaid,undefined)
  assert.deepEqual(closed.entries.filter(e=>e.kind!=='tuition'),before.entries.filter(e=>e.kind!=='tuition'))
  assert.deepEqual(closed.lessons,before.lessons)
  assert.deepEqual(closed.evaluations,before.evaluations)
  assert.deepEqual(maintenance(closed,at),[])
  assert.deepEqual(maintenance(closed,new Date('2026-11-01T10:00Z')),[])
})
