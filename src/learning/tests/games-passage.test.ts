import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createQuestions, getAyahByKey, getAyahs, normalizeSearch, spokenWords, surahs,
} from '../../../packages/quran';
import { collectMarks, rateQuestion } from '../marks';
import { beginMatch, flip, matchFragments, matchingKeys, matchScore, replayMatch, retryMatch } from '../matching';
import {
  createQuiz, gameCounts, passagePractice, quizQuestions, restorePractice, retryMistakes, submitOption,
} from '../rounds';
import { defaultBook, restoreBook } from '../study';

test('every eligible unmarked ayah keeps the original signs and has only one occurrence of its answer', () => {
  let checked = 0;
  for (const { id } of surahs) {
    const verses = getAyahs(id);
    const deck = quizQuestions(createQuiz(verses, 'missing', verses.length, 10));
    assert.equal(deck.length, verses.filter(v => spokenWords(v).some(w => w.number === 2)).length);
    for (const q of deck) {
      const verse = getAyahByKey(q.targetKey)!;
      const answer = q.options[q.answer[0]];
      assert.equal(q.prompt.replace('…', answer), verse.text, verse.key);
      assert.equal(spokenWords(verse).find(w => w.number === q.wordNumber)?.text, answer);
      assert.ok(!q.prompt.split(' ').map(normalizeSearch).includes(normalizeSearch(answer)), verse.key);
      checked++;
    }
  }
  assert.equal(checked, 6208);
});

test('marked words keep both occurrences across stop signs, scoped by passage, pupil and current teacher marks', () => {
  const assignment = { surah: 2, from: 254, to: 256 };
  const verses = getAyahs(2, 254, 256);
  const book = defaultBook(assignment);
  book.difficult = ['2:254', '2:257', '67:1'];
  book.words = [16, 43, 45].map(word => ({ surah: 2, ayah: 255, word, status: 'practice' }));
  book.words.push({ surah: 2, ayah: 257, word: 1, status: 'practice' });
  const teacher = [
    { surah: 67, ayah: 3, word: 2, status: 'practice' },
    { surah: 2, ayah: 254, status: 'mastered' },
    { surah: 2, ayah: 256, status: 'practice' },
    { surah: 2, ayah: 255, word: 45, status: 'mastered' },
  ] as const;
  const original = JSON.stringify({ book, teacher });
  const { quiz, recallKeys } = passagePractice(verses, collectMarks(book, teacher), 5, 82);
  assert.deepEqual(recallKeys, ['2:256']);
  assert.deepEqual(quiz?.keys, ['2:255']);
  assert.deepEqual(quiz?.wordNumbers, { '2:255': [16, 43] });
  assert.equal(quiz?.count, 2);
  assert.ok(quiz);
  const deck = quizQuestions(quiz);
  const words = spokenWords(verses[1]);
  assert.equal(normalizeSearch(words.find(w => w.number === 16)!.text), normalizeSearch(words.find(w => w.number === 43)!.text));
  assert.deepEqual(new Set(deck.map(q => q.wordNumber)), new Set([16, 43]));
  for (const q of deck) {
    assert.equal(q.prompt, words.map(w => w.number === q.wordNumber ? '…' : w.text).join(' '));
    assert.equal(q.prompt.replace('…', q.options[q.answer[0]]), verses[1].text);
  }
  const retry = retryMistakes(quiz, [1]);
  const resumed = restoreBook({ ...book, practice: retry }, { surah: 67, from: 1, to: 4 }, true);
  assert.ok(resumed.practice?.kind === 'quiz');
  assert.deepEqual(quizQuestions(resumed.practice), [deck[1]]);
  const fixed = rateQuestion(book, deck[1], true);
  const remaining = passagePractice(verses, collectMarks(fixed, teacher), 5, 82);
  assert.deepEqual(remaining.quiz?.wordNumbers, { '2:255': [deck[0].wordNumber] });
  assert.equal(JSON.stringify({ book, teacher }), original);
  assert.deepEqual(passagePractice(verses, collectMarks(defaultBook(assignment)), 5, 82),
    { quiz: undefined, recallKeys: [] });
});

test('one-word marks can be recited without borrowing a blank from a different lesson', () => {
  const marks = collectMarks(defaultBook(), [
    { surah: 2, ayah: 1, word: 1, status: 'practice' },
    { surah: 2, ayah: 2, word: 1, status: 'practice' },
  ]);
  const verses = getAyahs(2, 1, 1);
  assert.deepEqual(passagePractice(verses, marks, 3, 42), { recallKeys: ['2:1'], quiz: undefined });
  assert.equal(gameCounts(verses, 'missing', 3, 42).available, 0);
});

test('ordering skips competing valid sequences and fills the selected size from unambiguous runs', () => {
  for (const [surah, first] of [[55, 16], [109, 3]]) {
    const verses = getAyahs(surah, first, first + 2);
    assert.equal(gameCounts(verses, 'order', 5, 123).available, 0);
    assert.equal(gameCounts(verses, 'next', 5, 123).available, 2);
    // Only one of the two transitions lies inside this smaller assignment.
    assert.equal(gameCounts(verses.slice(0, 2), 'order', 5, 123).available, 1);
  }
  for (const surah of [18, 26, 55, 77, 84, 109]) {
    const verses = getAyahs(surah);
    const terms = verses.map(v => normalizeSearch(v.text));
    const deck = quizQuestions(createQuiz(verses, 'order', verses.length, 91));
    assert.ok(deck.length > 0);
    const { count } = gameCounts(verses, 'order', 10, 91);
    assert.deepEqual(quizQuestions(createQuiz(verses, 'order', count, 91)), deck.slice(0, count));
    const seen = new Set<string>();
    for (const q of deck) {
      const answer = q.answer.map(i => normalizeSearch(q.options[i]));
      const choices = new Set(answer);
      assert.ok(!seen.has(answer.join('|')));
      seen.add(answer.join('|'));
      for (let i = 0; i + answer.length <= terms.length; i++) {
        const run = terms.slice(i, i + answer.length);
        if (new Set(run).size === choices.size && run.every(w => choices.has(w))) assert.deepEqual(run, answer, q.id);
      }
    }
  }
});

test('a saved quiz keeps its original blank and answer indices after a deck upgrade', () => {
  const verses = getAyahs(2, 254, 256);
  for (const exercise of ['missing', 'order'] as const) {
    const { deckVersion, ...legacy } = createQuiz(verses, exercise, 3, 10);
    assert.equal(deckVersion, 2);
    const expected = createQuestions(verses, exercise, { count: 3, seed: 10 });
    const q = expected[0];
    const checked = submitOption({ ...legacy, selection: q.answer }, q);
    const saved = restorePractice(JSON.parse(JSON.stringify(checked)));
    assert.ok(saved?.kind === 'quiz');
    assert.deepEqual(quizQuestions(saved), expected);
    assert.equal(restorePractice({ ...checked, deckVersion: 100 }), undefined);
  }
  const short = createQuiz(getAyahs(2, 1, 3), 'missing', 5, 82);
  assert.equal(restorePractice({ ...short, retry: [0, 4] }), undefined);
  assert.equal(restorePractice({ ...short, wordNumbers: { '2:2': [1, 8] } }), undefined);
  assert.deepEqual(quizQuestions(createQuiz(getAyahs(55), 'order', -1, 82)), []);
});

test('short endings and openings cannot be crossed to form another valid in-passage reading', () => {
  for (const [surah, first] of [[114, 1], [101, 2], [74, 21], [18, 84]]) {
    const verses = getAyahs(surah, first, first + 1);
    assert.equal(gameCounts(verses, 'match', 2, 42).available, 0);
    assert.equal(beginMatch(verses, 2), undefined);
  }
  for (const { id } of surahs) {
    const verses = getAyahs(id);
    const terms = verses.map(v => normalizeSearch(v.text));
    const keys = matchingKeys(verses);
    for (const head of keys) for (const tail of keys) {
      const start = normalizeSearch(matchFragments(getAyahByKey(head)!)!.openings);
      const end = normalizeSearch(matchFragments(getAyahByKey(tail)!)!.endings);
      const fits = terms.some(text => text.startsWith(start + ' ') && text.endsWith(' ' + end)
        && text.length >= start.length + end.length + 1);
      assert.equal(fits, head === tail, head + ' / ' + tail);
    }
  }
});

test('a valid shorter ending on a legacy board offers a hint without losing progress or counting a miss', () => {
  const keys = ['114:1', '114:2', '114:4'];
  const older = restorePractice({ kind: 'match', openings: keys, endings: keys, matched: ['114:4'], attempts: 1 });
  assert.ok(older?.kind === 'match');
  for (const side of ['openings', 'endings'] as const) {
    const other = side === 'openings' ? 'endings' : 'openings';
    const first = side === 'openings' ? keys[0] : keys[1];
    const second = side === 'openings' ? keys[1] : keys[0];
    const hinted = flip(flip(older, side, first), other, second);
    assert.equal(hinted.alternative, second);
    assert.equal(hinted.miss, undefined);
    assert.equal(hinted.missed, undefined);
    assert.deepEqual(matchScore(hinted), { correct: 1, total: 1, percent: 100 });
    assert.deepEqual(restorePractice(JSON.parse(JSON.stringify(hinted))), hinted);
    assert.equal(restorePractice({ ...hinted, alternative: '114:4' }), undefined);
    const solved = flip(hinted, other, first);
    assert.equal(solved.alternative, undefined);
    assert.deepEqual(solved.matched, ['114:4', first]);
    assert.equal(solved.attempts, 2);
  }
});

test('missed pairs survive pause and replay with fresh counters, without widening a sparse selection', () => {
  const verses = [1, 4, 5, 7].map(i => getAyahByKey('67:' + i)!);
  const start = beginMatch(verses, 4, () => 0.7)!;
  const [a, b, c, d] = start.openings;
  let round = flip(flip(start, 'endings', a), 'openings', c);
  assert.deepEqual(round.missed, [a, c]);
  assert.equal(replayMatch(round, 'missed'), undefined);
  for (const missed of [[a], [a, a], [a, '67:3'], [b, c], [a, c, d], {}, null]) {
    assert.equal(restorePractice({ ...round, missed }), undefined);
  }
  const saved = restorePractice(JSON.parse(JSON.stringify(round)));
  assert.ok(saved?.kind === 'match');
  round = flip(retryMatch(saved), 'openings', c);
  assert.deepEqual(round.missed, [a, c]);
  round = flip(retryMatch(round), 'openings', a);
  for (const key of [b, c, d]) round = flip(flip(round, 'openings', key), 'endings', key);
  assert.deepEqual(matchScore(round), { correct: 4, total: 6, percent: 67 });
  for (const which of ['all', 'missed'] as const) {
    const replay = replayMatch(round, which, () => 0.4)!;
    assert.deepEqual(new Set(replay.openings), new Set(which === 'all' ? start.openings : [a, c]));
    assert.deepEqual(matchScore(replay), { correct: 0, total: 0, percent: 0 });
    assert.equal(replay.missed, undefined);
    assert.deepEqual(restorePractice(replay), replay);
  }
});
