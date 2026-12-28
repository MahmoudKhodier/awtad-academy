import React, { useMemo, useState } from 'react'
import type { Evaluation, ScreenProps } from '../core/types'
import { Button, Empty, Row, Stack } from '../ui'
import { reportPlanSource, reportTask, teacherScope } from './workspace'
import { TeacherContext, useTeacher } from './shared'
import { LessonDetails, Schedule, Today } from './lessons'
import { LessonEditor } from './LessonEditor'
import { TakeAttendance } from './Attendance'
import { Evaluate } from './Evaluate'
import { ReportDetails, Reports } from './Reports'
import { PlanEditor, Roster, StudentDetails } from './Students'

function Unavailable() {
  const { t, go } = useTeacher()
  return <Stack>
    <Empty title={t('الصفحة غير متاحة', 'Page unavailable')}
      detail={t('راجع الحصة أو الطالب من جدولك.', 'Check the lesson or student in your schedule.')} />
    <Row wrap><Button label={t('فتح الجدول', 'Open schedule')} onPress={() => go('schedule')} /></Row>
  </Stack>
}

function ReportPlan({ report, field, reload }: {
  report: Evaluation; field: 'assignment' | 'review'; reload: () => void
}) {
  const { scope, back } = useTeacher()
  const task = reportTask(scope, report, field)
  const [opened] = useState(task)
  // A removed passage permits copying local work only while the original
  // published report is still readable and its pupil and lesson still match.
  if (!task && (!opened || opened.student.id !== report.studentId || opened.lesson.id !== report.lessonId ||
    !reportPlanSource(scope, report))) return <Unavailable />
  return <PlanEditor student={scope.studentById.get(report.studentId)!} fromReport={task ?? null} close={back} reload={reload} />
}

function TeacherRoute() {
  const { scope, route } = useTeacher()
  const [version, setVersion] = useState(0)
  const reload = () => setVersion(n => n + 1)
  const { name, id, sub } = route
  const lesson = id ? scope.lessonById.get(id) : undefined
  switch (name) {
    case 'today': return <Today />
    case 'schedule': return <Schedule />
    case 'roster': return <Roster />
    case 'reports': return <Reports />
    case 'createSession':
      if (!id || lesson) return <LessonEditor source={lesson} />
      break
    case 'lesson':
      if (lesson) return <LessonDetails lesson={lesson} />
      break
    case 'attendance':
      if (lesson && lesson.status !== 'cancelled') return <TakeAttendance lesson={lesson} />
      break
    case 'student': {
      const student = id && scope.studentById.get(id)
      if (student) return <StudentDetails student={student} />
      break
    }
    case 'evaluate': {
      const student = sub && scope.studentById.get(sub)
      if (lesson && student && lesson.status !== 'cancelled' && lesson.studentIds.includes(student.id))
        return <Evaluate key={version} lesson={lesson} student={student} reload={reload} />
      break
    }
    case 'report': {
      const report = scope.evaluations.find(e => e.id === id)
      if (report && (sub === 'plan-assignment' || sub === 'plan-review'))
        return <ReportPlan key={version} report={report} field={sub === 'plan-assignment' ? 'assignment' : 'review'} reload={reload} />
      if (report) return <ReportDetails report={report} />
      break
    }
  }
  return <Unavailable />
}

export function TeacherScreen(props: ScreenProps) {
  const { actor, data, route, t } = props
  const scope = useMemo(() => teacherScope(data, actor), [data, actor])
  if (!scope) return <Empty title={t('هذه الصفحة للمعلمين فقط', 'Teacher access only')} />
  const key = JSON.stringify([actor.id, route.name, route.id, route.sub, route.activity])
  return <TeacherContext.Provider value={{ ...props, scope }}>
    <TeacherRoute key={key} />
  </TeacherContext.Provider>
}
