import imlaei from './data/simple-clean.json'
import uthmani from './data/uthmani.json'
import {
  asciiDigits, getAyah, getAyahById, getAyahs, getJuz, getSurah, surahs,
  type Ayah, type Surah,
} from './reader'

/** For comparison only. Never display this in place of a verse. */
export function normalizeSearch(value: string): string {
  return asciiDigits(value)
    .toLowerCase()
    .replace(/ﷲ/g, 'الله')
    .replace(/[\u0610-\u061a\u0640\u064b-\u065f\u0670\u06d6-\u06ed\u08d3-\u08ff]/g, '')
    .replace(/[آأإٱ]/g, 'ا')
    .replace(/[ىی]/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ک/g, 'ك')
    .replace(/[^\u0621-\u063a\u0641-\u064aa-z0-9]+/g, ' ')
    .trim()
}

// Common spellings complement the source transliterations and English meanings.
const aliases: Record<number, string[]> = {
  1: ['أم الكتاب', 'السبع المثاني'], 2: ['Al Bakarah'], 3: ['Al Imran', 'Ali Imran'],
  9: ['براءة'], 17: ['بني إسرائيل'], 23: ["Al Mu'minun"], 24: ['Nur'],
  36: ['Yasin', 'ياسين'], 40: ['المؤمن'], 41: ['حم السجدة'],
  67: ['تبارك'], 76: ['الدهر'], 78: ['عم'], 93: ['Duha', 'Al Duha', 'Ad Duha'],
  94: ['الانشراح'], 96: ['اقرأ'], 106: ['Quraysh'], 111: ['تبت', 'اللهب'],
  112: ['قل هو الله أحد'],
}

function nameKey(text: string): string {
  const readable = text.normalize ? text.normalize('NFKD') : text
  return normalizeSearch(readable.replace(/[\u0300-\u036f]/g, ''))
    .replace(/^(?:سوره|surah?|chapter)\s+/, '')
    .replace(/\s/g, '')
    .replace(/aa+/g, 'a').replace(/oo+/g, 'u').replace(/ee+/g, 'i')
    .replace(/ah$/, 'a')
}

const names = surahs.map(s => {
  const values = [s.nameAr, s.nameEn, s.meaning, ...(aliases[s.id] ?? [])]
  // Assimilated articles (An-Naas, Ar-Rahmaan) are also commonly typed as Al-.
  if (s.nameAr.startsWith('ال') && s.nameEn.includes('-')) {
    const bare = s.nameEn.slice(s.nameEn.indexOf('-') + 1)
    values.push(s.nameAr.slice(2), bare, 'Al-' + bare)
  }
  return values.map(nameKey)
})

export function searchSurahs(query: string): Surah[] {
  // A reference like 2:1 is never chapter 21, even while the user is typing.
  if (/[：:/]|\d\D+\d/.test(asciiDigits(query))) return []
  const term = nameKey(query)
  if (!term) return query.trim() ? [] : surahs.slice()
  if (/^\d+$/.test(term)) {
    const found = getSurah(Number(term))
    return found ? [found] : []
  }
  const exact: Surah[] = []
  const prefix: Surah[] = []
  const partial: Surah[] = []
  for (const chapter of surahs) {
    const candidates = names[chapter.id - 1]
    if (candidates.includes(term)) exact.push(chapter)
    else if (candidates.some(name => name.startsWith(term))) prefix.push(chapter)
    else if (candidates.some(name => name.includes(term))) partial.push(chapter)
  }
  return [...exact, ...prefix, ...partial]
}

export interface SearchOptions {
  surah?: number
  juz?: number
  /** Default 50. */
  limit?: number
  /** Number of matching results to skip. */
  offset?: number
}

const knownVerses = new Map<string, [number, number]>([
  ['ايه الكرسي', [2, 255]], ['ayat al kursi', [2, 255]], ['ayatul kursi', [2, 255]],
  ['ايه الدين', [2, 282]], ['ايه النور', [24, 35]],
])

function reference(query: string): Ayah | undefined {
  const named = knownVerses.get(normalizeSearch(query))
  if (named) return getAyah(...named)
  const digits = asciiDigits(query.trim())
  if (!/\d$/.test(digits)) return undefined
  const parts = /^(.+?)(?:\s*[:：/]\s*|\s+)(\d{1,3})$/.exec(digits)
  if (!parts) return undefined
  const name = normalizeSearch(parts[1]).replace(/\s+(?:الايه|ايه|verse|ayah)$/, '')
  const candidates = searchSurahs(name)
  const chapter = candidates[0]
  if (!chapter || (candidates.length > 1 && !names[chapter.id - 1].includes(nameKey(name)))) {
    return undefined
  }
  return getAyah(chapter.id, Number(parts[2]))
}

// Index lazily. Searching one chapter does not normalize all 6236 verses.
// Keeping both spellings lets a reader type الصلاة or the Uthmani الصلوٰة.
const terms = new Array<string>(uthmani.verses.length)
function matches(id: number, term: string): boolean {
  const index = id - 1
  if (!terms[index]) {
    const modern = normalizeSearch(imlaei.verses[index])
    const original = normalizeSearch(uthmani.verses[index])
    terms[index] = modern === original ? modern : modern + '\n' + original
  }
  return terms[index].includes(term)
}

/** Match phrases in Quran order or jump by a reference such as البقرة ٢٥٥ or 2:255. */
export function searchAyahs(query: string, options: SearchOptions = {}): Ayah[] {
  const { surah, juz, limit = 50, offset = 0 } = options
  if (!Number.isInteger(limit) || limit < 1 || !Number.isInteger(offset) || offset < 0) return []
  if (query.length > 4096) return []
  const term = normalizeSearch(query)
  if (!term) return []
  const direct = reference(query)
  if (direct) {
    if (offset || (surah !== undefined && direct.surah !== surah) ||
        (juz !== undefined && direct.juz !== juz)) return []
    return [direct]
  }
  if (/[a-z0-9]/.test(term)) return []

  const scope = surah !== undefined ? getAyahs(surah) : juz !== undefined ? getJuz(juz) : undefined
  if (scope && !scope.length) return []
  const first = scope ? scope[0].id : 1
  const last = scope ? scope[scope.length - 1].id : uthmani.verses.length
  const results: Ayah[] = []
  let skipped = 0
  for (let id = first; id <= last && results.length < limit; id++) {
    if (!matches(id, term)) continue
    const verse = getAyahById(id)
    if (!verse || (juz !== undefined && verse.juz !== juz)) continue
    if (skipped < offset) skipped++
    else results.push(verse)
  }
  return results
}
