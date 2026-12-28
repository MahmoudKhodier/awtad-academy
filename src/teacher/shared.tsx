import React, { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { Baby, BookOpen, School, Tent, Trophy, Video, type LucideIcon } from 'lucide-react-native'
import { getSurah, searchSurahs } from '../../packages/quran'
import type { Activity, Attendance, Evaluation, Lesson, Passage, ScreenProps, Student, T } from '../core/types'
import { lessonClock, lessonEnd, lessonStart } from '../core/lessonTime'
import { canonicalCode } from '../core/codes'
import { dayLabel, normalize, plusDays, timeLabel, today } from '../core/time'
import { Button, Choice, Field, NoticeBox, Row, Stack, Txt, c } from '../ui'
import { accents, type Accent } from '../ui/palette'
import { assessmentStarted, attendanceOptions, type Scope } from './workspace'
export { hasDraftScores } from './workspace'
import { digits, readRange, validDate, type RangeInput } from './validation'

export const TeacherContext = createContext<(ScreenProps & { scope: Scope }) | null>(null)
export function useTeacher() {
  const teacher = useContext(TeacherContext)!
  const { t, lang } = teacher
  const name = (s: Student) => t(s.name, s.nameEn || s.name)
  return {
    ...teacher,
    name,
    memberName: (lesson: Lesson, student: Student) => {
      const label = name(student)
      const ambiguous = lesson.studentIds.some(id => id !== student.id && name(teacher.scope.studentById.get(id)!) === label)
      return ambiguous ? label + ' · ' + student.code : label
    },
    title: (l: Lesson) => t(l.title, l.titleEn || l.title),
    when: (l: Lesson) => dayLabel(l.date, lang) + '  ·  ' + timeLabel(l.time, lang),
  }
}

export const grow = { flexGrow: 1, flexShrink: 1, flexBasis: 200, minWidth: 0 }
export const column = { ...grow, flexBasis: 260 }
export const top = { alignItems: 'flex-start' as const }
export function matches(query: string, ...fields: string[]) {
  const text = normalize(fields.join(' '))
  return normalize(query).split(/\s+/).every(term => text.includes(term))
}

export function studentFields(s: Student) {
  return [s.name, s.nameEn, s.code, s.level, s.branch]
}

/** Enter may choose a unique code or a single search result, never the first of several names. */
export function rosterSearch(students: Student[], query: string) {
  const code = canonicalCode(query)
  if (!normalize(query)) return { results: students, target: undefined }
  const exact: Student[] = [], other: Student[] = []
  for (const student of students) {
    if (canonicalCode(student.code) === code) exact.push(student)
    else if (matches(query, ...studentFields(student))) other.push(student)
  }
  const results = [...exact, ...other]
  return { results, target: exact.length === 1 || results.length === 1 ? results[0] : undefined }
}

export function activityNames(t: T): Record<Activity, string> {
  return { online: t('عن بُعد', 'Online'), onsite: t('حضوري', 'On site'), camp: t('معسكر', 'Camp'),
    course: t('دورة', 'Course'), nursery: t('حضانة', 'Nursery'), football: t('كرة القدم', 'Football') }
}

const activityIcons: Record<Activity, [LucideIcon, Accent]> = {
  online: [Video, 'lessons'], onsite: [School, 'people'], course: [BookOpen, 'quran'],
  camp: [Tent, 'people'], nursery: [Baby, 'people'], football: [Trophy, 'games'],
}

export function ActivityIcon({ activity, compact = false }: { activity: Activity; compact?: boolean }) {
  const [Icon, accent] = activityIcons[activity]
  const size = compact ? 28 : 36
  return <View aria-hidden accessible={false} pointerEvents="none"
    style={{ backgroundColor: accents[accent].soft, borderRadius: compact ? 9 : 12, width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
    <Icon size={compact ? 18 : 20} color={accents[accent].ink} />
  </View>
}

export function attendanceNames(t: T): Record<Attendance, string> {
  return { present: t('حاضر', 'Present'), late: t('متأخر', 'Late'), absent: t('غائب', 'Absent'),
    excused: t('بعذر', 'Excused') }
}

export const lessonBlue = '#2358B6'

/** Refresh a screen at Cairo lesson boundaries without a timer per row. */
export function useTeacherClock() {
  const [now, setNow] = useState(() => lessonClock())
  useEffect(() => {
    const timer = setTimeout(() => setNow(lessonClock()), 60_000 - Date.now() % 60_000)
    return () => clearTimeout(timer)
  }, [now])
  return now
}

export function lessonPhase(lesson: Lesson, stamp: number, t: T) {
  const start = lessonStart(lesson), end = lessonEnd(lesson)
  if (!Number.isFinite(start) || !Number.isFinite(end)) return t('راجع الموعد', 'Check time')
  if (stamp < start) return t('لم تبدأ بعد', 'Not started')
  if (stamp < end) return t('الحصة جارية', 'In progress')
  return t('انتهى وقت الحصة', 'Lesson time ended')
}

/** In the schedule, identify affected students. In a roster row their name is already visible. */
export function ExcuseNotice({ lessonId, studentId }: { lessonId: string; studentId?: string }) {
  const { scope, t, name } = useTeacher()
  const lesson = scope.lessonById.get(lessonId)
  if (!lesson) return null
  const ids = studentId === undefined ? lesson.studentIds : [studentId]
  const line = (status: 'pending' | 'approved') => {
    const students = ids.filter(id => scope.excuseStatus(lessonId, id) === status)
    if (!students.length) return null
    const names = students.slice(0, 2).map(id => name(scope.studentById.get(id)!)).join(t('، ', ', ')) +
      (students.length > 2 ? ' +' + (students.length - 2) : '')
    const pending = status === 'pending'
    const label = pending ? t('اعتذار قيد المراجعة', 'Excuse under review') : t('عذر معتمد', 'Approved excuse')
    const detail = label + ' · ' + names
    return <Txt size={14} weight="medium" color={pending ? c.amber : lessonBlue}
      accessibilityLiveRegion="polite" accessibilityLabel={detail}>
      {studentId === undefined && lesson.studentIds.length > 1 ? detail : label}
    </Txt>
  }
  return <>{line('pending')}{line('approved')}</>
}

/** Only approved or pending seats in this teacher's view count, never the family's message. */
export function FamilyExcuses({ lesson }: { lesson: Lesson }) {
  const { scope, t } = useTeacher()
  const count = lesson.studentIds.filter(id => scope.excuseStatus(lesson.id, id)).length
  if (!count) return <Txt size={14} color={c.muted} accessibilityLiveRegion="polite">
    {t('لا توجد اعتذارات مسجّلة من الأسر', 'No absences reported by families')}
  </Txt>
  return <Stack gap={2} style={{ width: '100%', backgroundColor: c.pale, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8 }}>
    <Txt weight="bold" size={15}>{t('اعتذارات الأسر', 'Family excuses') + ' · ' + count}</Txt>
    <ExcuseNotice lessonId={lesson.id} />
  </Stack>
}

export function DraftProgress({ report, activity }: { report: Evaluation; activity: Activity }) {
  const { t } = useTeacher()
  if (report.published) return null
  const started = assessmentStarted(report, activity)
  return <Txt size={14} weight="medium" color={c.amber}>
    {started ? t('تقييم قيد الإعداد', 'Assessment in progress') : t('حضور فقط', 'Attendance only')}
  </Txt>
}

export function statusNames(t: T): Record<Lesson['status'], string> {
  return { scheduled: t('مجدولة', 'Scheduled'), complete: t('مكتملة', 'Complete'), cancelled: t('ملغاة', 'Cancelled') }
}

export function passageLabel(value: Passage, t: T) {
  const s = getSurah(value.surah)
  if (!s || !readRange({ surah: value.surah, from: String(value.from), to: String(value.to) }))
    return t('راجع نطاق الآيات', 'Check ayah range')
  return t('سورة ' + s.nameAr + ' · ' + (value.from === value.to ? 'الآية ' + value.from :
    'من ' + value.from + ' إلى ' + value.to), s.nameEn + ' · ' + (value.from === value.to ?
    'Ayah ' + value.from : value.from + '–' + value.to))
}

export function Line({ children }: { children: ReactNode }) {
  return <Stack gap={8} style={{ borderTopWidth: 1, borderColor: c.line, paddingTop: 12 }}>{children}</Stack>
}

export function Detail({ children }: { children: ReactNode }) {
  return <Txt size={14} color={c.muted}>{children}</Txt>
}

export function List<T>({ items, render, step = 12 }: {
  items: T[]; render: (item: T, i: number) => ReactNode; step?: number
}) {
  const { t } = useTeacher()
  const [limit, setLimit] = useState(step)
  return <>
    {items.slice(0, limit).map(render)}
    {items.length > limit && <Button variant="outline" label={t('عرض المزيد', 'Show more') +
      ' (' + (items.length - limit) + ')'} onPress={() => setLimit(n => n + step)} />}
  </>
}

export function Options<K extends string>({ labels, selected, onChange, keys, disabled }: {
  labels: Record<K, string>; keys?: K[]; selected: K; onChange: (key: K) => void; disabled?: boolean
}) {
  return <Row wrap gap={6}>{(keys ?? Object.keys(labels) as K[]).map(key =>
    <Choice key={key} label={labels[key]} selected={key === selected} disabled={disabled} onPress={() => onChange(key)} />
  )}</Row>
}

export function AttendancePicker({ value, onChange, disabled }: {
  value?: Attendance; onChange: (attend: Attendance) => void; disabled?: boolean
}) {
  const { t } = useTeacher()
  return <Row wrap gap={8}>{[attendanceOptions.slice(0, 2), attendanceOptions.slice(2)].map(pair =>
    <Row key={pair[0]} gap={8} style={{ ...grow, flexBasis: 204 }}>
      {pair.map(key => <Choice key={key} label={attendanceNames(t)[key]} selected={value === key} disabled={disabled}
        style={{ flex: 1, minWidth: 44, paddingHorizontal: 4, minHeight: 48 }}
        onPress={() => onChange(key)} />)}
    </Row>
  )}</Row>
}

/** Preserve unfinished forms when switching between panels on the same screen. */
export function FormPanel({ active, children }: { active: boolean; children: ReactNode }) {
  const [visited, setVisited] = useState(active)
  useEffect(() => { if (active) setVisited(true) }, [active])
  if (!active && !visited) return null
  return <View style={{ display: active ? 'flex' : 'none' }}>{children}</View>
}

export function DateField({ value, onChange, past = false, disabled }: {
  value: string; onChange: (date: string) => void; past?: boolean; disabled?: boolean
}) {
  const { t, lang } = useTeacher()
  const now = today(), adjacent = plusDays(now, past ? -1 : 1)
  const valid = validDate(value)
  return <Stack gap={6}>
    <Field label={t('التاريخ', 'Date') + ' (YYYY-MM-DD)'} value={value} editable={!disabled} onChangeText={onChange}
      placeholder={now} maxLength={10} error={!valid && value.length === 10 ? t('راجع التاريخ', 'Check date') : undefined} />
    <Row gap={6} wrap>
      <Choice disabled={disabled} label={t('اليوم', 'Today')} selected={digits(value) === now} onPress={() => onChange(now)} />
      <Choice disabled={disabled} label={past ? t('أمس', 'Yesterday') : t('غدًا', 'Tomorrow')}
        selected={digits(value) === adjacent} onPress={() => onChange(adjacent)} />
      {valid && digits(value) !== now && digits(value) !== adjacent && <Detail>{dayLabel(digits(value), lang)}</Detail>}
    </Row>
  </Stack>
}

export function ChooseSurah({ value, onChange, disabled }: { value: number; onChange: (s: number) => void; disabled?: boolean }) {
  const { t } = useTeacher()
  const [search, setSearch] = useState<string | null>(null)
  const chapter = getSurah(value)
  const results = search === null ? [] : searchSurahs(search)
  const pick = (surah: number) => {
    if (disabled) return
    if (surah !== value) onChange(surah)
    setSearch(null)
  }
  return <Stack gap={10}>
    <Row wrap>
      <Stack gap={2} style={{ ...grow, flexBasis: 115 }}>
        <Txt weight="bold">{chapter ? t('سورة ' + chapter.nameAr, chapter.nameEn) : t('اختر السورة', 'Choose surah')}</Txt>
        {chapter && <Detail>{chapter.ayahCount + t(' آية', ' ayahs')}</Detail>}
      </Stack>
      <Button disabled={disabled} variant="outline" compact label={search === null ? t('تغيير السورة', 'Change surah') : t('إغلاق', 'Close')}
        onPress={() => setSearch(search === null ? '' : null)} />
    </Row>
    {search !== null && <Stack gap={8}>
      <Field label={t('اسم السورة أو رقمها', 'Surah name or number')} value={search} editable={!disabled} onChangeText={setSearch}
        returnKeyType="search" onSubmitEditing={() => { if (normalize(search) && results.length === 1) pick(results[0].id) }} />
      <Row wrap gap={6}>
        {results.length === 0 && <Detail>{t('لا توجد سورة بهذا الاسم أو الرقم.', 'No matching surah.')}</Detail>}
        <List key={search} items={results} step={8} render={s =>
          <Choice key={s.id} disabled={disabled} label={s.id + ' · ' + t(s.nameAr, s.nameEn)} selected={s.id === value}
            onPress={() => pick(s.id)} />} />
      </Row>
    </Stack>}
  </Stack>
}

export function RangeEditor({ value, onChange, disabled }: { value: RangeInput; onChange: (r: RangeInput) => void; disabled?: boolean }) {
  const { t } = useTeacher()
  const chapter = getSurah(value.surah)
  return <Stack gap={10}>
    <ChooseSurah disabled={disabled} value={value.surah} onChange={surah => onChange({ surah, from: '1', to: '1' })} />
    <Row wrap style={top}>
      <View style={{ ...grow, flexBasis: 96 }}>
        <Field label={t('من آية', 'From ayah')} value={value.from} editable={!disabled} maxLength={3} keyboardType="number-pad"
          onChangeText={from => onChange({ ...value, from })} />
      </View>
      <View style={{ ...grow, flexBasis: 96 }}>
        <Field label={t('إلى آية', 'To ayah')} value={value.to} editable={!disabled} maxLength={3} keyboardType="number-pad"
          onChangeText={to => onChange({ ...value, to })} />
      </View>
      {chapter && <Button disabled={disabled} variant="soft" compact label={t('السورة كاملة', 'Whole surah')}
        style={{ alignSelf: 'flex-end' }} onPress={() => onChange({ ...value, from: '1', to: String(chapter.ayahCount) })} />}
    </Row>
    {!readRange(value) && <NoticeBox tone="error" text={t('اختر آيات بالترتيب داخل السورة.', 'Choose an increasing range within this surah.')} />}
  </Stack>
}

export function changedMessage(t: T) {
  return t('تغيّرت البيانات أثناء التعديل. احتفظ بنسخة مما كتبت، ثم ارجع وافتح الصفحة من جديد.',
    'This record changed while you were editing. Copy your edits, then go back and reopen it.')
}

/** Keep the old form mounted for copying until the teacher explicitly discards it. */
export function ReloadForm({ message, reload, busy, confirmLabel }: {
  message: string; reload: () => void; busy: boolean; confirmLabel?: string
}) {
  const { t, data } = useTeacher()
  const [reviewed, setReviewed] = useState<{ message: string; revision: number }>()
  const confirm = reviewed?.message === message && reviewed.revision === data.revision
  return <Stack gap={8}>
    <NoticeBox tone="error" text={message} />
    <Row wrap>
      {confirm ? <>
        <Button variant="danger" disabled={busy} label={confirmLabel ?? t('تجاهل تعديلاتي وفتح آخر نسخة', 'Discard my edits and reload')}
          onPress={reload} />
        <Button variant="outline" disabled={busy} label={t('الاحتفاظ بتعديلاتي', 'Keep my edits')} onPress={() => setReviewed(undefined)} />
      </> : <Button variant="outline" disabled={busy} label={t('فتح آخر نسخة', 'Load latest version')}
        onPress={() => setReviewed({ message, revision: data.revision })} />}
    </Row>
  </Stack>
}
