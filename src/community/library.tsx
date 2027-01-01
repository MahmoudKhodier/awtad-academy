import React, { useState } from 'react'
import { Platform, View } from 'react-native'
import { BookOpen, BookPlus, CheckCheck, ChevronDown, ChevronUp, Undo2, File, FileText, GraduationCap, Headphones, Link2, Pencil, Plus, Presentation, Send, Video } from 'lucide-react-native'
import type { Entry, ScreenProps } from '../core/types'
import { uid } from '../core/time'
import { Button, Card, Field, NoticeBox, Row, Section, Stack, Tag, Touch, Txt, c, useLayout } from '../ui'
import { accents } from '../ui/palette'
import { Community, List, Meta, Options, SwitchAssignmentStudent, Unavailable, divider, fill, matches, useCommit, useCommunity } from './common'
import { assignmentState, canEdit, readings, saveItem, toggleAssignment, type threadAssignments, type Workspace, workspace } from './model'
import { libraryFormat } from './libraryFormats'
import { assignable, checkedUrl, content, materialType, validMaterial } from './materials'
import { Preview, typeNames } from './preview'
import { Assignment, ResourceEditor } from './resourceEditor'

const icons = { book: BookOpen, file: File, link: Link2, recording: Video, exam: GraduationCap }

const branchOnly = (scope: Workspace) => scope.actor.role === 'coordinator' && scope.actor.branchScope !== undefined
function inBranch(scope: Workspace, entry: Entry) {
  return !branchOnly(scope) || (entry.kind === 'shared' && !!entry.studentId && scope.actor.studentIds.includes(entry.studentId) &&
    scope.students.some(s => s.id === entry.studentId && s.branch === scope.actor.branchScope))
}

function formatWords(item: Entry) {
  const format = libraryFormat(item.fields.fileMime)
  if (format?.kind === 'audio') return 'صوت تسجيل Audio recording ' + format.ext
  if (format?.ext === 'docx') return 'مستند وورد Word DOCX'
  if (format?.ext === 'pptx') return 'شرائح عرض بوربوينت PowerPoint PPTX'
  return format?.ext
}

function useLibrary() {
  const { t, name, person, learner, studentName, date } = useCommunity()
  function byline(item: Entry) {
    const owner = item.staffId && person(item.staffId) ? name(person(item.staffId)) : t('الأكاديمية', 'Academy')
    return item.kind === 'shared'
      ? [studentName(learner(item.studentId)), item.authorId === item.staffId ? owner : t('الأكاديمية', 'Academy'), date(item.createdAt)].join(' · ')
      : owner
  }
  return { byline }
}

function useProgressFilter() {
  const { t, scope } = useCommunity()
  const [state, setState] = useState('all')
  return {
    active: state !== 'all',
    options: { labels: { all: t('كل الحالات', 'Any status'), open: t('قيد العمل', 'To do'), done: t('مكتمل', 'Completed') },
      value: state, change: setState },
    matchesStatus: (item: Entry) => item.kind !== 'shared' || state === 'all' || assignmentState(scope, item).done === (state === 'done'),
  }
}

function MobileFilter({ title, clearLabel, labels, value, change }: {
  title: string; clearLabel: string; labels: Record<string, string>; value: string; change: (key: string) => void
}) {
  const { t } = useCommunity()
  const [expanded, setExpanded] = useState(false)
  const trigger = React.useId()
  const Arrow = expanded ? ChevronUp : ChevronDown
  const active = value !== 'all'
  const summary = title + ' · ' + labels[value]
  const tone = accents.library
  function close() {
    setExpanded(false)
    if (Platform.OS === 'web') document.getElementById(trigger)?.focus()
  }
  function choose(key: string) {
    change(key)
    close()
  }
  const keys = Platform.OS === 'web' && expanded ? {
    onKeyDown(event: React.KeyboardEvent) {
      if (event.key !== 'Escape') return
      event.preventDefault()
      close()
    },
  } : {}
  return <View style={{ gap: 6 }} {...keys}>
    <Row gap={6}>
      <Touch nativeID={trigger} accessibilityLabel={summary} accessibilityState={{ expanded }} aria-expanded={expanded}
        onPress={() => setExpanded(open => !open)} hoverStyle={{ borderColor: tone.solid }}
        style={{ ...fill, minHeight: 44, justifyContent: 'center', paddingHorizontal: 10, paddingVertical: 6,
          borderRadius: 12, borderWidth: 1, borderColor: active || expanded ? tone.solid : tone.solid + '77',
          backgroundColor: active ? tone.soft : c.white }}>
        <Row gap={6}>
          <Txt size={15} weight="bold" color={tone.ink} style={fill}>{summary}</Txt>
          <Arrow color={tone.solid} size={18} />
        </Row>
      </Touch>
      {active && <Button compact variant="text" label={t('مسح', 'Clear')} accessibilityLabel={clearLabel} onPress={() => choose('all')} />}
    </Row>
    {expanded && <Options labels={labels} value={value} change={choose} />}
  </View>
}

function ResourceRow({ item, topAction }: { item: Entry; topAction?: boolean }) {
  const { t, go, scope, selectStudent } = useCommunity()
  const progress = item.kind === 'shared' ? assignmentState(scope, item) : null
  const { byline } = useLibrary()
  const type = materialType(item.fields)
  const format = libraryFormat(item.fields.fileMime)
  const Icon = format?.kind === 'audio' ? Headphones : format?.ext === 'docx' ? FileText :
    format?.ext === 'pptx' ? Presentation : icons[type]
  return <Stack gap={6} style={divider()}>
    <Row gap={8}>
      <Icon color={c.blue} size={22} />
      <Stack style={fill} gap={3}>
        <Txt natural weight="bold">{item.fields.title}</Txt>
        <Meta>{[typeNames(t)[type], checkedUrl(item.fields.url)?.host || item.fields.fileName].filter(Boolean).join(' · ')}</Meta>
      </Stack>
      <Button compact variant="soft" label={t('عرض', 'View')} accessibilityLabel={t('عرض ', 'View ') + item.fields.title}
        style={topAction ? { alignSelf: 'flex-start' } : undefined}
        onPress={() => {
          if (scope.parent && item.studentId) selectStudent(item.studentId)
          go('library', { id: item.id })
        }} />
    </Row>
    <Row wrap style={{ justifyContent: 'space-between' }}>
      <Meta>{byline(item)}</Meta>
      {progress && <Tag tone={progress.done ? 'green' : 'gray'} label={progress.done ? t('مكتمل', 'Completed') : t('قيد العمل', 'To do')} />}
      {!!progress?.answers.length && <Meta>{t('الردود', 'Answers')} · {progress.answers.length}</Meta>}
      {item.kind === 'resource' && <Tag tone={assignable(item) ? 'green' : 'gray'}
        label={assignable(item) ? t('معتمدة للإرسال', 'Ready to assign') : type === 'exam'
          ? t('للعاملين فقط', 'Staff only') : t('غير معتمدة', 'Not approved')} />}
    </Row>
    {!!item.fields.note && <Txt lines={2}>{item.fields.note}</Txt>}
  </Stack>
}

/** Drop-in for the student's plan. Resolve every entry against the current actor. */
export function AssignedReadings(props: ScreenProps & { studentId?: string }) {
  const { actor, data, t, go, student, studentId = student?.id } = props
  if (actor.role !== 'parent' || !studentId) return null
  const scope = workspace(data, actor)
  if (scope.pending.length) return null
  const list = readings(scope, studentId)
  if (!list.length) return null
  return <Community.Provider value={{ ...props, scope }}>
    <Card gap={10}>
      <Section title={t('قراءات وملفات المعلم', 'Assigned reading and files') + ' · ' + list.length} />
      {list.slice(0, 3).map(item => <ResourceRow key={item.id} item={item} />)}
      {list.length > 3 && <Button variant="outline" label={t('كل التكليفات', 'All assignments')}
        onPress={() => go('messages', { sub: 'assignments', id: studentId })} />}
    </Card>
  </Community.Provider>
}

export function AssignmentInbox({ thread }: { thread?: ReturnType<typeof threadAssignments> }) {
  const { t, route, scope, learner, studentName, name, person, go, selectStudent } = useCommunity()
  const [filter, select] = useState(thread?.student.id ?? route.id ?? '')
  const [query, search] = useState('')
  const progress = useProgressFilter()
  const child = thread?.student.id ?? filter
  if (child && !learner(child)) return <Unavailable />
  const source = thread?.items ?? readings(scope, child || undefined)
  const list = source.filter(e => inBranch(scope,e)).filter(progress.matchesStatus).filter(e => matches(query, e.fields.title, e.fields.description, e.fields.note, e.fields.fileName, formatWords(e),
    studentName(learner(e.studentId)), name(person(e.staffId))))
  return <Card>
    <Section title={t('تكليفات المعلم', 'Teacher assignments') + ' · ' + list.length}
      subtitle={thread && name(thread.student)} />
    {!thread && scope.students.length > 1 && <Options labels={Object.fromEntries([
      ['', t('كل الأبناء', 'All children')], ...scope.students.map(s => [s.id, name(s)]),
    ])} value={child} change={select} />}
    <Field label={t('بحث في الكتب والملفات والملاحظات', 'Search books, files and notes')} value={query} onChangeText={search} />
    {source.length > 0 && <Options {...progress.options} />}
    <List items={list} empty={query || progress.active ? undefined : t('لم تُرسل مواد دراسة بعد', 'No study materials yet')}
      render={item => <ResourceRow key={item.id} item={item} />} />
    <Button variant="outline" label={t('خطة الدراسة', 'Study plan')} onPress={() => {
      if (child) selectStudent(child)
      go('plan')
    }} />
  </Card>
}

function LibraryList() {
  const { t, go, scope, student, route, name, learner, person, selectStudent } = useCommunity()
  const { byline } = useLibrary()
  const { parent, teacher, resources } = scope
  const { wide } = useLayout()
  const mobile = parent && !wide
  const shared = scope.shared.filter(item => inBranch(scope, item))
  const branch = branchOnly(scope)
  const progress = useProgressFilter()
  const own = resources.filter(e => !!e.staffId)
  const academy = resources.filter(e => !e.staffId)
  const [selectedView, changeView] = useState<string>(() => parent || route.sub === 'shared' ? 'shared'
    : teacher && own.length && route.sub !== 'academy' ? 'mine' : 'academy')
  const view = branch ? 'shared' : selectedView
  const [type, changeType] = useState<string>('all')
  const [query, search] = useState('')
  const [filter, changeChild] = useState<string>(() => parent && learner(student?.id) ? student!.id : '')
  const child = learner(filter)?.id ?? ''
  function openForChild(destination: 'learning' | 'messages') {
    if (child && child !== student?.id) selectStudent(child)
    go(destination)
  }
  const tabs = {
    mine: (teacher ? t('مكتبتي', 'My library') : t('مكتبات المعلمين', 'Teacher collections')) + ' · ' + own.length,
    academy: t('مكتبة الأكاديمية', 'Academy library') + ' · ' + academy.length,
    shared: t('أُرسل للطلاب', 'Assigned') + ' · ' + shared.length,
  }
  const source = view === 'mine' ? own : view === 'shared' ? shared : academy
  const types = typeNames(t)
  const filters: Record<string, string> = { all: t('الكل', 'All') }
  if (scope.office && source.some(e => e.kind === 'resource' && materialType(e.fields) !== 'exam' && e.fields.approved !== '1'))
    filters.pending = t('غير معتمدة', 'Not approved')
  for (const e of source) {
    const key = materialType(e.fields)
    filters[key] = types[key]
  }
  const selectedType = filters[type] ? type : 'all'
  const filtered = query || (view === 'shared' && progress.active) || (mobile && selectedType !== 'all')
  const list = source.filter(progress.matchesStatus).filter(e => {
    const s = learner(e.studentId)
    const p = person(e.staffId)
    const matchType = selectedType === 'all' || materialType(e.fields) === selectedType ||
      (selectedType === 'pending' && materialType(e.fields) !== 'exam' && e.fields.approved !== '1')
    return (!child || e.studentId === child) && matchType &&
      matches(query, e.fields.title, e.fields.description, e.fields.fileName, e.fields.note, e.fields.url, byline(e),
        types[materialType(e.fields)], formatWords(e), s?.name, s?.nameEn, s?.code, p?.name, p?.nameEn)
  })
  return <Stack gap={mobile ? 10 : 16}>
    <Row wrap gap={8}>
      {parent ? <Button compact={mobile} icon={BookOpen} label={t('مصحف الطالب', 'Student Quran')} onPress={() => openForChild('learning')} />
        : !branch && <>
          <Button icon={Plus} label={t('إضافة مادة', 'Add material')} onPress={() => go('library', { sub: 'edit' })} />
          <Button icon={Send} variant="outline" label={t('إرسال منهج لطالب', 'Assign materials')}
            onPress={() => go('library', { sub: 'assign' })} />
        </>}
      <Button compact={mobile} variant="text" label={t('الرسائل', 'Messages')} onPress={() => openForChild('messages')} />
    </Row>
    <Card gap={mobile ? 8 : 16}>
      <Section title={(parent ? t('مواد الدراسة', 'Study materials') : branch ? t('تكليفات الفرع', 'Branch assignments') :
        t('الكتب والملفات والروابط', 'Books, files and links')) + ' · ' + list.length}
        subtitle={mobile && scope.students.length === 1 ? name(scope.students[0]) : undefined} />
      {!parent && !branch && <Options labels={tabs} value={view} change={v => { changeView(v); changeType('all'); search('') }} />}
      {parent && scope.students.length > 1 && <Options value={child} change={changeChild} labels={Object.fromEntries([
          ['', t('كل الأبناء', 'All children')], ...scope.students.map(s => [s.id, name(s)]),
        ])} />}
      {source.length > 0 && <>
        <Field label={t('بحث في المكتبة', 'Search library')} value={query} onChangeText={search} />
        {view === 'shared' && (mobile
          ? <MobileFilter title={t('الحالة', 'Status')} clearLabel={t('مسح تصفية الحالة', 'Clear status filter')} {...progress.options} />
          : <Options {...progress.options} />)}
        {Object.keys(filters).length > 2 && (mobile
          ? <MobileFilter title={t('النوع', 'Type')} clearLabel={t('مسح تصفية النوع', 'Clear type filter')}
              labels={filters} value={selectedType} change={changeType} />
          : <Options labels={filters} value={selectedType} change={changeType} />)}
      </>}
      <List items={list} render={item => <ResourceRow key={item.id} item={item} topAction={mobile} />}
        empty={filtered ? undefined : parent ? t('لم تُرسل مواد دراسة بعد', 'No study materials yet')
          : view === 'shared' ? t('لم تُرسل مواد للطلاب بعد', 'No assignments yet')
          : t('لا توجد مواد في هذه المكتبة بعد', 'No materials in this collection yet')} />
    </Card>
  </Stack>
}

function ResourceDetail({ item }: { item: Entry }) {
  const { scope, t, go, back, date, name } = useCommunity()
  const { byline } = useLibrary()
  const { commit, waiting, error } = useCommit()
  const progress = item.kind === 'shared' ? assignmentState(scope, item) : null
  const contact = scope.parent && item.studentId ? scope.contacts.find(c => c.studentId === item.studentId) : undefined
  const currentTeacher = !!contact && contact.staffId === item.staffId
  const { fields } = item
  const copy = scope.teacher && item.kind === 'resource' && !item.staffId && validMaterial(fields)
  const copied = copy && scope.resources.some(e => e.staffId === scope.actor.id &&
    (fields.url ? e.fields.url === fields.url : fields.fileKey ? e.fields.fileKey === fields.fileKey : e.fields.attachment === fields.attachment))
  return <Card>
    <Meta>{byline(item)}</Meta>
    <Preview fields={fields} entryId={item.id} />
    {item.kind === 'resource' && <Stack gap={10} style={divider()}>
      <Row wrap>
        {assignable(item) && <Button icon={Send} variant="soft" label={t('إرسال لطالب', 'Assign to a student')}
          onPress={() => go('library', { sub: 'assign', id: item.id })} />}
        {copy && <Button icon={BookPlus} disabled={waiting || copied} variant="outline"
          label={copied ? t('موجود في مكتبتي', 'Already in my library') : t('إضافة لمكتبتي', 'Add to my library')}
          onPress={() => commit(saveItem(scope, 'resource', { ...content(fields), approved: '0' }, uid),
            t('تمت الإضافة إلى مكتبتك', 'Added to your library'), back)} />}
        {canEdit(scope, item) && <Button variant="outline" icon={Pencil}
          label={scope.office && !assignable(item) && materialType(fields) !== 'exam'
            ? t('مراجعة واعتماد', 'Review for approval') : t('تعديل المادة', 'Edit material')}
          onPress={() => go('library', { sub: 'edit', id: item.id })} />}
      </Row>
      {copy && !copied && assignable(item) && <Meta>{t('ستُحفظ نسخة خاصة تحتاج إلى اعتماد مستقل. يمكنك إرسال الأصل المعتمد مباشرة.', 'Your copy needs separate approval. You can assign the approved original directly.')}</Meta>}
      {!assignable(item) && <Meta>{materialType(fields) === 'exam'
        ? t('روابط الاختبارات للعاملين فقط ولا تُرسل للطلاب.', 'Exam links are for staff only and cannot be assigned.')
        : t('هذه المادة غير معتمدة للإرسال للطلاب.', 'This item has not been approved for students.')}</Meta>}
    </Stack>}
    {!!error && <NoticeBox text={error} tone="error" />}
    {progress && <Stack gap={10} style={divider()}>
      <Row wrap style={{ justifyContent: 'space-between' }}>
        <Tag tone={progress.done ? 'green' : 'gray'} label={progress.done ? t('مكتمل', 'Completed') : t('قيد العمل', 'To do')} />
        {progress.editable && <Button icon={progress.done ? Undo2 : CheckCheck} variant={progress.done ? 'outline' : 'primary'}
          disabled={waiting} label={progress.done ? t('تراجع عن الإنجاز', 'Mark as to do') : t('تم الإنجاز', 'Mark as complete')}
          onPress={() => commit(toggleAssignment(scope, item.id, uid), progress.done
            ? t('عاد التكليف إلى قيد العمل', 'Assignment marked as to do') : t('سُجّل الإنجاز لدى المعلم', 'Completion shared with the teacher'))} />}
      </Row>
      {scope.parent && <Meta>{!currentTeacher
        ? t('هذا التكليف من معلم سابق أو غير متاح. لا يمكنك تعديل الإنجاز أو إرسال إجابة له.', 'This teacher is no longer available for this assignment. You can still view it and its answers.')
        : progress.done && !progress.editable
        ? t('سجّل ولي أمر آخر إتمام التكليف.', 'Another guardian marked this assignment as complete.')
        : t('يرى المعلم حالة الإنجاز. يمكنك إرسال إجابة منفصلة إذا احتاجها.', 'The teacher can see the status. You can send an answer separately.')}</Meta>}
      {progress.answers.length > 0 && <Section title={t('إجابات التكليف', 'Assignment answers') + ' · ' + progress.answers.length} />}
      {progress.answers.map(answer => <Button key={answer.id} variant="soft"
        label={t('عرض الإجابة', 'View answer') + ' · ' + date(answer.createdAt)}
        onPress={() => go('messages', { sub: 'item', id: answer.id })} />)}
    </Stack>}
    {contact && <Row wrap style={divider()}>
      {currentTeacher &&
        <Button variant="soft" label={t('إجابة على التكليف', 'Answer assignment')}
          onPress={() => go('messages', { sub: 'answer', id: item.id })} />}
      <Button variant="outline" label={currentTeacher ? t('اسأل المعلم', 'Ask the teacher') :
        t('اسأل المعلم الحالي', 'Ask the current teacher') + ' · ' + name(contact.person)}
        onPress={() => go('messages', { sub: 'compose', id: item.studentId })} />
    </Row>}
  </Card>
}

export function Library() {
  const { scope, route, student, learner } = useCommunity()
  if (route.sub === 'assignStudent') {
    const target = learner(route.id)
    return scope.teacher && target ? <Assignment studentId={target.id} /> : <Unavailable />
  }
  if (route.sub === 'edit' || route.sub === 'assign') {
    if (scope.parent || branchOnly(scope)) return <Unavailable />
    return route.sub === 'edit' ? <ResourceEditor /> : <Assignment />
  }
  if (route.id) {
    const item = [...scope.resources, ...scope.shared].find(e => e.id === route.id && inBranch(scope, e))
    if (scope.parent && item?.studentId && item.studentId !== student?.id)
      return <SwitchAssignmentStudent id={item.studentId} />
    return item ? <ResourceDetail item={item} /> : <Unavailable />
  }
  return <LibraryList />
}
