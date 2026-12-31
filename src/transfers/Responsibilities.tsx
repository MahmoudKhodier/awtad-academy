import React, { useState } from 'react'
import type { Person, Student } from '../core/types'
import { Filters, Hint, ListRow, Rows, Title, join, matches, personName, staffName, stale, useSave, type P } from '../office/common'
import { Button, Card, Field, NoticeBox, Stack } from '../ui'
import { appoint, assignments, checkedChanges, inScope } from './model'

function Students({p,items}:{p:P;items:Student[]}) {
  return <Rows p={p} items={items} empty={p.t('لا يوجد طلاب حاليًا','No current students')} limit={6} render={s=>
    <ListRow title={personName(p.lang,s)} detail={join(s.code,s.branch,s.level)}
      action={<Button label={p.t('فتح الملف','Open profile')} variant="outline" compact onPress={()=>p.go('student',{id:s.id})}/>}/>}/>
}

export function Responsibilities({p,id}:{p:P;id:string}) {
  const {t,data,actor,lang}=p
  const [q,setQ]=useState('')
  const list=assignments(data,actor,id)
  const filtered=list.filter(({teacher,students})=>matches(q,teacher.name,teacher.nameEn) ||
    students.some(s=>matches(q,s.name,s.nameEn,s.code)))
  return <Card>
    <Title>{join(t('المعلمون والطلاب تحت الإشراف','Assigned teachers and students'),staffName(p,id))}</Title>
    {!!list.length && <Field label={t('ابحث بمعلم أو طالب أو رمز','Search by teacher, student or code')} value={q} onChangeText={setQ}/>}
    <Rows p={p} items={filtered} empty={list.length?t('لا توجد نتائج','No matches'):t('لا يوجد معلمون مسندون','No assigned teachers')}
      render={({teacher,students})=><Stack>
        <ListRow title={personName(lang,teacher)} detail={join(t('الطلاب','Students'),students.length)}
          action={actor.role==='manager' && <Button label={t('ملف المعلم','Teacher profile')} variant="outline" compact onPress={()=>p.go('staffReport',{id:teacher.id})}/>}/>
        <Students p={p} items={students}/>
      </Stack>}/>
  </Card>
}

export function TeacherAssignment({p,teacher}:{p:P;teacher:Person}) {
  const {data,t,actor,lang}=p
  const current=data.entries.find(e=>e.kind==='teacherCoordinator' && e.staffId===teacher.id)
  const [draft,setDraft]=useState<{base:typeof current;id:string}>()
  const {busy,apply,issue}=useSave(p)
  const coordinators=data.people.filter(c=>c.active && c.role==='coordinator')
  const students=data.students.filter(s=>s.teacherId===teacher.id && inScope(actor,s))
  const name=current?.fields.coordinatorId
  const id=draft?.id??name??''
  const inactive=name && !coordinators.some(c=>c.id===name)
  function save() {
    const now=new Date()
    const row=appoint(actor,teacher.id,id,now,current)
    apply(stale(t,draft?.base,current) || checkedChanges(actor,data,[row],now) ||
      t('اختر إداريًا نشطًا.','Choose an active coordinator.'),
      id?t('حُفظ الإداري المسؤول','Coordinator saved'):t('أُلغي الإسناد','Assignment removed'),()=>setDraft(undefined))
  }
  return <Card>
    <Title>{join(t('الإداري المسؤول','Responsible coordinator'),name?staffName(p,name):t('غير مسند','Unassigned'))}</Title>
    {inactive && <NoticeBox text={t('الإداري موقوف. اختر إداريًا نشطًا.','This coordinator is inactive. Choose an active coordinator.')}/>}
    {teacher.active && actor.role==='manager' && <>
      <Filters options={[[ '',t('بدون إداري','No coordinator')],...coordinators.map(c=>[c.id,personName(lang,c)] as const)]}
        value={id} onChange={id=>setDraft({base:current,id})}/>
      <Hint>{t('الإسناد للمتابعة فقط ولا يغيّر صلاحيات الفروع.','Assignments organise follow-up. Branch permissions stay unchanged.')}</Hint>
      {issue}
      {draft && stale(t,draft.base,current) ? <Button variant="outline" label={t('عرض الإسناد الحالي','Show current assignment')}
        onPress={()=>setDraft(undefined)}/> :
        <Button disabled={busy || id===(name??'')} label={id || !name?t('حفظ الإداري المسؤول','Save coordinator'):t('إلغاء الإسناد','Remove assignment')} onPress={save}/>}
    </>}
    <Title>{join(t('الطلاب الحاليون','Current students'),students.length)}</Title>
    <Students p={p} items={students}/>
  </Card>
}
