import {
  checkAnswer, createQuestions, createReview, getAyahByKey, normalizeSearch, rateReview, spokenWordCount, spokenWords,
  type Ayah, type Question,
} from '../../packages/quran';
import type { Exercise, Game, Practice, QuizRound, RecallRound } from './types';
import type { AyahMarks } from './marks';
import { matchingKeys, restoreMatch } from './matching';

export const exercises: Exercise[] = ['missing', 'order', 'next', 'listen'];

// A saved selection is an index into a seeded deck. Never reinterpret an older
// pupil's answers with the new word and ordering rules on resume.
type SeededQuiz = QuizRound & { deckVersion?: 2 };

export function createQuiz(verses: readonly Ayah[], exercise: Exercise, count = 5, seed = Date.now()): SeededQuiz {
  return {
    kind: 'quiz', deckVersion: 2, exercise, count, seed, keys: verses.map(v => v.key),
    answers: [], selection: [], checked: false,
  };
}

/** A random blank should not have its answer printed elsewhere in the cue.
 * Explicit word marks still target the exact occurrence, including repeats. */
function hiddenPositions(verses: readonly Ayah[], seed: number) {
  const positions: Record<string, number[]> = {};
  for (const verse of verses) {
    const words = spokenWords(verse).filter(w => w.number !== undefined);
    if (words.length < 2) continue;
    const terms = words.map(w => normalizeSearch(w.text));
    const frequency = new Map<string, number>();
    for (const term of terms) frequency.set(term, (frequency.get(term) ?? 0) + 1);
    const eligible = words.filter((_, i) => frequency.get(terms[i]) === 1);
    if (!eligible.length) continue;
    const index = (Math.abs(seed % eligible.length) + verse.id) % eligible.length;
    positions[verse.key] = [eligible[index].number!];
  }
  return positions;
}

/** The same two cards can be correct in both orders around a repeated ayah.
 * Check every consecutive window in this passage, even shorter windows that
 * the generator would normally extend into a three- or four-card question. */
function orderQuestions(verses: Ayah[], count: number, seed: number) {
  const terms = verses.map(v => normalizeSearch(v.text));
  if (new Set(terms).size === terms.length) return createQuestions(verses, 'order', { count, seed });
  const signature = (items: string[]) => items.slice().sort().join('\n');
  const orders = new Map<string, string>();
  for (let i = 0; i < verses.length; i++) {
    for (let end = i + 1; end < Math.min(i + 4, verses.length); end++) {
      if (verses[end].surah !== verses[i].surah || verses[end].id !== verses[i].id + end - i) break;
      const run = terms.slice(i, end + 1);
      const key = signature(run);
      const order = run.join('\n');
      orders.set(key, !orders.has(key) || orders.get(key) === order ? order : '');
    }
  }
  const deck = createQuestions(verses, 'order', { count: verses.length, seed });
  return deck.filter(q => {
    const key = signature(q.options.map(normalizeSearch));
    if (!orders.get(key)) return false;
    orders.delete(key); // Identical runs are one question.
    return true;
  }).slice(0, count);
}

export function quizQuestions({ keys, exercise, seed, count, retry, wordNumbers, deckVersion }: SeededQuiz) {
  if (!Number.isInteger(count) || count < 1) return [];
  const verses = keys.map(k => getAyahByKey(k)).filter((v): v is Ayah => !!v);
  const targets = deckVersion === 2 && exercise === 'missing' && wordNumbers === undefined
    ? hiddenPositions(verses, seed) : wordNumbers;
  const all = deckVersion === 2 && exercise === 'order'
    ? orderQuestions(verses.sort((a, b) => a.id - b.id), count, seed)
    : createQuestions(verses, exercise === 'listen' ? 'next' : exercise, { seed, count, wordNumbers: targets });
  return retry ? retry.map(index => all[index]).filter(Boolean) : all;
}

/** Only the open passage can supply a new practice session. A one-word
 * ayah has no context for a blank, so offer it for memory review instead. */
export function passagePractice(verses: readonly Ayah[], marks: ReadonlyMap<string, AyahMarks>, count: number, seed: number) {
  const recallKeys: string[] = [];
  const targets: Ayah[] = [];
  const wordNumbers: Record<string, number[]> = {};
  let size = 0;
  for (const verse of verses) {
    const group = marks.get(verse.key);
    if (!group) continue;
    const words = spokenWords(verse).flatMap(w => w.number === undefined ? [] : [w.number]);
    const selected = words.filter(i => group.words.get(i) === 'practice');
    if (group.whole === 'practice' || (words.length === 1 && selected.length)) recallKeys.push(verse.key);
    if (words.length < 2 || !selected.length) continue;
    targets.push(verse);
    wordNumbers[verse.key] = selected;
    size += selected.length;
  }
  const quiz = size && Number.isInteger(count) && count > 0
    ? { ...createQuiz(targets, 'missing', Math.min(size, count, 10), seed), wordNumbers } : undefined;
  return { quiz, recallKeys };
}

/** Count the full playable deck, independent of the learner's preferred size.
 * The quiz starts with the same seed, so a smaller selection is an exact prefix. */
export function gameCounts(verses: readonly Ayah[], game: Game, preferred: number, seed: number) {
  const matching = game === 'match';
  const presets = matching ? [2, 3, 4] : [3, 5, 10];
  const capacity = matching ? matchingKeys(verses).length : quizQuestions(createQuiz(verses, game, 10, seed)).length;
  const available = matching && capacity < 2 ? 0 : capacity;
  const count = Math.min(preferred, available);
  // Short passages can offer exact sizes outside the presets, such as 1, 2 or 4.
  const options = [...new Set([...presets, available, count])].filter(v => v > 0).sort((a, b) => a - b);
  return { available, count, options };
}

export function chooseOption(round: QuizRound, question: Question, option: number): QuizRound {
  if (round.checked || !Number.isInteger(option) || option < 0 || option >= question.options.length) return round;
  if (question.mode !== 'order') return { ...round, selection: [option] };
  const current = round.selection;
  const next = current.includes(option) ? current.filter(v => v !== option) : [...current, option];
  return { ...round, selection: next };
}

export function canCheck(round: QuizRound, question: Question) {
  return !round.checked && round.selection.length === question.answer.length;
}

export function submitOption(round: QuizRound, question: Question): QuizRound {
  if (!canCheck(round, question)) return round;
  return { ...round, answers: [...round.answers, round.selection], checked: true };
}

export function continueQuiz(round: QuizRound): QuizRound {
  return round.checked ? { ...round, checked: false, selection: [] } : round;
}

export function questionIndex(round: QuizRound) {
  return round.answers.length - (round.checked ? 1 : 0);
}

export function result(round: QuizRound, questions: readonly Question[]) {
  const mistakes: number[] = [];
  round.answers.forEach((selection, i) => {
    if (!checkAnswer(questions[i], selection)) mistakes.push(i);
  });
  const correct = round.answers.length - mistakes.length;
  const total = questions.length;
  return { correct, mistakes, total, percent: total ? Math.round(correct * 100 / total) : 0 };
}

export function retryMistakes(round: QuizRound, mistakes: readonly number[]): QuizRound {
  return {
    ...round,
    retry: mistakes.map(i => round.retry?.[i] ?? i),
    answers: [], selection: [], checked: false,
  };
}

export function beginRecall(keys: readonly string[]): RecallRound {
  return { kind: 'recall', ...createReview(keys), shown: false };
}

export function recall(round: RecallRound, rating: 'good' | 'again'): RecallRound {
  if (!round.pending.length || !round.shown) return round;
  return { kind: 'recall', ...rateReview(round, rating), shown: false };
}

function validKeys(keys: unknown): keys is string[] {
  return Array.isArray(keys) && keys.length <= 6236 && new Set(keys).size === keys.length &&
    keys.every(k => typeof k === 'string' && getAyahByKey(k)?.key === k);
}
function validSelection(selection: unknown, options: number) {
  return Array.isArray(selection) && selection.length <= options &&
    new Set(selection).size === selection.length && selection.every(i => Number.isInteger(i) && i >= 0 && i < options);
}

/**
 * Store only a seed, references and selected indices. Neither local changes to
 * storage nor a stale session can substitute arbitrary text for Quran content.
 */
export function restorePractice(raw: unknown): Practice | undefined {
  if (!raw || typeof raw !== 'object') return;
  const r = raw as Practice;
  if (r.kind === 'match') return restoreMatch(r);
  if (r.kind === 'recall') {
    if (!validKeys(r.pending) || !validKeys(r.mastered) || !r.pending.length ||
        !validKeys([...r.pending, ...r.mastered]) || !Number.isSafeInteger(r.attempts) ||
        !r.mistakes || typeof r.mistakes !== 'object' || typeof r.shown !== 'boolean') return;
    const keys = new Set([...r.pending, ...r.mastered]);
    let attempts = r.mastered.length;
    for (const [key, amount] of Object.entries(r.mistakes)) {
      if (!keys.has(key) || !Number.isSafeInteger(amount) || amount <= 0) return;
      attempts += amount;
    }
    if (attempts !== r.attempts) return;
    return r;
  }
  if (r.kind !== 'quiz' || !validKeys(r.keys) || !r.keys.length || !exercises.includes(r.exercise) ||
      ('deckVersion' in r && r.deckVersion !== 2) ||
      !Number.isSafeInteger(r.seed) || !Number.isInteger(r.count) || r.count <= 0 || r.count > 10 ||
      (r.retry !== undefined && (!validSelection(r.retry, r.count) || !r.retry.length)) ||
      !Array.isArray(r.answers) || typeof r.checked !== 'boolean') return;
  if (r.wordNumbers !== undefined) {
    if (r.exercise !== 'missing' || !r.wordNumbers ||
        typeof r.wordNumbers !== 'object' || Array.isArray(r.wordNumbers)) return;
    const keys = new Set(r.keys);
    for (const [key, list] of Object.entries(r.wordNumbers)) {
      if (!keys.has(key) || !Array.isArray(list) || list.length > 250) return;
      const last = spokenWordCount(getAyahByKey(key)!.text);
      if (!list.every(i => Number.isInteger(i) && i >= 1 && i <= last)) return;
    }
  }
  const deck = quizQuestions(r);
  if (!deck.length || (r.retry && r.retry.length !== deck.length) ||
      r.answers.length >= deck.length || (r.checked && !r.answers.length)) return;
  if (!r.answers.every((a, i) => validSelection(a, deck[i].options.length) && a.length === deck[i].answer.length)) return;
  const current = deck[questionIndex(r)];
  if (!current || !validSelection(r.selection, current.options.length) || r.selection.length > current.answer.length) return;
  if (r.checked && r.selection.join() !== r.answers[r.answers.length - 1].join()) return;
  return r;
}
