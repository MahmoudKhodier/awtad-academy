import React from 'react'
import { onlineHold } from '../core/attendance'
import { fullDate } from '../core/time'
import { Button, Card, Empty, Row, Stack, Txt, c } from '../ui'
import { display, type FamilyProps } from './model'
import { familyMembers } from './profile'

// Back can return to a private reading, lesson or report after a student switch.
// Only identify the currently selected child, never the owner of the old link.
export function MissingFamilyItem({ p, title, page }: {
  p: FamilyProps; title: string; page: 'schedule' | 'plan' | 'reports'
}) {
  const { t, lang, go } = p
  const { selected, students } = familyMembers(p)
  if (!selected) return <Empty title={t('حساب الطالب غير متاح', 'Student unavailable')} />
  const label = page === 'schedule' ? t('عرض المواعيد', 'View schedule') :
    page === 'plan' ? t('عرض الخطة', 'View study plan') : t('عرض التقارير', 'View reports')
  return <Card>
    <Empty title={title} detail={t('الطالب الحالي · ', 'Current student · ') + display(selected, lang)}
      action={<Stack gap={8} style={{ maxWidth: '100%' }}>
        <Button label={label} onPress={() => go(page)} />
        {students.length > 1 && <Button variant="outline" label={t('تبديل الطالب', 'Switch student')}
          onPress={() => go('family')} />}
      </Stack>} />
  </Card>
}

export function AttendanceAlert({ p }: { p: FamilyProps }) {
  const { data, student, actor, t, lang, go } = p
  const hold = onlineHold(data, student.id, actor)
  if (!hold) return null
  const pending = data.tickets.find(r => r.kind === 'reactivate' && r.studentId === student.id &&
    r.submittedBy === actor.id && r.status === 'pending' && r.lessonId === hold.lessonId)
  const lesson = data.lessons.find(l => l.id === hold.lessonId && l.studentIds.includes(student.id))
  return <Card gap={8} style={{ backgroundColor: c.cream, borderColor: c.gold }} testID="attendance-hold">
    <Txt weight="bold" heading size={18} color={c.amber}>{t('رابط الحلقة موقوف مؤقتًا', 'Online access is paused')}</Txt>
    <Txt>{t('سُجّل غيابان متتاليان دون عذر. يمكنك متابعة الورد والتقارير أثناء مراجعة الإدارة.',
      'Two consecutive unexcused absences were recorded. You can still use your study plan and reports.')}</Txt>
    {lesson && <Txt size={14}>{t('تاريخ الغياب الثاني · ', 'Second absence · ') + fullDate(lesson.date, lang)}</Txt>}
    {hold.pending && <Txt weight="medium">{t('طلب إعادة التفعيل قيد المراجعة.', 'Reactivation is under review.')}</Txt>}
    <Row wrap gap={6}>
      {!hold.pending && <Button compact label={t('طلب إعادة تفعيل الرابط', 'Request link reactivation')}
        onPress={() => go('request', { sub: 'reactivate' })} />}
      {pending && <Button compact label={t('متابعة الطلب', 'Track request')} onPress={() => go('request', { id: pending.id })} />}
      <Button compact variant="text" label={t('مراجعة الحضور', 'Review attendance')} onPress={() => go('reports', { sub: 'absent' })} />
    </Row>
  </Card>
}
