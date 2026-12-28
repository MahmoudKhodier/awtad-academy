import React, { useState } from 'react'
import { Check, Pencil, Star, StarHalf } from 'lucide-react-native'
import { clockAt, dayLabel, digits, fullDate, timeLabel, today, uid } from '../core/time'
import type { Entry, Lesson, Student, T } from '../core/types'
import { Button, Card, Choice, Empty, Field, NoticeBox, Row, Section, Stack, Tag, Touch, Txt, c } from '../ui'
import { observationBatch, pointValue, validDate, validScore } from './model'
import { Choices, Columns, Hint, Line, Month, Picker, flexible, name, record, useEditor, type P } from './shared'

export function Ratings({ p }: { p: P }) {
  const { t, scope, lang } = p
  const ratings = p.rows.filter(e => e.kind === 'rating')
  if (scope.parent && scope.child) return <ParentRating p={p} student={scope.child} prior={ratings[0]} />
  const valid = ratings.filter(e => validScore(e.fields.score))
  const mean = valid.length ? valid.reduce((sum, e) => sum + Number(e.fields.score), 0) / valid.length : undefined
  return <Card>
    <Section title={t('تقييمات أولياء الأمور', 'Parent ratings')} />
    {mean !== undefined && <Row wrap>
      <Star size={22} color={c.amber} />
      <Txt weight="bold" size={24}>{mean.toFixed(1)} / 10</Txt>
      <Hint>{t('عدد التقييمات', 'Ratings')} · {valid.length}</Hint>
    </Row>}
    {!ratings.length && <Empty title={t('لم تُسجّل تقييمات بعد.', 'No ratings yet.')} />}
    {ratings.map(row => <Line key={row.id}>
      <Row wrap>
        <Txt weight="bold" style={flexible}>{name(lang, scope.students.find(x => x.id === row.studentId))}</Txt>
        {validScore(row.fields.score) && <Txt weight="bold" color={c.forest}>{row.fields.score} / 10</Txt>}
      </Row>
      {!!row.fields.date && <Hint>{fullDate(row.fields.date, lang)}</Hint>}
      {!!row.fields.comment && <Txt>{row.fields.comment}</Txt>}
    </Line>)}
  </Card>
}

function ParentRating({ p, student, prior }: { p: P; student: Student; prior?: Entry }) {
  const { t, lang } = p
  const editor = useEditor(p, 'rating/' + student.id, { score: '', comment: '' }, prior)
  const { score, comment } = editor.values
  const [precise, setPrecise] = useState(false)
  const chosen = validScore(score) ? Number(score) : undefined
  const labels = [t('ضعيف', 'Poor'), t('مقبول', 'Fair'), t('جيد', 'Good'), t('جيد جدًا', 'Very good'), t('ممتاز', 'Excellent')]
  const save = () => editor.save([record(p, 'rating', { score, comment: comment.trim(), date: today() }, prior, student.id)],
    t('تم حفظ تقييمك.', 'Your rating was saved.'))
  return <Card>
    <Section title={t('تقييم المعلم', 'Rate teacher')} subtitle={name(lang, p.teacher) + ' · ' + name(lang, student)} />
    <Hint>{t('يظهر تقييمك وتعليقك للمعلم والإدارة.', 'The teacher and office can read your rating and comment.')}</Hint>
    <Stack gap={4}>
      <Row gap={2}>
        {labels.map((label, i) => {
          const value = (i + 1) * 2
          const on = chosen !== undefined && chosen >= value
          return <Touch key={value} accessibilityRole="radio" accessibilityState={{ checked: chosen === value }}
            accessibilityLabel={label + ' · ' + (i + 1) + ' / 5'} onPress={() => editor.set({ score: String(value) })}
            style={{ alignItems: 'center', justifyContent: 'center', minHeight: 48, maxWidth: 56, flex: 1, borderRadius: 12 }}
            hoverStyle={{ backgroundColor: c.mint }}>
            <Star size={32} color={on ? c.amber : c.muted} fill={on ? c.amber : 'transparent'} />
            {chosen === value - 1 && <StarHalf size={32} color={c.amber} fill={c.amber} style={{ position: 'absolute' }} />}
          </Touch>
        })}
      </Row>
      <Row wrap style={{ justifyContent: 'space-between' }}>
        <Txt weight="bold">{chosen === undefined ? t('اختر عدد النجوم', 'Choose a star rating') :
          (chosen > 0 && chosen % 2 === 0 ? labels[chosen / 2 - 1] + ' · ' : '') + chosen + ' / 10'}</Txt>
        <Button compact variant="text" onPress={() => setPrecise(!precise)}
          label={precise ? t('إخفاء الدرجات', 'Hide scores') : t('اختر درجة من ١٠', 'Choose a score out of 10')} />
      </Row>
    </Stack>
    {precise && <Choices label={t('تقييمك من 10', 'Your score out of 10')} value={score} change={score => editor.set({ score })}
      options={Array.from({ length: 11 }, (_, i) => [String(i), String(i)])} />}
    <Field label={t('تعليقك (اختياري)', 'Comment (optional)')} multiline {...editor.input('comment')} />
    {editor.warning}
    <Button icon={Star} label={prior ? t('تحديث التقييم', 'Update rating') : t('حفظ التقييم', 'Save rating')}
      disabled={!validScore(score) || !editor.dirty || editor.stale || p.busy} onPress={save} />
  </Card>
}

function criteria(t: T): [string, string, [string, string][]][] {
  const yesNo: [string, string][] = [['yes', t('نعم', 'Yes')], ['no', t('لا', 'No')]]
  const strength: [string, string][] = [['strong', t('قوي', 'Strong')], ['weak', t('ضعيف', 'Weak')]]
  return [
    ['punctual', t('بدأت الحلقة في موعدها', 'Lesson started on time'), yesNo],
    ['prepared', t('الاستعداد للحلقة', 'Teacher was prepared'), yesNo],
    ['connection', t('الاتصال بالإنترنت', 'Internet connection'), strength],
    ['interaction', t('التفاعل مع الطالب', 'Pupil engagement'), strength],
    ['revision', t('مراجعة الدرس السابق', 'Previous lesson reviewed'), yesNo],
    ['correction', t('تصحيح أخطاء التلاوة', 'Recitation mistakes corrected'), yesNo],
    ['meaning', t('توضيح المعنى', 'Meaning explained'), yesNo],
    ['assignment', t('تحديد الواجب', 'Homework assigned'), yesNo],
    ['encouragement', t('تشجيع الطالب', 'Pupil encouraged'), yesNo],
  ]
}

const levels = (t: T): [string, string][] => [
  ['acceptable', t('مقبول', 'Acceptable')], ['good', t('جيد', 'Good')], ['excellent', t('ممتاز', 'Excellent')],
]
const lessonLabel = (p: P, l: Lesson) => [timeLabel(l.time, p.lang), (p.lang === 'en' && l.titleEn) || l.title].join(' · ')

export function Observations({ p }: { p: P }) {
  const { t, scope, lang } = p
  const [month, setMonth] = useState(today().slice(0, 7))
  const [writing, write] = useState(false)
  const [edit, setEdit] = useState('')
  const rows = p.rows.filter(e => e.kind === 'quality' && e.fields.date?.startsWith(month + '-'))
    .sort((a, b) => b.fields.date.localeCompare(a.fields.date))
  return <Stack>
    {scope.office && !edit && (writing ?
      <ObservationForm p={p} close={date => { write(false); if (date) setMonth(date.slice(0, 7)) }} /> :
      <Button icon={Pencil} label={t('تسجيل متابعة حلقة', 'Record lesson observation')} onPress={() => write(true)} />)}
    <Card>
      <Section title={t('تقارير متابعة الحلقات', 'Lesson observations')} />
      <Month p={p} month={month} onChange={m => { setEdit(''); setMonth(m) }} />
      {!rows.length && <Empty title={t('لا توجد متابعات في هذا الشهر.', 'No observations for this month.')} />}
      {rows.map(row => <Line key={row.id}>
        {scope.office && edit === row.id ?
          <FeedbackEditor p={p} prior={row} lesson={p.lessons.find(l => l.id === row.fields.lessonId)}
            studentId={row.fields.pupil} close={() => setEdit('')} /> :
          <>
            <Observation p={p} row={row} />
            {scope.office && !writing && !edit && p.lessons.some(l => l.id === row.fields.lessonId &&
              l.date === row.fields.date && l.studentIds.includes(row.fields.pupil)) && <Button compact variant="outline" label={t('تعديل المتابعة', 'Edit feedback')}
              onPress={() => setEdit(row.id)} accessibilityLabel={t('تعديل المتابعة', 'Edit feedback') + ' · ' + fullDate(row.fields.date, lang)} />}
          </>}
      </Line>)}
    </Card>
  </Stack>
}

function Observation({ p, row }: { p: P; row: Entry }) {
  const { t, lang } = p
  const f = row.fields
  const lesson = p.lessons.find(l => l.id === f.lessonId)
  const pupil = p.pupils.find(s => s.id === f.pupil)
  const grade = levels(t).find(([key]) => key === f.level)?.[1]
  const related = p.rows.filter(e => e.kind === 'points' && e.fields.observation === row.id)
  return <Stack gap={10}>
    <Row wrap>
      <Txt weight="bold" size={18} style={flexible}>{dayLabel(f.date, lang)}</Txt>
      {!!grade && <Tag label={grade} tone="gray" />}
    </Row>
    {!!lesson && <Txt weight="medium">{lessonLabel(p, lesson)}</Txt>}
    {!!pupil && <Hint>{name(lang, pupil)}</Hint>}
    <Columns width={184}>
      {criteria(t).map(([key, label, choices]) => {
        const value = choices.find(([id]) => id === f[key])?.[1]
        return value && <Stack gap={1} key={key}>
          <Hint>{label}</Hint><Txt weight="medium">{value}</Txt>
        </Stack>
      })}
    </Columns>
    {!!f.positive && <><Txt weight="bold">{t('نقاط إيجابية', 'Strengths')}</Txt><Txt>{f.positive}</Txt></>}
    {!!f.develop && <><Txt weight="bold">{t('نقاط تحتاج إلى تطوير', 'Areas for improvement')}</Txt><Txt>{f.develop}</Txt></>}
    {related.map(e => <Txt key={e.id} color={c.amber}>{t('النقاط', 'Points')} · {pointValue(e.fields)} · {e.fields.reason}</Txt>)}
  </Stack>
}

function ObservationForm({ p, close }: { p: P; close: (date?: string) => void }) {
  const { t, pupils, lang } = p
  const now = clockAt()
  const lessons = p.lessons.filter(l => l.date < now.date || (l.date === now.date && l.time <= now.time)).reverse()
  const [date, setDate] = useState(lessons[0]?.date ?? now.date)
  const [id, choose] = useState('')
  const [student, select] = useState('')
  const available = lessons.filter(l => l.date === date)
  const lesson = available.find(l => l.id === id) ?? available[0]
  const students = pupils.filter(s => lesson?.studentIds.includes(s.id))
  const studentId = students.find(s => s.id === student)?.id ?? students[0]?.id
  const recent = [...new Set(lessons.map(l => l.date))].slice(0, 5)
  const invalid = !validDate(date) || date > now.date
  return <Card>
    <Section title={t('تسجيل متابعة حلقة', 'Record lesson observation')}
      action={<Button compact variant="text" label={t('رجوع', 'Back')} onPress={() => close()} />} />
    <Field label={t('تاريخ الحلقة', 'Lesson date')} value={date} maxLength={10} placeholder="YYYY-MM-DD"
      onChangeText={s => setDate(digits(s))} error={invalid ? t('أدخل تاريخ اليوم أو يومًا سابقًا مثل 2026-01-15.', 'Use today or a past date, e.g. 2026-01-15.') : undefined} />
    {!!recent.length && <Choices value={date} change={setDate} options={recent.map(d => [d, dayLabel(d, lang)])} />}
    {!invalid && !lesson && <Empty title={t('لا توجد حلقة بدأت في هذا اليوم.', 'No lesson has started on this date.')} />}
    {!!lesson && <Choices label={t('الحلقة', 'Lesson')} options={available.map(l => [l.id, lessonLabel(p, l)])} value={lesson.id} change={choose} />}
    {!!lesson && !!studentId && <>
      <Picker p={p} label={t('الطالب', 'Pupil')} value={studentId} items={students} change={select} />
      <FeedbackEditor p={p} lesson={lesson} studentId={studentId} close={close} />
    </>}
    {!!lesson && !studentId && <NoticeBox text={t('لا يوجد طالب من هذه الحلقة لدى المعلم حاليًا.', 'No pupil in this lesson is currently assigned to the teacher.')} />}
  </Card>
}

function FeedbackEditor({ p, prior, lesson, studentId, close }: {
  p: P; prior?: Entry; lesson?: Lesson; studentId: string; close: (date?: string) => void
}) {
  const { t, lang } = p
  const date = prior?.fields.date ?? lesson?.date ?? ''
  const editor = useEditor(p, 'quality/' + (prior?.id ?? lesson?.id + '/' + studentId),
    { positive: '', develop: '', level: '', deduction: '0', reason: '' }, prior)
  const { values: f, set } = editor
  const checklist = criteria(t)
  const deduct = !prior && f.deduction === '1'
  const invalid = !validDate(date) || !f.level || (!f.positive.trim() && !f.develop.trim()) || (deduct && !f.reason.trim())
  const submit = async () => {
    if (invalid || (!prior && (!lesson || !studentId))) return
    const feedback = record(p, 'quality', {
      date, lessonId: prior?.fields.lessonId || lesson?.id || '', pupil: studentId || '',
      level: f.level, positive: f.positive.trim(), develop: f.develop.trim(),
      ...Object.fromEntries(checklist.map(([k]) => [k, f[k] ?? ''])),
    }, prior)
    const entries = observationBatch(feedback, deduct ? f.reason : undefined, uid('points'))
    if (await editor.save(entries, t('حُفظت المتابعة وأصبحت متاحة للمعلم.', 'Observation saved and visible to the teacher.'))) close(date)
  }
  return <Stack>
    <Line>
      <Txt weight="bold">{fullDate(date, lang)} · {name(lang, p.pupils.find(s => s.id === studentId))}</Txt>
      <Hint>{t('سجّل ما لاحظته فقط. اضغط الاختيار مرة أخرى لإلغائه.', 'Record only what you observed. Select an answer again to clear it.')}</Hint>
    </Line>
    <Columns width={260}>
      {checklist.map(([key, label, options]) => <Choices key={key} label={label} options={options} value={f[key]}
        change={v => set({ [key]: f[key] === v ? '' : v })} />)}
    </Columns>
    <Choices label={t('المستوى العام', 'Overall assessment')} options={levels(t)} value={f.level} change={level => set({ level })} />
    <Columns>
      <Field label={t('نقاط إيجابية', 'Strengths')} multiline {...editor.input('positive')} />
      <Field label={t('نقاط تحتاج إلى تطوير', 'Areas for improvement')} multiline {...editor.input('develop')} />
    </Columns>
    {!prior && <Row wrap><Choice label={t('خصم 5 نقاط من المعلم', 'Deduct 5 points')} selected={deduct}
      onPress={() => set({ deduction: deduct ? '0' : '1' })} /></Row>}
    {deduct && <Field label={t('سبب الخصم', 'Reason for deduction')} {...editor.input('reason')} />}
    {invalid && <Hint>{t('اختر المستوى واكتب ملاحظة واحدة على الأقل وسبب أي خصم.', 'Choose a level and add feedback. Include a reason for any deduction.')}</Hint>}
    {editor.warning}
    <Row wrap>
      <Button icon={Check} label={t('حفظ المتابعة للمعلم', 'Save feedback for teacher')}
        disabled={invalid || editor.stale || p.busy || (!!prior && !editor.dirty)} onPress={submit} />
      <Button variant="text" label={t('إلغاء التعديل', 'Cancel edit')} onPress={() => { editor.reset(); close() }} />
    </Row>
  </Stack>
}
