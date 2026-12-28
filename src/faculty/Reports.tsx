import React, { useMemo, useState } from 'react'
import { Copy, Save } from 'lucide-react-native'
import { setStringAsync } from 'expo-clipboard'
import { today } from '../core/time'
import { footballKeys, detailedKeys, scoreNames } from '../core/assessment'
import type { Entry, Student } from '../core/types'
import { Button, Card, Empty, Field, NoticeBox, Row, Section, Stack, Tag, Txt, c } from '../ui'
import { monthlySummary, pupilAverages } from './model'
import { Columns, Hint, Line, Month, Picker, monthLabel, name, record, useEditor, type P } from './shared'

function Marks({ p, student, month, staffId }: { p: P; student: Student; month: string; staffId: string }) {
  const { t } = p
  const stats = monthlySummary(p.data, staffId, student.id, month)
  if (!stats.recorded) return <Hint>{t('لا توجد تقييمات منشورة لهذا الشهر.', 'No published evaluations for this month.')}</Hint>
  const labels = scoreNames(t)
  const grades = [
    ...footballKeys.map(key => [labels[key], stats.football?.[key]] as const),
    ...[...detailedKeys, 'behavior' as const].map(key => [labels[key], stats[key]] as const),
  ].filter(([, value]) => value !== undefined)
  return <Stack gap={8}>
    <Hint>{t('من التقييمات المنشورة', 'From published evaluations')}</Hint>
    <Txt>{t('حضور', 'Attended')} {stats.attended} · {t('غياب', 'Absent')} {stats.absent} · {t('بعذر', 'Excused')} {stats.excused}</Txt>
    {!!grades.length && <Columns width={105}>
      {grades.map(([label, value]) => <Stack gap={0} key={label}>
        <Hint>{label}</Hint><Txt weight="bold" size={19} color={c.forest} style={{ writingDirection: 'ltr' }}>{value} / 10</Txt>
      </Stack>)}
    </Columns>}
  </Stack>
}

function Report({ p, row }: { p: P; row: Entry }) {
  const { t, lang } = p
  const f = row.fields
  const child = p.scope.child
  const teacher = p.scope.teachers.find(s => s.id === row.staffId)
  return <Line>
    <Txt size={19} weight="bold">{monthLabel(f.month, lang)}</Txt>
    {!!teacher && <Hint>{name(lang, teacher)}</Hint>}
    {!!child && !!row.staffId && <Marks p={p} student={child} staffId={row.staffId} month={f.month} />}
    <Txt weight="medium">{child?.activity === 'football' ? t('تقرير المدرب', 'Coach’s report') : t('تقرير المعلم', 'Teacher’s report')}</Txt>
    <Txt>{f.report || f.notes || f.summary || '—'}</Txt>
    {!!f.next && <><Txt weight="medium">{t('الخطوة التالية', 'Next step')}</Txt><Txt>{f.next}</Txt></>}
  </Line>
}

export function FamilyReports({ p }: { p: P }) {
  const { t, lang } = p
  const reports = p.scope.entries.filter(e => e.kind === 'monthly' && e.fields.published === '1' &&
    e.studentId === p.scope.child?.id && e.fields.month).sort((a, b) => b.fields.month.localeCompare(a.fields.month))
  return <Card>
    <Section title={t('مستوى الطالب الشهري', 'Monthly progress')} subtitle={name(lang, p.scope.child)} />
    {!reports.length && <Empty title={t('لم يُنشر أي تقرير شهري بعد.', 'No monthly report has been published yet.')} />}
    {reports.map(row => <Report key={row.id} p={p} row={row} />)}
  </Card>
}

export function StudentReports({ p, nominations = false }: { p: P; nominations?: boolean }) {
  const { t, lang, pupils } = p
  const [month, changeMonth] = useState(today().slice(0, 7))
  const averages = useMemo(() => nominations ? pupilAverages(p.data, p.teacher.id, month) : new Map<string, number>(),
    [p.data, p.teacher.id, month, nominations])
  const ordered = nominations ? [...pupils].sort((a, b) => (averages.get(b.id) ?? -1) - (averages.get(a.id) ?? -1)) : pupils
  const [selected, select] = useState(ordered[0]?.id ?? '')
  const student = ordered.find(s => s.id === selected) || ordered[0]
  const kind = nominations ? 'nomination' : 'monthly'
  const rows = p.rows.filter(e => e.kind === kind && e.fields.month === month)
  const records = new Map(rows.map(row => [row.studentId, row]))
  const prior = records.get(student?.id)
  const published = pupils.filter(s => records.get(s.id)?.fields.published === '1')
  const detail = (id: string) => {
    const row = records.get(id)
    if (!nominations) return !row ? t('لم يُكتب', 'Not written') :
      row.fields.published === '1' ? t('منشور', 'Published') : t('مسودة', 'Draft')
    return [averages.has(id) && averages.get(id) + ' / 10', row?.fields.active === '1' && t('مُرشّح', 'Nominated')]
      .filter(Boolean).join(' · ')
  }
  return <Stack>
    <Card>
      <Section title={nominations ? t('الطلاب الأوائل', 'Top pupils') : t('تقرير مستوى الطلاب الشهري', 'Monthly student report')} />
      <Month p={p} month={month} onChange={changeMonth} />
      {!pupils.length ? <Empty title={t('لا يوجد طلاب لدى هذا المعلم.', 'This teacher has no assigned pupils.')} /> :
        <>
          {!nominations && <Hint>{t('تقارير منشورة', 'Published reports')} · {published.length} / {pupils.length}</Hint>}
          {nominations && <Hint>{t('الترتيب حسب متوسط تقييمات الحصص المنشورة للحضور والتأخير. اختر من تريد ترشيحه.', 'Ranked by the average published grade for lessons attended, including late arrivals. Choose whom to nominate.')}</Hint>}
          <Picker p={p} items={ordered} detail={detail} value={student.id} change={select} label={t('الطالب', 'Student')} />
          <Line>
            <Txt weight="bold">{name(lang, student) + ' · ' + student.code}</Txt>
            <Marks p={p} student={student} month={month} staffId={p.teacher.id} />
          </Line>
          {nominations
            ? <NominationEditor p={p} month={month} student={student} prior={prior} />
            : <ReportEditor key={month + '/' + student.id} p={p} month={month} student={student} prior={prior} />}
        </>}
    </Card>
    {nominations && <Nominees p={p} month={month} />}
  </Stack>
}

type EditorProps = { p: P; month: string; student: Student; prior?: Entry }

function ReportEditor({ p, month, student, prior }: EditorProps) {
  const { t } = p
  const editor = useEditor(p, 'monthly/' + month + '/' + student.id,
    { report: prior?.fields.notes || prior?.fields.summary || '', next: '' }, prior)
  const published = prior?.fields.published === '1'
  const [confirm, setConfirm] = useState('')
  const version = JSON.stringify([prior?.id, prior?.updatedAt, editor.values.report, editor.values.next])
  const submit = (visible: boolean) => editor.save([record(p, 'monthly', {
    month, report: editor.values.report.trim(), next: editor.values.next.trim(), published: visible ? '1' : '0',
  }, prior, student.id)], visible ? t('نُشر التقرير للأسرة.', 'Report published to the family.') :
    t('حُفظت المسودة للمعلم والإدارة فقط.', 'Draft saved for the teacher and office only.'))
  const blank = !editor.values.report.trim()
  const disabled = p.busy || blank || editor.stale
  return <Stack>
    <Row wrap>
      <Tag tone={published ? 'green' : 'gray'} label={published ? t('منشور للأسرة', 'Published to family') :
        prior ? t('مسودة', 'Draft') : t('لم يُكتب بعد', 'Not written yet')} />
    </Row>
    <Field label={student.activity === 'football' ? t('تقرير المدرب', 'Coach’s report') : t('تقرير المعلم', 'Teacher’s report')} {...editor.input('report')} multiline
      placeholder={t('ما الذي أتقنه الطالب؟ وما الذي يحتاج إلى تدريب؟', 'What went well? What needs practice?')}
      error={blank && editor.dirty ? t('اكتب التقرير أولًا.', 'Write the report first.') : undefined} />
    <Field label={t('الخطوة التالية (اختياري)', 'Next step (optional)')} {...editor.input('next')} multiline />
    {editor.warning}
    <Txt weight="medium">{t('لأسرة ', 'For the family of ') + name(p.lang, student) + ' · ' + student.code + ' · ' + monthLabel(month, p.lang)}</Txt>
    <Row wrap>
      <Button label={published ? t('تحديث التقرير المنشور', 'Update published report') : t('نشر التقرير للأسرة', 'Publish to family')}
        onPress={() => submit(true)} disabled={disabled || (published && !editor.dirty)} />
      {published ? <Button variant="outline" label={t('إرجاع لمسودة', 'Return to draft')} disabled={disabled}
        onPress={() => setConfirm(version)} /> :
        <Button variant="outline" icon={Save} label={t('حفظ مسودة', 'Save draft')} disabled={disabled || !editor.dirty}
          onPress={() => submit(false)} />}
    </Row>
    {published && confirm === version && <Stack gap={8}>
      <NoticeBox text={t('سيُحفظ النص الحالي ويختفي هذا التقرير من حساب الأسرة.', 'This saves your current text and hides this report from the family.')} />
      <Row wrap>
        <Button label={t('إخفاء التقرير', 'Hide report')} variant="danger" disabled={disabled}
          onPress={async () => { if (await submit(false)) setConfirm('') }} />
        <Button label={t('إلغاء', 'Cancel')} variant="text" onPress={() => setConfirm('')} />
      </Row>
    </Stack>}
  </Stack>
}

function NominationEditor({ p, month, student, prior }: EditorProps) {
  const { t } = p
  const editor = useEditor(p, 'nomination/' + month + '/' + student.id, { message: '' }, prior)
  const active = prior && prior.fields.active !== '0'
  const submit = (nominate: boolean) => editor.save([record(p, 'nomination',
    { month, active: nominate ? '1' : '0', message: editor.values.message.trim() }, prior, student.id)],
    nominate ? t('حُفظ الترشيح للإدارة.', 'Nomination saved for the office.') : t('سُحب الترشيح.', 'Nomination withdrawn.'))
  return <Stack>
    <Field label={t('رسالتك للإدارة (اختياري)', 'Note for the office (optional)')} {...editor.input('message')} multiline />
    {editor.warning}
    <Row wrap>
      <Button label={active ? t('تحديث الترشيح', 'Update nomination') : t('ترشيح الطالب للإدارة', 'Nominate pupil')}
        disabled={p.busy || editor.stale || (!!active && !editor.dirty)} onPress={() => submit(true)} />
      {active && <Button label={t('سحب الترشيح', 'Withdraw nomination')} variant="outline"
        disabled={p.busy || editor.stale} onPress={() => submit(false)} />}
    </Row>
  </Stack>
}

function Nominees({ p, month }: { p: P; month: string }) {
  const { t, lang } = p
  const [failed, setFailed] = useState(false)
  const nominations = p.scope.entries.filter(e => e.kind === 'nomination' && e.fields.month === month && e.fields.active !== '0')
  const lines = nominations.map(e => {
    const student = p.scope.students.find(s => s.id === e.studentId)
    const teacher = p.scope.teachers.find(s => s.id === e.staffId)
    return [name(lang, student), p.scope.office && name(lang, teacher), e.fields.message].filter(Boolean).join(' · ')
  })
  const copy = async () => {
    try {
      const copied = await setStringAsync(lines.join('\n'))
      setFailed(!copied)
      if (copied) p.toast(t('تم نسخ الترشيحات.', 'Nominations copied.'))
    } catch { setFailed(true) }
  }
  return <Card>
    <Section title={p.scope.office ? t('ترشيحات جميع المعلمين', 'All teachers’ nominations') : t('ترشيحاتي', 'My nominations')}
      subtitle={monthLabel(month, lang)} />
    {!lines.length && <Hint>{t('لم يُرشّح أحد في هذا الشهر.', 'No nominations this month.')}</Hint>}
    {lines.map((line, i) => <Line key={nominations[i].id}><Txt>{line}</Txt></Line>)}
    {p.scope.office && !!lines.length && <Button icon={Copy} variant="outline" label={t('نسخ الترشيحات', 'Copy nominations')} onPress={copy} />}
    {failed && <NoticeBox tone="error" text={t('تعذّر النسخ. راجع إذن الحافظة.', 'Could not copy. Check clipboard access.')} />}
  </Card>
}
