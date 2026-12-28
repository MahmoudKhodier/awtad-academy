import type { Academy, Actor, Entry, Mutation } from '../src/core/types.ts'
import { today } from '../src/core/time.ts'
import { feeTarget, validFeeEdit } from '../src/requests/feeWindows.ts'
import { bookingEffects } from '../src/requests/reservations.ts'
import { allow, check } from './errors.ts'

export function canRead(actor:Actor,entry:Entry,data:Academy):boolean {
  if (entry.kind!=='bookingFees' || entry.staffId || entry.recipientId || !entry.studentId) return false
  if (actor.role==='manager') return true
  if (!['parent','coordinator'].includes(actor.role) || !actor.studentIds.includes(entry.studentId)) return false
  return !!feeTarget(data,entry,today())
}

export function authorize(actor:Actor,entry:Entry,old:Entry|undefined,before:Academy,after:Academy):void {
  allow(actor.role==='manager')
  check(validFeeEdit(before,after,entry,old,today()),'Review the selected term, renewal and existing fees.')
}

/** Run after normal authorization and server timestamps, before transaction commit. */
export function reservationEffects(before:Academy,after:Academy,changes:Mutation[],actor:Actor,now:Date):Mutation[] {
  try {
    return bookingEffects(before,after,changes,actor,now)
  } catch (error) {
    if (!(error instanceof Error) || error.message!=='INVALID') throw error
    check(false,'Review availability, current terms and the linked receipt.')
  }
}
