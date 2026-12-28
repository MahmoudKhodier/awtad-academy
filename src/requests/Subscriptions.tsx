import React, { useState } from 'react'
import { CreditCard, PauseCircle, RefreshCw } from 'lucide-react-native'
import type { Subscription } from '../core/types'
import { dues, plans, renewalWindow } from '../billing/model'
import { PaymentState, RefundQuote, TermBilling } from '../billing/Summary'
import { RenewalControl } from '../billing/Renewal'
import { fullDate, plusDays } from '../core/time'
import { Button, c, Card, Choice, Line, NoticeBox, Row, Section, Stack, Tag, Txt } from '../ui'
import { actionName, activityName, applicable, isTerm, stopDates, termForRequest, type TermAction } from './model'
import type { Editor } from './ScheduleFields'
import type { Family } from './scope'
import { Help, Meta, Missing, nameOf, useClock } from './shared'
import { applicationQuote } from './withdrawal'

function Term({p,term,day}:{p:Family;term:Subscription;day:string}) {
  const {t,lang} = p
  const ended = term.status==='expired' || day>term.end
  const paused = term.status==='paused'
  const soon = term.end<=plusDays(day,7)
  const status = ended ? t('منتهٍ','Ended') : paused ? t('متوقف مؤقتًا','Paused') :
    term.start>day ? t('قادم','Upcoming') : soon ? t('ينتهي قريبًا','Ending soon') : t('نشط','Active')
  return <Stack gap={7}>
    <Row wrap style={{justifyContent:'space-between'}}>
      <Txt heading weight="bold" size={19} color={c.forest}>{activityName(t,term.activity)}</Txt>
      <Tag label={status} tone={ended || term.start>day ? 'gray' : paused || soon ? 'amber' : 'green'}/>
    </Row>
    <Txt weight="medium">{fullDate(term.start,lang)} — {fullDate(term.end,lang)}</Txt>
    <Meta>{t('عدد الحصص في الاشتراك · ','Sessions in the term · ')}{term.sessions}</Meta>
  </Stack>
}

export function SubscriptionFields({p,form,edit,now,busy}:Editor) {
  const {t,lang} = p
  const {action,termId} = form
  if (!isTerm(action)) return null
  const choices = p.terms.filter(term=>applicable(term,action,now.date))
  const term = p.terms.find(s=>s.id===termId)
  const canUseTerm = choices.some(s=>s.id===termId)
  const dates = canUseTerm ? stopDates(term,now.date) : []
  const plan = plans(p.data,p.child.id).find(row=>row.term.id===termId)
  const automatic = plan && renewalWindow(p.data,plan,now.date)
  const immediate = action==='withdraw' && form.starts==='immediate'
  const eligible = action==='withdraw' && term && applicationQuote(p.data,term,now)
  return <Stack>
    {term && <Term p={p} term={term} day={now.date}/>}
    {automatic && <Stack gap={6}>
      <Meta>{t('لإيقاف التجديد أو التراجع عنه مباشرةً، افتح الاشتراك. هذا الطلب يحتاج إلى مراجعة الإدارة.',
        'Manage auto-renewal directly in Subscriptions. This request needs office review.')}</Meta>
      <Button compact variant="outline" label={t('إدارة التجديد','Manage renewal')} onPress={()=>p.go('subscriptions',{id:termId})}/>
    </Stack>}
    {action==='withdraw' && plan && <RefundQuote p={p} plan={plan}/>}
    {!term && action==='renew' && !p.terms.length && <Txt weight="medium">{activityName(t,p.child.activity)}</Txt>}
    {choices.length>0 && (choices.length>1 || !canUseTerm) && <Stack gap={7}>
      <Meta>{t('الاشتراك المطلوب','Choose the term')}</Meta>
      {choices.map(s=><Choice key={s.id} disabled={busy} selected={s.id===termId}
        label={activityName(t,s.activity)+' · '+fullDate(s.start,lang)+' — '+fullDate(s.end,lang)}
        onPress={()=>{
          if (s.id===termId) return
          const options = action==='renew' ? [] : stopDates(s,now.date)
          edit({termId:s.id,starts:options.includes(form.starts) ? form.starts : options[0] || ''})
        }}/>)}
    </Stack>}
    {action==='renew' ? <Meta>{t('تراجع الإدارة المدة الجديدة والرسوم قبل التجديد. يمكنك رفع إيصال منفصل من المدفوعات.',
      'The office reviews the new term and fees before renewal. Submit any receipt separately in Payments.')}</Meta> :
      canUseTerm && <Stack gap={8}>
        {dates.length>0 && <>
          <Txt weight="medium" color={c.forest}>{t('متى تفضّل التوقف؟','When would you like to stop?')}</Txt>
          {(eligible || immediate) && <Choice disabled={busy || !eligible} selected={immediate}
            label={t('الآن قبل أول حلقة','Now, before the first lesson')}
            onPress={()=>edit({starts:'immediate'})}/>}
          <Row wrap gap={8}>
            {dates.map(day=><Choice key={day} disabled={busy} selected={day===form.starts}
              label={(day.endsWith('-01') ? t('أول الشهر','Start of month') : t('منتصف الشهر','Mid-month'))+' · '+fullDate(day,lang)}
              onPress={()=>edit({starts:day})}/>)}
          </Row>
        </>}
        {immediate ? eligible && <NoticeBox text={t(
          'نسجّل وقت استلام الطلب والمدفوع المعتمد حينها. يستمر الاشتراك والتجديد حسب إعداداتك حتى الموافقة. تراجع الإدارة أي حضور أثناء الانتظار، ولا يُردّ مبلغ تلقائيًا.',
          'We record when you apply and how much has been approved. Your term and renewal settings remain in effect until approval. The office checks attendance during the wait. No refund is automatic.')}/> :
        dates.length && term && form.starts>term.end ? <NoticeBox text={t(
          'هذا التاريخ بعد نهاية الاشتراك. اختر تاريخًا ضمن المدة أو أرسل الطلب للمراجعة فقط. لن ينتقل الطلب إلى اشتراك آخر.',
          'This date falls after the selected term ends. Choose a date within the term or send for review only. Your request cannot transfer to another term.')}/> :
          <NoticeBox text={dates.length ? t(
            'لا يتوقف الاشتراك تلقائيًا. يمكن للإدارة الموافقة من التاريخ المطلوب بتوقيت القاهرة. يسري التغيير يوم الموافقة وتبقى مواعيد الحلقات كما هي.',
            'The office can approve on or after the requested date in Cairo. The change takes effect on approval. Lessons stay scheduled.') :
            t('تتغيّر حالة الاشتراك عند موافقة الإدارة وتبقى مواعيد الحلقات كما هي.',
              'Approval updates the subscription status. Lessons stay scheduled.')}/>}
        {action==='withdraw' && !immediate && <Meta>{eligible ? t(
          'التاريخ المجدول لا يثبّت تقدير الاسترداد. لتسجيل طلبك قبل أول حلقة اختر «الآن قبل أول حلقة».',
          'A scheduled stop does not lock in this estimate. To apply before lessons start, choose “Now, before the first lesson”.') :
          t('تراجع الإدارة الحلقات المتبقية وأي استرداد على حدة.',
            'The office reviews remaining lessons and any refund separately.')}</Meta>}
      </Stack>}
    {!choices.length && action!=='renew' && <Button variant="outline" label={t('عرض الاشتراكات','View subscriptions')}
      onPress={()=>p.go('subscriptions')}/>}
  </Stack>
}

export function Subscriptions({p}:{p:Family}) {
  const {t,lang,terms,go,child,route} = p
  const [limit,setLimit] = useState(5)
  const {date} = useClock()
  const rows = route.id ? terms.filter(s=>s.id===route.id) : terms.slice().sort((a,b)=>
    Number(applicable(b,'withdraw',date))-Number(applicable(a,'withdraw',date)))
  if (route.id && !rows.length) return <Missing p={p}/>
  const prices = plans(p.data,child.id)
  const items = dues(p.data,child.id,date)
  const open = (sub:TermAction, id?:string) => go('request',{sub,id})
  const pending = p.tickets.filter(r=>r.status==='pending' && isTerm(r.kind) &&
    (!route.id || termForRequest(r,terms)?.id===route.id))
  return <Stack>
    <Card>
      <Section title={t('اشتراكات الطالب','Student subscriptions')} subtitle={nameOf(child,lang)}
        action={<Button variant="outline" compact label={t('المدفوعات والإيصالات','Payments and receipts')}
          icon={CreditCard} onPress={()=>go('payments')}/>}/>
      {items.length>0 && <PaymentState t={t} items={items} compact/>}
      {pending.map(ticket=><Button key={ticket.id} variant="soft" compact
        label={(ticket.preStart?t('انسحاب قبل أول حلقة','Pre-start withdrawal'):actionName(t,ticket.kind))+' · '+t('قيد المراجعة','Pending review')+
          (ticket.starts ? t(' · المطلوب ',' · Requested ')+fullDate(ticket.starts,lang) : '')}
        onPress={()=>go('request',{id:ticket.id})}/>)}
      {!rows.length && <Stack>
        <Meta>{t('لا يوجد اشتراك مسجّل لهذا الطالب.','No subscription is recorded for this student.')}</Meta>
        <Button label={t('طلب تجديد الاشتراك','Request renewal')} icon={RefreshCw} onPress={()=>open('renew')}/>
        <Help p={p}/>
      </Stack>}
      {rows.slice(0,limit).map((term,i)=>{
        const plan=prices.find(row=>row.term.id===term.id)
        const automatic=plan && renewalWindow(p.data,plan,date)
        return <Stack key={term.id} gap={12}>
          <Line/>
          <Term p={p} term={term} day={date}/>
          {plan?<TermBilling p={p} day={date} plan={plan} line={items.find(d=>d.termId===term.id)}/>:
            term.activity==='online' && <Meta>{t('لا توجد رسوم تلقائية مسجّلة لهذه المدة.','No automatic fee recorded for this term.')}</Meta>}
          {automatic && plan && <RenewalControl key={JSON.stringify([plan.entry.id,plan.entry.updatedAt,plan.renew])}
            p={p} plan={plan} day={date}/>}
          <Row wrap gap={8}>
            {!automatic && (!plan || i===0) && <Button compact icon={RefreshCw} variant={i===0?'primary':'outline'} label={t('طلب التجديد','Request renewal')}
              onPress={()=>open('renew',term.id)}/>}
            {applicable(term,'pause',date) &&
              <Button compact variant="outline" icon={PauseCircle} label={t('طلب إيقاف مؤقت','Request pause')}
                onPress={()=>open('pause',term.id)}/>}
            {applicable(term,'withdraw',date) &&
              <Button compact variant="text" label={t('طلب الانسحاب','Request withdrawal')} onPress={()=>open('withdraw',term.id)}/>}
          </Row>
        </Stack>
      })}
      {rows.length>limit && <Button variant="outline" label={t('عرض المزيد','Show more')} onPress={()=>setLimit(limit+5)}/>}
    </Card>
    {route.id && <Button variant="outline" label={t('كل الاشتراكات','All subscriptions')} onPress={()=>go('subscriptions')}/>}
    <Button variant="text" label={t('سجل طلبات الاشتراك','Subscription requests')} onPress={()=>go('request',{sub:'subscriptions'})}/>
  </Stack>
}
