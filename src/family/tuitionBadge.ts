import {dues,plans,totals} from '../billing/model'
import type {Academy,T} from '../core/types'
import {money} from '../finance/money'

// This summarizes posted tuition only. Never count a pending receipt as paid,
// infer a debt from next month's price, or add different currencies together.
export function tuitionBadge(data:Academy, studentId:string, day:string, t:T) {
  const rows=dues(data,studentId,day)
  const zero=BigInt(0)
  const outstanding=totals(rows).filter(b=>b.remaining>zero)
  if(outstanding.length){
    if(rows.every(r=>r.pending===r.remaining)) return t('قيد المراجعة','In review')
    if(rows.some(r=>r.pending>zero)) return t('راجع الرصيد','Check balance')
    if(outstanding.length>1) return t('مستحق بعملتين','Due in 2 currencies')
    const [{remaining,currency}]=outstanding
    const amount=money(remaining,currency).replace('.00 ',' ')
    return amount.length<=11?t('متبقّي ','Due ')+amount:t('يوجد رصيد مستحق','Balance due')
  }
  const terms=plans(data,studentId)
  const current=terms.find(p=>p.term.start<=day && day<=p.term.end)
  if(current?.cancelled) return t('راجع التسوية','Check settlement')
  if(current?.mode==='current' && rows.some(r=>r.termId===current.term.id))
    return t('تم السداد','Paid')
  if(!current&&terms.some(p=>!p.cancelled && p.term.start>day && p.mode==='current'))
    return t('استحقاق قادم','Upcoming fee')
  return t('لا رسوم مسجّلة','No fee on file')
}
