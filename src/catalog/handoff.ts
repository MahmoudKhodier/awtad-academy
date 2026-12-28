import type { Registration, T } from '../core/types'
import { reviewRows } from './application'
import { programName } from './content'
import { destinations } from './destinations'

// Read the exact submitted fields. The generated client ID, staff-only fields,
// later draft edits and other family records never enter the message.
export function requestPreview(request: Registration, t: T) {
  const {recipient} = destinations(t)[request.activity]
  const rows = reviewRows({...request, extra:request.extra ?? {}}, t)
  // In Arabic, keep the plus sign before the telephone number and preserve
  // the order of a wrapped reference even when pasted into a chat.
  const ltr = t('\u200e','')
  const text = [
    t('السلام عليكم، أودّ متابعة طلبي لدى أكاديمية أوتاد.', 'Hello, I would like to follow up on my application to Awtad Academy.'),
    t('مرجع الطلب · ', 'Request reference · ') + ltr + request.id,
    t('النشاط · ', 'Activity · ') + programName(t, request.activity),
    ...rows.map(([label, value]) => label + ' · ' + (value === request.phone ? ltr : '') + value),
  ].join('\n')
  return {recipient, text}
}

// Called by the explicit launch action only. A very long note can exceed
// mobile app link limits. Never truncate or silently omit submitted fields.
export function requestLink(request: Registration, t: T, demo: boolean) {
  if (demo) return
  const {recipient, text} = requestPreview(request, t)
  if (!/^\+[1-9]\d{7,14}$/.test(recipient)) return
  try {
    const url = 'https://wa.me/' + recipient.slice(1) + '?text=' + encodeURIComponent(text)
    if (url.length <= 8000) return url
  } catch { /* A malformed pasted character can prevent URL encoding. */ }
}
