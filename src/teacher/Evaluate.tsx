import React, { useRef, useState } from 'react'
import { View, type TextInput } from 'react-native'
import { Check, Plus, Save } from 'lucide-react-native'
import { uid } from '../core/time'
import { detailedKeys, footballKeys, quranKeys, scoreNames, workKeys, workNames, reportGrade, scorePrecision } from '../core/assessment'
import type { Lesson, Student } from '../core/types'
import { Button, Card, Choice, Field, NoticeBox, Row, Section, Stack, Tag, Txt, c } from '../ui'
import { attendanceNames, AttendancePicker, column, Detail, ExcuseNotice, grow, passageLabel, RangeEditor, ReloadForm, top, useTeacher } from './shared'
import { useTeacherSave } from './useTeacherSave'
import { assessmentLoss, evaluationError, evaluationInput, evaluationRecord, rangeInput, readScore, type EvaluationInput } from './validation'
import { attended, byTime, nextStudent } from './workspace'
import { MarkEditor, VerseMarks } from './VerseMarks'

type SaveAction = 'draft' | 'continue' | 'publish'

export function Evaluate({ lesson, student, reload }: { lesson: Lesson; student: Student; reload: () => void }) {
  const { t, name, title, when, scope, toast, go } = useTeacher()
  const { busy, save, failure } = useTeacherSave()
  const scoreInputs = useRef<Array<TextInput | null>>([])
  const report = scope.report(lesson.id, student.id)
  const excuse = scope.excuseStatus(lesson.id, student.id)
  const held = scope.isHeld(lesson, student.id)
  const [needsAttendance, setNeedsAttendance] = useState(!report && excuse !== 'approved' && (held || excuse === 'pending'))
  const attendancePrompt = t('حدّد الحضور قبل حفظ التقييم.', 'Choose attendance before saving the assessment.')
  const snapshot = JSON.stringify([lesson, student.id, student.code, student.name, student.nameEn, report, excuse, held])
  const [original] = useState({ snapshot, lesson, student })
  const stale = original.snapshot !== snapshot
  const [input, setInput] = useState(() => {
    const form = evaluationInput(report, lesson.activity)
    if (!form.football && (!attended(form.attendance) ||
      (!report?.published && (!report || !quranKeys.some(key => report[key] !== 0))))) form.detailed = true
    if (!report && excuse === 'approved') form.attendance = 'excused'
    return form
  })
  const [addingMark, setAddingMark] = useState(false)
  const [confirm, setConfirm] = useState<SaveAction>()
  const [attempt, setAttempt] = useState<'draft' | 'publish'>()
  const next = nextStudent(scope, lesson, student)
  const football = input.football
  const scoreKeys = football ? footballKeys : input.detailed ? detailedKeys : quranKeys
  const preview = evaluationRecord(input, original.lesson, student.id, true, report?.id ?? '', '')
  const grade = reportGrade(preview)
  const workLabels = workNames(t)
  const showScores = !needsAttendance && attended(input.attendance)
  const last = football ? undefined : scope.evaluations.find(e => e.studentId === student.id && e.lessonId !== lesson.id &&
    scope.lessonById.get(e.lessonId)?.activity !== 'football' && scope.lessonById.get(e.lessonId)?.status !== 'cancelled' &&
    e.published && byTime(scope.lessonById.get(e.lessonId)!, lesson) < 0 && (e.assignment || e.review))
  const labels = scoreNames(t)
  const update = (patch: Partial<EvaluationInput>) => {
    if (busy) return
    setInput(prev => ({ ...prev, ...patch,
      scores: patch.scores ? { ...prev.scores, ...patch.scores } : prev.scores,
      work: patch.work ? { ...prev.work, ...patch.work } : prev.work }))
    setConfirm(undefined)
  }
  const problem = (publish: boolean) => needsAttendance ? attendancePrompt :
    addingMark ? t('احفظ علامة التلاوة أو ألغها أولًا.', 'Keep or cancel the open recitation mark first.') :
      evaluationError(input, publish, t, report?.published)
  const error = (attempt && problem(attempt === 'publish')) || failure
  const advance = !report?.published && next
  const draftNext = advance && lesson.studentIds.indexOf(advance.id) > lesson.studentIds.indexOf(student.id)
  const pupil = name(original.student)
  const appointment = title(original.lesson) + ' · ' + when(original.lesson)
  const publishLabel = report?.published ? t('نشر التعديلات', 'Publish changes') : t('نشر التقرير', 'Publish report')
  const loss = assessmentLoss(input, t) || (input.imported && preview.schoolPercent === undefined &&
    t('تغيير الدرجات يستبدل النسبة المستوردة بمتوسط الدرجات الجديدة.', 'Changing scores replaces the imported percentage with the new mean.'))
  const actions = {
    publish: publishLabel + ' · ' + pupil,
    draft: t('حفظ مسودة ل', 'Save draft · ') + pupil,
    continue: t('حفظ مسودة ل' + pupil + ' ثم التالي', 'Save draft for ' + pupil + ' and continue'),
  }

  async function submit(action: SaveAction) {
    const publish = action === 'publish'
    setAttempt(publish ? 'publish' : 'draft')
    if (busy || stale || problem(publish) || (report?.published && !publish)) return
    if (loss && confirm !== action) {
      setConfirm(action)
      return
    }
    const record = evaluationRecord(input, lesson, student.id, publish,
      report?.id ?? uid('evaluation'), report?.createdAt ?? new Date().toISOString())
    if (!await save([{ collection: 'evaluations', record }])) return
    toast((publish ? t('تم نشر التقرير', 'Report published') : t('حُفظت المسودة', 'Draft saved')) + ' · ' + pupil)
    if (action !== 'draft' && advance) go('evaluate', { id: lesson.id, sub: advance.id })
    else if (report?.published) go('report', { id: record.id })
    else go('lesson', { id: lesson.id })
  }

  return <Stack>
    <Card>
      <Row wrap>
        <Stack style={grow} gap={3}>
          <Txt size={23} weight="bold" heading>{pupil}</Txt>
          <Detail>{original.student.code}</Detail>
          <Detail>{appointment}</Detail>
        </Stack>
        {report && <Tag label={report.published ? t('منشور', 'Published') : t('مسودة', 'Draft')}
          tone={report.published ? 'green' : 'amber'} />}
      </Row>
      {last && <Stack gap={3}>
        <Txt weight="medium">{t('الواجب السابق', 'Previous assignment')}</Txt>
        {last.assignment && <Detail>{t('الحفظ', 'Memorization') + ' · ' + passageLabel(last.assignment, t)}</Detail>}
        {last.review && <Detail>{t('المراجعة', 'Revision') + ' · ' + passageLabel(last.review, t)}</Detail>}
      </Stack>}
      <Txt weight="bold">{t('١. الحضور', '1. Attendance')}</Txt>
      <ExcuseNotice lessonId={lesson.id} studentId={student.id} />
      {held && <NoticeBox text={t('الرابط موقوف للغياب. راجع الإدارة.', 'Online access paused. Check with the office.')} />}
      <AttendancePicker disabled={busy} value={needsAttendance ? undefined : input.attendance} onChange={attendance => {
        setNeedsAttendance(false)
        update({ attendance })
      }} />
      {needsAttendance ? <Detail>{attendancePrompt}</Detail> : showScores ? <>
        <Txt weight="bold">{football ? t('٢. تقييم التمرين من 10', '2. Training scores out of 10') :
          t('٢. الدرجات من 10', '2. Scores out of 10')}</Txt>
        {!football && <Row wrap gap={6}>
          <Choice disabled={busy} label={t('تقييم مفصّل', 'Detailed')} selected={!!input.detailed} onPress={() => update({ detailed: true })} />
          <Choice disabled={busy} label={t('أربع درجات', 'Four scores')} selected={!input.detailed} onPress={() => update({ detailed: false })} />
        </Row>}
        {input.detailed && <Detail>{t('اترك ما لم تقيّمه فارغًا. الصفر يدخل في المتوسط.', 'Leave unassessed items blank. Zero counts towards the average.')}</Detail>}
        <Row wrap style={top}>
          {scoreKeys.map((key, i) => {
            const value = input.scores[key] ?? ''
            const invalid = readScore(value, football) === undefined && (!!value.trim() || (!input.detailed && attempt === 'publish'))
            return <View key={key} style={{ ...grow, flexBasis: 116 }}>
              <Field label={labels[key]} keyboardType={football ? 'number-pad' : 'decimal-pad'} value={value} placeholder="0 – 10"
                ref={node => { scoreInputs.current[i] = node }}
                returnKeyType={i === scoreKeys.length - 1 ? 'done' : 'next'}
                onSubmitEditing={() => scoreInputs.current[i + 1]?.focus()}
                editable={!busy} onChangeText={v => update({ scores: { [key]: v } })}
                error={invalid ? football ? t('عدد صحيح من 0 إلى 10', 'Whole number, 0 to 10') :
                  t('من 0 إلى 10', 'Enter 0 to 10') : undefined} />
            </View>
          })}
        </Row>
        {grade !== undefined && !evaluationError(input, true, t) && <Row wrap>
          <Tag tone="green" label={scorePrecision(grade, !!input.detailed || preview.schoolPercent !== undefined) + '%'} />
          <Detail>{preview.schoolPercent !== undefined ? t('نسبة الأكاديمية المسجّلة', 'Recorded academy percentage') :
            t('متوسط الدرجات المُدخلة', 'Mean of entered scores')}</Detail>
        </Row>}
        {!football && !input.detailed && !report?.published && <Detail>{t('يجب تأكيد أي صفر في المسودة قبل النشر.', 'Re-enter any zero in a saved draft before publishing.')}</Detail>}
      </> : <Detail>{t('تُحفظ حالة الغياب دون درجات وتُستبعد من المتوسط.', 'Saving an absence clears scores and excludes it from averages.')}</Detail>}
      {!football && showScores && <Stack gap={9}>
        <Txt weight="bold">{t('ما أُنجز في الحلقة', 'Covered in class')}</Txt>
        <Row wrap style={top}>
          {workKeys.map(key => <View key={key} style={{ ...grow, flexBasis: 200 }}>
            <Field label={workLabels[key]} value={input.work?.[key] ?? ''} maxLength={500} editable={!busy}
              placeholder={t('اختياري', 'Optional')} onChangeText={v => update({ work: { [key]: v } })} />
          </View>)}
        </Row>
      </Stack>}
      {!football && (!!input.marks.length || addingMark || showScores) && <Stack gap={8}>
        {!!input.marks.length && <VerseMarks marks={input.marks} onChange={busy ? undefined : marks => update({ marks })} />}
        {addingMark ? <MarkEditor marks={input.marks}
          initialSurah={input.marks[input.marks.length - 1]?.surah ?? last?.assignment?.surah ?? 1}
          onClose={() => setAddingMark(false)} onChange={marks => update({ marks })} /> :
          <Row wrap><Button disabled={busy} variant="outline" compact icon={Plus} label={t('تحديد خطأ أو إتقان', 'Mark practice or mastery')}
            onPress={() => setAddingMark(true)} /></Row>}
      </Stack>}
    </Card>
    <Card>
      <Section title={football ? (showScores ? t('٣. ملاحظات المدرب', '3. Coach feedback') : t('٢. ملاحظات المدرب', '2. Coach feedback')) :
        showScores ? t('٣. الواجب والملاحظات', '3. Assignment and notes') : t('٢. الواجب والملاحظات', '2. Assignment and notes')} />
      {!football && <Row wrap style={top}>
        {(['assignment', 'review'] as const).map(key => {
          const value = input[key]
          const label = key === 'assignment' ? t('الحفظ', 'Memorization') : t('المراجعة', 'Revision')
          return <Stack key={key} style={column} gap={8}>
            {value ? <>
              <Row wrap>
                <Txt weight="bold" style={{ ...grow, flexBasis: 120 }}>{label}</Txt>
                <Button disabled={busy} variant="text" label={t('إزالة', 'Remove')} compact onPress={() => update({ [key]: undefined })} />
              </Row>
              <RangeEditor disabled={busy} value={value} onChange={r => update({ [key]: r })} />
            </> : <Button disabled={busy} variant="outline" icon={Plus} label={key === 'assignment' ? t('إضافة حفظ', 'Add memorization') :
              t('إضافة مراجعة', 'Add revision')} onPress={() => update({ [key]: rangeInput() })} />}
          </Stack>
        })}
      </Row>}
      <Field label={t('ملاحظات للأسرة', 'Notes for the family')} value={input.notes}
        placeholder={football && showScores ? t('ما الذي أجادَه اللاعب؟ وماذا يتدرّب عليه لاحقًا؟', 'What went well? What should the player practise next?') : undefined}
        editable={!busy} onChangeText={notes => update({ notes })} multiline maxLength={4000} />
      {stale ? <ReloadForm busy={busy} reload={reload} message={t(
        'تغيّرت بيانات الطالب أو الحصة أو التقييم. انسخ ما تريد الاحتفاظ به قبل فتح آخر نسخة.',
        'The student, lesson or assessment changed. Copy any edits you need before loading the latest version.')} /> :
        error && <NoticeBox tone="error" text={error} />}
      {!stale && loss && <NoticeBox text={loss} />}
      <Stack gap={2}>
        <Txt weight="bold">{pupil + ' · ' + original.student.code + (needsAttendance ? '' : ' · ' + attendanceNames(t)[input.attendance])}</Txt>
        <Detail>{appointment}</Detail>
      </Stack>
      <Detail>{t('عند النشر، يظهر التقرير لأسرة الطالب.', 'Publishing makes this report visible to the family.')}</Detail>
      {confirm && !stale ? <Row wrap>
        <Button variant="danger" label={t('تأكيد · ', 'Confirm · ') + actions[confirm]} disabled={busy}
          onPress={() => submit(confirm)} />
        <Button variant="outline" label={t('تراجع', 'Cancel')} disabled={busy} onPress={() => setConfirm(undefined)} />
      </Row> : <Row wrap>
        <Button icon={Check} label={actions.publish} disabled={busy || stale} onPress={() => submit('publish')} />
        {!report?.published && <Button variant="outline" icon={Save} disabled={busy || stale}
          label={actions.draft} onPress={() => submit('draft')} />}
        {draftNext && <Button variant="text" disabled={busy || stale}
          label={actions.continue} onPress={() => submit('continue')} />}
      </Row>}
      {!stale && advance && <Detail>{t('التالي بعد النشر · ', 'Next after publishing · ') + name(advance) + ' · ' + advance.code}</Detail>}
    </Card>
  </Stack>
}
