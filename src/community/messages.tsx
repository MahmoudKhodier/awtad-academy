import React, { useState } from 'react'
import { Platform } from 'react-native'
import { Archive, BookOpen, CalendarClock, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, MailPlus, MessageCircle, MessageSquareText, Reply, Search, Send, SquarePen, X } from 'lucide-react-native'
import type { Entry } from '../core/types'
import { uid } from '../core/time'
import { Button, Card, Field, NoticeBox, Row, Section, Stack, Tag, Touch, Txt, accents, c, useLayout } from '../ui'
import { pick } from '../ui/palette'
import { List, Meta, Options, Unavailable, divider, fill, matches, useCommit, useCommunity } from './common'
import { acknowledge, archived, categoryOf, conversations, mediumOf, sameConversation, threadAssignments } from './model'
import { categoryLabels, mediaLabels, VoicePlayer } from './Media'
import { AssignmentInbox } from './library'
import { Compose, FamilySender, TemplateEditor, Templates } from './composer'
import { FileActions } from './preview'

function useLabels() {
  const { t, scope, name, studentName, learner, actor, person } = useCommunity()
  const office = t('الإدارة', 'Academy office')
  const sharedFamily = scope.parent && scope.students.length > 1
  function address(e: Entry, withCode = true) {
    const student = learner(e.studentId)
    const staff = person(e.staffId)
    const child = (sharedFamily ? t('بخصوص ', 'About ') : '') + (withCode ? studentName(student) : name(student))
    if (e.studentId && e.staffId) {
      const teacher = staff ? name(staff) : t('المعلم السابق', 'Previous teacher')
      return scope.teacher ? child : teacher + ' · ' + child
    }
    if (e.studentId) return (scope.parent ? office : t('ولي أمر', 'Family of')) + ' · ' + child
    return actor.id === e.staffId ? office : name(staff)
  }
  function author(e: Entry) {
    if (e.authorId === actor.id) return (sharedFamily ? t('من حساب الأسرة', 'From family account') : t('أنت', 'You')) + ' · ' + (e.fields.senderName || actor.name)
    if (e.fields.senderName) return e.fields.senderName
    if (e.authorId === e.staffId && e.studentId) return person(e.staffId) ? name(person(e.staffId)) : t('المعلم', 'Teacher')
    if (!scope.office && (!e.studentId || !e.staffId)) return office
    const staff = person(e.authorId)
    if (staff) return name(staff)
    if (e.studentId && e.staffId) return t('ولي الأمر', 'Parent')
    return office
  }
  return { address, author, sharedFamily }
}

function MessageBody({ entry }: { entry: Entry }) {
  const { t, date, actor, scope, go, student, selectStudent } = useCommunity()
  const task = entry.fields.assignmentId && scope.shared.find(a => a.id === entry.fields.assignmentId &&
    a.studentId === entry.studentId && a.staffId === entry.staffId)
  const { author } = useLabels()
  const mine = actor.id === entry.authorId
  return <Stack gap={8} style={{ borderRadius: 14, padding: 14, backgroundColor: mine ? c.mint : c.bg }}>
    <Row wrap gap={6} style={{ justifyContent: 'space-between' }}>
      <Txt weight="bold" color={c.forest}>{author(entry)}</Txt>
      <Meta>{date(entry.createdAt)}</Meta>
    </Row>
    {!!task && <Button compact variant="outline" label={t('فتح التكليف', 'Open assignment') + ' · ' + task.fields.title}
      onPress={() => {
        if (scope.parent && task.studentId && task.studentId !== student?.id) selectStudent(task.studentId)
        go('library', { id: task.id })
      }} />}
    {!!entry.fields.category && <Meta>{categoryLabels(t)[categoryOf(entry)]}</Meta>}
    {!!entry.fields.title && <Txt natural weight="bold" size={17}>{entry.fields.title}</Txt>}
    {!!(entry.fields.body || entry.fields.message || entry.fields.text) &&
      <Txt natural>{entry.fields.body || entry.fields.message || entry.fields.text}</Txt>}
    {!!entry.fields.voice && <VoicePlayer voice={entry.fields.voice} seconds={entry.fields.voiceSeconds} />}
    {!!entry.fields.attachment && <FileActions fields={entry.fields} />}
  </Stack>
}

export function RequiredNotice() {
  const { scope, data, actor, t } = useCommunity()
  const { commit, waiting, error } = useCommit()
  const { address } = useLabels()
  const current = scope.pending[0]
  if (!current) return null
  return <Card>
    <Row wrap>
      <Tag label={t('تأكيد القراءة مطلوب', 'Acknowledgement required')} tone="amber" />
      <Meta>{t('المتبقي', 'Remaining') + ' · ' + scope.pending.length}</Meta>
    </Row>
    <Section title={address(current)} />
    <MessageBody key={current.id} entry={current} />
    {!!error && <NoticeBox text={error} tone="error" />}
    <Button label={t('قرأت الرسالة', 'I have read this message')} disabled={waiting}
      onPress={() => commit(acknowledge(data, actor, current.id, uid), t('تم تأكيد القراءة', 'Reading confirmed'))} />
  </Card>
}

function Status({ entry }: { entry: Entry }) {
  const { t, scope } = useCommunity()
  if (entry.fields.required === '1') {
    return scope.confirmed.has(entry.id)
      ? <Tag label={t('تم تأكيد القراءة', 'Acknowledged')} tone="green" />
      : <Tag label={t('بانتظار التأكيد', 'Awaiting acknowledgement')} tone="amber" />
  }
  if (scope.teacher && entry.studentId && entry.staffId && entry.authorId !== entry.staffId)
    return <Tag label={t('بانتظار ردك', 'Needs your reply')} tone="amber" />
  return null
}

function Inbox() {
  const { t, go, scope, actor, learner, person, date, student } = useCommunity()
  const { address, author, sharedFamily } = useLabels()
  const inboxTitle = sharedFamily ? t('صندوق الأسرة المشترك', 'Shared family inbox') : t('صندوق الرسائل', 'Inbox')
  const [query, search] = useState('')
  const [folder, setFolder] = useState('all')
  const {wide,width,ar,dir} = useLayout()
  const Chevron = ar ? ChevronLeft : ChevronRight
  const assignments = !wide && scope.parent && scope.shared.length > 0
  const [more, showMore] = useState(false)
  const [searching, showSearch] = useState(false)
  const folders: Record<string, string> = { all: t('الكل', 'All') }
  if (scope.teacher) folders.waiting = t('لم يتم الرد', 'Needs a reply')
  if (scope.office) {
    folders.received = t('الوارد', 'Received')
    folders.sent = t('أرسلتها', 'Sent by me')
    folders.pending = t('بانتظار التأكيد', 'Awaiting acknowledgement')
  } else folders.office = t('رسائل الإدارة', 'Office')
  folders.family = scope.parent ? t('المعلمون', 'Teachers') : t('محادثات أولياء الأمور', 'Family conversations')
  const list = conversations(scope.messages).filter(thread => {
    const [e] = thread
    const family = !!e.staffId && !!e.studentId
    if (folder === 'office' && family || folder === 'family' && !family ||
        folder === 'sent' && e.authorId !== actor.id ||
        folder === 'received' && e.staffId !== actor.id ||
        folder === 'waiting' && (!family || e.authorId === actor.id) ||
        folder === 'pending' && (e.fields.required !== '1' || scope.confirmed.has(e.id))) return false
    if (!query.trim()) return true
    const s = learner(e.studentId)
    const p = person(e.staffId)
    return matches(query, s?.name, s?.nameEn, s?.code, p?.name, p?.nameEn, address(e),
      thread.map(m => [m.fields.title, m.fields.body, m.fields.message, m.fields.text, author(m)].join(' ')).join(' '))
  })
  if (scope.teacher && folder === 'all') {
    const needsReply = ([e]: Entry[]) => Number(!!e.studentId && e.authorId !== actor.id)
    list.sort((a, b) => needsReply(b) - needsReply(a))
  }
  return <Stack gap={wide ? 16 : 12}>
    {sharedFamily && <FamilySender inbox child={scope.contacts.find(contact => contact.studentId === student?.id)?.student} />}
    <Row wrap gap={assignments?6:8}>
      <Button label={scope.parent ? t('اسأل المعلّم', 'Ask teacher') : t('رسالة جديدة', 'New message')}
        icon={scope.parent?MessageCircle:MailPlus} accent="messages" compact={assignments} onPress={() => go('messages', { sub: 'compose' })} style={wide?undefined:{flexGrow:1,paddingHorizontal:assignments?8:11}} />
      {assignments && <Button compact variant="soft" icon={width>=355?BookOpen:undefined}
        label={t('تكليفات', 'Tasks')+' · '+scope.shared.length}
        accessibilityLabel={t('تكليفات المعلم', 'Teacher assignments')+' · '+scope.shared.length}
        onPress={() => go('messages', { sub: 'assignments' })} style={{flexGrow:1,paddingHorizontal:8}} />}
      {!wide && <Button label={more?t('إخفاء','Less'):t('المزيد','More')} compact={assignments}
        icon={more?ChevronUp:ChevronDown} variant="outline" style={assignments?{paddingHorizontal:8}:undefined} onPress={()=>showMore(v=>!v)} />}
      {(wide || more) && <>
      {scope.parent
        ? <Button label={t('تغيير موعد حلقة', 'Reschedule a class')} variant="outline" icon={CalendarClock} onPress={() => go('change')} />
        : <Button label={t('الردود الجاهزة', 'Saved replies')} variant="outline" icon={MessageSquareText}
            onPress={() => go('messages', { sub: 'templates' })} />}
      {scope.parent && !assignments && <Button variant="outline" icon={BookOpen}
        label={t('تكليفات المعلم', 'Teacher assignments') + ' · ' + scope.shared.length}
        onPress={() => go('messages', { sub: 'assignments' })} />}
      <Button variant="outline" icon={Archive} label={t('المرسل والوارد', 'Sent and received')}
        onPress={() => go('messages', { sub: 'archive' })} />
      <Button variant="text" label={t('المكتبة', 'Library')} onPress={() => go('library')} />
      </>}
    </Row>
    <Card gap={wide?16:12}>
      <Row style={{justifyContent:'space-between'}}>
        <Txt weight="bold" heading size={wide?20:18}>{inboxTitle + ' · ' + list.length}</Txt>
        {!wide && <Button label={searching?t('إغلاق','Close'):t('بحث','Search')} icon={searching?X:Search}
          variant="text" compact onPress={() => { if (searching) search(''); showSearch(v=>!v) }} />}
      </Row>
      {(wide||searching) && <Field autoFocus={!wide} label={t('بحث بالاسم أو في نص الرسائل', 'Search by name or message')} value={query} onChangeText={search} />}
      {scope.parent ? <Row gap={4} style={{alignItems:'stretch'}}>
        {Object.entries(folders).map(([key, label]) => {
          const selected = key === folder
          return <Touch key={key} accessibilityLabel={label} accessibilityState={{ selected }}
            {...(Platform.OS === 'web' ? {'aria-pressed':selected} : {})}
            onPress={() => setFolder(key)}
            style={{flex:key === 'all' ? .75 : key === 'office' && ar ? 1.26 : 1, minHeight:44, alignItems:'center',
              flexDirection:dir, justifyContent:'center', gap:4, paddingHorizontal:2, paddingVertical:4,
              borderBottomWidth:3, borderBottomColor:selected ? accents.messages.solid : 'transparent'}}
            hoverStyle={{backgroundColor:accents.messages.soft}}>
            {selected && <Check color={accents.messages.solid} size={16} />}
            <Txt align="center" color={selected ? accents.messages.ink : c.muted} size={14} weight={selected?'bold':'medium'}>{label}</Txt>
          </Touch>
        })}
      </Row> : <Options labels={folders} value={folder} change={setFolder} />}
      <List items={list} empty={query || folder !== 'all' ? undefined : t('لا توجد رسائل بعد', 'No messages yet')}
        render={thread => {
          const [e] = thread
          const title = address(e, false)
          const code = learner(e.studentId)?.code
          const codeLabel = code && t('كود ', 'Code ') + code
          const details = [date(e.createdAt), !scope.parent && codeLabel,
            thread.length > 1 && t('الرسائل', 'Messages') + ' ' + thread.length].filter(Boolean).join(' · ')
          const preview = [!title.includes(author(e)) && author(e), mediumOf(e) !== 'text' && mediaLabels(t)[mediumOf(e)], e.fields.body || e.fields.message || e.fields.text].filter(Boolean).join(' · ')
          const subject = e.fields.title?.trim()
          return <Touch key={e.id} accessibilityLabel={t('عرض ', 'Open ') + [title, codeLabel, subject].filter(Boolean).join(' · ')}
            accessibilityHint={[preview,details].filter(Boolean).join(' · ')} onPress={() => go('messages', { id: e.id })}
            style={{...divider(), minHeight:56, paddingBottom:4, gap:5}} hoverStyle={{ backgroundColor:pick('#FFF5F9','#2C2233') }}>
            <Row gap={8}>
              <Stack style={fill} gap={2}>
                <Txt natural weight="bold" size={17} lines={sharedFamily && !subject ? undefined : 2} color={c.forest}>{subject || title}</Txt>
                {!!subject && <Txt size={14} color={c.muted}>{title}</Txt>}
              </Stack>
              <Chevron color={accents.messages.solid} size={21} />
            </Row>
            <Status entry={e} />
            {!!preview && <Txt natural lines={3}>{preview}</Txt>}
            <Txt color={c.muted} size={14}>{details}</Txt>
          </Touch>
        }} />
    </Card>
  </Stack>
}

function ArchiveView() {
  const { scope, route, t, go, date } = useCommunity()
  const { address, author } = useLabels()
  const [direction, setDirection] = useState<string>(route.sub === 'sent' ? 'sent' : 'received')
  const [medium, setMedium] = useState<string>(route.sub === 'audio' ? 'voice' : route.sub === 'images' ? 'image' : 'all')
  const [category, setCategory] = useState<string>('all')
  const [query, search] = useState('')
  const list = archived(scope, direction, medium, category).filter(e =>
    matches(query, author(e), address(e), e.fields.title, e.fields.body, e.fields.message, e.fields.text, e.fields.fileName))
  return <Card>
    <Section title={t('أرشيف الرسائل', 'Message archive') + ' · ' + list.length} />
    <Options labels={{ received: t('الوارد', 'Received'), sent: t('المرسل', 'Sent') }} value={direction} change={setDirection} />
    <Options labels={{ all: t('كل الصيغ', 'All formats'), ...mediaLabels(t) }} value={medium} change={setMedium} />
    <Options labels={{ all: t('كل الأنواع', 'All categories'), ...categoryLabels(t) }} value={category} change={setCategory} />
    <Field label={t('بحث بالاسم أو في نص الرسائل', 'Search by name or message')} value={query} onChangeText={search} />
    <List items={list} render={e => <Stack key={e.id} gap={6} style={divider()}>
      <Row>
        <Stack style={fill} gap={4}>
          <Txt weight="bold">{address(e)}</Txt>
          <Meta>{author(e) + ' · ' + date(e.createdAt)}</Meta>
        </Stack>
        <Button variant="soft" compact label={t('عرض', 'Open')} accessibilityLabel={t('عرض ', 'Open ') + address(e)}
          onPress={() => go('messages', { id: e.id, sub: 'item' })} />
      </Row>
      <Meta>{categoryLabels(t)[categoryOf(e)] + ' · ' + mediaLabels(t)[mediumOf(e)]}</Meta>
      {!!(e.fields.title || e.fields.body || e.fields.message || e.fields.text) &&
        <Txt natural lines={2}>{[e.fields.title, e.fields.body || e.fields.message || e.fields.text].filter(Boolean).join(' · ')}</Txt>}
    </Stack>} />
  </Card>
}

function Thread({ entry }: { entry: Entry }) {
  const { scope, go, t, route, name } = useCommunity()
  const { compact, width } = useLayout()
  const { address } = useLabels()
  const single = route.sub === 'item'
  const thread = single ? [entry] : scope.messages.filter(e => sameConversation(entry, e))
  const available = scope.contacts.some(c => c.studentId === entry.studentId && c.staffId === entry.staffId)
  const canReply = !scope.office && available && !!entry.studentId && !!entry.staffId
  const replacement = scope.parent && entry.studentId && entry.staffId && !available
    ? scope.contacts.find(c => c.studentId === entry.studentId) : undefined
  const assignments = route.sub === undefined ? threadAssignments(scope, entry.id) : undefined
  const compactActions = compact && !!assignments
  const showIcons = !compactActions || width >= 360
  return <Card>
    <Section title={address(entry)} subtitle={thread.length > 1 ? t('الأحدث أولًا', 'Newest first') : undefined} />
    <Row wrap gap={8}>
      {canReply && <Button label={t('كتابة رد', 'Write a reply')} icon={showIcons ? Reply : undefined}
        compact={compactActions} style={compactActions ? { flexGrow: 1 } : undefined}
        onPress={() => go('messages', { sub: 'reply', id: thread[0].id })} />}
      {scope.teacher && canReply && !single && <Button variant="soft" icon={Send} compact={compact}
        label={t('إرسال منهج لطالب', 'Assign materials')}
        onPress={() => go('library', { sub: 'assignStudent', id: entry.studentId })} />}
      {replacement && <Button variant="outline" icon={MailPlus}
        label={t('اسأل المعلم الحالي', 'Ask the current teacher') + ' · ' + name(replacement.person)}
        onPress={() => go('messages', { sub: 'compose', id: replacement.studentId })} />}
      {assignments && <Button variant="soft" icon={showIcons ? BookOpen : undefined}
        compact={compactActions} style={compactActions ? { flexGrow: 1 } : undefined}
        label={t('تكليفات الطالب', 'Assignments') + ' · ' + assignments.items.length}
        accessibilityLabel={t('تكليفات ', 'Assignments for ') + name(assignments.student) + ' · ' + assignments.items.length}
        onPress={() => go('messages', { sub: 'threadAssignments', id: entry.id })} />}
      {scope.office && available &&
        <Button variant="outline" label={t('رسالة جديدة للمستلم', 'Write to this recipient')} icon={SquarePen}
          onPress={() => go('messages', { sub: 'compose', id: entry.id })} />}
      {single && entry.studentId && entry.staffId &&
        <Button variant="outline" label={t('عرض المحادثة', 'Full conversation')} onPress={() => go('messages', { id: entry.id })} />}
      {!single && <Status entry={thread[0]} />}
    </Row>
    <List items={thread} render={item => <MessageBody key={item.id} entry={item} />} />
  </Card>
}

export function Messages() {
  const { route, scope, learner } = useCommunity()
  if (route.sub === 'threadAssignments') {
    const thread = threadAssignments(scope, route.id)
    return thread ? <AssignmentInbox thread={thread} /> : <Unavailable />
  }
  if (route.sub === 'assignments')
    return scope.parent && (route.id === undefined || learner(route.id)) ? <AssignmentInbox /> : <Unavailable />
  if (['archive', 'sent', 'received', 'images', 'audio'].includes(route.sub || '')) return <ArchiveView />
  if (route.sub === 'answer') return <Compose />
  if (route.sub === 'templates' && !scope.parent) return <Templates />
  if (route.sub === 'template' && !scope.parent) return <TemplateEditor />
  const entry = scope.messages.find(e => e.id === route.id)
  if (route.sub === 'compose' || route.sub === 'reply') return <Compose entry={entry} />
  if (route.id) return entry ? <Thread entry={entry} /> : <Unavailable />
  return <Inbox />
}
