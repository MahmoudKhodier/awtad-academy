import React from 'react'
import {Platform} from 'react-native'
import {Copy, Phone} from 'lucide-react-native'
import {setStringAsync} from 'expo-clipboard'
import type {Entry} from '../core/types'
import {Button, NoticeBox, Row, Stack, Txt} from '../ui'
import {pick} from '../ui/palette'
import {Confirm, Meta, useCurrentView, useFinance, useRecord, useReview} from './common'
import {dialData, transferPreview} from './transfer'

type Props = {method:Entry; amount?:string; currency:string; ready:()=>boolean}

export function TransferPanel(props:Props) {
  const {t} = useFinance()
  const {method,amount,currency} = props
  if (currency!=='EGP') return <NoticeBox text={t('هذه الطريقة للجنيه المصري فقط. اختر طريقة أخرى.',
    'This method is for EGP only. Choose another method.')}/>
  const preview = transferPreview(method,amount,currency,t)
  if (!preview) return <Meta>{t('راجع المبلغ لعرض بيانات التحويل.', 'Check the amount to preview the transfer.')}</Meta>
  return <TransferActions key={preview.message} {...props} preview={preview}/>
}

function TransferActions({preview,method,amount,currency,ready}:Props & {preview:NonNullable<ReturnType<typeof transferPreview>>}) {
  const {demo,t} = useFinance()
  const current = useCurrentView()
  const {busy,canAct,transition} = useRecord()
  const [confirmed,confirm] = useReview<string>()
  const [feedback,setFeedback] = useReview<string>()
  const {message,code,destination} = preview
  const dial = Platform.OS==='android' && !demo && !!code
  async function copy(value:string) {
    if (!canAct() || !ready()) return
    let copied = false
    try {copied = await setStringAsync(value)} catch { /* leave the selectable preview available */ }
    if (current()) setFeedback(copied ? t('تم النسخ','Copied') :
      t('تعذّر النسخ التلقائي. حدّد النص وانسخه يدويًا.', 'Copy failed. Select and copy the text manually.'))
  }
  async function openDialScreen() {
    if (!dial || !confirmed || !amount || !canAct() || !ready()) return
    const data = dialData(method,amount,currency,t,confirmed)
    if (!data) return
    transition(()=>{confirm(undefined); setFeedback(undefined)})
    try {
      // Android-only. Load on demand so an older binary can still use copy.
      const {startActivityAsync} = require('expo-intent-launcher') as typeof import('expo-intent-launcher')
      await startActivityAsync('android.intent.action.DIAL',{data})
    } catch {
      if (current()) setFeedback(t('تعذّر فتح شاشة الاتصال. يمكنك نسخ الرسالة.', 'Dial screen unavailable. You can copy the message.'))
    }
  }
  return <Stack gap={10} style={{backgroundColor:pick('#FFF3E5','#3A2A17'),padding:14,borderRadius:14}}>
    <Txt weight="bold" color={pick('#923D08','#FFBE8A')} heading>{t('راجع رسالة التحويل','Review transfer message')}</Txt>
    {message.split('\n').map((line,i)=><Txt key={i} selectable weight={line===code?'bold':'medium'}
      style={line===code ? {writingDirection:'ltr',textAlign:'left'} : undefined}>{line}</Txt>)}
    {method.fields.dialFormat==='transfer' && !code &&
      <Meta>{t('لا يتوفر كود لهذا المبلغ. استخدم تطبيق المحفظة.', 'No code for this amount. Use the wallet app.')}</Meta>}
    {confirmed && dial ? <Confirm label={t('تأكيد فتح شاشة الاتصال','Confirm opening dial screen')}
      detail={t('ستظهر الشفرة أعلاه في شاشة الاتصال فقط. تحقّق من الشريحة والوجهة والمبلغ بنفسك.',
        'Only the code above will open in the dial screen. Check the SIM, destination and amount yourself.')}
      onConfirm={openDialScreen} cancel={()=>transition(()=>confirm(undefined))}/> : <Row wrap>
      <Button compact variant="outline" icon={Copy} label={t('نسخ رسالة التحويل','Copy transfer message')}
        onPress={()=>copy(message)} disabled={busy}/>
      <Button compact variant="outline" label={t('نسخ الوجهة','Copy destination')}
        onPress={()=>copy(destination)} disabled={busy}/>
      {dial && <Button compact icon={Phone} variant="outline" label={t('فتح شاشة الاتصال','Open dial screen')}
        onPress={()=>{if (ready()) transition(()=>{setFeedback(undefined); confirm(message)})}} disabled={busy}/>}
    </Row>}
    {!!feedback && <Meta>{feedback}</Meta>}
    <Meta>{t('التطبيق لا يحوّل أموالًا. لا تشارك رقمك السري.', 'The app never sends money. Keep your PIN private.')}</Meta>
  </Stack>
}
