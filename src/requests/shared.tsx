import { BookingFacts } from './BookingFacts'
import { reasons } from './weekly'
import React, { useEffect, useState, type ReactNode } from 'react'
import { CalendarDays, Clock3, Headphones } from 'lucide-react-native'
import { clockAt, dayLabel, fullDate, timeLabel } from '../core/time'
import type { Lang, Lesson, Person, Student, Ticket } from '../core/types'
import { Button, c, Card, Row, Stack, Tag, Txt, useLayout } from '../ui'
import { contactMethod } from './scope'
import { actionName, formAction, isLesson, isTerm, lessonTitle, when, type Proposal } from './model'
import type { Family } from './scope'

export function Meta({children}:{children:ReactNode}) {
  return <Txt size={14} color={c.muted}>{children}</Txt>
}
export const nameOf = (person:Student|Person,lang:Lang) => (lang==='en' && person.nameEn) || person.name
export const stamp = (iso:string,lang:Lang) => when(lang,clockAt(new Date(iso)))

export function useClock() {
  function sample() {
    const stamp=Date.now()
    return {...clockAt(new Date(stamp)),stamp}
  }
  const [now,setNow] = useState(sample)
  useEffect(()=>{
    const timer = setInterval(()=>{
      const next = sample()
      setNow(old=>old.date===next.date && old.time===next.time && old.stamp%60000!==0 ? old : next)
    },15000)
    return ()=>clearInterval(timer)
  },[])
  return now
}

export function Help({p,lesson}:{p:Family;lesson?:Lesson}) {
  return <Button variant="outline" compact icon={Headphones} label={p.t('مراسلة الإدارة','Contact the office')}
    onPress={()=>p.go('request',{sub:'support',...(lesson ? {id:lesson.id} : {})})}/>
}

export function Missing({p}:{p:Family}) {
  const action=formAction(p.route)
  const terms=p.route.name==='subscriptions' || action && isTerm(action)
  const lesson=action && isLesson(action)
  return <Card>
    <Txt heading weight="bold" size={19}>{p.t('هذا السجل غير متاح للطالب الحالي.','This record is unavailable for the selected student.')}</Txt>
    {terms ? <Button label={p.t('عرض الاشتراكات','View subscriptions')} onPress={()=>p.go('subscriptions')}/> :
      lesson ? <Button label={p.t('عرض الجدول','View schedule')} onPress={()=>p.go('schedule')}/> :
      <Button label={p.t('عرض طلباتي','View my requests')} onPress={()=>p.go('request')}/>}
  </Card>
}

export function LessonSummary({p,lesson}:{p:Family;lesson:Lesson}) {
  const {lang,t} = p
  const teacher = p.teacher?.id===lesson.teacherId ? nameOf(p.teacher,lang) : ''
  return <Stack gap={5} style={{padding:14,borderRadius:14,backgroundColor:c.pale}}>
    <Row><CalendarDays size={20} color={c.primary}/>
      <Txt size={17} weight="bold" color={c.forest}>{dayLabel(lesson.date,lang)}</Txt>
    </Row>
    <Txt weight="medium">{timeLabel(lesson.time,lang)} · {lesson.duration}{t(' دقيقة',' min')} · {t('القاهرة','Cairo')}</Txt>
    <Meta>{[lessonTitle(lang,lesson),teacher].filter(Boolean).join(' · ')}</Meta>
  </Stack>
}

export function statusLabel(ticket:Ticket,t:Family['t']) {
  const labels = {pending:t('قيد المراجعة','Pending review'),approved:ticket.kind==='support' ?
    t('تم الرد','Answered') : t('مقبول','Approved'),rejected:t('مرفوض','Declined'),cancelled:t('ملغى','Cancelled')}
  return labels[ticket.status]
}

export function Status({ticket}:{ticket:Ticket}) {
  const {t} = useLayout()
  return <Tag label={statusLabel(ticket,t)}
    tone={({pending:'amber',approved:'green',rejected:'red',cancelled:'gray'} as const)[ticket.status]}/>
}

export function Fact({title,value,latin=false}:{title:string;value:string;latin?:boolean}) {
  return <Stack gap={2}>
    <Meta>{title}</Meta>
    <Txt weight="medium" selectable style={latin ? {writingDirection:'ltr'} : undefined}>{value}</Txt>
  </Stack>
}

export function RequestFacts({item,heading=true}:{item:Proposal;heading?:boolean}) {
  const {lang,t} = useLayout()
  const {requestedDate,requestedTime,starts,duration,requestedEmail,siblingCode} = item
  return <Stack gap={10}>
    {heading && <Txt weight="bold" size={17} color={c.forest}>{actionName(t,item.changeType ?? item.kind)}</Txt>}
    {item.scheduleReason && <Fact title={t('سبب التغيير','Reason')} value={reasons(t)[item.scheduleReason]}/>}
    {item.requestedWeeks && <Fact title={t('عدد الأسابيع المقترحة','Proposed weeks')} value={String(item.requestedWeeks)}/>}
    {item.officeContact?<Fact title={t('سجّلت الإدارة اعتذار الأسرة عبر','Excuse recorded by the office via')} value={contactMethod(item.officeContact,t)}/>:
      !!item.message && <Txt natural selectable>{item.message}</Txt>}
    <BookingFacts item={item}/>
    {requestedEmail && <Fact title={t('بريد التواصل الجديد','New contact email')} value={requestedEmail} latin/>}
    {siblingCode && <Fact title={t('رمز الأخ أو الأخت','Sibling’s student code')} value={siblingCode} latin/>}
    {starts && (item.kind==='pause' || item.kind==='withdraw' ?
      !item.message.includes(fullDate(starts,lang)) && <Fact title={t('تاريخ التوقف المطلوب','Preferred stop date')} value={fullDate(starts,lang)}/> :
      <Fact title={t('بدءًا من','Starting from')} value={fullDate(starts,lang)}/> )}
    {!!duration && <Fact title={t('المدة المطلوبة','Requested length')} value={duration+t(' دقيقة',' min')}/>}
    {(requestedDate || requestedTime) && <Stack gap={3}>
      <Meta>{item.officeContact?t('موعد الحصة عند تسجيل العذر · القاهرة','Lesson when excused · Cairo'):item.changeType==='permanent' || item.changeType==='extra' || item.changeType==='duration' ?
        t('أول حلقة مقترحة · القاهرة','First proposed lesson · Cairo') : t('الموعد المقترح · القاهرة','Proposed time · Cairo')}</Meta>
      <Row gap={7}><Clock3 size={17} color={c.primary}/><Txt weight="bold" color={c.forest}>
        {[requestedDate && fullDate(requestedDate,lang),requestedTime && timeLabel(requestedTime,lang)].filter(Boolean).join(' · ')}
      </Txt></Row>
    </Stack>}
  </Stack>
}
