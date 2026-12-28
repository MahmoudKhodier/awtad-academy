import { onlineHold } from '../core/attendance'
import React, { useRef, useState, useSyncExternalStore } from 'react'
import { CalendarClock, CalendarX2, ChevronLeft, ChevronRight, CreditCard, FileUp, Headphones,
  Mail, NotebookPen, UserPlus, XCircle } from 'lucide-react-native'
import { clockAt, fullDate, normalize } from '../core/time'
import type { Ticket } from '../core/types'
import { eligibleChange } from '../finance/policy'
import { Button, c, Card, Choice, Empty, Field, Line, NoticeBox, Row, Section, Split, Stack, Tag, Tile, Touch, Txt, useLayout } from '../ui'
import { draftRevision, draftsFor, historyFor, rememberHistory, subscribe } from './drafts'
import { followUpLabel, receiptFollowUps, type FollowUp } from './followUp'
import { ChangeCounts, useBookingBoundary } from './BookingFacts'
import { evidence, expired, matchesReceipt } from './booking'
import { companionRequests } from './weekly'
import { actionName, isTerm, termForRequest, when } from './model'
import { cancelTicket, officeReply, type Family } from './scope'
import { Fact, Meta, Missing, nameOf, RequestFacts, stamp, Status, statusLabel, useClock } from './shared'
import { withdrawalSummary } from './withdrawal'
import { reviewStop, stopDate, stopIssue } from './stops'

function Cancel({p,ticket}:{p:Family;ticket:Ticket}) {
  const {t} = p
  const [confirm,setConfirm] = useState(false)
  const [failed,setFailed] = useState(false)
  const [saving,setSaving] = useState(false)
  const [done,setDone] = useState(false)
  const lock = useRef(false)
  async function cancel() {
    if (p.busy || lock.current || !confirm) return
    const next = cancelTicket(p,ticket.id)
    if (!next) return
    lock.current = true
    setSaving(true)
    setFailed(false)
    let success = false
    try {success = await p.save([next])} catch { /* Leave the cancellation available for retry. */ }
    setDone(success)
    setFailed(!success)
    setSaving(false)
    lock.current = false
    if (success) p.toast(t('أُلغي الطلب','Request cancelled'))
  }
  if (done) return <NoticeBox tone="success" text={t('أُلغي الطلب.','Request cancelled.')}/>
  return confirm ? <Stack gap={10}>
    <Txt weight="bold">{t('هل تريد إلغاء هذا الطلب؟','Cancel this request?')}</Txt>
    <Meta>{t('سيبقى في السجل ولن تنظر فيه الإدارة. لا تتأثر الطلبات الأخرى أو الإيصالات.',
      'This request stays in your history and leaves office review. Other requests and receipts are unaffected.')}</Meta>
    {failed && <NoticeBox tone="error" text={t('تعذّر تأكيد الإلغاء. راجع حالة الطلب ثم حاول مجددًا.',
      'Could not confirm cancellation. Check the status and try again.')}/>}
    <Row wrap>
      <Button variant="danger" label={saving?t('جارٍ الإلغاء…','Cancelling…'):t('تأكيد إلغاء الطلب','Confirm cancellation')} onPress={cancel} disabled={saving || p.busy}/>
      <Button variant="outline" label={t('الإبقاء على الطلب','Keep request')} disabled={saving} onPress={()=>setConfirm(false)}/>
    </Row>
  </Stack> : <Button icon={XCircle} variant="outline" label={t('إلغاء الطلب','Cancel request')} onPress={()=>setConfirm(true)} disabled={p.busy}/>
}

// A decision about the schedule and a receipt review can finish separately.
// Keep an explicit payment status even for older, unpriced requests.
function PaymentStatus({p,ticket}:{p:Family;ticket:Ticket}) {
  const {data,t}=p
  if (ticket.kind!=='change') return null
  const receipts=data.entries.filter(e=>e.kind==='receipt' && e.studentId===ticket.studentId &&
    e.authorId===ticket.submittedBy && e.fields.purpose==='change' && e.fields.changeId===ticket.id &&
    (!ticket.booking || matchesReceipt(ticket,e)))
  const free=ticket.booking?.kind==='free' || ticket.booking?.kind==='direct' ||
    ticket.changeType==='temporary' && p.lessons.find(l=>l.id===ticket.lessonId)?.activity==='online'
  const value=free ? t('مجاني · لا يلزم إيصال','Free · No receipt needed') :
    ticket.status==='rejected' && receipts.some(e=>e.fields.status==='approved') ?
      t('الإيصال معتمد رغم رفض الطلب. راجع رد الإدارة بشأن المبلغ. لا يُردّ تلقائيًا.',
        'Receipt approved but request declined. Check the office reply about your payment. There is no automatic refund.') :
    receipts.some(e=>e.fields.status==='approved') ? t('اعتمدت الإدارة الإيصال','Receipt approved') :
    receipts.some(e=>e.fields.status==='pending') ? t('الإيصال قيد المراجعة','Receipt under review') :
    receipts.some(e=>e.fields.status==='rejected') ? t('لم يُقبل الإيصال','Receipt declined') :
    ticket.booking?.amount ? t('لا يوجد إيصال مقبول','No approved receipt') :
    t('لا توجد رسوم مسجّلة لهذا الطلب. تأكّد من الإدارة قبل الدفع.','No fee on file for this request. Check with the office before paying.')
  return <Fact title={t('حالة الدفع','Payment status')} value={value}/>
}

function Navigation({p,ticket}:{p:Family;ticket:Ticket}) {
  const {go,t,child,tickets} = p
  const {lessonId,kind,status} = ticket
  const lesson = p.lessons.find(l=>l.id===lessonId)
  const related = lessonId ? tickets.filter(r=>r.id!==ticket.id && r.lessonId===lessonId &&
    ((kind==='makeup' && r.kind==='excuse') || (kind==='excuse' && r.kind==='makeup'))) : []
  const canMakeUp = kind==='excuse' && lesson && lesson.teacherId===p.teacher?.id && (status==='pending' || status==='approved') &&
    !related.some(r=>r.status==='pending' || r.status==='approved')
  const now=Date.now()
  const receipt = eligibleChange(ticket,p.actor.id,child.id,p.data,p.actor,now)
  const follow=receiptFollowUps([ticket],p.data.entries,now,p.data,p.actor).get(ticket.id)
  const sent=follow && (follow.state==='submitted' || follow.state==='reviewed')
  const term = termForRequest(ticket,p.terms)
  const companions=companionRequests(ticket,tickets)
  return <Stack gap={10}>
    {companions.length>0 && <Stack gap={8}>
      <Txt weight="bold">{t('مواعيد أُرسلت مع هذا الطلب','Times submitted together')}</Txt>
      {companions.map(r=>{
        const title=actionName(t,r.changeType??r.kind)
        const detail=[proposedTime(r,p.lang),statusLabel(r,t)].filter(Boolean).join(' · ')
        return <Tile key={r.id} icon={CalendarClock} title={title} detail={detail}
          accessibilityLabel={title+' · '+detail} onPress={()=>go('request',{id:r.id})}/>
      })}
    </Stack>}
    {related.map(r=><Button key={r.id} compact variant="soft"
      label={[t('متابعة','Track'),actionName(t,r.kind),related.length>1 && statusLabel(r,t),
        related.length>1 && (proposedTime(r,p.lang) || stamp(r.createdAt,p.lang))].filter(Boolean).join(' · ')}
      onPress={()=>go('request',{id:r.id})}/>)}
    {canMakeUp && <Button label={t('طلب موعد تعويض','Request a make-up')} variant="outline"
      onPress={()=>go('change',{id:lessonId,sub:'makeup'})}/>}
    {!follow && <PaymentStatus p={p} ticket={ticket}/>}
    {status==='cancelled' && ticket.handledBy==='booking-clock' && <Stack gap={7}>
      <Meta>{t('إن دفعت فتواصل مع الإدارة ولا تدفع مجددًا.','If you already paid, contact the office. Do not pay again.')}</Meta>
      <Button variant="outline" label={t('مراسلة الإدارة','Contact the office')} onPress={()=>go('request',{sub:'support'})}/>
    </Stack>}
    {follow && <Card gap={8}>
      <Tag tone={follow.issue?'amber':follow.state==='reviewed'?'green':follow.state==='overdue'||follow.state==='returned'?'red':'amber'}
        label={t('متابعة الإيصال','Receipt follow-up')}/>
      <Txt weight="bold">{followUpLabel(t,p.lang,follow)}</Txt>
      {!!follow.response && <Txt selectable>{follow.response}</Txt>}
      {follow.issue && <Button variant="outline" label={t('مراسلة الإدارة','Contact the office')} onPress={()=>go('request',{sub:'support'})}/>}
      {ticket.booking?.kind==='hold' && !follow.issue && <Meta>{sent ?
        t('يلزم تأكيد الإدارة للجدول قبل أول موعد.','The office must confirm the schedule before the first lesson.') :
        t('ارفع الإيصال المطابق قبل الموعد أعلاه حتى لا يُلغى الحجز تلقائيًا.','Submit matching proof before the deadline above to keep the reservation.')}</Meta>}
      {!ticket.booking && follow.state==='waiting' && <Meta>{t('طلبت الإدارة الإيصال خلال ٢٤ ساعة من الموافقة. ارفعه إذا تم السداد.',
        'The office requested proof within 24 hours of approval. Submit it if you have paid.')}</Meta>}
      {!ticket.booking && (follow.state==='overdue' || follow.state==='returned') && <>
        <Meta>{t('تواصل مع الإدارة قبل أي تحويل آخر. يبقى الموعد كما هو لحين المراجعة.',
          'Contact the office before any further transfer. The booking stays in place pending review.')}</Meta>
        <Button variant="outline" label={t('مراسلة الإدارة','Contact the office')} onPress={()=>go('request',{sub:'support'})}/>
      </>}
      {sent && <Button variant="outline" label={t('عرض الإيصالات','View receipts')} onPress={()=>go('payments')}/>}
    </Card>}
    {receipt && !sent && <Stack gap={7}>
      {!follow && <Meta>{t('إذا دفعت بعد تأكيد الرسوم، ارفع الإيصال في المدفوعات بشكل منفصل.',
        'If you paid after confirming fees, submit the receipt separately in Payments.')}</Meta>}
      <Button label={t('رفع إيصال لهذا الطلب','Add receipt for this request')} variant="outline" icon={FileUp}
        onPress={()=>{if (eligibleChange(ticket,p.actor.id,child.id,p.data,p.actor)) go('payments',{id:ticket.id,sub:'change'})}}/>
    </Stack>}
    {isTerm(kind) && <Button variant="outline" label={term?t('عرض الاشتراك','View subscription'):t('عرض الاشتراكات','View subscriptions')}
      onPress={()=>go('subscriptions',term?{id:term.id}:undefined)}/>}
    {kind==='renew' && <Button icon={CreditCard} variant="outline" label={t('المدفوعات والإيصالات','Payments and receipts')}
      onPress={()=>go('payments')}/>}
    {lesson && <Button variant="outline" label={kind==='makeup' || ticket.changeType==='extra' ?
      t('عرض الحلقة الأصلية','View original lesson'):t('عرض الحلقة','View lesson')} onPress={()=>go('lesson',{id:lesson.id})}/>}
    {lessonId && <Button variant="outline" label={t('عرض الجدول','View schedule')} onPress={()=>go('schedule')}/>}
    {(kind==='link' || kind==='email') && status==='approved' &&
      <Button variant="outline" label={t('حساب الأسرة','Family account')} onPress={()=>go('family')}/>}
    <Button label={t('كل طلباتي','All my requests')} onPress={()=>go('request')}/>
  </Stack>
}

export function Details({p}:{p:Family}) {
  const {route,t,tickets,child,lang} = p
  const {date} = useClock()
  useBookingBoundary(tickets)
  const ticket = tickets.find(r=>r.id===route.id)
  if (!ticket) return <Missing p={p}/>
  const stop = ticket.status==='pending' && reviewStop(ticket,p.terms,date)
  return <Split ratio={1.25} at={850}>
    <Card>
      <Section title={actionName(t,ticket.changeType ?? ticket.kind)} subtitle={nameOf(child,lang)} action={<Status ticket={ticket}/>}/>
      <Stack gap={5}>
        <Meta>{t('تاريخ التقديم · القاهرة','Submitted · Cairo')}</Meta>
        <Txt weight="medium">{stamp(ticket.createdAt,lang)}</Txt>
      </Stack>
      <Line/>
      <RequestFacts item={ticket} heading={false}/>
      {ticket.preStart && <NoticeBox text={withdrawalSummary(ticket,t)}/>}
      {stop && !ticket.preStart && <NoticeBox text={stop.issue ? stopIssue(t,stop.issue)+' '+t(
        'الطلب للمراجعة فقط. لن يتغيّر اشتراك آخر.','For review only. No other term will be changed.') :
        stop.date>date ? t('لا يتوقف الاشتراك تلقائيًا. يمكن للإدارة الموافقة من ','There is no automatic stop. The office can approve from ')+
          fullDate(stop.date,lang)+t(' بتوقيت القاهرة. يسري التغيير يوم الموافقة.',' (Cairo). The change takes effect on approval.') :
          t('حان موعد المراجعة. ما زال الطلب بانتظار موافقة الإدارة ولا يسري بأثر رجعي.',
            'The request is due for review. It still needs office approval. Changes are never backdated.')}/>}
      {ticket.handledAt && <Stack gap={7} style={{borderRadius:14,padding:14,backgroundColor:c.pale}}>
        {ticket.status==='approved' && stopDate(ticket) && <Fact title={t('تاريخ سريان التغيير · القاهرة','Effective date · Cairo')}
          value={fullDate(clockAt(new Date(ticket.handledAt)).date,lang)}/>}
        <Txt weight="bold">{ticket.handledBy==='booking-clock' ? ticket.status==='cancelled' ?
          t('أُلغي الحجز تلقائيًا لانتهاء مهلة الإيصال. لم يتغيّر الجدول الأصلي.','The reservation expired without a matching receipt. Original lessons are unchanged.') :
          t('تم تغيير موعد الحلقة وإبلاغ المعلّم.','Lesson moved and teacher notified.') :
          ticket.officeContact?t('قرار الإدارة','Office decision'):ticket.status==='cancelled'? t('ألغيت الطلب','You cancelled this request') :
          t('رد الإدارة','Office reply')}</Txt>
        <Meta>{stamp(ticket.handledAt,lang)}</Meta>
        {!!ticket.response && <Txt selectable>{ticket.officeContact?officeReply(ticket,t):ticket.response}</Txt>}
      </Stack>}
      {!ticket.handledAt && !!ticket.response && <Txt selectable>{ticket.response}</Txt>}
      {ticket.status==='pending' && !expired(ticket,p.data.entries,Date.now()) && !(ticket.booking && evidence(ticket,p.data.entries).length) && <>
        <Meta>{t('يمكنك إلغاء الطلب قبل أن تراجعه الإدارة.','You can cancel before the office handles the request.')}</Meta>
        <Cancel p={p} ticket={ticket}/>
      </>}
    </Card>
    <Navigation p={p} ticket={ticket}/>
  </Split>
}

function DraftList({p}:{p:Family}) {
  const {t} = p
  // A failed save changes the draft's state without changing the list length.
  useSyncExternalStore(subscribe,draftRevision,draftRevision)
  const drafts = draftsFor(p)
  if (!drafts.length) return null
  return <Card gap={8}>
    <Section title={t('مسودات لم تُرسَل','Unsent drafts')}/>
    {drafts.map(({route,form,pending,failed})=>{
      const lesson=p.lessons.find(l=>l.id===form.lessonId)
      const term=p.terms.find(s=>s.id===form.termId)
      const target=lesson ? when(p.lang,lesson) : term ? fullDate(term.start,p.lang)+' – '+fullDate(term.end,p.lang) : ''
      const state=pending?t('جارٍ الحفظ…','Saving…'):failed?t('لم يتأكد الحفظ · راجع الطلب','Save unconfirmed · Review request'):t('متابعة الكتابة','Keep editing')
      const title=actionName(t,form.action)
      const detail=[target,state].filter(Boolean).join(' · ')
      return <Tile key={JSON.stringify(route)} icon={NotebookPen} title={title} detail={detail}
        accessibilityLabel={title+' · '+detail} onPress={()=>p.go(route.name,route)}/>
    })}
  </Card>
}

function NewRequest({p}:{p:Family}) {
  const {go,t} = p
  return <Card gap={4}>
    <Section title={t('طلب جديد','New request')} subtitle={nameOf(p.child,p.lang)}/>
    {onlineHold(p.data,p.child.id,p.actor) && <Tile title={actionName(t,'reactivate')} icon={CalendarClock} onPress={()=>go('request',{sub:'reactivate'})}/>}
    <Tile title={t('اعتذار عن الحلقة','Excuse an absence')} icon={CalendarX2} onPress={()=>go('excuse')}/>
    <Tile title={t('تغيير المواعيد أو التعويض','Schedule change or make-up')} icon={CalendarClock} onPress={()=>go('change')}/>
    <Tile title={t('الاشتراك والتوقف','Subscription and pauses')} icon={CreditCard} onPress={()=>go('subscriptions')}/>
    <Tile title={actionName(t,'email')} icon={Mail} onPress={()=>go('email')}/>
    <Tile title={actionName(t,'link')} icon={UserPlus} onPress={()=>go('link')}/>
    <Tile title={actionName(t,'support')} icon={Headphones} onPress={()=>go('request',{sub:'support'})}/>
  </Card>
}

function proposedTime(ticket:Ticket,lang:Family['lang']) {
  return ticket.requestedDate && ticket.requestedTime && !ticket.officeContact ?
    when(lang,{date:ticket.requestedDate,time:ticket.requestedTime}) : ''
}

function HistoryRow({p,ticket,follow}:{p:Family;ticket:Ticket;follow?:FollowUp}) {
  const {lang,t} = p
  const Arrow = lang==='ar' ? ChevronLeft : ChevronRight
  const heading = actionName(t,ticket.changeType ?? ticket.kind)
  const date = stamp(ticket.createdAt,lang)
  const time = proposedTime(ticket,lang)
  const verb = ticket.response ? t('عرض الرد','View reply') : t('التفاصيل','Details')
  return <Touch onPress={()=>p.go('request',{id:ticket.id})} accessibilityLabel={[verb,heading,time,statusLabel(ticket,t),date].filter(Boolean).join(' · ')}
    style={{paddingVertical:12,gap:7,borderRadius:10}} hoverStyle={{backgroundColor:c.pale}}>
    <Row wrap style={{justifyContent:'space-between'}}>
      <Txt weight="bold">{heading}</Txt>
      <Status ticket={ticket}/>
    </Row>
    {!!time && <Txt size={15} weight="medium">{t('الموعد المطلوب · ','Requested time · ')+time}</Txt>}
    {follow && <Txt weight="medium" color={c.primary}>{followUpLabel(t,lang,follow)}</Txt>}
    <Txt natural lines={2} size={15} color={c.muted}>{ticket.officeContact?officeReply(ticket,t):ticket.response || ticket.message}</Txt>
    <Row wrap style={{justifyContent:'space-between'}}>
      <Meta>{date}</Meta>
      <Row gap={3}><Txt weight="medium" size={14} color={c.primary}>{verb}</Txt><Arrow size={16} color={c.primary}/></Row>
    </Row>
  </Touch>
}

export function History({p}:{p:Family}) {
  const {t,route,lang,tickets} = p
  const {width} = useLayout()
  const {date:day}=useClock()
  const now=useBookingBoundary(tickets)
  const [position,setPosition] = useState(()=>historyFor(p))
  const {filter,query,limit} = position
  function update(patch:Partial<typeof position>) {
    const next={...position,...patch}
    rememberHistory(p,next)
    setPosition(next)
  }
  const q = normalize(query)
  const items = tickets.filter(r=>{
    if (filter==='schedule' && !['reactivate','excuse','change','makeup'].includes(r.kind)) return false
    if (filter==='subscriptions' && !isTerm(r.kind)) return false
    if (filter==='pending' && r.status!=='pending') return false
    if (filter==='history' && r.status==='pending') return false
    return !q || normalize([r.officeContact?officeReply(r,t):r.message+' '+(r.response||''),actionName(t,r.changeType ?? r.kind),
      r.requestedDate,proposedTime(r,lang),r.starts,stamp(r.createdAt,lang)].join(' ')).includes(q)
  }).sort((a,b)=>Number(b.status==='pending')-Number(a.status==='pending'))
  const pending = tickets.filter(r=>r.status==='pending').length
  const permanent = tickets.filter(r=>r.kind==='change' && r.changeType==='permanent' && r.status==='approved').length
  if (route.sub==='new' || !tickets.length) return <Stack>
    <DraftList p={p}/>
    <NewRequest p={p}/>
    {!tickets.length && <Meta>{t('ليس لديك طلبات مسجّلة بعد.','No requests recorded yet.')}</Meta>}
  </Stack>
  const visible=items.slice(0,limit)
  const followUps=receiptFollowUps(visible,p.data.entries,now,p.data,p.actor)
  return <Stack>
    <DraftList p={p}/>
    <Split at={850} ratio={1.5}>
      <Card gap={12}>
        <Section title={t('سجل الطلبات','Request history')} subtitle={nameOf(p.child,lang)}
          action={width<850 && <Button compact label={t('طلب جديد','New request')} onPress={()=>p.go('request',{sub:'new'})}/>}/>
        <Row wrap gap={7}>
          {[
            ['all',t('الكل','All')+' · '+tickets.length],['pending',t('قيد المراجعة','Pending')+' · '+pending],
            ['history',t('المنتهية','Closed')],['schedule',t('المواعيد','Schedule')],['subscriptions',t('الاشتراك','Subscription')],
          ].map(([key,label])=><Choice key={key} label={label} selected={filter===key} onPress={()=>update({filter:key,limit:10})}/>)}
        </Row>
        {filter==='schedule' && <Stack gap={6}>
          <Meta>{t('التغييرات الدائمة المقبولة في هذا السجل · ','Approved permanent changes in this history · ')}{permanent}</Meta>
          {p.child.activity==='online' && <ChangeCounts p={p} day={day}/>}
        </Stack>}
        {(tickets.length>4 || !!query) && <Field label={t('البحث في الطلبات والردود','Search requests and replies')}
          value={query} onChangeText={s=>update({query:s,limit:10})}/>}
        {items.length ? <Stack gap={1}>
          {visible.map(ticket=><Stack key={ticket.id} gap={0}><Line/><HistoryRow p={p} ticket={ticket} follow={followUps.get(ticket.id)}/></Stack>)}
        </Stack> : <Empty title={t('لا توجد طلبات مطابقة','No matching requests')}
          action={<Button variant="outline" label={t('عرض كل الطلبات','Show all requests')}
            onPress={()=>update({filter:'all',query:'',limit:10})}/>}/>}
        {items.length>limit && <Button variant="outline" label={t('عرض المزيد','Show more')} onPress={()=>update({limit:limit+10})}/>}
      </Card>
      {width>=850 && <NewRequest p={p}/>}
    </Split>
  </Stack>
}
