import {GuardianSettings} from '../guardians'
import React, {useEffect, useRef, useState} from 'react'
import {BackHandler, Platform, View} from 'react-native'
import {
  ArrowLeft, ArrowRight, Bell, Check, CheckCheck, ChevronLeft, ChevronRight,
  ImagePlus, Mail, Trash2, Undo2, UserRound,
} from 'lucide-react-native'
import {branchName, programName} from '../catalog/content'
import {canOpen, label} from '../core/navigation'
import {fullDate, maskedEmail} from '../core/time'
import type {Student} from '../core/types'
import {Reminders} from '../reminders'
import {
  Button, Card, Choice, Empty, Line, NoticeBox, Row, Section, Split, Stack,
  Tag, Tile, Touch, Txt, c, useLayout,
} from '../ui'
import {Avatar} from './Avatar'
import {display, type FamilyProps} from './model'
import {
  familyMembers, maskedPhone, noticeTarget, photoMutation, readBatch, studentNotices,
  switchStudent, type PhotoChange,
} from './profile'
import {choosePortrait} from './profilePhoto'
import {useFamilyView} from './useFamilyView'

function Fact({title, value, latin}: {title: string; value: string; latin?: boolean}) {
  return <Row wrap gap={4} style={{justifyContent: 'space-between', columnGap: 14}}>
    <Txt color={c.muted} size={15}>{title}</Txt>
    <Txt weight="medium" style={latin && {writingDirection: 'ltr'}}>{value || '—'}</Txt>
  </Row>
}

function Guardian({p}: {p: FamilyProps}) {
  const {student, t, lang, go} = p
  return <Card gap={13}>
    <Section title={t('بيانات وليّ الأمر', 'Guardian contact')}
      subtitle={t('للتواصل بخصوص ', 'For ') + display(student, lang)}/>
    <Fact title={t('البريد الإلكتروني', 'Email')} value={maskedEmail(student.email)} latin/>
    <Fact title={t('الموبايل', 'Phone')} value={maskedPhone(student.phone)} latin/>
    <Line/>
    <Tile icon={Mail} title={t('تغيير بريد التواصل', 'Change contact email')}
      detail={t('طلب للإدارة يخصّ هذا الطالب فقط', 'Request a change for this student only')}
      onPress={() => go('email',{sub:'office'})}/>
  </Card>
}

function Family({p, students}: {p: FamilyProps; students: Student[]}) {
  const {t, lang, student, demo, go} = p
  const {ar, dir, compact} = useLayout()
  const Arrow = ar ? ArrowLeft : ArrowRight
  const siblings = students.filter(s => s.id !== student.id)
  const unread = studentNotices(p).filter(n => !n.read).length
  return <Split at={820} ratio={1.18}>
    <Stack>
      <Card gap={12}>
        <Row gap={14}>
          <View style={{borderRadius: 60, padding: 4, borderColor: c.primary, borderWidth: 2}}>
            <Avatar student={student} demo={demo} size={compact ? 58 : 72}/>
          </View>
          <Stack gap={1} style={{flex: 1}}>
            <Row gap={5}>
              <Check size={17} color={c.primary} strokeWidth={3}/>
              <Txt color={c.primary} size={14} weight="medium">{t('الطالب الحالي', 'Current student')}</Txt>
            </Row>
            <Txt heading size={compact ? 21 : 24} color={c.forest} weight="bold">{display(student, lang)}</Txt>
            <Txt size={15} color={c.muted}>{programName(t, student.activity)}</Txt>
          </Stack>
        </Row>
        <Button icon={UserRound} variant="soft" label={t('عرض ملف الطالب', 'View student profile')}
          onPress={() => go('profile')}/>
        <Tile icon={Bell} title={t('الإشعارات والتذكيرات', 'Notifications and reminders')}
          detail={unread ? t('غير مقروءة · ', 'Unread · ') + unread : t('لا توجد إشعارات جديدة', 'No new notifications')}
          onPress={() => go('notices')}/>
      </Card>
      {!!siblings.length && <Card gap={8}>
        <Section title={t('تبديل الطالب', 'Switch student')}/>
        {siblings.map(s => {
          const name = display(s, lang)
          const count = p.data.notices.filter(n => n.studentId === s.id && !n.read).length
          return <React.Fragment key={s.id}>
            <Touch disabled={p.busy} accessibilityLabel={t('تبديل الطالب إلى ', 'Switch to ') + name}
              onPress={() => switchStudent(p, s.id)} hoverStyle={{backgroundColor: c.pale}}
              style={{flexDirection: dir, alignItems: 'center', gap: 12, paddingVertical: 10, borderRadius: 14}}>
              <Avatar student={s} demo={demo} size={50}/>
              <Stack gap={2} style={{flex: 1}}>
                <Txt weight="bold" size={18}>{name}</Txt>
                <Txt color={c.muted} size={14}>{programName(t, s.activity)}</Txt>
                {count > 0 && <Txt weight="medium" color={c.primary} size={14}>
                  {t('إشعارات غير مقروءة · ', 'Unread notifications · ') + count}
                </Txt>}
                <Txt weight="medium" color={c.primary} size={15}>{t('افتح صفحة اليوم', 'View today')}</Txt>
              </Stack>
              <Arrow color={c.primary} size={21}/>
            </Touch>
            <Line/>
          </React.Fragment>
        })}
      </Card>}
    </Stack>
    <Stack><GuardianSettings p={p}/><Guardian p={p}/></Stack>
  </Split>
}

function Portrait({p}: {p: FamilyProps}) {
  const {t, lang, student, demo, actor} = p
  const [preview, setPreview] = useState<PhotoChange>()
  const [undo, setUndo] = useState<PhotoChange>()
  const [status, setStatus] = useState<'picking' | 'invalid' | 'failed' | 'saved' | 'removed' | 'restored'>()
  const lock = useRef(false)
  const picker = useRef(0)
  const current = student.avatar ?? ''
  const busy = p.busy || status === 'picking'
  const stale = preview && preview.before !== current
  const remove = preview?.kind === 'remove'
  const restore = preview?.kind === 'undo'
  const base = {actorId: actor.id, studentId: student.id, before: current}

  function cancel() {
    if (status === 'picking') {
      picker.current++
      lock.current = false
    }
    setPreview(undefined)
    setStatus(undefined)
  }
  useEffect(() => {
    if ((!preview && status !== 'picking') || p.busy) return
    if (Platform.OS === 'web') {
      function escape(e: KeyboardEvent) {
        if (e.key === 'Escape') { e.preventDefault(); cancel() }
      }
      window.addEventListener('keydown', escape, true)
      return () => window.removeEventListener('keydown', escape, true)
    }
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { cancel(); return true })
    return () => sub.remove()
  }, [preview, status, p.busy])

  async function choose() {
    if (busy || lock.current) return
    lock.current = true
    const request = ++picker.current
    setStatus('picking')
    try {
      const after = await choosePortrait()
      if (request !== picker.current) return
      if (after) setPreview({...base, kind: 'choose', after})
      setStatus(undefined)
    } catch { if (request === picker.current) setStatus('invalid') }
    finally { if (request === picker.current) lock.current = false }
  }

  async function confirm() {
    if (busy || lock.current || !preview) return
    const change = photoMutation(p, preview)
    if (!change) { setStatus('failed'); return }
    lock.current = true
    try {
      if (!await p.save([change])) { setStatus('failed'); return }
      setUndo(restore ? undefined : {...base, kind: 'undo', before: preview.after, after: preview.before})
      setPreview(undefined)
      setStatus(restore ? 'restored' : remove ? 'removed' : 'saved')
    } catch { setStatus('failed') }
    finally { lock.current = false }
  }

  const name = display(student, lang)
  const shown = preview && !stale ? {...student, avatar: preview.after} : student
  return <Card gap={14}>
    <Stack gap={6} style={{alignItems: 'center'}}>
      <View accessible accessibilityRole="image" accessibilityLabel={t('صورة ', 'Photo of ') + name}>
        <Avatar student={shown} demo={demo} size={preview ? 138 : 94}/>
      </View>
      <Txt size={23} color={c.forest} weight="bold" heading align="center">{name}</Txt>
      <Txt size={15} color={c.muted} align="center">{programName(t, student.activity)}</Txt>
    </Stack>
    {preview ? <>
      {stale ? <NoticeBox tone="error" text={t('الصورة اتغيّرت. ألغِ المعاينة وراجع الصورة الحالية.',
        'The photo changed. Cancel the preview and check the current photo.')}/> :
        <Txt weight="medium" align="center" accessibilityLiveRegion="polite">
          {remove ? t('إزالة الصورة والرجوع للصورة الافتراضية؟', 'Remove the photo and use the default avatar?') :
            restore ? t('الرجوع للصورة السابقة؟', 'Restore the previous photo?') :
            t('دي معاينة للصورة قبل الحفظ.', 'Preview your photo before saving.')}
        </Txt>}
      {status === 'failed' && <NoticeBox tone="error" text={t('الصورة ما اتحفظتش. حاول تاني.', 'Photo not saved. Try again.')}/>}
      <Row wrap gap={8}>
        <Button disabled={busy || !!stale} style={{flexGrow: 1}} variant={remove ? 'danger' : 'primary'}
          label={remove ? t('تأكيد الإزالة', 'Confirm removal') : restore ? t('استعادة الصورة', 'Restore photo') : t('حفظ الصورة', 'Save photo')}
          onPress={confirm}/>
        <Button variant="outline" disabled={busy} label={t('إلغاء', 'Cancel')} onPress={cancel}/>
      </Row>
    </> : <>
      {status === 'invalid' && <NoticeBox tone="error" text={t('تعذّر تجهيز الصورة. اختار صورة أصغر من جهازك.',
        'Could not prepare the photo. Choose a smaller image from your device.')}/>}
      {(status === 'saved' || status === 'removed' || status === 'restored') &&
        <Txt align="center" color={c.primary} accessibilityLiveRegion="polite">
          {status === 'restored' ? t('تم استرجاع الصورة', 'Photo restored') :
            status === 'removed' ? t('تمت إزالة الصورة', 'Photo removed') : t('تم حفظ الصورة', 'Photo saved')}
        </Txt>}
      <Button icon={ImagePlus} disabled={busy} onPress={choose}
        label={status === 'picking' ? t('تجهيز الصورة…', 'Preparing photo…') :
          current ? t('تغيير الصورة', 'Change photo') : t('اختيار صورة', 'Choose photo')}/>
      {status === 'picking' && <Button variant="text" label={t('إلغاء', 'Cancel')} onPress={cancel}/>}
      {((undo && undo.before === current) || !!current) && <Row wrap style={{justifyContent: 'center'}}>
        {undo && undo.before === current && <Button compact variant="soft" icon={Undo2} disabled={busy}
          label={t('تراجع', 'Undo')} onPress={() => setPreview(undo)}/>}
        {!!current && <Button compact variant="outline" icon={Trash2} disabled={busy} label={t('إزالة الصورة', 'Remove photo')}
          onPress={() => setPreview({...base, kind: 'remove', after: ''})}/>}
      </Row>}
    </>}
  </Card>
}

function Profile({p}: {p: FamilyProps}) {
  const {t, lang, student, data} = p
  const teacher = data.people.find(person => person.id === student.teacherId && person.role === 'teacher')
  const level = ['الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس'].findIndex((word, index) =>
    student.level === 'المستوى ' + word || student.level === 'Level ' + (index + 1))
  const branch = ['أونلاين', 'Online'].includes(student.branch) ? t('أونلاين', 'Online') :
    ['التجمع الأول', 'First Settlement'].includes(student.branch) ? branchName(t, 'first') :
    ['التجمع الخامس', 'Fifth Settlement'].includes(student.branch) ? branchName(t, 'fifth') : student.branch
  return <Split at={820}>
    <Portrait p={p}/>
    <Stack>
      <Card gap={12}>
        <Section title={t('بيانات الطالب', 'Student details')}/>
        <Fact title={student.activity === 'football' ? t('المدرب', 'Coach') : t('المعلّم', 'Teacher')} value={display(teacher, lang)}/>
        <Fact title={t('المستوى', 'Level')} value={level < 0 ? student.level : String(level + 1)}/>
        <Fact title={t('الفرع', 'Branch')} value={branch}/>
        {student.age !== undefined && <Fact title={t('العمر', 'Age')} value={String(student.age)}/>}
      </Card>
      <Guardian p={p}/>
    </Stack>
  </Split>
}

function Notices({p}: {p: FamilyProps}) {
  const {student, t, lang, go, actor} = p
  const {ar} = useLayout()
  const [{onlyUnread, limit}, change] = useFamilyView(p, 'notices', {onlyUnread: false, limit: 10})
  const [pending, setPending] = useState<Set<string>>()
  const [failed, setFailed] = useState(false)
  const saving = useRef(false)
  const notices = studentNotices(p)
  const unread = notices.filter(n => !n.read)
  const rows = onlyUnread ? unread : notices
  const busy = p.busy || !!pending

  // Each successful save replaces the session snapshot. Continue with its new save
  // callback and only the IDs selected by the original tap, never later arrivals.
  useEffect(() => {
    if (!pending || p.busy || saving.current) return
    const changes = readBatch(p, pending)
    if (!changes.length) { setPending(undefined); return }
    saving.current = true
    setFailed(false)
    async function submit(ids: Set<string>) {
      try {
        const ok = await p.save(changes)
        if (!ok) { setFailed(true); setPending(undefined); return }
        const rest = new Set(ids)
        changes.forEach(change => rest.delete(change.record.id))
        setPending(rest.size ? rest : undefined)
      } catch {
        setFailed(true)
        setPending(undefined)
      } finally { saving.current = false }
    }
    void submit(pending)
  }, [p, pending])

  return <Split at={820} ratio={1.32}>
    <Card gap={14}>
      <Row gap={12}>
        <Avatar student={student} demo={p.demo} size={50}/>
        <Stack gap={1} style={{flex: 1}}>
          <Txt size={21} heading color={c.forest} weight="bold">{display(student, lang)}</Txt>
          <Txt size={15} color={c.muted} accessibilityLiveRegion="polite">
            {pending ? t('جارٍ التحديث…', 'Updating…') : unread.length ?
              t('إشعارات غير مقروءة · ', 'Unread notifications · ') + unread.length :
              t('لا توجد إشعارات جديدة', 'No unread notifications')}
          </Txt>
        </Stack>
      </Row>
      {!!notices.length && <Row wrap gap={8} style={{justifyContent: 'space-between'}}>
        <Row wrap gap={7} style={{maxWidth: '100%'}}>
          <Choice selected={!onlyUnread} label={t('الكل', 'All')} onPress={() => change({onlyUnread: false, limit: 10})}/>
          <Choice selected={onlyUnread} label={t('غير المقروءة', 'Unread')} onPress={() => change({onlyUnread: true, limit: 10})}/>
        </Row>
        <Button compact variant="text" icon={CheckCheck} disabled={!unread.length || busy}
          label={t('تحديد الكل كمقروء', 'Mark all as read')} onPress={() => setPending(new Set(unread.map(n => n.id)))}/>
      </Row>}
      {failed && <NoticeBox tone="error" text={t('تعذّر تحديث الإشعارات. حاول تاني.', 'Could not update notifications. Try again.')}/>}
      {!rows.length && <Empty title={onlyUnread ? t('قرأت كل الإشعارات', 'You’re all caught up') :
        t('لا توجد إشعارات حتى الآن', 'No notifications yet')}/>}
      {rows.slice(0, limit).map(n => {
        const title = lang === 'en' && n.titleEn || n.title
        const body = lang === 'en' && n.bodyEn || n.body
        const target = noticeTarget(p, n)
        const available = target && canOpen(actor.role, target.name)
        return <React.Fragment key={n.id}>
          <Line/>
          <Stack gap={8}>
            <Row wrap style={{justifyContent: 'space-between'}}>
              <Tag tone={n.read ? 'gray' : 'green'} label={n.read ? t('مقروء', 'Read') : t('جديد', 'Unread')}/>
              <Txt color={c.muted} size={14}>{fullDate(n.date, lang)}</Txt>
            </Row>
            <Txt weight="bold" size={18} heading>{title}</Txt>
            <Txt>{body}</Txt>
            {!!n.route && !available && <Txt size={14} color={c.muted}>
              {t('التفاصيل غير متاحة لهذا الطالب.', 'Details unavailable for this student.')}
            </Txt>}
            {(available || !n.read) && <Row gap={8} wrap>
              {available && <Button compact variant="soft" trailing={ar ? ChevronLeft : ChevronRight}
                label={label(t, target.name)} disabled={busy}
                onPress={() => target.id ? go(target.name, {id: target.id}) : go(target.name)}/>}
              {!n.read && <Button compact variant="outline" icon={Check} disabled={busy}
                label={t('تحديد كمقروء', 'Mark as read')} accessibilityLabel={t('تحديد كمقروء، ', 'Mark as read, ') + title}
                onPress={() => setPending(new Set([n.id]))}/>}
            </Row>}
          </Stack>
        </React.Fragment>
      })}
      {rows.length > limit && <Button variant="text" label={t('عرض المزيد', 'Show more')} onPress={() => change({limit: limit + 10})}/>}
    </Card>
    <Reminders {...p}/>
  </Split>
}

export function Account(p: FamilyProps) {
  const {students, selected} = familyMembers(p)
  if (!selected) return <Empty title={p.t('ملف الطالب غير متاح لهذا الحساب', 'Student unavailable for this account')}/>
  const props = {...p, student: selected}
  // Remount on account or student changes so an unfinished preview can never follow a switch.
  const key = JSON.stringify([p.demo, p.actor.id, selected.id])
  if (p.route.name === 'profile') return <Profile key={key} p={props}/>
  if (p.route.name === 'notices') return <Notices key={key} p={props}/>
  if (p.route.name === 'family') return <Family p={props} students={students}/>
  return null
}
