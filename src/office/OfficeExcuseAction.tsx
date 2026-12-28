import React, { useState } from 'react'
import type { Lesson } from '../core/types'
import { uid } from '../core/time'
import { contactMethod } from '../requests/scope'
import { Button, Choice, NoticeBox, Row, Stack, Tag, Txt, c } from '../ui'
import { Hint, lessonWhen, studentName, type P, useSave } from './common'
import { currentExcuse, excuseAvailable, officeExcuse, type Contact } from './officeExcuse'

export function OfficeExcuseAction({p,lesson,studentId}:{p:P;lesson:Lesson;studentId:string}) {
  const {t,go,data,actor,lang}=p
  const [review,setReview]=useState<{revision:number;prior?:string;id:string;noticeId:string}>()
  const [contact,setContact]=useState<Contact>()
  const {apply,busy,issue,clear}=useSave(p)
  const ticket=currentExcuse(data,lesson.id,studentId)
  const student=data.students.find(s=>s.id===studentId)
  const name=studentName(p,studentId)
  const undo=!!ticket?.officeContact
  const available=student && student.teacherId===lesson.teacherId && excuseAvailable(data,lesson)
  const label=undo?t('تراجع عن تسجيل العذر','Withdraw office excuse'):t('تسجيل اعتذار الأسرة','Record family excuse')
  function close(){clear();setReview(undefined);setContact(undefined)}
  function start(){
    clear()
    setContact(ticket?.officeContact)
    setReview({revision:data.revision,prior:ticket?.id,id:ticket?.id??uid('excuse'),noticeId:uid('notice')})
  }
  function save(){
    if(!review || !contact || review.revision!==data.revision || review.prior!==ticket?.id)return
    return apply(officeExcuse(data,actor,{...review,studentId,lessonId:lesson.id,contact,undo},t),
      undo?t('تم سحب العذر وإبلاغ الأسرة داخل التطبيق.','Excuse withdrawn. The family can see the update.'):
        t('سُجّل العذر. يظهر الآن للمعلّم والأسرة.','Excuse recorded for the teacher and family.'),close)
  }
  if(!ticket && !available && !review)return null
  if(!review)return <Row wrap gap={8}>
    {ticket && <>
      <Tag label={ticket.status==='pending'?t('اعتذار قيد المراجعة','Pending excuse'):t('عذر معتمد','Approved excuse')}
        tone={ticket.status==='pending'?'amber':'green'}/>
      <Button compact variant="text" label={t('فتح الاعتذار','View excuse')} onPress={()=>go('requests',{id:ticket.id})}/>
    </>}
    {available && (!ticket || undo) && <Button compact variant="soft" label={label} accessibilityLabel={label+' · '+name} onPress={start}/>}
  </Row>
  const changed=!available || review.revision!==data.revision || review.prior!==ticket?.id
  return <Stack gap={10} style={{backgroundColor:undo?c.cream:c.pale,padding:14,borderRadius:14}}>
    <Txt weight="bold" heading>{label}</Txt>
    <Txt weight="medium">{name} · {student?.code}</Txt>
    <Hint>{lessonWhen(lang,lesson)} · {t('القاهرة','Cairo')}</Hint>
    {changed?<NoticeBox tone="error" text={t('تغيّرت البيانات أو بدأ موعد الحصة. ارجع وراجع الحضور.','The record changed or the lesson started. Go back and check attendance.')}/>:
      undo?<Txt>{t('سيظهر التراجع في سجل الأسرة. تظل الحصة في موعدها.','This correction will appear in the family history. The lesson stays on the schedule.')}</Txt>:<>
        <Txt weight="medium">{t('كيف وصلك الاعتذار؟','How did the family contact you?')}</Txt>
        <Row wrap gap={7}>{(['phone','message','inPerson'] as const).map(key=>
          <Choice key={key} label={contactMethod(key,t)} selected={contact===key} onPress={()=>{clear();setContact(key)}}/>)}</Row>
        <Txt>{t('أكّد بعد التحقق من وليّ الأمر. ستعرف الأسرة أن الإدارة سجّلت العذر، ويرى المعلّم حالة الاعتماد فقط. يظل تسجيل الحضور للمعلّم ويُطلب التعويض بشكل منفصل.',
          'Confirm after checking with the guardian. The family sees that the office recorded the excuse. The teacher sees only its approval status. The teacher still records attendance. Make-up lessons are requested separately.')}</Txt>
      </>}
    {issue}
    <Row wrap>
      {!changed && <Button compact disabled={!contact || busy} variant={undo?'danger':'primary'} onPress={save}
        label={undo?t('تأكيد سحب العذر','Confirm withdrawal'):t('تأكيد واعتماد العذر','Confirm and approve excuse')}/>}
      <Button compact variant="outline" label={t('رجوع','Back')} disabled={busy} onPress={close}/>
    </Row>
  </Stack>
}
