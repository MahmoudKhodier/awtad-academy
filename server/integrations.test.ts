import test,{type TestContext} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {issueSession} from './auth.ts'
import {Store} from './store.ts'
import {policiesReady} from './specialist.ts'
import {integrationSchema} from './integrationsSchema.ts'
import {configuredIntegrations,integrationRoute,type IntegrationProviders} from './integrations.ts'
import {parseFinance,parseSchedule,spreadsheetId} from './integrationsSheets.ts'
import {financeHeaders,reconcile,scheduleHeaders,totals} from '../src/integrations/model.ts'
import {createSeed} from '../src/core/seed.ts'
import {plusDays,today} from '../src/core/time.ts'
import type {Lesson} from '../src/core/types.ts'

const file='synthetic_spreadsheet_01'
const current=today().slice(0,7)
const future=plusDays(today(),45)
const month=future.slice(0,7)
const past=plusDays(today(),-45)
const meetingId='12345678901'
const meetingUrl='https://zoom.us/j/'+meetingId+'?pwd=synthetic'
const oldMeeting={meetingId,meetingUrl}
const timetable=[scheduleHeaders,['new',future,'17:00','35','t1','s1','online','حلقة','Class']]
const moneyRows=[financeHeaders,[current+'-01','row1','income','EGP','999999999999999999','Tuition'],
  [current+'-02','row2','expense','USD',35,'Supplies'],[current+'-03','row3','income','EGP','1','Test']]
const lesson:Lesson={id:'lesson',studentIds:['s1'],activity:'online',date:future,time:'14:00',teacherId:'t1',
  title:'حلقة',titleEn:'Synthetic lesson',duration:30,status:'scheduled'}

function sandbox(t:TestContext) {
  const store=new Store(':memory:')
  store.db.exec(integrationSchema)
  t.after(()=>store.close())
  const seed=createSeed()
  for (const person of seed.people) {
    store.write({collection:'people',record:person})
    store.db.prepare('INSERT INTO accounts(id,role,code,name,password_hash) VALUES(?,?,?,?,?)')
      .run(person.id,person.role,person.id,person.name,randomUUID())
  }
  for (const student of seed.students) store.write({collection:'students',record:{...student,email:student.id+'@example.invalid'}})
  store.write({collection:'lessons',record:lesson})
  const signIn=(key:string)=>'Bearer '+store.transaction(()=>issueSession(store,key,'login'))!.token
  const auth=signIn('m1')
  const calls:string[]=[]
  const providers:Required<IntegrationProviders>={
    zoom:{
      host:id=>id==='t1'?'teacher@example.invalid':undefined,
      async inspect(){calls.push('inspect');return 'active'},
      async create(){calls.push('create');return oldMeeting},
      async attendance(){calls.push('attendance');return {emails:['S1@EXAMPLE.INVALID'],unidentified:false}},
    },
    sheets:{
      allowed:key=>key===file,
      async title(){calls.push('title');return 'Synthetic book'},
      async read(_id,tab){calls.push(tab);return tab==='Schedule'?timetable:moneyRows},
    },
  }
  const run=(payload:unknown,session=auth)=>integrationRoute(store,session,'test',payload,providers)
  const confirm=(ticket:string)=>run({action:'confirm',ticket})
  const link=async()=>{
    const preview=await run({action:'link',file:'https://docs.google.com/spreadsheets/d/'+file+'/edit#gid=0'})
    assert.ok(preview.kind==='link')
    assert.equal((await confirm(preview.ticket)).kind,'done')
  }
  return {store,auth,signIn,calls,providers,run,confirm,link}
}

test('off by default and authenticated managers only, including status, archive and preview',async t=>{
  await policiesReady
  const {store,run,signIn,auth,calls}=sandbox(t)
  const none=configuredIntegrations({},async()=>assert.fail('unexpected network'))
  const off=await integrationRoute(store,auth,'test',{action:'status'},none)
  assert.deepEqual(off,{kind:'status',sheets:false,zoom:false,archives:[],attempts:[]})
  await assert.rejects(integrationRoute(store,auth,'test',{action:'link',file},none),{code:'CONNECTION_OFF'})
  await assert.rejects(run({action:'status'},''),{status:401})
  for (const role of ['t1','a1']) {
    const session=signIn(role)
    for (const payload of [{action:'status'},{action:'archive',id:'x'},{action:'link',file},
      {action:'confirm',ticket:'x'},{action:'meeting',lessonId:'lesson',revision:0}])
      await assert.rejects(run(payload,session),{status:403})
  }
  await assert.rejects(run({action:'link',file:'other_file_not_allowed_02'}),{code:'SHEET_NOT_ALLOWED'})
  await assert.rejects(run({action:'link',file,secret:'bad'}),{code:'INVALID'})
  await assert.rejects(run({action:'status',extra:1}),{code:'INVALID'})
  assert.deepEqual(calls,[])
})

test('preview, fresh session-bound single confirmation, policy save and no provider start URL',async t=>{
  const {store,calls,providers,run,confirm,signIn}=sandbox(t)
  const preview=await run({action:'meeting',lessonId:'lesson',revision:0})
  assert.ok(preview.kind==='meeting')
  assert.equal(preview.plan.host,'teacher@example.invalid')
  assert.equal(preview.plan.topic.includes('Synthetic lesson'),false)
  assert.deepEqual(calls,[])
  assert.equal(store.revision(),0)
  const {ticket}=preview
  await assert.rejects(run({action:'confirm',ticket},signIn('m1')),{code:'PREVIEW_EXPIRED'})
  await assert.rejects(run({action:'confirm',ticket,lessonId:'changed'}),{code:'INVALID'})
  providers.zoom.create=async()=>({...oldMeeting,start_url:'private',password:'private'})
  const result=await confirm(ticket)
  assert.ok(result.kind==='saved')
  assert.deepEqual(result.data.lessons,[{...lesson,...oldMeeting}])
  assert.equal(JSON.stringify(result).includes('private'),false)
  assert.equal(store.revision(),1)
  await assert.rejects(confirm(ticket),{code:'PREVIEW_EXPIRED'})
  const alive=await run({action:'meeting',lessonId:'lesson',revision:1})
  assert.deepEqual(alive,{kind:'active',meetingId})
  assert.deepEqual(calls,['inspect'])
  providers.zoom.inspect=async()=> 'missing'
  const replacement=await run({action:'meeting',lessonId:'lesson',revision:1})
  assert.ok(replacement.kind==='meeting' && replacement.plan.replace===meetingId)
  providers.zoom.inspect=async()=> 'active'
  await assert.rejects(confirm(replacement.ticket),{code:'CONFLICT'})
  assert.equal(store.revision(),1)
})

test('restore a missing join link by checking its number and rechecking the exact link on confirmation',async t=>{
  const {store,providers,run,confirm,calls}=sandbox(t)
  store.write({collection:'lessons',record:{...lesson,meetingId}})
  providers.zoom.inspect=async()=>oldMeeting
  const request={action:'meeting',lessonId:lesson.id,revision:0}
  const preview=await run(request)
  assert.ok(preview.kind==='repair')
  assert.equal(store.read().lessons[0].meetingUrl,undefined)
  providers.zoom.inspect=async()=>({...oldMeeting,meetingUrl:meetingUrl+'Changed'})
  await assert.rejects(confirm(preview.ticket),{code:'CONFLICT'})
  assert.equal(store.revision(),0)
  const again=await run(request)
  assert.ok(again.kind==='repair')
  const result=await confirm(again.ticket)
  assert.ok(result.kind==='saved' && result.action==='repair')
  assert.equal(result.data.lessons[0].meetingUrl,meetingUrl+'Changed')
  assert.deepEqual(calls,[])
})

test('malformed or privileged provider URLs never become join links',async t=>{
  const {providers,run,confirm,store}=sandbox(t)
  providers.zoom.create=async()=>({meetingId,meetingUrl:'https://zoom.us/j/'+meetingId+'?zak=private'})
  const preview=await run({action:'meeting',lessonId:'lesson',revision:0})
  assert.ok(preview.kind==='meeting')
  await assert.rejects(confirm(preview.ticket),{code:'ZOOM_UNCERTAIN'})
  assert.deepEqual(store.read().lessons,[lesson])
  assert.equal(JSON.stringify(await run({action:'status'})).includes('private'),false)
})

test('invalid targets, changed revision, ambiguous post and duplicate requests never retry automatically',async t=>{
  const {store,calls,run,confirm,providers}=sandbox(t)
  const ask=()=>run({action:'meeting',lessonId:'lesson',revision:store.revision()})
  for (const record of [{...lesson,status:'complete' as const},{...lesson,date:past},{...lesson,activity:'onsite' as const},
      {...lesson,meetingUrl:'https://meet.google.com/other'}, {...lesson,meetingId:'wrong',meetingUrl}]) {
    store.write({collection:'lessons',record})
    await assert.rejects(ask())
  }
  store.write({collection:'lessons',record:lesson})
  const stale=await ask()
  assert.ok(stale.kind==='meeting')
  store.bump()
  await assert.rejects(confirm(stale.ticket),{code:'CONFLICT'})
  assert.equal(calls.length,0)
  const a=await ask(), b=await ask()
  assert.ok(a.kind==='meeting' && b.kind==='meeting')
  providers.zoom.create=async()=>{
    calls.push('create')
    await assert.rejects(confirm(b.ticket),{code:'ZOOM_UNCERTAIN'})
    throw new Error('provider message must not leak')
  }
  await assert.rejects(confirm(a.ticket),{code:'ZOOM_UNCERTAIN'})
  await assert.rejects(ask(),{code:'ZOOM_UNCERTAIN'})
  assert.equal(store.read().lessons[0].meetingUrl,undefined)
  assert.deepEqual(calls,['create'])
  const release={action:'release',lessonId:'lesson',revision:1}
  await assert.rejects(run(release),{code:'ZOOM_WAIT'})
  store.db.prepare('UPDATE integration_zoom_attempts SET started=?').run(Date.now()-121000)
  const unlock=await run(release)
  assert.ok(unlock.kind==='release')
  await confirm(unlock.ticket)
  assert.equal((await ask()).kind,'meeting')
  assert.deepEqual(calls,['create'])
})

test('explicit Zoom OAuth refusal does not leave a phantom meeting, and a manager may preview again',async t=>{
  const {store,providers,run,confirm}=sandbox(t)
  const host='test@example.invalid'
  providers.zoom=configuredIntegrations({AWTAD_ZOOM_ENABLED:'1',AWTAD_ZOOM_CLIENT_ID:randomUUID(),
    AWTAD_ZOOM_CLIENT_SECRET:randomUUID(),AWTAD_ZOOM_ACCOUNT_ID:randomUUID(),AWTAD_ZOOM_HOSTS:JSON.stringify({t1:host})},
    async()=>new Response(JSON.stringify({error:'provider denied'}),{status:401})).zoom!
  const input={action:'meeting',lessonId:'lesson',revision:0}
  const preview=await run(input)
  assert.ok(preview.kind==='meeting')
  await assert.rejects(confirm(preview.ticket),{code:'PROVIDER_ACCESS'})
  assert.equal((await run(input)).kind,'meeting')
  assert.deepEqual(store.read().lessons,[lesson])
})

test('loss of access during the server token exchange prevents the actual creation request',async t=>{
  const {store,providers,run,confirm}=sandbox(t)
  let requests=0
  providers.zoom=configuredIntegrations({AWTAD_ZOOM_ENABLED:'1',AWTAD_ZOOM_CLIENT_ID:randomUUID(),
    AWTAD_ZOOM_CLIENT_SECRET:randomUUID(),AWTAD_ZOOM_ACCOUNT_ID:randomUUID(),
    AWTAD_ZOOM_HOSTS:JSON.stringify({t1:'test@example.invalid'})},async()=>{
      requests++
      store.revoke('m1')
      return new Response(JSON.stringify({access_token:randomUUID(),expires_in:3600}))
    }).zoom!
  const preview=await run({action:'meeting',lessonId:'lesson',revision:0})
  assert.ok(preview.kind==='meeting')
  await assert.rejects(confirm(preview.ticket),{status:401})
  assert.equal(requests,1)
  assert.deepEqual(store.read().lessons,[lesson])
  assert.equal(store.db.prepare('SELECT 1 FROM integration_zoom_attempts').get(),undefined)
})

test('after a raced Zoom POST preserve the meeting number for manual reconciliation',async t=>{
  const {store,providers,run,confirm}=sandbox(t)
  const preview=await run({action:'meeting',lessonId:'lesson',revision:0})
  assert.ok(preview.kind==='meeting')
  providers.zoom.create=async()=>{store.bump();return oldMeeting}
  await assert.rejects(confirm(preview.ticket),{code:'ZOOM_UNCERTAIN'})
  assert.equal(store.read().lessons[0].meetingUrl,undefined)
  const status=await run({action:'status'})
  assert.ok(status.kind==='status')
  assert.equal(status.attempts[0].meeting,meetingId)
  assert.equal(JSON.stringify(status).includes('pwd='),false)
})

test('report reconciles only enrolled exact unique emails, explanations persist and grades stay untouched',async t=>{
  const {store,run,providers}=sandbox(t)
  const ended={...lesson,...oldMeeting,date:past,status:'complete' as const}
  store.write({collection:'lessons',record:ended})
  store.write({collection:'evaluations',record:{id:'evaluation',lessonId:'lesson',studentId:'s1',teacherId:'t1',
    attendance:'absent',published:true,memorization:0,behavior:0,revision:0,tajweed:0,notes:'',createdAt:new Date().toISOString()}})
  const before=store.read()
  const input={action:'attendance',revision:0,month:past.slice(0,7),offset:0}
  const result=await run(input)
  assert.ok(result.kind==='attendance')
  const row=result.rows[0]
  assert.equal(row.finding,'conflict')
  assert.equal(row.joined,true)
  assert.ok(row.review)
  assert.doesNotMatch(JSON.stringify(result),/@example\.invalid/i)
  await assert.rejects(run({action:'explain',ticket:row.review,explanation:'  '}),{code:'INVALID'})
  const note=await run({action:'explain',ticket:row.review,explanation:'Checked the family login.'})
  assert.ok(note.kind==='done')
  const again=await run(input)
  assert.ok(again.kind==='attendance')
  assert.equal(again.rows[0].explanation,'Checked the family login.')
  assert.equal(again.rows[0].reviewer,'m1')
  assert.equal(again.rows[0].review,undefined)
  assert.deepEqual(store.read(),before)
  const duplicate={...before,students:before.students.map(s=>({...s,email:'s1@example.invalid'}))}
  assert.equal(reconcile(duplicate,ended,{emails:['s1@example.invalid'],unidentified:false})[0].finding,'unverified')
  assert.equal(reconcile(before,ended,{emails:[],unidentified:true})[0].finding,'unverified')
  providers.zoom.attendance=async()=>{throw new Error('sensitive')}
  const failed=await run(input)
  assert.ok(failed.kind==='attendance')
  assert.equal(failed.rows[0].finding,'unavailable')
  assert.equal(failed.rows[0].explanation,undefined)
  assert.deepEqual(store.read(),before)
})

test('archive uses exact minor units per currency, compares the second read, survives unlink and never posts ledger changes',async t=>{
  const {store,run,confirm,link,providers}=sandbox(t)
  await link()
  const before=store.read()
  const first=await run({action:'finance'})
  assert.ok(first.kind==='finance' && first.ticket)
  assert.deepEqual(totals(first.rows),[{currency:'EGP',income:1000000000000000000n,expense:0n},{currency:'USD',income:0n,expense:35n}])
  const original=providers.sheets.read
  providers.sheets.read=async()=>moneyRows.slice(0,2)
  await assert.rejects(confirm(first.ticket),{code:'SHEET_CHANGED'})
  providers.sheets.read=original
  const preview=await run({action:'finance'})
  assert.ok(preview.kind==='finance' && preview.ticket)
  const archived=await confirm(preview.ticket)
  assert.ok(archived.kind==='done' && archived.action==='finance')
  const again=await run({action:'finance'})
  assert.ok(again.kind==='finance' && !again.ticket)
  const unlink=await run({action:'unlink'})
  assert.ok(unlink.kind==='unlink')
  await confirm(unlink.ticket)
  const info=await run({action:'status'})
  assert.ok(info.kind==='status' && !info.link)
  assert.equal(info.archives.length,1)
  const stored=await run({action:'archive',id:info.archives[0].id})
  assert.ok(stored.kind==='archive')
  assert.deepEqual(stored.rows,first.rows)
  await assert.rejects(run({action:'finance'}),{code:'SHEET_NOT_ALLOWED'})
  assert.deepEqual(store.read(),before)
})

test('schedule is an atomic add/edit, detects changed sheet and stale linkage, leaves omitted lessons intact',async t=>{
  const {store,run,confirm,link,providers}=sandbox(t)
  await link()
  const input={action:'schedule',month,revision:0}
  const preview=await run(input)
  assert.ok(preview.kind==='schedule' && preview.ticket)
  assert.equal(store.read().lessons.length,1)
  const reread=providers.sheets.read
  providers.sheets.read=async()=>[scheduleHeaders,[...timetable[1].slice(0,8),'Different title']]
  await assert.rejects(confirm(preview.ticket),{code:'SHEET_CHANGED'})
  providers.sheets.read=reread
  const stale=await run(input)
  assert.ok(stale.kind==='schedule' && stale.ticket)
  await link()
  await assert.rejects(confirm(stale.ticket),{code:'CONFLICT'})
  const fresh=await run(input)
  assert.ok(fresh.kind==='schedule' && fresh.ticket)
  const saved=await confirm(fresh.ticket)
  assert.ok(saved.kind==='saved' && saved.count===1)
  assert.equal(saved.data.lessons.length,2)
  assert.deepEqual(saved.data.lessons[0],lesson)
  const again=await run({...input,revision:1})
  assert.ok(again.kind==='schedule' && !again.ticket && again.unchanged===1)
  providers.sheets.read=async()=>[scheduleHeaders,[...timetable[1].slice(0,8),'New title']]
  const edit=await run({...input,revision:1})
  assert.ok(edit.kind==='schedule' && edit.ticket && edit.rows[0].previous?.titleEn==='Class')
  await confirm(edit.ticket)
  assert.equal(store.read().lessons[1].titleEn,'New title')
  assert.equal(store.revision(),2)
})

test('invalid spreadsheet previews identify the exact offending row without issuing a confirmation',async t=>{
  const {run,link,providers,store}=sandbox(t)
  await link()
  providers.sheets.read=async()=>[scheduleHeaders,[...timetable[1].slice(0,8),'=unsafe']]
  assert.deepEqual(await run({action:'schedule',month,revision:0}),{kind:'error',code:'SHEET_FORMULA',row:2})
  providers.sheets.read=async()=>[financeHeaders,moneyRows[1],moneyRows[1]]
  assert.deepEqual(await run({action:'finance'}),{kind:'error',code:'SHEET_DUPLICATE',row:3})
  assert.equal(store.revision(),0)
  assert.equal(store.db.prepare('SELECT 1 FROM integration_archives').get(),undefined)
})

test('manager access is rechecked after remote reads, before showing or writing anything',async t=>{
  const {store,run,confirm,link,providers}=sandbox(t)
  await link()
  const preview=await run({action:'schedule',month,revision:0})
  assert.ok(preview.kind==='schedule' && preview.ticket)
  providers.sheets.read=async()=>{store.revoke('m1');return timetable}
  await assert.rejects(confirm(preview.ticket),{status:401})
  assert.deepEqual(store.read().lessons,[lesson])
  assert.equal(store.revision(),0)
})

test('strict Google URL, formula, type, amount, roster, overlap and lock checks fail closed',t=>{
  const {store}=sandbox(t)
  for (const bad of ['https://docs.google.com.invalid/spreadsheets/d/'+file,
    'http://docs.google.com/spreadsheets/d/'+file,'https://docs.google.com@somewhere.invalid/spreadsheets/d/'+file,
    file+'/edit','../file']) assert.throws(()=>spreadsheetId(bad))
  for (const value of ['=SUM(A1)', '  +cmd','-1','@tag','\t=cmd','\u200b=cmd','＝SUM(A1)','\r\nbad',17]) {
    assert.throws(()=>parseFinance([financeHeaders,[...moneyRows[1].slice(0,5),value]],current))
    assert.throws(()=>parseSchedule([scheduleHeaders,[...timetable[1].slice(0,8),value]],store.read(),month))
  }
  for (const value of ['1.2','1e8',0,1000000000000000,Number.MAX_SAFE_INTEGER+1,'001','-5'])
    assert.throws(()=>parseFinance([financeHeaders,[...moneyRows[1].slice(0,4),value,'test']],current))
  assert.throws(()=>parseFinance([...moneyRows,moneyRows[1]],current),/SHEET_DUPLICATE/)
  const data=store.read()
  const row=timetable[1]
  const change=(at:number,value:string)=>row.map((cell,i)=>i===at?value:cell)
  for (const bad of [row.slice(0,7),[...row,'extra'],change(1,'2027-02-30'),change(2,'24:00'),
    change(3,'0'),change(4,'m1'),change(5,'s1,s1'),change(5,'s2'),change(6,'course'),change(7,'')])
    assert.throws(()=>parseSchedule([scheduleHeaders,bad],data,month))
  assert.throws(()=>parseSchedule([scheduleHeaders,change(2,'14:10')],data,month),/SHEET_OVERLAP/)
  assert.throws(()=>parseSchedule([...timetable,change(0,'another')],data,month),/SHEET_OVERLAP/)
  assert.throws(()=>parseSchedule([...timetable,row],data,month),/SHEET_DUPLICATE/)
  assert.throws(()=>parseSchedule([scheduleHeaders,change(0,'lesson')],{...data,lessons:[{...lesson,...oldMeeting}]},month),/SHEET_LOCKED/)
})
