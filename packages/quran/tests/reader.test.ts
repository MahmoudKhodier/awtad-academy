import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import metadata from '../data/metadata.json'
import imlaei from '../data/simple-clean.json'
import uthmani from '../data/uthmani.json'
import {
  getAyah, getAyahById, getAyahByKey, getAyahs, getHizb, getJuz, getPage, getQuarter,
  getRange, getSurah, quranSource, recitationUrl, reciters, searchAyahs, searchSurahs, surahs,
  type Ayah,
} from '../index'

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

const all = getRange('1:1', '114:6')

test('Both editions reproduce the exact Tanzil numbered downloads, including source notices', () => {
  assert.equal(quranSource.url, 'https://tanzil.net/')
  assert.equal(quranSource.notice, uthmani.notice)
  assert.equal(sha256(JSON.stringify(metadata)), '159e0a96a198d44384deb40b9b092a776019f8d9dcbee9154196f32c3873baec')
  for (const [edition, digest] of [
    [uthmani, '6933e133dd56db778c801bf738848454e43648105a151e8d84d86a7cae39ec5f'],
    [imlaei, '228df2a717671aeb9d2ff573002bd28d6b3f973f4bc7153554e3a81663d67610'],
  ] as const) {
    assert.equal(edition.verses.length, 6236)
    assert.equal(Object.keys(edition.basmalas).length, 112)
    const openings: Record<string, string> = edition.basmalas
    const lines = all.map(a => {
      const opening = a.ayah === 1 ? openings[a.surah] : undefined
      const body = edition.verses[a.id - 1]
      if (edition === uthmani) {
        assert.equal(a.text, body)
        assert.equal(a.bismillah, opening)
      }
      return a.surah + '|' + a.ayah + '|' + (opening ? opening + ' ' : '') + body
    })
    assert.equal(sha256(lines.join('\n') + '\n\n\n' + edition.notice + '\n'), digest)
  }
})

test('All ayahs, chapter starts, basmalas and sajdahs have a consistent identity', () => {
  assert.equal(all.length, 6236)
  assert.equal(surahs.length, 114)
  assert.equal(new Set(all.map(v => v.key)).size, 6236)
  assert.equal(all.filter(a => a.sajdah).length, 15)
  assert.equal(all.filter(a => a.bismillah).length, 112)
  assert.equal(getAyah(1, 1)?.bismillah, undefined)
  assert.equal(getAyah(9, 1)?.bismillah, undefined)
  assert.equal(getAyah(2, 1)?.bismillah, getAyah(1, 1)?.text)
  assert.equal(getAyah(95, 1)?.bismillah, getAyah(97, 1)?.bismillah)
  assert.notEqual(getAyah(95, 1)?.bismillah, getAyah(2, 1)?.bismillah)
  for (const [i, a] of all.entries()) {
    assert.equal(a.id, i + 1)
    assert.equal(getAyahById(a.id), a)
    assert.equal(getAyah(a.surah, a.ayah), a)
    assert.equal(getAyahByKey(a.key), a)
    assert.equal(a.key, a.surah + ':' + a.ayah)
    assert.equal(!!a.bismillah, a.ayah === 1 && a.surah !== 1 && a.surah !== 9)
    assert.equal(a.sajdah, a.text.includes('۩'))
    assert.ok(a.text.length && Object.isFrozen(a))
  }
  for (const s of surahs) {
    assert.equal(getSurah(s.id), s)
    assert.equal(s.page, getAyah(s.id, 1)?.page)
    assert.equal(s.juz, getAyah(s.id, 1)?.juz)
    assert.equal(getAyahs(s.id).length, s.ayahCount)
    assert.equal(getAyah(s.id, s.ayahCount + 1), undefined)
    assert.ok(s.nameAr && s.nameEn && s.meaning)
    assert.ok(Object.isFrozen(s))
  }
})

test('Each partition covers the entire Quran once in order with no gaps or overlaps', () => {
  for (const [field, count, get] of [
    ['surah', 114, getAyahs], ['page', 604, getPage], ['juz', 30, getJuz],
    ['hizb', 60, getHizb], ['quarter', 240, getQuarter],
  ] as const) {
    let id = 1
    for (let i = 1; i <= count; i++) {
      const items = get(i)
      assert.ok(items.length > 0)
      for (const a of items) {
        assert.equal(a.id, id++)
        assert.equal(a[field], i)
      }
    }
    assert.equal(id, 6237)
    for (const invalid of [0, -1, count + 1, 1.1, NaN, Infinity]) assert.deepEqual(get(invalid), [])
  }
  assert.equal(getPage(2)[0].key, '2:1')
  assert.equal(getPage(604)[0].key, '112:1')
  assert.equal(getJuz(30)[0].key, '78:1')
  assert.equal(getQuarter(240)[0].key, '100:9')
  assert.equal(getAyah(2, 255)?.page, 42)
  assert.equal(getAyah(2, 255)?.juz, 3)
})

test('Ranges are inclusive, invalid bounds never spill into another chapter', () => {
  const keys = (list: Ayah[]) => list.map(a => a.key)
  assert.deepEqual(keys(getRange('1:7', '2:2')), ['1:7', '2:1', '2:2'])
  assert.deepEqual(keys(getRange('١١٤:٦', '114:6')), ['114:6'])
  assert.deepEqual(keys(getAyahs(112, 3)), ['112:3', '112:4'])
  assert.deepEqual(keys(getAyahs(112, 1, 1)), ['112:1'])
  assert.deepEqual(getRange('2:2', '1:7'), [])
  assert.deepEqual(getRange('1:8', '2:1'), [])
  assert.deepEqual(getAyahs(112, 2, 5), [])
  assert.deepEqual(getAyahs(112, 4, 2), [])
  assert.deepEqual(getAyahs(112, 0, 2), [])
  assert.equal(getAyahByKey(' ۰۰۲ ： ٢٥٥ ')?.key, '2:255')
  for (const key of ['', '1:8', '1:-1', '1:1:1', '0:1', '2:01.0', '2:256x', '115:1', '1:0']) {
    assert.equal(getAyahByKey(key), undefined)
  }
  for (const n of [0, -1, Infinity, NaN, 1.1, 6237]) {
    assert.equal(getAyahById(n), undefined)
    assert.equal(getAyah(n, 1), undefined)
    assert.equal(getAyah(2, n), undefined)
  }
  const disposable = getAyahs(1)
  disposable.pop()
  assert.equal(getAyahs(1).length, 7)
})

test('Surah picker accepts vernacular spellings, English transliteration, numbers and meanings', () => {
  assert.deepEqual(searchSurahs('  '), surahs)
  for (const s of surahs) {
    assert.equal(searchSurahs(s.nameAr)[0]?.id, s.id, s.nameAr)
    assert.equal(searchSurahs(s.nameEn)[0]?.id, s.id, s.nameEn)
    assert.deepEqual(searchSurahs(String(s.id)), [s])
  }
  for (const [query, id] of [
    ['سُورَةُ ٱلْفَاتِحَةِ', 1], ['سوره الفاتحه', 1], ['Surah Al-Fātiḥah', 1],
    ['Al Baqarah', 2], ['The Cow', 2], ['البقره', 2], ['۰۰۲', 2], ['آل عمران', 3],
    ['ال عمران', 3], ['الاسراء', 17], ['ياسين', 36], ['الاعلي', 87], ['al naba', 78],
    ['An-Naas', 114], ['Al Nas', 114], ['١١٤', 114], ['سورة الإخلاص', 112],
  ] as const) assert.equal(searchSurahs(query)[0]?.id, id, query)
  assert.deepEqual(searchSurahs('999'), [])
  for (const reference of ['2:1', '١:٣', '2 3', '2：3', '2/3', '1:']) {
    assert.deepEqual(searchSurahs(reference), [], reference)
  }
  assert.deepEqual(searchSurahs('unknown'), [])
})

test('Search uses both spellings, Arabic digit references, filters and pagination', () => {
  for (const query of ['2:255', '۲ / ۲۵۵', 'آية الكرسي', 'سورة البقرة الآية ٢٥٥', 'Al-Baqarah 255']) {
    assert.deepEqual(searchAyahs(query), [getAyah(2, 255)], query)
  }
  for (const [query, key] of [
    ['الله لا اله الا هو الحي القيوم', '2:255'], ['اهدنا الصراط المستقيم', '1:6'],
    ['ٱهْدِنَا ٱلصِّرَٰطَ ٱلْمُسْتَقِيمَ', '1:6'], ['الصَّلَاة', '2:3'],
    ['ٱلصَّلَوٰةَ', '2:3'], ['قل هو ﷲ احد', '112:1'], ['آية الدين', '2:282'],
  ] as const) assert.equal(searchAyahs(query)[0]?.key, key, query)
  assert.deepEqual(searchAyahs('الكوثر', { surah: 108, juz: 30 }), [getAyah(108, 1)])
  assert.deepEqual(searchAyahs('الكوثر', { surah: 108, juz: 29 }), [])
  assert.deepEqual(searchAyahs('2:255', { surah: 3 }), [])
  assert.deepEqual(searchAyahs('2:255', { offset: 1 }), [])
  assert.deepEqual(searchAyahs('الله', { limit: 0 }), [])
  assert.deepEqual(searchAyahs('الله', { offset: -1 }), [])
  assert.deepEqual(searchAyahs('الله', { juz: 31 }), [])
  assert.deepEqual(searchAyahs(''), [])
  assert.deepEqual(searchAyahs('   ۩   '), [])
  assert.deepEqual(searchAyahs('2:999'), [])
  assert.deepEqual(searchAyahs('2:1 1'), [])
  assert.deepEqual(searchAyahs('٢:١'), [getAyah(2, 1)])
  assert.equal(searchAyahs('الله').length, 50)
  assert.deepEqual(searchAyahs('الله', { limit: 7, offset: 12 }), searchAyahs('الله').slice(12, 19))
})

test('Only vetted reciters and valid verse numbers produce stream URLs', () => {
  assert.equal(recitationUrl(1, 1), 'https://everyayah.com/data/Husary_64kbps/001001.mp3')
  assert.equal(recitationUrl(2, 255, 'minshawy'), 'https://everyayah.com/data/Minshawy_Murattal_128kbps/002255.mp3')
  assert.ok(reciters.length >= 4)
  for (const r of reciters) {
    assert.match(recitationUrl(114, 6, r.id), /^https:\/\/everyayah\.com\/data\/[\w-]+\/114006\.mp3$/)
    assert.ok(r.nameAr && r.nameEn)
  }
  for (const id of ['other', 'constructor', 'https://example.org']) {
    assert.throws(() => recitationUrl(1, 1, id), RangeError)
  }
  assert.throws(() => recitationUrl(1, 8), RangeError)
  assert.throws(() => recitationUrl(9, -1), RangeError)
})
