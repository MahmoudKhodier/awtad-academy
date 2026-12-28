import {maintainSchool} from '../src/core/maintenance.ts'
import type {Academy, Mutation} from '../src/core/types.ts'
import type {BranchScopes} from './branches.ts'
import {enqueuePush} from './pushEvents.ts'
import type {Store} from './store.ts'

// Caller owns the write transaction. A regular save has already advanced the
// revision. A clock tick without changes must leave existing forms current.
export function applyMaintenance(store:Store, before:Academy, now:Date, withinSave=false) {
  const result=maintainSchool(before,now)
  if(result.changes.length){
    if(withinSave)result.data.revision=before.revision
    else store.bump()
    for(const m of result.changes){
      store.write(m)
      store.audit(null,'automatic',m.collection,m.record.id)
    }
  }
  return result
}

export function notifyChanges(store:Store, before:Academy, after:Academy, changes:Mutation[], scopes?:BranchScopes) {
  // A submitted booking can be replaced by its confirmation in this transaction.
  const final=new Map<string,Mutation>()
  for(const m of changes)final.set(m.collection+'/'+m.record.id,m)
  if(final.size)enqueuePush(store,before,after,[...final.values()],scopes)
}

export function tick(store:Store, scopes?:BranchScopes, before=store.read(), now=new Date()) {
  const {data,changes}=applyMaintenance(store,before,now)
  notifyChanges(store,before,data,changes,scopes)
  return changes.length>0
}

export function startMaintenance(store:Store, scopes?:BranchScopes) {
  const run=()=>{
    try{store.transaction(()=>{
      store.expireRegistrationRetries(Date.now())
      tick(store,scopes)
    })}
    catch(error){
      console.error('School update failed',new Date().toISOString(),(error as NodeJS.ErrnoException)?.code??'unknown')
    }
  }
  run()
  const timer=setInterval(run,60000)
  timer.unref()
  return ()=>clearInterval(timer)
}
