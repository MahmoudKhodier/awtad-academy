import edition from './data/muyassar.json'
import { getAyah } from './reader'

export const tafsirSource = Object.freeze({
  titleAr: 'التفسير الميسر',
  titleEn: 'At-Tafsir Al-Muyassar (Arabic)',
  sourceAr: 'مجمع الملك فهد لطباعة المصحف الشريف بالمدينة المنورة · QuranEnc.com',
  sourceEn: 'King Fahd Complex for Printing the Holy Quran, Madinah · QuranEnc.com',
  version: edition.version,
  date: edition.date,
  termsUrl: edition.termsUrl,
})

export interface Tafsir {
  readonly key: string
  readonly titleAr: string
  readonly titleEn: string
  readonly sourceAr: string
  readonly sourceEn: string
  readonly version: string
  readonly url: string
  /** Arabic commentary, including passages covering more than one ayah. Display verbatim. */
  readonly text: string
  readonly footnotes?: string
}

const notes: Readonly<Record<string, string>> = edition.footnotes

/**
 * Read the bundled Al-Muyassar entry. Language controls the source page only.
 * Keep the source and version visible. Opening url is an explicit reader action.
 */
export function getTafsir(surah: number, ayah: number, lang: 'ar' | 'en' = 'ar'): Tafsir | undefined {
  const verse = getAyah(surah, ayah)
  if (!verse) return undefined
  const locale = lang === 'en' ? 'en' : 'ar'
  const footnotes = notes[verse.id]
  return Object.freeze({
    ...tafsirSource,
    key: verse.key,
    url: 'https://quranenc.com/' + locale + '/browse/arabic_moyassar/' + verse.surah + '/' + verse.ayah,
    text: edition.entries[verse.id - 1],
    ...(footnotes ? { footnotes } : {}),
  })
}
