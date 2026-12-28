import React from 'react'
import { Button, Card, Txt, c, useLayout } from '../ui'
import type { T } from '../core/types'
import { useRelease } from './platform'
import type { Phase } from './state'
export { useAppUpdates } from './platform'

function status(t: T, phase: Phase, demo:boolean) {
  const messages: Record<Phase,string> = {
    embedded: t('هذه النسخة تعمل من الجهاز. للتحديث ثبّت نسخة أحدث.', 'This copy runs from the device. Install a newer app to update.'),
    portable: t('نسخة بلا إنترنت. للتحديث افتح الملف الأحدث.', 'Offline copy. Open the latest file to update.'),
    unsupported: t('للتحديث التلقائي افتح رابط الأكاديمية الآمن في متصفح حديث.', 'Open the secure academy link in a current browser for automatic updates.'),
    checking: t('نبحث عن تحديث…', 'Checking for updates…'),
    downloading: t('جارٍ تنزيل التحديث. يمكنك متابعة عملك.', 'Downloading the update. You can keep working.'),
    current: t('لا يوجد تحديث أحدث متوافق مع جهازك.', 'You have the latest compatible version.'),
    ready: t('التحديث جاهز. احفظ عملك ثم أغلق التطبيق وافتحه مجددًا.', 'Update ready. Save your work, then close and reopen the app.'),
    rollback: t('سنعود إلى النسخة الأصلية عند فتح التطبيق مجددًا.', 'The original version will return next time you open the app.'),
    offline: t('لا يوجد اتصال. يمكنك استخدام النسخة المحفوظة والمحاولة عند عودة الإنترنت.', 'Offline. Use the saved version and try again when connected.'),
    storage: t('المساحة غير كافية للتحديث. نسختك الحالية تعمل. وفّر مساحة ثم أعد المحاولة.', 'There is not enough space to update. Your current version still works. Free up space and retry.'),
    failed: demo
      ? t('تعذّر الوصول إلى التحديثات. تقدر تكمّل التجربة هنا وتعيد الفحص عند الاتصال بموقع الأكاديمية.', 'Updates are unavailable. Keep using this demo and retry when you can reach the academy site.')
      : t('تعذّر التحديث. يمكنك استخدام نسختك الحالية وإعادة المحاولة لاحقًا.', 'Update failed. Keep using the current version and try again later.'),
    rejected: t('لم يعمل التحديث على هذا الجهاز. احتفظنا بالنسخة الحالية. حاول لاحقًا.', 'This update could not run on your device. We kept the current version. Try again later.'),
    recovered: t('تعذّر تشغيل التحديث. عُدنا إلى النسخة السابقة. حاول لاحقًا.', 'The update could not start. The previous version is back. Try again later.'),
  }
  return messages[phase]
}

export function UpdateSettings({demo=false}:{demo?:boolean}) {
  const {t,ar} = useLayout()
  const {phase,version,releasedAt,appliedAt,checkedAt,emergency,check} = useRelease()
  const date = (time: number) => new Date(time).toLocaleString(ar?'ar-EG':'en-GB',{
    timeZone:'Africa/Cairo',day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',
  })
  const busy = phase === 'checking' || phase === 'downloading'
  const pending = phase === 'ready' || phase === 'rollback'
  const issue = ['offline','storage','failed','rejected','recovered'].includes(phase)
  return <Card testID="update-settings" gap={9}>
    <Txt heading weight="bold" size={19}>{t('تحديث التطبيق','App updates')}</Txt>
    <Txt weight="medium">{t('الإصدار ','Version ') + version}</Txt>
    {!!releasedAt && <Txt size={14} color={c.muted}>{t('تاريخ الإصدار ','Released ') + date(releasedAt)}</Txt>}
    {!!appliedAt && <Txt size={14} color={c.muted}>{t('آخر تحديث على الجهاز ','Last updated on this device ') + date(appliedAt)}</Txt>}
    {!!checkedAt && <Txt size={14} color={c.muted}>{t('آخر فحص ','Last checked ') + date(checkedAt)}</Txt>}
    {emergency && <Txt color={c.amber}>{t('تعذّر تشغيل التحديث. فتحنا النسخة الأصلية.', 'The update could not start. We opened the original version.')}</Txt>}
    <Txt testID="update-status" accessibilityLiveRegion="polite" color={issue?c.amber:c.forest}>{status(t,phase,demo)}</Txt>
    {check && !pending && <Button testID="check-updates" disabled={busy} variant="outline"
      label={t('البحث عن تحديث','Check for updates')} onPress={check}/>}
  </Card>
}
