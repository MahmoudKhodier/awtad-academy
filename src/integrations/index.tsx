import React,{useEffect,useLayoutEffect,useRef,useState} from 'react'
import type {ScreenProps,T} from '../core/types'
import {monthName,normalize,shiftMonth,today} from '../core/time'
import {Button,c,Card,Choice,Field,Line,NoticeBox,Row,Section,Stack,Txt} from '../ui'
import {AttendanceRows,FinanceRows,ScheduleRows} from './details'
import {lessonLabel,person,stamp} from './labels'
import {ManagerQuestions} from './ZoomReview'
import type {IntegrationInput,IntegrationRequest,IntegrationResult,IntegrationStatus,Preview} from './client'
import {problem} from './feedback'
import {financeHeaders,linkState,onlineLessons,reconcile,scheduleHeaders} from './model'
export {ZoomReview} from './ZoomReview'

type Props=ScreenProps & {integration?:IntegrationRequest}
type Mode='links'|'attendance'|'finance'|'schedule'
const modes:Mode[]=['links','attendance','finance','schedule']
function modeName(mode:Mode,t:T) {
  switch (mode) {
    case 'links':return t('روابط زووم','Zoom links')
    case 'attendance':return t('مراجعة الحضور','Review attendance')
    case 'finance':return t('الملف المالي','Finance sheet')
    case 'schedule':return t('استيراد الجدول','Import schedule')
  }
}
function confirmed(action:'meeting'|'repair'|'schedule'|'link'|'unlink'|'finance'|'release'|'explain',t:T) {
  switch(action) {
    case 'meeting':return t('أُنشئ الاجتماع وحُفظ رابط الانضمام في الحصة.','Meeting created. Join link saved on the lesson.')
    case 'repair':return t('حُفظ رابط الاجتماع الحالي في الحصة.','The current meeting link was saved on the lesson.')
    case 'schedule':return t('حُفظت تعديلات الجدول.','Schedule changes saved.')
    case 'link':return t('تم ربط الملف للقراءة.','Spreadsheet linked for reading.')
    case 'unlink':return t('فُصل الملف. النسخ المؤرشفة باقية.','Disconnected. Archived copies are retained.')
    case 'finance':return t('حُفظت نسخة الشهر في الأرشيف.','Monthly copy saved in the archive.')
    case 'release':return t('انتهت المراجعة. راجع الحصة قبل إنشاء اجتماع.','Check complete. Review the lesson before creating a meeting.')
    case 'explain':return t('حُفظ التوضيح فقط.','Explanation saved.')
  }
}

export function IntegrationCentre(p:Props) {
  if (p.actor.role!=='manager') return null
  return <Manager key={p.actor.id+String(p.demo)} {...p}/>
}

function Manager(p:Props) {
  const {t,lang,data,demo,integration}=p
  const [mode,setMode]=useState<Mode>('links')
  const [month,setMonth]=useState(()=>today().slice(0,7))
  const [status,setStatus]=useState<IntegrationStatus>()
  const [preview,displayPreview]=useState<Preview>()
  const [checks,setChecks]=useState<Record<string,'active'|'missing'>>({})
  const openTicket=useRef<string|undefined>(undefined)
  const mounted=useRef(true)
  function setPreview(next?:Preview) {
    openTicket.current=next?.ticket
    displayPreview(next)
  }
  useLayoutEffect(()=>{
    mounted.current=true
    return ()=>{mounted.current=false;openTicket.current=undefined}
  },[])
  const [report,setReport]=useState<Extract<IntegrationResult,{kind:'attendance'}>>()
  const [archive,setArchive]=useState<Extract<IntegrationResult,{kind:'archive'}>>()
  const [offset,setOffset]=useState(0)
  const [busy,setBusy]=useState(false)
  const [search,setSearch]=useState('')
  const [limit,setLimit]=useState(12)
  const [file,setFile]=useState('')
  const [error,setError]=useState<{code:string;row?:number}>()
  const [notice,setNotice]=useState('')
  const lock=useRef(false)
  const locked=busy || p.busy
  const revision=data.revision
  const zoom=mode==='links' || mode==='attendance'
  const current=today().slice(0,7)
  const link=status?.link
  const updateView=(next:Mode,date:string)=>{
    setMode(next);setMonth(date);setOffset(0);setPreview(undefined);setReport(undefined)
    setArchive(undefined);setNotice('');setError(undefined);setLimit(12);setSearch('')
  }
  async function run(input:IntegrationInput):Promise<IntegrationResult|undefined> {
    if (demo || !integration || lock.current || !mounted.current) return
    if (input.action==='confirm') {
      if (input.ticket!==openTicket.current) return
      openTicket.current=undefined
    }
    lock.current=true
    setBusy(true);setError(undefined);setNotice('')
    try {
      const result=await integration(input)
      if (!mounted.current) return
      if (!result) throw new Error('NETWORK')
      if (input.action==='confirm') setPreview(undefined)
      switch (result.kind) {
        case 'status':setStatus(result);break
        case 'error':
          setError(result)
          if (result.code==='ZOOM_UNCERTAIN') {
            const next=await integration({action:'status'})
            if (next?.kind==='status') setStatus(next)
          }
          break
        case 'saved':
        case 'done':{
          setNotice(confirmed(result.action,t)+' '+stamp(p,result.kind==='done'?result.at:new Date().toISOString()))
          if (result.kind==='done' && result.action!=='explain') {
            setFile('')
            const next=await integration({action:'status'})
            if (next?.kind==='status') setStatus(next)
            else setError({code:'NETWORK'})
          }
          break
        }
        case 'active':
          if (input.action==='meeting') setChecks(prev=>({...prev,[input.lessonId]:'active'}))
          setNotice(t('الاجتماع موجود في زووم','Meeting found in Zoom')+' · '+result.meetingId)
          break
        case 'meeting':
          if (result.plan.replace) setChecks(prev=>({...prev,[result.plan.lessonId]:'missing'}))
          setPreview(result)
          break
        case 'attendance':setReport(result);if (input.action==='attendance') setOffset(input.offset);break
        case 'archive':setArchive(result);break
        default:setPreview(result);setArchive(undefined)
      }
      return result
    } catch(e) {
      setError({code:e instanceof Error?e.message:'NETWORK'})
      if (input.action==='confirm') setPreview(undefined)
    } finally { lock.current=false;setBusy(false) }
  }
  // Status only reads local settings. A provider is contacted only by a named
  // button. A demo remains local even when a request prop was supplied.
  useEffect(()=>{if (!demo && integration) void run({action:'status'})},[demo,!!integration])
  useLayoutEffect(()=>{setPreview(undefined);setReport(undefined);setOffset(0);setChecks({})},[revision])
  const calendar=onlineLessons(data,month,true).filter(l=>
    normalize([lessonLabel(p,l),...l.studentIds.map(id=>person(p,id))].join(' ')).includes(normalize(search)))
    .sort((a,b)=>Number(linkState(b)==='missing')-Number(linkState(a)==='missing'))
  const missing=calendar.filter(l=>linkState(l)==='missing' || checks[l.id]==='missing').length
  const selected=preview?.kind==='meeting'?data.lessons.find(l=>l.id===preview.plan.lessonId):undefined
  const monthPicker=<Row wrap style={{justifyContent:'space-between'}}>
    <Button compact variant="outline" label={t('السابق','Previous')} disabled={locked} onPress={()=>updateView(mode,shiftMonth(month,-1))}/>
    <Txt weight="bold">{monthName(month,lang)}</Txt>
    <Button compact variant="outline" label={t('التالي','Next')} disabled={locked} onPress={()=>updateView(mode,shiftMonth(month,1))}/>
  </Row>
  const confirm=(label:string,ticket?:string)=>!demo && !!ticket &&
    <Button label={label} disabled={locked} onPress={()=>run({action:'confirm',ticket})}/>
  const back=<Button variant="outline" label={t('الرجوع دون تنفيذ','Back without applying')} disabled={locked}
    onPress={()=>{setPreview(undefined);setError(undefined)}}/>
  // The local role switch can open only the first active teacher. Keep the
  // example actionable, even at a month boundary or with many classes.
  const demoTeacher=demo && data.people.find(p=>p.role==='teacher' && p.active)
  const demoAttendance=demoTeacher && mode==='attendance' ? onlineLessons(data,month,false)
    .filter(l=>l.teacherId===demoTeacher.id).slice(-6).reverse().flatMap(l=>reconcile(data,l,'missingLink')) : []
  const demoLesson=demo && calendar[0]
  const attempted=status?.attempts??[]
  const describe=(id:string)=>{
    const lesson=data.lessons.find(l=>l.id===id)
    return lesson ? lessonLabel(p,lesson) : id
  }
  return <Stack testID="integration-centre">
    <Section title={t('زووم وجداول Google','Zoom and Google Sheets')} subtitle={t('أدوات المدير · بتوقيت القاهرة','Manager tools · Cairo time')}/>
    {demo ? <NoticeBox text={t('تجربة محلية بلا اتصال بزووم أو Google. تُحفظ أسئلة الحضور والردود على هذا الجهاز فقط.','Local demo. Attendance questions and replies stay on this device. No Zoom or Google requests.')}/> :
      <Row wrap style={{justifyContent:'space-between'}}>
        <Txt size={14} color={c.muted}>{status?
          (zoom?'Zoom':'Google Sheets')+' · '+((zoom?status.zoom:status.sheets)?t('مفعّل على الخادم','Enabled on server'):t('غير مفعّل','Disabled')):
          busy?t('جارٍ تحميل الإعدادات…','Loading settings…'):t('الإعدادات غير متاحة','Settings unavailable')}</Txt>
        <Button compact variant="outline" label={t('تحديث الإعدادات','Refresh settings')} disabled={!integration || locked || !!preview}
          onPress={()=>run({action:'status'})}/>
      </Row>}
    {!preview && <Row wrap>{modes.map(name=><Choice key={name} label={modeName(name,t)} selected={mode===name}
      disabled={locked} onPress={()=>{if(mode!==name)updateView(name,current)}}/>)}</Row>}
    {!!error && <NoticeBox tone="error" text={(error.row?t('صف','Row')+' '+error.row+' · ':'')+problem(error.code,t)}/>}
    {!!notice && <NoticeBox tone="success" text={notice}/>}
    {busy && <Txt accessibilityLiveRegion="polite">{t('جارٍ تنفيذ طلبك…','Working on your request…')}</Txt>}
    {!demo && status && !(zoom?status.zoom:status.sheets) &&
      <NoticeBox text={t('اطلب من مسؤول الخادم تفعيل الخدمة وتحديد صلاحيات القراءة أو الاستضافة.','Ask the administrator to enable the service and assign read or hosting access.')}/>}
    {preview ? <Card>
      <Section title={t('راجع قبل التأكيد','Review before confirming')} action={back}/>
      {'file' in preview && <Stack gap={3}><Txt weight="bold" natural>{preview.title}</Txt><Txt selectable size={14} natural>{preview.file}</Txt></Stack>}
      {preview.kind==='meeting' && !!selected && <Stack>
        {preview.plan.replace && <NoticeBox text={t('لم يجد زووم الاجتماع. سيحل رابط جديد محل الرابط الحالي.','Zoom could not find the meeting. A new link will replace the current one.')+' '+preview.plan.replace}/>}
        <Txt weight="bold">{lessonLabel(p,selected)}</Txt>
        <Txt>{t('سيصل إلى زووم عنوان الاجتماع والموعد والمدة وحساب المضيف فقط.','Zoom receives the meeting title, start, duration and host account.')}</Txt>
        <Txt natural>{preview.plan.topic}</Txt><Txt natural>{preview.plan.host}</Txt>
        <Txt>{preview.plan.duration} {t('دقيقة · غرفة انتظار · الدخول بعد المضيف','min · Waiting room · Host starts first')}</Txt>
        <Txt>{t('سيظهر رابط الانضمام للمعلّم والأسر المصرّح لها.','The teacher and eligible families will see the join link.')}</Txt>
        {confirm(t('إنشاء اجتماع زووم وحفظ الرابط','Create Zoom meeting and save link'),preview.ticket)}
      </Stack>}
      {preview.kind==='repair' && <Stack>
        <Txt>{t('وجد زووم رابطًا محدثًا للاجتماع الحالي. لن يُنشأ اجتماع جديد.','Zoom found an updated join link for this meeting. No new meeting will be created.')}</Txt>
        <Txt>{describe(preview.lessonId)} · {preview.meetingId}</Txt>
        <Txt natural selectable>{preview.meetingUrl}</Txt>
        {confirm(t('حفظ الرابط الحالي في الحصة','Save current link on lesson'),preview.ticket)}
      </Stack>}
      {preview.kind==='release' && <Stack>
        <NoticeBox text={t('افحص حساب المضيف أولًا. إذا وجدت الاجتماع، أضف رابطه إلى الجدول يدويًا. هذا الإجراء يسمح بطلب جديد ولا يحذف اجتماعًا.','Check the host account first. If the meeting exists, add its link manually. This allows another request without deleting any meeting.')}/>
        <Txt>{describe(preview.lessonId)}</Txt>
        {confirm(t('راجعت زووم وأؤكد إنهاء المراجعة','I checked Zoom and completed the review'),preview.ticket)}
      </Stack>}
      {preview.kind==='link' && <Stack>
        <Txt>{t('سيُستخدم الملف للقراءة فقط للمالية والجدول.','Read-only access for finance and scheduling.')}</Txt>
        {link && <Txt>{t('سيحل محل','Replaces')} · {link.title}</Txt>}
        {confirm(t('تأكيد ربط الملف','Confirm file link'),preview.ticket)}
      </Stack>}
      {preview.kind==='unlink' && <Stack><Txt>{t('ستبقى النسخ المؤرشفة.','Archived copies will remain.')}</Txt>
        {confirm(t('فصل الملف','Disconnect file'),preview.ticket)}</Stack>}
      {preview.kind==='finance' && <Stack>
        <Txt>{t('نسخة محلية للقراءة فقط. لن تُضاف أي حركة إلى الدفاتر.','Read-only local copy. No entries will be posted to the ledger.')}</Txt>
        <FinanceRows p={p} rows={preview.rows}/>
        {preview.ticket ? confirm(t('أرشفة شهر','Archive month')+' '+monthName(preview.month,lang),preview.ticket):
          <NoticeBox text={t('توجد نسخة مؤرشفة لهذا الشهر.','A copy for this month already exists.')}/>}
      </Stack>}
      {preview.kind==='schedule' && <Stack>
        <ScheduleRows p={p} rows={preview.rows} unchanged={preview.unchanged}/>
        {preview.ticket ? confirm(t('تطبيق تغييرات الجدول','Apply schedule changes')+' · '+preview.rows.length,preview.ticket):
          <NoticeBox text={t('لا تغييرات مطلوبة.','No changes needed.')}/>}
      </Stack>}
    </Card> : <>
      {mode==='attendance' && <ManagerQuestions p={p} locked={locked}/>}
      {zoom && <Card>
        {monthPicker}
        {mode==='links' ? <Stack>
          {!!attempted.length && <Stack>
            <Section title={t('افحص هذه الاجتماعات قبل التكرار','Check before retrying')}/>
            {attempted.map(a=><Stack key={a.lessonId} gap={5}>
              <Txt>{describe(a.lessonId)} · {stamp(p,a.started)} · {a.meeting??t('النتيجة غير معروفة','Outcome unknown')}</Txt>
              <Button compact variant="outline" label={t('مراجعة الطلب المعلّق','Review unresolved request')} disabled={locked}
                onPress={()=>run({action:'release',revision,lessonId:a.lessonId})}/>
            </Stack>)}
          </Stack>}
          <Section title={t('رابط مفقود أو غير متاح','Missing or unavailable link')+' · '+missing+' / '+calendar.length}/>
          <Field label={t('ابحث باسم المعلّم أو الطالب','Find teacher or student')} value={search}
            editable={!locked} onChangeText={value=>{setSearch(value);setLimit(12)}}/>
          {!calendar.length && <Txt>{t('لا توجد حصص مطابقة في الشهر.','No matching lessons this month.')}</Txt>}
          {calendar.slice(0,limit).map(l=>{
            const state=linkState(l)
            return <Stack key={l.id} gap={6}>
              <Line/><Txt weight="medium">{lessonLabel(p,l)}</Txt>
              <Txt size={14}>{l.studentIds.map(id=>person(p,id)).join('، ')} · {l.duration} {t('دقيقة','min')}</Txt>
              <Row wrap style={{justifyContent:'space-between'}}>
                <Txt color={state==='missing' || checks[l.id]==='missing'?c.amber:c.blue}>
                  {checks[l.id]==='missing'?t('لم يجد زووم الاجتماع','Zoom meeting not found'):
                  checks[l.id]==='active'?t('اجتماع موجود','Meeting found'):
                  state==='missing'?t('بلا رابط','Missing link'):state==='zoom'?
                  t('رابط زووم غير مفحوص','Zoom link unchecked'):t('رابط آخر أو رقم مختلف','Other link or mismatched number')}</Txt>
                {state!=='other' && <Button compact disabled={locked || !status?.zoom || attempted.some(a=>a.lessonId===l.id)}
                  label={state==='missing'?(l.meetingId?t('فحص الرقم لدى زووم','Check number with Zoom'):t('معاينة إنشاء الرابط','Preview creation')):t('فحص الرابط لدى زووم','Check link with Zoom')}
                  variant={state==='missing'?'soft':'outline'} onPress={()=>run({action:'meeting',revision,lessonId:l.id})}/>}
              </Row>
            </Stack>
          })}
          {calendar.length>limit && <Button variant="outline" label={t('عرض المزيد','Show more')} onPress={()=>setLimit(limit+12)}/>}
        </Stack> : <Stack>
          {demo ? <Txt>{demoAttendance.length
            ? t('مثال من حصص المعلّم التجريبي. اطلب توضيحًا ثم افتح حساب المعلّم على الجهاز نفسه.','Examples for the demo teacher. Ask for clarification, then open the teacher account on this device.')
            : t('لا توجد حصص منتهية هذا الشهر. اختر الشهر السابق.','No finished lessons this month. Choose the previous month.')}</Txt>
            : <Txt>{t('يُطلب تقرير زووم للحصص المنتهية فقط. ستظهر ست حصص في كل صفحة.','Read Zoom reports for finished lessons, six lessons per page.')}</Txt>}
          {!demo && <Button label={t('قراءة تقارير زووم للشهر','Read monthly Zoom reports')} disabled={locked || !status?.zoom}
            onPress={()=>run({action:'attendance',month,revision,offset:0})}/>}
          {demo && !!demoAttendance.length && <AttendanceRows rows={demoAttendance} p={p} locked={locked} run={run}/>}
          {report && <Stack>
            <Txt weight="bold">{report.total ? (offset+1)+'–'+(report.next??report.total)+' / '+report.total : t('لا توجد حصص منتهية.','No finished lessons.')}</Txt>
            <AttendanceRows rows={report.rows} p={p} locked={locked} run={run}/>
            <Row wrap>
              {offset>0 && <Button variant="outline" disabled={locked} label={t('الحصص السابقة','Previous lessons')}
                onPress={()=>run({action:'attendance',month,revision,offset:Math.max(offset-6,0)})}/>}
              {report.next!==undefined && <Button disabled={locked} label={t('قراءة الحصص التالية','Read next lessons')}
                onPress={()=>run({action:'attendance',month,revision,offset:report.next!})}/>}
            </Row>
          </Stack>}
        </Stack>}
      </Card>}
      {!zoom && <Card>
        <Section title={t('ملف Google Sheets مشترك للمالية والجدول','Google Sheets file for finance and scheduling')}/>
        {link && <Stack gap={4}>
          <Txt weight="bold" natural>{link.title}</Txt><Txt selectable natural size={14}>{link.file}</Txt>
          <Button variant="text" compact label={t('مراجعة فصل الملف','Review disconnection')} disabled={locked} onPress={()=>run({action:'unlink'})}/>
        </Stack>}
        {!demo && <Stack gap={8}>
          <Field label={link?t('رابط ملف بديل','Replacement file link'):t('رابط الملف المسموح به','Approved spreadsheet link')}
            keyboardType="url" autoCorrect={false} autoCapitalize="none" value={file} onChangeText={setFile}
            editable={!locked && !!status?.sheets} maxLength={1024}/>
          <Button compact variant={link?'outline':'primary'} label={t('قراءة اسم الملف من Google','Read file name from Google')}
            disabled={locked || !file.trim() || !status?.sheets} onPress={()=>run({action:'link',file:file.trim()})}/>
        </Stack>}
        <Line/>
        {mode==='finance' ? <Stack>
          <Section title={t('مالية الشهر الحالي','Current month finances')} subtitle={'Finance '+current}/>
          <Txt selectable natural size={14}>{financeHeaders.join(' · ')}</Txt>
          <Txt size={14}>{t('المبلغ بأصغر وحدة نقدية، مثل القرش أو السنت.','Use the smallest currency unit, such as piastres or cents.')}</Txt>
          {demo ? <FinanceRows p={p} rows={[{date:current+'-01',reference:'DEMO',direction:'income',description:t('مثال حسابي فقط','Illustration only'),amountMinor:'101',currency:'EGP'}]}/> :
            <Button label={t('قراءة الشهر من Google','Read month from Google')} disabled={locked || !status?.sheets || !link} onPress={()=>run({action:'finance'})}/>}
          {!!status?.archives.length && <Section title={t('النسخ المؤرشفة','Archived copies')}/>}
          {status?.archives.map(a=><Button key={a.id} variant="outline" compact disabled={locked}
            label={monthName(a.month,lang)+' · '+a.title+' · '+stamp(p,a.saved)} onPress={()=>run({action:'archive',id:a.id})}/>)}
          {archive && <Stack key={archive.archive.id}>
            <Txt weight="bold">{archive.archive.title} · {stamp(p,archive.archive.saved)} · {person(p,archive.archive.actor)}</Txt>
            <FinanceRows p={p} rows={archive.rows}/>
            <Button variant="text" label={t('إغلاق النسخة','Close copy')} onPress={()=>setArchive(undefined)}/>
          </Stack>}
        </Stack> : <Stack>
          <Section title={t('معاينة جدول الشهر','Preview monthly timetable')} subtitle="Schedule"/>
          {monthPicker}
          <Txt selectable natural size={14}>{scheduleHeaders.join(' · ')}</Txt>
          <Txt size={14}>{t('ضع حصص الشهر المختار فقط، بالتوقيت المحلي للقاهرة. افصل رموز الطلاب بفاصلة إنجليزية.','Use only the chosen month, in Cairo time. Separate student IDs with commas.')}</Txt>
          {demo ? demoLesson ? <ScheduleRows p={p} rows={[{lesson:demoLesson}]} unchanged={0}/> :
            <Txt>{t('اختر شهرًا به حصص للمعاينة.','Choose a month with lessons to preview.')}</Txt> :
            <Button label={t('قراءة الجدول من Google ومعاينته','Read and preview schedule from Google')}
              disabled={locked || !link || !status?.sheets} onPress={()=>run({action:'schedule',month,revision})}/>}
        </Stack>}
      </Card>}
    </>}
  </Stack>
}
