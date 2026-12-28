import React, { useState } from 'react'
import type { WorkEntry } from '../core/types'
import { dayLabel, digits, fullDate, timeLabel, today, uid } from '../core/time'
import { Button, Card, Choice, Field, NoticeBox, Row, Stack, Tag, Txt } from '../ui'
import { Columns, DayInput, DayPicker, Filters, Hint, ListRow, Missing, Rows, StaffInput, Title, join, listState, staffLabels, staffName, stale, timestamp, useSave, type P } from './common'
import { saveWork, validDay, validTime } from './rules'
import { dayReport, focusTask, isReport, lateReport, reportHours, taskFor, workFor } from './reports'

export function TaskEditor({p,original,date,staffId,close}:{p:P;original?:WorkEntry;date:string;staffId:string;close:()=>void}) {
  const {actor,data,lang,t} = p
  const [base] = useState(original)
  const [draft,setDraft] = useState<WorkEntry>(() => original || {id:uid('task'),staffId,date,title:'',body:'',completed:false,createdAt:new Date().toISOString()})
  const {apply,busy,issue,clear} = useSave(p)
  const previous = [...new Set(data.work.filter(w => !isReport(w) && w.staffId === draft.staffId).sort((a,b) => b.date.localeCompare(a.date)).map(w => w.title))].slice(0,4)
  const manager = actor.role === 'manager'
  const eligible = manager ? data.people.filter(s => s.active && (s.role === 'coordinator' || s.id === actor.id || s.id === staffId)) : []
  const selected = eligible.find(s=>s.id===draft.staffId)
  const assigning = draft.staffId !== actor.id
  const saveLabel = assigning ? t('إسناد المهمة','Assign task') : t('حفظ المهمة','Save task')
  function submit() {
    if (manager && !selected) return
    apply(stale(t,base,data.work.find(w => w.id === draft.id)) || saveWork(p,draft),
      draft.staffId === actor.id ? t('تم حفظ المهمة','Task saved') : t('أُسندت المهمة إلى ','Task assigned to ')+staffName(p,draft.staffId),() => {
        close()
        const focused = draft.staffId===staffId && (p.route.name==='work' ? p.route.id===draft.id :
          p.route.name==='staffReport' && p.route.id===draft.staffId && p.route.sub==='task:'+draft.id)
        if (!focused && (draft.date !== date || draft.staffId !== staffId)) {
          if (draft.staffId === actor.id) p.go('work',{id:draft.id,sub:draft.date})
          else if (manager) p.go('staffReport',{id:draft.staffId,sub:'task:'+draft.id})
        }
      })
  }
  return <Stack gap={12}>
    <Title>{original ? t('تعديل المهمة','Edit task') : manager ? t('إسناد مهمة','Assign task') : t('مهمة جديدة','New task')}</Title>
    {manager && <StaffInput p={p} people={eligible} value={draft.staffId} disabled={busy}
      onChange={staffId => {clear();setDraft({...draft,staffId})}}/>}
    {!original && !!previous.length && <Stack gap={4}>
      <Hint>{t('من المهام السابقة','From previous tasks')}</Hint>
      <Row wrap>{previous.map(title => <Choice key={title} selected={draft.title === title} label={title} onPress={() => setDraft({...draft,title})}/>)}</Row>
    </Stack>}
    <Columns>
      <Field label={t('المهمة','Task')} value={draft.title} maxLength={160} onChangeText={title => setDraft({...draft,title})}/>
      <DayInput t={t} label={t('تاريخ التنفيذ','Due date')} value={draft.date} onChange={v => setDraft({...draft,date:v})}/>
    </Columns>
    <Field label={t('التفاصيل (اختياري)','Details (optional)')} value={draft.body} multiline maxLength={4000} onChangeText={body => setDraft({...draft,body})}/>
    {issue}
    <Row wrap>
      <Button disabled={busy || (manager && !selected)}
        label={assigning && selected ? join(saveLabel,staffLabels(lang,eligible)(selected)) : saveLabel} onPress={submit}/>
      <Button disabled={busy} variant="outline" label={t('إلغاء','Cancel')} onPress={close}/>
    </Row>
  </Stack>
}

export function TaskList({p,tasks,staffId,date,selectedId}:{p:P;tasks:WorkEntry[];staffId:string;date:string;selectedId?:string}) {
  const {actor,t,lang} = p
  const [edit,setEdit] = useState<WorkEntry|'new'>()
  const {apply,busy,issue} = useSave(p)
  const own = staffId === actor.id
  if (edit) return <TaskEditor p={p} original={edit === 'new' ? undefined : edit} staffId={staffId} date={date} close={() => setEdit(undefined)}/>
  return <Stack>
    <Row wrap>
      <Title>{t('المهام','Tasks')} · {tasks.filter(w => !w.completed).length} {t('متبقية','left')}</Title>
      <Button variant={tasks.some(w => !w.completed) ? 'outline' : 'primary'} label={own ? t('إضافة مهمة','Add task') : t('إسناد مهمة','Assign task')} onPress={() => setEdit('new')}/>
    </Row>
    {issue}
    <Rows p={p} items={focusTask(tasks,selectedId)} empty={t('لا توجد مهام في هذا اليوم','No tasks for this day')} render={(item,i) =>
      <ListRow title={item.title} detail={join(fullDate(item.date,lang),item.body)}
        first={!i && !item.completed ? item.id === selectedId ? t('المهمة المختارة','Selected task') : t('ابدأ هنا','Start here') : undefined}
        status={<Tag label={item.completed ? t('مكتملة','Done') : item.date < today() ? t('متأخرة','Overdue') : t('مفتوحة','Open')}
          tone={item.completed ? 'green' : item.date < today() ? 'red' : 'amber'}/>}
        action={<Row wrap gap={6}>
          {own && <Button compact variant={!item.completed && !i ? 'primary' : 'outline'} disabled={busy}
            accessibilityLabel={join(item.completed ? t('إعادة فتح','Reopen') : t('تم الإنجاز','Mark done'),item.title)}
            label={item.completed ? t('إعادة فتح','Reopen') : t('تم الإنجاز','Mark done')} onPress={() =>
              apply(saveWork(p,{...item,completed:!item.completed}),item.completed ? t('أُعيد فتح المهمة','Task reopened') : t('اكتملت المهمة','Task completed'))}/>}
          <Button compact disabled={busy} variant={own ? 'text' : 'outline'} label={t('تعديل','Edit')}
            accessibilityLabel={join(t('تعديل','Edit'),item.title)} onPress={() => setEdit(item)}/>
        </Row>}/>}/>
  </Stack>
}

export function ReportRecord({p,report}:{p:P;report:WorkEntry}) {
  const {lang,t} = p
  const times = reportHours(report)
  return <Stack gap={8}>
    <Row wrap><Title>{fullDate(report.date,lang)}</Title>
      <Tag tone={lateReport(report) ? 'amber' : 'green'} label={lateReport(report) ? t('تقرير متأخر','Late report') : t('تم الإرسال','Submitted')}/></Row>
    {!!times && <Txt weight="medium">{join(timeLabel(times.start,lang)+' – '+timeLabel(times.end,lang),times.minutes+' '+t('دقيقة','min'))}</Txt>}
    <Txt>{report.body}</Txt>
    <Hint>{join(t('وقت الإرسال','Submitted'),timestamp(lang,report.createdAt))}</Hint>
  </Stack>
}

export function ReportArchive({p,staffId}:{p:P;staffId?:string}) {
  const {data,t,lang} = p
  const [month,setMonth] = useState('')
  const reports = data.work.filter(w => isReport(w) && (!staffId || w.staffId === staffId) && w.date.startsWith(month))
    .sort((a,b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
  return <Stack gap={12}>
    <Title>{t('أرشيف التقارير اليومية','Daily report archive')} · {reports.length}</Title>
    <Field label={t('الشهر (اختياري)','Month (optional)')} placeholder="YYYY-MM" maxLength={7} value={month} onChangeText={v => setMonth(digits(v))}/>
    <Rows p={p} items={reports} empty={t('لا توجد تقارير مطابقة','No matching reports')} render={item =>
      <ListRow title={join(staffName(p,item.staffId),dayLabel(item.date,lang))}><ReportRecord p={p} report={item}/></ListRow>}/>
  </Stack>
}

type DraftReport = {start:string;end:string;body:string}
function ReportForm({p,date,tasks,drafts}:{p:P;date:string;tasks:WorkEntry[];drafts:Map<string,DraftReport>}) {
  const {t,lang} = p
  const [draft,setDraft] = useState<DraftReport>(() => drafts.get(date) || {start:'',end:'',body:''})
  const {start,end,body} = draft
  const {issue,busy,apply,clear} = useSave(p)
  function update(change:Partial<DraftReport>) {
    const next = {...draft,...change}
    drafts.set(date,next)
    setDraft(next)
    clear()
  }
  const late = date < today()
  const completed = tasks.filter(task => task.completed)
  const [preview,setPreview] = useState(false)
  if (date > today()) return <Hint>{t('يمكنك تقديم التقرير في يوم العمل أو بعده.', 'You can submit this report on the work date or later.')}</Hint>
  function submit() {
    const result = dayReport(p,date,start,end,body,uid('daily'),new Date())
    if (typeof result !== 'string' && !preview) { setPreview(true);return }
    apply(result,t('سُجّل التقرير للإدارة','Report saved for management'),() => drafts.delete(date))
  }
  return <Stack>
    <Title>{late ? t('تقرير يوم سابق','Late daily report') : t('تقريري اليومي','My daily report')}</Title>
    {preview ? <Stack gap={8}>
      <Hint>{join(t('إلى الإدارة','For management'),fullDate(date,lang),timeLabel(start,lang)+' – '+timeLabel(end,lang))}</Hint>
      <Txt>{body}</Txt>
    </Stack> : <>
      <Hint>{t('بتوقيت القاهرة، بنظام 24 ساعة','Cairo time, 24-hour clock')}</Hint>
      <Columns width={220}>
        <Field label={t('بداية العمل','Work started')} value={start} maxLength={5} placeholder="09:00" onChangeText={v => update({start:digits(v)})}/>
        <Field label={t('نهاية العمل','Work ended')} value={end} maxLength={5} placeholder="17:00" onChangeText={v => update({end:digits(v)})}/>
      </Columns>
      {validTime(start) && validTime(end) && end <= start && <NoticeBox tone="error" text={t('اختر وقت نهاية بعد البداية.', 'End time must be later than start time.')}/>}
      <Field label={t('ما تم إنجازه','Work completed')} multiline value={body} onChangeText={v => update({body:v})} maxLength={4000}/>
      {!!completed.length && !body && <Button variant="outline" label={t('إدراج المهام المكتملة','Insert completed tasks')} onPress={() =>
        update({body:completed.map(task => '• '+task.title).join('\n').slice(0,4000)})}/>}
    </>}
    {issue}
    <Row wrap>
      <Button disabled={busy} label={!preview ? t('مراجعة التقرير','Review report') : late ? t('إرسال التقرير المتأخر للإدارة','Submit late report') : t('إرسال التقرير للإدارة','Submit daily report')} onPress={submit}/>
      {preview && <Button variant="outline" disabled={busy} label={t('تعديل','Edit')} onPress={() => setPreview(false)}/>}
    </Row>
  </Stack>
}

const useWorkList = listState<{date?:string;tab:'daily'|'archive'|'assign'}>()
export function Work(p:P) {
  const {actor,t,lang,route,data} = p
  const selected = taskFor(data,actor.id,route.id)
  const reportDay = route.sub?.startsWith('report:') ? route.sub.slice(7) : undefined
  const requested = reportDay || route.sub
  const [{date:chosen,tab},change] = useWorkList(p,() => ({
    date:selected ? undefined : requested && validDay(requested) ? requested : today(),
    tab:route.sub === 'assign' && actor.role === 'manager' ? 'assign' : 'daily',
  }))
  const date = chosen ?? selected?.date ?? today()
  const {tasks,report} = workFor(data,actor.id,date)
  const [drafts] = useState(() => new Map<string,DraftReport>())
  if (route.id && !selected) return <Missing p={p}/>
  const daily = <Card key="daily">{report ? <ReportRecord p={p} report={report}/> : <ReportForm p={p} key={date} date={date} tasks={tasks} drafts={drafts}/>}</Card>
  return <Stack>
    <Card>
      <Filters<'daily'|'archive'|'assign'> options={[[ 'daily', t('مهامي وتقريري','My tasks and report')],['archive',t('تقاريري السابقة','My reports')],
        ...(actor.role === 'manager' ? [['assign',t('إسناد مهمة','Assign task')] as const] : [])]} value={tab} onChange={tab => change({tab})}/>
      {tab === 'daily' && <DayPicker t={t} lang={lang} value={date} onChange={date => change({date:date===selected?.date ? undefined : date})}/>}
    </Card>
    {tab === 'daily' && validDay(date) && <>
      {reportDay===date && daily}
      <Card><TaskList key={chosen ?? 'selected'} p={p} tasks={tasks} date={date} staffId={actor.id} selectedId={selected?.id}/></Card>
      {reportDay!==date && daily}
    </>}
    {tab === 'archive' && <Card><ReportArchive p={p} staffId={actor.id}/></Card>}
    {tab === 'assign' && actor.role === 'manager' && <Card>
      <TaskEditor p={p} staffId="" date={today()} close={() => change({tab:'daily'})}/>
    </Card>}
  </Stack>
}
