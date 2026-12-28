import { getAyah, getAyahByKey, spokenWords, type Ayah, type Question } from '../../packages/quran';
import type { LearningMark, MarkStatus, Notebook } from './types';

export { spokenWords, type Word } from '../../packages/quran';

function markKey(m: LearningMark) {
  return m.surah + ':' + m.ayah;
}

export function restoreMarks(raw: unknown): LearningMark[] {
  if (!Array.isArray(raw)) return [];
  const map = new Map<string, LearningMark>();
  for (const item of raw) {
    if (!item || (item.status !== 'mastered' && item.status !== 'practice')) continue;
    const a = getAyah(item.surah, item.ayah);
    if (!a) continue;
    if (item.word !== undefined && !spokenWords(a).some(w => w.number !== undefined && w.number === item.word)) continue;
    map.set(a.key + '-' + (item.word ?? 0), {
      surah: a.surah, ayah: a.ayah, word: item.word, status: item.status,
    });
  }
  return Array.from(map.values());
}

export function markAyah(book: Notebook, key: string, status?: MarkStatus): Notebook {
  const difficult = book.difficult.filter(k => k !== key);
  const mastered = book.mastered.filter(k => k !== key);
  if (status === 'practice') difficult.unshift(key);
  if (status === 'mastered') mastered.unshift(key);
  return { ...book, difficult, mastered };
}

export function markWord(book: Notebook, a: Ayah, word: number, status?: MarkStatus): Notebook {
  const words = book.words.filter(m => markKey(m) !== a.key || m.word !== word);
  if (status) words.push({ surah: a.surah, ayah: a.ayah, word, status });
  return { ...book, words };
}

export function rateAyah(book: Notebook, key: string, rating: 'good' | 'again'): Notebook {
  const next = markAyah(book, key, rating === 'good' ? 'mastered' : 'practice');
  if (rating === 'again') return next;
  return {
    ...next,
    words: next.words.map(m => markKey(m) === key ? { ...m, status: 'mastered' } : m),
  };
}

/** Mistakes go in the student's practice notebook, never into a teacher's assessment. */
export function rateQuestion(book: Notebook, q: Question, correct: boolean): Notebook {
  const a = getAyahByKey(q.targetKey)!;
  const status = correct ? 'mastered' : 'practice';
  if (q.mode === 'missing' && q.wordNumber) {
    return markWord(book, a, q.wordNumber, status);
  }
  if (q.mode === 'order') {
    // Only flag verses that really participated in this question.
    let result = book;
    for (let i = 0; i < q.answer.length; i++) {
      const verse = getAyah(a.surah, a.ayah + i);
      if (verse) result = markAyah(result, verse.key, status);
    }
    return result;
  }
  return markAyah(book, a.key, status);
}

export type AyahMarks = { whole?: MarkStatus; words: Map<number, MarkStatus> };
type MarkedBook = Pick<Notebook, 'difficult' | 'mastered' | 'words'>;

export function collectMarks(book: MarkedBook, teacher: readonly LearningMark[] = []) {
  const byKey = new Map<string, AyahMarks>();
  function group(key: string) {
    const marks = byKey.get(key) ?? { words: new Map<number, MarkStatus>() } as AyahMarks;
    byKey.set(key, marks);
    return marks;
  }
  for (const key of book.difficult) group(key).whole = 'practice';
  for (const key of book.mastered) group(key).whole = 'mastered';
  for (const mark of book.words) {
    if (mark.word) group(markKey(mark)).words.set(mark.word, mark.status);
  }
  // A teacher's flag stays until the teacher changes it. Keep the student's own
  // check-in separate so an update can never change an official assessment.
  for (const m of teacher) {
    const marks = group(markKey(m));
    if (m.word) marks.words.set(m.word, m.status);
    else marks.whole = m.status;
  }
  return byKey;
}

export function overallStatus(marks?: AyahMarks): MarkStatus | undefined {
  if (!marks) return undefined;
  const statuses = Array.from(marks.words.values());
  if (marks.whole === 'practice' || statuses.includes('practice')) return 'practice';
  return marks.whole ?? (statuses.includes('mastered') ? 'mastered' : undefined);
}

export function markedKeys(marks: ReadonlyMap<string, AyahMarks>, status: MarkStatus) {
  // Mastering an individual word alone is not evidence of memorising the entire ayah.
  return Array.from(marks).filter(([, group]) => overallStatus(group) === status &&
    (status === 'practice' || group.whole === 'mastered')).map(([key]) => key);
}

export function practiceWords(marks: ReadonlyMap<string, AyahMarks>) {
  const result: Record<string, number[]> = {};
  for (const [key, group] of marks) {
    const words = Array.from(group.words).filter(([, s]) => s === 'practice').map(([word]) => word);
    if (words.length > 0) result[key] = words;
  }
  return result;
}

// Repeated corrections at the same location update one item. A mark on a
// single word is deliberately distinct from a mark on the whole ayah.
export function markProgress(history: readonly { date: string; marks: readonly LearningMark[] }[]) {
  const positions = new Map<string, LearningMark & { date: string; resolved: boolean }>();
  for (const { date, marks } of history) {
    for (const mark of restoreMarks(marks)) {
      const id = markKey(mark) + '-' + (mark.word ?? 0);
      const prior = positions.get(id);
      positions.delete(id);
      positions.set(id, { ...mark, date, resolved: mark.status === 'mastered' &&
        (prior?.status === 'practice' || prior?.resolved === true) });
    }
  }
  const latest = [...positions.values()].reverse();
  const practice = latest.filter(m => m.status === 'practice');
  const mastered = latest.filter(m => m.status === 'mastered');
  return { practice, mastered, resolved: mastered.filter(m => m.resolved).length };
}

export function ownMarks(book: MarkedBook): LearningMark[] {
  const rows: LearningMark[] = [...book.words];
  for (const status of ['practice', 'mastered'] as const) {
    for (const key of status === 'practice' ? book.difficult : book.mastered) {
      const a = getAyahByKey(key);
      if (a) rows.push({ surah: a.surah, ayah: a.ayah, status });
    }
  }
  return rows;
}
