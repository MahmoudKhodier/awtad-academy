import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test, type TestContext } from 'node:test'
import { apiFor } from '../src/core/client.ts'
import { clockAt, plusDays, weekday } from '../src/core/time.ts'
import type { Entry, Lesson, Person, Ticket } from '../src/core/types.ts'
import { createApi } from './http.ts'
import { publicOpenings } from './publicOpenings.ts'
import { Store } from './store.ts'

const now = new Date('2026-12-26T22:10:00Z') // Sunday 00:10 Cairo
const today = '2026-12-27'
const teacher:Person = {id:'staff-private',name:'Synthetic staff',nameEn:'Synthetic teacher',role:'teacher',active:true}
const lesson:Lesson = {id:'lesson-private',teacherId:teacher.id,studentIds:['child-private'],activity:'onsite',
  date:today,time:'15:00',duration:30,status:'scheduled',title:'Personal',titleEn:'Private',note:'Sensitive'}
const slot = (date:string, time:string, duration=30, staffId=teacher.id):Entry => ({
  id:[staffId,date,time].join('-'),kind:'slot',authorId:staffId,staffId,createdAt:now.toISOString(),
  fields:{day:String(weekday(date)),time,duration:String(duration),active:'1'},
})
function fixture(t:TestContext) {
  const store = new Store(':memory:')
  t.after(() => store.close())
  store.write({collection:'people',record:teacher})
  return store
}
function read(store:Store, at=now, enabled=teacher.id) {
  return publicOpenings(store,'local-test',at,enabled).openings
}
const expected = (time:string,date=today) => ({weekday:weekday(date),date,time,duration:30})

test('exposure requires a precise teacher list, an active teacher and an untargeted published slot', t => {
  const store = fixture(t)
  for (const record of [
    slot(today,'14:00'),
    {...slot(today,'14:30'),studentId:'child-private'},
    {...slot(today,'15:00'),recipientId:'family-private'},
    slot(today,'15:30',29),slot(today,'16:00',721),slot(today,'23:59'),
    slot(today,'16:30',30,'excluded'),
  ]) store.write({collection:'entries',record})
  const hidden = slot(today,'17:00')
  store.write({collection:'entries',record:{...hidden,fields:{...hidden.fields,active:'0'}}})
  store.write({collection:'people',record:{...teacher,id:'excluded'}})
  for (const config of ['',' ', '*', 'unknown',teacher.id+',*',teacher.id+',']) assert.deepEqual(read(store,now,config),[])
  assert.deepEqual(read(store),[expected('14:00')])
  store.write({collection:'people',record:{...teacher,active:false}})
  assert.deepEqual(read(store),[])
  store.write({collection:'people',record:{...teacher,role:'coordinator'}})
  assert.deepEqual(read(store),[])
})

test('Cairo dates, partial overlaps, cross-midnight lessons, pending holds, transfers and holidays', t => {
  const store = fixture(t)
  const tomorrow = plusDays(today,1)
  for (const record of [slot(today,'00:00',90),slot(today,'14:00',180),slot(tomorrow,'17:00')])
    store.write({collection:'entries',record})
  for (const record of [
    {...lesson,id:'overnight',date:plusDays(today,-1),time:'23:50',duration:41},
    {...lesson,id:'complete',time:'14:29',duration:2,status:'complete' as const},
    {...lesson,id:'cancelled',time:'15:00',status:'cancelled' as const},
    {...lesson,id:'holiday',date:tomorrow,season:'fitr' as const,status:'cancelled' as const},
    {...lesson,id:'unrelated',teacherId:'another'},
  ]) store.write({collection:'lessons',record})
  const hold:Ticket = {
    id:'hold',kind:'change',status:'pending',duration:30,studentId:'child-private',message:'Private',
    createdAt:now.toISOString(),submittedBy:'family-private',
    booking:{kind:'hold',teacherId:teacher.id,sourceDate:today,sourceTime:'08:00',minutes:30,
      occurrences:[{date:today,time:'15:30'},{date:today,time:'16:00'}]},
  }
  store.write({collection:'tickets',record:hold})
  const transfer:Entry = {id:'plan',kind:'studentTransfer',staffId:teacher.id,studentId:'child-private',
    createdAt:now.toISOString(),authorId:'office',
    fields:{status:'scheduled',lessons0:JSON.stringify([['moved',today,'10:00',30,'online','16:30']])}}
  store.write({collection:'entries',record:transfer})
  const before = store.read()
  assert.deepEqual(read(store),[expected('01:00'),expected('15:00')])
  assert.deepEqual(store.read(),before)
  store.write({collection:'lessons',record:lesson})
  assert.deepEqual(read(store),[expected('01:00')])
  store.write({collection:'tickets',record:{...hold,status:'cancelled'}})
  assert.deepEqual(read(store),[expected('01:00'),expected('16:00')])
  store.write({collection:'entries',record:{...transfer,fields:{...transfer.fields,status:'cancelled'}}})
  assert.deepEqual(read(store),[expected('01:00'),expected('16:30')])
})

test('a pending permanent fee removes the overlapping suggestion without exposing or retaining a stale request',t=>{
  const store=fixture(t)
  store.write({collection:'entries',record:slot(today,'14:00',60)})
  const move:Ticket={id:'private-move',kind:'change',changeType:'permanent',status:'pending',
    submittedBy:'private-parent',studentId:'private-child',message:'Private explanation',createdAt:now.toISOString(),
    requestedDate:today,requestedTime:'14:05',booking:{kind:'paid',teacherId:teacher.id,
      sourceDate:today,sourceTime:'08:00',minutes:20,amount:'9900',currency:'EGP'}}
  store.write({collection:'tickets',record:move})
  const before=store.read()
  assert.deepEqual(read(store),[expected('14:30')])
  assert.deepEqual(read(store,new Date('2026-12-27T06:00:00Z')),[expected('14:00'),expected('14:30')])
  assert.deepEqual(store.read(),before)
  store.write({collection:'tickets',record:{...move,status:'cancelled'}})
  assert.deepEqual(read(store),[expected('14:00'),expected('14:30')])
})

test('only future starts, unique by time and bounded across multiple active staff', t => {
  const store = fixture(t)
  const other = {...teacher,id:'second-private'}
  store.write({collection:'people',record:other})
  for (const person of [teacher,other]) for (let i=0; i<7; i++)
    store.write({collection:'entries',record:slot(plusDays(today,i),'00:10',180,person.id)})
  const rows = read(store,now,teacher.id+', '+other.id)
  const starts = ['00:40','00:10','02:40','02:40','00:10','00:10']
  assert.deepEqual(rows,starts.map((time,i) => expected(time,plusDays(today,i))))
  assert.deepEqual(read(store),rows)
  store.write({collection:'lessons',record:{...lesson,time:'00:40'}})
  assert.deepEqual(read(store,now,teacher.id+','+other.id),rows)
  assert.equal(read(store)[0].time,'01:10')
})

test('rejects missing or repeated starts and checks actual elapsed time across a Cairo clock change', t => {
  const store = fixture(t)
  const spring = '2026-04-24', autumn = '2026-10-29'
  store.write({collection:'entries',record:slot(spring,'00:00',120)})
  store.write({collection:'lessons',record:{...lesson,date:plusDays(spring,-1),time:'23:30',duration:60}})
  assert.deepEqual(read(store,new Date('2026-04-23T19:00:00Z')),[expected('01:30',spring)])
  store.write({collection:'entries',record:slot(autumn,'22:45',75)})
  assert.deepEqual(read(store,new Date('2026-10-29T18:00:00Z')).filter(r => r.date===autumn),[])
})

test('anonymous HTTP GET only, no selectors, cache, records, account, write effects or failure details', async t => {
  const store = fixture(t)
  const date = plusDays(clockAt().date,2)
  store.write({collection:'entries',record:slot(date,'18:00')})
  const key = 'AWTAD_PUBLIC_OPENINGS_TEACHERS'
  const previous = process.env[key]
  delete process.env[key]
  const server = createApi(store)
  try {
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
    const address = server.address()
    assert.ok(address && typeof address === 'object')
    const path = 'http://127.0.0.1:'+address.port+'/api/openings'
    const before = store.read()
    assert.deepEqual(await (await fetch(path)).json(),{openings:[]})
    process.env[key] = teacher.id
    const response = await fetch(path)
    assert.equal(response.status,200)
    assert.equal(response.headers.get('cache-control'),'no-store')
    assert.deepEqual(await response.json(),{openings:[expected('18:00',date)]})
    const request = once(server,'request')
    assert.deepEqual(await apiFor('http://127.0.0.1:'+address.port).openings(),[expected('18:00',date)])
    const [received] = await request
    assert.equal(received.method,'GET')
    assert.equal(received.url,'/api/openings')
    assert.equal(received.headers.authorization,undefined)
    assert.equal(received.headers.cookie,undefined)
    assert.equal((await fetch(path+'?teacher=other')).status,404)
    assert.equal((await fetch(path,{method:'POST'})).status,404)
    assert.deepEqual(store.read(),before)
    for (let i=0; i<28; i++) publicOpenings(store,'127.0.0.1')
    const limited = await fetch(path)
    assert.equal(limited.status,429)
    assert.deepEqual(Object.keys(await limited.json() as object).sort(),['code','error'])
  } finally {
    if (previous === undefined) delete process.env[key]
    else process.env[key] = previous
    await new Promise<void>(resolve => server.close(() => resolve()))
  }
})
