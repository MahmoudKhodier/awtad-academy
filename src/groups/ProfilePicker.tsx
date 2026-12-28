import React, { useState } from 'react'
import { Link2, Unlink } from 'lucide-react-native'
import type { ScreenProps, Student } from '../core/types'
import { Hint, Rows, flex, join, personName } from '../office/common'
import { Button, Field, NoticeBox, Row, Stack, Txt, accents, c } from '../ui'
import { matchesQuery, type Draft } from './model'

export function ProfilePicker({p,students,form,change,disabled}:{
  p:ScreenProps; students:Student[]; form:Draft; change:(patch:Partial<Draft>)=>void; disabled:boolean
}) {
  const {t,lang} = p
  const [pick,setPick] = useState(false)
  const [query,setQuery] = useState('')
  const profiles = students.filter(s => s.branch === form.branch.trim())
  function select(student:Student) {
    change({pupilId:student.id,name:form.name.trim() || student.name, phone:form.phone.trim() || student.phone || '',
      age:form.age.trim() || String(student.age ?? '')})
    setQuery('')
    setPick(false)
  }
  if (form.pupilId) {
    const linked = profiles.find(s => s.id === form.pupilId)
    return <Row wrap style={{padding:10,borderRadius:12,backgroundColor:accents.people.soft}}>
      {linked ? <Stack gap={1} style={flex}>
        <Hint>{t('ملف الطالب المرتبط','Linked student profile')}</Hint>
        <Txt size={15} weight="medium">{join(personName(lang,linked),linked.code)}</Txt>
      </Stack> : <NoticeBox text={t('لم يعد الملف في الفرع. افصل الملف لحفظ الطلب.',
        'The profile is no longer in this branch. Unlink it to save the application.')}/>}
      <Button testID="group-unlink" compact icon={Unlink} disabled={disabled} label={t('فصل الملف','Unlink profile')} variant="text"
        onPress={() => change({pupilId:''})}/>
    </Row>
  }
  if (!profiles.length) return null
  const matches = profiles.filter(s => matchesQuery(query,s.phone,s.name,s.nameEn,s.code))
  return <Stack gap={8}>
    <Row wrap>
      <Button testID="group-picker" compact icon={Link2} disabled={disabled} variant="soft" onPress={() => setPick(!pick)}
        label={pick ? t('إغلاق قائمة الطلاب','Close student list') : t('ربط بملف طالب (اختياري)','Link a student profile (optional)')}/>
    </Row>
    {pick && <Stack gap={8} style={{borderColor:c.line,borderWidth:1,borderRadius:12,padding:10}}>
      <Field testID="group-student-search" label={t('ابحث بالاسم أو الرمز أو الهاتف','Search by name, code or phone')} value={query} editable={!disabled}
        autoCapitalize="none" autoCorrect={false} maxLength={160} onChangeText={setQuery}
        onSubmitEditing={() => {if(matches.length === 1) select(matches[0])}}/>
      <Hint>{t('الربط يملأ الخانات الفارغة فقط ولا يغيّر ملف الطالب.',
        'Linking fills blank fields and leaves the student profile unchanged.')}</Hint>
      <Rows p={p} items={matches} limit={4} empty={t('لا يوجد طالب مطابق في هذا الفرع','No matching students in this branch')}
        render={s => <Row wrap gap={6} style={{borderTopWidth:1,borderTopColor:c.line,paddingVertical:6}}>
          <Txt style={{...flex,flexBasis:135}} size={15} weight="medium">{join(personName(lang,s),s.code)}</Txt>
          <Button testID="group-link" compact disabled={disabled} variant="outline" label={t('ربط','Link')}
            accessibilityLabel={join(t('ربط','Link'),personName(lang,s),s.code)} onPress={() => select(s)}/>
        </Row>}/>
    </Stack>}
  </Stack>
}
