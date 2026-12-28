import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import { apiFor } from '../src/core/client.ts'
import { createSeed, demoActor } from '../src/core/seed.ts'
import type { Entry } from '../src/core/types.ts'
import { issueSession } from './auth.ts'
import { ApiError } from './errors.ts'
import { createApi } from './http.ts'
import { authorize, canRead, readInsights } from './insights.ts'
import { Store } from './store.ts'

const now = new Date('2026-01-05T12:00:00.000Z')
const forbidden = (e:unknown) => e instanceof ApiError && e.status === 403

function fixture() {
  const data = createSeed(now)
  const store = new Store(':memory:')
  const actor = demoActor('manager',data)
  const account = (id:string) => store.db.prepare(
    "INSERT INTO accounts(id,role,code,name,password_hash) VALUES(?,'parent',?,'Fixture','')").run(id,id)
  const link = (id:string,student:string) => store.db.prepare('INSERT INTO guardians VALUES (?,?)').run(id,student)
  const log = (time:string,user:string|null,action:string,collection:string|null=null,target:string|null=null) =>
    store.db.prepare('INSERT INTO audit(time,actor,action,collection,target,revision) VALUES (?,?,?,?,?,0)')
      .run(time,user,action,collection,target)
  const read = () => readInsights(store,{actor,data},now).students
  return {store,actor,data,account,link,log,read}
}

test('only a manager gets a day-level summary of active links, never raw account metadata', t => {
  const {store,actor,data,account,link,log,read} = fixture()
  t.after(() => store.close())
  for (const role of ['parent','teacher','coordinator','visitor'] as const)
    assert.throws(() => readInsights(store,{actor:demoActor(role,data),data},now),forbidden)
  assert.throws(() => readInsights(store,{actor:{...actor,id:'unrecognized'},data},now),forbidden)
  account('guardian-x')
  for (const id of ['s1','s2','s3']) link('guardian-x',id)
  log('2025-12-31T22:00:00Z','guardian-x','admin.link','students','s1')
  log('2026-01-01T22:00:00Z','guardian-x','google.login')
  log('2026-01-02T22:00:00Z','guardian-x','guardian.link.verified','students','s2')
  log('2026-01-03T22:00:00Z','guardian-x','login.failed')
  assert.deepEqual(read().slice(0,4),[
    {studentId:'s1',state:'signedIn',activatedOn:'2026-01-01',lastLoginOn:'2026-01-02'},
    {studentId:'s2',state:'waiting',activatedOn:'2026-01-03'},
    {studentId:'s3',state:'unknown'},
    {studentId:'s4',state:'unlinked'}
  ])
  assert.doesNotMatch(JSON.stringify(read()),/guardian-x|Fixture|@|T22|account|password/)
  log('2026-01-04T22:00:00Z','guardian-x','email.login')
  assert.equal(read()[1].lastLoginOn,'2026-01-05')
  store.db.prepare('DELETE FROM guardians WHERE student_id=?').run('s1')
  assert.deepEqual(read()[0],{studentId:'s1',state:'unlinked'})
  store.db.prepare('UPDATE accounts SET enabled=0').run()
  assert.deepEqual(read()[1],{studentId:'s2',state:'unlinked'})
})

test('office-approved sibling, re-enablement, same-day sign-in order and multiple guardians', t => {
  const {store,data,account,link,log,read} = fixture()
  t.after(() => store.close())
  account('family1')
  link('family1','s1')
  const ticket = {...data.tickets[0],id:'accept',kind:'link' as const,status:'approved' as const,
    submittedBy:'family1',linkedStudentId:'s1'}
  store.write({collection:'tickets',record:ticket})
  log('2026-01-01T15:00:00Z','family1','login')
  log('2026-01-01T15:01:00Z','a1','guardian.link','students','s1')
  log('2026-01-01T15:01:00Z','a1','ticket.approved','tickets','accept')
  assert.deepEqual(read()[0],{studentId:'s1',state:'waiting',activatedOn:'2026-01-01'})
  log('2026-01-01T15:01:00Z','family1','login')
  assert.equal(read()[0].lastLoginOn,'2026-01-01')
  log('2026-01-02T15:00:00Z',null,'admin.enable','accounts','family1')
  assert.equal(read()[0].activatedOn,'2026-01-01')
  log('2026-01-02T16:00:00Z',null,'admin.disable','accounts','family1')
  log('2026-01-02T22:00:00Z',null,'admin.enable','accounts','family1')
  log('2026-01-03T22:00:00Z',null,'admin.enable','accounts','family1')
  assert.deepEqual(read()[0],{studentId:'s1',state:'waiting',activatedOn:'2026-01-03'})
  account('family2')
  link('family2','s1')
  assert.deepEqual(read()[0],{studentId:'s1',state:'unknown'})
  log('2026-01-03T15:00:00Z','family2','admin.link','students','s1')
  log('2026-01-04T15:00:00Z','family2','email.login')
  assert.deepEqual(read()[0],{studentId:'s1',state:'signedIn',activatedOn:'2026-01-03',lastLoginOn:'2026-01-04'})
})

test('work minutes are staff-only, attributed, scoped, and validated across a whole proposed batch', () => {
  const data = createSeed(now)
  const branch = 'North'
  const actor = {...demoActor('coordinator',data),branchScope:branch}
  const manager = demoActor('manager',data)
  const item:Entry = {id:'work',kind:'workMinutes',authorId:actor.id,staffId:actor.id,
    createdAt:now.toISOString(),fields:{date:'2026-01-01',minutes:'400',overtime:'10',summary:'Schedule',branch}}
  const auth = (row:Entry, old?:Entry, other:Entry[] = []) =>
    authorize(actor,row,old,data,{...data,entries:[row,...other]})
  assert.ok(canRead(manager,item,data))
  assert.ok(canRead(actor,item,data))
  assert.ok(!canRead({...actor,branchScope:'East'},item,data))
  assert.ok(!canRead(demoActor('teacher',data),item,data))
  assert.ok(!canRead(demoActor('parent',data),item,data))
  assert.ok(!canRead({...actor,id:'other'},item,data))
  auth(item)
  for (const patch of [{staffId:manager.id},{authorId:manager.id},{studentId:'s1'},{recipientId:'s1'}])
    assert.throws(() => auth({...item,...patch}),forbidden)
  assert.throws(() => auth({...item,fields:{...item.fields,branch:'East'}}),forbidden)
  assert.throws(() => auth(item,{...item,fields:{...item.fields,branch:'East'}}),forbidden)
  const invalid:Entry['fields'][] = [{minutes:'11.1'},{minutes:'-1'},{summary:''},{overtime:'1e2'},{date:'2026-02-29'},
    {summary:'s'.repeat(2001)},{date:'9999-01-01'},{salary:'100'}]
  for (const patch of invalid)
    assert.throws(() => auth({...item,fields:{...item.fields,...patch}}))
  assert.throws(() => auth(item,undefined,[{...item,id:'duplicate'}]))
  assert.throws(() => auth(item,undefined,[{...item,id:'long',fields:{...item.fields,minutes:'1100'}}]))
  const other = {...item,authorId:manager.id}
  assert.ok(canRead(actor,other,data))
  assert.throws(() => auth(other,other),forbidden)
  authorize(manager,other,undefined,data,{...data,entries:[other]})
})

test('loopback API enforces role and assignment, validates writes and hides branch history after reassignment', async t => {
  const {store,data} = fixture()
  const branch = data.students[0].branch
  const scopes = new Map([['a1',branch]])
  const api = createApi(store,{branches:scopes})
  t.after(async () => {
    await new Promise<void>(resolve => api.close(() => resolve()))
    store.close()
  })
  for (const person of data.people) {
    store.write({collection:'people',record:person})
    store.db.prepare("INSERT INTO accounts(id,role,code,name,password_hash) VALUES(?,?,?,'Fixture','')")
      .run(person.id,person.role,person.id)
  }
  for (const record of data.students) store.write({collection:'students',record})
  const session = (id:string) => store.transaction(() => issueSession(store,id,'login')!.token)
  const manager = session('m1'), coordinator = session('a1'), teacher = session('t1')
  api.listen(0,'127.0.0.1')
  await once(api,'listening')
  const address = api.address()
  assert.ok(address && typeof address === 'object')
  const client = apiFor('http://127.0.0.1:'+address.port)
  assert.equal((await client.insights(manager)).students.length,data.students.length)
  await assert.rejects(client.insights(coordinator),/FORBIDDEN/)
  await assert.rejects(client.insights(teacher),/FORBIDDEN/)
  await assert.rejects(client.insights(''),/UNAUTHORIZED/)
  const item:Entry = {id:'record',kind:'workMinutes',authorId:'a1',staffId:'a1',createdAt:now.toISOString(),
    fields:{date:'2025-11-10',minutes:'60',overtime:'10',summary:'Work in branch',branch}}
  const saved = await client.save(coordinator,store.revision(),[{collection:'entries',record:item}],branch)
  assert.deepEqual(saved.data.entries[0].fields,item.fields)
  assert.equal((await client.state(manager)).data.entries[0].id,item.id)
  assert.equal((await client.state(teacher)).data.entries.length,0)
  const before = store.revision()
  await assert.rejects(client.save(coordinator,before,[{collection:'entries',record:{...item,id:'wrong',
    fields:{...item.fields,branch:'Other'}}}],branch),/FORBIDDEN/)
  assert.equal(store.revision(),before)
  scopes.set('a1','Other')
  assert.equal((await client.state(coordinator)).data.entries.length,0)
  scopes.delete('a1')
  await assert.rejects(client.insights(coordinator),/ACCESS_REVOKED/)
})
