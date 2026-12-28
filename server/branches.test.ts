import { withBookingView } from '../src/requests/booking.ts'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { apiFor, type LoginResponse } from '../src/core/client.ts'
import type { Actor, Entry, Evaluation, Lesson, Mutation, Notice, Registration, Student, Ticket } from '../src/core/types.ts'
import { provision, type AccountInput } from './auth.ts'
import { configuredBranches, type BranchScopes } from './branches.ts'
import { createApi } from './http.ts'
import { save, sessionState, snapshot } from './policy.ts'
import { Store } from './store.ts'
import { secret } from './testing.ts'

const day = '2031-01-01'
const now = '2026-12-26T00:00:00.000Z'
const north = 'الشمال'
const south = 'South'
const pupil = (id: string, branch: string): Student => ({
  id, branch, name: 'Student ' + id, nameEn: id, email: id + '@example.test', code: 'code-' + id,
  teacherId: 't1', activity: 'online', level: '1',
})
const a = pupil('one', north)
const b = pupil('two', south)
const lesson = (id: string, time: string, ...studentIds: string[]): Lesson => ({
  id, studentIds, time, date: day, teacherId: 't1', activity: 'online', title: id, titleEn: id,
  duration: 30, status: 'scheduled',
})
const local = lesson('local', '12:00', a.id)
const mixed = lesson('mixed', '13:00', a.id, b.id)
const other = lesson('other', '14:00', b.id)
const applicant = (student: Student): Registration => ({
  id: 'apply-' + student.id, activity: 'online', age: 10, phone: '0000000000', guardian: 'Family',
  name: student.name, email: student.email, branch: student.branch, level: '', notes: '',
  preferredTime: '', preferredDays: [], status: 'pending', createdAt: now,
})
const intake = applicant(pupil('new', north))
const ticket = (id: string, kind: Ticket['kind'], extra: Partial<Ticket> = {}): Ticket => ({
  id, kind, studentId: a.id, submittedBy: 'family', status: 'pending', message: id, createdAt: now, ...extra,
})
const link = ticket('sibling', 'link', {siblingCode: b.code})
const email = ticket('email', 'email', {requestedEmail: 'student@example.test'})
const move = ticket('move', 'change', {lessonId: mixed.id})
const away = ticket('away', 'support', {studentId: b.id})
const notice = (id: string, route?: Notice['route']): Notice =>
  ({id, studentId: a.id, title: id, body: id, date: day, read: false, route})
const entry = (id: string, kind: Entry['kind'], fields: Entry['fields'], extra: Partial<Entry> = {}): Entry =>
  ({id, kind, fields, createdAt: now, authorId: 'office', ...extra})
const change = (record: Entry): Mutation => ({collection: 'entries', record})
const decide = (t: Ticket, extra: Partial<Ticket> = {}): Mutation =>
  ({collection: 'tickets', record: {...t, status: 'approved', response: 'Reviewed', ...extra}})
const ids = (rows: {id: string}[]) => rows.map(r => r.id)

const store = new Store(':memory:')
const dir = mkdtempSync(join(tmpdir(), 'awtad-branches-'))
const path = join(dir, 'scope.json')
const load = (file = path) => configuredBranches({AWTAD_BRANCH_SCOPES_FILE: file}, store)
const credentials = (id: string, role: AccountInput['role'] = 'coordinator') => ({code: id, role, password: secret()})
const office = credentials('office')
const colleague = credentials('colleague')
const omitted = credentials('omitted')
const manager = credentials('manager', 'manager')
let scopes: BranchScopes
let server: ReturnType<typeof createApi>
let api: ReturnType<typeof apiFor>
let signedIn: LoginResponse
let token: string

before(async () => {
  for (const account of [office, colleague, omitted, manager]) {
    const {role, code, password} = account
    await provision(store, {id: code, role, code, name: code, studentIds: []}, password)
  }
  store.write({collection: 'people', record: {id: 't1', active: true, name: 'Tutor', nameEn: 'Tutor', role: 'teacher'}})
  for (const record of [a, b, pupil('blank', ''), pupil('case', 'south'), pupil('space', north + ' ')]) {
    store.write({collection: 'students', record})
  }
  await provision(store, {id: 'family', name: 'Family', role: 'parent', code: 'family', studentIds: [a.id]}, secret())
  for (const record of [local, mixed, other, lesson('unknown', '15:00', a.id, 'missing')])
    store.write({collection: 'lessons', record})
  for (const l of [local, mixed]) {
    const record: Evaluation = {id: 'report-' + l.id, lessonId: l.id, studentId: a.id, teacherId: 't1',
      attendance: 'present', memorization: 9, revision: 9, tajweed: 9, behavior: 9, notes: '', createdAt: now, published: true}
    store.write({collection: 'evaluations', record})
  }
  for (const record of [intake, applicant(b), applicant(pupil('empty', ''))])
    store.write({collection: 'registrations', record})
  for (const record of [ticket('support', 'support'), email, away, move, link,
    ticket('linked', 'link', {linkedStudentId: b.id, siblingCode: b.code, status: 'approved'}),
    ticket('allowed', 'change', {lessonId: local.id}), ticket('missing', 'excuse', {lessonId: 'unknown'})])
    store.write({collection: 'tickets', record})
  for (const record of [notice('valid', {name: 'report', id: 'report-local'}),
    notice('hidden-report', {name: 'report', id: 'report-mixed'}), notice('hidden-lesson', {name: 'lesson', id: mixed.id}),
    notice('hidden-request', {name: 'request', id: move.id}), {...notice('private'), studentId: b.id}])
    store.write({collection: 'notices', record})
  for (const studentId of [a.id, b.id]) {
    const row = {id: studentId, studentId}
    store.write({collection: 'plan', record: {...row, kind: 'listen', done: false, date: day, passage: {surah: 1, from: 1, to: 1}}})
    store.write({collection: 'progress', record: {...row, type: 'read', label: 'Read', createdAt: now}})
    store.write({collection: 'subscriptions', record: {...row, activity: 'online', start: day, end: day, sessions: 1, status: 'active'}})
    store.write(change(entry('msg-' + studentId, 'message', {body: 'Hello', required: '1'}, {studentId})))
    store.write(change(entry('ack-' + studentId, 'ack', {messageId: 'msg-' + studentId}, {authorId: 'family'})))
    store.write(change(entry('monthly-' + studentId, 'monthly', {month: '2031-01'}, {studentId, staffId: 't1'})))
    store.write(change(entry('receipt-' + studentId, 'receipt', {}, {studentId, authorId: 'family'})))
  }
  for (const row of [
    entry('decision', 'receipt', {changeId: 'allowed'}, {studentId: a.id, authorId: 'family'}),
    entry('hidden-decision', 'receipt', {changeId: move.id}, {studentId: a.id, authorId: 'family'}),
    entry('hidden-ack', 'ack', {messageId: 'msg-two'}, {studentId: a.id}),
    entry('quality', 'quality', {lessonId: mixed.id, pupil: b.id}, {staffId: 't1'}),
    entry('points', 'points', {observation: 'quality'}, {staffId: 't1'}),
    entry('archive', 'archive', {pupil: b.id}), entry('global', 'message', {body: 'Staff'}, {staffId: 't1'}),
    entry('own-pay', 'salary', {}, {staffId: 'office'}), entry('staff-pay', 'salary', {}, {staffId: 'colleague'}),
  ]) store.write(change(row))
  for (const staffId of ['office','colleague']) store.write({collection: 'work', record: {
    id: staffId, staffId, date: day, title: 'Work', body: '', completed: false, createdAt: now,
  }})
  writeFileSync(path, JSON.stringify([['office', north], ['colleague', south]]))
  scopes = load()!
  server = createApi(store, {branches: scopes})
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  api = apiFor('http://127.0.0.1:' + address.port)
  signedIn = await api.login(office)
  token = signedIn.token
})

after(async () => {
  if (server) await new Promise<void>(resolve => server.close(() => resolve()))
  store.close()
  unlinkSync(path)
  rmdirSync(dir)
})

test('only an unset file opts out, invalid or ambiguous assignments fail at startup', () => {
  assert.equal(configuredBranches({}, store), undefined)
  assert.deepEqual([...scopes], [['office', north], ['colleague', south]])
  for (const file of ['', 'relative.json', dir, join(dir, 'missing')]) assert.throws(() => load(file), {code: 'INVALID'})
  for (const raw of ['[', '{}', '[]', '[["office","*"]]', '[["office",""]]', '[["office"," A"]]',
    '[["office","A\\nB"]]', '[["office","A","B"]]', '[["office",[]]]', '[["office","A"],["office","B"]]',
    '[["unknown","A"]]', '[["manager","A"]]', ' '.repeat(65537), Buffer.from([0xff])]) {
    writeFileSync(path, raw)
    assert.throws(() => load(), {code: 'INVALID'})
  }
})

test('login and refresh derive the same branch, including indirect references', async () => {
  const {actor, data} = signedIn
  assert.deepEqual(await api.state(token), {actor, data})
  assert.equal(actor.branchScope, north)
  assert.deepEqual(actor.studentIds, [a.id])
  assert.deepEqual(ids(data.students), [a.id])
  assert.deepEqual(ids(data.registrations), [intake.id])
  assert.deepEqual(ids(data.lessons), [local.id])
  assert.deepEqual(ids(data.evaluations), ['report-local'])
  assert.deepEqual(ids(data.notices), ['valid'])
  assert.deepEqual(ids(data.tickets), ['support', 'email', 'allowed'])
  for (const rows of [data.plan, data.progress, data.subscriptions]) assert.deepEqual(ids(rows), [a.id])
  assert.deepEqual(ids(data.work), ['office'])
  assert.deepEqual(ids(data.entries), ['msg-one','ack-one','monthly-one','receipt-one','decision','own-pay'])
  // Compare with the original view before accepting even an otherwise legal edit.
  const before = store.revision()
  for (const wrong of [south, null]) {
    await assert.rejects(api.save(token, before, [{collection:'students', record:a}], wrong), /SCOPE_CHANGED/)
    assert.equal(store.revision(), before)
  }
  const second = await api.login(colleague)
  assert.deepEqual(second.actor.studentIds, [b.id])
  assert.deepEqual(ids(second.data.lessons), [other.id])
  assert.deepEqual(ids(second.data.registrations), ['apply-two'])
  const issued = () => store.db.prepare('SELECT count(*) AS n FROM sessions WHERE account_id=?').get(omitted.code)!.n
  assert.equal(issued(),0)
  await assert.rejects(api.login(omitted), /FORBIDDEN/)
  assert.equal(issued(),0)
})

test('configured access only narrows the existing policy, including current sessions', () => {
  const academy = store.read()
  const actor: Actor = {role: 'coordinator', id: 'office', name: 'office', studentIds: ids(academy.students)}
  const current = sessionState({actor, academy}, undefined)
  assert.deepEqual(current.data, snapshot(actor, academy))
  assert.deepEqual(ids(current.data.students), actor.studentIds)
  const limited = sessionState({actor: {...actor, studentIds: []}, academy}, scopes)
  assert.deepEqual(limited.data.students, [])
  const unassigned = {...actor, id: omitted.code}
  assert.throws(() => sessionState({actor: unassigned, academy}, scopes), {code: 'FORBIDDEN'})
  assert.throws(() => save(store, unassigned, academy, {}, scopes), {code: 'FORBIDDEN'})
  for (const user of [{...actor, id: 'manager', role: 'manager' as const},
    {...actor, id: 'family', role: 'parent' as const, studentIds: [a.id]},
    {...actor, id: 't1', role: 'teacher' as const}]) {
    assert.deepEqual(sessionState({actor: user, academy}, scopes), {actor: withBookingView(user, academy), data: snapshot(user, academy)})
  }
})

test('out-of-branch records, hidden references and mixed batches leave no effects', async () => {
  const original = store.read()
  const audit = () => store.db.prepare('SELECT count(*) AS total FROM audit').get()!.total
  const count = audit()
  const localEdit: Mutation = {collection: 'students', record: {...a, level: '2'}}
  const foreign: Mutation = {collection: 'students', record: {...b, level: '2'}}
  const blocked: Mutation[] = [
    foreign, {collection: 'students', record: {...b, branch: north}}, {collection: 'students', record: {...a, branch: south}},
    {collection: 'students', record: pupil('create', '')},
    {collection: 'lessons', record: lesson('group', '16:00', a.id, b.id)},
    {collection: 'lessons', record: {...mixed, studentIds: [a.id]}},
    {collection: 'lessons', record: {...other, studentIds: [a.id]}},
    {collection: 'lessons', record: lesson('missing-participant', '16:00', a.id, 'missing')},
    {collection: 'registrations', record: {...applicant(b), status: 'declined', response: 'Reviewed'}},
    {collection: 'registrations', record: {...applicant(b), branch: north, status: 'declined', response: 'Reviewed'}},
    {collection: 'subscriptions', record: {...original.subscriptions[1], status: 'paused'}},
    {collection: 'subscriptions', record: {...original.subscriptions[1], studentId: a.id, status: 'expired'}},
    {collection: 'notices', record: notice('bad-route', {name: 'lesson', id: mixed.id})},
    {collection: 'notices', record: notice('bad-ticket', {name: 'request', id: link.id})},
    decide(away), decide(move, {status: 'rejected'}), decide(link, {linkedStudentId: b.id}),
    change(entry('new-message', 'message', {body: 'Hello'}, {studentId: b.id})),
    change(entry('msg-two', 'message', {body: 'Hello'}, {studentId: a.id})),
    change(entry('staff-message', 'message', {body: 'Hello'}, {staffId: 't1'})),
    change(entry('new-archive', 'archive', {pupil: b.id}, {studentId: a.id})),
    change(entry('new-points', 'points', {observation: 'quality'}, {staffId: 't1'})),
    change(entry('new-resource', 'template', {title: 'Title', body: 'Body'})),
    change(entry('hidden-decision', 'receipt', {changeId: move.id}, {studentId: a.id, authorId: 'family'})),
    {collection: 'work', record: {...original.work[1], staffId: 'office'}},
    {collection: 'people', record: original.people[0]},
    {collection: 'evaluations', record: original.evaluations[0]},
  ]
  for (const m of blocked) await assert.rejects(api.save(token, original.revision, [m]), /FORBIDDEN/, m.record.id)
  for (const batch of [[localEdit, foreign], [foreign, localEdit], [decide(email), foreign],
    [{collection: 'registrations' as const, record: {...intake, status: 'accepted' as const, assignedTeacher: 't1'}},
      {collection: 'students' as const, record: pupil('new', south)}]]) {
    await assert.rejects(api.save(token, original.revision, batch), /FORBIDDEN/)
  }
  assert.deepEqual(store.read(), original)
  assert.equal(audit(), count)
  assert.equal(store.isLinked('family', b.id), false)
})

test('local enrolment accepts dependencies before their student, school-wide constraints remain', async () => {
  const addition = pupil('new', north)
  const {actor, data} = await api.save(token, store.revision(), [
    {collection: 'registrations', record: {...intake, status: 'accepted', assignedTeacher: 't1'}},
    {collection: 'lessons', record: lesson('new-lesson', '16:00', a.id, addition.id)},
    {collection: 'notices', record: notice('new-notice', {name: 'lesson', id: 'new-lesson'})},
    change(entry('new-message', 'message', {body: 'Welcome'}, {studentId: addition.id})),
    {collection: 'students', record: addition},
    {collection: 'subscriptions', record: {id: 'new-term', studentId: addition.id, activity: 'online',
      start: day, end: day, sessions: 1, status: 'active'}},
    decide(email),
  ])
  assert.deepEqual(actor.studentIds, [a.id, addition.id])
  assert.deepEqual(ids(data.students), actor.studentIds)
  assert.equal(data.students[0].email, email.requestedEmail)
  assert.equal(data.registrations[0].status, 'accepted')
  assert.deepEqual(ids(data.lessons), [local.id, 'new-lesson'])
  assert.deepEqual(ids(data.notices), ['valid', 'new-notice'])
  assert.deepEqual(ids(data.subscriptions), [a.id, 'new-term'])
  assert.equal(data.entries.at(-1)?.id, 'new-message')
  assert.deepEqual(await api.state(token), {actor, data})
  await assert.rejects(api.save(token, data.revision, [
    {collection: 'lessons', record: lesson('conflict', other.time, addition.id)},
  ]), /INVALID/)
  assert.equal(store.revision(), data.revision)
  const admin = await api.login(manager)
  assert.deepEqual(ids(admin.data.students), ids(store.read().students))
  assert.ok(admin.data.lessons.some(l => l.id === mixed.id))
  await api.save(admin.token, admin.data.revision, [{collection: 'students', record: {...addition, branch: south}}])
  const fresh = await api.state(token)
  assert.deepEqual(fresh.actor.studentIds, [a.id])
  assert.deepEqual(ids(fresh.data.lessons), [local.id])
  assert.deepEqual(ids(fresh.data.notices), ['valid'])
  await assert.rejects(api.save(token, fresh.data.revision, [{collection: 'students', record: addition}]), /FORBIDDEN/)
})

test('a match outside the branch requires a manager decision without exposing the hidden record',async () => {
  const admin = await api.login(manager)
  const proof = 'data:application/pdf;base64,JVBERi0='
  const month = '2030-12'
  const base = {month,currency:'EGP',amount:'12000',purpose:'subscription'}
  const owner = {studentId:a.id,authorId:'family'}
  const count = () => store.db.prepare('SELECT count(*) AS n FROM audit').get()!.n
  const cases: [string,Record<string,string>,Record<string,string>][] = [
    ['proof',{attachment:proof},{amount:'10000',support:'2000',attachment:proof}],
    ['split',{attachment:proof},{support:'2000',supportAttachment:proof}],
    ['amount',{purpose:'change'},{}],
  ]
  for (const [id, visible, hidden] of cases) {
    const candidate = entry('candidate-'+id,'receipt',{...base,status:'pending',...visible},owner)
    const restricted = entry('private-'+id,'receipt',{...base,purpose:'change',status:'approved',
      changeId:move.id,reviewerId:'manager',...hidden},owner)
    store.write(change(candidate))
    store.write(change(restricted))
    const current = await api.state(token)
    assert.ok(current.data.entries.some(e=>e.id===candidate.id))
    assert.ok(!current.data.entries.some(e=>e.id===restricted.id))
    const revision = current.data.revision
    const initialCount = count()
    const approve = (who:string) => change({...candidate,fields:{...candidate.fields,status:'approved',reviewerId:who}})
    await assert.rejects(api.save(token,revision,[approve(office.code)]),{message:'MANAGER_REVIEW'})
    assert.equal(store.revision(),revision)
    assert.equal(count(),initialCount)
    assert.equal(store.read().entries.find(e=>e.id===candidate.id)?.fields.status,'pending')
    // The manager sees both rows and can decide whether these are separate installments.
    const next = await api.save(admin.token,revision,[approve(manager.code)])
    assert.ok(next.data.entries.some(e=>e.id===restricted.id))
    assert.equal(next.data.entries.find(e=>e.id===candidate.id)?.fields.status,'approved')
  }
  const unrelated = entry('independent','receipt',{...base,month:'2031-02',status:'pending'},owner)
  store.write(change(unrelated))
  const next = await api.save(token,store.revision(),[change({...unrelated,fields:{...unrelated.fields,
    status:'approved',reviewerId:office.code}})])
  assert.equal(next.data.entries.find(e=>e.id===unrelated.id)?.fields.status,'approved')
})

test('losing the whole branch assignment is distinct from a prohibited edit and logout stays available',async () => {
  const account = await api.login(colleague)
  const assignments = scopes as Map<string,string>
  assignments.delete(colleague.code)
  try {
    await assert.rejects(api.state(account.token), /ACCESS_REVOKED/)
    await assert.rejects(api.save(account.token,account.data.revision,[]), /ACCESS_REVOKED/)
    assert.deepEqual(await api.logout(account.token),{ok:true})
    await assert.rejects(api.state(account.token), /UNAUTHORIZED/)
  } finally {
    assignments.set(colleague.code,south)
  }
})
