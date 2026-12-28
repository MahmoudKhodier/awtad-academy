/**
 * Maintainer tool for the unabridged Arabic edition of At-Tafsir Al-Muyassar.
 * Only this script fetches from QuranEnc. The app reads a bundled JSON file.
 * Review https://quranenc.com/en/home#terms before updating a release.
 */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import metadata from '../data/metadata.json' with { type: 'json' }

const key = 'arabic_moyassar'
const version = 'V1.0.1'
const pinned = 'ff8fc12c2b323fa9c6343f677fc9d596faa1193d11033a9181c7f95cdbeaba1f'
const file = new URL('../data/muyassar.json', import.meta.url)
const work = new URL('../.work/', import.meta.url)
const candidate = new URL('muyassar.json', work)
const api = 'https://quranenc.com/api/v1/translation/sura/'
const catalog = 'https://quranenc.com/en/home'

async function request(url) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(30000),
      headers: { 'User-Agent': 'Awtad-Quran-Verification/1.0' },
    })
    if (response.ok) return response
    if (attempt === 2 || ![429, 502, 503, 504].includes(response.status)) {
      throw new Error(url + ' returned ' + response.status)
    }
    const seconds = Number(response.headers.get('retry-after')) || 3
    await delay(1000 * Math.max(1, seconds))
  }
}

async function readEdition() {
  const html = await (await request(catalog)).text()
  const data = /<script[^>]+id="qe-data"[^>]*>([^]*?)<\/script>/i.exec(html)
  assert.ok(data, 'Check QuranEnc’s current translation catalog')
  const entries = JSON.parse(data[1]).homeIndex.translations.flatMap(group => group.items)
  const edition = entries.find(item => item.key === key)
  assert.ok(edition, 'Check that the Arabic edition is listed as a translation')
  assert.equal(edition.version, version, 'Review the new edition before updating')
  assert.equal(edition.url, 'https://quranenc.com/en/browse/' + key)
  assert.match(edition.desc, /King Fahd Complex/)
  const section = /<p class="terms__lead">([^<]*)<\/p>\s*<ol class="terms__list">([^]*?)<\/ol>/i.exec(html)
  assert.ok(section, 'Review current QuranEnc terms')
  assert.match(section[1], /translations can be downloaded and re-published/)
  const terms = [section[1], ...Array.from(section[2].matchAll(/<li>([^<]+)<\/li>/g), m => m[1])]
  assert.equal(terms.length, 7, 'Review current QuranEnc terms')
  return {
    key, version, date: edition.date,
    title: edition.title, publisher: edition.desc,
    source: edition.url, termsUrl: catalog + '#terms', terms,
  }
}

function verify(data) {
  assert.equal(data.key, key)
  assert.equal(data.version, version)
  assert.equal(data.entries.length, 6236)
  assert.ok(data.entries.every(value => typeof value === 'string' && value.trim() && /[\u0621-\u064a]/.test(value)))
  for (const [id, note] of Object.entries(data.footnotes)) {
    assert.ok(Number.isInteger(Number(id)) && +id >= 1 && +id <= 6236 && typeof note === 'string' && note.length > 0)
  }
  const hash = createHash('sha256').update(JSON.stringify(data)).digest('hex')
  console.log(version, data.entries.length + ' entries, ' + Object.keys(data.footnotes).length + ' notes. SHA-256', hash)
  return hash
}

async function download() {
  const edition = await readEdition()
  const entries = []
  const footnotes = {}
  for (const surah of metadata.surahs) {
    const response = await request(api + key + '/' + surah.id)
    const items = (await response.json()).result
    assert.equal(items.length, surah.ayahCount)
    for (const [index, row] of items.entries()) {
      assert.equal(Number(row.sura), surah.id)
      assert.equal(Number(row.aya), index + 1)
      assert.equal(Number(row.id), surah.start + index)
      assert.equal(Number(row.id), entries.length + 1)
      assert.equal(typeof row.translation, 'string')
      assert.equal(typeof row.footnotes, 'string')
      entries.push(row.translation)
      if (row.footnotes) footnotes[row.id] = row.footnotes
    }
    if (surah.id % 20 === 0) console.log('Checked through chapter', surah.id)
  }
  assert.deepEqual(await readEdition(), edition, 'The edition changed during download')
  const result = { ...edition, entries, footnotes }
  verify(result)
  await mkdir(work, { recursive: true })
  await writeFile(candidate, JSON.stringify(result, null, 2) + '\n')
  console.log('Candidate saved under .work. Review attribution, edition and hash before installing.')
}

const command = process.argv[2] ?? '--check'
if (command === '--download') {
  await download()
} else {
  assert.ok(['--install', '--check', '--check-version'].includes(command))
  const data = JSON.parse(await readFile(command === '--install' ? candidate : file, 'utf8'))
  assert.equal(verify(data), pinned, 'Review the full import before changing the pin')
  if (command === '--install') await writeFile(file, JSON.stringify(data, null, 2) + '\n')
  if (command === '--check-version') {
    const { entries, footnotes, ...edition } = data
    assert.deepEqual(await readEdition(), edition, 'Review upstream edition and terms')
    console.log('The publisher, latest version and terms match the bundled edition.')
  }
}
