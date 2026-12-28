import assert from 'node:assert/strict'
import { mkdtempDisposableSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import type { Evaluation, Lesson, Mutation, Notice, Ticket } from '../src/core/types.ts'
import { authenticate, issueSession } from './auth.ts'
import { save, snapshot } from './policy.ts'
import { deliverPush, enqueuePush, pushRoute, type PushProviders } from './push.ts'
import type { Delivery } from './pushProviders.ts'
import { pushSchema } from './pushSchema.ts'
import { Store } from './store.ts'

const lesson:Lesson = {id:'lesson',studentIds:['student'],teacherId:'teacher',activity:'online',
  title:'PRIVATE',titleEn:'PRIVATE',date:'2030-01-12',time:'12:00',duration:30,status:'scheduled'}
const evaluation:Evaluation = {id:'report',lessonId:lesson.id,studentId:'student',teacherId:'teacher',
  attendance:'present',published:true,createdAt:'2030-01-12T13:00:00Z',notes:'PRIVATE',
  memorization:5,revision:7,tajweed:6,behavior:9}
const address = 'teacher@example.test'
const token = (name:string) => 'ExpoPushToken[synthetic-'+name+']'

function fixture(t:TestContext, persistent=false) {
  const dir = persistent && mkdtempDisposableSync(join(tmpdir(),'awtad-push-'))
  const path = dir ? join(dir.path,'academy.sqlite') : ':memory:'
  let store = new Store(path,{create:true})
  t.after(()=>{if(store.db.isOpen)store.close(); if(dir)dir.remove()})
  store.db.exec(pushSchema)
  const student = {id:'student',teacherId:'teacher',name:'PRIVATE',nameEn:'',code:'test',
    activity:'online' as const,branch:'north',email:'',level:''}
  store.write({collection:'students',record:student})
  store.write({collection:'students',record:{...student,id:'other',teacherId:'another',branch:'south'}})
  store.write({collection:'lessons',record:lesson})
  const auth = new Map<string,string>()
  function session(id:string) {
    return 'Bearer '+store.transaction(()=>issueSession(store,id,'login'))!.token
  }
  for (const [id,role] of [['family','parent'],['otherFamily','parent'],['teacher','teacher'],['another','teacher'],
    ['office','coordinator'],['manager','manager']] as const) {
    store.db.prepare('INSERT INTO accounts(id,role,code,name,password_hash) VALUES(?,?,?,?,?)').run(id,role,id,'test','unused')
    if (role === 'parent') store.link(id,id === 'family' ? 'student' : 'other')
    else store.write({collection:'people',record:{id,role,name:'PRIVATE',nameEn:'',active:true}})
    auth.set(id,session(id))
  }
  const sent:string[]=[], checked:string[]=[], emails:unknown[]=[]
  const replies:Delivery[]=[]
  const providers:PushProviders = {
    expo:{
      async send(value){sent.push(value);return replies.shift() ?? 'accepted'},
      async receipt(ticket){checked.push(ticket);return replies.shift() ?? 'accepted'},
    },
    reminder:{time:'23:45',addresses:new Map([['teacher',address]]),async send(message){emails.push(message)}},
  }
  const branches = new Map([['office','north']])
  const call = (id:string,input:unknown) => pushRoute(store,auth.get(id),'127.0.0.1',input,providers,branches)
  function enable(id:string,dest=id) {
    const proof = call(id,{action:'status'}).proof!
    const request = {action:'subscribe',proof,destination:{channel:'expo',token:token(dest)},lang:'en'}
    assert.equal(call(id,request).enabled,true)
    return proof
  }
  const time = Date.now()
  const commit = (...changes:Mutation[]) => store.transaction(()=>{
    const before = store.read()
    for (const m of changes) store.write(m)
    store.bump()
    const after = store.read()
    enqueuePush(store,before,after,changes,branches,time)
    enqueuePush(store,before,after,changes,branches,time)
  })
  const run = (now=time)=>deliverPush(store,providers,branches,()=>now)
  return {get store(){return store},reopen(){store.close();store=new Store(path)},auth,call,session,enable,
    student,sent,emails,replies,checked,providers,branches,commit,run,time}
}

test('only an authenticated family or teacher can opt in, and each device has independent consent',async t=>{
  const f = fixture(t)
  const {call,enable,auth,commit,run,sent,store} = f
  assert.throws(()=>call('anonymous',{action:'status'}))
  assert.throws(()=>call('office',{action:'status'}))
  assert.throws(()=>call('manager',{action:'status'}))
  assert.throws(()=>call('family',{action:'reminder',enabled:true,lang:'en'}))
  assert.throws(()=>call('another',{action:'reminder',enabled:true,lang:'en'}))
  assert.deepEqual(pushRoute(store,auth.get('family'),'test',{action:'status'}),{enabled:false})
  const proof = enable('family')
  assert.throws(()=>enable('otherFamily','family'))
  auth.set('second',f.session('family'))
  enable('second')
  assert.equal(call('otherFamily',{action:'unsubscribe'}).enabled,false)
  commit({collection:'evaluations',record:evaluation})
  assert.equal(store.db.prepare('SELECT count(*) AS n FROM push_jobs').get()?.n,2)
  assert.deepEqual(call('anonymous',{action:'release',proof}),{enabled:false})
  assert.equal(call('family',{action:'status'}).enabled,false)
  assert.equal(call('second',{action:'status'}).enabled,true)
  await run()
  assert.deepEqual(sent,[token('second')])
  assert.doesNotMatch(JSON.stringify(store.read()),/ExpoPushToken|teacher@example/)
  assert.doesNotMatch(JSON.stringify(store.db.prepare('SELECT * FROM audit').all()),/ExpoPushToken|teacher@example/)
  store.revoke('family')
  assert.equal(store.db.prepare('SELECT 1 FROM push_devices').get(),undefined)
  assert.equal(store.db.prepare('SELECT 1 FROM push_jobs').get(),undefined)
})

test('drafts stay private, publications, corrected absences, messages and postponements resolve once per device',async t=>{
  const {store,enable,commit,run,sent} = fixture(t)
  for(const who of ['family','teacher','otherFamily','another'])enable(who)
  const monthly = {id:'monthly',kind:'monthly' as const,studentId:'student',staffId:'teacher',
    authorId:'teacher',createdAt:evaluation.createdAt,fields:{published:'0',report:'PRIVATE'}}
  commit({collection:'evaluations',record:{...evaluation,attendance:'absent',published:false}},{collection:'entries',record:monthly})
  await run()
  assert.deepEqual(sent,[])
  commit({collection:'evaluations',record:evaluation})
  await run()
  assert.deepEqual(sent.splice(0),[token('family')])
  commit({collection:'evaluations',record:{...evaluation,attendance:'absent'}})
  await run()
  assert.deepEqual(sent.splice(0),[token('family')])
  commit({collection:'entries',record:{...monthly,fields:{...monthly.fields,published:'1'}}})
  await run()
  assert.deepEqual(sent.splice(0),[token('family')])
  const message = {kind:'message' as const,id:'message',authorId:'office',studentId:'student',
    fields:{body:'PRIVATE'},createdAt:evaluation.createdAt}
  commit({collection:'entries',record:message})
  await run()
  assert.deepEqual(sent.splice(0),[token('family')])
  commit({collection:'entries',record:{...message,id:'wrong-branch',studentId:'other'}})
  await run()
  assert.deepEqual(sent,[])
  const notice = {id:'notice',read:false,date:lesson.date,title:'PRIVATE',body:'PRIVATE',studentId:'student'}
  commit({collection:'lessons',record:{...lesson,time:'14:00'}},{collection:'notices',record:notice})
  assert.doesNotMatch(JSON.stringify(store.db.prepare('SELECT event FROM push_jobs').all()),/PRIVATE/)
  await run()
  assert.deepEqual(sent.splice(0).sort(),[token('family'),token('teacher')])
  commit({collection:'notices',record:{...notice,read:true}})
  await run()
  assert.deepEqual(sent,[])
})

test('teacher requests respect lesson ownership and access is rechecked after a transfer or scope change',async t=>{
  const {store,commit,enable,run,sent,student,branches} = fixture(t)
  for (const who of ['family','teacher','another']) enable(who)
  const ticket = {id:'excuse',kind:'excuse' as const,studentId:'student',lessonId:lesson.id,message:'PRIVATE',
    status:'pending' as const,createdAt:evaluation.createdAt,submittedBy:'family'}
  commit({collection:'tickets',record:ticket})
  await run()
  assert.deepEqual(sent.splice(0),[token('teacher')])
  commit({collection:'tickets',record:{...ticket,id:'change',kind:'change'}})
  await run()
  assert.deepEqual(sent.splice(0),[token('teacher')])
  commit({collection:'entries',record:{kind:'message',id:'message',studentId:student.id,authorId:'office',
    fields:{body:'PRIVATE'},createdAt:evaluation.createdAt}})
  branches.set('office','south')
  await run()
  assert.deepEqual(sent,[])
  commit({collection:'tickets',record:{...ticket,status:'approved'}})
  store.write({collection:'students',record:{...student,teacherId:'another',branch:'south'}})
  await run()
  assert.deepEqual(sent,[])
  store.write({collection:'students',record:student})
  store.write({collection:'lessons',record:{...lesson,studentIds:['student','other']}})
  commit({collection:'tickets',record:{...ticket,id:'mixed'}})
  await run()
  assert.deepEqual(sent,[])
})

test('request notices have the same family audience in the inbox, read action and push queue',async t=>{
  const {store,auth,commit,enable,run,sent} = fixture(t)
  store.link('otherFamily','student')
  for(const who of ['family','otherFamily']) enable(who)
  const ticket:Ticket = {id:'request',kind:'support',studentId:'student',message:'PRIVATE',
    status:'pending',createdAt:evaluation.createdAt,submittedBy:'family'}
  const notice:Notice = {id:'update',read:false,date:lesson.date,title:'Update',body:'PRIVATE',studentId:'student',
    route:{name:'request',id:ticket.id}}
  commit({collection:'tickets',record:ticket},{collection:'notices',record:notice})
  const actor = (who:string) => authenticate(store,auth.get(who)).actor
  const inbox = (who:string) => snapshot(actor(who),store.read()).notices
  assert.deepEqual(inbox('family'),[notice])
  assert.deepEqual(inbox('otherFamily'),[])
  assert.equal(store.db.prepare('SELECT count(*) AS n FROM push_jobs').get()?.n,1)
  await run()
  assert.deepEqual(sent.splice(0),[token('family')])

  const markRead = (who:string) => store.transaction(() => save(store,actor(who),store.read(),{
    revision:store.revision(),changes:[{collection:'notices',record:{...notice,read:true}}],
  }))
  assert.throws(()=>markRead('otherFamily'),{code:'FORBIDDEN'})
  assert.equal(inbox('family')[0].read,false)
  markRead('family')
  assert.equal(inbox('family')[0].read,true)

  const shared:Ticket = {...ticket,id:'office-excuse',kind:'excuse',lessonId:lesson.id,
    officeContact:'phone',submittedBy:'office',status:'approved'}
  const update:Notice = {...notice,id:'excused',route:{name:'request',id:shared.id}}
  commit({collection:'tickets',record:shared},{collection:'notices',record:update})
  assert.deepEqual(inbox('otherFamily'),[update])
  await run()
  assert.deepEqual(sent.sort(),[token('family'),token('otherFamily')])
})

test('outbox survives a restart, leases concurrent claims and polls accepted Expo tickets without resending',async t=>{
  const f = fixture(t,true)
  f.enable('family')
  f.commit({collection:'evaluations',record:evaluation})
  f.replies.push('retry',{ticket:'ticket'},'retry','expired')
  await Promise.all([f.run(),f.run()])
  assert.equal(f.sent.length,1)
  f.reopen()
  await f.run(f.time+59_999)
  assert.equal(f.sent.length,1)
  await f.run(f.time+60_000)
  await f.run(f.time+16*60_000)
  await f.run(f.time+17*60_000)
  assert.equal(f.sent.length,2)
  assert.deepEqual(f.checked,['ticket','ticket'])
  assert.equal(f.call('family',{action:'status'}).enabled,false)
})

test('rollback, bounded attempts, opt-out, and expired sessions suppress further delivery',async t=>{
  const f=fixture(t)
  f.enable('family')
  const event:Mutation={collection:'evaluations',record:evaluation}
  assert.throws(()=>f.store.transaction(()=>{
    const before=f.store.read()
    f.store.write(event)
    enqueuePush(f.store,before,f.store.read(),[event])
    throw Error('rollback')
  }),/rollback/)
  assert.equal(f.store.db.prepare('SELECT 1 FROM push_jobs').get(),undefined)
  f.commit(event)
  f.providers.expo!.send=async()=>{f.sent.push('attempt');throw Error('PRIVATE')}
  for (let i=0;i<=6;i++)await f.run(f.time+(2**i-1)*60_000)
  assert.equal(f.sent.length,5)
  assert.equal(f.store.db.prepare('SELECT state FROM push_jobs').get()?.state,'dropped')
  f.commit({collection:'lessons',record:{...lesson,time:'15:00'}})
  f.call('family',{action:'unsubscribe'})
  await f.run()
  f.enable('family')
  f.commit({collection:'lessons',record:{...lesson,time:'18:00'}})
  await f.run(f.time+13*3600_000)
  assert.equal(f.sent.length,5)
  assert.equal(f.store.db.prepare('SELECT 1 FROM push_devices').get(),undefined)
})

test('teacher mail is account opt-in, once per Cairo day and only for outstanding work at delivery',async t=>{
  const f=fixture(t)
  const when=Date.parse('2030-01-12T21:45:00Z')
  await f.run(when)
  assert.equal(f.emails.length,0)
  const toggle=(enabled:boolean)=>f.call('teacher',{action:'reminder',enabled,lang:'ar'})
  const status=toggle(true)
  assert.equal(status.reminder?.enabled,true)
  assert.doesNotMatch(JSON.stringify(status),/teacher@example/)
  await f.run(when-1)
  assert.equal(f.emails.length,0)
  f.store.db.prepare('DELETE FROM sessions WHERE account_id=?').run('teacher')
  await f.run(when)
  await f.run(when+30_000)
  assert.equal(f.emails.length,1)
  assert.doesNotMatch(JSON.stringify(f.emails),/PRIVATE|student|lesson/)
  f.auth.set('teacher',f.session('teacher'))
  toggle(false)
  toggle(true)
  await f.run(when+60_000)
  assert.equal(f.emails.length,1)
  f.store.write({collection:'lessons',record:{...lesson,date:'2030-01-13',status:'complete'}})
  f.store.write({collection:'evaluations',record:evaluation})
  await f.run(when+86_400_000)
  assert.equal(f.emails.length,1)
  f.store.write({collection:'evaluations',record:{...evaluation,published:false}})
  f.providers.reminder!.addresses = new Map([['teacher','new@example.test']])
  await f.run(when+86_400_000)
  assert.equal(f.call('teacher',{action:'status'}).reminder?.enabled,false)
  toggle(true)
  toggle(false)
  await f.run(when+86_400_000)
  assert.equal(f.emails.length,1)
})
