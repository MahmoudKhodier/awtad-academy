import type { Academy, Actor, Entry, Mutation, Student } from '../core/types'
import { applyBatch } from '../core/records.ts'
import { clockAt, uid } from '../core/time.ts'
import { isAmount, isCurrency, minorUnits, type Currency } from '../finance/money.ts'
import { planFields, search, strandedClasses, type Choice, type Reason } from './planner.ts'

export const isTransfer=(kind:string)=>['studentTransfer','transferSplit','teacherCoordinator'].includes(kind)
const teacher=(data:Academy,id?:string)=>data.people.some(p=>p.id===id && p.active && p.role==='teacher')
export const office=(actor:Actor,data:Academy)=>['manager','coordinator'].includes(actor.role) &&
  data.people.some(p=>p.id===actor.id && p.active && p.role===actor.role)
export const inScope=(actor:Actor,s:Student)=>actor.role==='manager' || (actor.role==='coordinator' &&
  actor.studentIds.includes(s.id) && (actor.branchScope===undefined || actor.branchScope===s.branch))

export function canRead(actor:Actor,e:Entry,data:Academy):boolean {
  if (!isTransfer(e.kind) || !office(actor,data)) return false
  if (actor.role==='manager') return true
  if (e.kind==='teacherCoordinator') return e.fields.coordinatorId===actor.id
  return e.kind==='studentTransfer' && data.students.some(s=>s.id===e.studentId &&
    s.branch===e.fields.branch && inScope(actor,s))
}

export function assignments(data:Academy,actor:Actor,coordinatorId:string) {
  if (!office(actor,data) || (actor.role!=='manager' && actor.id!==coordinatorId) ||
    !data.people.some(p=>p.role==='coordinator' && p.active && p.id===coordinatorId)) return []
  const ids=new Set(data.entries.filter(e=>e.kind==='teacherCoordinator' && e.fields.coordinatorId===coordinatorId)
    .map(e=>e.staffId))
  return data.people.filter(p=>ids.has(p.id) && p.active && p.role==='teacher').map(p=>({
    id:p.id,teacher:p,students:data.students.filter(s=>s.teacherId===p.id && inScope(actor,s)),
  }))
}

export type Split={currency:Currency;total:string;previous:string;next:string}
export function splitAmount(totalInput:string,previousInput:string,currency:Currency):Split|undefined {
  const total=minorUnits(totalInput), previous=minorUnits(previousInput)
  if (!isCurrency(currency) || !total || !previous || BigInt(previous)>=BigInt(total)) return
  return {currency,total,previous,next:String(BigInt(total)-BigInt(previous))}
}
const validAmounts=(f:Entry['fields'])=>isCurrency(f.currency) && [f.total,f.previous,f.next].every(isAmount) &&
  BigInt(f.total)===BigInt(f.previous)+BigInt(f.next)
const same=(a:Entry['fields'],b:Entry['fields'])=>Object.keys(a).length===Object.keys(b).length &&
  Object.keys(a).every(k=>Object.hasOwn(b,k) && a[k]===b[k])
const plans=(data:Academy,studentId?:string)=>data.entries.filter(e=>e.kind==='studentTransfer' &&
  e.studentId===studentId && e.fields.status==='scheduled')
const splits=(data:Academy,id:string)=>data.entries.filter(e=>e.kind==='transferSplit' && e.fields.transferId===id)

export function schedule(actor:Actor,student:Student,effective:string,choice:Choice,now:Date,split?:Split):Entry[] {
  const common={authorId:actor.id,studentId:student.id,staffId:choice.id,createdAt:now.toISOString()}
  const plan:Entry={...common,kind:'studentTransfer',id:uid('move'),fields:planFields(student,effective,choice)}
  if (!split) return [plan]
  return [plan,{...common,kind:'transferSplit',id:uid('split'),
    fields:{transferId:plan.id,status:'pending',...split}}]
}

export function appoint(actor:Actor,teacherId:string,coordinatorId:string,now:Date,old?:Entry):Entry {
  const stamp=now.toISOString()
  const fields={coordinatorId}
  return old ? {...old,fields,updatedAt:stamp} :
    {id:uid('responsible'),kind:'teacherCoordinator',authorId:actor.id,staffId:teacherId,createdAt:stamp,fields}
}

export function cancel(plan:Entry,actor:Actor,now:Date):Entry {
  return {...plan,updatedAt:now.toISOString(),fields:{...plan.fields,status:'cancelled',cancelledBy:actor.id}}
}
export function approve(split:Entry,actor:Actor,now:Date):Entry {
  return {...split,updatedAt:now.toISOString(),fields:{...split.fields,status:'approved',approvedBy:actor.id}}
}

function available(data:Academy,plan:Entry,now:Date,executing=false):Choice|Reason {
  const s=data.students.find(s=>s.id===plan.studentId)
  const f=plan.fields
  if (!s || !teacher(data,s.teacherId) || !teacher(data,plan.staffId) || s.teacherId!==f.from ||
    s.activity!==f.activity || s.branch!==f.branch || !data.people.some(p=>p.id===plan.authorId &&
      p.active && ['manager','coordinator'].includes(p.role))) return 'changed'
  const result=search(data,s,f.effective,now,executing ? plan : undefined)
  const choice=result.choices.find(c=>c.id===plan.staffId)
  if (!choice) return result.issue??'unavailable'
  return same(f,planFields(s,f.effective,choice)) ? choice : 'changed'
}

// Called after prepareEntry on the server. Both states are checked so a
// multi-record save cannot manufacture an opening or change the reviewed plan.
export function permitted(actor:Actor,e:Entry,old:Entry|undefined,before:Academy,after:Academy,now:Date):boolean {
  if (!office(actor,before) || !office(actor,after) || e.recipientId!==undefined ||
    (old ? old.id!==e.id || old.kind!==e.kind || old.studentId!==e.studentId || old.staffId!==e.staffId ||
      old.createdAt!==e.createdAt || old.authorId!==e.authorId : e.authorId!==actor.id)) return false
  const manager=actor.role==='manager'
  const f=e.fields
  if (e.kind==='teacherCoordinator') {
    return manager && e.studentId===undefined && same(f,{coordinatorId:f.coordinatorId}) &&
      after.entries.filter(r=>r.kind===e.kind && r.staffId===e.staffId).length===1 &&
      [before,after].every(data=>teacher(data,e.staffId) && (f.coordinatorId==='' ? !!old :
        data.people.some(p=>p.id===f.coordinatorId && p.role==='coordinator' && p.active)))
  }
  if (e.kind==='studentTransfer') {
    if (old) return (manager || old.authorId===actor.id) && canRead(actor,old,before) &&
      old.fields.status==='scheduled' && same(f,cancel(old,actor,now).fields)
    if (plans(after,e.studentId).length!==1 || plans(before,e.studentId).length!==0) return false
    return [before,after].every(data=>canRead(actor,e,data) && typeof available(data,e,now)!=='string')
  }
  if (e.kind!=='transferSplit' || !manager || !validAmounts(f) || splits(after,f.transferId).length!==1) return false
  const plan=after.entries.find(r=>r.id===f.transferId && r.kind==='studentTransfer')
  if (!plan || plan.fields.status!=='scheduled' || plan.studentId!==e.studentId || plan.staffId!==e.staffId ||
    plan.fields.effective<=clockAt(now).date) return false
  const prior=before.entries.find(r=>r.id===plan.id)
  if (!old) return !prior && plan.authorId===actor.id && same(f,{transferId:plan.id,status:'pending',
    total:f.total,previous:f.previous,next:f.next,currency:f.currency})
  return old.fields.status==='pending' && !!prior && same(prior.fields,plan.fields) &&
    same(f,approve(old,actor,now).fields) && typeof available(after,plan,now,true)!=='string'
}

export function checkedChanges(actor:Actor,data:Academy,rows:Entry[],now:Date):Mutation[]|undefined {
  const changes:Mutation[]=rows.map(record=>({collection:'entries',record}))
  const after=applyBatch(data,changes)
  if (rows.every(e=>permitted(actor,e,data.entries.find(r=>r.id===e.id),data,after,now))) return changes
}

function execute(data:Academy,plan:Entry,now:Date):Mutation[] {
  const split=splits(data,plan.id)
  const ready=!split.length || (split.length===1 && split[0].fields.status==='approved' &&
    !!split[0].fields.approvedBy && split[0].studentId===plan.studentId && split[0].staffId===plan.staffId &&
    validAmounts(split[0].fields))
  const choice=!ready ? 'approval' : plans(data,plan.studentId).length!==1 ? 'changed' : available(data,plan,now,true)
  const updatedAt=now.toISOString()
  if (typeof choice==='string') return [{collection:'entries',record:{...plan,updatedAt,
    fields:{...plan.fields,status:'blocked',reason:choice}}}]
  const student=data.students.find(s=>s.id===plan.studentId)!
  // Wait for classmates' reports. If they are still missing when the first moved
  // lesson starts, the ordinary check above stops the transfer as late.
  if (strandedClasses(data,student,now.getTime()).length) return []
  const changes:Mutation[]=[{collection:'students',record:{...student,teacherId:choice.id}}]
  for (const {lesson,time} of choice.moves) {
    const {meetingId,meetingUrl,browserUrl,...rest}=lesson
    changes.push({collection:'lessons',record:{...rest,time,teacherId:choice.id}})
  }
  changes.push({collection:'entries',record:{...plan,updatedAt,fields:{...plan.fields,status:'executed'}}})
  return changes
}

export function maintenance(data:Academy,now:Date):Mutation[] {
  const date=clockAt(now).date
  const due=data.entries.filter(e=>e.kind==='studentTransfer' && e.fields.status==='scheduled' && e.fields.effective<=date)
    .sort((a,b)=>a.fields.effective.localeCompare(b.fields.effective) ||
      a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
  const result:Mutation[]=[]
  let current=data
  for (const plan of due) {
    const changes=execute(current,plan,now)
    current=applyBatch(current,changes)
    result.push(...changes)
  }
  return result
}
