import React, { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Mail, UserPlus } from 'lucide-react-native'
import type { ScreenProps, T } from '../core/types'
import { Button, Card, Field, Line, NoticeBox, Section, Stack, Tile, Txt, c } from '../ui'
import { mailbox, type GuardianInput, type GuardianRequest, type GuardianResult } from './client'
import { alreadyLinked, codeError, explanation, nextRequest, type Mode, type Sent, type Status } from './flow'

type Props = {p: ScreenProps & {guardian?: GuardianRequest}, mode?: Mode, children?: ReactNode}
type FormProps = Props & {mode: Mode}

function title(t: T, mode: Mode) {
  return mode === 'link' ? t('ربط أخ أو أخت', 'Link a sibling') : t('تغيير بريد الدخول', 'Change sign-in email')
}

function Resend({t, busy, onPress}: {t: T, busy: boolean, onPress: () => void}) {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setReady(true), 60000)
    return () => clearTimeout(timer)
  }, [])
  return <Button variant="soft" disabled={busy || !ready} onPress={onPress}
    label={ready ? t('إعادة إرسال الرمز', 'Resend code') : t('يمكن إعادة الإرسال بعد دقيقة', 'Resend available after one minute')}/>
}

function OfficeHelp({p, mode}: FormProps) {
  const {t} = p
  if (mode === 'link') return <Txt color={c.muted}>
    {t('بدون دعوة سارية، اطلب من الإدارة التحقق من صلة القرابة في الطلب أدناه.',
      'Without a current invitation, use the request below so the office can verify guardianship.')}
  </Txt>
  return <Stack gap={8}>
    <Txt color={c.muted}>{t('لا تستطيع فتح بريد الدخول؟ اطلب المساعدة من الإدارة. تغيير بريد الطالب أدناه يخصّ التواصل فقط.',
      'Lost access to your sign-in email? Ask the office for help. The student email below is for contact only.')}</Txt>
    <Button variant="outline" disabled={p.busy} onPress={() => p.go('request', {sub: 'support'})}
      label={t('طلب مساعدة في تسجيل الدخول', 'Ask for sign-in help')}/>
  </Stack>
}

function Verify({p, mode, children}: FormProps) {
  const {t, guardian} = p
  const link = mode === 'link'
  const [status, setStatus] = useState<Status>()
  const [sent, setSent] = useState<Sent & { expiresAt: number }>()
  const [value, setValue] = useState('')
  const [otp, setOtp] = useState('')
  const [failure, setFailure] = useState('')
  const [done, setDone] = useState<Extract<GuardianResult, {kind: 'linked' | 'changed'}>>()
  const [pending, setPending] = useState(false)
  const lock = useRef(false)
  const mounted = useRef(false)
  const current = useRef<typeof run>(undefined)
  const busy = pending || p.busy
  const officeLabel = link ? t('طلب الربط من الإدارة', 'Request a link through the office') :
    t('تغيير بريد التواصل للطالب فقط', 'Change only the student contact email')

  function expired() {
    setSent(undefined)
    setOtp('')
    setFailure('GUARDIAN_EXPIRED')
  }

  async function run(input: GuardianInput) {
    if (!guardian || lock.current || !mounted.current || current.current !== run || busy) return
    if ('otp' in input && (!sent || Date.now() >= sent.expiresAt)) return expired()
    lock.current = true
    setPending(true)
    setFailure('')
    let result: GuardianResult | undefined
    try { result = await guardian(input) }
    catch (error) { result = {kind: 'error', code: error instanceof Error ? error.message : 'NETWORK'} }
    finally {
      lock.current = false
      if (mounted.current) setPending(false)
    }
    if (!mounted.current) return
    if (input.action === 'cancel') {
      setSent(undefined)
      setOtp('')
      if (result?.kind !== 'cancelled') setFailure('CANCEL_FAILED')
      return
    }
    if (!result || result.kind === 'error') {
      const code = result?.code ?? 'NETWORK'
      const confirming = input.action === 'confirm-email' || input.action === 'confirm-link'
      const responseError = code.startsWith('GUARDIAN_') || ['UNAUTHORIZED', 'RATE_LIMIT', 'INVALID', 'FORBIDDEN'].includes(code)
      setFailure(confirming && !responseError ? 'UNCERTAIN' : code)
      if (code === 'GUARDIAN_EXPIRED' || code === 'GUARDIAN_DELIVERY' || code === 'GUARDIAN_OFFICE' ||
          (code === 'RATE_LIMIT' && input.action === 'verify-current')) {
        setSent(undefined)
        setOtp('')
      }
      return
    }
    if (result.kind === 'status') setStatus(result)
    if (result.kind === 'sent') {
      setSent({...result, expiresAt: Date.now() + result.expiresInSeconds * 1000})
      setOtp('')
    }
    if (result.kind === 'linked' || result.kind === 'changed') {
      setDone(result)
      setValue('')
      setSent(undefined)
      setOtp('')
    }
  }

  useLayoutEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  // A callback retained from a previous step must not send a code or confirm
  // stale details, even if that step's request has since finished.
  useLayoutEffect(() => {
    current.current = run
    return () => { current.current = undefined }
  })
  useEffect(() => {
    // Only a read. The parent must explicitly request every outgoing message.
    if (!busy && !status && !failure) void run({action: 'status'})
  }, [busy, status, failure])
  useEffect(() => {
    if (!sent || pending || failure === 'UNCERTAIN') return
    const timer = setTimeout(expired, Math.max(0, sent.expiresAt - Date.now()))
    return () => clearTimeout(timer)
  }, [sent, pending, failure])

  const linked = done?.kind === 'linked' && p.actor.studentIds.includes(done.studentId)
    ? p.data.students.find(student => student.id === done.studentId) : undefined
  if (done) return <Card testID="guardian-done">
    <NoticeBox tone="success" text={done.kind === 'linked' ?
      t('تم الربط. يمكنك الآن اختيار الطالب من حساب الأسرة.', 'Linked. You can now choose the student in Family.') :
      t('تغيّر بريد الدخول. سجّل الدخول بالبريد الجديد.', 'Sign-in email changed. Sign in with your new email.')}/>
    {linked && <Button disabled={busy} label={t('متابعة باسم ', 'Continue as ') + t(linked.name, linked.nameEn || linked.name) + ' · ' + linked.code}
      onPress={() => { p.selectStudent(linked.id); p.go('today') }}/>}
    <Button variant={linked ? 'outline' : 'primary'} disabled={busy}
      label={done.kind === 'linked' ? t('فتح حساب الأسرة', 'Open Family') : t('تسجيل الدخول', 'Sign in')}
      onPress={() => p.go(done.kind === 'linked' ? 'family' : 'login')}/>
  </Card>

  const error = failure && <NoticeBox tone="error" text={explanation(t, failure)}/>
  const canStart = status?.enabled && status.address && (!link || status.invited)
  if (!canStart) {
    const checking = !status && !failure
    return <Stack>
      <Card testID="guardian-status" gap={12}>
        <Section title={title(t, mode)}/>
        {checking && <Txt accessibilityLiveRegion="polite">{t('جارٍ التحقّق من حساب الأسرة…', 'Checking the family account…')}</Txt>}
        {!!error && error}
        {status && (!status.enabled || !status.address) && <Txt>{!status.enabled ?
          t('التحقّق بالبريد غير متاح حاليًا.', 'Email verification is currently unavailable.') :
          t('تحتاج إلى بريد دخول موثّق لدى الإدارة.', 'The office needs to verify your sign-in email first.')}</Txt>}
        {!checking && <>
          <OfficeHelp p={p} mode={mode}/>
          <Button variant="text" disabled={busy} label={t('التحقق مرة أخرى', 'Check again')} onPress={() => run({action: 'status'})}/>
        </>}
      </Card>
      {!checking && children}
    </Stack>
  }

  const newProof = sent?.purpose === 'change-new'
  const duplicate = link && alreadyLinked(p, value)
  const next = duplicate ? undefined : nextRequest(mode, value, sent, otp)
  const address = mailbox(value)
  const step = link ? (sent ? '2 / 2' : '1 / 2') : (newProof ? '3 / 3' : sent ? '2 / 3' : '1 / 3')
  const target = newProof ? address : status.address
  const confirm = link ? t('تأكيد ربط الطالب', 'Confirm sibling link') :
    newProof ? t('تغيير بريد الدخول والخروج من كل الأجهزة', 'Change email and sign out everywhere') :
      t('تحقّق وأرسل رمزًا للبريد الجديد', 'Verify and send a code to the new email')
  const back = () => sent && run({action: 'cancel', challenge: sent.challenge})
  return <Card gap={14} testID="guardian-verification">
    <Section title={title(t, mode)} subtitle={t('الخطوة ', 'Step ') + step}/>
    <Stack gap={4}>
      <Txt weight="medium" color={c.forest}>{sent ?
        (newProof ? t('أرسلنا الرمز إلى البريد الجديد', 'We sent a code to your new email') :
          t('أرسلنا الرمز إلى بريد الدخول الحالي', 'We sent a code to your current sign-in email')) :
        t('سنرسل رمزًا إلى بريد الدخول الحالي', 'We’ll send a code to your current sign-in email')}</Txt>
      <Txt style={{writingDirection: 'ltr'}}>{target}</Txt>
    </Stack>
    {!sent ? <>
      <Field testID="guardian-target" value={value} autoCapitalize="none" autoCorrect={false}
        label={link ? t('رمز الطالب للأخ أو الأخت', 'Sibling’s student code') : t('بريد الدخول الجديد', 'New sign-in email')}
        editable={!busy} keyboardType={link ? 'default' : 'email-address'} maxLength={link ? 96 : 254}
        error={duplicate ? t('هذا الطالب مرتبط بحساب الأسرة بالفعل.', 'This student is already linked to your family.') :
          value.trim() && !next ? (link ? t('راجع رمز الطالب دون مسافات.', 'Check the code and remove spaces.') :
          t('اكتب بريدًا مثل name@example.com', 'Enter an address like name@example.com')) : undefined}
        hint={link ? t('لديك دعوة ربط. استخدم رمز الطالب الذي أعطته لك الأكاديمية.', 'You have an invitation. Use the student code supplied by the academy.') :
          t('سنطلب رمزًا من كل بريد. سيبقى بريد التواصل للطالب كما هو.', 'You’ll need a code from each inbox. Student contact details stay the same.')}
        onChangeText={text => {setValue(text); setFailure('')}}/>
    </> : <>
      {!newProof && <Stack gap={3}>
        <Txt color={c.muted}>{link ? t('رمز الطالب المطلوب ربطه', 'Student code to link') : t('بريد الدخول الجديد', 'New sign-in email')}</Txt>
        <Txt weight="medium" style={{writingDirection: 'ltr'}}>{link ? value.trim() : address}</Txt>
      </Stack>}
      <Field key={sent.challenge} testID="guardian-otp" keyboardType="numeric" autoComplete="one-time-code" autoFocus
        label={newProof ? t('رمز البريد الجديد', 'Code from the new email') : t('رمز البريد الحالي', 'Code from the current email')}
        value={otp} maxLength={18} autoCorrect={false} autoCapitalize="none" editable={!busy}
        onChangeText={text => {setOtp(text); setFailure('')}} error={codeError(t, otp)}
        hint={sent.expiresInSeconds === 300 ?
          t('٦ أرقام، صالحة لخمس دقائق. لا تشارك الرمز مع أحد.', 'Six digits, valid for five minutes. Keep the code private.') :
          t('٦ أرقام. ستنتهي الدعوة قريبًا.', 'Six digits. This invitation expires soon.')}/>
      {newProof && <NoticeBox text={t('ستخرج من كل الأجهزة. ادخل بالبريد الجديد. إذا استخدمت Google، اختر حسابًا بنفس البريد.',
        'All devices will sign out. Use your new email. If you sign in with Google, choose the matching account.')}/>}
      {link && <Txt size={15} color={c.muted}>{t('ستخرج الأجهزة الأخرى من حساب الأسرة عند الربط.',
        'Linking signs other devices out of Family.')}</Txt>}
    </>}
    {duplicate && <Button variant="outline" label={t('فتح حساب الأسرة', 'Open Family')} disabled={busy}
      onPress={() => p.go('family')}/>}
    {!!error && error}
    <Button testID="guardian-next" disabled={busy || !next} label={pending ? t('لحظات…', 'Please wait…') :
      sent ? confirm : t('إرسال رمز للبريد الحالي', 'Send a code to the current email')}
      onPress={() => {if (next) void run(next)}}/>
    {sent ? <>
      {!newProof && !duplicate && <Resend key={sent.challenge} t={t} busy={busy}
        onPress={() => {const resend = nextRequest(mode, value); if (resend) void run(resend)}}/>}
      <Button variant="text" disabled={busy} label={newProof ? t('البدء من جديد بالبريد الحالي', 'Start again with the current email') :
        t('إلغاء الرمز وتصحيح البيانات', 'Cancel code and edit details')} onPress={back}/>
    </> : <>
      <Line/>
      {!link && <Button variant="outline" disabled={busy} label={t('لا أستطيع فتح بريدي الحالي', 'I cannot open my current inbox')}
        onPress={() => p.go('request', {sub: 'support'})}/>}
      {children ? <Button variant="text" disabled={busy} label={officeLabel} onPress={() => p.go(mode, {sub: 'office'})}/> :
        <OfficeHelp p={p} mode={mode}/>}
    </>}
  </Card>
}

export function GuardianSettings({p, mode, children}: Props) {
  const {actor, t, student} = p
  if (actor.role !== 'parent' || !student || !actor.studentIds.includes(student.id)) return null
  if (!mode) return <Card testID="guardian-settings" gap={10}>
    <Section title={t('دخول الأسرة وربط الأبناء', 'Family sign-in and siblings')}/>
    <Tile icon={UserPlus} title={title(t, 'link')} onPress={() => p.go('link')}
      detail={t('بدعوة من الأكاديمية أو بطلب للإدارة', 'Use an invitation or ask the office')}/>
    <Line/>
    <Tile icon={Mail} title={title(t, 'email')} onPress={() => p.go('email')}
      detail={t('لحساب الأسرة كله', 'For the whole family account')}/>
    {p.demo && <Txt color={c.muted}>{t('التجربة لا ترسل رموزًا ولا تغيّر بيانات الدخول.',
      'Demo mode sends no codes and keeps sign-in details unchanged.')}</Txt>}
  </Card>
  if (p.route.sub === 'office' && children) return <Stack>
    {!p.demo && p.guardian && <Button variant="outline" label={title(t, mode)} onPress={() => p.go(mode)}/>}
    {children}
  </Stack>
  if (p.demo || !p.guardian) return <Stack>
    <Card gap={10}>
      <Section title={title(t, mode)}/>
      <Txt>{p.demo ? t('في التجربة، يمكنك تجربة طلب الإدارة على جهازك فقط. لن نرسل رموزًا أو نغيّر بيانات الدخول.',
        'Try an office request on this device. The demo sends no codes and keeps sign-in details unchanged.') :
        t('التحقّق بالبريد غير متاح. تواصل مع الإدارة.', 'Email verification is unavailable. Contact the office.')}</Txt>
      {!p.demo && <OfficeHelp p={p} mode={mode}/>}
    </Card>
    {children}
  </Stack>
  return <Verify key={JSON.stringify([actor.id, student.id, mode])} p={p} mode={mode}>{children}</Verify>
}
