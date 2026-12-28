import assert from 'node:assert/strict'
import test from 'node:test'
import { maintenance } from '../src/billing/model'
import { plans, renewalChange, tuitionEntry } from '../src/billing/terms'
import { applyBatch } from '../src/core/records'
import { createSeed, demoActor } from '../src/core/seed'
import type { Academy, Subscription, Ticket } from '../src/core/types'
import { annualStops, reportData } from '../src/insights/model'
import { decideTicket, saveSubscription } from '../src/office/rules'

const june = new Date('2026-06-27T10:00:00Z')
const end = new Date('2026-06-30T21:00:00Z')
const term:Subscription = {id:'june',studentId:'s1',activity:'online',start:'2026-06-01',end:'2026-06-30',sessions:8,status:'active'}
const ticket:Ticket = {id:'ticket',studentId:'s1',kind:'withdraw',submittedBy:'p1',createdAt:june.toISOString(),
  status:'approved',handledAt:june.toISOString(),stopTerm:{id:term.id,activity:term.activity,start:term.start,end:term.end},
  message:'Withdraw · Online Quran · 2026-06-01 – 2026-06-30\nTravel',response:'PRIVATE-OFFICE-REPLY'}
function fixture():Academy {
  const data = createSeed(june)
  data.subscriptions = [{...term}]
  data.entries = [tuitionEntry(term,{amount:'12345678',currency:'EGP',cadence:'month',mode:'current'},'m1',june.toISOString())]
  data.tickets = []
  return data
}

test('Cairo rollover after opting out, undo and normal renewal never count a pending preference or a successor', t => {
  const data = fixture()
  function toggle(data:Academy) {
    const change = renewalChange(data,demoActor('parent',data),plans(data,'s1')[0],june)
    assert.ok(change)
    return applyBatch(data,[change])
  }
  const off = toggle(data)
  const lastMinute = new Date(end.getTime()-1)
  t.mock.timers.enable({apis:['Date'],now:lastMinute})
  assert.deepEqual(maintenance(off,lastMinute),[])
  assert.equal(annualStops(off,'2026').rows.length,0)
  t.mock.timers.setTime(end.getTime())
  const expired = applyBatch(off,maintenance(off,end))
  const before = JSON.stringify(expired)
  const report = annualStops(expired,'2026')
  assert.deepEqual([report.rows.length,report.students,report.groups.length,report.undated.length],[1,1,0,0])
  assert.deepEqual(report.nonrenewals.map(row => [row.date,row.renewalOff,row.reason]),[['2026-06-30',true,'']])
  assert.doesNotMatch(JSON.stringify(report),/12345678|EGP|tuition|response/)
  assert.equal(JSON.stringify(expired),before)
  const restored = toggle(off)
  const july = applyBatch(restored,maintenance(restored,end))
  assert.equal(july.subscriptions.length,2)
  assert.equal(annualStops(july,'2026').rows.length,0)
  assert.equal(annualStops(july,'2026').undated.length,0)
})

test('direct office pause and early closure have no decision date, even with later maintenance and a frozen price', () => {
  const data = fixture()
  const ctx = {data,actor:demoActor('manager',data),t:(_:string,en:string) => en}
  for (const status of ['paused','expired'] as const) {
    const changes = saveSubscription(ctx,{...term,status},'2026-06-27')
    assert.ok(Array.isArray(changes))
    const edited = applyBatch(data,changes)
    const direct = annualStops(edited,'2026','2026-06-30')
    assert.deepEqual(direct.undated.map(x => [x.kind,x.date,x.reason]),[[status === 'paused' ? 'officePause' : 'officeEnd',undefined,'']])
    assert.equal(direct.rows.length,0)
    const frozen = applyBatch(edited,maintenance(edited,new Date('2026-06-28T12:00:00Z')))
    if (status === 'expired') assert.ok(frozen.entries[0].fields.startedPaid ?? frozen.entries[0].fields.cancelledPaid)
    for (const year of ['2026','2025']) {
      const report = annualStops(frozen,year,'2026-07-05')
      assert.deepEqual(report.undated,direct.undated)
      assert.deepEqual([report.rows.length,report.students,report.nonrenewals.length],[0,0,0])
    }
  }
})

test('an approval and the resulting stopped term represent one event, including legacy and pre-start forms', t => {
  t.mock.timers.enable({apis:['Date'],now:june})
  for (const kind of ['pause','withdraw'] as const) {
    const data = fixture()
    data.tickets = [{...ticket,kind,status:'pending',handledAt:undefined,starts:'2026-06-15',
      message:kind === 'pause' ? 'Pause subscription · Online Quran · 2026-06-01 – 2026-06-30\nTravel' : ticket.message}]
    const changes = decideTicket({data,actor:demoActor('manager',data),t:(_,en) => en},ticket.id,
      {status:'approved',response:'PRIVATE-OFFICE-REPLY',subscription:term},'2026-06-27',() => 'unused')
    assert.ok(Array.isArray(changes))
    const decided = applyBatch(data,changes)
    for (const stopTerm of [ticket.stopTerm,undefined]) {
      const approved = {...decided.tickets[0],stopTerm}
      decided.tickets = [approved,{...approved}]
      const report = annualStops(decided,'2026','2026-07-01')
      assert.deepEqual(report.rows.map(r => [r.kind,r.reason,r.date]),[[kind,'Travel','2026-06-27']])
      assert.deepEqual([report.undated.length,report.nonrenewals.length,report.students],[0,0,1])
      assert.doesNotMatch(JSON.stringify(report),/PRIVATE-OFFICE-REPLY/)
    }
  }
  const data = fixture()
  data.subscriptions[0].status = 'expired'
  for (const heading of ['Withdraw now before the first lesson · Online Quran','طلب انسحاب الآن قبل أول حلقة · القرآن عن بُعد']) {
    data.tickets = [{...ticket,preStart:true,message:heading+' · 2026-06-01 – 2026-06-30\nدراسة'}]
    assert.deepEqual(annualStops(data,'2026','2026-07-01').rows.map(r => r.reason),['دراسة'])
  }
})

test('approval dates, undated approvals and year boundaries do not create a second stop in the end year', () => {
  const data = fixture()
  data.subscriptions[0].status = 'expired'
  data.tickets = [{...ticket,handledAt:'2025-12-31T21:59:59Z',preStart:true}]
  assert.equal(annualStops(data,'2025','2026-07-01').withdrawals,1)
  assert.equal(annualStops(data,'2026','2026-07-01').rows.length,0)
  data.tickets[0].handledAt = '2025-12-31T22:00:00Z'
  assert.equal(annualStops(data,'2026','2026-07-01').rows[0].date,'2026-01-01')
  for (const handledAt of [undefined,'2026-02-31T22:00:00Z','not a date']) {
    data.tickets[0].handledAt = handledAt
    const report = annualStops(data,'2026','2026-07-01')
    assert.equal(report.rows.length,0)
    assert.deepEqual(report.undated.map(r => [r.kind,r.reason,r.date]),[['withdraw','Travel',undefined]])
  }
})

test('a later return is an inferred gap only, overlapping replacements and contiguous chains suppress old expiries', () => {
  const data = fixture()
  data.entries[0].fields.renew = '0'
  const old:Subscription = {...term,status:'expired'}
  const next = {...term,id:'later',start:'2026-07-01',end:'2026-07-31'}
  for (const start of ['2026-06-01','2026-06-08','2026-07-01']) {
    data.subscriptions = [{...next,start},old]
    const report = annualStops(data,'2026','2026-07-05')
    assert.deepEqual([report.rows.length,report.undated.length],[0,0])
  }
  data.subscriptions = [{...next,start:'2026-07-03'},old]
  const gap = annualStops(data,'2026','2026-07-05')
  assert.deepEqual(gap.nonrenewals.map(r => [r.date,r.nextStart,r.renewalOff,r.reason]),[['2026-06-30','2026-07-03',false,'']])
  data.subscriptions = [old,{...next,id:'otherProgram',activity:'onsite'},{...next,id:'otherStudent',studentId:'s2'}]
  assert.equal(annualStops(data,'2026','2026-07-05').nonrenewals[0].renewalOff,true)
  data.entries.push({...data.entries[0],id:'conflicting'})
  assert.equal(annualStops(data,'2026','2026-07-05').nonrenewals[0].renewalOff,false)
  data.subscriptions = [old,{...next,status:'expired'},{...next,id:'august',start:'2026-08-01',end:'2026-08-31'}]
  assert.equal(annualStops(data,'2026','2026-08-02').rows.length,0)
})

test('only visible student and program records contribute to staff counts, reasons and renewal evidence', () => {
  const data = fixture()
  data.entries[0].fields.renew = '0'
  data.subscriptions = [{...term,status:'expired'},{...term,id:'other',studentId:'s3',status:'paused'},
    {...term,id:'extra',activity:'football',status:'expired'},{...term,id:'unassigned',studentId:'s2',status:'paused'}]
  data.tickets = [{...ticket,studentId:'s3',message:'PRIVATE-OTHER-BRANCH'}, {...ticket,id:'pending',status:'pending'}]
  const actor = {...demoActor('coordinator',data),branchScope:data.students[0].branch,studentIds:['s1','s3']}
  const visible = reportData(data,actor)!
  const report = annualStops(visible,'2026','2026-07-01')
  assert.deepEqual([report.students,report.rows.length,report.undated.length,report.groups.length],[1,2,0,0])
  assert.equal(report.nonrenewals.filter(r => r.renewalOff).length,1)
  assert.doesNotMatch(JSON.stringify(report),/PRIVATE|s3|unassigned|EGP|12345678/)
  assert.equal(annualStops(reportData(data,demoActor('manager',data))!,'2026','2026-07-01').undated.length,2)
  for (const role of ['parent','visitor','teacher'] as const) assert.equal(reportData(data,demoActor(role,data)),undefined)
})

test('a replacement already covering a shorter expiry or an identical term never creates a gap', () => {
  const data = fixture()
  const old:Subscription = {...term,status:'expired'}
  for (const start of ['2026-05-30','2026-06-01']) {
    data.subscriptions = [old,{...term,id:'a-active',start}]
    assert.equal(annualStops(data,'2026','2026-07-05').rows.length,0)
  }
  data.subscriptions = [old,{...old,id:'z-duplicate'}]
  data.tickets = [ticket]
  assert.deepEqual(annualStops(data,'2026','2026-07-05').rows.map(r => r.kind),['withdraw'])
})

test('year-end expiry belongs to the end year only after the last Cairo day, with no year-local successor shortcut', t => {
  const data = fixture()
  data.subscriptions = [{...term,status:'expired',start:'2026-12-01',end:'2026-12-31'}]
  t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-31T21:59:59Z')})
  assert.equal(annualStops(data,'2026').nonrenewals.length,0)
  t.mock.timers.setTime(Date.parse('2026-12-31T22:00:00Z'))
  assert.deepEqual(annualStops(data,'2026').nonrenewals.map(r => r.date),['2026-12-31'])
  assert.equal(annualStops(data,'2027').rows.length,0)
  data.subscriptions.push({...term,id:'new',start:'2027-01-01',end:'2027-01-31'})
  assert.equal(annualStops(data,'2026').rows.length,0)
})
