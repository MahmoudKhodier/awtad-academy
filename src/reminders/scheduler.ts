import type {Lang} from '../core/types'
import {activeTeacher,canView,leadTime,reportTimes,upcoming,type ReminderSession} from './model'

export const prefix='awtad.lesson.v1.'
export const reportPrefix='awtad.report.v1.'
export const reportChoice='daily'
export const scopeOf=({demo,actor}:ReminderSession)=>
  (actor.role==='teacher'?reportPrefix:prefix)+JSON.stringify([demo,actor.id])
export const owned=(id:string)=>id.startsWith(prefix)||id.startsWith(reportPrefix)
type Kind='lesson'|'report'
export const alertAt=(kind:Kind,start:number)=>kind==='lesson'?start-leadTime:start
// Leave headroom for other notifications under the iOS limit of 64.
export const maxAlerts=48
export type ReminderDevice={
  read:(key:string)=>Promise<string|null>
  write:(key:string,value:string)=>Promise<void>
  allowed:(ask:boolean,lang:Lang,kind:Kind)=>Promise<boolean>
  pending:()=>Promise<string[]>
  cancel:(id:string)=>Promise<void>
  schedule:(id:string,start:number,lang:Lang,kind:Kind)=>Promise<void>
}
type Status={
  scope:string
  phase:'ready'|'blocked'|'error'
  enabled:string[]
  starts:number[]
  truncated:boolean
}
type Change={scope:string;enable:boolean}&({studentId:string}|{reports:true})

function eligible(session:ReminderSession,key:string){
  return session.actor.role==='teacher'?key===reportChoice&&activeTeacher(session):canView(session,key)
}

// The OS queue is the source of truth, even after a crash between requests.
// Identical times need only one generic alert, including shared sibling lessons.
export function createScheduler(device:ReminderDevice,now=Date.now){
  let session:ReminderSession|undefined
  let snapshot:Status|undefined
  let generation=0
  let tail=Promise.resolve()
  const listeners=new Set<()=>void>()
  function publish(value?:Status){
    snapshot=value
    listeners.forEach(f=>f())
  }
  function enqueue(task:()=>Promise<void>){
    const result=tail.then(task)
    tail=result.catch(()=>{})
    return result
  }
  async function replace(starts:number[],context?:ReminderSession){
    const kind=context?.actor.role==='teacher'?'report':'lesson'
    const namespace=kind==='report'?reportPrefix:prefix
    const lang=context?.lang??'en'
    const existing=new Set(await device.pending())
    const wanted=new Map(starts.map(start=>[namespace+lang+'.'+start,start]))
    let failed=false
    for(const id of existing){
      if(owned(id)&&!wanted.has(id)){
        try{await device.cancel(id)}catch{failed=true}
      }
    }
    if(failed)throw new Error('CANCEL_FAILED')
    for(const [id,start] of wanted){
      if(context!==session)return
      if(!existing.has(id)&&alertAt(kind,start)>now())await device.schedule(id,start,lang,kind)
    }
  }
  function cancel(){
    generation++
    session=undefined
    publish()
    return enqueue(()=>replace([]))
  }
  function reconcile(change?:Change){
    const current=generation
    return enqueue(async()=>{
      const context=session
      if(!context||current!==generation)return
      const scope=scopeOf(context)
      const reports=context.actor.role==='teacher'
      const key=change&&'studentId' in change?change.studentId:reportChoice
      if(change&&(change.scope!==scope||('reports' in change)!==reports||!eligible(context,key)))return
      let enabled:string[]=[]
      try{
        const stored:unknown=JSON.parse(await device.read(scope)??'[]')
        if(!Array.isArray(stored))throw new Error('INVALID_PREFERENCE')
        enabled=[...new Set(stored.filter((id):id is string=>typeof id==='string'&&eligible(context,id)))]
        if(current!==generation||!session||change&&!eligible(session,key))return
        const ask=change?.enable===true
        const keep=change&&!ask?enabled.filter(id=>id!==key):enabled
        // Persist opt-outs before touching the permission API. A failure while
        // checking a sibling's access must not undo this student's choice.
        if(JSON.stringify(stored)!==JSON.stringify(keep))await device.write(scope,JSON.stringify(keep))
        enabled=keep
        if(current!==generation)return
        // Returning from the permission dialog can immediately trigger another
        // foreground refresh. Keep a denial visible until access really changes.
        const recheck=!change&&snapshot?.scope===scope&&snapshot.phase==='blocked'
        const allowed=(!ask&&!enabled.length&&!recheck)||await device.allowed(ask,context.lang,reports?'report':'lesson')
        if(current!==generation)return
        if(change&&ask&&allowed&&!enabled.includes(key)&&eligible(session,key)){
          const next=[...enabled,key]
          await device.write(scope,JSON.stringify(next))
          enabled=next
        }
        if(context!==session)return
        const time=now()
        const starts=!allowed||!enabled.length?[]:reports?reportTimes(context,time):
          [...new Set(enabled.flatMap(id=>upcoming(context,id,time).filter(s=>s.start>time+leadTime).map(s=>s.start)))].sort((a,b)=>a-b)
        const next=starts.slice(0,maxAlerts)
        await replace(next,context)
        if(context===session)publish({scope,phase:allowed?'ready':'blocked',enabled,starts:next,truncated:starts.length>next.length})
      }catch{
        // Never keep an old account's alarms when consent or schedule is unknown.
        await replace([]).catch(()=>{})
        if(context===session)publish({scope,phase:'error',enabled,starts:[],truncated:false})
      }
    })
  }
  return {
    refresh(context:ReminderSession){
      if(!(context.actor.role==='parent'&&context.actor.id)&&!activeTeacher(context))return cancel()
      if(!session||scopeOf(context)!==scopeOf(session))generation++
      session=context
      return reconcile()
    },
    cancel,
    reconcile,
    getSnapshot:()=>snapshot,
    subscribe(listener:()=>void){
      listeners.add(listener)
      return ()=>{listeners.delete(listener)}
    }
  }
}
export type Scheduler=ReturnType<typeof createScheduler>
