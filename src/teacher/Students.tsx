import React, { useState } from 'react'
import { BookOpen, CalendarDays, GraduationCap, Plus, UserRound } from 'lucide-react-native'
import type { Activity, PlanItem, Student, T } from '../core/types'
import { dayLabel, normalize, plusDays, timeLabel, today, uid } from '../core/time'
import { lessonEnd, lessonStarted } from '../core/lessonTime'
import { footballKeys, lessonReport, detailedKeys } from '../core/assessment'
import { Button, Card, Empty, Field, NoticeBox, Row, Section, Stack, Tag, Txt, c, useLayout } from '../ui'
import { ActivityIcon, activityNames, changedMessage, DateField, Detail, FormPanel, grow, Line, List, Options,
  passageLabel, RangeEditor, ReloadForm, rosterSearch, useTeacher, useTeacherClock } from './shared'
import { averages, upcomingLesson, type reportTask } from './workspace'
import { useTeacherSave } from './useTeacherSave'
import { digits, rangeInput, readRange, validDate } from './validation'
import { LessonRow } from './lessons'
import { ReportRow, Scores } from './Reports'

export function Roster() {
  const { scope, t, lang, name, go } = useTeacher()
  const { width } = useLayout()
  const narrow = width < 640
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | Activity>('all')
  const activities = [...new Set(scope.students.map(s => s.activity))]
  const labels = { all: t('الكل', 'All'), ...activityNames(t) }
  const students = scope.students.filter(s => filter === 'all' || s.activity === filter)
    .sort((a, b) => name(a).localeCompare(name(b), lang))
  const { results, target } = rosterSearch(students, query)
  const { stamp, date } = useTeacherClock()
  const tomorrow = plusDays(date, 1)
  return <Card gap={12}>
    <Field label={t('ابحث بالاسم أو الكود أو المستوى', 'Search by name, code or level')} value={query}
      onChangeText={setQuery} returnKeyType="search" onSubmitEditing={() => { if (target) go('student', { id: target.id }) }} />
    {!!normalize(query) && results.length > 1 && !target && <Detail>
      {t('طابق كود الطالب ثم افتح ملفّه من القائمة.', 'Check the student code and choose a profile from the list.')}
    </Detail>}
    {activities.length > 1 && <Options labels={labels} keys={['all', ...activities]} selected={filter} onChange={setFilter} />}
    <Row gap={7}>
      <GraduationCap size={20} color={c.blue} />
      <Txt weight="bold" color={c.forest}>{t('عدد الطلاب', 'Students') + ' · ' + results.length}</Txt>
    </Row>
    <List items={results} render={s => {
      const next = scope.lessons.find(l => l.status === 'scheduled' && l.studentIds.includes(s.id) && lessonEnd(l) > stamp)
      const day = next && (next.date === date ? t('اليوم', 'Today') : next.date === tomorrow ?
        t('غدًا', 'Tomorrow') : dayLabel(next.date, lang))
      const modeOnly = s.activity === 'online' && ['اونلاين', 'اون لاين', 'عن بعد', 'online'].includes(normalize(s.branch ?? ''))
      const details = <Detail>{[!narrow && s.code, labels[s.activity], s.level, !modeOnly && s.branch].filter(Boolean).join(' · ')}</Detail>
      const timing = <Stack style={narrow ? { flex: 1 } : { ...grow, flexBasis: 140 }} gap={1}>
        {next ? <>
          <Row gap={5}>
            <CalendarDays size={16} color={c.primary} />
            <Txt weight="medium" size={14} color={c.blue}>{lessonStarted(next, stamp) ?
              t('الحصة جارية', 'In progress') : t('الحصة القادمة', 'Next lesson')}</Txt>
          </Row>
          <Txt size={14}>{day + ' · ' + timeLabel(next.time, lang).replace(' ', '\u00a0')}</Txt>
        </> : <Detail>{t('لا توجد حصة قادمة', 'No upcoming lesson')}</Detail>}
      </Stack>
      const profile = <Button compact variant="soft" accent="people" icon={UserRound} label={t('ملف الطالب', 'Student profile')}
        accessibilityLabel={t('ملف الطالب', 'Student profile') + ' · ' + name(s) + ' · ' + s.code} onPress={() => go('student', { id: s.id })} />
      if (narrow) return <Line key={s.id}>
        <Stack gap={8}>
          <Row wrap gap={8}>
            <Row gap={8} style={{ ...grow, flexBasis: 158 }}>
              <ActivityIcon activity={s.activity} compact />
              <Txt weight="bold" size={17}>{name(s)}</Txt>
            </Row>
            <Txt size={14} color={c.muted} selectable style={{ writingDirection: 'ltr' }}>
              {t('الكود', 'Code') + ' · ' + s.code}
            </Txt>
          </Row>
          {details}
          <Row gap={8}>{timing}{profile}</Row>
        </Stack>
      </Line>
      return <Line key={s.id}>
        <Row wrap gap={8}>
          <Row style={{ ...grow, flexBasis: 225 }} gap={9}>
            <ActivityIcon activity={s.activity} />
            <Stack style={{ flex: 1 }} gap={2}>
              <Txt weight="bold" size={17}>{name(s)}</Txt>
              {details}
            </Stack>
          </Row>
          {timing}
          {profile}
        </Row>
      </Line>
    }} />
    {!results.length && <Empty title={scope.students.length ? t('لا يوجد طلاب مطابقون', 'No matching students') :
      t('لا يوجد طلاب مسندون إليك', 'No assigned students')} />}
  </Card>
}

function planLabels(t: T) {
  return { memorize: t('حفظ', 'Memorize'), revise: t('مراجعة', 'Revise'), listen: t('استماع', 'Listen') }
}

export function PlanEditor({ student, item, fromReport, close, reload }: {
  student: Student; item?: PlanItem; close: () => void; reload?: () => void
  /** Omitted for ordinary tasks. Null means a previously available passage was removed. */
  fromReport?: ReturnType<typeof reportTask> | null
}) {
  const { t, name, lang, scope, toast, title, when } = useTeacher()
  const { busy, save, failure } = useTeacherSave()
  const [initial] = useState(item)
  const origin = fromReport?.lesson
  const snapshot = JSON.stringify([student.id, student.code, student.name, student.nameEn, fromReport?.reportId,
    origin?.id, origin?.date, origin?.time, origin?.title, origin?.titleEn, fromReport?.kind, fromReport?.passage])
  // Never relabel this teacher's notes with a new recipient during a refresh.
  const [source] = useState({ snapshot, student, fromReport })
  const target = source.student
  const lesson = source.fromReport?.lesson
  const [kind, setKind] = useState<PlanItem['kind']>(item?.kind ?? fromReport?.kind ?? 'memorize')
  const [date, setDate] = useState(item?.date ?? plusDays(today(), 1))
  const [passage, setPassage] = useState(() => rangeInput(item?.passage ?? fromReport?.passage))
  const [note, setNote] = useState(item?.note ?? '')
  const [done, setDone] = useState(!!item?.done)
  const [attempted, setAttempted] = useState(false)
  const stale = JSON.stringify(scope.plan.find(x => x.id === initial?.id)) !== JSON.stringify(initial) || source.snapshot !== snapshot
  const value = readRange(passage)
  const validDay = validDate(date)
  const summary = [planLabels(t)[kind], value && passageLabel(value, t), validDay && dayLabel(digits(date), lang)].filter(Boolean).join(' · ')
  const duplicate = !stale && value && scope.plan.some(x => x.id !== initial?.id && x.studentId === target.id &&
    x.kind === kind && x.date === digits(date) && x.passage.surah === value.surah &&
    x.passage.from === value.from && x.passage.to === value.to)
  async function submit() {
    setAttempted(true)
    if (!validDay || !value || busy || stale) return
    const record: PlanItem = { id: initial?.id ?? uid('plan'), studentId: target.id, date: digits(date),
      kind, passage: value, done, note: note.trim() }
    if (await save([{ collection: 'plan', record }])) {
      toast(t('حُفظت المهمة في خطة ', 'Task saved for ') + name(target) + '.')
      close()
    }
  }
  if (fromReport === null) return <Card>
    <Section title={name(target) + ' · ' + target.code} subtitle={summary} />
    <NoticeBox tone="error" text={t('حُذفت الآيات من التقرير. انسخ ملاحظاتك ثم ارجع إلى التقرير.',
      'The passage was removed. Copy your notes, then return to the report.')} />
    {!!note && <Txt natural selectable>{note}</Txt>}
    <Button label={t('العودة للتقرير', 'Back to report')} onPress={close} disabled={busy} />
  </Card>
  return <Card>
    <Section title={initial ? t('تعديل المهمة', 'Edit task') : t('إضافة مهمة للخطة', 'Add plan task')}
      subtitle={source.fromReport ? name(target) + ' · ' + target.code + ' · ' + passageLabel(source.fromReport.passage, t) : undefined} />
    {lesson && <Detail>{title(lesson) + ' · ' + when(lesson)}</Detail>}
    <Options disabled={busy} labels={planLabels(t)} selected={kind} onChange={setKind} />
    <DateField disabled={busy} value={date} onChange={setDate} />
    <RangeEditor disabled={busy} value={passage} onChange={setPassage} />
    <Field label={t('ملاحظات للطالب', 'Notes for the student')} editable={!busy} multiline maxLength={4000} value={note} onChangeText={setNote} />
    {initial && <Options disabled={busy} labels={{ open: t('لم تكتمل', 'Open'), done: t('اكتملت', 'Done') }}
      selected={done ? 'done' : 'open'} onChange={v => setDone(v === 'done')} />}
    {attempted && !validDay && <NoticeBox tone="error" text={t('أدخل تاريخًا صحيحًا.', 'Enter a valid date.')} />}
    {stale ? reload ? <ReloadForm busy={busy} reload={reload} message={t(
      'تغيّر الطالب أو الحصة أو آيات التقرير. انسخ ملاحظاتك قبل فتح آخر نسخة.',
      'The student, lesson or passage changed. Copy your notes before loading the latest version.')} /> :
      <NoticeBox tone="error" text={changedMessage(t)} /> : failure && <NoticeBox tone="error" text={failure} />}
    {duplicate && <NoticeBox text={t('توجد مهمة من النوع نفسه لهذه الآيات في هذا اليوم. راجع التاريخ قبل الحفظ.',
      'The same task is already planned for this passage and date. Check the date before saving.')} />}
    <Stack gap={2}>
      <Txt weight="bold">{name(target) + ' · ' + target.code}</Txt>
      <Detail>{summary}</Detail>
      <Detail>{t('تظهر المهمة للأسرة فور الحفظ.', 'The family will see this task as soon as you save.')}</Detail>
    </Stack>
    <Row wrap>
      <Button label={t('حفظ المهمة', 'Save task')} accessibilityLabel={t('حفظ المهمة', 'Save task') + ' · ' + name(target)}
        onPress={submit} disabled={busy || stale} />
      <Button label={t('إلغاء', 'Cancel')} variant="outline" onPress={close} disabled={busy} />
    </Row>
  </Card>
}

function Plan({ student }: { student: Student }) {
  const { t, scope, lang } = useTeacher()
  const [editing, setEditing] = useState<PlanItem | 'new'>()
  const items = scope.plan.filter(p => p.studentId === student.id)
    .sort((a, b) => Number(a.done) - Number(b.done) || a.date.localeCompare(b.date))
  if (editing) return <PlanEditor student={student} item={editing === 'new' ? undefined : editing} close={() => setEditing(undefined)} />
  return <Card>
    <Row wrap>
      <Txt heading weight="bold" size={19} style={grow}>{t('خطة الطالب', 'Study plan')}</Txt>
      <Button label={t('إضافة مهمة', 'Add task')} icon={Plus} onPress={() => setEditing('new')} />
    </Row>
    <List items={items} render={item => <Line key={item.id}>
      <Row wrap>
        <Stack style={grow} gap={2}>
          <Txt weight="medium">{planLabels(t)[item.kind] + ' · ' + passageLabel(item.passage, t)}</Txt>
          <Detail>{dayLabel(item.date, lang)}</Detail>
          {!!item.note && <Txt size={15}>{item.note}</Txt>}
        </Stack>
        <Tag label={item.done ? t('اكتملت', 'Done') : t('لم تكتمل', 'Open')} tone={item.done ? 'green' : 'amber'} />
        <Button variant="outline" compact label={t('تعديل المهمة', 'Edit task')} onPress={() => setEditing(item)} />
      </Row>
    </Line>} />
    {!items.length && <Detail>{t('أضف أول مهمة حفظ أو مراجعة أو استماع.', 'Add a memorization, revision or listening task.')}</Detail>}
  </Card>
}

function FamilyNotice({ student }: { student: Student }) {
  const { save, busy, t, name, toast } = useTeacher()
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [preview, setPreview] = useState(false)
  const [attempted, setAttempted] = useState(false)
  const [sent, setSent] = useState(false)
  const valid = !!title.trim() && !!body.trim()
  async function send() {
    if (!preview || !valid || busy) return
    const record = { id: uid('notice'), studentId: student.id, date: today(), title: title.trim(), body: body.trim(), read: false }
    if (!await save([{ collection: 'notices', record }])) return
    setTitle(''); setBody(''); setPreview(false); setAttempted(false); setSent(true)
    toast(t('نُشر الإشعار داخل التطبيق.', 'In-app notice posted.'))
  }
  return <Card>
    <Section title={t('إشعار داخل التطبيق', 'In-app notice')} subtitle={t('إلى أسرة ', 'For the family of ') + name(student) + ' · ' + student.code} />
    {sent && <NoticeBox tone="success" text={t('نُشر الإشعار للأسرة.', 'The notice was posted for this family.')} />}
    {preview ? <>
      <Line>
        <Txt weight="bold">{title.trim()}</Txt>
        <Txt>{body.trim()}</Txt>
      </Line>
      <Row wrap>
        <Button label={t('نشر الإشعار', 'Post notice')} onPress={send} disabled={busy} />
        <Button variant="outline" label={t('تعديل', 'Edit')} onPress={() => setPreview(false)} disabled={busy} />
      </Row>
    </> : <>
      <Field label={t('العنوان', 'Title')} maxLength={160} value={title} onChangeText={v => { setSent(false); setTitle(v) }} />
      <Field label={t('نص الإشعار', 'Notice text')} maxLength={4000} multiline value={body} onChangeText={v => { setSent(false); setBody(v) }} />
      {attempted && !valid && <NoticeBox tone="error" text={t('أدخل العنوان ونص الإشعار.', 'Enter a title and notice text.')} />}
      <Row wrap>
        <Button label={t('معاينة الإشعار', 'Preview notice')} onPress={() => { setAttempted(true); setPreview(valid) }} />
      </Row>
    </>}
  </Card>
}

function Progress({ student }: { student: Student }) {
  const { t, scope } = useTeacher()
  const reports = scope.evaluations.filter(e => e.studentId === student.id)
  const summary = averages(reports.filter(e => scope.lessonById.get(e.lessonId)?.status !== 'cancelled')
    .map(e => lessonReport(e, scope.lessonById.get(e.lessonId)!)))
  const football = student.activity === 'football'
  const progress = scope.progress.filter(p => p.studentId === student.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const labels = { quiz: t('اختبار', 'Quiz'), read: t('قراءة', 'Reading'), review: t('مراجعة', 'Revision') }
  const tasks = scope.plan.filter(p => p.studentId === student.id)
  return <Stack>
    <Card>
      <Section title={t('متوسط الدرجات', 'Average scores')} subtitle={t('تقارير منشورة للحضور والتأخير', 'Published, present or late') + ' · ' + summary.count} />
      {!!summary.footballCount && <Scores keys={footballKeys} value={summary.avg} />}
      {!!summary.quranCount && <Scores keys={[...detailedKeys, 'behavior' as const].filter(key => summary.avg(key) !== undefined)} value={summary.avg} />}
      {!summary.count && <Detail>{t('لا توجد درجات منشورة بعد.', 'No published grades yet.')}</Detail>}
      {!football && !!tasks.length && <Detail>{t('مهام مكتملة', 'Completed tasks') + ' · ' + tasks.filter(x => x.done).length + '/' + tasks.length}</Detail>}
    </Card>
    <Card>
      <Section title={t('آخر التقييمات', 'Recent evaluations')} />
      <List items={reports} step={4} render={report => <ReportRow key={report.id} report={report} />} />
      {!reports.length && <Detail>{t('لم يُسجّل تقييم لهذا الطالب بعد.', 'No evaluations for this student yet.')}</Detail>}
    </Card>
    {!football && <Card>
      <Section title={t('نشاط الطالب', 'Learning activity')} />
      <List items={progress} step={5} render={p => <Line key={p.id}>
        <Row wrap>
          <Txt style={grow}>{labels[p.type] + ' · ' + p.label}</Txt>
          {p.score !== undefined && <Txt weight="bold" color={c.primary}>{String(p.score)}</Txt>}
        </Row>
      </Line>} />
      {!progress.length && <Detail>{t('لا يوجد نشاط مسجّل بعد.', 'No learning activity recorded yet.')}</Detail>}
    </Card>}
  </Stack>
}

export function StudentDetails({ student }: { student: Student }) {
  const { route, t, name, scope, go } = useTeacher()
  const football = student.activity === 'football'
  const [tab, setTab] = useState<'progress' | 'plan' | 'lessons' | 'notice'>(() => (!football && route.sub === 'plan') || route.sub === 'notice' ||
    route.sub === 'lessons' ? route.sub : 'progress')
  const { date, stamp } = useTeacherClock()
  const assigned = scope.lessons.filter(l => l.studentIds.includes(student.id))
  const upcoming = assigned.filter(l => upcomingLesson(l, date, stamp))
  const lessons = [...upcoming, ...assigned.filter(l => !upcomingLesson(l, date, stamp)).reverse()]
  return <Stack>
    <Card>
      <Row wrap>
        <Stack gap={3} style={grow}>
          <Txt heading weight="bold" size={23}>{name(student)}</Txt>
          <Detail>{[student.code, activityNames(t)[student.activity], student.level, student.branch].filter(Boolean).join(' · ')}</Detail>
        </Stack>
        {!football && <Button variant="outline" accent="quran" icon={BookOpen} label={t('المصحف والألعاب', 'Mushaf and games')}
          onPress={() => go('learning', { id: student.id })} />}
      </Row>
      <Options selected={tab} onChange={setTab} keys={football ? ['progress', 'lessons', 'notice'] : undefined}
        labels={{ progress: t('التقدم', 'Progress'), plan: t('الخطة', 'Plan'),
        lessons: t('الحصص', 'Lessons'), notice: t('إشعار للأسرة', 'Family notice') }} />
    </Card>
    {tab === 'progress' && <Progress student={student} />}
    {!football && <FormPanel active={tab === 'plan'}><Plan student={student} /></FormPanel>}
    <FormPanel active={tab === 'notice'}><FamilyNotice student={student} /></FormPanel>
    {tab === 'lessons' &&
      <Card>
        <Row wrap>
          <Button icon={Plus} label={t('إضافة حصة', 'Add lesson')} onPress={() => go('createSession', { sub: 'student:' + student.id })} />
        </Row>
        <List items={lessons} render={lesson => <LessonRow key={lesson.id} lesson={lesson} />} />
        {!lessons.length && <Detail>{t('لم تُضف حصص بعد.', 'No lessons yet.')}</Detail>}
      </Card>}
  </Stack>
}
