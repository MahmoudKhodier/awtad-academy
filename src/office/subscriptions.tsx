import React, { useState } from 'react'
import type { Student, Subscription } from '../core/types'
import { plusDays, today, uid } from '../core/time'
import { Button, Card, Field, NoticeBox, Row, Stack, Tag } from '../ui'
import { dues, plans, renewalWindow, successor } from '../billing/model'
import { Setup } from '../billing/Setup'
import { PaymentState, TermBilling } from '../billing/Summary'
import { officeUnpaid } from '../billing/projection'
import { useClock } from '../requests/shared'
import { ActivityInput, Columns, DayInput, Filters, Hint, ListRow, Rows, Title, activityName, join, stale, useSave, type P } from './common'
import { TermUpdate } from './TermUpdate'
import { digits, saveSubscription } from './rules'

export function newTerm(p:P,student:Student):Subscription {
  const day = today()
  const latest = p.data.subscriptions.filter(s => s.studentId === student.id && s.activity === student.activity && s.status !== 'expired')
    .sort((a,b) => b.end.localeCompare(a.end))[0]
  const start = latest && latest.end >= day ? plusDays(latest.end,1) : day
  const end = latest ? plusDays(start,(Date.parse(latest.end)-Date.parse(latest.start))/86400000) : ''
  return {id:uid('sub'),studentId:student.id,activity:student.activity,start,end,sessions:latest?.sessions ?? NaN,status:'active'}
}

export function TermFields({p,term,setTerm,renew}:{p:P;term:Subscription;setTerm:(v:Subscription)=>void;renew?:boolean}) {
  const {t} = p
  const priced = p.data.entries.some(e=>e.kind==='tuition' && e.fields.termId===term.id)
  return <Stack gap={12}>
    {priced ? <Hint>{t('يمكن تغيير حالة الاشتراك فقط بعد تسجيل الرسوم.','Once priced, only the term status can change.')} {term.start} — {term.end}</Hint> : <>
      <ActivityInput t={t} value={term.activity} onChange={activity => {
        if (activity !== term.activity) setTerm({...term,activity})
      }}/>
      <Columns width={186}>
        <DayInput t={t} label={t('تاريخ البداية','Start date')} value={term.start} onChange={start => setTerm({...term,start})}/>
        <DayInput t={t} label={t('تاريخ النهاية','End date')} value={term.end} onChange={end => setTerm({...term,end})}/>
        <Field label={t('عدد الحصص','Sessions')} value={Number.isNaN(term.sessions) ? '' : String(term.sessions)} maxLength={5} keyboardType="number-pad"
          onChangeText={v => setTerm({...term,sessions:/^\d+$/.test(digits(v)) ? Number(digits(v)) : NaN})}/>
      </Columns>
    </>}
    {!renew && <Filters label={t('حالة الاشتراك','Subscription status')} options={[
      ['active',t('نشط','Active')],['paused',t('موقوف مؤقتًا','Paused')],['expired',t('منتهٍ','Ended')],
    ] as const} value={term.status} onChange={status => setTerm({...term,status})}/>}
    <Hint>{t('تحديث بيانات الاشتراك فقط. لا يتم تحصيل أي مبالغ.', 'This only updates subscription details. No payment is taken.')}</Hint>
  </Stack>
}

export function TermStatus({p,term}:{p:P;term:Subscription}) {
  const {t} = p
  const day = today()
  if (term.status === 'expired' || term.end < day) return <Tag label={t('منتهٍ','Ended')} tone="gray"/>
  if (term.status === 'paused') return <Tag label={t('موقوف مؤقتًا','Paused')} tone="amber"/>
  if (term.start > day) return <Tag label={t('قادم','Upcoming')} tone="gray"/>
  if (term.end <= plusDays(day,7)) return <Tag label={t('ينتهي قريبًا','Ending soon')} tone="amber"/>
  return <Tag label={t('نشط','Active')} tone="green"/>
}

export function Subscriptions({p,student}:{p:P;student:Student}) {
  const {t,data} = p
  const terms = data.subscriptions.filter(s => s.studentId === student.id).sort((a,b) => b.start.localeCompare(a.start))
  const [draft,setDraft] = useState<Subscription>()
  const [message,setMessage] = useState<Subscription>()
  const [base,setBase] = useState<Subscription>()
  const {apply,busy,issue,clear} = useSave(p)
  const [setup,setSetup] = useState<Subscription|'new'>()
  const [endReview,setEndReview] = useState<number>()
  const {date}=useClock()
  const prices=plans(data,student.id)
  const items=dues(data,student.id,date)
  const renewal=prices.find(plan=>renewalWindow(data,plan,date))
  const ending=draft?.status==='expired' && base?.status!=='expired' && prices.some(plan=>plan.term.id===draft.id)
  const confirming=ending && endReview===data.revision
  const free=!draft && !message && !setup
  const latest=terms.find(s=>s.activity==='online')
  const online=student.activity==='online'
  if (p.actor.role!=='manager' && (p.actor.role!=='coordinator' || p.actor.branchScope!==undefined &&
      (p.actor.branchScope!==student.branch || !p.actor.studentIds.includes(student.id)))) return null
  function saveDraft(term:Subscription) {
    if (term.studentId!==student.id || base && stale(t,base,terms.find(s=>s.id===term.id)))
      return t('تغيّر الاشتراك. راجع بيانات الطالب وأعد فتحه.','The term changed. Check the student and reopen it.')
    if (term.activity==='online' && renewal && renewal.term.id!==term.id && term.start>renewal.term.end)
      return t('قرار التجديد متاح للأسرة حتى بداية المدة التالية. راجع الاشتراك الحالي.',
        'The family can change renewal until the next term starts. Check the current plan.')
    return saveSubscription(p,term)
  }
  function edit(s?:Subscription) {
    setEndReview(undefined)
    setBase(s)
    setDraft(s || newTerm(p,student))
    clear()
  }
  return <Card>
    <Row wrap><Stack style={{flexGrow:1}}><Title>{t('الاشتراكات','Subscriptions')}</Title></Stack>
      {free && online && !renewal && (!latest || latest.status==='expired' || latest.end<date) &&
        <Button label={t('اشتراك أونلاين جديد','New online subscription')} onPress={()=>setSetup('new')}/>}
      {free && <Button variant={online?'outline':'primary'} label={online?t('إضافة مدة يدوية','Add manual term'):
        t('إضافة اشتراك','Add subscription')} onPress={() => edit()}/>}
    </Row>
    {items.length>0 && <PaymentState t={t} items={items} lessons={officeUnpaid(p.actor,data,student.id,items)}/>}
    {setup && <Setup key={student.id} student={student} p={p} anchor={setup==='new'?undefined:setup} close={()=>setSetup(undefined)}/>}
    {draft && <Stack gap={16}>
      <Title>{base ? t('تعديل الاشتراك','Edit subscription') : t('اشتراك جديد','New subscription')}</Title>
      <TermFields p={p} term={draft} setTerm={term=>{setEndReview(undefined);clear();setDraft(term)}}/>
      {confirming && <NoticeBox text={t('سينتهي الاشتراك ويتوقف التجديد. لا يمكن إعادة فتح هذه المدة. راجع أي استرداد يدويًا.',
        'This ends the term and stops renewal. You cannot reopen this term. Review any refund manually.')}/>}
      {issue}
      <Row wrap>
        <Button disabled={busy} label={confirming?t('تأكيد إنهاء الاشتراك','Confirm end of term'):t('حفظ الاشتراك','Save subscription')}
          onPress={() => {
            if (ending && !confirming) {setEndReview(data.revision);return}
            void apply(saveDraft(draft),t('تم حفظ الاشتراك','Subscription saved'),() => setDraft(undefined))
          }}/>
        <Button disabled={busy} label={t('إلغاء التعديل','Cancel edit')} variant="outline" onPress={() => setDraft(undefined)}/>
      </Row>
    </Stack>}
    {message && <TermUpdate key={message.id} p={p} term={message} close={()=>setMessage(undefined)}/>}
    <Rows p={p} items={terms} empty={t('لا توجد اشتراكات لهذا الطالب','No subscriptions for this student')}
      render={term => {
        const plan=prices.find(item=>item.term.id===term.id)
        const eligible=online && term.activity==='online' && !plan && term.status==='active' && term.end>=date && !successor(data,term)
        return <ListRow title={activityName(t,term.activity)} detail={join(term.start+' – '+term.end,t('عدد الحصص','Sessions')+' '+term.sessions)}
          status={<TermStatus p={p} term={term}/>}>
          {plan && <TermBilling p={p} plan={plan} day={date} line={items.find(d=>d.termId===term.id)}/>}
          {eligible && <Hint>{t('لا رسوم تلقائية على هذه المدة. يمكنك تحديد رسوم المدة القادمة.',
            'This term has no automatic fee. You can set a price for the next term.')}</Hint>}
          {free && <Row wrap>
            {eligible && <Button compact label={t('تفعيل التجديد التلقائي','Enable auto-renewal')} onPress={()=>setSetup(term)}/>}
            {(!plan || term.status!=='expired' && term.end>=date) && <Button variant="outline" compact
              label={plan?t('تغيير الحالة','Change status'):t('تعديل الاشتراك','Edit subscription')} onPress={() => edit(term)}/>}
            <Button variant="soft" compact label={t('رسالة اشتراك للأسرة','Subscription update')} onPress={()=>setMessage(term)}/>
          </Row>}
        </ListRow>
      }}/>
  </Card>
}
