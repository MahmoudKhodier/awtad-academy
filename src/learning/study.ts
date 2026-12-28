import {
  getAyah, getAyahByKey, getAyahs, getJuz, getPage, getSurah, reciters, searchSurahs,
  type Ayah,
} from '../../packages/quran';
import type {
  Assignment, Game, Language, Notebook, Passage, ReadingPosition, RepeatCount,
} from './types';
import { restoreMarks } from './marks';
import { restorePractice } from './rounds';
import { freshTimer, restoreTimer } from './timer';

export const repetitions = [1, 3, 5, 7] as const;
const digits = '٠١٢٣٤٥٦٧٨٩';
const persianDigits = '۰۱۲۳۴۵۶۷۸۹';

export function numberText(value: number, lang: Language) {
  const ascii = String(value);
  return lang === 'ar' ? ascii.replace(/[0-9]/g, c => digits[Number(c)]) : ascii;
}

export function latinDigits(input: string) {
  return input.replace(/[٠-٩۰-۹]/g, c => String(Math.max(digits.indexOf(c), persianDigits.indexOf(c))));
}

export function parseNumber(input: string): number | undefined {
  const v = latinDigits(input.trim());
  return /^[0-9]{1,3}$/.test(v) ? Number(v) : undefined;
}

export function parseReference(input: string) {
  const match = latinDigits(input.trim()).match(/^([0-9]{1,3})\s*[:：]\s*([0-9]{1,3})$/);
  return match ? getAyah(+match[1], +match[2]) : undefined;
}

/** Search only this pupil's saved entries and retain their most-recent-first order. */
export function savedAyahs(keys: readonly string[], filter: string) {
  const query = filter.trim();
  const verse = parseReference(query);
  if (verse) return keys.includes(verse.key) ? [verse] : [];
  const surahs = query ? new Set(searchSurahs(query).map(s => s.id)) : undefined;
  return keys.map(k => getAyahByKey(k)).filter((a): a is Ayah => !!a && (!surahs || surahs.has(a.surah)));
}

export function validAssignment(value?: Assignment): value is Assignment {
  return !!value && Number.isInteger(value.surah) && Number.isInteger(value.from) &&
    Number.isInteger(value.to) && value.from <= value.to &&
    !!getAyah(value.surah, value.from) && !!getAyah(value.surah, value.to);
}

/** Four near-equal reading sections, distinct from a quarter of a hizb.
 * A three-ayah surah has just three nonempty selections. */
export function surahSections(id: number): Assignment[] {
  const count = getSurah(id)?.ayahCount;
  if (!count) return [];
  const parts = Math.min(4, count);
  return Array.from({ length: parts }, (_, index) => ({
    surah: id,
    from: 1 + Math.ceil(count * index / parts),
    to: Math.ceil(count * (index + 1) / parts),
  }));
}

export function assignedRange(assignment?: Assignment): Passage {
  if (validAssignment(assignment)) {
    return { kind: 'range', surah: assignment.surah, from: assignment.from, to: assignment.to };
  }
  return { kind: 'range', surah: 1, from: 1, to: getSurah(1)!.ayahCount };
}

export function passageId(p: Passage) {
  if (p.kind === 'juz') return 'j' + p.juz;
  if (p.kind === 'page') return 'p' + p.page;
  return [p.surah, p.from, p.to].join(':');
}

export function surahName(surah: number, lang: Language) {
  const s = getSurah(surah)!;
  return lang === 'ar' ? s.nameAr : s.nameEn;
}

export function ayahName(a: Ayah, lang: Language) {
  const name = surahName(a.surah, lang);
  return lang === 'ar'
    ? name + ' · الآية ' + numberText(a.ayah, lang)
    : name + ' · Ayah ' + a.ayah;
}

export function passageName(p: Passage, lang: Language) {
  if (p.kind === 'juz') return (lang === 'ar' ? 'الجزء ' : 'Juz ') + numberText(p.juz, lang);
  if (p.kind === 'page') return (lang === 'ar' ? 'صفحة ' : 'Page ') + numberText(p.page, lang);
  const surah = getSurah(p.surah)!;
  const title = lang === 'ar' ? 'سورة ' + surah.nameAr : surah.nameEn;
  if (p.from === 1 && p.to === surah.ayahCount) return title;
  if (p.from === p.to) return ayahName(getAyah(p.surah, p.from)!, lang);
  return title + (lang === 'ar'
    ? ' · من ' + numberText(p.from, lang) + ' إلى ' + numberText(p.to, lang)
    : ' · ' + p.from + '–' + p.to);
}

/** Allow the range to use the space freed by the optional 39px icon and 8px gap. */
export function passageHeading(p: Passage, lang: Language, space: number, showCover = true) {
  const name = passageName(p, lang);
  if (lang !== 'ar' || p.kind !== 'range' || space + (showCover ? 0 : 47) >= 340) return name;
  return name.replace(' · ', '\n').replace(/ (?=[٠-٩])/g, '\u00a0');
}

export function loadPassage(p: Passage): Ayah[] {
  if (p.kind === 'juz') return getJuz(p.juz);
  if (p.kind === 'page') return getPage(p.page);
  return getAyahs(p.surah, p.from, p.to);
}

export function includesAyah(p: Passage, ayah: Ayah) {
  if (p.kind === 'page') return p.page === ayah.page;
  if (p.kind === 'juz') return p.juz === ayah.juz;
  return ayah.surah === p.surah && ayah.ayah >= p.from && ayah.ayah <= p.to;
}

export function atStart(passage: Passage): ReadingPosition {
  return { passage, key: loadPassage(passage)[0].key };
}

export function atAyah(ayah: Ayah, current: Passage): ReadingPosition {
  return {
    passage: includesAyah(current, ayah) ? current : { kind: 'page', page: ayah.page },
    key: ayah.key,
  };
}

/** A page may span several surahs. A lesson can also start or end in the middle of a page. */
export function pageSlice({ passage, key }: ReadingPosition) {
  const ayah = getAyahByKey(key)!;
  return getPage(ayah.page).filter(a => includesAyah(passage, a));
}

export function adjacentPage({ passage, key }: ReadingPosition, step: -1 | 1): ReadingPosition | undefined {
  const page = getAyahByKey(key)!.page + step;
  if (page < 1 || page > 604) return;
  if (passage.kind === 'page') return atStart({ kind: 'page', page });
  const next = getPage(page).find(a => includesAyah(passage, a));
  if (next) return { passage, key: next.key };
}

export function adjacentAyah(position: ReadingPosition, step: -1 | 1) {
  const list = loadPassage(position.passage);
  const index = list.findIndex(a => a.key === position.key);
  const neighbor = list[index + step];
  if (neighbor) return { passage: position.passage, key: neighbor.key };
  if (position.passage.kind !== 'page') return;
  const other = adjacentPage(position, step);
  if (!other || step === 1) return other;
  const previous = loadPassage(other.passage);
  return { passage: other.passage, key: previous[previous.length - 1].key };
}

export function withKey(keys: readonly string[], key: string, add: boolean) {
  if (add) return keys.includes(key) ? [...keys] : [key, ...keys];
  return keys.filter(value => value !== key);
}

export function updateKeys(values: readonly string[], keys: readonly string[], add: boolean) {
  const set = new Set(keys);
  const rest = values.filter(v => !set.has(v));
  return add ? [...set, ...rest] : rest;
}

export function defaultBook(assignment?: Assignment): Notebook {
  const passage = assignedRange(assignment);
  return {
    version: 1,
    assignmentId: validAssignment(assignment) ? passageId(passage) : '',
    position: atStart(passage),
    size: 'normal',
    audio: { reciterId: reciters[0].id, repeat: 1, mode: 'passage' },
    timer: freshTimer(),
    bookmarks: [], difficult: [], mastered: [], words: [], boards: [], read: [],
    lanterns: { target: 3, pair: true, counts: {} },
  };
}

function validPassage(p: Passage | null | undefined): p is Passage {
  if (p?.kind === 'page') return Number.isInteger(p.page) && p.page >= 1 && p.page <= 604;
  if (p?.kind === 'juz') return Number.isInteger(p.juz) && p.juz >= 1 && p.juz <= 30;
  return p?.kind === 'range' && validAssignment(p);
}

function validKeys(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  return Array.from(new Set(values.map(k => getAyahByKey(k)?.key).filter((k): k is string => !!k)));
}

function validResult(latest: Notebook['latest']): latest is NonNullable<Notebook['latest']> {
  const modes: Game[] = ['missing', 'order', 'next', 'listen', 'match'];
  return !!latest && modes.includes(latest.exercise) && Number.isInteger(latest.correct) &&
    Number.isInteger(latest.total) && latest.correct >= 0 && latest.total >= latest.correct &&
    latest.total > 0 && typeof latest.first === 'string' && typeof latest.last === 'string' &&
    !!getAyahByKey(latest.first) && !!getAyahByKey(latest.last);
}

/** A plan or report chooses the opening position once. All other work belongs to the pupil. */
export function restoreBook(raw: unknown, assignment?: Assignment, openAssignment = false): Notebook {
  const fresh = defaultBook(assignment);
  if (!raw || typeof raw !== 'object') return fresh;
  const saved = raw as Partial<Notebook>;
  if (saved.version !== 1) return fresh;
  const pos = saved.position;
  const current = typeof pos?.key === 'string' ? getAyahByKey(pos.key) : undefined;
  const startAssigned = openAssignment && !!fresh.assignmentId;
  if (!startAssigned && saved.assignmentId === fresh.assignmentId && validPassage(pos?.passage) &&
      current && includesAyah(pos.passage, current)) {
    fresh.position = { passage: pos.passage, key: current.key };
  }
  const audio = saved.audio;
  if (audio?.mode === 'single') fresh.audio.mode = audio.mode;
  if (audio && repetitions.includes(audio.repeat as RepeatCount)) fresh.audio.repeat = audio.repeat;
  if (audio && reciters.some(r => r.id === audio.reciterId)) fresh.audio.reciterId = audio.reciterId;
  if (saved.size === 'large' || saved.size === 'larger') fresh.size = saved.size;
  fresh.timer = restoreTimer(saved.timer, Date.now());
  if (validResult(saved.latest)) fresh.latest = saved.latest;
  fresh.practice = restorePractice(saved.practice);
  fresh.bookmarks = validKeys(saved.bookmarks);
  fresh.difficult = validKeys(saved.difficult);
  const needsPractice = new Set(fresh.difficult);
  fresh.mastered = validKeys(saved.mastered).filter(k => !needsPractice.has(k));
  fresh.words = restoreMarks(saved.words).filter(m => m.word !== undefined);
  const lanterns = saved.lanterns;
  if (lanterns) {
    if (lanterns.target === 1 || lanterns.target === 5 || lanterns.target === 7) fresh.lanterns.target = lanterns.target;
    if (typeof lanterns.pair === 'boolean') fresh.lanterns.pair = lanterns.pair;
    if (typeof lanterns.auto === 'boolean') fresh.lanterns.auto = lanterns.auto;
    if (lanterns.testLast === true) fresh.lanterns.testLast = true;
    if (lanterns.scene === 'stars' || lanterns.scene === 'flowers' || lanterns.scene === 'palms')
      fresh.lanterns.scene = lanterns.scene;
    if (lanterns.counts && typeof lanterns.counts === 'object') {
      for (const [key, count] of Object.entries(lanterns.counts)) {
        const ref = key.endsWith('+') ? key.slice(0, -1) : key;
        if (getAyahByKey(ref)?.key === ref && Number.isInteger(count) && count >= 0 && count <= 7) {
          fresh.lanterns.counts[key] = count;
        }
      }
    }
  }
  fresh.read = validKeys(saved.read);
  fresh.boards = validKeys(saved.boards);
  return fresh;
}
