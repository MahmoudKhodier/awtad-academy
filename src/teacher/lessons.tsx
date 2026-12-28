import { seasonDescription } from '../office/season'
import React, { useState } from 'react'
import { Linking } from 'react-native'
import { Archive, BookOpen, CalendarClock, CalendarDays, CalendarPlus, ChartNoAxesCombined,
  Check, ClipboardCheck, FilePenLine, ListOrdered, Pencil, Presentation, Video } from 'lucide-react-native'
import { dayLabel, plusDays, timeLabel, today } from '../core/time'
import type { Lesson } from '../core/types'
import { lessonEnd, lessonEnded, lessonStart, lessonStarted } from '../core/lessonTime'
import { useLessonFinish } from './useLessonFinish'
import { useTeacherSave } from './useTeacherSave'
import { Button, Card, Empty, Field, NoticeBox, Row, Section, Split, Stack, Tag, Txt, c, useLayout } from '../ui'
import { ActivityIcon, activityNames, attendanceNames, Detail, ExcuseNotice, FamilyExcuses, DraftProgress, grow,
  lessonPhase, Line, List, matches, Options, statusNames, studentFields, useTeacher, useTeacherClock } from './shared'
import { pendingZoomCount } from '../integrations/clarifications'
import { Workday } from '../ui/Workday'
import { lessonWork, queue, upcomingLesson } from './workspace'
import { changeLabel, followLabel, participants, visibleTo } from '../postponements/model'
import { safeMeeting } from './validation'

const shortcut = { flex: 1, paddingHorizontal: 6 }

function NewLesson({ primary = false }: { primary?: boolean }) {
  const { go, t } = useTeacher()
  return <Button icon={CalendarPlus} accent="lessons" label={t('إضافة حصة', 'Add lesson')} onPress={() => go('createSession')}
    variant={primary ? 'primary' : 'outline'} compact={!primary} style={primary ? undefined : shortcut} />
}

function WorkLabel({ lesson, stamp, upcoming }: { lesson: Lesson; stamp: number; upcoming?: boolean }) {
  const { scope, t } = useTeacher()
  const { members, missing, published, drafts } = lessonWork(scope, lesson)
  if (lesson.status === 'cancelled') return <Tag tone="red" label={statusNames(t).cancelled} />
  const waiting = !lessonStarted(lesson, stamp)
  if (upcoming && waiting && missing.length === members.length) return null
  if (published < members.length) return <Stack gap={1}>
    {!!missing.length && <Txt size={14} color={waiting ? c.blue : c.amber} weight="medium">
      {waiting ? lessonPhase(lesson, stamp, t) : t('لم يُسجَّل حضورهم · ' + missing.length, missing.length + ' unmarked')}
    </Txt>}
    {(!missing.length || !!published || !!drafts.length) && <Txt size={14} color={c.muted}>
      {t('تقارير منشورة', 'Published') + ' · ' + published + '/' + members.length}
    </Txt>}
    {!!drafts.length && <Txt size={14} weight="medium" color={c.amber}>{t('مسودات التقييم', 'Assessment drafts') + ' · ' + drafts.length}</Txt>}
  </Stack>
  return <Txt size={14} color={c.success}>{lesson.status === 'complete' && lessonEnded(lesson, stamp) ? statusNames(t).complete : t('نُشرت التقارير', 'Reports published')}</Txt>
}

function MainAction({ lesson, home = false, compact = false }: { lesson: Lesson; home?: boolean; compact?: boolean }) {
  const { scope, t, go, memberName } = useTeacher()
  const { members, missing, pending, drafts } = lessonWork(scope, lesson)
  const id = lesson.id
  if (lesson.status === 'cancelled' || !members.length) return null
  if (missing.length) return <Button icon={ClipboardCheck} accent="lessons" label={t('تسجيل الحضور', 'Take attendance')}
    compact={compact} style={home ? { paddingHorizontal: compact ? 6 : 11, flexGrow: 1 } : undefined}
    onPress={() => go('attendance', { id })} />
  if (pending.length) {
    const target = drafts[0] ?? pending[0]
    const label = drafts.length === 1 ? t('متابعة تقييم ', 'Resume assessment · ') + memberName(lesson, target) :
      drafts.length ? t('متابعة التقييمات', 'Resume assessments') : t('تقييم الطلاب', 'Assess students')
    return <Button icon={FilePenLine} accent="reports" label={label}
      onPress={() => go('evaluate', { id, sub: target.id })} />
  }
  return <FinishLesson key={lesson.id} lesson={lesson} home={home} />
}

function FinishLesson({ lesson, home }: { lesson: Lesson; home: boolean }) {
  const { t, go, toast } = useTeacher()
  const { busy, save, failure } = useTeacherSave()
  const finish = useLessonFinish(lessonEnd(lesson))
  if (lesson.status === 'complete') return null
  return <Stack gap={4} style={{ flexShrink: 1 }}>
    <Button icon={Check} accent="lessons" label={t('إنهاء الحصة', 'Finish lesson')} disabled={busy || !finish.ready}
      onPress={async () => {
        if (busy || !finish.canFinish()) return
        if (await save([{ collection: 'lessons', record: { ...lesson, status: 'complete' } }])) {
          toast(t('اكتملت الحصة.', 'Lesson complete.'))
          if (!home) go('today')
        }
      }} />
    {!!finish.hint && <Detail>{finish.hint}</Detail>}
    {failure && <NoticeBox tone="error" text={failure} />}
  </Stack>
}

export function LessonRow({ lesson, showWork = false, grouped }: {
  lesson: Lesson; showWork?: boolean; grouped?: { stamp: number; upcoming: boolean }
}) {
  const { title, when, go, t, scope, name, lang } = useTeacher()
  const members = scope.members(lesson)
  return <Line>
    <Row wrap gap={8}>
      <Row gap={8} style={{ ...grow, flexBasis: grouped ? 136 : 195, alignItems: 'flex-start' }}>
      <ActivityIcon activity={lesson.activity} />
      <Stack gap={2} style={{ flex: 1 }}>
        <Row gap={8} wrap>
          {grouped && <Txt size={16} weight="bold" color={c.primary}>{timeLabel(lesson.time, lang).replace(' ', '\u00a0')}</Txt>}
          <Txt weight="bold">{title(lesson)}</Txt>
        </Row>
        {!grouped && <Row gap={5} wrap>
          <Detail>{dayLabel(lesson.date, lang)}</Detail>
          <Txt size={14} weight="medium" color={c.forest}>{timeLabel(lesson.time, lang).replace(' ', '\u00a0')}</Txt>
        </Row>}
        <Detail>{members.length === 1 ? name(members[0]) : t('الطلاب', 'Students') + ' · ' + members.length}</Detail>
        <ExcuseNotice lessonId={lesson.id} />
        {showWork && <WorkLabel lesson={lesson} stamp={grouped?.stamp ?? Date.now()} upcoming={grouped?.upcoming} />}
      </Stack>
      </Row>
      {!showWork && <Tag label={statusNames(t)[lesson.status]}
        tone={lesson.status === 'cancelled' ? 'red' : lesson.status === 'complete' ? 'green' : 'gray'} />}
      <Button variant="soft" accent="lessons" compact label={t('فتح الحصة', 'Open lesson')}
        accessibilityLabel={t('فتح الحصة', 'Open lesson') + ' · ' + title(lesson) + ' · ' + when(lesson)} onPress={() => go('lesson', { id: lesson.id })} />
    </Row>
  </Line>
}

function Tomorrow({ date, choices }: { date: string; choices: Lesson[] }) {
  const { t, lang, scope, go, title, name, when } = useTeacher()
  if (!choices.length) return null
  return <Card gap={10}>
    <Section title={t('حصص الغد · تأجيل مسبق', 'Tomorrow · Postpone in advance') + ' · ' + choices.length}
      subtitle={dayLabel(date, lang)} />
    <List items={choices} step={4} render={l => {
      const label = timeLabel(l.time, lang) + ' · ' + title(l)
      const roster = scope.members(l).map(name).join(t('، ', ', '))
      return <Line key={l.id}>
        <Row wrap gap={8}>
          <Stack gap={2} style={grow}>
            <Txt weight="bold" color={c.blue}>{label}</Txt>
            <Detail>{roster}</Detail>
            <ExcuseNotice lessonId={l.id} />
          </Stack>
          <Button variant="soft" accent="lessons" compact label={t('فتح الحصة', 'Open lesson')}
            accessibilityLabel={t('فتح الحصة', 'Open lesson') + ' · ' + title(l) + ' · ' + when(l)}
            onPress={() => go('lesson', { id: l.id })} />
          <Button variant="outline" compact accent="lessons" icon={CalendarClock} label={t('تأجيل الحصة', 'Postpone lesson')}
            accessibilityLabel={t('تأجيل الحصة', 'Postpone lesson') + ' · ' + label + ' · ' + roster}
            onPress={() => go('createSession', { id: l.id, sub: 'postpone' })} />
        </Row>
      </Line>
    }} />
  </Card>
}

export function Today() {
  const { t, lang, go, scope, title, name, actor, data } = useTeacher()
  const { width } = useLayout()
  const narrow = width < 365
  const questions = pendingZoomCount(data, actor)
  const { date, stamp } = useTeacherClock()
  const { todo, done, upcoming } = queue(scope, date, stamp)
  const first = todo[0]
  const remaining = todo.slice(1)
  const allUpcoming = remaining.every(l => l.status === 'scheduled' && lessonStart(l) > stamp && Number.isFinite(lessonEnd(l)))
  const members = first && scope.members(first)
  const overdue = todo.filter(l => l.date < date && lessonEnded(l, stamp)).length
  const tomorrow = plusDays(date, 1)
  const postponable = scope.lessons.filter(l => l.date === tomorrow && l.status === 'scheduled' &&
    l.studentIds.every(id => !scope.report(l.id, id)))
  return <Stack>
    {questions>0 && <Button icon={Video} accent="messages" variant="soft"
      label={t('أسئلة عن حضور زووم تحتاج ردّك','Zoom attendance questions to answer')+' · '+questions}
      onPress={()=>go('tools',{sub:'zoomReview'})}/>}
    <Split at={1120} ratio={5 / 6} gap={16}>
    {first ? <Card gap={0} style={{ padding: 0, overflow: 'hidden' }}>
      <Workday roleLabel={t('المعلّم', 'Teacher')} icon={Presentation} date={dayLabel(first.date, lang)} title={title(first)}
        info={members.slice(0, 3).map(name).join(t('، ', ', ')) + (members.length > 3 ? ' +' + (members.length - 3) : '')}>
        <Txt size={21} color="#FFE1A5" weight="bold">{timeLabel(first.time, lang).replace(' ', '\u00a0')}</Txt>
      </Workday>
      <Stack gap={10} style={{ padding: 14 }}>
        <Row wrap gap={8} style={{ justifyContent: 'space-between' }}>
          <WorkLabel lesson={first} stamp={stamp} />
          {overdue > 0 ? <Tag tone="amber" label={t('حصص متأخرة', 'Overdue lessons') + ' · ' + overdue} /> :
            <Detail>{String(first.duration) + t(' دقيقة', ' min')}</Detail>}
          <FamilyExcuses lesson={first} />
        </Row>
        <Row wrap gap={8}>
          <MainAction lesson={first} home compact={narrow} />
          <Button label={t('فتح الحصة', 'Open lesson')} compact={narrow} accent="lessons" variant="soft"
            style={{ paddingHorizontal: narrow ? 6 : 12 }} onPress={() => go('lesson', { id: first.id })} />
        </Row>
      </Stack>
    </Card> : <Card>
      <Section title={done.length ? t('اكتمل عمل اليوم', 'All caught up') : t('لا توجد حصص معلّقة', 'No lessons need attention')}
        subtitle={dayLabel(date, lang)} />
      {upcoming && !postponable.includes(upcoming) && <Stack gap={4}>
        <Detail>{t('الحصة القادمة', 'Next lesson')}</Detail>
        <LessonRow lesson={upcoming} />
      </Stack>}
      {scope.students.length ? <Row wrap><NewLesson primary /></Row> :
        <Detail>{t('سيظهر الطلاب هنا بعد إسنادهم إليك.', 'Your students will appear here when assigned.')}</Detail>}
    </Card>}
    {!!remaining.length && <Card gap={10}>
      <Row gap={8}>
        <ListOrdered size={22} color={c.primary} />
        <Txt heading weight="bold" size={20}>{t(allUpcoming ? 'الحصص القادمة' : 'بعد ذلك', 'Up next') + ' · ' + remaining.length}</Txt>
      </Row>
      <List items={remaining} render={(lesson,i) => <React.Fragment key={lesson.id}>
        {todo[i].date !== lesson.date &&
          <Txt size={14} weight="medium" color={c.muted}>{dayLabel(lesson.date,lang)}</Txt>}
        <LessonRow lesson={lesson} showWork grouped={{ stamp, upcoming: allUpcoming }} />
      </React.Fragment>} />
    </Card>}
    </Split>
    <Tomorrow date={tomorrow} choices={postponable} />
    {!!done.length && <Card>
      <Section title={t('حصص اكتملت اليوم', 'Completed today') + ' · ' + done.length} />
      <List items={done} render={lesson => <LessonRow key={lesson.id} lesson={lesson} />} />
    </Card>}
    <Row wrap gap={8} style={{ alignItems: 'stretch' }}>
      <Row gap={8} style={{ ...grow, flexBasis: 306, alignItems: 'stretch' }}>
        <Button compact style={shortcut} icon={CalendarDays} accent="lessons" label={t('جدول الحصص', 'View schedule')} variant="outline" onPress={() => go('schedule')} />
        {first && <NewLesson />}
      </Row>
      <Row gap={8} style={{ ...grow, flexBasis: 306, alignItems: 'stretch' }}>
        <Button compact style={shortcut} icon={ChartNoAxesCombined} accent="reports" label={t('تقييماتي الأخيرة', 'Recent evaluations')} variant="outline" onPress={() => go('reports', { sub: 'recent' })} />
        <Button compact style={shortcut} icon={Archive} accent="reports" label={t('أرشيف تقاريري اليومية', 'Daily archive')} variant="outline" onPress={() => go('reports', { sub: 'daily' })} />
      </Row>
    </Row>
  </Stack>
}

export function Schedule() {
  const { t, scope, go, lang } = useTeacher()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'upcoming' | 'week' | 'past' | 'cancelled' | 'all'>('upcoming')
  const [week, setWeek] = useState(0)
  const { date, stamp } = useTeacherClock()
  const start = plusDays(date, 7 * week)
  const end = plusDays(start, 6)
  const results = scope.lessons.filter(l => {
    if (filter === 'week' && (l.date < start || l.date > end)) return false
    if (filter === 'cancelled' && l.status !== 'cancelled') return false
    if (filter === 'upcoming' && !upcomingLesson(l, date, stamp)) return false
    if (filter === 'past' && (l.status === 'cancelled' || upcomingLesson(l, date, stamp))) return false
    return matches(query, l.title, l.titleEn, l.date, l.location ?? '', ...scope.members(l).flatMap(studentFields))
  })
  if (filter !== 'upcoming' && filter !== 'week') results.reverse()
  return <Card>
    <Row wrap>
      <Stack style={grow}>
        <Field label={t('ابحث عن حصة أو طالب أو تاريخ', 'Search lessons, students or dates')}
          value={query} onChangeText={setQuery} returnKeyType="search"
          onSubmitEditing={() => { if (query.trim() && results.length === 1) go('lesson', { id: results[0].id }) }} />
      </Stack>
      <NewLesson primary />
    </Row>
    <Options selected={filter} onChange={setFilter} labels={{ upcoming: t('القادمة', 'Upcoming'),
      week: t('الجدول الأسبوعي', 'Weekly schedule'), past: t('السابقة', 'Past'),
      cancelled: t('الملغاة', 'Cancelled'), all: t('الكل', 'All') }} />
    {filter === 'week' && <Stack gap={8}>
      <Txt weight="medium">{dayLabel(start, lang) + ' — ' + dayLabel(end, lang)}</Txt>
      <Row wrap>
        <Button variant="outline" compact label={t('الأسبوع السابق', 'Previous week')} onPress={() => setWeek(w => w - 1)} />
        <Button variant="outline" compact label={t('من اليوم', 'From today')} disabled={week === 0} onPress={() => setWeek(0)} />
        <Button variant="outline" compact label={t('الأسبوع التالي', 'Next week')} onPress={() => setWeek(w => w + 1)} />
      </Row>
    </Stack>}
    <Detail>{t('عدد الحصص', 'Lessons') + ' · ' + results.length + '   ·   ' + t('بتوقيت القاهرة', 'Cairo time')}</Detail>
    <List items={results} render={lesson => <LessonRow key={lesson.id} lesson={lesson} />} />
    {!results.length && <Empty title={t('لا توجد حصص هنا', 'No lessons here')}
      detail={t('جرّب عرض الكل أو غيّر كلمات البحث.', 'Choose All or change your search.')} />}
  </Card>
}

function Meeting({ lesson }: { lesson: Lesson }) {
  const { t } = useTeacher()
  const [error, setError] = useState(false)
  const links = [...new Set([lesson.meetingUrl, lesson.browserUrl].filter((url): url is string => !!url))]
  if (lesson.status === 'cancelled' || (!links.length && !lesson.meetingId)) return null
  return <Line>
    {lesson.meetingId && <Detail>{t('رقم الاجتماع', 'Meeting ID') + ' · ' + lesson.meetingId}</Detail>}
    {links.map(link => safeMeeting(link) ? <Row key={link} wrap>
      <Stack style={grow}><Txt size={14} color={c.muted} selectable>{link}</Txt></Stack>
      <Button icon={Video} variant="outline" label={link === lesson.meetingUrl ?
        t('دخول الاجتماع', 'Join meeting') : t('فتح رابط المتصفح', 'Open web link')}
        onPress={async () => {
          try { await Linking.openURL(link); setError(false) } catch { setError(true) }
        }} />
    </Row> : <NoticeBox key={link} tone="error" text={t('راجع رابط الاجتماع في تعديل الحصة.', 'Edit this lesson to check the meeting link.')} />)}
    {error && <NoticeBox tone="error" text={t('تعذّر فتح الاجتماع. راجع الرابط.', 'Could not open the meeting. Check the link.')} />}
  </Line>
}

function ChangeHistory({ id }: { id: string }) {
  const { actor, data, t, lang, go, name, scope, when } = useTeacher()
  const entries = data.entries.filter(e => e.kind === 'postponement' &&
    (e.fields.sourceId === id || e.fields.lessonId === id) && visibleTo(actor, e, data))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  if (!entries.length) return null
  return <Card gap={10}>
    <Section title={t('سجل التأجيل والتعويض', 'Postponements & makeups')}
      subtitle={t('لك وللإدارة فقط', 'Only you and the office can see this')} />
    <List items={entries} step={4} render={e => {
      const f = e.fields
      const other = scope.lessonById.get(f.sourceId === id ? f.lessonId : f.sourceId)
      const lesson = scope.lessonById.get(f.lessonId)
      return <Line key={e.id}>
        <Txt weight="bold" color={c.blue}>{changeLabel(e, t) + ' · ' + followLabel(e, today(), t)}</Txt>
        <Detail>{t('الأصل', 'Original') + ' · ' + dayLabel(f.fromDate, lang) + ' · ' + timeLabel(f.fromTime, lang)}</Detail>
        <Detail>{t('الموعد البديل', 'Replacement') + ' · ' + dayLabel(f.date, lang) + ' · ' + timeLabel(f.time, lang)}</Detail>
        {lesson && <Detail>{statusNames(t)[lesson.status] + ' · ' + when(lesson)}</Detail>}
        <Detail>{participants(e).map(s => name(scope.studentById.get(s)!)).join(t('، ', ', '))}</Detail>
        <Txt natural>{f.reason}</Txt>
        {other && other.id !== id && <Button variant="outline"
          label={f.sourceId === id ? t('فتح التعويض', 'Open makeup') : t('فتح الحصة الأصلية', 'Open original lesson')}
          onPress={() => go('lesson', { id: other.id })} />}
      </Line>
    }} />
  </Card>
}

export function LessonDetails({ lesson }: { lesson: Lesson }) {
  const { scope, title, when, name, memberName, t, go } = useTeacher()
  const { members, missing, published, drafts } = lessonWork(scope, lesson)
  const { stamp } = useTeacherClock()
  const [query, setQuery] = useState('')
  const held = members.filter(s => scope.isHeld(lesson, s.id))
  const results = members.filter(s => matches(query, ...studentFields(s)))
  const id = lesson.id
  const cancelled = lesson.status === 'cancelled'
  return <Stack>
    <Card>
      <Row wrap>
        <Stack gap={3} style={grow}>
          <Txt heading weight="bold" size={23}>{title(lesson)}</Txt>
          <Txt>{when(lesson) + ' · ' + lesson.duration + t(' دقيقة', ' min')}</Txt>
          <Detail>{[activityNames(t)[lesson.activity], lesson.location].filter(Boolean).join(' · ')}</Detail>
        </Stack>
        <Tag label={lesson.status === 'scheduled' ? lessonPhase(lesson, stamp, t) : statusNames(t)[lesson.status]}
          tone={cancelled ? 'red' : lesson.status === 'complete' ? 'green' : 'gray'} />
      </Row>
      {lesson.season && <Detail>{seasonDescription(lesson,t)}</Detail>}
      {!!lesson.note && <Txt>{lesson.note}</Txt>}
      {!cancelled && <FamilyExcuses lesson={lesson} />}
      <Row wrap gap={8}>
        <MainAction lesson={lesson} />
        {!cancelled && !missing.length && <Button icon={ClipboardCheck} variant="soft" label={t('مراجعة الحضور', 'Review attendance')}
          onPress={() => go('attendance', { id })} />}
      </Row>
      <Row wrap gap={8}>
        {!(cancelled && lesson.season) && <Button icon={Pencil} compact variant="outline" label={t('تعديل الحصة', 'Edit lesson')} onPress={() => go('createSession', { id })} />}
        {lesson.status === 'scheduled' && members.length === missing.length &&
          <Button icon={CalendarClock} compact variant="outline" label={t('تأجيل الحصة', 'Postpone lesson')} onPress={() => go('createSession', { id, sub: 'postpone' })} />}
        <Button icon={CalendarPlus} compact variant="outline" label={t('إضافة تعويض', 'Add makeup class')} onPress={() => go('createSession', { id, sub: 'makeup' })} />
      </Row>
      {held.length > 0 && <Txt color={c.amber} weight="medium">{t('الرابط موقوف للغياب. راجع الإدارة قبل بدء الحلقة للطلاب الآتيين', 'Check with the office before admitting students on hold') + ' · ' + held.map(name).join(t('، ', ', '))}</Txt>}
      {held.length < members.length && <Meeting lesson={lesson} />}
    </Card>
    <ChangeHistory id={id} />
    <Card>
      <Section title={t('طلاب الحصة', 'Lesson roster') + ' · ' + members.length}
        subtitle={t('تقارير منشورة', 'Published reports') + ' · ' + published + '/' + members.length}
        action={drafts.length ? <Tag tone="amber" label={t('مسودات التقييم', 'Assessment drafts') + ' · ' + drafts.length} /> : undefined} />
      {members.length > 6 && <Field label={t('ابحث عن طالب', 'Find a student')} value={query} onChangeText={setQuery} />}
      <List items={results} render={student => {
        const report = scope.report(id, student.id)
        return <Line key={student.id}>
          <Row wrap>
            <Stack gap={2} style={grow}>
              <Txt weight="medium">{name(student)}</Txt>
              {members.length > 1 && <Detail>{student.code}</Detail>}
              <ExcuseNotice lessonId={id} studentId={student.id} />
              <Detail>{report ? attendanceNames(t)[report.attendance] + ' · ' +
                (report.published ? t('منشور', 'Published') : t('مسودة', 'Draft')) : t('لم يُسجّل الحضور', 'Attendance not recorded')}</Detail>
              {report && <DraftProgress report={report} activity={lesson.activity} />}
            </Stack>
            {!cancelled && lesson.activity !== 'football' && <Button icon={BookOpen} accent="quran" variant="text" compact label={t('المصحف والألعاب', 'Mushaf and games')}
              accessibilityLabel={t('المصحف والألعاب', 'Mushaf and games') + ' · ' + name(student)}
              onPress={() => go('learning', { id: student.id })} />}
            {lesson.activity === 'football' && report?.published && <Button variant="soft" compact
              label={t('صور التمرين', 'Training photos')} accessibilityLabel={t('صور التمرين', 'Training photos') + ' · ' + name(student)}
              onPress={() => go('report', { id: report.id, sub: 'photos' })} />}
            {report && (report.published || cancelled) ?
              <Button accent="reports" variant="soft" compact label={t('عرض التقرير', 'View report')}
                accessibilityLabel={t('عرض التقرير', 'View report') + ' · ' + memberName(lesson, student)} onPress={() => go('report', { id: report.id })} /> :
              !cancelled && (members.length > 1 || !!missing.length) && <Button accent="reports" icon={FilePenLine} variant="outline" compact label={t('إعداد تقرير الطالب', 'Prepare student report')}
                accessibilityLabel={t('إعداد تقرير الطالب', 'Prepare student report') + ' · ' + memberName(lesson, student)}
                onPress={() => go('evaluate', { id, sub: student.id })} />}
          </Row>
        </Line>
      }} />
      {!results.length && <Empty title={t('لا يوجد طلاب مطابقون', 'No matching students')} />}
    </Card>
  </Stack>
}
