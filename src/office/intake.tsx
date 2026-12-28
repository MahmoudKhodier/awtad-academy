import React, { useState } from 'react'
import { BookOpen, ClipboardList, ClipboardPenLine, Phone, UsersRound } from 'lucide-react-native'
import { ApplicantAvailability } from './ApplicantAvailability'
import type { Registration, Student } from '../core/types'
import { clockAt, fullDate, normalize, uid } from '../core/time'
import { Button, Card, Choice, Field, NoticeBox, Row, Stack, Tag, Txt, accents, c, useLayout } from '../ui'
import { Facts, Filters, Hint, ListRow, Missing, Rows, TeacherInput, Title, activityName, bothLanguages, join, listState, staffName, stale, timestamp, useSave, type P } from './common'
import { branchAlias, contactMatches, officeStudents, possibleDuplicates } from './lookup'
import { Handover } from './handoverView'
import { activeTeacher, processIntake } from './rules'
import { nextStudentCode } from './students'
import { IntakeDrafts, type ApplicationDraft } from './intakeDrafts'

function IntakeStatus({p,item}:{p:P;item:Registration}) {
  const {t} = p
  return <Tag label={({pending:t('جديد','New'),contacted:t('تم التواصل','Contacted'),accepted:t('مقبول','Accepted'),declined:t('مرفوض','Declined')})[item.status]}
    tone={({pending:'amber',contacted:'gray',accepted:'green',declined:'red'} as const)[item.status]}/>
}

function Program({p,item}:{p:P;item:Registration}) {
  const quran = item.activity==='online' || item.activity==='onsite'
  const Icon = quran ? BookOpen : UsersRound
  const colors = quran ? accents.quran : accents.people
  return <Row gap={6}>
    <Icon size={17} color={colors.solid}/>
    <Txt size={15} weight="medium" color={colors.ink}>{activityName(p.t,item.activity)}</Txt>
  </Row>
}

function ApplicantRow({p,item,first,showStart,archive}:{p:P;item:Registration;first:boolean;showStart:boolean;archive:boolean}) {
  const {t,lang,go} = p
  const {compact} = useLayout()
  return <Row wrap gap={8} style={first ? {padding:10,borderRadius:14,backgroundColor:accents.people.soft} :
    {borderTopColor:c.line,borderTopWidth:1,paddingVertical:12}}>
    <Stack gap={2} style={{flexBasis:250,flexGrow:1,flexShrink:1}}>
      {first && showStart && <Txt size={14} color={accents.people.ink} weight="bold">{t('ابدأ هنا','Start here')}</Txt>}
      <Row wrap gap={6} style={{justifyContent:'space-between'}}>
        <Txt size={18} weight="bold">{item.name}</Txt>
        <IntakeStatus p={p} item={item}/>
      </Row>
      <Program p={p} item={item}/>
      {!!(item.guardian || item.branch) && <Hint>{join(item.guardian && t('ولي الأمر · ','Guardian · ')+item.guardian,item.branch)}</Hint>}
      <Row wrap gap={10}>
        {!!item.phone && <Row gap={5} style={{maxWidth:'100%'}}>
          <Phone size={15} color={accents.people.solid}/>
          <Txt size={14} selectable style={{writingDirection:'ltr'}}>{item.phone}</Txt>
        </Row>}
        <Hint>{compact ? fullDate(clockAt(new Date(item.createdAt)).date,lang) : timestamp(lang,item.createdAt)}</Hint>
      </Row>
    </Stack>
    <Button compact variant={first ? 'primary' : 'outline'} icon={archive ? ClipboardList : ClipboardPenLine}
      style={compact ? {width:'100%'} : undefined}
      label={archive ? t('عرض التسجيل','View application') : t('متابعة التسجيل','Review application')}
      onPress={()=>go('enrollments',{id:item.id,sub:'list'})}/>
  </Row>
}

function Application({p,item}:{p:P;item:Registration}) {
  const {t,lang,data,go} = p
  const [base,setBase] = useState(item)
  const drafts = React.useContext(IntakeDrafts)
  const [saved,setSaved] = useState(()=>drafts?.get(item))
  const [mode,setMode] = useState<ApplicationDraft['mode']>(saved?.mode ?? (item.status === 'contacted' ? 'accepted' : 'contacted'))
  const [response,setResponse] = useState(saved?.response ?? item.response ?? '')
  const [reason,setReason] = useState(saved?.reason ?? '')
  const [teacher,setTeacher] = useState(saved?.teacher ?? item.assignedTeacher ?? '')
  const [code,setCode] = useState(()=>saved?.code ?? nextStudentCode())
  const originalCode = React.useRef(saved?.originalCode ?? code)
  const [id] = useState(() => uid('student'))
  const [verified,setVerified] = useState<string>()
  const [leaving,setLeaving] = useState<string|true>()
  const {apply,busy,issue,clear} = useSave(p)
  const open = item.status === 'pending' || item.status === 'contacted'
  const duplicates = open ? possibleDuplicates(officeStudents(data,p.actor),item) : []
  const matches = JSON.stringify(duplicates.map(s => [s.id,s.name,s.nameEn,s.code,s.phone,s.email,s.branch,s.activity]))
  const checked = duplicates.length>0 && verified===matches
  const hasDraft = !!reason || teacher!==(base.assignedTeacher || '') || response!==(base.response || '') || code!==originalCode.current
  const edited = checked || hasDraft
  const changed = stale(t,base,item)
  // Header Back, Escape and browser or device navigation can all unmount
  // the form. Never carry duplicate-identity confirmation across visits.
  React.useLayoutEffect(()=>{
    if (open && hasDraft && !changed) {
      drafts?.set(item,{mode,response,reason,teacher,code,originalCode:originalCode.current})
    } else drafts?.delete(item)
  },[drafts,item,open,hasDraft,changed,mode,response,reason,teacher,code])
  function discard() { drafts?.delete(item) }
  const blocked = busy || !!changed || (mode==='accepted' && (!activeTeacher(data,teacher) || (!!duplicates.length && !checked)))
  function edit() { setSaved(undefined);setLeaving(undefined);clear() }
  function submit() {
    if (blocked) return
    const student:Student = {id,name:item.name,nameEn:'',phone:item.phone,email:item.email,teacherId:teacher,code,activity:item.activity,
      level:item.level,branch:item.branch,age:item.age}
    const result = processIntake(p,item.id,mode,mode==='declined' ? reason : response,student)
    return apply(result,mode === 'accepted' ? t('تم القبول وإنشاء الملف','Accepted and student created') : t('حُفظت نتيجة المراجعة','Outcome saved'),() => {
      discard()
      setSaved(undefined)
      if (Array.isArray(result) && result[0].collection==='registrations') setBase(result[0].record)
      setLeaving(undefined)
      if (mode !== 'contacted') p.scrollTop?.()
      else {
        setResponse(response.trim())
        setMode('accepted')
      }
    })
  }
  return <Stack>
    <Card gap={12}>
      <Row wrap><Title>{item.name}</Title><IntakeStatus p={p} item={item}/></Row>
      {saved && hasDraft && !changed && open && <Txt accessibilityLiveRegion="polite" color={accents.people.ink} weight="medium">
        {t('استعدنا مسودتك من هذه الجلسة. لم تُحفظ بعد.','Your draft from this session is back. It hasn’t been saved yet.')}
      </Txt>}
      <Row wrap gap={6}><Program p={p} item={item}/><Hint>{timestamp(lang,item.createdAt)}</Hint></Row>
      {item.status === 'accepted' && <Handover p={p}/>}
      <Stack gap={4} style={{padding:14,borderRadius:12,backgroundColor:c.pale}}>
        <Hint>{t('مرجع الطلب','Request reference')}</Hint>
        <Txt selectable align="left" style={{writingDirection:'ltr'}}>{item.id}</Txt>
      </Stack>
      <Facts items={[[t('ولي الأمر','Guardian'),item.guardian],[t('الهاتف','Phone'),item.phone],[t('البريد','Email'),item.email],
        [t('العمر','Age'),item.age],[t('الفرع','Branch'),item.branch],[t('المستوى','Level'),item.level],
        [t('الأيام المناسبة','Preferred days'),item.preferredDays.join(t('، ',', '))],[t('الوقت المناسب','Preferred time'),item.preferredTime]]}/>
      {item.extra && <Facts items={Object.entries(item.extra)}/>}
      {!!item.notes && <Txt>{item.notes}</Txt>}
      {(!open || changed) && <Facts items={[[item.status === 'accepted' ? t('المعلّم عند القبول','Teacher at acceptance') : t('المعلم','Teacher'),
        item.assignedTeacher && staffName(p,item.assignedTeacher)],[t('نتيجة المراجعة','Review notes'),item.response]]}/>}
      {!open && !busy && changed && edited && <Stack gap={6}>
        <NoticeBox tone="error" text={t('أُغلق التسجيل أثناء التعديل. انسخ ما تحتاجه من مسودتك قبل المغادرة.',
          'This application closed while you were editing. Copy any unsaved changes you need before leaving.')}/>
        {response!==(base.response||'') && <Txt selectable>{join(t('مسودة التواصل','Draft contact notes'),response)}</Txt>}
        {!!reason && <Txt selectable>{join(t('مسودة سبب الرفض','Draft reason for declining'),reason)}</Txt>}
        {code!==originalCode.current && <Txt selectable>{join(t('رمز الطالب المقترح','Proposed student code'),code)}</Txt>}
        {teacher!==(base.assignedTeacher||'') && <Txt selectable>{join(t('المعلم المختار','Selected teacher'),staffName(p,teacher))}</Txt>}
      </Stack>}
    </Card>
    {open ? <Card gap={12}>
      <Row gap={8}><ClipboardPenLine size={21} color={accents.people.solid}/><Title>{t('متابعة التسجيل','Registration follow-up')}</Title></Row>
      <Filters options={[[ 'contacted',t('تسجيل التواصل','Record contact')],['accepted',t('مراجعة القبول والمواعيد','Review admission and times')],['declined',t('رفض التسجيل','Decline')]] as const}
        value={mode} disabled={busy} onChange={v => {setMode(v);edit()}}/>
      {mode === 'accepted' && <Stack gap={12}>
        {!!duplicates.length && <Stack gap={8}>
          <NoticeBox tone="error" text={t('يوجد ملف بنفس الاسم وبيانات التواصل. راجع الملف قبل إضافة طالب آخر.', 'A profile matches the name and contact details. Check it before adding another student.')}/>
          {duplicates.map(s => <ListRow key={s.id} title={join(s.name,s.code)} detail={join(activityName(t,s.activity),s.branch,staffName(p,s.teacherId))}
            action={leaving===s.id ? <Stack gap={5}>
              <Txt accessibilityRole="alert" size={14}>{t('فتح الملف سيلغي تعديلات التسجيل غير المحفوظة.','Opening the profile discards unsaved application edits.')}</Txt>
              <Button compact variant="outline" disabled={busy} label={t('فتح الملف دون حفظ','Open profile without saving')} onPress={() => {discard();go('student',{id:s.id})}}/>
              <Button compact variant="text" label={t('البقاء هنا','Stay here')} onPress={() => setLeaving(undefined)}/>
            </Stack> : <Button compact variant="outline" disabled={busy} label={t('فتح الملف','Open profile')}
              onPress={() => edited ? setLeaving(s.id) : go('student',{id:s.id})}/>}/>)}
          <Choice label={t('تأكدت أنه طالب آخر','I verified this is a different student')} selected={checked} disabled={busy}
            onPress={() => {setVerified(checked ? undefined : matches);edit()}}/>
        </Stack>}
        <TeacherInput p={p} value={teacher} disabled={busy} onChange={v => {setTeacher(v);edit()}}/>
        <ApplicantAvailability key={teacher} p={p} item={item} teacher={teacher} edited={edited}/>
        <Field label={t('رمز الطالب الجديد','New student code')} maxLength={96} value={code} autoCorrect={false} editable={!busy}
          onChangeText={v => {setCode(v);edit()}}/>
        <Hint>{t('ينشئ القبول ملفًا للطالب دون حجز حصة. تُدار صلاحية الأسرة بشكل منفصل.', 'Acceptance creates a student profile without booking a lesson. Family access is managed separately.')}</Hint>
      </Stack>}
      {mode==='declined' && !!item.response && <Hint>{join(t('نتيجة التواصل السابقة','Previous contact outcome'),item.response)}</Hint>}
      <Field label={mode === 'declined' ? t('سبب الرفض','Reason for declining') : t('نتيجة التواصل والملاحظات','Contact outcome and notes')}
        value={mode==='declined'?reason:response} multiline maxLength={4000} aria-required={mode!=='accepted'} editable={!busy}
        onChangeText={v => {if(mode==='declined')setReason(v);else setResponse(v);edit()}}/>
      {changed && !busy ? <NoticeBox tone="error" text={changed}/> : issue}
      {leaving===true ? <Stack gap={6}>
        <Txt accessibilityRole="alert">{t('ستفقد تعديلات التسجيل غير المحفوظة. هل ترجع؟','Going back will discard your unsaved application edits.')}</Txt>
        <Row wrap>
          <Button label={t('البقاء هنا','Stay here')} onPress={()=>setLeaving(undefined)}/>
          <Button variant="outline" label={t('الرجوع دون حفظ','Discard and go back')} onPress={()=>{discard();p.back()}}/>
        </Row>
      </Stack> : <Row wrap>
        <Button disabled={blocked}
          label={mode === 'accepted' ? t('قبول وإنشاء ملف','Accept and create profile') : mode === 'declined' ? t('تأكيد الرفض','Confirm decline') : t('حفظ نتيجة التواصل','Save contact outcome')}
          variant={mode === 'declined' ? 'danger' : 'primary'} onPress={submit}/>
        <Button variant="outline" label={t('رجوع','Back')} disabled={busy} onPress={()=>edited ? setLeaving(true) : p.back()}/>
      </Row>}
    </Card> : <Button variant={item.status === 'accepted' ? 'outline' : 'primary'}
      label={p.route.sub==='today' ? t('العودة إلى أعمال اليوم','Back to today’s work') : t('العودة إلى التسجيلات','Back to registrations')}
      onPress={p.route.sub==='list' || p.route.sub==='today' ? p.back : () => go('enrollments')}/>}
  </Stack>
}

type IntakeFilter = 'open'|'pending'|'contacted'|'closed'
const useIntake = listState<{filter:IntakeFilter;q:string}>()

export function findApplications({data,actor}:P,filter:IntakeFilter,q:string) {
  const reference = normalize(q)
  const visible = data.registrations.filter(r => actor.branchScope === undefined || r.branch===actor.branchScope)
  const references = reference ? visible.filter(r => normalize(r.id) === reference) : []
  const exact = references.length===1 ? references[0] : undefined
  const items = visible.filter(r => {
    const open = r.status === 'pending' || r.status === 'contacted'
    return (filter === 'open' ? open : filter === 'closed' ? !open : r.status === filter) &&
      (!reference || contactMatches(q,r.phone,r.id,r.name,r.guardian,r.email,r.branch,branchAlias(r.branch),activityName(bothLanguages,r.activity)))
  }).sort((a,b) => Number(b===exact)-Number(a===exact) ||
    (filter === 'closed' ? b.createdAt.localeCompare(a.createdAt) : a.createdAt.localeCompare(b.createdAt)))
  return {items,exact}
}

export function Enrollments(p:P) {
  const {data,route,t,go} = p
  const [{filter,q},change] = useIntake(p,() => ({filter:'open',q:''}))
  if (route.id) {
    const item = data.registrations.find(r => r.id === route.id && (p.actor.branchScope===undefined || r.branch===p.actor.branchScope))
    return item ? <Application p={p} key={item.id} item={item}/> : <Missing p={p}/>
  }
  const {items,exact} = findApplications(p,filter,q)
  const firstMatch = exact || (items.length===1 ? items[0] : undefined)
  const outside = exact && !items.includes(exact)
  const count = items.length+(outside ? 1 : 0)
  const options=[[ 'open',t('للمتابعة','Open')],['pending',t('جديد','New')],['contacted',t('تم التواصل','Contacted')],['closed',t('الأرشيف','Archive')]] as const
  return <Card gap={10}>
    <Row gap={4} wrap>
      {options.map(([key,label])=><Choice key={key} selected={filter===key} onPress={()=>change({filter:key})}
        label={label} style={{minWidth:44,paddingHorizontal:7}}/>)}
      <Txt accessibilityLiveRegion="polite" size={14} weight="medium" color={accents.people.ink}
        align={p.lang==='ar'?'left':'right'} style={{flexGrow:1}}>{t('النتائج · '+count,count===1 ? '1 result' : count+' results')}</Txt>
    </Row>
    <Field label={t('ابحث بالاسم أو مرجع الطلب','Search by name or reference')} value={q}
      accessibilityLabel={t('ابحث بمرجع الطلب أو الاسم أو الهاتف أو البرنامج','Search by reference, name, phone or program')}
      placeholder={t('أو ولي الأمر أو الهاتف أو البرنامج','Or guardian, phone or program')}
      autoCorrect={false} autoCapitalize="none" onChangeText={q=>change({q})} returnKeyType="done"
      onSubmitEditing={() => firstMatch && go('enrollments',{id:firstMatch.id,sub:'list'})}/>
    {!!q && <Row wrap gap={6}>
      {items.length>1 && !exact && <Hint>{t('طابق بيانات ولي الأمر قبل فتح التسجيل.','Check the guardian details before opening an application.')}</Hint>}
      <Button compact variant="text" label={t('مسح البحث','Clear search')} onPress={()=>change({q:''})}/>
    </Row>}
    {outside && <ListRow title={exact.name} detail={t('هذا المرجع يطابق طلبًا خارج التصفية الحالية','This reference matches an application outside this filter')}
      status={<IntakeStatus p={p} item={exact}/>} action={<Button compact label={t('عرض التسجيل','View application')} onPress={() => go('enrollments',{id:exact.id,sub:'list'})}/>}/>}
    {(!outside || !!items.length) && <Rows p={p} items={items} remember={JSON.stringify([q,filter])} empty={t('لا توجد تسجيلات مطابقة','No matching registrations')}
      render={(item,i)=><ApplicantRow p={p} item={item} first={i===0 && filter!=='closed' && !outside} showStart={items.length>1 && !q.trim()} archive={filter==='closed'}/>}/>}
  </Card>
}
