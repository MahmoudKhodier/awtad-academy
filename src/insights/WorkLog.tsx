import React, { useState } from 'react'
import { digits, fullDate, monthName, plusDays, shiftMonth, today } from '../core/time'
import type { Entry } from '../core/types'
import { Columns, DayInput, Filters, Hint, ListRow, Rows, Title, join, personName, staffName, useSave, type P } from '../office/common'
import { c, Button, Card, Field, NoticeBox, Row, Stack, Txt } from '../ui'
import { canEditLog, loggedTime, newLog, type MinutesDraft } from './minutes'
import { teachingTime } from './model'
import { Export, Summary } from './shared'

export type Editing = {old?:Entry;staffId:string;date:string}

function staff(p:P) {
  return p.data.people.filter(s => s.active && (s.role === 'coordinator' || s.role === 'manager') &&
    (p.actor.role === 'manager' || s.id === p.actor.id))
}

function Teaching({p,month}:{p:P;month:string}) {
  const {data,lang,t} = p
  const {total,count,rows} = teachingTime(data,month)
  const title = t('دقائق التدريس','Teaching minutes')
  const lessons = t('حصص مكتملة','Completed lessons')
  const minutes = t('دقيقة','Minutes')
  return <Stack>
    <Summary items={[[title,total],[lessons,count],[t('معلّمون','Teachers'),rows.length]]}/>
    <Hint>{t('مدة الحصة المكتملة في الجدول تُحسب مرة واحدة حتى لو كانت جماعية. لا نستخدمها لحساب الإضافي.',
      'Counts the scheduled duration of each completed lesson once, including groups. Overtime is recorded separately.')}</Hint>
    <Rows p={p} items={rows} empty={t('لا توجد حصص مكتملة هذا الشهر','No completed lessons this month')}
      render={r => <ListRow title={staffName(p,r.id)} detail={join(lessons+' '+r.count,minutes+' '+r.minutes)}
        action={p.actor.role === 'manager' && <Button compact variant="outline" label={t('ملف المعلّم','Teacher record')}
          accessibilityLabel={join(t('ملف المعلّم','Teacher record'),staffName(p,r.id))}
          onPress={() => p.go('staffReport',{id:r.id,sub:month+'-01'})}/>}/>}/>
    {!!rows.length && <Export p={p} title={join(title,monthName(month,lang))}
      rows={[[t('المعلّم','Teacher'),lessons,minutes],...rows.map(r => [staffName(p,r.id),r.count,r.minutes]),
        [t('الإجمالي','Total'),count,total]]}/>}
  </Stack>
}

export function Minutes({p,month,edit,selected,select}:{
  p:P;month:string;edit:(value:Editing)=>void;selected:string;select:(id:string)=>void
}) {
  const {actor,data,lang,t} = p
  const [mode,changeMode] = useState<'office'|'teaching'>('office')
  const manager = actor.role === 'manager'
  const end = month === today().slice(0,7) ? today() : plusDays(shiftMonth(month,1)+'-01',-1)
  const people = staff(p)
  const staffId = manager ? (people.some(s => s.id === selected) ? selected : '') : actor.id
  const {regular,overtime,total,rows} = loggedTime(data,actor,month+'-01',end,staffId)
  const title = manager ? t('سجل الأعمال الشهري','Monthly work log') : t('سجل أعمالي الشهري','My monthly work log')
  const normal = t('دقائق عادية','Regular minutes'), extra = t('دقائق إضافية','Overtime minutes')
  const totalLabel = t('إجمالي الدقائق','Total minutes')
  const add = () => edit({date:end,staffId:people.find(s => s.id === staffId)?.id ?? actor.id})
  return <Card>
    <Filters options={[[ 'office',title],['teaching',t('دقائق التدريس','Teaching minutes')]] as const}
      value={mode} onChange={changeMode}/>
    {mode === 'teaching' ? <Teaching p={p} month={month}/> : <>
      {manager && <Filters label={t('الموظف','Staff member')} value={staffId} onChange={select}
        options={[[ '',t('الجميع','Everyone')],...people.map(s => [s.id,personName(lang,s)] as const)]}/>}
      <Summary items={[[normal,regular],[extra,overtime],[totalLabel,total]]}/>
      <Hint>{t('هذا السجل مستقل عن التقرير اليومي والراتب. الدقائق الإضافية يُدخلها الموظف أو المدير.',
        'Separate from daily reports and payroll. The staff member or manager enters overtime explicitly.')}</Hint>
      <Row wrap><Button label={t('تسجيل عمل','Log work')} onPress={add}/></Row>
      <Rows p={p} items={rows} empty={t('لا يوجد عمل مسجّل لهذه الفترة','No work logged for this period')} render={e => {
        const f = e.fields
        const heading = join(fullDate(f.date,lang),manager && staffName(p,e.staffId!),f.branch)
        return <ListRow title={heading} detail={join(normal+' '+f.minutes,extra+' '+f.overtime)}
          action={canEditLog(actor,e) && people.some(s => s.id === e.staffId) &&
            <Button compact variant="outline" label={t('تعديل','Edit')} accessibilityLabel={join(t('تعديل','Edit'),heading,f.summary)}
              onPress={() => edit({date:f.date,staffId:e.staffId!,old:e})}/>}>
          <Txt natural>{f.summary}</Txt>
        </ListRow>
      }}/>
      {!!rows.length && <Export p={p} title={join(title,monthName(month,lang))}
        rows={[[t('التاريخ','Date'),t('الموظف','Staff member'),t('الفرع','Branch'),normal,extra,totalLabel,t('العمل','Work')],
          ...rows.map(e => [e.fields.date,staffName(p,e.staffId!),e.fields.branch || '',e.fields.minutes,e.fields.overtime,
            Number(e.fields.minutes)+Number(e.fields.overtime),e.fields.summary]),
          [t('الإجمالي','Total'),'','',regular,overtime,total,'']]}/>}
    </>}
  </Card>
}

export function MinutesEditor({p,editing,close}:{p:P;editing:Editing;close:(date?:string,staffId?:string)=>void}) {
  const {actor,t,lang,data} = p
  const {old,date} = editing
  const [staffId,select] = useState(editing.staffId)
  const initial:MinutesDraft = {date,minutes:old?.fields.minutes ?? '',overtime:old?.fields.overtime ?? '0',
    summary:old?.fields.summary ?? '',branch:old?.fields.branch ?? actor.branchScope}
  const [draft,setDraft] = useState(initial)
  const [discard,confirm] = useState(false)
  const {apply,busy,issue,clear} = useSave(p)
  const dirty = staffId !== editing.staffId || JSON.stringify(initial) !== JSON.stringify(draft)
  function update(patch:Partial<MinutesDraft>) {
    clear()
    confirm(false)
    setDraft({...draft,...patch})
  }
  const people = staff(p)
  const branches = [...new Set(data.students.map(s => s.branch).filter(Boolean))]
  const sum = Number(draft.minutes) + Number(draft.overtime)
  const save = () => apply(newLog(p,staffId,draft,old),t('حُفظ سجل العمل','Work log saved'),() => close(draft.date,staffId))
  return <Card>
    <Title>{old ? t('تعديل سجل العمل','Edit work log') : t('تسجيل عمل','Log work')}</Title>
    {!old && actor.role === 'manager' ? <Filters label={t('الموظف','Staff member')} value={staffId}
      options={people.map(s => [s.id,personName(lang,s)] as const)}
      onChange={id => {select(id);update({branch:undefined})}}/> :
      <Txt weight="bold">{join(staffName(p,staffId),draft.branch)}</Txt>}
    {!old && actor.role === 'manager' && staffId !== actor.id && !!branches.length && <Stack gap={6}>
      <Filters label={t('فرع الموظف','Staff branch')} value={draft.branch || ''}
        options={[[ '',t('دون تخصيص فرع','No branch assigned')],...branches.map(s => [s,s] as const)]}
        onChange={v => update({branch:v || undefined})}/>
      <Hint>{t('يرى إداري الفرع السجلات التي تحمل اسم فرعه فقط.', 'A branch coordinator sees only records for their assigned branch.')}</Hint>
    </Stack>}
    <DayInput t={t} label={t('يوم العمل','Work date')} value={draft.date} onChange={date => update({date})}/>
    <Columns width={180}>
      <Field label={t('دقائق عادية','Regular minutes')} keyboardType="numeric" maxLength={4}
        value={draft.minutes} onChangeText={v => update({minutes:digits(v)})}/>
      <Field label={t('دقائق إضافية','Overtime minutes')} keyboardType="numeric" maxLength={4}
        value={draft.overtime} onChangeText={v => update({overtime:digits(v)})}/>
    </Columns>
    <Stack gap={2} style={{backgroundColor:c.indigoSoft,borderRadius:12,padding:12}}>
      <Txt weight="bold">{join(t('إجمالي الدقائق','Total minutes'),Number.isSafeInteger(sum) && sum >= 0 ? sum : '—')}</Txt>
      <Hint>{t('اكتب الإضافي مرة واحدة خارج الدقائق العادية.', 'Exclude overtime from regular minutes.')}</Hint>
    </Stack>
    <Field label={t('ما تم إنجازه','Work completed')} multiline maxLength={2000}
      value={draft.summary} onChangeText={summary => update({summary})}/>
    {issue}
    {discard ? <>
      <NoticeBox text={t('هل تريد تجاهل التعديلات غير المحفوظة؟','Discard your unsaved changes?')}/>
      <Row wrap>
        <Button label={t('متابعة التعديل','Keep editing')} onPress={() => confirm(false)}/>
        <Button label={t('تجاهل التعديلات','Discard changes')} variant="danger" onPress={() => close()}/>
      </Row>
    </> : <Row wrap>
      <Button label={t('حفظ السجل','Save work log')} onPress={save} disabled={busy}/>
      <Button label={t('إلغاء','Cancel')} variant="outline" disabled={busy} onPress={() => dirty ? confirm(true) : close()}/>
    </Row>}
  </Card>
}
