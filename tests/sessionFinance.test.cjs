const {test} = require('node:test')
const assert = require('node:assert/strict')
const {mount, demoStore} = require('./sessionHarness.cjs')
const {apiFor} = require('../src/core/client.ts')
const {createSeed, emptyAcademy} = require('../src/core/seed.ts')
const {create, decide, monthTotals, prepare} = require('../src/finance/model.ts')
const {activeSalary, monthlyBudget} = require('../src/finance/policy.ts')
const {startSandbox} = require('../server/testing.ts')

const {students,people} = createSeed()
const seed = {...emptyAcademy(),students:students.slice(0,2),people}
const amount = {amount:'10000',month:'2026-05',currency:'EGP'}

function changes({actor,data},entry,old) {
  const result = prepare(actor,data,entry,old)
  assert.ok(result.changes,result.issue)
  return result.changes
}

for (const kind of ['budget','salary']) {
  test('two demo managers creating the same '+kind+' with distinct IDs keep only the first save',async t => {
    const local = demoStore(seed)
    const first = await mount(t,{local,role:'manager'})
    const second = await mount(t,{local,role:'manager'})
    const manager = first.current.actor
    const winner = kind==='budget' ? create('winner',manager,kind,amount) :
      create('winner',manager,kind,{...amount,status:'pending'},{staffId:'t1'})
    const loser = {...winner,id:'loser',fields:{...winner.fields,amount:'33300'}}
    const oldView = second.current
    const draft = changes(oldView,loser)
    assert.equal(await first.current.save(changes(first.current,winner)),true)
    assert.equal(await oldView.save(draft),false)
    assert.equal(second.current.data,oldView.data)
    assert.deepEqual(second.current.collision.changes,draft)
    assert.deepEqual(second.current.collision.fresh.data.entries,[winner])
    assert.equal(await second.current.save(draft),false)
    second.current.loadFresh()
    const {actor,data,collision} = second.current
    assert.equal(collision,undefined)
    assert.deepEqual(data.entries,[winner])
    assert.equal(prepare(actor,data,loser).issue,'duplicate')
    if (kind==='budget') {
      const budget = monthlyBudget(data.entries,amount.month,amount.currency)
      assert.equal(budget.fields.amount,amount.amount)
      assert.equal(monthTotals(data.entries,amount.month,amount.currency).budget,BigInt(amount.amount))
    } else {
      assert.deepEqual(activeSalary(data.entries,'t1',amount.month,amount.currency),winner)
    }
    assert.equal(await oldView.save(draft),false)
    assert.deepEqual(local.attempts,[0,0])
    assert.equal(local.data.revision,1)
    assert.deepEqual(local.data.entries,[winner])
  })
}

test('loopback review of an identical proof needs a fresh decision before a second approval or audit write',async t => {
  const school = await startSandbox(seed)
  t.after(() => school.close())
  const api = apiFor(school.url)
  const guardian = await api.login(school.credentials.get('p1'))
  const manager = await api.login(school.credentials.get('m1'))
  const receipt = create('original',guardian.actor,'receipt',{
    ...amount,status:'pending',purpose:'subscription',attachment:'data:application/pdf;base64,JVBERi0=',
  },{studentId:'s1'})
  const submitted = await api.save(guardian.token,guardian.data.revision,changes(guardian,receipt))
  const officeApi = apiFor(school.url)
  const requests = t.mock.method(officeApi,'save')
  const office = await mount(t,{api:officeApi})
  assert.equal(await office.current.signIn(school.credentials.get('a1')),true)
  const view = office.current
  const original = view.data.entries.find(e=>e.id===receipt.id)
  const approval = changes(view,decide(original,view.actor,'approved',''),original)

  const copy = {...receipt,id:'second'}
  await api.save(guardian.token,submitted.data.revision,changes(submitted,copy))
  const latest = await api.state(manager.token)
  const matching = latest.data.entries.find(e=>e.id===copy.id)
  await api.save(manager.token,latest.data.revision,changes(latest,decide(matching,manager.actor,'approved',''),matching))
  const audits = () => Number(school.store.db.prepare("SELECT count(*) AS n FROM audit WHERE collection='entries'").get().n)
  const count = audits()
  const revision = school.store.revision()

  assert.equal(await view.save(approval),false)
  assert.equal(office.current.collision.fresh.data.revision,revision)
  assert.equal(await office.current.save(approval),false)
  office.current.loadFresh()
  const fresh = office.current
  const stillPending = fresh.data.entries.find(e=>e.id===original.id)
  assert.equal(fresh.collision,undefined)
  assert.equal(stillPending.fields.status,'pending')
  assert.equal(fresh.data.entries.find(e=>e.id===copy.id).fields.status,'approved')
  assert.equal(monthTotals(fresh.data.entries,amount.month,amount.currency).income,10000n)
  assert.equal(await view.save(approval),false)
  assert.equal(requests.mock.callCount(),1)
  assert.equal(school.store.revision(),revision)
  assert.equal(audits(),count)

  const reviewed = decide(stillPending,fresh.actor,'approved','Verified separate installment')
  assert.equal(await fresh.save(changes(fresh,reviewed,stillPending)),true)
  assert.equal(requests.mock.callCount(),2)
  assert.equal(audits(),count+1)
  assert.equal(monthTotals(office.current.data.entries,amount.month,amount.currency).income,20000n)
})
