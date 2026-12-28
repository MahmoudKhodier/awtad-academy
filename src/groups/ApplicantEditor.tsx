import React, { useRef, useState } from 'react'
import { KeyboardAvoidingView, Modal, Platform, ScrollView, View, type TextInput } from 'react-native'
import { Archive, ArchiveRestore, Check, X } from 'lucide-react-native'
import type { ScreenProps, Student } from '../core/types'
import { digits, normalize } from '../core/time'
import { Filters, Hint, join, personName, timestamp, useSave } from '../office/common'
import { Button, Choice, Field, NoticeBox, Row, Split, Stack, Txt, c, useLayout } from '../ui'
import { useModalInsets } from '../ui/modalInsets'
import { applicant, draft, fieldIssue, localPupil, visibleTo, type Applicant, type Draft, type Reading, type Status } from './model'
import { ProfilePicker } from './ProfilePicker'

type Props = {
  p:ScreenProps & {session?:{collision?:unknown;loadFresh:()=>void;error?:string}}
  initial?:Applicant
  branches:string[]
  students:Student[]
  close:()=>void
  saved:(status:Status)=>void
}

export function ApplicantEditor({p,initial,branches,students,close,saved}:Props) {
  const {data,actor,t,lang,session} = p
  const {height,compact} = useLayout()
  const safe = useModalInsets()
  const edge = compact || height < 500 ? 6 : 18
  const pad = compact || height < 500 ? 12 : 20
  const {apply,busy,issue,clear} = useSave(p)
  const [base,setBase] = useState(initial)
  const [start] = useState(() => draft(actor.branchScope ?? (branches.length === 1 ? branches[0] : ''),initial))
  const [form,setForm] = useState(start)
  const [discard,setDiscard] = useState(false)
  const [conflicts,setConflicts] = useState<(keyof Draft)[]>([])
  const phone = useRef<TextInput>(null)
  const age = useRef<TextInput>(null)
  const point = useRef<TextInput>(null)
  const note = useRef<TextInput>(null)
  const scroll = useRef<ScrollView>(null)
  const latest = base && data.entries.find((e):e is Applicant => e.id === base.id && visibleTo(actor,e,data))
  const changed = !!base && JSON.stringify(latest) !== JSON.stringify(base)
  const original = base ? draft('',base) : start
  const conflict = !changed && conflicts.length ? conflicts[0] : undefined
  const dirty = JSON.stringify(form) !== JSON.stringify(original)
  const status = base?.fields.status ?? 'open'
  const archived = status === 'archived'
  const fixed = !!base || actor.branchScope !== undefined
  const title = base ? t('تعديل طلب الحلقة','Edit application') : t('طلب حلقة جماعية','New group application')
  function change(patch:Partial<Draft>) {
    if (busy) return
    setForm(f => ({...f,...patch}))
    setDiscard(false)
    clear()
  }
  function cancel() {
    if (busy) return
    if (dirty) setDiscard(true)
    else close()
  }
  function submit(next:Status) {
    if (busy || changed || conflict || session?.collision || discard) return
    const record = applicant(actor,form,next,base)
    const link = form.pupilId && !localPupil(actor,data,record.fields.branch,form.pupilId)
    const problem = fieldIssue(record.fields,t) || (link && t('افصل الملف أو اختر طالبًا من الفرع نفسه.',
      'Unlink this profile or choose a student from the same branch.'))
    const message = next === status ? t('حُفظ طلب الحلقة','Application saved') : archived ?
      t('عاد الطلب للمتابعة','Application reopened') : t('نُقل الطلب إلى الأرشيف','Application archived')
    return apply(problem || [{collection:'entries',record}],message,() => saved(next))
  }
  function reviewLatest() {
    if (!latest) return
    // Rebase just the edited fields. A second explicit save is always needed.
    const next = draft('',latest)
    const edited = (Object.keys(form) as (keyof Draft)[]).filter(key => form[key] !== original[key])
    setConflicts(edited.filter(key => next[key] !== original[key] && next[key] !== form[key]))
    setBase(latest)
    setForm({...next,...Object.fromEntries(edited.map(key => [key,form[key]]))})
    clear()
    scroll.current?.scrollTo({y:0,animated:false})
  }
  function resolve(key:keyof Draft, useLatest:boolean) {
    if (useLatest) change({[key]:original[key]})
    setConflicts(remaining => remaining.slice(1))
    scroll.current?.scrollTo({y:0,animated:false})
  }
  function display(key:keyof Draft, value:string) {
    if (!value) return t('فارغ','Empty')
    if (key === 'pupilId') {
      const student = students.find(s => s.id === value && s.branch === form.branch)
      return student ? join(personName(lang,student),student.code) : t('الملف غير متاح','Profile unavailable')
    }
    if (key === 'reading') return value === 'yes' ? t('نعم','Yes') : value === 'no' ? t('لا','No') : t('لم يُحدّد','Not assessed')
    return value
  }
  const labels = {
    name:t('اسم الطالب','Student name'), branch:t('الفرع','Branch'), age:t('السن بالسنوات','Age in years'),
    phone:t('رقم الهاتف','Phone number'), point:t('موضع الحفظ','Memorization point'), pupilId:t('ملف الطالب','Student profile'),
    note:t('ملاحظات المكتب','Office notes'), reading:t('إجادة القراءة','Reading ability'),
  }
  return <Modal transparent visible animationType="fade" statusBarTranslucent navigationBarTranslucent
    supportedOrientations={['portrait','landscape']} accessibilityLabel={title} onRequestClose={cancel}>
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={{flex:1,alignItems:'center',justifyContent:'center',backgroundColor:'rgba(12,28,53,.52)',
        paddingTop:safe.top+edge,paddingBottom:safe.bottom+edge,paddingLeft:safe.left+edge,paddingRight:safe.right+edge}}>
      <View testID="group-editor" accessibilityViewIsModal style={{width:'100%',maxWidth:690,maxHeight:'100%',backgroundColor:c.white,borderRadius:18}}>
        <Row gap={4} style={{paddingHorizontal:pad,paddingVertical:height < 500 ? 4 : 10,borderBottomColor:c.line,borderBottomWidth:1}}>
          <Stack gap={0} style={{flex:1}}>
            <Txt heading weight="bold" size={18}>{title}</Txt>
            {base && height >= 500 && <Hint>{join(archived ? t('مؤرشف','Archived') : t('للمتابعة','Open'),timestamp(lang,base.createdAt))}</Hint>}
          </Stack>
          <Button compact variant="text" icon={X} disabled={busy} label={t('إغلاق','Close')} onPress={cancel}/>
        </Row>
        <ScrollView ref={scroll} style={{flexShrink:1}} contentContainerStyle={{padding:pad,gap:13}}
          keyboardShouldPersistTaps="handled" nestedScrollEnabled>
          {conflict ? <Stack gap={12}>
            <Txt weight="bold" heading>{join(t('عُدّل الحقل مرتين','Both versions changed'),labels[conflict])}</Txt>
            <Hint>{t('اختر القيمة التي تريد الاحتفاظ بها قبل الحفظ.', 'Choose the value to keep before saving.')}</Hint>
            <Stack gap={4} style={{padding:12,borderRadius:12,backgroundColor:c.pale}}>
              <Hint>{t('آخر قيمة محفوظة','Latest saved value')}</Hint>
              <Txt selectable>{display(conflict,original[conflict])}</Txt>
            </Stack>
            <Stack gap={4} style={{padding:12,borderRadius:12,backgroundColor:c.pale}}>
              <Hint>{t('تعديلك','Your edit')}</Hint>
              <Txt selectable>{display(conflict,form[conflict])}</Txt>
            </Stack>
          </Stack> : <>
          {fixed ? <Txt weight="medium">{join(t('الفرع','Branch'),form.branch)}</Txt> : <Stack gap={8}>
            <Field testID="group-branch" label={t('الفرع','Branch')} value={form.branch} maxLength={160}
              onChangeText={branch => change({branch})} editable={!busy && !form.pupilId}
              hint={form.pupilId ? t('افصل الملف أولًا لتغيير الفرع.','Unlink the profile first to change branch.') : undefined}/>
            {!form.pupilId && !!branches.length && <Row wrap gap={6}>
              {branches.filter(b => !form.branch || branches.length <= 6 || normalize(b).includes(normalize(form.branch))).slice(0,6).map(b =>
                <Choice key={b} selected={form.branch === b} disabled={busy} label={b} onPress={() => change({branch:b})}/>)}
            </Row>}
          </Stack>}
          <ProfilePicker key={form.branch} p={p} form={form} students={students} change={change} disabled={busy}/>
          <Field testID="group-name" label={t('اسم الطالب','Student name')} value={form.name} maxLength={160} editable={!busy}
            onChangeText={name => change({name})} returnKeyType="next" onSubmitEditing={() => phone.current?.focus()}/>
          <Split at={480} ratio={1.8} gap={12}>
            <Field testID="group-phone" ref={phone} label={t('رقم الهاتف','Phone number')} value={form.phone} keyboardType="phone-pad"
              maxLength={32} editable={!busy} onChangeText={v => change({phone:digits(v)})}
              returnKeyType="next" onSubmitEditing={() => age.current?.focus()}/>
            <Field testID="group-age" ref={age} label={t('السن بالسنوات','Age in years')} value={form.age} keyboardType="numeric"
              maxLength={3} editable={!busy} onChangeText={v => change({age:digits(v)})}
              returnKeyType="next" onSubmitEditing={() => point.current?.focus()}/>
          </Split>
          <Field testID="group-point" ref={point} label={t('موضع الحفظ','Memorization point')} value={form.point} maxLength={240}
            placeholder={t('مثلًا سورة النبأ أو لم يبدأ بعد','For example, Surah An-Naba or Not started')}
            editable={!busy} onChangeText={point => change({point})} returnKeyType="next"
            onSubmitEditing={() => note.current?.focus()}/>
          <Filters<Reading> label={t('هل يجيد القراءة من المصحف؟','Can the student read from the Quran?')}
            value={form.reading} onChange={reading => change({reading})}
            options={[['yes',t('نعم','Yes')],['no',t('لا','No')],['unknown',t('لم يُحدّد','Not assessed')]]}/>
          <Field testID="group-note" ref={note} label={t('ملاحظات المكتب (اختياري)','Office notes (optional)')} multiline value={form.note}
            style={{minHeight:76}} maxLength={1000} editable={!busy} onChangeText={note => change({note})}/>
          <Hint>{t('الحفظ يسجّل الطلب فقط. يبقى جدول الحصص كما هو.',
            'Saving records the application only. The lesson schedule stays unchanged.')}</Hint>
          </>}
        </ScrollView>
        <Stack gap={8} style={{paddingHorizontal:pad,paddingVertical:height < 500 ? 6 : 12,borderTopColor:c.line,borderTopWidth:1}}>
          {discard ? <>
            <Txt weight="medium">{t('إغلاق دون حفظ التعديلات؟','Close without saving changes?')}</Txt>
            <Row wrap>
              <Button compact label={t('مواصلة التعديل','Keep editing')} onPress={() => setDiscard(false)}/>
              <Button compact variant="outline" label={t('تجاهل التعديلات','Discard edits')} onPress={close}/>
            </Row>
          </> : session?.collision ? <>
            <Hint>{t('هناك تحديث جديد. راجعه قبل حفظ ما كتبته.', 'An update is available. Review it before saving your draft.')}</Hint>
            <Button compact disabled={busy} label={t('مراجعة التحديث','Review update')} onPress={session.loadFresh}/>
          </> : changed ? <>
            <Hint>{t('تغيّر الطلب. سنحتفظ بما عدّلته ونحدّث بقية الخانات للمراجعة.',
              'This application changed. Keep your edits and refresh the other fields for review.')}</Hint>
            <Button compact disabled={busy || !latest} label={t('مراجعة التعديلات','Review edits')} onPress={reviewLatest}/>
          </> : conflict ? <Row wrap gap={8}>
            <Button compact disabled={busy} label={t('استخدام المحفوظ','Use latest')} onPress={() => resolve(conflict,true)}/>
            <Button compact disabled={busy} variant="outline" label={t('الاحتفاظ بتعديلي','Keep my edit')} onPress={() => resolve(conflict,false)}/>
          </Row> : <>
            {issue && session?.error ? <NoticeBox text={session.error} tone="error"/> : issue}
            <Row wrap gap={8}>
              <Button testID="group-save" compact icon={Check} disabled={busy} label={base ? t('حفظ التعديلات','Save changes') : t('حفظ الطلب','Save application')}
                style={{flexGrow:1}} onPress={() => submit(status)}/>
              {base && <Button testID="group-status" compact variant="outline" icon={archived ? ArchiveRestore : Archive} disabled={busy}
                label={archived ? (dirty ? t('حفظ وإعادة للمتابعة','Save and reopen') : t('إعادة للمتابعة','Reopen')) :
                  (dirty ? t('حفظ وأرشفة','Save and archive') : t('أرشفة الطلب','Archive'))}
                style={{flexGrow:1}} onPress={() => submit(archived ? 'open' : 'archived')}/>}
            </Row>
          </>}
        </Stack>
      </View>
    </KeyboardAvoidingView>
  </Modal>
}
