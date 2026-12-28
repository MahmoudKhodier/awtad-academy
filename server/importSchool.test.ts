import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempDisposableSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { importSchool, prepareSchool } from './importSchool.ts'
import { Store } from './store.ts'
import { provision } from './auth.ts'
import { inspectBackup } from './backup.ts'
import { save, sessionState } from './policy.ts'
import { secret } from './testing.ts'
import { reportGrade as percent } from '../src/core/assessment.ts'

const sample=()=> JSON.parse(readFileSync(new URL('../tools/onboarding/example.json',import.meta.url),'utf8'))
type Source=ReturnType<typeof sample>

test('a dry run validates the same rows and an isolated import preserves history without creating logins',async ()=>{
  using dir=mkdtempDisposableSync(join(tmpdir(),'awtad-onboarding-'))
  const src=sample(), destination=join(dir.path,'school.sqlite')
  const dry=importSchool(src)
  assert.equal(dry.accounts,0)
  assert.deepEqual(readdirSync(dir.path),[])
  assert.deepEqual(importSchool(src,destination),dry)
  assert.deepEqual(inspectBackup(destination),{version:4,revision:1,accounts:0,students:2})
  const store=new Store(destination)
  try {
    const data=store.read()
    assert.equal(data.students[0].code,'00071')
    assert.equal(data.entries[0].kind,'slot')
    assert.equal(data.entries[0].fields.day,'3')
    assert.equal(data.evaluations[0].schoolPercent,92.75)
    assert.equal(percent(data.evaluations[0]),92.75)
    assert.equal(store.db.prepare('SELECT count(*) AS n FROM accounts').get()?.n,0)
    assert.equal(store.db.prepare('SELECT count(*) AS n FROM audit').get()?.n,1)
    await provision(store,{id:'teacher-a',role:'teacher',code:'demo-teacher',name:'Example teacher',studentIds:[]},secret())
    await provision(store,{id:'parent-a',role:'parent',code:'demo-family',name:'Example parent',studentIds:['pupil-01']},secret())
    assert.equal(store.read().people.length,3)
    assert.equal(store.isLinked('parent-a','pupil-01'),true)
    const state=sessionState({actor:{id:'parent-a',name:'Example parent',role:'parent',studentIds:['pupil-01']},academy:store.read()},undefined)
    assert.equal(state.data.students.length,1)
    assert.equal(state.data.evaluations.length,1)
    assert.ok(state.data.lessons.every(l=>l.studentIds.length===1))
    assert.deepEqual(state.data.plan,src.plan)
    assert.deepEqual(state.data.subscriptions,src.subscriptions)
  } finally { store.close() }
})

test('invalid migrations produce diagnostics without source values and never publish a partial database',()=>{
  using dir=mkdtempDisposableSync(join(tmpdir(),'awtad-reject-'))
  const destination=join(dir.path,'school.sqlite')
  const edits:((x:Source)=>void)[]=[
    x=>x.format='other', x=>x.accounts=[], x=>x.entries=[], x=>x.unknown='do-not-print',
    x=>x.people[0].password='do-not-print', x=>x.people[0].active=false,
    x=>x.people[1].id=x.people[0].id, x=>x.students[1].id=x.people[0].id,
    x=>x.students[1].code='٠٠٠٧١', x=>x.students[1].code=72, x=>x.students[0].teacherId='do-not-print',
    x=>x.students[0].avatar='do-not-print', x=>x.students[0].email='do-not-print',
    x=>x.lessons[0].studentIds=['unknown'], x=>x.lessons[1].meetingUrl='http://example.invalid',
    x=>x.lessons[1].date='2026-02-30', x=>x.lessons.push({...x.lessons[0],id:'other',time:'16:44'}),
    x=>x.evaluations[0].quran=null, x=>x.evaluations[0].quran=false, x=>x.evaluations[0].quran=0,
    x=>x.evaluations[0].schoolPercent=101, x=>x.evaluations[0].quran.revision=11,
    x=>x.evaluations[0].assignment.to=8, x=>x.evaluations[0].lessonId='lesson-02',
    x=>x.evaluations[0].teacherId='office-a', x=>x.evaluations[0].attendance='absent',
    x=>x.evaluations[1].schoolPercent=50, x=>x.evaluations[0].football={skill:5},
    x=>x.evaluations.push({...x.evaluations[0],id:'other'}),
    x=>x.evaluations[0].memorization=4, x=>x.evaluations[0].quran={bogus:1},
    x=>x.plan[0].studentId='do-not-print', x=>x.plan[0].passage.from=5,
    x=>x.subscriptions[0].end='2026-12-31',
    x=>x.subscriptions.push({...x.subscriptions[0],id:'other',start:'2027-01-31'}),
    x=>x.availability[0].duration=721, x=>x.availability[0].time='23:59',
    x=>x.availability.push({...x.availability[0],id:'other',time:'16:30'}),
    x=>x.availability[0].active='false', x=>x.availability[0].extra='do-not-print',
    x=>x.people=null, x=>x.plan=null, x=>x.subscriptions='invalid',
  ]
  for(const [index,edit] of edits.entries()){
    const src=sample()
    edit(src)
    assert.throws(()=>importSchool(src,destination),(error:Error)=>!error.message.includes('do-not-print'),'row '+index)
    assert.deepEqual(readdirSync(dir.path),[])
  }
})

test('new imports require a unique Cairo start, including completed lessons with published attendance',()=>{
  const data=sample()
  const [complete,scheduled]=data.lessons
  for (const [date,first,last,before,after] of [
    ['2026-04-24','00:00','00:59','2026-04-23T23:59','2026-04-24T01:00'],
    ['2026-10-29','23:00','23:59','2026-10-29T22:59','2026-10-30T00:00'],
  ]) {
    for (const time of [first,first.slice(0,3)+'30',last]) {
      data.lessons=[{...complete,date,time}]
      assert.throws(()=>importSchool(data),/^Error: lessons\[1\] skipped or repeated Cairo time/)
      data.lessons=[complete,{...scheduled,date,time}]
      assert.throws(()=>prepareSchool(data),/lessons\[2\] skipped or repeated Cairo time/)
      data.lessons[1].status='cancelled'
      assert.deepEqual(prepareSchool(data).lessons,data.lessons)
    }
    for (const at of [before,after]) {
      const [date,time]=at.split('T')
      data.lessons=[{...complete,date,time}]
      assert.equal(prepareSchool(data).evaluations[0].schoolPercent,92.75)
    }
  }
})

test('import overlap checks use real elapsed time across spring and autumn changes',()=>{
  const data=sample()
  const [first,second]=data.lessons
  for (const [date,time,duration,next,at] of [
    ['2026-04-23','23:30',90,'2026-04-24','02:00'],
    ['2026-10-29','22:30',150,'2026-10-30','00:00'],
  ] as const) {
    data.lessons=[{...first,date,time,duration},{...second,date:next,time:at}]
    assert.deepEqual(prepareSchool(data).lessons,data.lessons)
    data.lessons[0].duration++
    assert.throws(()=>prepareSchool(data),/lessons\[2\] overlaps row 1/)
  }
})

test('historical grades preserve zero, optional criteria, football and explicit absence',()=>{
  const src=sample()
  src.evaluations[0].quran={memorization:0,revision:7}
  delete src.evaluations[0].schoolPercent
  assert.equal(percent(prepareSchool(src).evaluations[0]),35)
  delete src.evaluations[0].quran
  assert.throws(()=>prepareSchool(src),/missing grades/)
  src.evaluations[0].schoolPercent=0
  assert.equal(percent(prepareSchool(src).evaluations[0]),0)
  delete src.evaluations[0].schoolPercent
  src.lessons[0].activity='football'
  for(const name of ['assignment','review','work'])delete src.evaluations[0][name]
  src.evaluations[0].football={skill:5,fitness:6,teamwork:7,conduct:8}
  assert.equal(prepareSchool(src).evaluations[0].football?.conduct,8)
  delete src.evaluations[0].football.conduct
  assert.throws(()=>prepareSchool(src),/grades/)
})

test('attendance-only drafts use the lesson rubric even before the first mark',()=>{
  const src=sample()
  const draft=src.evaluations[0]
  draft.published=false
  for(const key of ['quran','schoolPercent','assignment','review','work'])delete draft[key]
  assert.deepEqual(prepareSchool(src).evaluations[0].quran,{})
  src.lessons[0].activity='football'
  const row=prepareSchool(src).evaluations[0]
  assert.equal(row.quran,undefined)
  assert.equal(row.football,undefined)
  assert.equal(row.attendance,'present')
  assert.equal(row.published,false)
  draft.quran={}
  assert.throws(()=>prepareSchool(src),/grades/)
  delete draft.quran
  draft.published=true
  assert.throws(()=>prepareSchool(src),/missing grades/)
})

test('a teacher editing notes keeps the official percentage until a grade or attendance correction',t=>{
  const store=new Store(':memory:')
  t.after(()=>store.close())
  const src=sample()
  const actor={id:'teacher-a',name:'Teacher',role:'teacher' as const,studentIds:['pupil-01','pupil-02']}
  const guardian={id:'parent-a',name:'Family',role:'parent' as const,studentIds:['pupil-01']}
  const data=prepareSchool(src)
  for(const record of data.people) store.write({collection:'people',record})
  for(const record of data.students) store.write({collection:'students',record})
  store.write({collection:'lessons',record:data.lessons[0]})
  const [imported]=data.evaluations
  const update=(record:typeof imported)=>store.transaction(()=>{
    save(store,actor,store.read(),{revision:store.revision(),changes:[{collection:'evaluations',record}]})
    return sessionState({actor:guardian,academy:store.read()},undefined).data.evaluations[0]
  })
  for(const schoolPercent of [92.75,0]) {
    store.write({collection:'evaluations',record:{...imported,schoolPercent}})
    const edit={...imported,notes:'Updated',schoolPercent:undefined}
    assert.equal(percent(update({...edit})),schoolPercent)
    assert.equal(store.read().evaluations[0].schoolPercent,schoolPercent)
    assert.throws(()=>update({...edit,schoolPercent:80}),/read-only/)
    const revised=update({...edit,quran:{memorization:7}})
    assert.equal(revised.schoolPercent,undefined)
    assert.equal(percent(revised),70)
  }
  const legacy={...imported,quran:undefined,schoolPercent:0}
  store.write({collection:'evaluations',record:legacy})
  const absent=update({...legacy,attendance:'absent',schoolPercent:undefined,work:undefined})
  assert.equal(absent.schoolPercent,undefined)
  assert.equal(percent(absent),undefined)
})

test('creation refuses existing paths and orphan side files, preserving every byte',()=>{
  using dir=mkdtempDisposableSync(join(tmpdir(),'awtad-keep-'))
  for(const [i,suffix] of ['','-wal','-shm','-journal'].entries()){
    const path=join(dir.path,'existing-'+i+'.sqlite')
    writeFileSync(path+suffix,'unchanged')
    assert.throws(()=>importSchool(sample(),path),/exists|side files/)
    assert.equal(readFileSync(path+suffix,'utf8'),'unchanged')
  }
  assert.equal(readdirSync(dir.path).length,4)
  assert.throws(()=>importSchool(sample(),'relative.sqlite'),/absolute/)
})

test('CLI check ignores AWTAD_DB and never logs data or parser snippets',()=>{
  using dir=mkdtempDisposableSync(join(tmpdir(),'awtad-cli-'))
  const cli=(input:string)=>spawnSync(process.execPath,['--import','tsx','server/import.ts','-'],{
    windowsHide:true,input,encoding:'utf8',env:{...process.env,AWTAD_DB:join(dir.path,'never.sqlite')},
  })
  const ok=cli(JSON.stringify(sample()))
  assert.equal(ok.status,0,ok.stderr)
  assert.equal(JSON.parse(ok.stdout).mode,'check')
  const bad=cli('{"name":"do-not-print"')
  assert.notEqual(bad.status,0)
  assert.doesNotMatch(bad.stdout+bad.stderr,/do-not-print/)
  assert.deepEqual(readdirSync(dir.path),[])
})
