import assert from 'node:assert/strict'
import { test } from 'node:test'
import { crc32, deflateRawSync } from 'node:zlib'
import { apiFor } from '../src/core/client.ts'
import { createSeed, demoActor } from '../src/core/seed.ts'
import type { Entry, Mutation } from '../src/core/types.ts'
import { attachmentInfo, libraryInfo, maxLibraryBytes } from '../src/community/attachment.ts'
import { fileDetails, libraryUpload, matchesFile } from '../src/community/libraryFile.ts'
import { formatForName, pickerTypes, selectedFormat } from '../src/community/libraryFormats.ts'
import { sampleWorksheet } from '../src/community/librarySample.ts'
import { assignmentBatch, validMaterial } from '../src/community/materials.ts'
import { workspace } from '../src/community/model.ts'
import { pcmWave } from '../src/community/voiceFormat.ts'
import { readLibrary } from './libraryFiles.ts'
import { sessionState } from './policy.ts'
import { startSandbox } from './testing.ts'

const now = new Date('2026-12-12T08:30:00Z')
const uri = (ext: string, bytes: Uint8Array) => 'data:' + formatForName('lesson.' + ext)!.mime + ';base64,' + Buffer.from(bytes).toString('base64')
const word = sampleWorksheet((ar, _en) => ar)
const wordBytes = Buffer.from(word.data.split(',')[1], 'base64')
const wave = pcmWave(new Float32Array(16000))

// Tiny, deterministic Open XML package for tests of ZIP parts, descriptors
// and server-side declarations. No author metadata or external assets.
function slides(extra = '', declared = formatForName('test.pptx')!.mime, stored = false) {
  const parts = [
    ['[Content_Types].xml', '<Types><Override ContentType="' + declared + '.main+xml" PartName="/ppt/presentation.xml"/></Types>'],
    ['_rels/.rels', '<Relationships><Relationship Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/></Relationships>'],
    ['ppt/presentation.xml', '<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"/>'],
  ]
  if (extra) parts.push([extra, 'fixture'])
  let offset = 0
  const locals: Buffer[] = [], directory: Buffer[] = []
  for (const [path, xml] of parts) {
    const name = Buffer.from(path), data = Buffer.from(xml)
    const payload = stored ? data : deflateRawSync(data)
    const local = Buffer.alloc(30), entry = Buffer.alloc(46), descriptor = Buffer.alloc(16)
    local.writeUInt32LE(0x04034b50)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(8, 6)
    local.writeUInt16LE(stored ? 0 : 8, 8)
    local.writeUInt16LE(name.length, 26)
    descriptor.writeUInt32LE(0x08074b50)
    descriptor.writeUInt32LE(crc32(data), 4)
    descriptor.writeUInt32LE(payload.length, 8)
    descriptor.writeUInt32LE(data.length, 12)
    entry.writeUInt32LE(0x02014b50)
    local.copy(entry, 6, 4, 14)
    descriptor.copy(entry, 16, 4)
    entry.writeUInt16LE(name.length, 28)
    entry.writeUInt32LE(offset, 42)
    locals.push(local, name, payload, descriptor)
    directory.push(entry, name)
    offset += local.length + name.length + payload.length + descriptor.length
  }
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(parts.length, 8)
  end.writeUInt16LE(parts.length, 10)
  end.writeUInt32LE(Buffer.concat(directory).length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, ...directory, end])
}

function aac(handler = 'soun') {
  function box(name: string, ...data: Buffer[]) {
    const bytes = Buffer.concat([Buffer.alloc(4), Buffer.from(name), ...data])
    bytes.writeUInt32BE(bytes.length)
    return bytes
  }
  const entries = box('stsd', Buffer.from('0000000000000001', 'hex'), box('mp4a', Buffer.alloc(28)))
  const track = box('mdia', box('hdlr', Buffer.alloc(8), Buffer.from(handler)), box('minf', box('stbl', entries)))
  return Buffer.concat([box('ftyp', Buffer.from('M4A '), Buffer.alloc(4)), box('moov', box('trak', track)), box('mdat', Buffer.alloc(8))])
}

function ogg(signature = 'OpusHead') {
  return Buffer.concat([signature, 'OpusTags', 'payload'].map((label, index) => {
    const page = Buffer.alloc(28 + 32)
    page.write('OggS')
    page[5] = [2, 0, 4][index]
    page[18] = index
    page[26] = 1
    page[27] = 32
    page.write(label, 28)
    page[37] = 1
    page[39] = 1
    return page
  }))
}

const frame = Buffer.alloc(417)
frame.writeUInt32BE(0xfffb9000)
const tag = Buffer.from('49443304000000000000', 'hex')
const mp3 = Buffer.concat([tag, frame, frame])
const examples = {
  docx: wordBytes, pptx: slides(), wav: wave, mp3, m4a: aac(), ogg: ogg(),
}

function changes(ext: string, data: string): Mutation[] {
  const fields = fileDetails(data, 'book-lesson-' + ext, 'lesson.' + ext)
  return [{ collection: 'entries', record: { id: 'resource-' + ext, kind: 'resource', authorId: 'm1', createdAt: now.toISOString(),
    fields: { title: 'Study ' + ext, type: fields.fileMime.startsWith('audio/') ? 'recording' : 'file', approved: '1', ...fields } } }]
}

test('new formats require matching metadata and never become inline attachments or training photos', () => {
  for (const [ext, bytes] of Object.entries(examples)) {
    const data = uri(ext, bytes)
    const info = libraryInfo(data)
    assert.equal(info?.ext, ext)
    assert.equal(info?.bytes, bytes.length)
    assert.equal(attachmentInfo(data), undefined)
    const rows = changes(ext, data)
    const record = rows[0].record as Entry
    assert.ok(libraryUpload(rows, data))
    assert.ok(validMaterial(record.fields))
    assert.ok(matchesFile(record.fields, data))
    assert.equal(validMaterial({ ...record.fields, type: 'recording' }), info!.mime.startsWith('audio/'))
    assert.equal(validMaterial({ ...record.fields, fileName: 'lesson.exe' }), false)
    assert.equal(validMaterial({ ...record.fields, url: 'https://example.invalid' }), false)
    assert.equal(libraryUpload([{collection:'entries',record:{...record,fields:{...record.fields,type:'link'}}}],data),undefined)
    assert.equal(libraryUpload([{collection: 'entries', record:{...record, kind:'trainingPhoto'}}], data), undefined)
    assert.equal(libraryUpload([{collection: 'entries', record:{...record, kind:'shared'}}], data), undefined)
    for (const other of Object.keys(examples)) {
      if (ext !== other) assert.equal(libraryInfo(uri(other, bytes)), undefined)
    }
  }
  assert.equal(selectedFormat('تدريب.DOCX', 'application/zip')?.ext, 'docx')
  assert.equal(selectedFormat('lesson.OPUS', 'audio/opus')?.ext, 'ogg')
  assert.equal(selectedFormat('class.m4a', 'audio/x-m4a')?.ext, 'm4a')
  assert.equal(selectedFormat('record.wav', 'audio/x-wav')?.ext, 'wav')
  assert.equal(selectedFormat('lesson.pptx', 'application/pdf'), undefined)
  assert.ok(pickerTypes(false, true).includes('.pptx'))
  assert.ok(!pickerTypes(true, false).includes('application/pdf'))
  for (const name of ['../data.docx', 'hidden\u202e.docx', 'lesson.docm', 'slides.ppt', 'lesson.wav.exe'])
    assert.equal(formatForName(name), undefined)
})

test('rejects broken or mislabeled Office packages and audio with inconsistent headers', () => {
  assert.ok(libraryInfo(uri('pptx', slides('', undefined, true))))
  for (const bytes of [Buffer.from('PK\x03\x04'), slides('ppt/vbaProject.bin'), slides('ppt/activeX/activeX1.xml'),
    slides('ppt/presentation.xml'), slides('../other.xml'), slides().subarray(0,-1)])
    assert.equal(libraryInfo(uri('pptx', bytes)), undefined)
  assert.ok(libraryInfo(uri('mp3', mp3.subarray(tag.length))))
  assert.ok(libraryInfo(uri('ogg', ogg('\x01vorbis'))))
  for (const [ext, bytes] of Object.entries({ mp3: tag, wav: wave.slice(0,-1), m4a: aac('vide'), ogg: ogg('theora') }))
    assert.equal(libraryInfo(uri(ext, bytes)), undefined)
  assert.equal(libraryInfo(uri('mp3', mp3.subarray(0, -1))), undefined)
  assert.equal(libraryInfo(uri('wav', Buffer.from('RIFF0000WEBP'))), undefined)
})

test('audio uses the decoded 20 MiB limit regardless of message duration limits', () => {
  const bytes = Buffer.alloc(maxLibraryBytes + 2)
  bytes.set(wave)
  for (const length of [maxLibraryBytes, maxLibraryBytes + 2]) {
    bytes.writeUInt32LE(length - 8, 4)
    bytes.writeUInt32LE(length - 44, 40)
    assert.equal(libraryInfo(uri('wav', bytes.subarray(0, length)))?.bytes, length === maxLibraryBytes ? length : undefined)
  }
})

test('office and audio uploads stay private until assigned, including across branch views', async t => {
  const seed = createSeed(now)
  const app = await startSandbox(seed)
  t.after(() => app.close())
  const api = apiFor(app.url)
  const manager = await api.login({...app.credentials.get('m1')!, role:'manager'})
  const parent = await api.login({...app.credentials.get('p1')!, role:'parent'})
  const original = manager.data.revision
  for (const mime of ['application/vnd.ms-powerpoint.presentation.macroEnabled', 'application/xml']) {
    const data = uri('pptx', slides('', mime))
    await assert.rejects(api.saveMaterial(manager.token, original, changes('pptx',data), data), /INVALID/)
  }
  assert.equal(app.store.revision(), original)
  assert.equal(app.store.db.prepare('SELECT count(*) AS n FROM library_files').get()?.n, 0)
  let current = { actor: manager.actor, data: manager.data }
  const resources: string[] = []
  for (const [ext, bytes] of Object.entries(examples)) {
    const data = uri(ext, bytes)
    const rows = changes(ext, data)
    const record = rows[0].record as Entry
    current = await api.saveMaterial(manager.token, current.data.revision, rows, data)
    assert.ok(!JSON.stringify(current.data).includes(data))
    await assert.rejects(api.readMaterial(parent.token, record.id, record.fields.fileKey), /FORBIDDEN/)
    resources.push(record.id)
  }
  let index = 0
  const assignments = assignmentBatch(workspace(current.data, current.actor), 's1', resources, 'Check each exercise', () => 'lesson-' + ++index)
  assert.equal(assignments.length, resources.length)
  const saved = await api.save(manager.token, current.data.revision, assignments)
  const actor = demoActor('coordinator', seed)
  assert.deepEqual(assignmentBatch(workspace(saved.data, {...actor,branchScope:seed.students[0].branch}),
    's1',resources,'',()=> 'branch-assignment'), [])
  const branch = (id: string) => sessionState({actor, academy:saved.data}, new Map([[actor.id, seed.students.find(s=>s.id===id)!.branch]])).data
  const local = branch('s1'), remote = branch('s3')
  for (const row of assignments) {
    const entry = row.record as Entry
    const key = entry.fields.fileKey
    const ext = key.split('-').at(-1)! as keyof typeof examples
    const expected = uri(ext, examples[ext])
    assert.equal((await api.readMaterial(parent.token,entry.id,key)).attachment,expected)
    assert.equal(readLibrary(app.store,local,{entryId:entry.id,fileKey:key}).attachment,expected)
    assert.throws(()=>readLibrary(app.store,remote,{entryId:entry.id,fileKey:key}))
    assert.throws(()=>readLibrary(app.store,local,{entryId:'resource-'+ext,fileKey:key}))
  }
  assert.equal(app.store.db.prepare('SELECT count(*) AS n FROM library_files').get()?.n, resources.length)
})
