import React, {useState} from 'react'
import {Check, Plus} from 'lucide-react-native'
import {normalize} from '../core/time'
import type {Entry} from '../core/types'
import {Button, c, Card, Choice, Empty, Field, Row, Section, Split, Stack, Tag, Txt} from '../ui'
import {AmountField, amountError, Cancel, Confirm, CurrencyPicker, Detail, ListRow, Meta, MonthPicker, personLabel,
  ReviewChanged, SaveError, stamp, Status, useFinance, useRecord, useReview, useViewState} from './common'
import {acknowledge, create, currentMonth, decide, issueText, newest, optional, pendingFirst, prepare} from './model'
import {minorUnits, money, type Currency} from './money'
import {AvailableMethods} from './methods'
import {activeSalary, validMonth, validText} from './policy'
import {Adjustments, Breakdown, parseAdjustments, Rates, StaffPicker, type ChangeDraft} from '../payops/Staff'
import {calculate, calculationFields, calculationMatches, effectiveRate, readCalculation} from '../payops/salary'
import {Wallets} from '../payops/Wallets'
import {PayrollBatch} from '../payops/PayrollBatch'
import {forSalary, transferShares, type Share} from '../payops/splitReview'
import {needsFollowUp, ShareNotice, SplitCheck, TransferReview} from '../payops/TransferReview'

function SalaryForm({initialMonth,close}: {initialMonth:string; close:(month?:string,staffId?:string)=>void}) {
  const {actor,data,lang,t} = useFinance()
  const {id,submit,busy,error,setError,canAct,transition} = useRecord()
  const [month,setMonth] = useState(initialMonth)
  const [manual,setManual] = useState(false)
  const [adjustments,setAdjustments] = useState<ChangeDraft[]>([])
  const [staffId, select] = useState('')
  const [currency, setCurrency] = useState<Currency>('EGP')
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [preview, setPreview, changed] = useReview<Entry>()
  const existing = activeSalary(data.entries,staffId,month,currency)
  const people = data.people.filter(p=>p.active && p.role!=='manager')
  const person = people.find(p=>p.id===staffId)
  const rate = effectiveRate(data.entries,staffId,month,currency)
  const agreed = manual || !rate
  const changes = parseAdjustments(adjustments)
  const gross = minorUnits(amount)
  const pay = (!agreed || gross) ? calculate(data,staffId,month,currency,changes ?? [],agreed ? gross : undefined) : undefined
  const calculated = !agreed || !!adjustments.length
  const reviewed = preview && readCalculation(preview.fields)
  const shares = forSalary(transferShares(actor,data),staffId,month)
  function review() {
    if (!canAct()) return
    if (!person) return setError(issueText('staff',t))
    if (!validMonth(month)) return setError(t('راجع شهر الراتب.', 'Check the salary month.'))
    if (agreed && !gross) return setError(amountError(t))
    if (!changes) return setError(t('أدخل مبلغًا موجبًا وسببًا واضحًا لكل تسوية.', 'Enter a positive amount and a reason for each adjustment.'))
    if (!pay?.valid) return setError(t('راجع الحصص والتسويات. يجب أن يكون الصافي موجبًا.',
      'Check the lessons and adjustments. Net pay must be positive.'))
    const fields = calculated ? calculationFields(pay.detail) : {}
    if (!fields) return setError(t('تفاصيل الشهر أطول من الحد المسموح.', 'This month exceeds the breakdown size limit.'))
    const entry = create(id,actor,'salary',{month,currency,amount:pay.amount,status:'pending',...fields,...optional('note',note)}, {staffId})
    const {issue} = prepare(actor,data,entry)
    if (issue==='duplicate') return setError(t('يوجد راتب لهذا الموظف بنفس الشهر والعملة. راجع السجل أولًا.',
      'A salary exists for this staff member, month and currency. Check the existing record.'))
    if (calculated && issue==='invalid' && !calculationMatches(entry,data))
      return setError(t('راجع الحصص في سجل الرواتب. لا يمكن احتساب الحصة مرتين.', 'Check salary records. A lesson can only be counted once.'))
    if (issue) return setError(issueText(issue,t))
    setError('')
    transition(()=>setPreview(entry))
  }
  const reviewedPerson = preview && people.find(p=>p.id===preview.staffId)
  if (preview && !existing) return <Card>
    <Section title={t('مراجعة بيانات الراتب','Review salary')} subtitle={preview.fields.month}/>
    <Detail title={t('الموظف','Staff member')}>{personLabel(reviewedPerson,lang)} · {preview.staffId}</Detail>
    {reviewed && <Breakdown detail={reviewed} currency={preview.fields.currency}/>}
    <Detail title={t('الراتب','Salary')} strong>{money(preview.fields.amount,preview.fields.currency)}</Detail>
    <ShareNotice rows={shares} currency={currency}/>
    {!!preview.fields.note && <Detail title={t('ملاحظات','Note')}>{preview.fields.note}</Detail>}
    <Meta>{t('سيظهر الراتب للموظف للمراجعة قبل الاعتماد.', 'The staff member will see this salary for review.')}</Meta>
    <SaveError text={error}/>
    <Row wrap>
      <Button icon={Check} disabled={busy || !reviewedPerson} label={t('حفظ الراتب للمراجعة','Save for review')}
        onPress={async()=>{if (await submit(preview,t('حُفظ الراتب للمراجعة','Salary saved for review'))) close(preview.fields.month)}}/>
      <Button label={t('تعديل','Edit')} variant="outline" disabled={busy} onPress={()=>transition(()=>{setPreview(undefined); setError('')})}/>
    </Row>
  </Card>
  return <Card>
    <Section title={t('تسجيل راتب','New salary')} subtitle={t('اختر الموظف والشهر لمراجعة الحساب أو إدخال مبلغ متفق عليه.', 'Select a staff member and month to calculate pay or enter an agreed amount.')}/>
    {changed && <ReviewChanged/>}
    <StaffPicker staffId={staffId} select={id=>{if (canAct()) select(id)}}/>
    <Split>
      <MonthPicker month={month} change={s=>{if (canAct()) setMonth(s)}}/>
      <CurrencyPicker currency={currency} change={s=>{if (canAct()) setCurrency(s)}}/>
    </Split>
    {rate && <Row wrap>
      <Choice label={t('حسب الأجر المسجّل','Use saved rate')} selected={!manual} onPress={()=>setManual(false)}/>
      <Choice label={t('مبلغ متفق عليه','Agreed amount')} selected={manual} onPress={()=>setManual(true)}/>
    </Row>}
    {!!person && !rate && <Meta>{t('لا يوجد أجر لهذا الشهر والعملة. أدخل المبلغ أو حدّد أجر الموظف في سجل الرواتب.',
      'No rate applies here. Enter an agreed amount or set a staff pay rate in Salary records.')}</Meta>}
    {agreed && <AmountField value={amount} change={s=>{if (canAct()) setAmount(s)}} currency={currency}/>}
    {calculated && pay && <Breakdown detail={pay.detail} currency={currency}/>}
    {pay && !agreed && pay.detail.basis!=='month' && !pay.detail.lessons.length &&
      <Meta>{t('لا توجد حصة مكتملة انتهت وبها حضور منشور لهذا المعلّم.', 'No finished lessons with published attendance for this teacher.')}</Meta>}
    <ShareNotice rows={shares} currency={currency}/>
    <Adjustments items={adjustments} change={setAdjustments} currency={currency}/>
    {pay && changes && calculated && <Detail title={t('صافي الراتب','Net pay')} strong>{money(pay.amount,currency)}</Detail>}
    <Field label={t('ملاحظة للموظف (اختياري)','Note to the staff member (optional)')} value={note}
      maxLength={500} onChangeText={s=>{if (canAct()) setNote(s)}}/>
    {existing && <Stack gap={8}>
      <Detail title={t('الراتب المسجّل لهذا الموظف والشهر','Existing salary for this staff member and month')} strong>
        {money(existing.fields.amount,currency)}
      </Detail>
      <Button label={t('تجاهل المسودة وعرض الراتب المسجّل','Discard draft and view saved salary')}
        disabled={busy} onPress={()=>close(month,staffId)}/>
    </Stack>}
    <SaveError text={error}/>
    <Row wrap>
      <Button label={t('مراجعة الراتب','Review salary')} onPress={review} disabled={busy || !!existing}/>
      <Cancel dirty={!!(amount || note || staffId || adjustments.length)} close={()=>transition(()=>close())}/>
    </Row>
  </Card>
}

function ManagerDecision({entry,close,hasShares}: {entry:Entry; close:()=>void; hasShares:boolean}) {
  const {t,actor,data} = useFinance()
  const {submit,busy,error,setError,canAct,transition} = useRecord()
  const [reply,setReply] = useState('')
  const [decision,setDecision,changed] = useReview<'approved'|'cancelled'>()
  const [checked,check] = useReview<boolean>()
  const needsCheck = hasShares && !checked
  const approve = decision==='approved'
  const question = entry.fields.ack==='question'
  const stale = !!entry.fields.calculation && !calculationMatches(entry,data)
  const wait = !!entry.fields.calculation && entry.fields.ack!=='confirmed'
  function choose(next:'approved'|'cancelled') {
    if (!canAct() || (next==='approved' && needsCheck)) return
    if ((next==='cancelled' || question) && !reply.trim())
      return setError(t('اكتب ردًا للموظف يوضّح القرار.', 'Explain the decision to the staff member.'))
    transition(()=>{setDecision(next); setError('')})
  }
  async function finish() {
    if (approve && needsCheck) return
    if (decision && await submit(decide(entry,actor,decision,reply),
      approve?t('تم اعتماد الراتب','Salary approved'):t('أُلغي السجل ويمكن إدخال راتب بديل.','Record voided. A replacement can now be entered.'),entry)) close()
  }
  return <Stack gap={10}>
    {changed && <ReviewChanged/>}
    {stale ? <Meta>{t('تغيّرت بيانات الحساب. ألغِ السجل وأعد حساب الراتب.', 'Calculation inputs changed. Void this record and recalculate.')}</Meta> :
      wait && <Meta>{question ? t('راجع التعليق ثم ألغِ السجل لإصدار راتب مصحّح.', 'Review the comment, then void and reissue the salary.') :
        t('انتظر تأكيد الموظف قبل الاعتماد.', 'Wait for staff confirmation before approval.')}</Meta>}
    <Field label={question?t('الرد على تعليق الموظف','Respond to the staff comment'):t('الرد (مطلوب عند الإلغاء)','Reply (required to void)')}
      value={reply} onChangeText={s=>{if (!decision && canAct()) { setReply(s); setError('') }}} maxLength={500} editable={!decision}/>
    {hasShares && !decision && <SplitCheck checked={!!checked} toggle={()=>{if (canAct()) check(!checked)}}/>}
    <SaveError text={error}/>
    {decision ? <Confirm label={approve?t('تأكيد الاعتماد','Confirm approval'):t('تأكيد الإلغاء','Confirm void')}
      danger={!approve} onConfirm={finish} cancel={()=>transition(()=>setDecision(undefined))}
      detail={approve ? t('سيُحتسب الراتب ضمن مصروفات الشهر. لا يمكن تعديل المبلغ بعد الاعتماد.',
        'This amount will count towards monthly spending. Approval locks the amount.') :
        t('سيُلغى سجل الراتب وسيظل ظاهرًا مع السبب.', 'This salary will be voided and its reason kept on file.')}/> :
      <Row wrap>
        <Button label={t('اعتماد الراتب','Approve salary')} disabled={busy || stale || wait || needsCheck} onPress={()=>choose('approved')}/>
        <Button label={t('إلغاء سجل الراتب','Void salary')} variant="outline" disabled={busy} onPress={()=>choose('cancelled')}/>
        <Cancel dirty={!!reply} close={()=>transition(close)}/>
      </Row>}
  </Stack>
}

function StaffReply({entry,close}: {entry:Entry; close:()=>void}) {
  const {t} = useFinance()
  const {submit,busy,error,setError,transition} = useRecord()
  const [comment,setComment] = useState('')
  const hasComment = !!comment.trim()
  async function respond() {
    if (hasComment && !validText(comment.trim())) return setError(issueText('invalid',t))
    if (await submit(acknowledge(entry,comment),hasComment?t('حُفظ تعليقك للإدارة','Comment saved for management') :
      t('أكدت بيانات الراتب','Salary details confirmed'),entry)) close()
  }
  return <Stack gap={10}>
    <Field label={t('تعليق للإدارة (اختياري)','Comment to management (optional)')} value={comment}
      onChangeText={s=>{setComment(s);setError('')}} maxLength={500}/>
    <Meta>{t('يمكنك الرد مرة واحدة. التأكيد يخص البيانات فقط.', 'You can respond once. Confirmation covers the details only.')}</Meta>
    <SaveError text={error}/>
    <Row wrap>
      <Button label={hasComment?t('حفظ التعليق للإدارة','Save comment for management'):t('تأكيد بيانات الراتب','Confirm salary details')}
        disabled={busy} onPress={respond}/>
      <Cancel dirty={!!comment} close={()=>transition(close)}/>
    </Row>
  </Stack>
}

function SalaryRow({entry,first,shares}: {entry:Entry; first:boolean; shares:Share[]}) {
  const {actor,data,lang,t} = useFinance()
  const [open,show] = useState(false)
  const f = entry.fields
  const manager = actor.role==='manager'
  const detail = readCalculation(f)
  const member = data.people.find(p=>p.id===entry.staffId)
  const actionable = manager ? f.status==='pending' : f.status!=='cancelled' && !f.ack
  return <ListRow highlight={open || (actionable && first)}>
    <Row wrap style={{justifyContent:'space-between'}}>
      <Stack gap={4} style={{flexShrink:1}}>
        {manager && <Txt weight="bold">{personLabel(member,lang)} · {entry.staffId}</Txt>}
        <Txt weight="bold" size={18}>{money(f.amount,f.currency)} · {f.month}</Txt>
      </Stack>
      <Status value={f.status}/>
    </Row>
    {detail && <Breakdown detail={detail} currency={f.currency}/>}
    {manager && f.status!=='cancelled' && <ShareNotice rows={shares} currency={f.currency}/>}
    {!!f.note && <Detail title={t('ملاحظة','Note')}>{f.note}</Detail>}
    <Row wrap style={{justifyContent:'space-between'}}>
      {f.ack==='confirmed' ? <Tag label={t('أكّد الموظف البيانات','Details confirmed')}/> :
        f.ack==='question' ? <Tag tone="amber" label={t('لدى الموظف تعليق','Staff comment')}/> :
          f.status!=='cancelled' && <Meta>{t('لم يُسجّل رد بعد','No response yet')}</Meta>}
      {actionable && !open && <Button label={manager?t('مراجعة الراتب','Review salary'):t('تأكيد أو تعليق','Confirm or comment')}
        compact variant={first?'primary':'outline'} onPress={()=>show(true)}/>}
    </Row>
    {!!f.comment && <Detail title={t('تعليق الموظف','Comment')}>{f.comment}</Detail>}
    {!!f.response && <Detail title={t('رد الإدارة','Management reply')}>{f.response}</Detail>}
    {entry.updatedAt && <Meta>{t('آخر تعديل','Last updated')} · {stamp(entry.updatedAt)}</Meta>}
    {actionable && open && (manager ? <ManagerDecision entry={entry} hasShares={!!shares.length} close={()=>show(false)}/> :
      <StaffReply entry={entry} close={()=>show(false)}/>)}
  </ListRow>
}

export function Payroll() {
  const {actor, data, route,t} = useFinance()
  const manager = actor.role==='manager'
  const [adding,add] = useViewState(manager && route.sub==='new')
  const [tool,open] = useViewState<string|undefined>(route.sub)
  const [month,setMonth] = useViewState(currentMonth)
  const [monthly, filterMonth] = useViewState(false)
  const [query, search] = useViewState('')
  const [limit,show] = useState(20)
  const staffIds = new Set(data.people.filter(p=>normalize(p.name+' '+p.nameEn+' '+p.id).includes(normalize(query))).map(p=>p.id))
  const rows = data.entries.filter(e=>e.kind==='salary' && (!monthly || e.fields.month===month) &&
    (!manager || !query || staffIds.has(e.staffId!))).sort(manager ? pendingFirst :
      (a,b)=>b.fields.month.localeCompare(a.fields.month) || newest(a,b))
  const initialMonth = monthly && validMonth(month) ? month : currentMonth()
  const shares = transferShares(actor,data)
  const outstanding = shares.filter(s=>needsFollowUp(s) && (!monthly || s.month===month)).length
  if (manager && tool==='splits') return <TransferReview rows={shares} initialMonth={monthly ? initialMonth : undefined}
    close={()=>open(undefined)}/>
  if (tool==='wallets') return <Wallets close={()=>open(undefined)}/>
  if (manager && tool==='rates') return <Rates initialMonth={initialMonth} close={()=>open(undefined)}/>
  if (manager && (tool==='batch' || tool==='transfers')) return <PayrollBatch initialMonth={initialMonth}
    transfers={tool==='transfers'} close={()=>open(undefined)}/>
  if (adding) return <SalaryForm initialMonth={monthly?month:currentMonth()}
    close={(selected,staffId)=>{if (selected) {setMonth(selected);filterMonth(true);search(staffId ?? '')} add(false)}}/>
  return <Stack><Card>
    <Section title={manager?t('سجل الرواتب','Salary records'):t('راتبي','My salary')}
      subtitle={t('سجل داخلي فقط. لا تُحوّل أموال من هنا.', 'Internal records only. No funds are transferred.')}/>
    {!manager && <Button variant="outline" label={t('طريقة استلام راتبي','Salary destination')} onPress={()=>open('wallets')}/>}
    {manager && <>
      <Row wrap>
        <Button icon={Plus} label={t('تسجيل راتب','New salary')} onPress={()=>add(true)}/>
        <Button variant="outline" label={t('أجر الموظف','Staff pay rate')} onPress={()=>open('rates')}/>
        <Button variant="outline" label={t('اعتماد جماعي','Batch approval')} onPress={()=>open('batch')}/>
        {!!shares.length && <Button variant="outline" label={t('مراجعة التقسيمات','Review splits')} onPress={()=>open('splits')}/>}
        <Button variant="outline" label={t('مراجعة المحافظ','Review wallets')} onPress={()=>open('wallets')}/>
        <Button variant="outline" label={t('كشف التحويلات','Transfer list')} onPress={()=>open('transfers')}/>
      </Row>
      {!!outstanding && <Meta>{t('حصص نقل تحتاج إلى متابعة في مراجعة التقسيمات','Open transfer shares in Review splits')} · {outstanding}</Meta>}
      <Field label={t('اسم الموظف أو الكود','Staff name or code')} value={query} onChangeText={search}/>
    </>}
    <Row wrap>
      <Choice label={t('كل الشهور','All months')} selected={!monthly} onPress={()=>filterMonth(false)}/>
      <Choice label={t('شهر محدد','Select a month')} selected={monthly} onPress={()=>filterMonth(true)}/>
    </Row>
    {monthly && <MonthPicker month={month} change={setMonth}/>}
    {manager && rows[0]?.fields.status==='pending' && <Txt color={c.primary} weight="medium">{t('ابدأ هنا · الأقدم أولًا','Start here · Oldest first')}</Txt>}
    {!rows.length && <Empty title={t('لا توجد رواتب للعرض','No salary records to show')}/>}
    {rows.slice(0,limit).map((e,i)=><SalaryRow entry={e} key={e.id} first={i===0}
      shares={forSalary(shares,e.staffId,e.fields.month)}/>)}
    {rows.length>limit && <Button label={t('عرض المزيد','Show more')} variant="soft" onPress={()=>show(limit+20)}/>}
  </Card>
    {!manager && <AvailableMethods/>}
  </Stack>
}
