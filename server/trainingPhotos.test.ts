import assert from 'node:assert/strict'
import test from 'node:test'
import { createSeed } from '../src/core/seed.ts'
import { apiFor } from '../src/core/client.ts'
import type { Entry, Evaluation, Lesson, Mutation } from '../src/core/types.ts'
import { noQuranScores } from '../src/core/assessment.ts'
import { maxBytes } from '../src/community/attachment.ts'
import { libraryUpload } from '../src/community/libraryFile.ts'
import { attendedTraining, trainingPhoto, withdrawPhoto } from '../src/community/training.ts'
import { startSandbox } from './testing.ts'

const now = new Date('2026-12-12T07:00:00Z')
const lesson:Lesson = { id:'team',teacherId:'t1',activity:'football',title:'تمرين',titleEn:'Practice',
  date:'2026-12-01',time:'11:00',duration:60,status:'complete',studentIds:['s1','s3','s4'] }
const report:Evaluation = { ...noQuranScores,id:'training-1',studentId:'s1',teacherId:'t1',lessonId:lesson.id,
  attendance:'late',football:{skill:7,fitness:8,teamwork:8,conduct:9},notes:'',createdAt:now.toISOString(),published:true }
const teammate:Evaluation = { ...report,id:'training-2',studentId:'s3',attendance:'present' }
const draft:Evaluation = { ...report,id:'training-3',studentId:'s4',published:false }
const jpeg = 'data:image/jpeg;base64,/9j/2Q=='
const rows = (record:Entry):Mutation[] => [{collection:'entries',record}]

function sample(){
  const data = createSeed(now)
  data.lessons.push(lesson)
  data.evaluations.push(report,teammate,draft)
  return data
}

test('training images require a published, attended football session and a dedicated JPEG',()=>{
  const data = sample()
  const eligible = () => attendedTraining(data,'s1','t1',lesson.id)
  assert.equal(eligible(),true)
  assert.equal(attendedTraining(data,'s4','t1',lesson.id),false)
  assert.equal(attendedTraining(data,'s1','t2',lesson.id),false)
  assert.equal(attendedTraining(data,'s1','t1',data.evaluations[0].lessonId),false)
  for(const attendance of ['absent','excused'] as const){
    data.evaluations = [{...report,attendance}]
    assert.equal(eligible(),false)
  }
  data.evaluations = [report]
  data.lessons = [{...lesson,status:'cancelled'}]
  assert.equal(eligible(),false)
  const entry = trainingPhoto(report,jpeg,' Pace ')
  assert.equal(entry.fields.caption,'Pace')
  assert.equal(libraryUpload(rows(entry),jpeg)?.key,entry.fields.fileKey)
  assert.throws(()=>trainingPhoto(report,'data:application/pdf;base64,JVBERi0xLjcK',''))
  const huge = Buffer.alloc(maxBytes+1)
  huge.set([255,216,255])
  assert.throws(()=>trainingPhoto(report,'data:image/jpeg;base64,'+huge.toString('base64'),''))
})

test('each family can read only its own player photos, with revocation on correction and withdrawal',async t=>{
  const app = await startSandbox(sample())
  t.after(()=>app.close())
  const api = apiFor(app.url)
  const login=(id:string,role:'teacher'|'manager'|'coordinator'|'parent')=>api.login({...app.credentials.get(id)!,role})
  const coach=await login('t1','teacher'), other=await login('t2','teacher'), family=await login('p1','parent')
  const office=await login('a1','coordinator'), manager=await login('m1','manager')
  const mine=trainingPhoto(report,jpeg,'Individual practice'), theirs=trainingPhoto(teammate,jpeg,'Other player')
  const count=()=>app.store.db.prepare('SELECT count(*) AS n FROM library_files').get()!.n
  const upload=(record:Entry,token=coach.token)=>api.saveMaterial(token,app.store.revision(),rows(record),jpeg)
  const edit=(record:Entry,token=coach.token)=>api.save(token,app.store.revision(),rows(record))
  const read=(token:string,e:Entry)=>api.readMaterial(token,e.id,e.fields.fileKey)
  const list=async(token:string)=>(await api.state(token)).data.entries.filter(e=>e.kind==='trainingPhoto')
  const forbidden:Entry['fields'][] = [{consent:'0'},{caption:'x'.repeat(181)},{lessonId:'unrelated'},{fileName:'personal.jpg'},{url:'https://example.invalid'}]
  for (const patch of forbidden){
    await assert.rejects(upload({...mine,fields:{...mine.fields,...patch}}))
  }
  await assert.rejects(upload(trainingPhoto(draft,jpeg,'')))
  await assert.rejects(upload(mine,family.token))
  await assert.rejects(upload({...mine,staffId:'t2',authorId:'t2'},other.token))
  await assert.rejects(upload({...mine,authorId:'m1'},manager.token))
  await assert.rejects(edit(mine))
  assert.equal(count(),0)
  const saved=(await upload(mine)).data.entries.find(e=>e.id===mine.id)!
  await upload(theirs)
  assert.equal(count(),2)
  assert.deepEqual(await list(family.token),[saved])
  assert.deepEqual(await list(office.token),[])
  assert.deepEqual(await list(other.token),[])
  assert.equal((await list(manager.token)).length,2)
  assert.equal(JSON.stringify(await list(family.token)).includes('base64'),false)
  assert.equal((await read(family.token,mine)).attachment,jpeg)
  await assert.rejects(read(family.token,theirs),/FORBIDDEN/)
  await assert.rejects(api.readMaterial(family.token,mine.id,theirs.fields.fileKey),/FORBIDDEN/)
  for (const token of [other.token,office.token]) await assert.rejects(read(token,mine),/FORBIDDEN/)
  for (const token of [family.token,other.token,office.token]) await assert.rejects(edit(withdrawPhoto(saved),token),/FORBIDDEN/)
  await assert.rejects(edit({...saved,fields:{...saved.fields,caption:'Replacement'}}))
  const duplicate={...mine,id:'duplicate',studentId:'s3'}
  await assert.rejects(edit(duplicate))
  await assert.rejects(upload(duplicate))
  assert.equal(count(),2)
  await api.save(coach.token,app.store.revision(),[{collection:'evaluations',record:{...report,football:undefined,attendance:'absent'}}])
  assert.deepEqual(await list(family.token),[])
  await assert.rejects(read(family.token,mine),/FORBIDDEN/)
  await assert.rejects(read(coach.token,mine),/FORBIDDEN/)
  await edit(withdrawPhoto(saved))
  assert.equal(count(),1)
  await assert.rejects(edit(saved))
  const second=(await list(manager.token))[0]
  assert.equal(second.id,theirs.id)
  await edit(withdrawPhoto(second),manager.token)
  assert.equal(count(),0)
  assert.deepEqual(await list(coach.token),[])
  await assert.rejects(read(manager.token,theirs),/FORBIDDEN/)
})
