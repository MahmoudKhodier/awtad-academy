import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { assignmentBatch } from '../src/community/materials.ts'
import { workspace } from '../src/community/model.ts'
import { decideTicket, saveStudent } from '../src/office/rules.ts'
import { dayReport } from '../src/office/reports.ts'
import { buildRegistration, emptyForm } from '../src/catalog/application.ts'
import type { Academy, Actor, Entry, Evaluation, Lesson, Mutation, Registration, Student, Ticket } from '../src/core/types.ts'
import { provision, resetPassword, unlink } from './auth.ts'
import { secret, startSandbox } from './testing.ts'

const now = '2026-12-26T00:00:00.000Z'
const day = '2031-01-01'
const origin = 'https://school.example'
const student = (id: string, teacherId: string): Student => ({
  id, teacherId, name: 'طالب ' + id, nameEn: id, code: 'C-' + id, email: id + '@example.test',
  phone: '0000000000', activity: 'online', branch: '', level: '1',
})
const lesson: Lesson = {
  id: 'group', teacherId: 't1', activity: 'online', title: 'حلقة', titleEn: 'Class', date: day,
  time: '16:30', duration: 30, status: 'scheduled', studentIds: ['s1','s3'],
}
const report: Evaluation = {
  id: 'draft', lessonId: 'group', teacherId: 't1', studentId: 's1', attendance: 'present',
  memorization: 10, revision: 9.5, tajweed: 8, behavior: 9, notes: '', published: false, createdAt: now,
  assignment: {surah: 1, from: 1, to: 7}, marks: [{surah: 1, ayah: 2, word: 1, status: 'practice'}],
}
const intake: Registration = {
  id: 'temporary', activity: 'online', name: 'طالب جديد', age: 10, phone: '0000000000', guardian: 'اختبار',
  email: 'new@example.test', level: '1', branch: '', notes: '', preferredDays: ['Sunday'], preferredTime: '17:00',
  createdAt: now, status: 'pending', extra: {source: 'test'},
}
const seed: Academy = {
  revision: 0, entries: [], subscriptions: [], tickets: [], registrations: [], notices: [], progress: [], work: [],
  people: ['t1','t2','a1','m1'].map(id => ({id, name: id, nameEn: id, active: true,
    role: id === 'm1' ? 'manager' : id === 'a1' ? 'coordinator' : 'teacher'})),
  students: [student('s1','t1'), student('s2','t1'), student('s3','t1'), student('s4','t2')],
  lessons: [lesson, {...lesson, id: 'single', studentIds: ['s2'], time: '17:30'},
    {...lesson, id: 'other', teacherId: 't2', studentIds: ['s4']}],
  evaluations: [report],
  plan: [{id: 'plan1', studentId: 's1', passage: {surah: 1, from: 1, to: 7}, done: false, kind: 'memorize', date: day}],
}

let app: Awaited<ReturnType<typeof startSandbox>>
const tokens = new Map<string,string>()
type Result = {actor: Actor, data: Academy, token?: string, code?: string, id?: string, ok?: boolean}
async function request(path: string, actor = '', body?: unknown, status = 200, extra: Record<string,string> = {}): Promise<Result> {
  const res = await fetch(app.url + '/api/' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {'Content-Type': 'application/json', ...(actor ? {Authorization: 'Bearer ' + tokens.get(actor)} : {}), ...extra},
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const result = await res.json() as Result
  assert.equal(res.status, status, path + ' for ' + actor + ' returned ' + res.status + ' ' + (result.code ?? ''))
  assert.equal(res.headers.get('cache-control'), 'no-store')
  if (status !== 200) assert.deepEqual(Object.keys(result).sort(), ['code','error'])
  return result
}
const state = (who: string) => request('state', who)
const save = async (who: string, changes: unknown[], status = 200) => {
  const revision = (await state(who)).data.revision
  const result = await request('save', who, {revision, changes}, status)
  assert.equal(app.store.revision(), revision + Number(status === 200))
  return result
}
const tickets = (record: Ticket): Mutation => ({collection:'tickets', record})
const entries = (record: Entry): Mutation => ({collection:'entries', record})
const ticket = (id: string, kind: Ticket['kind'], other: Partial<Ticket> = {}): Ticket => ({
  id, kind, studentId: 's1', message: 'طلب خاص', submittedBy: 'p1', status: 'pending', createdAt: now, ...other,
})
const approve = (record: Ticket, changes: Partial<Ticket> = {}) =>
  tickets({...record, status: 'approved', response: 'تم التحقق', ...changes})
const entry = (id: string, kind: Entry['kind'], authorId: string, fields: Entry['fields'] = {}, rest: Partial<Entry> = {}): Entry =>
  ({id, kind, authorId, fields, createdAt: now, ...rest})

before(async () => {
  app = await startSandbox(seed, [origin])
  for (const [who, credentials] of app.credentials) {
    const result = await request('login', '', credentials)
    assert.equal(result.actor.id, who)
    assert.ok(result.token)
    tokens.set(who, result.token)
  }
})
after(async () => { await app?.close() })

test('public endpoints, origin checks and authentication boundaries', async () => {
  assert.equal((await request('health')).ok, true)
  await request('state', '', undefined, 401)
  await request('state', 'p1', undefined, 403, {Origin: 'https://elsewhere.example'})
  await request('state', 'p1', undefined, 200, {Origin: origin})
  const preflight = await fetch(app.url + '/api/save', {method: 'OPTIONS', headers: {Origin: origin}})
  assert.equal(preflight.status, 204)
  assert.equal(preflight.headers.get('access-control-allow-origin'), origin)
  await request('login', '', {role: 'visitor', code: 'example', password: secret()}, 400)
  await request('login', '', {...app.credentials.get('p1'), role: 'manager'}, 401)
  await request('save', '', {actor: {role: 'manager'}, changes: []}, 401)
  await request('register', '', {registration: {...intake, status: 'accepted'}}, 400)
  await request('register', '', {registration: {...intake, age: -1}}, 400)
  await request('register', '', {registration: {...intake, extra: {bad: 1}}}, 400)
  await request('register', '', {registration: intake}, 415, {'Content-Type': 'text/plain'})
  await request('register', '', {registration: {...intake, notes: 'x'.repeat(70000)}}, 413)
})

test('parents see only linked students and published work, teachers see assigned students without contact details', async () => {
  const guardian = await state('p1')
  assert.deepEqual(guardian.actor.studentIds, ['s1','s2'])
  assert.deepEqual(guardian.data.students.map(s => s.id), ['s1','s2'])
  assert.deepEqual(guardian.data.lessons.find(l => l.id === 'group')?.studentIds, ['s1'])
  assert.deepEqual(guardian.data.evaluations, [])
  assert.deepEqual(guardian.data.people.map(p => p.id), ['t1'])
  const teacher = (await state('t1')).data
  assert.deepEqual(teacher.students.map(s => s.id), ['s1','s2','s3'])
  assert.ok(teacher.students.every(s => !s.email && !s.phone))
  assert.equal(teacher.evaluations.length, 1)
  assert.equal((await state('t2')).data.evaluations.length, 0)
  assert.equal((await state('a1')).data.people.length, 4)
})

test('public registration assigns an opaque ID, changes the revision and must be accepted atomically', async () => {
  const prior = (await state('a1')).data.revision
  const {id} = await request('register', '', {registration: intake})
  assert.ok(id && id !== intake.id)
  for (const user of ['p1','t1']) assert.deepEqual((await state(user)).data.registrations, [])
  const registration = (await state('a1')).data.registrations.find(r => r.id === id)!
  const accepted = {collection: 'registrations', record: {...registration, status: 'accepted', assignedTeacher: 't2'}}
  const conflict = await request('save', 'a1', {revision: prior, changes: [accepted]}, 409)
  assert.equal(conflict.code, 'CONFLICT')
  await save('t2', [accepted], 403)
  await save('a1', [accepted], 400)
  const record = {...student('new','t2'), name: intake.name, email: intake.email}
  await save('a1', [accepted, {collection: 'students', record}])
  assert.ok((await state('t2')).data.students.some(s => s.id === 'new'))
  await save('a1', [accepted], 403)
})

test('strict validation, ownership of prior and new values, whole-batch rollback and concurrent saves', async () => {
  const plan = seed.plan[0]
  const done = {collection:'plan', record:{...plan, done:true}}
  const beforeAudit = app.store.db.prepare('SELECT count(*) AS n FROM audit').get()!.n
  await save('p1', [done, {collection:'people', record:seed.people[0]}], 403)
  assert.equal(app.store.db.prepare('SELECT count(*) AS n FROM audit').get()!.n, beforeAudit)
  assert.equal((await state('p1')).data.plan[0].done, false)
  await save('p1', [done, done], 400)
  await save('p1', [{collection:'__proto__', record:plan}], 400)
  await save('p1', [{collection:'plan', record:{...plan, extra:true}}], 400)
  await save('p1', [{collection:'plan', record:{...plan, note:'forged'}}], 403)
  await save('p1', [{collection:'students', record:{...seed.students[0], email:'edited@example.test'}}], 403)
  await save('p1', [{collection:'students', record:{...seed.students[0], avatar:'file:///private'}}], 400)
  await save('p1', [{collection:'students', record:{...seed.students[0], avatar:'data:image/jpeg;base64,/9j/2Q=='}}])
  await save('t2', [{collection:'plan', record:{...plan, studentId:'s4'}}], 403)
  await save('t2', [{collection:'lessons', record:{...lesson, teacherId:'t2', studentIds:['s4']}}], 403)
  const revision = app.store.revision()
  const statuses = await Promise.all([1,2].map(async () => (await fetch(app.url + '/api/save', {
    method:'POST', headers: {'Content-Type':'application/json', Authorization:'Bearer ' + tokens.get('p1')},
    body:JSON.stringify({revision,changes:[done]}),
  })).status))
  assert.deepEqual(statuses.sort(), [200,409])
  const progress = {collection:'progress', record:{id:'p',studentId:'s1',type:'quiz',label:'Test',score:80,createdAt:now}}
  await save('p1',[progress])
  await save('p1',[progress],403)
})

test('teacher scheduling, verse marks, reports and notification integrity', async () => {
  const scheduled = {...lesson, id:'added', studentIds:['s1'], date:'2031-01-02'}
  const update = (changes: Partial<Lesson>) => ({collection:'lessons', record:{...scheduled,...changes}})
  await save('t1',[update({meetingUrl:'https://meet.google.com.example.invalid/room'})],400)
  await save('t1',[update({date:'2031-02-30'})],400)
  await save('t1',[update({date:day})],400)
  await save('t1',[update({studentIds:['s4']})],403)
  await save('a1',[update({teacherId:'t2'})],400)
  await save('t1',[update({meetingUrl:'https://meet.google.com/test'})])
  const publish = (diff: Partial<Evaluation>) => ({collection:'evaluations', record:{...report,published:true,...diff}})
  await save('t2',[publish({})],403)
  await save('t1',[publish({memorization:10.5})],400)
  await save('t1',[publish({marks:[{surah:1,ayah:8,status:'mastered'}]})],400)
  // Al-Baqarah 2 has seven spoken words and two separate pause marks.
  for (const word of [0, 8]) await save('t1',[publish({marks:[{surah:2,ayah:2,word,status:'practice'}]})],400)
  await save('t1',[publish({assignment:{surah:114, from:1, to:7}})],400)
  await save('t1',[publish({id:'other-id'})],400)
  const notice = {id:'n',studentId:'s1',title:'Report',body:'Ready',date:day,read:false,route:{name:'report',id:report.id}}
  for (const route of [
    notice.route, // The evaluation is still a draft.
    {name:'report'}, {name:'report',id:lesson.id}, {name:'report',id:'s1'},
    {name:'lesson'}, {name:'lesson',id:'plan1'}, {name:'lesson',id:'single'},
    {name:'plan',id:lesson.id}, {name:'request',id:lesson.id}, {name:'subscriptions',id:'plan1'},
    {name:'lesson',id:lesson.id,sub:'other'}, {name:'plan',activity:'online'},
  ]) await save('t1',[{collection:'notices',record:{...notice,route}}],400)
  await save('t1',[{collection:'notices',record:notice},publish({})])
  assert.equal((await state('p1')).data.evaluations[0].id, report.id)
  await save('t1',[{collection:'notices',record:{...notice,id:'bad-link',route:{name:'lesson',id:report.id}}}],400)
  await save('p1',[{collection:'notices',record:{...notice,read:true,body:'edited'}}],403)
  await save('p1',[{collection:'notices',record:{...notice,read:true}}])
})

test('guardian requests cannot forge student relationships, staff decisions, email addresses or authors', async () => {
  const email = ticket('email','email',{requestedEmail:'updated@example.test'})
  const sibling = ticket('sibling','link',{siblingCode:'c-S3'})
  await save('p1',[tickets({...sibling, studentId:'s4'})],403)
  await save('p1',[tickets({...email, submittedBy:'m1'})],403)
  await save('p1',[tickets({...email, requestedEmail:'malformed'})],400)
  await save('p1',[approve(sibling,{linkedStudentId:'s3'})],403)
  await save('p1',[tickets(ticket('wrong-lesson','excuse',{lessonId:'other'}))],403)
  const created = await save('p1',[tickets(sibling),tickets(email),tickets(ticket('cancel','support'))])
  const pending = (id: string) => created.data.tickets.find(t => t.id === id)!
  const request = pending('sibling')
  assert.ok(!created.actor.studentIds.includes('s3'))
  const updated = {...created.data.students.find(s => s.id === 's1')!,email:email.requestedEmail!}
  const studentEdit = {collection:'students',record:updated}
  await save('a1',[studentEdit],403)
  await save('p1',[approve(pending('email'))],403)
  await save('a1',[approve(pending('email'), {requestedEmail:'forged@example.test'})],403)
  await save('a1',[approve(pending('email')), {collection:'students',record:{...updated,email:'forged@example.test'}}],403)
  await save('a1',[studentEdit,approve(pending('email'))])
  await save('a1',[approve(pending('email'))],403)
  assert.equal((await state('p1')).data.students.find(s => s.id === 's1')?.email, updated.email)
  await save('a1',[approve(request,{linkedStudentId:'s4'})],400)
  await save('t1',[approve(request,{linkedStudentId:'s3'})],403)
  const link = approve(request,{linkedStudentId:'s3'})
  await save('a1',[link, {collection:'people',record:seed.people[0]}],403)
  assert.ok(!(await state('p1')).actor.studentIds.includes('s3'))
  await save('m1',[link])
  assert.ok((await state('p1')).actor.studentIds.includes('s3'))
  const cancelled = tickets({...pending('cancel'), status:'cancelled'})
  await save('p1',[cancelled])
  await save('m1',[approve(pending('cancel'))],403)
})

test('approved excuses are redacted, pending schedule and subscription requests require matching effects', async () => {
  const original = seed.lessons[1]
  const following = {...original,id:'following',date:'2031-01-08'}
  await save('a1',[{collection:'lessons',record:following}])
  const submitted = await save('p1',[
    tickets(ticket('exc','excuse',{studentId:'s2', lessonId:'single'})),
    tickets(ticket('duration','change',{studentId:'s2', lessonId:'single', changeType:'duration', duration:45, starts:day})),
    tickets(ticket('extra','change',{studentId:'s2',lessonId:'single',changeType:'extra',requestedDate:'2031-01-03'})),
    tickets(ticket('renew','renew')),
  ])
  const decision = (id: string) => approve(submitted.data.tickets.find(t => t.id === id)!)
  await save('a1',[decision('exc')])
  const flag = (await state('t1')).data.tickets.find(t => t.id === 'exc')!
  assert.ok(flag && !flag.message && !flag.submittedBy && !flag.response)
  assert.deepEqual((await state('t2')).data.tickets, [])
  await save('a1',[decision('duration')],400)
  // A duration edit keeps the original seat, including its accepted excuse.
  // The same series has another eligible occurrence. A new extra gets its own seat.
  const extend = (l: Lesson) => ({collection:'lessons',record:{...l,duration:45}})
  await save('a1',[decision('duration'),extend(original)],400)
  const extended = await save('a1',[decision('duration'),extend(following)])
  assert.equal(extended.data.lessons.find(l => l.id === original.id)?.duration,original.duration)
  assert.equal(extended.data.lessons.find(l => l.id === following.id)?.duration,45)
  await save('a1',[decision('extra'),{collection:'lessons',record:{...original,id:'extra-class',date:'2031-01-03'}}])
  await save('a1',[decision('renew')],400)
  const sub = {id:'sub1',studentId:'s1',activity:'online',start:day,end:'2031-02-01',sessions:10,status:'active'}
  await save('a1',[decision('renew'),{collection:'subscriptions',record:sub}])
  await save('a1',[{collection:'subscriptions',record:{...sub,id:'sub2'}}],400)
  assert.equal((await state('p1')).data.subscriptions.length,1)
  assert.deepEqual((await state('t1')).data.subscriptions,[])
})

test('staff assignment, role changes, deactivation, personal work and manager visibility', async () => {
  const person = {id:'t3',role:'teacher',active:true,name:'Test',nameEn:'Test'}
  const change = (record: unknown) => ({collection:'people',record})
  await save('a1',[change(person)],403)
  await save('m1',[change(person)])
  await save('m1',[change({...person,role:'manager'})],403)
  await save('m1',[change({...seed.people[3],active:false})],403)
  await save('m1',[change({...seed.people[0],active:false})],400)
  const work = {id:'work1',staffId:'t3',title:'Assignment',body:'',date:day,completed:false,createdAt:now}
  await save('m1',[{collection:'work',record:work}])
  await save('m1',[change({...person,active:false})],400)
  await save('m1',[{collection:'work',record:{...work,staffId:'t1'}},change({...person,active:false})])
  await save('t2',[{collection:'work',record:{...work,staffId:'t2'}}],403)
  await save('t1',[{collection:'work',record:{...work,staffId:'t1',completed:true}}])
  assert.equal((await state('m1')).data.work.length,1)
  for (const user of ['p1','a1','t2']) assert.deepEqual((await state(user)).data.work,[])
})

test('staff, families and linked students see only the correct conversations and library attachments', async () => {
  const address = {staffId:'t1',studentId:'s1'}
  const message = entry('msg','message','p1',{title:'Reply',body:'Question',required:'0'},address)
  await save('p1',[entries({...message,authorId:'m1'})],403)
  await save('p1',[entries({...message,staffId:'t2'})],403)
  await save('p1',[entries({...message,fields:{...message.fields,required:'1'}})],403)
  await save('p1',[entries(message)])
  assert.ok((await state('t1')).data.entries.some(e => e.id === 'msg'))
  const alert = entry('alert','message','a1',{title:'Read',body:'Please acknowledge',required:'1'},{studentId:'s1'})
  await save('a1',[entries(alert)])
  const ack = entry('ack1','ack','p1',{messageId:'alert'})
  await save('t1',[entries({...ack,authorId:'t1'})],403)
  await save('p1',[entries(ack)])
  await save('p1',[entries({...ack,id:'ack2'})],400)
  const fields = {title:'Document',approved:'0',type:'file',attachment:'data:application/pdf;base64,JVBERi0xLjcKJSVFT0Y='}
  const resource = entry('r','resource','t1',fields,{staffId:'t1'})
  await save('t1',[entries({...resource,fields:{url:'javascript:alert(1)'}})],400)
  await save('t1',[entries({...resource,fields:{attachment:'data:image/png;base64,ZmFrZQ=='}})],400)
  await save('t1',[entries({...resource,fields:{attachment:'data:text/html;base64,ZmFrZQ=='}})],400)
  await save('t1',[entries({...resource,fields:{attachment:'data:application/pdf;base64,' + 'A'.repeat(2097156)}})],400)
  const teacher = await save('t1',[entries(resource)])
  const approved = {...teacher.data.entries.find(e => e.id === 'r')!, fields:{...fields,approved:'1'}}
  await save('t1',[entries(approved)],403)
  assert.ok(!(await state('p1')).data.entries.some(e => e.id === 'r'))
  const share = entry('shared','shared','t1',{title:'Document',type:'file',description:'',fileName:'',attachment:fields.attachment},address)
  await save('t1',[entries({...share,studentId:'s4'})],403)
  await save('t1',[entries(share)],403)
  await save('a1',[entries(approved)])
  const current = await state('t1')
  const copies = assignmentBatch(workspace(current.data,current.actor),'s1',['r'],'Read this',() => 'shared')
  assert.equal(copies.length,1)
  await save('t1',[entries({...share,fields:{...share.fields,sourceId:'r'}})],403)
  await save('t1',copies)
  assert.ok((await state('p1')).data.entries.some(e => e.id === 'shared'))
  assert.equal((await state('t2')).data.entries.length,0)
})

test('faculty drafts, published reports, slots, teacher-specific ratings and quality controls', async () => {
  const address = {studentId:'s1',staffId:'t1'}
  const monthly = entry('monthly','monthly','t1',{published:'0',month:'2031-01',report:'draft',next:''},address)
  const slot = entry('slot','slot','t1',{day:'1',time:'09:00',duration:'60',active:'1'},{staffId:'t1'})
  const ids = async (who:string) => (await state(who)).data.entries.map(e => e.id)
  await save('t1',[entries({...slot,fields:{...slot.fields,time:'26:90'}})],400)
  const result = await save('t1',[entries(monthly), entries(slot)])
  await save('t1',[entries({...slot,id:'overlap'})],400)
  const saved = result.data.entries.find(e => e.id === monthly.id)!
  assert.ok(!(await ids('p1')).includes('monthly'))
  assert.ok((await ids('p1')).includes('slot'))
  await save('t1',[entries({...saved,studentId:'s2'})],403)
  await save('t1',[entries({...saved,fields:{...saved.fields,published:'1'}})])
  assert.ok((await ids('p1')).includes('monthly'))
  const rating = entry('rating','rating','p1',{score:'8',date:day},address)
  await save('p1',[entries({...rating,fields:{score:'11',date:day}})],400)
  await save('p1',[entries({...rating,staffId:'t2'})],403)
  await save('p1',[entries(rating)])
  const points = entry('points','points','a1',{points:'2',count:'1',date:'2020-01-01',reason:'Progress'},{staffId:'t1'})
  await save('t1',[entries({...points,authorId:'t1'})],403)
  await save('a1',[entries(points)])
  assert.ok((await ids('t1')).includes('points'))
  assert.ok(!(await ids('p1')).includes('points'))
  assert.ok(!(await ids('t2')).includes('points'))
})

test('credential storage, session digests, logout, password reset, expiration and guardian removal', async () => {
  const {store} = app
  const password = secret()
  await provision(store,{id:'p2',role:'parent',studentIds:['s3'],code:'guardian-two',name:'Second guardian'},password)
  const login = async (pw: string) => {
    const auth = await request('login','',{role:'parent',code:'GUARDIAN-TWO',password:pw})
    assert.ok(auth.token)
    tokens.set('p2',auth.token)
    return auth
  }
  const auth = await login(password)
  assert.deepEqual(auth.actor.studentIds,['s3'])
  assert.ok(!JSON.stringify(store.db.prepare('SELECT * FROM accounts').all()).includes(password))
  assert.ok(!JSON.stringify(store.db.prepare('SELECT * FROM sessions').all()).includes(auth.token!))
  const audit = JSON.stringify(store.db.prepare('SELECT * FROM audit').all())
  assert.ok(!audit.includes(auth.token!) && !audit.includes(password) && !audit.includes('طلب خاص'))
  await request('logout','p2',{})
  await request('state','p2',undefined,401)
  await login(password)
  const rotated = secret()
  await resetPassword(store,'p2',rotated)
  await request('state','p2',undefined,401)
  await request('login','',{role:'parent',code:'guardian-two',password},401)
  await login(rotated)
  store.db.exec("UPDATE sessions SET expires=0 WHERE account_id='p2'")
  await request('state','p2',undefined,401)
  await login(rotated)
  unlink(store, 'p2', 's3')
  await request('state','p2',undefined,401)
  await request('login','',{role:'parent',code:'guardian-two',password:rotated},401)
})

test('login counters limit unknown accounts too and ignore untrusted forwarded IP headers', async () => {
  for (let i=0; i<7; i++) {
    const res = await request('login','',{role:'parent',code:i%2?'UNKNOWN':'unknown',password:secret()},
      i === 6 ? 429 : 401, {'X-Real-IP':'192.0.2.' + i})
    assert.equal(res.code, i === 6 ? 'RATE_LIMIT' : 'UNAUTHORIZED')
  }
})

test('office series approval splits a group and preserves other participants, then reassignment refreshes active sessions', async () => {
  const t = (_ar: string, en: string) => en
  const group = {...lesson, id:'series1', date:'2032-01-01', studentIds:['s2','s3']}
  await save('a1',[
    {collection:'lessons',record:group},
    {collection:'lessons',record:{...group,id:'series2',date:'2032-01-08'}},
  ])
  const requested = ticket('permanent','change',{
    lessonId:'series1',studentId:'s2',requestedDate:group.date,requestedTime:'18:30',changeType:'permanent',starts:group.date,
  })
  await save('p1',[tickets(requested)])
  const office = await state('a1')
  let count = 0
  const records = decideTicket({...office,t},requested.id,{
    status:'approved',response:'Rescheduled',date:group.date,time:requested.requestedTime,occurrenceIds:['series1','series2'],
  },day,() => 'split-' + ++count)
  assert.ok(Array.isArray(records))
  const moved = await save('a1', records)
  assert.deepEqual(moved.data.lessons.find(l => l.id === 'series1')?.studentIds,['s2'])
  assert.equal(moved.data.lessons.find(l => l.id === 'series2')?.time,'18:30')
  assert.deepEqual(moved.data.lessons.find(l => l.id === 'split-1')?.studentIds,['s3'])
  const child = moved.data.students.find(s => s.id === 's4')!
  // Avoid clashes with the other teacher's group during the handover.
  await save('a1',[{collection:'lessons',record:{...seed.lessons[2],time:'11:00'}}])
  const handover = saveStudent({...await state('a1'),t}, {...child,teacherId:'t1'})
  assert.ok(Array.isArray(handover))
  await save('a1', handover)
  assert.ok(!(await state('t2')).actor.studentIds.includes('s4'))
  assert.ok((await state('t1')).actor.studentIds.includes('s4'))
  await save('t2',[{collection:'plan',record:{...seed.plan[0],id:'out-of-scope',studentId:'s4'}}],403)
})

test('a daily office report is unique and cannot be rewritten or submitted for another employee', async () => {
  const report = dayReport({...await state('a1'),t:(_ar,en) => en},'2020-01-01','09:00','17:00','Intake review','daily-a1',new Date())
  assert.ok(Array.isArray(report) && report[0].collection === 'work')
  await save('m1', report,403)
  await save('a1', report)
  await save('a1', report,403)
  await save('a1',[{collection:'work',record:{...report[0].record,id:'daily-a1-2'}}],400)
  assert.ok((await state('m1')).data.work.some(w => w.id === 'daily-a1'))
  assert.ok(!(await state('t1')).data.work.some(w => w.id === 'daily-a1'))
})

test('public Arabic intake keeps entered profile and preference values across office review', async () => {
  const registration = buildRegistration({
    ...emptyForm(), name:'طالب اختبار تجريبي', birth:'٠٢/٠٢/٢٠١٧', guardian:'ولي تجريبي', phone:'+١٢٠٢٥٥٥٠١٢٣',
    residence:'مدينة تجريبية', sponsorship:'٣', teacher:'female', notes:'طلب عائلي', days:[0,2,4], time:'٠٨:٣٠', agreed:true,
  },'online','join',ar => ar,'2026-12-26')
  assert.ok(registration)
  const {id} = await request('register','',{registration})
  const record = (await state('a1')).data.registrations.find(r => r.id === id)!
  assert.deepEqual(record,{...registration,id,createdAt:record.createdAt})
  assert.equal(record.preferredTime,'08:30')
  assert.equal(record.age,9)
  await request('register','',{registration:{...registration,guardian:''}},400)
  await request('register','',{registration:{...registration,activity:'nursery'}},400)
})
