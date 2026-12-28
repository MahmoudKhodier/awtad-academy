import { getAyahByKey } from './reader'

/** JSON-serializable state. Keep it scoped to the student and lesson. */
export interface ReviewState {
  /** The first item is the current verse. Empty means finished. */
  pending: string[]
  mastered: string[]
  /** Number of unsuccessful attempts for each verse, including resolved ones. */
  mistakes: Record<string, number>
  attempts: number
}

export function createReview(keys: readonly string[]): ReviewState {
  const unique = new Set<string>()
  for (const key of keys) {
    const ayah = getAyahByKey(key)
    if (ayah) unique.add(ayah.key)
  }
  return { pending: [...unique], mastered: [], mistakes: {}, attempts: 0 }
}

/** A missed verse stays in the queue until the learner recalls it successfully. */
export function rateReview(state: ReviewState, rating: 'again' | 'good'): ReviewState {
  if (!state.pending.length) return state
  if (rating !== 'again' && rating !== 'good') throw new RangeError('Unknown rating')
  const [current, ...rest] = state.pending
  if (rating === 'again') {
    return {
      pending: [...rest, current],
      mastered: state.mastered,
      mistakes: { ...state.mistakes, [current]: (state.mistakes[current] ?? 0) + 1 },
      attempts: state.attempts + 1,
    }
  }
  return {
    ...state,
    pending: rest,
    mastered: [...state.mastered, current],
    attempts: state.attempts + 1,
  }
}
