import assert from 'node:assert/strict'
import test from 'node:test'
import {maintenance, paymentHold, plans, renewalChange, tuitionEntry} from '../src/billing/model.ts'
import {applyBatch} from '../src/core/records.ts'
import type {Academy, Actor, Entry, Mutation, Subscription} from '../src/core/types.ts'
import {authorize, canRead, checkStudentActivity, checkSubscription} from './billing.ts'
import {ApiError} from './errors.ts'
import {Store} from './store.ts'
import {prepareEntry} from './entries.ts'
import {authorizeFinance} from './finance.ts'
import {save} from './policy.ts'
import {policiesReady} from './specialist.ts'

const now=new Date('2026-06-13T08:00:00Z')
const manager:Actor={role:'manager',id:'m',studentIds:[],name:'Office'}
const local:Actor={role:'coordinator',id:'c',studentIds:['s'],branchScope:'A',name:'Local'}
const family:Actor={role:'parent',id:'p',studentIds:['s'],name:'Guardian'}
const teacher:Actor={role:'teacher',id:'t',studentIds:['s'],name:'Teacher'}
const term:Subscription={id:'term',studentId:'s',activity:'online',sessions:6,start:'2026-06-01',end:'2026-06-30',status:'active'}
const price=tuitionEntry(term,{mode:'current',cadence:'month',amount:'12345',currency:'EGP'},'m',now.toISOString())
const base:Academy={revision:1,students:[{id:'s',name:'Child',nameEn:'Child',activity:'online',branch:'A',code:'S',email:'',
  teacherId:'t',level:'beginner'}],people:[],lessons:[],evaluations:[],work:[],plan:[],entries:[],notices:[],
  progress:[],registrations:[],tickets:[],subscriptions:[]}
const paid={...base,subscriptions:[term],entries:[price]}

test('only local office can configure new terms, only linked family and office can read',t=>{
  t.mock.timers.enable({apis:['Date'],now})
  assert.equal(canRead(manager,price,paid),true)
  assert.equal(canRead(local,price,paid),true)
  assert.equal(canRead(family,price,paid),true)
  checkSubscription(term,base,paid)
  authorize(manager,price,undefined,base,paid)
  const configure=(actor:Actor)=>{
    const entry={...price,authorId:actor.id}
    authorize(actor,entry,undefined,base,{...paid,entries:[entry]})
  }
  configure(local)
  assert.throws(()=>configure(family),ApiError)
  for (const actor of [teacher,{...family,studentIds:['other']},{...local,branchScope:'B'},{...local,studentIds:[]}]) {
    assert.equal(canRead(actor,price,paid),false)
    assert.throws(()=>configure(actor),ApiError)
  }
  const moved={...paid,students:[{...base.students[0],branch:'B'}]}
  assert.throws(()=>authorize(local,{...price,authorId:'c'},undefined,base,moved),ApiError)
  assert.equal(canRead(family,{...price,staffId:'t'},paid),false)
})

test('new terms need exact matching records, unique and complete prices, no historical or legacy charges',t=>{
  t.mock.timers.enable({apis:['Date'],now})
  const create=(entry:Entry,before=base,after={...paid,entries:[entry]})=>authorize(manager,entry,undefined,before,after)
  const invalid:Entry['fields'][]=[{amount:'0'},{amount:'-10'},{amount:'12.00'},{amount:'1234567890123456789'},
    {currency:'EUR'},{mode:'next'},{termId:'other'},{sessions:'0'},{sessions:'8'},{cadence:'half'},
    {renew:'0'},{start:'2026-05-01'},{extra:'private'},{cancelled:'1'}]
  for (const change of invalid) {
    assert.throws(()=>create({...price,fields:{...price.fields,...change}}),ApiError)
  }
  assert.throws(()=>create({...price,recipientId:'c'}),ApiError)
  assert.throws(()=>create(price,base,{...paid,entries:[price,{...price,id:'clone'}]}),ApiError)
  const past={...term,start:'2025-06-01',end:'2025-06-30'}
  const old={...price,fields:{...price.fields,start:past.start,end:past.end}}
  assert.throws(()=>create(old,base,{...paid,subscriptions:[past],entries:[old]}),ApiError)
  const legacy={...base,subscriptions:[term]}
  assert.throws(()=>create(price,legacy),ApiError)
  const optIn={...price,fields:{...price.fields,mode:'next'}}
  create(optIn,legacy)
  assert.throws(()=>create(optIn,legacy,{...paid,subscriptions:[{...term,sessions:12}],entries:[optIn]}),ApiError)
  const overlap={...term,id:'legacy',status:'expired' as const}
  assert.throws(()=>create(price,{...base,subscriptions:[overlap]}),ApiError)
})

test('family can stop and undo before Cairo midnight, never change the fee, scope or history',t=>{
  t.mock.timers.enable({apis:['Date'],now})
  const stop=renewalChange(paid,family,plans(paid,'s')[0],now)
  assert.ok(stop?.collection==='entries')
  const after=applyBatch(paid,[stop])
  assert.equal(stop.record.fields.renew,'0')
  authorize(family,stop.record,price,paid,after)
  const attempt=(actor:Actor,row:Entry)=>authorize(actor,row,price,paid,{...paid,entries:[row]})
  for (const actor of [teacher,manager,local,{...family,studentIds:[]}]) assert.throws(()=>attempt(actor,stop.record),ApiError)
  const invalid:Entry['fields'][]=[{amount:'10'},{currency:'USD'},{sessions:'100'},{extra:'untrusted'},{renew:'1'}]
  for (const change of invalid)
    assert.throws(()=>attempt(family,{...stop.record,fields:{...stop.record.fields,...change}}),ApiError)
  const resume=renewalChange(after,family,plans(after,'s')[0],now)
  assert.ok(resume?.collection==='entries')
  authorize(family,resume.record,stop.record,after,applyBatch(after,[resume]))
  assert.equal(renewalChange(after,family,plans(paid,'s')[0],now),undefined)
  t.mock.timers.setTime(Date.parse('2026-06-30T21:00:00Z'))
  assert.equal(renewalChange(after,family,plans(after,'s')[0],new Date()),undefined)
  assert.throws(()=>authorize(family,resume.record,stop.record,after,applyBatch(after,[resume])),ApiError)
})

test('office can change status without overwriting charges or bypassing renewal',t=>{
  t.mock.timers.enable({apis:['Date'],now})
  const edit=(row:Subscription)=>checkSubscription(row,paid,{...paid,subscriptions:[row]})
  edit({...term,status:'paused'})
  edit({...term,status:'expired'})
  for (const change of [{studentId:'other'},{sessions:5},{activity:'football' as const},{start:'2026-06-02'},{end:'2026-06-29'}])
    assert.throws(()=>edit({...term,...change}),ApiError)
  const future={...term,id:'new',start:'2026-07-01',end:'2026-07-31'}
  assert.throws(()=>checkSubscription(future,paid,{...paid,subscriptions:[term,future]}),ApiError)
  const ended={...paid,subscriptions:[{...term,status:'expired' as const}]}
  assert.throws(()=>checkSubscription(term,ended,paid),ApiError)
})

test('activity checks see both sides of an atomic edit and legacy returns cannot restart a lapsed instruction',t=>{
  t.mock.timers.enable({apis:['Date'],now})
  const student=base.students[0]
  const away={...student,activity:'onsite' as const}
  const unsafe={...paid,students:[away]}
  assert.throws(()=>checkStudentActivity(away,paid,unsafe),/Pause the online term/)
  for (const status of ['paused','expired'] as const) {
    const row={...term,status}
    const after={...unsafe,subscriptions:[row]}
    checkStudentActivity(away,paid,after)
    checkSubscription(row,paid,after)
    assert.throws(()=>checkSubscription(term,after,unsafe),ApiError)
  }
  t.mock.timers.setTime(Date.parse('2026-09-05T12:00:00Z'))
  assert.throws(()=>checkStudentActivity(student,unsafe,paid),ApiError)
  const pause={...term,status:'paused' as const}
  const restored={...paid,subscriptions:[pause]}
  checkStudentActivity(student,unsafe,restored)
  checkSubscription(pause,unsafe,restored)
  assert.throws(()=>checkSubscription(term,restored,paid),ApiError)
  assert.deepEqual(maintenance(restored,new Date()),[])
})

test('the live renewal check honors undo until Cairo midnight and rejects client withdrawal markers',t=>{
  t.mock.timers.enable({apis:['Date'],now})
  const future={...term,id:'july',start:'2026-07-01',end:'2026-07-31'}
  const stop={...price,fields:{...price.fields,renew:'0'}}
  const stopped={...paid,entries:[stop]}
  const after={...stopped,subscriptions:[term,future]}
  t.mock.timers.setTime(Date.parse('2026-06-30T20:59:59Z'))
  assert.throws(()=>checkSubscription(future,stopped,after),/family renewal decision/)
  for (const field of ['startedPaid','cancelledPaid']) {
    const forged={...stop,fields:{...stop.fields,[field]:'0'}}
    const altered={...paid,subscriptions:[{...term,status:'expired' as const}],entries:[forged]}
    assert.throws(()=>authorize(family,forged,price,paid,altered),ApiError)
    assert.throws(()=>authorize(manager,forged,undefined,base,altered),ApiError)
  }
  t.mock.timers.setTime(Date.parse('2026-06-30T21:00:00Z'))
  checkSubscription(future,stopped,after)
  assert.throws(()=>checkSubscription(future,paid,{...paid,subscriptions:[term,future]}),ApiError)
})

test('the connected save rolls back an unresolved switch, accepts an atomic pause and never bills the gap',async t=>{
  await policiesReady
  t.mock.timers.enable({apis:['Date'],now})
  const store=new Store(':memory:')
  t.after(()=>store.close())
  const student=base.students[0]
  store.transaction(()=>{
    store.write({collection:'students',record:student})
    store.write({collection:'subscriptions',record:term})
    store.write({collection:'entries',record:price})
  })
  const commit=(...changes:Mutation[])=>store.transaction(()=>{
    const before=store.read()
    save(store,manager,before,{revision:before.revision,changes})
  })
  const move:Mutation={collection:'students',record:{...student,activity:'onsite'}}
  const original=store.read()
  assert.throws(()=>commit(move),/Pause the online term/)
  assert.deepEqual(store.read(),original)
  commit(move,{collection:'subscriptions',record:{...term,status:'paused'}})
  t.mock.timers.setTime(Date.parse('2026-09-05T12:00:00Z'))
  commit({collection:'students',record:student})
  assert.deepEqual(store.read().subscriptions,[{...term,status:'paused'}])
  assert.deepEqual(store.read().entries,[price])
})

test('a stored price survives replay and only office approval removes the tuition hold',t=>{
  t.mock.timers.enable({apis:['Date'],now})
  const store=new Store(':memory:')
  t.after(()=>store.close())
  store.transaction(()=>{
    store.write({collection:'students',record:base.students[0]})
    const before=store.read()
    const entry={...price,createdAt:'2020-01-01T00:00:00Z'}
    const after={...paid,entries:[entry]}
    const old=prepareEntry(manager,entry,before,after)
    authorize(manager,entry,old,before,after)
    checkSubscription(term,before,after)
    store.write({collection:'subscriptions',record:term})
    store.write({collection:'entries',record:entry})
  })
  assert.equal(store.read().entries[0].createdAt,now.toISOString())
  const tick=new Date('2026-07-09T08:00:00Z')
  t.mock.timers.setTime(tick.getTime())
  store.transaction(()=>{
    for (const m of maintenance(store.read(),tick)) store.write(m)
    for (const date of ['2026-07-01','2026-07-05']) {
      store.write({collection:'lessons',record:{id:'l'+date,studentIds:['s'],teacherId:'t',date,time:'12:00',
        title:'Lesson',titleEn:'Lesson',activity:'online',status:'complete',duration:30}})
      store.write({collection:'evaluations',record:{id:'e'+date,lessonId:'l'+date,studentId:'s',teacherId:'t',
        published:true,attendance:'present',createdAt:tick.toISOString(),notes:'',memorization:6,revision:6,tajweed:6,behavior:6}})
    }
  })
  assert.deepEqual(maintenance(store.read(),tick),[])
  const held=()=>paymentHold(store.read(),'s','2026-07-09')
  assert.equal(held(),true)
  const proof:Entry={id:'proof',authorId:family.id,kind:'receipt',studentId:'s',createdAt:tick.toISOString(),
    fields:{purpose:'subscription',month:'2026-07',currency:'EGP',amount:'13580',status:'pending'}}
  const saveReceipt=(actor:Actor,record:Entry)=>store.transaction(()=>{
    const before=store.read()
    const after=applyBatch(before,[{collection:'entries',record}])
    authorizeFinance(actor,record,prepareEntry(actor,record,before,after),before,after)
    store.write({collection:'entries',record})
  })
  saveReceipt(family,proof)
  assert.equal(held(),true)
  saveReceipt(manager,{...proof,fields:{...proof.fields,status:'approved',reviewerId:manager.id}})
  assert.equal(held(),false)
  assert.equal(store.read().entries.filter(e=>e.kind==='tuition').length,2)
})
