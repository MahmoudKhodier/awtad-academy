import type { Game } from './types'

export const gameNames: Record<Game, [string, string]> = {
  match: ['بطاقات الذاكرة', 'Memory match'],
  missing: ['الكلمة المخفية', 'Missing word'],
  order: ['رتّب الآيات', 'Put ayahs in order'],
  next: ['ما الآية التالية؟', 'What comes next?'],
  listen: ['استمع وأكمل', 'Listen and continue'],
}
