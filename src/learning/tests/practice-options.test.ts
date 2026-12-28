import test from 'node:test';
import assert from 'node:assert/strict';
import { recitationUrl, reciters } from '../../../packages/quran';
import { lastRepeat } from '../lanterns';
import { markProgress, ownMarks } from '../marks';
import { defaultBook, restoreBook } from '../study';

test('Link practice remembers a single play per tap without changing the reader settings', () => {
  const book = defaultBook();
  assert.equal(restoreBook(book).lanterns.auto, undefined);
  for (const auto of [true, false]) {
    const saved = { ...book, lanterns: { ...book.lanterns, auto, counts: { '1:1+': 2 } } };
    const restored = restoreBook(JSON.parse(JSON.stringify(saved)));
    assert.deepEqual(restored.lanterns, saved.lanterns);
    assert.deepEqual(restored.audio, book.audio);
  }
  assert.equal(restoreBook({ ...book, lanterns: { auto: 'false' } }).lanterns.auto, undefined);
});

test('the final repeat is hidden once, including a one-repeat self-test, with safe defaults', () => {
  const base = defaultBook();
  for (const target of [1, 3, 5, 7]) for (const scene of ['flowers', 'stars', 'palms']) {
    const book = restoreBook({ ...base, lanterns: { target, scene, testLast: true } });
    assert.equal(book.lanterns.target, target);
    assert.equal(book.lanterns.scene, scene);
    assert.equal(lastRepeat(book.lanterns, target - 1), true);
    assert.equal(lastRepeat(book.lanterns, target), false);
    assert.equal(lastRepeat(book.lanterns, target - 2), false);
  }
  assert.deepEqual(restoreBook({ ...base, lanterns: { target: 6, scene: 'bad', testLast: 'no' } }).lanterns, base.lanterns);
  assert.equal(lastRepeat(base.lanterns, 2), false);
});

test('every reader option restores and produces a verse stream on the configured host', () => {
  assert.equal(reciters.length, 9);
  const urls = new Set<string>();
  for (const { id } of reciters) {
    const book = defaultBook();
    book.audio.reciterId = id;
    assert.equal(restoreBook(book).audio.reciterId, id);
    const url = recitationUrl(114, 6, id);
    assert.match(url, /^https:\/\/everyayah\.com\/data\/[\w-]+\/114006\.mp3$/);
    urls.add(url);
  }
  assert.equal(urls.size, reciters.length);
});

test('progress separates words, whole ayahs and private practice and can reopen a correction', () => {
  const word = { surah: 1, ayah: 1, word: 1, status: 'practice' as const };
  const whole = { surah: 1, ayah: 1, status: 'mastered' as const };
  const resolved = { ...word, status: 'mastered' as const };
  const history = [{ date: '2025-01-01', marks: [word, whole, { ...word, word: 999 }] },
    { date: '2025-01-08', marks: [resolved] }, { date: '2025-01-15', marks: [resolved] }];
  const stats = markProgress(history);
  assert.equal(stats.resolved, 1);
  assert.equal(stats.mastered.length, 2);
  assert.equal(stats.mastered[0].date, '2025-01-15');
  assert.equal(stats.practice.length, 0);
  const reopened = markProgress([...history, { date: '2025-02-01', marks: [word] }]);
  assert.equal(reopened.practice.length, 1);
  assert.equal(reopened.resolved, 0);
  assert.equal(reopened.mastered.length, 1);
  const book = { ...defaultBook(), difficult: ['1:2'], words: [word] };
  assert.equal(ownMarks(book).length, 2);
  assert.equal(markProgress(history).practice.length, 0);
});
