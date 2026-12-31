import React, { useState } from 'react'
import { FileSpreadsheet, KeyRound, UserPlus } from 'lucide-react-native'
import type { Student } from '../core/types'
import { heldLesson } from '../core/lessonTime'
import { nextClasses, today, uid } from '../core/time'
import { Button, Card, Choice, Field, NoticeBox, Row, Stack, Tag, Txt } from '../ui'
import { activityPlan, activityWarning } from '../billing/guards'
import { ActivityInput, Columns, Facts, Filters, Hint, LessonRow, ListRow, Missing, Rows, TeacherInput, Title,
  activityName, attendanceName, bothLanguages, flex, join, kindName, lessonName, lessonWhen, listState, personName, staffName, stale, useSave, type P } from './common'
import { guardianNames, officeLessons, officeStudents, studentLookup, studentMatches } from './lookup'
import { byTime, digits, saveStudent, type PauseOnMove } from './rules'
import { Transfer } from '../transfers/Transfer'
import { Responsibilities } from '../transfers/Responsibilities'
import { canRead } from '../transfers/model'
import { strandedClasses } from '../transfers/planner'
import { OfficeBalance } from '../balance/Office'
import { Subscriptions, TermStatus } from './subscriptions'

export function nextStudentCode() { return uid('S').replace(/[^a-z0-9]/gi,'').slice(-9).toUpperCase() }

const useRoster = listState<{q:string;status:'all'|'active'|'paused'|'none';movesOnly:boolean}>()

export function Roster(p:P) {
  const {data,t,lang,go} = p
  const [{q,status,movesOnly},filter] = useRoster(p,() => ({q:'',status:'all',movesOnly:false}))
  const [adding,setAdding] = useState(false)
  const transfers = new Map<string,string>()
  const approvals = new Set(p.actor.role==='manager' ? data.entries.filter(e=>e.kind==='transferSplit' &&
    e.fields.status==='pending').map(e=>e.fields.transferId) : [])
  for (const e of data.entries.filter(e=>e.kind==='studentTransfer' && e.studentId && canRead(p.actor,e,data))
    .sort((a,b)=>a.createdAt.localeCompare(b.createdAt))) {
    if (['scheduled','blocked'].includes(e.fields.status))
      transfers.set(e.studentId!,e.fields.status==='blocked' ? t('توقف النقل','Transfer blocked') :
        approvals.has(e.id) ? t('تقسيم الأجر ينتظر الاعتماد','Salary split needs approval') : t('نقل مجدول','Transfer scheduled'))
    else transfers.delete(e.studentId!)
  }
  if (p.route.sub==='responsibilities' && p.actor.role==='coordinator') return <Responsibilities p={p} id={p.actor.id}/>
  const day = today()
  const terms = new Map(data.subscriptions.filter(s => s.status !== 'expired' && s.start <= day && s.end >= day)
    .sort((a,b) => Number(a.status === 'active') - Number(b.status === 'active')).map(s => [s.studentId,s]))
  const teachers = new Map(data.people.map(person => [person.id,person]))
  const guardians = guardianNames(p)
  const roster = officeStudents(data,p.actor)
  const {items,target,conflict} = studentLookup(roster.filter(s => {
    const teacher = teachers.get(s.teacherId)
    return (!movesOnly || transfers.has(s.id)) && (status === 'all' || (terms.get(s.id)?.status || 'none') === status) &&
      studentMatches(s,q,guardians.get(s.id),teacher?.name,teacher?.nameEn,activityName(bothLanguages,s.activity))
  }).sort((a,b) => personName(lang,a).localeCompare(personName(lang,b),lang)),q,roster)
  const open = (s:Student) => go('student',{id:s.id,sub:movesOnly?'transfer':undefined})
  if (adding) return <StudentForm p={p} close={() => setAdding(false)}/>
  return <Card>
    <Row wrap><Stack style={flex}><Title>{t('الطلاب','Students')} · {items.length}</Title></Stack>
      <Button label={t('إضافة طالب','Add student')} icon={UserPlus} onPress={() => setAdding(true)}/>
      {p.actor.role==='manager' && <Button variant="outline" label={t('إضافة من Excel','Add from Excel')} icon={FileSpreadsheet} onPress={() => go('staff',{sub:'import'})}/>}</Row>
    {(p.actor.role==='coordinator' || transfers.size>0 || movesOnly) && <Row wrap>
      {p.actor.role==='coordinator' && <Button variant="outline" label={t('المعلمون والطلاب تحت إشرافي','Teachers and students I supervise')}
        onPress={()=>go('roster',{sub:'responsibilities'})}/>}
      {(transfers.size>0 || movesOnly) && <Button variant="soft" label={movesOnly?t('عرض كل الطلاب','Show all students'):join(t('متابعة النقل','Track transfers'),transfers.size)}
        onPress={()=>filter({movesOnly:!movesOnly})}/>}
    </Row>}
    <Field label={t('ابحث بالاسم أو الرمز أو الهاتف أو المعلم','Search by name, code, phone or teacher')} value={q}
      placeholder={t('أو ولي الأمر أو البريد أو الفرع','Or guardian, email or branch')}
      autoCapitalize="none" autoCorrect={false} returnKeyType="done" onChangeText={q => filter({q})}
      onSubmitEditing={() => target && open(target)}/>
    <Filters label={t('الاشتراك الحالي','Current subscription')} value={status} onChange={status => filter({status})} options={[
      ['all',t('الكل','All')],['active',t('نشط','Active')],['paused',t('موقوف مؤقتًا','Paused')],['none',t('بدون اشتراك','No current term')],
    ] as const}/>
    {(!!q || status!=='all' || movesOnly) && <Row wrap gap={6} style={{justifyContent:'space-between'}}>
      <Txt size={14} accessibilityLiveRegion="polite">{join(t('النتائج','Results'),items.length)}</Txt>
      <Button compact variant="text" label={t('مسح البحث والتصفية','Clear search and filters')}
        onPress={()=>filter({q:'',status:'all',movesOnly:false})}/>
    </Row>}
    {!!q.trim() && (items.length>1 || conflict) && !target && <Hint>{t('اختر الملف بعد مراجعة رمز الطالب والفرع.','Check the student code and branch, then choose a profile.')}</Hint>}
    <Rows p={p} items={items} remember={JSON.stringify([q,status,movesOnly])} empty={t('لا يوجد طلاب مطابقون','No matching students')} render={s => {
      const term = terms.get(s.id)
      const verb = movesOnly?t('مراجعة النقل','Review transfer'):t('فتح الملف','Open profile')
      return <ListRow title={personName(lang,s)} detail={join(s.code,staffName(p,s.teacherId),activityName(t,s.activity),s.branch,s.level,transfers.get(s.id))}
        status={term ? <TermStatus p={p} term={term}/> : <Tag label={t('بدون اشتراك','No current term')} tone="gray"/>}
        action={<Button compact label={verb} accessibilityLabel={items.length>1?join(verb,personName(lang,s),s.code):verb}
          variant="outline" onPress={() => open(s)}/>}/>
    }}/>
  </Card>
}

function StudentForm({p,student,close}:{p:P;student?:Student;close:()=>void}) {
  const {t,data,go} = p
  const [base] = useState(student)
  const [draft,setDraft] = useState<Student>(() => student || {
    id:uid('student'),name:'',nameEn:'',code:nextStudentCode(),teacherId:'',activity:'online',branch:p.actor.branchScope ?? '',level:'',email:'',
  })
  const [age,setAge] = useState(String(draft.age ?? ''))
  const [transferLink,setTransferLink] = useState('')
  const [pause,setPause] = useState<PauseOnMove>()
  const open=activityPlan(data,draft)
  const confirmed=!!pause && pause.revision===data.revision && pause.termId===open?.term.id
  const [originalSessions] = useState(() => data.lessons.filter(l => l.studentIds.includes(draft.id) && l.status === 'scheduled').sort(byTime))
  const update = (patch:Partial<Student>) => setDraft({...draft,...patch})
  const {apply,busy,issue} = useSave(p)
  const scheduled = base && data.entries.some(e=>e.kind==='studentTransfer' && e.studentId===base.id && e.fields.status==='scheduled')
  const moving = base && base.teacherId !== draft.teacherId
  const sessions = data.lessons.filter(l => l.studentIds.includes(draft.id) && l.status === 'scheduled').sort(byTime)
  const stranded = moving ? strandedClasses(data,base).length : 0
  const [leave,setLeave] = useState(false)
  const unreported = moving ? data.lessons.filter(l => l.teacherId===base.teacherId && l.studentIds.includes(base.id) && heldLesson(l) &&
    !data.evaluations.some(e => e.lessonId===l.id && e.studentId===base.id && e.published)).length : 0
  function submit() {
    const result = (moving && scheduled && t('ألغِ النقل المجدول أولًا.','Cancel the scheduled transfer first.')) ||
      stale(t,base,data.students.find(s => s.id === draft.id)) || (moving && stale(t,originalSessions,sessions)) ||
      saveStudent(p,{...draft,age:age ? (/^\d+$/.test(age) ? Number(age) : NaN) : undefined},transferLink,confirmed?pause:undefined)
    apply(result,confirmed?t('حُفظ الملف وأُوقف اشتراك الأونلاين مؤقتًا','Profile saved and online term paused'):
      t('حُفظ ملف الطالب','Student saved'),() => { close(); if (!base) go('student',{id:draft.id}) })
  }
  return <Card>
    <Title>{base ? t('تعديل ملف الطالب','Edit student') : t('إضافة طالب','Add student')}</Title>
    <Columns width={244}>
      <Field label={t('اسم الطالب','Student name')} value={draft.name} maxLength={160} onChangeText={name => update({name})}/>
      <Field label={t('الاسم بالإنجليزية (اختياري)','English name (optional)')} value={draft.nameEn} maxLength={160} onChangeText={nameEn => update({nameEn})}/>
      <Field label={t('العمر بالسنوات','Age in years')} value={age} maxLength={3} keyboardType="number-pad" onChangeText={s => setAge(digits(s))}/>
    </Columns>
    {base ? <Facts items={[[t('رمز الطالب','Student code'),draft.code],[t('البريد الإلكتروني','Email'),draft.email]]}/> :
      <Columns width={244}>
        <Field label={t('رمز الطالب','Student code')} value={draft.code} maxLength={96} autoCapitalize="none" onChangeText={code => update({code})}/>
        <Field label={t('البريد الإلكتروني','Email')} value={draft.email} maxLength={254} autoCapitalize="none" keyboardType="email-address" onChangeText={email => update({email})}/>
      </Columns>}
    <Columns width={228}>
      <Field label={t('الهاتف','Phone')} keyboardType="phone-pad" maxLength={32} value={draft.phone || ''} onChangeText={phone => update({phone})}/>
      <Field label={t('الفرع','Branch')} value={draft.branch} maxLength={160} editable={p.actor.branchScope===undefined} onChangeText={branch => update({branch})}/>
      <Field label={t('المستوى','Level')} value={draft.level} maxLength={160} onChangeText={level => update({level})}/>
    </Columns>
    {base && !p.demo && <Hint>{t('الهاتف هنا للتواصل فقط. رقم دخول ولي الأمر يغيّره المدير من «الحسابات والدعوات».','This phone is for contact only. A manager changes the guardian’s sign-in number in Accounts and invitations.')}</Hint>}
    <ActivityInput t={t} value={draft.activity} onChange={activity => {setPause(undefined);update({activity})}}/>
    {open && <Stack gap={8}>
      <NoticeBox text={activityWarning(t)}/>
      <Txt weight="medium">{open.term.start} – {open.term.end}</Txt>
      <Hint>{t('تبقى الرسوم المسجّلة. لن يعود التجديد تلقائيًا عند الرجوع للأونلاين. راجع الاشتراكات لاستئناف المدة أو بدء مدة جديدة.',
        'Recorded fees stay due. Returning online won’t restart renewal. Use Subscriptions to resume an eligible term or start a new one.')}</Hint>
      <Choice disabled={busy} selected={confirmed} label={t('إيقاف اشتراك الأونلاين مؤقتًا عند الحفظ','Pause the online term when saving')}
        onPress={()=>setPause(confirmed?undefined:{termId:open.term.id,revision:data.revision})}/>
    </Stack>}
    {scheduled ? <NoticeBox text={t('يوجد نقل مجدول. راجعه قبل تغيير المعلم.','Review the scheduled transfer before changing the teacher.')}/> :
      <TeacherInput p={p} value={draft.teacherId} onChange={teacherId => {if (teacherId !== draft.teacherId) setTransferLink('');update({teacherId})}}/>}
    {moving && <Stack gap={8}>
      <NoticeBox text={t('تُنقل الحصص الفردية المجدولة وتُزال بيانات اجتماعات المعلم السابق. يظل سجل الحصص المكتملة كما هو.',
        'Scheduled individual lessons will move and previous meeting details will be removed. Completed history stays intact.')}/>
      {sessions.some(l => l.activity === 'online') && <Field label={t('الرابط الجديد للحصص عن بُعد (اختياري)','New meeting link for online lessons (optional)')}
        value={transferLink} keyboardType="url" autoCapitalize="none" maxLength={2048} onChangeText={setTransferLink}/>}
      <Facts items={[[t('المعلم السابق','Previous teacher'),staffName(p,base.teacherId)],[t('المعلم الجديد','New teacher'),staffName(p,draft.teacherId)],
        [t('حصص مجدولة','Scheduled lessons'),sessions.length]]}/>
      {!!unreported && <NoticeBox text={t('حصص سابقة دون تقرير منشور: ','Past lessons without a published report: ')+unreported+
        t('. اطلب من المعلم السابق نشرها قبل النقل، لأنه لن يرى الطالب بعده.','. Ask the previous teacher to publish them first, as they will not see this student afterwards.')}/>}
      {!!stranded && <NoticeBox text={t('حصص جماعية سابقة ينقصها تقرير لزملاء الطالب: ','Past group lessons missing a classmate’s report: ')+stranded+
        t('. بعد النقل لن يستطيع المعلم السابق إكمالها. الأفضل نشرها أولًا.','. After the transfer the previous teacher cannot finish them. It is better to publish them first.')}/>}
      {!!stranded && <Choice disabled={busy} selected={leave} label={t('انقل الطالب رغم ذلك','Transfer anyway')} onPress={()=>setLeave(!leave)}/>}
      {sessions.some(l => l.studentIds.length > 1) && <NoticeBox tone="error" text={t('يجب فصل الطالب من الحصص الجماعية أولاً.', 'Remove the student from scheduled groups first.')}/>}
      {!!sessions.length && <Rows p={p} items={sessions} limit={4} empty="" render={l => <Hint>{join(lessonName(p.lang,l),lessonWhen(p.lang,l))}</Hint>}/>}
    </Stack>}
    {issue}
    <Row wrap>
      <Button disabled={busy || !!open && !confirmed || !!stranded && !leave} label={moving ? t('حفظ ونقل الطالب','Save and transfer') : t('حفظ الطالب','Save student')} onPress={submit}/>
      <Button disabled={busy} variant="outline" label={t('إلغاء','Cancel')} onPress={close}/>
    </Row>
    {!base && <Hint>{t('ينشئ ملفًا دراسيًا فقط. بعد الحفظ، يضيف المدير حساب ولي الأمر من ملف الطالب.', 'This creates a student record only. After saving, a manager can add the family account from the student profile.')}</Hint>}
  </Card>
}

type StudentTab = 'profile'|'subscription'|'lessons'|'history'|'requests'|'transfer'
const useStudentTab = listState<{tab:StudentTab}>()
export function StudentScreen(p:P) {
  const {t,data,route,lang,go} = p
  const s = officeStudents(data,p.actor).find(s => s.id === route.id)
  const [{tab},select] = useStudentTab(p,() => ({tab:route.sub === 'subscription' || route.sub === 'transfer' ? route.sub : 'profile'}))
  const [editing,setEditing] = useState(false)
  if (!s) return <Missing p={p}/>
  if (editing) return <StudentForm p={p} student={s} close={() => setEditing(false)}/>
  const lessons = officeLessons(data,p.actor).filter(l => l.studentIds.includes(s.id)).sort(byTime)
  const byLesson = new Map(lessons.map(l=>[l.id,l]))
  const visible = (row:{studentId:string;lessonId?:string}) => row.studentId===s.id &&
    (p.actor.branchScope===undefined || row.lessonId===undefined || byLesson.has(row.lessonId))
  const history = data.evaluations.filter(visible).sort((a,b) => b.createdAt.localeCompare(a.createdAt))
  const tickets = data.tickets.filter(visible).sort((a,b) => b.createdAt.localeCompare(a.createdAt))
  return <Stack>
    <Card>
      <Row wrap>
        <Stack gap={2} style={flex}><Txt heading size={23} weight="bold">{personName(lang,s)}</Txt>
          <Hint>{join(s.code,activityName(t,s.activity),staffName(p,s.teacherId))}</Hint></Stack>
        <Button variant="outline" label={t('تعديل الملف','Edit profile')} onPress={() => setEditing(true)}/>
      </Row>
      <Filters options={[
        ['profile',t('البيانات','Details')],['subscription',t('الاشتراكات','Subscriptions')],['lessons',t('الحصص','Lessons')],
        ['transfer',t('نقل الطالب','Transfer student')],['history',t('الحضور والغياب','Attendance')],['requests',t('الطلبات','Requests')],
      ] as const} value={tab} onChange={tab => select({tab})}/>
    </Card>
    {tab === 'profile' && <Card>
      <Facts items={[[t('الهاتف','Phone'),s.phone],[t('البريد','Email'),s.email],[t('العمر','Age'),s.age],
        [t('المستوى','Level'),s.level],[t('الفرع','Branch'),s.branch],[t('المعلم','Teacher'),staffName(p,s.teacherId)]]}/>
      {p.actor.role === 'manager' && <Row><Button variant="soft" icon={KeyRound} label={t('حساب ولي الأمر والدعوة','Family account and invitation')} onPress={() => go('staff',{sub:'accounts',id:s.id})}/></Row>}
      {p.actor.role === 'manager' && data.entries.some(e => e.kind === 'trainingPhoto' && e.studentId === s.id && !e.fields.withdrawn) &&
        <Button variant="soft" label={t('صور التمارين','Training photos')} onPress={() => go('student',{id:s.id,sub:'photos'})}/>}
      <Title>{t('أقرب الحصص','Upcoming lessons')}</Title>
      <Rows p={p} items={nextClasses(lessons,s.id).slice(0,3)}
        empty={t('لا توجد حصص قادمة','No upcoming lessons')} render={l => <LessonRow p={p} lesson={l}/>}/>
      <Button label={t('جدولة حصة للطالب','Schedule a lesson')} onPress={() => go('createSession',{id:s.id})}/>
    </Card>}
    {tab === 'transfer' && <Transfer p={p} student={s}/>}
    {tab === 'subscription' && <><Subscriptions p={p} student={s}/><OfficeBalance key={s.id} p={p} studentId={s.id}/></>}
    {tab === 'lessons' && <Card><Rows p={p} items={[...lessons].reverse()} empty={t('لا توجد حصص','No lessons')}
      render={l => <LessonRow p={p} lesson={l}/>}/></Card>}
    {tab === 'history' && <Card><Rows p={p} items={history} empty={t('لا يوجد حضور مسجل','No attendance recorded')}
      render={e => {
        const l = byLesson.get(e.lessonId)
        return <ListRow title={l ? lessonName(lang,l) : staffName(p,e.teacherId)}
          detail={join(l && lessonWhen(lang,l),staffName(p,e.teacherId),e.published ? t('منشور','Published') : t('مسودة','Draft'))}
          status={<Tag label={attendanceName(t,e.attendance)} tone={e.attendance === 'absent' ? 'red' : e.attendance === 'present' ? 'green' : 'amber'}/>}
          action={l && <Button compact variant="outline" label={t('فتح الحصة','Open lesson')} onPress={() => go('lesson',{id:l.id})}/>}/>
      }}/></Card>}
    {tab === 'requests' && <Card><Rows p={p} items={tickets} empty={t('لا توجد طلبات','No requests')} render={ticket =>
      <ListRow title={kindName(t,ticket.kind)} detail={ticket.message} action={<Button compact variant="outline"
        label={t('فتح الطلب','Open request')} onPress={() => go('requests',{id:ticket.id})}/>}/>}/></Card>}
  </Stack>
}
