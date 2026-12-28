import type { Entry } from '../core/types'

// Validated proofs have canonical base64 and a signature-specific header, so equal
// data URLs represent identical bytes. Avoid decoding large files during review.
function usesProof(fields: Entry['fields'], proof?: string) {
  return !!proof && (fields.attachment === proof || fields.supportAttachment === proof)
}

export function receiptMatch(entry: Entry, rows: Entry[]) {
  if (entry.kind !== 'receipt' || !entry.studentId) return
  const current = entry.fields
  let main = false, sponsorship = false, similar = false
  for (const other of rows) {
    const f = other.fields
    if (other.kind !== 'receipt' || other.id === entry.id || other.studentId !== entry.studentId ||
        (f.status !== 'pending' && f.status !== 'approved')) continue
    main ||= usesProof(f, current.attachment)
    sponsorship ||= usesProof(f, current.supportAttachment)
    if (main && sponsorship) return 'both'
    similar ||= f.month === current.month && f.currency === current.currency &&
      f.amount === current.amount && f.purpose === current.purpose
  }
  if (main) return 'main'
  if (sponsorship) return 'sponsorship'
  if (similar) return 'amount'
}
