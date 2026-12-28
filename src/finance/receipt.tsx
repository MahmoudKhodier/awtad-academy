import React, {useState} from 'react'
import {Check, FileText} from 'lucide-react-native'
import {clockAt, fullDate, timeLabel, today} from '../core/time'
import type {Academy, Actor, Entry, Lang, Student, T, Ticket} from '../core/types'
import {Button, Card, Choice, Field, Line, NoticeBox, Row, Section, Split, Stack, Txt} from '../ui'
import {AmountField, amountError, Cancel, CurrencyPicker, Detail, Meta, MonthPicker, personLabel, ReviewChanged, SaveError,
  useFinance, useRecord, useReview} from './common'
import {currentMonth, issueText, makeReceipt, prepare, receiptAmount, receiptMatch, selectedMethod, type ReceiptDraft} from './model'
import {decimal, minorUnits, money} from './money'
import {eligibleChange, linkedChange, validMonth} from './policy'
import {actionName} from '../requests/model'
import {Proof} from './proof'
import {dues, suggestedPayment} from '../billing/model'
import {MoveSettlement} from '../billing/Summary'
import {moveCoverageNote, receiptMoveImpact, type MoveImpact} from '../billing/settlement'
import {awaitingRenewal, bookingIssue, deadline, evidence, matchesReceipt, type BookingIssue} from '../requests/booking'
import {bookingWarning, deadlineLabel} from '../requests/followUp'
import {isNetwork, maskedWallet, networkName, transferTotal, validPayer, walletSuffix} from './transfer'
import {TransferPanel} from './TransferPanel'

export function periodName(period:string,t:T) {
  if (period==='half') return t('نصف شهر','Half month')
  if (period==='trial') return t('حصة تجريبية','Trial lesson')
  return t('شهر كامل','Full month')
}

export function BookingFee({ticket}:{ticket:Ticket}) {
  const {lang,t} = useFinance()
  const b = ticket.booking
  if (!b?.amount || !b.currency) return null
  const until = deadline(ticket)
  const coverage=ticket.status==='pending' && moveCoverageNote(ticket,lang,t)
  return <Stack gap={6}>
    <Detail strong title={t('رسوم الطلب','Request fee')}>{money(b.amount,b.currency)}</Detail>
    {coverage && <Meta>{coverage}</Meta>}
    {awaitingRenewal(ticket) && b.start && <Meta>{t('يتوقف اعتماد الإيصال على تجديد الاشتراك يوم ',
      'Receipt approval requires renewal on ')}{fullDate(b.start,lang)}{t(
      '. إذا أوقفت التجديد فلا تحوّل المبلغ. إن دفعت، راجع الإدارة.',
      '. If you stop renewal, do not transfer money. If you paid, contact the office.')}</Meta>}
    {!!until && <Meta>{t('آخر موعد لرفع الإيصال','Receipt deadline')} · {deadlineLabel(until,lang)}</Meta>}
  </Stack>
}

export function purposeName(purpose:string, t:T) {
  if (purpose==='sponsorship') return t('دعم الطلاب','Sponsorship')
  if (purpose==='change') return t('تغيير الموعد أو المدة','Schedule change')
  return t('الاشتراك','Subscription')
}

export function changeLabel(ticket:Ticket, t:T, lang:Lang) {
  const title=ticket.changeType ? actionName(t,ticket.changeType) : purposeName('change',t)
  // Show the specific proposed occurrence. An effective date can be shared
  // by several different weekly times requested together.
  const date=ticket.requestedDate || ticket.starts || clockAt(new Date(ticket.createdAt)).date
  return [title, fullDate(date,lang), ticket.requestedTime && timeLabel(ticket.requestedTime,lang),
    ticket.duration && ticket.duration + t(' دقيقة',' min')].filter(Boolean).join(' · ')
}

export function receiptReview(data:Academy,actor:Actor,entry:Entry,now=Date.now()):{issue?:BookingIssue;settlement?:MoveImpact} {
  const f=entry.fields
  if (!f.changeId || f.status==='rejected' || (actor.role==='parent' && actor.id!==entry.authorId)) return {}
  const ticket=data.tickets.find(x=>x.id===f.changeId && x.studentId===entry.studentId && x.submittedBy===entry.authorId)
  if (ticket?.status==='approved' && f.status==='approved') {
    const settlement=ticket.changeType==='permanent'?receiptMoveImpact(data,actor,entry,clockAt(new Date(now)).date):undefined
    return settlement?{issue:settlement.dates.length?'destination':'closed',settlement}:{}
  }
  if (!ticket || !linkedChange(ticket,entry.authorId,entry.studentId!)) return {issue:'closed'}
  if (ticket.booking && (!matchesReceipt(ticket,entry) || Date.parse(entry.createdAt)>now)) return {issue:'closed'}
  // A family upload preview is not a receipt on file yet.
  return {issue:bookingIssue(data,ticket,now,actor) ??
    (f.status==='pending' && awaitingRenewal(ticket,now) &&
      data.entries.some(e=>e.id===entry.id && e.kind==='receipt') ? 'renewal' : undefined)}
}

export function receiptBookingIssue(data:Academy,actor:Actor,entry:Entry,now=Date.now()) {
  return receiptReview(data,actor,entry,now).issue
}

export function ReceiptDetails({entry}: {entry:Entry}) {
  const p=useFinance()
  const {t,data,actor,lang} = p
  const f = entry.fields
  const request = data.tickets.find(x => x.id === f.changeId && x.studentId === entry.studentId &&
    x.submittedBy === entry.authorId && (actor.role!=='parent' || actor.id===entry.authorId))
  const {issue,settlement}=receiptReview(data,actor,entry)
  return <Stack gap={10}>
    <Detail title={purposeName(f.purpose,t)}>{money(f.amount,f.currency)}</Detail>
    {!!f.period && <Detail title={t('نوع الاشتراك','Subscription type')}>{periodName(f.period,t)}</Detail>}
    {!!f.support && <Detail title={t('دعم إضافي','Extra sponsorship')}>{money(f.support,f.currency)}</Detail>}
    {!!f.methodName && <Detail title={t('طريقة الدفع','Payment method')}>{f.methodName}</Detail>}
    {isNetwork(f.methodNetwork) && <Detail title={t('الشبكة','Network')}>{networkName(f.methodNetwork,t)}</Detail>}
    {!!f.walletLast4 && <Detail title={t('محفظة المُرسل','Sender wallet')}>{maskedWallet(f.walletLast4)}</Detail>}
    {!!f.payer && <Detail title={t('اسم المُحوِّل','Payer name')}>{f.payer}</Detail>}
    {request && <BookingFee ticket={request}/>}
    {request && <Detail title={t('طلب التغيير','Change request')}>{changeLabel(request,t,lang)}</Detail>}
    {settlement?<MoveSettlement p={p} impact={settlement}/>:
      issue && <NoticeBox tone={issue==='renewal'?'info':'error'} text={bookingWarning(t,issue,f.status==='approved'?'reviewed':'submitted')}/>}
    {issue && issue!=='renewal' && f.status==='pending' && actor.role!=='parent' && <Meta>{t(
      'طلب التغيير غير مؤهل. لا يمكن اعتماد الإيصال. راجع الأسرة قبل الرفض.',
      'The linked change is ineligible for approval. Check with the family before declining this receipt.')}</Meta>}
    {!issue && f.status==='pending' && request?.booking?.amount && request.status==='pending' && actor.role!=='parent' &&
      <NoticeBox text={t('بعد اعتماد الإيصال، اعتمد التغيير من طلبات الأسر قبل بدء الحصص.',
        'After approving the receipt, apply the change in Family requests before the lessons start.')}/>}
    {f.status==='approved' && request?.status==='rejected' && request.response &&
      <Detail title={t('رد الإدارة على طلب التغيير','Office reply to the change request')}>{request.response}</Detail>}
    <Proof file={f.attachment} label={t('الإيصال','Receipt')}/>
    <Proof file={f.supportAttachment} label={t('إيصال الدعم','Sponsorship receipt')}/>
    {!f.attachment && !f.supportAttachment && <Meta>{t('لا توجد مرفقات','No files attached')}</Meta>}
  </Stack>
}

export type PreparedTransfer = {studentId:string; method:Entry; tuition:NonNullable<ReturnType<typeof suggestedPayment>>}

// Only an untouched amount follows the live suggestion. Once fixed, keep the
// suggestion alongside it so a refresh cannot silently change the payment.
type ReceiptFormState = ReceiptDraft & {suggestedAtEdit?:string}

export function ReceiptForm({student, close, initialChange, changeCost, transfer}: {
  student:Student; close:()=>void; initialChange?:Ticket; changeCost:boolean; transfer?:PreparedTransfer
}) {
  const p=useFinance()
  const {actor,data,lang,t,demo,go} = p
  const {id, error, setError, submit, busy, canAct, transition} = useRecord()
  const [picking, setPicking] = useState(false)
  const [filesCleared,setFilesCleared] = useState(false)
  const [badWallet,setBadWallet] = useState(false)
  const [currencyChanged,setCurrencyChanged] = useState(false)
  const [form, setDraft] = useState<ReceiptFormState>(()=>{
    const due = !changeCost ? transfer?.tuition ?? suggestedPayment(data,student.id) : undefined
    const preparedAmount = transfer && decimal(transfer.tuition.amount)
    return {
      studentId:student.id, month:due?.month ?? currentMonth(), currency:initialChange?.booking?.currency ?? due?.currency ?? 'EGP',
      amount:preparedAmount ?? '', suggestedAtEdit:preparedAmount, support:'', method:transfer?.method, period:due?.period ?? 'full',
      purpose:changeCost ? 'change':'subscription', changeId:initialChange?.id ?? '',
      payer:'', walletLast4:'', attachment:'', supportAttachment:'',
    }
  })
  const [preview, setPreview, changed] = useReview<Entry>()
  const now=Date.now()
  const payable=(x:Ticket,stamp:number)=>eligibleChange(x,actor.id,student.id,data,actor,stamp) &&
    (!x.booking || !evidence(x,data.entries,stamp).length)
  const changes = data.tickets.filter(x=>payable(x,now))
  const ticket = form.purpose==='change' ? changes.find(x=>x.id===form.changeId) : undefined
  const booking = ticket?.booking
  const staleChange = form.purpose==='change' && !!form.changeId && !ticket
  const bound = !!initialChange?.booking
  const monthly = form.purpose==='subscription' && form.period!=='trial'
  const due = monthly ? dues(data,student.id,today()).filter(d=>d.month===form.month && d.currency===form.currency) : []
  const remaining = due.reduce((sum,d)=>sum+d.remaining,BigInt(0))
  const pending = due.reduce((sum,d)=>sum+d.pending,BigInt(0))
  const expected = due.find(d=>d.remaining>d.pending && (form.period==='half' ? d.cadence==='half' : d.cadence==='month'))
  const suggestion = expected ? decimal(expected.remaining-expected.pending) : ''
  const fixed = form.suggestedAtEdit!==undefined
  const suggestionChanged = monthly && fixed && !!form.amount && form.suggestedAtEdit!==suggestion
  const keepAmount = suggestionChanged ? minorUnits(form.amount) : undefined
  const offerSuggestion = expected && fixed && form.amount!==suggestion
  const draft = {...form,currency:booking?.currency ?? form.currency,
    amount:booking?.amount ? decimal(booking.amount) : fixed ? form.amount : suggestion}
  const methods = data.entries.filter(e=>e.kind==='paymentMethod' && e.fields.active==='1' &&
    (!e.fields.network || draft.currency==='EGP'))
  const {current:method,changed:staleMethod} = selectedMethod(methods,draft.method)
  const name = personLabel(student,lang)
  const extra = draft.purpose!=='sponsorship'
  // Retire pending actions synchronously even if React batches the next keystrokes.
  const editEpoch = React.useRef(0)
  const rendered = editEpoch.current
  // A file picker can outlive a switch, even a switch away and back.
  const paymentEpoch = React.useRef(0)
  const payment = paymentEpoch.current
  const current = ()=>canAct() && editEpoch.current===rendered
  const ready=()=>current() && !suggestionChanged && !staleChange && (!ticket || payable(ticket,Date.now()))
  function freeze(previous:ReceiptFormState) {
    return previous.suggestedAtEdit!==undefined ? previous : {...previous,amount:suggestion,suggestedAtEdit:suggestion}
  }
  function update(next: Partial<ReceiptDraft>) {
    if (!canAct()) return
    editEpoch.current++
    const changeId=next.changeId ?? form.changeId
    const currency=next.currency ?? (next.changeId!==undefined || next.purpose==='change' ?
      changes.find(x=>x.id===changeId)?.booking?.currency : undefined)
    const switchingCurrency=currency && currency!==form.currency
    if (switchingCurrency || changeId!==form.changeId || (next.purpose ?? form.purpose)!==form.purpose ||
        (next.month ?? form.month)!==form.month || (next.period ?? form.period)!==form.period) {
      paymentEpoch.current++
      if (picking || form.attachment || form.supportAttachment) setFilesCleared(true)
      next={...next,attachment:'',supportAttachment:''}
    }
    if (switchingCurrency) {
      // A fixed booking can also switch the currency. Never reuse either
      // amount (including optional sponsorship) under a different code.
      transition(()=>{
        setDraft(previous=>({...previous,...next,currency,amount:'',support:'',suggestedAtEdit:'',
          method:previous.method?.fields.network ? undefined : previous.method}))
        setCurrencyChanged(true)
        setError('')
      })
      return
    }
    if (next.amount!==undefined) setCurrencyChanged(false)
    setDraft(previous=>({
      ...(next.method ? freeze(previous) : previous),...next,
      ...(next.amount!==undefined && {suggestedAtEdit:suggestion}),
    }))
    setError('')
  }
  // The asynchronous picker can span renders while its pending state changes.
  function attach(next: Pick<ReceiptDraft,'attachment'> | Pick<ReceiptDraft,'supportAttachment'>) {
    if (paymentEpoch.current!==payment) return
    editEpoch.current++
    setFilesCleared(false)
    setDraft(previous=>({...freeze(previous),...next}))
    setError('')
  }
  function review() {
    if (!current() || picking || suggestionChanged) return
    if (staleMethod) return setError(issueText('method',t))
    if (!ready()) return setError(issueText('change',t))
    if (booking && !draft.attachment) return setError(t('أرفق الإيصال الرئيسي لهذا الطلب المدفوع.',
      'Attach the main receipt for this paid request.'))
    if (draft.payer.trim() && !validPayer(draft.payer.trim())) return setError(t('اكتب اسم المُحوِّل فقط دون أرقام.', 'Use the payer name only, without numbers.'))
    const record = makeReceipt(id,actor,{...draft,method})
    if (!validMonth(draft.month)) return setError(t('راجع الشهر المدفوع عنه.', 'Check the payment month.'))
    if (!record.fields.amount || (extra && draft.support.trim() && !minorUnits(draft.support))) return setError(amountError(t))
    if (extra && draft.supportAttachment && !draft.support.trim())
      return setError(t('اكتب مبلغ الدعم أو أزل إيصال الدعم.', 'Enter the sponsorship amount or remove its receipt.'))
    if (extra && draft.supportAttachment && draft.supportAttachment===draft.attachment)
      return setError(t('اختر إيصال دعم مختلفًا أو أزل النسخة المكررة.', 'Use a separate sponsorship receipt or remove the duplicate.'))
    if (badWallet || draft.walletLast4 && !/^\d{4}$/.test(draft.walletLast4))
      return setError(t('اكتب آخر أربعة أرقام فقط أو اترك الخانة فارغة.', 'Enter only the last four digits or leave the field blank.'))
    const {issue} = prepare(actor,data,record)
    if (issue) return setError(issueText(issue,t))
    setError('')
    transition(()=>{setDraft(freeze); setPreview(record)})
  }
  const hasDraft = !!(form.amount || draft.support || draft.payer || draft.walletLast4 || draft.attachment || draft.supportAttachment)
  if (staleChange) {
    const selected=data.tickets.find(x=>x.id===form.changeId && x.studentId===student.id && x.submittedBy===actor.id)
    const proof=selected && evidence(selected,data.entries,now)[0]
    const applied=selected?.status==='approved' && proof?.fields.status==='approved'
    const settlement=applied && receiptMoveImpact(data,actor,proof,today())
    const issue=selected && !applied && bookingIssue(data,selected,now,actor)
    return <Card>
      <Section title={t('حالة طلب التغيير','Change request status')} subtitle={name}/>
      {selected && <Txt weight="bold">{changeLabel(selected,t,lang)}</Txt>}
      {settlement?<MoveSettlement p={p} impact={settlement}/>:<>
        <NoticeBox tone={applied?'success':'error'} text={applied ?
          t('اعتُمد الإيصال ونُفّذ تغيير الجدول. لا تدفع مجددًا.','Receipt approved and schedule updated. Do not pay again.') :
          issue ? bookingWarning(t,issue,proof?.fields.status==='approved'?'reviewed':proof?'submitted':undefined) :
          proof ? t('الإيصال مسجّل بالفعل. لا تدفع مرة أخرى.','A receipt is already on file. Do not pay again.') : issueText('change',t)}/>
        {applied ? <Button label={t('عرض الجدول','View schedule')} onPress={()=>go('schedule')}/> :
          <Button label={t('مراسلة الإدارة','Contact the office')} onPress={()=>go('request',{sub:'support'})}/>}
      </>}
      <Cancel close={()=>transition(close)} dirty={hasDraft}/>
    </Card>
  }
  const instructions = preview && methods.find(m=>m.id===preview.fields.methodId)?.fields.instructions
  if (preview && !staleMethod && !suggestionChanged) return <Card>
    <Section title={t('مراجعة الإيصال','Review receipt')} subtitle={name+' · '+preview.fields.month}/>
    <ReceiptDetails entry={preview}/>
    {!!receiptMatch(preview,data.entries) && <NoticeBox text={t('يوجد إيصال مشابه لهذا الطالب. تأكّد أنها دفعة مستقلة قبل الحفظ.',
      'A similar receipt exists for this student. Check that this is a separate payment before saving.')}/>}
    {!!instructions && <Meta>{instructions}</Meta>}
    <Line/>
    <Detail title={t('الإجمالي','Total')} strong>{money(receiptAmount(preview.fields),preview.fields.currency)}</Detail>
    <NoticeBox text={demo ? t('سيُحفظ الإيصال على هذا الجهاز للتجربة فقط.', 'This demo receipt stays on this device.') :
      t('الإيصال ظاهر لك وللإدارة المختصّة فقط. لا يُحوّل التطبيق أي أموال.',
        'Only you and authorized office staff can see this receipt. No funds will move.')}/>
    <SaveError text={error}/>
    <Row wrap>
      <Button label={t('حفظ الإيصال للمراجعة','Submit for review')} icon={Check} disabled={busy}
        onPress={async()=>{
          if (!ready()) {if (current()) setError(issueText('change',t));return}
          if (await submit(preview,t('حُفظ الإيصال وهو قيد المراجعة.', 'Receipt saved for review.'))) close()
        }}/>
      <Button label={t('تعديل الإيصال','Edit receipt')} variant="outline" disabled={busy} onPress={()=>transition(()=>{setPreview(undefined); setError('')})}/>
    </Row>
  </Card>
  return <Card>
    <Section title={transfer?t('تجهيز التحويل والإيصال','Prepare transfer and receipt'):t('رفع إيصال الدفع','Submit a receipt')} subtitle={name + ' · ' + student.code}/>
    {demo && <NoticeBox text={t('استخدم بيانات تجريبية فقط. لا تحوّل أموالًا ولا ترفق إيصالًا حقيقيًا.',
      'Use sample details only. Do not send money or attach a real receipt.')}/>}
    {changed && <ReviewChanged/>}
    <Split>
      <MonthPicker label={t('الشهر المدفوع عنه','Payment month')} month={draft.month} change={month=>update({month})}/>
      {booking ? <BookingFee ticket={ticket!}/> : <CurrencyPicker currency={draft.currency} change={currency=>update({currency})}/>}
    </Split>
    {bound && initialChange ? <Txt weight="bold">{changeLabel(initialChange,t,lang)}</Txt> : <Stack gap={6}>
      <Txt size={15} weight="medium">{t('المبلغ مقابل','Payment for')}</Txt>
      <Row wrap>{(['subscription','change','sponsorship'] as const).map(purpose=>
        <Choice key={purpose} label={purposeName(purpose,t)} selected={draft.purpose===purpose} onPress={()=>update({purpose})}/>)}</Row>
    </Stack>}
    {draft.purpose==='subscription' && <Stack gap={8}>
      <Row wrap>{(['full','half','trial'] as const).map(period=><Choice key={period} label={periodName(period,t)}
        selected={draft.period===period} onPress={()=>update({period})}/>)}</Row>
      {due.length>0 && <>
        <Detail title={t('المتبقي للشهر','Monthly balance')} strong>{money(remaining,draft.currency)}</Detail>
        {pending>0n && <Meta>{t('منه قيد المراجعة','Under review')} · {money(pending,draft.currency)}</Meta>}
      </>}
      {suggestionChanged && <NoticeBox text={expected ?
        t('تغيّر المبلغ المقترح. اختر المبلغ المطابق للإيصال أو اكتبه.','The suggested amount changed. Choose or enter the amount on your receipt.') :
        t('لا يوجد مبلغ مقترح الآن. إذا دفعت بالفعل، راجع مبلغ الإيصال.','No payment is suggested now. If you already paid, check the receipt amount.')}/>}
      {(keepAmount || offerSuggestion) && <Row wrap>
        {keepAmount && <Button compact variant="outline"
          label={t('الاحتفاظ بالمبلغ','Keep amount')+' · '+money(keepAmount,draft.currency)}
          onPress={()=>update({amount:form.amount})}/>}
        {offerSuggestion && <Button compact variant="outline"
          label={t('استخدام المبلغ المقترح','Use suggested amount')+' · '+money(expected.remaining-expected.pending,draft.currency)}
          onPress={()=>update({amount:suggestion})}/>}
      </Row>}
    </Stack>}
    {!bound && draft.purpose==='change' && changes.length>0 && <Stack gap={6}>
      <Txt weight="medium">{t('طلب التغيير المرتبط بالإيصال (اختياري)','Related change request (optional)')}</Txt>
      <Meta>{t('المواعيد المعروضة هي المقترحة في الطلبات بتوقيت القاهرة.','Times shown are the proposed times in Cairo.')}</Meta>
      <Row wrap>{changes.map(ticket=><Choice key={ticket.id} label={changeLabel(ticket,t,lang)}
        selected={draft.changeId===ticket.id} onPress={()=>update({changeId:draft.changeId===ticket.id?'':ticket.id})}/>)}</Row>
    </Stack>}
    {currencyChanged && <NoticeBox text={booking ?
      t('تغيّرت العملة. أدخل أي دعم إضافي بعملة الطلب. لم يُحوّل أي مبلغ.',
        'Currency changed. Enter any extra sponsorship in the request currency. No conversion was made.') :
      t('تغيّرت العملة. أدخل المبالغ بالعملة الجديدة. لم يُحوّل أي مبلغ.',
        'Currency changed. Enter the amounts in the new currency. No conversion was made.')}/>}
    <Split>
      {booking ? <Meta>{t('رسوم هذا الطلب ثابتة. أرفق الإيصال قبل المراجعة.',
        'This request has a fixed fee. Attach the receipt before review.')}</Meta> :
        <AmountField label={t('مبلغ ','Amount for ')+purposeName(draft.purpose,t)} value={draft.amount} currency={draft.currency} change={amount=>update({amount})}/>}
      {extra && <AmountField label={t('دعم طلاب إضافي (اختياري)','Additional sponsorship (optional)')}
        value={draft.support} change={support=>update({support})} currency={draft.currency}/>}
    </Split>
    {methods.length>0 && <Stack gap={6}>
      <Txt weight="medium">{t('طريقة الدفع (اختياري)','Payment method (optional)')}</Txt>
      <Row wrap>
        <Choice label={t('دون تحديد','Unspecified')} selected={!draft.method} onPress={()=>update({method:undefined})}/>
        {methods.map(m=><Choice key={m.id} label={m.fields.name} selected={!staleMethod && method?.id===m.id}
        onPress={()=>update({method:!staleMethod && method?.id===m.id?undefined:m})}/>)}</Row>
      {!!method?.fields.instructions && (!method.fields.network || staleMethod) && <Meta>{method.fields.instructions}</Meta>}
      {!!method?.fields.network && !staleMethod && !suggestionChanged && <TransferPanel method={method} currency={draft.currency}
        key={JSON.stringify([draft.purpose,draft.period,draft.month,draft.changeId,method.id])}
        ready={ready}
        amount={transferTotal(draft.amount,extra ? draft.support : '')}/>}
    </Stack>}
    {staleMethod && <Stack gap={8}>
      <NoticeBox tone="error" text={issueText('method',t)}/>
      <Button label={t('إزالة طريقة الدفع السابقة','Clear previous payment method')} variant="outline"
        onPress={()=>update({method:undefined})}/>
    </Stack>}
    <Split>
      <Field label={t('آخر أربعة أرقام للمحفظة (اختياري)','Last four wallet digits (optional)')} value={draft.walletLast4}
        keyboardType="numeric" autoComplete="off" onChangeText={s=>{
          if (!canAct()) return
          const suffix = walletSuffix(s)
          setBadWallet(suffix===undefined)
          update({walletLast4:suffix ?? ''})
        }} hint={t('نحتفظ بآخر أربعة أرقام فقط.','Only the last four digits are saved.')}
        error={badWallet || draft.walletLast4 && draft.walletLast4.length!==4 ? t('أربعة أرقام فقط','Exactly four digits') : undefined}/>
      <Field label={t('اسم المُحوِّل (اختياري)','Payer name (optional)')} value={draft.payer} maxLength={100}
        hint={t('كما يظهر في إيصال التحويل.','As shown on the transfer receipt.')} autoComplete="off"
        onChangeText={payer=>update({payer})}/>
    </Split>
    <Line/>
    <Meta>{booking ? t('أرفق الإيصال الرئيسي بعد إخفاء بيانات البطاقة والمحفظة. JPEG أو PNG أو PDF حتى ١٫٥ ميبيبايت.',
      'Attach the main receipt with card and wallet details covered. JPEG, PNG or PDF up to 1.5 MiB.') : t('المرفقات اختيارية. أخفِ بيانات البطاقة والمحفظة أولًا. JPEG أو PNG أو PDF حتى 1.5 ميبيبايت لكل ملف.',
      'Optional files. Cover card and wallet details first. JPEG, PNG or PDF up to 1.5 MiB each.')}</Meta>
    {filesCleared && <NoticeBox text={t('تغيّرت تفاصيل الدفع. أزلنا المرفقات السابقة. اختر ملفات هذه الدفعة.',
      'Payment details changed. Previous files were cleared. Choose files for this payment.')}/>}
    <Split>
      <Proof label={t('الإيصال','Receipt')} file={draft.attachment} pending={picking} setPending={setPicking}
        change={attachment=>attach({attachment})}/>
      {extra && <Proof label={t('إيصال دعم منفصل','Separate sponsorship receipt')} file={draft.supportAttachment}
        pending={picking} setPending={setPicking} change={supportAttachment=>attach({supportAttachment})}/>}
    </Split>
    <SaveError text={error}/>
    <Row wrap>
      <Button icon={FileText} label={t('مراجعة الإيصال','Review receipt')} disabled={busy || picking || staleMethod || suggestionChanged} onPress={review}/>
      <Cancel close={()=>transition(close)} dirty={hasDraft}/>
    </Row>
  </Card>
}
