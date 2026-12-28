import test from 'node:test';
import assert from 'node:assert/strict';
import { getAyahByKey, getAyahs } from '../../../packages/quran';
import { createPlayback, quiet, type Output, type Playback, type Report } from '../playback';
import { lampPath, linkQueue, updateLamp } from '../lanterns';
import { defaultBook, restoreBook } from '../study';

function harness(timeout = 3000) {
  let disposeCount = 0;
  let paused = false;
  const reports: Report[] = [];
  const played: string[] = [];
  let state: Playback = quiet;
  const engine = createPlayback({
    open(url, report) { reports.push(report); played.push(url); paused = false; },
    pause() { paused = true; },
    resume() { paused = false; },
    dispose() { disposeCount++; },
  }, next => { state = next; }, timeout);
  return {
    engine, state: () => state, reports, played,
    paused: () => paused, disposed: () => disposeCount,
    signal: (event: Parameters<Report>[0]) => reports[reports.length - 1](event),
  };
}
const tracks = [{ key: '1:1', url: 'first' }, { key: '1:2', url: 'second' }];

test('Only the final repeat of the final ayah completes an assigned listen, including after retry', () => {
  const h = harness();
  const completions: string[] = [];
  const start = (id: string) => h.engine.start(tracks, 3, undefined, () => completions.push(id));
  h.engine.start([], 1, undefined, () => completions.push('empty'));
  start('stopped');
  h.signal('ended');
  h.engine.stop();
  h.signal('ended');
  start('replaced');
  const stale = h.reports.at(-1)!;
  start('complete');
  stale('ended');
  for (let i = 0; i < 5; i++) h.signal('ended');
  assert.equal(h.state().key, tracks[1].key);
  assert.equal(h.state().pass, 3);
  h.engine.pause();
  h.signal('ended');
  h.engine.resume();
  h.signal('error');
  assert.deepEqual(completions, []);
  h.engine.resume();
  assert.equal(h.state().pass, 3);
  h.signal('ended');
  h.signal('ended');
  assert.equal(h.state().phase, 'idle');
  assert.deepEqual(completions, ['complete']);
});

test('A final track callback that cancels the run also cancels its completion', () => {
  const h = harness();
  h.engine.start([tracks[0]], 1, () => h.engine.stop(), () => assert.fail('Cancelled'));
  h.signal('ended');
  assert.deepEqual(h.state(), quiet);
});

test('Each ayah repeats exactly the chosen number of times before advancing', () => {
  const h = harness();
  const completed: string[] = [];
  h.engine.start(tracks, 3, track => completed.push(track.key));
  for (let i = 0; i < 6; i++) {
    assert.equal(h.state().phase, 'loading');
    assert.equal(h.state().pass, (i % 3) + 1);
    h.signal('playing');
    h.signal('progress');
    assert.equal(h.state().phase, 'playing');
    h.signal('ended');
  }
  assert.deepEqual(completed, ['1:1', '1:1', '1:1', '1:2', '1:2', '1:2']);
  assert.deepEqual(h.played, ['first', 'first', 'first', 'second', 'second', 'second']);
  assert.equal(h.disposed(), 1);
  assert.equal(h.state().phase, 'idle');
});

test('Pauses, network failures and stale finish notifications cannot earn a lantern', () => {
  const h = harness();
  const completed: string[] = [];
  h.engine.start(tracks, 1, t => completed.push(t.key));
  h.engine.pause();
  assert.ok(h.paused());
  h.signal('ended');
  assert.equal(h.state().phase, 'paused');
  h.engine.resume();
  assert.equal(h.paused(), false);
  h.signal('buffering');
  h.signal('error');
  assert.equal(h.state().phase, 'error');
  assert.deepEqual(completed, []);
  h.engine.resume();
  h.reports[0]('ended');
  assert.deepEqual(completed, []);
  h.signal('ended');
  h.reports[1]('ended');
  assert.deepEqual(completed, ['1:1']);
  h.engine.stop();
  h.signal('ended');
  assert.deepEqual(completed, ['1:1']);
  assert.equal(h.state().phase, 'idle');
});

test('Changing selection invalidates the old queue, including callbacks after unmount', () => {
  const h = harness();
  h.engine.start(tracks, 7);
  h.engine.start([tracks[1]]);
  h.reports[0]('ended');
  h.reports[0]('error');
  assert.equal(h.state().key, '1:2');
  h.engine.dispose();
  h.signal('playing');
  assert.equal(h.state().phase, 'loading');
  assert.equal(h.disposed(), 1);
});

test('A stalled audio load surfaces a recoverable error and can be retried', async () => {
  const h = harness(8);
  h.engine.start([tracks[1]]);
  await new Promise(resolve => setTimeout(resolve, 35));
  assert.equal(h.state().phase, 'error');
  h.engine.resume();
  assert.equal(h.state().key, '1:2');
  h.signal('ended');
  assert.equal(h.state().phase, 'idle');
  assert.throws(() => h.engine.start(tracks, -10), RangeError);
});

test('Native output exceptions turn into visible errors instead of dropping the player', () => {
  const output: Output = {
    open() { throw new Error('device not available'); }, pause() {}, resume() {}, dispose() {},
  };
  const phases: string[] = [];
  const engine = createPlayback(output, state => phases.push(state.phase));
  engine.start(tracks);
  assert.deepEqual(phases, ['loading', 'error']);
  engine.stop();
  assert.equal(phases.at(-1), 'idle');
});

test('Linking never crosses a surah boundary or leaves the chosen passage', () => {
  const verses = getAyahs(1, 5, 7);
  const book = defaultBook();
  const settings = { ...book.lanterns, pair: true };
  const atEnd = lampPath(verses, '1:7', settings);
  assert.equal(atEnd.pair, false);
  const crossing = lampPath([...verses, getAyahByKey('2:1')!], '1:7', settings);
  assert.equal(crossing.pair, false);
  const pair = lampPath(verses, '1:5', settings);
  assert.equal(pair.id, '1:5+');
  const queue = linkQueue(pair.items, 3);
  assert.deepEqual(queue.map(a => a.key), ['1:5', '1:6', '1:5', '1:6', '1:5', '1:6']);
  assert.throws(() => linkQueue(pair.items, 100), RangeError);
  assert.throws(() => lampPath(verses, '2:1', settings), RangeError);
  const progress = updateLamp({ ...book, lanterns: settings }, pair.id, 3);
  const reloaded = restoreBook(JSON.parse(JSON.stringify(progress)));
  assert.equal(lampPath(verses, '1:5', reloaded.lanterns).done, true);
  assert.equal(lampPath(verses, '1:5', { ...reloaded.lanterns, pair: false }).count, 0);
  assert.equal(lampPath(verses, '1:6', reloaded.lanterns).count, 0);
  assert.equal(lampPath(verses, '1:5', updateLamp(reloaded, pair.id, 0).lanterns).done, false);
});

test('Only a fully completed pair is counted, including after stop and retry', () => {
  const h = harness();
  const pair = linkQueue(getAyahs(1, 1, 2), 3);
  let count = 0;
  h.engine.start(pair.map(a => ({ key: a.key, url: a.key })), 1, t => { if (t.key === '1:2') count++; });
  h.signal('ended');
  assert.equal(count, 0);
  h.signal('error');
  assert.equal(count, 0);
  h.engine.resume();
  h.signal('ended');
  assert.equal(count, 1);
  h.signal('ended');
  h.engine.stop();
  assert.equal(count, 1);
});
