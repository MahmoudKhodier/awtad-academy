import { getAyahByKey, normalizeSearch, spokenWords, type Ayah } from '../../packages/quran';
import type { MatchRound, MatchSide } from './types';

type Fragments = { openings: string; endings: string };
type Candidate = Fragments & { key: string };
export type MemoryRound = MatchRound & {
  /** Both ayahs involved in a mismatch, once each. Older boards omit this. */
  missed?: string[];
  /** An ambiguous second card on an older board. No attempt was charged. */
  alternative?: string;
};

/** Keep leading, trailing and standalone marks exactly as in the source.
 * The cards are separate excerpts, never joined into a reconstructed verse. */
export function matchFragments(ayah: Ayah): Fragments | undefined {
  const tokens = spokenWords(ayah);
  const words = tokens.flatMap((word, i) => word.number ? [i] : []);
  if (words.length < 2) return;
  const head = Math.min(2, Math.ceil(words.length / 2));
  const tail = Math.min(2, Math.floor(words.length / 2));
  return {
    openings: tokens.slice(0, words[head]).map(w => w.text).join(' '),
    endings: tokens.slice(words[words.length - tail]).map(w => w.text).join(' '),
  };
}

function shuffle<T>(values: readonly T[], random: () => number) {
  const result = values.slice();
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

/** No two cards in one column are alike even without vowels. More importantly,
 * a wrong combination must not be another valid ayah in this passage. Look for
 * up to four distinct pairs, rejecting both duplicate and crossed readings. */
export function matchingKeys(verses: readonly Ayah[], limit = 4) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 4) return [];
  const alternatives = new Map<string, Set<string>>();
  const seen = new Set<string>();
  const candidates: Candidate[] = [];
  for (const { key } of verses) {
    const verse = getAyahByKey(key);
    if (!verse) continue;
    const parts = matchFragments(verse);
    if (!parts) continue;
    const openings = normalizeSearch(parts.openings);
    const endings = normalizeSearch(parts.endings);
    const pair = openings + '|' + endings;
    if (!seen.has(pair)) {
      seen.add(pair);
      candidates.push({ key: verse.key, openings, endings });
    }
    // A one-word ending from a short ayah can also end a longer ayah,
    // even if its card shows two words. Check all non-overlapping lengths.
    const words = normalizeSearch(verse.text).split(' ');
    for (let head = 1; head <= 2 && head < words.length; head++) {
      const start = words.slice(0, head).join(' ');
      const ends = alternatives.get(start) ?? new Set<string>();
      for (let tail = 1; tail <= 2 && head + tail <= words.length; tail++) {
        ends.add(words.slice(-tail).join(' '));
      }
      alternatives.set(start, ends);
    }
  }
  const chosen: Candidate[] = [];
  let best: string[] = [];
  function consider(from: number) {
    if (chosen.length > best.length) best = chosen.map(c => c.key);
    for (let i = from; i < candidates.length; i++) {
      if (best.length === limit || chosen.length + candidates.length - i <= best.length) return;
      const item = candidates[i];
      if (chosen.some(c => alternatives.get(item.openings)!.has(c.endings) ||
        alternatives.get(c.openings)!.has(item.endings))) continue;
      chosen.push(item);
      consider(i + 1);
      chosen.pop();
    }
  }
  consider(0);
  return best;
}

export function beginMatch(verses: readonly Ayah[], count = 3, random = Math.random): MemoryRound | undefined {
  if (!Number.isInteger(count) || count < 2 || count > 4) return;
  const openings = matchingKeys(shuffle(verses, random), count);
  if (openings.length < 2) return;
  return { kind: 'match', openings, endings: shuffle(openings, random), matched: [], attempts: 0 };
}

// Older boards could mix one- and two-word fragments that also fit another
// ayah. Keep the original choice and offer help without charging an attempt.
function alsoFits(keys: readonly string[], opening: string, ending: string) {
  const start = normalizeSearch(matchFragments(getAyahByKey(opening)!)!.openings);
  const end = normalizeSearch(matchFragments(getAyahByKey(ending)!)!.endings);
  return keys.some(key => {
    const text = normalizeSearch(getAyahByKey(key)!.text);
    return text.startsWith(start + ' ') && text.endsWith(' ' + end) && text.length >= start.length + end.length + 1;
  });
}

export function flip(round: MemoryRound, side: MatchSide, key: string): MemoryRound {
  if (round.miss || !round[side].includes(key) || round.matched.includes(key)) return round;
  const { alternative: _alternative, ...board } = round;
  const first = round.flipped;
  if (!first || first.side === side) {
    return { ...board, flipped: first?.key === key ? undefined : { side, key } };
  }
  const attempts = round.attempts + 1;
  if (first.key === key) {
    return { ...board, flipped: undefined, attempts, matched: [...round.matched, key] };
  }
  const openings = side === 'openings' ? key : first.key;
  const endings = side === 'endings' ? key : first.key;
  if (alsoFits(round.openings, openings, endings)) return { ...board, alternative: key };
  return {
    ...board, attempts, flipped: undefined,
    missed: [...new Set([...(round.missed ?? []), first.key, key])],
    miss: { firstSide: first.side, openings, endings },
  };
}

export function retryMatch(round: MemoryRound): MemoryRound {
  const { miss } = round;
  if (!miss) return round;
  // Older saves only told the learner which ending to find for the opening.
  const side = miss.firstSide ?? 'openings';
  return {
    ...round, miss: undefined, flipped: { side, key: miss[side] },
    missed: round.missed ?? [miss.openings, miss.endings],
  };
}

/** Reuse the exact references on the completed board, even after navigating
 * to another passage. An interval from the first to the last would add ayahs. */
export function replayMatch(round: MemoryRound, which: 'all' | 'missed', random = Math.random): MemoryRound | undefined {
  if (round.matched.length !== round.openings.length) return;
  const keys = round.openings.filter(key => which === 'all' || round.missed?.includes(key));
  if (keys.length < 2) return;
  return { kind: 'match', openings: shuffle(keys, random), endings: shuffle(keys, random), matched: [], attempts: 0 };
}

export function matchScore(round: MatchRound) {
  const correct = round.matched.length;
  const total = round.attempts;
  return { correct, total, percent: total === 0 ? 0 : Math.round(correct * 100 / total) };
}

/** Accept only a consistent, unfinished board. Its content always comes from Quran keys. */
export function restoreMatch(round: MemoryRound): MemoryRound | undefined {
  const { openings, endings, matched, attempts, flipped, miss, missed } = round;
  if (!Array.isArray(openings) || openings.length < 2 || openings.length > 4 ||
    !Array.isArray(endings) || endings.length !== openings.length ||
    !Array.isArray(matched) || matched.length >= openings.length ||
    !Number.isSafeInteger(attempts) || attempts < matched.length + (miss ? 1 : 0)) return;
  for (const group of [openings, endings, matched]) {
    if (new Set(group).size !== group.length || !group.every(key => openings.includes(key))) return;
  }
  if (missed !== undefined && (!Array.isArray(missed) || missed.length < 2 ||
    missed.length > 2 * (attempts - matched.length) || new Set(missed).size !== missed.length ||
    !missed.every(key => openings.includes(key)) ||
    (miss && (!missed.includes(miss.openings) || !missed.includes(miss.endings))))) return;
  // A paused board still needs distinct cards in each column. Mixed-length
  // alternatives on a legacy board are handled by alsoFits when it is played.
  const heads = new Set<string>();
  const tails = new Set<string>();
  for (const key of openings) {
    const verse = getAyahByKey(key);
    if (!verse || verse.key !== key) return;
    const parts = matchFragments(verse);
    if (!parts) return;
    heads.add(normalizeSearch(parts.openings));
    tails.add(normalizeSearch(parts.endings));
  }
  if (heads.size !== openings.length || tails.size !== openings.length) return;
  const free = (key: string) => openings.includes(key) && !matched.includes(key);
  if (flipped !== undefined && (!flipped || (flipped.side !== 'openings' && flipped.side !== 'endings') ||
    !free(flipped.key))) return;
  const other = round.alternative;
  if (other !== undefined && (!flipped || !free(other) || other === flipped.key ||
    !(flipped.side === 'openings' ? alsoFits(openings, flipped.key, other) : alsoFits(openings, other, flipped.key)))) return;
  if (miss !== undefined && (flipped || !miss || miss.openings === miss.endings ||
    (miss.firstSide !== undefined && miss.firstSide !== 'openings' && miss.firstSide !== 'endings') ||
    !free(miss.openings) || !free(miss.endings))) return;
  return round;
}
