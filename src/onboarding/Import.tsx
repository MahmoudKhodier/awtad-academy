import React, {useEffect, useRef, useState} from 'react'
import {Download, FileSpreadsheet, RefreshCw} from 'lucide-react-native'
import type {Activity, Mutation, ScreenProps} from '../core/types'
import {uid} from '../core/time'
import {ActivityInput, Metrics, StaffInput} from '../office/common'
import {Button, Card, Choice, Field, Line, NoticeBox, Row, Section, Stack, Tag, Txt, c} from '../ui'
import type {AccountsResult, Invite} from './client'
import {detect, fieldNames, studentFields, studentRows, teamFields, teamRows, templateSheets, type Source, type StudentField, type TeamField} from './columns'
import {appAddress, Invites} from './Invites'
import {demoAccounts, hasWork, maxStudents, maxTeam, planImport, reportOf, type ImportInput, type Report} from './plan'
import {accountsProblem, noteText, noteWhere} from './text'
import {readPasted, SheetError, writeWorkbook, type Sheet} from './xlsx'

const needed:StudentField[] = ['student','guardian','phone','teacher']
function readProblem(error:unknown,t:ScreenProps['t']) {
  const reason = error instanceof SheetError ? error.reason : ''
  if (reason==='locked') return t('الملف محمي بكلمة سر أو بصيغة xls القديمة. احفظه كـ «Excel Workbook ‎.xlsx» دون كلمة سر.','This file is password protected or an old .xls. Save it as an Excel .xlsx without a password.')
  if (reason==='size') return t('الملف كبير. ارفع حتى ٢٠٠٠ طالب في المرة.','The file is too large. Upload up to 2,000 students at a time.')
  if (reason==='format') return t('لم نتعرف على الملف. اختر ملف Excel بصيغة xlsx أو CSV.','We couldn’t read this file. Choose an Excel .xlsx or CSV file.')
  return t('تعذّر فتح الملف. جرّب نسخ الجدول من Excel ولصقه هنا.','Couldn’t open the file. Try copying the table from Excel and pasting it here.')
}

export function ImportScreen(p:ScreenProps) {
  const {t,data,demo,accounts,go} = p
  const [source,setSource] = useState<{name:string; found:Source}>()
  const [activity,setActivity] = useState<Activity>('online')
  const [teacherId,setTeacher] = useState('')
  const [pasting,setPasting] = useState(false), [pasted,setPasted] = useState('')
  const [report,setReport] = useState<{revision:number; report:Report}>()
  const [reviewed,setReviewed] = useState(false)
  const [error,setError] = useState(''), [notice,setNotice] = useState('')
  const [busy,setBusy] = useState(false)
  const [limit,setLimit] = useState(8), [preview,setPreview] = useState(false), [picking,setPicking] = useState<StudentField>()
  const [done,setDone] = useState<{report:Report; invites:Invite[]; appUrl?:string}>()
  const lock = useRef(false), mounted = useRef(true), latest = useRef(0)
  useEffect(() => {mounted.current = true; return () => {mounted.current = false}},[])
  const found = source?.found
  const input:ImportInput|undefined = found && {students:studentRows(found),team:teamRows(found),defaults:{activity,...(teacherId && {teacherId})}}
  const missingTeachers = !!input?.students.some(r => !r.teacher)
  const missingActivity = !!input?.students.some(r => !r.activity)
  const stale = !!report && report.revision!==data.revision

  function open(name:string,sheets:Sheet[]) {
    const next = detect(sheets)
    setNotice('')
    if (!next.students && !next.team) {
      setError(t('لم نجد عمود «اسم الطالب» ومعه عمود آخر معروف. راجع صف العناوين أو استخدم الملف الجاهز.','We couldn’t find a Student name column with another known column. Check the heading row or use our template.'))
      return
    }
    setError(''); setPasting(false); setDone(undefined); setSource({name,found:next})
  }
  async function pick() {
    if (lock.current) return
    try {
      const {pickSheets} = require('./files') as typeof import('./files')
      const file = await pickSheets()
      if (file && mounted.current) open(file.name,file.sheets)
    } catch (e) {if (mounted.current) {setNotice(''); setError(readProblem(e,t))}}
  }
  function paste() {
    try {open(t('جدول ملصوق','Pasted table'),readPasted(pasted))} catch (e) {setError(readProblem(e,t))}
  }
  async function template(example:boolean) {
    try {
      const {saveWorkbook} = require('./files') as typeof import('./files')
      await saveWorkbook(writeWorkbook(templateSheets(example)),example ? 'awtad-example.xlsx' : 'awtad-students.xlsx',t('ملف الطلاب','Students file'))
      setNotice(t('جاهز. املأ صفًا لكل طالب ثم ارجع وارفعه هنا.','Ready. Fill in one row per student, then come back and upload it.'))
    } catch {setError(t('تعذّر حفظ الملف على هذا الجهاز.','Couldn’t save the file on this device.'))}
  }
  const local = () => planImport(input!,data,demoAccounts(data),{id:uid,author:p.actor.id,now:new Date().toISOString()})
  function answer(result:AccountsResult|undefined) {
    if (!mounted.current) return
    if (!result || result.kind==='error') setError(accountsProblem(result?.code ?? 'NETWORK',t))
    return result
  }
  async function check() {
    if (!input || lock.current) return
    if (input.students.length>maxStudents || input.team.length>maxTeam) {setError(readProblem(new SheetError('size'),t)); return}
    const turn = ++latest.current
    lock.current = true; setBusy(true); setError(''); setReviewed(false); setReport(undefined); setLimit(8)
    try {
      if (demo) setReport({revision:data.revision,report:reportOf(local())})
      else {
        const result = answer(await accounts?.({action:'check',revision:data.revision,input}))
        if (result?.kind==='report' && turn===latest.current && mounted.current) setReport(result)
      }
    } finally {lock.current = false; if (mounted.current) setBusy(false)}
  }
  // Check again whenever the file, a column or a default changes. Nothing is saved.
  const key = source && JSON.stringify([source.name,found?.students?.map,found?.team?.map,activity,teacherId])
  useEffect(() => {if (key) void check()},[source,key])

  async function commit() {
    if (!input || !report || stale || lock.current) return
    lock.current = true; setBusy(true); setError('')
    try {
      if (demo) {
        const plan = local()
        const changes:Mutation[] = [...plan.people.map(record => ({collection:'people' as const,record})),
          ...[...plan.students,...plan.filled].map(record => ({collection:'students' as const,record})),
          ...plan.subscriptions.map(record => ({collection:'subscriptions' as const,record})),
          ...plan.balances.map(record => ({collection:'entries' as const,record}))]
        if (await p.save(changes) && mounted.current) {setDone({report:report.report,invites:[]}); setSource(undefined); setReport(undefined)}
        return
      }
      const result = answer(await accounts?.({action:'import',revision:report.revision,input}))
      if (result?.kind==='changed' && mounted.current) {
        setDone({report:result.report ?? report.report,invites:result.invites,appUrl:result.appUrl})
        setSource(undefined); setReport(undefined); setPasted('')
      } else setReport(undefined)
    } finally {lock.current = false; if (mounted.current) setBusy(false)}
  }
  const remap = (field:StudentField,at:number|undefined) => {
    if (!found?.students) return
    const map = {...found.students.map}
    for (const name of studentFields) if (at!==undefined && map[name]===at) delete map[name]
    if (at===undefined) delete map[field]; else map[field] = at
    setPicking(undefined)
    setSource({...source!,found:{...found,students:{...found.students,map}}})
  }
  const waiting = busy || p.busy
  const summary = report?.report
  const errors = summary ? new Set(summary.problems.map(n => n.sheet+n.row)).size : 0
  const counted = (r:Report) => [
    [t('طلاب جدد','New students'),r.counts.students],[t('حسابات أسر','Family accounts'),r.counts.guardians],
    [t('فريق جديد','New staff'),r.counts.staff],[t('حسابات فريق','Staff accounts'),r.counts.staffAccounts],
    [t('اشتراكات','Subscriptions'),r.counts.subscriptions],[t('أرصدة سابقة','Previous balances'),r.counts.balances],
    [t('موجود من قبل','Already added'),r.rows.filter(x => x.state==='existing').length],
  ].filter(([,n],i) => i<2 || Number(n)>0) as [string,number][]

  if (done) return <Stack>
    <Card>
      <Section title={t('تمت الإضافة','Added')}/>
      <Metrics items={counted(demo ? {...done.report,counts:{...done.report.counts,guardians:0,staffAccounts:0}} : done.report).filter(([,n],i) => !i || n>0)}/>
      {!!done.report.problems.length && <NoticeBox text={t('لم تُضف الصفوف التي تحتاج تصحيحًا. صحّحها في نفس الملف وارفعه مرة أخرى، ولن يتكرر من أُضيف.',
        'Rows that need fixing were left out. Correct them in the same file and upload it again. Nobody is added twice.')}/>}
      {demo && <NoticeBox text={t('هذه نسخة تجريبية على جهازك. بعد تشغيل خادم الأكاديمية، تظهر هنا دعوة واتساب لكل أسرة ومعلم ليفتح الرابط ويختار كلمة المرور.',
        'This demo stays on your device. With the academy server running, a WhatsApp invitation appears here for each family and teacher.')}/>}
      <Row wrap>
        <Button label={t('عرض الطلاب','View students')} onPress={() => go('roster')}/>
        <Button variant="outline" label={t('رفع ملف آخر','Upload another file')} onPress={() => setDone(undefined)}/>
      </Row>
    </Card>
    {!!done.invites.length && <Invites p={p} invites={done.invites} base={appAddress(done.appUrl)} close={() => setDone({...done,invites:[]})}/>}
  </Stack>

  const columns = found?.students
  return <Stack>
    <Card>
      <Section title={t('إضافة الطلاب والأسر من Excel','Add students and families from Excel')}
        subtitle={t('صف واحد لكل طالب. نراجع الملف معك قبل حفظ أي شيء.','One row per student. You review everything before it is saved.')}/>
      {!source && <Txt>{t('ارفع الملف الذي تعمل به الآن، أو نزّل ملفًا جاهزًا واملأه. الأعمدة الأساسية: اسم الطالب، ولي الأمر، الموبايل، المعلم.',
        'Upload the file you already use, or download a ready one. The main columns are student, guardian, mobile and teacher.')}</Txt>}
      <Row wrap>
        <Button icon={FileSpreadsheet} label={source ? t('اختيار ملف آخر','Choose another file') : t('اختيار ملف Excel','Choose Excel file')}
          variant={source?'outline':'primary'} disabled={waiting} onPress={() => void pick()}/>
        {!source && <Button variant="outline" label={t('لصق من Excel','Paste from Excel')} onPress={() => setPasting(!pasting)}/>}
      </Row>
      {!source && <Row wrap gap={6}>
        <Button compact variant="text" icon={Download} label={t('تنزيل ملف جاهز','Download template')} onPress={() => void template(false)}/>
        <Button compact variant="text" icon={Download} label={t('مثال مملوء','Filled example')} onPress={() => void template(true)}/>
      </Row>}
      {pasting && !source && <Stack gap={8}>
        <Field multiline label={t('حدّد الجدول في Excel مع صف العناوين، انسخه ثم الصقه هنا','Copy the table from Excel, including headings, and paste it here')}
          value={pasted} onChangeText={setPasted} autoCorrect={false} style={{maxHeight:180}}/>
        <Row><Button compact disabled={!pasted.trim()} label={t('مراجعة الجدول','Review table')} onPress={paste}/></Row>
      </Stack>}
      {!!notice && <NoticeBox tone="success" text={notice}/>}
      {!!error && <NoticeBox tone="error" text={error}/>}
    </Card>

    {source && input && <Card>
      <Section title={source.name} subtitle={[columns && input.students.length+' '+t('صف طلاب','student rows'),found?.team && input.team.length+' '+t('من الفريق','team rows')].filter(Boolean).join(' · ')}/>
      {columns && <Stack gap={8}>
        <Txt weight="medium">{t('الأعمدة التي تعرفنا عليها','Columns we recognised')}</Txt>
        <Row wrap gap={6}>{studentFields.filter(f => columns.map[f]!==undefined || needed.includes(f)).map(f =>
          <Choice key={f} outlined selected={columns.map[f]!==undefined} disabled={waiting}
            label={t(...fieldNames[f])+(columns.map[f]===undefined ? ' · '+t('غير موجود','missing') : '')} onPress={() => setPicking(picking===f?undefined:f)}/>)}</Row>
        <Txt size={14} color={c.muted}>{t('لو عمود غلط أو ناقص، اضغط عليه واختر العمود الصحيح.','If a column is wrong or missing, press it and choose the right one.')}</Txt>
        {picking && <Stack gap={8} style={{backgroundColor:c.pale,borderRadius:14,padding:12}}>
          <Txt weight="medium">{t('أي عمود فيه ','Which column has ')+t(...fieldNames[picking])+t('؟','?')}</Txt>
          <Row wrap gap={6}>{columns.header.map((h,i) => h && <Choice key={i} label={h} selected={columns.map[picking]===i} onPress={() => remap(picking,i)}/>)}
            <Button compact variant="text" label={t('غير موجود في ملفي','Not in my file')} onPress={() => remap(picking,undefined)}/></Row>
        </Stack>}
      </Stack>}
      {columns && missingActivity && <ActivityInput t={t} value={activity} onChange={setActivity}/>}
      {columns && missingTeachers && data.people.some(x => x.role==='teacher' && x.active) && <Stack gap={6}>
        <Txt weight="medium">{t('معلم الصفوف التي ليس فيها معلم','Teacher for rows without one')}</Txt>
        <StaffInput p={p} teacher people={data.people.filter(x => x.role==='teacher' && x.active)} value={teacherId} onChange={setTeacher}/>
      </Stack>}
    </Card>}

    {source && waiting && !summary && <Card><Txt accessibilityLiveRegion="polite">{t('نراجع الملف…','Checking the file…')}</Txt></Card>}
    {source && !waiting && !summary && <Card><Row><Button icon={RefreshCw} label={t('مراجعة الملف مرة أخرى','Check the file again')} onPress={() => void check()}/></Row></Card>}
    {summary && <Card testID="import-report">
      <Section title={t('نتيجة المراجعة','Review')} subtitle={t('لم يُحفظ شيء بعد.','Nothing is saved yet.')}/>
      <Metrics items={counted(summary)}/>
      {!!summary.problems.length && <Stack gap={8}>
        <Txt weight="bold" color={c.danger}>{t('صفوف تحتاج تصحيحًا · ','Rows to fix · ')+errors}</Txt>
        {summary.problems.slice(0,limit).map((n,i) => <Stack key={i} gap={1} style={{borderTopWidth:1,borderTopColor:c.line,paddingTop:8}}>
          <Txt weight="medium">{noteWhere(n,t)}{n.value ? ' · '+n.value : ''}</Txt><Txt size={14} color={c.muted}>{noteText(n,t)}</Txt></Stack>)}
      </Stack>}
      {!!summary.concerns.length && <Stack gap={8}>
        <Txt weight="bold" color={c.amber}>{t('راجع قبل الحفظ · ','Check before saving · ')+summary.concerns.length}</Txt>
        {summary.concerns.slice(0,limit).map((n,i) => <Txt key={i} size={15}>{noteWhere(n,t)+' · '+noteText(n,t)}</Txt>)}
      </Stack>}
      {Math.max(summary.problems.length,summary.concerns.length)>limit && <Button compact variant="outline" label={t('عرض كل الملاحظات','Show all notes')} onPress={() => setLimit(9999)}/>}
      <Row><Button compact variant="text" label={preview ? t('إخفاء الصفوف','Hide rows') : t('عرض الصفوف كما فهمناها','Show rows as we read them')} onPress={() => setPreview(!preview)}/></Row>
      {preview && summary.rows.slice(0,limit>100?300:40).map(r => <Row key={r.sheet+r.row} wrap style={{borderTopWidth:1,borderTopColor:c.line,paddingTop:8}}>
        <Stack gap={0} style={{flexGrow:1,flexShrink:1,flexBasis:220}}><Txt weight="medium">{r.row+' · '+r.name}</Txt><Txt size={14} color={c.muted}>{r.detail}</Txt></Stack>
        <Tag label={{new:t('جديد','New'),update:t('إضافة بيانات','Adds details'),existing:t('موجود','Already added'),error:t('يحتاج تصحيحًا','Needs fixing')}[r.state]}
          tone={{new:'green',update:'amber',existing:'gray',error:'red'}[r.state] as 'green'}/>
      </Row>)}
      <Line/>
      {stale ? <NoticeBox text={accountsProblem('CONFLICT',t)}/> : hasWork(summary) ? <>
        <Choice outlined selected={reviewed} disabled={waiting} onPress={() => setReviewed(!reviewed)}
          label={t('راجعت الأسماء، وأرقام أولياء الأمور تخص أبناءهم','I checked the names, and each mobile belongs to that child’s guardian')}/>
        <Row><Button disabled={!reviewed || waiting} label={errors ? t('إضافة الصفوف السليمة','Add the correct rows') : t('إضافة الكل','Add all')} onPress={() => void commit()}/></Row>
        {!!errors && <Txt size={14} color={c.muted}>{t('نضيف السليم الآن. صحّح الباقي في نفس الملف وارفعه مرة أخرى، ولن يتكرر أحد.','We add the correct rows now. Fix the rest in the same file and upload it again. Nobody is added twice.')}</Txt>}
      </> : <NoticeBox text={summary.problems.length ? t('صحّح الصفوف في الملف ثم ارفعه مرة أخرى.','Fix these rows in the file, then upload it again.') :
        t('كل من في الملف موجود بالفعل.','Everyone in this file has already been added.')}/>}
      {stale && <Row><Button icon={RefreshCw} label={t('مراجعة الملف مرة أخرى','Check the file again')} onPress={() => void check()}/></Row>}
    </Card>}
  </Stack>
}
