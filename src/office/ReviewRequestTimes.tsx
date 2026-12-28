import React from 'react'
import { CalendarCheck, CalendarDays, Clock3, Mail, MessagesSquare, UsersRound, Wallet } from 'lucide-react-native'
import type { Lesson, Ticket } from '../core/types'
import { dayLabel, timeLabel } from '../core/time'
import { accents, c, Row, Stack, Txt } from '../ui'
import { join, lessonName, type P } from './common'
import { reviewTimes, type AppliedMove } from './reviewRequest'

export function requestActivity(kind:Ticket['kind']) {
  switch (kind) {
    case 'support': return {icon:MessagesSquare,accent:'messages'} as const
    case 'email': return {icon:Mail,accent:'messages'} as const
    case 'link': return {icon:UsersRound,accent:'people'} as const
    case 'renew': case 'pause': case 'withdraw': return {icon:Wallet,accent:'money'} as const
    default: return {icon:CalendarDays,accent:'lessons'} as const
  }
}

export function ReviewRequestTimes({p,ticket,lesson,applied}:{
  p:P; ticket:Ticket; lesson?:Lesson; applied?:AppliedMove
}) {
  const {t,lang}=p
  const {before,after}=reviewTimes(ticket,lesson,applied)
  const approved=ticket.status==='approved'
  const pending=ticket.status==='pending'
  const previous=pending ? t('الحصة المسجّلة','Lesson on file') : approved ?
    t('الموعد السابق','Previous time') : t('الموعد وقت الطلب','Time when requested')
  const target=approved && after.date && after.time ? t('الموعد المعتمد','Approved time') : t('المطلوب','Requested')
  const requested=join(after.date && dayLabel(after.date,lang),after.time && timeLabel(after.time,lang),
    ticket.duration && ticket.duration+' '+t('دقيقة','min'),
    ticket.starts && ticket.starts!==after.date && t('بدءًا من ','Starting ')+dayLabel(ticket.starts,lang))
  const tone=approved ? {ink:c.success,soft:c.successBg} : pending ? accents.lessons : accents.services
  const panel={flexBasis:260,flexGrow:1,flexShrink:1,padding:12,borderRadius:14}
  return <Stack gap={7}>
    <Txt size={14} weight="medium" color={c.muted}>{join(lesson && lessonName(lang,lesson),t('توقيت القاهرة','Cairo time'))}</Txt>
    <Row wrap gap={8} style={{alignItems:'stretch'}}>
      <Stack gap={4} style={{...panel,backgroundColor:c.pale}}>
        <Row gap={6}><Clock3 size={17} color={c.muted}/><Txt size={14} color={c.muted}>{previous}</Txt></Row>
        <Txt weight="medium">{before ? join(dayLabel(before.date,lang),timeLabel(before.time,lang),before.duration+' '+t('دقيقة','min')) :
          pending ? t('الحصة غير متاحة','Lesson unavailable') : t('لم يُحفظ الموعد السابق','Previous time not recorded')}</Txt>
      </Stack>
      <Stack gap={4} style={{...panel,backgroundColor:tone.soft}}>
        <Row gap={6}>{approved ? <CalendarCheck size={17} color={tone.ink}/> : <CalendarDays size={17} color={tone.ink}/>}
          <Txt size={14} weight="medium" color={tone.ink}>{target}</Txt></Row>
        <Txt weight="bold" color={tone.ink}>{requested || (pending ? t('حدّد الموعد عند الموافقة','Choose a time when approving') :
          t('لم يُحفظ الموعد','Time not recorded'))}</Txt>
      </Stack>
    </Row>
  </Stack>
}
