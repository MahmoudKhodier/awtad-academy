import assert from 'node:assert/strict'
import { test } from 'node:test'
import { textIsRtl } from './text'

test('teacher notes follow their first letter even with a leading score or punctuation', () => {
  assert.equal(textIsRtl('93% · أحسنت، راجع أول خمس آيات.', false), true)
  assert.equal(textIsRtl('  (٣) Good progress', true), false)
  assert.equal(textIsRtl('١٢٣٤', true), true)
  assert.equal(textIsRtl('…', false), false)
  assert.equal(textIsRtl('بسم الله', true), true)
  assert.equal(textIsRtl('2026 — Excellent!', false), false)
})
