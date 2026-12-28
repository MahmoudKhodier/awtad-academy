import React from 'react'
import type { Ticket } from '../core/types'
import { money } from '../finance/money'
import { lessonStart } from '../core/lessonTime'
import { fullDate } from '../core/time'
import { moveCoverageNote } from '../billing/settlement'
import { Stack, Txt, useLayout } from '../ui'
import { awaitingRenewal, countersFor, deadline } from './booking'
import { deadlineLabel } from './followUp'
import { reasons } from './weekly'
import type { Family } from './scope'
import type { Proposal } from './model'

// Receipt deadlines include seconds. Re-render an open page at the actual
// cutoff even when neither the list revision nor the Cairo minute changes.
export function useBookingBoundary(tickets:Ticket[]) {
  const [,refresh]=React.useReducer((n:number)=>n+1,0)
  const now=Date.now()
  React.useEffect(()=>{
    let next=Infinity
    function consider(stamp:number) { if (stamp>now && stamp<next) next=stamp }
    for (const t of tickets) {
      if (t.status!=='pending' || !t.booking?.amount) continue
      const due=deadline(t)
      if (due) consider(Date.parse(due))
      if (t.booking.renewal && t.booking.start) consider(lessonStart({date:t.booking.start,time:'00:00'}))
      if (t.booking.kind==='paid') consider(lessonStart({date:t.booking.sourceDate,time:t.booking.sourceTime}))
      if (t.requestedDate && t.requestedTime) consider(lessonStart({date:t.requestedDate,time:t.requestedTime}))
      for (const o of t.booking.occurrences??[]) consider(lessonStart(o))
    }
    if (!Number.isFinite(next)) return
    const timer=setTimeout(refresh,Math.max(0,Math.min(86400000,next-Date.now())))
    return ()=>clearTimeout(timer)
  },[tickets,now])
  return now
}

export function BookingFacts({item}:{item:Proposal|Ticket}) {
  const {lang,t}=useLayout()
  const b=item.booking
  if (!b) return !('createdAt' in item) && (item.changeType==='extra'||item.changeType==='duration') ?
    <Txt>{t('تؤكّد الإدارة التكلفة. لا يُحجز موعد أو يُطلب دفع الآن.','The office will confirm the cost. No time is reserved or payment required yet.')}</Txt> : null
  if (b.kind==='review') return <Txt weight="medium">{'status' in item && item.status==='approved' ? t(
    'راجعت الإدارة الزيادة. لم تُسجّل رسوم على هذا الطلب.','The office reviewed the increase. No fee was recorded on this request.') : t(
    'للمراجعة فقط. لا يوجد سعر معتمد للزيادة. لا يُحجز موعد بهذا الطلب ولا تدفع أي مبلغ. تحتاج الزيادة المدفوعة إلى طلب جديد بسعر واضح.',
    'Review only. No price has been published for this increase. No time is reserved. Do not pay. A paid increase needs a new request showing the fee.')}</Txt>
  if (b.kind==='direct') return <Txt weight="bold">{'createdAt' in item ?
    t('تغيير مجاني لحلقة واحدة','One free lesson move') :
    t('حلقة واحدة مجانًا · يتغيّر الموعد فور التأكيد','One free lesson move · Effective on confirmation')}</Txt>
  if (b.kind==='free') return <Txt weight="bold">{item.scheduleReason==='prayer' ?
    t('تغيير مجاني للصلاة · بلا حد','Free prayer time change · Unlimited') :
    t('تغيير دائم مجاني لهذا السبب','Free permanent change for this reason')}</Txt>
  if (!b.amount || !b.currency) return null
  const date='createdAt' in item ? deadline(item) : undefined
  const n=b.occurrences?.length||0
  const pending=awaitingRenewal(item)
  const coverage=(!('status' in item) || item.status==='pending') && moveCoverageNote(item,lang,t)
  const delta=item.duration && (item.changeType==='extra'?item.duration:item.duration-b.minutes)
  return <Stack gap={6}>
    {b.start && b.end && <Txt weight="medium">{fullDate(b.start,lang)} – {fullDate(b.end,lang)}</Txt>}
    <Txt>{pending?t('الاشتراك القادم','Upcoming term'):t('الاشتراك الأصلي','Original term')} · {b.sessions}{t(' حصة',' lessons')} · {b.minutes}{t(' دقيقة للحصة المختارة',' min for the selected lesson')}</Txt>
    <Txt>{b.original ? (pending?t('قيمة التجديد منفصلة','Renewal price (separate)'):t('قيمة الاشتراك','Term cost'))+' · '+money(b.original,b.originalCurrency??b.currency) :
      t('لم تسجّل الإدارة قيمة الاشتراك الأصلي','Original term cost has not been entered')}</Txt>
    {!!n && !!delta && !!b.minute && <Txt>{t('الوقت الإضافي','Additional time')} · {n} × {delta}{t(' دقيقة',' min')} · {money(b.minute,b.currency)}{t(' للدقيقة',' per minute')}</Txt>}
    <Txt size={18} weight="bold">{t('رسوم هذا الطلب','Fee for this request')} · {money(b.amount,b.currency)}</Txt>
    {coverage && <Txt weight="medium">{coverage}</Txt>}
    {pending && (!('status' in item) || item.status==='pending') && <Txt>{t(
      'يشترط الحجز بدء التجديد. إذا أوقفت التجديد، فلا تحوّل المبلغ. إن دفعت، راجع الإدارة للتسوية.',
      'This booking depends on renewal. If you stop renewal, do not transfer money. If you paid, contact the office for settlement.')}</Txt>}
    {date && <Txt weight="medium">{t('آخر موعد للإيصال','Receipt deadline')} · {deadlineLabel(date,lang)}</Txt>}
  </Stack>
}

export function ChangeCounts({p,day}:{p:Family;day:string}) {
  const {t}=p
  const {year,used,free,paid,prayer}=countersFor(p.data,p.child.id,day,p.actor.bookingView)
  const labels=reasons(t)
  const left=(['ramadan','school','holiday'] as const).filter(k=>!used.includes(k)).map(k=>labels[k])
  return <Stack gap={5}>
    <Txt weight="medium">{year} · {t('مجاني','Free')} {free} · {t('مدفوع','Paid')} {paid} · {t('للصلاة','Prayer')} {prayer}</Txt>
    <Txt>{left.length?t('متاح مجانًا مرة لكل سبب · ','One free change left for each · ')+left.join(' · '):
      t('استُخدمت التغييرات الموسمية أو حُجزت بطلبات معلّقة.','Seasonal changes are used or reserved by pending requests.')}</Txt>
    <Txt>{t('تغيير موعد الصلاة مجاني دائمًا. تؤكد الإدارة أي رسوم إضافية.','Prayer time changes are always free. The office confirms any extra fees.')}</Txt>
  </Stack>
}
