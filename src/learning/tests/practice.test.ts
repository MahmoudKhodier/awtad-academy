import test from 'node:test';
import assert from 'node:assert/strict';
import { checkAnswer, getAyahByKey, getAyahs, getPage, type Question } from '../../../packages/quran';
import {
  beginRecall, canCheck, chooseOption, continueQuiz, createQuiz, exercises, gameCounts, questionIndex,
  quizQuestions, recall, restorePractice, result, retryMistakes, submitOption,
} from '../rounds';
import { collectMarks, practiceWords, rateQuestion } from '../marks';
import { beginMatch } from '../matching';
import { defaultBook } from '../study';
import type { QuizRound } from '../types';

function submit(round: QuizRound, q: Question, indices = q.answer) {
  let selected = round;
  for (const choice of indices) selected = chooseOption(selected, q, choice);
  assert.ok(canCheck(selected, q));
  return submitOption(selected, q);
}

test('Each game can be resumed, scored and completed with only Quran references in storage', () => {
  for (const exercise of exercises) {
    let practice = createQuiz(getAyahs(1), exercise, 5, 42);
    const deck = quizQuestions(practice);
    assert.equal(deck.length, 5);
    for (const [i, q] of deck.entries()) {
      assert.equal(questionIndex(practice), i);
      assert.deepEqual(quizQuestions(practice), deck);
      assert.ok(!canCheck(practice, q));
      assert.equal(submitOption(practice, q), practice);
      practice = submit(practice, q);
      assert.equal(questionIndex(practice), i);
      assert.equal(chooseOption(practice, q, 0), practice);
      if (i + 1 !== deck.length) {
        const stored = JSON.stringify(practice);
        assert.equal(stored.includes(q.explanation), false);
        const resumed = restorePractice(JSON.parse(stored));
        assert.deepEqual(resumed, practice);
        assert.deepEqual(quizQuestions(resumed as QuizRound), deck);
      }
      practice = continueQuiz(practice);
    }
    assert.deepEqual(result(practice, deck), { correct: 5, total: 5, mistakes: [], percent: 100 });
    assert.equal(restorePractice(practice), undefined);
  }
});

test('Short selections only offer possible training modes', () => {
  const single = getAyahs(2, 255, 255);
  assert.equal(quizQuestions(createQuiz(single, 'missing')).length, 1);
  for (const mode of ['order', 'next', 'listen'] as const) {
    assert.equal(quizQuestions(createQuiz(single, mode)).length, 0);
    assert.equal(quizQuestions(createQuiz([getAyahByKey('1:7')!, getAyahByKey('2:1')!], mode)).length, 0);
  }
  assert.equal(quizQuestions(createQuiz(getAyahs(2, 1, 1), 'missing')).length, 0);
});

test('Game sizes reflect the actual playable questions, including every short passage size', () => {
  const seed = 734;
  assert.deepEqual(gameCounts(getAyahs(93, 1, 4), 'missing', 5, seed),
    { available: 3, count: 3, options: [3, 5, 10] });
  for (const exercise of exercises) {
    for (const size of [1, 2, 3, 4, 5, 7, 10]) {
      const verses = getAyahs(67, 1, size + (exercise === 'missing' ? 0 : 1));
      const { available, count, options } = gameCounts(verses, exercise, 5, seed);
      assert.equal(available, size);
      assert.equal(count, Math.min(size, 5));
      assert.ok(options.includes(count) && options.includes(size));
      assert.deepEqual(options, [...new Set([3, 5, 10, size])].sort((a, b) => a - b));
      for (const choice of options.filter(v => v <= available)) {
        const chosen = gameCounts(verses, exercise, choice, seed);
        assert.equal(chosen.count, choice);
        const round = createQuiz(verses, exercise, chosen.count, seed);
        assert.equal(quizQuestions(round).length, choice);
        assert.deepEqual(restorePractice(round), round);
      }
    }
    const empty = gameCounts(getAyahs(2, 1, 1), exercise, 5, seed);
    assert.equal(empty.available, 0);
    assert.equal(empty.count, 0);
    assert.ok(empty.options.every(v => v > empty.available));
  }
  const larger = gameCounts(getAyahs(67, 1, 7), 'missing', 4, seed);
  assert.equal(larger.count, 4);
  assert.ok(larger.options.includes(4));
});

test('Memory sizes require at least two valid pairs and match shuffled boards', () => {
  // Al-Mulk 2 and 3 have the same two-word opening.
  const overlap = getAyahs(67, 1, 3);
  assert.deepEqual(gameCounts(overlap, 'match', 3, 99), { available: 2, count: 2, options: [2, 3, 4] });
  const distinct = getAyahs(67, 1, 5).filter(v => v.ayah !== 3);
  for (const size of [1, 2, 3, 4]) {
    const verses = distinct.slice(0, size);
    const { available, count, options } = gameCounts(verses, 'match', 3, 99);
    assert.equal(available, size < 2 ? 0 : size);
    assert.equal(count, Math.min(3, available));
    assert.deepEqual(options, [2, 3, 4]);
    for (const choice of options.filter(v => v <= available)) {
      assert.equal(beginMatch(verses, choice, () => 0.3)?.openings.length, choice);
    }
  }
});

test('A resumed incorrect hidden word comes from the saved choice without changing the ayah', () => {
  const round = createQuiz(getAyahs(67, 1, 5), 'missing', 3, 807);
  const q = quizQuestions(round)[0];
  const wrong = (q.answer[0] + 1) % q.options.length;
  const raw = JSON.stringify(submit(round, q, [wrong]));
  assert.ok(!raw.includes(q.options[wrong]));
  const restored = restorePractice(JSON.parse(raw));
  assert.ok(restored?.kind === 'quiz' && restored.checked);
  const current = quizQuestions(restored)[questionIndex(restored)];
  assert.equal(current.options[restored.selection[0]], q.options[wrong]);
  assert.notEqual(current.options[restored.selection[0]], current.options[current.answer[0]]);
  assert.equal(current.explanation, getAyahByKey(current.targetKey)!.text);
  assert.equal(restorePractice({ ...restored, selection: q.answer }), undefined);
});

test('Ordered selection supports undo without duplicating the same option', () => {
  let r = createQuiz(getPage(1), 'order', 1, 30);
  const q = quizQuestions(r)[0];
  r = chooseOption(r, q, 0);
  r = chooseOption(r, q, 1);
  r = chooseOption(r, q, 0);
  assert.deepEqual(r.selection, [1]);
  assert.equal(chooseOption(r, q, 100), r);
  assert.equal(chooseOption(r, q, NaN), r);
  assert.equal(canCheck(r, q), false);
});

test('Scoring wrong answers, then retrying twice preserves original prompt identity', () => {
  let r = createQuiz(getAyahs(2, 2, 24), 'next', 5, 303);
  const original = quizQuestions(r);
  for (const [idx, q] of original.entries()) {
    const wrongChoice = (q.answer[0] + 1) % q.options.length;
    r = continueQuiz(submit(r, q, idx % 2 === 0 ? q.answer : [wrongChoice]));
  }
  const score = result(r, original);
  assert.deepEqual(score, { correct: 3, total: 5, mistakes: [1, 3], percent: 60 });
  r = retryMistakes(r, score.mistakes);
  const retry = quizQuestions(r);
  assert.deepEqual(retry, [original[1], original[3]]);
  const next = quizQuestions(retryMistakes(r, [1]));
  assert.deepEqual(next, [original[3]]);
});

test('Targeted review asks for every marked spoken word, then repairs only that mark', () => {
  const b = defaultBook();
  const verse = getAyahByKey('2:255')!;
  const r = { ...createQuiz([verse], 'missing', 10, 108), wordNumbers: { '2:255': [1, 3, 4, 6, 7, 7] } };
  const questions = quizQuestions(r);
  assert.equal(questions.length, 5);
  assert.deepEqual(new Set(questions.map(q => q.wordNumber)), new Set([1, 3, 4, 6, 7]));
  const failed = questions.reduce((book, q) => rateQuestion(book, q, false), b);
  assert.equal(practiceWords(collectMarks(failed))[verse.key].length, 5);
  const fixed = rateQuestion(failed, questions[0], true);
  const remaining = practiceWords(collectMarks(fixed))[verse.key];
  assert.equal(remaining.length, 4);
  assert.ok(!remaining.includes(questions[0].wordNumber!));
  assert.ok(checkAnswer(questions[0], questions[0].answer));
  assert.deepEqual(restorePractice(r), r);
});

test('Review only rewards recalled ayahs after the learner sees the exact answer', () => {
  let practice = beginRecall(['1:2', '1:2', '1:3', '1:99']);
  assert.deepEqual(practice.pending, ['1:2', '1:3']);
  assert.equal(recall(practice, 'good'), practice);
  practice = recall({ ...practice, shown: true }, 'again');
  assert.deepEqual(practice.pending, ['1:3', '1:2']);
  assert.deepEqual(restorePractice(practice), practice);
  practice = recall({ ...practice, shown: true }, 'good');
  practice = recall({ ...practice, shown: true }, 'good');
  assert.deepEqual(practice.mastered, ['1:3', '1:2']);
  assert.deepEqual(practice.mistakes, { '1:2': 1 });
  assert.equal(practice.attempts, 3);
  assert.equal(restorePractice(practice), undefined);
});

test('Invalid restored rounds cannot award points or insert custom prompt text', () => {
  const r = createQuiz(getAyahs(1), 'order');
  for (const change of [
    { seed: '9' }, { exercise: 'unknown' }, { count: 1234 }, { keys: ['1:1', '1:1'] },
    { keys: ['1:1', '1:9'] }, { selection: [1, 1] }, { selection: [10] }, { checked: true },
    { retry: [] }, { answers: [[100]] }, { wordNumbers: { '1:1': [0] } },
  ]) assert.equal(restorePractice({ ...r, ...change }), undefined);
  assert.equal(restorePractice({ ...beginRecall(['1:1']), attempts: 2 }), undefined);
  assert.equal(restorePractice({ ...beginRecall(['1:1']), mastered: ['1:1'] }), undefined);
});
