import React, { useMemo, useState } from 'react'
import type { Lesson, T } from '../core/types'
import { clockAt, fullDate, plusDays, today } from '../core/time'
import { Button, Card, Choice, NoticeBox, Row, Stack, Tag, Txt, c } from '../ui'
import { pick } from '../ui/palette'
import { Columns, DayInput, Filters, Hint, ListRow, Rows, TeacherInput, Title, join, lessonWhen,
  staffName, studentName, useSave, type P } from './common'
import { validDay } from './rules'
import { seasonBatch, seasonLabel, seasonList, seasonContext, type SeasonMode, type Skip } from './season'

const reasons=(t:T):Record<Skip,string>=>({
  roster:t('عدد طلاب الأونلاين لا يتجاوز ٣٠','30 online students or fewer'),
  rosterChanged:t('تغيّر المعلّم المسند إليه أحد الطلاب','A student is no longer assigned to this teacher'),
  teacher:t('المعلّم غير نشط','Teacher inactive'),
  past:t('بدأ موعد الحصة','Lesson time reached'),
  attendance:t('بدأ تسجيل الحضور','Attendance started'),
  requests:t('طلب موعد أو عذر قيد المراجعة','Pending request'),
  duration:t('مدة مختلفة عن ٣٠ أو ٦٠ دقيقة','Length other than 30 or 60 min'),
  changed:t('سبق تعديل الحصة','Already changed'),
  conflict:t('يوجد حجز في هذا الموعد','Booking conflict')
})

export function SeasonPlanner(p:P){
  const {actor,lang,t,data,route,go}=p
  const [mode,setMode]=useState<SeasonMode>('ramadan')
  const [from,setFrom]=useState(()=>route.id && validDay(route.id)?route.id:today())
  const [until,setUntil]=useState(()=>plusDays(from,29))
  const [teacher,setTeacher]=useState('')
  const [filtering,setFiltering]=useState(false)
  const [expanded,showIgnored]=useState(false)
  const [selected,pick]=useState<string[]>([])
  const [review,confirm]=useState<number>()
  const {apply,clear,issue,busy}=useSave(p)
  const eid=mode==='fitr'||mode==='adha'
  const to=eid && validDay(from)?plusDays(from,6):until
  const valid=validDay(from)&&validDay(to)&&from<=to
  const now=clockAt()
  const list=useMemo(()=>seasonList(data,{mode,from,to,teacher},now),[data,mode,from,to,teacher,now.date,now.time])
  const roster=useMemo(()=>seasonContext(data).roster,[data])
  if(actor.role!=='manager')return null
  const selection=new Set(selected)
  const edits=list.edits.filter(e=>selection.has(e.before.id))
  const reviewing=review!==undefined
  const stale=edits.length!==selected.length || reviewing && review!==data.revision
  const total=edits.reduce((sum,e)=>sum+e.before.studentIds.length,0)
  const students=new Set(edits.flatMap(e=>e.before.studentIds))
  const over=edits.length+total>500
  const labels=reasons(t)
  const skipped=new Map<Skip,number>()
  if(!reviewing && !list.edits.length)for(const {reason} of list.ignored)skipped.set(reason,(skipped.get(reason)??0)+1)
  const names=(l:Lesson)=>l.studentIds.length===1?studentName(p,l.studentIds[0]):t('مجموعة · ','Group · ')+l.studentIds.length
  const detail=(l:Lesson)=>join(staffName(p,l.teacherId),names(l),mode==='ramadan' && t('طلاب الأونلاين · ','Online roster · ')+(roster.get(l.teacherId)??0))
  const mins=(l:Lesson)=>l.duration+t(' دقيقة',' min')
  function reset(){pick([]);confirm(undefined);showIgnored(false);clear()}
  function changeFrom(value:string){
    reset()
    setFrom(value)
    if(validDay(value))setUntil(plusDays(value,29))
  }
  const changeMode=(kind:SeasonMode)=>{reset();setMode(kind)}
  function save(){
    if(!reviewing||stale||over||busy||!selected.length)return
    return apply(seasonBatch(data,actor,mode,selected,t),t('حُدّث الجدول وإشعارات الأسر.','Schedule and family notices updated.'),
      ()=>go('schedule',{sub:from}))
  }
  const rows=reviewing?edits:list.edits
  return <Stack>
    <Card>
      <Title>{reviewing?t('مراجعة التغييرات','Review changes'):t('رمضان والعيدان','Ramadan and Eid')}</Title>
      {reviewing?<Stack gap={6}>
        <Txt weight="bold" size={18}>{seasonLabel(mode,t)}</Txt>
        <Txt>{fullDate(from,lang)} — {fullDate(to,lang)}</Txt>
        <Hint>{teacher?staffName(p,teacher):t('كل المعلّمين','All teachers')}</Hint>
      </Stack>:<>
        <Filters options={(['ramadan','fitr','adha','restore'] as const).map(k=>[k,seasonLabel(k,t)] as const)} value={mode} onChange={changeMode}/>
        <Txt>{mode==='ramadan'?t('تظل مواعيد البداية كما هي. تقصر حلقة ٣٠ دقيقة إلى ٢٥، و٦٠ إلى ٥٠، لمن يتابع أكثر من ٣٠ طالب أونلاين حسب قائمة الطلاب.',
          'Start times stay the same. Lessons of 30 and 60 minutes become 25 and 50 minutes for teachers with over 30 online students on their roster.'):
          mode==='restore'?t('أعد المدة الأصلية أو أعد حجز حلقة أُلغيت من هنا. يظهر أي تعارض قبل الحفظ.',
            'Restore the original length or reopen a holiday lesson. Conflicts appear before saving.'):
          t('أسبوع إجازة لحلقات الأونلاين. اختر التاريخ المعتمد لدى الأكاديمية. تبقى الحصص في سجل الإلغاءات.',
            'One week off for online lessons. Use the academy’s confirmed date. Lessons stay in the cancellation history.')}</Txt>
        <Columns>
          <DayInput t={t} label={mode==='adha'?t('يوم عرفة','Day of Arafah'):mode==='fitr'?t('أول أيام الفطر','First day of Eid al-Fitr'):t('من تاريخ','From date')}
            value={from} onChange={changeFrom}/>
          {eid?<Stack gap={5}><Hint>{t('آخر يوم إجازة','Last day off')}</Hint><Txt weight="medium">{valid?fullDate(to,lang):'—'}</Txt></Stack>:
            <DayInput t={t} label={t('إلى تاريخ','Through date')} value={until} onChange={s=>{reset();setUntil(s)}}/>}
        </Columns>
        {!valid && <NoticeBox tone="error" text={t('راجع تاريخ البداية والنهاية.','Check the date range.')}/>}
        <Row wrap gap={8}>
          <Choice label={t('كل المعلّمين','All teachers')} selected={!filtering} onPress={()=>{reset();setTeacher('');setFiltering(false)}}/>
          <Choice label={t('تحديد معلّم','Choose teacher')} selected={filtering} onPress={()=>{reset();setFiltering(true)}}/>
        </Row>
        {filtering && <TeacherInput p={p} value={teacher} onChange={id=>{reset();setTeacher(id)}}/>}
      </>}
      <Hint>{t('بتوقيت القاهرة. يقتصر التعديل على الجدول وإشعارات التطبيق، وتبقى الرواتب والاشتراكات كما هي.',
        'Cairo time. Only the schedule and in-app notices change. Payroll and subscriptions stay the same.')}</Hint>
    </Card>
    {valid && (!filtering||!!teacher) && <Card>
      <Row wrap style={{justifyContent:'space-between'}}>
        <Title>{t('الحصص المحددة','Selected lessons')} · {edits.length}</Title>
        {!reviewing && !!rows.length && <Button compact variant="soft"
          label={edits.length===rows.length?t('إلغاء التحديد','Clear selection'):t('تحديد الكل','Select all')+' · '+rows.length}
          onPress={()=>{clear();pick(edits.length===rows.length?[]:rows.map(e=>e.before.id))}}/>}
      </Row>
      {!rows.length && <Stack gap={6}>
        <Txt weight="medium">{t('لا توجد حصص مطابقة قابلة للتعديل.','No matching lessons can be changed.')}</Txt>
        {Array.from(skipped,([reason,count])=><Hint key={reason}>{labels[reason]} · {count}</Hint>)}
      </Stack>}
      {rows.length>0 && <Rows key={String(reviewing)+from+mode+teacher} p={p} items={rows.map(e=>({...e,id:e.before.id}))}
        empty="" render={({id,before,after})=>{
          const chosen=selection.has(id)
          const change=after.status==='cancelled'?t('إجازة','Day off'):before.status==='cancelled'?
            t('إعادة الحجز · ','Reopen · ')+mins(after):mins(before)+t(' إلى ',' to ')+mins(after)
          const label=join(lessonWhen(lang,before),names(before),staffName(p,before.teacherId))
          return <ListRow title={lessonWhen(lang,before)} detail={detail(before)}
            status={<Tag label={change} tone={after.status==='cancelled'?'amber':'green'}/>}
            action={!reviewing && <Button compact variant={chosen?'soft':'outline'} accessibilityLabel={(chosen?t('استبعاد ','Remove '):t('تحديد ','Select '))+label}
              label={chosen?t('محددة','Selected'):t('تحديد','Select')} onPress={()=>{clear();pick(chosen?selected.filter(x=>x!==id):[...selected,id])}}/>}/>
        }}/>}
      {!reviewing && !!list.ignored.length && <>
        <Button variant="text" label={(expanded?t('إخفاء المستبعد','Hide skipped'):t('لماذا استُبعدت حصص؟','Why were lessons skipped?'))+' · '+list.ignored.length}
          onPress={()=>showIgnored(!expanded)}/>
        {expanded && <Rows p={p} items={list.ignored.map(e=>({...e,id:e.lesson.id}))} empty=""
          render={({lesson,reason})=><ListRow title={labels[reason]} detail={join(lessonWhen(lang,lesson),detail(lesson))}/>}/>}
      </>}
      {edits.length>0 && <Stack gap={6} style={{backgroundColor:c.mint,borderRadius:14,padding:14}}>
        <Txt weight="bold">{t('الطلاب المتأثرون','Affected students')} · {students.size}</Txt>
        <Txt>{t('إشعارات داخل التطبيق','In-app notices')} · {total}</Txt>
        {reviewing && <Hint>{t('ستصل لكل أسرة تفاصيل حصة ابنها فقط.','Each family will only see details for their own child.')}</Hint>}
      </Stack>}
      {over && <NoticeBox tone="error" text={t('اختر عددًا أقل أو حدّد معلّمًا واحدًا. الحد ٥٠٠ حصة وإشعار معًا.',
        'Choose fewer lessons or one teacher. The combined limit is 500 lessons and notices.')}/>}
      {stale && <NoticeBox tone="error" text={t('تغيّر الجدول أو بدأ موعد حصة. أعد الاختيار.','The schedule changed or a lesson started. Choose again.')}/>}
      {issue}
      <Row wrap>
        <Button disabled={stale||over||busy||!edits.length} onPress={()=>reviewing?save():confirm(data.revision)}
          label={reviewing?t('تأكيد تحديث الجدول','Confirm schedule update'):t('مراجعة التغييرات','Review changes')}/>
        {(reviewing||stale) && <Button disabled={busy} variant="outline" label={t('تعديل الاختيار','Edit selection')}
          onPress={()=>{if(stale)reset();else confirm(undefined)}}/>}
      </Row>
    </Card>}
    <Button variant="text" label={t('العودة للجدول','Back to schedule')} onPress={p.back}/>
  </Stack>
}
