import { existsSync } from 'node:fs'
import type { Academy, Actor, Entry } from '../src/core/types.ts'
import { allow, check } from './errors.ts'

interface FinancePolicy {
  canReadFinance(actor: Actor, entry: Entry, data: Academy): boolean
  authorizeFinance(actor: Actor, entry: Entry, old: Entry | undefined, before: Academy, after: Academy): void
}

// A partial checkout may lack the specialist module. Never fall through to a generic staff rule.
export let finance: FinancePolicy = {
  canReadFinance: () => false,
  authorizeFinance: () => allow(false),
}

const source = new URL('./finance.ts', import.meta.url)
export const policiesReady = existsSync(source) ? import(source.href).then(adapter => {
  check(typeof adapter.canReadFinance === 'function' && typeof adapter.authorizeFinance === 'function',
    'Invalid finance policy module.')
  finance = adapter
}) : Promise.resolve()
