import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  checkAnswer, createQuestions, createReview, getAyah, getAyahByKey, getAyahs, getRange,
  rateReview, spokenWordCount, spokenWords, surahs, type Question, type QuestionMode,
} from '../index'
import { normalizeSearch } from '../search'

const full = getRange('1:1', '114:6')
const modes: QuestionMode[] = ['next', 'missing', 'order']

test('Word marks round-trip every verse and count spoken words without standalone signs', () => {
  for (const a of full) {
    const tokens = spokenWords(a)
    assert.equal(tokens.map(w => w.text).join(' '), a.text)
    const numbered = tokens.filter(w => w.number)
    assert.equal(numbered.length, spokenWordCount(a.text))
    assert.ok(numbered.every((w, i) => w.number === i + 1 && normalizeSearch(w.text)))
    assert.ok(tokens.filter(w => !w.number).every(w => !normalizeSearch(w.text)))
  }
  assert.equal(spokenWordCount(getAyah(2, 2)!.text), 7)
  assert.equal(spokenWordCount(getAyah(1, 1)!.text), 4)
})

function checkChoices(q: Question): void {
  assert.ok(q.options.length >= 2 && q.options.length <= 4, q.id)
  assert.equal(new Set(q.options.map(normalizeSearch)).size, q.options.length, q.id)
  assert.ok(q.options.every(o => normalizeSearch(o).length > 0), q.id)
  assert.equal(new Set(q.answer).size, q.answer.length, q.id)
  assert.ok(q.answer.every(index => Number.isInteger(index) && index >= 0 && index < q.options.length))
  assert.equal(checkAnswer(q, q.answer), true)
  assert.equal(checkAnswer(q, []), false)
  assert.equal(checkAnswer(q, [...q.answer, q.answer[0]]), false)
  assert.equal(checkAnswer(q, [999]), false)
  const wrong = q.answer.length === 1 ? [(q.answer[0] + 1) % q.options.length] : q.answer.slice().reverse()
  assert.equal(checkAnswer(q, wrong), false)
}

test('Linking covers all 6122 adjacent pairs exactly once and stays within each surah', () => {
  const questions = createQuestions(full, 'next', { count: full.length, seed: 41 })
  assert.equal(questions.length, full.length - surahs.length)
  assert.equal(new Set(questions.map(q => q.targetKey)).size, questions.length)
  const possible = new Map<string, Set<string>>()
  for (const a of full) {
    if (a.ayah === 1) continue
    const cue = getAyah(a.surah, a.ayah - 1)!
    const key = cue.surah + ':' + normalizeSearch(cue.text)
    const valid = possible.get(key) ?? new Set<string>()
    valid.add(normalizeSearch(a.text))
    possible.set(key, valid)
  }
  for (const q of questions) {
    checkChoices(q)
    const target = getAyahByKey(q.targetKey)!
    const cue = getAyah(target.surah, target.ayah - 1)!
    assert.equal(q.mode, 'next')
    assert.equal(q.promptKey, cue.key)
    assert.equal(q.prompt, cue.text)
    assert.equal(q.answer.length, 1)
    assert.equal(q.options[q.answer[0]], target.text)
    assert.equal(q.explanation, target.text)
    const valid = possible.get(cue.surah + ':' + normalizeSearch(q.prompt))!
    assert.equal(q.options.filter(o => valid.has(normalizeSearch(o))).length, 1, cue.key)
  }
})

test('Ordering never mixes a surah boundary, duplicates a choice, or starts solved', () => {
  const questions = createQuestions(full, 'order', { count: full.length, seed: 52 })
  assert.equal(questions.length, full.length - surahs.length)
  assert.equal(new Set(questions.map(q => q.id)).size, questions.length)
  for (const q of questions) {
    checkChoices(q)
    const start = getAyahByKey(q.targetKey)!
    const expected = getAyahs(start.surah, start.ayah, start.ayah + q.options.length - 1)
    assert.equal(q.mode, 'order')
    assert.equal(q.prompt, '')
    assert.equal(q.answer.length, q.options.length)
    assert.ok(q.answer.some((value, index) => index !== value))
    assert.deepEqual(q.answer.map(i => q.options[i]), expected.map(a => a.text))
    assert.equal(q.explanation, expected.map(a => a.text).join('\n'))
  }
})

test('Each eligible word exercise restores the exact source and leaves all signs in place', () => {
  const questions = createQuestions(full, 'missing', { count: full.length, seed: 'review' })
  const eligible = full.filter(a => new Set(a.text.split(' ').map(normalizeSearch).filter(Boolean)).size >= 2)
  const vocabulary = new Map<number, Set<string>>()
  const phrases = new Map<number, Set<string>>()
  for (const s of surahs) {
    const chapter = getAyahs(s.id)
    vocabulary.set(s.id, new Set(chapter.flatMap(a => a.text.split(' '))))
    phrases.set(s.id, new Set(chapter.map(a => normalizeSearch(a.text))))
  }
  assert.equal(questions.length, eligible.length)
  assert.equal(new Set(questions.map(q => q.targetKey)).size, questions.length)
  for (const q of questions) {
    checkChoices(q)
    const verse = getAyahByKey(q.targetKey)!
    assert.equal(q.mode, 'missing')
    assert.equal(q.promptKey, verse.key)
    assert.equal(q.answer.length, 1)
    assert.equal(q.prompt.split('…').length, 2)
    assert.equal(q.prompt.replace('…', q.options[q.answer[0]]), verse.text)
    assert.equal(spokenWords(verse).find(w => w.number === q.wordNumber)?.text, q.options[q.answer[0]])
    assert.equal(q.explanation, verse.text)
    const visible = new Set(q.prompt.split(' ').map(normalizeSearch))
    for (const [index, word] of q.options.entries()) {
      assert.ok(vocabulary.get(verse.surah)?.has(word))
      if (index === q.answer[0]) continue
      assert.equal(visible.has(normalizeSearch(word)), false)
      assert.equal(phrases.get(verse.surah)?.has(normalizeSearch(q.prompt.replace('…', word))), false)
    }
  }
})

test('Marked word review targets distinct requested positions in the selected verses only', () => {
  const verses = getAyahs(2, 1, 3)
  const wordNumbers = { '2:1': [1], '2:2': [7, 2, 7, -1, 8, 0, 2.5], '2:3': [3], '2:4': [1] }
  const marked = createQuestions(verses, 'missing', { seed: 88, wordNumbers })
  assert.equal(marked.length, 3)
  assert.equal(new Set(marked.map(q => q.id)).size, 3)
  assert.deepEqual(marked.map(q => q.targetKey + ':' + q.wordNumber).sort(), ['2:2:2', '2:2:7', '2:3:3'])
  assert.deepEqual(marked, createQuestions(verses, 'missing', {
    seed: 88, wordNumbers: { '2:3': [3], '2:2': [2, 7] },
  }))
  for (const q of marked) {
    const verse = getAyahByKey(q.targetKey)!
    const word = spokenWords(verse).find(w => w.number === q.wordNumber)
    assert.ok(word)
    assert.equal(q.options[q.answer[0]], word.text)
    assert.equal(q.prompt.replace('…', word.text), verse.text)
  }
  assert.deepEqual(createQuestions(verses, 'missing', { wordNumbers: {} }), [])
  assert.deepEqual(createQuestions(verses, 'missing', { wordNumbers: { '2:1': [1] } }), [])
  assert.deepEqual(createQuestions(verses, 'missing', { wordNumbers, seed: 88, count: 2 }), marked.slice(0, 2))
})

test('Discontinuous, repeated and short assignments do not cause invented exercises', () => {
  const selected = [getAyah(112, 2)!, getAyah(112, 4)!, getAyah(113, 1)!]
  assert.deepEqual(createQuestions(selected, 'next'), [])
  assert.deepEqual(createQuestions(selected, 'order'), [])
  assert.deepEqual(createQuestions(getAyahs(2, 1, 1), 'missing'), [])
  assert.equal(createQuestions(getAyahs(112, 1, 1), 'missing').length, 1)
  for (const mode of modes) {
    assert.deepEqual(createQuestions([], mode), [])
    assert.deepEqual(createQuestions(selected, mode, { count: 0 }), [])
    assert.deepEqual(createQuestions(selected, mode, { count: -1 }), [])
    assert.deepEqual(createQuestions(selected, mode, { count: NaN }), [])
    const first = getAyah(112, 1)!
    const second = getAyah(112, 2)!
    const lessons = [{ ...second, text: 'edited' }, first, first, { ...first, key: 'invalid' }]
    const questions = createQuestions(lessons, mode, { seed: 1 })
    assert.equal(questions.length, mode === 'missing' ? 2 : 1)
    assert.ok(!JSON.stringify(questions).includes('edited'))
    questions.forEach(checkChoices)
  }
})

test('Seeds reproduce question order and choices without changing the reader’s selection', () => {
  const verses = getAyahs(55)
  const original = verses.slice()
  for (const mode of modes) {
    const a = createQuestions(verses, mode, { seed: 123, count: 12 })
    const b = createQuestions(verses, mode, { seed: 123, count: 12 })
    const c = createQuestions(verses, mode, { seed: 234, count: 12 })
    assert.deepEqual(a, b)
    assert.notDeepEqual(a, c)
    assert.equal(a.length, 12)
    assert.deepEqual(verses, original)
  }
})

test('Review repeats missed ayahs, preserves mistakes, and resumes after JSON storage', () => {
  const start = createReview(['112:1', '١١٢:١', '114:7', '112:2', '112:3'])
  assert.deepEqual(start, { pending: ['112:1', '112:2', '112:3'], mastered: [], mistakes: {}, attempts: 0 })
  const retry = rateReview(start, 'again')
  assert.deepEqual(retry.pending, ['112:2', '112:3', '112:1'])
  assert.deepEqual(start.pending, ['112:1', '112:2', '112:3'])
  const middle = rateReview(rateReview(retry, 'good'), 'good')
  assert.deepEqual(middle.mastered, ['112:2', '112:3'])
  const restored = rateReview(JSON.parse(JSON.stringify(middle)), 'again')
  assert.deepEqual(restored.mistakes, { '112:1': 2 })
  const finished = rateReview(restored, 'good')
  assert.deepEqual(finished.pending, [])
  assert.deepEqual(finished.mastered, ['112:2', '112:3', '112:1'])
  assert.deepEqual(finished.mistakes, { '112:1': 2 })
  assert.equal(finished.attempts, 5)
  assert.equal(rateReview(finished, 'again'), finished)
  assert.equal(rateReview(finished, 'good'), finished)
})
