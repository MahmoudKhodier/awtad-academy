import React, { useState } from 'react'
import { Archive, FilePenLine } from 'lucide-react-native'
import { dayLabel, normalize, today, uid } from '../core/time'
import { detailedKeys, footballKeys, lessonReport, reportGrade, scorePrecision, workKeys, workNames, quranKeys, scoreNames, type ScoreKey } from '../core/assessment'
import type { Evaluation } from '../core/types'
import { Button, Card, Empty, Field, NoticeBox, Row, Section, Stack, Tag, Txt, c } from '../ui'
import { attendanceNames, DateField, Detail, DraftProgress, grow, hasDraftScores, Line, List, matches, Options, passageLabel,
  studentFields, useTeacher, useTeacherClock } from './shared'
import { useTeacherSave } from './useTeacherSave'
import { attended, dailyTotals, recentEvaluations, reportCounts, reportTask } from './workspace'
import { digits, validDate } from './validation'
import { VerseMarks } from './VerseMarks'
import { LessonRow } from './lessons'

export function ReportRow({ report }: { report: Evaluation }) {
  const { t, go, scope, name, memberName, when, title } = useTeacher()
  const lesson = scope.lessonById.get(report.lessonId)!
  const student = scope.studentById.get(report.studentId)!
  return <Line>
    <Row wrap>
      <Stack gap={2} style={grow}>
        <Txt weight="bold">{name(student)}</Txt>
        <Detail>{student.code}</Detail>
        <Detail>{title(lesson) + ' · ' + when(lesson)}</Detail>
        <Detail>{attendanceNames(t)[report.attendance]}</Detail>
        <DraftProgress report={report} activity={lesson.activity} />
      </Stack>
      <Tag label={report.published ? t('منشور', 'Published') : t('مسودة', 'Draft')} tone={report.published ? 'green' : 'amber'} />
      <Button compact variant="outline" label={t('عرض التقرير', 'View report')}
        accessibilityLabel={t('عرض التقرير', 'View report') + ' · ' + memberName(lesson, student) + ' · ' + when(lesson)}
        onPress={() => go('report', { id: report.id })} />
    </Row>
  </Line>
}

export function Scores<K extends ScoreKey>({ keys, value }: { keys: readonly K[]; value: (key: K) => number | undefined }) {
  const { t } = useTeacher()
  const labels = scoreNames(t)
  return <Row wrap gap={12}>
    {keys.map(key => <Stack key={key} gap={1} style={{ ...grow, flexBasis: 110 }}>
      <Detail>{labels[key]}</Detail>
      <Txt weight="bold" size={18} color={c.forest} style={{ writingDirection: 'ltr' }}>{(value(key) ?? '—') + ' / 10'}</Txt>
    </Stack>)}
  </Row>
}

export function ReportDetails({ report }: { report: Evaluation }) {
  const { scope, go, name, t, title, when } = useTeacher()
  const lesson = scope.lessonById.get(report.lessonId)!
  const student = scope.studentById.get(report.studentId)!
  const football = lesson.activity === 'football'
  const view = lessonReport(report, lesson)
  const grade = reportGrade(view)
  const ungraded = report.published ? grade === undefined : !hasDraftScores(report, lesson.activity)
  return <Card>
    <Row wrap>
      <Stack gap={3} style={grow}>
        <Txt heading weight="bold" size={23}>{name(student)}</Txt>
        <Detail>{student.code}</Detail>
        <Detail>{title(lesson) + ' · ' + when(lesson)}</Detail>
        <Txt weight="medium">{attendanceNames(t)[report.attendance]}</Txt>
        <DraftProgress report={report} activity={lesson.activity} />
      </Stack>
      <Tag label={report.published ? t('منشور', 'Published') : t('مسودة', 'Draft')} tone={report.published ? 'green' : 'amber'} />
    </Row>
    {grade !== undefined && <Row wrap gap={8}>
      <Txt weight="bold" color={c.forest} size={22}>{scorePrecision(grade, !!view.quran || view.schoolPercent !== undefined) + '%'}</Txt>
      <Detail>{view.schoolPercent !== undefined ? t('نسبة الأكاديمية المسجّلة', 'Recorded academy percentage') :
        football ? t('تقييم التمرين', 'Training score') : t('تقييم الحلقة', 'Lesson grade')}</Detail>
    </Row>}
    {attended(report.attendance) && (ungraded ?
      <Detail>{football ? t('لا توجد درجات لهذا التمرين.', 'No scores for this training session.') :
        t('لم تُعتمد الدرجات بعد.', 'Scores have not been confirmed.')}</Detail> : football ?
      <Scores keys={footballKeys} value={key => report.football?.[key]} /> :
      report.quran ? <Scores keys={detailedKeys} value={key => report.quran?.[key]} /> :
      <Scores keys={quranKeys} value={key => report.published || report[key] > 0 ? report[key] : undefined} />)}
    {!football && report.work && <Line>
      {workKeys.map(key => report.work?.[key] && <Stack key={key} gap={2}>
        <Txt weight="medium">{workNames(t)[key]}</Txt><Txt natural>{report.work[key]}</Txt>
      </Stack>)}
    </Line>}
    {!football && !!report.marks?.length && <Line><VerseMarks marks={report.marks} /></Line>}
    {!football && (report.assignment || report.review) && <Line>
      {(['assignment', 'review'] as const).map(key => {
        const passage = report[key]
        if (!passage) return null
        const label = key === 'assignment' ? t('الحفظ', 'Memorization') : t('المراجعة', 'Revision')
        return <Row key={key} wrap gap={8}>
          <Txt style={grow}>{label + ' · ' + passageLabel(passage, t)}</Txt>
          {reportTask(scope, report, key) && <Button variant="outline" compact
            label={key === 'assignment' ? t('إضافة الحفظ للخطة', 'Plan memorization') : t('إضافة المراجعة للخطة', 'Plan revision')}
            onPress={() => go('report', { id: report.id, sub: 'plan-' + key })} />}
        </Row>
      })}
    </Line>}
    {!!report.notes && <Line>
      <Txt weight="medium">{football ? t('ملاحظات المدرب', 'Coach feedback') : t('ملاحظات للأسرة', 'Family notes')}</Txt>
      <Txt natural selectable>{report.notes}</Txt>
    </Line>}
    {lesson.status === 'cancelled' && <Detail>{t('أُلغيت الحصة. التقرير للقراءة فقط.', 'Lesson cancelled. This report is read-only.')}</Detail>}
    <Row wrap>
      {football && report.published && <Button variant="soft" label={t('صور التمرين', 'Training photos')}
        onPress={() => go('report', { id: report.id, sub: 'photos' })} />}
      {lesson.status !== 'cancelled' && <Button icon={FilePenLine}
        label={report.published ? t('تعديل التقييم', 'Edit evaluation') : t('إكمال التقييم', 'Finish evaluation')}
        onPress={() => go('evaluate', { id: lesson.id, sub: student.id })} />}
      <Button variant="outline" label={t('ملف الطالب', 'Student profile')} onPress={() => go('student', { id: student.id })} />
      <Button variant="outline" label={t('فتح الحصة', 'Open lesson')} onPress={() => go('lesson', { id: lesson.id })} />
    </Row>
  </Card>
}

function DailyArchive() {
  const { scope, toast, lang, t } = useTeacher()
  const { busy, save, failure, clearFailure } = useTeacherSave()
  const [date, setDate] = useState(today)
  const day = digits(date)
  const valid = validDate(day) && day <= today()
  const totals = dailyTotals(scope, day)
  const archive = scope.daily.find(w => w.date === day)
  const body = [
    t('حصص مكتملة', 'Completed lessons') + ' ' + totals.completed + '/' + totals.lessons.length,
    t('حاضر', 'Present') + ' ' + totals.present, t('متأخر', 'Late') + ' ' + totals.late,
    t('غائب', 'Absent') + ' ' + totals.absent, t('بعذر', 'Excused') + ' ' + totals.excused,
    t('لم يُسجّل', 'Unmarked') + ' ' + totals.unmarked,
    t('حضور فقط', 'Attendance only') + ' ' + totals.attendanceOnly, t('مسودات التقييم', 'Assessment drafts') + ' ' + totals.drafts, t('تقارير منشورة', 'Published') + ' ' + totals.published,
  ].join('  ·  ')
  async function storeDay() {
    if (!valid || busy || !totals.lessons.length) return
    const record = {
      id: archive?.id ?? uid('teacher-day'), staffId: scope.teacherId,
      title: t('تقرير الحلقات اليومي', 'Daily lesson report'), date: day, body, completed: true,
      createdAt: archive?.createdAt ?? new Date().toISOString(),
    }
    if (await save([{ collection: 'work', record }])) toast(t('حُفظ التقرير اليومي.', 'Daily report archived.'))
  }
  return <Stack>
    <Card>
      <Section title={t('تقرير اليوم المختار', 'Daily lesson report')} />
      <DateField disabled={busy} value={date} onChange={value => { clearFailure(); setDate(value) }} past />
      {!valid ? <NoticeBox tone="error" text={t('اختر اليوم أو تاريخًا سابقًا.', 'Choose today or a past date.')} /> :
        !totals.lessons.length ? <Detail>{t('لا توجد حصص غير ملغاة في هذا اليوم.', 'No active lessons for this day.')}</Detail> : <>
          <Txt>{body}</Txt>
          {failure && <NoticeBox tone="error" text={failure} />}
          {archive?.body === body ? <NoticeBox tone="success" text={t('التقرير محفوظ في الأرشيف.', 'This report is archived.')} /> :
            <Row wrap><Button icon={Archive} disabled={busy} onPress={storeDay}
              label={archive ? t('تحديث التقرير المحفوظ', 'Update archived report') : t('أرشفة تقرير اليوم', 'Archive daily report')} /></Row>}
          <List items={totals.lessons} render={lesson => <LessonRow key={lesson.id} lesson={lesson} showWork />} />
        </>}
    </Card>
    <Card>
      <Section title={t('أرشيف تقاريري اليومية', 'Daily report archive') + ' · ' + scope.daily.length} />
      <List items={scope.daily} render={w => <Line key={w.id}>
        <Txt weight="medium">{dayLabel(w.date, lang)}</Txt>
        <Detail>{w.body}</Detail>
      </Line>} />
      {!scope.daily.length && <Detail>{t('لم تحفظ تقريرًا يوميًا بعد.', 'No daily reports archived yet.')}</Detail>}
    </Card>
  </Stack>
}

export function Reports() {
  const { route, scope, t, go } = useTeacher()
  useTeacherClock()
  const [filter, setFilter] = useState<'all' | 'published' | 'drafts' | 'recent' | 'daily'>(() =>
    route.sub === 'daily' ? 'daily' : route.sub === 'recent' ? 'recent' : 'all')
  const [query, setQuery] = useState('')
  const reports = filter === 'recent' ? recentEvaluations(scope.evaluations, Date.now()) : scope.evaluations
  const results = reports.filter(e => {
    if (filter === 'drafts' && e.published || filter === 'published' && !e.published) return false
    const l = scope.lessonById.get(e.lessonId)!
    return matches(query, ...studentFields(scope.studentById.get(e.studentId)!), l.title, l.titleEn, l.date)
  })
  const counts = reportCounts(scope, results)
  return <Stack>
    <Options selected={filter} onChange={setFilter} labels={{
      all: t('الكل', 'All'), drafts: t('المسودات', 'Drafts'), published: t('المنشورة', 'Published'),
      recent: t('آخر 24 ساعة', 'Last 24 hours'), daily: t('الأرشيف اليومي', 'Daily archive'),
    }} />
    {filter === 'daily' ? <DailyArchive /> : <Card>
      <Field label={t('ابحث عن طالب أو حصة أو تاريخ', 'Search students, lessons or dates')}
        value={query} onChangeText={setQuery} returnKeyType="search"
        onSubmitEditing={() => { if (normalize(query) && results.length === 1) go('report', { id: results[0].id }) }} />
      {!!query.trim() && <Row wrap>
        <Button compact variant="text" label={t('مسح البحث', 'Clear search')} onPress={() => setQuery('')} />
        {results.length > 1 && <Detail>{t('راجع كود الطالب وموعد الحصة.', 'Check the student code and lesson time.')}</Detail>}
      </Row>}
      {filter === 'recent' && <Detail>{t('سُجّلت خلال آخر 24 ساعة', 'Created in the last 24 hours')}</Detail>}
      <Detail>{[
        filter !== 'drafts' && t('تقارير منشورة', 'Published reports') + ' · ' + counts.published,
        filter !== 'published' && t('مسودات التقييم', 'Assessment drafts') + ' · ' + counts.drafts,
        filter !== 'published' && t('حضور فقط', 'Attendance only') + ' · ' + counts.attendanceOnly,
      ].filter(Boolean).join('   |   ')}</Detail>
      <List items={results} render={report => <ReportRow key={report.id} report={report} />} />
      {!results.length && <Empty title={t('لا توجد تقارير مطابقة', 'No matching reports')}
        detail={query.trim() ? t('امسح البحث أو جرّب كود الطالب.', 'Clear the search or try the student code.') :
          t('اختر الكل أو ابدأ التقييم من الحصة.', 'Choose All or start an evaluation from a lesson.')} />}
    </Card>}
  </Stack>
}
