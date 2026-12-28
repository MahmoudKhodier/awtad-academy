import React, { useEffect, useState } from 'react'
import { CalendarPlus, Clock3, Pause, Pencil } from 'lucide-react-native'
import type { Entry, T } from '../core/types'
import { clockAt, dayLabel, digits, fullDate, plusDays, timeLabel, today } from '../core/time'
import { Button, Card, Choice, Empty, Field, NoticeBox, Row, Section, Stack, Tag, Txt, c } from '../ui'
import { calendar, conflict, fitsWindow, minutes, validSlot, validTime, weekday } from './calendar'
import { Choices, Columns, Hint, Line, flexible, name, record, useEditor, type P } from './shared'

const days = ['6', '0', '1', '2', '3', '4', '5']
function dayName(t: T, key: string) {
  return [t('الأحد', 'Sunday'), t('الإثنين', 'Monday'), t('الثلاثاء', 'Tuesday'), t('الأربعاء', 'Wednesday'),
    t('الخميس', 'Thursday'), t('الجمعة', 'Friday'), t('السبت', 'Saturday')][Number(key)]
}
const durationLabel = (t: T, duration: string) => duration + t(' دقيقة', ' min')

type AvailabilityProps = { p: P; all: boolean; select: (id: string) => void }

export function Availability(props: AvailabilityProps) {
  const { p, all } = props
  const { t, scope } = p
  const [mode, setMode] = useState(scope.office || scope.parent ? 'find' : 'edit')
  return <Stack>
    {!scope.parent && !all && <Choices value={mode} change={setMode} options={[
      ['edit', t('تحديث المواعيد المتاحة', 'Manage weekly times')], ['find', t('تقويم الأسبوع', 'Week calendar')],
    ]} />}
    {mode === 'edit' && !scope.parent && !all ? <Manage p={p} /> : <Find {...props} />}
  </Stack>
}

function TimeInput({ t, label, value, change }: { t: T; label: string; value: string; change: (s: string) => void }) {
  return <Field label={label} placeholder="18:30" value={value} onChangeText={s => change(digits(s.trim()))}
    maxLength={5} autoCorrect={false}
    error={value && !validTime(value) ? t('استخدم نظام 24 ساعة مثل 18:30.', 'Use 24-hour time, e.g. 18:30.') : undefined} />
}

function SlotEditor({ p, prior, close }: { p: P; prior?: Entry; close: () => void }) {
  const { t, lang, teacher, rows, busy } = p
  const editor = useEditor(p, 'slot/' + (prior?.id ?? 'new'), { day: weekday(today()), time: '18:00', duration: '30' }, prior)
  const { values: f, set } = editor
  const selected = f.day.split(',').filter(Boolean)
  const fields = selected.map(day => ({ day, time: f.time, duration: f.duration, active: '1' }))
  const invalid = !fields.length || fields.some(v => !validSlot(v))
  const clash = !invalid && fields.map(v => conflict(rows, teacher.id, v, prior?.id)).find(Boolean)
  const submit = async () => {
    if (invalid || clash) return
    const ok = await editor.save(fields.map(v => record(p, 'slot', v, prior)), t('حُفظت المواعيد الأسبوعية.', 'Weekly times saved.'))
    if (ok) close()
  }
  return <Stack gap={12}>
    <Txt weight="bold" size={18}>{prior ? t('تعديل الموعد الأسبوعي', 'Edit weekly time') : t('إضافة موعد أسبوعي', 'Add weekly time')}</Txt>
    <Hint>{prior ? t('اختر يومًا واحدًا.', 'Choose one weekday.') : t('يمكن اختيار أكثر من يوم للموعد نفسه.', 'Choose one or more weekdays for this time.')}</Hint>
    <Row wrap gap={6}>{days.map(day => <Choice key={day} selected={selected.includes(day)} label={dayName(t, day)}
      disabled={busy} onPress={() => set({ day: prior ? day : (selected.includes(day) ?
        selected.filter(d => d !== day) : [...selected, day]).join(',') })} />)}</Row>
    <Columns width={160}>
      <TimeInput t={t} label={t('الساعة بتوقيت القاهرة', 'Start time in Cairo')} value={f.time} change={time => set({ time })} />
      <Field label={t('المدة بالدقائق', 'Minutes')} value={f.duration} onChangeText={v => set({ duration: digits(v) })}
        maxLength={3} keyboardType="numeric" />
    </Columns>
    <Choices options={['25', '30', '45', '50', '60'].map(v => [v, durationLabel(t, v)])} value={f.duration}
      change={duration => set({ duration })} />
    {invalid && <NoticeBox tone="error" text={!selected.length ? t('اختر يومًا للموعد.', 'Choose a weekday.') :
      t('أدخل وقتًا صحيحًا ومدة من 1 إلى 720 دقيقة تنتهي بحلول منتصف الليل.', 'Enter a valid time and 1–720 minutes ending by midnight.')} />}
    {clash && <NoticeBox tone="error" text={t('يتداخل مع موعد متاح يوم ', 'Overlaps an opening on ') +
      dayName(t, clash.fields.day) + ' · ' + timeLabel(clash.fields.time, lang) + ' · ' + durationLabel(t, clash.fields.duration)} />}
    {editor.warning}
    <Row wrap>
      <Button icon={CalendarPlus} label={prior?.fields.active === '0' ? t('حفظ وإتاحة الموعد', 'Save and reopen') : t('حفظ المواعيد', 'Save weekly times')}
        disabled={busy || invalid || !!clash || editor.stale} onPress={submit} />
      {!!prior && <Button variant="text" label={t('إلغاء التعديل', 'Cancel edit')} onPress={() => { editor.reset(); close() }} />}
    </Row>
  </Stack>
}

function Manage({ p }: { p: P }) {
  const { t, lang, rows, busy } = p
  const [edit, setEdit] = useState('')
  const [confirm, setConfirm] = useState(false)
  const slots = rows.filter(e => e.kind === 'slot').sort((a, b) => a.fields.time.localeCompare(b.fields.time))
  const active = slots.filter(e => e.fields.active === '1')
  const pause = async (items: Entry[]) => {
    if (await p.commit(items.map(e => record(p, 'slot', { active: '0' }, e)), t('أُوقفت المواعيد المحددة.', 'Selected times paused.'))) {
      setConfirm(false)
    }
  }
  return <Stack>
    <Card>
      <Section title={t('المواعيد المتاحة', 'Weekly availability')}
        subtitle={t('تتكرر المواعيد أسبوعيًا بتوقيت القاهرة. تعديلها لا يغيّر الحلقات المحجوزة.', 'Times repeat weekly in Cairo time. Changes do not move booked lessons.')} />
      {!edit && <SlotEditor p={p} close={() => setEdit('')} />}
    </Card>
    <Card>
      <Section title={t('جدول الأسبوع', 'Weekly timetable')} subtitle={t('المواعيد المتاحة', 'Active times') + ' · ' + active.length} />
      {!!active.length && <Button compact icon={Pause} variant="outline" disabled={busy || !!edit}
        label={t('إيقاف كل المواعيد', 'Pause all times')} onPress={() => setConfirm(true)} />}
      {confirm && <Stack gap={8}>
        <NoticeBox text={t('ستختفي كل المواعيد المتاحة من حسابات الأسر. يمكنك إعادة إتاحتها لاحقًا.', 'All openings will be hidden from families. You can reopen them later.')} />
        <Row wrap>
          <Button variant="danger" disabled={busy || !!edit || active.length > 500} onPress={() => pause(active)}
            label={t('تأكيد الإيقاف', 'Confirm pause')} />
          <Button variant="text" label={t('إلغاء', 'Cancel')} onPress={() => setConfirm(false)} />
        </Row>
        {active.length > 500 && <Hint>{t('أوقف بعض المواعيد أولًا حتى يتبقى 500 موعد أو أقل.', 'Pause individual times first until 500 or fewer remain.')}</Hint>}
      </Stack>}
      {!slots.length && <Empty title={t('لم تضف مواعيد بعد.', 'No weekly times yet.')} />}
      {days.map(day => {
        const items = slots.filter(e => e.fields.day === day)
        if (!items.length) return null
        return <Line key={day}>
          <Txt weight="bold" color={c.forest} size={18}>{dayName(t, day)}</Txt>
          {items.map(slot => {
            const open = slot.fields.active === '1'
            if (edit === slot.id) return <SlotEditor key={slot.id} p={p} prior={slot} close={() => setEdit('')} />
            return <Row wrap key={slot.id} gap={7}>
              <Stack gap={1} style={flexible}>
                <Txt weight="medium">{timeLabel(slot.fields.time, lang)} · {durationLabel(t, slot.fields.duration)}</Txt>
                <Hint>{open ? t('متاح أسبوعيًا', 'Open weekly') : t('متوقف', 'Paused')}</Hint>
              </Stack>
              <Button compact variant="outline" icon={Pencil} disabled={busy || !!edit || confirm}
                label={open ? t('تعديل', 'Edit') : t('إعادة الإتاحة', 'Reopen')} onPress={() => setEdit(slot.id)} />
              {open && <Button compact variant="text" disabled={busy || !!edit || confirm} label={t('إيقاف', 'Pause')} onPress={() => pause([slot])} />}
            </Row>
          })}
        </Line>
      })}
    </Card>
  </Stack>
}

function Find({ p, all, select }: AvailabilityProps) {
  const { scope, t, lang, go } = p
  const [now, setNow] = useState(() => clockAt())
  useEffect(() => {
    const timer = setInterval(() => setNow(clockAt()), 30000)
    return () => clearInterval(timer)
  }, [])
  const [weeks, setWeeks] = useState(0)
  const [selected, choose] = useState<string[]>([])
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [duration, setDuration] = useState('')
  const [gender, setGender] = useState('')
  const dates = Array.from({ length: 7 }, (_, i) => plusDays(now.date, 7 * weeks + i))
  const staff = all ? scope.teachers : [p.teacher]
  const slots = (all ? scope.entries : p.rows).filter(e => e.kind === 'slot' && e.fields.active === '1' && validSlot(e.fields))
  const staffIds = new Set(slots.map(s => s.staffId))
  const missing = staff.filter(x => !staffIds.has(x.id))
  const matches = new Set(scope.entries.filter(e => e.kind === 'faculty' && e.fields.gender === gender).map(e => e.staffId))
  const invalid = (!!from && !validTime(from)) || (!!to && !validTime(to)) || (!!from && !!to && from >= to)
  const choices = [...new Set(slots.map(e => e.fields.duration))].sort((a, b) => Number(a) - Number(b))
  const filtered = slots.filter(e => (!gender || matches.has(e.staffId)) && fitsWindow(e.fields, from, to, duration))
  const days = calendar(filtered, scope.lessons, dates, now.date, now.time)
  const results = days.filter(d => !selected.length || selected.includes(weekday(d.date)))
  const count = results.flatMap(d => d.items).filter(o => o.state === 'open').length
  const reset = () => { choose([]); setDuration(''); setFrom(''); setTo(''); setGender(''); setWeeks(0) }
  return <Stack>
    <Card>
      <Section title={t('البحث عن موعد', 'Find a time')} subtitle={t('جميع المواعيد بتوقيت القاهرة.', 'All times are in Cairo.')} />
      {all && <Choices label={t('نوع المعلم', 'Teacher')} value={gender} change={setGender}
        options={[['', t('الكل', 'Any')], ['male', t('معلم', 'Male')], ['female', t('معلمة', 'Female')]]} />}
      {!!choices.length && <Choices label={t('مدة الحلقة', 'Lesson length')} value={duration} change={setDuration}
        options={[['', t('أي مدة', 'Any length')], ...choices.map(v => [v, durationLabel(t, v)] as [string, string])]} />}
      <Columns width={156}>
        <TimeInput t={t} label={t('من الساعة (اختياري)', 'From (optional)')} value={from} change={setFrom} />
        <TimeInput t={t} label={t('إلى الساعة (اختياري)', 'Until (optional)')} value={to} change={setTo} />
      </Columns>
      {validTime(from) && validTime(to) && minutes(from) >= minutes(to) &&
        <NoticeBox tone="error" text={t('اختر نهاية بعد وقت البداية.', 'Choose an end time after the start.')} />}
      <Row wrap gap={7}>
        <Button compact variant="outline" disabled={!weeks} label={t('الأسبوع السابق', 'Previous week')} onPress={() => setWeeks(weeks - 1)} />
        <Button compact variant="outline" label={t('الأسبوع التالي', 'Next week')} onPress={() => setWeeks(weeks + 1)} />
        <Button compact variant="text" label={t('إعادة الضبط', 'Reset')} onPress={reset} />
      </Row>
      <Hint>{fullDate(dates[0], lang)} — {fullDate(dates[6], lang)}</Hint>
      {!invalid && <>
        <Txt weight="medium">{t('اختر يومًا أو أكثر لعرض المواعيد', 'Choose one or more days to filter times')}</Txt>
        <Row wrap gap={6}>
          {days.map(d => {
            const day = weekday(d.date)
            const isSelected = selected.includes(day)
            return <Choice key={day} selected={isSelected}
              label={dayName(t, day) + ' · ' + d.items.filter(o => o.state === 'open').length}
              onPress={() => choose(isSelected ? selected.filter(x => x !== day) : [...selected, day])} />
          })}
        </Row>
      </>}
    </Card>
    {!invalid && <Card>
      <Section title={t('المواعيد المتاحة', 'Available times') + ' · ' + count} />
      {scope.parent && <NoticeBox text={t('هذه مواعيد أسبوعية مقترحة. حدّد تاريخ الحلقة في الطلب وانتظر تأكيد الإدارة قبل تغيير موعدك.',
        'These are suggested weekly times. Choose the date in the request and wait for office confirmation before changing your plans.')} />}
      {!count && <Empty title={t('لا يوجد موعد متاح بهذا الاختيار.', 'No openings match your selection.')}
        detail={t('جرّب أسبوعًا آخر أو غيّر شروط البحث.', 'Try another week or change the filters.')} />}
      {results.map(d => {
        const items = d.items.filter(o => o.state === 'open' || (!scope.parent && o.state === 'booked'))
        if (!items.length) return null
        return <Line key={d.date}>
          <Txt weight="bold" size={18}>{dayLabel(d.date, lang)}</Txt>
          {items.map(({ slot, state }) => {
            const teacher = staff.find(x => x.id === slot.staffId)
            const title = timeLabel(slot.fields.time, lang) + ' · ' + durationLabel(t, slot.fields.duration)
            const action = t('طلب تغيير مؤقت', 'Request temporary change')
            return <Row key={slot.id} wrap>
              <Stack gap={2} style={flexible}>
                <Txt weight="medium">{title}</Txt>
                {all && <Hint>{name(lang, teacher)}</Hint>}
              </Stack>
              {state === 'booked' ? <Tag tone="gray" label={t('محجوز', 'Booked')} /> :
                scope.parent || scope.office ? <Button compact variant="outline" label={action} icon={Clock3}
                  accessibilityLabel={[action, name(lang, teacher), dayLabel(d.date, lang), title].join(' · ')}
                  onPress={() => go('change', { sub: slot.id })} /> : <Tag label={t('متاح', 'Available')} />}
            </Row>
          })}
        </Line>
      })}
    </Card>}
    {all && !!missing.length && <Card>
      <Section title={t('معلمون بلا مواعيد متاحة', 'Teachers without weekly openings')} />
      {missing.map(person => <Row wrap key={person.id}>
        <Txt style={flexible}>{name(lang, person)}</Txt>
        <Button compact variant="outline" label={t('عرض الجدول', 'View schedule')} onPress={() => select(person.id)} />
      </Row>)}
    </Card>}
  </Stack>
}

