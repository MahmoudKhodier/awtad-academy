/** Exhaustive, offline pre-release check. No output contains modified Quran text. */
import assert from 'node:assert/strict'
import {
  createQuestions, getAyahByKey, getAyahs, searchAyahs, spokenWordCount, surahs,
} from '../index'
import { normalizeSearch } from '../search'
import simple from '../data/simple-clean.json'

let checkedWords = 0
let checkedVerses = 0
let oneWordVerses = 0

for (const chapter of surahs) {
  const verses = getAyahs(chapter.id)
  const targets: Record<string, number[]> = {}
  const phrases = new Set(verses.map(verse => normalizeSearch(verse.text)))
  for (const verse of verses) {
    for (const source of [verse.text, simple.verses[verse.id - 1]]) {
      const matches = searchAyahs(source, { surah: chapter.id, limit: chapter.ayahCount })
      assert.ok(matches.some(a => a.key === verse.key), 'Search failed at ' + verse.key)
    }
    checkedVerses++
    const count = spokenWordCount(verse.text)
    if (count < 2) {
      oneWordVerses++
      continue
    }
    targets[verse.key] = Array.from({ length: count }, (_, i) => i + 1)
  }

  const all = Object.values(targets).reduce((n, list) => n + list.length, 0)
  const deck = createQuestions(verses, 'missing', { wordNumbers: targets, seed: 9172, count: all })
  assert.equal(deck.length, all)
  assert.equal(new Set(deck.map(q => q.id)).size, all)
  for (const q of deck) {
    const label = q.targetKey + ' word ' + q.wordNumber
    const original = getAyahByKey(q.targetKey)!
    assert.ok(q.wordNumber && targets[q.targetKey].includes(q.wordNumber), label)
    assert.ok(q.prompt.replace('…', q.options[q.answer[0]]) === original.text, label)
    assert.equal(new Set(q.options.map(normalizeSearch)).size, 4, label)
    const [before, after] = q.prompt.split('…')
    const left = normalizeSearch(before)
    const right = normalizeSearch(after)
    for (const [i, word] of q.options.entries()) {
      if (i === q.answer[0]) continue
      const term = [left, normalizeSearch(word), right].filter(Boolean).join(' ')
      assert.ok(!phrases.has(term), 'Ambiguous answer at ' + label)
    }
    checkedWords++
  }
}
assert.equal(checkedVerses, 6236)
assert.equal(oneWordVerses, 28)
assert.equal(checkedWords, 77405)
console.log('Both search spellings verified for ' + checkedVerses + ' verses.')
console.log('Verified ' + checkedWords + ' targeted word positions. Excluded ' + oneWordVerses + ' one-word verses.')
