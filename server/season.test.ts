import assert from 'node:assert/strict'
import test from 'node:test'
import { apiFor } from '../src/core/client.ts'
import { applyBatch } from '../src/core/records.ts'
import { createSeed, demoActor } from '../src/core/seed.ts'
import type { Academy, Lesson, Mutation } from '../src/core/types.ts'
import { seasonBatch, seasonList, type SeasonMode } from '../src/office/season.ts'
import { retainSeason } from '../src/office/rules.ts'
import { snapshot } from './policy.ts'
import { startSandbox } from './testing.ts'

const now=new Date('2026-12-12T07:00:00Z')
const clock={date:'2026-12-12',time:'09:00'}
const en=(_ar:string,en:string)=>en
const query={mode:'ramadan' as const,from:clock.date,to:'2026-12-18',teacher:'t1'}
const id='ls-s1-2026-12-12'
function sample(count=31){
  const data=createSeed(now)
  const first=data.students.find(s=>s.id==='s1')!
  let enrolled=data.students.filter(s=>s.teacherId==='t1'&&s.activity==='online').length
  while(enrolled<count){
    const code='extra-'+(++enrolled)
    data.students.push({...first,id:code,code})
  }
  return data
}
function edit(data:Academy,kind:SeasonMode,ids=[id]){
  const result=seasonBatch(data,demoActor('manager',data),kind,ids,en,now)
  assert.ok(Array.isArray(result),String(result))
  return result
}
const find=(data:Academy)=>data.lessons.find(l=>l.id===id)!

test('Ramadan uses the online roster, updates only eligible future appointments and restores their exact length',()=>{
  const data=sample(30)
  const skipped=seasonList(data,query,clock)
  assert.equal(skipped.edits.length,0)
  assert.ok(skipped.ignored.some(x=>x.lesson.id===id && x.reason==='roster'))
  for(const [minutes,length] of [[30,25],[60,50]]){
    const source=sample()
    find(source).duration=minutes
    const changes=edit(source,'ramadan')
    const saved=applyBatch(source,changes)
    assert.deepEqual(find(saved),{...find(source),duration:length,season:'ramadan'})
    assert.equal(saved.work,source.work)
    assert.equal(saved.subscriptions,source.subscriptions)
    assert.equal(saved.entries,source.entries)
    assert.equal(saved.notices.length,source.notices.length+1)
    assert.equal(saved.notices.at(-1)?.studentId,'s1')
    assert.equal(saved.notices.at(-1)?.route?.id,id)
    assert.ok(!seasonList(saved,query,clock).edits.some(e=>e.before.id===id))
    assert.deepEqual(find(applyBatch(saved,edit(saved,'restore'))),find(source))
    assert.equal(retainSeason(find(saved),{...find(saved),duration:45}).season,undefined)
    assert.equal(retainSeason(undefined,{...find(saved),id:'another'}).season,undefined)
  }
})

test('leave started lessons, nonstandard durations, attendance, requests and later conflicts alone',()=>{
  const data=sample()
  const lesson=find(data)
  const reason=(x:Academy)=>seasonList(x,query,clock).ignored.find(e=>e.lesson.id===id)?.reason
  lesson.duration=45
  assert.equal(reason(data),'duration')
  lesson.duration=30
  assert.equal(reason({...data,evaluations:[{...data.evaluations[0],lessonId:id}]}),'attendance')
  assert.equal(reason({...data,tickets:[{...data.tickets[0],status:'pending',kind:'excuse',lessonId:id}]}),'requests')
  assert.equal(seasonList(data,query,{...clock,time:'17:00'}).ignored.find(e=>e.lesson.id===id)?.reason,'past')
  const changed=applyBatch(data,edit(data,'fitr'))
  assert.equal(find(changed).status,'cancelled')
  const moved={...changed,students:changed.students.map(s=>s.id==='s1'?{...s,teacherId:'t2'}:s)}
  assert.equal(seasonList(moved,{...query,mode:'restore'},clock).ignored.find(e=>e.lesson.id===id)?.reason,'rosterChanged')
  assert.equal(typeof seasonBatch(moved,demoActor('manager',moved),'restore',[id],en,now),'string')
  changed.lessons.push({...lesson,id:'new-appointment'})
  assert.equal(seasonList(changed,{...query,mode:'restore'},clock).ignored.find(e=>e.lesson.id===id)?.reason,'conflict')
  assert.equal(typeof seasonBatch(changed,demoActor('manager',changed),'restore',[id],en,now),'string')
  assert.equal(typeof seasonBatch(data,demoActor('coordinator',data),'fitr',[id],en,now),'string')
  assert.equal(typeof seasonBatch(data,demoActor('manager',data),'adha',['onsite-0'],en,now),'string')
})

test('each participant gets a personal in-app notice and no class list',()=>{
  const data=sample(),lesson=find(data)
  const other=data.students.find(s=>s.id.startsWith('extra-'))!
  lesson.studentIds.push(other.id)
  const changes=edit(data,'adha')
  assert.equal(changes.length,3)
  const after=applyBatch(data,changes)
  const family=snapshot(demoActor('parent',after),after)
  assert.equal(family.notices.filter(n=>n.route?.id===id).length,1)
  assert.equal(JSON.stringify(family.notices).includes(other.id),false)
  const tooMany=Array.from({length:168},(_,i):Lesson=>({...lesson,id:'huge-'+i}))
  assert.equal(typeof seasonBatch({...data,lessons:tooMany},demoActor('manager',data),'adha',tooMany.map(l=>l.id),en,now),'string')
})

test('manager-only holiday and Ramadan batches validate every participant and can reopen unoccupied times',async t=>{
  t.mock.timers.enable({apis:['Date'],now})
  const app=await startSandbox(sample())
  t.after(()=>app.close())
  const api=apiFor(app.url)
  const manager=await api.login({...app.credentials.get('m1')!,role:'manager'})
  const coordinator=await api.login({...app.credentials.get('a1')!,role:'coordinator'})
  const teacher=await api.login({...app.credentials.get('t1')!,role:'teacher'})
  const parent=await api.login({...app.credentials.get('p1')!,role:'parent'})
  let data=manager.data
  const save=(rows:Mutation[])=>api.save(manager.token,data.revision,rows)
  for (const kind of ['fitr','ramadan','adha'] as const){
    const changes=edit(data,kind)
    await assert.rejects(api.save(coordinator.token,data.revision,changes))
    await assert.rejects(api.save(teacher.token,data.revision,changes))
    await assert.rejects(save(changes.slice(0,1)))
    const saved=await save(changes)
    data=saved.data
    assert.equal(find(data).season,kind)
    const family=await api.state(parent.token)
    assert.equal(find(family.data).season,kind)
    assert.ok(find(data).meetingId)
    assert.equal(find(family.data).meetingId,kind==='ramadan'?find(data).meetingId:undefined)
    assert.equal(family.data.notices.at(-1)?.route?.id,id)
    const undo=edit(data,'restore')
    if(kind!=='ramadan')await assert.rejects(api.save(teacher.token,data.revision,undo.slice(0,1)))
    const result=await save(undo)
    data=result.data
    assert.deepEqual(find(data),find(manager.data))
  }
})
