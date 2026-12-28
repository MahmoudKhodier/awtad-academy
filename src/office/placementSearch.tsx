import React, { useEffect, useState } from 'react'
import { dayLabel, plusDays, timeLabel, today } from '../core/time'
import { lessonClock } from '../core/lessonTime'
import { Button, Choice, Field, NoticeBox, Row, Stack, Txt, c } from '../ui'
import { Columns, DayInput, Filters, Hint, LessonRow, ListRow, Rows, Title, flex, join, lessonName, lessonWhen, staffName, type P } from './common'
import { digits, validDay } from './rules'
import { officeLessons } from './lookup'
import { findPlacements, scheduleOn, type OpeningSearch, type Proposal, type TeacherTimes, type TimeWindow } from './placement'

function WindowFields({p,label,value,change,week=false}:{
  p:P;label:string;value:TimeWindow;change:(value:TimeWindow)=>void;week?:boolean
}) {
  const {t,lang} = p
  const {date,from,to} = value
  const move = (days:number) => change({...value,date:plusDays(date,days)})
  const valid = validDay(date)
  return <Stack gap={8}>
    <Row wrap gap={6}>
      <Button compact variant="outline" disabled={!valid} onPress={() => move(week ? -7 : -1)}
        label={week ? t('الأسبوع السابق','Previous week') : t('السابق','Previous')}/>
      <Button compact variant="soft" label={t('اليوم','Today')} onPress={() => change({...value,date:today()})}/>
      <Button compact variant="outline" disabled={!valid} onPress={() => move(week ? 7 : 1)}
        label={week ? t('الأسبوع التالي','Next week') : t('التالي','Next')}/>
    </Row>
    <Columns width={210}>
      <DayInput t={t} label={join(label,valid && dayLabel(date,lang))} value={date} onChange={date => change({...value,date})}/>
      <Columns width={96}>
        <Field label={t('من الساعة','From')} value={from} placeholder="08:00" maxLength={5} style={{writingDirection:'ltr'}}
          accessibilityLabel={join(label,t('من الساعة','From'))} onChangeText={s => change({...value,from:digits(s)})}/>
        <Field label={t('إلى الساعة','Until')} value={to} placeholder="22:00" maxLength={5} style={{writingDirection:'ltr'}}
          accessibilityLabel={join(label,t('إلى الساعة','Until'))} onChangeText={s => change({...value,to:digits(s)})}/>
      </Columns>
    </Columns>
  </Stack>
}

// Include every lesson on the selected dates, regardless of teacher, status or search window.
export function CheckSchedule({p,dates,review=false}:{p:P;dates:string[];review?:boolean}) {
  const [show,setShow] = useState(false)
  const {t,data} = p
  const lessons = show ? scheduleOn(officeLessons(data,p.actor),dates) : []
  return <Stack gap={6}>
    <Row wrap>
      <Button compact variant="outline" label={show ? t('إخفاء الجدول','Hide schedule') : t('مراجعة الجدول الكامل','Check full schedule')}
        onPress={() => setShow(!show)}/>
    </Row>
    {show && <Stack gap={4}>
      <Hint>{join(t('كل الحصص الظاهرة لحسابك في هذه التواريخ','All lessons visible to your account on these dates'),lessons.length)}</Hint>
      <Rows p={p} items={lessons} limit={6} empty={t('لا تظهر لك حصص في هذه التواريخ','No visible lessons on these dates')}
        render={lesson => review ? <ListRow title={lessonName(p.lang,lesson)}
          detail={join(lessonWhen(p.lang,lesson),staffName(p,lesson.teacherId),lesson.duration+' '+t('دقيقة','min'),
            lesson.status==='cancelled' && t('ملغاة','Cancelled'))}/> : <LessonRow p={p} lesson={lesson}/>}/>
    </Stack>}
  </Stack>
}

function TeacherRow({p,row,choose}:{p:P;row:TeacherTimes;choose:(slots:Proposal[])=>void}) {
  const {t,lang} = p
  const [selected,setSelected] = useState<Record<string,string>>({})
  const [limit,setLimit] = useState(6)
  const picks = row.days.flatMap(({date,slots}) => slots.filter(s => s.time === selected[date]))
  const name = staffName(p,row.id)
  const action = picks.length > 1 ? t('مراجعة الحصص','Review lessons')+' ('+picks.length+')' : t('مراجعة الحصة','Review lesson')
  return <Stack gap={10} style={{borderTopColor:c.line,borderTopWidth:1,paddingVertical:14}}>
    <Txt size={18} weight="bold" color={c.forest}>{name}</Txt>
    {row.days.map(({date,slots}) => <Row wrap key={date} gap={6}>
      <Txt weight="medium" size={15} style={{flexBasis:185}}>{dayLabel(date,lang)}</Txt>
      <Row wrap gap={6} style={flex}>
        {slots.slice(0,limit).map(s => {
          const checked = selected[date] === s.time
          return <Choice key={s.id} label={timeLabel(s.time,lang)} selected={checked}
            onPress={() => setSelected({...selected,[date]:checked ? '' : s.time})}/>
        })}
        {slots.length > limit && <Button compact variant="text" label={t('مواعيد أخرى','More times')+' ('+(slots.length-limit)+')'}
          onPress={() => setLimit(limit+12)}/>}
      </Row>
    </Row>)}
    <Row wrap>
      <Button compact label={action} accessibilityLabel={join(action,name)} disabled={!picks.length}
        variant={picks.length ? 'primary' : 'outline'} onPress={() => choose(picks)}/>
    </Row>
  </Stack>
}

export function PlacementSearch({p,value,change,choose}:{
  p:P;value:OpeningSearch;change:(v:OpeningSearch)=>void;choose:(slots:Proposal[])=>void
}) {
  const {t,lang,go} = p
  const {first,second,days,mode,query,duration,gender} = value
  const [now,setNow] = useState(() => lessonClock())
  useEffect(() => {
    const timer = setInterval(() => setNow(lessonClock()),30000)
    return () => clearInterval(timer)
  },[])
  const {teachers,days:week,error} = findPlacements(p,value,now)
  const weekly = mode === 'week'
  const pair = mode === 'two'
  return <Stack gap={14}>
    <Row wrap>
      <Stack style={flex} gap={4}>
        <Title>{t('ابحث عن معلم وموعد','Find a teacher and time')}</Title>
        <Hint>{t('توقيت القاهرة · 24 ساعة','Cairo time · 24 hours')}</Hint>
      </Stack>
      <Button compact variant="outline" label={t('أوقات المعلمين','Teacher availability')} onPress={() => go('availability')}/>
    </Row>
    <Filters options={[[ 'one',t('يوم واحد','One day')],['two',t('يومان مع نفس المعلم','Same teacher on two days')],['week',t('خريطة الأسبوع','Week map')]] as const}
      value={mode} onChange={mode => change({...value,mode})}/>
    <Columns width={230}>
      <Field label={t('اسم المعلم','Teacher name')} value={query} onChangeText={query => change({...value,query})}/>
      <Field label={t('المدة بالدقائق','Minutes')} value={duration} maxLength={3} keyboardType="number-pad"
        onChangeText={s => change({...value,duration:digits(s)})}/>
      <Filters label={t('نوع المعلم','Teacher gender')} value={gender} onChange={gender => change({...value,gender})}
        options={[['',t('الكل','Any')],['male',t('معلم','Male')],['female',t('معلمة','Female')]] as const}/>
    </Columns>
    {!!gender && <Hint>{t('يشمل البحث النوع المعلن فقط. اختر «الكل» لتضمين من لم يحدّدوا النوع.',
      'Only declared matches are shown. Choose Any to include unspecified profiles.')}</Hint>}
    <Columns width={366}>
      <WindowFields p={p} label={weekly ? t('بداية الأسبوع','Week starting') : pair ? t('اليوم الأول','First day') : t('التاريخ','Date')}
        value={first} week={weekly} change={w => change({...value,first:w,days:w.date === first.date ? days : []})}/>
      {pair && <WindowFields p={p} label={t('اليوم الثاني','Second day')} value={second} change={second => change({...value,second})}/>}
    </Columns>
    {error ? <NoticeBox tone="error" text={error}/> : <>
      {weekly && <Stack gap={6}>
        <Hint>{t('العدد لكل يوم هو عدد المعلمين المتاحين. اختر أيامًا لعرض المشتركين بينها.','Counts show available teachers per day. Select days to find teachers free on all of them.')}</Hint>
        <Row wrap gap={6}>{week.map(({date,count}) => {
          const checked = days.includes(date)
          return <Choice key={date} label={join(dayLabel(date,lang),count)} selected={checked}
            onPress={() => change({...value,days:checked ? days.filter(d => d !== date) : [...days,date]})}/>
        })}</Row>
      </Stack>}
      <Stack gap={4}>
        <Title>{join(t('المعلمون المتاحون','Available teachers'),teachers.length)}</Title>
        <Hint>{t('نقترح المواعيد حسب التفرغ المنشور والحجوزات الظاهرة لك. تأكد من المعلم قبل الحفظ.',
          'Suggestions use published hours and bookings you can see. Confirm with the teacher before saving.')}</Hint>
      </Stack>
      <CheckSchedule p={p} dates={week.map(d => d.date)}/>
      {teachers.length > 0 && <Hint>{t('اختر وقتًا في يوم أو أكثر ثم راجع الحصص.','Choose a time on one or more days, then review.')}</Hint>}
      <Rows p={p} key={JSON.stringify(value)} items={teachers} limit={6}
        empty={t('لا يوجد معلم متاح بهذه الشروط. جرّب تواريخ أو أوقاتًا أخرى.','No teacher matches. Try other dates or times.')}
        render={row => <TeacherRow p={p} row={row} choose={choose}/>}/>
    </>}
  </Stack>
}
