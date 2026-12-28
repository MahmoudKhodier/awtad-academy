import React from 'react'
import { fullDate, timeLabel } from '../core/time'
import type { Lesson } from '../core/types'
import { Stack, Txt, c, useLayout } from '../ui'
import { cutoff } from './calendar'

export function ChangeDeadline({lesson,closed,excuseOnly=false}:{
  lesson:Lesson; closed:boolean; excuseOnly?:boolean
}) {
  const {lang,t}=useLayout()
  const limit=cutoff(lesson,6)
  const date=fullDate(limit.date,lang)
  const time=timeLabel(limit.time,lang).replace(' ','\u00a0')
  return <Stack gap={3} testID="change-deadline">
    <Txt size={15} weight="medium" color={closed?c.amber:c.blue}>
      {closed?t('انتهت مهلة التغيير في ','Changes closed on '):t('تغيير الموعد متاح حتى ','Change the time by ')}
      {date+' · '+time+t(' بتوقيت القاهرة',' Cairo time')}
    </Txt>
    {closed&&excuseOnly&&<Txt size={14}>{t('يمكنك الاعتذار فقط حتى بداية الحلقة.',
      'You can only send an excuse until the lesson starts.')}</Txt>}
  </Stack>
}
