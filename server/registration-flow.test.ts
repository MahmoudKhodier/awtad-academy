import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildRegistration, emptyForm } from '../src/catalog/application.ts'
import { apiFor } from '../src/core/client.ts'
import { createSeed, emptyAcademy } from '../src/core/seed.ts'
import { today, uid } from '../src/core/time.ts'
import type { Evaluation, Student, Subscription, T } from '../src/core/types.ts'
import { reportSummary } from '../src/family/studyData.ts'
import { handover } from '../src/office/handover.ts'
import { processIntake, saveSubscription, weeklyLessons, type Result } from '../src/office/rules.ts'
import { evaluationError, evaluationInput, evaluationRecord } from '../src/teacher/validation.ts'
import { attendanceChanges, lessonWork, teacherScope } from '../src/teacher/workspace.ts'
import { provision } from './auth.ts'
import { secret, startSandbox } from './testing.ts'

const ar: T = value => value
function batch(result: Result) {
  assert.ok(Array.isArray(result), String(result))
  return result
}

test('connected registration through published reports keeps classmates’ families separate', async t => {
  // Sunday, 15:00 in Cairo. The sandbox gives p1 the two existing children.
  t.mock.timers.enable({apis: ['Date'], now: new Date('2026-12-27T13:00:00Z')})
  const seed = createSeed()
  const students = seed.students.filter(s => s.id === 's1' || s.id === 's2')
  const people = seed.people.filter(p => p.role !== 'manager')
  const app = await startSandbox({...emptyAcademy(), people, students})
  t.after(() => app.close())
  const api = apiFor(app.url)
  const office = (await api.login({...app.credentials.get('a1')!, role: 'coordinator'})).token
  const teacher = (await api.login({...app.credentials.get('t1')!, role: 'teacher'})).token
  const classmateFamily = (await api.login({...app.credentials.get('p1')!, role: 'parent'})).token

  const application = buildRegistration({
    ...emptyForm(), name: 'طالب اختبار جديد', birth: '٠٢/٠٢/٢٠١٧', guardian: 'ولي اختبار',
    email: 'guardian@example.invalid', phone: '+١٢٠٢٥٥٥٠١٢٣', residence: 'مدينة تجريبية',
    teacher: 'male', level: 'المستوى الثالث', days: [0], time: '١٧:٣٠', agreed: true,
  }, 'online', 'group', ar)
  assert.ok(application)
  const receipt = await api.register(application)
  assert.deepEqual(Object.keys(receipt), ['id'])
  assert.ok(receipt.id && receipt.id !== application.id)
  const intake = await api.state(office)
  assert.deepEqual(intake.data.registrations, [{...application, id: receipt.id}])
  assert.deepEqual(intake.data.students, students)
  assert.deepEqual((await api.state(teacher)).data.registrations, [])
  assert.deepEqual((await api.state(classmateFamily)).data.registrations, [])

  const note = 'تم تأكيد موعد المجموعة'
  const contact = processIntake({...intake, t: ar}, receipt.id, 'contacted', note)
  const contacted = await api.save(office, intake.data.revision, batch(contact))
  assert.deepEqual(contacted.data.students, students)
  const [request] = contacted.data.registrations
  assert.equal(request.status, 'contacted')
  assert.equal(request.response, note)
  assert.equal(request.preferredTime, '17:30')
  const student: Student = {
    id: uid('student'), code: 'NEW810207', teacherId: 't1', name: request.name, nameEn: '',
    phone: request.phone, email: request.email, activity: request.activity, level: request.level,
    branch: request.branch, age: request.age,
  }
  const accept = batch(processIntake({...contacted, t: ar}, receipt.id, 'accepted', note, student))
  const incomplete = accept.filter(change => change.collection === 'registrations')
  await assert.rejects(api.save(office, contacted.data.revision, incomplete), /INVALID/)
  assert.deepEqual(await api.state(office), contacted)
  const accepted = await api.save(office, contacted.data.revision, accept)
  assert.equal(accepted.data.revision, contacted.data.revision + 1)
  assert.deepEqual(accepted.data.registrations, [
    {...request, status: 'accepted', assignedTeacher: 't1', acceptedStudentId: student.id},
  ])
  assert.deepEqual(accepted.data.students, [...students, student])
  assert.deepEqual(accepted.data.lessons, [])
  assert.deepEqual(accepted.data.subscriptions, [])
  assert.deepEqual((await api.state(classmateFamily)).actor.studentIds, ['s1', 's2'])

  // The local administrator has independently verified the relationship.
  // Use the same operation as server/admin.ts and the ID from the accepted profile.
  const admitted = accepted.data.students.find(s => s.id === student.id)
  assert.ok(admitted)
  const credentials = {role: 'parent' as const, code: 'family-new', password: secret()}
  await provision(app.store, {
    id: 'p-new', role: credentials.role, code: credentials.code, name: request.guardian, studentIds: [admitted.id],
  }, credentials.password)
  const family = await api.login(credentials)
  assert.deepEqual(family.actor.studentIds, [student.id])
  assert.deepEqual(family.data.students, [student])
  assert.deepEqual(family.data.registrations, [])
  assert.deepEqual(family.data.lessons, [])

  // Provisioning advanced the school revision. Refresh before the next office save.
  const refreshed = await api.state(office)
  assert.equal(refreshed.data.revision, accepted.data.revision + 1)
  const term: Subscription = {
    id: uid('subscription'), studentId: student.id, activity: student.activity,
    start: today(), end: '2027-01-26', sessions: 4, status: 'active',
  }
  const subscription = saveSubscription({...refreshed, t: ar}, term)
  const subscribed = await api.save(office, refreshed.data.revision, batch(subscription))
  assert.deepEqual(subscribed.data.lessons, [])
  const bookings = weeklyLessons({...subscribed, t: ar}, {
    id: '', teacherId: student.teacherId, activity: student.activity, studentIds: [student.id, 's1'],
    title: 'حلقة جماعية', titleEn: '', date: today(), time: request.preferredTime, duration: 30, status: 'scheduled',
  }, 1, () => uid('lesson'))
  const scheduled = await api.save(office, subscribed.data.revision, batch(bookings))
  assert.equal(scheduled.data.lessons.length, 1)
  const [group] = scheduled.data.lessons
  assert.equal(group.status, 'scheduled')
  assert.equal(group.date, today())
  assert.equal(group.time, request.preferredTime)
  const reopened = handover({...await api.state(office), route: {name: 'enrollments', id: receipt.id}})
  assert.ok(reopened?.state === 'linked')
  assert.deepEqual(reopened.student, student)
  assert.deepEqual(reopened.term, term)
  assert.deepEqual(reopened.lesson, group)
  const linked = await api.state(family.token)
  assert.deepEqual(linked.data.lessons, [{...group, studentIds: [student.id]}])
  assert.deepEqual(linked.data.subscriptions, [term])
  const classmate = await api.state(classmateFamily)
  assert.deepEqual(classmate.data.lessons, [{...group, studentIds: ['s1']}])
  assert.deepEqual(classmate.data.subscriptions, [])

  t.mock.timers.tick(3 * 60 * 60 * 1000) // 18:00 in Cairo, after the lesson.
  const roster = await api.state(teacher)
  const scope = teacherScope(roster.data, roster.actor)
  assert.ok(scope)
  const lesson = scope.lessonById.get(group.id)
  assert.deepEqual(lesson, group)
  const attendance = attendanceChanges(scope, lesson, new Map([[student.id, 'present'], ['s1', 'absent']]),
    () => uid('evaluation'), new Date().toISOString())
  const marked = await api.save(teacher, roster.data.revision,
    attendance.map(record => ({collection: 'evaluations', record})))
  const drafts = teacherScope(marked.data, marked.actor)
  const present = drafts?.report(lesson.id, student.id)
  const absent = drafts?.report(lesson.id, 's1')
  assert.ok(present && absent)
  assert.equal(present.attendance, 'present')
  assert.equal(absent.attendance, 'absent')
  assert.ok(!present.published && !absent.published)
  assert.deepEqual((await api.state(family.token)).data.evaluations, [])
  assert.deepEqual((await api.state(classmateFamily)).data.evaluations, [])

  const input = evaluationInput(present)
  input.scores = {memorization: '٩', revision: '٨', tajweed: '٩', behavior: '١٠'}
  input.notes = 'أحسنت، راجع المدود'
  input.assignment = {surah: 112, from: '١', to: '٤'}
  input.marks = [{surah: 1, ayah: 2, word: 1, status: 'practice'}]
  const saveEvaluation = (revision: number, record: Evaluation) =>
    api.save(teacher, revision, [{collection: 'evaluations', record}])
  assert.equal(evaluationError(input, false, ar), undefined)
  const graded = await saveEvaluation(marked.data.revision,
    evaluationRecord(input, lesson, student.id, false, present.id, present.createdAt))
  const draft = graded.data.evaluations.find(e => e.id === present.id)
  assert.ok(draft && !draft.published)
  assert.deepEqual((await api.state(family.token)).data.evaluations, [])
  assert.deepEqual((await api.state(classmateFamily)).data.evaluations, [])

  const reviewed = evaluationInput(draft)
  assert.equal(evaluationError(reviewed, true, ar), undefined)
  const first = await saveEvaluation(graded.data.revision,
    evaluationRecord(reviewed, lesson, student.id, true, draft.id, draft.createdAt))
  const expected = {
    ...present, published: true, memorization: 9, revision: 8, tajweed: 9, behavior: 10,
    notes: input.notes, marks: input.marks, assignment: {surah: 112, from: 1, to: 4},
  }
  assert.deepEqual((await api.state(family.token)).data.evaluations, [expected])
  assert.deepEqual((await api.state(classmateFamily)).data.evaluations, [])

  const other = evaluationInput(absent)
  other.notes = 'غياب عن الحلقة'
  assert.equal(evaluationError(other, true, ar), undefined)
  const second = await saveEvaluation(first.data.revision,
    evaluationRecord(other, lesson, 's1', true, absent.id, absent.createdAt))
  const completed = teacherScope(second.data, second.actor)
  assert.ok(completed)
  assert.equal(lessonWork(completed, lesson).published, 2)
  await api.save(teacher, second.data.revision, [{collection: 'lessons', record: {...lesson, status: 'complete'}}])

  // Check raw API results before using any family-side display logic.
  const own = await api.state(family.token)
  const unrelated = await api.state(classmateFamily)
  assert.deepEqual(own.data.lessons, [{...group, studentIds: [student.id], status: 'complete'}])
  assert.deepEqual(own.data.evaluations, [expected])
  assert.equal(reportSummary(own.data.evaluations).average, 90)
  assert.deepEqual(unrelated.data.students, students)
  assert.deepEqual(unrelated.data.lessons, [{...group, studentIds: ['s1'], status: 'complete'}])
  assert.deepEqual(unrelated.data.evaluations, [{...absent, published: true, notes: other.notes}])
  assert.equal(reportSummary(unrelated.data.evaluations).absent, 1)
})
