import React, { useState } from 'react'
import type { Entry, ScreenProps } from '../core/types'
import { fullDate, plusDays, timeLabel } from '../core/time'
import { Button, Card, Empty, Field, NoticeBox, Row, Stack, Txt, c } from '../ui'
import { Filters, Hint, ListRow, Rows, Title, join, lessonName, matches, staffName, studentName, timestamp } from '../office/common'
import { activeOffice } from '../office/rules'
import { useClock } from '../requests/shared'
import { byPriority, changeLabel, dueDay, followLabel, followUp, participants, reviewed, visibleTo, type Follow } from './model'

type View = 'open' | 'tomorrow' | 'reviewed' | 'all'
type Kind = 'all' | 'emergency' | 'makeup'

function EventRow({ p, entry, first, day }: { p: ScreenProps; entry: Entry; first: boolean; day: string }) {
  const { t, lang, actor, data, save, toast, busy, go } = p
  const [failed, setFailed] = useState(false)
  const f = entry.fields
  const lesson = data.lessons.find(l => l.id === f.lessonId)
  const students = participants(entry)
  const names = students.map(id => studentName(p, id)).join(t('، ', ', '))
  const title = join(changeLabel(entry, t), staffName(p, entry.staffId!))
  const stamp = (date: string, time: string) => join(fullDate(date, lang), timeLabel(time, lang))
  const done = reviewed(entry)
  const due = dueDay(entry)
  const label = done ? t('إعادة للمتابعة', 'Reopen follow-up') : t('تسجيل المراجعة', 'Mark reviewed')
  const tomorrow = t('متابعة غدًا', 'Follow up tomorrow')
  const context = join(title, names, stamp(f.fromDate, f.fromTime))
  async function update(choice: Follow) {
    if (busy) return
    const updated = followUp(entry, choice, actor)
    const saved = await save([{ collection: 'entries', record: updated }])
    setFailed(!saved)
    if (saved) toast(followLabel(updated, day, t))
  }
  return <ListRow title={title} detail={names} first={first ? t('ابدأ هنا', 'Start here') : undefined}
    status={<Txt weight="medium" color={done ? c.forest : due < day ? c.amber : c.blue}>
      {join(followLabel(entry, day, t), fullDate(due, lang))}
    </Txt>}>
    <Hint>{join(t('الأصل', 'Original'), stamp(f.fromDate, f.fromTime), f.fromMinutes + t(' دقيقة', ' min'))}</Hint>
    <Txt weight="medium">{join(t('الموعد البديل', 'Replacement'), stamp(f.date, f.time), f.minutes + t(' دقيقة', ' min'))}</Txt>
    {lesson && <Hint>{join(lessonName(lang, lesson),
      lesson.status === 'cancelled' ? t('أُلغيت الحصة', 'Lesson cancelled') :
      lesson.status === 'complete' ? t('اكتملت الحصة', 'Lesson completed') : t('مجدولة', 'Scheduled'),
      (lesson.date !== f.date || lesson.time !== f.time) && join(t('الموعد الحالي', 'Current time'), stamp(lesson.date, lesson.time)))}</Hint>}
    <Txt natural>{t('السبب', 'Reason') + ' · ' + f.reason}</Txt>
    <Hint>{join(t('سُجّل', 'Recorded'), timestamp(lang, entry.createdAt),
      f.followBy && join(t('آخر متابعة', 'Last follow-up'), staffName(p, f.followBy), fullDate(f.followDate, lang)))}</Hint>
    {failed && <NoticeBox tone="error" text={t('لم تُحفظ المتابعة. راجع البيانات وأعد المحاولة.',
      'Follow-up was not saved. Check the details and retry.')} />}
    <Row wrap gap={8}>
      <Button label={label} variant={first ? 'primary' : 'outline'} disabled={busy}
        accessibilityLabel={join(label, context)} onPress={() => update(done ? 'reopen' : 'reviewed')} />
      {!done && due <= day && <Button variant="outline" label={tomorrow} disabled={busy}
        accessibilityLabel={join(tomorrow, context)} onPress={() => update('tomorrow')} />}
      {lesson && <Button variant="outline" label={t('فتح الحصة', 'Open lesson')}
        accessibilityLabel={join(t('فتح الحصة', 'Open lesson'), context)} onPress={() => go('lesson', { id: lesson.id })} />}
    </Row>
  </ListRow>
}

export function Postponements(p: ScreenProps) {
  const { actor, data, t, back } = p
  const { date: day } = useClock()
  const tomorrow = plusDays(day, 1)
  const [view, setView] = useState<View>('open')
  const [kind, setKind] = useState<Kind>('all')
  const [query, setQuery] = useState('')
  if (!activeOffice(data, actor)) return <Empty title={t('هذه الصفحة للإدارة فقط', 'Office access only')} />
  const rows = data.entries.filter(e => visibleTo(actor, e, data)).filter(e => {
    const f = e.fields
    if (kind === 'emergency' && f.emergency !== '1' || kind === 'makeup' && f.action !== 'makeup') return false
    if (!query.trim()) return true
    const teacher = data.people.find(s => s.id === e.staffId)
    const ids = participants(e)
    const students = data.students.filter(s => ids.includes(s.id))
    return matches(query, teacher?.name, teacher?.nameEn, f.fromDate, f.date, dueDay(e),
      ...students.flatMap(s => [s.name, s.nameEn, s.code]))
  })
  const open = rows.filter(e => !reviewed(e))
  const upcoming = open.filter(e => dueDay(e) === tomorrow)
  const items = (view === 'open' ? open : view === 'tomorrow' ? upcoming :
    view === 'reviewed' ? rows.filter(reviewed) : rows).sort(byPriority)
  return <Card gap={12}>
    <Title>{t('التأجيلات والتعويض', 'Postponements & makeups')}</Title>
    <Hint>{join(t('بتوقيت القاهرة', 'Cairo time'), t('متابعة متأخرة', 'Overdue'), open.filter(e => dueDay(e) < day).length)}</Hint>
    <Filters<View> value={view} onChange={setView} options={[
      ['open', join(t('للمتابعة', 'Open'), open.length)], ['tomorrow', join(t('متابعة غدًا', 'Due tomorrow'), upcoming.length)],
      ['reviewed', join(t('تمت المراجعة', 'Reviewed'), rows.length - open.length)], ['all', t('الكل', 'All')],
    ]} />
    <Filters<Kind> value={kind} onChange={setKind} options={[
      ['all', t('كل الأنواع', 'All types')], ['emergency', t('التأجيلات الاضطرارية', 'Emergencies')], ['makeup', t('التعويض', 'Makeups')],
    ]} />
    <Field label={t('ابحث بالمعلم أو الطالب أو التاريخ', 'Find a teacher, student or date')}
      placeholder="YYYY-MM-DD" value={query} onChangeText={setQuery} returnKeyType="search" />
    <Rows p={p} items={items} limit={8} empty={t('لا توجد سجلات مطابقة', 'No matching records')}
      render={(entry, i) => <EventRow p={p} entry={entry} day={day} first={!i && !reviewed(entry) && dueDay(entry) <= day} />} />
    <Row wrap><Button label={t('رجوع', 'Back')} variant="outline" onPress={back} /></Row>
  </Card>
}
