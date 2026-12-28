import React, { useState } from 'react'
import type { Subscription } from '../core/types'
import { termMessage, termMessages, validTermMessage } from '../core/termMessages'
import { digits, fullDate, monthName, shiftMonth, today, uid } from '../core/time'
import { Button, Choice, Field, Line, Row, Stack, Txt, c } from '../ui'
import { Hint, Title, activityName, stale, studentName, timestamp, type P, useSave } from './common'
import { activeOffice } from './rules'

export function TermUpdate({p,term,close}:{p:P;term:Subscription;close:()=>void}) {
  const {t,lang,data}=p
  const {apply,issue,busy,clear}=useSave(p)
  const [key]=useState(()=>uid('term-note'))
  const [month,setMonth]=useState(()=>{
    const current=today().slice(0,7)
    return current<term.start.slice(0,7)?term.start.slice(0,7):current>term.end.slice(0,7)?term.end.slice(0,7):current
  })
  const [body,setBody]=useState('')
  const [translation,setTranslation]=useState('')
  const [review,setReview]=useState<number>()
  const previous=termMessages(data,term.studentId,term.id).find(n=>n.termMessage.month===month)
  const checking=review!==undefined && review===data.revision
  const first=term.start.slice(0,7),last=term.end.slice(0,7)
  const periods=[first]
  while(periods.length<6 && periods[periods.length-1]<last){
    const prev=periods[periods.length-1],next=shiftMonth(prev,1)
    if(next<=prev)break
    periods.push(next)
  }
  const chooseMonth=(value:string)=>{clear();setMonth(value)}
  const current=data.subscriptions.find(s=>s.id===term.id)
  function proceed(){
    const update=termMessage(term,month,body,translation,new Date(),key)
    const error=stale(t,term,current)
    if (error || !activeOffice(data,p.actor) || !validTermMessage(update,current)) {
      return apply(error || t('اختر شهرًا داخل الفترة واكتب رسالة قصيرة دون أرقام حساب أو روابط.',
        'Choose a month within this term. Write a short message without account numbers or links.'),'')
    }
    if (!checking) {clear(); setReview(data.revision); return}
    return apply([{collection:'notices',record:update}],t('ظهرت الرسالة في حساب الأسرة','Update added to the family account'),close)
  }
  return <Stack gap={12}>
    <Line/>
    <Title>{checking?t('راجع الرسالة قبل النشر','Review before posting'):t('رسالة اشتراك للأسرة','Subscription update')}</Title>
    <Txt weight="medium">{studentName(p,term.studentId)} · {activityName(t,term.activity)}</Txt>
    <Hint>{fullDate(term.start,lang)} — {fullDate(term.end,lang)}</Hint>
    {checking ? <Stack style={{backgroundColor:c.mint,padding:14,borderRadius:16}} gap={6}>
      <Txt weight="bold">{monthName(month,lang)}</Txt><Txt>{body.trim()}</Txt>
      {!!translation.trim() && <Txt>{translation.trim()}</Txt>}
    </Stack> : <>
      {review!==undefined && <Hint>{t('تغيّرت البيانات. راجعها قبل النشر.','Records changed. Review again before posting.')}</Hint>}
      {first===last ? <Txt weight="bold">{monthName(first,lang)}</Txt> :
        periods[periods.length-1]===last ? <Stack gap={6}>
          <Txt weight="medium">{t('شهر الاشتراك','Subscription month')}</Txt>
          <Row wrap gap={8}>{periods.map(m=><Choice key={m} label={monthName(m,lang)} selected={m===month} onPress={()=>chooseMonth(m)}/>)}</Row>
        </Stack> : <Stack gap={6}>
          <Field label={t('الشهر والسنة','Year and month')} value={month} placeholder="2027-01" maxLength={7}
            onChangeText={v=>chooseMonth(digits(v))}/>
          <Hint>{monthName(month,lang)}</Hint>
        </Stack>}
      {previous && <Stack gap={3}>
        <Hint>{t('آخر رسالة لهذا الشهر','Last update for this month')} · {timestamp(lang,previous.termMessage.issuedAt)}</Hint>
        <Txt>{lang==='en' && previous.bodyEn || previous.body}</Txt>
      </Stack>}
      <Field label={t('نص الرسالة','Message')} value={body} onChangeText={v=>{clear();setBody(v)}} maxLength={500} multiline
        placeholder={t('اكتب المطلوب من الأسرة لهذا الشهر حسب سجلات الأكاديمية.','Explain what the family needs to do this month.')}/>
      <Field label={t('ترجمة إنجليزية (اختياري)','English translation (optional)')} value={translation} onChangeText={v=>{clear();setTranslation(v)}} maxLength={500} multiline/>
    </>}
    <Hint>{t('تظهر في المدفوعات والإشعارات لكل ولي أمر مرتبط بالطالب. لا تضع بيانات حساب أو روابط. لن يتغيّر الاشتراك أو الرصيد.',
      'Shown in Payments and Notifications to all linked guardians. Omit account details and links. The term and balance are unchanged.')}</Hint>
    {issue}
    <Row wrap>
      <Button disabled={busy} label={checking?t('نشر رسالة الاشتراك','Post subscription update'):t('مراجعة الرسالة','Review update')} onPress={proceed}/>
      {checking && <Button disabled={busy} variant="outline" label={t('تعديل الرسالة','Edit message')} onPress={()=>setReview(undefined)}/>}
      <Button disabled={busy} variant="text" label={t('إلغاء','Cancel')} onPress={close}/>
    </Row>
  </Stack>
}
