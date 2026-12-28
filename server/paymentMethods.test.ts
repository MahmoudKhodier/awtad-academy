import assert from 'node:assert/strict'
import {test} from 'node:test'
import type {Entry} from '../src/core/types.ts'
import {apiFor} from '../src/core/client.ts'
import {createSeed} from '../src/core/seed.ts'
import {create, decide, edit, makeReceipt} from '../src/finance/model.ts'
import {startSandbox} from './testing.ts'

test('connected payment methods bind a reviewed version without persisting the destination on receipts',async()=>{
  const school=await startSandbox(createSeed())
  try {
    const api=apiFor(school.url)
    const login=(id:string)=>api.login(school.credentials.get(id)! as Parameters<typeof api.login>[0])
    const manager=await login('m1'),family=await login('p1'),office=await login('a1'),teacher=await login('t1')
    const save=async(token:string,record:Entry)=>api.save(token,(await api.state(token)).data.revision,[{collection:'entries',record}])
    const find=async(token:string,id:string)=>(await api.state(token)).data.entries.find(e=>e.id===id)
    const configured=create('test-ipa',manager.actor,'paymentMethod',{name:'Synthetic desk',active:'1',network:'instapay',
      destination:'test.only@instapay',instructions:'Verify the payee'})
    await assert.rejects(save(office.token,{...configured,authorId:office.actor.id}),/FORBIDDEN/)
    await assert.rejects(save(manager.token,edit(configured,{...configured.fields,dialFormat:'transfer'})),/INVALID/)
    await save(manager.token,configured)
    const original=(await find(family.token,configured.id))!
    const proof=(method:Entry)=>makeReceipt('test-trial',family.actor,{purpose:'subscription',period:'trial',amount:'10.01',
      currency:'EGP',month:'2025-01',studentId:'s1',walletLast4:'٠١٢٣',payer:'Test Payer',changeId:'',support:'0.01',
      attachment:'',supportAttachment:'',method})
    await save(manager.token,edit(original,{...original.fields,destination:'changed.test@instapay'}))
    await assert.rejects(save(family.token,proof(original)),/INVALID/)
    const current=(await find(family.token,configured.id))!
    const updated=proof(current)
    await save(family.token,updated)
    const officeCopy=(await find(office.token,updated.id))!
    assert.deepEqual(officeCopy.fields,updated.fields)
    assert.equal(officeCopy.fields.walletLast4,'0123')
    assert.doesNotMatch(JSON.stringify(officeCopy),/@instapay|Verify the payee/)
    assert.equal(await find(teacher.token,updated.id),undefined)
    await save(manager.token,edit(current,{...current.fields,active:'0'}))
    assert.equal(await find(family.token,configured.id),undefined)
    await save(office.token,decide(officeCopy,office.actor,'approved',''))
    const reviewed=(await find(family.token,updated.id))!
    assert.equal(reviewed.fields.status,'approved')
    assert.equal(reviewed.fields.period,'trial')
    assert.equal(reviewed.fields.amount,'1001')
    assert.equal(reviewed.fields.support,'1')
  } finally {
    await school.close()
  }
})
