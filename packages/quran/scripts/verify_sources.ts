/**
 * Optional live checks. Reads public metadata, sample reference pages and media headers.
 * The app never imports this script or needs these APIs to read the Quran.
 */
import assert from 'node:assert/strict'
import { getAyahById, getTafsir, recitationUrl, reciters, surahs } from '../index'
import meta from '../data/metadata.json'

interface Reference {
  surah: number
  ayah: number
}
interface PublicMetadata {
  data: {
    ayahs: { count: number }
    surahs: { references: Array<{ number: number; numberOfAyahs: number }> }
    pages: { references: Reference[] }
    juzs: { references: Reference[] }
    hizbQuarters: { references: Reference[] }
    sajdas: { references: Reference[] }
  }
}

async function request(url: string, method: 'HEAD' | 'GET' = 'GET'): Promise<Response> {
  const response = await fetch(url, { method, signal: AbortSignal.timeout(20000) })
  if (!response.ok) throw new Error(url + ' returned ' + response.status)
  return response
}

async function checkMetadata(): Promise<void> {
  const response = await request('https://api.alquran.cloud/v1/meta')
  const { data } = await response.json() as PublicMetadata
  assert.equal(data.ayahs.count, 6236)
  assert.deepEqual(data.surahs.references.map(s => [s.number, s.numberOfAyahs]), surahs.map(s => [s.id, s.ayahCount]))
  for (const [external, local] of [
    [data.pages, meta.pages],
    [data.juzs, meta.juzs],
    [data.hizbQuarters, meta.quarters],
    [data.sajdas, meta.sajdahs],
  ] as const) {
    const keys = local.map(id => getAyahById(id)?.key)
    assert.deepEqual(external.references.map(ref => ref.surah + ':' + ref.ayah), keys)
  }
  console.log('AlQuran.cloud agrees on chapter sizes, all page, juz and quarter starts, and all sajdahs.')
}

async function checkReciters(): Promise<void> {
  const manifest = await (await request('https://everyayah.com/data/recitations.js')).json() as {
    ayahCount: number[]
    [index: number]: { subfolder: string }
  }
  assert.deepEqual(manifest.ayahCount, surahs.map(s => s.ayahCount))
  const folders = Object.values(manifest).map(entry => Array.isArray(entry) ? '' : entry.subfolder)
  for (const reciter of reciters) {
    const urls = [[1, 1], [2, 255], [114, 6]].map(([surah, ayah]) => recitationUrl(surah, ayah, reciter.id))
    assert.ok(folders.includes(new URL(urls[0]).pathname.split('/')[2]))
    await Promise.all(urls.map(async url => {
      const response = await request(url, 'HEAD')
      assert.match(response.headers.get('content-type') ?? '', /^audio\/mpeg\b/i)
      assert.ok(Number(response.headers.get('content-length')) > 0, url)
    }))
    console.log(reciter.nameEn + ' — three audio headers verified.')
  }
}

async function checkTafsirSamples(): Promise<void> {
  for (const [surah, ayah] of [[1, 1], [2, 255], [9, 1], [55, 13], [95, 1], [112, 1], [114, 6]]) {
    const entry = getTafsir(surah, ayah)!
    const url = 'https://quranenc.com/api/v1/translation/aya/arabic_moyassar/' + surah + '/' + ayah
    const result = (await (await request(url)).json()).result
    assert.equal(Number(result.sura), surah)
    assert.equal(Number(result.aya), ayah)
    assert.ok(result.translation === entry.text && result.footnotes === (entry.footnotes ?? ''), entry.key)
    for (const lang of ['ar', 'en'] as const) {
      const page = getTafsir(surah, ayah, lang)!.url
      const html = await (await request(page)).text()
      assert.ok(html.includes('href="' + page + '"'), 'Unexpected source link for ' + entry.key)
      assert.ok(html.includes(entry.text), 'Check publisher text and version for ' + entry.key)
    }
  }
  console.log('Al-Muyassar samples match QuranEnc’s ayah endpoint and both languages of its source pages.')
}

async function main() {
  await checkMetadata()
  await checkReciters()
  await checkTafsirSamples()
}

main().catch(error => {
  console.error(error)
  process.exitCode = 1
})
