import React, {useState} from 'react'
import type {Entry, T} from '../core/types'
import {Button, Card, Choice, Empty, Field, Row, Section, Stack, Txt} from '../ui'
import {Cancel, Detail, ListRow, Meta, MonthPicker, personLabel, ReviewChanged, SaveError, stamp, useFinance,
  useRecord, useReview, useViewState} from '../finance/common'
import {create, currentMonth} from '../finance/model'
import {money} from '../finance/money'
import {reviewFields, type Outcome, type Share} from './splitReview'

const keyOf=(s:Share)=>s.splitId+'-'+s.side
export const needsFollowUp=(s:Share)=>!s.outcome || s.outcome==='separate'
function status(outcome:string|undefined,t:T) {
  if (outcome==='paid') return t('أكّد المدير الدفع منفصلًا · لا تدفع مرة أخرى','Manager confirmed separate payment · Do not pay twice')
  if (outcome==='included') return t('محسوب ضمن الراتب · الدفع غير مؤكّد','Included in salary · Payment unconfirmed')
  if (outcome==='separate') return t('متابعة منفصلة · الدفع غير مؤكّد','Separate follow-up · Payment unconfirmed')
  return t('يحتاج إلى مراجعة · التسوية والدفع غير مؤكّدين','Needs review · Settlement and payment unconfirmed')
}

function ShareLine({s,full=false}:{s:Share;full?:boolean}) {
  const {actor,data,t,lang}=useFinance()
  if (actor.role!=='manager') return null
  const teacher=personLabel(data.people.find(p=>p.id===s.teacherId),lang)
  const student=personLabel(data.students.find(p=>p.id===s.studentId),lang)
  return <Stack gap={4}>
    <Detail title={(s.side==='previous' ? t('المعلّم السابق','Previous teacher') : t('المعلّم الجديد','New teacher'))+' · '+teacher+' · '+s.teacherId}>
      {money(s.amount,s.currency)}
    </Detail>
    <Meta>{s.effective} · {student} · {s.studentId} · {s.splitId}</Meta>
    <Txt weight="medium">{status(s.outcome,t)}</Txt>
    {!full && s.outcome==='included' && <Meta>{t('الراتب المرتبط','Linked salary')} · {s.currency} · {s.salary?.id}</Meta>}
    {!s.outcome && s.history.length>0 && <Meta>{t('راجع الربط السابق بعد تغيير السجل.','Check the previous link after the record changed.')}</Meta>}
    {full && <Meta>{t('نقل الطالب','Student transfer')} · {s.transferId} · {s.month}</Meta>}
    {full && (s.salary ?
      <Detail title={s.salary.fields.status==='approved' ? t('راتب معتمد','Approved salary') : t('راتب معلّق','Pending salary')}>
        {money(s.salary.fields.amount,s.currency)} · {s.salary.id}
      </Detail> :
      <Meta>{t('لا يوجد راتب مطابق لهذا الشهر والعملة.','No matching salary for this month and currency.')}</Meta>)}
  </Stack>
}

export function ShareNotice({rows,currency}:{rows:Share[];currency:string}) {
  const {actor,t}=useFinance()
  if (actor.role!=='manager' || !rows.length) return null
  return <Stack gap={8}>
    <Txt weight="bold">{t('تقسيم أجر نقل الطالب','Student transfer split')} · {rows[0].month}</Txt>
    {rows.map(s=><ShareLine key={keyOf(s)} s={s}/>)}
    {rows.some(s=>s.currency!==currency) && <Txt weight="medium">
      {t('توجد حصة بعملة أخرى. راجعها منفصلة دون تحويل.','A share uses another currency. Review it separately without conversion.')}
    </Txt>}
    <Meta>{t('لا تُضاف الحصص تلقائيًا. راجع أجر الدروس والتسويات لتجنّب تكرار الدفع.',
      'Shares are never added automatically. Check lesson pay and adjustments to avoid double payment.')}</Meta>
  </Stack>
}

export function SplitCheck({checked,toggle}:{checked:boolean;toggle:()=>void}) {
  const {actor,t}=useFinance()
  if (actor.role!=='manager') return null
  return <Stack gap={6}>
    <Txt weight="medium">{t('الاعتماد لا يسوّي حصص النقل. تابع البنود المفتوحة في مراجعة التقسيمات.',
      'Approval leaves transfer shares unchanged. Follow up on open items in Review splits.')}</Txt>
    <Choice selected={checked} onPress={toggle} label={t('راجعت حصص النقل لتجنّب السهو أو التكرار',
      'I checked transfer shares for omissions and double payment')}/>
  </Stack>
}

function History({entry}:{entry:Entry}) {
  const {t}=useFinance()
  const f=entry.fields
  return <Stack gap={3}>
    <Meta>{entry.authorId} · {stamp(entry.createdAt)} · {entry.id}</Meta>
    <Txt>{status(f.outcome,t)}{f.salaryId ? ' · '+f.salaryId : ''}</Txt>
    <Meta>{f.reason}</Meta>
  </Stack>
}

function ReviewSide({s,close}:{s:Share;close:()=>void}) {
  const {actor,t}=useFinance()
  const {id,busy,submit,transition,error,setError}=useRecord()
  const [reason,write]=useState('')
  const [outcome,choose]=useReview<Outcome>()
  const [preview,review,changed]=useReview<Entry>()
  function check() {
    const fields=outcome && reviewFields(s,outcome,reason.trim())
    if (!fields) return setError(t('اختر نتيجة واكتب سببًا أو مرجعًا دون أرقام حسابات.','Choose a result and give a reason or reference without account numbers.'))
    transition(()=>{setError('');review(create(id,actor,'splitReview',fields))})
  }
  return <Card>
    <Section title={t('مراجعة حصة المعلّم','Review teacher share')} subtitle={t('للمدير فقط. لا يتغيّر الراتب ولا تُحوّل أموال.',
      'Managers only. Salaries stay unchanged and no money is sent.')}/>
    <ShareLine s={s} full/>
    {changed && <ReviewChanged/>}
    {preview ? <>
      <Txt weight="bold">{t('نتيجة المراجعة الجديدة','New review result')}</Txt>
      <Txt>{status(preview.fields.outcome,t)}</Txt>
      <Meta>{preview.fields.reason}</Meta>
      <Row wrap>
        <Button label={t('حفظ المراجعة','Save review')} disabled={busy} onPress={async()=>{
          if (await submit(preview,t('حُفظت المراجعة فقط','Review saved only'))) close()
        }}/>
        <Button variant="outline" label={t('تعديل','Edit')} disabled={busy} onPress={()=>transition(()=>review())}/>
      </Row>
    </> : <>
      <Row wrap>
        <Choice label={t('محسوب ضمن هذا الراتب','Included in this salary')} selected={outcome==='included'}
          disabled={!s.salary || busy} onPress={()=>choose('included')}/>
        <Choice label={t('تحققت من دفع الحصة منفصلة','I verified separate payment')} selected={outcome==='paid'}
          disabled={busy} onPress={()=>choose('paid')}/>
        <Choice label={t('تحتاج إلى متابعة منفصلة','Needs separate follow-up')} selected={outcome==='separate'}
          disabled={busy} onPress={()=>choose('separate')}/>
      </Row>
      <Field label={t('السبب أو المرجع للمدير فقط','Reason or reference for managers only')} value={reason}
        editable={!busy} maxLength={200} onChangeText={write}/>
      <Row wrap>
        <Button label={t('مراجعة النتيجة','Review result')} disabled={busy} onPress={check}/>
        <Cancel dirty={!!reason || !!outcome} close={()=>transition(close)}/>
      </Row>
    </>}
    <SaveError text={error}/>
    {!!s.history.length && <Section title={t('سجل المراجعات','Review history')}/>}
    {s.history.map(e=><History key={e.id} entry={e}/>)}
  </Card>
}

export function TransferReview({rows,initialMonth,close}:{rows:Share[];initialMonth?:string;close:()=>void}) {
  const {actor,t}=useFinance()
  const [month,setMonth]=useViewState(initialMonth ?? currentMonth())
  const [monthly,filterMonth]=useViewState(!!initialMonth)
  const [selected,select]=useViewState('')
  const [limit,show]=useState(20)
  if (actor.role!=='manager') return null
  const active=rows.find(s=>keyOf(s)===selected)
  if (active) return <ReviewSide key={selected} s={active} close={()=>select('')}/>
  const visible=rows.filter(s=>!monthly || s.month===month).sort((a,b)=>
    Number(needsFollowUp(b))-Number(needsFollowUp(a)) || b.effective.localeCompare(a.effective))
  return <Card>
    <Section title={t('مراجعة التقسيمات','Review splits')}
      subtitle={t('حصص النقل المنفّذ فقط، حسب شهر النقل. راجع البنود المفتوحة أولًا.',
        'Executed transfers by effective month. Review open items first.')}/>
    <Row wrap>
      <Button label={t('رجوع','Back')} variant="outline" onPress={close}/>
      <Choice label={t('كل الشهور','All months')} selected={!monthly} onPress={()=>filterMonth(false)}/>
      <Choice label={t('شهر محدد','Select a month')} selected={monthly} onPress={()=>filterMonth(true)}/>
    </Row>
    {monthly && <MonthPicker month={month} change={setMonth}/>}
    <Txt weight="bold">{t('بانتظار المتابعة','Open items')} · {visible.filter(needsFollowUp).length}</Txt>
    {!visible.length && <Empty title={t('لا توجد حصص نقل لهذا الشهر','No transfer shares for this month')}/>}
    {visible.slice(0,limit).map(s=><ListRow key={keyOf(s)}>
      <ShareLine s={s} full/>
      <Row wrap><Button variant="outline" label={t('مراجعة الحصة','Review share')} onPress={()=>select(keyOf(s))}/></Row>
    </ListRow>)}
    {visible.length>limit && <Button label={t('عرض المزيد','Show more')} variant="soft" onPress={()=>show(limit+20)}/>}
  </Card>
}
