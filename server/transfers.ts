import type { Academy, Actor, Entry } from '../src/core/types.ts'
import { canRead, isTransfer, maintenance, permitted } from '../src/transfers/model.ts'
import { allow } from './errors.ts'

export { canRead, isTransfer, maintenance }

export function authorize(actor:Actor,entry:Entry,old:Entry|undefined,before:Academy,after:Academy):void {
  allow(permitted(actor,entry,old,before,after,new Date()))
}
