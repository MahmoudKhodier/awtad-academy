import React, {useState} from 'react'
import {setStringAsync} from 'expo-clipboard'
import type {Entry} from '../core/types'
import {digits, parseDate, today} from '../core/time'
import {Button, Card, Empty, Field, Row, Section, Stack, Txt} from '../ui'
import {Cancel, Detail, ListRow, Meta, MonthPicker, personLabel, ReviewChanged, SaveError, stamp,
  useFinance, useRecord, useReview, useViewState} from '../finance/common'
import {create, currentMonth, newest} from '../finance/model'
import {money} from '../finance/money'
import {validMonth} from '../finance/validation'
import {conversionFields, latestQuote, ownerFields, ownerText, rateText, rateUnits, usdAmount} from './statistics'

type Props = {month:string;changeMonth:(m:string)=>void;close:()=>void}

function SourceLabel({row}:{row:Entry}) {
  const {t,data,lang} = useFinance()
  const name = row.kind==='salary' ? t('راتب','Salary')+' · '+personLabel(data.people.find(p=>p.id===row.staffId),lang) :
    row.kind==='receipt' ? t('إيصال','Receipt')+' · '+personLabel(data.students.find(s=>s.id===row.studentId),lang) :
    (row.fields.direction==='expense' ? t('مصروف','Expense') : t('إيراد','Income'))+' · '+row.fields.category
  return <Stack gap={4}>
    <Detail title={name} strong>{money(usdAmount(row)!,'USD')}</Detail>
    <Meta>{row.fields.date || stamp(row.createdAt)} · {row.id}</Meta>
  </Stack>
}

function Equivalent({fields:f}:{fields:Entry['fields']}) {
  return <Detail title={f.date+' · 1 USD = '+rateText(f.rate)+' EGP'}>{money(f.egp,'EGP')}</Detail>
}

export function QuoteNote({entry}:{entry:Entry}) {
  const {data} = useFinance()
  const quote = entry.fields.currency==='USD' && latestQuote(data.entries,entry.id)
  return quote ? <Equivalent fields={quote.fields}/> : null
}

function QuoteForm({source,close}:{source:Entry;close:()=>void}) {
  const {actor,data,t} = useFinance()
  const {id,submit,busy,error,setError,transition} = useRecord()
  const [preview,review,changed] = useReview<Entry>()
  const [date,setDate] = useState(today)
  const [value,setValue] = useState('')
  const prior = latestQuote(data.entries,source.id)
  const fields = conversionFields(source,date,rateUnits(value) ?? '',prior)
  function check() {
    if (!parseDate(date) || date>today()) return setError(t('اختر تاريخًا صحيحًا حتى اليوم.', 'Choose a date up to today.'))
    if (!fields) return setError(t('اكتب سعرًا موجبًا حتى ست منازل عشرية.', 'Enter a positive rate with up to six decimal places.'))
    if (prior?.fields.rate===fields.rate && prior.fields.date===date)
      return setError(t('هذا السعر مسجّل بالفعل لهذا اليوم.', 'This rate is already saved for this day.'))
    transition(()=>{setError(''); review(create(id,actor,'usdQuote',fields))})
  }
  return <Card>
    <Section title={t('سعر الدولار','USD exchange rate')}
      subtitle={t('المقابل للعرض فقط، ولا يضاف إلى حساب الجنيه.', 'The equivalent stays separate from the EGP ledger.')}/>
    <SourceLabel row={source}/>
    {prior && <><Meta>{t('المقابل السابق','Previous equivalent')}</Meta><Equivalent fields={prior.fields}/></>}
    {changed && <ReviewChanged/>}
    {preview ? <>
      <Equivalent fields={preview.fields}/>
      <Row wrap>
        <Button label={t('حفظ السعر والمقابل','Save rate and equivalent')} disabled={busy} onPress={async()=>{
          if (await submit(preview,t('حُفظ سعر الصرف','Rate saved'))) close()
        }}/>
        <Button label={t('تعديل','Edit')} variant="outline" onPress={()=>transition(()=>review())}/>
      </Row>
    </> : <>
      <Field label={t('تاريخ السعر','Rate date')} value={date} onChangeText={s=>setDate(digits(s))} maxLength={10}
        placeholder="YYYY-MM-DD" style={{writingDirection:'ltr'}}/>
      <Field label={t('جنيه لكل دولار','EGP per USD')} value={value} onChangeText={setValue}
        keyboardType="decimal-pad" maxLength={16} style={{writingDirection:'ltr'}}/>
      {fields && <Equivalent fields={fields}/>}
      <Row wrap>
        <Button label={t('مراجعة المقابل','Review equivalent')} onPress={check}/>
        <Cancel dirty={!!value} close={()=>transition(close)}/>
      </Row>
    </>}
    <SaveError text={error}/>
  </Card>
}

export function Exchange({month,changeMonth,close}:Props) {
  const {data,t} = useFinance()
  const [chosen,choose] = useViewState('')
  const rows = data.entries.filter(e=>e.fields.month===month && !!usdAmount(e)).sort(newest)
  const source = rows.find(e=>e.id===chosen)
  if (source) return <QuoteForm source={source} close={()=>choose('')}/>
  return <Card>
    <Section title={t('سعر الدولار','USD exchange rate')}
      subtitle={t('سجّل سعر يوم محدد لكل قيد دولار معتمد. لا يتغيّر مبلغ القيد.', 'Record a dated rate for each posted USD item. The original amount stays unchanged.')}/>
    <MonthPicker month={month} change={changeMonth}/>
    <Button label={t('رجوع','Back')} variant="outline" onPress={close}/>
    {!rows.length && <Empty title={t('لا توجد قيود دولار معتمدة لهذا الشهر','No posted USD records for this month')}/>}
    {rows.map(e=>{
      const quote = latestQuote(data.entries,e.id)
      return <ListRow key={e.id}>
        <SourceLabel row={e}/>
        {!!quote && <Equivalent fields={quote.fields}/>}
        <Button label={quote ? t('تسجيل سعر مصحّح','Record corrected rate') : t('تسجيل السعر','Record rate')}
          variant={quote ? 'outline' : 'primary'} onPress={()=>choose(e.id)}/>
      </ListRow>
    })}
  </Card>
}

function Snapshot({month,archived,close}:{month:string;archived?:Entry;close:()=>void}) {
  const {actor,t,data,toast} = useFinance()
  const {id,submit,error,busy,setError,transition,canAct} = useRecord()
  const fields = archived?.fields ?? ownerFields(data,month)
  const text = ownerText(fields,t)
  async function copy() {
    if (!canAct()) return
    try {
      if (!await setStringAsync(text)) throw new Error()
      toast(t('نُسخت الإحصائيات','Statistics copied'))
    } catch {setError(t('تعذّر النسخ. راجع إذن الحافظة.', 'Could not copy. Check clipboard permission.'))}
  }
  return <Card>
    <Section title={archived ? t('نسخة محفوظة','Archived version') : t('معاينة الإحصائيات','Preview statistics')}
      subtitle={archived ? stamp(archived.createdAt)+' · '+archived.authorId :
        t('تُحفظ نسخة جديدة وتبقى كل النسخ السابقة.', 'A new copy will be saved alongside earlier versions.')}/>
    <Txt selectable>{text}</Txt>
    <SaveError text={error}/>
    <Row wrap>
      {archived ? <Button label={t('نسخ الإحصائيات','Copy statistics')} onPress={copy}/> :
        <Button label={t('حفظ في الأرشيف','Save to archive')} disabled={busy} onPress={async()=>{
          if (await submit(create(id,actor,'ownerSnapshot',fields),t('حُفظت النسخة','Snapshot archived'))) close()
        }}/>}
      <Button label={t('رجوع','Back')} variant="outline" onPress={()=>transition(close)}/>
    </Row>
  </Card>
}

export function Statistics({month,changeMonth,close}:Props) {
  const {data,t} = useFinance()
  const [view,show,changed] = useReview<{archived?:Entry}>()
  const rows = data.entries.filter(e=>e.kind==='ownerSnapshot' && e.fields.month===month)
    .sort((a,b)=>Number(b.fields.version)-Number(a.fields.version))
  if (view) return <Snapshot month={month} archived={view.archived} close={()=>show()}/>
  return <Card>
    <Section title={t('إحصائيات المالك الشهرية','Monthly owner statistics')}
      subtitle={t('كل نسخة تعكس البيانات وقت الحفظ. لا تُرسل الرسائل تلقائيًا.',
        'Each version reflects records at save time. No messages are sent automatically.')}/>
    {changed && <ReviewChanged/>}
    <MonthPicker month={month} change={changeMonth}/>
    <Row wrap>
      <Button label={rows.length ? t('إعادة توليد الإحصائيات','Regenerate statistics') : t('توليد الإحصائيات','Generate statistics')}
        disabled={!validMonth(month) || month>currentMonth()} onPress={()=>show({})}/>
      <Button label={t('رجوع','Back')} variant="outline" onPress={close}/>
    </Row>
    {!rows.length && <Empty title={t('لا توجد نسخ محفوظة لهذا الشهر','No archived versions for this month')}/>}
    {rows.map((e,i)=><ListRow key={e.id}>
      <Detail title={t('نسخة','Version')+' '+(rows.length-i)}>{stamp(e.createdAt)}</Detail>
      <Button label={t('عرض النسخة','View version')} variant="outline" onPress={()=>show({archived:e})}/>
    </ListRow>)}
  </Card>
}