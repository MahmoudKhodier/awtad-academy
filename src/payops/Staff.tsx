import React, {useState} from 'react'
import type {Entry, Person, T} from '../core/types'
import {normalize} from '../core/time'
import {Button, Card, Choice, Field, Row, Section, Split, Stack, Txt} from '../ui'
import {AmountField, amountError, Cancel, CurrencyPicker, Detail, ListRow, Meta, MonthPicker, personLabel,
  ReviewChanged, SaveError, useFinance, useRecord, useReview} from '../finance/common'
import {create, issueText, prepare} from '../finance/model'
import {minorUnits, money, type Currency} from '../finance/money'
import {validText} from '../finance/validation'
import {nextVersion} from './policy'
import {adjustmentName, bases, basisName, effectiveRate, type Adjustment, type Basis, type Calculation} from './salary'

function roleLabel(p:Person,t:T) {
  return p.role==='teacher' ? t('معلّم','Teacher') : t('إداري','Coordinator')
}

export function StaffPicker({staffId,select}:{staffId:string; select:(id:string)=>void}) {
  const {data,lang,t} = useFinance()
  const [query,search] = useState('')
  const people = data.people.filter(p=>p.active && p.role!=='manager')
  const person = people.find(p=>p.id===staffId)
  const matches = people.filter(p=>normalize(p.name+' '+p.nameEn+' '+p.id).includes(normalize(query)))
  return <Stack gap={8}>
    <Field label={t('ابحث عن معلّم أو إداري','Find a teacher or coordinator')} value={query} onChangeText={search}/>
    <Row wrap>
      {matches.map(p=><Choice key={p.id} label={personLabel(p,lang)+' · '+roleLabel(p,t)+' · '+p.id}
        selected={p.id===staffId} onPress={()=>select(p.id)}/>)}
      {!matches.length && <Meta>{t('لا توجد أسماء مطابقة.', 'No matching staff.')}</Meta>}
    </Row>
    {person && <Detail title={t('الموظف المختار','Selected staff member')}>{personLabel(person,lang)} · {person.id}</Detail>}
  </Stack>
}

export function Rates({initialMonth,close}:{initialMonth:string;close:()=>void}) {
  const {actor,data,t,lang} = useFinance()
  const {id,submit,error,setError,busy,transition} = useRecord()
  const [preview,review,changed] = useReview<Entry>()
  const [staffId,select] = useState('')
  const [month,setMonth] = useState(initialMonth)
  const [currency,setCurrency] = useState<Currency>('EGP')
  const [basis,setBasis] = useState<Basis>('hour')
  const [value,setValue] = useState('')
  const rate = effectiveRate(data.entries,staffId,month,currency)
  const person = data.people.find(p=>p.active && p.id===staffId)
  function check() {
    if (!person) return setError(issueText('staff',t))
    const amount = minorUnits(value)
    if (!amount) return setError(amountError(t))
    const version = nextVersion(rate?.fields.month===month ? rate : undefined)
    const entry = create(id,actor,'payRate',{amount,basis,currency,month,version},{staffId})
    const {issue} = prepare(actor,data,entry)
    if (issue) return setError(issueText(issue,t))
    transition(()=>{setError(''); review(entry)})
  }
  return <Card>
    <Section title={t('أجر الموظف','Staff pay rate')}
      subtitle={t('يستمر الأجر من الشهر المحدد حتى يبدأ أجر جديد.', 'The rate applies from this month until the next rate takes effect.')}/>
    {changed && <ReviewChanged/>}
    {preview ? <>
      <Detail title={t('الموظف','Staff member')}>{personLabel(data.people.find(p=>p.id===preview.staffId),lang)} · {preview.staffId}</Detail>
      <Detail title={t('اعتبارًا من','Effective from')}>{preview.fields.month}</Detail>
      <Detail title={basisName(preview.fields.basis,t)} strong>{money(preview.fields.amount,preview.fields.currency)}</Detail>
      <Meta>{t('تبقى الرواتب السابقة محفوظة. ألغِ أي راتب معلّق تأثّر بالتغيير ثم أعد حسابه.',
        'Saved salaries stay on file. Void and recalculate any affected pending salary.')}</Meta>
      <Row wrap><Button label={t('حفظ الأجر','Save rate')} disabled={busy} onPress={async()=>{
        if (await submit(preview,t('تم حفظ الأجر','Pay rate saved'))) close()
      }}/>
        <Button label={t('تعديل','Edit')} variant="outline" onPress={()=>transition(()=>review())}/></Row>
    </> : <>
      <StaffPicker staffId={staffId} select={select}/>
      <Split><MonthPicker label={t('شهر بدء التطبيق','Effective month')} month={month} change={setMonth}/>
        <CurrencyPicker currency={currency} change={setCurrency}/></Split>
      {!!person && (rate ? <Detail title={t('الأجر الحالي','Current rate')+' · '+rate.fields.month}>
        {money(rate.fields.amount,currency)} · {basisName(rate.fields.basis,t)}</Detail> :
        <Meta>{t('لم يحدّد أجر بهذه العملة بعد.','No rate is set in this currency yet.')}</Meta>)}
      <Row wrap>{bases.map(b=><Choice key={b} label={basisName(b,t)} selected={basis===b} onPress={()=>setBasis(b)}/>)}</Row>
      <AmountField label={t('الأجر الجديد','New rate')} value={value} currency={currency} change={setValue}/>
      {basis!=='month' && <Meta>{t('تُحسب الحصة المكتملة مرة واحدة بحضور منشور لطالب واحد على الأقل.',
        'Each completed lesson with at least one published present or late mark counts once.')}</Meta>}
      <Row wrap><Button label={t('مراجعة الأجر','Review rate')} onPress={check}/>
        <Cancel close={()=>transition(close)} dirty={!!value}/></Row>
    </>}
    <SaveError text={error}/>
  </Card>
}

export type ChangeDraft = {type:Adjustment['type']; amount:string; reason:string}
export function parseAdjustments(changes:ChangeDraft[]) {
  const items:Adjustment[] = []
  for (const row of changes) {
    const amount = minorUnits(row.amount)
    if (!amount || !validText(row.reason.trim(),200)) return
    items.push({type:row.type,amount,reason:row.reason.trim()})
  }
  return items
}

export function Adjustments({items,change,currency}:{
  items:ChangeDraft[]; change:(rows:ChangeDraft[])=>void; currency:Currency
}) {
  const {t} = useFinance()
  function set(index:number,row:ChangeDraft) {change(items.map((v,i)=>i===index ? row : v))}
  return <Stack gap={8}>
    {items.map((row,i)=><ListRow key={i}>
      <Txt weight="bold">{adjustmentName(row.type,t)}</Txt>
      <Split>
        <AmountField currency={currency} label={adjustmentName(row.type,t)} value={row.amount} change={amount=>set(i,{...row,amount})}/>
        <Field label={t('السبب للموظف','Reason for staff')} value={row.reason} maxLength={200}
          onChangeText={reason=>set(i,{...row,reason})}/>
      </Split>
      <Button variant="text" label={t('حذف من المسودة','Remove from draft')} onPress={()=>change(items.filter((_,j)=>j!==i))}/>
    </ListRow>)}
    <Row wrap>{(['credit','zoom','deduction'] as const).map(type=>
      <Button key={type} variant="outline" disabled={items.length>=12} label={adjustmentName(type,t)}
        onPress={()=>change([...items,{type,amount:'',reason:''}])}/>)}</Row>
  </Stack>
}

export function Breakdown({detail,currency}:{detail:Calculation;currency:string}) {
  const {t} = useFinance()
  const [expanded,expand] = useState(false)
  const byLesson = detail.basis==='hour' || detail.basis==='session'
  return <Stack gap={6}>
    <Detail title={basisName(detail.basis,t)}>{money(detail.rate,currency)}</Detail>
    {byLesson && <>
      <Detail title={t('الحصص الموثّقة','Validated lessons')}>{detail.lessons.length} · {detail.minutes} {t('دقيقة','min')}</Detail>
      {detail.basis==='hour' && <Meta>{t('الدقائق × أجر الساعة ÷ ٦٠، بالتقريب مرة واحدة لأقرب قرش أو سنت.',
        'Minutes × hourly rate ÷ 60, rounded once to the nearest minor unit.')}</Meta>}
      {detail.lessons.length>0 && <Button variant="text" label={expanded ? t('إخفاء الحصص','Hide lessons') : t('عرض الحصص','Show lessons')}
        onPress={()=>expand(!expanded)}/>}
      {expanded && detail.lessons.map(([id,date,time,duration])=>
        <Meta key={id}>{date} · {time} · {duration} {t('دقيقة','min')} · {id}</Meta>)}
    </>}
    <Detail title={t('قبل التسويات','Gross pay')}>{money(detail.gross,currency)}</Detail>
    {detail.adjustments.map((a,i)=><Detail key={i} title={adjustmentName(a.type,t)+' · '+a.reason}>
      {a.type==='credit' ? '+' : '−'}{money(a.amount,currency)}</Detail>)}
  </Stack>
}