import React, { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Modal, ScrollView, View } from 'react-native'
import { Check, CheckCircle2, Circle, Square } from 'lucide-react-native'
import { clockAt, fullDate, normalize, timeLabel } from '../core/time'
import type { Mutation, Person, ScreenProps, Student } from '../core/types'
import { Button, Card, Choice, Empty, NoticeBox, Row, Section, Stack, Touch, Txt, c } from '../ui'
import { useModalInsets } from '../ui/modalInsets'
import { fitsBatch, type Workspace } from './model'

export const Community = createContext<(ScreenProps & { scope: Workspace }) | null>(null)
export function useCommunity() {
  const props = useContext(Community)!
  const { t, lang, data, scope } = props
  function name(s?: Student | Person) {
    return s ? t(s.name, s.nameEn || s.name) : t('غير متاح', 'Unavailable')
  }
  function studentName(s?: Student) {
    return name(s) + (s?.code ? ' · ' + s.code : '')
  }
  function person(id?: string) {
    return data.people.find(p => p.id === id)
  }
  function learner(id?: string) {
    return scope.students.find(s => s.id === id)
  }
  function date(iso: string) {
    const value = new Date(iso)
    if (!Number.isFinite(value.getTime())) return ''
    const local = clockAt(value)
    return fullDate(local.date, lang) + ' · ' + timeLabel(local.time, lang)
  }
  return { ...props, name, studentName, person, learner, date }
}

export const fill = { minWidth: 0, flex: 1 }
export const column = { minWidth: 0, flexBasis: 320, flexGrow: 1, flexShrink: 1 }
export const divider = () => ({ borderTopWidth: 1, borderColor: c.line, paddingTop: 12 })

export function matches(query: string, ...fields: (string | undefined)[]) {
  if (!query.trim()) return true
  const text = normalize(fields.join(' '))
  return normalize(query).split(' ').every(term => text.includes(term))
}

export function Meta({ children }: { children: ReactNode }) {
  return <Txt color={c.muted} size={14}>{children}</Txt>
}

export function Options<K extends string>({ labels, value, change }: {
  labels: Record<K, string>; value: K; change: (key: K) => void
}) {
  return <Row wrap gap={6}>{(Object.keys(labels) as K[]).map(key =>
    <Choice key={key} label={labels[key]} selected={key === value} onPress={() => change(key)} />
  )}</Row>
}

export function Pick({ title, detail, chosen, onPress, radio, disabled }: {
  title: string; detail?: string; chosen: boolean; onPress: () => void; radio?: boolean; disabled?: boolean
}) {
  const Icon = radio ? (chosen ? CheckCircle2 : Circle) : (chosen ? Check : Square)
  return <Touch accessibilityRole={radio ? 'radio' : 'checkbox'} accessibilityState={{ checked: chosen, disabled }}
    accessibilityLabel={[title, detail].filter(Boolean).join(' · ')}
    disabled={disabled} onPress={onPress} hoverStyle={{ borderColor: c.primary }}
    style={{
      padding: 10, borderRadius: 12, minHeight: 48, justifyContent: 'center', borderWidth: 1,
      backgroundColor: chosen ? c.mint : c.white, borderColor: chosen ? c.primary : c.line,
    }}>
    <Row><Icon size={20} color={chosen ? c.primary : c.muted} />
      <Stack gap={2} style={fill}>
        <Txt weight={chosen ? 'bold' : 'medium'} color={disabled ? c.muted : c.ink}>{title}</Txt>
        {!!detail && <Meta>{detail}</Meta>}
      </Stack>
    </Row>
  </Touch>
}

export function List<T>({ items, render, empty, step = 10 }: {
  items: T[]; render: (item: T, i: number) => ReactNode; empty?: string; step?: number
}) {
  const { t } = useCommunity()
  const [limit, setLimit] = useState(step)
  if (!items.length) return <Empty title={empty || t('لا توجد نتائج مطابقة', 'No matches')} />
  return <>
    {items.slice(0, limit).map(render)}
    {items.length > limit && <Button variant="outline" onPress={() => setLimit(n => n + step)}
      label={t('عرض المزيد', 'Show more') + ' (' + (items.length - limit) + ')'} />}
  </>
}

export function Unavailable() {
  const { t, back } = useCommunity()
  return <Stack><Empty title={t('هذا المحتوى غير متاح لهذا الحساب', 'This content is unavailable for this account')} />
    <Button label={t('رجوع', 'Go back')} onPress={back} /></Stack>
}

export function SwitchAssignmentStudent({ id }: { id: string }) {
  const { t, learner, studentName, selectStudent, scope, busy } = useCommunity()
  const child = learner(id)
  if (!scope.parent || !child) return <Unavailable />
  return <Card>
    <Section title={t('تكليف لطالب آخر في الأسرة', 'Assignment for a different child')} />
    <Button disabled={busy} label={t('متابعة باسم ', 'Continue as ') + studentName(child)} onPress={() => selectStudent(id)} />
  </Card>
}

export function useCommit(onSaved?: (active: boolean) => void) {
  const { save, busy, toast, t } = useCommunity()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const lock = useRef(false)
  const mounted = useRef(false)
  useLayoutEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  async function commit(changes: Mutation[], success: string, done?: () => void, libraryAttachment?:string) {
    if (!mounted.current || lock.current || busy || !changes.length) return
    lock.current = true
    setSaving(true)
    setError('')
    let saved = false
    try {
      saved = await save(changes,libraryAttachment)
    } catch {
      // Keep the editor and its contents available for an explicit retry.
    } finally {
      lock.current = false
      if (mounted.current) setSaving(false)
    }
    // Release the exact submitted draft even if the sender navigated away.
    if (saved) onSaved?.(mounted.current)
    // A late result must never pop the screen the user has since opened.
    if (!mounted.current) return
    if (saved) {
      toast(success)
      done?.()
    } else setError(t('لم يتم الحفظ. راجع البيانات وحاول مرة أخرى.', 'Could not save. Check the details and try again.'))
  }
  return { commit, waiting: busy || saving, error, clearError: () => setError('') }
}

/** Freeze the exact payload under review. Never rebuild a batch after a silent roster change. */
export function Review({ children, build, inputs, label, submit, success, disabled, beforeOpen, onSaved }: {
  beforeOpen?: () => void
  onSaved?: (active: boolean) => void
  inputs: readonly unknown[]
  children: ReactNode; build: () => Mutation[]; label: string; submit: string; success: string; disabled: boolean
}) {
  const { t, data, actor, demo, back } = useCommunity()
  const safe = useModalInsets()
  const { commit, waiting, error, clearError } = useCommit(onSaved)
  const [review, setReview] = useState<{ revision: number; inputs: readonly unknown[]; changes: Mutation[]; fits: boolean }>()
  const current = [actor.id, actor.role, actor.name, actor.branchScope, ...inputs]
  const stale = !!review && (disabled || data.revision !== review.revision || !review.changes.length ||
    current.length !== review.inputs.length || current.some((value, i) => value !== review.inputs[i]))
  const ready = useRef<typeof review>(undefined)
  useLayoutEffect(() => {
    ready.current = !waiting && !stale && review?.fits ? review : undefined
    return () => { ready.current = undefined }
  }, [waiting, stale, review])
  function open() {
    if (disabled || waiting) return
    beforeOpen?.()
    clearError()
    const changes = build()
    setReview({ revision: data.revision, inputs: current, changes, fits: fitsBatch(changes, data.revision) })
  }
  const close = () => { if (!waiting) { ready.current = undefined; setReview(undefined) } }
  function send() {
    if (!review || ready.current !== review) return
    return commit(review.changes, success, () => {
      ready.current = undefined
      setReview(undefined)
      back()
    })
  }
  return <>
    <Button label={label} disabled={disabled || waiting} onPress={open} />
    {!!review && <Modal transparent visible statusBarTranslucent navigationBarTranslucent animationType="fade" onRequestClose={close}>
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: 'rgba(8,33,29,0.55)',
        paddingTop: safe.top + 12, paddingBottom: safe.bottom + 12,
        paddingLeft: safe.left + 12, paddingRight: safe.right + 12, }}>
        <Stack gap={14} style={{ backgroundColor: c.white, padding: 16, width: '100%', maxWidth: 660, maxHeight: '90%', borderRadius: 18 }}>
          <Txt heading size={20} weight="bold">{label}</Txt>
          <ScrollView style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled">
            <Stack gap={12}>
              {stale ? <NoticeBox tone="error" text={t('تغيّرت البيانات. ارجع وراجع اختياراتك.', 'Details changed. Go back and check your selection.')} /> : children}
              {!review.fits && <NoticeBox tone="error" text={t('الحجم الإجمالي كبير. اختر عددًا أقل في كل مرة.', 'This batch is too large. Select fewer items at a time.')} />}
              {demo && <NoticeBox text={t('تجربة محلية فقط. لن يتلقى أحد رسالة حقيقية.', 'Local demo only. Nobody will be contacted.')} />}
              {!!error && <NoticeBox text={error} tone="error" />}
            </Stack>
          </ScrollView>
          <Row wrap gap={8} style={divider()}>
            <Button label={demo ? t('حفظ في التجربة', 'Save in demo') : submit} disabled={waiting || stale || !review.fits}
              onPress={send} />
            <Button label={t('تعديل', 'Edit')} variant="outline" disabled={waiting} onPress={close} />
          </Row>
        </Stack>
      </View>
    </Modal>}
  </>
}
