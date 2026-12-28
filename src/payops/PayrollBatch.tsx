import React, {useState} from 'react'
import {setStringAsync} from 'expo-clipboard'
import type {Entry} from '../core/types'
import {Button, Card, Choice, Empty, Row, Section, Split, Txt} from '../ui'
import {CurrencyPicker, Detail, ListRow, Meta, MonthPicker, personLabel, ReviewChanged, SaveError, useFinance,
  useRecord, useReview, useViewState} from '../finance/common'
import {pendingFirst} from '../finance/model'
import {money, type Currency} from '../finance/money'
import {validMonth} from '../finance/validation'
import {approvalBatch, canApprove, destination, sum, transferText} from './batch'
import {readCalculation} from './salary'
import {Breakdown} from './Staff'
import {maskedDestination} from './Wallets'
import {forSalary, transferShares} from './splitReview'
import {ShareNotice, SplitCheck} from './TransferReview'

type Review = {rows:Entry[]; text?:string; checked?:boolean}

export function PayrollBatch({initialMonth,transfers,close}:{initialMonth:string;transfers:boolean;close:()=>void}) {
  const {t,lang,data,actor,toast,save} = useFinance()
  const {busy,error,setError,transition,canAct} = useRecord()
  const [working,setWorking] = useState(false)
  const [month,setMonth] = useViewState(initialMonth)
  const [currency,setCurrency] = useViewState<Currency>('EGP')
  const [preview,review,changed] = useReview<Review>()
  const [selection,select] = useReview<string[]>()
  const rows = data.entries.filter(e=>e.kind==='salary' && e.fields.month===month && e.fields.currency===currency &&
    e.fields.status===(transfers ? 'approved' : 'pending')).sort(pendingFirst)
  const eligible = rows.filter(e=>transfers ? destination(data,e) : canApprove(data,e))
  const chosen = eligible.filter(e=>selection?.includes(e.id))
  const visible = preview?.rows ?? rows
  const reviewed = preview?.rows ?? chosen
  const shares = transferShares(actor,data)
  const checkSplits = !transfers && reviewed.some(e=>forSalary(shares,e.staffId,month).length>0)
  const needsCheck = checkSplits && !preview?.checked
  function reset(change:()=>void) {
    if (working) return
    transition(()=>{review();select();setError('');change()})
  }
  function check() {
    const text = transfers ? transferText(actor,data,chosen,t) : undefined
    if (!chosen.length || (transfers ? !text : !approvalBatch(actor,data,chosen))) {
      return setError(t('راجع الاختيار وحالة الرواتب ثم حاول مجددًا.', 'Check the selected salaries and try again.'))
    }
    transition(()=>{setError('');review({rows:chosen,text})})
  }
  async function finish() {
    if (!preview || !canAct() || working || needsCheck) return
    const changes = !transfers && approvalBatch(actor,data,preview.rows)
    if (transfers ? !preview.text || preview.text!==transferText(actor,data,preview.rows,t) : !changes)
      return setError(t('تغيّرت البيانات. راجع الكشف مجددًا.', 'Details changed. Review the list again.'))
    transition(()=>{setWorking(true);setError('')})
    try {
      if (transfers ? !await setStringAsync(preview.text!) : !changes || !await save(changes)) throw new Error()
      toast(transfers ? t('نُسخ الكشف فقط','List copied only') : t('تم اعتماد الرواتب المختارة','Selected salaries approved'))
      review(); select()
    } catch {
      setError(transfers ? t('تعذّر النسخ. راجع إذن الحافظة.', 'Could not copy. Check clipboard access.') :
        t('لم يتأكد الاعتماد. راجع السجلات قبل المحاولة مجددًا.', 'Approval unconfirmed. Check the records before retrying.'))
    } finally {setWorking(false)}
  }
  return <Card>
    <Section title={transfers ? t('كشف التحويلات','Transfer list') : t('اعتماد جماعي','Batch approval')}
      subtitle={transfers ? t('رواتب جنيه معتمدة ومؤكدة بوجهة موثّقة. لا نحول أي أموال.',
        'Approved, confirmed EGP salaries with verified destinations. No funds are transferred.') :
        t('اختر الرواتب التي أكّدها الموظفون. تُعتمد معًا بعد مراجعتك.', 'Choose confirmed salaries. They will be approved together after review.')}/>
    {changed && <ReviewChanged/>}
    {!preview && <>
      <Split><MonthPicker month={month} change={m=>reset(()=>setMonth(m))}/>
        {!transfers && <CurrencyPicker currency={currency} change={c=>reset(()=>setCurrency(c))}/>}</Split>
      {!rows.length && validMonth(month) && <Empty title={t('لا توجد رواتب مطابقة','No matching salaries')}/>}
      {!!eligible.length && <Row wrap>
        <Button label={t('تحديد المستوفين','Select eligible')} variant="outline" disabled={!transfers && eligible.length>500}
          onPress={()=>{if (canAct()) select(eligible.map(e=>e.id))}}/>
        <Button label={t('إلغاء التحديد','Clear selection')} variant="text" onPress={()=>{if (canAct()) select([])}}/>
      </Row>}
    </>}
    {preview?.text ? <>
      <Meta>{t('يحتوي الكشف على أرقام خاصة. انسخه فقط إلى جهاز موثوق.', 'This includes private destinations. Copy only on a trusted device.')}</Meta>
      <Txt selectable>{preview.text}</Txt>
    </> : <>
      {visible.map(e=>{
        const detail = readCalculation(e.fields)
        const selected = !!preview || !!selection?.includes(e.id)
        const wallet = transfers && destination(data,e)
        const name = personLabel(data.people.find(p=>p.id===e.staffId),lang)+' · '+e.staffId
        return <ListRow key={e.id} highlight={selected}>
          <Detail title={name}>{money(e.fields.amount,currency)}</Detail>
          <ShareNotice rows={forSalary(shares,e.staffId,month)} currency={currency}/>
          {wallet && <Meta>{maskedDestination(wallet.value)}</Meta>}
          {preview && detail && <Breakdown detail={detail} currency={currency}/>}
          {preview && !!e.fields.note && <Meta>{e.fields.note}</Meta>}
          {!preview && (eligible.includes(e) ?
            <Choice label={t('اختيار','Select')+' · '+name} selected={selected}
              onPress={()=>{if (canAct()) select(selected ? selection!.filter(id=>id!==e.id) : [...(selection ?? []),e.id])}}/> :
            <Meta>{e.fields.ack!=='confirmed' ? t('لم يؤكده الموظف','Staff confirmation missing') :
              transfers ? t('راجع نشاط الموظف وتوثيق وجهته','Check active status and verified destination') :
              t('راجع بيانات الموظف والحساب','Check active status and calculation')}</Meta>)}
        </ListRow>
      })}
      <Detail title={month+' · '+t('المختار','Selected')+' '+reviewed.length} strong>{money(sum(reviewed),currency)}</Detail>
    </>}
    {preview && checkSplits && <SplitCheck checked={!!preview.checked}
      toggle={()=>{if (canAct() && !working) review({...preview,checked:!preview.checked})}}/>}
    <SaveError text={error}/>
    <Row wrap>
      {preview ? <Button disabled={busy || working || needsCheck} onPress={finish} label={transfers ?
        t('نسخ كشف التحويلات','Copy transfer list') : t('تأكيد اعتماد المختار','Confirm selected approvals')}/> :
        <Button label={transfers ? t('معاينة الأرقام والمبالغ','Preview destinations and amounts') :
          t('مراجعة المختار','Review selection')} disabled={!chosen.length || (!transfers && chosen.length>500)} onPress={check}/>}
      <Button label={t('رجوع','Back')} variant="outline" disabled={busy || working}
        onPress={()=>transition(()=>preview ? review() : close())}/>
    </Row>
  </Card>
}
