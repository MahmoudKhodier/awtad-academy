import React from 'react'
import { CalendarDays, ChartColumn, ChevronLeft, ChevronRight, ClipboardCheck, ContactRound, Headset, Inbox, KeyRound, ListChecks,
  ReceiptText, ShieldCheck, UserRoundPlus, UsersRound, CalendarClock, BookOpen, type LucideIcon } from 'lucide-react-native'
import { clockAt, dayLabel, relativeDay } from '../core/time'
import type { ScreenProps } from '../core/types'
import { Button, Card, Empty, Row, Split, Stack, Tag, Tile, Touch, Txt, c, accents, type Accent, useLayout } from '../ui'
import { Hint, Missing, Rows, Title, activityName, flex, join, kindName, staffLabels, studentName, type P } from './common'
import { Enrollments } from './intake'
import { officeLessons } from './lookup'
import { pendingJobs, pendingReceipts } from './queue'
import { GroupCircles } from '../groups'
import { visibleTo as visibleGroupApplication } from '../groups/model'
import { StaffInsights } from '../insights'
import { Postponements } from '../postponements'
import { Workday } from '../ui/Workday'
import { useClock } from '../requests/shared'
import { stopDate } from '../requests/stops'
import { workFor } from './reports'
import { Requests } from './requests'
import { officeRole } from './rules'
import { CreateSession, LessonScreen, Schedule } from './schedule'
import { DaySummary, Oversight, Staff, StaffReport } from './staff'
import { Roster, StudentScreen } from './students'
import { Work } from './work'

const queueStyles = {
  registration:{icon:UserRoundPlus,accent:'people'},request:{icon:Inbox,accent:'lessons'},
  task:{icon:ListChecks,accent:'lessons'},overdue:{icon:CalendarClock,accent:'lessons'},
  report:{icon:ChartColumn,accent:'reports'},review:{icon:ClipboardCheck,accent:'reports'},
} satisfies Record<ReturnType<typeof pendingJobs>[number]['kind'],{icon:LucideIcon;accent:Accent}>

function QueueRow({title,detail,first,verb,open,icon:Icon,accent,status}:{
  title:string;detail:string;first?:string;verb:string;open:()=>void
  icon:LucideIcon;accent:Accent;status?:React.ReactNode
}) {
  const {ar,dir,width,fontScale} = useLayout()
  const stacked = width / Math.max(1,fontScale)<460
  const size = first ? 38 : 30
  const Arrow = ar?ChevronLeft:ChevronRight
  const tone = accents[accent]
  return <Stack gap={4} style={first?{backgroundColor:tone.soft,borderRadius:16,padding:12,marginBottom:6}:
    {borderTopWidth:1,borderTopColor:c.line,paddingVertical:10}}>
    <Row gap={stacked?6:16} wrap>
      <Row gap={8} style={{...flex,alignItems:'flex-start',flexBasis:stacked?'100%':196}}>
        <Stack style={{width:size,height:size,borderRadius:10,alignItems:'center',justifyContent:'center',backgroundColor:first?tone.solid:tone.soft}}>
          <Icon size={first?21:18} color={first?c.onSolid:tone.ink}/>
        </Stack>
        <Stack gap={1} style={{flex:1}}>
          {!!first && <Txt color={tone.ink} size={14} weight="bold">{first}</Txt>}
          <Txt natural size={first?19:16} weight="bold">{title}</Txt>
          <Txt size={14} color={first?tone.ink:c.muted}>{detail}</Txt>
          {status}
        </Stack>
      </Row>
      <Touch onPress={open} accessibilityLabel={verb} accessibilityHint={title}
        style={{flexDirection:dir,flexGrow:stacked?1:0,flexBasis:stacked?'100%':164,maxWidth:'100%',minHeight:44,gap:4,paddingHorizontal:10,
          alignItems:'center',justifyContent:'center',borderRadius:12,backgroundColor:first?tone.solid:c.white,
          borderColor:first?tone.solid:c.line,borderWidth:1}}
        hoverStyle={{backgroundColor:first?tone.ink:tone.soft}}>
        <Txt color={first?c.onSolid:tone.solid} size={first?16:14} weight="bold">{verb}</Txt>
        <Arrow color={first?c.onSolid:tone.solid} size={17}/>
      </Touch>
    </Row>
  </Stack>
}

function Today(p:P) {
  const {actor,lang,t,data,go} = p
  const {date:day} = useClock()
  const receipts = pendingReceipts(data,actor)
  const manager = actor.role === 'manager'
  const staffLabel = staffLabels(lang,data.people)
  const items = pendingJobs(data,actor,day)
  const {tasks,completed,report} = workFor(data,actor.id,day)
  const handled = data.tickets.filter(ticket => ticket.handledBy === actor.id && ticket.handledAt && clockAt(new Date(ticket.handledAt)).date === day).length
  const current = officeLessons(data,actor).filter(l => l.date === day && l.status === 'scheduled').length
  const requests = items.filter(item => item.kind === 'request').length
  const intake = items.filter(item => item.kind === 'registration').length
  const waiting = items.filter(item => item.kind === 'request' && item.date > day && stopDate(item.ticket)).length
  const actionCount = items.length - waiting
  const label = t('مراجعة الإيصالات','Receipt review')
  const receiptStatus = t('قيد المراجعة','Pending')+' · '+receipts
  const groupCount = data.entries.filter(e => visibleGroupApplication(actor, e, data) && e.fields.status === 'open').length
  const followUps = actionCount + receipts + groupCount
  function present(item:typeof items[number]) {
    switch (item.kind) {
      case 'task': return {title:item.work.title,detail:item.work.body,verb:t('فتح المهمة','Open task'),open:() => go('work',{id:item.work.id,sub:item.date})}
      case 'registration': return {title:item.registration.name,detail:join(item.registration.status === 'contacted' ? t('متابعة التسجيل','Registration follow-up') : t('تسجيل جديد','New application'),
        activityName(t,item.registration.activity),item.registration.activity==='online'?undefined:item.registration.branch),verb:t('مراجعة التسجيل','Review application'),open:() => go('enrollments',{id:item.registration.id,sub:'today'})}
      case 'request': return {title:join(kindName(t,item.ticket.kind),studentName(p,item.ticket.studentId)),detail:item.ticket.message.slice(0,86),
        verb:t('مراجعة الطلب','Review request'),open:() => go('requests',{id:item.ticket.id})}
      case 'overdue': return {title:staffLabel(item.person),detail:item.work.title,
        verb:t('مراجعة المهمة','Review task'),open:() => go('staffReport',{id:item.person.id,sub:'task:'+item.work.id})}
      case 'report': return {title:manager ? staffLabel(item.person) : t('تقرير متأخر','Late report'),detail:t('لم يُسجّل التقرير اليومي','Daily report missing'),
        verb:manager ? t('مراجعة اليوم','Review day') : t('كتابة التقرير','Write report'),
        open:() => manager ? go('staffReport',{id:item.person.id,sub:item.date}) : go('work',{sub:'report:'+item.date})}
      case 'review': return {title:staffLabel(item.person),detail:t('تقارير طلاب غير منشورة','Unpublished student reports')+' · '+item.missing,
        verb:t('مراجعة الحصص','Review lessons'),open:() => go('staffReport',{id:item.person.id,sub:item.date})}
    }
  }
  const stacked = useLayout().width<840
  const openReceipts=() => go('payments',{sub:'pending'})
  const reports = t('التقارير الدورية','Periodic reports')
  const groups = t('الحلقات الجماعية','Group circles') + (groupCount ? ' · ' + groupCount : '')
  const openReports=() => go('work',{sub:'insights'})
  const openGroups=() => go('enrollments',{sub:'groups'})
  return <Split gap={16} ratio={1.58} at={840}>
    <Stack>
      <Card gap={0} style={{padding:0,overflow:'hidden'}}>
        <Workday date={join(dayLabel(day,lang),actor.branchScope)} icon={manager?ShieldCheck:Headset}
          role={manager?'manager':'coordinator'} roleLabel={manager?t('المدير','Manager'):t('الإداري','Coordinator')}
          title={manager ? t('متابعة الإدارة','Management follow-up') : t('أعمال اليوم','Today’s work')}>
          <Tag tone={followUps ? 'amber' : 'green'} label={followUps ? followUps+' '+t('للمتابعة','open') : t('تمّت المتابعة','All clear')}/>
        </Workday>
        <Stack gap={6} style={{padding:14}}>
          {receipts>0 && <Tile icon={ReceiptText} title={label} detail={receiptStatus} accessibilityLabel={join(label,receiptStatus)}
            onPress={openReceipts} accent="money" style={{paddingVertical:3,minHeight:50}}/>}
          {items.length ? <Rows p={p} items={items} limit={5} remember={day} empty={t('لا توجد مهام','No tasks')} render={(item,i) => {
            const job = present(item)
            const dated = item.kind === 'request' && stopDate(item.ticket)
            return <QueueRow {...job} {...queueStyles[item.kind]}
              detail={dated ? join(t('التوقف المطلوب','Preferred stop'),dayLabel(item.date,lang)) : join(relativeDay(item.date,lang,day),job.detail)}
              first={i===0 && actionCount>0 ? t('ابدأ هنا','Start here') : undefined}
              status={dated ? <Tag tone={item.date>day?'gray':'amber'} label={item.date>day?t('بانتظار الموعد','Upcoming'):item.date===day?t('حان الموعد','Due today'):t('متأخر','Overdue')}/> :
                (item.kind === 'task' || item.kind === 'overdue') && item.date < day && <Tag tone="red" label={t('متأخرة','Overdue')}/>}/>
          }}/> : !receipts && !groupCount && <Empty title={t('لا توجد متابعة معلّقة','You’re caught up')}
            action={<Button label={manager ? t('مراجعة الفريق','Review team') : !report ? t('كتابة التقرير','Write report') : t('عرض الجدول','View schedule')}
              onPress={() => manager ? go('oversight') : !report ? go('work',{sub:'report:'+day}) : go('schedule')}/>}/>}
          {groupCount>0 && <Tile icon={BookOpen} accent="people" title={groups}
            detail={t('طلبات بانتظار المتابعة','Applications awaiting review')} onPress={openGroups} style={{minHeight:50,paddingVertical:3}}/>}
          <Row wrap gap={8} style={{borderTopWidth:1,borderTopColor:c.line,paddingTop:10,justifyContent:'space-between'}}>
            {!receipts && <Button compact variant="text" accent="services" icon={ReceiptText} label={join(label,receiptStatus)}
              onPress={openReceipts}/>}
            <Hint>{join(!!tasks.length && t('مهامي المكتملة','My tasks done')+' '+completed+t(' من ',' / ')+tasks.length,
              t('طلبات راجعتها اليوم','Requests I reviewed today')+' '+handled)}</Hint>
          </Row>
        </Stack>
      </Card>
      {manager && <DaySummary p={p} date={day}/>}
      {stacked && <Row wrap gap={8} style={{alignItems:'stretch'}}>
        <Button icon={ChartColumn} label={reports} variant="soft" compact accent="reports" style={{flexGrow:1,flexBasis:128}} onPress={openReports}/>
        {!groupCount && <Button icon={BookOpen} label={groups} variant="soft" compact accent="people" style={{flexGrow:1,flexBasis:128}} onPress={openGroups}/>}
      </Row>}
    </Stack>
    <Stack gap={14}>
      <Card gap={2}>
        <Title>{manager ? t('إدارة الفريق','Manage team') : t('مكتبي','My desk')}</Title>
        {manager && <Tile icon={ClipboardCheck} accent="reports" title={t('متابعة الفريق','Team follow-up')} onPress={() => go('oversight')}/>}
        {manager && <Tile icon={UsersRound} accent="people" title={t('الموظفون','Staff')} onPress={() => go('staff')}/>}
        {manager && <Tile icon={KeyRound} accent="people" title={t('الحسابات والدعوات','Accounts and invitations')} detail={t('أضف الأسر والفريق أو ارفع ملف Excel','Add families and staff, or upload Excel')} onPress={() => go('staff',{sub:'accounts'})}/>}
        <Tile icon={ListChecks} accent="lessons" title={t('المهام والتقرير','Tasks and report')} detail={report ? t('تم تسجيل التقرير','Report submitted') : t('لم يُسجّل تقرير اليوم','Today’s report is due')} onPress={() => go('work')}/>
        {!stacked && <Tile icon={ChartColumn} accent="reports" title={reports} onPress={openReports}/>}
      </Card>
      <Card gap={2}>
        <Title>{t('الأسر والحلقات','Families and classes')}</Title>
        <Tile icon={Inbox} accent="lessons" title={t('طلبات الأسر','Family requests')} badge={String(requests)} onPress={() => go('requests')}/>
        <Tile icon={UserRoundPlus} accent="people" title={t('طلبات الالتحاق','Registrations')} badge={String(intake)} onPress={() => go('enrollments')}/>
        {!stacked && !groupCount && <Tile icon={BookOpen} accent="people" title={groups} onPress={openGroups}/>}
        <Tile icon={CalendarDays} accent="lessons" title={t('جدول الحصص','Schedule')} detail={current+' '+t('مجدولة اليوم','scheduled today')} onPress={() => go('schedule')}/>
        <Tile icon={CalendarClock} accent="lessons" title={t('التأجيلات والتعويض','Postponements & makeups')} onPress={() => go('requests',{sub:'postponements'})}/>
        <Tile icon={ContactRound} accent="people" title={t('ملفات الطلاب','Student records')} onPress={() => go('roster')}/>
      </Card>
    </Stack>
  </Split>
}

const routes = {
  today:Today, work:Work, requests:Requests, enrollments:Enrollments, oversight:Oversight, staff:Staff, staffReport:StaffReport,
  roster:Roster, student:StudentScreen, schedule:Schedule, createSession:CreateSession, lesson:LessonScreen,
}

export function OfficeScreen(p:ScreenProps) {
  const {actor,data,route} = p
  const person = data.people.find(s => s.id === actor.id)
  if (!officeRole(actor) || !person?.active || person.role !== actor.role ||
      (actor.role !== 'manager' && ['oversight','staff','staffReport'].includes(route.name)) ||
      !Object.prototype.hasOwnProperty.call(routes,route.name)) return <Missing p={p}/>
  if (route.name === 'enrollments' && route.sub === 'groups') return <GroupCircles {...p}/>
  if (route.name === 'work' && route.sub === 'insights') return <StaffInsights {...p}/>
  if (route.name === 'requests' && route.sub === 'postponements') return <Postponements {...p}/>
  const Screen = routes[route.name as keyof typeof routes]
  return <Screen key={JSON.stringify([p.demo,actor.role,actor.id,actor.branchScope,route.name,route.id,route.sub,route.activity])} {...p}/>
}
