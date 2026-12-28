import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createSeed, demoActor } from '../core/seed'
import { applyBatch } from '../core/records'
import type { Academy, Actor, Collection, Entry, Mutation } from '../core/types'
import { approve, appoint, schedule, splitAmount } from './model'
import { search } from './planner'
import { authorize, canRead, isTransfer, maintenance } from '../../server/transfers'

test('server entry preparation, authorization, rollback, scope and idempotent SQLite execution',t=>{
  const now=new Date('2026-12-10T08:00:00Z')
  t.mock.timers.enable({apis:['Date'],now})
  const {Store}=require('../../server/store.ts') as {Store:new(path:string)=>{
    transaction:<T>(run:()=>T)=>T;read:()=>Academy;write:(m:Mutation)=>void;close:()=>void
  }}
  const {prepareEntry}=require('../../server/entries.ts') as {
    prepareEntry:(actor:Actor,row:Entry,before:Academy,after:Academy)=>Entry|undefined
  }
  const store=new Store(':memory:')
  t.after(()=>store.close())
  const data=createSeed(now)
  const actor=demoActor('manager',data)
  const coordinator=demoActor('coordinator',data)
  store.transaction(()=>{
    for (const name of Object.keys(data)) if (name!=='revision') {
      const collection=name as Collection
      for (const record of data[collection]) store.write({collection,record} as Mutation)
    }
  })
  const s=data.students[1]
  const date='2026-12-11'
  const choice=search(data,s,date,now).choices[0]
  const [move,split]=schedule(actor,s,date,choice,now,splitAmount('19.99','5','EGP'))
  const assignment=appoint(actor,'t1',coordinator.id,now)
  function commit(user:Actor,...rows:Entry[]) {
    store.transaction(()=>{
      const before=store.read()
      const after=applyBatch(before,rows.map(record=>({collection:'entries',record})))
      for (const row of rows) {
        assert.ok(isTransfer(row.kind))
        const old=prepareEntry(user,row,before,after)
        authorize(user,row,old,before,after)
        store.write({collection:'entries',record:row})
      }
    })
  }
  assert.throws(()=>commit(actor,move,{...split,fields:{...split.fields,next:'999999'}}),/not permitted/)
  assert.deepEqual(store.read().entries,data.entries)
  commit(actor,split,move,assignment)
  assert.equal(canRead(coordinator,split,store.read()),false)
  assert.equal(canRead(coordinator,assignment,store.read()),true)
  assert.throws(()=>commit(coordinator,approve(split,coordinator,now)),/not permitted/)
  commit(actor,approve(split,actor,now))
  const due=new Date('2026-12-10T22:01:00Z')
  store.transaction(()=>maintenance(store.read(),due).forEach(m=>store.write(m)))
  const final=store.read()
  assert.deepEqual(maintenance(final,due),[])
  assert.equal(final.entries.find(e=>e.id===move.id)?.fields.status,'executed')
  assert.equal(final.students.find(row=>row.id===s.id)?.teacherId,'t1')
  assert.equal(final.entries.filter(row=>row.kind==='salary').length,0)
})
