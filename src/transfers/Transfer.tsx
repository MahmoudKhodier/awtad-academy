import React, { useMemo, useState } from 'react'
import type { Entry, Student, T } from '../core/types'
import { fullDate, plusDays, timeLabel, today } from '../core/time'
import { money, type Currency } from '../finance/money'
import { Columns, DayInput, Facts, Filters, Hint, ListRow, Rows, Title, join, staffName, timestamp, useSave, type P } from '../office/common'
import { Button, Card, Choice, Field, NoticeBox, Row, Stack, Tag } from '../ui'
import { approve, cancel, canRead, checkedChanges, schedule, splitAmount } from './model'
import { readMoves, search, strandedClasses } from './planner'

function explain(t:T,issue:string) {
  switch (issue) {
    case 'future': return t('اختر تاريخًا من الغد فصاعدًا بتوقيت القاهرة.','Choose tomorrow or later in Cairo time.')
    case 'none': return t('لا توجد حصص مجدولة من هذا التاريخ. اختر تاريخًا أبكر.','No lessons scheduled from this date. Choose an earlier date.')
    case 'group': return t('افصل الطالب من الحصص الجماعية أولًا.','Remove the student from scheduled groups first.')
    case 'limit': return t('اختر تاريخًا لاحقًا ليشمل النقل ٤٩٨ حصة أو أقل.','Choose a later date to include at most 498 lessons.')
    case 'review': return t('راجع الطلبات المفتوحة والحصص الموسمية والحضور قبل النقل.','Review open requests, seasonal lessons and attendance before transferring.')
    case 'late': return t('بدأت حصة أو تعذّر تحديد وقتها. راجع الجدول واختر تاريخًا لاحقًا.','A lesson started or its time is ambiguous. Review the timetable and choose a later date.')
    case 'approval': return t('لم يُعتمد تقسيم الأجر في الموعد. لم يتم النقل.','The salary split was not approved in time. No transfer took place.')
    case 'unavailable': return t('لا تتوفر مواعيد منشورة تغطي كل الحصص في نفس الأيام. راجع إتاحة المعلمين أو اختر تاريخًا آخر.','No available teacher covers every lesson on the same dates. Check published openings or choose another date.')
    default: return t('تغيّر الجدول أو بيانات النقل. راجع المواعيد مجددًا.','Transfer details or availability changed. Review the times again.')
  }
}
function status(t:T,plan:Entry) {
  switch (plan.fields.status) {
    case 'scheduled': return t('نقل مجدول','Transfer scheduled')
    case 'executed': return t('تم النقل','Transferred')
    case 'cancelled': return t('أُلغي النقل','Transfer cancelled')
    default: return t('توقف النقل للمراجعة','Transfer blocked')
  }
}
function Shares({p,plan,split}:{p:P;plan:Entry;split:Entry['fields']}) {
  const {t}=p
  return <Stack gap={6}>
    <Facts items={[[t('إجمالي الأجر','Total salary'),money(split.total,split.currency)],
      [staffName(p,plan.fields.from),money(split.previous,split.currency)],
      [staffName(p,plan.staffId!),money(split.next,split.currency)]]}/>
    <Hint>{t('سجل للمراجعة اليدوية فقط. لا يغيّر الرواتب ولا يصرف أي مبلغ.','For manual review only. This does not adjust payroll or send money.')}</Hint>
  </Stack>
}

function Unfinished({p,student}:{p:P;student:Student}) {
  const classes=strandedClasses(p.data,student)
  return classes.length ? <NoticeBox text={p.t('حصص جماعية سابقة ينقصها تقرير لزملاء الطالب: ','Past group lessons missing a classmate’s report: ')+classes.length+
    p.t('. ينتظر النقل المجدول حتى ينشرها المعلم الحالي، ويتوقف لو بدأت أول حصة قبل ذلك.','. The scheduled transfer waits until the current teacher publishes them, and stops if the first lesson starts before that.')}/> : null
}

function Details({p,plan}:{p:P;plan:Entry}) {
  const {t,lang}=p
  const moves=readMoves(plan)
  return <Stack>
    <Facts items={[[t('المعلم الحالي قبل النقل','Previous teacher'),staffName(p,plan.fields.from)],
      [t('المعلم الجديد','New teacher'),staffName(p,plan.staffId!)],
      [t('تاريخ النقل بتوقيت القاهرة','Effective date in Cairo'),fullDate(plan.fields.effective,lang)],
      [t('الحصص المشمولة','Lessons included'),moves.length]]}/>
    <Rows p={p} items={moves} limit={8} empty="" render={m=><ListRow title={join(fullDate(m.date,lang),m.duration+t(' دقيقة',' min'))}
      detail={m.time===m.from ? join(timeLabel(m.time,lang),t('نفس الموعد','Same time')) :
        join(t('قبل ','Before ')+timeLabel(m.from,lang),t('بعد ','After ')+timeLabel(m.time,lang))}/>}/>
  </Stack>
}

function Wizard({p,student}:{p:P;student:Student}) {
  const {t,data,actor,lang}=p
  const {busy,apply,issue,clear}=useSave(p)
  const [effective,setDate]=useState(()=>plusDays(today(),1))
  const [selected,select]=useState('')
  const [include,setInclude]=useState(false)
  const [currency,setCurrency]=useState<Currency>('EGP')
  const [total,setTotal]=useState('')
  const [previous,setPrevious]=useState('')
  const [preview,setPreview]=useState<Entry[]>()
  const manager=actor.role==='manager'
  const day=today()
  const result=useMemo(()=>search(data,student,effective,new Date()),[data,student,effective,day])
  const chosen=selected ? result.choices.find(c=>c.id===selected) : result.choices[0]
  const split=manager && include ? splitAmount(total,previous,currency) : undefined
  if (preview) {
    const [plan,record]=preview
    const changed=!checkedChanges(actor,data,preview,new Date())
    return <Card>
      <Title>{t('مراجعة النقل','Review transfer')}</Title>
      <Details p={p} plan={plan}/>
      <NoticeBox text={t('ستبقى الحصص السابقة كما هي. عند التنفيذ تُحذف بيانات الاجتماع القديمة من الحصص المنقولة. أضف روابط المعلم الجديد بعدها.',
        'Earlier lessons stay unchanged. Old meeting details are removed from transferred lessons. Add the new teacher’s links afterwards.')}/>
      {record && manager && <Shares p={p} plan={plan} split={record.fields}/>}
      <Hint>{t('نراجع التعارضات عند التنفيذ. إذا تعذّر تطبيق هذه المواعيد يتوقف النقل دون تغيير الجدول.',
        'We recheck for conflicts on the effective date. If these times are unavailable the timetable stays unchanged.')}</Hint>
      {record && <NoticeBox text={t('بعد الجدولة اعتمد التقسيم قبل تاريخ النقل، وإلا يتوقف النقل.','After scheduling, approve the split before the effective date or the transfer will be blocked.')}/>}
      {changed && <NoticeBox tone="error" text={explain(t,'changed')}/>}
      {issue}
      <Row wrap>
        <Button label={t('تأكيد جدولة النقل','Confirm scheduled transfer')} disabled={busy || changed}
          onPress={()=>apply(checkedChanges(actor,data,preview,new Date())??explain(t,'changed'),
            t('تمت جدولة النقل','Transfer scheduled'),()=>setPreview(undefined))}/>
        <Button variant="outline" label={t('تعديل الاختيارات','Edit choices')} disabled={busy} onPress={()=>{clear();setPreview(undefined)}}/>
      </Row>
    </Card>
  }
  return <Card>
    <Title>{t('١. متى يبدأ النقل؟','1. When should the transfer start?')}</Title>
    <DayInput t={t} label={t('تاريخ النقل بتوقيت القاهرة','Effective date in Cairo')} value={effective}
      onChange={v=>{setDate(v);select('')}}/>
    {result.issue ? <>
      <NoticeBox text={explain(t,result.issue)}/>
      {result.issue==='unavailable' && <Button variant="outline" label={t('مراجعة المواعيد المتاحة','Check teacher availability')} onPress={()=>p.go('availability')}/>}
    </> : <>
      <Unfinished p={p} student={student}/>
      <Title>{t('٢. اختر معلمًا','2. Choose a teacher')}</Title>
      <Hint>{t('نفس الأيام والمدد، بترتيب أقل فرق إجمالي في المواعيد.','Same dates and durations, ranked by total minutes changed.')}</Hint>
      <Rows p={p} items={result.choices} limit={6} empty="" render={(c,i)=>{
        const first=c.moves[0]
        return <ListRow first={i===0?t('الأقرب','Closest'):undefined} title={staffName(p,c.id)}
          detail={join(fullDate(first.lesson.date,lang),timeLabel(first.time,lang),
            c.minutes ? c.shifted+t(' حصص يتغير موعدها، ',' lessons shifted, ')+c.minutes+t(' دقيقة إجمالًا',' min total') :
              t('نفس المواعيد تمامًا','All times match'))}
          action={<Choice label={chosen?.id===c.id?t('محدد','Selected'):t('اختيار','Select')} selected={chosen?.id===c.id} onPress={()=>select(c.id)}/>}/>
      }}/>
      {manager && <>
        <Choice label={t('تسجيل تقسيم الأجر بين المعلمين (اختياري)','Record a salary split (optional)')}
          selected={include} onPress={()=>setInclude(!include)}/>
        {include && <Stack>
          <Filters label={t('العملة','Currency')} options={[[ 'EGP',t('جنيه مصري','EGP')],['USD',t('دولار أمريكي','USD')]] as const}
            value={currency} onChange={setCurrency}/>
          <Columns>
            <Field label={t('إجمالي الأجر','Total salary')+' · '+currency} value={total} onChangeText={setTotal} keyboardType="decimal-pad" maxLength={20}/>
            <Field label={join(t('نصيب المعلم السابق','Previous teacher’s share'),staffName(p,student.teacherId))}
              value={previous} onChangeText={setPrevious} keyboardType="decimal-pad" maxLength={20}/>
          </Columns>
          {split ? <NoticeBox text={join(t('نصيب المعلم الجديد','New teacher’s share'),money(split.next,currency))}/> :
            <Hint>{t('اكتب مبلغين موجبين حتى منزلتين عشريتين. يجب أن يكون النصيب أقل من الإجمالي.',
              'Enter positive amounts with up to two decimal places. The share must be less than the total.')}</Hint>}
        </Stack>}
      </>}
      <Button label={t('مراجعة النقل','Review transfer')} disabled={!chosen || busy || (include && !split)}
        onPress={()=>chosen && setPreview(schedule(actor,student,effective,chosen,new Date(),split))}/>
    </>}
  </Card>
}

function RecordCard({p,plan}:{p:P;plan:Entry}) {
  const {actor,data,t,lang}=p
  const {busy,issue,apply}=useSave(p)
  const [confirm,setConfirm]=useState(false)
  const [open,setOpen]=useState(false)
  const pending=plan.fields.status==='scheduled'
  const split=actor.role==='manager' && data.entries.find(e=>e.kind==='transferSplit' && e.fields.transferId===plan.id)
  const voided=['cancelled','blocked'].includes(plan.fields.status)
  function save(row:Entry,message:string) {
    apply(checkedChanges(actor,data,[row],new Date())??explain(t,'changed'),message,()=>setConfirm(false))
  }
  return <Card>
    <ListRow title={status(t,plan)} detail={join(fullDate(plan.fields.effective,lang),staffName(p,plan.fields.from),
      t('إلى ','to ')+staffName(p,plan.staffId!))}
      action={!pending && <Button variant="outline" label={open?t('إخفاء التفاصيل','Hide details'):t('تفاصيل النقل','Transfer details')} onPress={()=>setOpen(!open)}/>}/>
    {plan.fields.reason && open && <NoticeBox text={explain(t,plan.fields.reason)}/>}
    {plan.fields.status==='executed' && open && readMoves(plan).some(m=>data.lessons.some(l=>
      l.id===m.id && l.activity==='online' && l.status==='scheduled' && !l.meetingUrl && !l.browserUrl && !l.meetingId)) &&
      <Button variant="outline" label={t('مراجعة روابط الحصص مع المعلم الجديد','Check new meeting links')}
        onPress={()=>p.go('schedule')}/>}
    {(pending || open) && <>
      <Details p={p} plan={plan}/>
      {pending && data.students.filter(s=>s.id===plan.studentId).map(s=><Unfinished key={s.id} p={p} student={s}/>)}
      <Hint>{join(t('جدوله','Scheduled by'),staffName(p,plan.authorId),timestamp(lang,plan.createdAt),
        plan.fields.cancelledBy && staffName(p,plan.fields.cancelledBy),plan.updatedAt && timestamp(lang,plan.updatedAt))}</Hint>
      {split && <Stack>
        <Title>{t('تقسيم الأجر','Salary split')}</Title>
        <Shares p={p} plan={plan} split={split.fields}/>
        {voided && <Tag tone="gray" label={t('غير سارٍ لأن النقل لم يتم','Void because the transfer did not occur')}/>}
        {split.fields.status==='approved' ? <Hint>{join(t('اعتمده','Approved by'),staffName(p,split.fields.approvedBy),
          split.updatedAt && timestamp(lang,split.updatedAt))}</Hint> : pending && !confirm && <>
          <NoticeBox text={t('اعتمد التقسيم قبل تاريخ النقل، وإلا يتوقف النقل.','Approve before the effective date or the transfer will be blocked.')}/>
          <Button label={t('اعتماد تقسيم الأجر','Approve salary split')} disabled={busy}
            onPress={()=>save(approve(split,actor,new Date()),t('تم اعتماد التقسيم فقط','Split approved for review'))}/>
        </>}
      </Stack>}
      {issue}
      {pending && (actor.role==='manager' || actor.id===plan.authorId) && (confirm ?
        <Stack>
          <NoticeBox text={t('سيبقى الطالب مع معلمه الحالي ويلغى أي تقسيم مرتبط بالنقل.','The current teacher will remain and any related split will be void.')}/>
          <Row wrap>
            <Button variant="danger" label={t('تأكيد إلغاء النقل','Confirm cancellation')} disabled={busy}
              onPress={()=>save(cancel(plan,actor,new Date()),t('أُلغي النقل','Transfer cancelled'))}/>
            <Button variant="outline" label={t('الإبقاء على النقل','Keep transfer')} onPress={()=>setConfirm(false)} disabled={busy}/>
          </Row>
        </Stack> : <Button variant="outline" label={t('إلغاء النقل','Cancel transfer')} disabled={busy} onPress={()=>setConfirm(true)}/>)}
    </>}
  </Card>
}

export function Transfer({p,student}:{p:P;student:Student}) {
  const history=p.data.entries.filter(e=>e.kind==='studentTransfer' && e.studentId===student.id && canRead(p.actor,e,p.data))
    .sort((a,b)=>b.createdAt.localeCompare(a.createdAt))
  const pending=history.find(e=>e.fields.status==='scheduled')
  return <Stack>
    {!pending && history[0]?.fields.status==='blocked' && <NoticeBox text={explain(p.t,history[0].fields.reason)}/>}
    {pending ? <RecordCard key={pending.id} p={p} plan={pending}/> : <Wizard p={p} student={student}/>}
    {history.some(e=>e!==pending) && <Rows p={p} items={history.filter(e=>e!==pending)} limit={4} empty=""
      render={plan=><RecordCard p={p} plan={plan}/>}/>}
  </Stack>
}
