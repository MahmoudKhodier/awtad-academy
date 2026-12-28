import React, { useEffect, useRef, useState } from 'react'
import { Platform } from 'react-native'
import type { Lang } from '../core/types'
import { Button, c, Stack, Txt } from '../ui'
import { showGoogleButton, type GoogleActions } from './identity'

export type GoogleGuardianLoginProps = GoogleActions & {
  lang: Lang, demo: boolean, enabled: boolean, busy: boolean, code: string
}

export function GoogleGuardianLogin(props: GoogleGuardianLoginProps) {
  const {lang, demo, enabled, code, busy} = props
  const ar = lang === 'ar'
  const reason = demo
    ? (ar ? 'الدخول بحساب Google غير متاح في النسخة التجريبية.' : 'Google sign-in is disabled in this demo.')
    : !enabled
      ? (ar ? 'لم تفعّل المدرسة الدخول بحساب Google.' : 'This school has not enabled Google sign-in.')
      : Platform.OS !== 'web'
        ? (ar ? 'للدخول بحساب Google، افتح موقع المدرسة في المتصفح.' : 'Use the school website in a browser for Google sign-in.')
        : ''
  if (reason) return <Txt size={14} color={c.muted}>{reason}</Txt>
  return <WebLogin key={lang + ':' + busy + ':' + code} {...props} />
}

type Step = 'idle' | 'loading' | 'ready' | 'expired' | 'failed' | 'limited'

function WebLogin({lang, busy, code, begin, verify}: GoogleGuardianLoginProps) {
  const ar = lang === 'ar'
  const host = useRef<HTMLDivElement>(null)
  const active = useRef<AbortController | null>(null)
  const [step, setStep] = useState<Step>('idle')
  const student = code.trim()
  const valid = !!student && !/\s/.test(student) && student.length <= 96
  useEffect(() => () => active.current?.abort(), [])

  function reset(next: Step) {
    active.current?.abort()
    active.current = null
    setStep(next)
  }

  async function prepare() {
    if (!valid || busy || active.current || !host.current) return
    const controller = new AbortController()
    active.current = controller
    const {signal} = controller
    setStep('loading')
    const timer = setTimeout(() => reset('expired'), 300_000)
    signal.addEventListener('abort', () => clearTimeout(timer), {once:true})
    try {
      await showGoogleButton(host.current, lang, student, {begin, verify}, signal,
        failed => { if (!signal.aborted) reset(failed ? 'failed' : 'idle') })
      if (!signal.aborted) setStep('ready')
    } catch (error) {
      if (!signal.aborted) reset(error instanceof Error && error.message === 'RATE_LIMIT' ? 'limited' : 'failed')
    }
  }

  const error = step === 'limited' ? (ar ? 'محاولات كثيرة. انتظر قليلًا ثم حاول مجددًا.' : 'Too many attempts. Wait a few minutes and try again.')
    : step === 'expired' ? (ar ? 'انتهت مهلة الدخول. ابدأ من جديد.' : 'Sign-in expired. Start again.')
    : step === 'failed' ? (ar ? 'تعذّر فتح تسجيل الدخول بحساب Google. حاول مجددًا أو استخدم طريقة أخرى.' : 'Google sign-in is unavailable. Try again or use another method.')
    : ''
  const hint = !valid ? (ar ? 'أدخل كود الطالب المرتبط بحساب ولي الأمر.' : 'Enter the student code linked to your guardian account.')
    : (ar ? 'اختر حساب Gmail أو Google Workspace الذي تحققت منه المدرسة.' : 'Choose the Gmail or Google Workspace account verified by the school.')
  return <Stack gap={8}>
    <Txt size={14} color={error ? c.danger : c.muted} accessibilityRole={error ? 'alert' : undefined}>{error || hint}</Txt>
    <div ref={host} style={{width:'100%', display:'flex', justifyContent:'center', height:step === 'ready' ? 'auto' : 0}} />
    {step === 'ready'
      ? <Button label={ar ? 'إلغاء' : 'Cancel'} variant="text" compact onPress={() => reset('idle')} />
      : <Button variant="outline" disabled={!valid || busy || step === 'loading'} onPress={prepare}
          label={step === 'loading' ? (ar ? 'جارٍ التحميل…' : 'Loading…') : (ar ? 'فتح تسجيل الدخول بحساب Google' : 'Load Google sign-in')} />}
  </Stack>
}
