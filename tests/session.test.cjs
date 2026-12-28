const {test} = require('node:test')
const assert = require('node:assert/strict')
const {mount, scriptedApi} = require('./sessionHarness.cjs')
const {createSeed, demoActor, emptyAcademy, visitor} = require('../src/core/seed.ts')
const {applyBatch} = require('../src/core/records.ts')
const {create, financeRows, prepare} = require('../src/finance/model.ts')

const data = {...emptyAcademy(), revision:7, students:createSeed().students.slice(0,2)}
const actor = demoActor('parent',data)
const proof = create('proof',actor,'receipt',{
  month:'2026-05', currency:'EGP', amount:'10000', status:'pending', purpose:'subscription',
  attachment:'data:application/pdf;base64,JVBERi0=',
}, {studentId:'s2'})
data.entries.push(proof)
const state = {actor,data}
const draft = prepare(actor,data,{...proof,id:'new-proof'}).changes
const saved = {actor,data:applyBatch(data,draft)}
const other = {actor,data:applyBatch(data,[{collection:'entries',record:{...proof,id:'other'}}])}
const credentials = {role:'parent',code:'p1',password:'synthetic'}
const login = {...state,token:'replacement'}
const stale = () => new Response(null,{status:409})
const expired = () => Response.json({code:'UNAUTHORIZED'},{status:401})
const offline = () => new TypeError('offline')

async function authenticated(t, ...responses) {
  const {api,calls} = scriptedApi(t,state,...responses)
  const app = await mount(t,{api,token:'original'})
  app.current.selectStudent('s2')
  assert.equal(app.current.student.id,'s2')
  assert.equal(financeRows(app.current)[0].fields.attachment,proof.fields.attachment)
  return {app,calls}
}

function assertVisitor(session) {
  assert.deepEqual(session.actor,visitor)
  assert.deepEqual(session.data,emptyAcademy())
  assert.equal(session.student,undefined)
  assert.equal(session.collision,undefined)
  assert.equal(session.busy,false)
}

for (const step of ['refresh','save','conflict reload']) {
  test('401 on '+step+' clears the private snapshot, selected child, conflict and both token copies',async t => {
    const replies = step==='refresh' ? [stale(),other,expired()] :
      step==='save' ? [expired()] : [stale(),expired()]
    const {app,calls} = await authenticated(t,...replies,expired(),login)
    if (step==='refresh') {
      assert.equal(await app.current.save(draft),false)
      assert.deepEqual(app.current.collision.fresh,other)
      assert.equal(await app.current.refresh(),false)
    } else {
      assert.equal(await app.current.save(draft),false)
    }
    const paths = ['state','save']
    if (step!=='save') paths.push('state') // Reload after 409
    if (step==='refresh') paths.push('state') // Explicit refresh with conflict open
    assert.deepEqual(calls.map(c=>c.name),paths)
    assert.ok(calls.every(c=>c.auth==='Bearer original'))
    assert.ok(app.current.error)
    assertVisitor(app.current)
    assert.equal(app.token,undefined)
    app.current.loadFresh()
    assertVisitor(app.current)
    // A second request must never use the expired in-memory token.
    const count = calls.length
    assert.equal(await app.current.refresh(),false)
    assert.ok(calls.slice(count).every(c=>!c.auth))
    assert.equal(await app.current.signIn(credentials),true)
    assert.equal(app.current.student.id,'s1')
    assert.equal(app.token,'replacement')
  })
}

test('401 is authoritative even if the response body is empty',async t => {
  const {app} = await authenticated(t,new Response(null,{status:401}))
  assert.equal(await app.current.refresh(),false)
  assertVisitor(app.current)
  assert.equal(app.token,undefined)
})

test('expired stored credentials boot into a signed-out session',async t => {
  const {api} = scriptedApi(t,expired())
  const app = await mount(t,{api,token:'expired'})
  assertVisitor(app.current)
  assert.equal(app.token,undefined)
  assert.equal(app.current.blocked,false)
})

for (const step of ['refresh','save','conflict reload']) {
  test('offline '+step+' preserves the original snapshot, selection and draft for retry',async t => {
    const replies = step==='conflict reload' ? [stale(),offline()] : [offline()]
    const {app,calls} = await authenticated(t,...replies,saved)
    const before = app.current
    const original = structuredClone(draft)
    assert.equal(await (step==='refresh' ? before.refresh() : before.save(draft)),false)
    assert.equal(app.current.data,before.data)
    assert.equal(app.current.actor,before.actor)
    assert.equal(app.current.student,before.student)
    assert.equal(app.token,'original')
    assert.equal(app.current.collision,undefined)
    assert.ok(app.current.error)
    assert.equal(app.current.busy,false)
    assert.equal(await app.current.save(draft),true)
    assert.deepEqual(calls.at(-1).body,{revision:data.revision,changes:original})
    assert.deepEqual(app.current.data,saved.data)
    assert.equal(app.current.error,'')
  })
}

test('offline refresh retains an existing conflict and loadFresh discards the losing draft without a write',async t => {
  const {app,calls} = await authenticated(t,stale(),other,offline())
  const before = app.current
  assert.equal(await before.save(draft),false)
  const collision = app.current.collision
  assert.equal(collision.base,before.data)
  assert.deepEqual(collision.changes,draft)
  assert.deepEqual(collision.fresh,other)
  // A second tap may still hold the render from before the 409 was observed.
  assert.equal(await before.save(draft),false)
  assert.equal(await app.current.save(draft),false)
  assert.deepEqual(calls.map(c=>c.name),['state','save','state'])
  assert.equal(await app.current.refresh(),false)
  assert.equal(app.current.collision,collision)
  app.current.loadFresh()
  assert.deepEqual(app.current.data,other.data)
  assert.equal(app.current.collision,undefined)
  assert.equal(app.current.error,'')
  assert.equal(app.current.student.id,'s2')
  assert.equal(await before.save(draft),false)
  assert.deepEqual(calls.map(c=>c.name),['state','save','state','state'])
})

test('queued recovery cannot replace a refresh in flight or overwrite its result',async t => {
  const pending = Promise.withResolvers()
  const {app,calls} = await authenticated(t,stale(),other,pending.promise)
  assert.equal(await app.current.save(draft),false)
  const conflict = app.current
  const refreshing = conflict.refresh()
  const newest = {actor,data:applyBatch(other.data,draft)}
  try {
    conflict.loadFresh()
    assert.equal(app.current.collision,conflict.collision)
    assert.equal(app.current.data,conflict.data)
  } finally {
    pending.resolve(newest)
  }
  assert.equal(await refreshing,true)
  conflict.loadFresh()
  assert.equal(app.current.collision,undefined)
  assert.deepEqual(app.current.data,newest.data)
  assert.deepEqual(calls.map(c=>c.name),['state','save','state','state'])
})

for (const reason of ['logout','expiry']) {
  test('queued conflict recovery cannot restore private data after '+reason,async t => {
    const {app} = await authenticated(t,stale(),other,reason==='logout' ? {ok:true} : expired())
    assert.equal(await app.current.save(draft),false)
    assert.ok(app.current.collision)
    const queued = app.current.loadFresh
    if (reason==='logout') assert.equal(await app.current.logout(),true)
    else assert.equal(await app.current.refresh(),false)
    assertVisitor(app.current)
    queued()
    assertVisitor(app.current)
  })
}

test('sign-in persists a new token and offline logout still clears the local session',async t => {
  const {api,calls} = scriptedApi(t,expired(),login,offline())
  const app = await mount(t,{api})
  assertVisitor(app.current)
  assert.equal(await app.current.signIn(credentials),false)
  assertVisitor(app.current)
  assert.equal(app.token,undefined)
  assert.equal(await app.current.signIn(credentials),true)
  assert.equal(app.token,login.token)
  assert.deepEqual(app.current.actor,actor)
  assert.equal(app.current.student.id,'s1')
  assert.equal(await app.current.logout(),true)
  assert.deepEqual(calls.map(c=>c.name),['login','login','logout'])
  assert.equal(calls.at(-1).auth,'Bearer replacement')
  assert.ok(app.current.error)
  assertVisitor(app.current)
  assert.equal(app.token,undefined)
})

test('logout hides private data even if token storage fails',async t => {
  const {api} = scriptedApi(t,state,stale(),other,{ok:true})
  const app = await mount(t,{api,token:'original',local:{
    async saveToken() { throw new Error('STORAGE') },
  }})
  assert.equal(await app.current.save(draft),false)
  assert.ok(app.current.collision)
  await app.current.logout()
  assertVisitor(app.current)
  assert.ok(app.current.error)
})

test('the synchronous lock drops duplicate taps and competing operations until a save settles',async t => {
  const pending = Promise.withResolvers()
  const {app,calls} = await authenticated(t,pending.promise,saved)
  const initial = app.current
  const saving = initial.save(draft)
  try {
    assert.equal(app.current.busy,true)
    assert.equal(await initial.save(draft),false)
    assert.equal(await app.current.refresh(),false)
    assert.equal(await app.current.logout(),false)
    assert.deepEqual(calls.map(c=>c.name),['state','save'])
  } finally {
    pending.resolve(saved)
  }
  assert.equal(await saving,true)
  assert.equal(app.current.busy,false)
  assert.deepEqual(app.current.data,saved.data)
  assert.equal(await app.current.refresh(),true)
  assert.deepEqual(calls.map(c=>c.name),['state','save','state'])
})

const forbidden = (code='FORBIDDEN') => Response.json({code},{status:403})
test('a denied state read clears saved access on launch even if the server has no JSON error body',async t => {
  const {api} = scriptedApi(t,new Response(null,{status:403}))
  const app = await mount(t,{api,token:'unassigned'})
  assertVisitor(app.current)
  assert.equal(app.current.blocked,false)
  assert.equal(app.token,undefined)
})

for(const step of ['refresh','save','conflict reload']){
  test('removed account scope clears data, proofs, draft conflicts and credentials on '+step,async t=>{
    const responses = step==='refresh'?[stale(),other,forbidden()]:
      step==='save'?[forbidden('ACCESS_REVOKED')]:[stale(),forbidden()]
    const {app} = await authenticated(t,...responses)
    assert.equal(await app.current.save(draft),false)
    if(step==='refresh'){
      assert.ok(app.current.collision)
      assert.equal(await app.current.refresh(),false)
    }
    assertVisitor(app.current)
    assert.equal(app.token,undefined)
    assert.match(app.current.error,/access changed/)
  })
}

for(const code of ['FORBIDDEN','MANAGER_REVIEW']){
  test(code+' on an individual edit preserves access without saving or retrying',async t=>{
    const {app,calls} = await authenticated(t,forbidden(code),state)
    const before = app.current
    assert.equal(await before.save(draft),false)
    assert.equal(app.current.actor,before.actor)
    assert.equal(app.current.data,before.data)
    assert.equal(app.token,'original')
    if(code==='MANAGER_REVIEW')assert.match(app.current.error,/manager needs to review/)
    assert.deepEqual(calls.map(c=>c.name),['state','save'])
    assert.equal(await app.current.refresh(),true)
  })
}

const coordinator={...actor,role:'coordinator',id:'office',branchScope:'North'}
const oldOffice={actor:coordinator,data}
for(const event of ['assignment','student','receipt','legacy']){
  test('retire private views immediately after a '+event+' scope change without replaying the save',async t=>{
    const {branchScope,...withoutBranch}=coordinator
    const initial=event==='legacy'?{actor:withoutBranch,data}:oldOffice
    const fresh={actor:{...initial.actor,...(event==='assignment'?{branchScope:'South'}:{}),
      studentIds:event==='receipt'?actor.studentIds:['s1']},
      data:{...data,entries:[],students:event==='receipt'?data.students:data.students.slice(0,1)}}
    const error=event==='assignment'?forbidden('SCOPE_CHANGED'):event==='legacy'?forbidden():stale()
    const {api,calls}=scriptedApi(t,initial,error,fresh)
    const app=await mount(t,{api,token:'valid'})
    const prior=app.current
    assert.equal(await prior.save(draft),false)
    assert.deepEqual(app.current.data,fresh.data)
    assert.deepEqual(app.current.actor,fresh.actor)
    assert.equal(app.current.viewVersion,prior.viewVersion+1)
    assert.equal(app.current.collision,undefined)
    assert.equal(app.token,'valid')
    assert.match(app.current.error,/records changed/)
    assert.equal(await prior.save(draft),false)
    assert.deepEqual(calls.map(c=>c.name),['state','save','state'])
    assert.equal(calls[1].body.expectedBranch,event==='legacy'?null:'North')
  })
}
test('an assignment change followed by an offline state read hides proofs until reauthentication can finish',async t=>{
  const next={actor:{...coordinator,branchScope:'South',studentIds:[]},data:emptyAcademy()}
  const {api,calls}=scriptedApi(t,oldOffice,forbidden('SCOPE_CHANGED'),offline(),next)
  const app=await mount(t,{api,token:'valid'})
  assert.equal(await app.current.save(draft),false)
  assertVisitor(app.current)
  assert.equal(app.current.ready,false)
  assert.equal(app.current.blocked,true)
  assert.equal(app.token,'valid')
  app.current.retry()
  void app.current
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(app.current.ready,true)
  assert.equal(app.current.blocked,false)
  assert.equal(app.current.actor.branchScope,'South')
  assert.deepEqual(calls.map(c=>c.name),['state','save','state','state'])
})
test('a current scoped denial keeps the open decision and does not make a second request',async t=>{
  const {api,calls}=scriptedApi(t,oldOffice,forbidden())
  const app=await mount(t,{api,token:'valid'})
  const prior=app.current
  assert.equal(await prior.save(draft),false)
  assert.equal(prior.data,app.current.data)
  assert.equal(prior.viewVersion,app.current.viewVersion)
  assert.equal(app.token,'valid')
  assert.deepEqual(calls.map(c=>c.name),['state','save'])
})

for(const reason of ['reassignment','ambiguous transfer','ordinary edit']){
  test('hide sensitive controls while the state read is pending after '+reason,async t=>{
    const reassigned=reason==='reassignment'
    const next=reason==='ordinary edit'?{...oldOffice,data:other.data}:
      {actor:{...coordinator,branchScope:reassigned?'South':'North',studentIds:[]},data:emptyAcademy()}
    const gate=Promise.withResolvers()
    const {api,calls}=scriptedApi(t,oldOffice,reassigned?forbidden('SCOPE_CHANGED'):stale(),gate.promise)
    const app=await mount(t,{api,token:'valid'})
    const before=app.current
    assert.equal(before.viewCurrent(),true)
    const pending=before.save(draft)
    await new Promise(resolve=>setImmediate(resolve))
    try {
      assert.ok(app.current.accessCheck)
      assert.equal(before.viewCurrent(),false)
      assert.equal(app.current.viewCurrent(),false)
      if(reassigned)assert.deepEqual(app.current.data,emptyAcademy())
      assert.equal(await before.save(draft),false)
      assert.deepEqual(calls.map(c=>c.name),['state','save','state'])
    } finally {
      gate.resolve(next)
      assert.equal(await pending,false)
    }
    assert.equal(app.current.accessCheck,undefined)
    assert.equal(app.current.viewCurrent(),true)
    assert.equal(before.viewCurrent(),reason==='ordinary edit')
    if(reason==='ordinary edit'){
      assert.deepEqual(app.current.collision.fresh,next)
      app.current.loadFresh()
      assert.equal(before.viewCurrent(),false)
    }else assert.equal(app.current.collision,undefined)
    assert.deepEqual(app.current.data,next.data)
  })
}

for(const denied of [false,true]){
  test('same-page retry revalidates a memory-only session and clears the offline notice, denied='+denied,async t=>{
    const south={actor:{...coordinator,branchScope:'South',studentIds:[]},data:emptyAcademy()}
    const {api,calls}=scriptedApi(t,{...oldOffice,token:'web-only'},stale(),offline(),denied?forbidden():south)
    const restore=t.mock.fn(async()=>undefined)
    const app=await mount(t,{api,local:{restoreToken:restore,saveToken:async()=>{}}})
    assert.equal(await app.current.signIn({...credentials,role:'coordinator'}),true)
    assert.equal(await app.current.save(draft),false)
    assert.equal(app.current.blocked,true)
    assertVisitor(app.current)
    app.current.retry()
    void app.current
    await new Promise(resolve=>setImmediate(resolve))
    assert.equal(app.current.ready,true)
    assert.equal(app.current.blocked,false)
    assert.equal(restore.mock.callCount(),1)
    assert.deepEqual(calls.map(c=>c.name),['login','save','state','state'])
    assert.equal(calls.at(-1).auth,'Bearer web-only')
    if(denied){
      assertVisitor(app.current)
      assert.match(app.current.error,/access changed/)
      app.current.retry()
      void app.current
      await new Promise(resolve=>setImmediate(resolve))
      assert.equal(calls.length,4)
      assert.equal(restore.mock.callCount(),2)
    }else{
      assert.deepEqual(app.current.actor,south.actor)
      assert.equal(app.current.error,'')
    }
  })
}

for(const transfer of [false,true]){
  test('offline retry restores the pending reply alone, only for an unchanged assignment, transfer='+transfer,async t=>{
    const scope=transfer?'South':'North'
    const {api,calls}=scriptedApi(t,oldOffice,stale(),offline(),{...oldOffice,actor:{...coordinator,branchScope:scope}})
    const app=await mount(t,{api,token:'valid'})
    const row={...proof,fields:{...proof.fields,status:'approved',response:'My note'}}
    assert.equal(await app.current.save([{collection:'entries',record:row}]),false)
    assertVisitor(app.current)
    assert.equal(app.current.receiptReply,undefined)
    const retry=app.current.retry
    retry()
    void app.current
    await new Promise(resolve=>setImmediate(resolve))
    assert.equal(app.current.actor.branchScope,scope)
    assert.deepEqual(app.current.receiptReply,transfer?undefined:{id:proof.id,text:'My note'})
    assert.equal(app.current.data.entries[0].fields.status,'pending')
    retry()
    void app.current
    await new Promise(resolve=>setImmediate(resolve))
    assert.deepEqual(calls.map(c=>c.name),['state','save','state','state'])
    app.current.replyOpened()
    assert.equal(app.current.receiptReply,undefined)
  })
}
