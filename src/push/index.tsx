import React, {useEffect, useRef, useState} from 'react'
import type { Actor, Lang, T } from '../core/types'
import { Button, Card, Line, NoticeBox, Section, Stack, Txt, c } from '../ui'
import { subscribe, unsubscribe, type PushRequest, type PushStatus } from './client'
import * as device from './device'

type Props = { actor:Actor; lang:Lang; t:T; demo:boolean; push?:PushRequest }

export function PushSettings({actor,lang,t,demo,push}:Props) {
  if (actor.role !== 'parent' && actor.role !== 'teacher') return null
  const teacher = actor.role === 'teacher'
  return <Card testID="push-settings" gap={12}>
    <Section title={t('إشعارات الأكاديمية','Academy notifications')} />
    <Txt color={c.muted} size={15}>{teacher
      ? t('تنبيه عند الاعتذار عن حصة أو تغيير موعدها أو وصول رسالة.','Get alerts for excuses, schedule changes and new messages.')
      : t('تنبيه عند نشر تقرير حصة أو غياب أو تأجيل أو تقرير شهري أو وصول رسالة.',
          'Get alerts for lesson reports, absences, postponements, monthly reports and new messages.')}</Txt>
    {demo || !push
      ? <Txt testID="push-status" weight="medium">{demo
          ? t('الإشعارات متاحة عند الاتصال بالأكاديمية. لا تُرسل إشعارات في النسخة التجريبية.',
              'Connect to the academy to use notifications. The demo sends none.')
          : t('سجّل الدخول لتعديل الإشعارات.','Sign in to change notifications.')}</Txt>
      : <Settings key={actor.id + actor.role} push={push} lang={lang} t={t} />}
  </Card>
}

type State = {status:PushStatus; available:boolean; blocked:boolean}
function Settings({push,t,lang}:{push:PushRequest; t:T; lang:Lang}) {
  const [state,setState] = useState<State>()
  const [busy,setBusy] = useState(false)
  const [issue,setIssue] = useState('')
  const lock = useRef(false)
  const active = useRef(false)
  const status = state?.status
  const email = status?.reminder
  async function run(work:()=>Promise<PushStatus>) {
    if (lock.current) return
    lock.current = true
    setIssue(''); setBusy(true)
    try {
      const next = await work()
      const available = device.configured(next) && await device.available().catch(() => false)
      const blocked = next.enabled && !await device.enabled().catch(() => false)
      if (active.current) setState({status:next,available,blocked})
    } catch (error) {
      if (active.current) setIssue(error instanceof Error ?
        (error.name === 'NotAllowedError' ? 'DENIED' : error.message || 'NETWORK') : 'NETWORK')
    } finally {
      lock.current = false
      if (active.current) setBusy(false)
    }
  }
  const refresh = () => run(() => push({action:'status'}))
  useEffect(() => {
    active.current = true
    void refresh()
    return () => { active.current = false }
  },[])
  const message = !status ? busy ? t('جارٍ التحقق…','Checking…') : '' :
    status.enabled ? state?.blocked || !device.configured(status)
      ? t('الإشعارات متوقفة مؤقتًا. أوقف الاشتراك وأعد تفعيله بعد السماح بالإشعارات.',
          'Alerts are paused. Turn them off, allow notifications, then turn them back on.')
      : t('مفعّلة لهذا الحساب على هذا الجهاز حتى انتهاء جلسة الدخول.','On for this account and device until the sign-in session ends.') :
    !device.configured(status) ? t('لم تفعّل الأكاديمية الإشعارات لهذا التطبيق بعد.','The academy hasn’t enabled notifications for this app yet.') :
    !state?.available ? t('الإشعارات غير متاحة هنا. استخدم التطبيق المثبّت على جهاز يدعمها.',
        'Notifications are unavailable here. Try the installed app on a supported device.') :
    t('متوقفة. يظهر تنبيه عام فقط على شاشة القفل.','Off. Only a general alert appears on your lock screen.')

  return <Stack gap={12}>
    {!!message && <Txt accessibilityLiveRegion="polite" weight="medium" testID="push-status">{message}</Txt>}
    {status && (status.enabled || state?.available) && <Button testID="push-toggle"
      disabled={busy} variant={status.enabled ? 'outline' : 'primary'}
      label={status.enabled ? t('إيقاف الإشعارات على هذا الجهاز','Turn off on this device') :
        t('تفعيل الإشعارات على هذا الجهاز','Turn on notifications on this device')}
      onPress={() => run(() => status.enabled ? unsubscribe(push) : subscribe(push,status,lang))} />}
    {email && <>
      <Line />
      <Txt weight="bold" heading>{t('تذكير بالبريد الإلكتروني','Email reminder')}</Txt>
      {email.address ? <>
        <Txt size={15}>{t('إذا بقيت تقارير اليوم غير مكتملة، يصلك تذكير الساعة ','If today’s lesson reports are unfinished, get a reminder at ') +
          email.time + t(' بتوقيت القاهرة على ',' Cairo time at ') + email.address + '.'}</Txt>
        <Txt size={14} color={c.muted}>{t('يستمر التذكير بعد تسجيل الخروج.','Email reminders continue after sign-out.')}</Txt>
      </> : <Txt>{t('راجع الإدارة لتأكيد بريدك وتفعيل التذكير.','Ask the office to verify your email and enable reminders.')}</Txt>}
      {(email.address || email.enabled) && <Button testID="push-email-toggle" disabled={busy} variant="outline"
        label={email.enabled ? t('إيقاف التذكير بالبريد','Turn off email reminders') : t('تفعيل التذكير بالبريد','Turn on email reminders')}
        onPress={() => run(() => push({action:'reminder',lang,enabled:!email.enabled}))} />}
    </>}
    {!!issue && <NoticeBox text={issue === 'DENIED' || issue === 'NotAllowedError'
      ? t('اسمح بإشعارات أوتاد في إعدادات الجهاز أو المتصفح، ثم حاول من جديد.',
          'Allow Awtad notifications in device or browser settings, then try again.')
      : issue === 'UNAUTHORIZED' || issue === 'ACCESS_REVOKED'
        ? t('انتهت الجلسة. سجّل الدخول من جديد.','Your session ended. Sign in again.')
        : t('تعذّر تأكيد إعدادات الإشعارات. تحقق من الاتصال وأعد المحاولة.',
            'Could not confirm notification settings. Check your connection and try again.')} tone="error" />}
    {(issue || state?.blocked || status && device.configured(status) && !state?.available) ?
      <Button label={t('إعادة التحقق','Check again')} variant="text" disabled={busy} onPress={refresh} /> : null}
  </Stack>
}
