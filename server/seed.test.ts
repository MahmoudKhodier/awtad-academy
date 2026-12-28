import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Collection, Academy, Actor } from '../src/core/types.ts'
import { createSeed } from '../src/core/seed.ts'
import { apiFor } from '../src/core/client.ts'
import { startSandbox } from './testing.ts'
import { batch } from './validation.ts'

test('shared synthetic seed fits the server contract and routes siblings to different teachers', async () => {
  const data = createSeed(new Date('2026-12-26T11:00:00.000Z'))
  for (const name of Object.keys(data)) {
    if (name === 'revision') continue
    const rows = data[name as Collection]
    for (const record of rows) {
      assert.doesNotThrow(() => batch({revision: 0, changes:[{collection:name,record}]}), name + '/' + record.id)
    }
  }
  const app = await startSandbox(data)
  try {
    const api = apiFor(app.url)
    assert.deepEqual(await api.health(),{ok:true,emailLogin:false})
    const email = 'guardian@example.test'
    const code = '810201'
    assert.deepEqual(await api.requestEmail(email,code),{ok:true})
    await assert.rejects(api.login({role:'parent',email,code,password:'',otp:'000000'}), /UNAUTHORIZED/)
    async function login(id: string) {
      const response = await fetch(app.url + '/api/login', {
        method:'POST',headers:{'Content-Type':'application/json'},body: JSON.stringify(app.credentials.get(id)),
      })
      assert.equal(response.status,200)
      return await response.json() as {actor: Actor, data: Academy}
    }
    const parent = await login('p1')
    assert.deepEqual(parent.actor.studentIds,['s1','s2'])
    assert.deepEqual(parent.data.people.map(p => p.id),['t1','t2'])
    assert.deepEqual(parent.data.tickets,[])
    assert.deepEqual(parent.data.work,[])
    assert.deepEqual(parent.data.registrations,[])
    assert.ok(parent.data.evaluations.some(e => e.marks?.length))
    assert.ok(parent.data.evaluations.every(e => e.published && parent.actor.studentIds.includes(e.studentId)))
    for (const teacher of ['t1','t2']) {
      const {actor,data} = await login(teacher)
      assert.ok(actor.studentIds.includes(teacher === 't1' ? 's1' : 's2'))
      assert.ok(!actor.studentIds.includes(teacher === 't1' ? 's2' : 's1'))
      assert.ok(data.lessons.every(l => l.teacherId === actor.id && l.studentIds.every(id => actor.studentIds.includes(id))))
    }
    assert.ok((await login('a1')).data.registrations.length)
    assert.equal((await login('m1')).data.students.length,data.students.length)
  } finally {
    await app.close()
  }
})
