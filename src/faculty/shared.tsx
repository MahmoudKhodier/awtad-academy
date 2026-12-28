import React, { createContext, useContext, useState, type ReactNode } from 'react'
import { View } from 'react-native'
import type { Entry, Lang, Lesson, Person, ScreenProps, Student, T } from '../core/types'
import { monthName as monthLabel, normalize, today, uid } from '../core/time'
import { Button, Choice, Field, NoticeBox, Row, Stack, Txt, c } from '../ui'
import { makeEntry, pickerSearch, shiftMonth, type FacultyKind, type Fields, type Scope } from './model'

export type P = ScreenProps & {
  scope: Scope
  teacher: Person
  pupils: Student[]
  rows: Entry[]
  lessons: Lesson[]
  commit: (records: Entry[], success: string) => Promise<boolean>
}

export function record(p: P, kind: FacultyKind, fields: Fields, previous?: Entry, studentId?: string) {
  return makeEntry(p.actor.id, p.teacher.id, kind, fields, uid(kind), new Date().toISOString(), studentId, previous)
}

export function name(lang: Lang, person?: Person | Student) {
  return (lang === 'en' && person?.nameEn) || person?.name || '—'
}

export { monthLabel }

export function Hint({ children }: { children: ReactNode }) {
  return <Txt size={14} color={c.muted}>{children}</Txt>
}

export const flexible = { flexBasis: 180, flexGrow: 1, flexShrink: 1, minWidth: 0 }
export function Columns({ children, width = 245 }: { children: ReactNode; width?: number }) {
  return <Row wrap gap={14} style={{ alignItems: 'flex-start' }}>
    {React.Children.toArray(children).map((child, i) =>
      <View key={i} style={{ ...flexible, flexBasis: width }}>{child}</View>)}
  </Row>
}

export function Line({ children }: { children: ReactNode }) {
  return <Stack gap={7} style={{ borderTopWidth: 1, borderTopColor: c.line, paddingTop: 12 }}>{children}</Stack>
}

export function Choices({ label, options, value, change }: {
  label?: string; options: [string, string][]; value: string; change: (key: string) => void
}) {
  return <Stack gap={6}>
    {label && <Txt weight="medium">{label}</Txt>}
    <Row wrap gap={7}>{options.map(([key, title]) =>
      <Choice key={key} label={title} selected={key === value} onPress={() => change(key)} />)}</Row>
  </Stack>
}

export function Picker({ p, label, value, items, change, all, detail }: {
  p: ScreenProps; label: string; value: string; items: (Person | Student)[]; change: (id: string) => void; all?: string; detail?: (id: string) => string
}) {
  const { t, lang } = p
  const [search, setSearch] = useState('')
  const [limit, setLimit] = useState(10)
  const { found, target } = pickerSearch(items, search)
  const searching = !!normalize(search)
  const visible = found.slice(0, limit)
  const current = items.find(s => s.id === value)
  if (!searching && current && !visible.includes(current)) visible.unshift(current)
  const choose = (id: string) => { change(id); setSearch(''); setLimit(10) }
  if (!all && !detail && items.length === 1) return <Txt weight="bold">{name(lang, items[0])}</Txt>
  return <Stack gap={7}>
    {(items.length > 6 || searching) && <Field label={items.some(s => 'code' in s) ?
      t('بحث بالاسم أو الكود', 'Search by name or code') : t('بحث بالاسم', 'Search by name')} value={search}
      onChangeText={s => { setSearch(s); setLimit(10) }} returnKeyType="search"
      onSubmitEditing={() => { if (target) choose(target.id) }} />}
    {searching && found.length > 1 && !target && <Hint>{t('اختر الاسم المطلوب من النتائج.', 'Choose a person from the results.')}</Hint>}
    <Choices label={label} value={value} change={choose} options={[
      ...(all ? [['', all] as [string, string]] : []),
      ...visible.map(s => [s.id, [name(lang, s), 'code' in s && s.code, detail?.(s.id)].filter(Boolean).join(' · ')] as [string, string]),
    ]} />
    {!found.length && <Hint>{t('لا توجد نتائج لهذا البحث.', 'No matches for this search.')}</Hint>}
    {found.length > limit && <Button compact variant="outline" label={t('عرض المزيد', 'Show more')} onPress={() => setLimit(limit + 10)} />}
  </Stack>
}

export function Month({ p, month, onChange }: { p: ScreenProps; month: string; onChange: (month: string) => void }) {
  const { t, lang } = p
  const current = today().slice(0, 7)
  return <Stack gap={6}>
    <Txt weight="bold" size={19}>{monthLabel(month, lang)}</Txt>
    <Row wrap gap={6}>
      <Button compact label={t('الشهر السابق', 'Previous month')} variant="outline" onPress={() => onChange(shiftMonth(month, -1))} />
      <Button compact label={t('هذا الشهر', 'This month')} variant="text" disabled={month === current} onPress={() => onChange(current)} />
      <Button compact label={t('الشهر التالي', 'Next month')} variant="outline" disabled={month >= current} onPress={() => onChange(shiftMonth(month, 1))} />
    </Row>
  </Stack>
}

// Keep unsaved work per record across tab, staff, month and student switches inside this screen.
// Only the fields explicitly changed by the editor are applied to a refreshed record.
type Draft = { source?: Entry; changes: Fields }
export const Drafts = createContext<Map<string, Draft> | null>(null)

export function useEditor(p: P, key: string, initial: Fields, previous?: Entry) {
  const cache = useContext(Drafts)!
  const [, redraw] = useState(0)
  const address = JSON.stringify([p.teacher.id, key])
  const draft = cache.get(address)
  const values = { ...initial, ...previous?.fields, ...draft?.changes }
  const stale = !!draft && (draft.source?.id !== previous?.id ||
    draft.source?.updatedAt !== previous?.updatedAt ||
    JSON.stringify(draft.source?.fields) !== JSON.stringify(previous?.fields))
  const update = (value?: Draft) => {
    if (value) cache.set(address, value)
    else cache.delete(address)
    redraw(n => n + 1)
  }
  const set = (changes: Fields) => {
    const last = cache.get(address)
    update({ source: last ? last.source : previous, changes: { ...last?.changes, ...changes } })
  }
  const input = (key: string) => ({
    value: values[key] ?? '', onChangeText: (s: string) => set({ [key]: s }), editable: !p.busy, maxLength: 4000,
  })
  const save = async (entries: Entry[], success: string) => {
    if (stale || !(await p.commit(entries, success))) return false
    if (cache.get(address) === draft) update()
    return true
  }
  const changes = draft?.changes
  return {
    values, set, input, save, dirty: !!draft, stale, reset: () => update(),
    warning: stale && changes && <Conflict t={p.t} changes={changes} previous={previous}
      reload={() => update()} keep={() => update({ source: previous, changes })} />,
  }
}

function Conflict({ t, changes, previous, reload, keep }: {
  t: T; changes: Fields; previous?: Entry; reload: () => void; keep: () => void
}) {
  const saved = Object.keys(changes).filter(k => previous?.fields[k] !== changes[k] && k !== 'portrait')
    .map(k => previous?.fields[k]).filter(Boolean)
  return <Stack gap={8}>
    <NoticeBox tone="error" text={t('تغيّر السجل أثناء التعديل. راجع النسخة المحفوظة قبل المتابعة.', 'This record changed during editing. Review the saved version before continuing.')} />
    {saved.map((v, i) => <Txt key={i}>{v}</Txt>)}
    <Row wrap>
      <Button variant="outline" label={t('استخدام النسخة المحفوظة', 'Load saved version')} onPress={reload} />
      <Button variant="outline" label={t('الاحتفاظ بتعديلاتي', 'Keep my edits')} onPress={keep} />
    </Row>
  </Stack>
}
