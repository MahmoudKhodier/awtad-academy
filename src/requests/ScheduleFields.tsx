import React, { useMemo, useState } from 'react'
import { CalendarDays, ChevronDown } from 'lucide-react-native'
import { dayLabel, digits, fullDate, plusDays, relativeDay, timeLabel } from '../core/time'
import type { Lesson } from '../core/types'
import { Button, c, Choice, Field, Line, NoticeBox, Row, Section, Stack, Txt } from '../ui'
import { advance, appointments, availableSlots, cutoff, eligibleLessons, firstDay, outdatedCalendar, sameTime, startDates,
  type Appointment, type Move, type Now, type Plan } from './calendar'
import { actionName, lessonTitle, planFor, switchMode, when, type Draft } from './model'
import { ChangeCounts } from './BookingFacts'
import { ChangeDeadline } from './ChangeDeadline'
import { destinationCheck } from './series'
import { reasons, sameSeries, type Reason } from './weekly'
import { Help, LessonSummary, Meta } from './shared'
import type { Family } from './scope'

export type Editor = {
  p:Family; form:Draft; edit:(patch:Partial<Draft>)=>void; now:Now; busy:boolean; direct?:boolean
}

function ClosedLesson({p,lesson,now,busy,skipped=false}:Pick<Editor,'p'|'now'|'busy'> & {lesson:Lesson;skipped?:boolean}) {
  const {t,lang,go}=p
  const pending=p.tickets.find(r=>r.lessonId===lesson.id && r.kind==='excuse' && r.status==='pending')
  const unavailable=destinationCheck(p.data,p.child.id,p.bookingView?.unavailable)(lesson)
  if (skipped && unavailable) return null
  return <Stack gap={6} style={{backgroundColor:c.cream,padding:12,borderRadius:14}}>
    {skipped&&<Txt weight="bold">{relativeDay(lesson.date,lang,now.date)+' · '+timeLabel(lesson.time,lang)}</Txt>}
    <ChangeDeadline lesson={lesson} closed excuseOnly={!pending&&!unavailable}/>
    {pending?<Button compact variant="outline" disabled={busy} label={t('متابعة الاعتذار المرسل','Track submitted excuse')}
      onPress={()=>go('request',{id:pending.id})}/>:!unavailable&&
      <Button compact variant="outline" disabled={busy} label={t('اعتذار عن هذه الحلقة','Excuse this absence')}
        onPress={()=>go('excuse',{id:lesson.id})}/>}
  </Stack>
}

function LessonPicker({p,form,edit,now,busy}:Editor) {
  const {t,lang} = p
  const choices = eligibleLessons(p,form.action,now)
  const [open,setOpen] = useState(false)
  const [limit,setLimit] = useState(6)
  const current = p.lessons.find(l=>l.id===form.lessonId)
  const selected = choices.some(l=>l.id===current?.id)
  const needsExcuse = current && !selected && form.action==='makeup' &&
    eligibleLessons(p,'excuse',now).some(l=>l.id===current.id)
  const moving = form.action==='temporary' || form.action==='permanent'
  const skipped = !p.route.id && moving && selected && current && !advance(current,now).closed &&
    choices[0] && advance(choices[0],now).closed ? choices[0] : undefined
  const firstOpen = skipped && current && !destinationCheck(p.data,p.child.id,p.bookingView?.unavailable)(current) &&
    !p.tickets.some(r=>r.lessonId===current.id && r.kind==='change' && r.changeType===form.action && r.status==='pending') &&
    choices.find(l=>!advance(l,now).closed)?.id===current.id
  const title = form.action==='excuse' ? t('الحلقة التي تعتذر عنها','Lesson to excuse') :
    form.action==='makeup' ? t('الحلقة المراد تعويضها','Lesson to make up') :
    form.action==='extra' ? t('حلقة من نفس البرنامج','Lesson in the same program') :
    firstOpen ? t('أول حلقة متاحة للتغيير','First lesson you can change') :
    t('الحلقة التي تريد تغييرها','Lesson to change')
  return <Stack gap={10}>
    {skipped && <ClosedLesson {...{p,now,busy}} lesson={skipped} skipped/>}
    <Row wrap style={{justifyContent:'space-between'}}>
      <Txt weight="bold">{title}</Txt>
      {selected && choices.length>1 && <Button compact variant="text" trailing={ChevronDown}
        label={open ? t('إغلاق القائمة','Close list') : t('اختيار حلقة أخرى','Choose another lesson')}
        onPress={()=>setOpen(!open)} disabled={busy}/>}
    </Row>
    {current && <LessonSummary p={p} lesson={current}/>}
    {current && !selected && !needsExcuse && <NoticeBox text={t('هذه الحلقة غير متاحة لهذا الطلب.','This lesson is unavailable for this request.')}/>}
    {current && needsExcuse &&
      <Button label={t('الاعتذار مع طلب تعويض','Excuse this lesson and request a make-up')}
        disabled={busy} onPress={()=>p.go('excuse',{id:current.id,sub:'makeup'})}/>}
    {!choices.length ? <Stack gap={8}>
      <Meta>{form.action==='makeup' ? t('لا توجد حلقة سابقة أو اعتذار مسجّل لدى معلم الطالب.',
        'No past lesson or recorded excuse with this teacher.') :
        t('لا توجد حلقات قادمة متاحة للطلب مع المعلم الحالي.','There are no eligible upcoming lessons with the current teacher.')}</Meta>
      <Help p={p} lesson={current}/>
    </Stack> : (open || !selected) && <Stack gap={7}>
      {needsExcuse && <Meta>{t('أو اختر حلقة سابقة أو اعتذرت عنها','Or choose a past or excused lesson')}</Meta>}
      {choices.slice(0,limit).map(l=><Choice key={l.id} selected={current?.id===l.id} disabled={busy}
        label={when(lang,l)+' · '+lessonTitle(lang,l)+' · '+l.duration+t(' د',' min')+
          (moving && advance(l,now).closed ? t(' · انتهت مهلة التغيير',' · Changes closed') : '')}
        onPress={()=>{
          if (l.id!==current?.id) edit({lessonId:l.id,appointment:undefined,more:undefined})
          setOpen(false)
        }}/>)}
      {choices.length>limit && <Button compact variant="outline" label={t('عرض حلقات أخرى','Show more lessons')} onPress={()=>setLimit(limit+6)}/>}
    </Stack>}
  </Stack>
}

function Policy({p,lesson,form,now,direct,busy}:Editor & {lesson:Lesson}) {
  const {t,lang} = p
  const {action} = form
  const {closed,lateExcuse} = advance(lesson,now)
  if (lesson.activity!=='online') return action==='temporary' ?
    <Meta>{t('تراجع الإدارة طلبك قبل تغيير الموعد.','The office reviews your request before the time changes.')}</Meta> : null
  if (action==='excuse') return lateExcuse ? <Stack gap={6}>
    <ChangeDeadline lesson={lesson} closed/>
    <Meta>{t('ما زال الاعتذار متاحًا حتى بداية الحلقة. التعويض غير مضمون ولا تُرحّل قيمة الحلقة.',
      'You can send an excuse until the lesson starts. Make-ups are not guaranteed and lessons do not carry over.')}</Meta>
  </Stack> :
    <Stack gap={6}>
      <Txt size={15} weight="medium" color={c.forest}>{t('يُفضّل الاعتذار قبل · ','Ideally give notice by · ')}{when(lang,cutoff(lesson,6))}</Txt>
      <Meta>{t('يُفضّل إبلاغنا قبل الحلقة بـ٦ ساعات. لا تُرد قيمة الحلقة ولا تُرحّل. يعتمد التعويض على انتظام الحضور.',
        'Please give 6 hours’ notice when possible. No refund or carry-over applies. Make-ups depend on attendance.')}</Meta>
    </Stack>
  if (closed && (action==='temporary'||action==='permanent')) return <ClosedLesson {...{p,lesson,now,busy}}/>
  if (action==='temporary') return <Stack gap={5}>
    <ChangeDeadline lesson={lesson} closed={false}/>
    <Meta>{direct ? t('اختيار الوقت للمعاينة فقط. عند التأكيد يتغيّر موعد هذه الحلقة فورًا ومجانًا ويُبلّغ المعلّم تلقائيًا.',
      'Choose a time to preview. Confirmation moves this one lesson immediately at no cost and notifies the teacher.') :
      t('اختر وقتًا لاقتراحه على الإدارة. يبقى الموعد كما هو حتى توافق الإدارة.',
      'Choose a time to propose to the office. Your lesson stays in place until the office approves.')}</Meta>
  </Stack>
  if (action==='permanent') return <Stack gap={6}>
    <ChangeDeadline lesson={lesson} closed={false}/>
    <Meta>{t('لا يتغيّر جدولك الأسبوعي حتى توافق الإدارة.','Your weekly schedule stays in place until the office approves.')}</Meta>
    <Txt weight="medium">{t('تغييرات دائمة مقبولة في سجلك · ','Approved permanent changes in your history · ')}
      {p.tickets.filter(r=>r.kind==='change' && r.changeType==='permanent' && r.status==='approved').length}</Txt>
    <ChangeCounts p={p} day={now.date}/>
  </Stack>
  if (action==='makeup') return <Meta>{t('يمكنك طلب التعويض لتأخر المعلم أو انقطاع اتصاله. تعويض اعتذار الطالب يعتمد على انتظام الحضور.',
    'You can request a make-up for a teacher delay or connection issue. Excused absences depend on attendance.')}</Meta>
  return null
}

function Dates({p,form,edit,now,busy}:Editor) {
  const {t,lang} = p
  const clear = {appointment:undefined,more:form.more?.map(({lessonId})=>({lessonId}))}
  const changeLength = (duration:string)=>{
    if (duration!==form.duration) edit({duration,...clear})
  }
  return <Stack gap={8}>
    <Txt weight="medium">{t('متى يبدأ التغيير؟','When should the change start?')}</Txt>
    <Row wrap gap={8}>
      {startDates(now.date).map(day=><Choice key={day} disabled={busy}
        label={(day.endsWith('15') ? t('منتصف الشهر','Mid-month') : t('أول الشهر القادم','Next month'))+' · '+fullDate(day,lang)}
        selected={form.starts===day} onPress={()=>{if (form.starts!==day) edit({starts:day,...clear})}}/>)}
    </Row>
    <Txt weight="medium">{t('مدة الحلقة','Lesson length')}</Txt>
    <Row wrap gap={7}>
      {[30,45,60,90,120].map(minutes=><Choice key={minutes} disabled={busy} label={minutes+t(' دقيقة',' min')}
        selected={Number(form.duration)===minutes}
        onPress={()=>changeLength(String(minutes))}/>)}
    </Row>
    <Field label={t('المدة بالدقائق','Length in minutes')} keyboardType="numeric" editable={!busy} maxLength={3}
      value={form.duration} onChangeText={v=>changeLength(digits(v).replace(/\D/g,''))}/>
    <Meta>{form.action==='duration' ?
      t('تبقى أوقات البدء كما هي للحلقات الفردية المطابقة.','Matching individual lessons keep their start times.') :
      t('تتكرر الحلقة حتى نهاية الشهر أو نهاية الاشتراك المسعّر، أيهما أقرب.','Extra lessons repeat weekly until the month or priced term ends, whichever comes first.')}</Meta>
    {p.child.activity==='online' && <Meta>{t(
      'تبدأ الزيادة المدفوعة بعد مهلة الإيصال البالغة ٢٤ ساعة. راجع أول موعد في الملخص.',
      'Paid additions start after the 24-hour receipt window. Check the first date in the summary.')}</Meta>}
  </Stack>
}

type Multiple = { selected:Appointment[]; limit:number; toggle:(item:Appointment)=>void }
function TimePicker({p,form,edit,now,busy,plan,multi}:Editor & {plan:Plan;multi?:Multiple}) {
  const {t,lang} = p
  const first = firstDay(plan,now)
  const slots = availableSlots(p,plan.lesson)
  const slot = slots.find(s=>s.id===plan.slotId)
  // Include next week if this week's paid opening falls inside the proof window.
  const days = plan.move==='extra' ? 14 : plan.slotId ? 28 : 7
  const [page,setPage] = useState(()=>{
    if (!form.appointment) return 0
    return Math.max(0,Math.floor((Date.parse(form.appointment.date)-Date.parse(first))/86400000/days))
  })
  const [limit,setLimit] = useState(8)
  const start = plusDays(first,page*days)
  const last = plusDays(start,days-1)
  // A note or a choice in a different weekly row does not change this
  // calendar. Submission still checks every occurrence again at press time.
  const options = useMemo(()=>appointments(p,plan,start,days,now),
    [p,plan.lesson,plan.move,plan.duration,plan.starts,plan.slotId,plan.instant,start,days,now])
  const picked = !multi && form.appointment
  const pickedOutsideList = picked && !options.slice(0,limit).some(item=>sameTime(item,picked) && item.slotId===picked.slotId)
  const until = plan.move==='extra' && last.slice(0,7)!==first.slice(0,7) ?
    plusDays(last.slice(0,7)+'-01',-1) : last
  const next = plan.move!=='extra' || plusDays(last,1).slice(0,7)===first.slice(0,7)
  const usable = slots.some(e=>(!plan.slotId || slot===e) && Number(e.fields.duration)>=plan.duration)
  const shift = (offset:number) => {setLimit(8);setPage(page+offset)}
  return <Stack gap={10}>
    <Txt weight="bold">{plan.move==='makeup' ? t('موعد تعويض الحلقة','Make-up time') :
      plan.move==='extra' ? t('موعد أول حلقة إضافية','First extra lesson') :
      plan.move==='permanent' ? t('أول موعد جديد','First new time') : t('الموعد الجديد','New time')}</Txt>
    <Meta>{t('من جدول المعلم · توقيت القاهرة','From the teacher’s schedule · Cairo time')}</Meta>
    {picked && pickedOutsideList && <Row wrap style={{justifyContent:'space-between'}}>
      <Txt weight="medium" color={c.primary}>{t('الموعد المختار · ','Selected time · ')+when(lang,picked)}</Txt>
      <Button compact variant="text" disabled={busy} label={t('مسح الاختيار','Clear selection')}
        accessibilityLabel={t('إزالة ','Remove ')+when(lang,picked)} onPress={()=>edit({appointment:undefined})}/>
    </Row>}
    {!!plan.slotId && <Stack gap={6}>
      {slot ? <Txt weight="medium" color={c.primary}>{t('الموعد الأسبوعي المختار · ','Selected weekly opening · ')}
        {timeLabel(slot.fields.time,lang)} · {slot.fields.duration}{t(' دقيقة',' min')}</Txt> :
        <NoticeBox tone="error" text={t('الموعد المختار غير متاح لدى معلم الطالب.',
          'The selected opening is unavailable with this teacher.')}/>}
      <Button compact variant="outline" label={t('عرض كل المواعيد','Show all openings')} disabled={busy}
        onPress={()=>edit({slotId:undefined,appointment:undefined})}/>
    </Stack>}
    {usable && <>
      <Row gap={7}><CalendarDays size={18} color={c.primary}/><Txt size={15} weight="medium">
        {fullDate(start,lang)} — {fullDate(until,lang)}
      </Txt></Row>
      {options.length>0 && <Row wrap gap={8}>
        {options.slice(0,limit).map(item=>{
          const selected=multi ? multi.selected.some(v=>sameTime(v,item)) :
            !!form.appointment && sameTime(form.appointment,item) && item.slotId===form.appointment.slotId
          return <Choice key={item.date+item.time} disabled={busy || !!(multi && !selected && multi.selected.length>=multi.limit)}
            label={dayLabel(item.date,lang)+' · '+timeLabel(item.time,lang)} selected={selected}
            onPress={()=>multi?multi.toggle(item):edit({appointment:item})}/>
        })}
      </Row>}
      {options.length>limit && <Button compact variant="text" label={t('عرض مواعيد أخرى','Show more times')} onPress={()=>setLimit(limit+8)}/>}
      {!options.length && <Meta>{t('لا يوجد موعد مناسب في هذه الفترة.','No matching time in this period.')}</Meta>}
      <Row wrap gap={8}>
        <Button compact variant="outline" label={t('السابق','Earlier dates')} disabled={!page || busy} onPress={()=>shift(-1)}/>
        <Button compact variant="outline" label={t('التالي','Later dates')} disabled={!next || busy} onPress={()=>shift(1)}/>
      </Row>
    </>}
    {!usable && !(!slot && plan.slotId) && <Meta>{t('لا يوجد موعد منشور يناسب هذه المدة.','No published opening fits this length.')}</Meta>}
    {!options.length && <Help p={p} lesson={plan.lesson}/>}
  </Stack>
}

function WeeklyExtras({editor,plan}:{editor:Editor;plan:Plan}) {
  const {p,form,edit,busy}=editor
  const {t,lang}=p
  const standalone=form.action==='extra'
  const base=standalone?1:0
  const limit=base+(form.more?.length??0)
  const selected=[...(standalone?[form.appointment]:[]),...(form.more??[]).map(x=>x.appointment)]
    .filter((x):x is Appointment=>!!x)
  function setTimes(count:number,values:Appointment[]) {
    const more=Array.from({length:count-base},(_,index)=>({lessonId:form.lessonId,appointment:values[base+index]}))
    edit({appointment:standalone?values[0]:undefined,more})
  }
  function toggle(item:Appointment){
    if (selected.some(v=>sameTime(v,item))) setTimes(limit,selected.filter(v=>!sameTime(v,item)))
    else if(selected.length<limit) setTimes(limit,[...selected,item])
  }
  return <Stack gap={10}>
    <Line/>
    <Txt weight="bold">{t('حصص إضافية كل أسبوع','Extra lessons per week')}</Txt>
    <Row wrap gap={6}>
      {[0,1,2,3,4,5].slice(base).map(n=><Choice key={n} selected={limit===n} disabled={busy}
        label={n===0?t('بدون إضافة','None'):String(n)} onPress={()=>setTimes(n,selected.slice(0,n))}/>)}
    </Row>
    {limit>0 && <>
      <Meta>{t('حدّد أول موعد لكل حصة. راجع كل التواريخ في ملخص الطلب.',
        'Pick the first time for each lesson. Check all dates in the request summary.')}</Meta>
      {limit>1 && <Stack gap={6}>
        <Txt weight="medium" color={c.primary}>{t('المواعيد المختارة','Selected times')} · {selected.length} / {limit}</Txt>
        {selected.map(v=><Row key={v.date+v.time} wrap style={{justifyContent:'space-between'}}>
          <Txt size={15}>{when(lang,v)}</Txt>
          <Button compact variant="text" disabled={busy} label={t('إزالة','Remove')}
            accessibilityLabel={t('إزالة ','Remove ')+when(lang,v)} onPress={()=>toggle(v)}/>
        </Row>)}
      </Stack>}
      {plan.duration>0 && <TimePicker {...editor} key={JSON.stringify([form.lessonId,form.starts,form.duration,form.slotId])}
        plan={{...plan,move:'extra'}} multi={limit>1?{selected,limit,toggle}:undefined}
        form={{...form,appointment:selected[0]}} edit={patch=>{
          if ('slotId' in patch) edit({slotId:undefined,appointment:undefined,more:form.more?.map(({lessonId})=>({lessonId}))})
          else if ('appointment' in patch) setTimes(1,patch.appointment?[patch.appointment]:[])
        }}/>}
    </>}
  </Stack>
}

function WeeklyChanges({editor,lesson}:{editor:Editor;lesson:Lesson}){
  const {p,form,edit,now,busy}=editor
  const {t,lang}=p
  const labels=reasons(t)
  const more=form.more??[]
  const all=eligibleLessons(p,'permanent',now).filter(l=>!advance(l,now).closed)
  const chosen=[lesson,...all.filter(l=>more.some(x=>x.lessonId===l.id))]
  const available=all.filter((l,i)=>!chosen.some(other=>sameSeries(l,other)) &&
    !all.slice(0,i).some(other=>sameSeries(l,other)))
  const [choosing,choose]=useState(false)
  return <Stack gap={12}>
    {more.map((part,i)=>{
      const current=all.find(l=>l.id===part.lessonId)
      const remove=()=>edit({more:more.filter((_,index)=>index!==i)})
      return <Stack key={part.lessonId} gap={10}>
        <Line/>
        <Row wrap style={{justifyContent:'space-between'}}>
          <Txt weight="bold">{t('الموعد الأسبوعي','Weekly time')} · {i+2}</Txt>
          <Button compact disabled={busy} variant="text" label={t('إزالة الموعد','Remove time')} onPress={remove}/>
        </Row>
        {current ? <>
          <LessonSummary p={p} lesson={current}/>
          <TimePicker {...editor} form={{...form,lessonId:part.lessonId,appointment:part.appointment,slotId:undefined}}
            plan={{move:'permanent',lesson:current,duration:current.duration,starts:''}}
            edit={patch=>edit({more:more.map((x,index)=>index===i?{...x,appointment:patch.appointment}:x)})}/>
        </> : <NoticeBox text={t('هذا الموعد لم يعد متاحًا. أزله واختر موعدًا آخر.','This lesson is no longer available. Remove it and select another.')}/>}
      </Stack>
    })}
    {!!available.length && <>
      <Button disabled={busy} variant="outline" onPress={()=>choose(!choosing)}
        label={choosing?t('إغلاق القائمة','Close list'):t('تعديل موعد أسبوعي آخر','Change another weekly time')}/>
      {choosing && available.map(l=><Choice key={l.id} disabled={busy} selected={false}
        label={when(lang,l)+' · '+lessonTitle(lang,l)} onPress={()=>{
          edit({more:[...more,{lessonId:l.id}]});choose(false)
        }}/>)}
    </>}
    <Line/>
    <Txt weight="medium">{t('سبب التغيير (اختياري)','Reason for the change (optional)')}</Txt>
    <Row wrap gap={6}>
      {(Object.keys(labels) as Reason[]).map(key=><Choice key={key} label={labels[key]} disabled={busy}
        selected={form.reason===key} onPress={()=>edit({reason:form.reason===key?undefined:key})}/>)}
    </Row>
  </Stack>
}

export function ScheduleFields(editor:Editor) {
  const {p,form,edit,now,busy} = editor
  const {t} = p
  const lesson = p.lessons.find(l=>l.id===form.lessonId)
  const plan = planFor(form,lesson)
  const options:Move[] = ['temporary','permanent','duration','extra','makeup']
  const usable = lesson && eligibleLessons(p,form.action,now).some(l=>l.id===lesson.id)
  const closed = (form.action==='temporary' || form.action==='permanent') && lesson && advance(lesson,now).closed
  const excused = lesson && (form.action==='excuse' || lesson.activity==='online' && (form.action==='temporary' || form.action==='permanent')) &&
    p.tickets.some(r=>r.lessonId===lesson.id && r.kind==='excuse' &&
      (r.status==='approved' || form.action==='excuse' && r.status==='pending'))
  const makeup = excused && p.tickets.find(r=>r.lessonId===form.lessonId && r.kind==='makeup' &&
    (r.status==='approved' || r.status==='pending'))
  const outdated = !!plan && outdatedCalendar(p)
  return <Stack>
    {form.action!=='excuse' && <Stack gap={9}>
      <Section title={t('نوع التغيير','Type of change')}/>
      <Row wrap gap={7}>
        {options.map(k=><Choice key={k} disabled={busy} selected={k===form.action} onPress={()=>{if (k!==form.action) edit(switchMode(p,form,k,now))}}
          label={k==='temporary' && editor.direct ?
            t('حلقة واحدة · مجانًا','One lesson · Free') : actionName(t,k)}/>)}
      </Row>
    </Stack>}
    <LessonPicker {...editor} key={form.action}/>
    {lesson && usable && (excused ? <Button variant="outline" disabled={busy}
      label={makeup?t('متابعة طلب التعويض','Track make-up request'):t('طلب موعد تعويض','Request a make-up')}
      onPress={()=>makeup?p.go('request',{id:makeup.id}):p.go('change',{id:lesson.id,sub:'makeup'})}/> : <>
      <Policy {...editor} lesson={lesson}/>
      {form.action==='excuse' && <Stack gap={8}>
        <Txt weight="medium">{t('هل تريد طلب التعويض أيضًا؟','Also request a make-up?')}</Txt>
        <Row wrap gap={8}>
          <Choice label={t('اعتذار فقط','Excuse only')} selected={!form.makeup} disabled={busy} onPress={()=>edit({makeup:false})}/>
          <Choice label={t('مع طلب تعويض','Add make-up')} selected={form.makeup} disabled={busy} onPress={()=>edit({makeup:true})}/>
        </Row>
      </Stack>}
      {outdated && !closed && <Button variant="outline" label={t('فتح الإعدادات لتحديث البيانات','Open settings to refresh records')}
        disabled={busy} onPress={()=>p.go('settings')}/>}
      {!outdated && (form.action==='extra' || form.action==='duration') && <Dates {...editor}/>}
      {!outdated && plan && (form.action==='extra' || form.action==='duration') && <WeeklyExtras editor={editor} plan={plan}/>}
      {!outdated && !closed && plan && plan.move!=='duration' && plan.move!=='extra' && plan.duration>0 && <>
        <Line/>
        <TimePicker key={JSON.stringify([form.lessonId,plan.move,plan.slotId,plan.starts,plan.duration])} {...editor} plan={plan}/>
        {form.action==='permanent' && <WeeklyChanges editor={editor} lesson={lesson}/>}
      </>}
    </>)}
  </Stack>
}
