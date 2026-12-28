/** Isolated, programmatic test entry point. Production never imports this file. */
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import type { Academy, Collection, Mutation } from '../src/core/types.ts'
import { provision, type AccountInput } from './auth.ts'
import { createApi } from './http.ts'
import type { Mailer } from './email.ts'
import { Store } from './store.ts'

export const secret = () => randomBytes(24).toString('base64url')

export async function startSandbox(seed: Academy, origins: string[] = [], mailer?: Mailer) {
  const store = new Store(':memory:')
  const api = createApi(store, { origins, mailer })
  try {
    store.transaction(() => {
      for (const key of Object.keys(seed)) {
        if (key === 'revision') continue
        const collection = key as Collection
        for (const record of seed[collection]) store.write({collection, record} as Mutation)
      }
    })
    const accounts: AccountInput[] = [
      {id: 'p1', name: 'Test guardian', role: 'parent', code: 'p1', studentIds: ['s1','s2']},
      ...seed.people.filter(p => p.active && ['t1','t2','a1','m1'].includes(p.id))
        .map(({id, name, role}) => ({id, name, role, code: id, studentIds: []})),
    ]
    const credentials = new Map<string, {role: string, code: string, password: string}>()
    for (const account of accounts) {
      const password = secret()
      await provision(store, account, password)
      credentials.set(account.id, {role: account.role, code: account.code, password})
    }
    api.listen(0, '127.0.0.1')
    await once(api, 'listening')
    const address = api.address() as AddressInfo
    return {
      store, credentials, url: 'http://127.0.0.1:' + address.port,
      async close() {
        credentials.clear()
        await new Promise<void>(resolve => api.close(() => resolve()))
        store.close()
      },
    }
  } catch (error) {
    api.close()
    store.close()
    throw error
  }
}
