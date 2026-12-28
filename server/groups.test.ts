import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Actor, Entry, Mutation, Person, Student } from '../src/core/types.ts'
import { applicant, draft } from '../src/groups/model.ts'
import { authorize, canRead } from './groups.ts'
import { ApiError } from './errors.ts'
import { save, sessionState, snapshot } from './policy.ts'
import { Store } from './store.ts'

const student = (id:string,branch:string):Student => ({
  id,branch,code:'code-'+id,activity:'online',name:id,nameEn:id,teacherId:'teacher',email:'',level:'1',
})
const north = student('one','North')
const south = student('two','South')
const actor = (id:string,role:Actor['role']):Actor => ({id,name:id,role,studentIds:[north.id,south.id]})
const office = actor('office','coordinator')
const other = actor('other','coordinator')
const manager = actor('manager','manager')
const teacher = actor('teacher','teacher')
const family = actor('family','parent')
const scopes = new Map([[office.id,north.branch],[other.id,south.branch]])
const candidate = (overrides:Entry['fields']={}):Entry => ({
  id:'application',authorId:office.id,kind:'groupApplicant',createdAt:'2000-01-01T00:00:00Z',
  fields:{branch:north.branch,name:'Candidate',phone:'00000000000',age:'8',point:'Not started',
    note:'Private office note',reading:'unknown',status:'open',...overrides},
})
function setup() {
  const store = new Store(':memory:')
  for (const a of [office,other,teacher,manager]) {
    const person:Person = {id:a.id,role:a.role as Person['role'],name:a.name,nameEn:a.name,active:true}
    store.write({collection:'people',record:person})
  }
  for (const record of [north,south]) store.write({collection:'students',record})
  function commit(who:Actor, record:Entry, also:Mutation[]=[]) {
    const before = store.read()
    store.transaction(() => save(store,who,before,{revision:before.revision,
      ...(who.role === 'coordinator' ? {expectedBranch:scopes.get(who.id)} : {}),
      changes:[{collection:'entries',record:structuredClone(record)},...also]},scopes))
    return store.read().entries.find(e => e.id === record.id)!
  }
  const rows = (who:Actor) => sessionState({actor:who,academy:store.read()},scopes).data.entries
  return {store,commit,rows}
}

test('group policy rejects unrecognized fields, malformed input, inactive office and addressed rows',t => {
  const {store} = setup()
  t.after(() => store.close())
  const data = store.read()
  const valid = candidate()
  authorize(office,valid,undefined,data,data)
  for (const patch of [{age:'0'},{age:'04'},{age:'1.2'},{age:'121'},{phone:'123'},{phone:'+01234abc1234'},
    {phone:'1'.repeat(17)},{reading:'maybe'},{name:' '},{point:''},{point:'x'.repeat(241)},{branch:'*'},
    {branch:'North '},{branch:''},{branch:' '},{name:'Student\nB'},{note:'x'.repeat(1001)},{status:'accepted'},{status:'archived'},
    {attachment:'fake'},{lessonId:'fake'},{pupilId:''},{pupilId:'unknown'},{pupilId:'two'}] as Entry['fields'][]) {
    assert.throws(() => authorize(office,candidate(patch),undefined,data,data),ApiError)
  }
  for (const patch of [{studentId:north.id},{staffId:teacher.id},{recipientId:family.id}]) {
    const row = {...valid,...patch}
    assert.equal(canRead(office,row,data),false)
    assert.throws(() => authorize(office,row,undefined,data,data),ApiError)
  }
  for (const who of [teacher,family,actor('unknown','coordinator'),actor('visitor','visitor')]) {
    assert.equal(canRead(who,valid,data),false)
    assert.throws(() => authorize(who,{...valid,authorId:who.id},undefined,data,data),ApiError)
  }
  const inactive = {...data,people:data.people.map(p => p.id === office.id ? {...p,active:false} : p)}
  assert.equal(canRead(office,valid,inactive),false)
  assert.throws(() => authorize(office,valid,undefined,inactive,data),ApiError)
  assert.throws(() => authorize(office,valid,undefined,data,inactive),ApiError)
})

test('office can add, link, edit, archive, reopen and unlink with no family, lesson or notice mutation',t => {
  const {store,commit,rows} = setup()
  t.after(() => store.close())
  const initial = store.read()
  assert.throws(() => commit(office,candidate({branch:''})),ApiError)
  assert.throws(() => commit(manager,{...candidate({branch:''}),authorId:manager.id}),ApiError)
  assert.throws(() => commit(office,candidate({branch:'South'})),ApiError)
  const added = commit(office,candidate())
  assert.notEqual(added.createdAt,candidate().createdAt)
  assert.equal(added.updatedAt,undefined)
  assert.deepEqual(rows(office),[added])
  assert.deepEqual(rows(other),[])
  assert.deepEqual(rows(manager),[added])
  const linked = commit(manager,{...added,fields:{...added.fields,pupilId:north.id,reading:'yes',point:'An-Naba'}})
  assert.equal(linked.authorId,office.id)
  assert.ok(linked.updatedAt)
  assert.deepEqual(rows(teacher),[])
  assert.deepEqual(rows(family),[])
  const archived = commit(office,{...linked,fields:{...linked.fields,status:'archived'}})
  assert.equal(rows(office)[0].fields.status,'archived')
  const {pupilId,...fields} = archived.fields
  const reopened = commit(manager,{...archived,fields:{...fields,status:'open'}})
  assert.equal(rows(office)[0].fields.status,'open')
  assert.equal(reopened.fields.pupilId,undefined)
  const final = store.read()
  for (const key of ['students','lessons','registrations','notices','tickets','subscriptions'] as const)
    assert.deepEqual(final[key],initial[key])
})

test('both sides of branch writes remain private, including batch transfers and attempts to relabel a branch',t => {
  const {store,commit,rows} = setup()
  t.after(() => store.close())
  const linked = commit(office,candidate({pupilId:north.id}))
  const before = store.read()
  for (const who of [teacher,family,other]) {
    assert.throws(() => commit(who,linked),ApiError)
    assert.throws(() => commit(who,{...candidate(),authorId:who.id,id:'new'}),ApiError)
  }
  assert.throws(() => commit(manager,{...linked,fields:{...linked.fields,branch:south.branch,pupilId:south.id}}),ApiError)
  assert.throws(() => commit(office,{...linked,fields:{...linked.fields,pupilId:south.id}}),ApiError)
  assert.throws(() => commit(office,{...linked,fields:{...linked.fields,authorId:manager.id}}),ApiError)
  assert.throws(() => commit(office,{...linked,authorId:manager.id}),ApiError)
  assert.throws(() => commit(manager,linked,[{collection:'students',record:{...north,branch:south.branch}}]),ApiError)
  assert.throws(() => commit(manager,{...linked,fields:{...linked.fields,pupilId:south.id}},
    [{collection:'students',record:{...south,branch:north.branch}}]),ApiError)
  assert.deepEqual(store.read(),before)
  store.write({collection:'students',record:{...north,branch:south.branch}})
  assert.deepEqual(rows(office),[])
  assert.deepEqual(rows(other),[])
  assert.deepEqual(rows(manager),[linked])
  const {pupilId,...fields} = linked.fields
  assert.throws(() => commit(office,{...linked,fields}),ApiError)
  const restored = commit(manager,{...linked,fields})
  assert.deepEqual(rows(office),[restored])
  assert.deepEqual(rows(other),[])
  assert.deepEqual(snapshot(office,store.read()).entries,[restored])
})

test('a branch with no student profiles can still take a standalone application',t => {
  const {store} = setup()
  t.after(() => store.close())
  const assignment = new Map([[office.id,'New office']])
  const actor = {...office,studentIds:[]}
  const record = applicant(actor,{...draft('New office'),name:'Applicant',phone:'٠٠٠٠٠٠٠٠',age:'١١',point:'البقرة'},'open')
  const before = store.read()
  store.transaction(() => save(store,actor,before,{revision:before.revision,expectedBranch:'New office',
    changes:[{collection:'entries',record}]},assignment))
  const view = sessionState({actor,academy:store.read()},assignment).data
  assert.deepEqual(view.students,[])
  assert.deepEqual(view.entries.map(e => e.id),[record.id])
})
