// Something changes in the office after a decision was made. Nothing may be lost,
// doubled or moved to the wrong person without somebody being told.
import assert from 'node:assert/strict'
import { afterEach, beforeEach, mock, test, type TestContext } from 'node:test'
import type { Academy, Entry, Evaluation, Lesson, Mutation, Person, Registration, Student, Ticket } from '../src/core/types.ts'
import { branchFor, emptyForm, registrationFields } from '../src/catalog/application.ts'
import { branchLabel, canonicalBranch } from '../src/core/branch.ts'
import { weekday } from '../src/core/time.ts'
import { studentInfo } from '../src/family/model.ts'
import { closingReview } from '../src/insights/model.ts'
import { facultyOpening, findPlacements, initialSearch, placementChanges } from '../src/office/placement.ts'
import { officeExcuse } from '../src/office/officeExcuse.ts'
import { saveStudent, scheduleChanges } from '../src/office/rules.ts'
import { makeupExists, replacementChanges } from '../src/postponements/model.ts'
import { overlap } from '../src/requests/booking.ts'
import { schedule } from '../src/transfers/model.ts'
import { search } from '../src/transfers/planner.ts'
import { accountsRoute, listAccounts } from './accounts.ts'
import { issueSession, resolveActor } from './auth.ts'
import { repairBranches } from './branches.ts'
import { readInsights } from './insights.ts'
import { tick } from './maintenance.ts'
import { save, sessionState } from './policy.ts'
import { Store } from './store.ts'

const at = '2027-01-04T10:00:00Z', t = (_: string, en: string) => en
beforeEach(() => mock.timers.enable({apis: ['Date'], now: new Date(at)}))
afterEach(() => mock.timers.reset())
const person = (id: string, role: Person['role'] = 'teacher'): Person => ({id, name: id, nameEn: '', role, active: true})
const pupil = (id = 's', teacherId = 'A'): Student => ({id, code: 'code-' + id, teacherId, name: 'Pupil ' + id, nameEn: '', email: '', branch: 'East', level: '1', activity: 'online'})
const lesson = (id: string, date = '2027-01-08', time = '12:00', more: Partial<Lesson> = {}): Lesson => ({id, date, time, teacherId: 'A', studentIds: ['s'],
  activity: 'online', title: 'Class', titleEn: '', duration: 30, status: 'scheduled', meetingUrl: 'https://meet.google.com/abc-defg-hij', ...more})
const grade = (lessonId: string, studentId = 's', more: Partial<Evaluation> = {}): Evaluation => ({id: lessonId + studentId, lessonId, studentId, teacherId: 'A', attendance: 'present',
  memorization: 0, revision: 0, tajweed: 0, behavior: 0, notes: '', published: true, createdAt: at, ...more})
const slot = (date: string, time = '12:00', duration = '30'): Entry => ({id: 'slot', kind: 'slot', staffId: 'B', authorId: 'B', createdAt: at,
  fields: {active: '1', day: String(weekday(date)), time, duration}})

function school(context: TestContext, rest: Partial<Academy> = {}) {
  const store = new Store(':memory:')
  context.after(() => store.close())
  const people = [person('M', 'manager'), person('A'), person('B'), person('C', 'coordinator')]
  store.transaction(() => {
    const all = {students: [pupil(), pupil('q'), pupil('r', 'B')], people, ...rest}
    for (const [collection, rows] of Object.entries(all)) for (const record of rows as Student[]) store.write({collection, record} as Mutation)
    for (const {id, role} of [...people, {id: 'P', role: 'parent'}, {id: 'P2', role: 'parent'}])
      store.db.prepare('INSERT INTO accounts(id,role,code,name,password_hash) VALUES (?,?,?,?,?)').run(id, role, id, id, 'fake')
    store.link('P', 's')
    store.link('P2', 's')
  })
  const read = () => store.read(), actor = (id: string) => resolveActor(store, id, read())!
  return {
    store, read, actor, ctx: () => ({data: read(), actor: actor('M'), t}),
    view: (id: string, scopes?: Map<string, string>) => sessionState({actor: actor(id), academy: read()}, scopes),
    commit(id: string, changes: Mutation[] | string) {
      assert.ok(typeof changes !== 'string', String(changes))
      store.transaction(() => save(store, actor(id), read(), JSON.parse(JSON.stringify({revision: store.revision(), changes}))))
    },
    advance: (now: string) => store.transaction(() => tick(store, undefined, read(), new Date(now))),
  }
}
type School = ReturnType<typeof school>
function transfer(x: School, date: string) {
  const [student] = x.read().students
  const [choice] = search(x.read(), student, date, new Date()).choices
  assert.ok(choice)
  x.commit('M', schedule(x.actor('M'), student, date, choice, new Date()).map(record => ({collection: 'entries', record})))
  return () => x.read().entries.find(e => e.kind === 'studentTransfer')!.fields
}

test('a scheduled transfer waits for classmates\' reports, and stops if they never come', c => {
  const group = lesson('group', '2027-01-05', '12:00', {studentIds: ['s', 'q']})
  const lessons = [group, lesson('next')]
  for (const published of [true, false]) {
    const x = school(c, {lessons, entries: [slot('2027-01-08')]})
    const plan = transfer(x, '2027-01-08')
    x.advance('2027-01-08T01:00:00Z')
    assert.equal(plan().status, 'scheduled')
    assert.deepEqual(x.view('A').data.lessons.map(l => l.id), ['group', 'next'])
    if (published) {
      mock.timers.setTime(Date.parse('2027-01-08T01:30:00Z'))
      x.commit('A', [{collection: 'lessons', record: {...group, status: 'complete'}}, {collection: 'evaluations', record: grade('group', 'q')}])
      x.advance('2027-01-08T02:00:00Z')
    } else x.advance('2027-01-08T10:30:00Z')
    assert.deepEqual([plan().status, x.read().students[0].teacherId], published ? ['executed', 'B'] : ['blocked', 'A'])
    mock.timers.setTime(Date.parse(at))
  }
})

test('a transfer never overlaps a class that crosses the spring clock change', c => {
  const busy = lesson('busy', '2027-04-29', '23:30', {duration: 90, teacherId: 'B', studentIds: ['r']}), next = lesson('next', '2027-04-30', '01:00')
  const x = school(c, {lessons: [busy, next], entries: [slot('2027-04-30', '01:00')]})
  assert.ok(overlap(busy, {...next, teacherId: 'B'}))
  assert.equal(search(x.read(), x.read().students[0], '2027-04-29', new Date()).issue, 'unavailable')
  const free = school(c, {lessons: [busy, {...next, time: '02:00'}], entries: [slot('2027-04-30', '02:00')]})
  assert.equal(search(free.read(), free.read().students[0], '2027-04-29', new Date()).choices[0]?.id, 'B')
})

test('an opening promised to a transfer is not offered or booked for someone else', c => {
  const x = school(c, {lessons: [lesson('next')], entries: [slot('2027-01-08')]})
  const offered = () => findPlacements(x.ctx(), initialSearch('2027-01-08')).teachers.length
  assert.equal(offered(), 1)
  const pick = facultyOpening(x.ctx(), 'slot', '2027-01-08')!
  const other = lesson('new', '2027-01-08', '12:00', {teacherId: 'B', studentIds: ['r']})
  const plan = transfer(x, '2027-01-08')
  assert.equal(offered(), 0)
  assert.equal(facultyOpening(x.ctx(), 'slot', '2027-01-08'), undefined)
  assert.equal(typeof placementChanges(x.ctx(), other, [pick], 1, true, () => 'new'), 'string')
  assert.equal(typeof scheduleChanges(x.ctx(), [other]), 'string')
  assert.throws(() => x.commit('M', [{collection: 'lessons', record: other}]), {code: 'INVALID'})
  x.advance('2027-01-08T01:00:00Z')
  assert.equal(plan().status, 'executed')
})

test('a make-up stays with the student it was booked for', c => {
  const source = lesson('source', '2027-01-02', '09:00', {studentIds: ['s', 'q'], status: 'complete'}), makeup = lesson('makeup')
  const x = school(c, {lessons: [source]})
  x.commit('A', replacementChanges('makeup', source, makeup, 'Weather', false))
  const swapped = {...makeup, studentIds: ['q']}
  assert.match(String(scheduleChanges(x.ctx(), [swapped])), /make-up/)
  assert.throws(() => x.commit('M', [{collection: 'lessons', record: swapped}]), {code: 'INVALID'})
  x.commit('M', scheduleChanges(x.ctx(), [{...makeup, time: '13:00'}]))
  assert.deepEqual(['s', 'q'].map(id => makeupExists(x.read(), 'source', [id])), [true, false])
})

test('two guardians cannot each book a make-up for the same missed lesson', c => {
  const source = lesson('old', '2027-01-02', '09:00', {status: 'complete', activity: 'onsite', meetingUrl: undefined})
  const open = (id: string, date: string): Entry => ({...slot(date, '13:00'), id, staffId: 'A', authorId: 'A'})
  const x = school(c, {students: [{...pupil(), activity: 'onsite'}], lessons: [source], evaluations: [grade('old', 's', {attendance: 'absent'})],
    entries: [open('o1', '2027-01-06'), open('o2', '2027-01-07')]})
  const request = (id: string, submittedBy: string, requestedDate: string): Ticket => ({id, kind: 'makeup', studentId: 's', lessonId: 'old', submittedBy,
    requestedDate, requestedTime: '13:00', message: 'Please', status: 'pending', createdAt: at})
  x.commit('P', [{collection: 'tickets', record: request('t1', 'P', '2027-01-06')}])
  assert.throws(() => x.commit('P2', [{collection: 'tickets', record: request('t2', 'P2', '2027-01-07')}]), {code: 'INVALID'})
})

test('moving an excused lesson releases the excuse and tells the family', c => {
  const next = lesson('next')
  for (const by of ['M', 'A']) {
    const x = school(c, {lessons: [next]})
    x.commit('M', officeExcuse(x.read(), x.actor('M'), {id: 'excuse', noticeId: 'n', lessonId: 'next', studentId: 's', contact: 'phone', undo: false}, t))
    assert.equal(x.view('P').data.lessons[0].meetingUrl, undefined)
    // Any other edit keeps it.
    x.commit('M', scheduleChanges(x.ctx(), [{...x.read().lessons[0], title: 'Renamed'}]))
    assert.equal(x.read().tickets[0].status, 'approved')
    const row = {...x.read().lessons[0], date: '2027-01-12'}
    x.commit(by, by === 'M' ? scheduleChanges(x.ctx(), [row]) : replacementChanges('postpone', x.read().lessons[0], row, 'Sick', true))
    const {data} = x.view('P')
    assert.deepEqual([data.tickets[0].status, data.lessons[0].meetingUrl, data.notices.at(-1)?.titleEn], ['cancelled', next.meetingUrl, 'New time for an excused lesson'])
    assert.match(data.notices.at(-1)!.bodyEn!, /12 Jan 2027/)
  }
})

test('published attendance keeps its date, and a cancelled class is no longer an absence', c => {
  const old = lesson('old', '2027-01-01', '09:00', {status: 'complete'})
  const x = school(c, {lessons: [old]})
  x.commit('A', [{collection: 'evaluations', record: grade('old', 's', {attendance: 'absent'})}])
  for (const change of [{date: '2027-02-01', status: 'scheduled' as const}, {status: 'scheduled' as const}])
    assert.throws(() => x.commit('A', [{collection: 'lessons', record: {...old, ...change}}]), {code: 'INVALID'})
  const absences = () => {
    const view = x.view('P')
    return studentInfo({...view, student: view.data.students[0], t, lang: 'en', demo: false} as never).reports.length
  }
  assert.equal(absences(), 1)
  x.commit('A', [{collection: 'lessons', record: {...old, date: '2027-01-02'}}]) // correcting a past date is fine
  x.commit('A', [{collection: 'lessons', record: {...x.read().lessons[0], status: 'cancelled', note: 'Did not take place'}}])
  assert.equal(absences(), 0)
  assert.equal(x.read().evaluations.length, 1)
})

test('one branch has one name, in either form language and in older records', c => {
  const form = {...emptyForm('first'), name: 'Child', guardian: 'Family', age: '10', level: '1', phone: '01000000000', schedule: 'ask', agreed: true, previous: 'no'} as Parameters<typeof registrationFields>[0]
  const names = [(a: string) => a, t].map(language => registrationFields(form, 'onsite', 'join', language).branch)
  assert.deepEqual(names, ['التجمع الأول', 'التجمع الأول'])
  for (const [activity, branch] of [['online', 'first'], ['onsite', 'first'], ['onsite', 'fifth']] as const) {
    assert.equal(canonicalBranch(branchFor(t, activity, branch)), branchFor(a => a, activity, branch))
    assert.equal(branchLabel(t, branchFor(a => a, activity, branch)), branchFor(t, activity, branch))
  }
  assert.equal(canonicalBranch(' East  wing '), 'East wing')
  const registration = {id: 'reg', branch: 'First Settlement', activity: 'onsite', name: 'Child', status: 'pending', createdAt: at} as Registration
  const x = school(c, {registrations: [registration], students: [{...pupil(), branch: ' fifth  settlement '}, pupil('q')]})
  const revision = x.store.revision()
  repairBranches(x.store)
  assert.deepEqual([x.read().registrations[0].branch, ...x.read().students.map(s => s.branch), x.store.revision() - revision], ['التجمع الأول', 'التجمع الخامس', 'East', 1])
  repairBranches(x.store)
  assert.equal(x.store.revision() - revision, 1)
  x.commit('M', saveStudent(x.ctx(), {...x.read().students[1], branch: 'East '}))
  assert.equal(x.read().students[1].branch, 'East')
})

test('the sign-in report follows the present link between a family and a child', c => {
  const x = school(c), {store} = x
  const route = (action: 'link' | 'unlink' | 'disable' | 'enable', studentId?: string) => store.transaction(() => accountsRoute(store, x.actor('M'), x.read(),
    {action, id: 'P', was: listAccounts(store).find(a => a.id === 'P'), studentId}, () => x.view('M')))
  const states = () => readInsights(store, x.view('M')).students.slice(0, 2).map(r => r.state)
  route('unlink', 's')
  store.transaction(() => store.db.exec("DELETE FROM guardians WHERE account_id='P2'"))
  route('link', 's')
  route('link', 'q')
  assert.deepEqual(states(), ['waiting', 'waiting'])
  store.transaction(() => issueSession(store, 'P', 'login'))
  assert.deepEqual(states(), ['signedIn', 'signedIn'])
  route('unlink', 's')
  route('link', 's')
  assert.deepEqual(states(), ['waiting', 'signedIn'])
})

test('the monthly review waits until an overnight class ends', c => {
  const x = school(c, {lessons: [lesson('late', '2027-01-04', '23:30', {duration: 90})]})
  const due = (now: {date: string, time: string}) => closingReview(x.read(), x.actor('M'), '2027-01', now).followUp.length
  assert.deepEqual([due({date: '2027-01-05', time: '00:05'}), due({date: '2027-01-05', time: '01:00'})], [0, 1])
})

test('a transfer lets the teacher finish the class, and does not wait for one already out of reach', c => {
  const group = lesson('group', '2027-01-05', '12:00', {studentIds: ['s', 'q']})
  const x = school(c, {lessons: [group, lesson('next')], entries: [slot('2027-01-08')]})
  const plan = transfer(x, '2027-01-08')
  mock.timers.setTime(Date.parse('2027-01-08T01:00:00Z'))
  // Reports and completion are separate saves in the teacher's workflow.
  x.commit('A', [{collection: 'evaluations', record: grade('group', 's')}])
  x.commit('A', [{collection: 'evaluations', record: grade('group', 'q')}])
  assert.equal(plan().status, 'scheduled')
  x.commit('A', [{collection: 'lessons', record: {...group, status: 'complete'}}])
  assert.equal(plan().status, 'executed')
  mock.timers.setTime(Date.parse(at))
  const gone = school(c, {students: [pupil(), pupil('q'), pupil('r', 'B')], lessons: [lesson('old', '2027-01-03', '12:00', {studentIds: ['s', 'q', 'r'], status: 'complete'}), lesson('next')], entries: [slot('2027-01-08')]})
  const other = transfer(gone, '2027-01-08')
  gone.advance('2027-01-08T01:00:00Z')
  assert.equal(other().status, 'executed')
})

test('a branch coordinator cannot hide a mixed class by moving a student at once', c => {
  const x = school(c, {students: [pupil(), {...pupil('q'), branch: 'West'}], lessons: [lesson('old', '2027-01-03', '12:00', {studentIds: ['s', 'q'], status: 'complete'})]})
  const scopes = new Map([['C', 'East']])
  const move = (id: string) => x.store.transaction(() => save(x.store, x.actor(id), x.read(), {revision: x.store.revision(),
    changes: [{collection: 'students', record: {...x.read().students[0], teacherId: 'B'}}], ...(id === 'C' && {expectedBranch: 'East'})}, scopes))
  assert.throws(() => move('C'), {code: 'TRANSFER_REVIEW'})
  move('M')
})

test('teachers cannot take a time promised to a transfer either', c => {
  const x = school(c, {lessons: [lesson('next')], entries: [slot('2027-01-08')]})
  transfer(x, '2027-01-08')
  assert.throws(() => x.commit('B', [{collection: 'lessons', record: lesson('new', '2027-01-08', '12:00', {teacherId: 'B', studentIds: ['r']})}]), {code: 'INVALID'})
})

test('a make-up keeps its student through cancellation, and an office approval is linked too', c => {
  const source = lesson('source', '2027-01-02', '09:00', {studentIds: ['s', 'q'], status: 'complete', activity: 'onsite', meetingUrl: undefined}), makeup = {...source, id: 'makeup', date: '2027-01-08', status: 'scheduled' as const, studentIds: ['s']}
  const students = [{...pupil(), activity: 'onsite' as const}, {...pupil('q'), activity: 'onsite' as const}]
  const x = school(c, {students, lessons: [source]})
  x.commit('A', replacementChanges('makeup', source, makeup, 'Weather', false))
  assert.throws(() => x.commit('M', [{collection: 'lessons', record: {...makeup, studentIds: ['q'], status: 'cancelled', note: 'x'}}]), {code: 'INVALID'})
  const request = (id: string, submittedBy: string, requestedDate: string): Ticket => ({id, kind: 'makeup', studentId: 's', lessonId: 'source', submittedBy,
    requestedDate, requestedTime: '13:00', message: 'Please', status: 'pending', createdAt: at})
  const approve = (y: School, ticket: Ticket, id: string) => y.commit('M', [{collection: 'tickets', record: {...ticket, status: 'approved', response: 'Yes', handledBy: 'M'}},
    {collection: 'lessons', record: {...makeup, id, date: ticket.requestedDate!, time: '13:00', note: ''}}])
  // Two requests from before the upgrade: only one can be approved.
  const tickets = [request('t1', 'P', '2027-01-06'), request('t2', 'P2', '2027-01-07')]
  const y = school(c, {students, lessons: [source], tickets, evaluations: [grade('source', 's', {attendance: 'absent'})]})
  approve(y, tickets[0], 'one')
  assert.deepEqual(y.read().tickets[0].appliedLessonIds, ['one'])
  assert.throws(() => approve(y, tickets[1], 'two'), {code: 'INVALID'})
  assert.throws(() => y.commit('M', [{collection: 'lessons', record: {...y.read().lessons.find(l => l.id === 'one')!, studentIds: ['q']}}]), {code: 'INVALID'})
})

test('an excuse never lands on another appointment by a side door', c => {
  const next = lesson('next'), excuse = (status: Ticket['status']): Ticket => ({id: 'e', kind: 'excuse', studentId: 's', lessonId: 'next', submittedBy: 'P', message: '', status, createdAt: at})
  // Still waiting for an answer when the lesson moves.
  const waiting = school(c, {lessons: [next], tickets: [excuse('pending')]})
  waiting.commit('M', scheduleChanges(waiting.ctx(), [{...next, date: '2027-01-12'}]))
  assert.equal(waiting.read().tickets[0].status, 'cancelled')
  // Moved while being cancelled, then restored.
  const hidden = school(c, {lessons: [next], tickets: [excuse('approved')]})
  hidden.commit('M', [{collection: 'lessons', record: {...next, date: '2027-01-12', status: 'cancelled', note: 'x'}}])
  assert.deepEqual([hidden.read().tickets[0].status, hidden.read().notices.length], ['cancelled', 0])
  // Already replaced by the teacher: the original stays excused.
  const made = school(c, {lessons: [next], tickets: [excuse('approved')]})
  made.commit('A', replacementChanges('makeup', next, lesson('makeup', '2027-01-15'), 'Travel', false))
  made.commit('M', scheduleChanges(made.ctx(), [{...next, date: '2027-01-12'}]))
  assert.equal(made.read().tickets[0].status, 'approved')
})
