import {lessonStamp, lessonStart} from '../core/lessonTime.ts'
import {clockAt, parseDate, plusDays, shiftMonth} from '../core/time.ts'
import type {Academy, Actor, Entry, Mutation, Subscription} from '../core/types.ts'
import {isAmount, isCurrency, type Currency} from '../finance/money.ts'

export type Cadence = 'month'|'half'
export type Price = {amount:string; currency:Currency; cadence:Cadence; mode:'current'|'next'; sessions?:number}
export type Plan = Required<Price> & {term:Subscription; entry:Entry; renew:boolean; cancelled:boolean}
export type Renewal = {start:string; end:string; amount:string; currency:Currency; sessions:number; increased:boolean}

// The academy's scheduling and stop forms both use the 15th as mid-month.
export function termStart(day:string, cadence:Cadence) {
  return day.slice(0,7) + (cadence==='half' && day.slice(8)>='15' ? '-15' : '-01')
}
export function termEnd(start:string, cadence:Cadence) {
  if (cadence==='half' && start.endsWith('-01')) return start.slice(0,7)+'-14'
  return plusDays(shiftMonth(start.slice(0,7),1)+'-01',-1)
}
export function nextStart(end:string, cadence:Cadence) {
  if (cadence==='half' && end.slice(8)<'15') return end.slice(0,7)+'-15'
  return shiftMonth(end.slice(0,7),1)+'-01'
}

export function tuitionEntry(term:Subscription, price:Price, authorId:string, createdAt:string):Entry {
  return {id:'tuition:'+term.id.slice(0,112), kind:'tuition', studentId:term.studentId, authorId, createdAt,
    fields:{termId:term.id,start:term.start,end:term.end,mode:price.mode,cadence:price.cadence,amount:price.amount,
      currency:price.currency,sessions:String(price.sessions??term.sessions),renew:'1'}}
}

export function canReadTuition(actor:Actor, entry:Entry, data:Academy) {
  if (!actor.id || entry.kind!=='tuition' || !entry.studentId || entry.staffId!==undefined || entry.recipientId!==undefined) return false
  const student = data.students.find(s=>s.id===entry.studentId)
  if (!student) return false
  if (actor.role==='parent') return actor.studentIds.includes(student.id)
  return actor.role==='manager' || actor.role==='coordinator' &&
    (actor.branchScope===undefined || student.branch===actor.branchScope && actor.studentIds.includes(student.id))
}

const fields = ['termId','start','end','mode','cadence','amount','currency','sessions','renew','cancelledPaid','startedPaid','reviewPaid']
export function readPlan(term:Subscription, entry:Entry):Plan|undefined {
  if (entry.kind!=='tuition' || entry.studentId!==term.studentId || term.activity!=='online' ||
      entry.staffId!==undefined || entry.recipientId!==undefined) return
  const f = entry.fields
  const {mode,cadence,amount,currency} = f
  if (Object.keys(f).some(k=>!fields.includes(k)) || f.termId!==term.id || f.start!==term.start || f.end!==term.end ||
      !parseDate(f.start) || !parseDate(f.end) || f.start>f.end || f.end>='9999-12-01' ||
      (mode!=='current' && mode!=='next') || (cadence!=='month' && cadence!=='half') ||
      !isAmount(amount) || !isCurrency(currency) || (f.renew!=='0' && f.renew!=='1') ||
      !/^([1-9]\d{0,3}|10000)$/.test(f.sessions) || !Number.isFinite(Date.parse(entry.createdAt))) return
  const snapshots=[f.cancelledPaid,f.startedPaid,f.reviewPaid].filter(value=>value!==undefined)
  if (snapshots.length>1) return
  const frozen=snapshots[0]
  if (frozen!==undefined && (term.status!=='expired' || f.renew!=='0' || mode!=='current' ||
      frozen!=='0' && (!isAmount(frozen) || BigInt(frozen)>BigInt(amount)))) return
  const sessions=Number(f.sessions)
  if (mode==='current' && (term.sessions!==sessions || term.start!==termStart(term.start,cadence) ||
      term.end!==termEnd(term.start,cadence))) return
  return {term,entry,amount,currency,cadence,mode,sessions,renew:f.renew==='1',cancelled:f.cancelledPaid!==undefined}
}

// A conflicting imported pair has no authoritative price. Do not
// bill either copy or double the attendance count for a single term.
function uniquePrices(data:Academy, studentId?:string) {
  const entries=data.entries.filter(e=>e.kind==='tuition' && (studentId===undefined || e.studentId===studentId))
  const ids=new Set<string>(), duplicates=new Set<string>()
  for (const e of entries) {
    if (ids.has(e.fields.termId)) duplicates.add(e.fields.termId)
    ids.add(e.fields.termId)
  }
  return entries.filter(e=>!duplicates.has(e.fields.termId))
}

export function plans(data:Academy, studentId:string):Plan[] {
  const terms=new Map(data.subscriptions.filter(s=>s.studentId===studentId && s.activity==='online').map(s=>[s.id,s]))
  const rows:Plan[]=[]
  for (const entry of uniquePrices(data,studentId)) {
    const term=terms.get(entry.fields.termId)
    const plan=term && readPlan(term,entry)
    if (plan) rows.push(plan)
  }
  // Reserve cancelled principal first and leave the replacement last for
  // callers displaying the latest instruction, regardless of storage order.
  return rows.sort((a,b)=>a.term.start.localeCompare(b.term.start) || Number(b.cancelled)-Number(a.cancelled))
}

// Half-up rounding in minor units, repeated now only for July boundaries
// crossed since the previous term. A July 15 renewal inherits July 1's fee.
export function uplift(amount:string, from:string, to:string) {
  const feeYear=(day:string)=>Number(day.slice(0,4))-(day.slice(5)<'07-01'?1:0)
  let fee=BigInt(amount)
  for (let year=feeYear(from);year<feeYear(to);year++) {
    fee=(fee*BigInt(11)+BigInt(5))/BigInt(10)
    if (!isAmount(String(fee))) return
  }
  return String(fee)
}

export function nextTerm(plan:Plan):Renewal|undefined {
  const {term,entry,cadence,sessions,currency}=plan
  const start=nextStart(term.end,cadence)
  if (start>='9999-12-01') return
  // On migrated records the office quotes today's rate. Never reprice
  // earlier legacy months or infer a rate from a receipt or term message.
  const basis=plan.mode==='current'?term.start:clockAt(new Date(entry.createdAt)).date
  const amount=uplift(plan.amount,basis,start)
  if (!amount) return
  return {start,end:termEnd(start,cadence),amount,currency,sessions,increased:amount!==plan.amount}
}

export function successor(data:Academy, term:Subscription) {
  return data.subscriptions.find(s=>s.studentId===term.studentId && s.id!==term.id &&
    s.activity==='online' && s.start>term.end)
}

export function renewalWindow(data:Academy, plan:Plan, day:string, records?:Plan[]) {
  const {term,entry}=plan
  if (term.status!=='active' || !data.students.some(s=>s.id===term.studentId && s.activity==='online')) return
  // A quote, including the option to undo a stop, must be one that can
  // actually roll over. Never promise a later term on conflicting dates.
  const terms=data.subscriptions.filter(s=>s.studentId===term.studentId && s.activity==='online')
  const prices=new Map((records??plans(data,term.studentId)).map(p=>[p.term.id,p.entry]))
  const source=renewalSource(terms,prices)
  if (source?.plan.term.id===term.id && source.plan.entry.id===entry.id && day<source.next.start) return source.next
}

// One student's online placements. A later placement, even if withdrawn,
// still blocks an older chain. For a tie or a span reaching the next term,
// only a verified pre-start cancellation can relinquish those dates.
export function renewalSource(terms:Subscription[], prices:ReadonlyMap<string,Entry>, through?:string) {
  const latest=terms.reduce((start,s)=>s.start>start?s.start:start,'')
  const term=terms.find(s=>s.start===latest && s.status==='active')
  if (!term || through && term.end>=through) return
  const entry=prices.get(term.id)
  const plan=entry && readPlan(term,entry)
  const next=plan && nextTerm(plan)
  if (!plan || !next || through && next.start>through) return
  for (const other of terms) {
    // Only closing a stopped term at the boundary needs no new dates.
    const conflict=other.start===latest || (!through || plan.renew) && other.end>=next.start
    if (other===term || !conflict) continue
    const price=prices.get(other.id)
    if (!price || !readPlan(other,price)?.cancelled) return
  }
  return {plan,next}
}

// Never overwrite an unrelated record, even when imported identifiers share
// a long prefix. Enumerating the same snapshot always yields the same IDs.
function available(base:string, ids:Set<string>) {
  let id=base
  for (let i=1;ids.has(id);i++) id=base.slice(0,106)+':'+i
  ids.add(id)
  return id
}

// A positive start is conclusive. A skipped or repeated minute by itself
// cannot prove either side of the cutoff, even if attendance was imported.
export function lessonsStarted(data:Academy,studentId:string,start:string,end:string,
  now:ReturnType<typeof clockAt>&{stamp?:number}):boolean|undefined {
  const stamp=lessonStamp(now)
  if (!Number.isFinite(stamp)) return
  let unknown=false
  for (const lesson of data.lessons) {
    if (lesson.activity!=='online' || lesson.status==='cancelled' || lesson.date<start || lesson.date>end ||
        !lesson.studentIds.includes(studentId)) continue
    const at=lessonStart(lesson)
    if (at<=stamp) return true
    if (!Number.isFinite(at)) unknown=true
  }
  if (!unknown) return now.date>end
}

/** Run only on the complete school or local demo. First compute terms for
 * missed calendar boundaries, then persist them as one idempotent batch. */
export function rollover(data:Academy, now:Date):Mutation[] {
  const changes:Mutation[]=[]
  const entries=uniquePrices(data)
  if (!entries.length) return changes
  const day=clockAt(now).date
  const students=new Set(data.students.filter(s=>s.activity==='online').map(s=>s.id))
  const prices=new Map(entries.map(e=>[e.fields.termId,e]))
  const placements=new Map<string,Subscription[]>()
  const termIds=new Set<string>(), entryIds=new Set(data.entries.map(e=>e.id))
  for (const term of data.subscriptions) {
    termIds.add(term.id)
    if (term.activity!=='online' || !term.studentId || !students.has(term.studentId)) continue
    const terms=placements.get(term.studentId)??[]
    terms.push(term)
    placements.set(term.studentId,terms)
  }
  for (const [studentId,terms] of placements) {
    const source=renewalSource(terms,prices,day)
    if (!source) continue
    const {term,renew,cadence}=source.plan
    changes.push({collection:'subscriptions',record:{...term,status:'expired'}})
    if (!renew) continue
    let next:Renewal|undefined=source.next
    while (next && next.start<=day) {
      const id=available('auto:'+next.start+':'+studentId.slice(0,100),termIds)
      const record:Subscription={id,studentId,activity:'online',start:next.start,end:next.end,sessions:next.sessions,
        status:next.end<day?'expired':'active'}
      const price=tuitionEntry(record,{amount:next.amount,currency:next.currency,cadence,mode:'current'},
        'system:tuition',now.toISOString())
      price.id=available(price.id,entryIds)
      changes.push({collection:'subscriptions',record},{collection:'entries',record:price})
      const plan=readPlan(record,price)
      next=plan && nextTerm(plan)
    }
  }
  return changes
}

export function renewalChange(data:Academy, actor:Actor, plan:Plan, now:Date):Mutation|undefined {
  const current=data.entries.find(e=>e.id===plan.entry.id)
  const day=clockAt(now).date
  const term=data.subscriptions.find(s=>s.id===plan.term.id)
  if (actor.role!=='parent' || !current || !term || !canReadTuition(actor,current,data) ||
      JSON.stringify(current)!==JSON.stringify(plan.entry) || JSON.stringify(term)!==JSON.stringify(plan.term) ||
      !renewalWindow(data,plan,day)) return
  return {collection:'entries',record:{...current,updatedAt:now.toISOString(),
    fields:{...current.fields,renew:plan.renew?'0':'1'}}}
}
