import React, { useRef, useState, type ReactNode } from 'react'
import { pendingAcknowledgements } from '../community/model'
import { clockAt, fullDate, normalize, timeLabel } from '../core/time'
import type { Entry, Lang, Person, ScreenProps, T } from '../core/types'
import { Button, Card, Choice, Empty, Field, NoticeBox, Row, Section, Stack, Txt, c } from '../ui'
import {
  birthDate, cancelReview, confirmReview, isOpen, maxMessage, openings, pendingRequirements,
  progress, requestReview, topics, type Topic,
} from './model'

const title = (t: T, topic: string) => topic === 'birthDate'
  ? t('تاريخ الميلاد', 'Date of birth') : t('المواعيد المتاحة', 'Weekly availability')
const personName = (lang: Lang, p: Person) => lang === 'en' && p.nameEn ? p.nameEn : p.name
const flexible = { flexGrow: 1, flexShrink: 1, flexBasis: 170 }
const accent = '#822451'
const weekday = (t: T, day: string) => [
  t('الأحد', 'Sunday'), t('الإثنين', 'Monday'), t('الثلاثاء', 'Tuesday'), t('الأربعاء', 'Wednesday'),
  t('الخميس', 'Thursday'), t('الجمعة', 'Friday'), t('السبت', 'Saturday'),
][Number(day)]

function stamp(lang: Lang, instant: string) {
  const { date, time } = clockAt(new Date(instant))
  return fullDate(date, lang) + ' · ' + timeLabel(time, lang)
}

function useCommit(p: ScreenProps) {
  const pending = useRef(false)
  const [failed, setFailed] = useState(false)
  async function commit(entry: Entry, success: string) {
    if (pending.current || p.busy) return false
    pending.current = true
    setFailed(false)
    try {
      if (await p.save([{ collection: 'entries', record: entry }])) {
        p.toast(success)
        return true
      }
    } catch {
      // The session may also show a more specific conflict or connection error.
    } finally { pending.current = false }
    setFailed(true)
    return false
  }
  const error = failed && <NoticeBox tone="error" text={p.t(
    'لم يُحفظ التغيير. راجع آخر تحديث وحاول مرة أخرى.',
    'Change not saved. Check for updates and try again.')} />
  return { commit, error }
}

type GateProps = { p: ScreenProps; children: ReactNode; refresh: () => void }

export function RequirementGate({ p, children, refresh }: GateProps) {
  const { actor, data, route, t, go } = p
  const pending = pendingRequirements(data, actor)
  // Frame owns required message routing, including the sign-out escape.
  if (!pending.length || (route.name === 'messages' && pendingAcknowledgements(data, actor).length)) {
    return <>{children}</>
  }
  if (route.name === 'settings' || route.name === 'faculty' || route.name === 'availability') {
    return <Stack>
      <Card gap={8}>
        <Txt weight="medium">{route.name === 'settings'
          ? t('ما زالت مراجعة بياناتك مطلوبة.', 'Your details still need review.')
          : t('احفظ أي تعديل هنا، ثم ارجع لتأكيد بياناتك.', 'Save any changes here, then return to confirm your details.')}</Txt>
        <Button variant="outline" disabled={p.busy} label={t('العودة إلى المراجعة', 'Back to review')} onPress={() => go('today')} />
      </Card>
      {children}
    </Stack>
  }
  return <TeacherReview key={actor.id + '/' + pending[0].id} p={p} request={pending[0]} count={pending.length} refresh={refresh} />
}

function TeacherReview({ p, request, count, refresh }: Omit<GateProps, 'children'> & { request: Entry; count: number }) {
  const { actor, t, data, go, lang, busy } = p
  const { commit, error } = useCommit(p)
  const birth = request.fields.topic === 'birthDate'
  const date = birth && birthDate(data, actor.id)
  const slots = birth ? [] : openings(data, actor.id)
  const profile = () => go('faculty', { id: actor.id, sub: 'profile' })
  const calendar = () => go('availability', { id: actor.id })
  const confirm = () => {
    const receipt = confirmReview(data, actor, request)
    if (receipt) void commit(receipt, count > 1
      ? t('تم التأكيد. راجع البند التالي.', 'Confirmed. Review the next item.')
      : t('تم تأكيد بياناتك.', 'Your details are confirmed.'))
  }
  return <Card testID="teacher-review">
    <Stack gap={4}>
      <Txt color={accent} weight="bold">{t('مطلوب قبل متابعة العمل', 'Required before continuing') +
        (count > 1 ? t(' · متبقي ', ' · Remaining ') + count : '')}</Txt>
      <Txt heading weight="bold" size={24}>{title(t, request.fields.topic)}</Txt>
      <Txt natural>{request.fields.message}</Txt>
    </Stack>
    {birth ? date ? <Txt weight="bold" size={22} color={c.forest}>{fullDate(date, lang)}</Txt> :
      <NoticeBox text={t('أدخل تاريخ ميلادك في ملف المعلم واحفظه، ثم ارجع للتأكيد.',
        'Enter and save your date of birth in your profile, then return to confirm.')} />
      : slots.length ? <Stack gap={6}>
        <Txt weight="bold">{t('مواعيدك الأسبوعية بتوقيت القاهرة', 'Your weekly times in Cairo')}</Txt>
        {slots.map(({ id, fields: f }) => <Txt key={id}>{weekday(t, f.day) + ' · ' +
          timeLabel(f.time, lang) + ' · ' + f.duration + t(' دقيقة', ' min')}</Txt>)}
        <Txt size={15}>{t('إذا لم تكن متاحًا، أوقف كل المواعيد أولًا.', 'If you have no openings, pause all times first.')}</Txt>
      </Stack> : <Txt>{t('لا توجد مواعيد أسبوعية مفتوحة الآن.', 'You have no open weekly times.')}</Txt>}
    {error}
    <Stack gap={8}>
      {(!birth || date) && <Button testID="confirm-teacher-review" disabled={busy} onPress={confirm}
        label={birth ? t('أؤكد صحة تاريخ ميلادي', 'Confirm my date of birth') :
          slots.length ? t('أؤكد صحة المواعيد', 'Confirm these weekly times') :
            t('أؤكد أنه لا توجد لدي مواعيد متاحة حاليًا', 'Confirm I have no openings right now')} />}
      <Button disabled={busy} variant={birth && !date ? 'primary' : 'outline'} onPress={birth ? profile : calendar}
        label={birth ? date ? t('تعديل تاريخ الميلاد', 'Edit date of birth') : t('إضافة تاريخ الميلاد', 'Add date of birth') :
          slots.length ? t('تعديل المواعيد أو إيقافها', 'Edit or pause times') : t('إضافة موعد', 'Add an opening')} />
    </Stack>
    <Row wrap>
      <Button compact variant="text" disabled={busy} onPress={birth ? calendar : profile}
        label={birth ? t('المواعيد المتاحة', 'Availability') : t('ملف المعلم', 'Teacher profile')} />
      <Button compact variant="text" disabled={busy} label={t('الإعدادات والخروج', 'Settings and sign out')} onPress={() => go('settings')} />
      <Button compact variant="text" disabled={busy} label={t('تحديث الصفحة', 'Check for updates')} onPress={refresh} />
    </Row>
  </Card>
}

export function RequirementsScreen(p: ScreenProps) {
  if (p.actor.role !== 'manager') return <Empty title={p.t('هذه الصفحة للإدارة فقط.', 'Managers only.')} />
  return <Manager key={p.actor.id} p={p} />
}

function Manager({ p }: { p: ScreenProps }) {
  const { t, data, busy } = p
  const requests = data.entries.filter(e => e.kind === 'teacherRequirement')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const [topic, select] = useState<Topic>(() => topics.find(key =>
    requests.some(e => e.fields.topic === key && isOpen(e))) ?? 'birthDate')
  const [drafts, setDrafts] = useState<Partial<Record<Topic, string>>>({})
  const rows = requests.filter(e => e.fields.topic === topic)
  const current = rows.find(isOpen)
  const closed = rows.filter(e => e.fields.state === 'cancelled')
  return <Stack>
    <Section title={t('تحديث بيانات المعلمين', 'Teacher updates')} />
    <Row wrap>{topics.map(key => <Choice key={key} disabled={busy} selected={topic === key} onPress={() => select(key)}
      label={title(t, key) + (requests.some(e => e.fields.topic === key && isOpen(e)) ? t(' · مطلوب', ' · Required') : '')} />)}</Row>
    {current ? <Active key={current.id} p={p} request={current} /> :
      <Compose key={topic} p={p} topic={topic} message={drafts[topic] ?? ''}
        change={message => setDrafts(prev => ({ ...prev, [topic]: message }))} />}
    {!!closed.length && <History key={'history/' + topic} p={p} rows={closed} />}
  </Stack>
}

function Compose({ p, topic, message, change }: { p: ScreenProps; topic: Topic; message: string; change: (s: string) => void }) {
  const { t, lang, data, busy } = p
  const [preview, setPreview] = useState(false)
  const { commit, error } = useCommit(p)
  const teachers = data.people.filter(person => person.active && person.role === 'teacher')
  const submit = async () => {
    if (!preview || !teachers.length || !message.trim()) return
    if (await commit(requestReview(p.actor, topic, message), t('طُلبت المراجعة من المعلمين.', 'Review requested from teachers.'))) change('')
  }
  return <Card>
    <Section title={preview ? t('مراجعة الطلب', 'Review request') : t('طلب مراجعة', 'Request a review')} />
    <Txt weight="bold" color={accent}>{title(t, topic) + ' · ' + t('كل المعلمين النشطين', 'All active teachers') + ' (' + teachers.length + ')'}</Txt>
    <Txt>{t('يتوقف العمل حتى يؤكد كل معلم بياناته. يشمل الطلب المعلمين الجدد حتى تلغيه.',
      'Each teacher must confirm before working. New teachers are included until you cancel.')}</Txt>
    {!teachers.length && <NoticeBox text={t('أضف معلمًا نشطًا أولًا.', 'Add an active teacher first.')} />}
    {preview ? <>
      <Txt natural>{message.trim()}</Txt>
      <Txt size={15}>{teachers.map(person => personName(lang, person)).join(t('، ', ', '))}</Txt>
      {error}
      <Row wrap>
        <Button disabled={busy || !teachers.length} label={t('إرسال الطلب وإلزام المعلمين', 'Send and require review')} onPress={submit} />
        <Button variant="outline" disabled={busy} label={t('العودة للتعديل', 'Back to edit')} onPress={() => setPreview(false)} />
      </Row>
    </> : <>
      <Field label={t('نص الرسالة للمعلمين', 'Message to teachers')} value={message} multiline maxLength={maxMessage}
        editable={!busy} onChangeText={change} placeholder={topic === 'birthDate'
          ? t('راجع تاريخ ميلادك وأكد صحته.', 'Check and confirm your date of birth.')
          : t('راجع مواعيدك أو أكّد عدم وجود مواعيد متاحة.', 'Check your weekly times or confirm you have no openings.')} />
      <Button label={t('معاينة الطلب', 'Preview request')} disabled={busy || !teachers.length || !message.trim()} onPress={() => setPreview(true)} />
    </>}
  </Card>
}

function Active({ p, request }: { p: ScreenProps; request: Entry }) {
  const { t, data, lang, busy } = p
  const { commit, error } = useCommit(p)
  const [confirm, setConfirm] = useState(false)
  const { waiting, people, reviews } = progress(data, request)
  return <Card>
    <Section title={t('المراجعة مطلوبة', 'Review required')} subtitle={stamp(lang, request.createdAt)} />
    <Txt natural>{request.fields.message}</Txt>
    <Txt weight="bold">{t('بانتظار التأكيد', 'Waiting') + ' ' + waiting.length + ' · ' +
      t('تم التأكيد', 'Confirmed') + ' ' + (people.length - waiting.length) + ' / ' + people.length}</Txt>
    {error}
    {confirm ? <Stack gap={8}>
      <NoticeBox text={t('سيتمكن الجميع من متابعة العمل دون هذا التأكيد. ستبقى التأكيدات السابقة محفوظة.',
        'Everyone can work without this review. Existing confirmations will be kept.')} />
      <Row wrap>
        <Button disabled={busy} label={t('تأكيد إلغاء الإلزام', 'End requirement')} onPress={() =>
          commit(cancelReview(p.actor, request), t('أُلغي الإلزام.', 'Requirement ended.'))} />
        <Button variant="outline" disabled={busy} label={t('الإبقاء على الإلزام', 'Keep requirement')} onPress={() => setConfirm(false)} />
      </Row>
    </Stack> : <Button variant="outline" disabled={busy} label={t('إلغاء الإلزام', 'Cancel requirement')} onPress={() => setConfirm(true)} />}
    <Roster p={p} people={[...waiting, ...people.filter(person => reviews.has(person.id))]} reviews={reviews} />
  </Card>
}

function Roster({ p, people, reviews }: { p: ScreenProps; people: Person[]; reviews: Map<string, Entry> }) {
  const { t, lang } = p
  const [query, setQuery] = useState('')
  const search = normalize(query)
  const filtered = search ? people.filter(person => normalize(person.name + ' ' + person.nameEn).includes(search)) : people
  return <Stack gap={8}>
    {(people.length > 6 || !!query) && <Field label={t('بحث باسم المعلم', 'Find a teacher')} value={query} onChangeText={setQuery} />}
    {!filtered.length && <Txt>{t('لا يوجد معلم مطابق.', 'No matching teacher.')}</Txt>}
    {filtered.map(person => {
      const review = reviews.get(person.id)
      const status = !review ? t('بانتظار التأكيد', 'Waiting') : review.fields.result === 'none' ?
        t('أكد عدم توفر مواعيد', 'Confirmed no openings') : review.fields.result === 'available' ?
          t('مواعيد مؤكدة · ', 'Openings confirmed · ') + review.fields.count : t('تم تأكيد الميلاد', 'Birth date confirmed')
      return <Row wrap key={person.id} style={{ borderTopWidth: 1, borderTopColor: c.line, paddingTop: 8 }}>
        <Txt weight="medium" style={flexible}>{personName(lang, person)}</Txt>
        <Stack gap={1} style={flexible}>
          <Txt color={review ? c.forest : c.amber} weight="bold">{status}</Txt>
          {review && <Txt size={14}>{stamp(lang, review.createdAt)}</Txt>}
        </Stack>
      </Row>
    })}
  </Stack>
}

function History({ p, rows }: { p: ScreenProps; rows: Entry[] }) {
  const { t, lang, data } = p
  const [selected, select] = useState('')
  const counts = new Map<string, number>()
  for (const e of data.entries) {
    if (e.kind !== 'teacherReview' || e.staffId !== e.authorId) continue
    const id = e.fields.requirementId
    counts.set(id, (counts.get(id) ?? 0) + 1)
  }
  return <Card>
    <Section title={t('طلبات سابقة', 'Past requests')} />
    {rows.map(request => {
      const expanded = selected === request.id
      const count = counts.get(request.id) ?? 0
      const reviews = expanded && progress(data, request).reviews
      return <Stack key={request.id} gap={8}>
        <Row wrap>
          <Stack style={flexible} gap={4}>
            <Txt weight="bold">{stamp(lang, request.createdAt)}</Txt>
            <Txt natural>{request.fields.message}</Txt>
            <Txt size={14}>{t('أُلغي الإلزام', 'Ended') + ' · ' + stamp(lang, request.updatedAt ?? request.createdAt)}</Txt>
          </Stack>
          <Button compact variant="outline" label={expanded ? t('إخفاء التأكيدات', 'Hide confirmations') :
            t('التأكيدات', 'Confirmations') + ' (' + count + ')'} disabled={!count}
            onPress={() => select(expanded ? '' : request.id)} />
        </Row>
        {reviews && <Roster p={p} people={data.people.filter(person => reviews.has(person.id))} reviews={reviews} />}
      </Stack>
    })}
  </Card>
}
