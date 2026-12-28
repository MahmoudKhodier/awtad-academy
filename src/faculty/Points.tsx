import React, { useState } from 'react'
import { Pencil, Plus, Save } from 'lucide-react-native'
import { digits, fullDate, plusDays, today } from '../core/time'
import type { Entry } from '../core/types'
import { Button, Card, Empty, Field, Row, Section, Stack, Txt, c } from '../ui'
import { pointSummary, pointValue, validDate } from './model'
import { Choices, Columns, Hint, Line, Month, flexible, name, record, useEditor, type P } from './shared'

const signed = (n: number) => n > 0 ? '+' + n : String(n)

export function Points({ p }: { p: P }) {
  const { t, lang, scope, teacher } = p
  const [date, setDate] = useState(today)
  const [editing, setEditing] = useState('')
  const [period, setPeriod] = useState('month')
  const month = date.slice(0, 7)
  const totals = pointSummary(scope.entries, date)
  const selected = totals.get(teacher.id)
  const rows = p.rows.filter(e => e.kind === 'points' && validDate(e.fields.date) &&
    (period === 'month' ? e.fields.date.startsWith(month) : e.fields.date === date))
    .sort((a, b) => b.fields.date.localeCompare(a.fields.date))
  const select = (value: string) => { setEditing(''); setDate(value) }
  return <Stack>
    <Card>
      <Section title={t('نقاط المعلم', 'Teacher points')} subtitle={name(lang, teacher)} />
      <Month p={p} month={month} onChange={m => select(m === today().slice(0, 7) ? today() : m + '-01')} />
      <Line>
        <Txt weight="bold">{fullDate(date, lang)}</Txt>
        <Row wrap gap={7}>
          <Button compact variant="outline" label={t('اليوم السابق', 'Previous day')} onPress={() => select(plusDays(date, -1))} />
          <Button compact variant="text" label={t('اليوم', 'Today')} disabled={date === today()} onPress={() => select(today())} />
          <Button compact variant="outline" label={t('اليوم التالي', 'Next day')} disabled={date >= today()} onPress={() => select(plusDays(date, 1))} />
        </Row>
      </Line>
      <Columns width={110}>
        <Stack gap={2}><Hint>{t('نقاط اليوم المحدد', 'Selected day')}</Hint>
          <Txt size={25} weight="bold" color={c.forest}>{signed(selected?.day ?? 0)}</Txt></Stack>
        <Stack gap={2}><Hint>{t('مجموع الشهر', 'Month total')}</Hint>
          <Txt size={25} weight="bold" color={c.forest}>{signed(selected?.month ?? 0)}</Txt></Stack>
      </Columns>
      {scope.office && !editing && <Button label={t('إضافة نقاط', 'Add points')} icon={Plus} onPress={() => setEditing('new')} />}
      {scope.office && editing === 'new' && <PointForm p={p} date={date} close={select} />}
    </Card>
    <Card>
      <Section title={t('تفاصيل النقاط', 'Points history')} />
      <Choices value={period} change={v => { setPeriod(v); setEditing('') }} options={[
        ['month', t('الشهر بالكامل', 'Whole month')], ['day', t('اليوم المحدد', 'Selected day')],
      ]} />
      {!rows.length && <Empty title={t('لا توجد نقاط لهذه الفترة.', 'No points recorded for this period.')} />}
      {rows.map(row => {
        const { fields } = row
        const value = pointValue(fields)
        return <Line key={row.id}>
          {scope.office && editing === row.id ? <PointForm p={p} date={date} prior={row} close={select} /> : <>
            <Row wrap>
              <Txt weight="bold" size={17} style={flexible}>{fields.reason || fields.item}</Txt>
              <Txt weight="bold" size={20} color={value && value < 0 ? c.amber : c.forest}>{value === undefined ? '—' : signed(value)}</Txt>
            </Row>
            <Row wrap>
              <Stack gap={2} style={flexible}>
                <Hint>{fullDate(fields.date, lang)} · {fields.count || '1'} × {fields.points}</Hint>
                {!!fields.observation && <Hint>{t('من متابعة حلقة', 'From a lesson observation')}</Hint>}
                {!!fields.note && <Txt>{fields.note}</Txt>}
              </Stack>
              {scope.office && <Button compact variant="outline" icon={Pencil} disabled={!!editing}
                label={t('تعديل النقاط', 'Edit points')} onPress={() => setEditing(row.id)} />}
            </Row>
          </>}
        </Line>
      })}
    </Card>
    {scope.office && <Card>
      <Section title={t('نقاط جميع المعلمين', 'All teachers’ points')} subtitle={fullDate(date, lang)} />
      {scope.teachers.map(person => {
        const item = totals.get(person.id)
        return <Line key={person.id}>
          <Row wrap gap={8}>
            <Txt weight="bold" style={flexible}>{name(lang, person)}</Txt>
            <Txt>{t('اليوم', 'Day')} {signed(item?.day ?? 0)} · {t('الشهر', 'Month')} {signed(item?.month ?? 0)}</Txt>
          </Row>
        </Line>
      })}
    </Card>}
  </Stack>
}

function PointForm({ p, date, prior, close }: { p: P; date: string; prior?: Entry; close: (date: string) => void }) {
  const { t } = p
  const editor = useEditor(p, 'points/' + (prior?.id ?? 'new/' + date), {
    date, reason: prior?.fields.item || '', points: '', count: '1', note: '', sign: prior?.fields.points.startsWith('-') ? '-' : '+',
  }, prior)
  const { values: f, set, input } = editor
  const negative = f.sign === '-'
  const amount = f.amount ?? f.points.replace(/^-/, '')
  const fields = { date: f.date, points: (negative ? '-' : '') + amount, count: f.count, reason: f.reason.trim(), note: f.note.trim() }
  const value = pointValue(fields)
  const dateError = !validDate(f.date) || f.date > today()
  const invalid = dateError || !fields.reason || !/^[1-9]\d{0,5}$/.test(amount) || value === undefined
  const submit = async () => {
    if (invalid) return
    if (await editor.save([record(p, 'points', fields, prior)], t('تم حفظ النقاط.', 'Points saved.'))) close(fields.date)
  }
  return <Stack gap={12}>
    <Choices value={f.sign} change={sign => set({ sign })} options={[
      ['+', t('نقاط موجبة', 'Award points')], ['-', t('نقاط سالبة', 'Deduct points')],
    ]} />
    <Columns>
      <Field label={t('اليوم', 'Date')} {...input('date')} onChangeText={s => set({ date: digits(s) })} maxLength={10}
        editable={!p.busy && !prior?.fields.observation}
        hint={prior?.fields.observation ? t('التاريخ مرتبط بمتابعة الحلقة.', 'Date set by the lesson observation.') : undefined}
        placeholder="YYYY-MM-DD" error={dateError ? t('أدخل تاريخ اليوم أو تاريخًا سابقًا.', 'Use today or a past date.') : undefined} />
      <Field label={negative ? t('سبب الخصم', 'Reason for deduction') : t('البند', 'Reason for award')} {...input('reason')}
        error={editor.dirty && !fields.reason ? t('اكتب سبب تسجيل النقاط.', 'Enter a reason for these points.') : undefined} />
    </Columns>
    <Columns width={155}>
      <Field label={t('عدد المرات', 'Count')} {...input('count')} keyboardType="numeric" maxLength={4}
        onChangeText={s => set({ count: digits(s) })} error={!/^[1-9]\d{0,3}$/.test(f.count) ? t('اكتب عددًا من 1 إلى 9999.', 'Enter 1–9999.') : undefined} />
      <Field label={t('النقاط في كل مرة', 'Points each')} {...input('points')} value={amount} keyboardType="numeric"
        onChangeText={s => set({ amount: digits(s) })} maxLength={6}
        error={amount && !/^[1-9]\d{0,5}$/.test(amount) ? t('أدخل عددًا صحيحًا موجبًا.', 'Enter a positive whole number.') : undefined} />
    </Columns>
    <Field label={t('ملاحظات (اختياري)', 'Notes (optional)')} {...input('note')} multiline />
    {!invalid && value !== undefined && <Txt weight="bold" size={19}>{t('إجمالي النقاط', 'Total points')} · {signed(value)}</Txt>}
    {editor.warning}
    <Row wrap>
      <Button icon={Save} disabled={invalid || editor.stale || p.busy || (!!prior && !editor.dirty)}
        label={negative ? t('حفظ الخصم', 'Save deduction') : t('حفظ النقاط', 'Save points')} onPress={submit} />
      <Button variant="text" label={t('إلغاء', 'Cancel')} onPress={() => { editor.reset(); close(date) }} />
    </Row>
  </Stack>
}
