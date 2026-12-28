import type {Academy, Mutation} from './types'
export class StaleData extends Error {
  constructor(){super('CONFLICT')}
}
export function applyBatch(data:Academy,changes:Mutation[]):Academy{
 const copy={...data,revision:data.revision+1}
 const seen=new Set<string>()
 for(const {collection,record} of changes){
   const key=collection+'/'+record.id
   if(!record.id || seen.has(key)) throw new Error('INVALID')
   seen.add(key)
   const rows: {id:string}[]=copy[collection]
   const at=rows.findIndex(x=>x.id===record.id)
   const next=rows.slice()
   if(at===-1)next.push(record)
   else next[at]=record
   ;(copy[collection] as {id:string}[])=next
 }
 return copy
}
export function conflicts(base:Academy,fresh:Academy,changes:Mutation[]){
 return changes.filter(({collection,record})=>{
   const old=base[collection].find(x=>x.id===record.id),now=fresh[collection].find(x=>x.id===record.id)
   return JSON.stringify(old)!==JSON.stringify(now)
 })
}
export function isAcademy(x:unknown):x is Academy{
 if(!x||typeof x!=='object')return false
 const d=x as Record<string,unknown>
 return Number.isSafeInteger(d.revision)&&(d.sharedTuition===undefined||Array.isArray(d.sharedTuition))&&['students','people','lessons','evaluations','plan','tickets','registrations','notices','work','progress','subscriptions','entries'].every(k=>Array.isArray(d[k]))
}
