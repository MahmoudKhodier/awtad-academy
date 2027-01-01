import React, { useLayoutEffect, useRef, useState } from 'react'
import { fullDate, plusDays, today } from '../core/time'
import { Hint, ListRow, Rows, Title, join, matches, personName, type P } from '../office/common'
import { Button, Card, Field, NoticeBox, Row, Stack, Tag, Touch, Txt, c, useLayout } from '../ui'
import { demoUsage, recent, welcomeText, type UsageSnapshot, type UsageState } from './client'
import { CopyText, Export, ReportChoices, Restricted, reportCurrent } from './shared'

type Filter = 'all'|'recent'|'activated'|UsageState

export function Usage({p}:{p:P}) {
  if (p.actor.role !== 'manager') return <Restricted p={p}/>
  return <Accounts p={p} key={JSON.stringify([p.actor.id,p.demo,p.data.revision])}/>
}

function Accounts({p}:{p:P}) {
  const {data,lang,t} = p
  const {width,fontScale} = useLayout()
  const [result,setResult] = useState<UsageSnapshot|undefined>(() => p.demo ? demoUsage(data,today()) : undefined)
  const [filter,select] = useState<Filter>('all')
  const [query,setQuery] = useState('')
  const [preview,showPreview] = useState('')
  const [error,setError] = useState<'failed'|'stale'>()
  const [loading,load] = useState(false)
  const mounted = useRef(false)
  const pending = useRef(false)
  useLayoutEffect(() => {
    mounted.current = true
    return () => {mounted.current = false}
  },[])
  async function refresh() {
    if (!mounted.current || !p.insights || !reportCurrent(p) || pending.current) return
    pending.current = true
    load(true)
    showPreview('')
    setError(undefined)
    setResult(undefined)
    try {
      const summary = await p.insights()
      if (!mounted.current) return
      if (!summary) setError('failed')
      else if (summary.revision !== data.revision) setError('stale')
      else setResult(summary)
    } catch { if (mounted.current) setError('failed') }
    finally { pending.current = false; if (mounted.current) load(false) }
  }
  const list = new Map((result?.students ?? []).map(row => [row.studentId,row]))
  const asOf = result?.asOf || today()
  const title = t('دخول الأسر إلى التطبيق','Family sign-ins')
  const labels = {
    signedIn:t('دخلت الأسرة','Signed in'),waiting:t('لم تسجّل الدخول بعد','Awaiting sign-in'),
    unlinked:t('دون حساب نشط','No active account'),unknown:t('سجل غير مكتمل','Incomplete history')
  }
  const activation = t('تفعيل الحساب','Access enabled')
  const last = t('آخر دخول','Last sign-in')
  const days = fullDate(plusDays(asOf,-4),lang)+' – '+fullDate(asOf,lang)
  const rows = data.students.map(student => {
    const row = list.get(student.id) ?? {studentId:student.id,state:'unknown' as const}
    return {...row,id:student.id,student,name:personName(lang,student)}
  })
  const count = (state:UsageState) => rows.filter(r => r.state === state).length
  const choose = (value:Filter) => {select(value);showPreview('')}
  const shown = rows.filter(r => (filter === 'all' || (filter === 'activated' ? recent(r.activatedOn,asOf) :
    filter === 'recent' ? recent(r.lastLoginOn,asOf) : r.state === filter)) &&
    matches(query,r.student.name,r.student.nameEn,r.student.branch))
    .sort((a,b) => (filter === 'recent' ? (b.lastLoginOn || '').localeCompare(a.lastLoginOn || '') :
      (b.activatedOn || '').localeCompare(a.activatedOn || '')) || a.name.localeCompare(b.name,lang))
  return <Card>
    <Title>{title}</Title>
    <Hint>{t('لكل طالب نعرض دخول وليّ أمر مرتبط بعد التفعيل. لا يثبت الدخول أن الطالب فتح ملفه.',
      'Shows sign-ins by a linked guardian after activation. A sign-in does not prove that the student profile was opened.')}</Hint>
    {p.demo ? <NoticeBox text={t('أمثلة تجريبية لتواريخ الدخول والتفعيل.', 'Activation and sign-in dates are sample data.')}/> :
      p.insights ? <Row wrap><Button label={loading ? t('جارٍ تحميل القائمة','Loading list') :
        result ? t('تحديث القائمة','Refresh list') : t('عرض دخول الأسر','Load family sign-ins')}
        variant={result ? 'outline' : 'primary'} disabled={loading || p.busy} onPress={refresh}/></Row> :
        <NoticeBox text={t('سجل الدخول غير متاح. راجع الاتصال بالخدمة.', 'Sign-in history is unavailable. Check the service connection.')}/>}
    {error && <NoticeBox tone="error" text={error === 'stale' ?
      t('تغيّرت بيانات الطلاب. حدّث بيانات التطبيق ثم افتح التقرير مجددًا.', 'Student records changed. Refresh the app and reopen this report.') :
      t('تعذّر تحميل القائمة. تحقّق من الاتصال وأعد المحاولة.', 'Could not load the list. Check your connection and try again.')}/>}
    {!!result && <>
      <Stack gap={8}>
        <Txt weight="medium">{t('عرض الطلاب حسب حالة الحساب','Filter students by account status')}</Txt>
        <Row wrap gap={8} style={{alignItems:'stretch'}}>
          {(['signedIn','waiting','unlinked','unknown'] as const).map(state => {
            const active = state === filter, number = count(state)
            return <Touch key={state} accessibilityLabel={join(labels[state],number)} accessibilityState={{selected:active}}
              onPress={() => choose(active ? 'all' : state)}
              style={{flexBasis:width/Math.max(1,fontScale) < 640 ? '45%' : 120,flexGrow:1,flexShrink:1,
                minHeight:44,padding:12,borderRadius:12,backgroundColor:active ? c.indigo : c.indigoSoft}}>
              <Txt weight="bold" size={22} color={active ? c.onSolid : c.indigo}>{number}</Txt>
              <Txt size={14} color={active ? c.onSolid : c.ink}>{active ? '✓ '+labels[state] : labels[state]}</Txt>
            </Touch>
          })}
        </Row>
      </Stack>
      <Stack gap={8}>
        <ReportChoices value={filter} options={[[ 'all',t('الكل','All')],['activated',t('تفعيل حديث وواتساب','New access and WhatsApp')],
          ['recent',t('دخول حديث','Recent sign-ins')]] as const} onChange={choose}/>
        <Hint>{join(t('الفترة الأخيرة · خمسة أيام','Recent period · Five days'),days,t('القاهرة','Cairo'))}</Hint>
      </Stack>
      <Field label={t('بحث باسم الطالب أو الفرع','Find student or branch')} value={query}
        onChangeText={value => {setQuery(value);showPreview('')}}/>
      <Hint>{join(t('عدد الطلاب المعروضين','Students shown'),shown.length)}</Hint>
      <Rows p={p} key={filter} items={shown} limit={filter === 'activated' ? 5 : 12}
        empty={t('لا يوجد طلاب مطابقون','No matching students')} render={row => {
          const draft = preview === row.id && recent(row.activatedOn,asOf)
          const previewLabel = draft ? t('إخفاء المسودة','Hide draft') : t('معاينة واتساب','Preview WhatsApp')
          const open = t('ملف الطالب','Student profile')
          return <ListRow title={join(row.name,row.student.branch)}
            detail={join(row.activatedOn && activation+' '+fullDate(row.activatedOn,lang),
              row.lastLoginOn && last+' '+fullDate(row.lastLoginOn,lang))}
            status={<Tag label={labels[row.state]} tone={row.state === 'signedIn' ? 'green' : row.state === 'waiting' ? 'amber' : 'gray'}/>}
            action={recent(row.activatedOn,asOf) ?
              <Button compact variant="outline" label={previewLabel} accessibilityLabel={join(previewLabel,row.name)}
                onPress={() => showPreview(draft ? '' : row.id)}/> :
              <Button compact variant="outline" label={open} accessibilityLabel={join(open,row.name)}
                onPress={() => p.go('student',{id:row.id})}/>}>
            {draft && <Stack style={{padding:14,backgroundColor:c.indigoSoft,borderRadius:12}} gap={8}>
              <Txt weight="bold">{join(t('مسودة لأسرة','Draft for the family of'),row.name)}</Txt>
              <Hint>{t('تحقّق من هوية وليّ الأمر قبل التواصل. النسخ لا يرسل الرسالة.',
                'Verify the guardian before contacting them. Copying does not send the message.')}</Hint>
              <Txt selectable>{welcomeText(row.student,t)}</Txt>
              <CopyText draft p={p} text={welcomeText(row.student,t)} label={t('نسخ المسودة','Copy draft')}/>
            </Stack>}
          </ListRow>
        }}/>
      {!!shown.length && <Export p={p} title={join(title,fullDate(asOf,lang))} label={t('نسخ القائمة المعروضة','Copy displayed list')}
        rows={[[t('الطالب','Student'),t('الفرع','Branch'),t('الحالة','Status'),activation,last],
          ...shown.map(r => [r.name,r.student.branch,labels[r.state],r.activatedOn || '',r.lastLoginOn || ''])]}/>}
    </>}
  </Card>
}
