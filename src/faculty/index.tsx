import React, { useMemo, useRef, useState } from 'react'
import type { Entry, ScreenProps } from '../core/types'
import { Card, Empty, Section, Stack } from '../ui'
import {pendingRequirements} from '../requirements/model'
import { scope } from './model'
import { Choices, Drafts, Picker, name, type P } from './shared'
import { Profile, Reminders } from './Profile'
import { FamilyReports, StudentReports } from './Reports'
import { Availability } from './Availability'
import { Observations, Ratings } from './Quality'
import { Points } from './Points'

export function FacultyScreen(p: ScreenProps) {
  // Reset drafts and selection when the account, family or destination changes.
  const key = JSON.stringify([p.demo, p.actor.role, p.actor.id, p.route.name, p.route.id, p.route.sub,
    p.actor.role === 'parent' && p.student?.id])
  return <Workspace key={key} {...p} />
}

function Workspace(props: ScreenProps) {
  const { actor, data, student, route, t, lang, busy, save, toast } = props
  const scoped = useMemo(() => scope(data, actor, student), [data, actor, student])
  const { teachers, office, parent, child } = scoped
  const calendar = route.name === 'availability'
  const [selected, select] = useState(() => teachers.find(x => x.id === route.id)?.id ??
    (calendar && office ? '' : teachers[0]?.id ?? ''))
  const [drafts] = useState(() => new Map())
  const pending = useRef(false)
  const [view, setView] = useState(route.sub)
  if (!['availability', 'faculty', 'quality'].includes(route.name) || actor.role === 'visitor' ||
    (parent && route.name === 'faculty')) return <Empty title={t('هذه الصفحة غير متاحة لهذا الحساب.', 'This page is unavailable for this account.')} />
  if (parent && !child) return <Empty title={t('اختر طالبًا مرتبطًا بحسابك أولًا.', 'Choose a linked student first.')} />
  const teacher = teachers.find(x => x.id === selected) ?? teachers[0]
  if (!teacher) return <Empty title={t('لا يوجد معلم نشط.', 'No active teacher.')} />
  const commit = async (entries: Entry[], success: string) => {
    if (pending.current || busy || !entries.length) return false
    pending.current = true
    try {
      const ok = await save(entries.map(record => ({ collection: 'entries', record })))
      if (ok) toast(success)
      return ok
    } finally { pending.current = false }
  }
  const p: P = {
    ...props, scope: scoped, teacher, commit,
    rows: scoped.entries.filter(e => e.staffId === teacher.id),
    pupils: scoped.students.filter(s => s.teacherId === teacher.id),
    lessons: scoped.lessons.filter(l => l.teacherId === teacher.id),
  }
  const tabs: [string, string][] = route.name === 'faculty' ? [
    ['profile', t('ملف المعلم', 'Teacher profile')], ['reminders', t('التذكيرات', 'Reminders')],
    ['monthly', t('تقارير الطلاب', 'Student reports')], ['nomination', t('الطلاب الأوائل', 'Top pupils')],
  ] : parent ? [
    ['monthly', t('المستوى الشهري', 'Monthly progress')], ['rating', t('تقييم المعلم', 'Rate teacher')],
  ] : [
    ['quality', t('متابعة الحلقات', 'Observations')], ['points', t('النقاط', 'Points')],
    ['rating', t('تقييمات أولياء الأمور', 'Parent ratings')], ['monthly', t('تقارير الطلاب', 'Student reports')],
  ]
  if (route.name === 'faculty' && pendingRequirements(data, actor).length) tabs.splice(2)
  const tab = tabs.find(([k]) => k === view)?.[0] ?? tabs[0][0]
  return <Drafts.Provider value={drafts}>
    <Stack>
      <Card gap={12}>
        {office ? <Picker p={p} items={teachers} value={calendar && !selected ? '' : teacher.id} change={select}
          label={t('المعلم', 'Teacher')} all={calendar ? t('جميع المعلمين', 'All teachers') : undefined} />
          : <Section title={name(lang, teacher)} subtitle={child ? name(lang, child) : undefined} />}
        {!calendar && <Choices value={tab} options={tabs} change={setView} />}
      </Card>
      {calendar ? <Availability key={selected || 'all'} p={p} all={office && !selected} select={select} /> :
        <Stack key={teacher.id}>
          {tab === 'profile' && <Profile p={p} />}
          {tab === 'reminders' && <Reminders p={p} />}
          {tab === 'nomination' && <StudentReports p={p} nominations />}
          {tab === 'monthly' && (parent ? <FamilyReports p={p} /> : <StudentReports p={p} />)}
          {tab === 'quality' && <Observations p={p} />}
          {tab === 'points' && <Points p={p} />}
          {tab === 'rating' && <Ratings p={p} />}
        </Stack>}
    </Stack>
  </Drafts.Provider>
}
