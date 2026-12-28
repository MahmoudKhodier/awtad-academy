import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { getRange, getTafsir, tafsirSource } from '../index'
import edition from '../data/muyassar.json'

function digest(text: string) {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

test('All 6,236 Arabic Al-Muyassar entries map to their source IDs and language-specific pages', () => {
  assert.equal(edition.entries.length, 6236)
  assert.equal(edition.key, 'arabic_moyassar')
  assert.equal(edition.version, 'V1.0.1')
  assert.equal(digest(JSON.stringify(edition)), 'ff8fc12c2b323fa9c6343f677fc9d596faa1193d11033a9181c7f95cdbeaba1f')
  assert.equal(tafsirSource.version, edition.version)
  assert.equal(tafsirSource.date, edition.date)
  assert.ok(tafsirSource.sourceAr.includes('مجمع الملك فهد'))
  assert.ok(tafsirSource.sourceEn.includes('King Fahd Complex'))
  assert.ok(tafsirSource.sourceAr.includes('QuranEnc.com') && tafsirSource.sourceEn.includes('QuranEnc.com'))
  assert.equal(tafsirSource.termsUrl, edition.termsUrl)
  for (const verse of getRange('1:1', '114:6')) {
    const ar = getTafsir(verse.surah, verse.ayah)!
    const en = getTafsir(verse.surah, verse.ayah, 'en')!
    assert.equal(ar.key, verse.key)
    assert.equal(ar.titleAr, 'التفسير الميسر')
    assert.ok(en.titleEn.includes('Al-Muyassar'))
    assert.equal(ar.text, edition.entries[verse.id - 1])
    assert.equal(en.text, ar.text)
    assert.match(ar.text, /[\u0621-\u064a]/)
    assert.doesNotMatch(ar.text, /<[^>]+>|\ufffd/)
    assert.equal(ar.url, 'https://quranenc.com/ar/browse/arabic_moyassar/' + verse.surah + '/' + verse.ayah)
    assert.equal(en.url, ar.url.replace('/ar/', '/en/'))
    assert.ok(Object.isFrozen(ar))
  }
})

test('Individual verse fingerprints agree with the independently checked ayah pages', () => {
  for (const [surah, ayah, hash] of [
    [1, 1, 'e039f22a4408b1e94d526c65a26cd4512c5ef28bdd21adcc9b70d970454b3661'],
    [2, 255, 'e266ff6e423563fe9f7336ea1a268f338a5c47958ec8cfbefff3299892c6793f'],
    [9, 1, 'a44e1bf57f80b59eb2ec4e0860fac665e95a2cb24a69adfb9bf204f4f5abd22e'],
    [55, 13, '78483b25379e0e4f6e87de1e481b67ec897044f4644309686a95069add4f073a'],
    [95, 1, '8f83f8da2dc2b1efa9424278b0f6b20d3f8f3d78b49471dd41daebaeb723acb5'],
    [112, 1, 'e6177a0ea244cd5386a5f2f3b06530641be0bd6823b48eef583d9f9076fb0824'],
    [114, 6, '7a0c67deb97656f8ca2b2f73c530fe8de2a50fb7cd9e77ad70f0c5fa3946d1c7'],
  ] as const) assert.equal(digest(getTafsir(surah, ayah)!.text), hash)
  for (const [surah, ayah] of [[1, 8], [0, 1], [2, -1], [114, 7], [115, 1], [1, 1.1], [1, Infinity]]) {
    assert.equal(getTafsir(surah, ayah), undefined)
  }
})
