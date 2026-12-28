import assert from 'node:assert/strict';
import test from 'node:test';
import { createPlayback, quiet, type Playback, type Report } from '../playback';
import { createDocumentStore, studentKey } from '../storage';

test('a remount sees the newest queued snapshot and its failure, even when the earlier write is coalesced', async () => {
  const key = studentKey('family/a') + 'notebook';
  const store = createDocumentStore({
    getItem: async () => null,
    setItem: async () => { throw new Error('Full'); },
  });
  const events: unknown[] = [];
  const first = store.put(key, '"earlier"');
  const read = store.loadJson(key, {
    active: () => true,
    ready: value => events.push(value),
    error: error => events.push(error),
  });
  const last = store.put(key, '"latest"');
  await Promise.all([first, read, last]);
  assert.deepEqual(events, ['latest', 'write-error']);
});

test('a native retry belongs to the original child and ignores another baseline or a stale retry', async () => {
  const a = studentKey('family/a') + 'notebook', b = studentKey('family/b') + 'notebook';
  const writes: string[] = [];
  let full = true;
  const store = createDocumentStore({
    getItem: async () => null,
    setItem: async (key, value) => {
      if (full) throw new Error('Full');
      writes.push(key + '=' + value);
    },
  });
  const first = (await store.get(a)).base, second = (await store.get(b)).base;
  await store.put(a, '"a"', first);
  await store.put(b, '"b"', second);
  full = false;
  assert.equal(store.retry(b, first), undefined);
  assert.equal(await store.retry(a, first), true);
  assert.equal(store.retry(a, first), undefined);
  assert.equal((await store.get(b)).unsaved, true);
  assert.deepEqual(writes, [a + '="a"']);
});

test('a device interruption during buffering pauses the stream and a late start cannot play in the background', () => {
  let state: Playback = quiet;
  let report!: Report;
  let pauses = 0, finished = 0;
  const player = createPlayback({
    open(_url, send) { report = send; },
    pause() { pauses++; }, resume() {}, dispose() {},
  }, value => { state = value; });
  try {
    player.start([{ key: '67:1', url: 'fixture' }], 1, undefined, () => finished++);
    report('playing');
    report('buffering');
    report('paused');
    assert.equal(state.phase, 'paused');
    report('playing');
    assert.equal(pauses, 1);
    report('ended');
    assert.equal(finished, 0);
    player.resume();
    // A delayed acknowledgement of the interruption can follow the Resume tap.
    report('paused');
    report('playing');
    assert.equal(pauses, 1);
    report('ended');
    assert.equal(finished, 1);
  } finally { player.dispose(); }
});

test('a detached audio device cannot block leaving the reader or credit the abandoned queue', () => {
  let report!: Report;
  const phases: string[] = [];
  const player = createPlayback({
    open(_url, send) { report = send; },
    pause() {}, resume() {}, dispose() { throw new Error('Device disconnected'); },
  }, next => phases.push(next.phase));
  player.start([{ key: '67:1', url: 'fixture' }], 1, undefined, () => assert.fail('Abandoned'));
  report('playing');
  player.stop();
  report('ended');
  assert.deepEqual(phases, ['loading', 'playing', 'idle']);
});
