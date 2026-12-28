import React, { useState } from 'react'
import { Image, Platform } from 'react-native'
import { Camera, Save } from 'lucide-react-native'
import { launchImageLibraryAsync } from 'expo-image-picker'
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator'
import { digits, timeLabel, today } from '../core/time'
import { Button, Card, Field, NoticeBox, Row, Section, Stack, Txt, c } from '../ui'
import { outstanding, validDate } from './model'
import { ReportReminders, useReportDay } from '../reminders'
import { reportTime } from '../reminders/model'
import { Choices, Columns, Hint, Line, flexible, name, record, useEditor, type P } from './shared'

// A square thumbnail inside one bounded profile field. Never retain or render a source URL.
async function pickPortrait() {
  const selection = await launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: false })
  if (selection.canceled) return
  const { uri, width, height } = selection.assets[0]
  const size = Math.min(width, height)
  if (!size || !/^(?:content:|file:|blob:|data:image\/)/i.test(uri)) throw new Error('Invalid photo')
  const context = ImageManipulator.manipulate(uri)
  try {
    const image = await context.crop({ originX: Math.floor((width - size) / 2), originY: Math.floor((height - size) / 2),
      width: size, height: size }).resize({ width: 88, height: 88 }).renderAsync()
    try {
      for (const compress of [0.72, 0.45]) {
        const output = await image.saveAsync({ format: SaveFormat.JPEG, compress, base64: true })
        if (Platform.OS === 'web' && output.uri.startsWith('blob:')) URL.revokeObjectURL(output.uri)
        if (output.base64 && output.base64.length <= 8000 && output.base64.startsWith('/9j/')) return output.base64
      }
      throw new Error('Photo too large')
    } finally {
      if (Platform.OS === 'web' && 'uri' in image && typeof image.uri === 'string' && image.uri.startsWith('blob:')) {
        URL.revokeObjectURL(image.uri)
      }
      image.release()
    }
  } finally { context.release() }
}

export function Profile({ p }: { p: P }) {
  const { teacher, t, lang, busy } = p
  const prior = p.rows.find(e => e.kind === 'faculty')
  const editor = useEditor(p, 'profile', { name: teacher.name, nameEn: teacher.nameEn }, prior)
  const { values: f, set, input } = editor
  const [picking, setPicking] = useState(false)
  const [photoError, setPhotoError] = useState(false)
  const birthError = !!f.birthDate && (!validDate(f.birthDate) || f.birthDate >= today())
  const empty = !f.name?.trim()
  const choosePhoto = async () => {
    setPhotoError(false)
    setPicking(true)
    try {
      const portrait = await pickPortrait()
      if (portrait) set({ portrait })
    } catch { setPhotoError(true) }
    finally { setPicking(false) }
  }
  const submit = () => {
    const fields = { ...f, name: f.name.trim(), nameEn: f.nameEn.trim() }
    return editor.save([record(p, 'faculty', fields, prior)], t('تم حفظ ملف المعلم.', 'Teacher profile saved.'))
  }
  return <Card>
    <Section title={t('ملف المعلم', 'Teacher profile')}
      subtitle={t('يرى المعلم والإدارة هذه البيانات. اسم الحساب لا يتغيّر.', 'Only the teacher and office see this profile. The account name stays the same.')} />
    <Row wrap>
      {f.portrait?.length <= 8000 && /^\/9j\/[A-Za-z0-9+/]+=*$/.test(f.portrait)
        ? <Image style={{ width: 76, height: 76, borderRadius: 38 }} source={{ uri: 'data:image/jpeg;base64,' + f.portrait }}
            accessibilityLabel={t('صورة المعلم', 'Teacher photo')} />
        : <Stack style={{ width: 76, height: 76, borderRadius: 38, backgroundColor: c.mint, justifyContent: 'center' }}>
            <Txt size={28} weight="bold" color={c.forest} align="center">{name(lang, teacher).slice(0, 1)}</Txt>
          </Stack>}
      <Row wrap style={flexible}>
        <Button compact variant="outline" icon={Camera} disabled={busy || picking} onPress={choosePhoto}
          label={picking ? t('تجهيز الصورة', 'Preparing photo') : t('اختيار صورة شخصية', 'Choose photo')} />
        {!!f.portrait && <Button compact variant="text" label={t('إزالة الصورة', 'Remove photo')} disabled={busy || picking}
          onPress={() => { set({ portrait: '' }); setPhotoError(false) }} />}
      </Row>
    </Row>
    {photoError && <NoticeBox text={t('تعذر تجهيز الصورة. اختر صورة أخرى من الجهاز.', 'Could not prepare this photo. Choose another image on this device.')} tone="error" />}
    <Columns>
      <Field label={t('الاسم بالعربية', 'Name in Arabic')} {...input('name')} maxLength={160}
        error={empty ? t('اكتب اسم المعلم.', 'Enter the teacher’s name.') : undefined} />
      <Field label={t('الاسم بالإنجليزية', 'Name in English')} {...input('nameEn')} maxLength={160} />
    </Columns>
    <Columns>
      <Choices label={t('النوع', 'Gender')} value={f.gender || ''} change={gender => set({ gender })}
        options={[['male', t('معلم', 'Male')], ['female', t('معلمة', 'Female')], ['', t('غير محدد', 'Unspecified')]]} />
      <Field label={t('تاريخ الميلاد', 'Date of birth')} {...input('birthDate')} placeholder="YYYY-MM-DD"
        maxLength={10} onChangeText={v => set({ birthDate: digits(v) })}
        error={birthError ? t('أدخل تاريخًا سابقًا مثل 1994-06-21.', 'Use a past date such as 1994-06-21.') : undefined} />
    </Columns>
    <Columns>
      <Field label={t('لغات التدريس', 'Teaching languages')} {...input('languages')} />
      <Field label={t('محل الإقامة', 'Place of residence')} {...input('residence')} />
      <Field label={t('المؤهل الدراسي', 'Education')} {...input('education')} />
      <Field label={t('الفئات العمرية المناسبة', 'Age groups taught')} {...input('ages')} />
    </Columns>
    <Columns>
      <Field label={t('الخبرات السابقة', 'Previous experience')} {...input('experience')} multiline />
      <Field label={t('الإجازات والشهادات', 'Ijazahs and certificates')} {...input('certificates')} multiline />
    </Columns>
    <Field label={t('نبذة شخصية قصيرة', 'Short biography')} {...input('bio')} multiline />
    {editor.warning}
    <Button label={t('حفظ الملف', 'Save profile')} icon={Save} onPress={submit}
      disabled={busy || picking || empty || birthError || editor.stale || (!!prior && !editor.dirty)} />
  </Card>
}

export function Reminders({ p }: { p: P }) {
  const { t, lang, busy } = p
  const prior = p.rows.find(e => e.kind === 'reminder')
  const editor = useEditor(p, 'reminders', { enabled: '0', email: '' }, prior)
  const { values: f } = editor
  const enabled = f.enabled === '1'
  const invalid = enabled && !/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(f.email.trim())
  const { date, due } = useReportDay()
  const own = p.actor.role === 'teacher' && p.actor.id === p.teacher.id
  const missing = outstanding(p.data, p.lessons.filter(l => l.studentIds.length), date)
  const submit = () => editor.save([record(p, 'reminder', {
    enabled: f.enabled, time: reportTime, email: enabled ? f.email.trim() : '',
  }, prior)], t('تم حفظ تفضيل البريد الإلكتروني.', 'Email preference saved.'))
  return <Stack>
    {own && <Card><ReportReminders {...p} /></Card>}
    <Card>
      <Section title={t('حلقات اليوم غير المكتملة', 'Unfinished lessons today') + ' · ' + missing.length}
        subtitle={t('تشمل الحلقات التي لم تنتهِ أو لم تُنشر كل تقييماتها.', 'Includes lessons still to finish or with unpublished evaluations.')} />
      {own && due && !!missing.length && <Txt accessibilityLiveRegion="polite" color={c.amber} weight="bold">
        {t('حان وقت مراجعة تقارير اليوم. ابدأ بأول حلقة.', 'Time to review today’s reports. Start with the first lesson.')}
      </Txt>}
      {!missing.length && <Txt color={c.primary}>{t('لا توجد حلقات معلّقة اليوم.', 'No outstanding lessons today.')}</Txt>}
      {missing.map((l, index) => <Line key={l.id}>
        <Row wrap>
          <Txt weight="medium" style={flexible}>{timeLabel(l.time, lang)} · {(lang === 'en' && l.titleEn) || l.title}</Txt>
          {own && <Button compact variant={index === 0 ? 'primary' : 'outline'} label={t('فتح الحلقة', 'Open lesson')}
            accessibilityLabel={t('فتح الحلقة', 'Open lesson') + ' · ' + timeLabel(l.time, lang) + ' · ' + ((lang === 'en' && l.titleEn) || l.title)}
            onPress={() => p.go('lesson', { id: l.id })} />}
        </Row>
      </Line>)}
      {own && <Button variant="outline" label={t('عرض مهام اليوم والحصص المتأخرة', 'View today’s work and overdue lessons')} onPress={() => p.go('today')} />}
    </Card>
    {!p.demo ? own && <Card>
      <Section title={t('تذكير آخر اليوم', 'End-of-day reminder')}
        subtitle={t('اختر إرسال تذكير بالحلقات غير المكتملة إلى البريد الذي اعتمدته الإدارة.', 'Choose a reminder for unfinished lessons at your verified staff email.')} />
      <Button variant="outline" label={t('إعدادات التنبيهات', 'Notification settings')} onPress={() => p.go('settings')} />
    </Card> : <Card>
      <Section title={t('تفضيل البريد الإلكتروني', 'Email preference')}
        subtitle={t('يُحفظ الاختيار فقط. لا تُرسل رسائل بريد ولا يتغيّر تذكير الجهاز.', 'Saves a preference only. No email is sent. Device reminders are separate.')} />
      <Choices value={f.enabled} change={enabled => editor.set({ enabled })}
        options={[['0', t('بدون بريد إلكتروني', 'No email')], ['1', t('أفضّل البريد الإلكتروني', 'Prefer email')]]} />
      {enabled && <Field label={t('البريد الإلكتروني للتذكير', 'Reminder email')} {...editor.input('email')}
        keyboardType="email-address" autoCapitalize="none" autoCorrect={false} maxLength={254}
        error={invalid ? t('أدخل بريدًا إلكترونيًا صحيحًا.', 'Enter a valid email address.') : undefined} />}
      {prior?.fields.email && !enabled && <Hint>{t('سيُحذف عنوان التذكير عند الحفظ.', 'Saving clears the reminder address.')}</Hint>}
      {editor.warning}
      <Button variant="outline" label={t('حفظ تفضيل البريد الإلكتروني', 'Save email preference')} icon={Save} onPress={submit}
        disabled={busy || invalid || editor.stale || (!!prior && !editor.dirty)} />
    </Card>}
  </Stack>
}
