import React, { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { AccessibilityInfo, Platform } from 'react-native'
import { ArrowLeft, ArrowRight, Bookmark, Check, ClipboardCheck, Pencil, Trash2 } from 'lucide-react-native'
import { Button, Card, Line, NoticeBox, Row, Section, Stack, Txt, c, useLayout } from '../ui'
import type { Activity, Registration } from '../core/types'
import {
  buildRegistration, emptyForm, firstIncomplete, parseStep, registrationFields, retryFields, reviewRows,
  stageName, stages, stageTitle, validate, type Application, type ApplicationEdit, type Stage,
} from './application'
import {
  currentDraft, discardDraft, draftKey, example, latestReference, matchingReference, programSelection,
  rememberStage, retryRequest, saveDraft, submitDraft, subscribe,
} from './drafts'
import { describe, intentName, programName, refundDifference, type Intent } from './content'
import { Confirmation, OptionFields, StudentFields } from './Fields'
import { KeyValues, type CatalogProps } from './shared'
import { accents, activityColors } from './palette'
import { Illustration } from './Illustration'

type StepProps = {p: CatalogProps; activity: Activity}

function Terms({p, activity}: StepProps) {
  const {go, t} = p
  return <Row wrap gap={6}>
    {activity === 'online' && <Button compact variant="outline" label={t('شروط الحلقات', 'Lesson terms')} onPress={() => go('rules', {activity})}/>}
    <Button compact variant="outline" label={t('الخصوصية', 'Privacy')} onPress={() => go('privacy')}/>
    <Button compact variant="outline" label={t('الاسترداد', 'Refunds')} onPress={() => go('refund')}/>
  </Row>
}

function Review({p, activity, intent, form, edit, busy, retry}: StepProps & {
  intent: Intent; form: Application; edit: (stage: Stage) => void; busy: boolean; retry?: Registration
}) {
  const {t} = p
  const {compact,dir} = useLayout()
  // A retry sends the original translated values, even after a language switch.
  const rows = reviewRows(retry ? retryFields(retry) : registrationFields(form, activity, intent, t), t)
  return <Stack>
    <KeyValues rows={rows}/>
    <Stack style={{flexDirection:compact ? 'column' : dir, flexWrap:'wrap'}} gap={8}>
      <Button variant="outline" compact icon={Pencil} disabled={busy} onPress={() => edit('student')} label={t('تعديل بيانات الطالب', 'Edit student details')}/>
      <Button variant="outline" compact icon={Pencil} disabled={busy} onPress={() => edit('options')} label={t('تعديل تفاصيل الطلب', 'Edit request details')}/>
    </Stack>
    <Line/>
    <Txt weight="medium" color={accents.money.ink}>{intent === 'trial' ? t('التمرينة التجريبية مجانية، ويحتاج الموعد إلى تأكيد.', 'The trial is free. The time requires confirmation.')
      : describe(t, activity, form.branch).fee}</Txt>
    {activity === 'online' && <NoticeBox text={refundDifference(t)}/>}
    <Terms p={p} activity={activity}/>
    <Txt color={c.muted} size={15}>{p.demo
      ? t('سيُحفظ الطلب للتجربة على هذا الجهاز، ويمكن لأدوار الإدارة التجريبية الاطّلاع عليه. لن يُرسل للأكاديمية، ولن يُحجز مكان أو يُخصم مبلغ.',
        'The demo office can view this request on this device. Nothing goes to the academy. No place is booked or payment taken.')
      : t('تُرسل البيانات أعلاه إلى الإدارة للمراجعة. لن يترتب على الطلب حجز مؤكد أو دفع تلقائي.',
        'The details above go to the office for review. This does not confirm a booking or take payment.')}</Txt>
  </Stack>
}

// Only after an explicit attempt. Keep typing undisturbed as each error clears.
function focusFirstError() {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return
  const error = document.querySelector<HTMLElement>('[data-testid="catalog-form"] [role="alert"]')
  const field = error?.parentElement?.querySelector<HTMLElement>('input,textarea,[role="checkbox"],[role="button"]')
  field?.focus({preventScroll:true})
  field?.scrollIntoView({block:'center', inline:'nearest'})
}

export function Apply({p, activity}: StepProps) {
  const {route, actor, demo, t, go, back} = p
  const {ar, compact, dir, width, fontScale} = useLayout()
  const tone = activityColors[activity]
  const {intent, stage, branch} = parseStep(activity, route.sub)
  const key = draftKey(actor, demo, activity, intent)
  const getDraft = () => currentDraft(key)
  const draft = useSyncExternalStore(subscribe, getDraft, getDraft)
  const form = draft?.form ?? emptyForm(branch)
  const [attempts, setAttempts] = useState(0)
  const checked = attempts > 0
  useEffect(() => { if (attempts) focusFirstError() }, [attempts])
  const [confirmClear, setConfirmClear] = useState(false)
  const active = useRef(true)
  useLayoutEffect(() => {
    active.current = true
    return () => {active.current = false}
  }, [])
  const isCurrent = () => active.current && (p.routeCurrent?.() ?? true)
  const busy = !!draft?.pending || p.busy
  const review = stage === 'review', student = stage === 'student'
  const [repeat, setRepeat] = useState<string>()
  const previous = review ? matchingReference(key, form) : undefined
  const repeatBlocked = !!previous && repeat !== previous
  const first = student ? 'student' : firstIncomplete(form, activity, intent, t)
  const allowed = stages.indexOf(stage) <= stages.indexOf(first)
  useEffect(() => {
    if (draft && allowed) rememberStage(key, stage)
  }, [draft, allowed, key, stage])
  const errors = checked ? validate(form, activity, intent, stage, t) : {}
  const update = (edit: ApplicationEdit) => {
    // Native keyboards can deliver several changes before React renders again.
    const latest = getDraft()
    if (!isCurrent() || latest?.pending || (draft && !latest)) return
    const current = latest?.form ?? form
    const change = typeof edit === 'function' ? edit(current) : edit
    if (change.agreed !== undefined && current !== form) return
    setConfirmClear(false)
    if (change.agreed === undefined) setRepeat(undefined)
    if (change.branch) programSelection(actor, demo, activity).remember(intent, change.branch)
    saveDraft(key, {...current, agreed:false, ...change})
  }
  const move = (step: Stage) => {
    const latest = getDraft()
    if (isCurrent() && latest && !latest.pending) go('register', {activity, sub: intent + ':' + step + ':' + latest.form.branch})
  }
  const props = {activity, intent, t, form, update, errors}
  async function next() {
    const latest = getDraft()
    if (!isCurrent() || busy || latest?.pending || confirmClear || repeatBlocked) return
    // Enter must validate the last keystroke. Sending requires the exact review on screen.
    if (review && latest?.form !== form) return
    const firstError = Object.values(validate(latest?.form ?? form, activity, intent, stage, t))[0]
    if (firstError) {
      setAttempts(value => value + 1)
      if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(firstError)
      return
    }
    if (!review) {
      move(student ? 'options' : 'review')
      return
    }
    const request = buildRegistration(form, activity, intent, t)
    if (!request) return
    const id = await submitDraft(key, request, p.register, intent)
    if (id && isCurrent()) go('registered', {id, activity})
  }
  if (draft?.pending && !review) return <Card>
    <Txt accessibilityLiveRegion="polite" weight="medium">{t('جارٍ حفظ الطلب…', 'Saving request…')}</Txt>
  </Card>
  if (!student) {
    const id = latestReference(key)
    if (!draft || !allowed) {
      return <Card>
        <Section title={programName(t, activity)} subtitle={!draft
          ? t('لا توجد مسودة مفتوحة لهذا الطلب.', 'There is no open draft for this request.')
          : t('أكمل البيانات الناقصة قبل المراجعة.', 'Complete the missing details before review.')}/>
        {!draft && id && <Button label={t('عرض مرجع الطلب السابق', 'View previous request reference')}
          onPress={() => go('registered', {activity, id})}/>}
        {draft ? <Button label={stageName(t,first)} onPress={() => move(first)}/> :
          <Button variant={id ? 'outline' : 'primary'} label={t('العودة إلى البرنامج', 'Back to programme')} onPress={() => go('program', {activity})}/>}
      </Card>
    }
  }
  const retry = review ? retryRequest(draft,intent) : undefined
  const nextLabel = student ? t('اختيار تفاصيل الطلب', 'Choose request details') : !review ? t('راجع الطلب', 'Review request')
    : busy ? t('جارٍ حفظ الطلب…', 'Saving request…') : demo ? t('احفظ على هذا الجهاز', 'Save on this device')
      : retry ? t('أعد إرسال الطلب نفسه', 'Retry the same request') : t('أرسل الطلب للإدارة', 'Send request to the office')
  return <Stack style={{maxWidth:790, width:'100%', alignSelf:'center'}} gap={compact ? 12 : 16}>
    <Card testID="catalog-form" gap={compact ? 13 : 16}>
      <Row gap={10} style={{backgroundColor:tone.hero, borderTopLeftRadius:19, borderTopRightRadius:19,
        marginHorizontal:compact ? -16 : -22, marginTop:compact ? -16 : -22,
        paddingHorizontal:compact ? 16 : 22, paddingVertical:compact ? 13 : 16}}>
        <Stack gap={3} style={{flex:1}}>
          <Txt color={tone.onHero} weight="medium" size={14}>{programName(t, activity) + ' · ' + intentName(t, intent, activity)}</Txt>
          <Txt heading accessibilityLiveRegion="polite" color={c.onNav} size={compact ? 19 : 23} weight="bold">{stageTitle(t,stage)}</Txt>
        </Stack>
        {width >= 600 && fontScale <= 1.4 && <Illustration activity={activity} small width={105}/>}
      </Row>
      {student && <>
        {demo && <Stack gap={8}>
          <NoticeBox text={t('للتجربة فقط. أدخل بيانات وهمية. سيبقى الطلب على هذا الجهاز.', 'Demo only. Use fictional details. The request will stay on this device.')}/>
          <Button variant="soft" label={t('املأ ببيانات تجريبية', 'Use sample details')} icon={ClipboardCheck} disabled={!!draft}
            onPress={() => { if (isCurrent() && !getDraft()) saveDraft(key, example(activity, branch)) }}/>
        </Stack>}
        <Txt size={14} color={c.muted}>{t('يملأ ولي الأمر بيانات الطفل. الحقول مطلوبة ما لم تُذكر كلمة اختياري.',
          'A guardian should enter a child’s details. Fields are required unless marked optional.')}</Txt>
        <StudentFields {...props} advance={next}/>
        <Terms p={p} activity={activity}/>
      </>}
      {stage === 'options' && <OptionFields {...props} demo={p.demo} openings={p.openings}/>}
      {review && <>
        <Review p={p} form={form} activity={activity} intent={intent} edit={move} busy={busy} retry={retry}/>
        <Confirmation checked={form.agreed} onChange={() => update({agreed:!form.agreed})} disabled={busy}
          label={demo ? t('راجعت الشروط والبيانات وأؤكد أنها للتجربة فقط.', 'I reviewed the terms and confirm these details are fictional.')
            : t('راجعت الطلب والشروط وسياسة الخصوصية ولديّ إذن بتقديم البيانات.', 'I reviewed the request, terms and privacy policy and have permission to provide these details.')}
          error={errors.agreed}/>
        {previous && <Stack gap={8}>
          <NoticeBox text={t('حفظت طلبًا لنفس الطالب والنشاط ورقم الهاتف في هذه الجلسة. راجع مرجعه قبل تقديم طلب آخر.',
            'You already submitted a request with the same name, programme and phone number in this session. Check its reference before applying again.')}/>
          <Button testID="catalog-previous-receipt" label={t('عرض مرجع الطلب السابق', 'View previous request reference')} variant="outline"
            onPress={() => go('registered',{activity, id:previous})} disabled={busy}/>
          <Confirmation testID="catalog-repeat-confirm" checked={repeat === previous} disabled={busy}
            onChange={() => setRepeat(repeat === previous ? undefined : previous)}
            label={t('أحتاج إلى طلب جديد منفصل لهذا الطالب.', 'I need a separate new request for this student.')}/>
        </Stack>}
      </>}
      {review && draft?.retry && !busy && <Stack gap={8}>
        <NoticeBox tone="error" text={demo
          ? t('تعذّر حفظ الطلب. مسودتك هنا. أعد المحاولة.', 'Couldn’t save the request. Your draft is here. Try again.')
          : retry ? t('تعذّر تأكيد استلام الطلب. عند إعادة المحاولة سنرسل الطلب نفسه بلغته الأصلية لتجنّب التكرار.',
            'Couldn’t confirm receipt. To avoid a duplicate, we’ll retry the same request in its original language.')
          : t('تعذّر تأكيد استلام الطلب السابق. إرسال البيانات المعدّلة يبدأ طلبًا جديدًا. تحقّق مع الإدارة أولًا.',
            'Couldn’t confirm receipt of the earlier request. Sending these changes starts a new request. Check with the office first.')}/>
        {!demo && !retry && <Button variant="outline" label={t('تواصل مع الإدارة','Contact the office')} onPress={() => go('contact')}/>}
      </Stack>}
      {checked && !review && !!Object.keys(errors).length && <NoticeBox tone="error" text={t('صحّح الحقول المبيّنة أعلاه ثم أعد المحاولة.', 'Check the marked fields above and try again.')}/>}
      <Line/>
      <Stack gap={10} style={{flexDirection:compact ? 'column' : dir}}>
        <Button label={nextLabel} icon={review ? Check : undefined} trailing={review ? undefined : ar ? ArrowLeft : ArrowRight}
          onPress={next} disabled={busy || confirmClear || repeatBlocked} style={!compact && {flex:1}} testID="catalog-next"/>
        <Button variant="outline" label={student ? t('رجوع', 'Back') : t('الخطوة السابقة', 'Previous step')}
          icon={ar ? ArrowRight : ArrowLeft} disabled={busy} onPress={student ? back : () => move(review ? 'options' : 'student')}/>
      </Stack>
    </Card>
    {draft && !confirmClear && <Stack gap={4}>
      <Row><Bookmark color={c.muted} size={17}/><Txt color={c.muted} size={14}>
        {t('يمكنك استكمال المسودة من الرئيسية حتى تغلق التطبيق أو تعيد تحميله أو تغيّر الحساب.',
          'Resume from Home until you close the app, reload or switch accounts.')}
      </Txt></Row>
      <Button label={t('حذف المسودة', 'Discard draft')} icon={Trash2} variant="text" compact disabled={busy} onPress={() => setConfirmClear(true)}/>
    </Stack>}
    {confirmClear && <Card>
      <Txt weight="medium" accessibilityRole="alert">{t('هل تريد حذف كل ما أدخلته في هذا الطلب؟ لا يمكن استرجاعه.', 'Discard all details in this draft? This cannot be undone.')}</Txt>
      <Row wrap>
        <Button variant="outline" label={t('احتفظ بالمسودة', 'Keep draft')} onPress={() => setConfirmClear(false)}/>
        <Button variant="danger" label={t('احذف المسودة', 'Discard draft')} onPress={() => {
          if (!isCurrent() || busy || getDraft()?.form !== form) return
          discardDraft(key)
          setAttempts(0)
          setConfirmClear(false)
          if (!student) go('program',{activity})
        }}/>
      </Row>
    </Card>}
  </Stack>
}
