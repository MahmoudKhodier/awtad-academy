import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test, type TestContext } from 'node:test'
import { setImmediate as nextTurn } from 'node:timers/promises'
import { canonicalCode, uniqueStudentByCode } from '../src/core/codes.ts'
import type { Actor, Mutation, Student, Ticket } from '../src/core/types.ts'
import { saveStudent, siblingMatch } from '../src/office/rules.ts'
import { authenticate, issueSession, login, provision, unlink } from './auth.ts'
import { EmailLogin, matchGuardian, setGuardianEmail } from './email.ts'
import { GuardianService } from './guardians.ts'
import { invitation, inviteSibling } from './guardiansInvites.ts'
import { format, prepareSchool } from './importSchool.ts'
import { save, sessionState } from './policy.ts'
import { Store } from './store.ts'

const manager: Actor = {id:'m', name:'Office', role:'manager', studentIds:['a','b']}
const family: Actor = {id:'p', name:'Family', role:'parent', studentIds:['a']}
const email = 'family@example.test'
const child = (id: string, code: string): Student => ({
  id, code, teacherId:'t', name:'Example', nameEn:'Example', email:'',
  activity:'online', level:'1', branch:'test',
})
const student = child('a','A-٠۰۷۱')
const sibling = child('b','B-٠٠٧٢')
const ticket: Ticket = {
  id:'link', studentId:'a', kind:'link', status:'pending', siblingCode:'b-۰۰۷۲',
  message:'Please verify.', submittedBy:'p', createdAt:'2026-01-01T10:00:00.000Z',
}

function school(t: TestContext) {
  const store = new Store(':memory:')
  t.after(() => store.close())
  store.db.exec("INSERT INTO accounts VALUES ('p','parent','family','Parent','unused',1)")
  for (const role of ['teacher','manager'] as const) {
    store.write({collection:'people',record:{id:role[0],role,name:'Example',nameEn:'',active:true}})
  }
  for (const record of [student,sibling]) store.write({collection:'students',record})
  store.link('p','a')
  setGuardianEmail(store,'p',email)
  const commit = (actor: Actor, ...changes: Mutation[]) => store.transaction(() =>
    save(store,actor,store.read(),{revision:store.revision(),changes}))
  const office = () => ({actor:manager,data:store.read(),t:(_ar:string,en:string) => en})
  return {store,commit,office}
}

test('school codes preserve leading zeroes and punctuation, and ambiguity has no preferred spelling', () => {
  assert.equal(canonicalCode(' Ａ-٠۰7١ '),'a-0071')
  assert.notEqual(canonicalCode('A-٧١'),canonicalCode(student.code))
  assert.notEqual(canonicalCode('a_0071'),canonicalCode(student.code))
  assert.notEqual(canonicalCode('أ-١'),canonicalCode('ا-١'))
  assert.equal(uniqueStudentByCode([student,sibling],'a-0071'),student)
  assert.equal(uniqueStudentByCode([student,child('c','a-0071')],student.code),undefined)
})

test('account provisioning and sign-in compare codes within a role without rewriting stored spellings', async t => {
  const {store} = school(t)
  const password = randomUUID() + '٧'
  const account = {id:'k1',role:'teacher' as const,code:'x-٠۰۲',name:'Example',studentIds:[]}
  await provision(store,account,password)
  const attempt = () => login(store,{role:'teacher',code:'X-002',password},'synthetic')
  assert.equal((await attempt()).actor.id,'k1')
  await assert.rejects(provision(store,{...account,id:'k2',code:'X-002'},password),{code:'INVALID'})
  await provision(store,{...account,id:'m2',role:'manager',code:'x-002'},password)
  assert.equal((await attempt()).actor.id,'k1')
  // Simulate two records created before the new comparison rule. An exact
  // spelling, even on the only enabled account, must not decide the match.
  store.db.exec("INSERT INTO accounts VALUES ('k3','teacher','x-002','Other','unused',0)")
  await assert.rejects(login(store,{role:'teacher',code:account.code,password},'synthetic'),{code:'UNAUTHORIZED'})
  assert.equal(store.db.prepare("SELECT code FROM accounts WHERE id='k1'").get()?.code,account.code)
})

test('import, the office and the service keep original student codes and reject digit-only differences', t => {
  const {store,commit,office} = school(t)
  const duplicate = child('c','a-0071')
  const input = {format,people:store.read().people,students:[student,sibling]}
  assert.equal(prepareSchool(input).students[0].code,student.code)
  assert.throws(() => prepareSchool({...input,students:[...input.students,duplicate]}),/duplicate student code/)
  assert.equal(typeof saveStudent(office(),duplicate),'string')
  assert.throws(() => commit(manager,{collection:'students',record:duplicate}),/Duplicate student code/)
  const fresh = child('new','a-٠٧١')
  const created = saveStudent(office(),fresh)
  assert.ok(Array.isArray(created))
  commit(manager,...created)
  assert.equal(store.read().students.find(s => s.id === 'new')?.code,fresh.code)
})

test('guardian email confirms the same imported student across digit sets, and ignores a legacy collision', async t => {
  const {store} = school(t)
  let otp = ''
  const mail = new EmailLogin(store,async message => { otp = message.otp })
  mail.request({email,code:'a-0071'},'synthetic')
  await nextTurn()
  assert.ok(otp)
  assert.equal(mail.verify({email,code:'A-۰۰۷۱',otp},'synthetic').actor.id,'p')
  assert.equal(matchGuardian(store,email,'A-٠٠٧١')?.student,'a')
  store.write({collection:'students',record:child('c','a-0071')})
  assert.equal(matchGuardian(store,email,'a-0071'),undefined)
  assert.equal(matchGuardian(store,email,student.code),undefined)
})

test('a pre-existing sibling invitation accepts equivalent digits at request and confirmation', async t => {
  const {store} = school(t)
  inviteSibling(store,'p','a','b')
  store.db.prepare('UPDATE guardian_invites SET student_code=?').run('b-٠٠٧٢')
  const auth = store.transaction(() => 'Bearer ' + issueSession(store,'p','login')!.token)
  let otp = ''
  const service = new GuardianService(store,async message => { otp = message.otp })
  const response = await service.handle(auth,'synthetic',{action:'request-link',code:'B-0072'})
  assert.equal(response.kind,'sent')
  const confirmed = await service.handle(auth,'synthetic',{
    action:'confirm-link',code:'b-۰۰۷۲',challenge:response.challenge,otp,
  })
  assert.deepEqual(confirmed,{kind:'linked',studentId:'b'})
})

test('sibling requests use one pending record and an unambiguous office selection', t => {
  const {store,commit} = school(t)
  commit(family,{collection:'tickets',record:{...ticket}})
  assert.throws(() => commit(family,{collection:'tickets',record:{...ticket,id:'again',siblingCode:'B-0072'}}),/already pending/)
  const pending = store.read().tickets[0]
  assert.equal(siblingMatch(store.read(),pending)?.id,'b')
  commit(manager,{collection:'tickets',record:{...pending,status:'approved',response:'Verified',linkedStudentId:'b'}})
  assert.ok(store.isLinked('p','b'))
})

test('unlinking a sibling removes its profile ID from the family history, preserving the office decision', t => {
  const {store,commit} = school(t)
  const signIn = () => store.transaction(() => 'Bearer ' + issueSession(store,'p','login')!.token)
  const state = (auth:string) => sessionState(authenticate(store,auth),undefined)
  const auth = signIn()
  commit(family,{collection:'tickets',record:{...ticket}})
  const pending = store.read().tickets[0]
  commit(manager,{collection:'tickets',record:{...pending,status:'approved',response:'Verified',linkedStudentId:'b'}})
  const decision = store.read().tickets[0]
  assert.equal(decision.linkedStudentId,'b')
  assert.deepEqual(state(auth).data.tickets,[decision])
  unlink(store,'p','b')
  assert.throws(() => state(auth),{code:'UNAUTHORIZED'})
  const current = state(signIn())
  assert.deepEqual(current.actor.studentIds,['a'])
  assert.deepEqual(current.data.students,[student])
  const {linkedStudentId,...archive} = decision
  assert.deepEqual(current.data.tickets,[archive])
  assert.deepEqual(store.read().tickets,[decision])
})

test('a legacy collision stops sibling approvals and invitations, while ID-based edits still work', t => {
  const {store,commit,office} = school(t)
  inviteSibling(store,'p','a','b')
  store.write({collection:'students',record:child('c','B-0072')})
  store.write({collection:'tickets',record:ticket})
  assert.equal(invitation(store,store.read(),'p',Date.now(),'b-0072'),undefined)
  assert.throws(() => inviteSibling(store,'p','a','b'),/unique student code/)
  assert.equal(siblingMatch(store.read(),ticket),undefined)
  const approval = {...ticket,status:'approved' as const,response:'Verified',linkedStudentId:'b'}
  assert.throws(() => commit(manager,{collection:'tickets',record:approval}),/Check the student code/)
  assert.equal(store.isLinked('p','b'),false)
  const edit = saveStudent(office(),{...sibling,name:'Updated example'})
  assert.ok(Array.isArray(edit))
  commit(manager,...edit)
  assert.equal(store.read().students.find(s => s.id === 'b')?.code,sibling.code)
})
