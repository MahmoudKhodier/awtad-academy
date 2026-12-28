import assert from 'node:assert/strict'
import test from 'node:test'
import { apiFor } from '../src/core/client.ts'
import { createSeed } from '../src/core/seed.ts'
import { termMessage, termMessages, validTermMessage } from '../src/core/termMessages.ts'
import { noticeTarget } from '../src/family/profile.ts'
import type { Notice } from '../src/core/types.ts'
import { startSandbox } from './testing.ts'

const now=new Date('2026-12-12T08:30:00Z')

test('subscription updates are only current for one child, activity, term and month',()=>{
  const data=createSeed(now),[first,other]=data.subscriptions
  const make=(month:string)=>termMessage(first,month,'Office clarification',undefined,now)
  const recent=make('2026-12')
  const previous=make('2026-11')
  assert.equal(recent.title,'رسالة الاشتراك · ديسمبر 2026')
  assert.equal(recent.titleEn,'Subscription update · December 2026')
  data.notices.push(recent,previous,termMessage(other,'2026-12','For sibling',undefined,now))
  assert.equal(validTermMessage(recent,first),true)
  assert.equal(validTermMessage(recent,other),false)
  for(const month of ['2026-13','2025-12','2026-10','2027-01','2026-1','']) assert.equal(validTermMessage(make(month),first),false)
  assert.equal(termMessages(data,'s1').length,2)
  assert.deepEqual(termMessages(data,'s1').map(n=>n.id).sort(),[recent.id,previous.id].sort())
  assert.equal(termMessages(data,'s2').length,1)
  assert.deepEqual(termMessages(data,'s2',first.id),[])
  first.end='2027-01-15'
  assert.deepEqual(termMessages(data,'s1'),[])
  assert.equal(data.notices.includes(previous),true)
})

test('only the office can post term updates. Families can read them and the service timestamps them',async t=>{
  t.mock.timers.enable({apis:['Date'],now})
  const data=createSeed(now),[first]=data.subscriptions
  const app=await startSandbox(data)
  t.after(()=>app.close())
  const api=apiFor(app.url)
  const coordinator=await api.login({...app.credentials.get('a1')!,role:'coordinator'})
  const parent=await api.login({...app.credentials.get('p1')!,role:'parent'})
  const teacher=await api.login({...app.credentials.get('t1')!,role:'teacher'})
  const update=termMessage(first,'2026-12','نص توضيحي','Office note',new Date('2025-02-02T13:00:00Z'),'new-note')
  const post=(user:typeof parent,record:Notice,revision=user.data.revision)=>api.save(user.token,revision,[{collection:'notices',record}])
  await assert.rejects(post(teacher,update))
  await assert.rejects(post(teacher,{...update,termMessage:undefined}))
  await assert.rejects(post(parent,update))
  for(const n of [{...update,studentId:'s2'},{...update,route:{name:'profile' as const}},
    {...update,body:'https://example.invalid/'},{...update,bodyEn:'1234567891234'},
    {...update,termMessage:{...update.termMessage!,month:'2026-07'}}]) await assert.rejects(post(coordinator,n))
  const result=await post(coordinator,update)
  assert.deepEqual(result.data.subscriptions,coordinator.data.subscriptions)
  assert.deepEqual(result.data.entries,coordinator.data.entries)
  const family=await api.state(parent.token)
  const latest=termMessages(family.data,'s1')[0]
  assert.equal(latest.termMessage.issuedAt,now.toISOString())
  assert.equal(latest.date,'2026-12-12')
  assert.equal(latest.bodyEn,'Office note')
  assert.equal(termMessages(family.data,'s2').length,0)
  assert.equal((await api.state(teacher.token)).data.notices.length,0)
  assert.deepEqual(noticeTarget({...family,student:family.data.students.find(s=>s.id==='s1')},latest),{name:'payments'})
  await assert.rejects(post(parent,{...latest,read:true,body:'edited'},family.data.revision))
  const seen=await post(parent,{...latest,read:true},family.data.revision)
  assert.equal(termMessages(seen.data,'s1')[0].read,true)
  const correction=await post(coordinator,{...update,id:'second-note',body:'رسالة مصححة'},seen.data.revision)
  assert.deepEqual(termMessages(correction.data,'s1').map(n=>n.id),['second-note'])
  assert.ok(correction.data.notices.some(n=>n.id===latest.id && n.read))
})
