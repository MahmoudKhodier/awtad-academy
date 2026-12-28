import { digits } from './time.ts'

// Account and student codes are text. Keep leading zeroes and punctuation.
// Never apply this comparison to IDs, email addresses, passwords or tokens.
export function accountCodeSpelling(value: string) {
  return value.normalize('NFKC').trim().toLowerCase()
}

export function canonicalCode(value: string) {
  return digits(accountCodeSpelling(value))
}

// An older school may already contain two spellings of the same code.
// Even an exact spelling must not silently choose between those students.
export function uniqueStudentByCode<T extends {code: string}>(students: Iterable<T>, code: string): T | undefined {
  const key = canonicalCode(code)
  let match: T | undefined
  for (const student of students) {
    if (canonicalCode(student.code) !== key) continue
    if (match) return
    match = student
  }
  return match
}
