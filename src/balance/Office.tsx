import React, {useState} from 'react'
import type {Entry, ScreenProps} from '../core/types'
import {fullDate, today, uid} from '../core/time'
import {minorUnits, money, type Currency} from '../finance/money'
import {Filters, useSave} from '../office/common'
import {Button, Card, Field, NoticeBox, Row, Stack, Txt, c} from '../ui'
import {Amount} from './Family'
import {balanceIssue, openingFields, openings, type Side} from './model'

const zero = BigInt(0)
export function OfficeBalance({p,studentId}:{p:ScreenProps;studentId:string}) {
  const {t,lang,data,actor} = p
  const [mode,setMode] = useState<{kind:'opening'}|{kind:'settle';id:string}|{kind:'void';id:string}>()
  const [side,setSide] = useState<Side>('due'), [currency,setCurrency] = useState<Currency>('EGP')
  const [amount,setAmount] = useState(''), [note,setNote] = useState('')
  const {apply,busy,issue,clear} = useSave(p)
  const items = openings(data,studentId), manager = actor.role==='manager'
  const start = (next:typeof mode) => {clear(); setAmount(''); setNote(''); setMode(next)}
  function submit() {
    const old = mode?.kind==='void' ? data.entries.find(e => e.id===mode.id) : undefined
    const value = minorUnits(amount)
    const target = mode?.kind==='settle' ? items.find(o => o.entry.id===mode.id) : undefined
    if (mode?.kind!=='void' && !value) return void apply(t('اكتب المبلغ بالأرقام، مثل 350.','Enter an amount, such as 350.'),'')
    if (mode?.kind==='void' && !old || mode?.kind==='settle' && !target) return void apply(t('تغيّر الرصيد. راجعه من جديد.','The balance changed. Review it again.'),'')
    const entry:Entry = old ? {...old,fields:{...old.fields,status:'void',response:note.trim(),reviewerId:actor.id}} :
      {id:uid('balance'),kind:'balance',authorId:actor.id,studentId,createdAt:new Date().toISOString(),fields:target ?
        {type:'settlement',status:'posted',openingId:target.entry.id,amount:value!,currency:target.currency,date:today(),...(note.trim() && {note:note.trim()})} :
        openingFields(side,value!,currency,today(),note)}
    const problem = balanceIssue(actor,entry,old,data,{...data,entries:[...data.entries.filter(e => e.id!==entry.id),entry]})
    const text = problem && {
      denied:t('هذه الخطوة تحتاج المدير.','A manager needs to do this.'),invalid:t('راجع المبلغ والملاحظة.','Check the amount and note.'),
      duplicate:t('يوجد رصيد سابق بهذه العملة. ألغِه أولًا لو كان خطأ.','There is already a previous balance in this currency. Cancel it first if it is wrong.'),
      amount:mode?.kind==='void' ? t('ألغِ الدفعات المسجلة عليه أولًا.','Cancel its recorded payments first.') : t('المبلغ أكبر من المتبقي.','The amount is more than what remains.'),
      reason:t('اكتب سبب الإلغاء.','Enter a reason.'),
    }[problem]
    void apply(text ?? [{collection:'entries',record:entry}],t('تم الحفظ','Saved'),() => setMode(undefined))
  }
  if (!items.length && !manager) return null
  return <Card testID="office-balance">
    <Txt heading weight="bold" size={19}>{t('رصيد ما قبل التطبيق','Balance from before the app')}</Txt>
    {!items.length && !mode && <Txt size={14} color={c.muted}>{t('لا يوجد رصيد سابق مسجّل.','No previous balance recorded.')}</Txt>}
    {items.map(o => <Stack key={o.entry.id} gap={8}>
      <Amount p={p} item={o}/>
      {!!o.entry.fields.note && <Txt size={14}>{o.entry.fields.note}</Txt>}
      {o.moves.map(m => <Row key={m.id} wrap><Txt size={14} style={{flexGrow:1}}>{fullDate(m.fields.date,lang)+' · '+money(m.fields.amount,o.currency)+(m.fields.note ? ' · '+m.fields.note : '')}</Txt>
        {manager && !mode && <Button compact variant="text" label={t('إلغاء الدفعة','Cancel payment')} onPress={() => start({kind:'void',id:m.id})}/>}</Row>)}
      {!mode && <Row wrap>
        {o.remaining>zero && <Button compact label={o.side==='due' ? t('تسجيل سداد','Record payment') : t('تسجيل استخدام الرصيد','Record credit used')} onPress={() => start({kind:'settle',id:o.entry.id})}/>}
        {manager && !o.moves.length && <Button compact variant="text" label={t('إلغاء الرصيد','Cancel balance')} onPress={() => start({kind:'void',id:o.entry.id})}/>}
      </Row>}
    </Stack>)}
    {!mode && manager && !items.length && <Row><Button compact variant="outline" label={t('إضافة رصيد سابق','Add previous balance')} onPress={() => start({kind:'opening'})}/></Row>}
    {mode && <Stack gap={12} style={{backgroundColor:c.pale,padding:14,borderRadius:14}}>
      {mode.kind==='opening' && <>
        <Filters value={side} onChange={setSide} options={[['due',t('على الأسرة','Family owes')],['credit',t('للأسرة','Family credit')]] as const}/>
        <Filters value={currency} onChange={setCurrency} options={[['EGP','EGP'],['USD','USD']] as const}/></>}
      {mode.kind!=='void' && <Field label={t('المبلغ','Amount')} value={amount} onChangeText={setAmount} keyboardType="numeric" maxLength={20}/>}
      {mode.kind==='settle' && <NoticeBox text={t('هذا يغيّر الرصيد السابق فقط. لو أردت إضافته لإيرادات الشهر، سجّله أيضًا من المالية.','This only changes the previous balance. To count it as income this month, also record it in Finance.')}/>}
      <Field label={mode.kind==='void' ? t('سبب الإلغاء','Reason') : t('ملاحظة (اختياري)','Note (optional)')} value={note} onChangeText={setNote} maxLength={300}/>
      {issue}
      <Row wrap><Button compact disabled={busy} variant={mode.kind==='void' ? 'danger' : 'primary'} label={mode.kind==='void' ? t('تأكيد الإلغاء','Confirm') : t('حفظ','Save')} onPress={submit}/>
        <Button compact disabled={busy} variant="outline" label={t('رجوع','Back')} onPress={() => setMode(undefined)}/></Row>
    </Stack>}
  </Card>
}
