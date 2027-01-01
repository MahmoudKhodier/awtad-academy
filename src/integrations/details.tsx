import React,{useState} from 'react'
import type {ScreenProps,T} from '../core/types'
import {fullDate} from '../core/time'
import {money} from '../finance/money'
import {Button,c,Field,Line,NoticeBox,Row,Stack,Txt} from '../ui'
import {pick} from '../ui/palette'
import type {FinanceLine,IntegrationInput,IntegrationResult,Reconciliation,ScheduleLine} from './client'
import {findingLabel} from './feedback'
import {totals} from './model'
import {lessonLabel,person,stamp} from './labels'
import {AskTeacher} from './ZoomReview'

function attendanceLabel(value:Reconciliation['attendance'],t:T) {
  switch(value) {
    case 'absent':return t('غائب','Absent')
    case 'excused':return t('بعذر','Excused')
    case 'late':return t('متأخر','Late')
    case 'present':return t('حاضر','Present')
    default:return t('لم يُسجّل','Unrecorded')
  }
}
type Props={p:ScreenProps; locked:boolean; run:(payload:IntegrationInput)=>Promise<IntegrationResult|undefined>}

function ReviewLine({p,row,locked,run,reviewed}:Props & {row:Reconciliation;reviewed:()=>void}) {
  const {t}=p
  const [text,setText]=useState('')
  const [open,setOpen]=useState(false)
  const [asking,setAsking]=useState(false)
  const [saved,setSaved]=useState<string>()
  const explanation=saved??row.explanation
  const lesson=p.data.lessons.find(l=>l.id===row.lessonId)
  const note=async()=>{
    if (!row.review) return
    const result=await run({action:'explain',ticket:row.review,explanation:text.trim()})
    if (result?.kind==='done') {setSaved(text.trim());reviewed()}
  }
  return <Stack gap={7}>
    <Line/>
    <Txt weight="bold">{person(p,row.studentId)}</Txt>
    <Txt size={14}>{lesson ? lessonLabel(p,lesson) : row.lessonId}</Txt>
    <Txt size={14}>{t('سجل المعلّم','Teacher record')} · {attendanceLabel(row.attendance,t)}
      {row.joined!==undefined && ('  /  '+(row.joined?t('ظهر بريد مطابق','Email matched'):t('لم نجد بريدًا مطابقًا','No email match')))}</Txt>
    <Txt weight="medium" color={row.finding==='consistent'?c.forest:c.amber}>{findingLabel(row.finding,t)}</Txt>
    {lesson && !open && row.finding!=='consistent' &&
      <AskTeacher p={p} locked={locked} lesson={lesson} studentId={row.studentId} finding={row.finding} onEdit={setAsking}/>}
    {explanation ? <Stack gap={3}>
      <Txt color={c.muted}>{t('توضيح المدير','Manager note')} · {row.reviewer?person(p,row.reviewer):p.actor.name}
        {row.reviewedAt?' · '+stamp(p,row.reviewedAt):''}</Txt>
      <Txt natural>{explanation}</Txt>
    </Stack> : !!row.review && !p.demo && !asking && (open ? <Stack gap={8}>
      <Field label={t('سبب الاختلاف بعد المراجعة','Explanation after review')} multiline value={text} onChangeText={setText}
        maxLength={1000} editable={!locked}/>
      <Row wrap><Button compact label={t('تأكيد حفظ التوضيح فقط','Confirm and save note only')} onPress={note}
        disabled={locked || !text.trim()}/>
        <Button compact variant="text" label={t('رجوع','Back')} onPress={()=>setOpen(false)} disabled={locked}/></Row>
    </Stack> : <Button variant="outline" compact label={t('إضافة توضيح','Add explanation')} onPress={()=>setOpen(true)} disabled={locked}/>)}
  </Stack>
}

function More({count,shown,setShown,t}:{count:number;shown:number;setShown:(v:number)=>void;t:T}) {
  return shown<count ? <Button compact variant="outline" label={t('عرض المزيد','Show more')+' · '+shown+' / '+count} onPress={()=>setShown(shown+25)}/> : null
}

export function AttendanceRows({rows,...props}:Props & {rows:Reconciliation[]}) {
  const {t}=props.p
  const [shown,setShown]=useState(25)
  const [finished,setFinished]=useState<string[]>([])
  const discrepancies=rows.filter(row=>row.finding!=='consistent')
  const ordered=[...discrepancies,...rows.filter(row=>row.finding==='consistent')]
  return <Stack gap={12}>
    <NoticeBox text={t('مطابقة بالبريد فقط. لا يتغيّر الحضور أو الدرجات أو الرواتب.','Email matching only. Attendance, grades and payroll stay unchanged.')}/>
    <Txt weight="bold">{props.p.demo?t('حالات للمراجعة','Sample discrepancies'):t('اختلافات بلا توضيح من المدير','Discrepancies without a manager note')} · {discrepancies.filter(row=>!row.explanation && !finished.includes(row.review??'')).length} / {rows.length}</Txt>
    {ordered.slice(0,shown).map(row=><ReviewLine {...props} row={row} reviewed={()=>setFinished(keys=>[...keys,row.review!])} key={row.review??row.lessonId+'/'+row.studentId}/>)}
    <More count={ordered.length} shown={shown} setShown={setShown} t={t}/>
  </Stack>
}

export function FinanceRows({p,rows}:{p:ScreenProps;rows:FinanceLine[]}) {
  const {t}=p
  const [shown,setShown]=useState(25)
  return <Stack gap={10}>
    <Txt weight="bold" color={pick('#98430C','#FFBE8A')}>{t('عدد الحركات','Rows')} · {rows.length}</Txt>
    {totals(rows).map(({currency,income,expense})=><Stack gap={2} key={currency}>
      <Txt weight="bold">{t('إيرادات','Income')} · {money(income,currency)}</Txt>
      <Txt weight="bold">{t('مصروفات','Expenses')} · {money(expense,currency)}</Txt>
    </Stack>)}
    {rows.slice(0,shown).map(line=><Stack gap={4} key={line.reference}>
      <Line/><Row wrap style={{justifyContent:'space-between'}}>
        <Txt weight="medium">{line.direction==='income'?t('إيراد','Income'):t('مصروف','Expense')}</Txt>
        <Txt weight="bold">{money(line.amountMinor,line.currency)}</Txt>
      </Row>
      <Txt natural>{line.description}</Txt>
      <Txt size={14} color={c.muted}>{fullDate(line.date,p.lang)} · {line.reference}</Txt>
    </Stack>)}
    <More count={rows.length} shown={shown} setShown={setShown} t={t}/>
  </Stack>
}

export function ScheduleRows({p,rows,unchanged}:{p:ScreenProps;rows:ScheduleLine[];unchanged:number}) {
  const {t}=p
  const [shown,setShown]=useState(25)
  const added=rows.filter(line=>!line.previous).length
  return <Stack gap={10}>
    <Txt weight="bold" color={c.blue}>{t('جديدة','New')} {added} · {t('معدّلة','Edited')} {rows.length-added} · {t('دون تغيير','Unchanged')} {unchanged}</Txt>
    <Txt size={14}>{t('توقيت القاهرة. الحصص غير الواردة تبقى في الجدول.','Cairo time. Unlisted lessons stay in the schedule.')}</Txt>
    {rows.slice(0,shown).map(({lesson,previous})=><Stack key={lesson.id} gap={4}>
      <Line/><Txt weight="bold">{previous?t('تعديل','Edit'):t('إضافة','Add')} · {lesson.id} · {lesson.activity}</Txt>
      <Txt>{person(p,lesson.teacherId)} · {lesson.studentIds.map(s=>person(p,s)).join('، ')}</Txt>
      {previous && <Txt color={c.muted}>{t('قبل','Before')} · {previous.date} · {previous.time} · {previous.duration} {t('دقيقة','min')} · {previous.title} / {previous.titleEn}</Txt>}
      <Txt>{t('بعد','After')} · {lesson.date} · {lesson.time} · {lesson.duration} {t('دقيقة','min')} · {lesson.title} / {lesson.titleEn}</Txt>
    </Stack>)}
    <More count={rows.length} shown={shown} setShown={setShown} t={t}/>
  </Stack>
}
