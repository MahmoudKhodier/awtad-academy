import React, {useState} from 'react'
import type {Entry} from '../core/types'
import {digits,today} from '../core/time'
import {Button, Card, Empty, Field, Row, Section, Split, Stack} from '../ui'
import {AmountField, amountError, Cancel, Confirm, CurrencyPicker, Detail, ListRow, Meta, MonthPicker,
  ReviewChanged, SaveError, useFinance, useRecord, useReview} from '../finance/common'
import {create, edit, issueText, prepare} from '../finance/model'
import {minorUnits, money, type Currency} from '../finance/money'
import {validMonth} from '../finance/validation'
import {dueDate, templateExpense} from './templates'

type Props = {month:string;currency:Currency;close:()=>void}

function TemplateForm({month,currency,close}:Props) {
  const {t,actor,data} = useFinance()
  const {id,busy,submit,setError,error,transition} = useRecord()
  const [category,setCategory] = useState('')
  const [day,setDay] = useState('1')
  const [amount,setAmount] = useState('')
  const [preview,review,changed] = useReview<Entry>()
  function check() {
    const minor = minorUnits(amount)
    if (!minor) return setError(amountError(t))
    if (!/^([1-9]|[12]\d|3[01])$/.test(day)) return setError(t('اختر يومًا من ١ إلى ٣١.', 'Choose a day from 1 to 31.'))
    const entry = create(id,actor,'expenseTemplate',{currency,category:category.trim(),day,amount:minor,start:month,active:'1'})
    const {issue} = prepare(actor,data,entry)
    if (issue) return setError(issueText(issue,t))
    transition(()=>{setError('');review(entry)})
  }
  return <Card>
    <Section title={t('نموذج مصروف شهري','Monthly expense template')} subtitle={month+' · '+currency}/>
    {changed && <ReviewChanged/>}
    {preview ? <>
      <Detail title={preview.fields.category} strong>{money(preview.fields.amount,currency)}</Detail>
      <Detail title={t('أول استحقاق','First due date')}>{dueDate(preview,month)}</Detail>
      <Meta>{t('حفظ النموذج لا يضيف مصروفًا. راجع القيد كل شهر قبل تسجيله.',
        'Saving a template has no effect on totals. Review each monthly entry before posting.')}</Meta>
      <Row wrap>
        <Button label={t('حفظ النموذج','Save template')} disabled={busy} onPress={async()=>{
          if (await submit(preview,t('حُفظ النموذج','Template saved'))) close()
        }}/>
        <Button variant="outline" label={t('تعديل','Edit')} onPress={()=>transition(()=>review())}/>
      </Row>
    </> : <>
      <Field label={t('البند','Category')} value={category} onChangeText={setCategory} maxLength={100}/>
      <AmountField value={amount} change={setAmount} currency={currency}/>
      <Field label={t('يوم الاستحقاق كل شهر','Day of month')} keyboardType="numeric" value={day} maxLength={2}
        onChangeText={s=>setDay(digits(s))} hint={t('في الشهور الأقصر نستخدم آخر يوم.', 'Shorter months use the last day.')}/>
      <Row wrap>
        <Button label={t('مراجعة النموذج','Review template')} onPress={check}/>
        <Cancel dirty={!!category || !!amount} close={()=>transition(close)}/>
      </Row>
    </>}
    <SaveError text={error}/>
  </Card>
}

function Recurrence({row,month}:{row:Entry;month:string}) {
  const {actor,t,data} = useFinance()
  const {id,submit,busy,error,transition} = useRecord()
  const [preview,review,changed] = useReview<Entry>()
  const f = row.fields
  const expense = templateExpense(row,month)
  const posted = data.entries.some(e=>e.kind==='expense' && e.fields.month===month &&
    e.fields.templateId===row.id && e.fields.status==='posted')
  const retire = preview?.kind==='expenseTemplate'
  async function confirm() {
    if (preview && await submit(preview,retire ? t('توقّف التكرار','Recurrence stopped') :
      t('سُجّل المصروف','Expense posted'),retire ? row : undefined)) review()
  }
  return <ListRow>
    <Detail title={f.category} strong>{money(f.amount,f.currency)}</Detail>
    <Meta>{t('يوم','Day')} {f.day} · {t('من','From')} {f.start}</Meta>
    {!!expense && <Meta>{expense.date} · {posted ? t('تم التسجيل','Already posted') :
      expense.date>today() ? t('لم يحن موعده','Upcoming') : t('جاهز للمراجعة','Ready for review')}</Meta>}
    {changed && <ReviewChanged/>}
    {preview ? <Confirm label={retire ? t('تأكيد الإيقاف','Confirm stop') : t('تأكيد تسجيل المصروف','Confirm expense')}
      detail={retire ? t('تتوقف المسودات القادمة وتبقى المصروفات المسجّلة.', 'Future drafts stop. Posted expenses stay on file.') :
        [preview.fields.date,preview.fields.category,money(preview.fields.amount,f.currency)].join(' · ')}
      cancel={()=>transition(()=>review())} onConfirm={confirm}/> :
      <Row wrap>
        <Button label={t('مراجعة مصروف الشهر','Review monthly expense')} disabled={busy || posted || !expense || expense.date>today()}
          onPress={()=>expense && transition(()=>review(create(id,actor,'expense',expense)))}/>
        <Button variant="outline" label={t('إيقاف التكرار','Stop recurrence')} disabled={busy}
          onPress={()=>transition(()=>review(edit(row,{...f,active:'0'})))}/>
      </Row>}
    <SaveError text={error}/>
  </ListRow>
}

export function Templates({month,currency,close,changeMonth,changeCurrency}:Props & {
  changeMonth:(m:string)=>void;changeCurrency:(c:Currency)=>void
}) {
  const {data,t} = useFinance()
  const [adding,add] = useState(false)
  const rows = data.entries.filter(e=>e.kind==='expenseTemplate' && e.fields.currency===currency && e.fields.active==='1')
    .sort((a,b)=>Number(a.fields.day)-Number(b.fields.day))
  if (adding) return <TemplateForm month={month} currency={currency} close={()=>add(false)}/>
  return <Card>
    <Section title={t('المصروفات المتكرّرة','Recurring expenses')}
      subtitle={t('تظهر مسودة كل شهر، ولا يُسجَّل المصروف إلا بتأكيدك.', 'Each month creates a draft. Only confirmed expenses count.')}/>
    <Split><MonthPicker month={month} change={changeMonth}/><CurrencyPicker currency={currency} change={changeCurrency}/></Split>
    <Row wrap>
      <Button label={t('نموذج جديد','New template')} disabled={!validMonth(month)} onPress={()=>add(true)}/>
      <Button label={t('رجوع','Back')} variant="outline" onPress={close}/>
    </Row>
    {!rows.length && <Empty title={t('لا توجد نماذج نشطة بهذه العملة','No active templates in this currency')}/>}
    {rows.map(row=><Recurrence key={row.id+'-'+month} month={month} row={row}/>)}
  </Card>
}