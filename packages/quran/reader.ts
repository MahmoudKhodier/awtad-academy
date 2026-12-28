import metadata from './data/metadata.json'
import uthmani from './data/uthmani.json'

/** Display a link to this source alongside the Quran text. */
export const quranSource = Object.freeze({
  name: 'Tanzil Project',
  url: uthmani.source,
  copyright: 'Copyright (C) 2007-2026 Tanzil Project',
  version: '1.1',
  license: 'https://tanzil.net/docs/text_license',
  notice: uthmani.notice,
})

export interface Surah {
  readonly id: number
  readonly nameAr: string
  /** Transliteration, e.g. Al-Faatiha. */
  readonly nameEn: string
  /** English meaning, e.g. The Opening. */
  readonly meaning: string
  readonly ayahCount: number
  readonly revelation: 'meccan' | 'medinan'
  readonly page: number
  readonly juz: number
}

export interface Ayah {
  /** Absolute verse number in Quran order, 1–6236. */
  readonly id: number
  /** Stable key in the form surah:ayah (e.g. 2:255). */
  readonly key: string
  readonly surah: number
  readonly ayah: number
  /** Original Uthmani text. Keep separate from bismillah. */
  readonly text: string
  /** Unnumbered opening basmala, present only on ayah 1 outside surahs 1 and 9. */
  readonly bismillah?: string
  readonly page: number
  readonly juz: number
  readonly hizb: number
  /** Quarter-hizb number across the entire Quran, 1–240. */
  readonly quarter: number
  readonly sajdah: boolean
}

const starts = metadata.surahs.map(s => s.start)
const basmalas: Readonly<Record<string, string>> = uthmani.basmalas
const sajdahs = new Set(metadata.sajdahs)
const cache: Array<Ayah | undefined> = new Array(uthmani.verses.length)

// The metadata lists the first verse of each numbered section in ascending order.
function sectionAt(boundaries: number[], id: number): number {
  let lo = 0
  let hi = boundaries.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (boundaries[mid] <= id) lo = mid + 1
    else hi = mid
  }
  return lo
}

export const surahs: readonly Surah[] = Object.freeze(metadata.surahs.map(s =>
  Object.freeze({
    id: s.id,
    nameAr: s.nameAr,
    nameEn: s.nameEn,
    meaning: s.meaning,
    ayahCount: s.ayahCount,
    revelation: s.revelation as Surah['revelation'],
    page: sectionAt(metadata.pages, s.start),
    juz: sectionAt(metadata.juzs, s.start),
  }),
))

export function getSurah(id: number): Surah | undefined {
  return Number.isInteger(id) ? surahs[id - 1] : undefined
}

/** Accept Arabic-Indic and Persian digits in addition to Western digits. */
export function asciiDigits(text: string): string {
  return text.replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) & 15))
}

function materialize(id: number): Ayah {
  const cached = cache[id - 1]
  if (cached) return cached
  const surah = sectionAt(starts, id)
  const ayah = id - starts[surah - 1] + 1
  const quarter = sectionAt(metadata.quarters, id)
  const opening = ayah === 1 && basmalas[surah]
  const verse = Object.freeze({
    id,
    key: surah + ':' + ayah,
    surah,
    ayah,
    text: uthmani.verses[id - 1],
    ...(opening ? { bismillah: opening } : {}),
    page: sectionAt(metadata.pages, id),
    juz: sectionAt(metadata.juzs, id),
    hizb: Math.ceil(quarter / 4),
    quarter,
    sajdah: sajdahs.has(id),
  })
  cache[id - 1] = verse
  return verse
}

export function getAyahById(id: number): Ayah | undefined {
  if (!Number.isInteger(id) || id < 1 || id > cache.length) return undefined
  return materialize(id)
}

export function getAyah(surah: number, ayah: number): Ayah | undefined {
  const chapter = getSurah(surah)
  if (!chapter || !Number.isInteger(ayah) || ayah < 1 || ayah > chapter.ayahCount) return undefined
  return materialize(starts[surah - 1] + ayah - 1)
}

export function getAyahByKey(key: string): Ayah | undefined {
  if (typeof key !== 'string') return undefined
  const parts = /^(\d{1,3})\s*[:：]\s*(\d{1,3})$/.exec(asciiDigits(key.trim()))
  return parts ? getAyah(Number(parts[1]), Number(parts[2])) : undefined
}

function between(first: number, last: number): Ayah[] {
  const result: Ayah[] = []
  for (let id = first; id <= last; id++) result.push(materialize(id))
  return result
}

/** Inclusive. Reversed or invalid ranges are empty to avoid assigning a different lesson. */
export function getRange(fromKey: string, toKey: string): Ayah[] {
  const first = getAyahByKey(fromKey)
  const last = getAyahByKey(toKey)
  return first && last ? between(first.id, last.id) : []
}

export function getAyahs(surah: number, from = 1, to?: number): Ayah[] {
  const first = getAyah(surah, from)
  const last = getAyah(surah, to ?? getSurah(surah)?.ayahCount ?? 0)
  return first && last ? between(first.id, last.id) : []
}

function section(boundaries: number[], n: number, length = 1): Ayah[] {
  if (!Number.isInteger(n) || n < 1 || n > boundaries.length) return []
  const end = (boundaries[n - 1 + length] ?? cache.length + 1) - 1
  return between(boundaries[n - 1], end)
}

export function getPage(page: number): Ayah[] {
  return section(metadata.pages, page)
}

export function getJuz(juz: number): Ayah[] {
  return section(metadata.juzs, juz)
}

export function getQuarter(quarter: number): Ayah[] {
  return section(metadata.quarters, quarter)
}

export function getHizb(hizb: number): Ayah[] {
  if (!Number.isInteger(hizb)) return []
  return section(metadata.quarters, 4 * (hizb - 1) + 1, 4)
}
