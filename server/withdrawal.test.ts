import test from 'node:test'
import assert from 'node:assert/strict'
import {refundEstimate, tuitionEntry} from '../src/billing/model.ts'
import {lessonClock} from '../src/core/lessonTime.ts'
import type {Actor, Entry, Mutation, Subscription, Ticket} from '../src/core/types.ts'
import {save, snapshot} from './policy.ts'
import {policiesReady} from './specialist.ts'
import {Store} from './store.ts'

const at=new Date('2026-06-02T08:42:13.352Z')
const parent:Actor={id:'p1',name:'Test',role:'parent',studentIds:['s']}
const manager:Actor={id:'m1',name:'Test',role:'manager',studentIds:['s']}
const term:Subscription={id:'term',studentId:'s',activity:'online',start:'2026-06-01',end:'2026-06-30',sessions:8,status:'active'}
const price=tuitionEntry(term,{mode:'current',cadence:'month',currency:'EGP',amount:'32000'},'m1',at.toISOString())
const proof:Entry={id:'proof',authorId:'p1',studentId:'s',kind:'receipt',createdAt:at.toISOString(),
  fields:{purpose:'subscription',month:'2026-06',period:'full',amount:'17005',currency:'EGP',status:'approved'}}
const request:Ticket={id:'now',kind:'withdraw',studentId:'s',submittedBy:'p1',status:'pending',createdAt:'2026-05-01T00:00:00Z',
  preStart:true,stopTerm:{id:'term',activity:'online',start:term.start,end:term.end},message:'Family test'}
const end:Mutation={collection:'subscriptions',record:{...term,status:'expired'}}
const ticket=(record:Ticket):Mutation=>({collection:'tickets',record:{...record}})

function setup() {
  const store=new Store(':memory:')
  store.transaction(()=>{
    store.write({collection:'students',record:{id:'s',name:'Test',nameEn:'Test',activity:'online',branch:'A',
      code:'S',email:'',teacherId:'t',level:'beginner'}})
    store.write({collection:'subscriptions',record:term})
    store.write({collection:'entries',record:price})
    store.write({collection:'entries',record:proof})
    store.write({collection:'lessons',record:{id:'class',studentIds:['s'],teacherId:'t',activity:'online',
      title:'Test',titleEn:'Test',date:'2026-06-05',time:'14:00',status:'scheduled',duration:30}})
  })
  const commit=(actor:Actor,...changes:Mutation[])=>store.transaction(()=>{
    const before=store.read()
    save(store,actor,before,{revision:before.revision,changes},new Map([['c1','B']]))
  })
  return {store,commit}
}

test('connected save stamps only the submitting family, refuses edited or incomplete approval, and settles no money',async t=>{
  await policiesReady
  t.mock.timers.enable({apis:['Date'],now:at})
  const {store,commit}=setup()
  t.after(()=>store.close())
  const original=store.read()
  const forged={tuitionId:price.id,amount:'32000',paid:'32000',currency:'EGP' as const}
  for (const patch of [{kind:'support' as const},{starts:'2026-06-15'},{withdrawalQuote:forged},
    {preStart:undefined,withdrawalQuote:forged},{stopTerm:undefined},{lessonId:'class'},
    {stopTerm:{...request.stopTerm!,end:'2026-06-29'}}])
    assert.throws(()=>commit(parent,ticket({...request,...patch})))
  assert.throws(()=>commit({...parent,studentIds:[]},ticket(request)))
  assert.deepEqual(store.read(),original)
  commit(parent,ticket(request))
  const pending=store.read(), saved=pending.tickets[0]
  assert.equal(saved.createdAt,at.toISOString())
  assert.deepEqual(saved.withdrawalQuote,{...forged,paid:'17005'})
  assert.deepEqual(pending.entries,original.entries)
  assert.deepEqual(pending.subscriptions,original.subscriptions)
  assert.deepEqual(snapshot(parent,pending).tickets,[saved])
  assert.deepEqual(snapshot({...parent,id:'p2'},pending).tickets,[])
  assert.deepEqual(snapshot({...parent,id:'t',role:'teacher'},pending).tickets,[])
  t.mock.timers.setTime(Date.parse('2026-06-07T09:00:00Z'))
  const approved:Ticket={...saved,status:'approved',response:'Office review completed.'}
  assert.throws(()=>commit(manager,end))
  assert.throws(()=>commit(manager,ticket(approved)))
  assert.throws(()=>commit(manager,end,ticket({...approved,withdrawalQuote:forged})))
  assert.throws(()=>commit({...manager,id:'c1',role:'coordinator'},end,ticket(approved)))
  assert.deepEqual(store.read(),pending)
  commit(manager,end,ticket(approved))
  const closed=store.read()
  assert.equal(closed.tickets[0].handledAt,new Date().toISOString())
  assert.equal(closed.tickets[0].createdAt,at.toISOString())
  assert.equal(closed.subscriptions[0].status,'expired')
  assert.equal(closed.entries.find(e=>e.id===price.id)?.fields.cancelledPaid,'17005')
  assert.deepEqual(refundEstimate(closed,'s',term.id,lessonClock()),
    {started:false,currency:'EGP',paid:17005n,deduction:1701n,estimate:15304n})
  assert.deepEqual(closed.entries.filter(e=>e.id!==price.id),[proof])
  assert.deepEqual(closed.lessons,original.lessons)
})

test('connected cancellation retains the snapshot, does not end the term and cannot backdate another application',async t=>{
  await policiesReady
  t.mock.timers.enable({apis:['Date'],now:at})
  const {store,commit}=setup()
  t.after(()=>store.close())
  commit(parent,ticket(request))
  const before=store.read()
  const cancel={...before.tickets[0],status:'cancelled' as const}
  assert.throws(()=>commit(parent,ticket({...cancel,withdrawalQuote:undefined})))
  commit(parent,ticket(cancel))
  t.mock.timers.setTime(Date.parse('2026-06-05T11:00:00Z'))
  assert.throws(()=>commit(parent,ticket({...request,id:'late'})))
  const after=store.read()
  assert.equal(after.tickets.length,1)
  assert.equal(after.tickets[0].status,'cancelled')
  assert.deepEqual(after.tickets[0].withdrawalQuote,cancel.withdrawalQuote)
  assert.deepEqual(after.entries,before.entries)
  assert.deepEqual(after.subscriptions,[term])
})
