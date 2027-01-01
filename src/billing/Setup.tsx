import React, {useState} from 'react'
import type {Mutation, ScreenProps, Student, Subscription} from '../core/types'
import {digits, fullDate, today, uid} from '../core/time'
import {minorUnits, money, type Currency} from '../finance/money'
import {Columns, Filters, Hint, stale, Title, useSave} from '../office/common'
import {saveSubscription} from '../office/rules'
import {c, Button, Field, Row, Stack, Txt} from '../ui'
import {canReadTuition, nextStart, nextTerm, readPlan, successor, termEnd, termStart, tuitionEntry, type Cadence} from './model'
import {cadenceName, NextPrice} from './Summary'

type Props={p:ScreenProps; student:Student; anchor?:Subscription; close:()=>void}

/** The first explicit fee always needs an office decision. Migrating an
 * existing term only enrolls the next period, even when its dates align. */
export function Setup({p,student,anchor,close}:Props) {
  const {t,lang,actor,data}=p
  const {apply,busy,issue,clear}=useSave(p)
  const [id]=useState(()=>uid('sub'))
  const [cadence,setCadence]=useState<Cadence>('month')
  const [currency,setCurrency]=useState<Currency>('EGP')
  const [fee,setFee]=useState('')
  const [count,setCount]=useState(anchor?.sessions?String(anchor.sessions):'')
  const [future,setFuture]=useState(false)
  const [review,setReview]=useState<string>()
  const [day]=useState(today)
  const sessions=/^\d+$/.test(count)?Number(count):0
  const amount=minorUnits(fee)
  const current=termStart(day,cadence)
  const following=nextStart(termEnd(current,cadence),cadence)
  const previous=data.subscriptions.filter(s=>s.studentId===student.id && s.activity==='online')
  const last=previous.sort((a,b)=>b.end.localeCompare(a.end))[0]
  const earliest=last && last.end>=current?nextStart(last.end,cadence):current
  const start=future && earliest===current?following:earliest
  const term:Subscription=anchor??{id,studentId:student.id,activity:'online',start,end:termEnd(start,cadence),sessions,status:'active'}
  const price=tuitionEntry(term,{amount:amount??'',cadence,currency,mode:anchor?'next':'current',sessions},actor.id,new Date().toISOString())
  if (data.entries.some(e=>e.id===price.id)) price.id='tuition:'+id
  const plan=readPlan(term,price)
  const next=plan && nextTerm(plan)
  const key=JSON.stringify([term,price.id,price.fields,next,data.revision])
  const reviewing=key===review
  const changed=t('تغيّرت بيانات الاشتراك. أغلِق النموذج وراجع أحدث مدة.','The term changed. Close the form and check the latest dates.')
  function save() {
    if (busy) return
    if (day!==today() || term.studentId!==student.id || student.activity!=='online' ||
        (actor.role!=='manager' && actor.role!=='coordinator') || !canReadTuition(actor,price,data) ||
        previous.some(s=>s.id===term.id && !anchor) || successor(data,term) || data.entries.some(e=>e.id===price.id ||
          e.kind==='tuition' && e.fields.termId===term.id) ||
        anchor && (anchor.status!=='active' || anchor.end<day || stale(t,anchor,previous.find(s=>s.id===term.id)))) {
      void apply(changed,'')
      return
    }
    if (!Number.isInteger(sessions) || sessions<1 || sessions>10000) {
      void apply(t('أدخل عدد الحصص من 1 إلى 10000.','Enter a lesson count from 1 to 10000.'),'')
      return
    }
    if (!amount || !next) {
      void apply(t('أدخل رسومًا موجبة بحد أقصى منزلتين عشريتين.','Enter a positive fee with at most two decimal places.'),'')
      return
    }
    const batch:Mutation[]|string=anchor?[]:saveSubscription(p,term)
    if (typeof batch==='string') {void apply(batch,'');return}
    if (!reviewing) {clear();setReview(key);return}
    void apply([...batch,{collection:'entries',record:price}],
      t('تم حفظ الاشتراك والتجديد التلقائي.','Subscription and auto-renewal saved.'),close)
  }
  const range=(from:string,to:string)=>fullDate(from,lang)+' — '+fullDate(to,lang)
  return <Stack gap={12}>
    <Title>{anchor?t('تفعيل التجديد للمدة القادمة','Enable renewal for the next term'):t('اشتراك أونلاين بتجديد تلقائي','Online subscription with auto-renewal')}</Title>
    {anchor && <Hint>{t('تبقى المدة الحالية دون رسوم جديدة · ','This term stays unchanged · ')}{range(term.start,term.end)}</Hint>}
    {!reviewing && <>
      {review && <Hint>{t('تغيّرت البيانات. راجع المبالغ والتواريخ مرة أخرى.','Records changed. Check the amounts and dates again.')}</Hint>}
      <Filters<Cadence> label={t('مدة الاشتراك','Term length')} value={cadence}
        options={[['month',t('شهر كامل','Full month')],['half',t('نصف شهر','Half-month')]]}
        onChange={v=>{if(v!==cadence){setCadence(v);setFee('');setCount('');setFuture(false);clear()}}}/>
      {!anchor && earliest===current && <Filters label={t('بداية أول مدة','First term starts')} value={future?'next':'current'}
        options={[[ 'current',fullDate(current,lang)],['next',fullDate(following,lang)]] as const} onChange={v=>setFuture(v==='next')}/>}
      <Columns width={178}>
        <Field label={t('عدد الحصص في المدة','Lessons per term')} value={count} maxLength={5}
          keyboardType="number-pad" onChangeText={v=>{setCount(digits(v));clear()}}/>
        <Field label={anchor?t('سعر المدة اليوم','Current rate per term'):t('رسوم المدة الأولى','First term fee')}
          value={fee} maxLength={22} keyboardType="decimal-pad" onChangeText={v=>{setFee(v);clear()}}/>
        <Filters<Currency> label={t('العملة','Currency')} value={currency} options={[[ 'EGP',t('جنيه مصري','EGP')],['USD',t('دولار أمريكي','USD')]]}
          onChange={v=>{if(v!==currency){setCurrency(v);setFee('');clear()}}}/>
      </Columns>
    </>}
    <Stack gap={5} style={{backgroundColor:pick('#FFF3E6','#3A2A17'),padding:13,borderRadius:14}}>
      <Txt color={c.fee} weight="bold">{cadenceName(cadence,t)} · {t('تجديد تلقائي حتى توقفه الأسرة','Renews until the family stops it')}</Txt>
      {!anchor && <Txt>{range(term.start,term.end)}{amount?' · '+money(amount,currency):''}</Txt>}
      {!anchor && term.start<day && <Hint>{t('تبدأ المحاسبة من أول هذه المدة، وتشمل الحلقات السابقة فيها.',
        'Billing starts on the date shown. Earlier lessons within this term count.')}</Hint>}
      {next && <NextPrice p={p} next={next}/>}
      {anchor && !next && <Txt>{t('أول استحقاق · ','First due · ')}{fullDate(nextStart(term.end,cadence),lang)}</Txt>}
      <Hint>{t('تزيد الرسوم 10% في أول يوليو سنويًا. لا يتم سحب أموال أو إنشاء حصص.',
        'Fees rise 10% each 1 July. No funds are taken or lessons booked.')}</Hint>
    </Stack>
    {issue}
    <Row wrap>
      <Button disabled={busy} label={reviewing?t('حفظ وتفعيل التجديد','Save and enable renewal'):t('مراجعة الرسوم والتواريخ','Review fees and dates')} onPress={save}/>
      {reviewing && <Button variant="outline" disabled={busy} label={t('تعديل','Edit')} onPress={()=>{clear();setReview(undefined)}}/>}
      <Button variant="text" disabled={busy} label={t('إلغاء','Cancel')} onPress={close}/>
    </Row>
  </Stack>
}
import {pick} from '../ui/palette'
