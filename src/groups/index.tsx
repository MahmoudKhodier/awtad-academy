import React, { useMemo, useState } from 'react'
import { CalendarDays, ClipboardPenLine, UserRoundPlus, UsersRound } from 'lucide-react-native'
import type { ScreenProps, T } from '../core/types'
import { clockAt, fullDate, timeLabel } from '../core/time'
import { Hint, Missing, Rows, activityName, flex, join, lessonName, matches, personName, staffName } from '../office/common'
import { useClock } from '../requests/shared'
import { Button, Card, Choice, Field, Row, Stack, Txt, accents, c, useLayout } from '../ui'
import { activeCircles, type Circle } from './circles'
import { availableStudents, branches, findApplicants, isOffice, maskedPhone, visibleTo, type Applicant, type Reading, type Status } from './model'
import { ApplicantEditor } from './ApplicantEditor'

type Tab = Status | 'circles'
const rule = () => ({borderTopWidth:1,borderTopColor:c.line,paddingVertical:12})
const reading = (t:T,value:Reading) => ({
  yes:t('يقرأ من المصحف','Reads the Quran'),
  no:t('يحتاج مساعدة في القراءة','Needs reading help'),
  unknown:t('القراءة غير محددة','Reading not assessed'),
})[value]

function ApplicationRow({p,item,edit}:{p:ScreenProps;item:Applicant;edit:()=>void}) {
  const {t,lang} = p
  const f = item.fields
  const date = clockAt(new Date(f.status === 'open' ? item.createdAt : item.updatedAt ?? item.createdAt)).date
  const label = t('تعديل','Edit')
  return <Row wrap style={rule()}>
    <Stack gap={2} style={{...flex,flexBasis:180}}>
      <Txt size={17} weight="bold">{f.name}</Txt>
      <Hint>{join(f.branch, t('السن ','Age ')+f.age)}</Hint>
      <Row wrap gap={8}>
        <Txt size={14} style={{writingDirection:'ltr'}} color={c.muted}>{maskedPhone(f.phone)}</Txt>
        <Hint>{fullDate(date,lang)}</Hint>
      </Row>
    </Stack>
    <Stack gap={2} style={{...flex,flexBasis:160}}>
      <Txt weight="medium" size={15} color={accents.quran.ink}>{f.point}</Txt>
      <Hint>{reading(t,f.reading)}</Hint>
    </Stack>
    <Button testID="group-edit" compact variant="outline" icon={ClipboardPenLine} label={label} onPress={edit}
      accessibilityLabel={join(label,f.name,f.branch,maskedPhone(f.phone))}/>
  </Row>
}

function CircleRow({p,item}:{p:ScreenProps;item:Circle}) {
  const {t,lang,go} = p
  const {next,students,count,running} = item
  const title = lessonName(lang,next)
  const branches = [...new Set(students.map(s => s.branch).filter(Boolean))].join(t('، ',', '))
  const when = join(fullDate(next.date,lang),timeLabel(next.time,lang))
  const label = t('فتح الحصة','Open lesson')
  return <Row wrap style={rule()}>
    <Stack gap={3} style={{...flex,flexBasis:208}}>
      <Txt weight="bold" size={17}>{title}</Txt>
      <Hint>{join(staffName(p,next.teacherId),activityName(t,next.activity),branches)}</Hint>
      <Hint>{join(t('الطلاب ','Students ')+students.length, students.slice(0,2).map(s => personName(lang,s)).join(t('، ',', ')),
        students.length > 2 && '+'+(students.length-2))}</Hint>
    </Stack>
    <Stack gap={2} style={{...flex,flexBasis:170}}>
      <Row gap={6}>
        <CalendarDays size={18} color={accents.lessons.solid}/>
        <Txt weight="medium" size={15} color={accents.lessons.ink}>{when}</Txt>
      </Row>
      <Hint>{join(running && t('جارية الآن','In progress'),t('الحصص المجدولة ','Scheduled lessons ')+count)}</Hint>
    </Stack>
    <Button testID="group-lesson" compact variant="outline" accent="lessons" label={label} onPress={() => go('lesson',{id:next.id})}
      accessibilityLabel={join(label,title,when,staffName(p,next.teacherId))}/>
  </Row>
}

function Board(p:ScreenProps) {
  const {actor,data,t,go} = p
  const {compact} = useLayout()
  const now = useClock()
  const [tab,setTab] = useState<Tab>('open')
  const [q,setQ] = useState('')
  const [lessonQuery,setLessonQuery] = useState('')
  const [edit,setEdit] = useState<{item?:Applicant}>()
  const items = useMemo(() => data.entries.filter((e):e is Applicant => visibleTo(actor,e,data)),[actor,data])
  const students = useMemo(() => availableStudents(actor,data),[actor,data])
  const circles = useMemo(() => activeCircles(actor,data,now),[actor,data,now])
  const open = items.filter(e => e.fields.status === 'open').length
  const active = tab === 'circles'
  const applicants = active ? [] : findApplicants(items,tab,q,students)
  const schedule = active ? circles.filter(({next,students}) => matches(lessonQuery,next.title,next.titleEn,
    staffName(p,next.teacherId),activityName(t,next.activity),...students.flatMap(s => [s.name,s.nameEn,s.branch]))) : []
  const options:[Tab,string,number][] = [
    ['open',t('للمتابعة','Open'),open],
    ['archived',t('الأرشيف','Archive'),items.length-open],
    ['circles',t('الحلقات النشطة','Active groups'),circles.length],
  ]
  function openFirst() {
    if (active && schedule.length) go('lesson',{id:schedule[0].next.id})
    if (!active && applicants.length) setEdit({item:applicants[0]})
  }
  return <Card gap={14} testID="group-circles">
    <Row wrap style={{justifyContent:'space-between'}}>
      <Row style={{...flex,flexBasis:204}}>
        <Stack style={{backgroundColor:accents.people.soft,borderRadius:14,padding:11}}>
          <UsersRound size={24} color={accents.people.ink}/>
        </Stack>
        <Stack gap={0} style={{flex:1}}>
          <Txt heading weight="bold" size={20}>{t('الحلقات الجماعية','Group circles')}</Txt>
          <Hint>{actor.branchScope ? join(t('الفرع','Branch'),actor.branchScope) : t('كل الفروع','All branches')}</Hint>
        </Stack>
      </Row>
      <Button testID="group-add" icon={UserRoundPlus} label={t('إضافة طلب','Add application')} onPress={() => setEdit({})}
        style={compact ? {width:'100%'} : undefined}/>
    </Row>
    <Row wrap gap={6} style={{alignItems:'stretch'}}>
      {options.map(([id,label,n]) => <Choice key={id} selected={tab === id} label={label+' ('+n+')'}
        accent={id === 'circles' ? 'lessons' : 'people'} onPress={() => setTab(id)}
        style={{flexGrow:1,flexBasis:id === 'circles' ? 152 : 106,paddingHorizontal:8}}/>)}
    </Row>
    <Field testID="group-query" label={active ? t('ابحث بالحلقة أو المعلّم أو الطالب أو الفرع','Find a group, teacher, student or branch') :
      t('ابحث بالاسم أو الهاتف أو الفرع أو موضع الحفظ','Search by name, phone, branch or memorization point')}
      value={active ? lessonQuery : q} onChangeText={active ? setLessonQuery : setQ} onSubmitEditing={openFirst}
      returnKeyType="search" autoCorrect={false} autoCapitalize="none" maxLength={160}/>
    {active ? <>
      <Hint>{t('حلقات القرآن الجارية والقادمة في الجدول بتوقيت القاهرة.','Current and upcoming Quran groups in the schedule, in Cairo time.')}</Hint>
      <Rows key="circles" p={p} items={schedule} render={item => <CircleRow p={p} item={item}/>}
        empty={lessonQuery.trim() ? t('لا توجد حلقات مطابقة','No matching groups') : t('لا توجد حلقات جماعية مجدولة','No group lessons scheduled')}/>
    </> : <Rows key={tab} p={p} items={applicants}
      empty={q.trim() ? t('لا توجد طلبات مطابقة','No matching applications') : tab === 'open' ?
        t('لا توجد طلبات للمتابعة','No applications to follow up') : t('الأرشيف فارغ','The archive is empty')}
      render={item => <ApplicationRow p={p} item={item} edit={() => setEdit({item})}/>}/>}
    {edit && (!edit.item || items.some(item => item.id === edit.item?.id)) && <ApplicantEditor p={p} initial={edit.item}
      branches={branches(actor,data,items)} students={students} close={() => setEdit(undefined)}
      saved={status => {setEdit(undefined);setTab(status);setQ('')}}/>}
  </Card>
}

export function GroupCircles(p:ScreenProps) {
  if (!isOffice(p.actor,p.data)) return <Missing p={p}/>
  return <Board key={JSON.stringify([p.demo,p.actor.role,p.actor.id,p.actor.branchScope])} {...p}/>
}
