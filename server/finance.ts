import type { Academy, Actor, Entry } from '../src/core/types.ts'
import { financeIssue, visibleFinance } from '../src/finance/policy.ts'
import { allow, check } from './errors.ts'

export function canReadFinance(actor: Actor, entry: Entry, data: Academy): boolean {
  return visibleFinance(actor, entry, data)
}

export function authorizeFinance(actor: Actor, entry: Entry, old: Entry | undefined, before: Academy, after: Academy): void {
  const issue = financeIssue(actor, entry, old, before, after)
  allow(issue !== 'denied')
  check(!issue, 'Check the financial record and its current status.')
}
