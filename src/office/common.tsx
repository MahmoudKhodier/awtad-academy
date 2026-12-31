import React, { useState, type ReactNode } from 'react'
import { View } from 'react-native'
import type { Activity, Attendance, Lang, Lesson, Person, RequestType, ScreenProps, Student, T } from '../core/types'
import { dayLabel, locale, normalize, plusDays, timeLabel, today } from '../core/time'
import { Button, Card, Choice, Empty, Field, NoticeBox, Row, Stack, Tag, Txt, c, useLayout } from '../ui'
import { digits, validDay, type Result } from './rules'
import { matches } from './lookup'
import type { Slot } from './availability'
export { matches } from './lookup'

export type P = ScreenProps & {scrollTop?:()=>void}
export const activities:Activity[] = ['online','onsite','football','camp','course','nursery']
export const bothLanguages:T = (ar,en) => ar+' '+en
export const activityName = (t:T,k:Activity) => ({
  online:t('القرآن عن بُعد','Online Quran'), onsite:t('القرآن بالفرع','On-site Quran'),
  football:t('كرة القدم','Football'),camp:t('المعسكر','Camp'),course:t('الدورات','Courses'),nursery:t('الحضانة','Nursery'),
})[k]
export const kindName = (t:T,k:RequestType) => ({
  reactivate:t('إعادة تفعيل رابط الحلقة','Restore lesson link'),
  excuse:t('اعتذار عن حصة','Absence excuse'),change:t('تغيير موعد','Reschedule'),makeup:t('حصة تعويضية','Make-up lesson'),
  link:t('ربط أخ أو أخت','Link sibling'),email:t('تغيير البريد','Change email'),support:t('طلب تواصل','Contact request'),
  renew:t('تجديد الاشتراك','Renew subscription'),pause:t('إيقاف مؤقت','Pause subscription'),withdraw:t('انسحاب','Withdrawal'),
})[k]
export const roleName = (t:T,role:Person['role']) => ({
  manager:t('مدير','Manager'),coordinator:t('إداري','Coordinator'),teacher:t('معلم','Teacher'),
})[role]
export const attendanceName = (t:T,a:Attendance) => ({
  late:t('متأخر','Late'),absent:t('غائب','Absent'),present:t('حاضر','Present'),excused:t('بعذر','Excused'),
})[a]
export function personName(lang:Lang,person?:Person|Student) {
  return person ? (lang === 'en' && person.nameEn) || person.name : '—'
}
export const studentName = (p:P,id:string) => personName(p.lang,p.data.students.find(s => s.id === id))
export const staffName = (p:P,id:string) => personName(p.lang,p.data.people.find(s => s.id === id))
export const lessonName = (lang:Lang,l:Lesson) => (lang === 'en' && l.titleEn) || l.title
export const join = (...parts:(string|undefined|false|number)[]) => parts.filter(x => x || x === 0).join('  ·  ')
export const lessonWhen = (lang:Lang,l:Lesson) => join(dayLabel(l.date,lang),timeLabel(l.time,lang))
// The journey retains its actual route object on Back. A new visit receives
// a fresh object. Keep only list settings here, never drafts or records.
export function listState<T extends object>() {
  const memory = new WeakMap<P['route'],{owner:string;value:T}>()
  return function useListState({route,actor,demo,session}:P & {session?:{viewVersion:number}},initial:()=>T,remember=true) {
    const owner = JSON.stringify([demo,actor.role,actor.id,actor.branchScope,session?.viewVersion])
    const [state,setState] = useState(() => {
      const saved = remember ? memory.get(route) : undefined
      return saved?.owner === owner ? saved.value : initial()
    })
    React.useEffect(() => { if (remember) memory.set(route,{owner,value:state}) },[route,owner,state,remember])
    return [state,(patch:Partial<T>) => setState(previous => ({...previous,...patch}))] as const
  }
}
export function timestamp(lang:Lang,iso:string) {
  return new Intl.DateTimeFormat(locale(lang),{
    timeZone:'Africa/Cairo',day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit',
  }).format(new Date(iso))
}

export const flex = {flexGrow:1,flexShrink:1,flexBasis:200,minWidth:0}
export function Columns({children,width=310}:{children:ReactNode;width?:number}) {
  return <Row wrap gap={16} style={{alignItems:'flex-start'}}>
    {React.Children.toArray(children).map((child,i) => <View key={i} style={{...flex,flexBasis:width}}>{child}</View>)}
  </Row>
}
export function Title({children}:{children:ReactNode}) {
  return <Txt size={19} weight="bold" heading>{children}</Txt>
}
export function Hint({children}:{children:ReactNode}) {
  return <Txt color={c.muted} size={14}>{children}</Txt>
}
export function Fact({label,value}:{label:string;value?:string|number}) {
  return <Stack gap={2}><Hint>{label}</Hint><Txt weight="medium" style={{flexShrink:1}}>{value === undefined || value === '' ? '—' : value}</Txt></Stack>
}
export function Facts({items}:{items:[string,string|number|undefined][]}) {
  return <Columns width={208}>{items.map(([label,value],i) => <Fact key={i} label={label} value={value}/>)}</Columns>
}
export function Metrics({items}:{items:[string,number|string][]}) {
  return <Row wrap gap={12} style={{alignItems:'flex-start'}}>{items.map(([label,n]) =>
    <Stack gap={0} key={label} style={{...flex,flexBasis:108}}>
      <Txt weight="bold" color={c.forest} size={24}>{n}</Txt><Hint>{label}</Hint>
    </Stack>)}</Row>
}

export function Filters<K extends string>({label,options,value,onChange,disabled}:{
  label?:string;options:readonly (readonly [K,string])[];value:K;onChange:(value:K)=>void;disabled?:boolean
}) {
  const {width,fontScale} = useLayout()
  const pairs = options.length === 4 && width / Math.max(fontScale,1) < 540
  return <Stack gap={6}>
    {label && <Txt weight="medium">{label}</Txt>}
    <Row gap={6} wrap style={{alignItems:'stretch'}}>{options.map(([id,name]) =>
      <Choice key={id} label={name} selected={value === id} disabled={disabled} onPress={() => onChange(id)}
        style={pairs ? {flexGrow:1,flexBasis:'46%',paddingHorizontal:6} : undefined}/>)}</Row>
  </Stack>
}

export function ActivityInput({t,value,onChange}:{t:T;value:Activity;onChange:(v:Activity)=>void}) {
  return <Filters label={t('البرنامج','Program')} options={activities.map(id => [id,activityName(t,id)] as const)} value={value} onChange={onChange}/>
}

// Disambiguate before filtering or paging: a search must not make two staff
// members look interchangeable. Only identical bilingual names need a reference.
export function staffLabels(lang:Lang,people:Person[]) {
  const names = new Map<string,number>(), pairs = new Map<string,number>()
  const pair = (s:Person) => join(personName(lang,s),s.nameEn && s.name!==s.nameEn && (lang==='en' ? s.name : s.nameEn))
  for (const person of people) {
    const name = personName(lang,person), both = pair(person)
    names.set(name,(names.get(name)??0)+1)
    pairs.set(both,(pairs.get(both)??0)+1)
  }
  return (person:Person) => {
    const name = personName(lang,person)
    if (names.get(name)===1) return name
    const both = pair(person)
    return pairs.get(both)===1 ? both : join(both,person.id)
  }
}

type StaffSelection = {p:P;value:string;onChange:(id:string)=>void;disabled?:boolean}
export function StaffInput({p,people,value,onChange,teacher=false,disabled}:StaffSelection & {people:Person[];teacher?:boolean}) {
  const {lang,t} = p
  const page = 8
  const [q,setQ] = useState('')
  const [limit,setLimit] = useState(page)
  const label = staffLabels(lang,people)
  const filtered = q ? people.filter(person => matches(q,person.name,person.nameEn)) : people
  const selected = people.find(person => person.id === value)
  const shown = filtered.slice(0,limit)
  const search = people.length > page || !!q
  function filter(text:string) {setQ(text);setLimit(page)}
  return <Stack gap={8}>
    {search && <Field label={teacher ? t('بحث عن معلم','Find a teacher') : t('بحث عن موظف','Find a staff member')}
      editable={!disabled} value={q} onChangeText={filter} autoCorrect={false} returnKeyType="done"
      onSubmitEditing={() => {if (!disabled && normalize(q) && filtered.length===1) onChange(filtered[0].id)}}/>}
    {!!q && <Row wrap gap={6}>
      <Txt size={14} accessibilityLiveRegion="polite">{join(t('النتائج','Results'),filtered.length)}</Txt>
      <Button compact variant="text" label={t('مسح البحث','Clear search')} disabled={disabled} onPress={()=>filter('')}/>
    </Row>}
    {!!value && !selected && <NoticeBox tone="error" text={t('الاختيار السابق لم يعد متاحًا. اختر من القائمة.','Your previous selection is unavailable. Choose from the list.')}/>}
    {selected && !shown.includes(selected) && <Txt size={15} weight="bold" accessibilityLiveRegion="polite">
      {join(teacher ? t('المعلم المختار','Selected teacher') : t('الموظف المختار','Selected staff member'),label(selected))}
    </Txt>}
    {!!shown.length && <Filters label={teacher ? t('المعلم','Teacher') : t('لمن','Assign to')}
      options={shown.map(person => [person.id,label(person)] as const)} value={value} onChange={onChange} disabled={disabled}/>}
    {filtered.length>limit && <Button compact variant="outline" label={t('عرض المزيد','Show more')+' ('+(filtered.length-limit)+')'}
      disabled={disabled} onPress={()=>setLimit(limit+page)}/>}
  </Stack>
}

export function TeacherInput(props:StaffSelection) {
  const {p} = props
  const teachers = p.data.people.filter(person => person.role === 'teacher' && person.active)
  if (!teachers.length) return <NoticeBox text={p.t('لا يوجد معلم نشط. اطلب من المدير إضافة معلم.', 'No active teachers. Ask the manager to add one.')} tone="error"/>
  return <StaffInput {...props} people={teachers} teacher/>
}

export function DayInput({t,label,value,onChange}:{t:T;label:string;value:string;onChange:(v:string)=>void}) {
  return <Field label={label} placeholder="YYYY-MM-DD" value={value} maxLength={10} style={{writingDirection:'ltr'}}
    error={value.length === 10 && !validDay(value) ? t('راجع التاريخ','Check this date') : undefined}
    onChangeText={s => onChange(digits(s))}/>
}
export function TimeInput({t,value,onChange}:{t:T;value:string;onChange:(v:string)=>void}) {
  return <Field label={t('الوقت بتوقيت القاهرة (24 ساعة)','Cairo time (24 hours)')} placeholder="17:30"
    value={value} maxLength={5} style={{writingDirection:'ltr'}} onChangeText={s => onChange(digits(s))}/>
}

export function TimeChoices({p,slots,value,onChange}:{p:P;slots:Slot[];value:string;onChange:(time:string)=>void}) {
  const [limit,setLimit] = useState(12)
  const shown = slots.filter((slot,i) => i<limit || slot.time===value)
  const more = slots.length-shown.length
  return <Row wrap gap={6}>
    {shown.map(slot => <Choice key={slot.id} label={timeLabel(slot.time,p.lang)} selected={slot.time===value}
      onPress={() => onChange(slot.time)}/>)}
    {more>0 && <Button compact variant="text" label={p.t('مواعيد أخرى','More times')+' ('+more+')'} onPress={()=>setLimit(limit+12)}/>}
  </Row>
}
export function DayPicker({t,lang,value,onChange}:{t:T;lang:Lang;value:string;onChange:(v:string)=>void}) {
  return <Stack gap={8}>
    <Row wrap>
      <Button compact label={t('اليوم السابق','Previous day')} variant="outline" disabled={!validDay(value)} onPress={() => onChange(plusDays(value,-1))}/>
      <Button compact label={t('اليوم','Today')} variant="soft" onPress={() => onChange(today())}/>
      <Button compact label={t('اليوم التالي','Next day')} variant="outline" disabled={!validDay(value)} onPress={() => onChange(plusDays(value,1))}/>
    </Row>
    <DayInput label={validDay(value) ? dayLabel(value,lang) : t('التاريخ','Date')} value={value} t={t} onChange={onChange}/>
  </Stack>
}

export function ListRow({title,detail,status,action,first,children}:{
  title:string;detail?:string;status?:ReactNode;action?:ReactNode;first?:string;children?:ReactNode
}) {
  return <Stack gap={8} style={first ? {backgroundColor:c.mint,borderRadius:14,padding:12} :
    {borderTopColor:c.line,borderTopWidth:1,paddingVertical:12}}>
    {!!first && <Txt size={14} color={c.primary} weight="bold">{first}</Txt>}
    <Row wrap gap={10}>
      <Stack gap={2} style={{...flex,flexBasis:220}}>
        <Txt size={16} weight="bold">{title}</Txt>
        {!!detail && <Hint>{detail}</Hint>}
      </Stack>
      {status}
      {action}
    </Row>
    {children}
  </Stack>
}

// Only the main list on each route opts in. Store its expanded count, never
// the old rows, so Back always shows the latest records under the same filters.
const useExpansion = listState<{filter?:string;size:number}>()
export function Rows<TItem extends {id:string}>({p,items,render,empty,limit=12,remember}:{
  p:P;items:TItem[];render:(item:TItem,index:number)=>ReactNode;empty:string;limit?:number;remember?:string
}) {
  const [page,change] = useExpansion(p,()=>({filter:remember,size:limit}),remember!==undefined)
  const size = page.filter===remember ? page.size : limit
  if (!items.length) return <Empty title={empty}/>
  return <Stack gap={0}>{items.slice(0,size).map((item,i) => <React.Fragment key={item.id}>{render(item,i)}</React.Fragment>)}
    {size < items.length && <Button variant="outline" label={p.t('عرض المزيد','Show more')+' ('+(items.length-size)+')'}
      onPress={() => change({filter:remember,size:size+limit})}/>}
  </Stack>
}

export function LessonRow({p,lesson}:{p:P;lesson:Lesson}) {
  const {t,lang,go} = p
  const status = lesson.status
  return <ListRow title={lessonName(lang,lesson)}
    detail={join(lessonWhen(lang,lesson),staffName(p,lesson.teacherId),
      lesson.studentIds.length === 1 ? studentName(p,lesson.studentIds[0]) : t('الطلاب','Students')+' '+lesson.studentIds.length)}
    status={<Tag label={status === 'complete' ? t('مكتملة','Complete') : status === 'cancelled' ? t('ملغاة','Cancelled') : t('مجدولة','Scheduled')}
      tone={status === 'complete' ? 'green' : 'gray'}/>}
    action={<Button compact variant="outline" label={t('فتح الحصة','Open lesson')}
      accessibilityLabel={join(t('فتح الحصة','Open lesson'),lessonName(lang,lesson),lessonWhen(lang,lesson),staffName(p,lesson.teacherId))}
      onPress={() => go('lesson',{id:lesson.id})}/>}/>
}

export function Missing({p}:{p:P}) {
  return <Card><Empty title={p.t('السجل غير متاح','Record unavailable')}/>
    <Button label={p.t('رجوع','Back')} onPress={p.back}/></Card>
}

// The shell owns network errors. Render validation at the action as well and keep all inputs.
export function useSave(p:P) {
  const [error,setError] = useState('')
  const [pending,setPending] = useState(false)
  const saving = React.useRef(false)
  const mounted = React.useRef(true)
  React.useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  },[])
  async function apply(result:Result,success:string,next?:()=>void) {
    if (p.busy || saving.current) return
    if (typeof result === 'string') { setError(result); return }
    setError('')
    saving.current = true
    setPending(true)
    try {
      const saved = await p.save(result)
      if (!mounted.current) return
      if (saved) { p.toast(success); next?.() }
      else setError(p.t('لم يتم الحفظ. راجع الرسالة وحاول مرة أخرى.', 'Changes were not saved. Check the message and try again.'))
    } finally { saving.current = false; if (mounted.current) setPending(false) }
  }
  return {apply,busy:p.busy || pending,issue:error ? <NoticeBox text={error} tone="error"/> : null,clear:() => setError('')}
}

export function stale(t:T,original:unknown,current:unknown):string | undefined {
  if (JSON.stringify(original) !== JSON.stringify(current))
    return t('تغيّر السجل أثناء التعديل. احتفظ بما كتبته ثم أعد فتحه لمراجعة التغييرات.', 'This record changed while you were editing. Keep a copy of your draft and reopen the latest record.')
}
