import React from 'react'
import { CalendarClock, CircleCheck, Clock3, HelpCircle } from 'lucide-react-native'
import { dayNames } from '../catalog/application'
import { dayLabel, timeLabel } from '../core/time'
import type { Registration } from '../core/types'
import { Button, Row, Stack, Txt, accents, c } from '../ui'
import { applicantAvailability } from './applicantTimes'
import { Hint, join, staffName, type P } from './common'

export function ApplicantAvailability({p,item,teacher,edited}:{p:P;item:Registration;teacher:string;edited:boolean}) {
  const {t,lang} = p
  const [leaving,setLeaving] = React.useState<string>()
  const result = applicantAvailability(p,item,teacher)
  if (result.state==='clarify') return <Hint>{t(
    'لا يمكن التحقّق من الموعد. حدّد مع الأسرة اليوم ووقت البدء بتوقيت القاهرة.',
    'Availability unknown. Confirm the day and exact start time with the family in Cairo time.')}</Hint>
  if (result.state==='inactive') return <Hint>{t('تعذّر التحقّق. اختر معلّمًا نشطًا.','Cannot check availability. Choose an active teacher.')}</Hint>
  const requested = join(timeLabel(result.time,lang),t('بتوقيت القاهرة','Cairo time'))
  if (result.state==='choose') return <Stack gap={2}>
    <Hint>{t('اختر معلّمًا للتحقّق من الموعد المطلوب','Choose a teacher to check the requested time')}</Hint>
    <Txt size={15} weight="medium">{join(result.days.map(d=>dayNames(t)[d]).join(t('، ',', ')),requested)}</Txt>
  </Stack>
  return <Stack gap={8} style={{borderRadius:14,padding:12,backgroundColor:accents.lessons.soft}}>
    <Row gap={7}>
      <CalendarClock size={20} color={accents.lessons.solid}/>
      <Txt weight="bold" color={accents.lessons.ink} accessibilityLiveRegion="polite">
        {join(t('مواعيد','Availability'),staffName(p,teacher))}
      </Txt>
    </Row>
    <Txt size={15} weight="medium">{join(t('وقت البدء المطلوب','Requested start'),requested)}</Txt>
    <Row wrap gap={8} style={{alignItems:'stretch'}}>
      {result.checks.map(({date,state,minutes,alternative,pending})=>{
        const warning = pending && pending.length>1 ?
          t('طلبات أسر قيد المراجعة. لم يُحجز الموعد.','Pending family requests. No reservation yet.') :
          t('طلب أسرة قيد المراجعة. لم يُحجز الموعد.','Pending family request. No reservation yet.')
        const timed = state==='busy' || state==='pending'
        const Icon = state==='open' ? CircleCheck : timed ? Clock3 : HelpCircle
        const color = state==='open' ? c.success : timed ? c.amber : c.muted
        const label = {
          open:t('متاح في الجدول المنشور لمدة '+minutes+' دقيقة','Open for '+minutes+' min in published hours'),
          pending:warning,
          busy:t('مشغول عند وقت البدء','Busy at the requested start'),
          outside:t('لا يظهر تعارض، لكن الوقت خارج المواعيد المنشورة.','No listed conflict. Outside published hours.'),
          unpublished:t('لا توجد مواعيد منشورة لهذا اليوم. أكّد مع المعلّم.','No hours published for this day. Check with the teacher.'),
          limited:t('لا يظهر تعارض في الفرع. أكّد مع المعلّم.','No conflict shown at this branch. Check with the teacher.'),
          unknown:t('تعذّر التحقّق من الوقت. أكّد مع المعلّم.','Time could not be verified. Check with the teacher.'),
        }[state]
        return <Stack key={date} gap={3} style={{flexGrow:1,flexShrink:1,flexBasis:245,padding:10,borderRadius:10,backgroundColor:c.white}}>
          <Txt weight="bold" size={15}>{dayLabel(date,lang)}</Txt>
          <Row gap={6} style={{alignItems:'flex-start'}}>
            <Icon size={17} color={color} style={{marginTop:3}}/>
            <Txt size={14} weight="medium" color={color} accessibilityLiveRegion="polite">{label}</Txt>
          </Row>
          {alternative && <Txt size={14} color={accents.lessons.ink} weight="medium">
            {join(pending ? t('بديل مقترح','Possible alternative') : t('بديل متاح','Open alternative'),timeLabel(alternative,lang))}
          </Txt>}
          {alternative && pending && <Txt size={14} color={c.amber} weight="medium" accessibilityLiveRegion="polite">{warning}</Txt>}
          {pending?.map((request,index)=>{
            const review = t('مراجعة الطلب','Review request')+(pending.length>1?' '+(index+1):'')
            const time = timeLabel(request.time,lang)
            const open = ()=>p.go('requests',{id:request.id})
            if (edited && leaving===request.id) return <Stack key={request.id} gap={4}>
              <Txt size={14} color={c.amber} accessibilityRole="alert">{t(
                'ستفقد تعديلات التسجيل غير المحفوظة. هل تفتح الطلب؟',
                'Opening this request will discard unsaved application edits. Continue?')}</Txt>
              <Button compact variant="outline" label={t('فتح الطلب دون حفظ','Open without saving')} disabled={p.busy} onPress={open}/>
              <Button compact variant="text" label={t('البقاء هنا','Stay here')} onPress={()=>setLeaving(undefined)}/>
            </Stack>
            return <Button key={request.id} compact variant="outline" accent="lessons" disabled={p.busy}
              label={join(review,request.time!==(alternative??result.time) && time)}
              accessibilityLabel={join(review,dayLabel(request.date,lang),time)}
              onPress={()=>edited ? setLeaving(request.id) : open()}/>
          })}
        </Stack>
      })}
    </Row>
  </Stack>
}
