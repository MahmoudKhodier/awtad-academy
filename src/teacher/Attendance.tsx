import React, { useMemo, useState } from 'react'
import { View } from 'react-native'
import { CheckCheck, ClipboardCheck, Users } from 'lucide-react-native'
import type { Attendance, Lesson, Student } from '../core/types'
import { workKeys } from '../core/assessment'
import { normalize, uid } from '../core/time'
import { Button, Card, Field, NoticeBox, Row, Section, Stack, Txt, c } from '../ui'
import { attendanceChanges, attended, lessonWork } from './workspace'
import { attendanceNames, AttendancePicker, Detail, ExcuseNotice, FamilyExcuses, grow, hasDraftScores, lessonBlue, lessonPhase, Line, List, matches, ReloadForm, studentFields, useTeacher, useTeacherClock } from './shared'
import { useTeacherSave } from './useTeacherSave'

export function TakeAttendance({ lesson }: { lesson: Lesson }) {
  const { scope, title, when, t, name, memberName, toast, go } = useTeacher()
  const { busy, save, failure, clearFailure } = useTeacherSave()
  const { stamp } = useTeacherClock()
  const snapshot = useMemo(() => {
    const { members, pending } = lessonWork(scope, lesson)
    const initial = new Map<string, Attendance>()
    const rows = new Map<string, string>()
    for (const s of members) {
      const report = scope.report(lesson.id, s.id)
      const excuse = scope.excuseStatus(lesson.id, s.id)
      rows.set(s.id, JSON.stringify([s.code, s.name, s.nameEn, report, excuse, scope.isHeld(lesson, s.id)]))
      const value = report?.attendance ?? (excuse === 'approved' ? 'excused' : undefined)
      if (value) initial.set(s.id, value)
    }
    return { members, pending, initial, rows, lesson: JSON.stringify(lesson) }
  }, [scope, lesson])
  const { members, pending } = snapshot
  const [original, setOriginal] = useState(snapshot)
  const [query, setQuery] = useState('')
  const [marks, setMarks] = useState(snapshot.initial)
  const lessonChanged = original.lesson !== snapshot.lesson
  const affected = members.filter(s => original.rows.get(s.id) !== snapshot.rows.get(s.id))
  const stale = lessonChanged || affected.length > 0
  const partial = stale && !lessonChanged && affected.length < members.length
  const missing = pending.filter(s => !marks.has(s.id))
  const needsReview = missing.some(s => scope.excuseStatus(lesson.id, s.id) === 'pending')
  const onHold = missing.some(s => scope.isHeld(lesson, s.id))
  const filtered = !!query.trim()
  const search = normalize(query)
  const matching = (s: Student) => !filtered || (!!search && matches(search, ...studentFields(s)))
  const label = (s: Student) => name(s) + ' · ' + s.code
  const available = missing.filter(s => !scope.isHeld(lesson, s.id) && scope.excuseStatus(lesson.id, s.id) !== 'pending' && matching(s))
  const [onlyMissing, setOnlyMissing] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const clearing = pending.filter(s => {
    const existing = scope.report(lesson.id, s.id)
    const value = marks.get(s.id)
    return existing && value && existing.attendance !== value && !attended(value) &&
      (hasDraftScores(existing, lesson.activity) || existing.schoolPercent !== undefined || workKeys.some(key => existing.work?.[key]?.trim()))
  })
  const showMissing = onlyMissing && missing.length > 0
  const results = (showMissing ? missing : members).filter(matching)
  const changed = pending.some(s => marks.get(s.id) !== scope.report(lesson.id, s.id)?.attendance)
  const mark = (ids: string[], value: Attendance, remainingOnly = false) => {
    if (busy || stale) return
    setMarks(previous => {
      const next = new Map(previous)
      for (const id of ids) if (!remainingOnly || !next.has(id)) next.set(id, value)
      return next
    })
    setConfirm(false)
  }

  function reload() {
    // A changed time, activity or roster requires a fresh roll call. Otherwise
    // preserve work only for pupils whose report, identity and access still match.
    const fresh = new Map(snapshot.initial)
    if (partial) for (const [id, value] of marks) {
      if (snapshot.rows.get(id) === original.rows.get(id)) fresh.set(id, value)
    }
    setMarks(fresh)
    setOriginal(snapshot)
    setConfirm(false)
    setQuery('')
    setOnlyMissing(false)
    clearFailure()
  }

  async function submit() {
    if (busy || stale || missing.length) return
    if (clearing.length && !confirm) { setConfirm(true); return }
    const updates = attendanceChanges(scope, lesson, marks, () => uid('evaluation'), new Date().toISOString())
    if (updates.length) {
      if (!await save(updates.map(record => ({ collection: 'evaluations', record })))) return
      toast(t('حُفظ الحضور في المسودات.', 'Attendance saved in drafts.'))
    }
    go('lesson', { id: lesson.id })
  }

  return <Card gap={12}>
    <Section title={title(lesson)} subtitle={when(lesson) + (lesson.status === 'scheduled' ? ' · ' + lessonPhase(lesson, stamp, t) : '')} />
    {stale && <ReloadForm busy={busy} reload={reload}
      confirmLabel={partial ? t('استبدال الحالات المتغيّرة فقط', 'Replace changed marks only') : undefined}
      message={partial ? t('تغيّرت بيانات الحضور لهؤلاء الطلاب فقط. سنحتفظ بباقي اختياراتك.', 'Attendance changed for the students listed here. Your other marks will stay.') +
        ' ' + affected.map(label).join(t('، ', ', ')) : t(
          'تغيّرت الحصة أو بيانات الحضور. راجع اختياراتك قبل فتح آخر نسخة.',
          'The lesson or attendance changed. Check your marks before loading the latest version.')} />}
    <Stack gap={8}>
      <Row gap={7}>
        <Users size={19} color={lessonBlue} />
        <Txt weight="bold" accessibilityLiveRegion="polite" color={changed ? lessonBlue : c.forest}>
          {t('تم التسجيل', 'Recorded') + ' · ' + (members.length - missing.length) + '/' + members.length +
            (changed ? t(' · لم يُحفظ بعد', ' · Unsaved') : '')}
        </Txt>
      </Row>
      <FamilyExcuses lesson={lesson} />
      {needsReview && <Detail>{t('سجّل حضور كل طالب له اعتذار قيد المراجعة على حدة.',
        'Mark each student with an excuse under review individually.')}</Detail>}
      {onHold && <Detail>{t('حدّد حضور من أُوقف رابطهم كلًّا على حدة.',
        'Mark students with paused access individually.')}</Detail>}
      {!!available.length && <Button accent="lessons" icon={CheckCheck} variant="soft" disabled={busy || stale} style={{ paddingHorizontal: 8 }}
        label={(filtered ? t('سجّل المطابقين حاضرين', 'Mark matching students present') :
          t('سجّل الباقين حاضرين', 'Mark remaining present')) + ' (' + available.length + ')'}
        onPress={() => mark(available.map(s => s.id), 'present', true)} />}
    </Stack>
    {members.length > 6 && <Row wrap>
      <Stack style={grow}>
        <Field label={t('ابحث عن طالب', 'Find a student')} value={query} onChangeText={setQuery} />
      </Stack>
      {!!query.trim() && <Button compact variant="text" label={t('مسح البحث', 'Clear search')} onPress={() => setQuery('')} />}
      <Button compact variant="outline" label={showMissing ? t('عرض الكل', 'Show all') : t('غير المسجلين', 'Unmarked')}
        disabled={!missing.length} onPress={() => setOnlyMissing(!showMissing)} />
    </Row>}
    {!stale && members.length > pending.length && <Detail>{changed ? t('احفظ الحضور أولًا لفتح تقرير منشور.', 'Save attendance first to open a published report.') :
      t('لتعديل حضور منشور، افتح تقرير الطالب.', 'To correct published attendance, open the student report.')}</Detail>}
    <List items={results} step={20} render={s => {
      const existing = scope.report(lesson.id, s.id)
      return <Line key={s.id}>
        <Row wrap>
          <Stack style={{ ...grow, flexBasis: 160 }} gap={2}>
            <Txt weight="medium">{name(s)}</Txt>
            {members.length > 1 && <Detail>{s.code}</Detail>}
            {!existing?.published && <Txt size={14} weight="medium" color={marks.has(s.id) ? lessonBlue : c.amber}>
              {marks.has(s.id) ? attendanceNames(t)[marks.get(s.id)!] : t('لم يُسجّل', 'Unmarked')}
            </Txt>}
            {scope.isHeld(lesson, s.id) && <Txt size={14} color={c.amber}>{t('الرابط موقوف للغياب. راجع الإدارة.', 'Online access paused. Check with the office.')}</Txt>}
            <ExcuseNotice lessonId={lesson.id} studentId={s.id} />
          </Stack>
          {existing?.published ? <>
            <Detail>{attendanceNames(t)[existing.attendance] + ' · ' + t('منشور', 'Published')}</Detail>
            <Button variant="outline" compact label={t('فتح التقرير', 'Open report')} disabled={busy || stale || changed}
              accessibilityLabel={t('فتح التقرير', 'Open report') + ' · ' + memberName(lesson, s)}
              onPress={() => go('report', { id: existing.id })} />
          </> : <View role="group" accessibilityLabel={t('الحضور', 'Attendance') + ' · ' + memberName(lesson, s)} style={{ ...grow, flexBasis: 376 }}>
            <AttendancePicker disabled={busy || stale} value={marks.get(s.id)} onChange={v => mark([s.id], v)} />
          </View>}
        </Row>
      </Line>
    }} />
    {!results.length && <Detail>{t('لا يوجد طلاب مطابقون.', 'No matching students.')}</Detail>}
    {!stale && failure && <NoticeBox tone="error" text={failure} />}
    {!stale && filtered && missing.length > 0 && !missing.some(matching) &&
      <Button variant="outline" label={t('عرض بقية الطلاب غير المسجّلين', 'Show remaining unmarked students')}
        onPress={() => { setQuery(''); setOnlyMissing(true) }} />}
    {stale ? <Detail>{t('راجع التغييرات في أعلى الصفحة قبل الحفظ.', 'Review the changes at the top before saving.')}</Detail> :
      missing.length > 0 ? <Txt weight="medium" color={c.amber}>
      {t('حدّد حالة كل طالب قبل الحفظ. المتبقي', 'Mark attendance for every student before saving. Remaining') + ' · ' + missing.length}
    </Txt> : pending.length > 0 && <Detail>{t('يظل الحضور في المسودة حتى تنشر التقرير.', 'Attendance stays private until you publish the report.')}</Detail>}
    {!stale && !!clearing.length && <NoticeBox text={(lesson.activity === 'football' ?
      t('سيؤدي تسجيل الغياب إلى مسح درجات التمرين في المسودة لكل من ', 'Saving absences clears draft training scores for ') :
      t('سيؤدي تسجيل الغياب إلى مسح درجات المسودة وما أُنجز في الحلقة لكل من ', 'Saving absences clears draft scores and classwork for ')) +
      clearing.map(label).join(t('، ', ', '))} />}
    <Row wrap>
      <Button icon={confirm ? undefined : ClipboardCheck} accent="lessons" disabled={busy || stale || missing.length > 0} variant={confirm ? 'danger' : 'primary'}
        label={confirm ? t('تأكيد حفظ الغياب والمسح', 'Confirm absence and clear assessment') :
          changed || missing.length ? t('حفظ الحضور', 'Save attendance') : t('العودة للحصة', 'Back to lesson')} onPress={submit} />
      {confirm && !stale && <Button disabled={busy} variant="outline" label={t('تراجع', 'Cancel')} onPress={() => setConfirm(false)} />}
    </Row>
  </Card>
}
