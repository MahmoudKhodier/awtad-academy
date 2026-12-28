/** A display token. Standalone pause and sajdah marks have no spoken-word number. */
export interface Word {
  text: string
  number?: number
}

const containsLetter = /[\u0621-\u063a\u0641-\u064a\u0671]/

/** Keep every source character. Only spoken words count towards teacher and student marks. */
export function spokenWords(verse: { readonly text: string }): Word[] {
  let n = 0
  return verse.text.split(' ').map(text => containsLetter.test(text) ? { text, number: ++n } : { text })
}

/** Server-side limit for 1-based word numbers. This file has no runtime imports. */
export function spokenWordCount(text: string): number {
  let n = 0
  for (const token of text.split(' ')) if (containsLetter.test(token)) n++
  return n
}
