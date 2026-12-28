import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createSeed, demoActor } from '../core/seed'
import { applyBatch } from '../core/records'
import { archived, boardDraft, fitsBatch, messageBatch, readings, workspace } from './model'
import { pcmWave, recordingSeconds, sampleRate, voiceInfo } from './voiceFormat'
import { VoiceSession, type Finish, type RecordingState } from './voiceSession'

const seed = createSeed(new Date('2026-12-26T10:00:00Z'))
const parent = demoActor('parent', seed)
const teacher = demoActor('teacher', seed)
const family = workspace(seed, parent)
const staff = workspace(seed, teacher)
const image = { attachment: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', fileName: 'photo.png' }
const clip = { voice: 'data:audio/wav;base64,' + Buffer.from(pcmWave(new Float32Array(sampleRate))).toString('base64'), voiceSeconds: '1' }
const key = 's/s1/t1'
let serial = 0
const uid = () => 'synthetic-' + ++serial

test('record, stop and listen draft require explicit steps and repeated stop is harmless', async () => {
  const states: RecordingState[] = []
  const calls: boolean[] = []
  const session = new VoiceSession(s => states.push(s))
  assert.equal(states.length, 0)
  await session.start(async () => async keep => { calls.push(keep); return clip })
  assert.deepEqual(states.map(s => s.phase), ['preparing', 'recording'])
  assert.equal(calls.length, 0)
  await Promise.all([session.stop(), session.stop()])
  session.interrupt()
  assert.deepEqual(calls, [true])
  assert.equal(states.at(-1)?.clip, clip)
  assert.equal(states.at(-1)?.phase, 'idle')
})

test('blur and unmount release the mic, ignore late permission and discard unfinished clips', async () => {
  const calls: boolean[] = []
  const finish: Finish = async keep => { calls.push(keep); return clip }
  for (const granted of [true, false]) {
    const states: RecordingState[] = []
    const session = new VoiceSession(s => states.push(s))
    let resolve!: (f: Finish) => void
    const begin = session.start(async () => new Promise<Finish>(r => { resolve = r }))
    if (!granted) session.interrupt(true)
    resolve(finish)
    await begin
    if (granted) session.interrupt()
    await session.stop()
    assert.ok(states.every(s => !s.clip))
    if (granted) assert.equal(states.at(-1)?.error, 'interrupted')
    else assert.deepEqual(states, [{ phase: 'preparing' }])
  }
  assert.deepEqual(calls, [false, false])
  const states: RecordingState[] = []
  const session = new VoiceSession(s => states.push(s))
  await session.start(async () => finish)
  const finishing = session.stop()
  session.interrupt(true)
  await finishing
  assert.equal(states.some(s => s.clip), false)
})

test('the 40 second cutoff stops exactly once and produces an unsent draft', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const states: RecordingState[] = []
  let stops = 0
  const session = new VoiceSession(s => states.push(s))
  await session.start(async () => async keep => { assert.ok(keep); stops++; return clip })
  t.mock.timers.tick(recordingSeconds * 1000 - 1)
  assert.equal(stops, 0)
  t.mock.timers.tick(1)
  await session.stop()
  assert.equal(stops, 1)
  assert.deepEqual(states.at(-1), { phase: 'idle', clip })
})

test('a denied microphone never produces a clip', async () => {
  const session = new VoiceSession(s => { state = s })
  let state: RecordingState = { phase: 'idle' }
  await session.start(async () => { throw new Error('permission') })
  assert.deepEqual(state, { phase: 'idle', error: 'permission' })
})

test('voice PCM encoding is signed mono and bounded', () => {
  const raw = Buffer.from(pcmWave(new Float32Array([-2, 0, 2])))
  assert.equal(raw.readUInt32LE(24), sampleRate)
  assert.deepEqual([raw.readInt16LE(44), raw.readInt16LE(46), raw.readInt16LE(48)], [-32768, 0, 32767])
  assert.throws(() => pcmWave(new Float32Array(0)))
  assert.throws(() => pcmWave(new Float32Array(recordingSeconds * sampleRate + 1)))
  assert.equal(voiceInfo(clip.voice)?.ext, 'wav')
  assert.equal(voiceInfo(image.attachment), undefined)
  assert.equal(voiceInfo('https://example.invalid/voice'), undefined)
})

test('archive preserves each direction and category even after a reply in the same thread', () => {
  const ask = messageBatch(family, [key], 'Homework', '', false, uid, 'request', { clip })
  const photo = messageBatch(staff, [key], '', 'Read the highlighted section', false, uid, 'answer', { image })
  const written = messageBatch(family, [key], '', 'Thank you', false, uid)
  const updated = applyBatch(seed, [...ask, ...photo, ...written])
  const current = workspace(updated, parent)
  assert.equal(archived(current, 'sent', 'voice', 'request')[0]?.fields.senderName, parent.name)
  assert.equal(archived(current, 'received', 'image', 'answer')[0]?.fields.attachment, image.attachment)
  assert.equal(archived(current, 'sent', 'text', 'comment')[0]?.fields.body, 'Thank you')
  assert.equal(archived(current, 'received', 'voice', 'request').length, 0)
  assert.equal(archived(workspace(updated, teacher), 'received', 'voice', 'request').length, 1)
  assert.equal(archived(workspace(updated, demoActor('manager', updated)), 'received', 'voice', 'all').length, 0)
  assert.equal(messageBatch(family, [key], '', '', false, uid, 'comment', { image }).length, 1)
  assert.equal(messageBatch(family, [key], '', '', false, uid, 'comment').length, 0)
  assert.equal(messageBatch(family, [key], '', 'Mixed', false, uid, 'comment', { clip, image }).length, 0)
  assert.equal(messageBatch(family, [key], '', '', false, uid, 'comment', { clip: { ...clip, voiceSeconds: '41' } }).length, 0)
  assert.equal(fitsBatch(Array.from({ length: 500 }, () => ask[0]), 1), false)
})

test('board drafts resolve one active, scoped recipient and reject unsupported or unrelated images', () => {
  const board = boardDraft(family, 's1', image.attachment)!
  assert.equal(board.key, key)
  assert.equal(board.image.fileName, 'whiteboard.png')
  assert.equal(boardDraft(staff, 's1', 'data:image/jpeg;base64,/9j/')?.image.fileName, 'whiteboard.jpg')
  assert.equal(boardDraft(staff, 's2', image.attachment), undefined)
  assert.equal(boardDraft(family, 's3', image.attachment), undefined)
  assert.equal(boardDraft(family, undefined, image.attachment), undefined)
  assert.equal(boardDraft(family, 's1', clip.voice), undefined)
  assert.equal(boardDraft(family, 's1', 'data:application/pdf;base64,JVBERi0xLjcKJSVFT0Y='), undefined)
  assert.equal(boardDraft(workspace(seed, demoActor('manager', seed)), 's1', image.attachment), undefined)
  const reassigned = { ...seed, students: seed.students.map(s => s.id === 's1' ? { ...s, teacherId: 't2' } : s) }
  assert.deepEqual(messageBatch(workspace(reassigned, parent), [board.key], '', 'My work', false, uid, 'answer', board), [])
  const [change] = messageBatch(family, [board.key], '', 'My work', false, uid, 'answer', board)
  assert.equal(change.collection, 'entries')
  assert.equal(change.record.fields.attachment, image.attachment)
  assert.equal(change.record.staffId, 't1')
})

test('plan readings expose only shared snapshots for the linked child', () => {
  assert.ok(readings(family, 's1').some(e => e.id === 'shared1' && e.fields.note))
  assert.equal(readings(family, 's2').some(e => e.studentId === 's1'), false)
  assert.deepEqual(readings(family, 's3'), [])
  assert.deepEqual(readings(staff, 's1'), [])
  assert.ok(readings(family).every(e => e.kind === 'shared'))
})
