import React from 'react'
import { View } from 'react-native'
import { CalendarDays, ChevronLeft, ChevronRight, MessageCircle, Star } from 'lucide-react-native'
import { AssignedReadings } from '../community'
import type { LessonReport } from '../core/assessment'
import { fullDate, timeLabel } from '../core/time'
import type { Lesson } from '../core/types'
import { canView } from '../reminders/model'
import { Button, Card, Choice, Empty, Line, Row, Section, Split, Stack, Tile, Touch, Txt, c, useLayout } from '../ui'
import { attendance, display, lessonName, score, studentInfo, type FamilyProps } from './model'
import { canAskInstructor, instructor, monthName, reportGroups, reportMonths, reportSummary } from './studyData'
import { useFamilyView } from './useFamilyView'
import { StudyPlan } from './StudyPlan'
import { Assignments, Recitation, ReportDetail } from './StudyReport'
import { LessonHero, TrainingInfo } from './Today'
import { MissingFamilyItem } from './Access'

function FollowUp({ p, football, mixed = false, lesson }: { p: FamilyProps; football: boolean; mixed?: boolean; lesson?: Lesson }) {
  const { t, go, student } = p
  const office = !canAskInstructor(p, lesson)
  return <Card gap={5}>
    <Section title={mixed || office ? t('المتابعة', 'Follow-up') : football ? t('تواصل مع المدرب', 'Contact the coach') : t('تواصل مع المعلّم', 'Teacher feedback')} />
    <Tile icon={CalendarDays} title={mixed || office ? t('التقارير الشهرية', 'Monthly reports') : football ? t('تقارير المدرب الشهرية', 'Monthly coach reports') : t('تقارير المعلّم الشهرية', 'Monthly teacher reports')}
      onPress={() => go('quality', { sub: 'monthly' })} />
    <Line />
    {office ? <Tile accent="messages" icon={MessageCircle} title={t('اسأل الإدارة', 'Ask the office')}
      onPress={() => go('request', { sub: 'support', id: lesson?.id })} /> : <>
      <Tile accent="messages" icon={MessageCircle} title={mixed ? t('اكتب رسالة', 'Write a message') : football ? t('اسأل المدرب', 'Ask coach') : t('اسأل المعلّم', 'Ask teacher')}
        onPress={() => go('messages', { sub: 'compose', id: student.id })} />
      <Line />
      <Tile icon={Star} tint={c.cream} color={c.amber} title={mixed ? t('تقييمك', 'Give feedback') : football ? t('قيّم المدرب', 'Rate coach') : t('قيّم المعلّم', 'Rate teacher')}
        onPress={() => go('quality', { sub: 'rating' })} />
    </>}
  </Card>
}

function Summary({ rows, football }: { rows: LessonReport[]; football: boolean }) {
  const { t } = useLayout()
  const { average, attended, absent, excused, first, latest } = reportSummary(rows)
  const delta = first===undefined || latest===undefined ? undefined : Math.round((latest-first)*100)/100
  const change = delta===undefined ? '' : delta===0 ? t('التقييم ثابت','No change') : delta>0 ?
    t('تحسّن بمقدار '+delta+' نقطة','Up '+delta+(delta===1?' point':' points')) :
    t('انخفض بمقدار '+(-delta)+' نقطة','Down '+(-delta)+(delta===-1?' point':' points'))
  return <Stack gap={8} style={{ padding: 14, borderRadius: 16, backgroundColor: c.pale }}>
    {average === undefined
      ? <Txt weight="medium">{football ? t('لا توجد درجات للتمارين في هذه الفترة', 'No training scores for this period') :
        t('لا توجد درجات للحلقات في هذه الفترة', 'No lesson grades for this period')}</Txt>
      : <Row gap={12} wrap>
        <Txt size={15} weight="medium" color={c.forest}>{football ?
          t('متوسط تقييم التمارين التي حضرتها', 'Average score for training sessions attended') :
          t('متوسط تقييم الحلقات التي حضرتها', 'Average grade for lessons attended')}</Txt>
        <Txt size={24} color={c.forest} weight="bold">{average + '%'}</Txt>
      </Row>}
    {first !== undefined && latest !== undefined && delta !== undefined && <Row gap={6} style={{ alignItems: 'flex-start' }}>
      {[[football ? t('أول تقييم', 'First score') : t('أول تقييم', 'First grade'), first],
        [football ? t('آخر تقييم', 'Latest score') : t('آخر تقييم', 'Latest grade'), latest]].map(([title, value]) =>
        <Stack key={title} gap={1} style={{ flex: 1 }}>
          <Txt size={18} align="center" color={c.forest} weight="bold">{value + '%'}</Txt>
          <Txt align="center" size={14} color={c.muted}>{title}</Txt>
        </Stack>)}
      <Stack gap={1} style={{ flex: 1 }}>
        <Txt align="center" size={18} weight="bold" accessibilityLabel={change}
          color={delta>0?c.success:delta<0?c.amber:c.muted}>{'\u2066' + (delta>0?'+':'') + delta + '\u2069'}</Txt>
        <Txt align="center" size={14} color={c.muted}>{t('تغيّر النقاط','Point change')}</Txt>
      </Stack>
    </Row>}
    <Line />
    <Row gap={6} style={{ alignItems: 'flex-start' }}>
      {[[t('حضور', 'Attended'), attended], [t('غياب', 'Absent'), absent], [t('بعذر', 'Excused'), excused]].map(([title, count]) =>
        <Stack key={title} gap={1} style={{ flex: 1 }}>
          <Txt align="center" size={18} weight="bold">{count}</Txt>
          <Txt align="center" size={14} color={c.muted}>{title}</Txt>
        </Stack>)}
    </Row>
  </Stack>
}

function MonthComparison({ groups, select, size, showMore }: {
  groups: Map<string, LessonReport[]>; select: (month: string) => void; size: number; showMore: () => void
}) {
  const { t, lang } = useLayout()
  const months = [...groups].slice(0, size)
  const describe = (label: string, total: number) => label + ' ' + total
  return <Stack gap={14} testID="month-comparison">
    <Txt size={14} color={c.muted}>{t('اختر شهرًا لعرض تقاريره. لا يدخل الغياب والاعتذار في النسبة.',
      'Choose a month for its reports. Absences and excused lessons do not affect grades.')}</Txt>
    {months.map(([key, rows]) => {
      const parts = reportGroups(rows)
      const label = monthName(key, lang)
      return <Touch key={key} style={{ gap: 9, padding: 14, borderRadius: 15, backgroundColor: c.pale }}
        onPress={() => select(key)} accessibilityLabel={t('تقارير ', 'Reports for ') + label}>
        <Row wrap style={{ justifyContent: 'space-between' }}>
          <Txt heading weight="bold" size={17}>{label}</Txt>
          <Txt weight="medium" color={c.primary} size={14}>{t('التفاصيل', 'Details')}</Txt>
        </Row>
        {Array.from(parts, ([kind, list]) => {
          const { average, attended, absent, excused } = reportSummary(list)
          return <Stack key={kind} gap={6}>
            <Row wrap style={{ justifyContent: 'space-between' }}>
              <Txt weight="medium">{kind === 'football' ? t('التمارين', 'Training') : t('الحلقات', 'Lessons')}</Txt>
              <Txt weight="bold" color={c.forest}>{average === undefined ? t('بلا درجات', 'No grades') : average + '%'}</Txt>
            </Row>
            {average !== undefined && <Row gap={0} style={{ height: 8, borderRadius: 5, backgroundColor: c.line }}>
              <View style={{ height: 8, borderRadius: 5, backgroundColor: c.primary, width: (average + '%') as `${number}%` }} />
            </Row>}
            <Txt size={14} color={c.muted}>{[describe(t('حضور', 'Attended'), attended),
              describe(t('غياب', 'Absent'), absent), describe(t('بعذر', 'Excused'), excused)].join('  ·  ')}</Txt>
          </Stack>
        })}
      </Touch>
    })}
    {size < groups.size && <Button variant="outline" label={t('شهور أقدم', 'Earlier months')} onPress={showMore} />}
  </Stack>
}

function Reports(p: FamilyProps) {
  const { t, lang, student, go } = p
  const { ar, dir, width, fontScale } = useLayout()
  const small = width / Math.max(1, fontScale) < 420
  const info = studentInfo(p)
  const groups = reportMonths(info)
  const months = [...groups.keys()]
  const absent = p.route.sub === 'absent'
  const [{ selected, view, filter, limit, monthsShown }, change] = useFamilyView(p, 'reports', {
    selected: '', view: absent && months.length > 1 ? 'all' : 'month', filter: absent ? 'absent' : 'all',
    limit: 10, monthsShown: 6,
  })
  const history = view === 'all'
  const comparison = view === 'compare' && months.length > 1
  const month = groups.has(selected) ? selected : months[0]
  const index = months.indexOf(month)
  const rows = history ? info.reports : groups.get(month) ?? []
  const filters = [
    ['all', t('الكل', 'All')], ['attended', t('حضور', 'Attended')], ['absent', t('غياب', 'Absent')], ['excused', t('بعذر', 'Excused')],
  ] as const
  const matches = rows.filter(r => filter === 'all' || (filter === 'attended' ?
    r.attendance === 'present' || r.attendance === 'late' : r.attendance === filter))
  const summaries = reportGroups(rows)
  const mixed = summaries.size > 1
  const football = rows.length ? summaries.has('football') : student.activity === 'football'
  const Prev = ar ? ChevronRight : ChevronLeft, Next = ar ? ChevronLeft : ChevronRight
  const open = t('عرض التقرير', 'View report')
  function changeMonth(key: string) {
    change({ selected: key, view: 'month', filter: 'all', limit: 10 })
  }
  function changeView(next: typeof view) {
    change({ view: next, filter: 'all', limit: 10 })
  }
  return <Split at={850} ratio={1.55}>
    <Card gap={12} testID="lesson-reports">
      <Section title={display(student, lang)} subtitle={mixed ? t('تقارير الحلقات والتمارين المنشورة', 'Published lesson and training reports') :
        football ? t('تقارير التمارين المنشورة', 'Published training reports') : t('تقارير الحلقات المنشورة', 'Published lesson reports')} />
      {(student.activity === 'football' || info.reports.some(r => r.lessonActivity === 'football')) &&
        <Button variant="soft" label={t('صور التمارين', 'Training photos')} onPress={() => go('reports', { sub: 'photos' })} />}
      {!rows.length ? <Empty title={football ? t('لم ينشر المدرب أي تقرير تمرين بعد', 'No training reports published yet') :
        t('لم ينشر المعلّم أي تقرير حلقة بعد', 'No lesson reports published yet')}
        action={<Button icon={CalendarDays} label={t('عرض المواعيد', 'View schedule')} onPress={() => go('schedule')} />} /> : <>
        {months.length > 1 && <Row wrap gap={6}>
          <Choice label={t('حسب الشهر', 'By month')} selected={!comparison && !history} onPress={() => changeView('month')} />
          <Choice label={t('كل التقارير', 'All reports')} selected={history} onPress={() => changeView('all')} />
          <Choice label={t('تطور المستوى', 'Progress')} selected={comparison} onPress={() => changeView('compare')} />
        </Row>}
        {comparison ? <MonthComparison groups={groups} select={changeMonth} size={monthsShown}
          showMore={() => change({ monthsShown: monthsShown + 6 })} /> : <>
        {!history && <Stack gap={0}>
          {small && months.length > 1 && <Txt heading weight="bold" size={17} align="center">{monthName(month, lang)}</Txt>}
          <Row gap={4} style={{ justifyContent: 'space-between' }}>
          {months.length > 1 && <Button compact variant="text" label={t('الأقدم', 'Older')} icon={Prev}
            onPress={() => changeMonth(months[index + 1])} disabled={index === months.length - 1} />}
          {(!small || months.length === 1) && <Txt heading weight="bold" size={17} align="center" style={{ flex: 1 }}>{monthName(month, lang)}</Txt>}
          {months.length > 1 && <Button compact variant="text" label={t('الأحدث', 'Newer')} trailing={Next}
            onPress={() => changeMonth(months[index - 1])} disabled={index === 0} />}
          </Row>
        </Stack>}
        {Array.from(summaries, ([kind, group]) =>
          <Summary key={kind} rows={group} football={kind === 'football'} />)}
        {(filter !== 'all' || rows.some(r => r.attendance === 'absent' || r.attendance === 'excused')) && <Row wrap gap={6} style={{ alignItems: 'stretch' }}>
          {filters.map(([key, label]) => <Choice key={key} label={label} selected={key === filter}
            style={small ? { flexBasis: '46%', flexGrow: 1 } : undefined}
            onPress={() => change({ filter: key, limit: 10 })} />)}
        </Row>}
        {!matches.length && <Empty title={t('لا توجد تقارير بهذا التصنيف', 'No matching reports')} />}
        <Stack gap={2}>
          {matches.slice(0, limit).map((r, i) => {
            const lesson = info.lessonById.get(r.lessonId)!
            const when = fullDate(lesson.date, lang) + ' · ' + timeLabel(lesson.time, lang)
            const status = attendance(r, t), grade = score(r)
            const color = r.attendance === 'absent' ? c.danger : r.attendance === 'present' ? c.primary : c.amber
            return <React.Fragment key={r.id}>
              {i > 0 && <Line />}
              <Touch onPress={() => go('report', { id: r.id })} hoverStyle={{ backgroundColor: c.pale }}
                accessibilityLabel={[lesson.activity === 'football' ? t('عرض تقرير التمرين', 'View training report') : open, when, status, grade === undefined ? '' : grade + '%'].filter(Boolean).join(' · ')}
                style={{ flexDirection: dir, alignItems: 'center', paddingVertical: 12, gap: 8, borderRadius: 12 }}>
                <Stack gap={3} style={{ flex: 1 }}>
                  <Row wrap gap={6} style={{ justifyContent: 'space-between' }}>
                    <Txt weight="bold">{when}</Txt>
                    {grade !== undefined && <Txt size={18} weight="bold" color={c.forest}>{grade + '%'}</Txt>}
                  </Row>
                  <Txt size={14} color={c.muted}>{lessonName(lesson, lang) + ' · ' + instructor(lesson, info.teacherName(lesson), t)}</Txt>
                  <Row wrap gap={6} style={{ justifyContent: 'space-between' }}>
                    <Txt size={14} weight="medium" color={color}>{status}</Txt>
                    <Row gap={3}><Txt weight="bold" color={c.primary} size={14}>{open}</Txt>
                      <Next color={c.primary} size={16} /></Row>
                  </Row>
                </Stack>
              </Touch>
            </React.Fragment>
          })}
        </Stack>
        {matches.length > limit && <Button variant="outline" label={t('عرض المزيد', 'Show more')} onPress={() => change({ limit: limit + 10 })} />}
        </>}
      </>}
    </Card>
    <FollowUp p={p} football={football} mixed={mixed} lesson={rows.length ? info.lessonById.get(rows[0].lessonId) : undefined} />
  </Split>
}

export function Study(p: FamilyProps) {
  const { t, route, student } = p
  const { width } = useLayout()
  if (!canView(p, student.id)) {
    return <Empty title={t('حساب الطالب غير متاح', 'Student unavailable')} />
  }
  if (route.name === 'plan') {
    if (route.id && !p.data.plan.some(item => item.id === route.id && item.studentId === student.id)) {
      return <MissingFamilyItem p={p} page="plan" title={t('هذا الورد غير متاح للطالب الحالي', 'Reading unavailable for this student')} />
    }
    if (student.activity === 'football' && !p.data.plan.some(item => item.studentId === student.id)) {
      const next = studentInfo(p).upcoming.find(l => l.activity === 'football')
      return <Stack>
        {next ? <LessonHero p={p} lesson={next} /> : <Card><Empty title={t('لا يوجد تمرين قادم', 'No upcoming training')}
          action={<Button label={t('عرض المواعيد', 'View schedule')} onPress={() => p.go('schedule')} />} /></Card>}
        <TrainingInfo p={p} lesson={next} />
        <AssignedReadings {...p} studentId={student.id} />
      </Stack>
    }
    return <StudyPlan key={JSON.stringify([student.id, route.id])} {...p} />
  }
  if (route.name === 'reports') return <Reports key={student.id} {...p} />
  const info = studentInfo(p)
  const report = info.reports.find(r => r.id === route.id)
  if (!report) return <MissingFamilyItem p={p} page="reports" title={t('التقرير غير متاح لهذا الطالب', 'Report unavailable for this student')} />
  const lesson = info.lessonById.get(report.lessonId)!
  const splitAt = 850
  const football = lesson.activity === 'football'
  const assigned = <Assignments p={p} report={report} />
  return <Split at={splitAt} ratio={1.48}>
    <Stack>
      <ReportDetail p={p} report={report} lesson={lesson} teacher={instructor(lesson, info.teacherName(lesson), t)} />
      {(report.attendance === 'absent' || report.attendance === 'excused') &&
        <Button icon={CalendarDays} variant="soft" accent="lessons"
          label={football ? t('تفاصيل التمرين والطلبات', 'Training details and requests') : t('تفاصيل الحلقة والطلبات', 'Lesson details and requests')}
          onPress={() => p.go('lesson', { id: lesson.id })} />}
      {football && lesson.status !== 'cancelled' && (report.attendance === 'present' || report.attendance === 'late') &&
        <Button variant="soft" label={t('صور التمرين', 'Training photos')} onPress={() => p.go('reports', { id: report.id, sub: 'photos' })} />}
      <Recitation key={report.id} p={p} report={report} compact={width < splitAt} />
      {width < splitAt && assigned}
    </Stack>
    <Stack>
      {width >= splitAt && assigned}
      <FollowUp p={p} football={football} lesson={lesson} />
    </Stack>
  </Split>
}
