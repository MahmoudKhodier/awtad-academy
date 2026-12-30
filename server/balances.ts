import { balanceIssue, canReadBalance } from '../src/balance/model.ts'
import type { Academy, Actor, Entry } from '../src/core/types.ts'
import { allow, check } from './errors.ts'

export const canRead = canReadBalance

export function authorize(actor: Actor, entry: Entry, old: Entry | undefined, before: Academy, after: Academy) {
  const issue = balanceIssue(actor, entry, old, before, after)
  allow(issue !== 'denied')
  check(!issue, 'Check the previous balance, amount and reason.')
}
