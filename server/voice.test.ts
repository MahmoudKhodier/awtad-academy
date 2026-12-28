import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Academy, Actor, Entry, Mutation } from '../src/core/types.ts'
import { createSeed } from '../src/core/seed.ts'
import { archived, messageBatch, workspace } from '../src/community/model.ts'
import { pcmWave, sampleRate, voiceBytes } from '../src/community/voiceFormat.ts'
import { startSandbox } from './testing.ts'
import { voiceDuration } from './voice.ts'

// Synthetic silence and ISO box fixtures. No recording, microphone, external host or disk database.
const wave = Buffer.from(pcmWave(new Float32Array(sampleRate)))
const dataUrl = (bytes: Buffer, mime = 'audio/wav') => 'data:' + mime + ';base64,' + bytes.toString('base64')
function box(name: string, ...parts: Buffer[]) {
  const data = Buffer.concat([Buffer.alloc(8), ...parts])
  data.writeUInt32BE(data.length)
  data.write(name, 4)
  return data
}
function mp4(handler = 'soun', codec = 'mp4a', duration = 2) {
  const header = Buffer.alloc(24)
  header.writeUInt32BE(44100, 12)
  header.writeUInt32BE(duration * 44100, 16)
  const count = Buffer.alloc(8)
  count.writeUInt32BE(1, 4)
  const stsd = box('stsd', count, box(codec, Buffer.alloc(28)))
  const media = box('mdia', box('mdhd', header), box('hdlr', Buffer.alloc(8), Buffer.from(handler)), box('minf', box('stbl', stsd)))
  return Buffer.concat([box('ftyp', Buffer.from('M4A '), Buffer.alloc(4)), box('moov', box('trak', media)), box('mdat', Buffer.alloc(16))])
}

test('voice envelopes and container structure have strict MIME, base64, size and duration checks', () => {
  assert.equal(voiceDuration(dataUrl(wave)), 1)
  assert.equal(voiceDuration(dataUrl(mp4(), 'audio/mp4')), 2)
  const corrupt = Buffer.from(wave)
  corrupt.writeUInt16LE(2, 22)
  const long = Buffer.alloc(44 + 41 * sampleRate * 2)
  wave.copy(long)
  long.writeUInt32LE(long.length - 8, 4)
  long.writeUInt32LE(long.length - 44, 40)
  for (const bad of [dataUrl(corrupt), dataUrl(long), dataUrl(wave.subarray(0, 300)), dataUrl(wave) + '!',
    dataUrl(wave, 'audio/mp4'), dataUrl(wave, 'application/octet-stream'), dataUrl(wave, 'text/html'),
    dataUrl(Buffer.alloc(voiceBytes + 1)), dataUrl(mp4('vide'), 'audio/mp4'), dataUrl(mp4('soun', 'avc1'), 'audio/mp4'),
    dataUrl(mp4('soun', 'mp4a', 70), 'audio/mp4'), dataUrl(mp4().subarray(0, 70), 'audio/mp4')])
    assert.equal(voiceDuration(bad), undefined)
})

test('scoped service accepts typed, image and voice messages with verified sender and server-derived duration', async () => {
  const seed = createSeed(new Date('2026-12-26T10:00:00Z'))
  seed.entries = []
  const app = await startSandbox(seed)
  type ResponseData = { data: Academy; actor: Actor; token?: string }
  try {
    const sessions = new Map<string, string>()
    async function call(who: string, path: string, payload?: unknown, status = 200) {
      const response = await fetch(app.url + '/api/' + path, {
        method: payload ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json', ...(sessions.has(who) && { Authorization: 'Bearer ' + sessions.get(who) }) },
        body: payload ? JSON.stringify(payload) : undefined,
      })
      const value = await response.json() as ResponseData
      assert.equal(response.status, status, who + ' ' + path)
      return value
    }
    for (const who of ['p1', 't1', 't2', 'm1']) {
      const result = await call(who, 'login', app.credentials.get(who))
      sessions.set(who, result.token!)
    }
    async function save(who: string, changes: Mutation[], expected = 200) {
      const revision = app.store.revision()
      const result = await call(who, 'save', { revision, changes }, expected)
      assert.equal(app.store.revision(), expected === 200 ? revision + 1 : revision)
      return result
    }
    const family = await call('p1', 'state')
    const w = workspace(family.data, family.actor)
    const clip = { voice: dataUrl(wave), voiceSeconds: '33' }
    const voice = messageBatch(w, ['s/s1/t1'], 'Review', '', false, () => 'voice1', 'request', { clip })
    const saved = await save('p1', voice)
    const recorded = saved.data.entries.find(e => e.id === 'voice1')!
    assert.equal(recorded.fields.voiceSeconds, '1')
    assert.equal(recorded.fields.senderName, family.actor.name)
    assert.equal(recorded.fields.voice, clip.voice)
    const teacher = await call('t1', 'state')
    const teacherScope = workspace(teacher.data, teacher.actor)
    assert.deepEqual(archived(teacherScope, 'received', 'voice', 'request').map(e => e.id), ['voice1'])
    const image = { attachment: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', fileName: 'photo.png' }
    const answer = messageBatch(teacherScope, ['s/s1/t1'], '', '', false, () => 'image', 'answer', { image })
    await save('t1', answer)
    const comment = messageBatch(w, ['s/s1/t1'], '', 'Thank you', false, () => 'note', 'comment')
    await save('p1', comment)
    const result = await call('p1', 'state')
    assert.equal(archived(workspace(result.data, result.actor), 'received', 'image', 'answer')[0]?.fields.attachment, image.attachment)
    assert.equal((await call('t2', 'state')).data.entries.length, 0)

    const altered = (fields: Entry['fields'], rest: Partial<Entry> = {}): Mutation => ({
      collection: 'entries', record: { ...recorded, id: 'invalid', fields, ...rest },
    })
    for (const bad of [
      altered({ ...clip, senderName: 'Someone else' }), altered({ ...clip, category: 'unknown' }),
      altered({ body: ' ' }), altered({ ...clip, ...image, body: 'Mixed' }),
      altered({ voice: dataUrl(mp4('vide'), 'audio/mp4') }), altered({ voice: dataUrl(wave, 'audio/mpeg') }),
      altered({ voice: dataUrl(wave) }, { kind: 'shared' }), altered({ voiceSeconds: '4', body: 'Missing voice' }),
      altered({ voice: dataUrl(Buffer.alloc(voiceBytes + 1)) }),
    ]) await save('p1', [bad], 400)
    await save('p1', [altered(clip, { studentId: 's3' })], 403)
    await save('p1', [altered(clip, { staffId: 't2' })], 403)
    await save('m1', [altered({ ...clip, required: '1' }, { authorId: 'm1', staffId: undefined })], 400)
    await save('m1', [altered({ ...image, required: '1' }, { authorId: 'm1', staffId: undefined })], 400)
    assert.equal((await call('p1', 'state')).data.entries.length, 3)
  } finally {
    await app.close()
  }
})
