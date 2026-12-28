import { canonicalCode } from '../core/codes'
import type { ScreenProps, T } from '../core/types'
import { mailbox, verificationDigits, type GuardianInput, type GuardianResult } from './client'

export type Mode = 'link' | 'email'
export type Sent = Extract<GuardianResult, {kind: 'sent'}>
export type Status = Extract<GuardianResult, {kind: 'status'}>

export function alreadyLinked({actor, data}: Pick<ScreenProps, 'actor' | 'data'>, candidate: string) {
  const code = canonicalCode(candidate)
  return !!code && actor.role === 'parent' && data.students.some(s =>
    actor.studentIds.includes(s.id) && canonicalCode(s.code) === code)
}

export function codeError(t: T, raw: string) {
  const normalized = verificationDigits(raw)
  if (raw && (!normalized || /\D/.test(normalized) || normalized.length > 6))
    return t('اكتب الأرقام الستة الواردة في البريد فقط.', 'Enter only the six digits from the email.')
}

// No action is sent as an effect of typing, pasting or advancing the keyboard.
export function nextRequest(mode: Mode, value: string, sent?: Sent, raw = ''): GuardianInput | undefined {
  const otp = verificationDigits(raw)
  if (sent && !/^\d{6}$/.test(otp)) return
  if (mode === 'link') {
    const code = value.trim()
    const normalized = canonicalCode(code)
    if (!normalized || code.length > 96 || normalized.length > 96 || /[\s\x00-\x1f\x7f\u202a-\u202e]/.test(normalized)) return
    if (!sent) return {action: 'request-link', code}
    if (sent.purpose === 'sibling') return {action: 'confirm-link', code, otp, challenge: sent.challenge}
    return
  }
  const email = mailbox(value)
  if (!email) return
  if (!sent) return {action: 'request-email', email}
  if (sent.purpose === 'sibling') return
  const action = sent.purpose === 'change-current' ? 'verify-current' : 'confirm-email'
  return {action, email, otp, challenge: sent.challenge}
}

export function explanation(t: T, code: string) {
  switch (code) {
    case 'GUARDIAN_CODE':
      return t('الرمز غير صحيح. راجع آخر رسالة وأعد المحاولة.', 'Check the code in the latest email and try again.')
    case 'GUARDIAN_EXPIRED':
      return t('انتهت صلاحية الرمز أو استُخدم. اطلب رمزًا جديدًا.', 'That code expired or was used. Request a new one.')
    case 'GUARDIAN_OFFICE':
    case 'FORBIDDEN':
      return t('تعذّر التحقق من البيانات. راجعها أو تواصل مع الإدارة.', 'We could not verify these details. Check them or ask the office for help.')
    case 'GUARDIAN_SAME':
      return t('هذا بريد الدخول الحالي. اكتب بريدًا آخر.', 'That is your current sign-in email. Enter a different one.')
    case 'GUARDIAN_DELIVERY':
      return t('تعذّر إرسال الرمز. انتظر دقيقة ثم ابدأ من جديد.', 'We could not send the code. Wait a minute and start again.')
    case 'RATE_LIMIT':
      return t('محاولات كثيرة. انتظر قليلًا ثم حاول مرة أخرى.', 'Too many attempts. Wait a few minutes before trying again.')
    case 'INVALID':
      return t('راجع البيانات وأعد المحاولة.', 'Check your details and try again.')
    case 'UNAUTHORIZED':
      return t('سجّل الدخول من جديد.', 'Please sign in again.')
    case 'NOT_FOUND':
      return t('الخدمة غير متاحة حاليًا. تواصل مع الإدارة.', 'This service is unavailable. Contact the office.')
    case 'CANCEL_FAILED':
      return t('تعذّر تأكيد الإلغاء. ينتهي الرمز خلال خمس دقائق.', 'We could not confirm cancellation. The code expires within five minutes.')
    case 'UNCERTAIN':
      return t('انقطع الاتصال قبل التأكيد. راجع حساب الأسرة قبل إعادة المحاولة. إذا خرجت، جرّب بريدك الجديد.',
        'We lost the connection before confirming. Check Family before retrying. If signed out, try your new email.')
    default:
      return t('تعذّر الاتصال بالأكاديمية. تحقّق من الإنترنت ثم أعد المحاولة.', 'Check your internet connection and try again.')
  }
}
