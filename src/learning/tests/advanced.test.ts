import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getAyahByKey, getAyahs, getJuz, getTafsir, normalizeSearch, spokenWordCount, surahs,
} from '../../../packages/quran';
import { beginMatch, flip, matchFragments, matchingKeys, matchScore, retryMatch } from '../matching';
import { collectMarks, markedKeys, markWord } from '../marks';
import { restorePractice } from '../rounds';
import { createDocumentStore } from '../storage';
import { defaultBook, numberText, restoreBook, surahSections } from '../study';
import {
  clockText, freshTimer, maxTimerSeconds, pauseTimer, remainingTime, restoreTimer,
  startTimer, timerDurations, timerPhase, validDuration,
} from '../timer';

test('Quick quarters are contiguous and balanced for all 114 surahs, including the three with only three ayahs', () => {
  assert.deepEqual(surahSections(0), []);
  for (const surah of surahs) {
    const sections = surahSections(surah.id);
    assert.equal(sections.length, Math.min(surah.ayahCount, 4));
    const numbers = sections.flatMap(section => getAyahs(section.surah, section.from, section.to).map(a => a.id));
    assert.deepEqual(numbers, getAyahs(surah.id).map(a => a.id));
    const lengths = sections.map(s => s.to - s.from + 1);
    assert.ok(Math.max(...lengths) - Math.min(...lengths) <= 1);
    assert.ok(lengths.every(v => v >= 1));
  }
  for (const juz of [28, 29, 30]) {
    const a = getJuz(juz)[0];
    assert.equal(a.ayah, 1);
    assert.equal(a.surah, [58, 67, 78][juz - 28]);
  }
});

test('The six durations support precise pause, resume and expiry at the actual deadline', () => {
  assert.deepEqual(timerDurations, [30, 60, 120, 180, 300, 600]);
  for (const seconds of [...timerDurations, 1, 173, maxTimerSeconds]) {
    const fresh = freshTimer(seconds);
    const running = startTimer(fresh, 1000);
    const paused = pauseTimer(running, 1420);
    assert.equal(timerPhase(fresh, 1000), 'ready');
    assert.equal(timerPhase(running, 1000), 'running');
    assert.equal(timerPhase(paused, 1980), 'paused');
    assert.equal(remainingTime(paused, 999999), 1000 * seconds - 420);
    const resumed = startTimer(paused, 5000);
    const end = 5000 + 1000 * seconds - 420;
    assert.equal(resumed.endAt, end);
    assert.equal(remainingTime(resumed, end - 1), 1);
    assert.equal(timerPhase(resumed, end), 'done');
    assert.equal(remainingTime(resumed, end + 4000), 0);
    assert.equal(startTimer(resumed, end + 1).remainingMs, fresh.remainingMs);
    assert.deepEqual(pauseTimer(paused, 1200), paused);
    assert.deepEqual(startTimer(running, 1300), running);
  }
  assert.equal(clockText(59_999, String), '01:00');
  assert.equal(clockText(1, String), '00:01');
  assert.equal(clockText(0, String), '00:00');
  assert.equal(clockText(65_000, v => numberText(v, 'ar')), '٠١:٠٥');
});

test('A countdown survives reload and suspended tabs without writing to disk every second', () => {
  const start = 100000;
  const active = startTimer(freshTimer(120), start);
  const encoded = JSON.stringify(active);
  const loaded = restoreTimer(JSON.parse(encoded), start + 21000);
  assert.equal(loaded.endAt, active.endAt);
  assert.equal(remainingTime(loaded, start + 30_000), 90_000);
  assert.equal(timerPhase(restoreTimer(active, active.endAt! + 2000), active.endAt! + 2000), 'done');
  const paused = pauseTimer(active, start + 12_000);
  assert.deepEqual(restoreTimer(paused, start + 200_000), paused);
  const reversed = restoreTimer(active, start - 12_000);
  assert.equal(remainingTime(reversed, start - 12_000), 120_000);
  assert.deepEqual(restoreBook({ version: 1 }).timer, freshTimer());
  for (const duration of [NaN, Infinity, 3.1, -1, 0, maxTimerSeconds + 1]) {
    assert.ok(!validDuration(duration));
    assert.throws(() => freshTimer(duration));
    assert.deepEqual(restoreTimer({ ...active, duration }, start), freshTimer());
  }
  for (const key of [{ endAt: -2 }, { endAt: '123' }, { remainingMs: -1 }, { remainingMs: 120001 }]) {
    assert.deepEqual(restoreTimer({ ...active, ...key }, start), freshTimer());
  }
});

test('Ayah cards quote non-overlapping original excerpts, with every verse linked to its exact commentary', () => {
  let total = 0;
  for (const s of surahs) {
    for (const a of getAyahs(s.id)) {
      const parts = matchFragments(a);
      if (!parts) assert.ok(spokenWordCount(a.text) < 2);
      else {
        assert.ok(a.text.startsWith(parts.openings) && a.text.endsWith(parts.endings), a.key);
        assert.ok(parts.openings.length + parts.endings.length < a.text.length, a.key);
        assert.ok(spokenWordCount(parts.openings) > 0 && spokenWordCount(parts.endings) > 0);
      }
      const entry = getTafsir(s.id, a.ayah, 'ar');
      assert.equal(entry?.key, a.key);
      assert.ok(entry?.text.trim());
      assert.ok(entry.url.endsWith('/' + s.id + '/' + a.ayah));
      assert.ok(entry.version && entry.sourceAr && entry.sourceEn);
      total++;
    }
  }
  assert.equal(total, 6236);
});

test('Memory games never reuse audibly identical starts or endings and always select the requested available size', () => {
  assert.equal(beginMatch(getAyahs(2, 1, 1)), undefined);
  assert.equal(beginMatch(getAyahs(1), 1), undefined);
  assert.equal(beginMatch(getAyahs(1), 8), undefined);
  const repeated = ['55:13', '55:16', '55:18', '55:21'].map(key => getAyahByKey(key)!);
  assert.equal(beginMatch(repeated, 4), undefined);
  for (const s of surahs) {
    const verses = getAyahs(s.id);
    const available = matchingKeys(verses, 4).length;
    const validPairs = new Set(verses.flatMap(verse => {
      const f = matchFragments(verse);
      return f ? [normalizeSearch(f.openings) + '|' + normalizeSearch(f.endings)] : [];
    }));
    for (const count of [2, 3, 4]) {
      const board = beginMatch(verses, count, () => 0.72);
      if (available < 2) { assert.equal(board, undefined); continue; }
      assert.ok(board);
      assert.equal(board.openings.length, Math.min(available, count));
      assert.deepEqual(new Set(board.openings), new Set(board.endings));
      for (const side of ['openings', 'endings'] as const) {
        const excerpts: string[] = board[side].map(key => normalizeSearch(matchFragments(getAyahByKey(key)!)![side]));
        assert.equal(new Set(excerpts).size, board.openings.length);
      }
      for (const head of board.openings) {
        for (const tail of board.endings) {
          const opening = normalizeSearch(matchFragments(getAyahByKey(head)!)!.openings);
          const ending = normalizeSearch(matchFragments(getAyahByKey(tail)!)!.endings);
          assert.equal(validPairs.has(opening + '|' + ending), head === tail);
        }
      }
      assert.deepEqual(restorePractice(JSON.parse(JSON.stringify(board))), board);
    }
  }
});

test('A match round handles either column first, a miss, pause, restoration and exact grading', () => {
  const round = beginMatch(getAyahs(67, 1, 7), 3, () => 0.34)!;
  const [a, b, c] = round.openings;
  assert.equal(flip(round, 'openings', '1:1'), round);
  const pick = flip(round, 'endings', b);
  assert.deepEqual(pick.flipped, { side: 'endings', key: b });
  assert.equal(flip(pick, 'endings', b).flipped, undefined);
  const missed = flip(pick, 'openings', a);
  assert.deepEqual(missed.miss, { openings: a, endings: b, firstSide: 'endings' });
  assert.equal(flip(missed, 'endings', a), missed);
  assert.equal(missed.attempts, 1);
  const restored = restorePractice(JSON.parse(JSON.stringify(missed)));
  assert.deepEqual(restored, JSON.parse(JSON.stringify(missed)));
  assert.ok(restored?.kind === 'match' && restored.miss && !restored.flipped);
  let replay = flip(retryMatch(restored), 'endings', c);
  replay = flip(replay, 'openings', c);
  assert.deepEqual(replay.matched, [c]);
  assert.equal(flip(replay, 'endings', c), replay);
  for (const key of [a, b]) replay = flip(flip(replay, 'openings', key), 'endings', key);
  assert.deepEqual(matchScore(replay), { correct: 3, total: 4, percent: 75 });
  assert.equal(restorePractice(replay), undefined);
  const b2 = restoreBook({ version: 1, latest: { exercise: 'match', first: a, last: c, correct: 3, total: 4 } });
  assert.equal(b2.latest?.exercise, 'match');
});

test('Retry keeps the first card after a saved mismatch in either direction, including older boards', () => {
  const round = beginMatch(getAyahs(67, 1, 7), 3, () => 0.34)!;
  const [a, b, c] = round.openings;
  const started = flip(flip(round, 'openings', c), 'endings', c);
  assert.equal(retryMatch(started), started);
  for (const first of ['openings', 'endings'] as const) {
    const second = first === 'openings' ? 'endings' : 'openings';
    const failed = flip(flip(started, first, a), second, b);
    const saved = restorePractice(JSON.parse(JSON.stringify(failed)));
    assert.ok(saved?.kind === 'match');
    const retry = retryMatch(saved);
    assert.deepEqual(retry.flipped, { side: first, key: a });
    assert.equal(retry.miss, undefined);
    assert.equal(retry.attempts, 2);
    assert.deepEqual(retry.matched, [c]);
    assert.deepEqual(restorePractice(retry), retry);
    const fixed = flip(retry, second, a);
    assert.deepEqual(fixed.matched, [c, a]);
    assert.equal(fixed.attempts, 3);
  }
  const legacy = restorePractice({ ...round, attempts: 1, miss: { openings: a, endings: b } });
  assert.ok(legacy?.kind === 'match');
  assert.deepEqual(retryMatch(legacy).flipped, { side: 'openings', key: a });
});

test('Malformed memory rounds cannot generate arbitrary text, false matches or out-of-passage cards', () => {
  const active = beginMatch(getAyahs(1), 3)!;
  const [a, b] = active.openings;
  for (const change of [
    { openings: [a, a, b] }, { endings: [a, b, '2:255'] }, { attempts: -1 },
    { matched: [a] }, { attempts: 2, matched: [a, a] }, { flipped: { side: 'other', key: a } },
    { flipped: { side: 'openings', key: '2:255' } }, { attempts: 2, miss: { openings: a, endings: a } },
    { attempts: 2, miss: { openings: a, endings: b }, matched: [a] },
    { attempts: 2, miss: { openings: a, endings: b, firstSide: 'other' } },
    { attempts: 2, miss: { openings: a, endings: b, firstSide: null } },
    { matched: null }, { miss: 1 }, { flipped: null },
  ]) assert.equal(restorePractice({ ...active, ...change }), undefined);
});

test('A memorised word alone does not add the whole ayah to mastered verses', () => {
  const book = markWord(defaultBook(), getAyahByKey('1:2')!, 1, 'mastered');
  assert.deepEqual(markedKeys(collectMarks(book), 'mastered'), []);
});

test('A read that returns after a completed save cannot roll back the newer notebook', async () => {
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  let stored = 'start';
  const docs = createDocumentStore({
    getItem: async key => {
      const captured = stored;
      await waiting;
      if (key === 'error') throw new Error('read failed');
      return captured;
    },
    setItem: async (_key, value) => { stored = value; },
  });
  const stale = docs.get('reader');
  const same = docs.get('reader');
  const error = docs.get('error');
  await docs.put('error', 'recovered');
  await docs.put('reader', 'new');
  await docs.put('reader', 'latest');
  release();
  assert.equal((await stale).value, 'latest');
  assert.equal((await same).value, 'latest');
  assert.equal((await error).value, 'recovered');
  await assert.rejects(docs.get('error'), /read failed/);
  stored = 'changed later';
  assert.equal((await docs.get('reader')).value, 'changed later');
});
