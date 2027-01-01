import React, { useRef, useState } from 'react'
import { BookOpen, CalendarDays, Circle, CircleCheck, ChevronLeft, ChevronRight, FileText, Gamepad2, Headphones, MessageCircle, Undo2 } from 'lucide-react-native'
import { AssignedReadings } from '../community'
import { clockAt, fullDate, plusDays, timeLabel } from '../core/time'
import { useClock } from '../requests/shared'
import type { PlanItem } from '../core/types'
import { Button, Card, Empty, Line, NoticeBox, Row, Section, Split, Stack, Txt, accents, c, useLayout } from '../ui'
import { pick } from '../ui/palette'
import { WeekProgress } from './Today'
import { display, lessonName, passageTitle, planLabel, studentInfo, verseRange, type FamilyProps } from './model'
import { canAskInstructor, familyDay, planDayLinks, readingWeeks, recentActivity, reportHomework } from './studyData'
import { Assignments } from './StudyReport'
import { useFamilyView } from './useFamilyView'

function Reading({ p, item, date, primary, children }: {
  p: FamilyProps; item: PlanItem; date: string; primary: boolean; children?: React.ReactNode
}) {
  const { lang, t, go } = p
  const { ar, width, fontScale } = useLayout()
  const { done, passage } = item
  const title = passageTitle(passage, lang)
  const range = verseRange(passage, t)
  const kind = planLabel(item.kind, t)
  const context = [familyDay(item.date, lang, date), kind, title, range].join(' · ')
  const stack = width / Math.max(1, fontScale) < 300
  const listening = item.kind === 'listen'
  const listen = t('استمع', 'Listen')
  const read = t('افتح المصحف', 'Read Quran')
  const play = t('العب', 'Play')
  const toggle = done ? t('تراجع', 'Undo') : t('تسجيل الإنجاز', 'Mark done')
  const saving = useRef(false)
  const [failed, setFailed] = useState(false)
  async function change() {
    if (p.busy || saving.current) return
    saving.current = true
    setFailed(false)
    try {
      const ok = await p.save([{ collection: 'plan', record: { ...item, done: !done } }])
      if (!ok) { setFailed(true); return }
      p.toast(done ? t('أعدنا الورد إلى خطتك', 'Reading marked unfinished') : t('أتممت هذا الورد', 'Reading completed'))
    } catch { setFailed(true) }
    finally { saving.current = false }
  }
  // Keep every action of the current reading on one line. On a phone the icon
  // sits above its label, unless enlarged text needs the room.
  const line = primary && !stack
  const cell = line && width / Math.max(1, fontScale) < 480
    ? { flexDirection: 'column', flexGrow: 1, gap: 2, paddingHorizontal: listening ? 3 : 4 } as const : undefined
  // One-word labels keep their width. The longer ones can wrap between words.
  const word = cell && { ...cell, flexShrink: 0 }
  const completion=<Button compact accent="plan" variant={done ? 'text' : 'outline'} icon={done ? Undo2 : Circle}
        label={toggle} onPress={change} disabled={p.busy}
        style={primary ? cell : !stack && { maxWidth: '46%', paddingHorizontal: 7 }}
        accessibilityLabel={(done ? t('تراجع عن الإتمام', 'Undo completion') : toggle) + ' · ' + context} />
  return <Stack gap={6} style={primary ? {
    backgroundColor: pick('#ECF7FA','#142E39'), borderRadius: 14, marginVertical: 6, marginHorizontal: -6,
    paddingVertical: 12, paddingHorizontal: 10,
    [ar ? 'borderRightWidth' : 'borderLeftWidth']: 3, borderColor: accents.plan.solid,
  } : { paddingVertical: 10 }}>
    <Row wrap gap={5} style={{ justifyContent: 'space-between' }}>
      <Txt size={primary ? 16 : 14} weight={primary ? 'bold' : 'medium'} color={primary ? accents.plan.ink : c.muted}>
        {familyDay(item.date, lang, date, true) + ' · ' + kind}
      </Txt>
      {done && <Row gap={3}><CircleCheck size={17} color={c.success} />
        <Txt size={14} color={c.success}>{t('تم الإنجاز', 'Done')}</Txt></Row>}
      {primary && !done && <Txt size={14} weight="bold" color={accents.plan.ink}>{t('ابدأ هنا', 'Start here')}</Txt>}
    </Row>
    <Row gap={8} style={stack && { flexDirection: 'column', alignItems: 'stretch' }}>
      <Stack gap={2} style={!stack && { flex: 1 }}>
        <Txt size={18} weight="bold" color={c.forest}>{title}</Txt>
        <Txt size={14} color={c.muted}>{range}</Txt>
      </Stack>
      {!primary && completion}
    </Row>
    {failed && <NoticeBox tone="error" text={t('لم يتغيّر سجل الإنجاز. حاول مرة أخرى.', 'Progress was not updated. Try again.')} />}
    {!!item.note?.trim() && <Txt natural size={15}>{item.note}</Txt>}
    <Row wrap={!line} gap={6} style={cell && { alignItems: 'stretch' }}>
      {listening && <Button compact testID={'listen-plan-' + item.id} accent="listen" variant={primary ? 'primary' : 'soft'} icon={Headphones} label={listen}
        style={word ?? (!line && width / Math.max(1,fontScale) < 375 ? { flexBasis: '100%' } : undefined)}
        accessibilityLabel={listen + ' · ' + context} onPress={() => go('learning', { id: item.id, sub: 'listen' })} />}
      <Button compact accent="quran" icon={BookOpen} label={read} variant={primary && !listening ? 'primary' : 'soft'} style={cell}
        accessibilityLabel={read + ' · ' + context} onPress={() => go('learning', { id: item.id })} />
      <Button compact icon={Gamepad2} accent="games" label={play} variant="soft" style={word}
        accessibilityLabel={play + ' · ' + context} onPress={() => go('learning', { id: item.id, sub: 'games' })} />
      {primary && completion}
    </Row>
    {children}
  </Stack>
}

function Activity({ p }: { p: FamilyProps }) {
  const { data, student, t, lang } = p
  const events = recentActivity(data.progress, student.id)
  const labels = { read: t('قراءة', 'Reading'), review: t('مراجعة', 'Review'), quiz: t('تدريب', 'Practice') }
  return <Card gap={10}>
    <Section title={t('آخر نشاط لك', 'Recent activity')} />
    {events.map((e, i) => {
      const when = clockAt(new Date(e.createdAt))
      return <React.Fragment key={e.id}>
        {i > 0 && <Line />}
        <Stack gap={3}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Txt size={14} color={c.muted}>{labels[e.type]}</Txt>
            {e.score !== undefined && <Txt color={c.primary} weight="bold">{e.score + '%'}</Txt>}
          </Row>
          <Txt weight="medium">{e.label}</Txt>
          <Txt size={14} color={c.muted}>{fullDate(when.date, lang) + ' · ' + timeLabel(when.time, lang)}</Txt>
        </Stack>
      </React.Fragment>
    })}
    {!events.length && <Txt size={15} color={c.muted}>{t('لم تُسجّل قراءة أو تدريبات بعد.', 'No reading or practice recorded yet.')}</Txt>}
  </Card>
}

export function StudyPlan(p: FamilyProps) {
  const { t, lang, go, student } = p
  const { ar, width, fontScale } = useLayout()
  const small = width / Math.max(1, fontScale) < 370
  const now = useClock()
  const { date } = now
  const info = studentInfo(p, now)
  const { plan, task } = info
  const homework = reportHomework(info)
  const { weeks, dates, initial, weekOf } = readingWeeks(plan, date)
  const linked = plan.find(item => item.id === p.route.id)
  const target = task && weekOf(task.date)
  // The rolling week boundaries move at midnight. Retain a real reading date on Back.
  const [{ day }, change] = useFamilyView(p, 'plan', { day: linked?.date ?? task?.date })
  const week = day && weekOf(day)
  const start = week && weeks.has(week) ? week : linked ? weekOf(linked.date) : target ?? initial
  const select = (week: string) => change({ day: weeks.get(week)?.[0].date })
  const index = start ? dates.indexOf(start) : -1
  const items = start ? weeks.get(start)! : []
  // Keep an explicit link pinned for Undo. Otherwise put unfinished work first,
  // using the same today, catch-up, future order as the home screen.
  const requested = linked && items.includes(linked) ? linked : undefined
  const rest = items.filter(item => item !== requested)
  const todayFirst = [...rest.filter(item => item.date === date), ...rest.filter(item => item.date !== date)]
  const rows = [...(requested ? [requested] : []), ...todayFirst.filter(item => !item.done), ...todayFirst.filter(item => item.done)]
  const first = rows.find(item => !item.done)
  const links = planDayLinks(info, rows)
  const nextWeek = !first && target !== start ? target : undefined
  const reset = initial && start !== initial && nextWeek !== initial && <Button compact variant="soft"
    label={initial === plusDays(date, -2) ? t('الأسبوع الحالي', 'This week') : t('عرض أسبوع ', 'View week of ') + fullDate(initial, lang)}
    onPress={() => select(initial)} />
  return <Split at={840} ratio={1.45}>
    <Card gap={12} testID="weekly-plan">
      <Section title={display(student, lang)} subtitle={start && fullDate(start, lang) + ' – ' + fullDate(plusDays(start, 6), lang)} />
      {dates.length > 1 && <Row wrap gap={4} style={{ justifyContent: 'space-between' }}>
        <Button compact label={t('السابق', 'Previous')} icon={ar ? ChevronRight : ChevronLeft}
          variant="text" disabled={index <= 0} onPress={() => select(dates[index - 1])} />
        {!small && reset}
        <Button compact label={t('التالي', 'Next')} trailing={ar ? ChevronLeft : ChevronRight}
          variant="text" disabled={index >= dates.length - 1} onPress={() => select(dates[index + 1])} />
      </Row>}
      {small && dates.length > 1 && reset}
      {rows.length ? <>
        <WeekProgress p={p} rows={rows} />
        {!first && <Txt weight="medium" color={c.success} accessibilityLiveRegion="polite">
          {task ? t('أتممت أوراد هذا الأسبوع', 'This week’s readings are complete') :
            t('أتممت كل أورادك. أحسنت!', 'You finished your plan. Well done!')}
        </Txt>}
        {nextWeek && <Button compact accent="plan" label={t('افتح الورد التالي', 'Go to next reading')}
          onPress={() => select(nextWeek)} />}
        <Stack gap={1}>
          {rows.map((item, i) => <React.Fragment key={item.id}>
            {i > 0 && <Line />}
            <Reading p={p} item={item} date={date} primary={item.id === first?.id}>
              {links.get(item.id)?.map(({ lesson, reportId }) => {
                const action = reportId ? t('عرض التقرير', 'View report') : t('عرض الحلقة', 'View lesson')
                const label = action + ' · ' + timeLabel(lesson.time, lang)
                return <Button key={lesson.id} compact variant="text" accent={reportId ? 'reports' : 'lessons'}
                  icon={reportId ? FileText : CalendarDays} label={label}
                  accessibilityLabel={[label, fullDate(lesson.date, lang), lessonName(lesson, lang)].join(' · ')}
                  onPress={() => reportId ? go('report', { id: reportId }) : go('lesson', { id: lesson.id })} />
              })}
            </Reading>
          </React.Fragment>)}
        </Stack>
      </> : homework ? <Stack gap={8}>
        <Txt size={14} color={c.muted}>{t('من تقرير ', 'From report · ') + fullDate(homework.lesson.date, lang)}</Txt>
        <Assignments p={p} report={homework.report} embedded />
        <Button compact variant="text" accent="reports" icon={FileText} label={t('عرض تقرير الحلقة', 'View lesson report')}
          onPress={() => go('report', { id: homework.report.id })} />
      </Stack> : <Empty title={t('لم يحدّد المعلّم وردًا بعد', 'No readings assigned yet')}
        action={<Button icon={BookOpen} label={t('افتح المصحف', 'Read Quran')} onPress={() => go('learning')} />} />}
    </Card>
    <Stack>
      <AssignedReadings {...p} studentId={p.student.id} />
      <Activity p={p} />
      {canAskInstructor(p) ?
        <Button variant="outline" accent="messages" icon={MessageCircle} label={t('اسأل المعلّم', 'Ask teacher')}
          onPress={() => go('messages', { sub: 'compose', id: student.id })} /> :
        <Button variant="outline" accent="messages" icon={MessageCircle} label={t('اسأل الإدارة', 'Ask the office')}
          onPress={() => go('request', { sub: 'support' })} />}
    </Stack>
  </Split>
}
