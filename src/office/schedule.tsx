import React, { useState } from 'react'
import { CalendarPlus } from 'lucide-react-native'
import type { Lesson } from '../core/types'
import { dayLabel, fullDate, plusDays, timeLabel, today, uid } from '../core/time'
import { lessonStart } from '../core/lessonTime'
import { Button, Card, Choice, Field, NoticeBox, Row, Stack, Tag, Txt } from '../ui'
import { ActivityInput, Columns, DayInput, DayPicker, Facts, Filters, Hint, LessonRow, ListRow, Missing, Rows, TeacherInput,
  TimeChoices, TimeInput, Title, activityName, attendanceName, flex, join, lessonName, lessonWhen, listState, matches, personName, staffName,
  stale, studentName, useSave, type P } from './common'
import { byTime, digits, lessonLocked, scheduleChanges, validDay, validTime, weeklyLessons } from './rules'
import { SeasonPlanner } from './SeasonPlanner'
import { seasonDescription } from './season'
import { OfficeExcuseAction } from './OfficeExcuseAction'
import { openings } from './availability'
import { facultyOpening, initialSearch, officeCalendar, placementChanges, sameTime, scheduleOn, type OpeningSearch, type Proposal } from './placement'
import { guardianNames, officeLessons, officeStudents, studentLookup, studentMatches } from './lookup'
import { CheckSchedule, PlacementSearch } from './placementSearch'

function LessonForm({p,existing,picks=[],close,saved}:{p:P;existing?:Lesson;picks?:Proposal[];close?:()=>void;saved?:(ids:string[])=>void}) {
  const {data,lang,t,route} = p
  const slot = picks[0]
  const multiple = picks.length > 1
  const roster = officeStudents(data,p.actor)
  const student = !slot ? roster.find(s => s.id === route.id && route.name === 'createSession') : undefined
  const [base] = useState(existing)
  const [draft,setDraft] = useState<Lesson>(() => existing || {
    id:'',date:slot?.date || (route.sub && validDay(route.sub) ? route.sub : today()),time:slot?.time || '17:00',
    title:'',titleEn:'',status:'scheduled',activity:student?.activity || route.activity || 'online',
    duration:slot?.duration || 30,teacherId:slot?.teacherId || student?.teacherId || '',studentIds:student ? [student.id] : [],
  })
  const [duration,setDuration] = useState(String(draft.duration))
  const [query,setQuery] = useState('')
  const [count,setCount] = useState('1')
  const [confirmed,setConfirmed] = useState(false)
  const {apply,busy,issue,clear} = useSave(p)
  const update = (patch:Partial<Lesson>) => { clear(); setConfirmed(false); setDraft({...draft,...patch}) }
  const guardians = guardianNames(p)
  const {items:students,target,conflict} = studentLookup(roster.filter(s =>
    s.teacherId === draft.teacherId && studentMatches(s,query,guardians.get(s.id))),query,roster)
  const now = Date.now()
  const free = !multiple && draft.teacherId ? openings(officeCalendar(data,now),draft.date,Number(duration),draft.teacherId,undefined,undefined,base?.id)
    .filter(s => lessonStart(s)>now) : []
  const selected = draft.studentIds
  const changingGroup = !!base && (base.studentIds.length > 1 || selected.length > 1)
  const weekly = !base && Number(count) > 1
  const validCount = /^\d+$/.test(count) && Number(count) >= 1 && Number(count) <= 52
  const validSlot = validDay(draft.date) && validTime(draft.time) && Number.isFinite(lessonStart(draft))
  const review = changingGroup || weekly || !!slot
  const dates = multiple ? picks.map(s => s.date) : weekly && validCount && validDay(draft.date)
    ? Array.from({length:Number(count)},(_,i) => plusDays(draft.date,i*7)) : [draft.date]
  const profiles = new Map(roster.map(s=>[s.id,s]))
  const invalid = selected.some(id => profiles.get(id)?.teacherId!==draft.teacherId)
  const names = selected.map(id => {
    const s = profiles.get(id)
    return {id,name:join(personName(lang,s),s?.code)}
  })
  function toggleStudent(id:string) {
    update({studentIds:selected.includes(id) ? selected.filter(x => x !== id) : [...selected,id]})
  }
  function submit() {
    if (invalid || (review && !confirmed)) return
    const lesson = {...draft,title:draft.title.trim(),titleEn:draft.titleEn.trim(),duration:/^\d+$/.test(duration) ? Number(duration) : NaN}
    const occurrences = validCount ? Number(count) : NaN
    const newId = () => uid('lesson')
    const result = base ? (stale(t,base,existing) || scheduleChanges(p,[lesson]))
      : slot ? placementChanges(p,lesson,picks,occurrences,confirmed,newId)
      : weeklyLessons(p,lesson,occurrences,newId)
    return apply(result,t('تم حفظ الجدول','Schedule saved'),() => {
      if (saved && Array.isArray(result)) saved(result.map(change => change.record.id))
      else close?.()
      p.scrollTop?.()
    })
  }
  return <Stack>
    <Card>
      <Title>{t('١. الحصة والمعلم','1. Lesson and teacher')}</Title>
      <Columns>
        <Field label={t('عنوان الحصة','Lesson title')} maxLength={160} value={draft.title} onChangeText={title => update({title})}/>
        <Field label={t('العنوان بالإنجليزية (اختياري)','English title (optional)')} maxLength={200} value={draft.titleEn} onChangeText={titleEn => update({titleEn})}/>
      </Columns>
      <ActivityInput t={t} value={draft.activity} onChange={activity => update({activity})}/>
      {multiple ? <Txt weight="bold">{join(t('المعلم','Teacher'),staffName(p,draft.teacherId))}</Txt> :
      <TeacherInput p={p} value={draft.teacherId} onChange={teacherId => {
        if (teacherId !== draft.teacherId) { update({teacherId,meetingId:'',meetingUrl:'',browserUrl:''});setQuery('') }
      }}/>}
    </Card>
    <Card>
      <Title>{t('٢. اختر طلاب المعلم','2. Select the teacher’s students')} · {selected.length}</Title>
      {!!selected.length && <Row wrap>{names.map(({id,name}) => <Choice key={id} selected label={name} onPress={() => toggleStudent(id)}/>)}</Row>}
      {invalid && <NoticeBox tone="error" text={t('بعض الطلاب غير متاحين مع هذا المعلم. أزل أسماءهم أو ارجع إلى معلمهم.', 'Some participants are unavailable with this teacher. Deselect them or restore their teacher.')}/>}
      {!!draft.teacherId && <Field label={t('ابحث باسم الطالب أو رمزه','Find a student by name or code')} value={query} onChangeText={setQuery}
        placeholder={t('أو ولي الأمر أو الهاتف','Or guardian or phone')} returnKeyType="done" autoCorrect={false} autoCapitalize="none"
        onSubmitEditing={() => { if (target && !selected.includes(target.id)) toggleStudent(target.id) }}/>}
      {!!query && <Button compact variant="text" label={t('مسح البحث','Clear search')} onPress={()=>setQuery('')}/>}
      {!!query.trim() && !target && (students.length>1 || conflict) &&
        <Hint>{t('راجع رمز الطالب والمعلم ثم اختر الطالب من القائمة.','Check the student code and teacher, then choose from the list.')}</Hint>}
      <Rows key={JSON.stringify([draft.teacherId,query])} p={p} items={students} limit={6} empty={!draft.teacherId ? t('اختر المعلم أولاً','Choose a teacher first') : t('لا يوجد طلاب مطابقون','No matching students')}
        render={s => <ListRow title={personName(lang,s)} detail={join(s.code,s.branch,s.level)}
          action={<Choice selected={selected.includes(s.id)} label={selected.includes(s.id) ? t('إزالة','Remove') : t('إضافة','Add')} onPress={() => toggleStudent(s.id)}/>}/>}/>
    </Card>
    <Card>
      <Title>{t('٣. الموعد والمكان','3. Time and place')}</Title>
      {!multiple && <Columns width={194}>
        <DayInput t={t} label={t('تاريخ الحصة','Lesson date')} value={draft.date} onChange={date => update({date})}/>
        <TimeInput t={t} value={draft.time} onChange={time => update({time})}/>
        <Field label={t('المدة بالدقائق','Minutes')} keyboardType="number-pad" maxLength={3} value={duration} onChangeText={v => {setDuration(digits(v));update({})}}/>
      </Columns>}
      {!multiple && !!draft.teacherId && <Stack gap={6}>
        <Hint>{free.length ? t('مواعيد متاحة لهذا المعلم','Available times for this teacher') :
          t('لم نجد وقتًا متاحًا منشورًا. تأكّد من المعلم قبل الحفظ.', 'No published openings found. Check with the teacher before saving.')}</Hint>
        {!!free.length && <TimeChoices p={p} slots={free} value={draft.time} onChange={time=>update({time})}/>}
      </Stack>}
      {!base && !multiple && <Columns>
        <Field label={t('عدد الحصص الأسبوعية (1 لحصة واحدة)','Weekly occurrences (1 for a single lesson)')} value={count}
          keyboardType="number-pad" maxLength={2} onChangeText={v => {setCount(digits(v));update({})}}/>
        {weekly && validCount && validDay(draft.date) && <Hint>{t('آخر حصة','Last lesson')+' · '+dayLabel(plusDays(draft.date,(Number(count)-1)*7),lang)}</Hint>}
      </Columns>}
      <Columns>
        <Field label={t('المكان أو القاعة','Venue or room')} value={draft.location || ''} maxLength={500} onChangeText={location => update({location})}/>
        <Field label={t('رابط اللقاء','Meeting link')} value={draft.meetingUrl || ''} maxLength={2048} autoCapitalize="none" keyboardType="url" onChangeText={meetingUrl => update({meetingUrl})}/>
        <Field label={t('رقم الاجتماع','Meeting ID')} value={draft.meetingId || ''} maxLength={100} onChangeText={meetingId => update({meetingId})}/>
        <Field label={t('رابط المتصفح (اختياري)','Browser link (optional)')} value={draft.browserUrl || ''} maxLength={2048} autoCapitalize="none" keyboardType="url" onChangeText={browserUrl => update({browserUrl})}/>
      </Columns>
      <Field multiline label={t('ملاحظات الحصة','Lesson notes')} value={draft.note || ''} maxLength={4000} onChangeText={note => update({note})}/>
      {review && <Stack gap={8}>
        <Title>{join(t('مراجعة الحجز','Review booking'),staffName(p,draft.teacherId))}</Title>
        <Hint>{join(t('بتوقيت القاهرة','Cairo time'),duration+' '+t('دقيقة','min'),t('الطلاب','Students')+' '+selected.length)}</Hint>
        {!!names.length && <Txt>{names.map(n=>n.name).join(t('،  ', ',  '))}</Txt>}
        {validSlot && validCount ? <>
          <Rows p={p} items={dates.map((date,i)=>({id:date,time:multiple?picks[i].time:draft.time}))} limit={6} empty=""
            render={s => <Txt weight="medium">{join(fullDate(s.id,lang),timeLabel(s.time,lang))}</Txt>}/>
          <CheckSchedule p={p} dates={dates} review/>
        </> : <NoticeBox tone="error" text={!validCount ? t('اختر من حصة واحدة إلى 52 حصة.', 'Choose 1 to 52 lessons.') :
          t('راجع التاريخ والوقت بتوقيت القاهرة.','Check the date and time in Cairo.')}/>}
        {slot && <>
          {!sameTime(slot,{...draft,duration:Number(duration)}) &&
            <NoticeBox text={t('عدّلت الموعد المقترح أو المعلم. تأكد من الاتفاق مباشرةً مع المعلم.',
              'You changed the proposed time or teacher. Confirm the new arrangement directly with the teacher.')}/>}
          {multiple && <Hint>{t('ستُحفظ حصة مستقلة لكل تاريخ بنفس الطلاب والتفاصيل.','Each date gets a separate lesson with the same students and details.')}</Hint>}
        </>}
        {(changingGroup || weekly) && <NoticeBox text={changingGroup ? t('التعديل يشمل طلاب هذه الحصة فقط ولا يغيّر الأسابيع الأخرى.', 'This edit affects everyone in this lesson only. Other weeks stay unchanged.') :
          t('سيُحجز نفس الموعد للطلاب المحددين كل أسبوع. يمكن تعديل كل حصة على حدة.', 'Each week will have the same participants and time. Each lesson can be edited separately.')}/>}
        <Choice selected={confirmed} disabled={!validSlot || !validCount} label={t('راجعت الطلاب والمواعيد','I checked students and dates')} onPress={() => setConfirmed(!confirmed)}/>
      </Stack>}
      {issue}
      <Row wrap>
        <Button disabled={busy || invalid || (review && !confirmed)} label={weekly || multiple ? t('حفظ الحصص','Save lessons')+' ('+(multiple ? picks.length : count)+')' : t('حفظ الحصة','Save lesson')} onPress={submit}/>
        <Button variant="outline" disabled={busy} label={t('إلغاء','Cancel')} onPress={close || p.back}/>
      </Row>
    </Card>
  </Stack>
}

function SavedLessons({p,ids,close}:{p:P;ids:string[];close?:()=>void}) {
  const {t,data} = p
  const saved = new Set(ids)
  const lessons = officeLessons(data,p.actor).filter(l => saved.has(l.id)).sort(byTime)
  return <Card>
    <Title>{join(t('تم حفظ الجدول','Schedule saved'),ids.length)}</Title>
    <Rows p={p} items={lessons} limit={6} empty={t('الحصص غير متاحة حاليًا. راجع الجدول.','Lessons are currently unavailable. Check the schedule.')}
      render={lesson=><LessonRow p={p} lesson={lesson}/>}/>
    <Button variant="outline" label={close ? t('العودة للمواعيد المتاحة','Back to openings') : t('رجوع','Back')} onPress={close || p.back}/>
  </Card>
}

const useCreated = listState<{ids:string[]}>()
export function CreateSession(p:P) {
  const {data,route,t}=p
  const [{ids},change] = useCreated(p,()=>({ids:[]}))
  // The shell keys this screen by route. Keep the original proposal across snapshot refreshes.
  const [picks] = useState(() => {
    if (!route.id || (data.students.some(s => s.id === route.id) && !data.entries.some(e => e.kind === 'slot' && e.id === route.id))) return []
    const slot = facultyOpening(p,route.id,route.sub || '')
    return slot ? [slot] : undefined
  })
  if (ids.length) return <SavedLessons p={p} ids={ids}/>
  if (route.id && picks?.length===0 && !officeStudents(data,p.actor).some(s=>s.id===route.id)) return <Missing p={p}/>
  return picks ? <LessonForm p={p} picks={picks} saved={ids=>change({ids})}/> : <Card>
    <NoticeBox tone="error" text={t('هذا الموعد لم يعد متاحًا. اختر موعدًا آخر.','This slot is no longer available. Choose another.')}/>
    <Button variant="outline" label={t('المواعيد المتاحة','Find openings')} onPress={() => p.go('schedule',{sub:'open'})}/>
  </Card>
}

const useSchedule = listState<{mode:'day'|'week'|'open';query:string;search:OpeningSearch;ids:string[]}>()
export function Schedule(p:P) {
  const {t,lang,data,route,go} = p
  const [{mode,query,search,ids},change] = useSchedule(p,() => ({
    search:initialSearch(route.sub && validDay(route.sub) ? route.sub : today()),
    mode:route.sub==='open' ? 'open' : 'day',query:'',ids:[],
  }))
  const date = search.first.date
  const [picks,setPicks] = useState<Proposal[]>([])
  if (route.sub==='season' && p.actor.role==='manager')return <SeasonPlanner {...p}/>
  const reset = () => {setPicks([]);change({ids:[]});p.scrollTop?.()}
  if (ids.length) return <SavedLessons p={p} ids={ids} close={reset}/>
  if (picks.length) return <LessonForm p={p} picks={picks} close={reset} saved={ids=>change({ids})}/>
  const end = mode === 'week' && validDay(date) ? plusDays(date,6) : date
  const dates = mode==='open' || !validDay(date) ? [] : Array.from({length:mode==='week'?7:1},(_,i)=>plusDays(date,i))
  const people = new Map(data.people.map(person=>[person.id,person]))
  const students = new Map(data.students.map(s=>[s.id,s]))
  const items = dates.length ? scheduleOn(officeLessons(data,p.actor),dates).filter(l => {
    if (!query.trim()) return true
    const teacher = people.get(l.teacherId)
    return matches(query,l.title,l.titleEn,l.location,teacher?.name,teacher?.nameEn,...l.studentIds.flatMap(id => {
      const s = students.get(id)
      return [s?.name,s?.nameEn,s?.code]
    }))
  }) : []
  return <Card>
    <Row wrap><Stack style={flex}><Title>{t('جدول الحصص','Lesson schedule')}</Title></Stack>
      {p.actor.role==='manager' && <Button compact variant="outline" label={t('رمضان والعيدان','Ramadan and Eid')}
        onPress={()=>go('schedule',{sub:'season',id:validDay(date)?date:undefined})}/>}
      <Button icon={CalendarPlus} label={t('إضافة حصة','Add lesson')} disabled={!validDay(date)} onPress={() => go('createSession',{sub:date})}/></Row>
    <Filters options={[[ 'day',t('يوم','Day')],['week',t('سبعة أيام','Seven days')],['open',t('المواعيد المتاحة','Find openings')]] as const}
      value={mode} onChange={mode=>change({mode})}/>
    {mode === 'open' ? <PlacementSearch p={p} value={search} change={search=>change({search})} choose={slots=>{setPicks(slots);p.scrollTop?.()}}/> : <>
      <Columns>
        <DayPicker t={t} lang={lang} value={date} onChange={date => change({search:{...search,first:{...search.first,date},days:[]}})}/>
        <Stack gap={6}>
          <Field label={t('ابحث عن حصة أو طالب أو معلم','Search for a lesson, student or teacher')} value={query}
            placeholder={t('الاسم أو رمز الطالب أو القاعة','Name, student code or room')}
            autoCorrect={false} returnKeyType="done" onChangeText={query=>change({query})}
            onSubmitEditing={()=>items.length===1 && go('lesson',{id:items[0].id})}/>
          {!!query && <Button compact variant="text" label={t('مسح البحث','Clear search')} onPress={()=>change({query:''})}/>}
        </Stack>
      </Columns>
      <Hint>{join(date === end ? date : date+' – '+end,t('عدد الحصص','Lessons')+' '+items.length,t('بتوقيت القاهرة','Cairo time'))}</Hint>
      <Rows p={p} items={items} remember={JSON.stringify([mode,date,query])} empty={t('لا توجد حصص مطابقة','No matching lessons')} render={l => <LessonRow p={p} lesson={l}/>}/>
    </>}
  </Card>
}

export function LessonScreen(p:P) {
  const {data,lang,t,go} = p
  const lesson = officeLessons(data,p.actor).find(l => l.id === p.route.id)
  const [edit,setEdit] = useState(false)
  const [cancelling,setCancelling] = useState<Lesson>()
  const [reason,setReason] = useState('')
  const {apply,busy,issue,clear} = useSave(p)
  if (!lesson) return <Missing p={p}/>
  if (edit) return <LessonForm p={p} existing={lesson} close={() => setEdit(false)}/>
  const locked = lessonLocked(data,lesson)
  const status = lesson.status
  const attendees = lesson.studentIds.map(id => ({id,report:data.evaluations.find(e => e.studentId === id && e.lessonId === lesson.id)}))
  return <Stack>
    <Card>
      <Row wrap>
        <Stack gap={4} style={flex}>
          <Txt size={23} heading weight="bold">{lessonName(lang,lesson)}</Txt>
          <Hint>{join(lessonWhen(lang,lesson),lesson.duration+' '+t('دقيقة','min'))}</Hint>
        </Stack>
        <Tag label={status === 'complete' ? t('مكتملة','Complete') : status === 'cancelled' ? t('ملغاة','Cancelled') : t('مجدولة','Scheduled')}
          tone={status === 'complete' ? 'green' : 'gray'}/>
      </Row>
      <Facts items={[[t('المعلم','Teacher'),staffName(p,lesson.teacherId)],[t('البرنامج','Program'),activityName(t,lesson.activity)],
        [t('المكان','Location'),lesson.location],[t('رقم الاجتماع','Meeting ID'),lesson.meetingId]]}/>
      {!!lesson.meetingUrl && <Hint>{lesson.meetingUrl}</Hint>}
      {!!lesson.browserUrl && <Hint>{lesson.browserUrl}</Hint>}
      {lesson.season && <NoticeBox text={seasonDescription(lesson,t)}/>}
      {!!lesson.note && <Txt>{lesson.note}</Txt>}
      {locked && status === 'scheduled' && <Hint>{t('بدأ تسجيل الحضور، لذلك لا يمكن تعديل الحصة.', 'Attendance has started. This lesson cannot be edited.')}</Hint>}
      {!locked && !cancelling && <Row wrap>
        <Button label={t('تعديل الحصة','Edit lesson')} onPress={() => setEdit(true)}/>
        <Button label={t('إلغاء الحصة','Cancel lesson')} variant="outline" onPress={() => setCancelling(lesson)}/>
      </Row>}
      {cancelling && <Stack>
        <NoticeBox tone="error" text={t('سيتم إلغاء هذه الحصة لكل الطلاب المدرجين فقط. تبقى الحصص الأخرى كما هي.', 'This cancels this occurrence for everyone listed. Other lessons will stay unchanged.')}/>
        <Field label={t('سبب الإلغاء','Reason for cancellation')} value={reason} onChangeText={setReason} maxLength={4000} multiline/>
        {issue}
        <Row wrap>
          <Button disabled={busy} variant="danger" label={t('تأكيد إلغاء الحصة','Confirm cancellation')} onPress={() =>
            apply(stale(t,cancelling,lesson) || scheduleChanges(p,[{...lesson,status:'cancelled',
              note:reason.trim() && [lesson.note,reason.trim()].filter(Boolean).join('\n')}]),t('أُلغيت الحصة','Lesson cancelled'),() => setCancelling(undefined))}/>
          <Button variant="outline" label={t('الإبقاء على الحصة','Keep lesson')} disabled={busy} onPress={() => { setCancelling(undefined); clear() }}/>
        </Row>
      </Stack>}
    </Card>
    <Card>
      <Title>{t('طلاب الحصة','Participants')} · {attendees.length}</Title>
      <Rows p={p} items={attendees} empty={t('لا يوجد طلاب','No participants')} render={({id,report}) =>
        <ListRow title={studentName(p,id)} detail={report ? join(attendanceName(t,report.attendance),
          report.published ? t('تقرير منشور','Published report') : t('مسودة','Draft')) : t('لم يُسجّل الحضور','Attendance not recorded')}
          action={<Button compact variant="outline" label={t('فتح الملف','Open profile')} onPress={() => go('student',{id})}/>}>
          <OfficeExcuseAction p={p} lesson={lesson} studentId={id}/>
        </ListRow>}/>
    </Card>
  </Stack>
}
