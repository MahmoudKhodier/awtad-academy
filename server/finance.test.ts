import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Actor, Entry, Ticket } from '../src/core/types.ts'
import { createSeed, demoActor, visitor } from '../src/core/seed.ts'
import { applyBatch, StaleData } from '../src/core/records.ts'
import { apiFor } from '../src/core/client.ts'
import { acknowledge, create, decide, edit, monthTotals, prepare } from '../src/finance/model.ts'
import { authorizeFinance, canReadFinance } from './finance.ts'
import { startSandbox } from './testing.ts'

const seed = createSeed()
const parent = demoActor('parent', seed)
const manager = demoActor('manager', seed)
const office = demoActor('coordinator', seed)
const teacher = demoActor('teacher', seed)
const amount = {amount: '1001', currency: 'EGP', month: '2026-05'}
const receipt = create('r1', parent, 'receipt', {...amount, purpose:'subscription', status:'pending', support:'200',
  attachment: 'data:application/pdf;base64,JVBERi0=', supportAttachment: 'data:image/jpeg;base64,/9j/'}, {studentId:'s1'})
const salary = create('s1pay', manager, 'salary', {...amount, status:'pending'}, {staffId:teacher.id})
const coordinatorPay = {...salary, id:'a1pay', staffId: office.id}
const budget = create('budget', manager, 'budget', amount)
const expense = create('cost', manager, 'expense', {...amount, category:'Supplies', date:'2026-05-12', direction:'expense', status:'posted'})
const method = create('method', manager, 'paymentMethod', {name:'Office desk', active:'1'})
const m = (record: Entry) => ({collection: 'entries' as const, record})
const amend = (old: Entry, changes: Entry['fields']) => edit(old, {...old.fields, ...changes})
function check(actor: Actor, entry: Entry, old?: Entry, others: Entry[] = []) {
  const before = {...seed, entries:old ? [old] : []}
  const after = applyBatch(before, [entry, ...others].map(m))
  return () => authorizeFinance(actor, entry, old, before, after)
}
const deny = (op: () => void) => assert.throws(op, {status:403})
const invalid = (op: () => void) => assert.throws(op, {status:400})

test('whole-record visibility and reads after unlinking', () => {
  const rows = [receipt, salary, coordinatorPay, expense, budget, method]
  const visible = (a: Actor) => rows.filter(e => canReadFinance(a,e,seed)).map(e => e.id)
  assert.deepEqual(visible(visitor), [])
  assert.deepEqual(visible(parent), ['r1','method'])
  assert.deepEqual(visible({...parent,studentIds:['s2']}), ['method'])
  assert.deepEqual(visible(teacher), ['s1pay','method'])
  assert.deepEqual(visible(office), ['r1','a1pay','method'])
  assert.deepEqual(visible(manager), rows.map(e => e.id))
  assert.equal(canReadFinance(parent,{...receipt,staffId:teacher.id},seed),false)
  assert.equal(canReadFinance(manager,{...receipt,kind:'message'},seed),false)
})

test('receipts are parent-created for a linked student and reviewed exactly once by office', () => {
  check(parent, receipt)()
  deny(check(parent,{...receipt, studentId:'s3'}))
  deny(check(parent,{...receipt, recipientId:'s3'}))
  deny(check(parent,{...receipt, authorId:manager.id}))
  deny(check(office,{...receipt,authorId:office.id}))
  deny(check(parent,amend(receipt,{status:'approved'})))
  deny(check(parent,amend(receipt,{response:'pre-filled'})))
  const approved = decide(receipt, office, 'approved','Seen')
  check(office, approved, receipt)()
  check(manager, decide(receipt, manager, 'rejected','Unreadable'), receipt)()
  deny(check(parent,approved, receipt))
  deny(check(teacher,decide(receipt,teacher,'approved',''),receipt))
  deny(check(manager,approved,receipt))
  deny(check(office,amend(approved,{amount:'2001'}),receipt))
  deny(check(office,amend(approved,{currency:'USD'}),receipt))
  const {attachment, ...withoutFile} = approved.fields
  deny(check(office,edit(approved,withoutFile),receipt))
  deny(check(manager,decide(approved,manager,'rejected','No'),approved))
  invalid(check(office,decide(receipt,office,'rejected',' '),receipt))
  invalid(check(parent,amend(receipt,{support:'0'})))
  invalid(check(parent,amend(receipt,{supportAttachment:receipt.fields.attachment})))
  invalid(check(parent,amend(receipt,{purpose:'sponsorship'})))
  invalid(check(parent,amend(receipt,{purpose:'change',changeId:'req1'})))
  invalid(check(parent,amend(receipt,{walletLast4:'01234567890'})))
  invalid(check(parent,amend(receipt,{methodId:'unknown',methodName:'Unknown'})))
})

test('salary responses are self-only, preserve data and cannot be forged by managers', () => {
  check(manager,salary)()
  deny(check(teacher,{...salary,authorId:teacher.id}))
  deny(check(manager,acknowledge(salary,'')))
  invalid(check(manager,{...salary,staffId:manager.id}))
  invalid(check(manager,salary,undefined,[{...salary,id:'duplicate'}]))
  const question = acknowledge(salary,'Please check the month')
  check(teacher, question, salary)()
  check(office, acknowledge(coordinatorPay,''), coordinatorPay)()
  deny(check(office,question,salary))
  deny(check(manager,question,salary))
  deny(check(teacher,acknowledge(question,''),question))
  deny(check(teacher,amend(question,{amount:'99'}),salary))
  deny(check(teacher,amend(question,{status:'approved'}),salary))
  deny(check(teacher,{...question,staffId:'t2'},salary))
  invalid(check(manager,decide(question,manager,'approved',''),question))
  const approved = decide(question,manager,'approved','Month verified')
  check(manager,approved,question)()
  deny(check(manager,amend(approved,{comment:'changed'}),question))
  deny(check(manager,decide(approved,manager,'cancelled','Correction'),approved))
  const cancelled = decide(salary,manager,'cancelled','Replacement')
  check(manager,cancelled,salary)()
  deny(check(teacher,acknowledge(cancelled,''),cancelled))
  check(manager,{...salary,id:'replacement'},undefined,[cancelled])()
  const noResponse = decide(salary,manager,'approved','')
  check(teacher,acknowledge(noResponse,''),noResponse)()
})

test('only managers write ledger records, budgets and active method descriptions', () => {
  for (const e of [expense,budget,method]) {
    check(manager,e)()
    for (const a of [visitor,parent,teacher,office]) deny(check(a,{...e,authorId:a.id}))
    invalid(check(manager,amend(e,{secret:'unexpected'})))
    deny(check(manager,{...e,staffId:'t1'}))
  }
  invalid(check(manager,amend(method,{instructions:'https://example.invalid'})))
  invalid(check(manager,amend(method,{name:'1234 5678 9012 3456'})))
  invalid(check(manager,method,undefined,[{...method,id:'copy'}]))
  check(manager,amend(method,{active:'0'}),method)()
  invalid(check(manager,budget,undefined,[{...budget,id:'dup'}]))
  deny(check(manager,amend(budget,{currency:'USD'}),budget))
  check(manager,amend(budget,{amount:'10000'}),budget)()
  invalid(check(manager,amend(expense,{date:'2026-05-32'})))
  invalid(check(manager,amend(expense,{date:'2026-04-30'})))
  deny(check(manager,amend(expense,{amount:'900'}),expense))
  const voided = decide(expense,manager,'void','Mistake')
  check(manager,voided,expense)()
  deny(check(manager,expense,voided))
})

test('method selection is validated once and the receipt retains its historical label',()=>{
  const withMethod = amend(receipt,{methodId:method.id,methodName:method.fields.name})
  function add(paymentMethod:Entry,next:Entry) {
    const before = {...seed,entries:[paymentMethod]}
    return ()=>authorizeFinance(parent,next,undefined,before,applyBatch(before,[m(next)]))
  }
  add(method,withMethod)()
  invalid(add(method,amend(withMethod,{methodName:'Unknown name'})))
  invalid(add(amend(method,{active:'0'}),withMethod))
  invalid(add(method,amend(receipt,{methodName:method.fields.name})))
  const archived = amend(method,{active:'0',name:'Updated name'})
  const before = {...seed,entries:[archived,withMethod]}
  const decision = decide(withMethod,office,'approved','')
  authorizeFinance(office,decision,withMethod,before,applyBatch(before,[m(decision)]))
  assert.equal(decision.fields.methodName,'Office desk')
  deny(check(office,amend(decision,{methodName:archived.fields.name}),withMethod))
})

test('only explicit permanent, duration and extra changes can be linked or approved',()=>{
  const request:Ticket = {
    id:'change',kind:'change',studentId:'s1',submittedBy:parent.id,status:'pending',
    message:'Schedule change',createdAt:receipt.createdAt,lessonId:seed.lessons.find(l=>l.studentIds.includes('s1'))!.id,
  }
  const standalone = amend(receipt,{purpose:'change'})
  check(parent,standalone)()
  check(office,decide(standalone,office,'approved',''),standalone)()
  const linked = amend(standalone,{changeId:request.id})
  function flow(ticket:Ticket) {
    const initial = {...seed,tickets:[ticket]}
    const submitted = applyBatch(initial,[m(linked)])
    const review = (decision:'approved'|'rejected')=>{
      const next = decide(linked,office,decision,'Checked request')
      authorizeFinance(office,next,linked,submitted,applyBatch(submitted,[m(next)]))
    }
    return {
      create:()=>authorizeFinance(parent,linked,undefined,initial,submitted),
      approve:()=>review('approved'), reject:()=>review('rejected'),
    }
  }
  for (const changeType of ['permanent','duration','extra'] as const) {
    for (const status of ['pending','approved'] as const) {
      const valid = flow({...request,changeType,status})
      valid.create()
      valid.approve()
    }
  }
  for (const t of [request,{...request,changeType:'temporary' as const},
    {...request,changeType:'duration' as const,status:'cancelled' as const},
    {...request,changeType:'permanent' as const,status:'rejected' as const}]) {
    const steps = flow(t)
    invalid(steps.create)
    invalid(steps.approve)
    steps.reject()
  }
})

test('financial records reject unexpected fields, addresses and changes of month or author',()=>{
  for (const record of [receipt, salary, budget, expense, method]) {
    const owner = record.kind==='receipt' ? parent : manager
    invalid(check(owner,amend(record,{unlisted:'field'})))
    deny(check(owner,{...record,recipientId:'t1'}))
    deny(check(owner,{...record,authorId:'another'}))
    deny(check(owner,{...record,createdAt:'1999-01-01T00:00:00Z'},record))
    if (record.kind!=='paymentMethod') invalid(check(owner,amend(record,{month:'2026-00'})))
  }
  deny(check(teacher,{...salary,fields:{},authorId:teacher.id}))
  deny(check(manager,{...receipt,fields:{},authorId:manager.id}))
  invalid(check(manager,amend(expense,{direction:'refund'})))
  invalid(check(manager,decide(expense,manager,'void',''),expense))
  deny(check(manager,amend(decide(expense,manager,'void','Mistake'),{direction:'income'}),expense))
  invalid(check(manager,amend(expense,{month:'9999-12',date:'9999-12-31'})))
  deny(check(manager,amend(budget,{month:'2026-06'}),budget))
  deny(check(manager,amend(decide(salary,manager,'approved',''),{currency:'USD'}),salary))
})

test('every amount uses bounded positive minor units and an explicit currency and month', () => {
  for (const e of [expense,budget,receipt,salary]) {
    const a = e.kind === 'receipt' ? parent : manager
    for (const bad of ['0','-1','1.00','٠١','3e4',' 10','01','1000000000000000000','']) invalid(check(a,amend(e,{amount:bad})))
    for (const bad of ['EGP ','usd','JPY','EUR','']) invalid(check(a,amend(e,{currency:bad})))
    invalid(check(a,amend(e,{month:'2026-13'})))
    check(a,amend(e,{currency:'USD',amount:'999999999999999999'}))()
  }
})

test('isolated connected client saves, stamps, filters and rolls back an invalid batch', async () => {
  const school = await startSandbox(seed)
  try {
    const api = apiFor(school.url)
    const login = (id: string) => api.login(school.credentials.get(id)! as Parameters<typeof api.login>[0])
    const guardian = await login('p1'), admin = await login('m1'), staff = await login('a1'), own = await login('t1')
    const read = (token: string) => api.state(token)
    const action = async (token: string, ...entries: Entry[]) =>
      api.save(token,(await read(token)).data.revision,entries.map(m))
    const failed = action(admin.token,budget,{...budget,id:'dup'})
    await assert.rejects(failed,/INVALID/)
    assert.equal((await read(admin.token)).data.revision,admin.data.revision)
    await action(admin.token,method,salary,budget,coordinatorPay,expense)
    const copy = amend(receipt,{methodId:method.id,methodName:method.fields.name})
    const created = await action(guardian.token,copy)
    const saved = created.data.entries.find(e => e.id === copy.id)!
    assert.deepEqual(saved.fields,copy.fields)
    assert.equal(saved.updatedAt,undefined)
    assert.equal(created.data.entries.some(e => ['salary','budget','expense'].includes(e.kind)),false)
    const other = {...saved,id:'other-proof',studentId:'s3'}
    await assert.rejects(action(guardian.token,other),/FORBIDDEN/)
    await assert.rejects(action(guardian.token,decide(saved,guardian.actor,'approved','')),/FORBIDDEN/)
    await assert.rejects(action(staff.token,amend(decide(saved,staff.actor,'approved',''),{amount:'1002'})),/FORBIDDEN/)
    await assert.rejects(action(guardian.token,{...copy,id:'bad-file',fields:{...copy.fields,attachment:'data:image/png;base64,JVBERi0='}}),/INVALID/)
    const view = (await read(staff.token)).data
    const decision = decide(saved,staff.actor,'approved','')
    const changes = prepare(staff.actor,view,decision,saved).changes!
    await api.save(staff.token,view.revision,changes)
    const updated = (await read(guardian.token)).data.entries.find(e => e.id === saved.id)!
    assert.equal(updated.fields.status,'approved')
    assert.ok(updated.updatedAt)
    const state = (await read(own.token)).data
    assert.equal(state.entries.some(e => e.kind === 'receipt'),false)
    const mine = state.entries.find(e => e.id === salary.id)!
    await assert.rejects(action(own.token,amend(acknowledge(mine,''),{amount:'1'})),/FORBIDDEN/)
    await assert.rejects(action(staff.token,acknowledge(mine,'')),/FORBIDDEN/)
    await action(own.token,acknowledge(mine,''))
    const result = (await read(admin.token)).data.entries.find(e => e.id === salary.id)!
    assert.equal(result.fields.ack,'confirmed')
    await action(admin.token,decide(result,admin.actor,'approved',''))
    assert.deepEqual((await read(staff.token)).data.entries.filter(e => e.kind === 'salary').map(e => e.id),[coordinatorPay.id])
    assert.equal((await read(own.token)).data.entries.find(e => e.id === salary.id)!.fields.status,'approved')

    // Reviewer A starts before the matching submission, reviewer B approves its twin first.
    const pending = create('first',guardian.actor,'receipt',{status:'pending',purpose:'subscription',month:'2026-10',
      amount:'10000',currency:'EGP',attachment:receipt.fields.attachment},{studentId:'s1'})
    await action(guardian.token,pending)
    const prior = (await read(staff.token)).data
    const first = prior.entries.find(e=>e.id===pending.id)!
    const stale = prepare(staff.actor,prior,decide(first,staff.actor,'approved',''),first).changes!
    await action(guardian.token,{...pending,id:'second'})
    const second = (await read(admin.token)).data.entries.find(e=>e.id==='second')!
    await action(admin.token,decide(second,admin.actor,'approved',''))
    const audits = ()=>Number(school.store.db.prepare("SELECT count(*) AS n FROM audit WHERE collection='entries'").get()!.n)
    const count = audits()
    const revision = school.store.revision()
    await assert.rejects(api.save(staff.token,prior.revision,stale),StaleData)
    const fresh = (await read(staff.token)).data
    assert.equal(fresh.revision,revision)
    assert.equal(audits(),count)
    assert.equal(monthTotals(fresh.entries,'2026-10','EGP').income,10000n)
    const current = fresh.entries.find(e=>e.id===pending.id)!
    assert.equal(current.fields.status,'pending')
    // Equal installments remain possible after an explicit fresh decision.
    const reviewed = prepare(staff.actor,fresh,decide(current,staff.actor,'approved','Separate installment'),current).changes!
    const finished = await api.save(staff.token,fresh.revision,reviewed)
    assert.equal(audits(),count+1)
    assert.equal(monthTotals(finished.data.entries,'2026-10','EGP').income,20000n)

    for (const row of [budget,salary]) {
      const winner = {...row,id:row.kind+'-first',fields:{...row.fields,month:'2026-11'}}
      const loser = {...winner,id:row.kind+'-second',fields:{...winner.fields,amount:'300'}}
      const start = (await read(admin.token)).data
      await action(admin.token,winner)
      const beforeRetry = audits()
      await assert.rejects(api.save(admin.token,start.revision,[m(loser)]),StaleData)
      const latest = (await read(admin.token)).data
      assert.equal(prepare(admin.actor,latest,loser).issue,'duplicate')
      await assert.rejects(api.save(admin.token,latest.revision,[m(loser)]),/INVALID/)
      assert.equal(audits(),beforeRetry)
      assert.deepEqual((await read(admin.token)).data.entries.filter(e=>e.kind===row.kind && e.fields.month==='2026-11').map(e=>e.id),[winner.id])
    }
  } finally {
    await school.close()
  }
})
