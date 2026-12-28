import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempDisposableSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import type { Entry, Mutation } from '../src/core/types.ts'
import { apiFor } from '../src/core/client.ts'
import { createSeed } from '../src/core/seed.ts'
import { maxLibraryBytes, attachmentInfo, libraryInfo } from '../src/community/attachment.ts'
import { fileDetails, libraryUpload } from '../src/community/libraryFile.ts'
import { assignmentBatch, validMaterial } from '../src/community/materials.ts'
import { workspace } from '../src/community/model.ts'
import { backupSchool, inspectBackup } from './backup.ts'
import { Store } from './store.ts'
import { readLibrary } from './libraryFiles.ts'
import { startSandbox } from './testing.ts'

const now=new Date('2026-12-12T08:30:00Z')
function sample(size:number) {
  const raw=Buffer.alloc(size,32)
  raw.write('%PDF-1.5\n')
  raw.write('%%EOF',size-5)
  return 'data:application/pdf;base64,'+raw.toString('base64')
}
const key='book-sample-001'
const entry=(file:string):Entry=>({kind:'resource',id:'book',authorId:'t1',staffId:'t1',createdAt:now.toISOString(),
  fields:{type:'book',title:'Practice',approved:'0',...fileDetails(file,key,'Practice.pdf')}})
const rows=(record:Entry):Mutation[]=>[{collection:'entries',record}]

test('library file limits are independent from receipt and conversation limits',()=>{
  const file=sample(2*1024*1024)
  assert.equal(attachmentInfo(file),undefined)
  const book=entry(file)
  assert.equal(libraryUpload(rows(book),file)?.key,key)
  assert.equal(libraryUpload([...rows(book),...rows(book)],file),undefined)
  assert.equal(libraryUpload(rows({...book,kind:'receipt'}),file),undefined)
  assert.equal(libraryUpload(rows(book),sample(4096)),undefined)
  assert.equal(validMaterial(book.fields),true)
  for(const mismatch of [{url:'https://example.invalid'},{attachment:sample(40)},{fileKey:'wrong'},{type:'link'},
    {fileBytes:'-1'},{fileName:''},{fileMime:'application/zip'},{fileBytes:String(maxLibraryBytes+1)}] as Entry['fields'][]){
    assert.equal(validMaterial({...book.fields,...mismatch}),false)
  }
  assert.equal(libraryInfo(sample(maxLibraryBytes+1)),undefined)
  assert.equal(libraryInfo(file.slice(0,65000)+'='+file.slice(65001)),undefined)
})

test('20 MiB school file is stored once, reviewed, assigned, fetched on demand and restored with the original assignment',async t=>{
  using dir=mkdtempDisposableSync(join(tmpdir(),'awtad-library-'))
  const app=await startSandbox(createSeed(now))
  t.after(()=>app.close())
  const api=apiFor(app.url)
  const teacher=await api.login({...app.credentials.get('t1')!,role:'teacher'})
  const other=await api.login({...app.credentials.get('t2')!,role:'teacher'})
  const parent=await api.login({...app.credentials.get('p1')!,role:'parent'})
  const office=await api.login({...app.credentials.get('m1')!,role:'manager'})
  const file=sample(maxLibraryBytes)
  const book=entry(file)
  const count=()=>app.store.db.prepare('SELECT count(*) AS n FROM library_files').get()!.n
  const initial=teacher.data.revision
  await assert.rejects(api.save(teacher.token,initial,rows(book)))
  await assert.rejects(api.saveMaterial(teacher.token,initial,rows(book),sample(4096)))
  await assert.rejects(api.saveMaterial(teacher.token,initial+1,rows(book),sample(4096)))
  await assert.rejects(api.saveMaterial(parent.token,initial,rows(book),sample(4096)))
  assert.equal(app.store.revision(),initial)
  assert.equal(count(),0)
  const accepted=await api.saveMaterial(teacher.token,initial,rows(book),file)
  assert.ok(JSON.stringify(accepted).length < 150000)
  assert.equal(count(),1)
  await assert.rejects(api.readMaterial(other.token,book.id,key))
  await assert.rejects(api.readMaterial(parent.token,book.id,key))
  await assert.rejects(api.readMaterial(teacher.token,book.id,'book-different'))
  const clone={...book,id:'another',authorId:'t2',staffId:'t2'}
  await assert.rejects(api.save(other.token,accepted.data.revision,rows(clone)))
  const saved=accepted.data.entries.find(e=>e.id===book.id)!
  const approved=await api.save(office.token,accepted.data.revision,rows({...saved,fields:{...saved.fields,approved:'1'}}))
  const refreshed=await api.state(teacher.token)
  const assignments=assignmentBatch(workspace(refreshed.data,refreshed.actor),'s1',[book.id],'Read',()=> 'assignment-1')
  assert.equal(assignments.length,1)
  assert.ok(JSON.stringify(assignments).length<1024)
  const posted=await api.save(teacher.token,approved.data.revision,assignments)
  const replacement=sample(1024), nextKey='book-replacement'
  const original=posted.data.entries.find(e=>e.id===book.id)!
  const changed=await api.saveMaterial(teacher.token,posted.data.revision,rows({...original,
    fields:{...original.fields,approved:'0',...fileDetails(replacement,nextKey,'revision.pdf')}}),replacement)
  assert.equal(count(),2)
  await assert.rejects(api.readMaterial(teacher.token,book.id,key))
  await assert.rejects(api.readMaterial(parent.token,'assignment-1',nextKey))
  const result=await api.readMaterial(parent.token,'assignment-1',key)
  assert.ok(result.attachment===file)
  const updated=changed.data.entries.find(e=>e.id===book.id)!
  await api.save(teacher.token,changed.data.revision,rows({...updated,fields:{type:'book',title:'Reference',approved:'0',url:'https://example.invalid'}}))
  assert.equal(count(),1)
  const snapshot=join(dir.path,'snapshot.sqlite')
  const report=await backupSchool(app.store,snapshot)
  assert.equal(report.version,4)
  assert.equal(inspectBackup(snapshot).revision,app.store.revision())
  const copy=new Store(snapshot)
  try {
    assert.ok(readLibrary(copy,copy.read(),{entryId:'assignment-1',fileKey:key}).attachment===file)
    copy.db.exec('DELETE FROM library_files')
  } finally {copy.close()}
  assert.throws(()=>inspectBackup(snapshot),/missing or incomplete/)
})

test('upgrading v2 adds separate file storage without modifying existing materials',()=>{
  using dir=mkdtempDisposableSync(join(tmpdir(),'awtad-library-upgrade-'))
  const path=join(dir.path,'v2.sqlite')
  const old=new Store(path,{create:true})
  const material=createSeed(now).entries.find(e=>e.kind==='resource')!
  try {
    old.write({collection:'entries',record:material})
    old.bump()
    old.db.exec('DROP TABLE library_files; PRAGMA user_version=2')
  } finally {old.close()}
  const upgraded=new Store(path)
  try {
    assert.equal(upgraded.revision(),1)
    assert.deepEqual(upgraded.read().entries,[material])
    assert.equal(upgraded.db.prepare('SELECT count(*) AS n FROM library_files').get()!.n,0)
  } finally {upgraded.close()}
})
