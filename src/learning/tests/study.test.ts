import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getAyah, getAyahByKey, getAyahs, getJuz, getPage, searchAyahs, spokenWords, surahs,
} from '../../../packages/quran';
import {
  adjacentAyah, adjacentPage, assignedRange, atAyah, atStart, defaultBook, includesAyah, loadPassage,
  numberText, pageSlice, parseNumber, parseReference, passageId, passageName, restoreBook,
  savedAyahs, updateKeys, validAssignment,
} from '../study';
import {
  collectMarks, markAyah, markedKeys, markWord, overallStatus, practiceWords, rateAyah, restoreMarks,
} from '../marks';
import { lampPath, updateLamp } from '../lanterns';
import type { LearningMark, Passage, ReadingPosition } from '../types';

test('Saved filters preserve bookmark order and never open a reference outside the saved list', () => {
  const keys = ['67:4', '2:255', '67:1'];
  const found = (query: string) => savedAyahs(keys, query).map(a => a.key);
  assert.deepEqual(found(' '), keys);
  assert.deepEqual(found('الملك'), ['67:4', '67:1']);
  assert.deepEqual(found('Al-Mulk'), ['67:4', '67:1']);
  assert.deepEqual(found(' ٦٧ : ۴ '), ['67:4']);
  assert.deepEqual(found('2:255'), ['2:255']);
  assert.deepEqual(found('2:256'), []);
  assert.deepEqual(found('2:287'), []);
});

test('Assignment bounds, digit variants and direct references are unambiguous', () => {
  assert.equal(parseNumber(' ٠١٧ '), 17);
  assert.equal(parseNumber('۳۱۲'), 312);
  assert.equal(parseNumber('١e٢'), undefined);
  assert.equal(parseNumber('1.2'), undefined);
  assert.equal(parseNumber('12x'), undefined);
  assert.equal(parseNumber(''), undefined);
  assert.equal(parseReference(' ٢ : ۲۵۵ ')?.key, '2:255');
  assert.equal(parseReference('٢:٢٨٧'), undefined);
  assert.equal(searchAyahs('البقرة ٢٥٥')[0]?.key, parseReference('2:255')?.key);
  assert.equal(numberText(404, 'ar'), '٤٠٤');
  assert.equal(numberText(404, 'en'), '404');
  for (const assignment of [
    { surah: 190, from: 1, to: 3 }, { surah: 1, from: 0, to: 5 },
    { surah: 1, from: 6, to: 5 }, { surah: 1, from: 3, to: 9 }, { surah: 1, from: 1.2, to: 5 },
  ]) {
    assert.equal(validAssignment(assignment), false);
    assert.equal(defaultBook(assignment).assignmentId, '');
  }
  const selected = assignedRange({ surah: 2, from: 255, to: 255 });
  assert.equal(passageName(selected, 'ar'), 'البقرة · الآية ٢٥٥');
  assert.equal(passageName(selected, 'en').includes('255'), true);
});

test('Each chapter and each juz can be read one complete page at a time in either direction', () => {
  const passages: Passage[] = [
    ...surahs.map(s => ({ kind: 'range' as const, surah: s.id, from: 1, to: s.ayahCount })),
    ...Array.from({ length: 30 }, (_, i) => ({ kind: 'juz' as const, juz: i + 1 })),
    { kind: 'range', surah: 2, from: 4, to: 267 },
  ];
  for (const passage of passages) {
    const expected = loadPassage(passage);
    let cursor: ReadingPosition | undefined = atStart(passage);
    const seen: string[] = [];
    let last: ReadingPosition = cursor;
    while (cursor) {
      const page = pageSlice(cursor);
      assert.ok(page.length > 0, passageId(passage));
      assert.equal(page[0].key, cursor.key);
      assert.ok(page.every(v => includesAyah(passage, v)));
      seen.push(...page.map(a => a.key));
      last = cursor;
      cursor = adjacentPage(cursor, 1);
    }
    assert.deepEqual(seen, expected.map(a => a.key));
    const backward = [];
    cursor = last;
    while (cursor) {
      backward.unshift(...pageSlice(cursor).map(a => a.key));
      cursor = adjacentPage(cursor, -1);
    }
    assert.deepEqual(backward, seen);
    assert.equal(adjacentAyah(atStart(passage), -1), undefined);
    assert.equal(adjacentAyah({ passage, key: expected[expected.length - 1].key }, 1), undefined);
  }
});

test('All page boundaries preserve canonical ayah order when stepping forward or back', () => {
  for (let page = 1; page <= 604; page++) {
    const passage = { kind: 'page' as const, page };
    const all = getPage(page);
    const first = atStart(passage);
    assert.equal(first.key, all[0].key);
    const prev = adjacentAyah(first, -1);
    if (page === 1) assert.equal(prev, undefined);
    else assert.equal(getAyahByKey(prev!.key)!.id, all[0].id - 1);
    const last = all[all.length - 1];
    const next = adjacentAyah({ passage, key: last.key }, 1);
    if (page === 604) assert.equal(next, undefined);
    else assert.equal(getAyahByKey(next!.key)!.id, last.id + 1);
  }
});

test('Position restores only if the pupil still has the same assignment', () => {
  const credited = { surah: 2, from: 235, to: 260 };
  const b = defaultBook(credited);
  const another = getJuz(30)[1];
  const saved = {
    ...b,
    position: atAyah(another, b.position.passage), bookmarks: ['١:٢','1:2','2:255','1:98'],
    audio: { reciterId: 'minshawy', repeat: 3, mode: 'single' },
  };
  const same = restoreBook(saved, credited);
  assert.equal(same.position.key, another.key);
  assert.deepEqual(same.bookmarks, ['1:2', '2:255']);
  assert.deepEqual(same.audio, saved.audio);
  const changed = restoreBook(saved, { surah: 3, from: 5, to: 8 });
  assert.equal(changed.position.key, '3:5');
  assert.deepEqual(changed.bookmarks, ['1:2', '2:255']);
});

test('Invalid local state never creates a made-up Quran reference or external audio source', () => {
  const state = restoreBook({
    version: 1, assignmentId: '', position: { key: '1:2', passage: { kind: 'page', page: 608 } },
    bookmarks: [null, 13, {}, '9:9', 'https://example.org'],
    audio: { reciterId: 'https://example.org', repeat: -1, mode: null },
    mastered: ['1:1'], difficult: ['1:1'],
    words: [{ surah: 2, ayah: 257, word: -4, status: 'practice' }],
    lanterns: { counts: { '2:1+': 5, '1000:73': 5, "1:1": 42 }, target: 8 },
  });
  assert.equal(state.position.key, '1:1');
  assert.deepEqual(state.audio, defaultBook().audio);
  assert.deepEqual(state.bookmarks, ['9:9']);
  assert.deepEqual(state.mastered, []);
  assert.deepEqual(state.words, []);
  assert.deepEqual(state.lanterns, { counts: { '2:1+': 5 }, target: 3, pair: true });
  assert.deepEqual(restoreBook(null), defaultBook());
  assert.deepEqual(restoreBook('malformed'), defaultBook());
});

test('Linking starts with an eligible pair and honours both saved choices, even with no counts', () => {
  const lesson = { surah: 67, from: 1, to: 5 };
  const fresh = defaultBook(lesson);
  const verses = loadPassage(fresh.position.passage);
  const first = lampPath(verses, fresh.position.key, fresh.lanterns);
  assert.deepEqual(first.items, verses.slice(0, 2));
  assert.equal(first.id, '67:1+');
  for (const pair of [false, true]) {
    const saved = { ...fresh, lanterns: { ...fresh.lanterns, pair } };
    const restored = restoreBook(saved, lesson, true);
    assert.equal(lampPath(verses, '67:1', restored.lanterns).pair, pair);
  }
  const single = lampPath(verses.slice(0, 1), '67:1', fresh.lanterns);
  assert.equal(single.canLink, false);
  assert.equal(single.id, '67:1');
  assert.equal(lampPath(verses, '67:5', fresh.lanterns).pair, false);
  assert.equal(lampPath(verses, '67:4', fresh.lanterns).pair, true);
});

test('Each choice shows its own restored count and only the selected unit earns or loses repeats', () => {
  const verses = getAyahs(1);
  const book = restoreBook(updateLamp(updateLamp(defaultBook(), '1:1+', 2), '1:1', 1));
  const pair = lampPath(verses, '1:1', book.lanterns);
  const single = lampPath(verses, '1:1', { ...book.lanterns, pair: false });
  assert.deepEqual([pair.singleCount, pair.pairCount, pair.count], [1, 2, 2]);
  assert.deepEqual([single.singleCount, single.pairCount, single.count], [1, 2, 1]);
  const reset = updateLamp(book, single.id, 0);
  assert.deepEqual(reset.lanterns.counts, { '1:1+': 2 });
  const lower = lampPath(verses, '1:1', { ...reset.lanterns, target: 1 });
  assert.deepEqual([lower.singleCount, lower.pairCount, lower.done], [0, 1, true]);
  assert.equal(lampPath(verses, '1:1', reset.lanterns).count, 2);
  assert.equal(lampPath(verses, '1:2', book.lanterns).count, 0);
});

test('Reading a page and undoing it preserves all other read marks', () => {
  const page = getAyahs(1).map(a => a.key);
  const marked = updateKeys(['2:1', '1:2'], page, true);
  assert.equal(marked.length, 8);
  assert.deepEqual(updateKeys(marked, page, true), marked);
  assert.deepEqual(updateKeys(marked, page, false), ['2:1']);
});

test('Word-level teacher and self-review marks stay separate and never edit Quran text', () => {
  const a = getAyah(2, 255)!;
  const original = a.text;
  let b = markAyah(defaultBook(), '1:1', 'mastered');
  b = markWord(b, a, 2, 'practice');
  b = markWord(b, a, 3, 'mastered');
  const remote: LearningMark[] = [
    { surah: 2, ayah: 255, word: 2, status: 'mastered' },
    { surah: 2, ayah: 255, word: 7, status: 'practice' },
    { surah: 1, ayah: 1, status: 'practice' },
  ];
  const local = collectMarks(b);
  assert.deepEqual(practiceWords(local), { '2:255': [2] });
  assert.equal(overallStatus(local.get(a.key)), 'practice');
  assert.deepEqual(markedKeys(local, 'mastered'), ['1:1']);
  const combined = collectMarks(b, remote);
  assert.deepEqual(practiceWords(combined), { '2:255': [7] });
  assert.equal(combined.get('1:1')!.whole, 'practice');
  assert.equal(overallStatus(local.get('1:1')), 'mastered');
  const learned = rateAyah(b, '2:255', 'good');
  assert.deepEqual(markedKeys(collectMarks(learned), 'practice'), []);
  assert.equal(collectMarks(learned, remote).get(a.key)!.words.get(7), 'practice');
  assert.equal(spokenWords(a).map(w => w.text).join(' '), original);
  assert.equal(a.text, original);
});

test('Restoring word marks bounds checks every number and keeps the latest duplicate only', () => {
  const valid: LearningMark = { surah: 1, ayah: 1, word: 1, status: 'mastered' };
  const restored = restoreMarks([
    { ...valid, status: 'practice' }, { ...valid, word: 0 }, { ...valid, word: 5 },
    { ...valid, word: 0.5 }, { ...valid, status: 'invalid' }, { ...valid, ayah: 12 }, valid,
  ]);
  assert.deepEqual(restored, [valid]);
});
