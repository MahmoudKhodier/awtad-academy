import test from 'node:test'
import assert from 'node:assert/strict'
import {createDemo} from '../core/seed'
import {tuitionEntry} from '../billing/model'
import type {Entry} from '../core/types'
import {tuitionBadge} from './tuitionBadge'

const now=new Date('2026-11-21T10:00:00Z')
const day='2026-11-21'
const en=(_:string,b:string)=>b
test('a future price or an unpriced period is not shown as paid',()=>{
 const data=createDemo(now)
 assert.equal(tuitionBadge(data,'s1',day,en),'No fee on file')
 data.entries=data.entries.filter(e=>e.kind!=='tuition')
 assert.equal(tuitionBadge(data,'s2',day,en),'No fee on file')
})
test('only approved principal reduces the balance of the selected child',()=>{
 const data=createDemo(now)
 const key=()=>tuitionBadge(data,'s2',day,en)
 assert.equal(key(),'Due 350 EGP')
 const row:Entry={id:'proof',kind:'receipt',studentId:'s2',authorId:'p1',createdAt:now.toISOString(),
  fields:{month:'2026-11',purpose:'subscription',amount:'35000',currency:'EGP',status:'pending'}}
 data.entries.push(row)
 assert.equal(key(),'In review')
 row.fields.amount='12021'
 assert.equal(key(),'Check balance')
 row.fields.status='approved'
 assert.equal(key(),'Due 229.79 EGP')
 row.fields.amount='35000'
 assert.equal(key(),'Paid')
 assert.equal(tuitionBadge(data,'s1',day,en),'No fee on file')
 assert.equal(tuitionBadge(data,'s2','2026-12-01',en),'No fee on file')
})
test('a prior debt remains visible and is never added to another currency',()=>{
 const data=createDemo(now)
 const older={...data.subscriptions.find(s=>s.studentId==='s2')!,id:'old',start:'2026-10-01',end:'2026-10-31',status:'expired' as const}
 data.subscriptions.push(older)
 data.entries.push(tuitionEntry(older,{amount:'450',currency:'USD',mode:'current',cadence:'month'},'m1',now.toISOString()))
 assert.equal(tuitionBadge(data,'s2',day,en),'Due in 2 currencies')
 assert.equal(tuitionBadge(data,'s2','2026-10-30',en),'Due 4.50 USD')
})
