import type { Ayah } from '../../packages/quran';
import type { Notebook } from './types';

export function lampPath(verses: readonly Ayah[], key: string, settings: Notebook['lanterns']) {
  const pos = verses.findIndex(a => a.key === key);
  if (pos < 0) throw new RangeError('The selected ayah must be in the active passage');
  const first = verses[pos];
  const next = verses[pos + 1];
  const canLink = !!next && next.surah === first.surah && next.ayah === first.ayah + 1;
  const pair = settings.pair && canLink;
  const items = pair ? [first, next] : [first];
  const id = pair ? key + '+' : key;
  const singleCount = Math.min(settings.target, settings.counts[key] ?? 0);
  const pairCount = Math.min(settings.target, settings.counts[key + '+'] ?? 0);
  const count = pair ? pairCount : singleCount;
  return { items, id, count, singleCount, pairCount, canLink, pair, done: count >= settings.target, pos };
}

export function updateLamp(book: Notebook, id: string, count: number): Notebook {
  const counts = { ...book.lanterns.counts };
  if (count <= 0) delete counts[id];
  else counts[id] = Math.min(book.lanterns.target, count);
  return { ...book, lanterns: { ...book.lanterns, counts } };
}

/** Repeat the pair in order. Repeating each verse individually would not teach the transition. */
export function linkQueue(sequence: readonly Ayah[], times: number) {
  if (!Number.isInteger(times) || times < 0 || times > 7) throw new RangeError('Invalid repeat count');
  const queue: Ayah[] = [];
  for (let i = 0; i < times; i++) queue.push(...sequence);
  return queue;
}

export function lastRepeat(settings: Notebook['lanterns'], count: number) {
  return settings.testLast === true && count === settings.target - 1;
}
