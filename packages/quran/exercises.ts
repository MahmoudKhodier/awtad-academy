import { getAyahByKey, getAyahs, type Ayah } from './reader'
import { normalizeSearch } from './search'
import { spokenWordCount, spokenWords } from './words'

export type QuestionMode = 'next' | 'missing' | 'order'

export interface Question {
  id: string
  mode: QuestionMode
  /** The correct verse for 'next' or 'missing', the first verse for 'order'. */
  targetKey: string
  /** The cue's reference disambiguates repeated verses in linking exercises. */
  promptKey?: string
  /** 1-based spoken word in a missing-word exercise. */
  wordNumber?: number
  /** Exact cue, one word covered with …, or empty for ordering. */
  prompt: string
  options: string[]
  /** Zero-based choice indices in the required sequence. */
  answer: number[]
  /** Full original text, one verse per line. */
  explanation: string
}

export interface QuestionOptions {
  count?: number
  /** Reuse a seed and the same verses to restore a session's order. */
  seed?: number | string
  /** In 'missing' mode, practise only these 1-based spoken words, grouped by ayah key. */
  wordNumbers?: Readonly<Record<string, readonly number[]>>
}

type Random = () => number

function randomSource(seed: QuestionOptions['seed']): Random {
  if (seed === undefined) return Math.random
  let state = 0
  for (const char of String(seed)) state = (Math.imul(state, 31) + char.charCodeAt(0)) >>> 0
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0
    return state / 4294967296
  }
}

function shuffle<T>(values: readonly T[], random: Random): T[] {
  const result = values.slice()
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}

function choose(correct: string, distractors: string[], random: Random) {
  const options = shuffle([correct, ...distractors], random)
  return { options, answer: [options.indexOf(correct)] }
}

interface WordBank {
  pool: Array<{ text: string; term: string }>
  byLength: Map<number, string[][]>
}

function chapterWords(surah: number): WordBank {
  const byLength = new Map<number, string[][]>()
  const vocabulary = new Map<string, string>()
  for (const verse of getAyahs(surah)) {
    const terms: string[] = []
    for (const word of spokenWords(verse)) {
      if (!word.number) continue
      const term = normalizeSearch(word.text)
      terms.push(term)
      if (!vocabulary.has(term)) vocabulary.set(term, word.text)
    }
    const phrases = byLength.get(terms.length) ?? []
    phrases.push(terms)
    byLength.set(terms.length, phrases)
  }
  return { byLength, pool: Array.from(vocabulary, ([term, text]) => ({ term, text })) }
}

function missing(verse: Ayah, bank: WordBank, random: Random, wordNumber?: number): Question | undefined {
  const words = spokenWords(verse)
  const spoken = words.filter(word => word.number !== undefined)
  if (spoken.length < 2) return undefined
  const hidden = wordNumber ?? 1 + Math.floor(random() * spoken.length)
  const correct = spoken[hidden - 1].text
  const terms = spoken.map(word => normalizeSearch(word.text))
  // Do not give the answer away by reusing words still visible in the cue.
  // Exclude any word that would complete a second real ayah from this surah.
  const blocked = new Set(terms)
  for (const other of bank.byLength.get(terms.length) ?? []) {
    if (other.every((word, i) => i === hidden - 1 || word === terms[i])) blocked.add(other[hidden - 1])
  }
  const distractors: string[] = []
  const spare: string[] = []
  const start = Math.floor(random() * bank.pool.length)
  for (let i = 0; i < bank.pool.length; i++) {
    const { text, term } = bank.pool[(start + i) % bank.pool.length]
    if (blocked.has(term)) continue
    if (Math.abs(term.length - terms[hidden - 1].length) <= 1) distractors.push(text)
    else if (spare.length < 3) spare.push(text)
    if (distractors.length === 3) break
  }
  distractors.push(...spare.slice(0, 3 - distractors.length))
  if (!distractors.length) return undefined
  return {
    id: 'missing:' + verse.key + ':' + hidden,
    mode: 'missing',
    targetKey: verse.key,
    promptKey: verse.key,
    wordNumber: hidden,
    prompt: words.map(word => word.number === hidden ? '…' : word.text).join(' '),
    ...choose(correct, distractors, random),
    explanation: verse.text,
  }
}

function missingQuestions(
  verses: Ayah[], count: number, random: Random, targets: QuestionOptions['wordNumbers'],
): Question[] {
  const candidates: Array<{ verse: Ayah; number?: number }> = []
  for (const verse of verses) {
    if (targets === undefined) {
      candidates.push({ verse })
      continue
    }
    const requested = targets[verse.key]
    if (!Array.isArray(requested)) continue
    const last = spokenWordCount(verse.text)
    if (last < 2) continue
    const valid = requested.filter(n => Number.isInteger(n) && n >= 1 && n <= last)
    for (const number of [...new Set(valid)].sort((a, b) => a - b)) candidates.push({ verse, number })
  }
  const byChapter = new Map<number, WordBank>()
  const result: Question[] = []
  for (const { verse, number } of shuffle(candidates, random)) {
    const bank = byChapter.get(verse.surah) ?? chapterWords(verse.surah)
    byChapter.set(verse.surah, bank)
    const question = missing(verse, bank, random, number)
    if (question) result.push(question)
    if (result.length === count) break
  }
  return result
}

function follows(a: Ayah, b?: Ayah): b is Ayah {
  return !!b && a.surah === b.surah && b.ayah === a.ayah + 1
}

interface ChapterChoices {
  verses: Ayah[]
  continuations: Map<string, Set<string>>
  terms: string[]
}

function chapterChoices(surah: number): ChapterChoices {
  const verses = getAyahs(surah)
  const terms = verses.map(v => normalizeSearch(v.text))
  const continuations = new Map<string, Set<string>>()
  for (let i = 1; i < terms.length; i++) {
    const cue = terms[i - 1]
    const valid = continuations.get(cue) ?? new Set<string>()
    valid.add(terms[i])
    continuations.set(cue, valid)
  }
  return { verses, terms, continuations }
}

function next(
  cue: Ayah, correct: Ayah, chapter: ChapterChoices, selected: Set<number>, random: Random,
): Question {
  // Repeated cues, e.g. in Ar-Rahman, can have several genuine continuations.
  // Include only the one being practiced. Never mark an alternative as wrong.
  const prompt = chapter.terms[cue.ayah - 1]
  const seen = new Set(chapter.continuations.get(prompt))
  seen.add(prompt)
  const distractors: string[] = []
  const remaining: string[] = []
  for (const candidate of shuffle(chapter.verses, random)) {
    const term = chapter.terms[candidate.ayah - 1]
    if (seen.has(term)) continue
    seen.add(term)
    if (selected.has(candidate.id)) distractors.push(candidate.text)
    else remaining.push(candidate.text)
    if (distractors.length === 3) break
  }
  // Short assignments can have only one transition. Borrow distractors from
  // the same surah, while keeping the question itself within the assignment.
  if (!distractors.length) distractors.push(...remaining.slice(0, 3))
  return {
    id: 'next:' + correct.key,
    mode: 'next',
    targetKey: correct.key,
    promptKey: cue.key,
    prompt: cue.text,
    ...choose(correct.text, distractors, random),
    explanation: correct.text,
  }
}

function order(verses: Ayah[], start: number, random: Random): Question | undefined {
  const first = verses[start]
  const sequence = [first.text]
  const seen = new Set([normalizeSearch(first.text)])
  for (let i = start + 1; i < start + 4 && follows(verses[i - 1], verses[i]); i++) {
    const text = verses[i].text
    const term = normalizeSearch(text)
    if (seen.has(term)) break
    seen.add(term)
    sequence.push(text)
  }
  if (sequence.length < 2) return undefined
  const options = shuffle(sequence, random)
  // The learner should always have to change the order.
  if (options.every((item, i) => item === sequence[i])) {
    ;[options[0], options[1]] = [options[1], options[0]]
  }
  return {
    id: 'order:' + first.key,
    mode: 'order',
    targetKey: first.key,
    prompt: '',
    options,
    answer: sequence.map(text => options.indexOf(text)),
    explanation: sequence.join('\n'),
  }
}

/** Up to count non-repeating questions. Empty when the selection is too short. */
export function createQuestions(
  selection: readonly Ayah[],
  mode: QuestionMode,
  { count = 5, seed, wordNumbers }: QuestionOptions = {},
): Question[] {
  if (!Number.isInteger(count) || count < 1) return []
  // Re-read by key so callers cannot accidentally introduce edited verse text.
  const records = new Map<number, Ayah>()
  for (const selected of selection) {
    const verse = getAyahByKey(selected.key)
    if (verse) records.set(verse.id, verse)
  }
  const verses = [...records.values()].sort((a, b) => a.id - b.id)
  const random = randomSource(seed)
  if (mode === 'missing') return missingQuestions(verses, count, random, wordNumbers)
  const selected = new Set(records.keys())
  const choices = new Map<number, ChapterChoices>()
  const questions: Question[] = []
  for (const index of shuffle(verses.map((_, i) => i), random)) {
    const verse = verses[index]
    let question: Question | undefined
    if (mode === 'order') question = order(verses, index, random)
    if (mode === 'next' && follows(verse, verses[index + 1])) {
      const chapter = choices.get(verse.surah) ?? chapterChoices(verse.surah)
      choices.set(verse.surah, chapter)
      question = next(verse, verses[index + 1], chapter, selected, random)
    }
    if (question) questions.push(question)
    if (questions.length === count) break
  }
  return questions
}

export function checkAnswer(question: Question, selection: readonly number[]): boolean {
  return question.answer.length === selection.length &&
    question.answer.every((index, position) => selection[position] === index)
}
