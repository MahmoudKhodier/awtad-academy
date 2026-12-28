import assert from 'node:assert/strict'
import { constants, copyFileSync, mkdirSync, mkdtempDisposableSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { tuitionEntry } from '../src/billing/terms.ts'
import { clockAt, weekday } from '../src/core/time.ts'
import type { Entry, Lesson, Mutation, Person, Student, Subscription, Ticket } from '../src/core/types.ts'
import { changeTerms } from '../src/requests/terms.ts'
import { schedule } from '../src/transfers/model.ts'
import { search } from '../src/transfers/planner.ts'
import { authenticate, issueSession, resolveActor, setEnabled } from './auth.ts'
import { backupSchool, inspectBackup } from './backup.ts'
import { GuardianService } from './guardians.ts'
import { inviteSibling } from './guardiansInvites.ts'
import { integrationRoute } from './integrations.ts'
import { tick } from './maintenance.ts'
import { save, sessionState } from './policy.ts'
import { deliverPush, pushRoute, type PushProviders } from './push.ts'
import { policiesReady } from './specialist.ts'
import { Store, validateSchool } from './store.ts'

function workspace() {
  const dir = join(import.meta.dirname, '..', '.work', 'v2')
  mkdirSync(dir, {recursive:true})
  return mkdtempDisposableSync(join(dir, 'lifecycle-'))
}

function open(path = ':memory:', create = false) {
  const store = new Store(path, {create})
  return Object.assign(store, {[Symbol.dispose]: () => store.close()})
}

const child: Student = {id:'child', teacherId:'first', name:'طالب', nameEn:'Student', code:'child-a',
  email:'', activity:'online', level:'1', branch:'A'}
const sibling: Student = {...child, id:'sibling', code:'child-b', name:'طالبة', nameEn:'Sibling'}
const staff: Person[] = ['first','next','office'].map(id => ({
  id, role:id==='office'?'manager':'teacher', active:true, name:id, nameEn:id,
}))
const accounts = `
  INSERT INTO accounts VALUES ('parent','parent','family','Guardian','unused',1),
    ('first','teacher','first','First','unused',1), ('next','teacher','next','Next','unused',1),
    ('office','manager','office','Manager','unused',1);
  INSERT INTO guardians VALUES ('parent','child');
  INSERT INTO guardian_emails VALUES ('parent','guardian@example.test');`

function session(store: Store, id: string) {
  const result = store.transaction(() => issueSession(store, id, 'login'))
  assert.ok(result)
  return 'Bearer ' + result.token
}

// A frozen, pre-services school. Building it with the current Store and just
// setting user_version=3 would leave v4's tables and triggers already installed.
function legacySchool(path: string) {
  using db = new DatabaseSync(path)
  db.exec(`
    CREATE TABLE academy (singleton INTEGER PRIMARY KEY CHECK(singleton=1), revision INTEGER NOT NULL) STRICT;
    CREATE TABLE records (collection TEXT NOT NULL, id TEXT NOT NULL, value TEXT NOT NULL CHECK(json_valid(value)),
      PRIMARY KEY(collection,id)) STRICT;
    CREATE TABLE accounts (id TEXT PRIMARY KEY, role TEXT NOT NULL CHECK(role IN ('parent','teacher','coordinator','manager')),
      code TEXT NOT NULL, name TEXT NOT NULL, password_hash TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)), UNIQUE(role,code)) STRICT;
    CREATE TABLE guardians (account_id TEXT NOT NULL REFERENCES accounts, student_id TEXT NOT NULL,
      PRIMARY KEY(account_id,student_id)) STRICT;
    CREATE TABLE sessions (digest TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts, expires INTEGER NOT NULL) STRICT;
    CREATE INDEX sessions_by_account ON sessions(account_id);
    CREATE INDEX sessions_by_expiry ON sessions(expires);
    CREATE TABLE limits (bucket TEXT PRIMARY KEY, hits INTEGER NOT NULL, expires INTEGER NOT NULL) STRICT;
    CREATE INDEX limits_by_expiry ON limits(expires);
    CREATE TABLE audit (seq INTEGER PRIMARY KEY, time TEXT NOT NULL, actor TEXT, action TEXT NOT NULL,
      collection TEXT, target TEXT, revision INTEGER NOT NULL) STRICT;
    CREATE TABLE guardian_emails (account_id TEXT PRIMARY KEY REFERENCES accounts, address TEXT NOT NULL UNIQUE) STRICT;
    CREATE TABLE email_challenges (account_id TEXT PRIMARY KEY REFERENCES guardian_emails ON DELETE CASCADE,
      student_id TEXT NOT NULL, nonce TEXT NOT NULL, digest BLOB NOT NULL, expires INTEGER NOT NULL,
      remaining INTEGER NOT NULL, delivered INTEGER NOT NULL DEFAULT 0) STRICT;
    CREATE TABLE library_files (id TEXT PRIMARY KEY, data BLOB NOT NULL CHECK(length(data) BETWEEN 1 AND 20971520)) STRICT;
    PRAGMA user_version=3;
    INSERT INTO academy VALUES(1,47);
    INSERT INTO library_files VALUES('document',X'255044462D');
    INSERT INTO audit VALUES(1,'2026-01-01T00:00:00Z','office','save','students','child',47);
  ` + accounts)
  const insert = db.prepare('INSERT INTO records VALUES(?,?,?)')
  for (const person of staff) insert.run('people', person.id, JSON.stringify(person))
  for (const student of [child, sibling]) insert.run('students', student.id, JSON.stringify(student))
  insert.run('entries','reader',JSON.stringify({id:'reader', kind:'resource', authorId:'office',
    createdAt:'2026-01-01T00:00:00Z', fields:{fileKey:'document', fileBytes:'5'}}))
  insert.run('subscriptions','old',JSON.stringify({id:'old', studentId:'child', activity:'online',
    start:'2026-01-01', end:'2026-01-31', status:'active', sessions:8}))
}

test('a populated v3 school upgrades once, preserving legacy data without inferring a tuition fee or opt-in', () => {
  using dir = workspace()
  const file = join(dir.path, 'legacy.sqlite')
  legacySchool(file)
  const original = readFileSync(file)
  assert.throws(() => inspectBackup(file), /current schema/)
  assert.deepEqual(readFileSync(file), original)
  {
    using school = open(file)
    const {db} = school
    assert.deepEqual(validateSchool(db), {version:4, revision:47})
    assert.deepEqual(school.read().students, [child, sibling])
    assert.equal(school.read().entries[0].fields.fileKey, 'document')
    assert.equal(db.prepare('SELECT hex(data) AS bytes FROM library_files').get()?.bytes, '255044462D')
    assert.equal(db.prepare('SELECT target FROM audit WHERE seq=1').get()?.target, 'child')
    assert.deepEqual(resolveActor(school,'parent',school.read())?.studentIds, ['child'])
    assert.equal(school.transaction(() => tick(school,undefined,school.read(),new Date('2027-07-01T00:00Z'))), false)
    assert.equal(school.read().subscriptions.length, 1)
    assert.equal(school.read().entries.length, 1)
    assert.equal(db.prepare('SELECT 1 FROM push_reminders').get(), undefined)
    inviteSibling(school, 'parent', 'child', 'sibling')
    assert.equal(db.prepare('SELECT student_id FROM guardian_invites').get()?.student_id, 'sibling')
  }
  using reopened = open(file)
  assert.deepEqual(validateSchool(reopened.db), {version:4, revision:47})
  assert.equal(reopened.db.prepare('SELECT student_id FROM guardian_invites').get()?.student_id, 'sibling')
  reopened.write({collection:'students',record:{...sibling,code:'reassigned'}})
  assert.equal(reopened.db.prepare('SELECT 1 FROM guardian_invites').get(), undefined)
  assert.deepEqual(reopened.db.prepare('PRAGMA foreign_key_check').all(), [])
})

const start = new Date('2027-06-29T21:00:00.000Z')
const midnight = Date.parse('2027-06-30T21:00:00.000Z') // July 1 in Cairo. UTC is still June.
const future: Lesson = {id:'reading', studentIds:['child'], teacherId:'first', activity:'online',
  title:'قراءة', titleEn:'Reading', date:'2027-07-02', time:'09:00', duration:30, status:'scheduled',
  meetingId:'00000000000', meetingUrl:'https://zoom.us/j/00000000000', browserUrl:'https://zoom.us/wc/join/00000000000'}
const july: Subscription = {id:'july', studentId:'child', activity:'online',
  start:'2027-07-01', end:'2027-07-31', sessions:8, status:'active'}
const june: Subscription = {...july,id:'june',studentId:'sibling',start:'2027-06-01',end:'2027-06-30'}

function seed(store: Store) {
  store.transaction(() => {
    store.db.exec(accounts)
    for (const record of staff) store.write({collection:'people',record})
    for (const record of [child,sibling]) store.write({collection:'students',record})
    store.write({collection:'lessons',record:future})
    store.write({collection:'lessons',record:{...future,id:'earlier',studentIds:['sibling'],date:'2027-06-30'}})
    for (const [staffId, date, time] of [['first','2027-07-15','14:00'],['next',future.date,'12:00']]) {
      store.write({collection:'entries',record:{id:'window-'+staffId,kind:'slot',staffId,authorId:staffId,
        createdAt:start.toISOString(),fields:{active:'1',day:String(weekday(date)),time,duration:'30'}}})
    }
    store.write({collection:'subscriptions',record:july})
    store.write({collection:'subscriptions',record:june})
    store.write({collection:'entries',record:tuitionEntry(june,
      {currency:'EGP',amount:'12345',cadence:'month',mode:'current'},'office','2027-06-01T10:00:00Z')})
    store.write({collection:'entries',record:{id:'fees',kind:'bookingFees',authorId:'office',studentId:child.id,
      createdAt:start.toISOString(),fields:{termId:july.id,activity:july.activity,start:july.start,end:july.end,
        sessions:'8',currency:'EGP',minute:'101'}}})
    store.bump()
  })
}

function submit(store: Store, id: string, ...changes: Mutation[]) {
  store.transaction(() => {
    const before = store.read()
    const actor = resolveActor(store,id,before)
    assert.ok(actor)
    save(store,actor,before,{revision:before.revision,changes})
  })
}

function reserve(store: Store) {
  const request: Ticket = {id:'extra',kind:'change',changeType:'extra',status:'pending',lessonId:future.id,
    studentId:'child',submittedBy:'parent',createdAt:start.toISOString(),message:'Three extra lessons',
    starts:'2027-07-15',requestedDate:'2027-07-15',requestedTime:'14:00',duration:30,requestedWeeks:3}
  const quote = changeTerms(store.read(),child.id,request,clockAt(start),true)
  assert.ok(quote && quote!=='invalid' && quote.kind==='hold')
  assert.equal(quote.amount,'9090')
  submit(store,'parent',{collection:'tickets',record:{...request,booking:quote}})
}

function planTransfer(store: Store) {
  const before = store.read()
  const choice = search(before,child,'2027-07-01',start).choices.find(c=>c.id==='next')
  assert.ok(choice)
  const [plan] = schedule(resolveActor(store,'office',before)!,child,'2027-07-01',choice,start)
  submit(store,'office',{collection:'entries',record:plan})
  return plan.id
}

const providers: PushProviders = {
  expo:{send:async()=>assert.fail('unexpected push'),receipt:async()=>assert.fail('unexpected receipt')},
  reminder:{time:'23:45',addresses:new Map([['first','teacher@example.test']]),
    send:async()=>assert.fail('unexpected reminder')},
}

function subscribe(store: Store) {
  const parent = session(store,'parent')
  const proof = pushRoute(store,parent,'test',{action:'status'},providers).proof
  const destination = {channel:'expo',token:'ExpoPushToken[synthetic-lifecycle]'}
  const status = pushRoute(store,parent,'test',{action:'subscribe',lang:'en',proof,destination},providers)
  assert.equal(status.enabled,true)
  return parent
}

test('the Cairo midnight tick releases a hold before transfer and renews tuition in one revision that survives restart', async t => {
  await policiesReady
  t.mock.timers.enable({apis:['Date'],now:start})
  using dir = workspace()
  const file = join(dir.path,'midnight.sqlite')
  let revision: number
  {
    using school = open(file,true)
    seed(school)
    const transfer = planTransfer(school)
    // A subsequent change request blocks the move while still pending.
    reserve(school)
    const before = school.read()
    revision = before.revision + 1
    t.mock.timers.setTime(midnight-1)
    subscribe(school)
    const update = () => school.transaction(() => tick(school))
    assert.equal(update(),false)
    assert.deepEqual(school.read(),before)
    t.mock.timers.setTime(midnight)
    const {db} = school
    const audits = db.prepare("SELECT collection,target,revision FROM audit WHERE action='automatic'")
    const jobs = db.prepare("SELECT event FROM push_jobs WHERE state='pending'")
    // Fail at the very last step of the transaction, after all three stages wrote.
    db.exec(`CREATE TEMP TRIGGER fail_delivery BEFORE INSERT ON push_jobs
      BEGIN SELECT RAISE(ABORT,'simulated outbox failure'); END;`)
    assert.throws(update,/simulated outbox failure/)
    assert.deepEqual(school.read(),before)
    assert.deepEqual(audits.all(),[])
    assert.deepEqual(jobs.all(),[])
    db.exec('DROP TRIGGER fail_delivery')
    assert.equal(update(),true)
    const after = school.read()
    assert.equal(after.revision,revision)
    assert.equal(after.tickets[0].status,'cancelled')
    assert.equal(after.tickets[0].handledAt,'2027-06-30T21:00:00.000Z')
    assert.deepEqual(after.notices.map(n=>[n.date,n.route]),[['2027-07-01',{name:'request',id:'extra'}]])
    assert.equal(after.entries.find(e=>e.id===transfer)?.fields.status,'executed')
    assert.equal(after.students.find(s=>s.id==='child')?.teacherId,'next')
    const moved = after.lessons.find(l=>l.id===future.id)!
    assert.deepEqual([moved.date,moved.time,moved.teacherId],['2027-07-02','12:00','next'])
    for (const key of ['meetingId','meetingUrl','browserUrl']) assert.ok(!(key in moved))
    assert.equal(after.lessons.length,2)
    const roster = (id:string) => sessionState({actor:resolveActor(school,id,after)!,academy:after},undefined)
      .data.lessons.map(l=>l.id)
    assert.deepEqual(roster('first'),['earlier'])
    assert.deepEqual(roster('next'),['reading'])
    assert.deepEqual(after.lessons.find(l=>l.id==='earlier'),before.lessons.find(l=>l.id==='earlier'))
    const terms = after.subscriptions.filter(s=>s.studentId==='sibling')
    assert.equal(terms.length,2)
    assert.deepEqual(terms[0],{...june,status:'expired'})
    assert.deepEqual(terms[1],{...july,id:'auto:2027-07-01:sibling',studentId:'sibling'})
    const prices = after.entries.filter(e=>e.kind==='tuition')
    assert.deepEqual(prices.map(e=>[e.fields.termId,e.fields.currency,e.fields.amount]),
      [['june','EGP','12345'],[terms[1].id,'EGP','13580']])
    const expected = ['tickets/extra','notices/'+after.notices[0].id,'students/child','lessons/reading',
      'entries/'+transfer,'subscriptions/june','subscriptions/'+terms[1].id,'entries/'+prices[1].id]
    assert.deepEqual(audits.all().map(row=>row.collection+'/'+row.target).sort(),expected.sort())
    assert.ok(audits.all().every(row=>row.revision===revision))
    assert.equal(jobs.all().length,1)
    const events: {kind:string}[] = JSON.parse(String(jobs.get()!.event))
    assert.deepEqual(events.map(e=>e.kind).sort(),['notice','schedule'])
    assert.equal(update(),false)
    assert.deepEqual(school.read(),after)
  }
  using reopened = open(file)
  t.mock.timers.setTime(midnight+60000)
  assert.equal(reopened.transaction(()=>tick(reopened)),false)
  assert.equal(reopened.revision(),revision)
  assert.equal(reopened.db.prepare('SELECT count(*) n FROM push_jobs').get()?.n,1)
  assert.equal(reopened.db.prepare("SELECT count(*) n FROM audit WHERE action='automatic'").get()?.n,8)
})

test('a timely receipt survives the deadline, then rejection and automatic release share the office save', async t => {
  await policiesReady
  t.mock.timers.enable({apis:['Date'],now:start})
  using school = open()
  seed(school)
  const transfer = planTransfer(school)
  reserve(school)
  t.mock.timers.setTime(midnight-1)
  subscribe(school)
  const proof: Entry = {id:'proof',kind:'receipt',authorId:'parent',studentId:'child',createdAt:new Date().toISOString(),
    fields:{purpose:'change',changeId:'extra',status:'pending',amount:'9090',currency:'EGP',month:'2027-07',
      attachment:'data:application/pdf;base64,JVBERi0='}}
  submit(school,'parent',{collection:'entries',record:proof})
  t.mock.timers.setTime(midnight)
  assert.equal(school.transaction(()=>tick(school)),true)
  const before = school.read()
  assert.equal(before.tickets[0].status,'pending')
  assert.deepEqual(before.notices,[])
  const blocked = before.entries.find(e=>e.id===transfer)!
  assert.deepEqual([blocked.fields.status,blocked.fields.reason],['blocked','review'])
  assert.equal(before.students.find(s=>s.id==='child')?.teacherId,'first')
  const rejected = {...proof,fields:{...proof.fields,status:'rejected',response:'Unreadable',reviewerId:'office'}}
  submit(school,'office',{collection:'entries',record:rejected})
  const after = school.read()
  assert.equal(after.revision,before.revision+1)
  assert.equal(after.entries.find(e=>e.id==='proof')?.fields.status,'rejected')
  assert.equal(after.tickets[0].status,'cancelled')
  assert.deepEqual(after.entries.find(e=>e.id===transfer),blocked)
  assert.deepEqual(after.lessons,before.lessons)
  assert.equal(after.notices.length,1)
  const audit = school.db.prepare('SELECT actor, action, target FROM audit WHERE revision=? ORDER BY seq').all(after.revision)
  assert.deepEqual(audit.map(a=>[a.actor,a.action,a.target]),[
    ['office','save','proof'],[null,'automatic','extra'],[null,'automatic',after.notices[0].id],
  ])
  assert.equal(school.transaction(()=>tick(school)),false)
  assert.deepEqual(school.read(),after)
  assert.equal(school.db.prepare('SELECT count(*) n FROM push_jobs').get()?.n,1)
})

const transient = ['sessions','guardian_invites','guardian_proofs','push_devices','push_reminders','push_jobs']
function transientCounts(store: Store) {
  return Object.fromEntries(transient.map(table=>[table,store.db.prepare('SELECT count(*) AS n FROM '+table).get()!.n]))
}

test('a detached v4 restore retains academic and integration history without replaying invitations or alerts', async t => {
  await policiesReady
  t.mock.timers.enable({apis:['Date'],now:start})
  using dir = workspace()
  using source = open(join(dir.path,'source.sqlite'),true)
  source.db.exec('PRAGMA wal_checkpoint(TRUNCATE); PRAGMA wal_autocheckpoint=0')
  seed(source)
  planTransfer(source)
  reserve(source)
  t.mock.timers.setTime(midnight-60000)
  const parent = subscribe(source)
  inviteSibling(source,'parent','child','sibling')
  const guardian = new GuardianService(source,async()=>{})
  const pending = await guardian.handle(parent,'test',{action:'request-email',email:'proposed@example.test'})
  assert.equal(pending.kind,'sent')
  const teacher = session(source,'first')
  const reminder = pushRoute(source,teacher,'test',{action:'reminder',enabled:true,lang:'en'},providers)
  assert.equal(reminder.reminder?.enabled,true)

  const calls: string[] = []
  const local: PushProviders = {
    reminder:{...providers.reminder!,send:async()=>{calls.push('reminder')}},
    expo:{send:async()=>{calls.push('device'); return 'accepted'},receipt:async()=>{calls.push('receipt'); return 'accepted'}},
  }
  await deliverPush(source,local)
  assert.deepEqual(calls,['reminder'])
  t.mock.timers.setTime(midnight)
  assert.equal(source.transaction(()=>tick(source)),true)
  // A delivered reminder has a detached deduplication row. Deleting sessions
  // alone cannot clear that row, the invitation, or reminder consent.
  assert.deepEqual(source.db.prepare('SELECT state FROM push_jobs ORDER BY rowid').all().map(r=>r.state),['done','pending'])
  const archived = [{date:'2027-06-21',reference:'snapshot',direction:'income',currency:'EGP',
    amountMinor:'9007199254740993',description:'Synthetic archive'}]
  const saved = new Date().toISOString()
  source.transaction(()=>{
    source.db.exec("INSERT INTO integration_sheet VALUES(1,'synthetic_sheet_for_qa','Office book',3)")
    source.db.prepare("INSERT INTO integration_archives VALUES('history','2027-06','synthetic_sheet_for_qa','Office book','office',?,?)")
      .run(saved,JSON.stringify(archived))
    source.db.prepare("INSERT INTO integration_reviews VALUES('review','earlier','sibling','office',?,?,'Office review')")
      .run(saved,JSON.stringify({lessonId:'earlier',studentId:'sibling',finding:'noReport'}))
    source.db.prepare("INSERT INTO integration_zoom_attempts VALUES('reading','attempt','office',?,NULL)").run(midnight)
  })

  const snapshot = source.read()
  const backup = join(dir.path,'clean.sqlite')
  const result = await backupSchool(source,backup)
  assert.deepEqual(result,{version:4,revision:snapshot.revision,accounts:4,students:2})
  assert.deepEqual(inspectBackup(backup),result)
  assert.deepEqual(transientCounts(source),{
    sessions:2,guardian_invites:1,guardian_proofs:1,push_devices:1,push_reminders:1,push_jobs:2,
  })
  const live = await guardian.handle(parent,'test',{action:'status'})
  assert.ok(live.kind==='status' && live.invited)
  await deliverPush(source,local)
  assert.deepEqual(calls,['reminder','device'])
  setEnabled(source,'first',false)
  assert.equal(source.db.prepare('SELECT 1 FROM push_reminders').get(),undefined)

  const path = join(dir.path,'restored.sqlite')
  copyFileSync(backup,path,constants.COPYFILE_EXCL)
  using restored = open(path)
  assert.deepEqual(restored.read(),snapshot)
  assert.deepEqual(transientCounts(restored),{
    sessions:0,guardian_invites:0,guardian_proofs:0,push_devices:0,push_reminders:0,push_jobs:0,
  })
  assert.throws(()=>authenticate(restored,parent),{code:'UNAUTHORIZED'})
  assert.equal(restored.transaction(()=>tick(restored)),false)
  const fresh = session(restored,'parent')
  const family = sessionState(authenticate(restored,fresh),undefined)
  assert.deepEqual(family.actor.studentIds,['child'])
  assert.equal(family.data.notices[0].route?.id,'extra')
  assert.equal(family.data.lessons[0].teacherId,'next')
  assert.doesNotMatch(JSON.stringify(family),/synthetic_sheet_for_qa|Office review|ExpoPushToken|proposed@example/)
  const status = await new GuardianService(restored,async()=>{}).handle(fresh,'test',{action:'status'})
  assert.ok(status.kind==='status' && status.address && status.address===live.address && !status.invited)
  assert.equal(pushRoute(restored,fresh,'test',{action:'status'},local).enabled,false)
  const current = pushRoute(restored,session(restored,'first'),'test',{action:'status'},local)
  assert.equal(current.reminder?.enabled,false)
  await deliverPush(restored,local)
  assert.deepEqual(calls,['reminder','device'])

  const manager = session(restored,'office')
  const links = await integrationRoute(restored,manager,'test',{action:'status'})
  assert.ok(links.kind==='status')
  assert.deepEqual(links.link,{file:'synthetic_sheet_for_qa',title:'Office book',version:3})
  assert.deepEqual(links.attempts,[{lessonId:'reading',started:saved}])
  const archive = await integrationRoute(restored,manager,'test',{action:'archive',id:'history'})
  assert.ok(archive.kind==='archive')
  assert.deepEqual(archive.rows,archived)
  assert.equal(restored.db.prepare("SELECT explanation FROM integration_reviews WHERE id='review'").get()?.explanation,'Office review')
})

test('inspection rejects retained private actions even without sessions, and refuses a missing v4 revocation trigger', () => {
  using dir = workspace()
  const path = join(dir.path,'candidate.sqlite')
  {
    using school = open(path,true)
    seed(school)
    inviteSibling(school,'parent','child','sibling')
    school.db.exec('PRAGMA journal_mode=DELETE')
  }
  const edit = (sql:string) => {
    using db = new DatabaseSync(path)
    db.exec(sql)
  }
  assert.throws(()=>inspectBackup(path),/private actions/)
  edit("DELETE FROM guardian_invites; INSERT INTO push_reminders VALUES('first','test','en')")
  assert.throws(()=>inspectBackup(path),/private actions/)
  edit(`DELETE FROM push_reminders; INSERT INTO push_jobs(id,event,due,expires,state) VALUES('prior','{}',1,2,'done')`)
  assert.throws(()=>inspectBackup(path),/private actions/)
  edit('DELETE FROM push_jobs')
  assert.equal(inspectBackup(path).version,4)
  edit('DROP TRIGGER push_end_consent')
  assert.throws(()=>inspectBackup(path),/Incomplete school/)
  assert.throws(()=>new Store(path),/Incomplete school/)
})
