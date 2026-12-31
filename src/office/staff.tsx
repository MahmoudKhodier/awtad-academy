import React, { useState } from 'react'
import { CalendarCheck, ChartColumn, ClipboardCheck, FileCheck2, KeyRound, UserPlus } from 'lucide-react-native'
import type { Person } from '../core/types'
import { today, uid } from '../core/time'
import { Button, Card, Choice, Field, NoticeBox, Row, Stack, Tag, Txt, accents, c } from '../ui'
import { Columns, DayPicker, Filters, Hint, LessonRow, ListRow, Metrics, Missing, Rows, Title, flex, join,
  kindName, listState, matches, personName, roleName, staffLabels, stale, studentName, useSave, type P } from './common'
import { savePerson, validDay } from './rules'
import { dailyStats, staffStats, taskFor } from './reports'
import { Responsibilities, TeacherAssignment } from '../transfers/Responsibilities'
import { ReportArchive, ReportRecord, TaskList } from './work'

function PersonEditor({p,person,close}:{p:P;person?:Person;close:()=>void}) {
  const {t,data,actor} = p
  const [base] = useState(person)
  const [draft,setDraft] = useState<Person>(() => person || {id:uid('staff'),name:'',nameEn:'',role:'coordinator',active:true})
  const [confirmed,setConfirmed] = useState(false)
  const {apply,issue,busy} = useSave(p)
  const deactivating = !!base?.active && !draft.active
  const selected = data.people.find(s => s.id === draft.id)
  const impact = data.students.filter(s => s.teacherId === draft.id).length
  const lessons = data.lessons.filter(l => l.teacherId === draft.id && l.status === 'scheduled').length
  const tasks = data.work.filter(w => w.staffId === draft.id && !w.completed).length
  return <Card>
    <Title>{base ? t('تعديل الموظف','Edit staff member') : t('إضافة موظف','Add staff member')}</Title>
    <Columns>
      <Field label={t('الاسم','Name')} value={draft.name} maxLength={160} onChangeText={name => setDraft({...draft,name})}/>
      <Field label={t('الاسم بالإنجليزية (اختياري)','English name (optional)')} value={draft.nameEn} maxLength={160} onChangeText={nameEn => setDraft({...draft,nameEn})}/>
    </Columns>
    {base ? <Hint>{roleName(t,base.role)}</Hint> : <Filters options={[[ 'coordinator',t('إداري','Coordinator')],['teacher',t('معلم','Teacher')],['manager',t('مدير','Manager')]] as const}
      label={t('الوظيفة','Role')} value={draft.role} onChange={role => setDraft({...draft,role})}/>}
    {base && actor.id !== draft.id && <Filters label={t('الحالة','Status')} options={[[ 'on',t('نشط','Active')],['off',t('موقوف','Inactive')]] as const}
      value={draft.active ? 'on' : 'off'} onChange={v => {setDraft({...draft,active:v === 'on'});setConfirmed(false)}}/>}
    {!base && <Hint>{t('تُضاف بيانات الموظف فقط. لإعطائه دخولًا مباشرة، أضفه من «الحسابات والدعوات».', 'This creates a staff profile. To give them sign-in access at once, use Accounts and invitations.')}</Hint>}
    {deactivating && <Stack>
      <NoticeBox tone="error" text={t('سيُوقَف دخول الموظف مع الاحتفاظ بالسجل. يجب نقل أي مسؤوليات مفتوحة أولاً.',
        'Access will stop and history will remain. Reassign open responsibilities first.')}/>
      <Metrics items={[[t('طلاب','Students'),impact],[t('حصص مجدولة','Scheduled lessons'),lessons],[t('مهام مفتوحة','Open tasks'),tasks]]}/>
      <Choice label={t('تأكيد إيقاف الموظف','Confirm deactivation')} selected={confirmed} onPress={() => setConfirmed(!confirmed)}/>
    </Stack>}
    {issue}
    <Row wrap>
      <Button variant={deactivating ? 'danger' : 'primary'} disabled={busy || (deactivating && !confirmed)}
        label={deactivating ? t('إيقاف الموظف','Deactivate staff member') : t('حفظ الموظف','Save staff member')}
        onPress={() => apply(stale(t,base,selected) || savePerson(p,draft),t('حُفظت بيانات الموظف','Staff member saved'),close)}/>
      <Button variant="outline" disabled={busy} label={t('إلغاء','Cancel')} onPress={close}/>
    </Row>
  </Card>
}

const useDirectory = listState<{q:string;filter:'all'|'teacher'|'coordinator'|'manager'|'inactive'}>()
export function Staff(p:P) {
  const {t,data,lang,go} = p
  const [adding,setAdding] = useState(false)
  const [{q,filter},change] = useDirectory(p,() => ({q:'',filter:'all'}))
  if (adding) return <PersonEditor p={p} close={() => setAdding(false)}/>
  const label = staffLabels(lang,data.people)
  const items = data.people.filter(s => matches(q,s.name,s.nameEn) && (filter === 'all' || (filter === 'inactive' ? !s.active : s.role === filter)))
    .sort((a,b) => Number(b.active)-Number(a.active) || personName(lang,a).localeCompare(personName(lang,b),lang))
  return <Card>
    <Row wrap><Stack style={flex}><Title>{t('فريق العمل','Staff directory')} · {items.length}</Title></Stack>
      <Button icon={UserPlus} label={t('إضافة موظف','Add staff member')} onPress={() => setAdding(true)}/>
      <Button icon={KeyRound} variant="outline" label={t('الحسابات والدعوات','Accounts and invitations')} onPress={() => go('staff',{sub:'accounts'})}/></Row>
    <Field label={t('البحث بالاسم','Search by name')} value={q} onChangeText={q=>change({q})} autoCorrect={false} returnKeyType="done"
      onSubmitEditing={() => items.length===1 && go('staffReport',{id:items[0].id})}/>
    <Filters value={filter} onChange={filter=>change({filter})} options={[[ 'all',t('الكل','All')],['coordinator',t('الإداريون','Coordinators')],
      ['teacher',t('المعلمون','Teachers')],['manager',t('المديرون','Managers')],['inactive',t('الموقوفون','Inactive')]] as const}/>
    {(!!q || filter!=='all') && <Row wrap>
      <Button compact variant="text" label={t('مسح البحث والتصفية','Clear search and filters')} onPress={()=>change({q:'',filter:'all'})}/>
    </Row>}
    <Rows p={p} items={items} remember={JSON.stringify([q,filter])} empty={t('لا يوجد موظفون مطابقون','No staff match')} render={s =>
      <ListRow title={label(s)} detail={roleName(t,s.role)}
        status={<Tag label={s.active ? t('نشط','Active') : t('موقوف','Inactive')} tone={s.active ? 'green' : 'gray'}/>}
        action={<Button compact variant="outline" label={t('الملف والتقرير','Profile and report')} accessibilityLabel={join(t('الملف والتقرير','Profile and report'),label(s))} onPress={() => go('staffReport',{id:s.id})}/>}/>}/>
  </Card>
}

const useStaffDay = listState<{date?:string;tab:'day'|'archive'}>()
export function StaffReport(p:P) {
  const {t,data,lang,route,go} = p
  const person = data.people.find(s => s.id === route.id)
  const taskId = route.sub?.startsWith('task:') ? route.sub.slice(5) : undefined
  const selected = person && taskFor(data,person.id,taskId)
  // A task link stays on the live due date until the manager browses another day.
  const [{date:chosen,tab},change] = useStaffDay(p,() => ({
    date:selected ? undefined : route.sub && validDay(route.sub) ? route.sub : today(),tab:'day',
  }))
  const date = chosen ?? selected?.date ?? today()
  const [editing,setEditing] = useState(false)
  if (!person || (taskId!==undefined && !selected)) return <Missing p={p}/>
  if (editing) return <PersonEditor p={p} person={person} close={() => setEditing(false)}/>
  const {tasks,completed,report,lessons,published,expected,handled,students} = staffStats(data,person,date)
  const teacher = person.role === 'teacher'
  const taskList = person.active && !teacher && validDay(date) &&
    <Card><TaskList key={chosen ?? 'selected'} p={p} staffId={person.id} date={date} tasks={tasks} selectedId={selected?.id}/></Card>
  return <Stack>
    <Card>
      <Row wrap>
        <Stack gap={2} style={flex}><Txt size={23} weight="bold" heading>{staffLabels(lang,data.people)(person)}</Txt>
          <Hint>{join(roleName(t,person.role),person.active ? t('نشط','Active') : t('موقوف','Inactive'))}</Hint></Stack>
        <Button label={t('تعديل الموظف','Edit staff member')} variant="outline" onPress={() => setEditing(true)}/>
        {person.active && <Button icon={KeyRound} label={t('حساب الدخول','Sign-in account')} variant="outline" onPress={() => go('staff',{sub:'accounts',id:person.id})}/>}
      </Row>
      {!teacher && <Filters options={[[ 'day',t('تقرير اليوم','Daily report')],['archive',t('أرشيف التقارير','Archive')]] as const} value={tab} onChange={tab=>change({tab})}/>}
      {tab === 'day' && <DayPicker t={t} lang={lang} value={date} onChange={date=>change({date:date===selected?.date ? undefined : date})}/>}
    </Card>
    {tab === 'day' && !!selected && taskList}
    {tab === 'day' && teacher && <TeacherAssignment p={p} teacher={person}/>}
    {tab === 'day' && person.role === 'coordinator' && <Responsibilities p={p} id={person.id}/>}
    {tab === 'archive' && <Card><ReportArchive p={p} staffId={person.id}/></Card>}
    {tab === 'day' && validDay(date) && (teacher ? <Card>
      <Metrics items={[[t('الطلاب الحاليون','Current students'),students.length],[t('الحصص','Lessons'),lessons.length],[t('تقارير منشورة','Published reports'),published+t(' من ',' / ')+expected]]}/>
      {person.active && <Row wrap>
        <Button compact variant="outline" label={t('ملف المعلم','Teacher profile')} onPress={() => go('faculty',{id:person.id})}/>
        <Button compact variant="outline" label={t('الأوقات المتاحة','Availability')} onPress={() => go('availability',{id:person.id})}/>
      </Row>}
      <Rows p={p} items={lessons} empty={t('لا توجد حصص لهذا اليوم','No lessons on this date')} render={l => <LessonRow p={p} lesson={l}/>}/>
    </Card> : <>
      <Card>
        <Metrics items={[[t('مهام مكتملة','Tasks complete'),completed+t(' من ',' / ')+tasks.length],[t('طلبات تمت مراجعتها','Requests handled'),handled.length]]}/>
        {report ? <ReportRecord p={p} report={report}/> : <Hint>{t('لا يوجد تقرير يومي لهذا التاريخ.', 'No daily report for this date.')}</Hint>}
      </Card>
      {!selected && taskList}
      {!!handled.length && <Card><Title>{t('الطلبات التي تمت مراجعتها','Requests handled')}</Title>
        <Rows p={p} items={handled} empty={t('لا توجد طلبات','No requests')} render={ticket =>
          <ListRow title={join(kindName(t,ticket.kind),studentName(p,ticket.studentId))} detail={ticket.response}
            action={<Button label={t('فتح الطلب','Open request')} compact variant="outline" onPress={() => go('requests',{id:ticket.id})}/>}/>}/>
      </Card>}
    </>)}
  </Stack>
}

export function DaySummary({p,date}:{p:P;date:string}) {
  const {t,data} = p
  const totals = dailyStats(data,date)
  const progress = [
    [t('الحصص المكتملة','Completed lessons'),totals.complete,totals.lessons,CalendarCheck,accents.lessons],
    [t('تقارير الطلاب المنشورة','Published student reports'),totals.published,totals.total,FileCheck2,accents.reports],
    [t('تقارير الإداريين','Coordinator reports'),totals.reports,totals.coordinators,ChartColumn,accents.reports],
    [t('المهام المكتملة','Completed tasks'),totals.completed,totals.tasks,ClipboardCheck,accents.people],
  ] as const
  const unrecorded=totals.total-totals.present-totals.absent-totals.excused
  return <Card gap={14}>
    <Title>{t('ملخص اليوم','Day summary')}</Title>
    <Row wrap gap={10} style={{alignItems:'stretch'}}>
      {progress.map(([label,count,total,Icon,tone])=>
        <Stack key={label} gap={5} style={{...flex,flexBasis:117,justifyContent:'space-between'}}>
          <Row gap={6}>
            <Icon size={19} color={tone.solid}/>
            <Txt weight="bold" size={19} color={tone.ink}>{count+t(' من ',' / ')+total}</Txt>
          </Row>
          <Txt color={c.muted} size={14} style={{flexGrow:1}}>{label}</Txt>
          <Row gap={0} style={{height:6,borderRadius:6,backgroundColor:c.pale,overflow:'hidden'}}>
            {!!total && <Stack style={{height:6,borderRadius:6,width:`${Math.max(0,Math.min(100,count/total*100))}%`,backgroundColor:tone.solid}}/>}
          </Row>
        </Stack>)}
    </Row>
    <Stack gap={8} style={{borderTopWidth:1,borderTopColor:c.line,paddingTop:12}}>
      <Txt weight="bold">{t('الحضور حسب الحصص المسجلة','Attendance by lesson')}</Txt>
      <Row wrap gap={8} style={{alignItems:'stretch'}}>
        {([[t('حضور مع المتأخرين','Present, including late'),totals.present],[t('غياب','Absent'),totals.absent],
          [t('بعذر','Excused'),totals.excused],[t('لم يُسجّل','Unrecorded'),unrecorded]] as const).map(([name,count],i)=>
          <Stack key={name} gap={1} style={{...flex,flexBasis:108,borderRadius:12,paddingHorizontal:10,paddingVertical:8,
            backgroundColor:i===3 && count?c.cream:c.pale}}>
            <Txt size={19} weight="bold" color={i===3 && count?c.amber:c.ink}>{count}</Txt>
            <Txt size={14} color={i===3 && count?c.amber:c.muted}>{name}</Txt>
          </Stack>)}
      </Row>
    </Stack>
  </Card>
}

const useOversight = listState<{date:string;mode:'coordinator'|'teacher'|'archive'}>()
export function Oversight(p:P) {
  const {data,t,lang,go} = p
  const [{date,mode},change] = useOversight(p,() => ({date:today(),mode:'coordinator'}))
  const label = staffLabels(lang,data.people)
  const items = data.people.filter(s => s.active && s.role === mode).map(person => {
    const stats = staffStats(data,person,date)
    const needed = mode === 'teacher' ? stats.expected - stats.published : stats.remaining + Number(!stats.report)
    return {id:person.id,person,stats,needed}
  }).sort((a,b) => b.needed-a.needed || personName(lang,a.person).localeCompare(personName(lang,b.person),lang))
  return <Stack>
    <Card>
      <Row wrap><Stack style={flex}><Title>{t('متابعة الفريق','Team follow-up')}</Title></Stack>
        <Button variant="outline" label={t('إسناد مهمة','Assign task')} onPress={() => go('work',{sub:'assign'})}/></Row>
      <Filters options={[[ 'coordinator',t('الإداريون','Coordinators')],['teacher',t('المعلمون','Teachers')],['archive',t('أرشيف التقارير','Report archive')]] as const}
        value={mode} onChange={mode=>change({mode})}/>
      {mode === 'archive' ? <ReportArchive p={p}/> : <DayPicker t={t} lang={lang} value={date} onChange={date=>change({date})}/>}
      {mode !== 'archive' && validDay(date) && <Rows p={p} items={items} remember={JSON.stringify([mode,date])} empty={t('لا يوجد موظفون نشطون','No active staff in this group')}
        render={({person,stats,needed},i) => {
          const first = i === 0 && needed > 0 && date <= today()
          return <ListRow title={label(person)} first={first ? t('ابدأ هنا','Start here') : undefined}
            detail={mode === 'teacher' ? join(t('الحصص','Lessons')+' '+stats.lessons.length,t('تقارير منشورة','Published reports')+' '+stats.published+t(' من ',' / ')+stats.expected) :
              join(t('مهام مكتملة','Tasks done')+' '+stats.completed+t(' من ',' / ')+stats.tasks.length,t('طلبات','Requests')+' '+stats.handled.length)}
            status={<Tag label={mode === 'teacher' ? (needed ? t('تقارير متبقية','Reports pending') : t('لا تقارير متبقية','No pending reports')) :
              stats.report ? t('التقرير موجود','Report received') : t('لا يوجد تقرير','No report')} tone={needed ? 'amber' : 'green'}/>}
            action={<Button compact label={t('مراجعة اليوم','Review day')} accessibilityLabel={join(t('مراجعة اليوم','Review day'),label(person))} variant={first ? 'primary' : 'outline'} onPress={() => go('staffReport',{id:person.id,sub:date})}/>}/>
        }}/>}
    </Card>
    {mode !== 'archive' && validDay(date) && <DaySummary p={p} date={date}/>}
  </Stack>
}
