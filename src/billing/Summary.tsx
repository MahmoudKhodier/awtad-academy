import React from 'react'
import type {ScreenProps, T} from '../core/types'
import {fullDate, today} from '../core/time'
import {money} from '../finance/money'
import {Button, Row, Stack, Txt, c} from '../ui'
import {pick} from '../ui/palette'
import {canReadTuition, dues, plans, renewalWindow, totals, unpaidLessons, refundReviewNeeded, refundReviewMessage,
  type Cadence, type Due, type Plan, type Renewal} from './model'
import {displayRefund} from './projection'
import {dateList, termMoveImpact, type MoveImpact} from './settlement'
import {withdrawalSummary} from '../requests/withdrawal'
import {FamilyBalance} from '../balance/Family'

type View=Pick<ScreenProps,'actor'|'data'|'lang'|'t'|'go'> & Partial<Pick<ScreenProps,'student'>>
const zero=BigInt(0)
const panel=()=>({padding:14,borderRadius:14,backgroundColor:c.feeSoft})

export const cadenceName=(cadence:Cadence,t:T)=>cadence==='half'?t('نصف شهر','Half-month'):t('شهر','Monthly')
export function NextPrice({p,next}:{p:View;next:Renewal}) {
  const {lang,t}=p
  return <Stack gap={3}>
    <Txt weight="bold" color={c.fee}>{t('الاستحقاق القادم · ','Next due · ')}{fullDate(next.start,lang)} · {money(next.amount,next.currency)}</Txt>
    <Txt size={14}>{t('حتى ','Through ')}{fullDate(next.end,lang)} · {t('عدد الحصص ','Lessons ')}{next.sessions}</Txt>
    {next.increased && <Txt size={14} weight="medium">{t('المبلغ يشمل زيادة 10% في أول يوليو.','Includes the 10% increase on 1 July.')}</Txt>}
  </Stack>
}

export function PaymentState({items,t,compact,lessons=unpaidLessons(items)}:{
  items:Due[];t:T;compact?:boolean;lessons?:number|null
}) {
  return <Stack gap={6}>
    {totals(items).map(b=>{
      // Each term already has its share of the child's pending tuition.
      // It covers that part of the next payment until the office decides.
      const pending=items.reduce((sum,d)=>d.currency===b.currency?sum+d.pending:sum,zero)
      const uncovered=b.remaining-pending
      return <Stack key={b.currency} gap={2}>
        <Txt weight="bold" size={pending>zero?15:19} color={c.fee}>{b.remaining>zero?
          t('المتبقي · ','Balance due · ')+money(b.remaining,b.currency):t('مسدّد بالكامل','Paid in full')+' · '+b.currency}</Txt>
        <Txt size={14}>{t('الرسوم حتى اليوم · ','Fees to date · ')}{money(b.amount,b.currency)}
          {t('  /  المعتمد · ','  /  Approved · ')}{money(b.paid,b.currency)}</Txt>
        {pending>zero && <>
          <Txt size={15}>{t('منه قيد المراجعة · ','Under review · ')}{money(pending,b.currency)}</Txt>
          <Txt weight="bold" size={19} color={c.fee}>{uncovered>zero?
            t('المطلوب سداده الآن · ','Still to cover · '):t('لا يلزم سداد إضافي الآن · ','No further payment now · ')}
            {money(uncovered,b.currency)}</Txt>
        </>}
      </Stack>
    })}
    {items.some(d=>d.pending>zero) && <Txt size={14} weight="medium">{t(
      'لا تكرّر سداد المبلغ قيد المراجعة. ينخفض الرصيد بعد الاعتماد فقط.',
      'Do not pay the amount under review again. Only approval reduces the balance.')}</Txt>}
    {lessons===null?<Txt weight="medium" color={pick('#172440','#E8EDF5')}>{t(
      'حدّث البيانات أو راجع المدير للتحقق من إيقاف الدخول بسبب الرسوم.',
      'Refresh or ask the manager to check the fee hold.')}</Txt>:
    lessons>=2?<Txt weight="bold" color={c.fee}>{t(
      'توقّف دخول الحلقات لعدم اكتمال السداد بعد حلقتين. ينتهي إيقاف الرسوم عند اعتماد السداد الكامل. إيقاف الغياب مستقل.',
      'Access paused for unpaid fees after two lessons. Full payment approval clears this hold. Absence holds are separate.')}</Txt>:
      lessons===1?<Txt weight="medium">{t('حضر الطالب حلقة دون اكتمال السداد. يتوقف الدخول بعد الحلقة الثانية.',
        'One unpaid lesson attended. Access pauses after the second.')}</Txt>:null}
    {!compact && items.some(d=>d.remaining>zero) && <Txt size={14}>{t(
      'يستحق السداد أول يوم من كل مدة. لا يضيف الغياب رسومًا ولا يُحتسب ضمن حلقتي الإيقاف.',
      'Payment is due on the first day of each term. Absences add no fee and do not count toward the two-lesson pause.')}</Txt>}
  </Stack>
}

export function BillingSummary({p,studentId=p.student?.id,compact=false}:{p:View;studentId?:string;compact?:boolean}) {
  const {actor,data,lang,t,go}=p
  if (!studentId || !actor.id || actor.role!=='parent' || !actor.studentIds.includes(studentId)) return null
  const student=data.students.find(s=>s.id===studentId)
  if (!student) return null
  const day=today()
  const rows=plans(data,studentId)
  const current=rows[rows.length-1]
  const next=current && renewalWindow(data,current,day)
  const items=dues(data,studentId,day)
  const oldest=items.find(d=>d.remaining>zero)
  return <Stack gap={10}><FamilyBalance p={p} studentId={studentId}/><Stack style={panel()} gap={8}>
    <Txt heading weight="bold" color={c.fee}>{t('حالة سداد الاشتراك','Tuition status')}</Txt>
    {items.length?<PaymentState t={t} items={items} compact={compact}/>:<Txt size={17} color={c.ink} weight="bold">{current?.mode==='current' &&
      current.term.start>day && !current.cancelled ?
      t('أول استحقاق · ','First due · ')+fullDate(current.term.start,lang)+' · '+money(current.amount,current.currency):
      current?.cancelled?t('أُلغي الاشتراك قبل البدء. راجع الإدارة لتسوية أي مدفوعات.',
        'Cancelled before lessons started. Ask the office to settle any payments.'):
        next?t('لا توجد رسوم مسجّلة عن المدة الحالية.','No fee recorded for this term.'):
          t('لا توجد رسوم اشتراك مسجّلة هنا. راجع الإدارة قبل السداد.','No fee is on file. Check with the office before paying.')}</Txt>}
    {oldest && <Txt size={14}>{t('أقدم استحقاق · ','Oldest due · ')}{fullDate(oldest.start,lang)}</Txt>}
    {next && <Stack gap={2} testID="next-renewal" style={{borderTopWidth:1,borderTopColor:pick('#DEBC91','#6B5233'),paddingTop:9}}>
      {current.renew ? <>
        <Txt size={14} weight="medium" color={c.ink}>{t('التجديد التلقائي · ','Auto-renewal · ')}{fullDate(next.start,lang)}</Txt>
        <Txt size={15} color={c.ink}>{t('سعر المدة القادمة فقط · ','Next term only · ')}{money(next.amount,next.currency)}</Txt>
      </> : <Txt size={15} weight="medium" color={c.fee}>{t('التجديد متوقف. يمكنك التراجع قبل ','Renewal stopped. Undo before ')}{fullDate(next.start,lang)}</Txt>}
    </Stack>}
    {(compact || !!current) && <Row wrap>
      {compact && <Button compact accent="money" variant="outline" label={t('عرض المدفوعات','View payments')} onPress={()=>go('payments')}/>}
      {!!current && <Button compact accent="money" variant="text" label={t('إدارة الاشتراك','Manage subscription')} onPress={()=>go('subscriptions')}/>}
    </Row>}
  </Stack></Stack>
}

export function RefundQuote({p,plan}:{p:View;plan:Plan}) {
  const {t}=p
  if (plan.mode!=='current' || !canReadTuition(p.actor,plan.entry,p.data)) return null
  const application=p.data.tickets.find(r=>r.kind==='withdraw' && r.preStart && r.studentId===plan.term.studentId &&
    r.stopTerm?.id===plan.term.id && (r.status==='pending' || r.status==='approved' && plan.cancelled) &&
    (p.actor.role!=='parent' || r.submittedBy===p.actor.id))
  if (application) return <Txt size={14}>{withdrawalSummary(application,t)}</Txt>
  const quote=displayRefund(p.actor,p.data,plan)
  if (!quote && refundReviewNeeded(p.data,plan))
    return <Txt weight="medium" size={15} color={c.amber}>{refundReviewMessage(t)}</Txt>
  if (!quote) return <Txt size={14} color={pick('#172440','#E8EDF5')}>{t(
    'حدّث البيانات أو راجع المدير للتحقق من إمكانية الاسترداد.',
    'Refresh or ask the manager to check refund eligibility.')}</Txt>
  return <Stack gap={4}>
    {plan.cancelled && <Txt weight="medium">{t('أُلغي قبل بدء الحلقات.','Cancelled before lessons started.')}</Txt>}
    {(!plan.cancelled || quote.estimate>zero) && <Txt size={14} color={c.muted}>{quote.started?t('بدأت الحلقات. لا استرداد لهذا الاشتراك.',
      'Lessons have started. This term is non-refundable.'):quote.estimate>zero?
      t('تقدير الاسترداد قبل أول حلقة · ','Estimated refund before the first lesson · ')+money(quote.estimate,quote.currency)+
        t(' بعد خصم 10% من المعتمد. التسوية مع الإدارة فقط.',' after deducting 10% of approved payments. The office settles it manually.'):
      t('قبل أول حلقة تخصم الإدارة 10% من المدفوع المعتمد. لا استرداد بعد البدء.',
        'Before lessons start, the office deducts 10% of approved payments. No refund after the first lesson starts.')}</Txt>}
    {!quote.started && quote.estimate>zero && p.actor.role==='parent' && <Button compact variant="outline"
      label={t('مراجعة الاسترداد مع الإدارة','Ask the office about a refund')} onPress={()=>p.go('request',{sub:'support'})}/>}
  </Stack>
}

export function MoveSettlement({p,impact,preview=false}:{p:View;impact?:MoveImpact;preview?:boolean}) {
  if (!impact) return null
  const {t,lang,actor}=p
  const family=actor.role==='parent'
  return <Stack gap={5}>
    {!!impact.dates.length && <Txt weight="bold" color={c.fee}>{preview?t(
      'إذا أوقفت التجديد فلن تتمكن من دخول الحصص التي دُفعت رسوم تغييرها يوم ',
      'Stopping renewal will block access to lessons with paid changes on '):t(
      'الاشتراك لا يغطي الحصص التي دُفعت رسوم تغييرها يوم ',
      'The subscription does not cover lessons with paid changes on ')}
      {dateList(impact.dates,lang)}.</Txt>}
    {impact.pendingChange && <Txt weight="bold" color={c.fee}>{preview?t(
      'إذا أوقفت التجديد، فلن تتمكن الإدارة من تنفيذ تغيير موعد دُفعت رسومه بالفعل.',
      'Stopping renewal will prevent the office from applying a paid lesson change.'):t(
      'تعذّر تنفيذ تغيير موعد دُفعت رسومه لأن الاشتراك لا يغطي الموعد الجديد.',
      'The office cannot apply a paid lesson change because the new time is outside the subscription.')}</Txt>}
    {impact.review && <Txt weight="medium">{t('تعذّر تأكيد موعد حصة دُفعت رسوم تغييرها. يلزم أن تراجع الإدارة الجدول.',
      'A paid lesson change has no confirmed date. The office needs to check the schedule.')}</Txt>}
    {!preview && <Txt size={14}>{impact.undoBefore ?
      t('يمكن للأسرة التراجع عن الإيقاف قبل ','The family can undo the stop before ')+fullDate(impact.undoBefore,lang)+
        t(' بتوقيت القاهرة.',' in Cairo.')+(impact.undoDates?.length ?
          t(' ينطبق التراجع فقط على ',' Undo applies only to ')+dateList(impact.undoDates,lang)+'.':'') :
      t('لم يعد التراجع عن الإيقاف متاحًا.','The stop can no longer be undone.')}</Txt>}
    <Txt size={14}>{family ? t(
      'إذا بقي التجديد متوقفًا، راجع الإدارة لتسوية رسوم التغيير يدويًا. لا تدفع مجددًا. لا يُردّ المبلغ تلقائيًا.',
      'If renewal stays off, contact the office for manual settlement of the change fee. Do not pay again. There is no automatic refund.') :
      t('راجع التغطية مع الأسرة وسوِّ رسوم التغيير يدويًا عند الحاجة. لا تطلب دفعة أخرى. لا يُردّ المبلغ تلقائيًا.',
        'Check coverage with the family and settle the change fee manually if needed. Do not collect it again. There is no automatic refund.')}</Txt>
    {family && !preview && <Button compact variant="outline" label={t('مراسلة الإدارة','Contact the office')}
      onPress={()=>p.go('request',{sub:'support'})}/>}
  </Stack>
}

export function TermBilling({p,plan,line,day}:{p:View;plan:Plan;line?:Due;day:string}) {
  if (!canReadTuition(p.actor,plan.entry,p.data)) return null
  const {t,lang}=p
  const next=renewalWindow(p.data,plan,day)
  const stopped=!plan.renew?termMoveImpact(p.data,p.actor,plan,day):undefined
  return <Stack gap={7} style={panel()}>
    {plan.mode==='current' && !plan.cancelled && <Txt weight="bold" color={c.fee}>
      {cadenceName(plan.cadence,t)} · {money(plan.amount,plan.currency)}
    </Txt>}
    {line && <Txt size={15}>{t('المعتمد · ','Approved · ')}{money(line.paid,line.currency)}
      {t('  /  المتبقي · ','  /  Due · ')}{money(line.remaining,line.currency)}</Txt>}
    {plan.mode==='next' && <Txt size={14}>{t('لم نضف رسومًا للمدة القديمة.','No fee added to the old term.')}</Txt>}
    {next && <Stack gap={5}>
      <Txt weight="bold">{plan.renew?t('التجديد التلقائي مفعّل','Auto-renewal on'):
        t('التجديد متوقف باختيار الأسرة','Renewal stopped by the family')}</Txt>
      {plan.renew?<NextPrice p={p} next={next}/>:!stopped && <Txt size={14}>{t('يمكن للأسرة التراجع قبل ','The family can undo before ')}
        {fullDate(next.start,lang)}{t(' بتوقيت القاهرة.',' in Cairo.')}</Txt>}
      {plan.renew && <Txt size={14}>{t('تزيد الرسوم 10% في أول يوليو سنويًا. لا نخصم أموالًا تلقائيًا.',
        'Fees rise 10% each 1 July. Money is never taken automatically.')}</Txt>}
      {p.data.tickets.some(r=>r.studentId===plan.term.studentId && r.status==='pending' &&
        r.booking?.renewal===plan.entry.id && (p.actor.role!=='parent'||r.submittedBy===p.actor.id)) &&
        <Txt weight="medium">{t('إيقاف التجديد يمنع تنفيذ الزيادة المحجوزة. إن دفعت رسومها، راجع الإدارة للتسوية.',
          'Stopping renewal blocks the reserved increase. If you paid for it, contact the office for settlement.')}</Txt>}
    </Stack>}
    <MoveSettlement p={p} impact={stopped}/>
    {(plan.cancelled || plan.entry.fields.reviewPaid!==undefined || plan.term.end>=day) && <RefundQuote p={p} plan={plan}/>}
  </Stack>
}
