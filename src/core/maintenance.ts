import type {Academy, Mutation} from './types.ts'
import {applyBatch} from './records.ts'
import {maintenance as reservations} from '../requests/booking.ts'
import {maintenance as transfers} from '../transfers/model.ts'
import {maintenance as subscriptions} from '../billing/model.ts'

// This requires the full school. Never run it on a connected user's projection.
// Each stage sees the previous stage's decisions at the same instant in Cairo.
export function maintainSchool(before:Academy, now:Date) {
  let data=before
  const final=new Map<string,Mutation>()
  for(const stage of [reservations,transfers,subscriptions]) {
    const changes=stage(data,now)
    if(!changes.length)continue
    data=applyBatch(data,changes)
    for(const m of changes)final.set(m.collection+'/'+m.record.id,m)
  }
  const changes=Array.from(final.values())
  if(changes.length)data.revision=before.revision+1
  return {data,changes}
}
