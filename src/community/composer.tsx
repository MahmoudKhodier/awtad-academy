import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { CalendarClock, Plus } from 'lucide-react-native'
import type { Entry, Student } from '../core/types'
import { uid } from '../core/time'
import { Button, Card, Field, NoticeBox, Row, Section, Stack, Txt, c } from '../ui'
import { List, Meta, Options, Pick, Review, SwitchAssignmentStudent, Unavailable, column, divider, matches, useCommit, useCommunity } from './common'
import { boardDraft, canEdit, messageBatch, saveItem, schedulingQuestion, validText, type Contact } from './model'
import { conversationDraft, type MessageDraft } from './drafts'
import { categoryLabels, DraftPreview, MediaEditor, stopListening, VoicePlayer } from './Media'
import { FileActions } from './preview'

function useContacts() {
  const { t, name, studentName, scope } = useCommunity()
  const groups = {
    teacher: t('المعلمون', 'Teachers'), coordinator: t('الإداريون', 'Coordinators'),
    manager: t('الإدارة', 'Managers'), parent: t('أولياء الأمور', 'Parents'),
  }
  function label(c: Contact) {
    if (scope.parent) return name(c.person) + ' · ' + t('معلم', 'Teacher of') + ' ' + studentName(c.student)
    if (c.student) return t('ولي أمر', 'Family of') + ' ' + studentName(c.student)
    return name(c.person) + ' · ' + groups[c.group]
  }
  return { groups, label }
}

export function FamilySender({ child, inbox }: { child?: Student; inbox?: boolean }) {
  const { t, actor, name } = useCommunity()
  return <Stack gap={2}>
    {!!child && <Txt weight="bold" accessibilityLiveRegion="polite">
      {(inbox ? t('سؤال جديد بخصوص ', 'New question about ') : t('بخصوص ', 'About ')) + name(child)}
    </Txt>}
    <Meta>{t('من حساب الأسرة', 'From family account') + ' · ' + actor.name}</Meta>
  </Stack>
}

function Contacts({ keys, select, disabled }: { keys: string[]; select: (keys: string[]) => void; disabled: boolean }) {
  const { scope, t, actor, demo, route } = useCommunity()
  const { groups, label } = useContacts()
  const [query, search] = useState('')
  const [group, setGroup] = useState<string>('all')
  const current = new Set(keys)
  const shown = scope.contacts.filter(c => (group === 'all' || group === c.group ||
    (group === 'selected' && current.has(c.key))) &&
    matches(query, label(c), c.student?.name, c.student?.nameEn, c.person?.name, c.person?.nameEn))
  const subset = shown.map(c => c.key)
  const pickedAll = !!shown.length && subset.every(key => current.has(key))
  function toggle(key: string) {
    if (!scope.office) select([key])
    else select(current.has(key) ? keys.filter(k => k !== key) : [...keys, key])
  }
  return <Stack gap={10}>
    <Section title={t('١. المستلم', '1. Recipient') + (scope.office ? ' · ' + keys.length : '')} />
    {scope.office && <Options labels={{ all: t('الكل', 'All'), ...groups, selected: t('المحددون', 'Selected') }}
      value={group} change={v => { setGroup(v); search('') }} />}
    {(scope.contacts.length > 4 || !!query) && <Field label={t('بحث بالاسم أو كود الطالب', 'Search by name or student code')}
      value={query} onChangeText={search} />}
    {scope.office && <Row wrap gap={8}>
      <Button variant="soft" compact disabled={!subset.length}
        label={(pickedAll ? t('إلغاء تحديد النتائج', 'Deselect matches') : t('تحديد كل النتائج', 'Select all matches')) + ' · ' + subset.length}
        onPress={() => select(pickedAll ? keys.filter(key => !subset.includes(key)) : [...new Set([...keys, ...subset])])} />
      {!!keys.length && <Button compact variant="text" label={t('مسح الاختيار', 'Clear selection')} onPress={() => select([])} />}
    </Row>}
    <List items={shown} step={5} render={contact =>
      <Pick key={contact.key} title={label(contact)} chosen={current.has(contact.key)} disabled={disabled}
        detail={!current.has(contact.key) && conversationDraft(actor, demo, route, contact.key)?.read()
          ? t('مسودة لم تُرسل', 'Unsent draft') : undefined}
        radio={!scope.office} onPress={() => toggle(contact.key)} />} />
  </Stack>
}

function QuickReplies({ add }: { add: (body: string) => void }) {
  const { scope, t } = useCommunity()
  const [show, setShow] = useState(false)
  const [query, search] = useState('')
  if (!scope.templates.length) return null
  const list = scope.templates.filter(e => matches(query, e.fields.title, e.fields.body))
  return <Stack gap={8}>
    <Button variant="outline" label={show ? t('إغلاق الردود الجاهزة', 'Close saved replies') : t('إدراج رد جاهز', 'Insert a saved reply')}
      onPress={() => setShow(!show)} />
    {show && <>
      {(scope.templates.length > 4 || !!query) && <Field label={t('بحث في الردود', 'Find a reply')} value={query} onChangeText={search} />}
      <List items={list} step={4} render={e => <Stack key={e.id} gap={6} style={divider()}>
        <Txt weight="bold">{e.fields.title}</Txt><Txt>{e.fields.body}</Txt>
        <Button compact variant="soft" label={t('إضافة للنص', 'Append to message')}
          onPress={() => { add(e.fields.body); setShow(false) }} />
      </Stack>} />
    </>}
  </Stack>
}

export type BoardProps = { boardImage?: string; onBoardConsumed?: () => void }

export function BoardComposer({ boardImage, onBoardConsumed }: BoardProps) {
  const { scope, route, student, t, back } = useCommunity()
  const [draft] = useState(() => boardDraft(scope, route.id || student?.id, boardImage))
  const consumed = useRef(false)
  useEffect(() => {
    if (!consumed.current && boardImage && onBoardConsumed) {
      consumed.current = true
      onBoardConsumed()
    }
  }, [boardImage, onBoardConsumed])
  if (!draft || !scope.contacts.some(c => c.key === draft.key)) return <Card>
    <NoticeBox tone="error" text={t('تعذر إرفاق اللوحة لهذا الطالب. ارجع إلى اللوحة واختر صورة PNG أو JPEG حتى 1.5 ميجابايت.',
      'Cannot attach this board for the selected student. Go back and use a PNG or JPEG up to 1.5 MiB.')} />
    <Button variant="outline" label={t('رجوع', 'Go back')} onPress={back} />
  </Card>
  return <Compose board={draft} />
}

export function Compose({ entry, board }: { entry?: Entry; board?: ReturnType<typeof boardDraft> }) {
  const { t, scope, route, student, go, selectStudent, demo, actor, learner, studentName, busy } = useCommunity()
  const { label } = useContacts()
  const reply = route.sub === 'reply'
  const assignment = route.sub === 'answer' ? scope.shared.find(e => e.id === route.id) : undefined
  const initial = scope.contacts.find(c => board ? c.key === board.key : entry
    ? c.staffId === entry.staffId && c.studentId === entry.studentId
    : c.studentId === (assignment?.studentId || route.id || (scope.parent ? student?.id : undefined)) && !!c.studentId)
  const [keys, setKeys] = useState<string[]>(() => initial ? [initial.key] : [])
  const stored = conversationDraft(actor, demo, route, keys[0])
  const blank = (): MessageDraft => ({ category: reply || assignment ? 'answer' : 'comment',
    title: board ? t('السبورة', 'Whiteboard') : assignment?.fields.title || '', body: '', media: board ? { image: board.image } : {} })
  const [draft, setDraft] = useState(() => stored?.read() ?? blank())
  const [restored, setRestored] = useState(() => !!stored?.read())
  const { category, media, title, body } = draft
  const [mediaBusy, setMediaBusy] = useState(false)
  const [required, requireRead] = useState(false)
  const [notSchedule, allowQuestion] = useState(false)
  useLayoutEffect(() => {
    if (!stored) return
    if (body || title !== (assignment?.fields.title ?? '') || media.image || media.clip) stored.remember(draft)
    else {
      const old = stored.read()
      if (old) stored.forget(old)
    }
  }, [actor, demo, keys, draft])
  function select(next: string[]) {
    if (!scope.office && next[0] !== keys[0]) {
      if (mediaBusy) return
      stopListening()
      const previous = conversationDraft(actor, demo, route, next[0])?.read()
      setDraft(previous ?? blank())
      setRestored(!!previous)
      allowQuestion(false)
    }
    setKeys(next)
  }
  function edit(patch: Partial<MessageDraft>) {
    setRestored(false)
    setDraft(old => ({ ...old, ...patch }))
  }
  if (route.sub === 'answer' && (!scope.parent || !assignment || !initial || initial.staffId !== assignment.staffId)) return <Unavailable />
  if (assignment?.studentId && assignment.studentId !== student?.id)
    return <SwitchAssignmentStudent id={assignment.studentId} />
  if (reply && (!entry?.staffId || !entry.studentId || !initial || scope.office)) return <Unavailable />
  const unassigned = scope.parent && route.sub === 'compose' && !entry && !initial ? learner(route.id ?? student?.id) : undefined
  const help = unassigned && <Stack gap={8}>
    <Meta>{t('لا يوجد معلم متاح حاليًا للطالب ', 'No teacher is currently available for ') + studentName(unassigned)}</Meta>
    <Button variant="outline" label={t('طلب مساعدة من الإدارة', 'Ask the office for help')} disabled={busy} onPress={() => {
      if (unassigned.id !== student?.id) selectStudent(unassigned.id)
      go('request', { sub: 'support' })
    }} />
  </Stack>
  if (help && (route.id !== undefined || !scope.contacts.length)) return <Card>{help}</Card>
  if (route.sub === 'compose' && route.id !== undefined && (!route.id || !initial)) return <Unavailable />
  if (!scope.contacts.length) return <Card><Section title={t('لا يوجد مستلم متاح', 'No recipients available')}
    subtitle={scope.parent ? t('تواصل مع الإدارة لتحديد معلم للطالب.', 'Ask the office to assign a teacher.') : t('راجع قائمة الطلاب والعاملين.', 'Check the student and staff lists.')} /></Card>
  const selected = scope.contacts.filter(contact => keys.includes(contact.key))
  const sharedFamily = scope.parent && scope.students.length > 1
  const changed = keys.length !== selected.length
  const invalidBody = !validText(body)
  const invalidTitle = !validText(title, 160)
  const scheduling = scope.parent && schedulingQuestion(title + ' ' + body)
  const needsText = (!media.clip && !media.image) || required
  const blocked = mediaBusy || !selected.length || changed || invalidBody || invalidTitle || (needsText && !body.trim()) ||
    keys.length > 500 || (scheduling && !notSchedule)
  function changeClass() {
    if (selected[0]?.studentId && selected[0].studentId !== student?.id) selectStudent(selected[0].studentId)
    go('change')
  }
  return <Stack>
    <Section title={board ? t('مشاركة السبورة', 'Share whiteboard') : assignment ? t('إجابة على التكليف', 'Answer assignment') : reply ? t('كتابة رد', 'Write a reply') : scope.parent ? t('سؤال للمعلم', 'Ask a teacher') : t('رسالة جديدة', 'New message')} />
    <Row wrap style={{ alignItems: 'flex-start' }}>
      <Stack style={column}>
        <Card>
          {help}
          {((reply || assignment || board) && initial) || (scope.parent && scope.contacts.length === 1 && initial && selected[0]?.key === initial.key)
            ? <><Section title={t('١. المستلم', '1. Recipient')} /><Txt weight="bold">{initial && label(initial)}</Txt></>
            : <Contacts keys={keys} select={select} disabled={!scope.office && mediaBusy} />}
          {reply && entry && <Stack style={divider()} gap={6}>
            <Meta>{t('الرسالة الأصلية', 'Original message') + (entry.authorId === actor.id ? ' · ' + t('منك', 'From you') : '')}</Meta>
            {!!entry.fields.title && <Txt natural weight="medium">{entry.fields.title}</Txt>}
            {!!(entry.fields.body || entry.fields.message || entry.fields.text) &&
              <Txt natural>{entry.fields.body || entry.fields.message || entry.fields.text}</Txt>}
            {!!entry.fields.voice && <VoicePlayer voice={entry.fields.voice} seconds={entry.fields.voiceSeconds} />}
            {!!entry.fields.attachment && <FileActions fields={entry.fields} />}
          </Stack>}
          {changed && <>
            <NoticeBox tone="error" text={t('تغيّرت قائمة المستلمين. اختر المستلم من جديد.', 'The recipient list changed. Choose recipients again.')} />
            <Button label={t('مسح الاختيار', 'Clear selection')} variant="outline" onPress={() => select([])} />
          </>}
          {keys.length > 500 && <NoticeBox tone="error" text={t('اختر 500 مستلم على الأكثر.', 'Choose up to 500 recipients.')} />}
        </Card>
      </Stack>
      {!scope.office && !keys.length ? <Stack style={column}>
        <Meta>{t('اختر المستلم أولًا.', 'Choose a recipient first.')}</Meta>
      </Stack> : <Stack style={column}>
        <Card>
          <Section title={t('٢. الرسالة', '2. Message')} />
          {restored && <Meta>{t('استعدنا مسودتك لهذا المستلم. لم تُرسل بعد.', 'Your draft for this recipient is still unsent.')}</Meta>}
          {scope.teacher && !!selected[0] && <Txt weight="bold">{label(selected[0])}</Txt>}
          {sharedFamily ? <FamilySender child={selected[0]?.student} /> : <Meta>{t('المرسل', 'Sender') + ' · ' + actor.name}</Meta>}
          {assignment ? <Txt weight="medium">{t('التكليف', 'Assignment') + ' · ' + assignment.fields.title}</Txt> :
            <Options labels={categoryLabels(t)} value={category} change={category => edit({ category })} />}
          <Field label={t('عنوان الرسالة (اختياري)', 'Subject (optional)')} value={title}
            maxLength={160} onChangeText={title => { edit({ title }); allowQuestion(false) }}
            error={invalidTitle ? t('اكتب عنوانًا بنص عادي حتى ١٦٠ حرفًا.', 'Use plain text, up to 160 characters.') : undefined} />
          {!scope.parent && <QuickReplies add={v => edit({ body: [body, v].filter(Boolean).join('\n') })} />}
          <Field multiline label={media.image ? needsText ? t('تعليق على الصورة', 'Note for the image') : t('تعليق على الصورة (اختياري)', 'Image caption (optional)') :
            !needsText ? t('تعليق على التسجيل (اختياري)', 'Voice note caption (optional)') :
            scope.parent ? t('تعليقك أو سؤالك للمعلم', 'Your question or comment') : t('نص الرسالة', 'Message text')}
            value={body} onChangeText={body => { edit({ body }); allowQuestion(false) }}
            error={invalidBody ? t('اكتب نصًا عاديًا حتى 4000 حرف.', 'Use plain text, up to 4,000 characters.') : undefined} />
          <Meta>{body.length + ' / 4000'}</Meta>
          <MediaEditor key={scope.office ? 'office' : keys[0]} media={media} change={media => edit({ media })} setBusy={setMediaBusy} />
          {needsText && !body.trim() && !!(media.image || media.clip) && <Meta>{media.image
            ? t('أضف تعليقًا للصورة قبل المراجعة.', 'Add a note to your image before review.')
            : t('تحتاج الرسالة الإلزامية لنص مكتوب.', 'Mandatory messages also require written text.')}</Meta>}
          {scope.office && <Pick title={t('رسالة إلزامية', 'Require acknowledgement')} chosen={required}
            detail={t('على المستلم تأكيد القراءة قبل متابعة استخدام التطبيق.', 'Recipients must confirm they have read this before continuing.')}
            onPress={() => requireRead(!required)} />}
          {scope.parent && <Stack gap={8} style={divider()}>
            <Txt color={scheduling ? c.amber : c.muted}>{t('تغيير موعد الحلقة له طلب مستقل. الرسائل لا تغيّر الجدول.', 'To move a class, use a rescheduling request. Messages leave the schedule unchanged.')}</Txt>
            <Button icon={CalendarClock} variant={scheduling && !notSchedule ? 'primary' : 'outline'}
              label={t('طلب تغيير الموعد', 'Request a new time')} disabled={!selected.length || mediaBusy} onPress={changeClass} />
            {scheduling && <Pick title={t('سؤالي لا يطلب تغيير الموعد', 'My question is unrelated to rescheduling')}
              chosen={notSchedule} onPress={() => allowQuestion(!notSchedule)} />}
          </Stack>}
          {!selected.length && <Meta>{t('اختر المستلم أولًا.', 'Choose a recipient first.')}</Meta>}
          {!!selected.length && !body.trim() && !media.image && !media.clip && !mediaBusy && <Meta>{required
            ? t('اكتب نص الرسالة الإلزامية.', 'Enter text for the mandatory message.')
            : t('اكتب رسالة أو أرفق تسجيلًا أو صورة.', 'Write a message or attach a voice note or image.')}</Meta>}
          <Review disabled={blocked} label={t('٣. مراجعة الرسالة', '3. Review message')} submit={t('إرسال الرسالة', 'Send message')}
            inputs={[keys, draft, required, assignment?.id]} onSaved={active => {
              stored?.forget(draft)
              if (active) {
                setDraft(current => current === draft ? blank() : current)
                setRestored(false)
              }
            }}
            beforeOpen={stopListening} build={() => messageBatch(scope, keys, title, body, required, uid, category, media, assignment?.id)}
            success={demo ? t('حُفظت الرسالة في التجربة', 'Message saved in demo') : t('تم إرسال الرسالة', 'Message sent')}>
            {sharedFamily ? <FamilySender child={selected[0]?.student} /> :
              <Meta>{t('من', 'From') + ' · ' + actor.name + ' · ' + categoryLabels(t)[category]}</Meta>}
            <Txt weight="bold">{t('المستلمون', 'Recipients') + ' · ' + selected.length}</Txt>
            {selected.map(c => <Txt key={c.key}>{label(c)}</Txt>)}
            <Stack gap={8} style={divider()}>
              {sharedFamily && <Meta>{categoryLabels(t)[category]}</Meta>}
              {required && <Txt color={c.amber}>{t('يتطلب تأكيد القراءة', 'Acknowledgement required')}</Txt>}
              {assignment && <Meta>{t('إجابة على التكليف', 'Answer assignment') + ' · ' + assignment.fields.title}</Meta>}
              {!!title.trim() && <Txt weight="bold">{title.trim()}</Txt>}
              {!!body.trim() && <Txt>{body.trim()}</Txt>}
              <DraftPreview media={media} />
            </Stack>
          </Review>
        </Card>
      </Stack>}
    </Row>
  </Stack>
}

export function Templates() {
  const { t, scope, go, name, person } = useCommunity()
  const [query, search] = useState('')
  const list = scope.templates.filter(e => matches(query, e.fields.title, e.fields.body))
  return <Card>
    <Section title={t('الردود الجاهزة', 'Saved replies')} />
    <Row wrap><Button icon={Plus} label={t('إضافة رد', 'Add a reply')} onPress={() => go('messages', { sub: 'template' })} /></Row>
    {!!scope.templates.length && <Field label={t('بحث في الردود', 'Search replies')} value={query} onChangeText={search} />}
    <List items={list} empty={query ? undefined : t('أضف ردًا لاستخدامه عند كتابة الرسائل.', 'Add a reply to use it while composing messages.')}
      render={entry => <Stack key={entry.id} style={divider()} gap={6}>
        <Txt weight="bold">{entry.fields.title}</Txt>
        <Meta>{entry.staffId ? name(person(entry.staffId)) : t('رد مشترك للأكاديمية', 'Academy reply')}</Meta>
        <Txt>{entry.fields.body}</Txt>
        {canEdit(scope, entry) && <Row><Button variant="outline" compact label={t('تعديل', 'Edit')}
          onPress={() => go('messages', { sub: 'template', id: entry.id })} /></Row>}
      </Stack>} />
  </Card>
}

export function TemplateEditor() {
  const { scope, t, route, back } = useCommunity()
  const { commit, waiting, error } = useCommit()
  const existing = scope.templates.find(e => e.id === route.id)
  const [original] = useState(existing)
  const [title, setTitle] = useState(original?.fields.title || '')
  const [body, setBody] = useState(original?.fields.body || '')
  if (route.id && (!existing || !canEdit(scope, existing))) return <Unavailable />
  const conflict = original?.updatedAt !== existing?.updatedAt
  const invalid = !validText(title, 160) || !validText(body)
  return <Card>
    <Section title={existing ? t('تعديل الرد', 'Edit saved reply') : t('إضافة رد جاهز', 'New saved reply')}
      subtitle={scope.teacher || existing?.staffId ? t('رد خاص بالمعلم', 'Teacher reply') : t('متاح لكل المعلمين', 'Available to all teachers')} />
    <Field label={t('العنوان', 'Title')} value={title} onChangeText={setTitle} maxLength={160} />
    <Field label={t('نص الرد', 'Reply')} multiline value={body} onChangeText={setBody} maxLength={4000} />
    {invalid && <NoticeBox tone="error" text={t('استخدم نصًا عاديًا.', 'Use plain text.')} />}
    {conflict && <NoticeBox tone="error" text={t('تم تعديل هذا الرد. انسخ نصك وافتح الرد من جديد.', 'This reply changed. Copy your text and reopen the reply.')} />}
    {!!error && <NoticeBox tone="error" text={error} />}
    <Button label={t('حفظ الرد', 'Save reply')} disabled={waiting || invalid || conflict || !title.trim() || !body.trim()}
      onPress={() => commit(saveItem(scope, 'template', { title: title.trim(), body: body.trim() }, uid, existing),
        t('تم حفظ الرد', 'Reply saved'), back)} />
  </Card>
}
