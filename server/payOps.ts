import type {Academy, Actor, Entry} from '../src/core/types.ts'
import {canReadPayOp, payOpIssue} from '../src/payops/policy.ts'
import {allow, check} from './errors.ts'

export {isPayOp} from '../src/payops/policy.ts'
export const canRead = canReadPayOp

export function authorize(actor:Actor,entry:Entry,old:Entry|undefined,before:Academy,after:Academy) {
  const issue = payOpIssue(actor,entry,old,before,after)
  allow(issue!=='denied')
  check(!issue,'Check the financial record and its current status.')
}