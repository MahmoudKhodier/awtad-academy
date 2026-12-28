import assert from 'node:assert/strict'
import { test } from 'node:test'
import { apiFor } from '../src/core/client.ts'
import { createSeed, emptyAcademy } from '../src/core/seed.ts'
import { clockAt } from '../src/core/time.ts'
import type { Lesson, Mutation, Ticket } from '../src/core/types.ts'
import { decideTicket, type Decision } from '../src/office/rules.ts'
import { startSandbox } from './testing.ts'

const at = new Date('2027-07-01T18:30:00Z') // 21:30 in Cairo, in summer time
const lesson = (id: string, date: string, time: string, patch: Partial<Lesson> = {}): Lesson => ({
  id, date, time, title:id, titleEn:id, teacherId:'t1', activity:'online', studentIds:['s1'],
  status:'scheduled', duration:30, ...patch,
})
const boundary = lesson('boundary','2027-07-02','03:30')
const short = lesson('short','2027-07-02','04:30')
const near = lesson('near','2027-07-01','23:30')
const group = lesson('group','2027-07-03','10:00',{studentIds:['s1','s3']})
const first = lesson('first','2027-07-05','11:00')
const second = {...first,id:'second',date:'2027-07-12'}
const third = {...first,id:'third',date:'2027-07-19',duration:40}
const submit = (id: string, source: Lesson, patch: Partial<Ticket> = {}): Mutation => ({
  collection:'tickets',record:{
    id, lessonId:source.id, kind:'change', changeType:'temporary', message:'Family request',
    requestedDate:'2027-07-04', requestedTime:'14:00', studentId:'s1', submittedBy:'p1',
    createdAt:'2020-01-01T00:00:00.000Z', status:'pending', ...patch,
  },
})
const edit = (record: Lesson): Mutation => ({collection:'lessons',record})

test('connected family scheduling uses Cairo time and applies office decisions atomically', async t => {
  t.mock.timers.enable({apis:['Date'],now:at})
  const seed = createSeed(at)
  const app = await startSandbox({
    ...emptyAcademy(), people:seed.people.filter(p => p.id === 't1' || p.id === 'a1'),
    students:seed.students.slice(0,3).map(s => ({...s,teacherId:'t1'})),
    lessons:[boundary,short,near,group,first,second,third,
      lesson('started','2027-07-01','21:30'),
      lesson('onsite','2027-07-01','22:00',{activity:'onsite'}),
      lesson('closed','2027-07-02','10:00',{status:'complete'}),
      lesson('cancelled','2027-07-02','11:00',{status:'cancelled'}),
      lesson('gap','2026-04-24','00:15',{status:'cancelled'}),
      lesson('repeat','2026-10-29','23:15',{status:'cancelled'}),
      lesson('assessed','2027-07-02','12:00'),
      lesson('other','2027-07-03','13:00',{studentIds:['s3']})],
    evaluations:[{...seed.evaluations[0],lessonId:'assessed',published:false}],
  })
  t.after(() => app.close())
  const api = apiFor(app.url)
  const parent = (await api.login({...app.credentials.get('p1')!,role:'parent'})).token
  const office = (await api.login({...app.credentials.get('a1')!,role:'coordinator'})).token
  const state = async (token = parent) => (await api.state(token)).data
  const save = (token: string, ...changes: Mutation[]) => api.save(token,app.store.revision(),changes)
  async function invalid(token: string, ...changes: Mutation[]) {
    const revision = app.store.revision()
    await assert.rejects(save(token,...changes), /INVALID/)
    assert.equal(app.store.revision(),revision)
  }
  async function decide(id: string, options: Partial<Decision> = {}) {
    const ctx = await api.state(office)
    const ticket = ctx.data.tickets.find(r => r.id === id)!
    const decision = decideTicket({...ctx,t:(_,en) => en},id,{
      status:'approved',response:'Reviewed',date:ticket.requestedDate,time:ticket.requestedTime,...options,
    },clockAt().date,() => 'new-' + id)
    assert.ok(Array.isArray(decision),String(decision))
    return decision
  }

  await t.test('restoring a cancelled lesson requires a unique Cairo start even if the time text is unchanged', async () => {
    const teacher = (await api.login({...app.credentials.get('t1')!,role:'teacher'})).token
    for (const [id,time] of [['gap','01:15'],['repeat','22:15']]) {
      const cancelled = (await state(teacher)).lessons.find(l=>l.id===id)!
      const restored = {...cancelled,status:'scheduled' as const}
      await invalid(teacher,edit(restored))
      assert.deepEqual((await state()).lessons.find(l=>l.id===id),cancelled)
      await save(teacher,edit({...restored,time}))
      assert.deepEqual((await state()).lessons.find(l=>l.id===id),{...restored,time})
    }
  })

  await t.test('past, assessed, closed and inconsistent requests leave no ticket', async () => {
    const data = await state()
    for (const id of ['started','closed','cancelled','assessed']) {
      await invalid(parent,submit('bad',data.lessons.find(l => l.id === id)!))
    }
    for (const patch of [
      {requestedDate:'2027-02-29'}, {requestedTime:'24:00'}, {requestedDate:'2027-07-01',requestedTime:'21:30'},
      {requestedDate:undefined}, {requestedTime:undefined}, {changeType:'permanent',starts:'2027-07-05'},
      {requestedDate:boundary.date,requestedTime:boundary.time}, {duration:60}, {kind:'excuse'}, {kind:'makeup'},
      {kind:'makeup',changeType:undefined}, {changeType:'duration'}, {changeType:'duration',duration:30},
      {changeType:'duration',duration:60,requestedDate:boundary.date,requestedTime:'04:00'},
      {changeType:'extra',starts:'2027-07-15'}, {changeType:'extra',duration:721},
    ] satisfies Partial<Ticket>[]) await invalid(parent,submit('bad',boundary,patch))
    assert.deepEqual((await state()).tickets,[])
  })

  await t.test('six hours across midnight is inclusive at submission, independent of the client timestamp', async () => {
    const proposal = submit('on-time',boundary)
    await invalid(parent,proposal,submit('duplicate',boundary))
    await save(parent,proposal)
    assert.equal((await state()).tickets[0].createdAt,at.toISOString())
    const onsite = (await state()).lessons.find(l => l.id === 'onsite')!
    await save(parent,submit('site',onsite,{requestedTime:'13:00'}),
      submit('elapsed',first,{requestedDate:'2027-07-01',requestedTime:'22:45'}))
    t.mock.timers.tick(61 * 60000)
    await invalid(parent,submit('five-59',short))
    await invalid(office,...await decide('site'))
    const decision = await decide('on-time')
    await invalid(office,decision[0],edit({...boundary,date:'2027-07-04',time:'14:00',duration:45}))
    await save(office,...decision.reverse())
    const family = await state()
    assert.equal(family.tickets[0].status,'approved')
    assert.equal(family.lessons.find(l => l.id === boundary.id)?.date,'2027-07-04')
    await invalid(parent,submit('late',near,{requestedTime:'10:00'}))
    await invalid(parent,submit('no-type',near,{changeType:undefined,requestedTime:'10:00'}))
    t.mock.timers.tick(14 * 60000)
    await invalid(office,...await decide('elapsed'))
    await save(office,...await decide('elapsed',{status:'rejected'}))
  })

  await t.test('a hidden teacher booking blocks approval and leaves the family request pending', async () => {
    const proposal = {requestedDate:'2027-07-03',requestedTime:'13:15'}
    const {data} = await save(parent,submit('occupied',third,proposal))
    assert.ok(!data.lessons.some(l => l.id === 'other'))
    const pending = data.tickets.find(r => r.id === 'occupied')!
    const approval: Mutation = {collection:'tickets',record:{...pending,status:'approved',response:'Reviewed'}}
    await invalid(office,approval,edit({...third,date:proposal.requestedDate,time:proposal.requestedTime}))
    assert.deepEqual((await state()).tickets.find(r => r.id === pending.id),pending)
    await save(parent,{collection:'tickets',record:{...pending,status:'cancelled'}})
    await assert.rejects(save(office,approval), /FORBIDDEN/)
  })

  await t.test('a near-start excuse can accompany a make-up, which needs its own new booking', async () => {
    const excuse = submit('excuse',near,{kind:'excuse',changeType:undefined,requestedDate:undefined,requestedTime:undefined})
    const makeup = submit('makeup',near,{kind:'makeup',changeType:undefined,requestedTime:'16:00'})
    const extra = submit('extra',first,{changeType:'extra',requestedTime:'16:00',duration:30})
    await save(parent,makeup,excuse,extra)
    const make = await decide('makeup')
    const add = await decide('extra')
    await invalid(office,...make,add[0])
    await invalid(office,...add,make[0])
    await invalid(office,...make,edit({...near,time:'23:15'}))
    await save(office,...make,...await decide('excuse'))
    const family = await state()
    assert.deepEqual(family.lessons.find(l => l.id === near.id),near)
    assert.ok(family.lessons.some(l => l.id === 'new-makeup' && l.time === '16:00'))
    assert.equal(family.tickets.find(r => r.id === 'extra')?.status,'pending')
    assert.equal(family.evaluations.length,0)
  })

  await t.test('a group move requires a split and one edit cannot approve two requests', async () => {
    const move = {requestedDate:group.date,requestedTime:'12:00'}
    await save(parent,submit('one',group,move),submit('series',group,{...move,changeType:'permanent',starts:group.date}))
    const once = await decide('one')
    const series = await decide('series',{occurrenceIds:[group.id]})
    await invalid(office,once[0],edit({...group,time:'12:00'}))
    await invalid(office,once[0],edit({...group,time:'12:00',studentIds:['s1']}))
    await invalid(office,...once,series[0])
    await save(office,...once,...await decide('series',{status:'rejected'}))
    assert.deepEqual((await state(office)).lessons.find(l => l.id === 'new-one'),{...group,id:'new-one',studentIds:['s3']})
    assert.equal((await state()).lessons.some(l => l.id === 'new-one'),false)
  })

  await t.test('duration preserves times and recurring moves preserve offsets and each lesson length', async () => {
    await save(parent,submit('length',first,{changeType:'duration',duration:55,starts:second.date,
      requestedDate:second.date,requestedTime:second.time}))
    const length = await decide('length',{occurrenceIds:[second.id]})
    await invalid(office,length[0],edit({...second,time:'11:30',duration:55}))
    await invalid(office,length[0],edit({...first,duration:55}))
    await save(parent,submit('weekly',first,{changeType:'permanent',starts:first.date,requestedDate:'2027-07-06'}))
    const move = await decide('weekly',{occurrenceIds:[first.id,third.id]})
    await invalid(office,move[0],move[1],edit({...third,date:'2027-07-21',time:'14:00'}))
    await save(office,...move,...length)
    const family = await state()
    assert.deepEqual(family.lessons.find(l => l.id === second.id),{...second,duration:55})
    assert.deepEqual(family.lessons.find(l => l.id === third.id),{...third,date:'2027-07-20',time:'14:00'})
  })
})
