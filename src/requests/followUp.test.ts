import assert from 'node:assert/strict'
import test from 'node:test'
import type { Entry, Ticket } from '../core/types'
import { followUpLabel, receiptFollowUps } from './followUp'

const handledAt='2026-04-23T16:12:30.000Z'
const ticket:Ticket={id:'change-a',studentId:'a',submittedBy:'parent-a',status:'approved',kind:'change',
  message:'Move slot',changeType:'permanent',receiptRequested:true,handledAt,createdAt:handledAt}
const due=Date.parse(handledAt)+86400000
const receipt=(status:string):Entry=>({id:status,kind:'receipt',studentId:'a',authorId:'parent-a',
  createdAt:handledAt,fields:{status,purpose:'change',changeId:'change-a'}})
const state=(rows:Entry[],time=due)=>receiptFollowUps([ticket],rows,time).get(ticket.id)!

test('only an explicit request on an approved weekly change opens a 24-hour follow-up',()=>{
  for (const edits of [{receiptRequested:undefined},{status:'pending'},{status:'rejected'},{kind:'makeup'},
    {changeType:'temporary'},{handledAt:undefined},{handledAt:'invalid'}] as Partial<Ticket>[])
    assert.equal(receiptFollowUps([{...ticket,...edits}],[]).size,0)
  assert.equal(state([],due-1).state,'waiting')
  assert.equal(state([]).due,'2026-04-24T16:12:30.000Z')
  assert.equal(state([]).state,'overdue')
  assert.match(followUpLabel((_,en)=>en,'en',state([])),/Cairo time/)
  assert.equal(ticket.status,'approved')
})

test('an overdue reminder still accepts existing proof without reopening a priced hold',()=>{
  const late=state([],due+48*3600000)
  assert.equal(late.reminderOnly,true)
  assert.match(followUpLabel((_,en)=>en,'en',late),/still upload.*Do not pay again/)
  assert.match(followUpLabel(ar=>ar,'ar',late),/تقدر ترفع الإيصال/)
  assert.match(followUpLabel((_,en)=>en,'en',{...late,reminderOnly:false}),/Receipt window ended/)
  assert.doesNotMatch(followUpLabel((_,en)=>en,'en',{...late,issue:'deadline'}),/still upload/)
  assert.equal(followUpLabel((_,en)=>en,'en',state([receipt('pending')])),'Receipt under review')
})

test('only a receipt for the same change, child and guardian satisfies the reminder',()=>{
  const ok=receipt('approved'), pending=receipt('pending'), returned=receipt('rejected')
  returned.fields.response='Image needs to be clearer'
  assert.equal(state([{...ok,studentId:'b'},{...ok,authorId:'other'},{...ok,fields:{...ok.fields,changeId:'b'}},
    {...ok,fields:{...ok.fields,purpose:'subscription'}},{...ok,kind:'message'}]).state,'overdue')
  assert.equal(state([returned]).state,'returned')
  assert.equal(state([returned]).response,returned.fields.response)
  assert.equal(state([pending,returned]).state,'submitted')
  assert.equal(state([pending,returned]).response,undefined)
  assert.equal(state([pending,ok,returned]).state,'reviewed')
  assert.equal(state([ok,pending,returned]).state,'reviewed')
})
