import { FeeEditor } from '../requests/FeeEditor'
import { BookingFacts, useBookingBoundary } from '../requests/BookingFacts'
import { currentTerms } from '../requests/reservations'
import { countersFor, evidence, expired } from '../requests/booking'
import { acceptsReceiptRequest, followUpLabel, receiptFollowUps } from '../requests/followUp'
import { companionRequests, reasons } from '../requests/weekly'
import React, { useState } from 'react'
import { MessagesSquare, ReceiptText } from 'lucide-react-native'
import type { Student, Ticket } from '../core/types'
import { clockAt, dayLabel, fullDate, plusDays, timeLabel, today, uid } from '../core/time'
import { lessonStart } from '../core/lessonTime'
import { contactMethod, officeReply } from '../requests/scope'
import { useClock } from '../requests/shared'
import { reviewStop, stopDate, stopIssue } from '../requests/stops'
import { accents, Button, c, Card, Choice, Field, NoticeBox, Row, Stack, Tag, Txt, useLayout } from '../ui'
import { Columns, DayInput, Fact, Facts, Filters, Hint, ListRow, Missing, Rows, TimeInput, Title, activityName, join, kindName,
  TimeChoices, bothLanguages, lessonName, lessonWhen, listState, personName, staffName, stale, timestamp, useSave, type P } from './common'
import { guardianNames, requestLookup, studentMatches } from './lookup'
import { requestOrder } from './queue'
import { decideTicket, digits, seriesChoices, siblingMatch, validDay, type Decision } from './rules'
import { TermFields, newTerm } from './subscriptions'
import { withdrawalIssue, withdrawalSummary } from '../requests/withdrawal'
import { renewalIssue } from '../billing/guards'
import { openings } from './availability'
import { officeCalendar } from './placement'
import { isReschedule, moveAction, type AppliedMove } from './reviewRequest'
import { requestActivity, ReviewRequestTimes } from './ReviewRequestTimes'

function TicketStatus({p,ticket,day}:{p:P;ticket:Ticket;day:string}) {
  const {t} = p
  const stop = ticket.status==='pending' && reviewStop(ticket,p.data.subscriptions,day)
  if (stop) {
    if (stop.issue) return <Tag label={t('راجع الاشتراك','Check term')} tone="red"/>
    if (stop.date>day) return <Tag label={t('بانتظار التاريخ المطلوب','Awaiting date')} tone="gray"/>
    return <Tag label={stop.date===day ? t('حان الموعد اليوم','Due today') : t('تجاوز الموعد','Overdue')} tone="amber"/>
  }
  const labels = {pending:t('قيد المراجعة','Pending'),approved:t('مقبول','Approved'),rejected:t('مرفوض','Declined'),cancelled:t('ملغى','Cancelled')}
  return <Tag label={labels[ticket.status]} tone={({pending:'amber',approved:'green',rejected:'red',cancelled:'gray'} as const)[ticket.status]}/>
}
function ChangeLabel({p,ticket}:{p:P;ticket:Ticket}) {
  const {t} = p
  if (!ticket.changeType) return null
  return <Txt weight="medium">{({
    temporary:t('تغيير مؤقت لحصة واحدة','One-time change'),permanent:t('تغيير دائم','Recurring schedule change'),
    duration:t('تغيير المدة','Duration change'),extra:t('حصة إضافية','Extra lesson'),
  })[ticket.changeType]}</Txt>
}

function StopFacts({p,ticket,date}:{p:P;ticket:Ticket;date:string}) {
  const {t,lang} = p
  const original = ticket.stopTerm
  return <Columns width={208}>
    <Fact label={t('تاريخ التوقف المطلوب · القاهرة','Preferred stop date · Cairo')} value={fullDate(date,lang)}/>
    {original && <Fact label={t('الاشتراك الأصلي','Original term')}
      value={join(activityName(t,original.activity),fullDate(original.start,lang)+' – '+fullDate(original.end,lang))}/>}
    {ticket.status==='approved' && ticket.handledAt && <Fact label={t('تاريخ السريان · القاهرة','Effective date · Cairo')}
      value={fullDate(clockAt(new Date(ticket.handledAt)).date,lang)}/>}
  </Columns>
}

function StopNotice({p,stop,day}:{p:P;stop:NonNullable<ReturnType<typeof reviewStop>>;day:string}) {
  const {t,lang} = p
  if (stop.issue) return <NoticeBox tone="error" text={stopIssue(t,stop.issue)+' '+t(
    'راجع المدة مع الأسرة أو ارفض الطلب مع توضيح السبب. لا يمكن تطبيقه على اشتراك آخر.',
    'Check the term with the family or decline with a reason. This request cannot apply to another term.')}/>
  if (stop.date>day) return <NoticeBox text={t('يمكنك الموافقة من ','You can approve from ')+fullDate(stop.date,lang)+t(
    ' بتوقيت القاهرة. اترك الطلب معلّقًا أو ارفضه مع توضيح السبب. لن يتغيّر الاشتراك تلقائيًا.',
    ' (Cairo). Leave pending or decline with a reason. Nothing changes automatically.')}/>
  return <NoticeBox text={t('تسري الموافقة اليوم، ','Approval takes effect today, ')+fullDate(day,lang)+t(
    ' بتوقيت القاهرة. لا أثر رجعي ولا تغيير في مواعيد الحصص.',
    ' (Cairo). No backdating. Lessons stay scheduled.')}/>
}

function Review({p,ticket,student,day,onMove}:{
  p:P;ticket:Ticket;student:Student;day:string;onMove:(move:AppliedMove)=>void
}) {
  const {t,data,lang} = p
  const {kind} = ticket
  const sibling = siblingMatch(data,ticket)
  const lesson = data.lessons.find(l => l.id === ticket.lessonId)
  const [base] = useState({ticket,student,lesson,sibling})
  const [originalLessons] = useState(data.lessons)
  const [originalTerms] = useState(data.subscriptions)
  const [status,setStatus] = useState<Decision['status']>('approved')
  const [response,setResponse] = useState('')
  const [askReceipt,setAskReceipt] = useState(false)
  const stamp=Date.now()
  const follow=receiptFollowUps([ticket],data.entries,stamp,data,p.actor).get(ticket.id)
  const [verified,setVerified] = useState(false)
  const [term,setTerm] = useState(() => newTerm(p,student))
  const [termId,setTermId] = useState(ticket.stopTerm?.id || '')
  const [extraCount,setExtraCount] = useState(String(ticket.requestedWeeks ?? 1))
  const [date,setDate] = useState(ticket.requestedDate || ticket.starts || '')
  const [time,setTime] = useState(ticket.requestedTime || '')
  const held=ticket.booking?.kind==='hold'
  const fixedAnchor=ticket.changeType==='permanent' && !!ticket.booking ? ticket.lessonId : undefined
  const [ids,setIds] = useState<string[]>(()=>fixedAnchor?[fixedAnchor]:ticket.booking?.occurrences?.flatMap(o=>o.id?[o.id]:[])??[])
  const [ack,setAck] = useState(false)
  const [done,setDone] = useState(false)
  const {apply,busy,issue,clear} = useSave(p)
  const moving = kind === 'change' || kind === 'makeup'
  const series = kind === 'change' && (ticket.changeType === 'permanent' || ticket.changeType === 'duration')
  const choices = seriesChoices(data,ticket,day)
  const anchor = choices.find(l => ids.includes(l.id))
  const durationOnly = ticket.changeType === 'duration'
  const available = moving && lesson && !durationOnly && !ticket.requestedTime ?
    openings(officeCalendar(data,stamp,ticket.id),date,ticket.duration || lesson.duration,lesson.teacherId,undefined,undefined,kind === 'change' && ticket.changeType !== 'extra' && lesson.studentIds.length === 1 ? lesson.id : undefined)
      .filter(slot => lessonStart(slot)>stamp) : []
  const stop = reviewStop(ticket,data.subscriptions,day)
  const pendingProof=follow?.state==='submitted' && !!ticket.booking
  const needsReceipt=!!ticket.booking?.amount && follow?.state!=='reviewed'
  const outdated=!currentTerms(data,ticket,stamp,p.actor) || held && (expired(ticket,data.entries,stamp) ||
    durationOnly && !ids.every(id=>choices.some(l=>l.id===id))) || !!fixedAnchor && !choices.some(l=>l.id===fixedAnchor)
  const renewalWarning = kind==='renew' ? renewalIssue(data,term,day,t) : undefined
  const withdrawalWarning=withdrawalIssue(data,ticket,t)
  const blocked = !!withdrawalWarning || !!renewalWarning || !!stop && (!!stop.issue || stop.date>day) || needsReceipt || outdated
  const existing = stop ? stop.term ? [stop.term] : [] :
    data.subscriptions.filter(s => s.studentId === student.id && s.status !== 'expired' && s.end >= day && (kind !== 'pause' || s.status === 'active'))
  const sensitive = kind === 'link' || kind === 'email'
  const approval = status === 'approved'
  const wait = approval && blocked
  const approveChoice = blocked ? t('إبقاء الطلب قيد المراجعة','Leave pending') :
    kind === 'support' ? t('تم التواصل','Resolved') : t('موافقة','Approve')
  const mustConfirm = approval && !blocked && (series || ticket.changeType === 'extra' || kind === 'withdraw' || (moving && (lesson?.studentIds.length ?? 0) > 1))
  const settlement=!approval && !!ticket.booking?.amount && follow?.state==='reviewed'
  const replyLabel=t('الرد الذي يظهر للأسرة','Reply visible to the family')
  const approvalLabel = {
    reactivate:t('إعادة تفعيل الرابط','Restore lesson link'),
    excuse:t('قبول العذر','Accept excuse'),change:t('اعتماد التغيير','Apply change'),makeup:t('حجز التعويض','Book make-up'),
    support:t('حفظ الرد وإغلاق الطلب','Save reply and close'),email:t('اعتماد البريد الجديد','Approve new email'),
    link:t('الموافقة على الربط','Approve link'),pause:t('إيقاف الاشتراك مؤقتًا','Pause subscription'),
    withdraw:t('إنهاء الاشتراك','End subscription'),renew:t('تجديد الاشتراك','Renew subscription'),
  }[kind]
  const decisionLabel=!approval ? t('حفظ الرفض والسبب','Save decline and reason') :
    isReschedule(ticket) ? moveAction(approvalLabel,date,time,lang) : approvalLabel
  function submit() {
    if (settlement && !ack) return
    const currentDay = today()
    const check = (approval && stop && currentDay!==day && t('بدأ يوم جديد في القاهرة. راجع تاريخ السريان ثم أكّد القرار.',
      'A new day has started in Cairo. Check the effective date and confirm again.')) ||
      stale(t,base,{ticket,student,lesson,sibling}) ||
      (approval && series && stale(t,originalLessons.filter(l => ids.includes(l.id)),data.lessons.filter(l => ids.includes(l.id)))) ||
      (approval && termId && stale(t,originalTerms.find(s => s.id === termId),data.subscriptions.find(s => s.id === termId)))
    const decision:Decision = {status,response,receiptRequested:approval && askReceipt,verified,siblingId:sibling?.id,date,time,extraCount:/^\d+$/.test(extraCount) ? Number(extraCount) : NaN,
      occurrenceIds:ids,subscription:kind === 'renew' ? term : existing.find(s => s.id === termId)}
    const result = check || decideTicket(p,ticket.id,decision,currentDay,() => uid('lesson'))
    apply(result,t('حُفظ القرار والرد','Decision and reply saved'),() => {
      const source=series ? anchor : lesson
      if (approval && isReschedule(ticket) && source) {
        onMove({id:ticket.id,before:{date:source.date,time:source.time,duration:source.duration},after:{date,time}})
      }
      setDone(true)
    })
  }
  if (ticket.status !== 'pending' || done) {
    const {visible} = requestLookup(data,p.actor)
    const next = data.tickets.filter(other => other.id !== ticket.id && other.status === 'pending' &&
      visible(other)).sort(requestOrder(data,day).compare)[0]
    return <Card>
      <Title>{t('نتيجة الطلب','Decision')}</Title>
      <TicketStatus p={p} ticket={ticket} day={day}/>
      <Txt>{ticket.handledBy==='booking-clock'?ticket.status==='cancelled'?
        t('انتهت مهلة الإيصال وتحررت المواعيد.','Receipt deadline passed and the times were released.'):
        t('نُقل الموعد وأُبلغت الأسرة والمعلم.','Lesson moved. Family and teacher notified.'):
        ticket.officeContact?officeReply(ticket,t):ticket.response || response || '—'}</Txt>
      {follow && <NoticeBox text={followUpLabel(t,lang,follow)}/>}
      {follow && <Button compact variant="outline" label={t('مراجعة الإيصالات','Review receipts')} onPress={()=>p.go('payments')}/>}
      <Hint>{join(ticket.handledBy && staffName(p,ticket.handledBy),ticket.handledAt && timestamp(lang,ticket.handledAt))}</Hint>
      <Row wrap>
        {next && <Button label={t('الطلب التالي','Next request')} onPress={() => p.go('requests',{id:next.id})}/>}
        <Button variant="outline" label={t('كل الطلبات','All requests')} onPress={() => p.go('requests')}/>
      </Row>
    </Card>
  }
  return <Card>
    <Row gap={8}><MessagesSquare size={21} color={accents.messages.solid}/>
      <Title>{t('٢. القرار والرد للأسرة','2. Decision and family reply')}</Title></Row>
    {follow && ticket.booking && <Stack gap={7}>
      <NoticeBox text={followUpLabel(t,lang,follow)}/>
      <Button label={t('مراجعة الإيصالات','Review receipts')} variant="outline" onPress={()=>p.go('payments')}/>
    </Stack>}
    {outdated && !follow?.issue && <NoticeBox tone="error" text={t('تغيّرت بيانات الحجز. راجع الجدول والاشتراك مع الأسرة قبل القرار.',
      'Booking details have changed. Check the schedule and term with the family before deciding.')}/>}
    {pendingProof && !outdated && <Txt>{t('راجع الإيصال أولًا. تظل المواعيد محفوظة حتى انتهاء المراجعة.',
      'Review the receipt first. Reserved times remain protected during review.')}</Txt>}
    {outdated && (follow?.state==='reviewed' || pendingProof) && <Txt>{t(
      'تواصل مع الأسرة للاتفاق على تسوية المبلغ. سجّل الاتفاق في الرد قبل إغلاق الطلب.',
      'Agree a payment resolution with the family. Record the agreement in your reply before closing the request.')}</Txt>}
    <Filters options={[[ 'approved',approveChoice],['rejected',t('رفض','Decline')]] as const}
      value={status} onChange={v => {setStatus(v);setAck(false);setVerified(false);setAskReceipt(false);clear()}}/>
    {approval && kind === 'reactivate' && <NoticeBox text={t('يعود رابط الأونلاين للطالب بعد الموافقة. يبقى سجل الغياب كما هو.',
      'Approval restores the student’s online lesson link and keeps the absence history.')} />}
    {approval && sensitive && <Stack>
      {kind === 'link' && (sibling ? <Facts items={[[t('الطالب المطابق للرمز','Student matching this code'),personName(lang,sibling)],
        [t('هاتف الملف المطابق','Phone on matched record'),sibling.phone],[t('المعلم','Teacher'),staffName(p,sibling.teacherId)]]}/> :
        <NoticeBox tone="error" text={t('لا يطابق الرمز طالبًا آخر بشكل فريد. لا يمكن الموافقة.', 'The code does not identify one other student. Approval is blocked.')}/>)}
      {kind === 'email' && <Facts items={[[t('البريد الحالي','Current email'),student.email],[t('البريد الجديد','New email'),ticket.requestedEmail]]}/>}
      <NoticeBox text={kind === 'link' ? t('تحقّق من صلة ولي الأمر بالطالبين من مصدر مستقل. الموافقة تمنح حق الاطلاع على ملف الطالب الآخر.',
        'Verify guardianship of both students through a trusted source. Approval grants access to the other student’s profile.') :
        t('تحقّق من هوية ولي الأمر ومن البريد الجديد عبر وسيلة اتصال موثوقة.', 'Verify the guardian’s identity and new email using a trusted contact method.')}/>
      <Choice selected={verified} label={t('تحققت شخصيًا من الهوية والصلاحية','I verified identity and authority')} onPress={() => setVerified(!verified)}/>
    </Stack>}
    {approval && moving && <Stack>
      {!durationOnly && (!ticket.requestedDate || !ticket.requestedTime) && <Columns width={215}>
        {ticket.requestedDate ? <Facts items={[[t('التاريخ المطلوب','Requested date'),dayLabel(ticket.requestedDate,lang)]]}/> :
          <DayInput t={t} label={series ? t('أول موعد جديد','First new date') : t('التاريخ الجديد','New date')} value={date}
            onChange={v => {setDate(v);setAck(false)}}/>}
        {ticket.requestedTime ? <Facts items={[[t('الوقت المطلوب','Requested time'),timeLabel(ticket.requestedTime,lang)]]}/> :
          <TimeInput t={t} value={time} onChange={v => {setTime(v);setAck(false)}}/>}
      </Columns>}
      {!!available.length && <TimeChoices p={p} slots={available} value={time} onChange={time=>{setTime(time);setAck(false)}}/>}
      {held && <Stack gap={5}>
        <Txt weight="bold">{t('كل المواعيد المحجوزة · القاهرة','All reserved times · Cairo')}</Txt>
        {ticket.booking?.occurrences?.map(o=><Hint key={o.date+o.time}>{join(fullDate(o.date,lang),timeLabel(o.time,lang))}</Hint>)}
      </Stack>}
      {!held && ticket.changeType === 'extra' && <Stack gap={6}>
        <Field label={t('عدد الأسابيع الإضافية','Number of extra weeks')} value={extraCount} maxLength={2}
          keyboardType="number-pad" onChangeText={v => {setExtraCount(digits(v));setAck(false)}}/>
        {validDay(date) && /^\d+$/.test(extraCount) && Number(extraCount) > 1 && Number(extraCount) <= 52 &&
          <Hint>{join(t('آخر حصة إضافية','Last extra lesson'),plusDays(date,(Number(extraCount)-1)*7),time)}</Hint>}
      </Stack>}
      {!held && series && <Stack gap={8}>
        <Hint>{durationOnly ? t('حدّد الحصص التي ستتغيّر مدتها. ستبقى المواعيد كما هي.', 'Select lessons for the new duration. Their start times stay the same.') :
          t('حدّد الحصص التي ستتغيّر فقط. أول حصة محددة تأخذ أول موعد جديد.', 'Select only the lessons to change. The first selected lesson takes the first new date.')}</Hint>
        <Rows p={p} items={choices} empty={t('لا توجد حصص قابلة للتعديل من تاريخ البدء','No editable lessons from the start date')} render={item => {
          const chosen = ids.includes(item.id)
          const preview = chosen && anchor && validDay(date) && !durationOnly ? plusDays(date,(Date.parse(item.date)-Date.parse(anchor.date))/86400000) : ''
          return <ListRow title={lessonWhen(lang,item)} detail={join(lessonName(lang,item),item.duration+' '+t('دقيقة','min'),preview && t('الجديد ','New ')+dayLabel(preview,lang),preview && timeLabel(time,lang),
            item.studentIds.length > 1 && t('مجموعة','Group'))} action={<Choice label={chosen ? t('محددة','Selected') : t('تحديد','Select')} selected={chosen}
            disabled={item.id===fixedAnchor} onPress={() => {setIds(chosen ? ids.filter(id => id !== item.id) : [...ids,item.id]);setAck(false)}}/>}/>
        }}/>
      </Stack>}
      {lesson && lesson.studentIds.length > 1 && <NoticeBox text={t('التعديل يخص هذا الطالب وحده. لن يتم نقل بقية المجموعة.', 'Only this student is affected. The rest of the group keeps its time.')}/>}
      {kind === 'makeup' && <Hint>{t('تُحجز حصة فردية ويظل سجل الحصة الأصلية كما هو.', 'A separate lesson is added. The original record stays intact.')}</Hint>}
    </Stack>}
    {approval && renewalWarning && <NoticeBox text={renewalWarning}/>}
    {approval && kind === 'renew' && <TermFields p={p} term={term} setTerm={setTerm} renew/>}
    {approval && (kind === 'pause' || kind === 'withdraw') && <Stack gap={8}>
      {withdrawalWarning ? <NoticeBox text={withdrawalWarning}/> : stop && !ticket.preStart && <StopNotice p={p} stop={stop} day={day}/>}
      {!blocked && !ticket.stopTerm && <>
        <Hint>{stop ? t('طلب سابق. تحقّق مع الأسرة من البرنامج والمدة قبل الاختيار.',
          'Earlier request. Verify the program and dates with the family before selecting.') :
          t('حدّد الاشتراك. لا تتغيّر الحصص المجدولة تلقائيًا.', 'Choose the subscription. Scheduled lessons remain on the calendar.')}</Hint>
        <Rows p={p} items={existing} empty={t('لا يوجد اشتراك مطابق','No eligible subscription')} render={s =>
          <ListRow title={activityName(t,s.activity)} detail={s.start+' – '+s.end}
            action={<Choice selected={termId === s.id} label={t('اختيار','Select')} onPress={() => {setTermId(s.id);setAck(false)}}/>}/>}/>
      </>}
    </Stack>}
    {approval && acceptsReceiptRequest(ticket) && <Stack gap={5}>
      <Choice selected={askReceipt} label={t('طلب إيصال خلال ٢٤ ساعة','Request a receipt within 24 hours')} onPress={()=>setAskReceipt(!askReceipt)}/>
      {askReceipt && <Hint>{t('وضّح الرسوم المتفق عليها في الرد. تبدأ المهلة عند الموافقة، ويحتاج التأخير إلى متابعة منك. لن يُلغى الموعد تلقائيًا.',
        'Explain the agreed fee in your reply. The window starts on approval. Follow up on delays manually. No booking is cancelled automatically.')}</Hint>}
    </Stack>}
    {!approval && !!ticket.booking && !!evidence(ticket,data.entries).length && <NoticeBox
      text={t('الإيصال مسجّل. وضّح للأسرة كيفية متابعة المبلغ قبل رفض الطلب.','A receipt is on file. Explain payment follow-up to the family before declining.')}/>}
    {!wait && <Field label={join(replyLabel,t('مطلوب','Required'))} accessibilityLabel={replyLabel}
      accessibilityHint={t('اكتب الرد قبل حفظ القرار','Reply required before saving the decision')} aria-required
      value={response} onChangeText={setResponse} maxLength={4000} multiline/>}
    {mustConfirm && <Choice selected={ack} label={t('راجعت تفاصيل التغيير','I reviewed the changes')} onPress={() => setAck(!ack)}/>}
    {settlement && <Choice selected={ack} label={t('سجّلت اتفاق تسوية المبلغ مع الأسرة في الرد',
      'I recorded the payment agreement with the family in my reply')} onPress={()=>setAck(!ack)}/>}
    {issue}
    <Row wrap>
      <Button label={decisionLabel} variant={!approval || kind === 'withdraw' ? 'danger' : 'primary'}
        disabled={busy || wait || pendingProof || (approval && !!stop && !termId) || (approval && sensitive && (!verified || (kind === 'link' && !sibling))) || ((mustConfirm || settlement) && !ack)} onPress={submit}/>
      <Button label={t('رجوع','Back')} variant="outline" disabled={busy} onPress={p.back}/>
    </Row>
  </Card>
}

function RequestRow({p,ticket,student,day,first,showStart,detail,identify}:{
  p:P;ticket:Ticket;student:Student;day:string;first:boolean;showStart:boolean;detail:string;identify:boolean
}) {
  const {t,lang,go}=p
  const {compact}=useLayout()
  const {icon:Icon,accent}=requestActivity(ticket.kind)
  const tone=accents[accent]
  const submitted=compact ? fullDate(clockAt(new Date(ticket.createdAt)).date,lang) : timestamp(lang,ticket.createdAt)
  return <Row wrap gap={8} style={first ? {padding:10,borderRadius:14,backgroundColor:tone.soft} :
    {borderTopColor:c.line,borderTopWidth:1,paddingVertical:12}}>
    <Stack gap={3} style={{flexBasis:250,flexGrow:1,flexShrink:1}}>
      {first && showStart && <Txt size={14} color={tone.ink} weight="bold">{t('ابدأ هنا','Start here')}</Txt>}
      <Row wrap gap={6} style={{justifyContent:'space-between'}}>
        <Txt size={18} weight="bold">{personName(lang,student)}</Txt>
        <TicketStatus p={p} ticket={ticket} day={day}/>
      </Row>
      {identify && <Hint>{join(student.code,student.branch,staffName(p,student.teacherId))}</Hint>}
      <Row wrap gap={9}>
        <Row gap={6} style={{maxWidth:'100%'}}><Icon size={17} color={tone.solid}/>
          <Txt size={15} weight="medium" color={tone.ink}>{kindName(t,ticket.kind)}</Txt>
        </Row>
        <Hint>{submitted}</Hint>
      </Row>
      {!!detail && <Hint>{detail}</Hint>}
    </Stack>
    <Button compact accent={accent} variant={first ? 'primary' : 'outline'} style={compact ? {width:'100%'} : undefined}
      label={ticket.status==='pending' ? t('مراجعة الطلب','Review request') : t('عرض الرد','View reply')}
      onPress={()=>go('requests',{id:ticket.id})}/>
  </Row>
}

type RequestFilter = 'pending'|'schedule'|'contact'|'archive'|'receipts'
const useRequests = listState<{filter:RequestFilter;q:string}>()

export function Requests(p:P) {
  const {t,lang,data,route,go} = p
  const {date:day} = useClock()
  const bookingNow=useBookingBoundary(data.tickets)
  const [{filter,q},change] = useRequests(p,() => ({filter:'pending',q:''}))
  const [applied,setApplied] = useState<AppliedMove>()
  if (route.sub==='bookingFees' && p.actor.role==='manager') return <FeeEditor p={p}/>
  const {students,visible} = requestLookup(data,p.actor)
  if (route.id) {
    const ticket = data.tickets.find(x => x.id === route.id && visible(x))
    const student = ticket && students.get(ticket.studentId)
    if (!ticket || !student) return <Missing p={p}/>
    const lesson = data.lessons.find(l => l.id === ticket.lessonId)
    const preferred = stopDate(ticket)
    const companions=companionRequests(ticket,data.tickets).filter(visible)
    const counts=countersFor(data,ticket.studentId,clockAt(new Date(ticket.createdAt)).date)
    const {icon:Icon,accent}=requestActivity(ticket.kind)
    const reschedule=isReschedule(ticket)
    return <Stack>
      <Card gap={12}>
        <Row gap={8}><Icon size={22} color={accents[accent].solid}/>
          <Title>{ticket.status==='pending' ? t('١. مراجعة الطلب','1. Review request') : t('تفاصيل الطلب','Request details')} · {kindName(t,ticket.kind)}</Title></Row>
        <Columns width={136}>
          <Fact label={t('الطالب','Student')} value={personName(lang,student)}/>
          <Fact label={t('المعلم','Teacher')} value={staffName(p,student.teacherId)}/>
        </Columns>
        <ChangeLabel p={p} ticket={ticket}/>
        {reschedule && <ReviewRequestTimes p={p} ticket={ticket} lesson={lesson} applied={applied}/>}
        <BookingFacts item={ticket}/>
        {ticket.changeType==='permanent' && <Hint>{counts.year} · {t('مجاني','Free')} {counts.free} · {t('مدفوع','Paid')} {counts.paid} · {t('للصلاة','Prayer')} {counts.prayer}</Hint>}
        <Columns width={136}>
          <Fact label={t('الرمز','Code')} value={student.code}/>
          <Fact label={t('الهاتف','Phone')} value={student.phone}/>
          <Fact label={t('وقت الطلب','Submitted')} value={timestamp(lang,ticket.createdAt)}/>
        </Columns>
        {ticket.scheduleReason && <Fact label={t('سبب التغيير','Reason')} value={reasons(t)[ticket.scheduleReason]}/>}
        {ticket.requestedWeeks && <Fact label={t('عدد الأسابيع المقترحة','Proposed weeks')} value={String(ticket.requestedWeeks)}/>}
        {ticket.officeContact?<Facts items={[[t('طريقة التواصل','Contact method'),contactMethod(ticket.officeContact,t)],
          [t('سجّل العذر','Recorded by'),staffName(p,ticket.submittedBy)],
          [t('آخر قرار','Last decision by'),staffName(p,ticket.handledBy??ticket.submittedBy)]]}/>:<Txt>{ticket.message}</Txt>}
        {companions.length>0 && <Stack gap={7}>
          <Txt weight="bold">{t('مواعيد مرتبطة · قرار مستقل لكل موعد','Related requests · review each separately')}</Txt>
          {companions.map(r=><Row key={r.id} wrap>
            <Button compact variant="soft" label={join(r.requestedDate && dayLabel(r.requestedDate,lang),r.requestedTime && timeLabel(r.requestedTime,lang))}
              onPress={()=>go('requests',{id:r.id})}/>
            <TicketStatus p={p} ticket={r} day={day}/>
          </Row>)}
        </Stack>}
        {!!ticket.siblingCode && <Facts items={[[t('رمز الأخ أو الأخت','Sibling code'),ticket.siblingCode]]}/>}
        {!!ticket.requestedEmail && <Facts items={[[t('البريد المطلوب','Requested email'),ticket.requestedEmail]]}/>}
        {!reschedule && lesson && <Fact label={join(t('الحصة المسجّلة','Lesson on file'),lessonName(lang,lesson))}
          value={join(lessonWhen(lang,lesson),lesson.duration+' '+t('دقيقة','min'))}/>}

        {ticket.preStart && <NoticeBox text={withdrawalSummary(ticket,t)}/>}
        {preferred && <StopFacts p={p} ticket={ticket} date={preferred}/>}
        {!reschedule && !preferred && !!(ticket.duration || ticket.starts || ticket.requestedDate || ticket.requestedTime) &&
          <Fact label={ticket.officeContact?t('الموعد وقت تسجيل العذر','Lesson when excused'):t('المطلوب','Requested')} value={join(
            ticket.requestedDate && dayLabel(ticket.requestedDate,lang),ticket.requestedTime && timeLabel(ticket.requestedTime,lang),
            ticket.duration && ticket.duration+' '+t('دقيقة','min'),ticket.starts && ticket.starts!==ticket.requestedDate && t('بدءًا من ','Starting ')+dayLabel(ticket.starts,lang))}/>}
      </Card>
      <Review key={ticket.id} p={p} ticket={ticket} student={student} day={day} onMove={setApplied}/>
    </Stack>
  }
  const followUps=receiptFollowUps(data.tickets,data.entries,bookingNow,data,p.actor)
  const guardians = guardianNames(p)
  const queue = data.tickets.filter(x => visible(x) &&
    (filter==='receipts' ? followUps.has(x.id) && (followUps.get(x.id)?.state!=='reviewed' || followUps.get(x.id)?.issue) : filter === 'archive' ? x.status !== 'pending' : x.status === 'pending') &&
    (filter !== 'schedule' || ['change','makeup','excuse','reactivate'].includes(x.kind)) && (filter !== 'contact' || x.kind === 'support') &&
    studentMatches(students.get(x.studentId)!,q,guardians.get(x.studentId),x.message,x.response,kindName(bothLanguages,x.kind),x.starts,x.requestedDate))
    .sort(filter === 'archive' ? (a,b) => (b.handledAt || b.createdAt).localeCompare(a.handledAt || a.createdAt) : requestOrder(data,day).compare)
  const options=[['pending',t('قيد المراجعة','Pending')],['schedule',t('المواعيد','Scheduling')],['contact',t('التواصل','Contact')],
    ['receipts',t('متابعة الإيصالات','Receipt follow-up')],['archive',t('الأرشيف','Archive')]] as const
  return <Card gap={10}>
    <Row gap={4} wrap>
      {options.map(([key,label])=><Choice key={key} selected={filter===key} onPress={()=>change({filter:key})}
        label={label} style={{minWidth:44,paddingHorizontal:lang==='en' ? 5 : 7}}/>)}
      <Txt accessibilityLiveRegion="polite" size={14} weight="medium" color={accents.lessons.ink}
        align={lang==='ar'?'left':'right'} style={{flexGrow:1}}>{t('النتائج · '+queue.length,queue.length===1 ? '1 result' : queue.length+' results')}</Txt>
    </Row>
    <Field label={t('ابحث بالطالب أو نوع الطلب','Find a student or request type')} value={q} onChangeText={q=>change({q})}
      placeholder={t('أو ولي الأمر أو الهاتف أو الرمز','Or guardian, phone or code')}
      autoCapitalize="none" autoCorrect={false} returnKeyType="done"
      onSubmitEditing={() => queue.length===1 && go('requests',{id:queue[0].id})}/>
    {!!q && <Row wrap gap={6}>
      {queue.length>1 && <Hint>{t('اختر الطلب المطابق لرمز الطالب.','Choose the request with the right student code.')}</Hint>}
      <Button compact variant="text" label={t('مسح البحث','Clear search')} onPress={()=>change({q:''})}/>
    </Row>}
    <Rows p={p} items={queue} remember={JSON.stringify([q,filter])} empty={t('لا توجد طلبات هنا','No requests here')} render={(ticket,i) =>
      <RequestRow p={p} ticket={ticket} student={students.get(ticket.studentId)!} identify={queue.length>1 || !!q.trim()} day={day}
        first={!i && ticket.status==='pending' && (stopDate(ticket)??day)<=day} showStart={queue.length>1 && !q.trim()}
        detail={filter==='receipts' || followUps.get(ticket.id)?.issue ? followUpLabel(t,lang,followUps.get(ticket.id)!) : stopDate(ticket) ? join(t('التوقف المطلوب','Preferred stop'),fullDate(ticket.starts!,lang),t('القاهرة','Cairo'),ticket.message.split('\n',1)[0]) :
          ticket.message.slice(0,95)}/>}/>
    {p.actor.role==='manager' && <Button compact variant="outline" icon={ReceiptText} accent="money" label={t('تحديد رسوم تغيير المواعيد','Set schedule change fees')}
      onPress={()=>go('requests',{sub:'bookingFees'})}/>}
  </Card>
}
