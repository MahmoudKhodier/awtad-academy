import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import type { Actor, Entry, Evaluation, Lesson, Mutation, Notice, Student, Ticket } from '../src/core/types.ts'
import { resolveActor, setEnabled, unlink } from './auth.ts'
import { familyTickets } from './family.ts'
import { save, sessionState, snapshot } from './policy.ts'
import { Store } from './store.ts'

const day = '2025-04-10'
const stamp = day + 'T10:00:00.000Z'
const student = (id: string, teacherId = 'first', branch = 'North'): Student => ({
  id, teacherId, branch, name: id, nameEn: id, activity: 'online', level: '1', code: 'code-' + id,
  email: id + '@example.test', phone: '0000000000',
})
const one = student('one'), two = student('two'), three = student('three', 'second', 'South')
const moved = {...two, teacherId: 'second', branch: 'South'}
const group: Lesson = {
  id: 'group', teacherId: 'first', studentIds: [one.id, two.id], date: day, time: '09:00',
  duration: 30, title: 'Group', titleEn: '', activity: 'online', status: 'complete',
}
const report: Evaluation = {
  id: 'report', studentId: one.id, lessonId: group.id, teacherId: group.teacherId, attendance: 'present',
  memorization: 8, revision: 8, tajweed: 8, behavior: 8, notes: 'Group feedback', published: true, createdAt: stamp,
}
const plan = (studentId: string): Mutation => ({collection: 'plan', record: {
  id: 'plan-' + studentId, studentId, date: day, kind: 'listen', done: false, passage: {surah: 1, from: 1, to: 2},
}})
const notice = (name: NonNullable<Notice['route']>['name'], id: string, studentId = one.id): Notice => ({
  id: 'notice-' + id, studentId, route: {name, id}, title: 'Update', body: 'See details', read: false, date: day,
})
const ticket = (id: string, studentId: string, extra: Partial<Ticket> = {}): Ticket => ({
  id, studentId, kind: 'support', message: 'Private ' + id, status: 'pending', submittedBy: 'family', createdAt: stamp, ...extra,
})
const approve = (row: Ticket, linkedStudentId?: string): Mutation => ({collection: 'tickets', record: {
  ...row, status: 'approved', response: 'Reviewed', ...(linkedStudentId && {linkedStudentId}),
}})
const ids = (rows: {id: string}[]) => rows.map(row => row.id)

// No server or sign-in flow. Re-resolve the same account on each transaction, as a live session would.
function school(t: TestContext) {
  const store = new Store(':memory:')
  t.after(() => store.close())
  const scopes = new Map([['north', 'North'], ['south', 'South']])
  const account = store.db.prepare("INSERT INTO accounts VALUES (?,?,?,?,'unused',1)")
  for (const [id, role] of [['first','teacher'], ['second','teacher'], ['north','coordinator'],
    ['south','coordinator'], ['manager','manager'], ['family','parent'], ['other','parent']] as const) {
    account.run(id, role, id, id)
    if (role !== 'parent') store.write({collection: 'people', record: {id, role, name: id, nameEn: '', active: true}})
  }
  for (const record of [one, two, three]) store.write({collection: 'students', record})
  store.link('family', one.id)
  store.link('family', two.id)
  store.link('other', two.id)
  store.link('other', three.id)
  const actor = (id: string) => {
    const current = resolveActor(store, id, store.read())
    assert.ok(current)
    return current
  }
  const view = (id: string) => sessionState({actor: actor(id), academy: store.read()}, scopes)
  function commit(who: string | Actor, changes: Mutation[], expectedBranch?: string, attachment?: string) {
    store.transaction(() => {
      const before = store.read()
      save(store, typeof who === 'string' ? actor(who) : who, before, {
        revision: before.revision, changes: structuredClone(changes),
        ...(expectedBranch !== undefined && {expectedBranch}),
      }, scopes, attachment)
    })
  }
  function denied(who: string | Actor, ...changes: Mutation[]) {
    const before = store.read()
    const audits = () => store.db.prepare('SELECT count(*) AS count FROM audit').get()!.count
    const count = audits()
    assert.throws(() => commit(who, changes), {code: 'FORBIDDEN'})
    assert.deepEqual(store.read(), before)
    assert.equal(audits(), count)
  }
  return {store, scopes, actor, view, commit, denied}
}

test('a completed group leaves the teacher roster as a whole, including assessment edits for a retained child', t => {
  const {store, view, commit, denied} = school(t)
  store.write({collection: 'lessons', record: group})
  store.write({collection: 'evaluations', record: report})
  const individual = {...group, id: 'individual', time: '11:00', studentIds: [one.id]}
  store.write({collection: 'lessons', record: individual})
  assert.deepEqual(view('first').data.evaluations, [report])
  commit('manager', [{collection: 'students', record: moved}])
  assert.deepEqual(ids(view('first').data.lessons), [individual.id])
  for (const who of ['first', 'second', 'north', 'south']) assert.deepEqual(view(who).data.evaluations, [])
  assert.deepEqual(view('family').data.evaluations, [report])
  assert.deepEqual(view('other').data.evaluations, [])
  denied('first', plan(one.id), {collection: 'evaluations', record: {...report, notes: 'Correction'}})
  denied('second', {collection: 'evaluations', record: {...report, id: 'new', studentId: two.id, teacherId: 'second'}})
  const own = {...report, id: 'own', lessonId: individual.id}
  commit('first', [{collection: 'notices', record: notice('report', own.id)}, {collection: 'evaluations', record: own}])
  assert.deepEqual(ids(view('first').data.evaluations), [own.id])
  assert.deepEqual(ids(view('family').data.notices), ['notice-own'])
})

test('teacher notice destinations follow the assigned class and cannot refer to a private family request', t => {
  const {store, commit, denied} = school(t)
  store.write({collection: 'lessons', record: group})
  store.write({collection: 'evaluations', record: report})
  store.write({collection: 'tickets', record: ticket('private', one.id)})
  commit('manager', [{collection: 'students', record: moved}])
  for (const record of [notice('lesson', group.id), notice('report', report.id), notice('change', group.id),
    notice('excuse', group.id), notice('request', 'private')]) {
    denied('first', {collection: 'notices', record})
  }
  commit('first', [plan(one.id), {collection: 'notices', record: notice('plan', 'plan-one')}])
  commit('north', [{collection: 'notices', record: notice('request', 'private')}])
})

test('a retained teacher view cannot carry old pupils, entries, holds or plan authority into another assignment', t => {
  const {store, actor, view, commit, denied, scopes} = school(t)
  const original = actor('first')
  store.write(plan(two.id))
  store.write({collection: 'entries', record: {kind: 'message', id: 'conversation', studentId: two.id,
    authorId: 'family', staffId: 'first', createdAt: stamp, fields: {body: 'Family question'}}})
  commit('manager', [{collection: 'students', record: moved}])
  const stale = {...original, onlineHolds: [{studentId: two.id, lessonId: 'previous', pending: false}]}
  const current = view('first')
  assert.deepEqual(current.actor.studentIds, [one.id])
  assert.deepEqual(sessionState({actor: stale, academy: store.read()}, scopes), current)
  assert.deepEqual(snapshot(original, store.read()), current.data)
  assert.deepEqual(current.data.entries, [])
  assert.deepEqual(view('second').data.entries, [])
  assert.deepEqual(ids(view('second').data.plan), ['plan-two'])
  denied(original, plan(two.id))
  denied('first', plan(two.id))
  commit('second', [plan(two.id)])
})

test('teacher feedback survives a handoff without a reference to the former pupil or their class', t => {
  const {store, view, commit} = school(t)
  store.write({collection: 'lessons', record: group})
  const feedback = {date: day, level: 'good', positive: 'Clear explanation'}
  const observation: Entry = {id: 'observation', kind: 'quality', staffId: 'first', authorId: 'manager',
    createdAt: stamp, fields: {...feedback, pupil: two.id, lessonId: group.id}}
  commit('manager', [{collection: 'entries', record: observation}])
  const [saved] = view('manager').data.entries
  assert.deepEqual(view('first').data.entries, [saved])
  commit('manager', [{collection: 'students', record: moved}])
  const academy = store.read()
  const teacher = resolveActor(store, 'first', academy)!
  assert.deepEqual(snapshot(teacher, academy).entries, [{...saved, fields: feedback}])
  assert.deepEqual(academy.entries, [saved])
  assert.deepEqual(view('manager').data.entries, [saved])
  assert.deepEqual(view('second').data.entries, [])
  assert.deepEqual(view('family').data.entries, [])
})

test('a deactivated staff profile cannot reuse a retained office or teaching role', t => {
  const {store, actor, commit, denied, scopes} = school(t)
  const retained = [actor('north'), actor('first')]
  commit('manager', [
    {collection: 'students', record: {...one, teacherId: 'second'}},
    {collection: 'students', record: moved},
    ...store.read().people.filter(p => retained.some(a => a.id === p.id))
      .map(record => ({collection: 'people' as const, record: {...record, active: false}})),
  ])
  const academy = store.read()
  for (const user of retained) {
    assert.equal(resolveActor(store, user.id, academy), undefined)
    assert.throws(() => sessionState({actor: user, academy}, scopes), {code: 'FORBIDDEN'})
    assert.throws(() => snapshot(user, academy), {code: 'FORBIDDEN'})
  }
  denied(retained[0], {collection: 'students', record: {...academy.students[0], level: '2'}})
})

test('a coach cannot add a photo to a group outside the current roster, but can withdraw an existing one', t => {
  const {store, commit, view} = school(t)
  store.write({collection: 'lessons', record: {...group, activity: 'football'}})
  store.write({collection: 'evaluations', record: {...report, memorization: 0, revision: 0, tajweed: 0, behavior: 0,
    football: {skill: 7, fitness: 8, teamwork: 9, conduct: 8}}})
  const photo: Entry = {id: 'photo', kind: 'trainingPhoto', staffId: 'first', studentId: one.id,
    authorId: 'first', createdAt: stamp, fields: {lessonId: group.id, consent: '1', fileMime: 'image/jpeg',
      fileKey: 'book-sample1', fileName: 'training.jpg', fileBytes: '4'}}
  const upload = (record: Entry) => commit('first', [{collection: 'entries', record}], undefined, 'data:image/jpeg;base64,/9j/2Q==')
  upload(photo)
  const [saved] = store.read().entries
  commit('manager', [{collection: 'students', record: moved}])
  assert.deepEqual(view('first').data.lessons, [])
  assert.deepEqual(view('family').data.entries, [saved])
  assert.deepEqual(view('other').data.entries, [])
  assert.throws(() => upload({...photo, id: 'new-photo', fields: {...photo.fields, fileKey: 'book-sample2'}}),
    {code: 'FORBIDDEN'})
  commit('first', [{collection: 'entries', record: {...saved, fields: {lessonId: group.id, withdrawn: '1'}}}])
  assert.deepEqual(view('family').data.entries, [])
  assert.equal(store.db.prepare('SELECT count(*) AS n FROM library_files').get()!.n, 0)
})

test('an assignment-bound entry must match both sides of an office reassignment in either batch order', t => {
  const {commit, denied, view} = school(t)
  const handoff: Mutation = {collection: 'students', record: moved}
  const monthly: Entry = {id: 'monthly', kind: 'monthly', staffId: 'first', studentId: two.id, authorId: 'north',
    createdAt: stamp, fields: {month: '2025-04', report: 'Progress', published: '1'}}
  const change: Mutation = {collection: 'entries', record: {...monthly, authorId: 'manager'}}
  denied('manager', handoff, change)
  denied('manager', change, handoff)
  commit('north', [{collection: 'entries', record: monthly}])
  commit('manager', [handoff])
  assert.deepEqual(view('first').data.entries, [])
  assert.deepEqual(ids(view('family').data.entries), [monthly.id])
  assert.deepEqual(view('north').data.entries, [])
  assert.deepEqual(ids(view('south').data.entries), [monthly.id])
})

test('shared guardians keep separate requests and notices, and an unlink removes only the departing account’s access', t => {
  const {store, view, commit, denied} = school(t)
  const request = ticket('family-request', two.id)
  const update = notice('request', request.id, two.id)
  store.write({collection: 'lessons', record: group})
  store.write({collection: 'tickets', record: request})
  store.write({collection: 'notices', record: update})
  store.write(plan(two.id))
  const read: Mutation = {collection: 'notices', record: {...update, read: true}}
  const cancel: Mutation = {collection: 'tickets', record: {...request, status: 'cancelled'}}
  assert.deepEqual(view('family').data.tickets, [request])
  assert.deepEqual(view('family').data.notices, [update])
  assert.deepEqual(view('other').data.tickets, [])
  assert.deepEqual(view('other').data.notices, [])
  denied('other', read)
  denied('other', cancel)
  const done: Mutation = {collection: 'plan', record: {...store.read().plan[0], done: true}}
  const originalScope = new Set(view('family').actor.studentIds)
  unlink(store, 'family', two.id)
  const remaining = view('family')
  assert.deepEqual(familyTickets(remaining.actor, [request], originalScope), [])
  assert.deepEqual(remaining.actor.studentIds, [one.id])
  assert.deepEqual(remaining.data.lessons[0].studentIds, [one.id])
  assert.deepEqual(remaining.data.plan, [])
  assert.deepEqual(remaining.data.tickets, [])
  assert.deepEqual(remaining.data.notices, [])
  for (const row of [read, cancel, done]) denied('family', row)
  commit('other', [done])
  assert.equal(view('other').data.plan[0].done, true)
  assert.deepEqual(view('other').data.lessons[0].studentIds, [two.id])
  unlink(store, 'family', one.id)
  assert.equal(resolveActor(store, 'family', store.read()), undefined)
  assert.deepEqual(view('other').actor.studentIds, [two.id, three.id])
})

test('a new sibling link in the same batch cannot restore authority for an earlier contact request', t => {
  const {store, denied, commit} = school(t)
  const email = ticket('contact', two.id, {kind: 'email', requestedEmail: 'updated@example.test'})
  store.write({collection: 'tickets', record: email})
  unlink(store, 'family', two.id)
  const link = ticket('relink', one.id, {kind: 'link', siblingCode: two.code})
  store.write({collection: 'tickets', record: link})
  for (const pair of [[approve(link, two.id), approve(email)], [approve(email), approve(link, two.id)]]) {
    denied('manager', ...pair)
    assert.equal(store.isLinked('family', two.id), false)
  }
  commit('manager', [approve(link, two.id)])
  assert.equal(store.isLinked('family', two.id), true)
  assert.equal(store.read().students[1].email, two.email)
})

test('a disabled guardian’s pending contact change cannot update a shared child, even with a matching profile edit', t => {
  const {store, denied, commit} = school(t)
  const emailed = {...two, email: 'updated@example.test'}
  const request = ticket('contact', two.id, {kind: 'email', requestedEmail: emailed.email})
  store.write({collection: 'tickets', record: request})
  setEnabled(store, 'family', false)
  denied('north', approve(request))
  denied('north', {collection: 'students', record: emailed}, approve(request))
  const current = {...request, id: 'other-contact', submittedBy: 'other'}
  store.write({collection: 'tickets', record: current})
  commit('north', [approve(current)])
  assert.equal(store.read().students[1].email, emailed.email)
})

test('office linking invalidates only that household’s pending proofs, atomically with the new relationship', t => {
  const {store, view, commit, denied} = school(t)
  // Inert rows stand in for outstanding checks. No mail, session issuance or verification.
  for (const [id, pupil] of [['family', one.id], ['other', two.id]]) {
    store.db.prepare('INSERT INTO guardian_emails VALUES (?,?)').run(id, id + '@example.test')
    store.db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(id, id, Date.now() + 60_000)
    store.db.prepare("INSERT INTO email_challenges VALUES (?,?,'pending',X'00',?,1,0)").run(id, pupil, Date.now() + 60_000)
    store.db.prepare("INSERT INTO guardian_proofs VALUES (?,?,NULL,'change-current','pending',X'00',?,1,0)")
      .run(id, id, Date.now() + 60_000)
  }
  const pending = () => store.db.prepare(`SELECT account_id FROM email_challenges
    UNION ALL SELECT account_id FROM guardian_proofs ORDER BY account_id`).all().map(row => row.account_id)
  const link = ticket('link', one.id, {kind: 'link', siblingCode: three.code})
  store.write({collection: 'tickets', record: link})
  denied('manager', approve(link, three.id), plan(one.id))
  assert.deepEqual(pending(), ['family', 'family', 'other', 'other'])
  assert.equal(store.isLinked('family', three.id), false)
  commit('manager', [approve(link, three.id)])
  assert.deepEqual(pending(), ['other', 'other'])
  assert.deepEqual(view('family').actor.studentIds, [one.id, two.id, three.id])
  assert.deepEqual(view('other').actor.studentIds, [two.id, three.id])
  assert.equal(store.db.prepare('SELECT count(*) AS n FROM sessions').get()!.n, 2)
  unlink(store, 'family', three.id)
  assert.equal(view('family').data.tickets[0].linkedStudentId, undefined)
  assert.equal(store.read().tickets[0].linkedStudentId, three.id)
  assert.deepEqual(store.db.prepare('SELECT account_id FROM sessions').all().map(r => r.account_id), ['other'])
})

test('a scoped coordinator snapshot stays local across a transfer, remapping and revocation', t => {
  const {store, scopes, actor, view, commit, denied} = school(t)
  store.write({collection: 'lessons', record: group})
  store.write({collection: 'evaluations', record: report})
  store.write({collection: 'notices', record: notice('report', report.id)})
  const original = view('north')
  assert.deepEqual(original.data.lessons, [group])
  commit('manager', [{collection: 'students', record: moved}])
  const remaining = view('north')
  assert.deepEqual(remaining.actor.studentIds, [one.id])
  assert.deepEqual(remaining.data.lessons, [])
  assert.deepEqual(remaining.data.notices, [])
  assert.deepEqual(snapshot(original.actor, store.read()), remaining.data)
  const local: Mutation = {collection: 'students', record: {...one, level: '2'}}
  const transfer: Mutation = {collection: 'students', record: {...moved, level: '2'}}
  denied('north', local, transfer)
  denied('north', {collection: 'students', record: two})
  const revision = store.revision()
  scopes.set('north', 'South')
  assert.deepEqual(view('north').actor.studentIds, [two.id, three.id])
  assert.throws(() => commit('north', [transfer], 'North'), {code: 'SCOPE_CHANGED'})
  assert.throws(() => commit(original.actor, [transfer]), {code: 'SCOPE_CHANGED'})
  denied('north', local)
  assert.equal(store.revision(), revision)
  commit('north', [transfer], 'South')
  scopes.delete('north')
  assert.throws(() => view('north'), {code: 'FORBIDDEN'})
  denied(actor('north'), transfer)
  assert.equal(view('south').data.students[0].level, '2')
})
