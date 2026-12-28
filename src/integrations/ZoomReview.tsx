import React,{useRef,useState} from 'react'
import type {Entry,Lesson,Mutation,ScreenProps,T} from '../core/types'
import {fullDate,normalize,timeLabel} from '../core/time'
import {Button,c,Card,Choice,Field,Line,NoticeBox,Row,Section,Stack,Txt} from '../ui'
import type {Finding} from './client'
import {askQuestion,canAsk,canRead,closeQuestion,maxClarification,openQuestion,questionLesson,
  replyToQuestion,validClarification} from './clarifications'
import {person,stamp} from './labels'

type Props={p:ScreenProps;locked:boolean}
type QuestionProps=Props & {entry:Entry}

// Describe the discrepancy without forwarding the manager's private note,
// participant information, a meeting link or the Zoom review token.
function suggestedQuestion(t:T,finding?:Finding) {
  switch(finding) {
    case 'conflict':return t('ظهر دخول محتمل مع تسجيل الغياب أو الاعتذار. هل حضر الطالب؟','Zoom suggests the student joined, but the register shows an absence or excuse. Did the student attend?')
    case 'noMatch':return t('الحضور مسجّل ولم نتأكد منه في زووم. كيف حضر الطالب؟','We could not confirm the recorded attendance in Zoom. How did the student join?')
    case 'missingRecord':return t('لم نجد سجل حضور لهذه الحصة. هل حضر الطالب؟','There is no attendance record for this lesson. Did the student attend?')
    default:return t('تعذّر التحقق من الحضور في زووم. هل حضر الطالب هذه الحصة؟','We could not verify attendance in Zoom. Did the student attend this lesson?')
  }
}

function useSave({p,locked}:Props) {
  const lock=useRef(false)
  const [failed,setFailed]=useState(false)
  async function save(changes:Mutation[],success:string) {
    if (lock.current || locked) return
    lock.current=true
    setFailed(false)
    try {
      if (!changes.length || !await p.save(changes)) {setFailed(true);return}
      p.toast(success)
      return true
    } catch {setFailed(true)}
    finally {lock.current=false}
  }
  const error=failed && <NoticeBox tone="error" text={p.t('لم يُحفظ التعديل. راجع بيانات الحصة وحاول مجددًا.','Could not save. Check the lesson details and try again.')}/>
  return {save,error}
}

type AskProps=Props & {lesson:Lesson;studentId:string;finding?:Finding;previous?:Entry;onEdit:(editing:boolean)=>void}
export function AskTeacher({p,locked,lesson,studentId,finding,previous,onEdit}:AskProps) {
  const {actor,data,t}=p
  const [open,setOpen]=useState(false)
  const editing=useRef(false)
  const toggle=(show:boolean)=>{editing.current=show;setOpen(show);onEdit(show)}
  const [text,setText]=useState(()=>previous?'':suggestedQuestion(t,finding))
  const {save,error}=useSave({p,locked})
  if (actor.role!=='manager' || finding==='consistent') return null
  const active=openQuestion(data,lesson.id,studentId)
  if (active && !previous) return <Txt color={c.blue} weight="medium">{active.fields.state==='answered'
    ? t('وصل ردّ المعلّم. راجعه في أسئلة الحضور.','Teacher replied. See attendance questions.')
    : t('بانتظار ردّ المعلّم','Waiting for the teacher')}</Txt>
  if (!canAsk(data,lesson,studentId)) return <Txt size={14} color={c.muted}>
    {t('راجع موعد الحصة وتكليف المعلّم قبل طلب التوضيح.','Check the lesson time and teacher assignment before asking.')}</Txt>
  if (!open) {
    const history=!previous && data.entries.some(e=>e.kind==='zoomClarification' && e.fields.state==='closed' &&
      e.studentId===studentId && e.fields.lessonId===lesson.id && questionLesson(data,e)===lesson)
    return <Stack gap={4}>
      {history && <Txt size={14} color={c.muted}>{t('يوجد سؤال سابق لهذه الحصة في الأرشيف.','A previous question for this lesson is in the archive.')}</Txt>}
      <Button compact accent="messages" variant="outline" disabled={locked}
        label={previous || history?t('طلب توضيح آخر','Ask again'):t('طلب توضيح من المعلّم','Ask the teacher')}
        onPress={()=>toggle(true)}/>
    </Stack>
  }
  const valid=validClarification(text.trim())
  async function send() {
    if (!editing.current || !valid) return
    const sent=await save(askQuestion(data,actor,lesson.id,studentId,text,previous),
      t('أُرسل السؤال للمعلّم داخل أوتاد.','Question sent to the teacher in Awtad.'))
    if (sent) {toggle(false);setText(previous?'':suggestedQuestion(t,finding))}
  }
  return <Stack gap={8}>
    <Txt weight="medium">{t('إلى','To')} · {person(p,lesson.teacherId)} · {t('داخل أوتاد فقط','In Awtad only')}</Txt>
    {previous && <Txt size={14}>{t('سيُحفظ الرد السابق في الأرشيف عند إرسال السؤال الجديد.','Sending a new question will archive the previous reply.')}</Txt>}
    <Field label={t('السؤال للمعلّم','Question for the teacher')} value={text} onChangeText={setText}
      multiline maxLength={maxClarification} editable={!locked}
      error={text && !valid?t('اكتب سؤالًا بنص عادي.','Enter a plain text question.'):undefined}
      hint={t('سيظهر السؤال مع اسم الطالب وموعد الحصة. تجنّب بيانات الاتصال.','The teacher sees this question, the student and the lesson time. Omit contact details.')}/>
    {error}
    <Row wrap>
      <Button accent="messages" disabled={locked || !valid} label={t('إرسال السؤال داخل أوتاد','Send question in Awtad')} onPress={send}/>
      <Button compact variant="text" disabled={locked} label={t('رجوع','Back')} onPress={()=>toggle(false)}/>
    </Row>
  </Stack>
}

function TeacherReply({p,locked,entry}:QuestionProps) {
  const {t}=p
  const [reply,setReply]=useState('')
  const {save,error}=useSave({p,locked})
  const valid=validClarification(reply.trim())
  return <Stack gap={8}>
    <Field label={t('توضيحك للمدير','Your reply to the manager')} multiline value={reply} onChangeText={setReply}
      editable={!locked} maxLength={maxClarification}
      hint={t('اكتب ما حدث في الحصة دون بيانات اتصال.','Explain what happened in the lesson. Omit contact details.')}
      error={reply && !valid?t('اكتب ردًّا بنص عادي.','Enter a plain text reply.'):undefined}/>
    {error}
    <Button accent="messages" disabled={locked || !valid} label={t('إرسال الرد للمدير','Send reply to manager')}
      onPress={()=>save(replyToQuestion(p.data,p.actor,entry.id,reply),t('وصل ردّك إلى المدير داخل أوتاد.','Your reply was sent to the manager in Awtad.'))}/>
  </Stack>
}

function ManagerActions({p,locked,entry}:QuestionProps) {
  const {actor,data,t}=p
  const {save,error}=useSave({p,locked})
  const [confirm,setConfirm]=useState(false)
  const [editing,setEditing]=useState(false)
  const pending=entry.fields.state==='pending'
  const lesson=questionLesson(data,entry)
  const assigned=lesson && canAsk(data,lesson,entry.studentId!)
  return <Stack gap={7}>
    {!assigned && <Txt color={c.amber}>{t('تغيّرت الحصة أو تكليف المعلّم. يمكنك إغلاق الطلب.','The lesson or teacher assignment changed. You can close this request.')}</Txt>}
    {pending && confirm && <Txt>{t('سيختفي السؤال من مهام المعلّم ويُحفظ دون ردّ.','The question will leave the teacher’s tasks and be archived without a reply.')}</Txt>}
    {error}
    {(!editing || !assigned) && <Row wrap>
      {pending && !confirm ? <Button compact disabled={locked} variant="outline" label={t('سحب السؤال','Withdraw question')} onPress={()=>setConfirm(true)}/> :
        <Button compact disabled={locked} accent="reports" label={pending?t('تأكيد السحب','Confirm withdrawal'):t('إغلاق وحفظ في الأرشيف','Close and archive')}
          onPress={()=>save(closeQuestion(actor,entry),t('حُفظ السؤال في الأرشيف.','Question archived.'))}/>}
      {pending && confirm && <Button compact variant="text" disabled={locked} label={t('رجوع','Back')} onPress={()=>setConfirm(false)}/>}
    </Row>}
    {!pending && assigned && <AskTeacher p={p} locked={locked} lesson={lesson} studentId={entry.studentId!} previous={entry} onEdit={setEditing}/>}
  </Stack>
}

function QuestionRow({p,locked,entry}:QuestionProps) {
  const {t,lang}=p
  const {fields,staffId,studentId,createdAt,updatedAt}=entry
  const manager=p.actor.role==='manager'
  return <Stack gap={6}>
    <Line/>
    <Txt weight="bold">{person(p,studentId!)}{manager && ' · '+person(p,staffId!)}</Txt>
    <Txt color={c.blue}>{fullDate(fields.date,lang)} · {timeLabel(fields.time,lang)} · {fields.duration} {t('دقيقة','min')}</Txt>
    <Txt size={14} color={c.muted}>{manager ? person(p,entry.authorId) : t('سؤال المدير','Manager question')} · {stamp(p,createdAt)}</Txt>
    <Txt natural selectable>{fields.question}</Txt>
    {manager && !!fields.reply && <Stack gap={2}>
      <Txt weight="medium" color={c.success}>{t('ردّ المعلّم','Teacher reply')} · {stamp(p,fields.answeredAt||updatedAt!)}</Txt>
      <Txt natural selectable>{fields.reply}</Txt>
    </Stack>}
    {manager ? fields.state==='closed' ?
      <Txt size={14} color={c.muted}>{fields.reply?t('أغلقه','Closed by'):t('سحبه','Withdrawn by')} · {person(p,fields.closedBy)} · {stamp(p,updatedAt!)}</Txt> :
      <ManagerActions p={p} locked={locked} entry={entry}/> :
      <TeacherReply p={p} locked={locked} entry={entry}/>}
  </Stack>
}

const states=['answered','pending','closed'] as const
type State=typeof states[number]
function stateLabel(state:State,t:T) {
  switch(state) {
    case 'answered':return t('ردود للمراجعة','Replies to review')
    case 'pending':return t('بانتظار المعلّم','Awaiting teacher')
    case 'closed':return t('الأرشيف','Archive')
  }
}

function Questions({p,locked}:Props) {
  const {t,actor,data}=p
  const manager=actor.role==='manager'
  const entries=data.entries.filter(e=>canRead(actor,e,data))
  const [tab,setTab]=useState<State>()
  const [search,setSearch]=useState('')
  const [limit,setLimit]=useState(6)
  const current=tab??(entries.some(e=>e.fields.state==='answered')?'answered':'pending')
  const needle=normalize(search)
  const rows=entries.filter(e=>e.fields.state===current && (!needle ||
    normalize([person(p,e.studentId!),person(p,e.staffId!),e.fields.date,e.fields.question,e.fields.reply].join(' ')).includes(needle)))
    .sort((a,b)=>{
      if (current==='pending') return a.createdAt.localeCompare(b.createdAt)
      return (a.updatedAt??'').localeCompare(b.updatedAt??'')*(current==='closed'?-1:1)
    })
  if (manager && !entries.length) return null
  return <Card testID="zoom-questions">
    <Section title={manager?t('أسئلة الحضور','Attendance questions'):t('توضيحات حضور زووم','Zoom attendance questions')+' · '+entries.length}
      subtitle={manager?t('كل الشهور · بتوقيت القاهرة','All months · Cairo time'):
        t('ردّك للمدير فقط. يبقى سجل الحضور كما هو. المواعيد بتوقيت القاهرة.','Only managers see your reply. Attendance stays unchanged. Times are in Cairo.')}/>
    {manager && <Row wrap>{states.map(state=><Choice key={state} accent="reports"
      label={stateLabel(state,t)+' · '+entries.filter(e=>e.fields.state===state).length}
      selected={state===current} disabled={locked} onPress={()=>{setTab(state);setSearch('');setLimit(6)}}/>)}</Row>}
    {manager && (entries.length>6 || current==='closed' || !!search) &&
      <Field label={t('ابحث بالاسم أو نص السؤال أو الرد','Find a name, question or reply')}
        editable={!locked} value={search} onChangeText={v=>{setSearch(v);setLimit(6)}}/>}
    {!rows.length && <Txt color={c.muted}>{manager?t('لا توجد أسئلة مطابقة.','No matching questions.'):
      t('لا توجد أسئلة حضور بانتظار ردّك.','No attendance questions need your reply.')}</Txt>}
    {rows.slice(0,limit).map(e=><QuestionRow p={p} locked={locked} key={e.id} entry={e}/>)}
    {rows.length>limit && <Button compact variant="outline" label={t('عرض المزيد','Show more')+' · '+limit+' / '+rows.length}
      onPress={()=>setLimit(limit+6)}/>}
  </Card>
}

export function ManagerQuestions(props:Props) {
  if (props.p.actor.role!=='manager') return null
  return <Questions {...props}/>
}

export function ZoomReview(p:ScreenProps) {
  if (p.actor.role!=='teacher') return null
  return <Questions key={p.actor.id+String(p.demo)} p={p} locked={p.busy}/>
}
