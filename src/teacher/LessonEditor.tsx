import React, { useState } from 'react'
import { View } from 'react-native'
import { Save } from 'lucide-react-native'
import type { Lesson, Student, T } from '../core/types'
import { plusDays, today, uid } from '../core/time'
import { completionTime, lessonEnded } from '../core/lessonTime'
import { useLessonFinish } from './useLessonFinish'
import { Button, Card, Choice, Empty, Field, NoticeBox, Row, Section, Stack, Txt, c } from '../ui'
import { activityNames, changedMessage, column, DateField, Detail, FormPanel, grow, Line, List, matches, Options,
  rosterSearch, statusNames, studentFields, top, useTeacher } from './shared'
import { replacementChanges, replacementError, restoreError } from '../postponements/model'
import { makeupRosterChanged } from '../postponements/roster'
import { retainSeason } from '../office/rules'
import { conflict, lessonError, lessonRecord, validDate, validTime, type LessonInput } from './validation'

type Mode = 'new' | 'extra' | 'makeup' | 'postpone' | 'edit'
function headings(t: T): Record<Mode, string> {
  return { new: t('حصة جديدة', 'New lesson'), extra: t('حصة إضافية', 'Extra class'),
    makeup: t('حصة تعويضية', 'Makeup class'), postpone: t('تأجيل الحصة', 'Postpone lesson'),
    edit: t('تعديل الحصة', 'Edit lesson') }
}

function RosterPicker({ selected, onChange, locked, students }: {
  selected: string[]; onChange: (ids: string[]) => void; locked: string[]; students: Student[]
}) {
  const { name, t } = useTeacher()
  const [query, setQuery] = useState('')
  const [onlySelected, setOnlySelected] = useState(false)
  const { results, target } = rosterSearch(onlySelected ? students.filter(s => selected.includes(s.id)) : students, query)
  const toggle = (id: string) => {
    if (!locked.includes(id)) onChange(selected.includes(id) ? selected.filter(s => s !== id) : [...selected, id])
  }
  return <Card>
    <Section title={t('٢. الطلاب', '2. Students') + ' · ' + selected.length + '/' + students.length} />
    {selected.length > 0 && <Detail>{students.filter(s => selected.includes(s.id)).map(name).join(t('، ', ', '))}</Detail>}
    <Row wrap>
      <Stack style={grow}>
        <Field label={t('الاسم أو الكود أو المستوى', 'Name, code or level')} value={query} onChangeText={setQuery}
          returnKeyType="search" onSubmitEditing={() => { if (target) toggle(target.id) }} />
      </Stack>
      <Button variant="outline" compact onPress={() => setOnlySelected(!onlySelected)}
        label={onlySelected ? t('عرض الكل', 'Show all') : t('عرض المختارين', 'Show selected')} />
    </Row>
    <List items={results} step={6} render={s => {
      const checked = selected.includes(s.id)
      return <Line key={s.id}>
        <Row wrap>
          <Stack style={grow} gap={2}>
            <Txt weight="medium" color={checked ? c.primary : c.ink}>{name(s)}</Txt>
            <Detail>{[s.code, activityNames(t)[s.activity], s.level].filter(Boolean).join(' · ')}</Detail>
          </Stack>
          {locked.includes(s.id) ? <Detail>{t('له سجل حضور', 'Attendance recorded')}</Detail> :
            <Button variant={checked ? 'soft' : 'outline'} compact onPress={() => toggle(s.id)}
              accessibilityLabel={(checked ? t('إزالة من الحصة', 'Remove from lesson') : t('اختيار', 'Select')) + ' · ' + name(s)}
              label={checked ? t('إزالة من الحصة', 'Remove from lesson') : t('اختيار', 'Select')} />}
        </Row>
      </Line>
    }} />
    {!results.length && <Detail>{t('لا يوجد طلاب مطابقون.', 'No matching students.')}</Detail>}
  </Card>
}

function LessonSource({ mode }: { mode: 'makeup' | 'postpone' }) {
  const { t, scope, title, when, go, name } = useTeacher()
  const [query, setQuery] = useState('')
  const choices = scope.lessons.filter(l => (mode !== 'postpone' || (l.status === 'scheduled' &&
    l.studentIds.every(id => !scope.report(l.id, id)))) &&
    matches(query, l.title, l.titleEn, l.date, ...scope.members(l).flatMap(studentFields)))
  if (mode === 'makeup') choices.reverse()
  return <Card>
    <Section title={headings(t)[mode]} />
    <Field label={t('ابحث عن الحصة الأصلية أو الطالب', 'Find the original lesson or student')} value={query} onChangeText={setQuery} />
    <List items={choices} render={l => <Line key={l.id}>
      <Row wrap>
        <Stack style={grow} gap={2}>
          <Txt weight="medium">{title(l)}</Txt>
          <Detail>{when(l)}</Detail>
          <Detail>{scope.members(l).map(name).join(t('، ', ', '))}</Detail>
        </Stack>
        <Button compact variant="outline" label={t('اختيار الحصة', 'Choose lesson')}
          onPress={() => go('createSession', { id: l.id, sub: mode })} />
      </Row>
    </Line>} />
    {!choices.length && <Empty title={t('لا توجد حصص مطابقة', 'No matching lessons')} />}
  </Card>
}

export function LessonEditor({ source }: { source?: Lesson }) {
  const { scope, route, t } = useTeacher()
  const [mode, setMode] = useState<Mode>(() => route.sub === 'makeup' || route.sub === 'postpone' ? route.sub :
    source ? 'edit' : route.sub === 'extra' ? 'extra' : 'new')
  if (source?.season && source.status === 'cancelled' && mode !== 'makeup') {
    return <Empty title={t('إجازة معتمدة', 'Scheduled holiday')}
      detail={t('تواصل مع الإدارة لإعادة الحصة إلى الجدول.', 'Contact the office to restore this lesson to the schedule.')} />
  }
  if (!scope.students.length) return <Empty title={t('لا يوجد طلاب مسندون إليك', 'No assigned students')}
    detail={t('يمكنك إضافة حصة بعد إسناد طالب إليك.', 'You can add a lesson once you have an assigned student.')} />
  const labels = headings(t)
  return <Stack>
    {!source && <Options selected={mode} labels={labels} keys={['new', 'extra', 'makeup', 'postpone']} onChange={setMode} />}
    {source ? <Editor source={source} mode={mode} /> : <>
      <FormPanel active={mode === 'new'}><Editor mode="new" /></FormPanel>
      <FormPanel active={mode === 'extra'}><Editor mode="extra" /></FormPanel>
      {(mode === 'makeup' || mode === 'postpone') && <LessonSource mode={mode} />}
    </>}
  </Stack>
}

function Editor({ source, mode }: { source?: Lesson; mode: Mode }) {
  const { scope, route, t, when, title, name, data, save, busy, toast, go } = useTeacher()
  const [initial] = useState(source)
  const editing = mode === 'edit' || mode === 'postpone'
  const original = editing ? initial : undefined
  const preset = route.sub?.startsWith('student:') ? scope.studentById.get(route.sub.slice(8)) : undefined
  const kind = headings(t)[mode]
  const replacement = mode === 'postpone' || mode === 'makeup'
  const [form, setForm] = useState<LessonInput>(() => ({
    title: original?.title ?? (mode === 'extra' ? 'حصة إضافية' : mode === 'makeup' ? 'حصة تعويضية' : ''),
    titleEn: original?.titleEn ?? (mode === 'extra' ? 'Extra class' : mode === 'makeup' ? 'Makeup class' : ''),
    activity: initial?.activity ?? preset?.activity ?? route.activity ?? 'online',
    studentIds: initial?.studentIds ?? (preset ? [preset.id] : []),
    date: replacement && initial ? (initial.date >= today() ? plusDays(initial.date, 1) : today()) :
      original?.date ?? today(),
    time: initial?.time ?? '16:00', duration: String(initial?.duration ?? 30),
    status: original?.status ?? 'scheduled', note: original?.note ?? '',
    meetingUrl: original?.meetingUrl ?? '', browserUrl: original?.browserUrl ?? '',
    meetingId: original?.meetingId ?? '', location: initial?.location ?? '',
  }))
  const [reason, setReason] = useState('')
  const [urgency, setUrgency] = useState<'regular' | 'emergency'>('regular')
  const [attempted, setAttempted] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const update = (change: Partial<LessonInput>) => {
    setForm(current => ({ ...current, ...change }))
    setConfirm(false)
  }
  const candidates = initial && mode === 'makeup' ? scope.members(initial) : scope.students
  const locked = original?.studentIds.filter(id => scope.report(original.id, id)) ?? []
  const cancelling = form.status === 'cancelled' && initial?.status !== 'cancelled'
  const recordFor = (id: string) => retainSeason(original, lessonRecord(form, scope.teacherId, id))
  const finish = useLessonFinish(mode === 'edit' && original ? completionTime(recordFor(original.id), original) : NaN)
  const completionBlocked = form.status === 'complete' && !finish.ready
  const collision = conflict(form, scope.lessons, original?.id)
  const error = JSON.stringify(initial) !== JSON.stringify(source) ? changedMessage(t)
    : original && locked.length && (original.activity === 'football') !== (form.activity === 'football')
      ? t('لا يمكن تغيير نوع التقييم بعد تسجيل الحضور.', 'Keep the same assessment type after recording attendance.')
    : original && form.status === 'scheduled' && (original.status !== 'scheduled' ||
      (original.date !== form.date || original.time !== form.time) && !lessonEnded(recordFor(original.id), Date.now())) &&
      original.studentIds.some(id => scope.report(original.id, id)?.published)
      ? t('نُشر حضور هذه الحصة، فلا يمكن نقلها لموعد آخر. أضف حصة جديدة.', 'Attendance for this lesson is published, so it cannot move. Add a new lesson instead.')
    : original && makeupRosterChanged(data, recordFor(original.id))
      ? t('هذه حصة تعويضية لطلاب محددين. ألغِها وأضف حصة جديدة لو تغيّر الطلاب.', 'This make-up belongs to specific students. Cancel it and add a new lesson if the students change.')
    : lessonError(form, new Set(candidates.map(s => s.id)), locked, t) ||
    (mode === 'edit' && original?.status === 'cancelled' && restoreError(data, recordFor(original.id), t)) ||
    (replacement && initial && replacementError(data, mode, initial, recordFor(original?.id ?? 'new-makeup'), reason, t)) ||
    (collision ? t('يتعارض الموعد مع ', 'This overlaps with ') + title(collision) + ' · ' + when(collision) : undefined)
  async function submit() {
    setAttempted(true)
    if (error || busy || (form.status === 'complete' && !finish.canFinish())) return
    if (cancelling && !confirm) { setConfirm(true); return }
    const record = recordFor(original?.id ?? uid('lesson'))
    const saved = await save(replacement && initial
      ? replacementChanges(mode, initial, record, reason, urgency === 'emergency')
      : [{ collection: 'lessons', record }])
    if (saved) {
      toast(replacement ? t('حُفظ الموعد وأُضيف للمتابعة.', 'Lesson saved for follow-up.') : t('تم حفظ الحصة.', 'Lesson saved.'))
      go('lesson', { id: record.id })
    }
  }
  return <Stack>
    <Card>
      <Section title={kind} subtitle={initial ? title(initial) + ' · ' + when(initial) : undefined} />
      <Txt weight="bold">{t('١. بيانات الحصة', '1. Lesson details')}</Txt>
      <Row wrap style={top}>
        <View style={column}><Field label={t('عنوان الحصة', 'Lesson title (Arabic or default)')} value={form.title}
          maxLength={160} onChangeText={title => update({ title })} /></View>
        <View style={column}><Field label={t('العنوان بالإنجليزية (اختياري)', 'English title (optional)')}
          value={form.titleEn} maxLength={200} onChangeText={titleEn => update({ titleEn })} /></View>
      </Row>
      {replacement ? <Detail>{activityNames(t)[form.activity]}</Detail> :
        <Options labels={activityNames(t)} selected={form.activity} onChange={activity => update({ activity })} />}
      <Row wrap style={top}>
        <View style={grow}><DateField value={form.date} onChange={date => update({ date })} /></View>
        <View style={{ ...grow, flexBasis: 150 }}>
          <Field label={t('وقت القاهرة (24 ساعة)', 'Cairo time (24h)')} value={form.time} maxLength={5} placeholder="16:00"
            onChangeText={time => update({ time })} error={form.time.length === 5 && !validTime(form.time) ? t('راجع الوقت', 'Check time') : undefined} />
        </View>
        <View style={{ ...grow, flexBasis: 145 }}>
          <Field label={t('المدة بالدقائق', 'Minutes')} value={form.duration} keyboardType="number-pad"
            maxLength={3} onChangeText={duration => update({ duration })} />
        </View>
      </Row>
      {validDate(form.date) && validTime(form.time) && collision &&
        <NoticeBox tone="error" text={t('تعارض مع ', 'Overlaps with ') + title(collision) + ' · ' + when(collision)} />}
      {mode === 'postpone' && <Stack gap={6}>
        <Txt weight="medium">{t('نوع التأجيل', 'Postponement type')}</Txt>
        <Options selected={urgency} onChange={setUrgency} labels={{
          regular: t('تأجيل عادي', 'Regular postponement'), emergency: t('تأجيل اضطراري', 'Emergency postponement'),
        }} />
      </Stack>}
      {replacement && <Field label={t('السبب (لك وللإدارة فقط)', 'Reason (only you and the office can see this)')}
        value={reason} maxLength={500} onChangeText={setReason} />}
      {mode === 'edit' && <Stack gap={6}>
        <Txt weight="medium">{t('حالة الحصة', 'Lesson status')}</Txt>
        <Row wrap gap={6}>
          {(['scheduled', 'complete', 'cancelled'] as const).map(status =>
            <Choice key={status} label={statusNames(t)[status]} selected={form.status === status}
              disabled={status === 'complete' && !finish.ready}
              onPress={() => { if (status !== 'complete' || finish.canFinish()) update({ status }) }} />)}
        </Row>
        {!!finish.hint && <Detail>{finish.hint}</Detail>}
      </Stack>}
    </Card>
    {mode === 'postpone' && initial ? <Card gap={6}>
      <Section title={t('٢. يُنقل الموعد لكل الطلاب', '2. This moves the whole group')} />
      <Detail>{scope.members(initial).map(name).join(t('، ', ', '))}</Detail>
    </Card> : <RosterPicker students={candidates} selected={form.studentIds} onChange={studentIds => update({ studentIds })} locked={locked} />}
    <Card>
      <Section title={t('٣. المكان والملاحظات', '3. Location and notes')} subtitle={t('اختياري · يظهر للأسرة', 'Optional · Visible to the family')} />
      {(form.activity !== 'online' || !!form.location) && <Field label={t('المكان', 'Location')}
        value={form.location} maxLength={500} onChangeText={location => update({ location })} />}
      {(form.activity === 'online' || !!form.meetingUrl || !!form.browserUrl || !!form.meetingId || form.activity === 'course') && <>
        <Field label={t('رابط الاجتماع', 'Meeting link')} value={form.meetingUrl} keyboardType="url"
          placeholder="https://meet.google.com/…" autoCapitalize="none" autoCorrect={false}
          maxLength={2048} onChangeText={meetingUrl => update({ meetingUrl })} />
        <Row wrap style={top}>
          <View style={column}><Field label={t('رابط المتصفح', 'Browser link')} value={form.browserUrl} keyboardType="url"
            maxLength={2048} autoCapitalize="none" autoCorrect={false} onChangeText={browserUrl => update({ browserUrl })} /></View>
          <View style={grow}><Field label={t('رقم الاجتماع', 'Meeting ID')} value={form.meetingId}
            maxLength={100} onChangeText={meetingId => update({ meetingId })} /></View>
        </Row>
      </>}
      <Field label={t('ملاحظات الحصة', 'Lesson notes')} value={form.note} multiline maxLength={4000} onChangeText={note => update({ note })} />
      {replacement && validDate(form.date) && validTime(form.time) && <Txt weight="bold" color={c.blue}>
        {t('الموعد الجديد', 'New time') + ' · ' + when(recordFor('preview'))}
      </Txt>}
      {attempted && error && <NoticeBox tone="error" text={error} />}
      {confirm && <NoticeBox text={t('ستُلغى الحصة لكل الطلاب. ستبقى التقارير محفوظة.', 'This cancels the lesson for all students. Reports will be kept.')} />}
      <Row wrap>
        <Button icon={Save} disabled={busy || completionBlocked} variant={confirm ? 'danger' : 'primary'} onPress={submit}
          label={confirm ? t('تأكيد إلغاء الحصة', 'Confirm cancellation') :
            mode === 'postpone' ? t('حفظ التأجيل', 'Save postponement') :
            mode === 'makeup' ? t('حفظ التعويض', 'Save makeup') : t('حفظ الحصة', 'Save lesson')} />
        {confirm && <Button variant="outline" label={t('تراجع', 'Go back')} onPress={() => setConfirm(false)} />}
      </Row>
    </Card>
  </Stack>
}
