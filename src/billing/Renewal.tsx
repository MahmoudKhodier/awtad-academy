import React, {useState} from 'react'
import type {ScreenProps} from '../core/types'
import {fullDate} from '../core/time'
import {money} from '../finance/money'
import {useSave} from '../office/common'
import {Button, Row, Stack, Txt} from '../ui'
import {canReadTuition, renewalChange, renewalWindow, type Plan} from './model'
import {feeInk, MoveSettlement} from './Summary'
import {termMoveImpact} from './settlement'

export function RenewalControl({p,plan,day}:{p:ScreenProps;plan:Plan;day:string}) {
  const {data,actor,t,lang}=p
  const {apply,busy,issue,clear}=useSave(p)
  const [review,setReview]=useState<Plan>()
  const next=renewalWindow(data,plan,day)
  if (!next || actor.role!=='parent' || !canReadTuition(actor,plan.entry,data)) return null
  const due=fullDate(next.start,lang)
  const fee=money(next.amount,next.currency)
  const stop=plan.renew
  if (!review) return <Button variant="outline" label={stop?t('إيقاف التجديد التلقائي','Stop auto-renewal'):
    t('التراجع عن إيقاف التجديد','Undo stop and renew')} disabled={busy} onPress={()=>setReview(plan)}/>
  const confirm=()=>{
    const change=renewalChange(data,actor,review,new Date())
    void apply(change?[change]:t('تغيّر الاشتراك. ألغِ التأكيد وراجع المدة الحالية.',
      'The subscription changed. Cancel and check the current term.'),
      stop?t('تم إيقاف التجديد. يمكنك التراجع قبل ','Renewal stopped. Undo before ')+due:
        t('عاد التجديد التلقائي بدءًا من ','Auto-renewal restored from ')+due,
      ()=>setReview(undefined))
  }
  return <Stack gap={9}>
    <Txt weight="bold" color={feeInk} heading>{stop?t('هل تريد إيقاف التجديد؟','Stop auto-renewal?'):
      t('هل تريد إعادة التجديد التلقائي؟','Restore auto-renewal?')}</Txt>
    <Txt>{stop?t('تبقى المدة الحالية حتى ','The current term runs through ')+fullDate(plan.term.end,lang)+
      t('. لن نضيف اشتراكًا بقيمة ','. No new fee of ')+fee+t(' يوم ',' will be added on ')+due+
      t('. يمكنك التراجع قبل هذا اليوم بتوقيت القاهرة. لا تتغيّر المبالغ السابقة.',
        '. You can undo before that day in Cairo. Existing balances stay unchanged.'):
      t('ستبدأ المدة التالية يوم ','The next term starts on ')+due+t(' بقيمة ',' for ')+fee+
      t('. يستمر التجديد حتى توقفه دون سحب أموال تلقائيًا.',
        '. Renewal continues until you stop it. Money is never taken automatically.')}</Txt>
    {stop && <MoveSettlement p={p} impact={termMoveImpact(data,actor,plan,day)} preview/>}
    {issue}
    <Row wrap>
      <Button disabled={busy} onPress={confirm} label={stop?t('تأكيد إيقاف التجديد','Confirm stop'):
        t('تأكيد إعادة التجديد','Confirm renewal')}/>
      <Button disabled={busy} variant="outline" label={t('إلغاء','Cancel')} onPress={()=>{clear();setReview(undefined)}}/>
    </Row>
  </Stack>
}
