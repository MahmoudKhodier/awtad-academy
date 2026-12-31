import React, {useEffect, useRef, useState} from 'react'
import {FileSpreadsheet, Send, UserPlus} from 'lucide-react-native'
import type {Person, ScreenProps, Student} from '../core/types'
import {Filters, Rows, StaffInput, join, listState, matches, personName} from '../office/common'
import {Button, Card, Choice, Field, NoticeBox, Row, Section, Stack, Tag, Txt, c} from '../ui'
import type {AccountList, AccountsInput, Invite} from './client'
import {nameKey, phoneKey} from './columns'
import {appAddress, Invites} from './Invites'
import type {AccountInfo, LoginRole} from './plan'
import {accountsProblem, roleTitle} from './text'

type Send = (input:AccountsInput,done?:string)=>Promise<boolean>
function StudentPicker({p,value,onChange,except=[]}:{p:ScreenProps;value:string[];onChange:(ids:string[])=>void;except?:string[]}) {
  const {t,lang,data} = p
  const [q,setQ] = useState('')
  const chosen = data.students.filter(s => value.includes(s.id))
  const found = q.trim() ? data.students.filter(s => !value.includes(s.id) && !except.includes(s.id) && matches(q,s.name,s.nameEn,s.code,s.phone)).slice(0,8) : []
  const label = (s:Student) => join(personName(lang,s),s.code)
  return <Stack gap={8}>
    {!!chosen.length && <Row wrap gap={6}>{chosen.map(s => <Choice key={s.id} selected label={label(s)} onPress={() => onChange(value.filter(id => id!==s.id))}/>)}</Row>}
    <Field label={t('ابحث عن الطالب بالاسم أو الكود','Find a student by name or code')} value={q} onChangeText={setQ} autoCorrect={false}/>
    {!!found.length && <Row wrap gap={6}>{found.map(s => <Choice key={s.id} selected={false} label={label(s)} onPress={() => {onChange([...value,s.id]); setQ('')}}/>)}</Row>}
    {!!q.trim() && !found.length && <Txt size={14} color={c.muted}>{t('لا يوجد طالب مطابق.','No matching student.')}</Txt>}
  </Stack>
}

function NewAccountForm({p,list,send,busy,close,student,person}:{p:ScreenProps;list:AccountInfo[];send:Send;busy:boolean;close:()=>void;student?:Student;person?:Person}) {
  const {t,data} = p
  const [role,setRole] = useState<LoginRole>(person?.role ?? 'parent')
  const [name,setName] = useState(person?.name ?? ''), [login,setLogin] = useState(student?.phone ?? '')
  const [students,setStudents] = useState<string[]>(student ? [student.id] : [])
  const [personId,setPerson] = useState(person?.id ?? '')
  const [issue,setIssue] = useState('')
  const used = new Set(list.map(a => a.id))
  const available = data.people.filter(x => x.active && x.role===role && !used.has(x.id))
  const chosen = available.find(x => x.id===personId)
  async function submit() {
    const phone = phoneKey(login)
    if (!(chosen?.name ?? name).trim()) return setIssue(t('اكتب الاسم.','Enter a name.'))
    if (!login.trim() || !phone && /\s/.test(login.trim())) return setIssue(t('اكتب رقم الموبايل، أو رمز دخول دون مسافات.','Enter a mobile number, or a sign-in code without spaces.'))
    if (role==='parent' && !students.length) return setIssue(t('اختر الطالب.','Choose a student.'))
    if (role!=='parent' && !chosen && data.people.some(x => x.active && x.role===role && nameKey(x.name)===nameKey(name))) return setIssue(accountsProblem('STAFF_EXISTS',t))
    setIssue('')
    await send({action:'create',revision:data.revision,role,name:chosen?.name ?? name.trim(),login:phone ?? login.trim(),
      ...(role!=='parent' && chosen && {personId:chosen.id}),studentIds:role==='parent' ? students : []})
  }
  return <Card>
    <Section title={t('إضافة حساب','Add an account')} subtitle={t('نجهّز دعوة، وصاحب الحساب يختار كلمة المرور بنفسه.','We prepare an invitation. The owner chooses the password.')}/>
    <Filters label={t('لمن الحساب؟','Who is it for?')} value={role} onChange={next => {setRole(next); setPerson(''); setIssue('')}} options={[
      ['parent',t('ولي أمر','Guardian')],['teacher',t('معلم','Teacher')],['coordinator',t('إداري','Coordinator')],['manager',t('مدير','Manager')]] as const}/>
    {role==='manager' && <NoticeBox text={t('المدير يرى كل بيانات الأكاديمية والمالية ويضيف الحسابات.','A manager sees all records and finance, and can add accounts.')}/>}
    {role!=='parent' && !!available.length && <StaffInput p={p} people={available} value={personId} onChange={id => setPerson(id===personId ? '' : id)}/>}
    {role!=='parent' && !!available.length && !chosen && <Txt size={14} color={c.muted}>{t('أو اكتب اسم شخص جديد:','Or enter someone new:')}</Txt>}
    {!chosen && <Field label={t('الاسم','Name')} value={name} onChangeText={setName} maxLength={160}/>}
    <Field label={t('رقم الموبايل','Mobile number')} hint={t('سيكون اسم الدخول، ويصل عليه رابط التفعيل.','This becomes the sign-in name and receives the invitation.')}
      value={login} onChangeText={setLogin} maxLength={96} keyboardType="phone-pad" autoCapitalize="none"/>
    {role==='parent' && <><StudentPicker p={p} value={students} onChange={setStudents}/>
      <Txt size={14} color={c.muted}>{t('تأكد من صلة ولي الأمر بكل طالب. سيرى تقاريره واشتراكه.','Confirm the guardian of each student. They will see reports and subscription details.')}</Txt>
      {list.filter(a => a.role==='parent' && a.studentIds.some(id => students.includes(id))).map(a => <NoticeBox key={a.id} text={t('للطالب حساب بالفعل: ','This student already has an account: ')+join(a.name,a.code)+
        t('. الحساب الجديد سيرى نفس البيانات. لو الرقم تغيّر فقط، عدّله من «إدارة».','. The new account will see the same records. If only the number changed, edit it under Manage.')}/>)}</>}
    {!!issue && <NoticeBox tone="error" text={issue}/>}
    <Row wrap>
      <Button disabled={busy} label={t('إنشاء الحساب والدعوة','Create account and invitation')} onPress={() => void submit()}/>
      <Button disabled={busy} variant="outline" label={t('إلغاء','Cancel')} onPress={close}/>
    </Row>
  </Card>
}

/** Why an invitation would not work, although the account itself is on. */
function missing({data,t}:ScreenProps,a:AccountInfo) {
  if (a.role==='parent') return data.students.some(s => a.studentIds.includes(s.id)) ? '' : t('اربط طالبًا بالحساب أولًا.','Link a student to this account first.')
  return data.people.some(x => x.id===a.id && x.active && x.role===a.role) ? '' : t('هذا الشخص موقوف في الفريق. فعّله أولًا.','This person is inactive in Team. Turn them on first.')
}

function Manage({p,account,self,send,busy}:{p:ScreenProps;account:AccountInfo;self:boolean;send:Send;busy:boolean}) {
  const {t,lang,data} = p
  const [mode,setMode] = useState<'edit'|'link'|'off'|'unlink'>()
  const [name,setName] = useState(account.name), [login,setLogin] = useState(account.code)
  const [extra,setExtra] = useState<string[]>([]), [remove,setRemove] = useState('')
  const close = () => {setMode(undefined); setExtra([]); setRemove('')}
  const act = async (input:AccountsInput,done:string) => {if (await send(input,done)) close()}
  const child = data.students.find(s => s.id===remove)
  const was = {code:account.code,name:account.name,enabled:account.enabled,studentIds:account.studentIds}
  const blocked = missing(p,account)
  return <Stack gap={10} style={{backgroundColor:c.pale,borderRadius:14,padding:12}}>
    {!mode && <Row wrap gap={8}>
      {account.enabled && !blocked && <Button compact icon={Send} disabled={busy} label={account.active ? t('رابط كلمة مرور جديدة','New password link') : t('تجهيز دعوة','Prepare invitation')}
        onPress={() => void send({action:'invite',ids:[account.id]})}/>}
      {account.role==='parent' && account.enabled && <Button compact variant="outline" disabled={busy} label={t('ربط طالب','Link a student')} onPress={() => setMode('link')}/>}
      <Button compact variant="outline" disabled={busy} label={account.role==='parent' ? t('تعديل الاسم والموبايل','Edit name and mobile') : t('تعديل اسم الدخول','Edit sign-in name')} onPress={() => {setName(account.name); setLogin(account.code); setMode('edit')}}/>
      {!self && <Button compact variant="outline" disabled={busy} label={account.enabled ? t('إيقاف الحساب','Turn off') : t('تفعيل الحساب','Turn on')}
        onPress={() => account.enabled ? setMode('off') : void act({action:'enable',id:account.id,was},t('عاد الحساب للعمل. جهّز دعوة جديدة إذا لم يكن فعّله من قبل.','Account is on. Prepare a new invitation if it was never activated.'))}/>}
    </Row>}
    {!mode && account.enabled && !!blocked && <Txt size={14} color={c.amber}>{blocked}</Txt>}
    {!mode && account.role==='parent' && account.studentIds.map(id => {
      const s = data.students.find(x => x.id===id)
      return s && <Row key={id} wrap><Txt style={{flexGrow:1}}>{join(personName(lang,s),s.code)}</Txt>
        <Button compact variant="text" disabled={busy} label={t('إلغاء الربط','Unlink')} accessibilityLabel={t('إلغاء الربط','Unlink')+' · '+s.name} onPress={() => {setRemove(id); setMode('unlink')}}/></Row>
    })}
    {mode==='edit' && <>
      {account.role==='parent' && <Field label={t('الاسم','Name')} value={name} onChangeText={setName} maxLength={160}/>}
      <Field label={t('رقم الموبايل أو رمز الدخول','Mobile or sign-in code')} value={login} onChangeText={setLogin} maxLength={96} autoCapitalize="none"/>
      <Txt size={14} color={c.muted}>{t('تغيير الرقم يخرج الحساب من كل الأجهزة ويلغي الدعوة السابقة.','Changing it signs the account out everywhere and cancels the last invitation.')}</Txt>
    </>}
    {mode==='link' && <StudentPicker p={p} value={extra} onChange={ids => setExtra(ids.slice(-1))} except={account.studentIds}/>}
    {mode==='off' && <Txt>{t('لن يستطيع الدخول، وتبقى كل سجلاته. يمكنك تفعيله لاحقًا.','They can no longer sign in. All records stay, and you can turn it back on.')}</Txt>}
    {mode==='unlink' && <Txt>{t('لن يرى هذا الحساب بيانات ','This account will no longer see ')+(child?.name ?? '')+(account.studentIds.length===1 ? t('، ولن يستطيع الدخول لأنه آخر طالب مرتبط.',' and cannot sign in, as this is the last linked student.') : '.')}</Txt>}
    {mode && <Row wrap>
      <Button compact disabled={busy || mode==='link' && !extra.length} variant={mode==='off' || mode==='unlink' ? 'danger' : 'primary'}
        label={{edit:t('حفظ','Save'),link:t('تأكيد الربط','Confirm link'),off:t('إيقاف الحساب','Turn off'),unlink:t('إلغاء الربط','Unlink')}[mode]}
        onPress={() => void act(mode==='edit' ? {action:'update',id:account.id,was,name,login} : mode==='off' ? {action:'disable',id:account.id,was} :
          {action:mode,id:account.id,was,studentId:mode==='link' ? extra[0] : remove},t('تم الحفظ','Saved'))}/>
      <Button compact disabled={busy} variant="outline" label={t('رجوع','Back')} onPress={close}/>
    </Row>}
  </Stack>
}

const useDirectory = listState<{q:string;filter:'all'|'waiting'|'parent'|'staff'|'off'}>()
export function AccountsScreen(p:ScreenProps) {
  const {t,lang,data,demo,accounts,route,go} = p
  const [list,setList] = useState<AccountList>()
  const [invites,setInvites] = useState<Invite[]>([])
  const [error,setError] = useState(''), [busy,setBusy] = useState(false)
  const student = data.students.find(s => s.id===route.id), person = data.people.find(s => s.id===route.id)
  const [adding,setAdding] = useState(false), [open,setOpen] = useState('')
  const [{q,filter},change] = useDirectory(p,() => ({q:'',filter:'all'}))
  const lock = useRef(false), mounted = useRef(true), turn = useRef(0), seen = useRef(-1)
  // The directory is separate from the school records. Load it again whenever they
  // change, and after a reply was lost, so a manager never decides from an old list.
  async function reload() {
    const now = ++turn.current
    seen.current = data.revision
    const result = await accounts?.({action:'list'})
    if (result?.kind==='list' && mounted.current && now===turn.current) setList({accounts:result.accounts,self:result.self,appUrl:result.appUrl})
  }
  const send:Send = async (input,done) => {
    if (lock.current || !accounts) return false
    lock.current = true; setBusy(true); setError('')
    try {
      const result = await accounts(input)
      if (!mounted.current) return false
      if (!result || result.kind==='error') {
        const issue = result?.code ?? 'NETWORK'
        setError(accountsProblem(issue==='CONFLICT' && 'was' in input ? 'ACCOUNT_CHANGED' : issue,t))
        if (input.action!=='list') void reload()
        return false
      }
      if (result.kind==='report') return false
      turn.current++
      if (result.kind==='changed') seen.current = result.data.revision
      // A message prepared before this change has an old number or old children.
      if ('id' in input) setInvites(old => old.filter(i => i.accountId!==input.id))
      setList({accounts:result.accounts,self:result.self,appUrl:result.appUrl})
      if (result.kind==='changed' && result.invites.length) {setInvites(result.invites); setAdding(false); setOpen('')}
      if (done) p.toast(done)
      return true
    } finally {lock.current = false; if (mounted.current) setBusy(false)}
  }
  useEffect(() => {mounted.current = true; void send({action:'list'}); return () => {mounted.current = false}},[])
  useEffect(() => {if (list && !lock.current && seen.current!==data.revision) void reload()},[data.revision,busy])
  const header = <Section title={t('الحسابات والدعوات','Accounts and invitations')}
    subtitle={t('أضف الأسر والفريق، وابعت لكل واحد رابط يفتحه ويختار كلمة المرور.','Add families and staff, then send each person a link to choose a password.')}/>
  if (demo || !accounts) return <Card>{header}
    <NoticeBox text={t('في التجربة، كل الأدوار مفتوحة دون كلمات مرور. تعمل الدعوات بعد تشغيل خادم الأكاديمية. يمكنك تجربة رفع ملف الطلاب الآن.',
      'The demo opens every role without passwords. Invitations work once the academy server is running. You can try uploading a students file now.')}/>
    <Row><Button icon={FileSpreadsheet} label={t('تجربة الإضافة من Excel','Try adding from Excel')} onPress={() => go('staff',{sub:'import'})}/></Row>
  </Card>
  if (!list) return <Card>{header}{error ? <><NoticeBox tone="error" text={t('تعذّر تحميل الحسابات. راجع الاتصال.','Couldn’t load accounts. Check your connection.')}/>
    <Row><Button label={t('إعادة المحاولة','Try again')} onPress={() => void send({action:'list'})}/></Row></> : <Txt accessibilityLiveRegion="polite">{t('جارٍ التحميل…','Loading…')}</Txt>}</Card>
  const children = new Map(data.students.map(s => [s.id,s])), team = new Map(data.people.map(s => [s.id,s]))
  const focus = student ? list.accounts.filter(a => a.role==='parent' && a.studentIds.includes(student.id)) : person ? list.accounts.filter(a => a.id===person.id) : undefined
  const canInvite = (a:AccountInfo) => a.enabled && !a.active && !missing(p,a)
  const waiting = list.accounts.filter(canInvite)
  const ready = invites.filter(i => list.accounts.some(a => a.id===i.accountId && a.enabled && a.code===i.login && !missing(p,a) &&
    (a.role!=='parent' || a.studentIds.flatMap(id => children.get(id)?.name ?? []).sort().join('\n')===[...i.students].sort().join('\n'))))
  const unserved = data.students.filter(s => !list.accounts.some(a => a.role==='parent' && a.studentIds.includes(s.id))).length
  const nameOf = (a:AccountInfo) => a.role==='parent' ? a.name : personName(lang,team.get(a.id)) || a.name
  const shown = (focus ?? list.accounts).filter(a => (focus || filter==='all' || (filter==='off' ? !a.enabled : filter==='waiting' ? canInvite(a) : filter==='parent' ? a.role==='parent' : a.role!=='parent')) &&
    (focus || matches(q,nameOf(a),a.code,...a.studentIds.flatMap(id => [children.get(id)?.name,children.get(id)?.code]))))
    .sort((a,b) => nameOf(a).localeCompare(nameOf(b),lang))
  const locked = busy || p.busy
  return <Stack>
    <Card>
      {header}
      {(student || person) && <Txt weight="bold" size={18}>{personName(lang,student ?? person)}</Txt>}
      <Row wrap>
        {!(person && focus?.length) && <Button icon={UserPlus} disabled={locked} label={t('إضافة حساب','Add an account')} onPress={() => setAdding(true)}/>}
        {!focus && <Button icon={FileSpreadsheet} variant="outline" label={t('إضافة من Excel','Add from Excel')} onPress={() => go('staff',{sub:'import'})}/>}
        {focus && <Button variant="text" label={t('كل الحسابات','All accounts')} onPress={() => go('staff',{sub:'accounts'})}/>}
      </Row>
      {!focus && !!waiting.length && !ready.length && <Row wrap style={{backgroundColor:c.cream,borderRadius:14,padding:12}}>
        <Txt style={{flexGrow:1,flexShrink:1,flexBasis:200}} color={c.amber}>{t('لم يفعّلوا حساباتهم بعد · ','Not activated yet · ')+waiting.length}</Txt>
        <Button compact variant="outline" disabled={locked} label={t('تجهيز دعوات جديدة لهم','Prepare new invitations')} onPress={() => void send({action:'invite-pending'})}/>
        <Txt size={14} color={c.muted}>{t('الدعوة الجديدة تلغي الرابط السابق.','A new invitation cancels the previous link.')}</Txt>
      </Row>}
      {!focus && unserved>0 && <Txt size={14} color={c.muted}>{t('طلاب بدون حساب أسرة · ','Students without a family account · ')+unserved}</Txt>}
      {!!error && <NoticeBox tone="error" text={error}/>}
    </Card>
    {adding && <NewAccountForm p={p} list={list.accounts} send={send} busy={locked} close={() => setAdding(false)} student={student} person={person}/>}
    {!!ready.length && <Invites key={ready[0].secret} p={p} invites={ready} base={appAddress(list.appUrl)} close={() => setInvites([])}/>}
    <Card>
      {!focus && <><Field label={t('ابحث بالاسم أو الموبايل أو الطالب','Search by name, mobile or student')} value={q} onChangeText={q => change({q})} autoCorrect={false}/>
        <Filters value={filter} onChange={filter => change({filter})} options={[['all',t('الكل','All')],['waiting',t('لم يفعّل','Waiting')],['parent',t('الأسر','Families')],
          ['staff',t('الفريق','Staff')],['off',t('الموقوفة','Off')]] as const}/></>}
      <Rows p={p} items={shown} empty={focus ? t('لا يوجد حساب دخول بعد','No sign-in account yet') : t('لا توجد حسابات مطابقة','No matching accounts')} render={a =>
        <Stack gap={8} style={{borderTopWidth:1,borderTopColor:c.line,paddingVertical:12}}>
          <Row wrap gap={10}>
            <Stack gap={2} style={{flexGrow:1,flexShrink:1,flexBasis:220}}>
              <Txt weight="bold">{nameOf(a)}</Txt>
              <Txt size={14} color={c.muted}>{join(roleTitle(t,a.role),a.code,a.studentIds.map(id => children.get(id)?.name).filter(Boolean).join(t('، ',', ')))}</Txt>
            </Stack>
            <Tag label={!a.enabled ? t('موقوف','Off') : a.active ? t('مفعّل','Active') : t('لم يفعّل بعد','Waiting')} tone={!a.enabled ? 'gray' : a.active ? 'green' : 'amber'}/>
            <Button compact variant="outline" label={open===a.id ? t('إغلاق','Close') : t('إدارة','Manage')} accessibilityLabel={join(open===a.id ? t('إغلاق','Close') : t('إدارة','Manage'),nameOf(a))}
              onPress={() => setOpen(open===a.id ? '' : a.id)}/>
          </Row>
          {open===a.id && <Manage key={JSON.stringify([a.id,a.name,a.code,a.enabled,a.studentIds])} p={p} account={a} self={a.id===list.self} send={send} busy={locked}/>}
        </Stack>}/>
    </Card>
  </Stack>
}
