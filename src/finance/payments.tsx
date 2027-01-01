import React, {useState} from 'react'
import {Check, FileUp} from 'lucide-react-native'
import type {Entry, T, Ticket} from '../core/types'
import {normalize, fullDate, monthName} from '../core/time'
import {termMessages} from '../core/termMessages'
import {activityName} from '../requests/model'
import {useClock} from '../requests/shared'
import {useBookingBoundary} from '../requests/BookingFacts'
import {bookingWarning, followUpLabel, receiptFollowUps} from '../requests/followUp'
import {c, Button, Card, Choice, Empty, Field, NoticeBox, Row, Section, Stack, Tag, Txt} from '../ui'
import {pick} from '../ui/palette'
import {Cancel, Confirm, Detail, ListRow, Meta, MonthPicker, personLabel, ReviewChanged, SaveError, stamp, Status,
  useCurrentView, useFinance, useRecord, useReview, useViewState} from './common'
import {currentMonth, decide, newest, pendingFirst, receiptAmount, receiptMatch} from './model'
import {eligibleChange, linkedChange, validMonth} from './policy'
import {money} from './money'
import {AvailableMethods} from './methods'
import {changeLabel, periodName, purposeName, receiptBookingIssue, receiptReview, ReceiptDetails, ReceiptForm, type PreparedTransfer} from './receipt'
import {BillingSummary, MoveSettlement} from '../billing/Summary'
import {suggestedPayment} from '../billing/model'
import {subscriptionChecks} from '../billing/projection'
import {maskedWallet, walletSuffix} from './transfer'

function ReceiptRow({entry, office=false, first=false}: {entry:Entry; office?:boolean; first?:boolean}) {
  const p=useFinance()
  const {t,data,lang,actor,go} = p
  const [open, setOpen] = useState(false)
  const f = entry.fields
  const student = data.students.find(s=>s.id===entry.studentId)
  const pending = f.status==='pending'
  const {issue,settlement}=receiptReview(data,actor,entry)
  const change=office && f.status==='approved' && f.changeId && data.tickets.find(x=>x.id===f.changeId &&
    x.studentId===entry.studentId && x.submittedBy===entry.authorId && x.status==='pending' && x.booking?.amount)
  const name = personLabel(student,lang)
  const total = money(receiptAmount(f),f.currency)
  return <ListRow highlight={first || open}>
    <Row wrap style={{justifyContent:'space-between'}}>
      <Stack gap={3} style={{flexShrink:1}}>
        {office && <Txt weight="bold">{name} · {student?.code}</Txt>}
        <Txt weight="bold" color={c.fee} size={18}>{total} · {monthName(f.month,lang)}</Txt>
        <Meta>{purposeName(f.purpose,t)}{f.period ? ' · '+periodName(f.period,t) : ''}{f.support ? t(' مع دعم إضافي',' with sponsorship') : ''}</Meta>
        {!!f.walletLast4 && <Meta>{t('محفظة المُرسل','Sender wallet')} · {maskedWallet(f.walletLast4)}</Meta>}
      </Stack>
      <Status value={f.status}/>
    </Row>
    <Row wrap style={{justifyContent:'space-between'}}>
      <Stack gap={3}>
        <Meta>{t('رُفع','Submitted')} · {stamp(entry.createdAt)}</Meta>
        {!pending && entry.updatedAt && <Meta>{t('رُوجع','Reviewed')} · {stamp(entry.updatedAt)}</Meta>}
      </Stack>
      {!open && <Button label={office && pending ? t('مراجعة الإيصال','Review receipt') : t('تفاصيل الإيصال','Receipt details')}
        compact variant={first?'primary':'outline'} onPress={()=>setOpen(true)}/>}
    </Row>
    {!!f.response && <Detail title={t('رد الإدارة','Office reply')}>{f.response}</Detail>}
    {!open && (settlement?<MoveSettlement p={p} impact={settlement}/>:
      issue && <NoticeBox text={bookingWarning(t,issue,pending?'submitted':'reviewed')}/>)}
    {!!change && <Button variant="outline" label={issue?t('متابعة تسوية المبلغ','Review payment resolution'):
      t('مراجعة المواعيد قبل بدء الحصص','Review schedule before lessons start')} onPress={()=>go('requests',{id:change.id})}/>}
    {open && <>
      <ReceiptDetails entry={entry}/>
      {office && pending ? <Review entry={entry} title={name + ' · ' + total} close={()=>setOpen(false)}/> :
        <Button compact variant="text" label={t('إغلاق التفاصيل','Close details')} onPress={()=>setOpen(false)}/>}
    </>}
  </ListRow>
}

function duplicateWarning(match: ReturnType<typeof receiptMatch>, t: T) {
  if (!match) return
  if (match==='amount') return t('يوجد إيصال آخر لنفس المبلغ والغرض والشهر. تحقّق قبل الاعتماد.',
    'Another receipt has the same amount, purpose and month. Check for a duplicate before approving.')
  const shared = match==='both' ? t('سبق استخدام ملف الإيصال الرئيسي وملف إيصال الدعم لهذا الطالب.',
    'The main receipt file and sponsorship file have both been used for this student.') :
    match==='sponsorship' ? t('ملف إيصال الدعم مرفق أيضًا بإيصال آخر لهذا الطالب.',
      'Another receipt for this student uses the same sponsorship file.') :
      t('ملف الإيصال الرئيسي مرفق أيضًا بإيصال آخر لهذا الطالب.',
        'Another receipt for this student uses the same main receipt file.')
  return shared + ' ' + t('تأكّد من أن الإيصال يخصّ دفعة منفصلة قبل الاعتماد.', 'Verify this is a separate installment before approving.')
}

function Review({entry,title,close}: {entry:Entry; title:string; close:()=>void}) {
  const {actor,data,t,receiptReply,replyOpened} = useFinance()
  const {submit,busy,error,setError,canAct,transition} = useRecord()
  const restored = receiptReply?.id===entry.id ? receiptReply.text : ''
  const [reply, setReply] = useState(restored)
  React.useEffect(()=>{ if(restored) replyOpened?.() },[restored,replyOpened])
  const [choice, setDecision, changed] = useReview<'approved'|'rejected'>()
  const invalidChange = !!receiptBookingIssue(data,actor,entry)
  const decision=choice==='approved' && invalidChange ? undefined : choice
  const approved = decision==='approved'
  const match = React.useMemo(()=>receiptMatch(entry,data.entries),[entry,data.entries])
  const warning = duplicateWarning(match,t)
  function choose(next?:'approved'|'rejected') {
    if (!canAct() || (next==='approved' && receiptBookingIssue(data,actor,entry))) return
    if (next==='rejected' && !reply.trim()) {
      setError(t('اكتب سبب الرفض للأسرة.', 'Give the family a reason for rejection.'))
      return
    }
    transition(()=>{setDecision(next); setError('')})
  }
  async function finish() {
    if (!decision || !canAct()) return
    const issue=approved && receiptBookingIssue(data,actor,entry)
    if (issue) {
      setDecision(undefined)
      setError(bookingWarning(t,issue,'submitted'))
      return
    }
    const next = decide(entry,actor,decision,reply)
    if (await submit(next,approved?t('تم اعتماد الإيصال','Receipt approved'):t('تم رفض الإيصال','Receipt rejected'),entry)) close()
  }
  return <Stack gap={12}>
    {changed && <ReviewChanged/>}
    {warning && <NoticeBox text={warning}/>}
    <Field label={t('رد للأسرة (مطلوب عند الرفض)','Reply to family (required for rejection)')} value={reply}
      onChangeText={s=>{if (!decision && canAct()) { setReply(s); setError('') }}} editable={!decision} maxLength={500}/>
    <SaveError text={error}/>
    {decision ? <Confirm label={approved?t('تأكيد الاعتماد','Confirm approval'):t('تأكيد الرفض','Confirm rejection')}
      danger={!approved} detail={title + ' · ' + (approved ? t('سيُضاف للإيرادات.', 'Will count towards income.') :
        t('سيظهر سبب الرفض للأسرة.', 'The family will see the reason.'))}
      onConfirm={finish} cancel={()=>choose()}/> :
      <Row wrap>
        <Button icon={Check} label={t('اعتماد الإيصال','Approve receipt')} disabled={busy || invalidChange} onPress={()=>choose('approved')}/>
        <Button label={t('رفض الإيصال','Reject receipt')} variant="outline" disabled={busy}
          onPress={()=>choose('rejected')}/>
        <Cancel close={()=>transition(close)} dirty={!!reply}/>
      </Row>}
  </Stack>
}

export function Parents() {
  const p = useFinance()
  const {data,actor,student,selectStudent,lang,route,t,go} = p
  const [expanded,showUpdates] = useState(false)
  useClock()
  const now=useBookingBoundary(data.tickets)
  const children = data.students.filter(s=>actor.studentIds.includes(s.id))
  const child = children.find(s=>s.id===student?.id) ?? children[0]
  const current = useCurrentView()
  const [transfer,selectTransfer] = useState<PreparedTransfer>()
  const [initialChange,setInitialChange] = useState(()=>data.tickets.find(x=>x.id===route.id && child && linkedChange(x,actor.id,child.id)))
  const [adding,setAdding] = useState<'change'|'new'|undefined>(
    initialChange || route.sub==='change' ? 'change' : route.sub==='new' ? 'new' : undefined)
  if (!child) return <Empty title={t('لا يوجد طالب مرتبط بحسابك.', 'No student is linked to your account.')}/>
  const updates = termMessages(data,child.id)
  const ownChanges=data.tickets.filter(x=>(x.receiptRequested || x.booking?.amount) && linkedChange(x,actor.id,child.id))
  const follow=receiptFollowUps(ownChanges,data.entries,now,data,actor)
  const receipts = data.entries.filter(e=>e.kind==='receipt' && e.authorId===actor.id && e.studentId===child.id).sort(newest)
  const tuition=suggestedPayment(data,child.id)
  const canUpload=(x:Ticket)=>{
    const f=follow.get(x.id)
    return f && !f.issue && (f.state==='waiting' || f.state==='returned' || (f.state==='overdue' && !x.booking))
  }
  const changeDue=ownChanges.filter(canUpload)
  if (adding==='change' && route.id && !initialChange) return <Card>
    <NoticeBox tone="error" text={t('طلب التغيير غير متاح لهذا الطالب. راجع الطالب المختار.',
      'That change request is unavailable for this student. Check which student is selected.')}/>
    <Button label={t('العودة للإيصالات','Back to receipts')} onPress={()=>setAdding(undefined)}/>
  </Card>
  if (adding) return <ReceiptForm key={child.id} student={child} transfer={transfer?.studentId===child.id ? transfer : undefined}
    close={()=>{selectTransfer(undefined); setAdding(undefined)}}
    changeCost={adding==='change'} initialChange={adding==='change'?initialChange:undefined}/>
  return <Stack>
    <Card>
      <Section title={t('حالة الدفع','Payment status')}/>
      {children.length>1 ? <Row wrap>{children.map(s=><Choice key={s.id} label={personLabel(s,lang)}
        selected={child.id===s.id} onPress={()=>selectStudent(s.id)}/>)}</Row> :
        <Txt weight="medium">{personLabel(child,lang)}</Txt>}
      {p.demo && <NoticeBox text={t('نسخة للتجربة فقط. لا تحوّل أموالًا ولا ترفع إيصالًا حقيقيًا.',
        'Demo only. Do not send money or upload a real receipt.')}/>}
      <BillingSummary p={p} studentId={child.id}/>
      {tuition ? <Stack gap={3}>
        <Txt weight="bold">{t('المبلغ المقترح للإيصال التالي · ','Suggested next receipt · ')}{money(tuition.amount,tuition.currency)}</Txt>
        <Meta>{periodName(tuition.period,t)} · {monthName(tuition.month,lang)}</Meta>
        {!p.demo && <Meta>{t('سدّد خارج التطبيق ثم أرفق الإيصال.','Pay outside the app, then attach your receipt.')}</Meta>}
      </Stack> : <Meta>{t('ارفع فقط إيصالًا لم ترسله من قبل.','Only submit a receipt you haven’t sent before.')}</Meta>}
      <Button icon={FileUp} accent="money" variant={tuition?'primary':'outline'} label={t('رفع إيصال الدفع','Submit a receipt')} onPress={()=>setAdding('new')}/>
      {updates.slice(0,expanded?updates.length:1).map(n=>{
        const m=n.termMessage
        return <Stack key={n.id} gap={6} style={{backgroundColor:pick('#FFF3E6','#3A2A17'),padding:14,borderRadius:16}}>
          <Row wrap style={{justifyContent:'space-between'}}>
            <Txt weight="bold" color={c.fee}>{t('رسالة الإدارة','Office update')} · {monthName(m.month,lang)}</Txt>
            <Meta>{fullDate(n.date,lang)}</Meta>
          </Row>
          <Txt weight="medium" selectable>{lang==='en' && n.bodyEn || n.body}</Txt>
          <Meta>{activityName(t,m.activity)} · {fullDate(m.start,lang)} — {fullDate(m.end,lang)}</Meta>
          <Row wrap>
            <Button compact variant="text" label={t('تفاصيل الاشتراك','Subscription details')} onPress={()=>go('subscriptions',{id:m.termId})}/>
            <Button compact variant="text" label={t('استفسر من الإدارة','Ask the office')} onPress={()=>go('request',{sub:'support'})}/>
          </Row>
        </Stack>
      })}
      {!updates.length && <Stack gap={5}>
        <Button compact variant="text" label={t('استفسر من الإدارة','Ask the office')} onPress={()=>go('request',{sub:'support'})}/>
      </Stack>}
      {updates.length>1 && <Button compact variant="text" label={expanded?t('إخفاء الرسائل الأقدم','Hide previous updates'):
        t('رسائل الشهور الأخرى','Other updates')+' · '+(updates.length-1)} onPress={()=>showUpdates(!expanded)}/>}
    </Card>
    {ownChanges.filter(x=>follow.has(x.id) && (follow.get(x.id)?.state!=='reviewed' || follow.get(x.id)?.issue)).map(x=><Card key={x.id}>
      <Txt weight="bold">{changeLabel(x,t,lang)}</Txt>
      {!!x.booking?.amount && !!x.booking.currency && <Txt weight="bold" color={c.fee}>{money(x.booking.amount,x.booking.currency)}</Txt>}
      <Txt>{followUpLabel(t,lang,follow.get(x.id)!)}</Txt>
      {canUpload(x) && <Button icon={FileUp} variant="soft" label={t('رفع إيصال لهذا الطلب','Add receipt for this request')}
        onPress={()=>{
          if (!current() || !eligibleChange(x,actor.id,child.id,data,actor)) return
          // Cancel closes the local form while keeping its history entry.
          // Reopening the same ticket must not push an identical route.
          if (route.id===x.id && route.sub==='change') {
            setInitialChange(x)
            setAdding('change')
          } else go('payments',{id:x.id,sub:'change'})
        }}/>}
      <Button variant="outline" label={t('متابعة طلب التغيير','Track change request')} onPress={()=>go('request',{id:x.id})}/>
    </Card>)}
    {(tuition || changeDue.length>0) && <AvailableMethods
      allowNetworks={tuition ? tuition.currency==='EGP' : changeDue.some(x=>x.booking?.currency==='EGP')}
      prepareTransfer={tuition?.currency==='EGP'?method=>{
        if (current()) {selectTransfer({studentId:child.id,method,tuition}); setAdding('new')}
      }:undefined}/>}
    <Card>
      <Section title={t('الإيصالات المرفوعة','Receipt history')} subtitle={personLabel(child,lang)}/>
      <Meta>{t('هنا إيصالات حسابك فقط. رصيد الطالب يحسب مدفوعات الاشتراك من كل حساباته المرتبطة.',
        'Only receipts from your account appear here. Tuition payments from all linked accounts count toward the student’s balance.')}</Meta>
      {receipts.length ? receipts.map(e=><ReceiptRow key={e.id} entry={e}/>) :
        <Empty title={t('لم ترسل أي إيصال لهذا الطالب بعد','You haven’t sent a receipt for this student yet')}/>}
    </Card>
  </Stack>
}

export function Reviews() {
  const {data,t,actor,route} = useFinance()
  useClock()
  useBookingBoundary(data.tickets)
  const [month,setMonth] = useViewState(currentMonth)
  const [monthly,setMonthly] = useViewState(false)
  const [query, search] = useViewState('')
  const [wallet, setWallet] = useViewState('')
  const [filter, setFilter] = useViewState<string>(route.sub==='pending'?'pending':'all')
  const [limit, show] = useState(20)
  const q = normalize(query)
  const students = new Set(data.students.filter(s=>(actor.role!=='coordinator' || actor.branchScope===undefined ||
    s.branch===actor.branchScope && actor.studentIds.includes(s.id)) && normalize([s.name,s.nameEn,s.code].join(' ')).includes(q)).map(s=>s.id))
  const receipts = data.entries.filter(e=>e.kind==='receipt' && (!monthly || e.fields.month===month) &&
    (!wallet || wallet===e.fields.walletLast4) &&
    (!q || students.has(e.studentId!) || normalize(e.fields.payer ?? '').includes(q))).sort(pendingFirst)
  const pending = receipts.filter(r=>r.fields.status==='pending').length
  const list = receipts.filter(r=>filter==='all' || r.fields.status===filter)
  return <Stack><Card>
    <Section title={t('مراجعة الإيصالات','Receipt review')}
      action={<Tag label={t('قيد المراجعة','Pending review') + ' · ' + pending} tone={pending?'amber':'gray'}/>}/>
    <Field label={t('اسم الطالب أو الكود أو اسم المُحوِّل','Student name, code or payer name')} value={query} onChangeText={search}
      autoComplete="off" maxLength={100}/>
    <Field label={t('آخر أربعة أرقام لمحفظة المُرسل','Last four sender wallet digits')} value={wallet}
      keyboardType="numeric" autoComplete="off" onChangeText={value=>setWallet(walletSuffix(value) ?? '')}
      error={wallet && wallet.length!==4 ? t('أدخل أربعة أرقام للمطابقة.','Enter four digits to match.') : undefined}/>
    <Row wrap gap={8}>
      <Choice label={t('كل الشهور','All months')} selected={!monthly} onPress={()=>setMonthly(false)}/>
      <Choice label={t('شهر محدد','Select a month')} selected={monthly} onPress={()=>setMonthly(true)}/>
    </Row>
    {monthly && <MonthPicker month={month} change={setMonth}/>}
    <Row wrap gap={8}>{[
      ['all',t('الكل','All')], ['pending',t('قيد المراجعة','Pending')], ['approved',t('معتمدة','Approved')], ['rejected',t('مرفوضة','Rejected')],
    ].map(([key,label])=><Choice key={key} label={label} selected={filter===key} onPress={()=>setFilter(key)}/>)}</Row>
    {list[0]?.fields.status==='pending' && <Txt color={c.fee} weight="medium">{t('ابدأ هنا · الأقدم أولًا','Start here · Oldest first')}</Txt>}
    {!list.length && <Empty title={filter==='pending' && !monthly && !q && !wallet ?
      t('لا توجد إيصالات قيد المراجعة','No receipts are awaiting review') : t('لا توجد إيصالات مطابقة','No matching receipts')}/>}
    {list.slice(0,limit).map((e,index)=><ReceiptRow key={e.id} entry={e} office first={index===0 && e.fields.status==='pending'}/>)}
    {list.length>limit && <Button label={t('عرض المزيد','Show more')} variant="soft" onPress={()=>show(limit+20)}/>}
  </Card>
    {monthly && !wallet && validMonth(month) && <SubscriptionCheck month={month} students={students}/>}
  </Stack>
}

function SubscriptionCheck({month,students}: {month:string; students:Set<string>}) {
  const {actor,data,lang,t,go}=useFinance()
  const [filter,setFilter]=useState('all')
  const [limit,show] = useState(20)
  useClock()
  // Receipt history can be filtered by reviewer decision. The statement
  // must always include all eligible principal and earlier unpaid terms.
  const all=subscriptionChecks(actor,data,students,month)
  const zero=BigInt(0)
  const groups=[
    {key:'all',label:t('الكل','All students'),rows:all},
    {key:'due',label:t('عليهم مستحقات','Balance due'),rows:all.filter(r=>r.outstanding)},
    {key:'review',label:t('إيصال قيد المراجعة','Receipt pending'),rows:all.filter(r=>r.proofs.some(p=>p.pending>zero))},
    {key:'unpriced',label:t('بلا تسعير','Unpriced'),rows:all.filter(r=>r.unpriced)},
  ]
  const rows=groups.find(g=>g.key===filter)!.rows
  return <Card>
    <Section title={t('حساب الاشتراكات','Tuition balances')+' · '+monthName(month,lang)}
      subtitle={t('نحسب الرسوم المسعّرة المستحقة حتى اليوم. لا يخصم الإيصال إلا بعد الاعتماد.',
        'Only priced terms due by today count. Pending receipts do not reduce the balance.')}/>
    <Row wrap gap={8}>
      {groups.map(g=><Choice key={g.key} label={g.label+' · '+g.rows.length} selected={filter===g.key}
        onPress={()=>{setFilter(g.key);show(20)}}/>)}
    </Row>
    {!rows.length && <Meta>{t('لا يوجد طلاب مطابقون.', 'No matching students.')}</Meta>}
    {rows.slice(0,limit).map(r=><ListRow key={r.student.id}>
      <Txt weight="bold" color={pick('#172440','#E8EDF5')}>{personLabel(r.student,lang)} · {r.student.code}</Txt>
      {r.unpaid===2 && <Txt weight="bold" color={c.fee}>{t('الدخول موقوف الآن بسبب الرسوم','Access paused now for unpaid fees')}</Txt>}
      {r.unpaid===1 && <Meta>{t('حلقة واحدة دون اكتمال السداد','One unpaid lesson attended')}</Meta>}
      {r.unpaid===null && <Meta>{t('حدّث البيانات أو راجع المدير للتحقق من إيقاف الدخول بسبب الرسوم.',
        'Refresh or ask the manager to check the fee hold.')}</Meta>}
      {r.older.map(b=><Txt key={b.currency} weight="bold" color={c.fee}>
        {t('متأخرات قبل هذا الشهر · ','Earlier debt · ')}{money(b.remaining,b.currency)}</Txt>)}
      {r.oldest && <Meta>{t('أقدم استحقاق · ','Oldest due · ')}{fullDate(r.oldest,lang)}
        {r.olderPending?t(' · إيصال سابق قيد المراجعة',' · Earlier receipt pending'):''}</Meta>}
      {r.balances.map(b=><Stack gap={2} key={b.currency}>
        <Txt weight="bold" color={c.fee}>{b.remaining===zero?
          t('رسوم الشهر المستحقة مسددة · ','Month’s due fees paid · ')+money(b.paid,b.currency):
          (b.paid>zero?t('سداد جزئي · المتبقي للشهر ','Partially paid · Month balance '):
            t('المستحق للشهر · ','Due for month · '))+money(b.remaining,b.currency)}</Txt>
        {b.remaining>zero && b.paid>zero && <Meta>{t('المسدّد · ','Applied · ')}{money(b.paid,b.currency)}
          {t(' من ',' of ')}{money(b.amount,b.currency)}</Meta>}
      </Stack>)}
      {r.unpriced && <Meta>{t('مدة بلا تسعير. راجع الاشتراك قبل طلب السداد.',
        'Unpriced term. Check the subscription before requesting payment.')}</Meta>}
      {r.future && <Meta>{t('توجد مدة لم يحن سدادها بعد.','An upcoming term is not due yet.')}</Meta>}
      {r.cancelled && <Meta>{t('أُلغيت مدة قبل البدء. راجع تسويتها مع الإدارة.',
        'A term was cancelled before lessons started. Check settlement with the office.')}</Meta>}
      {r.proofs.map(p=><Stack gap={2} key={p.currency}>
        {p.approved>zero && <Meta>{t('إيصالات الشهر المعتمدة · ','Approved for month · ')}{money(p.approved,p.currency)}</Meta>}
        {p.unmatched && p.approved>zero && <Meta>{t('لا توجد رسوم مسجّلة بهذه العملة لهذا الشهر.',
          'No matching fee in this currency for the month.')}</Meta>}
        {p.pending>zero && <Meta>{t('قيد المراجعة · ','Pending review · ')}{money(p.pending,p.currency)}</Meta>}
        {p.rejected>zero && <Meta>{t('إيصالات مرفوضة · ','Rejected receipts · ')}{money(p.rejected,p.currency)}</Meta>}
        {p.credit>zero && <Stack style={{backgroundColor:pick('#FFF0D9','#3A2A17'),padding:8,borderRadius:10}}>
          <Txt weight="medium" color={c.fee}>{t('رصيد زائد للشهر · ','Excess credit for month · ')}{money(p.credit,p.currency)}</Txt>
          <Meta>{t('راجع الإدارة. لا يُرحّل الرصيد تلقائيًا.','Check with the office. No automatic carryover.')}</Meta>
        </Stack>}
      </Stack>)}
      {!r.proofs.length && <Meta>{t('لا إيصال اشتراك لهذا الشهر.','No tuition receipt for this month.')}</Meta>}
      <Button variant="outline" label={t('مراجعة الاشتراكات','Review subscriptions')}
        onPress={()=>go('student',{id:r.student.id,sub:'subscription'})}/>
    </ListRow>)}
    {rows.length>limit && <Button label={t('عرض المزيد','Show more')} variant="soft" onPress={()=>show(limit+20)}/>}
  </Card>
}
