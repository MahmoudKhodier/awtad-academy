import type { Academy, Notice, Subscription, TermMessage } from './types'
import { clockAt, monthName, uid } from './time'
import { validMonth, validText } from '../finance/policy'

// An office message describes a specific period. It has no effect on balances,
// receipts, subscriptions or access to lessons.
export function matchesTerm(message: TermMessage, term: Subscription) {
  return message.termId===term.id && message.activity===term.activity &&
    message.start===term.start && message.end===term.end &&
    validMonth(message.month) && message.month>=term.start.slice(0,7) && message.month<=term.end.slice(0,7)
}

export function termMessage(term:Subscription, month:string, body:string, bodyEn?:string,
  now=new Date(), id=uid('term-note')):Notice {
  const {activity,start,end}=term
  return {
    id,studentId:term.studentId,read:false,date:clockAt(now).date,route:{name:'payments'},
    title:'رسالة الاشتراك · '+monthName(month,'ar'),titleEn:'Subscription update · '+monthName(month,'en'),body:body.trim(),
    ...(bodyEn?.trim()?{bodyEn:bodyEn.trim()}:{}),
    termMessage:{activity,start,end,month,termId:term.id,issuedAt:now.toISOString()},
  }
}

export function validTermMessage(n:Notice,term:Subscription|undefined) {
  return !!term && !!n.termMessage && term.studentId===n.studentId &&
    matchesTerm(n.termMessage,term) && n.route?.name==='payments' &&
    Object.keys(n.route).length===1 && validText(n.body) && (n.bodyEn===undefined || validText(n.bodyEn))
}

export type TermNotice=Notice & {termMessage:TermMessage}
export function termMessages(data:Pick<Academy,'notices'|'subscriptions'>, studentId:string, termId?:string) {
  const terms=new Map(data.subscriptions.filter(s=>s.studentId===studentId && (!termId || s.id===termId)).map(s=>[s.id,s]))
  const latest=new Map<string,TermNotice>()
  for (const n of data.notices) {
    if (!n.termMessage || n.studentId!==studentId) continue
    const meta=n.termMessage
    const term=terms.get(meta.termId)
    if (!term || !matchesTerm(meta,term)) continue
    const key=meta.termId+'/'+meta.month
    const prev=latest.get(key)
    if (!prev || prev.termMessage.issuedAt<=meta.issuedAt) latest.set(key,n as TermNotice)
  }
  return [...latest.values()].sort((a,b)=>b.termMessage.issuedAt.localeCompare(a.termMessage.issuedAt))
}
