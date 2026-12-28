import React, { useState } from 'react'
import type { Entry, ScreenProps } from '../core/types'
import { today, uid } from '../core/time'
import { currencies, decimal, isCurrency, minorUnits, money, type Currency } from '../finance/money'
import { activityName, join, matches, personName, stale, Title, useSave } from '../office/common'
import { Button, Card, Choice, Field, NoticeBox, Row, Stack, Txt } from '../ui'
import { currentTuition, feeRows, feeTarget, nextFeeWindow, type FeeWindow } from './feeWindows'

function Edit({p,target,old}:{p:ScreenProps;target:FeeWindow;old?:Entry}) {
  const {t}=p
  const {term,renewal}=target
  const [{originalTarget,originalRow}]=useState({originalTarget:target,originalRow:old})
  const tuition=target.tuition??currentTuition(p.data,term)
  const existing=old && feeTarget(p.data,old,today())?old.fields:undefined
  const [currency,setCurrency]=useState<Currency>(existing && isCurrency(existing.currency)?existing.currency:tuition?.currency??'EGP')
  const [original,setOriginal]=useState(existing?.original?decimal(existing.original):'')
  const [minute,setMinute]=useState(existing?.minute?decimal(existing.minute):'')
  const [permanent,setPermanent]=useState(existing?.permanent?decimal(existing.permanent):'')
  const [saved,setSaved]=useState(false)
  const {apply,busy,issue,clear}=useSave(p)
  function save() {
    const fees:Record<string,string>={currency,termId:old?.fields.termId??term.id,activity:term.activity,
      start:term.start,end:term.end,sessions:String(term.sessions)}
    const instruction=renewal??old?.fields.renewal
    if (instruction) fees.renewal=instruction
    const changed=stale(t,[originalTarget,originalRow],[target,old])
    if (changed) return apply(changed,'')
    for (const [k,v] of Object.entries({minute,permanent:renewal?'':permanent,original:tuition?'':original})) {
      if (!v.trim()) continue
      const amount=minorUnits(v)
      if (!amount) return apply(t('أدخل مبلغًا موجبًا حتى منزلتين عشريتين أو اترك الخانة فارغة.',
        'Enter a positive amount with up to two decimal places or leave the field empty.'),'')
      fees[k]=amount
    }
    if (!old && !fees.permanent && !fees.minute) return apply(t('أدخل رسم تغيير واحدًا على الأقل.','Enter at least one change fee.'),'')
    const record:Entry={...(old??{id:uid('fees'),authorId:p.actor.id,createdAt:new Date().toISOString()}),
      studentId:term.studentId,kind:'bookingFees',fields:fees}
    apply([{collection:'entries',record}],t('حُفظت الرسوم','Fees saved'),()=>setSaved(true))
  }
  const edit=(change:(value:string)=>void)=>(value:string)=>{clear();change(value)}
  if (saved) return <NoticeBox tone="success" text={t('تم حفظ الرسوم للطلبات الجديدة.','Fees saved for new requests.')}/>
  return <Stack>
    {renewal && <NoticeBox text={t(
      'حدّد سعر الدقيقة لهذه المدة فقط. لا ننسخ السعر الحالي ولا نغيّر قرار الأسرة بشأن التجديد.',
      'Set the minute price for this renewal only. The current fee and the family’s renewal choice stay unchanged.')}/>}
    <Row wrap>{currencies.map(c=><Choice key={c} label={c} disabled={busy} selected={currency===c}
      onPress={()=>{if (currency!==c) {setCurrency(c);setOriginal('');setMinute('');setPermanent('');clear()}}}/>)}</Row>
    <Field label={t('سعر الدقيقة الإضافية','Price per additional minute')+' · '+currency} keyboardType="decimal-pad"
      value={minute} maxLength={19} editable={!busy} onChangeText={edit(setMinute)}/>
    {!renewal && <Field label={t('رسم التغيير الدائم بعد الإعفاءات','Permanent change fee after waivers')+' · '+currency}
      keyboardType="decimal-pad" value={permanent} maxLength={19} editable={!busy} onChangeText={edit(setPermanent)}/>}
    {tuition?<Txt>{renewal?t('قيمة التجديد','Renewal price'):t('قيمة الاشتراك المسجّلة','Recorded term price')} · {money(tuition.amount,tuition.currency)}</Txt>:
    <Field label={t('قيمة الاشتراك الأصلي للعرض فقط (اختياري)','Original term price for display only (optional)')+' · '+currency}
      keyboardType="decimal-pad" value={original} maxLength={19} editable={!busy} onChangeText={edit(setOriginal)}/>}
    <Txt>{renewal && !old ? t('حتى تنشر السعر تبقى الزيادات للمراجعة فقط. يسري السعر على الطلبات الجديدة.',
      'Increases stay under manual review until you publish a price. Only new requests use it.') :
      t('اترك الرسم فارغًا لمراجعة الطلب يدويًا. تسري الرسوم على الطلبات الجديدة فقط.',
        'Leave a fee empty for manual review. Changes apply to new requests only.')}</Txt>
    {issue}
    <Button accent="money" label={renewal ? old && !minute.trim() ?
      t('إيقاف تسعير الزيادة للطلبات الجديدة','Remove the price for new requests') :
      t('اعتماد سعر الدقيقة للتجديد القادم','Publish minute price for next renewal') :
      t('حفظ رسوم هذا الاشتراك','Save fees for this term')} disabled={busy} onPress={save}/>
  </Stack>
}

export function FeeEditor({p}:{p:ScreenProps}) {
  const {data,t,lang}=p
  const [query,search]=useState(''), [id,select]=useState('')
  const [limit,more]=useState(10)
  if (p.actor.role!=='manager') return null
  const day=today()
  const windows:FeeWindow[]=[]
  for (const term of data.subscriptions) {
    if (term.activity!=='online' || term.status!=='active' || !term.sessions) continue
    if (term.end>=day) windows.push({term})
    const next=nextFeeWindow(data,term,day)
    if (next) windows.push(next)
  }
  const key=(w:FeeWindow)=>JSON.stringify([w.term.id,w.renewal])
  const selected=windows.find(w=>key(w)===id)
  const visible=windows.filter(({term:s})=>{
    const child=data.students.find(c=>c.id===s.studentId)
    return child && matches(query,child.name,child.nameEn,child.code,s.start)
  })
  const rows=selected?feeRows(data,selected,day):[]
  return <Card>
    <Title>{t('رسوم تغيير حلقات الأونلاين','Online schedule change fees')}</Title>
    <Field label={t('اسم الطالب أو الرمز','Student name or code')} value={query}
      onChangeText={v=>{search(v);more(10)}}/>
    {!visible.length && <Txt>{t('لا يوجد اشتراك نشط مطابق.','No matching active term.')}</Txt>}
    {visible.slice(0,limit).map(w=>{
      const {term,renewal}=w
      const child=data.students.find(c=>c.id===term.studentId)!
      return <Choice key={key(w)} selected={id===key(w)} onPress={()=>select(key(w))}
        label={join(personName(lang,child),child.code,renewal?t('التجديد القادم','Next renewal'):activityName(t,term.activity),
          term.start+' – '+term.end,String(term.sessions)+t(' حصة',' lessons'))}/>
    })}
    {visible.length>limit && <Button label={t('عرض المزيد','Show more')} variant="outline" onPress={()=>more(limit+10)}/>}
    {selected && <Stack>
      <Txt weight="bold">{join(personName(lang,data.students.find(s=>s.id===selected.term.studentId)),selected.term.start,selected.term.end)}</Txt>
      {rows.length>1 ? <NoticeBox tone="error" text={t('توجد أسعار متعارضة. راجع سجلات المدة قبل نشر سعر جديد.',
        'Conflicting prices found. Review this term before publishing a new fee.')}/> :
        <Edit p={p} target={selected} key={id} old={rows[0]}/>}
    </Stack>}
    {!!id && !selected && <NoticeBox text={t('تغيّر الاشتراك أو قرار التجديد. اختر مدة متاحة.',
      'The term or renewal choice changed. Select an available term.')}/>}
    <Button label={t('كل الطلبات','All requests')} variant="outline" onPress={()=>p.go('requests')}/>
  </Card>
}
